// Batch 7a (BL105; spec `pbloc-spec-batch-7a-v1`, rule 4) — THE LINE COMES BACK: the live line to the relays (liveLine.ts; the owner's and a viewer's alike), kept up for as long as
// the app is in front. nostr-tools' own pool, on sockets in this process (no host is reached), to three relays that keep what they are sent and pass it on to whoever is listening. A line can
// be hung up on, or die without a word; a relay can be out of reach, slow to be reached, or say nothing. The clock is the test's; the key, the names and the times are invented.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { finalizeEvent } from 'nostr-tools/pure';
import { useWebSocketImplementation } from 'nostr-tools/pool';
import { keepLine, type LiveLine } from '../liveLine';

const KEY = new Uint8Array(32).fill(7), SEC = 1000, MIN = 60 * SEC, T = 1_780_000_000 * SEC;
type Ev = ReturnType<typeof finalizeEvent>;
/** `reach` — how long it takes to be reached; null: it can't be. `mute` — it takes a question and says nothing. `answers` — how long its answer takes. */
interface Relay { kept: Ev[]; reach: number | null; mute: boolean; answers: number }
let relays: Record<string, Relay>, sockets: Socket[], heard: { what: string; at: number }[], line: LiveLine | null, most = 0, twoFor = 0;

class Socket {
  static OPEN = 1;
  readyState = 0; dead = false; subs = new Map<string, { since?: number }>(); from = Date.now(); url: string;
  onopen: (() => void) | null = null; onmessage: ((m: { data: string }) => void) | null = null; onclose: ((e: object) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) {
    this.url = url; sockets.push(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      if (this.relay().reach === null) { this.readyState = 3; this.onerror?.(); return; }
      this.readyState = 1; this.onopen?.();
    }, this.relay().reach ?? 10);
  }
  relay() { return relays[new URL(this.url).hostname.split('.')[0]]; }
  say(message: unknown[], after = this.relay().answers) { setTimeout(() => { if (this.readyState === 1 && !this.dead && !this.relay().mute) this.onmessage?.({ data: JSON.stringify(message) }); }, after); }
  send(raw: string) {
    const [what, id, filter] = JSON.parse(raw) as [string, string, { since?: number }]; if (this.dead) return;
    if (what === 'CLOSE') this.subs.delete(id);
    if (what !== 'REQ') return;
    for (const e of this.relay().kept) if (e.created_at >= (filter.since ?? 0)) this.say(['EVENT', id, e]);
    this.say(['EOSE', id]); this.subs.set(id, filter);
  }
  close() { if (this.readyState < 2) { this.readyState = 3; setTimeout(() => this.onclose?.({}), 1); } }
  /** The other end closes it. */
  hungUp() { if (this.readyState === 1) { this.readyState = 3; this.onclose?.({}); } }
}
const all = () => Object.values(relays), open = () => sockets.filter((s) => s.readyState < 2);
/** Another device, whose clock may run `behind`, sends an entry: each of these relays keeps it, and tells whoever is listening there. */
const sent = (what: string, to = all(), behind = 0) => {
  const e = finalizeEvent({ kind: 30078, created_at: Math.floor((Date.now() - behind) / SEC), tags: [['d', what]], content: what }, KEY);
  for (const r of to) { r.kept.push(e); for (const s of sockets) if (s.relay() === r) for (const [id, f] of s.subs) if (e.created_at >= (f.since ?? 0)) s.say(['EVENT', id, e], 10); }
};
/** The seconds from `t` at which a line was opened: its three sockets are made as one. */
const openings = (t: number) => [...new Set(sockets.filter((s) => s.from > t).map((s) => Math.round((s.from - t) / SEC)))];
/** When it was first heard, in seconds from `t`; null: not yet. */
const heardAfter = (what: string, t: number) => { const h = heard.find((x) => x.what === what); return h ? Math.round((h.at - t) / SEC) : null; };
/** Time goes by. `most` — how many lines' sockets were up at once; `twoFor` — for how long, at a stretch, there was more than one line's. */
async function pass(ms: number) {
  let run = 0;
  for (let t = 0; t < ms; t += 100) { await vi.advanceTimersByTimeAsync(100); const n = open().length; most = Math.max(most, n); run = n > all().length ? run + 100 : 0; twoFor = Math.max(twoFor, run); }
}
const start = (waitMs?: number) => { line = keepLine(Object.keys(relays).map((n) => `wss://${n}.test`), { kinds: [30078] }, (e) => { heard.push({ what: e.content, at: Date.now() }); }, 'live', waitMs); };
const network = (up: boolean) => { for (const r of all()) r.reach = up ? 10 : null; };
/** The line dies without a word: nothing more comes by it, and nobody says so (a change of network). */
const dies = () => { for (const s of sockets) s.dead = true; };

