// Sharing (BL74, call 3; spec `pbloc-spec-sharing-v1`) — what a relay SAID, told apart from what the pool reports: nostr-tools' own pool, on
// sockets in this process (no host is reached). The pool gives back nothing for a relay that holds nothing, one that refuses the question
// and one that never answers; askRelays says which of them have not answered, and what each of the others holds. One invented key signs the copies.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { finalizeEvent } from 'nostr-tools/pure';
import { askRelays } from '../askRelays';

const signed = (d: string, second = 0) => finalizeEvent({ kind: 30078, created_at: 1_780_000_000 + second, tags: [['d', d]], content: '["EOSE"]' }, new Uint8Array(32).fill(7));
const copy = signed('x'), other = signed('y');
type Say = (message: unknown[], after?: number) => void;
/** What each relay does with the question, and how long it takes to be reached; one that isn't here can't be. */
type Way = ((say: Say, id: string, cut: () => void) => void) & { opens?: number };
let relays: Record<string, Way> = {};
class Socket extends EventTarget {
  static OPEN = 1; static made: Socket[] = []; readyState = 0; url: string;
  onopen: (() => void) | null = null; onmessage: ((m: { data: string }) => void) | null = null; onclose: ((e: object) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) {
    super(); this.url = url; Socket.made.push(this);
    setTimeout(() => {
      if (this.readyState === 3) return;   // closed while it was being reached: it never opens, as a browser's doesn't
      if (!relays[this.name()]) { this.readyState = 3; this.onerror?.(); return; }
      this.readyState = 1; this.dispatchEvent(new Event('open')); this.onopen?.();
    }, relays[this.name()]?.opens ?? 10);
  }
  name() { return new URL(this.url).hostname.split('.')[0]; }
  send(raw: string) {
    const [what, id] = JSON.parse(raw) as [string, string];
    const say: Say = (m, after = 10) => { setTimeout(() => { if (this.readyState !== 1) return; const data = JSON.stringify(m); this.dispatchEvent(new MessageEvent('message', { data })); this.onmessage?.({ data }); }, after); };
    if (what === 'REQ') relays[this.name()](say, id, () => { this.readyState = 3; this.onclose?.({}); });
  }
  close() { this.readyState = 3; setTimeout(() => this.onclose?.({}), 1); }
}
const HOLDS_NONE: Way = (say, id) => say(['EOSE', id]);
const HOLDS_IT: Way = (say, id) => { say(['EVENT', id, copy]); say(['EOSE', id]); };
const REFUSES: Way = (say, id) => say(['CLOSED', id, 'rate-limited: slow down']);
const NEVER_ANSWERS: Way = () => {};
const LATE: Way = (say, id) => { say(['EVENT', id, copy], 6000); say(['EOSE', id], 6001); };
const A_SECOND_LATER: Way = (say, id) => { say(['EVENT', id, copy], 1200); say(['EOSE', id], 1201); };
const SHOWS_AND_STOPS: Way = (say, id) => say(['EVENT', id, copy]);
const SHOWS_ANOTHER_AND_STOPS: Way = (say, id) => say(['EVENT', id, other]);
const SHOWS_IT_FORGED: Way = (say, id) => say(['EVENT', id, { ...copy, content: 'forged' }]);
const HANGS_UP: Way = (_say, _id, cut) => { setTimeout(cut, 20); };
const SLOW_TO_REACH: Way = Object.assign((say: Say, id: string) => HOLDS_IT(say, id, () => {}), { opens: 5000 });

