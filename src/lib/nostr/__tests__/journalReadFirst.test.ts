// Batch 3b (BL101; spec `pbloc-spec-batch-3b-v1`, rules 1–3) — THE READ, THEN THE WRITE, through the sync itself. The journal is a set of replaceable
// events: sent by a device that had not heard the last entry, it stood in for the newer one, and an entry the other device called sent was gone from every
// relay (the hunt's B1, G1, G2). Here: one owner key, its devices opened in turn (each a fresh module graph on what the device had stored, as a reload is),
// and three relays, each with a store of its own. `cut` — what does not get through from one: a question that asks for it runs out of time there. `takes` —
// does it take what it is sent? What another device did meanwhile is put on the relays as it left them (`held`, `put`). The real store, pull, merge and
// sends; askRelays' own word for word is askRelays.test.ts's. No key is made; names, times and figures are invented (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import type { JournalManifest, JournalPage } from '../journalPages';

type Ev = { kind: number; created_at: number; tags: string[][]; content: string; id: string; sig: string; pubkey: string };
/** `does` (Batch 7) — what it does with one event it is sent, by its address: refuses it, says nothing, or says yes and keeps nothing. */
interface Relay { url: string; events: Map<string, Ev>; cut: (dTag: string) => boolean; takes: boolean; does?: (dTag: string) => 'refuses' | 'hangs' | 'forgets' | undefined }
const tag = vi.hoisted(() => ({ is: 'mac' }));   // each device's own name in the plan log
const net = vi.hoisted(() => ({ relays: [] as Relay[], asks: [] as { want: string[]; soon?: string[]; long: boolean }[], sent: [] as Ev[], when: [] as number[], opened: 0, n: 0, live: null as ((ev: Ev) => void) | null }));
const PLAN = 'personal-bloc:plan-events:v1', V1 = 'personal-bloc:records:v1', LIST = 'personal-bloc:records:v2:manifest', page = (key: string) => `personal-bloc:records:v2:${key}`, APRIL = page('2026-04'), MAY = page('2026-05'), JUNE = page('2026-06');
const dOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '';
const at = (url: string) => net.relays.find((r) => r.url === url)!;
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
const shows = (r: Relay, want: string[]) => want.filter((d) => !r.cut(d)).flatMap((d) => r.events.get(d) ?? []);
const once = (events: Ev[]) => [...new Map(events.map((e) => [e.id, e])).values()];
// One question, as askRelays asks it: a relay all of whose answer gets through is done at once; one that is cut off shows the rest and never says that it is
// done. Once the `soon` ones are done the others have 300 ms more; else they have the time given, or the pool's own 4.4 s. What is there as the asking ends is shown.
vi.mock('../askRelays', () => ({
  askRelays: async (urls: string[], filter: { '#d'?: string[] }, about: string, maxWait?: number, soon?: string[]) => {
    const want = filter['#d'] ?? [], done = (url: string) => !want.some(at(url).cut), said = urls.filter(done);
    net.asks.push({ want, soon, long: maxWait !== undefined });
    await wait(said.length === urls.length ? 50 : soon?.every((u) => said.includes(u)) ? 350 : maxWait ?? 4400);
    const events = once(urls.flatMap((u) => shows(at(u), want))), of = (e: Ev) => dOf(e) === about;
    return { events, copies: events.filter(of).sort((a, b) => b.created_at - a.created_at), heldBy: (id: string) => urls.filter((u) => shows(at(u), want).some((e) => e.id === id)).length, silent: urls.filter((u) => !said.includes(u) && !shows(at(u), want).some(of)), reached: true };
  },
}));
vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync(to: string[], filter: { '#d'?: string[] }) { const want = filter['#d'] ?? []; await wait(to.some((u) => want.some(at(u).cut)) ? 4400 : 50); return once(to.flatMap((u) => shows(at(u), want))); }
    publish(to: string[], ev: Ev) {
      net.sent.push(ev); net.when.push(Date.now());
      return to.map(async (url) => {
        const r = at(url), prev = r.events.get(dOf(ev)), does = r.does?.(dOf(ev));
        if (does === 'hangs') return new Promise(() => {}); if (does === 'forgets') return 'ok';
        if (!r.takes || does) throw new Error('blocked: not here');
        if (prev && prev.created_at > ev.created_at) throw new Error('replaced: have newer event');
        if (!prev || ev.created_at > prev.created_at || ev.id < prev.id) r.events.set(dOf(ev), ev);   // (NIP-01: of two in one second the lower id stays)
        return 'ok';
      });
    }
    listConnectionStatus() { return new Map(net.relays.map((r) => [r.url, true])); }
    close() {}
    subscribeMany(_to: string[], _filter: unknown, h: { onevent: (ev: Ev) => void }) { net.live = h.onevent; return { close() {} }; }
  },
}));
vi.mock('../deviceTag', () => ({ getDeviceTag: () => tag.is, getDeviceLabel: () => tag.is }));

type StoreMod = typeof import('../../../store/useStore');
type S = ReturnType<StoreMod['useStore']['getState']>;
let useStore: StoreMod['useStore'], partializeState: StoreMod['partializeState'];
let syncNow: (typeof import('../syncNow'))['syncNow'], pullJournalNow: (typeof import('../sync'))['pullJournalNow'];
const st = () => useStore.getState();
const hand = { takes: 0, asked: [] as { what: string; at: number }[] };   // how long the signer takes over an answer (Batch 7), and what it was asked to send, and when
const signs = async (what: string) => { hand.asked.push({ what, at: Date.now() }); if (hand.takes) await wait(hand.takes); };
const signer = {
  nip44: { decrypt: async (_pk: string, c: string) => { net.opened++; return c; }, encrypt: async (_pk: string, p: string) => { await signs(`seal ${(JSON.parse(p) as { key?: string }).key ?? 'other'}`); return p; } },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => { await signs(`sign ${dOf(e as never).split(':').at(-1)}`); return { ...e, pubkey: 'ownerpk', id: String(++net.n).padStart(8, '0'), sig: 'sig' }; },
};
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, T = new Date(2026, 5, 10, 12).getTime();
let stored: Record<string, unknown> = {}, fresh = 0;   // what each device keeps: the store's own persisted blob
const breath = () => new Promise<void>((done) => { setImmediate(done); });   // (the store's own `import()`s)
/** Time goes by: a tenth of a second at a time, or five seconds, where it is long. */
async function passes(ms: number) { for (let t = 0, step; t < ms; t += step) { step = ms - t > 20 * SEC ? 5 * SEC : 100; await vi.advanceTimersByTimeAsync(step); await breath(); await breath(); } }
async function until<T_>(run: Promise<T_>): Promise<T_> { let over = false; void run.finally(() => { over = true; }); for (let i = 0; i < 1200 && !over; i++) await passes(100); return over ? run : Promise.reject(new Error('it never ended')); }
const sync = () => until(syncNow({} as never));
/** The app is opened on a device; it syncs first, unless `synced` is false. */
async function on(device: string, when: number, act: () => unknown = () => {}, { synced = true } = {}) {
  vi.setSystemTime(when); vi.resetModules(); tag.is = device;
  ({ useStore, partializeState } = await import('../../../store/useStore')); ({ syncNow } = await import('../syncNow')); ({ pullJournalNow } = await import('../sync'));
  useStore.setState({ planLoaded: true, ...(stored[device] as object ?? {}), isAuthenticated: true, nostrSigner: signer as never, nostrPubkey: 'ownerpk', nostrSigningMethod: 'local',
    nostrRelays: net.relays.map((r) => r.url), nostrAuthEnabled: true, keyProvenance: null, backupVerifiedAt: null } as never);
  if (synced) await sync();
  await act();
  await passes(3 * SEC);
  stored[device] = JSON.parse(JSON.stringify(partializeState(st()))); vi.clearAllTimers();
}
/** A draw at Strike, logged for that day. `LONG` — a note of eight thousand letters: six such, and the journal is past what records:v1 carries. */
const log = (id: string, day: string, memo = '') => st().addDayEvent({ id, date: day, ts: Date.now(), kind: 'draw', amount: 100, memo } as never);
const LONG = 'a long note, made up. '.repeat(364), may = (n: number) => log(`may-${n}`, `2026-05-0${n + 1}`, LONG), june = (n: number) => log(`june-${n}`, `2026-06-0${n}`, LONG);
const idsOf = (s: S) => s.dayLog.map((e) => e.id).sort(), ids = () => idsOf(st());
/** What the relays hold between them, as a new device reads it. */
async function there(when: number) { net.relays.forEach((r) => { r.cut = () => false; }); const name = `new-${++fresh}`; await on(name, when); return stored[name] as S; }
const held = () => net.relays.map((r) => new Map(r.events)), put = (was: Map<string, Ev>[]) => net.relays.forEach((r, i) => { r.events = new Map(was[i]); });
const cut = (what: (dTag: string) => boolean) => net.relays.forEach((r) => { r.cut = what; });
const eachHas = (dTag: string) => net.relays.map((r) => r.events.get(dTag)?.id);
const list = () => (JSON.parse(net.relays[0].events.get(LIST)!.content) as JournalManifest).pages, listedOfMay = () => Object.entries(list()).filter(([key]) => key.startsWith('2026-05'));
const journalOut = () => net.sent.map(dOf).filter((d) => d.startsWith('personal-bloc:records'));
const askedFor = (dTag: string) => net.asks.filter((a) => a.want.includes(dTag)).length;
/** Not sent, and said so? */
const unsent = () => [st().recordsDirty, st().nostrReconnectNeeded];