describe('⭐ THE LINE COMES BACK', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(T); vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubGlobal('WebSocket', Socket); useWebSocketImplementation(Socket);
    relays = Object.fromEntries(['a', 'b', 'c'].map((n) => [n, { kept: [], reach: 10, mute: false, answers: 10 }])); sockets = []; heard = []; line = null; most = 0; twoFor = 0;
  });
  afterEach(() => { line?.close(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('⭐ THE LINE COMES BACK, HUNG UP — every relay hangs up and can\'t be reached: it is opened again after 5, 15 and 30 s, then every 60; what was sent meanwhile shows then. One relay of three hanging up is no such thing. A line that stood a minute starts the count over; one hung up on each time doesn\'t', async () => {
    // Mutations: never opened again → red: a window left in front hears nothing more; at one pace → red; the count kept → red, the second time; started over each time → red, the last
    start(); await pass(2 * MIN); sockets[0].hungUp(); let t = Date.now(); await pass(MIN);
    expect(openings(t), 'HUNG UP by one of three').toEqual([]); expect((sent('one'), await pass(SEC), heardAfter('one', t)), 'HUNG UP the other two').toBe(60);
    network(false); for (const s of sockets) s.hungUp(); t = Date.now(); await pass(30 * SEC); sent('meanwhile'); await pass(4 * MIN + 45 * SEC);
    expect(openings(t), 'HUNG UP by all').toEqual([5, 20, 50, 110, 170, 230, 290]);
    network(true); t = Date.now(); await pass(MIN); expect(heardAfter('meanwhile', t), 'HUNG UP back').toBe(35);
    await pass(MIN); for (const s of sockets) s.hungUp(); t = Date.now(); await pass(10 * SEC); expect(openings(t), 'HUNG UP again, after a line that stood').toEqual([5]);
    for (let i = 0; i < 4; i++) { await pass(100); for (const s of sockets) s.hungUp(); t = Date.now(); await pass(70 * SEC); expect(openings(t)[0], `HUNG UP on each new one, ${i + 1}`).toBe([15, 30, 60, 60][i]); }
  });

  it('⭐ THE LINE COMES BACK, DEAD WITHOUT A WORD — nobody hangs up, and nothing comes: the entry shows within five minutes, asked for from before that line\'s opening; and what came by a line that stood isn\'t asked for for ever', async () => {
    // Mutations: no renewal → red: never; asked from the new line's own opening → red: what the dead one missed is never told
    start(); await pass(20 * SEC); sent('first'); await pass(10 * SEC); dies(); sent('entry'); const t = Date.now(); await pass(5 * MIN);
    expect([heardAfter('first', T), heardAfter('entry', t)], 'DEAD WITHOUT A WORD').toEqual([20, 270]);
    await pass(20 * MIN); const since = [...sockets.at(-1)!.subs.values()][0].since! - T / SEC;
    expect([openings(T).slice(0, 5), since], 'DEAD WITHOUT A WORD the renewals, and what the last one asks for: from twenty minutes before the one it follows').toEqual([[300, 600, 900, 1200, 1500], 1200 - 20 * 60]);
  });

  it('⭐ THE LINE COMES BACK, RENEWED WITH NO NETWORK — the line dead, an entry logged elsewhere, and no relay to be had as the line is renewed: what was sent since the last line that reached a relay is asked for all the same, a minute or an hour on', async () => {
    // Mutation: the time it asks from moved on by a line that reached nobody → red: the entry never shows
    for (const away of [MIN, 60 * MIN]) {
      sockets = []; heard = []; for (const r of all()) r.kept = []; network(true); start(); await pass(MIN); dies(); sent('entry'); await pass(3 * MIN);
      network(false); await pass(MIN + away); expect(heard, 'NO NETWORK premise: renewed, and nobody reached').toEqual([]); expect(openings(T).length, 'NO NETWORK premise').toBeGreaterThan(1);
      network(true); await pass(MIN); expect(heard.some((x) => x.what === 'entry'), `NO NETWORK away for ${away / MIN} min: it shows within a minute of the network's return`).toBe(true); line!.close();
    }
  });

  it('⭐ THE LINE COMES BACK, OPENED WITH NO NETWORK — an entry logged elsewhere an hour before, and no relay to be had as the app is opened, for the sync beside the line either: once one is there the line asks for all there is, and it shows within a minute. After that, for what is new alone', async () => {
    // Mutation: asked from the first line\'s opening, though that one reached nobody → red: it never shows, till the app is opened again
    for (const away of [3 * SEC, 10 * MIN]) {
      sockets = []; heard = []; for (const r of all()) r.kept = []; sent('an hour before'); await pass(60 * MIN); network(false); const t = Date.now(); start(); await pass(away); network(true); await pass(MIN);
      expect((heardAfter('an hour before', t) ?? Infinity) * SEC, `OPENED WITH NO NETWORK for ${away / SEC} s`).toBeLessThan(away + MIN + 1); await pass(20 * MIN);
      expect([...sockets.at(-1)!.subs.values()][0].since! - t / SEC, 'OPENED WITH NO NETWORK what it asks for after').toBeGreaterThan(-20 * 60); line!.close();
    }
  });

  it('⭐ THE LINE COMES BACK, A CLOCK THAT RUNS BEHIND — what another device sends bears that device\'s own time: from one whose clock is as much as twenty minutes behind, it shows within five, at whatever moment of a line\'s life it is sent. The first line of all asks from a minute before: the sync beside it reads the rest', async () => {
    // Mutation: a line opened afresh asks from a minute before too → red: from six minutes on it falls between the two, and never shows
    start(); const late: [string, number][] = []; await pass(SEC); expect([...sockets[0].subs.values()][0].since! - T / SEC, 'BEHIND the first line of all').toBe(-60);
    for (const behind of [0, 3, 6, 8, 12, 20]) for (let i = 0; i < 4; i++) { await pass(97 * SEC); const what = `${behind} min behind, ${i}`; late.push([what, Date.now()]); sent(what, all(), behind * MIN); }
    await pass(6 * MIN); expect(late.filter(([what, t]) => (heardAfter(what, t) ?? Infinity) > 5 * 60 + 1).map(([what]) => what), 'BEHIND never shown, or later than that').toEqual([]);
  });

  it('⭐ THE LINE COMES BACK, ONE RELAY OF THREE — the line dead, an entry on the two others, and those two out of reach for half an hour: a line that reached a single relay hasn\'t asked for it, and leaves the question to the next. With one relay on the list, or two, one is enough', async () => {
    // Mutations: moved on by a line that reached one of three → red: the entry never shows; never moved on with a single relay on the list → red: every line asks from the first one's opening, for as long as the app is open
    start(); await pass(MIN); dies(); sent('entry', [relays.b, relays.c]); relays.b.reach = relays.c.reach = null; await pass(30 * MIN);
    expect([openings(T).length, open().length, heard], 'ONE RELAY OF THREE premise: renewed, one relay reached').toEqual([6, 1, []]);
    network(true); await pass(5 * MIN); expect(heard.some((x) => x.what === 'entry'), 'ONE RELAY OF THREE the next one asks for it').toBe(true); line!.close();
    for (const n of [1, 2]) {
      relays = Object.fromEntries(['a', 'b'].slice(0, n).map((name) => [name, { kept: [], reach: 10, mute: false, answers: 10 }])); if (n === 2) relays.b.reach = null;
      sockets = []; const t = Date.now(); start(); await pass(20 * MIN + SEC); expect([...sockets.filter((s) => s.subs.size).at(-1)!.subs.values()][0].since! - t / SEC, `ONE RELAY OF THREE ${n} on the list`).toBe(15 * 60 - 20 * 60); line!.close();
    }
  });

  it('⭐ THE LINE COMES BACK, TWO FOR SECONDS AT MOST — the old line stays until the new one\'s question has ended: what is sent in that moment comes at once, by the old one; then it goes, though a relay says nothing, can\'t be reached, or takes its time. An hour on, no socket is left behind', async () => {
    // Mutations: the old one hung up as the new one is begun → red, the first; never hung up → red, the count; a socket that opens after the pool gave up on it left open → red, the last: one more each time
    start(); await pass(MIN); for (const r of all()) Object.assign(r, { reach: 2 * SEC, answers: 2 * SEC }); await pass(4 * MIN + 500); expect(open().length, 'TWO FOR SECONDS premise: the new one is being opened').toBe(6);
    const t = Date.now(); sent('just then'); await pass(SEC); expect(heardAfter('just then', t), 'TWO FOR SECONDS what is sent just then comes by the old one').toBe(0);
    await pass(10 * SEC); expect(open().length, 'TWO FOR SECONDS then it is gone').toBe(3);
    Object.assign(relays.a, { mute: true }); Object.assign(relays.b, { reach: null }); Object.assign(relays.c, { reach: 4 * SEC, answers: 10 }); relays.d = { kept: [], reach: 10, mute: false, answers: 10 }; line!.close(); await pass(SEC); most = twoFor = 0; sockets = []; start();
    await pass(62 * MIN); expect([most <= 8, twoFor < 20 * SEC], `TWO FOR SECONDS at most (${most} sockets, ${twoFor} ms)`).toEqual([true, true]);
    expect(open().length, 'TWO FOR SECONDS an hour on: one line\'s sockets, and no other').toBeLessThanOrEqual(3);
  });

  it('⭐ THE LINE COMES BACK, IN FRONT ONLY — closed, in the middle of a renewal or between two tries, it is closed for good, a socket still being reached with it. In front again or the network back (`again`): opened afresh at once; not one that is under a minute old', async () => {
    // Mutations: a timer left running as it is closed → red: a line on an app that is put away; a socket still being reached left to open → red; `again` ignored while it waits to be tried → red; opened at every click → red
    start(); await pass(30 * SEC); line!.again(); await pass(SEC); expect(sockets.length, 'IN FRONT ONLY under a minute old').toBe(3);
    await pass(MIN); line!.again(); await pass(SEC); expect([sockets.length, open().length], 'IN FRONT ONLY afresh').toEqual([6, 3]);
    network(false); for (const s of sockets) s.hungUp(); await pass(3 * MIN); network(true); let t = Date.now(); line!.again(); await pass(100); expect(openings(t - 1), 'IN FRONT ONLY the network is back: at once').toEqual([0]);
    for (const r of all()) r.reach = 2 * SEC; await pass(5 * MIN - 100 + 500); expect(open().length, 'IN FRONT ONLY premise: in the middle of a renewal').toBe(6);
    line!.close(); t = Date.now(); await pass(60 * MIN); expect([openings(t), open().length], 'IN FRONT ONLY closed in a renewal').toEqual([[], 0]);
    network(true); start(); await pass(MIN); network(false); for (const s of sockets) s.hungUp(); await pass(2 * SEC); line!.close(); line!.again(); t = Date.now(); await pass(60 * MIN);
    expect([openings(t), open().length], 'IN FRONT ONLY closed between two tries').toEqual([[], 0]);
  });
});
