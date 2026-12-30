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
interface Relay { url: string; events: Map<string, Ev>; cut: (dTag: string) => boolean; takes: boolean }
const tag = vi.hoisted(() => ({ is: 'mac' }));   // each device's own name in the plan log
const net = vi.hoisted(() => ({ relays: [] as Relay[], asks: [] as { want: string[]; soon?: string[]; long: boolean }[], sent: [] as Ev[], opened: 0, n: 0 }));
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
    return { events, copies: events.filter(of).sort((a, b) => b.created_at - a.created_at), silent: urls.filter((u) => !said.includes(u) && !shows(at(u), want).some(of)), reached: true };
  },
}));
vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync(to: string[], filter: { '#d'?: string[] }) { const want = filter['#d'] ?? []; await wait(to.some((u) => want.some(at(u).cut)) ? 4400 : 50); return once(to.flatMap((u) => shows(at(u), want))); }
    publish(to: string[], ev: Ev) {
      net.sent.push(ev);
      return to.map(async (url) => {
        const r = at(url), prev = r.events.get(dOf(ev));
        if (!r.takes) throw new Error('blocked: not here');
        if (prev && prev.created_at > ev.created_at) throw new Error('replaced: have newer event');
        if (!prev || ev.created_at > prev.created_at || ev.id < prev.id) r.events.set(dOf(ev), ev);   // (NIP-01: of two in one second the lower id stays)
        return 'ok';
      });
    }
    listConnectionStatus() { return new Map(net.relays.map((r) => [r.url, true])); }
    close() {}
    subscribeMany() { return { close() {} }; }
  },
}));
vi.mock('../deviceTag', () => ({ getDeviceTag: () => tag.is, getDeviceLabel: () => tag.is }));

type StoreMod = typeof import('../../../store/useStore');
type S = ReturnType<StoreMod['useStore']['getState']>;
let useStore: StoreMod['useStore'], partializeState: StoreMod['partializeState'];
let syncNow: (typeof import('../syncNow'))['syncNow'], pullJournalNow: (typeof import('../sync'))['pullJournalNow'];
const st = () => useStore.getState();
const signer = {
  nip44: { decrypt: async (_pk: string, c: string) => { net.opened++; return c; }, encrypt: async (_pk: string, p: string) => p },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => ({ ...e, pubkey: 'ownerpk', id: String(++net.n).padStart(8, '0'), sig: 'sig' }),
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
    stored = {}; fresh = 0; Object.assign(net, { asks: [], sent: [], opened: 0, n: 0, relays: ['one', 'two', 'three'].map((x): Relay => ({ url: `wss://${x}.test`, events: new Map(), cut: () => false, takes: true })) });
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (_how, data) => new Uint8Array(createHash('sha256').update(data as Uint8Array).digest()).buffer);   // the same fingerprints, in no time: a wait here is the relays'
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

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

  it('⭐ A MONTH NOT IN YET, ASKED FOR AGAIN — at once where the pull took something in, and once; else at the next one: not without end, though a page too big to send sits beside it', async () => {
    // Mutations: never at once → red, the first count; at once whatever came → red, the second: asked for again and again
    await twoMonths(); const phone = stored.phone, before = held();
    await on('mac', T + 2 * HOUR, () => { log('may-mac', '2026-05-20'); log('june-mac', '2026-06-09'); }); const now = held();
    cut((d) => d === MAY); net.asks = [];
    await on('phone', T + 3 * HOUR, async () => {
      await passes(10 * MIN);
      expect([ids().includes('june-mac'), askedFor(MAY)], 'ASKED FOR AGAIN June\'s was new: the pull\'s question and its second try, and both once more').toEqual([true, 4]);
      net.asks = []; await until(pullJournalNow()); await passes(10 * MIN);
      expect(askedFor(MAY), 'ASKED FOR AGAIN nothing new: by the next pull alone').toBe(2);
    });
    stored.phone = phone; put(before); cut(() => false);
    await on('phone', T + 90 * MIN, () => { log('huge', '2026-04-02', 'a very long note, made up. '.repeat(1700)); });
    put(now); cut((d) => d === MAY);
    await on('phone', T + 6 * HOUR, async () => {
      await passes(5 * MIN); net.asks = []; await until(pullJournalNow()); await passes(5 * MIN); const soon = askedFor(MAY); net.asks = []; await passes(20 * MIN);
      expect([soon, net.asks.length], 'ASKED FOR AGAIN beside a page too big to send: the pull\'s, the look\'s before the send that is refused, and then no more').toEqual([4, 0]);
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
});