describe('⭐ the read, then the write', () => {
  beforeEach(() => {
    stored = {}; fresh = 0; Object.assign(hand, { takes: 0, asked: [] }); Object.assign(net, { asks: [], sent: [], when: [], opened: 0, n: 0, relays: ['one', 'two', 'three'].map((x): Relay => ({ url: `wss://${x}.test`, events: new Map(), cut: () => false, takes: true })) });
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (_how, data) => new Uint8Array(createHash('sha256').update(data as Uint8Array).digest()).buffer);   // the same fingerprints, in no time: a wait here is the relays'
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  /** The Mac and the phone hold one entry. Then the Mac logs one more, and a balance; the phone has not heard. → the relays before those, and after. */
  async function apart() {
    await on('mac', T, () => log('both', '2026-06-08')); await on('phone', T + HOUR);
    const before = held();
    await on('mac', T + 2 * HOUR, () => { log('mac', '2026-06-09'); st().addDayEvent({ id: 'mac-read', date: '2026-06-10', ts: Date.now(), kind: 'balanceReading', reading: { strikeBal: 4000 }, memo: '' } as never); });
    expect((stored.mac as S).recordsDirty, 'premise: the Mac calls them sent').toBe(false);
    return { before, now: held() };
  }
  const ALL = ['both', 'mac', 'mac-read', 'phone'], owes = (s: S) => [s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf];

  it('⭐ LEFT OPEN, THE JOURNAL — a phone in front for hours, its live line gone, while the Mac logs an entry and a balance: what is logged on the phone next goes out with them, not over them', async () => {
    // Mutation: the journal sent without its look → red: the Mac's two are gone from every relay
    const { before, now } = await apart(); put(before);
    await on('phone', T + 3 * HOUR, async () => {
      put(now); vi.setSystemTime(T + 6 * HOUR);
      expect(ids(), 'LEFT OPEN premise: nothing has said so here').toEqual(['both']);
      log('phone', '2026-06-10'); await passes(2 * SEC);
      expect([ids(), owes(st()), ...unsent()], 'LEFT OPEN the phone: the Mac\'s are in, and its own is sent').toEqual([ALL, [4000, '2026-06-10'], false, false]);
    });
    const s = await there(T + 7 * HOUR);
    expect([idsOf(s), owes(s)], 'LEFT OPEN on the relays').toEqual([ALL, [4000, '2026-06-10']]);
  }, 60_000);

  it('⭐ A SILENT NETWORK — the phone is opened where the relays are there and answer nothing: with nothing new here nothing is sent; an entry waits, unsent; once they answer all of it is there. What was not in yet is still known as such', async () => {
    // Mutations: no look → red, the first; silence taken for "there is none" (rule 2) → red, the second: the phone's May goes out over the one with the Mac's entry
    await apart(); cut(() => true); net.sent = [];
    await on('phone', T + 3 * HOUR, async () => {
      await passes(MIN);
      expect([journalOut(), st().recordsDirty], 'A SILENT NETWORK opened: nothing goes, nothing is said to be unsent').toEqual([[], false]);
      log('phone', '2026-06-10'); await passes(MIN);
      expect([journalOut(), ...unsent()], 'A SILENT NETWORK the entry waits, and says so').toEqual([[], true, true]);
      cut(() => false); await sync();
      expect([ids(), ...unsent()], 'A SILENT NETWORK they answer').toEqual([ALL, false, false]);
    });
    expect(idsOf(await there(T + 4 * HOUR)), 'A SILENT NETWORK on the relays').toEqual(ALL);

    stored = {}; net.relays.forEach((r) => { r.events.clear(); }); await twoMonths(); await on('mac', T + 2 * HOUR, () => log('may-mac', '2026-05-20'));
    cut((d) => d === MAY);
    await on('phone', T + 3 * HOUR, async () => {
      cut(() => true); await until(pullJournalNow());   // …then not a word, when the live line asks
      cut(() => false); log('may-phone', '2026-05-21'); await passes(2 * SEC);
    });
    expect(idsOf(await there(T + 4 * HOUR)).filter((id) => id.startsWith('may')), 'A SILENT NETWORK a month not in yet, then silence: it is read before it is written').toEqual(['may-1', 'may-2', 'may-3', 'may-mac', 'may-phone']);
  }, 60_000);

  it('⭐ TOO FEW ANSWERED — "sent" is two relays\' yes: of three, one alone may be the one that missed the last entry, and any two hold it between them. One answers: the entry waits. Two: it goes, merged. Of two relays, one is enough', async () => {
    // Mutations: one is always enough → red, the first: the Mac's are written over; all are waited for → red, the second; two are, whatever the list → red, the third
    const [one, two, three] = net.relays, back = () => net.relays.forEach((r) => { r.cut = () => false; });
    await on('mac', T, () => log('both', '2026-06-08')); await on('phone', T + HOUR);
    three.takes = false; await on('mac', T + 2 * HOUR, () => log('mac', '2026-06-09')); three.takes = true;
    const phone = stored.phone, now = held(); net.sent = [];
    one.cut = two.cut = () => true;
    await on('phone', T + 3 * HOUR, async () => {
      log('phone', '2026-06-10'); await passes(MIN);
      expect([journalOut(), ...unsent()], 'TOO FEW ANSWERED one of three, and it has not heard of the Mac\'s: it waits').toEqual([[], true, true]);
      two.cut = () => false; await sync();
      expect([ids(), ...unsent()], 'TOO FEW ANSWERED two of three: it goes, merged').toEqual([['both', 'mac', 'phone'], false, false]);
    });
    expect(idsOf(await there(T + 4 * HOUR)), 'TOO FEW ANSWERED on the relays').toEqual(['both', 'mac', 'phone']);
    back(); put(now); stored.phone = phone; net.relays = [one, two]; two.cut = () => true;
    await on('phone', T + 5 * HOUR, async () => {
      log('phone', '2026-06-10'); await passes(MIN);
      expect([ids(), ...unsent()], 'TOO FEW ANSWERED of two, one is enough').toEqual([['both', 'mac', 'phone'], false, false]);
    });
  }, 60_000);

  /** Three long entries in May and three in June, on the Mac and the phone: past what records:v1 carries, which says so. */
  async function twoMonths() { await on('mac', T, () => { [1, 2, 3].forEach(may); [1, 2, 3].forEach(june); }); await on('phone', T + HOUR); }

  it('⭐ A MONTH NOT IN YET — on a weak line the list comes in and May\'s page doesn\'t: what came in is merged, June goes out, and May is never written over: it is still listed as it stood, and an entry for it waits, unsent, till the page is in', async () => {
    // Mutations: this device's own page of the month is sent all the same → red (the Mac's entry in May is gone); the month left off the list → red
    await twoMonths();
    await on('mac', T + 2 * HOUR, () => { log('may-mac', '2026-05-20'); log('june-mac', '2026-06-09'); });
    const was = [eachHas(MAY), list()['2026-05'], eachHas(V1)]; cut((d) => d === MAY);
    await on('phone', T + 3 * HOUR, async () => {
      expect([ids().includes('june-mac'), ids().includes('may-mac'), st().recordsDirty], 'A MONTH NOT IN YET what came in is merged').toEqual([true, false, false]);
      log('may-phone', '2026-05-21'); await passes(MIN); log('june-phone', '2026-06-10'); await passes(MIN);
      expect([eachHas(MAY), list()['2026-05'], eachHas(V1)], 'A MONTH NOT IN YET not written over, listed as it stood, records:v1 left alone').toEqual(was);
      expect([net.relays[0].events.get(JUNE)!.content.includes('june-phone'), ...unsent()], 'A MONTH NOT IN YET June goes; May\'s entry is not sent, and Reconnect would not help').toEqual([true, true, false]);
      cut(() => false); await sync();
      expect([ids().includes('may-mac'), ...unsent()], 'A MONTH NOT IN YET its page is in: read, then sent').toEqual([true, false, false]);
    });
    expect(idsOf(await there(T + 4 * HOUR)), 'A MONTH NOT IN YET on the relays').toEqual(['june-1', 'june-2', 'june-3', 'june-mac', 'june-phone', 'may-1', 'may-2', 'may-3', 'may-mac', 'may-phone']);
  }, 60_000);

  it('⭐ A MONTH NOT IN YET, ON TWO PAGES — the whole month waits, both ways round: the first page does not come in, and the app is only opened; the second does not, and an entry early in that month is logged', async () => {
    // Mutation: the page that did not come in waits, not its month → red, both: the second page is off the list; the first goes out with its last entry pushed onto a second that waits
    await twoMonths(); const six = ['may-1', 'may-2', 'may-3', 'may-4', 'may-5', 'may-6'], ofMay = (s: S) => idsOf(s).filter((id) => id.startsWith('may'));
    await on('mac', T + 2 * HOUR, () => { [4, 5, 6].forEach(may); }); const was = listedOfMay(), now = held(), mac = stored.mac;
    expect(was.map(([key]) => key), 'ON TWO PAGES premise').toEqual(['2026-05', '2026-05.2']);
    cut((d) => d === MAY); await on('phone', T + 3 * HOUR, () => passes(MIN));
    expect(listedOfMay(), 'ON TWO PAGES only opened: both are listed as they stood').toEqual(was);
    expect(ofMay(await there(T + 4 * HOUR)), 'ON TWO PAGES only opened: all six are there').toEqual(six);
    put(now); stored.mac = mac; cut((d) => d === page('2026-05.2'));
    await on('mac', T + 5 * HOUR, async () => {
      log('may-early', '2026-05-01', LONG); await passes(MIN);
      expect([listedOfMay(), ...unsent()], 'ON TWO PAGES an early entry: nothing of May has gone').toEqual([was, true, false]);
    });
    expect(ofMay(await there(T + 6 * HOUR)), 'ON TWO PAGES an early entry: all six are there').toEqual(six);
    await on('mac', T + 7 * HOUR);
    expect(ofMay(await there(T + 8 * HOUR)), 'ON TWO PAGES the line is back').toEqual([...six, 'may-early'].sort());
  }, 60_000);

  it('⭐ A MONTH NOT IN YET, HELD HERE OR NOT — a phone that holds nothing of May, an entry of June on it still unsent: records:v1, which says that the journal has moved, is left alone, at the opening and at the next entry', async () => {
    // Mutations: records:v1 waits only where a page of this device's own does → red, the entry; the send queued by the session's first pull goes out all the same → red, the opening
    await twoMonths(); const was = eachHas(V1); cut(() => true); net.relays.forEach((r) => { r.takes = false; });
    await on('old', T + 2 * HOUR, () => log('june-old', '2026-06-10'), { synced: false });   // out of reach, before its first sync
    expect((stored.old as S).recordsDirty, 'HELD HERE OR NOT premise').toBe(true);
    net.relays.forEach((r) => { r.takes = true; }); cut((d) => d === MAY); net.sent = [];
    await on('old', T + 3 * HOUR, async () => {
      expect([ids(), journalOut(), eachHas(V1), st().recordsDirty], 'HELD HERE OR NOT opened: June is in, its own entry of June is sent, and nothing else').toEqual([['june-1', 'june-2', 'june-3', 'june-old'], [JUNE, LIST], was, false]);
      log('june-next', '2026-06-10'); await passes(MIN);
      expect([eachHas(V1), journalOut().includes(V1), st().recordsDirty], 'HELD HERE OR NOT the next entry').toEqual([was, false, false]);
    });
    expect(idsOf(await there(T + 4 * HOUR)), 'HELD HERE OR NOT on the relays').toEqual(['june-1', 'june-2', 'june-3', 'june-next', 'june-old', 'may-1', 'may-2', 'may-3']);
  }, 60_000);

  it('⭐ A MONTH NOT IN YET, ASKED FOR AGAIN — at once where the pull took something in, and once; then every two minutes for as long as it isn\'t in (Batch 7a: until then at the next pull alone), and no more often, though a page too big to send sits beside it', async () => {
    // Mutations: never at once → red, the first count; at once whatever came → red, the second: asked for again and again; not again by itself → red, both
    await twoMonths(); const phone = stored.phone, before = held();
    await on('mac', T + 2 * HOUR, () => { log('may-mac', '2026-05-20'); log('june-mac', '2026-06-09'); }); const now = held();
    cut((d) => d === MAY); net.asks = [];
    await on('phone', T + 3 * HOUR, async () => {
      await passes(MIN); expect([ids().includes('june-mac'), askedFor(MAY)], 'ASKED FOR AGAIN June\'s was new: the pull\'s question and its second try, and both once more').toEqual([true, 4]);
      await passes(9 * MIN); expect(askedFor(MAY), 'ASKED FOR AGAIN then both every two minutes: four times more in the ten').toBe(12);
      net.asks = []; await until(pullJournalNow()); await passes(MIN); expect(askedFor(MAY), 'ASKED FOR AGAIN nothing new: not at once').toBe(2);
      await passes(9 * MIN); expect(askedFor(MAY), 'ASKED FOR AGAIN nothing new: every two minutes').toBe(10);
    });
    stored.phone = phone; put(before); cut(() => false);
    await on('phone', T + 90 * MIN, () => { log('huge', '2026-04-02', 'a very long note, made up. '.repeat(1700)); });
    put(now); cut((d) => d === MAY);
    await on('phone', T + 6 * HOUR, async () => {
      await passes(4 * MIN); net.asks = []; await until(pullJournalNow()); await passes(MIN); const soon = askedFor(MAY); net.asks = []; await passes(20 * MIN);
      expect([soon, askedFor(MAY)], 'ASKED FOR AGAIN beside a page too big to send: the pull\'s, and the look\'s before the send that is refused; then those four every two minutes and a half, eight times in the twenty').toEqual([4, 32]);
    });
  }, 60_000);

  it('⭐ A MONTH NOT IN YET, AN ENTRY GIVEN A DAY IN IT — on the phone: June\'s page came in, still has it, and waits too, or it would be on no relay; on the Mac: the phone, which has it in June yet, puts it back once at most. (Two devices left open sent June to and fro, some forty events a minute)', async () => {
    // Mutations: June goes without it → red, the first; the months looked through once → red, there too: April; a page the relays have held before goes again → red, the second; it is held back, and not called unsent → red, the second
    const move = (id: string, day: string) => st().updateDayEvent({ ...st().dayLog.find((e) => e.id === id)!, date: day }), days = (s: S) => ['june-1', 'april'].map((id) => s.dayLog.find((e) => e.id === id)?.date);
    await on('mac', T - HOUR, () => log('april', '2026-04-10')); await twoMonths(); const phone = stored.phone, before = held(), all = ['april', 'june-1', 'june-2', 'june-3', 'june-phone', 'may-1', 'may-2', 'may-3'];
    cut((d) => d === MAY);
    await on('phone', T + 2 * HOUR, async () => {
      const stand = () => [eachHas(APRIL), eachHas(JUNE), list()], was = stand();
      move('june-1', '2026-05-20'); move('april', '2026-06-02'); await passes(MIN); log('june-phone', '2026-06-10'); await passes(MIN);
      expect([stand(), ...unsent()], 'GIVEN A DAY IN IT here: June waits with May, and April, whose entry went to June, with June').toEqual([was, true, false]);
      cut(() => false); await sync(); expect(unsent(), 'GIVEN A DAY IN IT here: May is in, and all of it goes').toEqual([false, false]);
    });
    let s = await there(T + 3 * HOUR); expect([idsOf(s), days(s)], 'GIVEN A DAY IN IT here: on the relays').toEqual([all, ['2026-05-20', '2026-06-02']]);

    const { dayLog, monthlyLog } = phone as S, mays = (e: { date: string }) => e.date.startsWith('2026-05');
    stored.phone = { ...(phone as S), dayLog: dayLog.filter((e) => !mays(e)), monthlyLog: monthlyLog.filter((e) => !mays(e)) };   // a phone that holds nothing of May
    put(before); await on('mac', T + 4 * HOUR, () => move('june-1', '2026-05-20')); const now = held(); put(before); cut((d) => d === MAY);
    const { fingerprint } = await import('../journalPages'), heard = async () => { net.sent = []; await until(pullJournalNow()); await passes(2 * MIN); return journalOut().filter((d) => d === JUNE).length; };
    /** The Mac's answer: June as it stands on the relays, without that entry; and the list. */
    const macTakesItOff = async () => {
      const { events } = net.relays[0], e = events.get(JUNE)!, l = events.get(LIST)!, p = JSON.parse(e.content) as JournalPage, m = JSON.parse(l.content) as JournalManifest;
      p.dayLog = p.dayLog.filter((x) => x.id !== 'june-1'); m.pages['2026-06'] = { n: p.entries.length + p.dayLog.length, h: await fingerprint(p) };
      net.relays.forEach((r) => { r.events.set(JUNE, { ...e, id: `${e.id}-mac`, created_at: l.created_at + 1, content: JSON.stringify(p) }); r.events.set(LIST, { ...l, id: `${l.id}-mac`, created_at: l.created_at + 2, content: JSON.stringify(m) }); });
    };
    await on('phone', T + 5 * HOUR, async () => {
      put(now); const once = await heard(); await macTakesItOff();
      expect([once, await heard(), ...unsent()], 'GIVEN A DAY IN IT on the Mac: June goes back once, with what the Mac worked out for that month, then no more; and it is called unsent').toEqual([1, 0, true, false]);
      log('june-phone', '2026-06-10'); await passes(MIN); expect(net.relays[0].events.get(JUNE)!.content.includes('june-phone'), 'GIVEN A DAY IN IT the phone\'s own next entry goes').toBe(true);
      await macTakesItOff(); expect([await heard(), ...unsent()], 'GIVEN A DAY IN IT and no more').toEqual([0, true, false]);
      cut(() => false); await sync(); expect([days(st())[0], ...unsent()], 'GIVEN A DAY IN IT May is in').toEqual(['2026-05-20', false, false]);
    });
    s = await there(T + 6 * HOUR); expect([idsOf(s), days(s)[0]], 'GIVEN A DAY IN IT on the Mac: on the relays').toEqual([all, '2026-05-20']);
  }, 60_000);

  it('⭐ A MONTH THAT IS GONE — all have answered, and no relay has the page any more: this device puts it back', async () => {
    // Mutation: a page that is missing always waits → red: the month is nowhere but here
    await twoMonths(); net.relays.forEach((r) => { r.events.delete(MAY); });
    await on('phone', T + 2 * HOUR);
    expect(idsOf(await there(T + 3 * HOUR)), 'A MONTH THAT IS GONE').toEqual(['june-1', 'june-2', 'june-3', 'may-1', 'may-2', 'may-3']);
  }, 60_000);

  it('⭐ THE VIEWER HEARS OF IT — the phone told its viewer of its balance before the Mac\'s entries reached the relays: the pull that brings them owes the viewer a new copy, and sends it; no entry goes, and no word of the plan', async () => {
    // Mutation: a pull that brings entries owes nothing → red: the viewer keeps the older balance
    await on('mac', T, () => st().addViewerSlot({ index: 1, pubkeyHex: '01'.repeat(32), npub: 'npub1Ben', label: 'Ben', tier: 'trusted', keyVersion: 1 })); await on('phone', T + HOUR);
    const toBen = () => net.sent.filter((e) => dOf(e).endsWith('01'.repeat(32))).map((e) => (JSON.parse(e.content) as { settings: S }).settings.advisorActualBlocBalance);
    await on('mac', T + 2 * HOUR, () => st().addDayEvent({ id: 'mac-read', date: '2026-06-10', ts: Date.now(), kind: 'balanceReading', reading: { strikeBal: 4000 }, memo: '' } as never));
    for (const [road, pull] of [['opened', sync], ['by the live line', async () => { await until(pullJournalNow()); expect(st().viewerCopiesOwed, 'THE VIEWER HEARS OF IT it is owed').toBe(true); await sync(); }]] as const) {
      const phone = stored.phone; net.sent = [];
      await on('phone', T + 3 * HOUR, async () => {
        await pull(); await passes(5 * SEC);
        expect([owes(st()), toBen()], `THE VIEWER HEARS OF IT ${road}`).toEqual([[4000, '2026-06-10'], [4000]]);
        const onRelays = (JSON.parse(net.relays[0].events.get(PLAN)!.content) as { events: S['planEvents'] }).events.map((e) => e.id);
        expect([journalOut(), net.sent.length, st().planEvents.map((e) => e.id), st().planDirty, st().recordsDirty], `THE VIEWER HEARS OF IT ${road}: and nothing else goes; the plan's log is the relays'`).toEqual([[], 1, onRelays, false, false]);
      }, { synced: false });
      stored.phone = phone;
    }
  }, 60_000);

  it('⭐ A RELAY THAT HANGS — one of three never answers: the first entry waits out its time, the next does not wait for it, and opens nothing where nothing is new. After a minute it is asked as the others are; and where too few have answered, every one is given the time', async () => {
    // Mutations: the last look's word not kept → red, the second entry; kept for good → red, after a minute; used for the longer question too → red, the last
    await on('mac', T, () => log('both', '2026-06-08')); const [one, two, three] = net.relays; three.cut = () => true;
    const goes = async (id: string) => { net.sent = []; net.asks = []; net.opened = 0; const from = Date.now(); log(id, '2026-06-10'); while (st().recordsDirty && Date.now() - from < MIN) await passes(100); return Date.now() - from; };
    await on('mac', T + HOUR, async () => {
      await passes(2 * MIN);   // (the opening's own look at the plan has said it too, for a minute)
      expect(await goes('first'), 'A RELAY THAT HANGS the first waits for it').toBeGreaterThan(4400);
      expect([await goes('second') < 1500, net.asks.map((a) => [a.soon, a.long]), net.opened], 'A RELAY THAT HANGS the second does not, and nothing is opened').toEqual([true, [[[one.url, two.url], false]], 0]);
      await passes(MIN);
      expect([await goes('third') > 4400, net.asks.map((a) => a.soon)], 'A RELAY THAT HANGS after a minute it is forgotten').toEqual([true, [undefined]]);
      two.cut = () => true; void goes('fourth'); await passes(20 * SEC);
      expect(net.asks.filter((a) => a.want.includes(LIST)).slice(0, 2).map((a) => [a.soon, a.long]), 'A RELAY THAT HANGS too few: asked once more, and none is hung up on').toEqual([[[one.url, two.url], false], [undefined, true]]);
    });
  }, 60_000);

  // ── Batch 7a (BL105; spec `pbloc-spec-batch-7a-v1`, rules 5 to 7) ──

  /** This, on the first relay alone from now on: the two others answer as ever, and have it no more. `does` — what they do with it when it is sent. */
  const onlyOnOne = (what: string[], does?: ReturnType<NonNullable<Relay['does']>>) => net.relays.slice(1).forEach((r) => { what.forEach((d) => r.events.delete(d)); r.does = (d) => (what.includes(d) ? does : undefined); });
  /** When this was sent, in minutes from `t`, to the nearest tenth. */
  const sentAt = (dTag: string, t: number) => net.sent.flatMap((e, i) => (dOf(e) === dTag ? [Math.round((net.when[i] - t) / (MIN / 10)) / 10] : []));
  const hidden = (is: boolean) => { vi.stubGlobal('document', { visibilityState: is ? 'hidden' : 'visible' }); };

  const DAYS = 24 * HOUR, listNow = () => JSON.parse(net.relays[0].events.get(LIST)!.content) as JournalManifest;
  /** The relays' list as another device sends it: changed so, and newer. */
  const listFrom = (who: string, change: (m: JournalManifest) => void) => { const e = net.relays[0].events.get(LIST)!, m = JSON.parse(e.content) as JournalManifest; change(m); net.relays.forEach((r) => r.events.set(LIST, { ...e, id: `${e.id}-${who}`, created_at: e.created_at + 1, content: JSON.stringify(m) })); };

  it('⭐ AN OLD NOTE IS NO REASON — this device knows of an entry and a month deleted a hundred days ago that the relays\' list doesn\'t name, for an app from before Batch 7a sent it without them: nothing goes for that alone, opened or left open, and nothing is called unsent; the next entry takes them along. A deletion of ten days ago is a reason, as ever', async () => {
    // Mutations: an old note is a reason like any other → red: sent at the opening; and the app from before sends it back without, for good · one that is young isn't → red, the last · left out of the next send too → red
    const at = T - 100 * DAYS;
    for (const [how, make] of [['the pages', twoMonths], ['records:v1 alone, from before the pages', async () => { await on('mac', T, () => log('both', '2026-06-08')); await on('phone', T + HOUR); net.relays.forEach((r) => { [LIST, MAY, JUNE].forEach((d) => r.events.delete(d)); }); }]] as const) {
      stored = {}; net.relays.forEach((r) => { r.events.clear(); }); await make(); const phone = stored.phone as S, was = held();
      stored.phone = { ...phone, deletedDayEvents: { long_gone: at }, deletedMonths: { 40: at } }; net.sent = [];
      await on('phone', T + 2 * HOUR, async () => {
        await passes(HOUR); await sync(); expect([journalOut(), ...unsent(), Object.keys(st().deletedDayEvents)], `AN OLD NOTE IS NO REASON (${how})`).toEqual([[], false, false, ['long_gone']]);
        log('next', '2026-06-10'); await passes(3 * SEC); expect([listNow().dayLogDeletions, listNow().deletions, ...unsent()], `AN OLD NOTE goes along (${how})`).toEqual([{ long_gone: at }, { 40: at }, false, false]);
      });
      stored.phone = { ...phone, deletedDayEvents: { gone: T - 10 * DAYS } }; put(was); net.sent = [];
      await on('phone', T + 2 * HOUR, async () => { await passes(3 * SEC); expect([journalOut().length > 0, listNow().dayLogDeletions], `AN OLD NOTE a young one is a reason (${how})`).toEqual([true, { gone: T - 10 * DAYS }]); });
    }
  }, 60_000);

  it('⭐ AN OLD NOTE IS NO REASON, NOR ONE LET GO OF HERE — four hundred and one deletions, the oldest turning ninety days old by one device\'s clock and not yet by the other\'s, five minutes behind it; and beside an app from before, which lets go of each at ninety days: the two don\'t send the list to and fro while the clocks differ', async () => {
    // Mutations: a note that the relays have, and this device has let go of, is a reason → red, the first · one is old only once it is ninety days old by this device's clock → red, both
    const notes = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`d${i}`, T + 2 * HOUR + 3 * MIN - 90 * DAYS + i * DAYS / 10])), t = T + 2 * HOUR;   // d0 turns ninety days old three minutes from then
    await twoMonths(); const was = held(), phone = stored.phone as S, mac = stored.mac as S;
    stored.phone = { ...phone, deletedDayEvents: notes(401) }; stored.mac = { ...mac, deletedDayEvents: notes(401) }; listFrom('mac', (m) => { m.dayLogDeletions = notes(401); }); net.sent = [];
    for (let n = 0; n < 4; n++) { await on('mac', t + 5 * MIN + n * 5 * SEC); await on('phone', t + n * 5 * SEC); }   // (the Mac's clock is five minutes ahead)
    expect([Object.keys((stored.mac as S).deletedDayEvents).length, Object.keys((stored.phone as S).deletedDayEvents).length], 'LET GO OF HERE premise').toEqual([400, 401]);
    expect(journalOut(), 'LET GO OF HERE new beside new').toEqual([]);
    put(was); stored.phone = { ...phone, deletedDayEvents: notes(1) }; net.sent = [];
    const old = () => listFrom('old', (m) => { m.dayLogDeletions = Object.fromEntries(Object.entries(m.dayLogDeletions).filter(([, at]) => at >= Date.now() + 5 * MIN - 90 * DAYS)); });
    await on('phone', t, async () => { for (let n = 0; n < 10; n++) { old(); await until(pullJournalNow()); await passes(5 * SEC); } expect(journalOut(), 'LET GO OF HERE beside an app from before').toEqual([]); });
  }, 60_000);

  it('⭐ THE BRIDGE IS NO REASON — records:v1, which only apps from before the pages read, stands on the relays as such an app left it, without the Mac\'s entry: this device puts nothing right for that alone, opened or left open; the next entry takes it along. And of two devices one holds an entry too big to send, so that the journal fits in it on the one and not on the other: neither puts it right after the other', async () => {
    // Mutations: a pull that finds it behind repairs it → red, both · it goes out though no page and no list does → red, the second: an app from before the batch puts its own back each time, to and fro for as long as both are open
    await on('mac', T, () => log('both', '2026-06-08')); await on('phone', T + HOUR); const before = net.relays[0].events.get(V1)!;
    await on('mac', T + 2 * HOUR, () => log('mac', '2026-06-09')); const now = net.relays[0].events.get(V1)!, bridge = () => (JSON.parse(net.relays[0].events.get(V1)!.content) as S).dayLog.map((e) => e.id);
    net.relays.forEach((r) => r.events.set(V1, { ...before, id: 'an-old-app', created_at: now.created_at + 60 })); net.sent = [];
    await on('phone', T + 3 * HOUR, async () => {
      await passes(HOUR); await sync(); expect([ids(), bridge(), journalOut(), ...unsent()], 'THE BRIDGE IS NO REASON').toEqual([['both', 'mac'], ['both'], [], false, false]);
      log('phone', '2026-06-10'); await passes(3 * SEC); expect([bridge(), ...unsent()], 'THE BRIDGE goes along').toEqual([['both', 'mac', 'phone'], false, false]);
    });
    await on('mac', T + 5 * HOUR); await on('phone', T + 6 * HOUR, () => { log('huge', '2026-04-02', 'a very long note, made up. '.repeat(1700)); });
    const moved = () => (JSON.parse(net.relays[0].events.get(V1)!.content) as { movedTo?: string }).movedTo, turns: unknown[] = [moved()];
    for (const id of ['mac-2', 'mac-3']) {
      await on('mac', Date.now() + HOUR, () => log(id, '2026-06-10')); turns.push(moved()); net.sent = [];   // (the Mac's own goes along with its entry: the whole journal, as it has it)
      for (let n = 0; n < 2; n++) { await on('phone', Date.now() + HOUR); await on('mac', Date.now() + HOUR); } turns.push(journalOut());
    }
    expect(turns, 'THE BRIDGE beside an entry too big to send: the phone\'s says that the journal has moved; the Mac\'s carries it; and neither answers the other\'s').toEqual([LIST, undefined, [], undefined, []]);
    expect([idsOf(stored.phone as S).filter((id) => /huge|mac-3/.test(id)), idsOf(stored.mac as S).includes('huge')], 'THE BRIDGE premise: the entry is here, and nowhere else').toEqual([['huge', 'mac-3'], false]);
  }, 60_000);

  it('⭐ ON ONE RELAY ALONE, SENT AGAIN — the app is opened, and all three relays answer, but May\'s page, or the list, or both, is on one of them alone: it is sent again at once, and is on all three; nothing else goes, and nothing is called unsent', async () => {
    // Mutations: never sent again → red; left for a minute, a try counted that was never made → red: the session's first pull is not over yet; the rest of the journal sent with it → red
    for (const what of [[MAY], [LIST], [MAY, JUNE, LIST]]) {
      stored = {}; net.relays.forEach((r) => { r.events.clear(); r.does = undefined; }); await twoMonths(); onlyOnOne(what); net.sent = []; net.when = [];
      await on('phone', T + 2 * HOUR, async () => {
        await passes(27 * SEC); expect([what.map((d) => eachHas(d).filter(Boolean).length), journalOut(), ...unsent()], 'SENT AGAIN').toEqual([what.map(() => 3), what, false, false]);
        await passes(HOUR); expect(net.sent.length, 'SENT AGAIN once').toBe(what.length);
      });
    }
  }, 60_000);

  it('⭐ ON ONE RELAY ALONE, THE WAITS — the two others refuse May\'s page for good: it is sent at once, then after 1, 2, 5, 15 and 30 minutes, and every 30; put away, not at all. Nobody is told to reconnect, nothing is called unsent, and an entry logged meanwhile is out on all three in seconds', async () => {
    // Mutations: at one pace → red; given up after some → red; with the app put away → red; its refusal taken for the signer's → red: Reconnect is up, where it can't help
    await twoMonths(); onlyOnOne([MAY], 'refuses'); net.sent = []; net.when = []; const t = T + 2 * HOUR;
    await on('phone', t, async () => {
      await passes(90 * MIN); expect([sentAt(MAY, t).map(Math.round), journalOut().length, ...unsent()], 'THE WAITS').toEqual([[0, 1, 3, 8, 23, 53, 83], 7, false, false]);
      net.sent = []; log('june-phone', '2026-06-10'); await passes(3 * SEC); expect([journalOut(), eachHas(JUNE).filter(Boolean).length, ...unsent()], 'THE WAITS an entry logged meanwhile').toEqual([[JUNE, LIST], 3, false, false]);
      hidden(true); net.sent = []; await passes(3 * HOUR); expect(journalOut(), 'THE WAITS put away').toEqual([]);
      hidden(false); await sync(); await passes(30 * SEC); expect(journalOut(), 'THE WAITS in front again').toEqual([MAY]);
    });
  }, 60_000);

  it('⭐ ON ONE RELAY ALONE, THE LIST BESIDE AN OLD NOTE — the list is on one relay alone, and this device knows of a deletion from a hundred days ago that the list doesn\'t name (an app from before sent it): the list is sent again all the same, with that note along; and then all is still', async () => {
    // Mutation: the list sent again only where it is word for word what this device would send → red: it stays on the one relay for good
    await twoMonths(); onlyOnOne([LIST]); const at = T - 100 * 24 * HOUR; stored.phone = { ...(stored.phone as S), deletedDayEvents: { long_gone: at } }; net.sent = [];
    await on('phone', T + 2 * HOUR, async () => {
      await passes(27 * SEC); expect([eachHas(LIST).filter(Boolean).length, journalOut(), (JSON.parse(net.relays[2].events.get(LIST)?.content ?? '{}') as JournalManifest).dayLogDeletions], 'THE LIST BESIDE AN OLD NOTE').toEqual([3, [LIST], { long_gone: at }]);
      await sync(); await passes(HOUR); expect(journalOut().length, 'THE LIST BESIDE AN OLD NOTE and then all is still').toBe(1);
    });
  }, 60_000);

  it('⭐ ON ONE RELAY ALONE, NO HURRY BESIDE A MONTH NOT IN — April\'s page is on one relay alone, and May\'s doesn\'t come in, so no page the relays have held before may go: that counts as a try. In ten minutes the relays are asked for the month as they would be, and by each try once; not every ten seconds. With May in, April goes', async () => {
    // Mutation: held back, and not counted → red: asked for every half a minute, for as long as May isn't in
    await on('mac', T - HOUR, () => log('april', '2026-04-10')); await twoMonths(); const before = held(); await on('mac', T + 2 * HOUR, () => log('may-mac', '2026-05-20')); const now = held(); put(before); onlyOnOne([APRIL], 'refuses');
    await on('phone', T + 3 * HOUR, async () => {
      await passes(90 * SEC); expect(journalOut().at(-1), 'NO HURRY premise: seen on one alone, and refused').toBe(APRIL);
      put(now); onlyOnOne([APRIL]); cut((d) => d === MAY); await until(pullJournalNow()); net.asks = []; net.sent = []; await passes(10 * MIN); const n = net.asks.length;
      expect([n < 30, journalOut()], `NO HURRY (${n} questions)`).toEqual([true, []]);
      cut(() => false); await passes(16 * MIN); expect([eachHas(APRIL).filter(Boolean).length, journalOut(), ...unsent()], 'NO HURRY and then it goes').toEqual([3, [APRIL], false, false]);
    });
  }, 60_000);

  it('⭐ ON ONE RELAY ALONE, A WEAK LINE SAYS NOTHING OF IT — the two others refuse the list for good, and a pull meanwhile is answered by the first relay alone: nobody has said that it is on two. The waits go on from where they were; and two relays\' yes isn\'t forgotten by it either', async () => {
    // Mutation: a pull that can't tell takes it for one on two relays → red: the count starts over with each, and what two took is sent again
    const weak = async () => { net.relays.slice(1).forEach((r) => { r.cut = () => true; }); await until(pullJournalNow()); cut(() => false); await until(pullJournalNow()); };
    for (const [does, wanted] of [['refuses', [0, 1, 3, 8, 23]], ['forgets', [0]]] as const) {
      stored = {}; net.relays.forEach((r) => { r.events.clear(); r.does = undefined; }); await twoMonths(); onlyOnOne([LIST], does); net.sent = []; net.when = []; const t = T + 2 * HOUR;
      await on('phone', t, async () => { await passes(4 * MIN); await weak(); await passes(6 * MIN); await weak(); await passes(20 * MIN); expect(sentAt(LIST, t).map(Math.round), `A WEAK LINE SAYS NOTHING OF IT (${does})`).toEqual(wanted); });
    }
  }, 60_000);

  it('⭐ ON ONE RELAY ALONE, TWO SAY YES — two relays take it, and show nothing after: their word ends it, whatever they show, at this pull and the next', async () => {
    // Mutation: sent for as long as one relay alone shows it → red: every half an hour, for good
    await twoMonths(); onlyOnOne([MAY], 'forgets'); net.sent = [];
    await on('phone', T + 2 * HOUR, async () => { await passes(3 * HOUR); await sync(); await passes(HOUR); expect([journalOut(), eachHas(MAY).filter(Boolean).length], 'TWO SAY YES').toEqual([[MAY], 1]); });
  }, 60_000);

  it('⭐ ON ONE RELAY ALONE, SENT AGAIN BY ANOTHER — the Mac sent a page again, word for word, by a clock ten minutes ahead of the phone\'s; the list, as it was, says nothing of it. What the phone sends of that page is refused, for there is a later one: an entry logged there is out at the first retry all the same; and a page the phone was to send again too is left at that, and looked at afresh by the next pull', async () => {
    // Mutations: that refusal taken for any other → red, the page: sent again and again, until the phone's clock has caught up; the next pull goes by the list alone → red, the last: on one relay for as long as the phone is in front
    await twoMonths(); const later = (d: string) => net.relays.forEach((r) => r.events.set(d, { ...net.relays[0].events.get(d)!, id: 'the-macs', created_at: Math.floor(Date.now() / SEC) + 600 }));
    await on('phone', T + 2 * HOUR, async () => {
      await passes(MIN); later(JUNE); log('june-phone', '2026-06-10'); await passes(3 * SEC); expect(unsent(), 'BY ANOTHER premise: refused').toEqual([true, true]);
      await sync(); expect([...unsent(), net.relays.filter((r) => r.events.get(JUNE)!.content.includes('june-phone')).length], 'BY ANOTHER an entry').toEqual([false, false, 3]);
    });
    onlyOnOne([MAY]); net.sent = [];
    await on('phone', T + 4 * HOUR, async () => {
      later(MAY); await passes(2 * HOUR); expect([journalOut(), ...unsent()], 'BY ANOTHER a page to send again').toEqual([[MAY], false, false]);
      onlyOnOne([MAY]); await sync(); await passes(MIN); expect([journalOut(), eachHas(MAY).filter(Boolean).length], 'BY ANOTHER on one alone still, the Mac gone').toEqual([[MAY, MAY], 3]);
    });
  }, 60_000);

  it('⭐ ON ONE RELAY ALONE, AN ENTRY GOES AHEAD OF IT — a signer that takes ten seconds over an answer, and three pages to send again. An entry logged while it seals one waits for that one answer; while it signs one, for that one; while two relays hang over one, for nothing. The rest go after it, one a turn', async () => {
    // Mutations: all that are due in one turn → red: a minute; no look between the seal and the signature → red: two answers; the turn held till the relays have spoken → red, the last
    await twoMonths(); onlyOnOne([MAY, JUNE, LIST]); net.sent = []; hand.takes = 10 * SEC;
    /** The signer is asked for something: 3 s into that an entry is logged. → what is asked of it next, and after how many seconds. */
    const thenLogged = async (what: string, id: string) => {
      while (hand.asked.at(-1)?.what !== what) await passes(100); await passes(3 * SEC); const n = hand.asked.length, t = Date.now();
      log(id, '2026-04-02'); await passes(8 * SEC); return hand.asked.slice(n).map((a) => [a.what, Math.round((a.at - t) / SEC)]);
    };
    await on('phone', T + 2 * HOUR, async () => {
      expect(await thenLogged('seal 2026-05', 'first'), 'AN ENTRY GOES AHEAD while a page is sealed').toEqual([['seal 2026-04', 7]]);
      await passes(3 * MIN); expect([ids().includes('first'), ...unsent(), [MAY, JUNE, LIST].map((d) => eachHas(d).filter(Boolean).length)], 'AN ENTRY GOES AHEAD it is out, and the rest after it').toEqual([true, false, false, [3, 3, 3]]);
    });
    onlyOnOne([MAY]); hand.asked = [];
    await on('phone', T + 4 * HOUR, async () => { expect(await thenLogged('sign 2026-05', 'second'), 'AN ENTRY GOES AHEAD while a page is signed').toEqual([['seal 2026-04', 7]]); await passes(2 * MIN); });
    onlyOnOne([MAY], 'hangs'); hand.asked = []; hand.takes = 0; net.sent = [];
    await on('phone', T + 6 * HOUR, async () => {
      while (!journalOut().length) await passes(100); await passes(SEC); expect(journalOut(), 'AN ENTRY GOES AHEAD premise: May\'s page is out, and two relays say nothing').toEqual([MAY]);
      const t = Date.now(); log('third', '2026-04-03'); while (st().recordsDirty) await passes(100);
      expect(Date.now() - t, 'AN ENTRY GOES AHEAD while two relays hang').toBeLessThan(2 * SEC);
    });
  }, 60_000);

  it('⭐ WHAT COMES AGAIN — a line opened afresh is sent what the relays took in the last twenty-five minutes once more, and one relay has a plan from before the last: what a sync or the line before has read isn\'t opened again, no relay is asked for it, and nothing is sent for it', async () => {
    // Mutations: the journal\'s asked for each time → red: a pull at every renewal; the plan\'s copies opened again → red, and the older one has the plan sent once more; the preferences\' too → red
    await on('mac', T, async () => { st().setIncome(5000); await passes(4 * SEC); const first = net.relays[2].events.get(PLAN)!; st().setIncome(5100); st().setBtcBuyingUnit('sats'); await passes(4 * SEC); net.relays[2].events.set(PLAN, first); log('mac', '2026-06-08'); });
    await on('phone', T + 5 * MIN, async () => {
      const { openLiveSync, closeLiveSync } = await import('../liveSync'), there = once(net.relays.flatMap((r) => [...r.events.values()])).filter((e) => !dOf(e).startsWith(page('2')));
      expect([there.map(dOf).sort(), st().income], 'WHAT COMES AGAIN premise: two copies of the plan, and the sync read them').toEqual([['personal-bloc:prefs:v1', PLAN, PLAN, V1, LIST].sort(), 5100]);
      openLiveSync(); net.asks = []; net.sent = []; const opened: number[] = [];
      for (let i = 0; i < 3; i++) { net.opened = 0; there.forEach((e) => net.live!(e)); await passes(10 * SEC); opened.push(net.opened); }
      closeLiveSync(); expect([opened, net.asks.length, net.sent.map(dOf)], 'WHAT COMES AGAIN (the preferences, which the line had not brought yet, once)').toEqual([[1, 0, 0], 0, []]);
    });
  }, 60_000);

  const said = async () => (await import('../journalState')).monthsNotIn();
  /** Each thing the screens are told of the months not in, from here on, and after how many questions for May's page. */
  const told = async () => { const { monthsNotIn, onMonthsNotIn } = await import('../journalState'), all: [string, number][] = []; onMonthsNotIn(() => { all.push([String(monthsNotIn()), askedFor(MAY)]); }); return all; };
  /** The Mac logs in May and in June; the phone, which holds what was there before, hasn't heard. */
  async function macLogsBoth() { await on('mac', T + 2 * HOUR, () => { log('may-mac', '2026-05-20'); log('june-mac', '2026-06-09'); }); }

  it('⭐ A MONTH NOT IN IS SAID — May\'s page doesn\'t come in, and too few relays say they are done: the month is named, though not before the second try, which follows at once, has missed it too; and no more once it is in. June came in: it isn\'t named', async () => {
    // Mutations: never said → red; said at the first miss → red: a line that flashes at every opening on a slow network; left standing → red
    await twoMonths(); await macLogsBoth(); cut((d) => d === MAY); net.asks = [];
    await on('phone', T + 3 * HOUR, async () => {
      const all = await told(); await sync(); expect(ids().includes('june-mac'), 'IS SAID premise: June came in').toBe(true);
      await passes(10 * MIN); expect(all, 'IS SAID after the second try, both of its questions, and for as long as it is so').toEqual([['2026-05', 4]]);
      cut(() => false); await passes(3 * MIN); expect([all.slice(1).map(([months]) => months), ids().includes('may-mac')], 'IS SAID no more once in').toEqual([[''], true]);
    }, { synced: false });
  }, 60_000);

  it('⭐ A MONTH NOT IN IS SAID, ONLY WHERE SOMETHING IS LACKING — a phone that holds all of it, opened on a line that brings the list alone: no month is named, not for a moment. One that lacks the Mac\'s entries: both, then the one still awaited. With all the relays done, and none that has May\'s page any more, nothing is: that is no weak line. Nor where all that differs is an entry of this device\'s own, still unsent', async () => {
    // Mutations: every page that didn't come in is named → red, the first: totals and balances called wrong that are right; a page held here as listed since the app was opened, or read here, is named for this device's own unsent entry → red, the second, or the fourth; one that no relay has → red, the last: a line that would stand for good
    const opened = (when: number, then: (all: Awaited<ReturnType<typeof told>>) => Promise<unknown>) => on('phone', when, async () => { const all = await told(); await sync(); await passes(MIN); await then(all); }, { synced: false });
    await twoMonths(); const phone = stored.phone; cut((d) => d === MAY || d === JUNE); await opened(T + 2 * HOUR, async (all) => { await passes(10 * MIN); expect([all, ...unsent()], 'ONLY WHERE SOMETHING IS LACKING all of it is here').toEqual([[], false, false]); });
    await opened(T + 2 * HOUR, async (all) => { log('may-phone', '2026-05-22'); await passes(5 * MIN); expect([all, st().recordsDirty], 'ONLY WHERE SOMETHING IS LACKING all of it was here, and an entry of its own, unsent').toEqual([[], true]); });
    stored.phone = phone; cut(() => false); await macLogsBoth(); cut((d) => d === MAY || d === JUNE);
    await opened(T + 3 * HOUR, async (all) => { cut((d) => d === MAY); await passes(5 * MIN); expect(all.map(([months]) => months), 'ONLY WHERE SOMETHING IS LACKING two months, then one').toEqual(['2026-05,2026-06', '2026-05']); });
    stored.phone = phone; cut(() => false);
    await on('phone', T + 3.5 * HOUR, async () => { const all = await told(), takes = (yes: boolean) => net.relays.forEach((r) => { r.takes = yes; }); cut((d) => d === MAY); takes(false); log('may-phone', '2026-05-22'); await passes(10 * SEC); await sync(); await passes(5 * MIN); expect([all, st().recordsDirty], 'ONLY WHERE SOMETHING IS LACKING all of it was read here, and an entry of its own, unsent').toEqual([[], true]); takes(true); });
    stored.phone = phone; cut(() => false); net.relays.forEach((r) => { r.events.delete(MAY); });
    await opened(T + 4 * HOUR, async (all) => { await passes(5 * MIN); expect(all, 'ONLY WHERE SOMETHING IS LACKING a page no relay has').toEqual([]); });
  }, 60_000);

  it('⭐ A MONTH NOT IN YET, AN OLDER PAGE IN ITS PLACE — one relay missed May\'s last page and took the list; on a weak line it alone answers for May, with the page from before. That isn\'t the one the list names: the month is awaited, and named, and an entry for it waits, or it would go out over the Mac\'s on every relay. A longer question that brings the right one settles it. And once enough relays are done, what they show is what there is; nor is a page later than the list an older one', async () => {
    // Mutations: an older page taken for the one the list names → red, the first: the Mac\'s entry is on no relay; not asked for once more, given longer → red, the second; asked for once more though enough are done → red, the third; a later page taken for an older one → red, the last
    const [one, two, three] = net.relays, weak = () => { cut((d) => d === MAY); one.cut = () => false; }, opened = (when: number, then: (all: Awaited<ReturnType<typeof told>>) => Promise<unknown>, first = () => {}) => on('phone', when, async () => { const all = await told(); first(); await sync(); await then(all); }, { synced: false });
    await twoMonths(); const before = one.events.get(MAY)!, listBefore = one.events.get(LIST)!;
    one.does = (d) => (d === MAY ? 'refuses' : undefined); await on('mac', T + 2 * HOUR, () => log('may-mac', '2026-05-20')); one.does = undefined; const phone = stored.phone, now = held(), last = two.events.get(MAY)!;
    expect([one.events.get(MAY) === before, new Set(eachHas(LIST)).size, (stored.mac as S).recordsDirty], 'AN OLDER PAGE premise: one relay has the page from before, and the last list; the Mac calls it sent').toEqual([true, 1, false]);
    weak(); await opened(T + 3 * HOUR, async () => {
      log('may-phone', '2026-05-21'); await passes(MIN);
      expect([await said(), st().recordsDirty, eachHas(MAY)], 'AN OLDER PAGE the month is awaited, and the entry waits').toEqual([['2026-05'], true, [before.id, last.id, last.id]]);
      cut(() => false); await passes(2 * MIN + 10 * SEC); expect([await said(), ids().filter((id) => /-(mac|phone)$/.test(id))], 'AN OLDER PAGE asked for again').toEqual([[], ['may-mac', 'may-phone']]);
    });
    put(now); stored.phone = phone; cut((d) => d === MAY); await on('phone', T + 4 * HOUR); weak();   // (June is in by now: nothing else is new, and the month would be named after the first question)
    await opened(T + 5 * HOUR, async (all) => { await passes(MIN); expect([all, ids().includes('may-mac')], 'AN OLDER PAGE the longer question brought the right one').toEqual([[], true]); }, () => { setTimeout(() => cut(() => false), 8 * SEC); });
    put(now); stored.phone = phone; cut(() => false); net.relays.forEach((r) => { r.events.set(MAY, before); }); net.asks = [];
    await opened(T + 6 * HOUR, async (all) => { const asked = askedFor(MAY); log('may-phone', '2026-05-21'); await passes(MIN); expect([asked, all, ...unsent()], 'AN OLDER PAGE all are done: that is what there is, and nobody is asked twice').toEqual([1, [], false, false]); });
    put(now); stored.phone = phone; net.relays.forEach((r) => { r.events.set(LIST, listBefore); }); two.events.delete(MAY); three.events.delete(MAY); one.events.set(MAY, last); weak();
    await opened(T + 7 * HOUR, async (all) => { log('may-phone', '2026-05-21'); await passes(MIN); expect([all, ids().includes('may-mac'), ...unsent()], 'AN OLDER PAGE one later than the list is news, and nothing waits for it').toEqual([[], true, false, false]); });
  }, 60_000);

  it('⭐ ASKED FOR AGAIN, AFTER AN OUTAGE TOO — May isn\'t in; then no relay answers at all for some minutes, or the signer is gone and Reconnect is up, or the app is put away; the line good again, and nobody touching the phone, it comes in within two minutes', async () => {
    // Mutation: the next question set only by a pull that was answered → red, all three: May is missing until the phone is touched
    await twoMonths(); await macLogsBoth(); const phone = stored.phone, now = held();
    const outages: [string, () => void, () => void][] = [['no relay answers', () => cut(() => true), () => {}], ['Reconnect is up', () => st().setNostrReconnectNeeded(true), () => st().setNostrReconnectNeeded(false)], ['put away', () => hidden(true), () => hidden(false)]];
    for (const [how, begins, ends] of outages) {
      stored.phone = phone; put(now); hidden(false); cut((d) => d === MAY);
      await on('phone', T + 3 * HOUR, async () => {
        await passes(MIN); expect(await said(), `AFTER AN OUTAGE premise (${how})`).toEqual(['2026-05']); begins(); await passes(7 * MIN); net.asks = []; await passes(4 * MIN);
        if (how !== 'no relay answers') expect(net.asks.length, `AFTER AN OUTAGE ${how}: nobody is asked`).toBe(0);
        ends(); cut(() => false); await passes(2 * MIN + 10 * SEC); expect([await said(), ids().includes('may-mac')], `AFTER AN OUTAGE ${how}`).toEqual([[], true]);
        net.asks = []; await passes(HOUR); expect(net.asks.length, 'AFTER AN OUTAGE once it is in, no more is asked').toBe(0);
      });
    }
  }, 60_000);
});