describe('⭐ askRelays — a relay that has neither said it is done nor shown the copy has not answered', () => {
  beforeEach(() => { vi.stubGlobal('WebSocket', Socket); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  /** [how many copies, who is silent, was any there]. The names are asked as the app keeps them: no slash at the end. */
  const ask = async (there: typeof relays, names = Object.keys(there), maxWait?: number, sleeps?: { after: number; ms: number }) => {
    relays = there;
    const asked = askRelays(names.map((n) => `wss://${n}.test`), { kinds: [30078], '#d': ['x', 'y'] }, 'x', maxWait);
    if (sleeps) { await vi.advanceTimersByTimeAsync(sleeps.after); vi.setSystemTime(Date.now() + sleeps.ms); }   // the timers stand still, the clock on the wall doesn't
    await vi.advanceTimersByTimeAsync(20_000);
    const { events, silent, reached } = await asked;
    return [events.length, silent.map((u) => u.slice(6, -5)), reached];
  };

  it('⭐ SAID, NOT SILENT — it holds none, it holds the copy, it shows the copy and says no more: it has answered; it refuses the question, never answers, is too late, shows something else and stops, or a copy that is no copy, hangs up, is not reached in time, or not there: it has not', async () => {
    // Mutations: a refusal heard as an answer → red; whoever is reached counted as having answered → red; "EOSE" inside a copy heard as the relay's own word → red; any event for the one asked about → red; a forged one counted → red
    const table = { HOLDS_NONE, HOLDS_IT, REFUSES, NEVER_ANSWERS, LATE, SHOWS_AND_STOPS, SHOWS_ANOTHER_AND_STOPS, SHOWS_IT_FORGED, HANGS_UP, SLOW_TO_REACH }, got: Record<string, unknown> = { NOT_THERE: await ask({}, ['a']) };
    for (const [name, a] of Object.entries(table)) got[name] = await ask({ a });
    expect(got, 'SAID, NOT SILENT [copies, silent, reached]').toEqual({
      HOLDS_NONE: [0, [], true], HOLDS_IT: [1, [], true],
      SHOWS_AND_STOPS: [1, [], true], SHOWS_ANOTHER_AND_STOPS: [1, ['a'], true], SHOWS_IT_FORGED: [0, ['a'], true],
      REFUSES: [0, ['a'], true], NEVER_ANSWERS: [0, ['a'], true], LATE: [0, ['a'], true], HANGS_UP: [0, ['a'], true],
      SLOW_TO_REACH: [0, ['a'], false], NOT_THERE: [0, ['a'], false],
    });
  });

  it('⭐ SAID EACH ON ITS OWN — of several, those that have not; given longer, the late one and the one slow to reach have', async () => {
    // Mutations: one that has answered speaks for all → red; the longer time not passed on → red
    expect(await ask({ a: HOLDS_NONE, b: REFUSES }, ['a', 'b', 'c']), 'SAID EACH ON ITS OWN').toEqual([0, ['b', 'c'], true]);
    expect(await ask({ a: HOLDS_NONE, b: HOLDS_NONE, c: HOLDS_IT }), 'SAID EACH ON ITS OWN all three').toEqual([1, [], true]);
    expect([await ask({ a: HOLDS_NONE, b: LATE, c: SLOW_TO_REACH }), await ask({ b: LATE, c: SLOW_TO_REACH }, ['b', 'c'], 12_000)], 'SAID EACH ON ITS OWN given longer').toEqual([[0, ['b', 'c'], true], [1, [], true]]);
  });

  it('⭐ EACH RELAY\'S OWN — of the copy asked about, what each relay holds as the asking ends, the newest first: one replaced while the question was open is not held any more; a relay that keeps every old one holds its newest; two that hold the same hold one', async () => {
    // Mutations: the first a relay shows taken for what it holds → red; every copy shown → red; the newest alone → red
    const [v1, v2, v3] = [1, 2, 3].map((n) => signed('x', n)), shows = (...them: [typeof v1, number?][]): Way => (say, id) => { say(['EOSE', id]); for (const [e, after] of them) say(['EVENT', id, e], after); };
    const held = async (there: typeof relays) => { relays = there; const asked = askRelays(Object.keys(there).map((n) => `wss://${n}.test`), { kinds: [30078], '#d': ['x', 'y'] }, 'x'); await vi.advanceTimersByTimeAsync(20_000); const r = await asked; return [r.copies.map((e) => [v1, v2, v3].findIndex((v) => v.id === e.id) + 1), r.silent.length]; };
    expect(await held({ a: shows([v1]), b: shows([v2]), c: HOLDS_NONE, d: shows([other]), e: NEVER_ANSWERS }), 'EACH RELAY\'S OWN one from each').toEqual([[2, 1], 1]);
    expect(await held({ a: shows([v1], [v3, 2000]), b: shows([v2]), c: NEVER_ANSWERS }), 'EACH RELAY\'S OWN replaced meanwhile').toEqual([[3, 2], 1]);
    expect(await held({ a: shows([v3], [v2], [v1]), b: shows([v1]), c: NEVER_ANSWERS }), 'EACH RELAY\'S OWN one that keeps them all').toEqual([[3, 1], 1]);
    expect(await held({ a: shows([v2]), b: shows([v2]), c: NEVER_ANSWERS }), 'EACH RELAY\'S OWN the same').toEqual([[2], 1]);
  });

  it('⭐ OF ONE SECOND — of two copies with one date the one with the lower id is the newer, as the relays themselves have it', async () => {
    // Mutation: the higher → red: the copy a relay will not keep is taken for the last word
    const two = ['a', 'b'].map((c) => finalizeEvent({ kind: 30078, created_at: 1_780_000_009, tags: [['d', 'x']], content: c }, new Uint8Array(32).fill(7))), [low, high] = two[0].id < two[1].id ? two : [two[1], two[0]];
    const one = (e: typeof low): Way => (say, id) => { say(['EVENT', id, e]); say(['EOSE', id]); };
    for (const there of [{ a: one(low), b: one(high) }, { a: one(high), b: one(low) }] as (typeof relays)[]) {
      relays = there; const asked = askRelays(['wss://a.test', 'wss://b.test'], { kinds: [30078], '#d': ['x'] }, 'x'); await vi.advanceTimersByTimeAsync(20_000);
      expect((await asked).copies.map((e) => e.id), 'OF ONE SECOND').toEqual([low.id, high.id]);
    }
  });

  it('⭐ NOT WAITED FOR AGAIN — a relay that did not answer a moment ago: once those that did are done it has a third of a second more, and the rest go on without it, whether it is there and says nothing or can\'t be reached; one back in time is heard. Asked of all, each has its full time', async () => {
    // Mutations: no end to it → red: every look waits seconds for one dead relay, and a change to the sharing list with it; at once → red, the one a little slower; hung up on by those that said nothing yet → red
    const took = async (there: typeof relays, names: string[], soon?: string[]) => {
      relays = there; const from = Date.now(); let at = 0;
      const asked = askRelays(names.map((n) => `wss://${n}.test`), { kinds: [30078], '#d': ['x'] }, 'x', undefined, soon?.map((n) => `wss://${n}.test`)); void asked.then(() => { at = Date.now() - from; });
      await vi.advanceTimersByTimeAsync(20_000); const r = await asked; return [r.copies.length, r.silent.map((u) => u.slice(6, -5)), at < 1000];
    };
    const HANGS: Way = Object.assign(() => {}, { opens: 1e9 }), A_LITTLE_LATER: Way = (say, id) => { say(['EVENT', id, signed('x', 5)], 200); say(['EOSE', id], 201); };
    expect(await took({ a: HOLDS_IT, b: HOLDS_IT, c: NEVER_ANSWERS }, ['a', 'b', 'c'], ['a', 'b']), 'NOT WAITED FOR AGAIN says nothing').toEqual([1, ['c'], true]);
    expect(await took({ a: HOLDS_IT, b: HOLDS_IT, c: HANGS }, ['a', 'b', 'c'], ['a', 'b']), 'NOT WAITED FOR AGAIN not reached').toEqual([1, ['c'], true]);
    expect(await took({ a: HOLDS_IT, b: HOLDS_IT, c: A_LITTLE_LATER }, ['a', 'b', 'c'], ['a', 'b']), 'NOT WAITED FOR AGAIN back in time').toEqual([2, [], true]);
    expect(await took({ a: HOLDS_IT, b: NEVER_ANSWERS, c: HOLDS_NONE }, ['a', 'b', 'c'], ['a', 'b']), 'NOT WAITED FOR AGAIN one of those waited for is silent now').toEqual([1, ['b'], false]);
    expect(await took({ a: HOLDS_IT, b: HOLDS_IT, c: NEVER_ANSWERS }, ['a', 'b', 'c']), 'NOT WAITED FOR AGAIN asked of all').toEqual([1, ['c'], false]);
  });

  it('⭐ PUT AWAY — a phone put away while the question is out, and taken up hours later, or seconds: what one relay had said by then is as old as that, and no answer. A page busy for a moment has slept through nothing', async () => {
    // Mutations: the time on the wall not looked at → red: the morning's copy, taken for the evening's; hours alone noticed → red: put away for four seconds, a plan another device sent in them is written over; every late beat taken for a sleep → red; no look at the clock once the answer is in → red, the last: it can come before the beat does
    const hours = { after: 1000, ms: 6 * 3600_000 }, seconds = { after: 1000, ms: 4_000 }, busy = { after: 1000, ms: 1_500 }, setBack = { after: 1000, ms: -60_000 };
    const two = (sleeps?: typeof hours, maxWait?: number) => ask({ a: HOLDS_IT, b: NEVER_ANSWERS }, ['a', 'b'], maxWait, sleeps), heard = [1, ['b'], true], nothing = [0, ['a', 'b'], true];
    expect([await two(), await two(hours), await two(seconds), await two(setBack), await two(busy)], 'PUT AWAY').toEqual([heard, nothing, nothing, nothing, heard]);
    expect([await ask({ a: HOLDS_IT, b: SLOW_TO_REACH, c: NEVER_ANSWERS }, ['a', 'b', 'c'], 12_000), await two(hours, 12_000), await two(seconds, 12_000), await two(busy, 12_000)], 'PUT AWAY given longer').toEqual([[1, ['c'], true], nothing, nothing, heard]);
    expect([await ask({ a: A_SECOND_LATER }), await ask({ a: A_SECOND_LATER }, ['a'], undefined, seconds)], 'PUT AWAY its answer the first thing heard').toEqual([[1, [], true], [0, ['a'], true]]);
  });

  it('⭐ WHAT IT HAD HEARD (BL96) — put away in the middle: all that was shown by then is handed over apart, and the answer says no more for it: no event, no copy, all of them silent. Awake, there is none', async () => {
    // Mutations: not handed over → red: the removal of a viewer, heard and lost (viewerCopy's REMOVED, THEN PUT AWAY); among the events or the copies → red: sharing would take the morning's copy for the evening's; the first of them alone → red; always there → red
    const heard = async (there: typeof relays, sleeps: boolean) => {
      relays = there; const asked = askRelays(['wss://a.test', 'wss://b.test'], { kinds: [30078], '#d': ['x'] }, 'x');
      await vi.advanceTimersByTimeAsync(1000); if (sleeps) vi.setSystemTime(Date.now() + 6 * 3600_000); await vi.advanceTimersByTimeAsync(20_000);
      const r = await asked; return [r.events.length, r.copies.length, r.silent.length, r.heard?.map((e) => e.id)];
    };
    expect([await heard({ a: HOLDS_IT, b: NEVER_ANSWERS }, true), await heard({ a: HOLDS_NONE, b: NEVER_ANSWERS }, true), await heard({ a: HOLDS_IT, b: NEVER_ANSWERS }, false)], 'WHAT IT HAD HEARD').toEqual([[0, 0, 2, [copy.id]], [0, 0, 2, []], [1, 1, 1, undefined]]);
    const newer = signed('x', 5), NEWER: Way = (say, id) => say(['EVENT', id, newer], 200);
    const [events, copies, silent, both] = await heard({ a: HOLDS_IT, b: NEWER }, true); expect([events, copies, silent, [...both as string[]].sort()], 'WHAT IT HAD HEARD from two').toEqual([0, 0, 2, [copy.id, newer.id].sort()]);
  });

  it('⭐ TOLD AS IT COMES (BL96) — who asks to be told hears of an event the moment one relay has shown it, with the others still asked; never of one that is forged, or that was not asked for. The answer is the same as without', async () => {
    // Mutations: told at the end → red; before the signature is looked at → red: any relay could show a viewer a "removal"; whatever comes → red
    const NOT_ASKED_FOR: Way = (say, id) => { say(['EVENT', id, signed('z')]); say(['EOSE', id]); };
    relays = { a: HOLDS_IT, b: SHOWS_IT_FORGED, c: NOT_ASKED_FOR, d: NEVER_ANSWERS }; const told: string[] = [];
    const names = Object.keys(relays).map((n) => `wss://${n}.test`), filter = { kinds: [30078], '#d': ['x', 'y'] }, asked = askRelays(names, filter, 'x', undefined, undefined, (e) => { told.push(e.id); });
    const says = (r: Awaited<typeof asked>) => [r.events.map((e) => e.id), r.copies.map((e) => e.id), r.silent, r.reached];
    await vi.advanceTimersByTimeAsync(100); const early = [...told]; await vi.advanceTimersByTimeAsync(20_000); const r = await asked, plain = askRelays(names, filter, 'x'); await vi.advanceTimersByTimeAsync(20_000);
    expect([early, told.length, says(r)], 'TOLD AS IT COMES').toEqual([[copy.id], 1, says(await plain)]);
    relays = { a: SHOWS_IT_FORGED, b: NOT_ASKED_FOR }; const none: string[] = [], other_ = askRelays(names.slice(0, 2), filter, 'x', undefined, undefined, (e) => { none.push(e.id); }); await vi.advanceTimersByTimeAsync(20_000);
    expect([none, (await other_).events.length], 'TOLD AS IT COMES neither forged nor unasked').toEqual([[], 0]);
  });

  it('⭐ NOTHING LEFT OPEN (BL96) — once an ask has ended not one of its sockets is open, nor opens later: the relay the pool gave up on while it was still being reached, the one that never answers, the one that has all along; asked for longer, and put away in the middle too', async () => {
    // Mutation: the end closes what the pool still knows of, no more → red: on a slow line each ask leaves a socket that opens after it and stays open; a viewer's phone asks once a minute (BL96's ladder), and in an hour a relay has some two hundred of them
    const SLOWER: Way = Object.assign(() => {}, { opens: 15_000 }), left = async (there: typeof relays, maxWait?: number, sleeps?: { after: number; ms: number }) => { Socket.made = []; await ask(there, undefined, maxWait, sleeps); await vi.advanceTimersByTimeAsync(60_000); return [Socket.made.length, Socket.made.filter((s) => s.readyState !== 3).map((s) => s.name())]; };
    const all = { a: HOLDS_IT, b: NEVER_ANSWERS, c: SLOW_TO_REACH, d: SLOWER };
    expect([await left(all), await left({ c: SLOW_TO_REACH }), await left(all, 12_000), await left(all, undefined, { after: 1000, ms: 6 * 3600_000 })], 'NOTHING LEFT OPEN').toEqual([[4, []], [1, []], [4, []], [4, []]]);
  });
});
