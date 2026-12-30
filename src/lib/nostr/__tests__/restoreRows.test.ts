// Restore (BL74; spec `pbloc-spec-restore-v1`, v1.9, v1.10) — Claude Code's tables, row by row, THROUGH THE SYNC ITSELF: one owner
// key, devices that are opened in turn (each time a fresh module graph on what the device had stored, as a reload is), and one
// relay that keeps the newest event of a kind. The real store actions, publishes, pull and merge.
// Batch 3 — each device works its two balances out from the journal and the plan's log (`simulation/balances.ts`), and none sends another
// an answer. The stories are the same; where a phone shows something else on the way, or at the end, the row says what it showed before.
//  1. PUT BEHIND IT — a phone, offline, puts a wrong balance right, is backed up and lost; its backup goes on a new phone. The
//     wrong balance is on the relays: it must come back on no device. Each row both ways: restored before the new phone's
//     first sync, and signed in first, as a phone that is online is — the same end, but for an entry the lost phone had
//     deleted: the one that signs in first holds it, a restore removes nothing, and the screen says that it stays.
//  2. BACK WITH ITS BALANCE — a reading is deleted at home and the app closed at once: the journal is out, the plan is not.
//     A phone that has heard of the deletion alone shows what its journal leaves (before Batch 3: still the deleted reading's
//     balance), and brings the reading back. Whatever home did next, once all have synced the balance is that reading's — or one
//     for a later day.
//  3. FOLLOWS THE JOURNAL — a restore takes a balance from a reading that home, offline, had deleted or corrected. Once all
//     have synced it is the newest reading's, never the one that is gone.
//  4. NEVER ANSWERED FOR GOOD — two phones restored, whose journals cannot meet, do not answer each other at every sync: each
//     shows its own journal's balance, and nothing is sent for it.
// Every timer is fake, so an app stays open or is closed at once by the clock: closing it drops what was still waiting to go
// out (a plan edit waits 2 s). Figures invented (the repo is public).
import { describe, it, expect, vi, afterEach } from 'vitest';

type Ev = { kind: number; created_at: number; tags: string[][]; content: string; id: string; sig: string; pubkey: string };
const tag = vi.hoisted(() => ({ is: 'home' }));   // each device's own name in the plan log
const relay = vi.hoisted(() => ({ events: new Map<string, unknown>(), off: false, deaf: false, asked: 0, sent: 0, hides: null as string | null }));   // hides: an entry only its own device can read back
const dOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '';
vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync(_r: string[], filter: Record<string, unknown>) {
      if (relay.off) return [];
      const want = (filter['#d'] as string[] | undefined) ?? [];
      if (want.some((d) => d.includes('journal') || d.includes('records'))) relay.asked++;
      const hidden = (e: Ev) => relay.hides !== null && tag.is !== 'phone' && dOf(e).includes('records') && !dOf(e).endsWith('manifest') && e.content.includes(`"id":"${relay.hides}"`);
      return ([...relay.events.values()] as Ev[]).filter((e) => want.includes(dOf(e)) && !hidden(e));
    }
    publish(relays: string[], ev: Ev) {
      if (relay.off) return relays.map(() => Promise.reject(new Error('offline')));
      const d = dOf(ev), prev = relay.events.get(d) as Ev | undefined; if (d === 'personal-bloc:plan-events:v1') relay.sent++;
      if (!prev || ev.created_at >= prev.created_at) relay.events.set(d, ev);
      return relays.map(() => (relay.deaf ? Promise.reject(new Error('no answer')) : Promise.resolve('ok')));   // deaf: stored, and the OK never comes
    }
    listConnectionStatus() { return new Map([['wss://relay.test', !relay.off]]); }
    close() {}
    subscribeMany() { return { close() {} }; }
  },
}));
vi.mock('../deviceTag', () => ({ getDeviceTag: () => tag.is, getDeviceLabel: () => tag.is }));

type StoreMod = typeof import('../../../store/useStore');
type S = ReturnType<StoreMod['useStore']['getState']>;
let useStore: StoreMod['useStore'], partializeState: StoreMod['partializeState'];
const st = () => useStore.getState();
const signer = {
  nip44: { decrypt: async (_pk: string, c: string) => c, encrypt: async (_pk: string, p: string) => p },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => ({ ...e, pubkey: 'ownerpk', id: 'id' + Math.random().toString(16).slice(2), sig: 'sig' }),
};
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR, T = new Date(2026, 5, 10, 12).getTime();
const PLAN_LOG = 'personal-bloc:plan-events:v1';

let stored: Record<string, unknown> = {};   // what each device keeps: the store's own persisted blob
const realTimeout = globalThis.setTimeout;   // the real one, taken before the timers are faked
const breath = () => new Promise<void>((done) => { realTimeout(done, 1); });
let journalIdle: (typeof import('../journalState'))['journalIdle'];
/** Time passes with the app open: its timers run, and what they start gets to finish (a digest and a lazy import take real time). */
async function passes(ms: number) {
  for (let t = 0; t < ms; t += 400) { await vi.advanceTimersByTimeAsync(400); for (let i = 0; i < 3; i++) { await breath(); await journalIdle(); } }
}
type How = { offline?: boolean; closedAtOnce?: boolean; deaf?: boolean };
/** The app is opened on a device at a time: it syncs (unless offline), `act` is done there, and it stays open long enough to
 *  send — or is closed at once: its journal is out, and a plan edit's 2 s have not passed. */
async function on(device: string, at: number, act: () => unknown = () => {}, { offline = false, closedAtOnce = false, deaf = false }: How = {}) {
  vi.setSystemTime(at); vi.resetModules(); relay.off = offline; tag.is = device;
  ({ useStore, partializeState } = await import('../../../store/useStore'));
  const { syncNow } = await import('../syncNow');
  ({ journalIdle } = await import('../journalState'));
  const blank = !(device in stored);
  useStore.setState({ ...(stored[device] as object ?? {}), isAuthenticated: true, nostrSigner: signer as never, nostrPubkey: 'ownerpk', nostrSigningMethod: 'local', nostrRelays: ['wss://relay.test'],
    nostrAuthEnabled: true, keyProvenance: null, backupVerifiedAt: null, hasCbLoan: true, ...(blank ? { planLoaded: device !== 'next', advisorStartDate: '2025-09-01' } : {}) } as never);
  if (!offline) { await syncNow({} as never); await passes(400); }
  relay.deaf = deaf; await act();
  await passes(closedAtOnce ? 800 : 4000);
  stored[device] = JSON.parse(JSON.stringify(partializeState(st()))); vi.clearAllTimers(); relay.off = false; relay.deaf = false;
}
const balance = (device: string) => { const s = stored[device] as S; return [s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf]; };
const held = (device: string) => (stored[device] as S).dayLog.map((e) => e.id).sort();
const reading = (id: string, date: string, strikeBal: number) => { st().addDayEvent({ id, date, ts: Date.now(), kind: 'balanceReading', reading: { strikeBal, strikeLtv: 0.2 } } as never); };
const exported = async () => JSON.parse(JSON.stringify((await import('../../backup/exportPlan')).buildPlanBackup(st())));
const begin = () => { stored = {}; relay.events = new Map(); relay.asked = 0; relay.sent = 0; relay.hides = null; vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); };
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

/** The lost phone's backup goes on a new phone: restored before its first sync, then — from the same start — on one that signs
 *  in first. Both must end at `want` on every device; but where the lost phone had deleted an entry (`stays`: the balance that
 *  entry gives), the phone that signs in first holds it, so it stays, is counted for the screen — and goes at one tap. */
async function onANewPhone(what: string, backup: unknown, at: number, want: unknown[], { shown = want, stays, right = want, days }: { shown?: unknown[]; stays?: unknown[]; right?: unknown[]; days?: string[] } = {}) {
  const was = { stored: { ...stored }, events: new Map(relay.events) };
  for (const first of [false, true]) {
    stored = { ...was.stored }; relay.events = new Map(was.events); const how = `${what}, ${first ? 'signed in first' : 'restored before the first sync'}`;
    if (first) await on('next', at - HOUR);
    let counts!: ReturnType<S['applyPlanBackup']>; await on('next', at, () => { counts = st().applyPlanBackup(backup as never); }, { offline: !first });
    if (!first) expect(balance('next'), `${how}, right after: as on the lost phone`).toEqual(shown);
    for (const [d, k] of [['next', 1], ['home', 2], ['next', 3], ['home', 4]] as const) await on(d, at + k * MIN);
    const end = first && stays ? stays : want;
    expect([balance('next'), balance('home'), counts.stays.days], how).toEqual([end, end, first && stays ? 1 : 0]);
    if (days) expect([held('next'), held('home')], `${how}: the journal`).toEqual([days, days]);
    if (first && stays) {
      await on('next', at + HOUR, () => st().deleteDayEvent('wrong')); await on('home', at + HOUR + MIN);
      expect([balance('next'), balance('home'), held('home').includes('wrong')], `${how}, and deleted there: right again`).toEqual([right, right, false]);
    }
  }
}

describe('⭐ PUT BEHIND IT — what a lost phone had put right does not come back from the relays (v1.9; Claude Code\'s table 1), nor on a phone that signs in first (v1.10; its lead 1)', () => {
  /** Home and the phone share 6,400; a wrong balance of 64,000 is on the relays; the phone puts it right, is backed up and lost. */
  const RIGHT = [6400, '2026-06-05'];
  async function lost(what: string, wrong: (() => Promise<void>) | null, putsRight: () => Promise<void>, { want = RIGHT, stays }: { want?: unknown[]; stays?: unknown[] } = {}) {
    begin(); const old = want[1] === '2025-11-22';
    await on('home', T - 200 * DAY, () => reading('first', '2025-11-22', old ? 6400 : 5000)); await on('phone', T - 199 * DAY);
    if (!old) { await on('home', T - 5 * DAY, () => reading('r0', '2026-06-05', 6400)); await on('phone', T - 5 * DAY + HOUR); }
    if (wrong) await wrong();
    await putsRight();
    let backup: unknown; await on('phone', T + HOUR, async () => { backup = await exported(); }, { offline: true });
    expect(balance('phone'), 'PUT BEHIND IT premise: right on the phone').toEqual(want);
    await onANewPhone(`PUT BEHIND IT ${what}`, backup, T + 2 * DAY, want, { stays });
  }
  const shared = (id: string, at: number, date: string) => async () => { await on('home', at, () => reading(id, date, 64000)); await on('phone', at + HOUR); };
  const deletes = (at = T) => () => on('phone', at, () => st().deleteDayEvent('wrong'), { offline: true });
  const edits = (over: object) => () => on('phone', T, () => { const e = st().dayLog.find((x) => x.id === 'wrong')!; st().updateDayEvent({ ...e, ...over } as never); }, { offline: true });

  it('⭐ a wrong reading, deleted offline', () => lost('deleted', shared('wrong', T - 4 * DAY, '2026-06-06'), deletes(), { stays: [64000, '2026-06-06'] }), 90_000);
  it('⭐ …over 90 days old: the phone\'s own log has let go of it', () => lost('over 90 days', shared('wrong', T - 100 * DAY, '2026-03-02'), deletes(), { want: [6400, '2025-11-22'], stays: [64000, '2026-03-02'] }), 90_000);
  it('⭐ …sent, then deleted within ten seconds, offline by then: the log lets go of that one too', () => lost('within ten seconds', null, async () => {
    await on('phone', T, async () => { reading('wrong', '2026-06-10', 64000); await passes(3000); relay.off = true; st().deleteDayEvent('wrong'); });
  }, { stays: [64000, '2026-06-10'] }), 90_000);
  it('⭐ …corrected offline', () => lost('corrected', shared('wrong', T - 4 * DAY, '2026-06-06'), edits({ reading: { strikeBal: 6450, strikeLtv: 0.2 } }), { want: [6450, '2026-06-06'] }), 90_000);
  it('⭐ …moved offline to an earlier day: the balance is that of the reading left newest', () => lost('moved', shared('wrong', T - 4 * DAY, '2026-06-06'), edits({ date: '2026-06-04' })), 90_000);
  it('⭐ …restored from an old backup and sent, then undone offline', () => lost('restored and undone', null, async () => {
    let old: unknown; await on('elsewhere', T - 3 * DAY, async () => { st().setAdvisorActualBlocBalance(64000); old = await exported(); }, { offline: true });
    await on('phone', T, () => { st().applyPlanBackup(old as never); });
    expect(balance('phone'), 'PUT BEHIND IT premise: restored, and sent').toEqual([64000, '2026-06-07']);
    await on('phone', T + 10 * MIN, () => { st().undoRestore(); }, { offline: true });
  }), 90_000);
  it('⭐ …typed and sent, then a reading of that day logged offline', () => lost('typed, then read', async () => { await on('phone', T - 4 * DAY, () => st().setAdvisorActualBlocBalance(64000)); }, () => on('phone', T - 4 * DAY + HOUR, () => reading('read', '2026-06-06', 6450), { offline: true }), { want: [6450, '2026-06-06'] }), 90_000);
  it('⭐ …by a phone that had itself been restored from a backup, and never synced', async () => {
    const itself = (rights: () => Promise<void>) => async () => {
      await rights();
      let first: unknown; await on('phone', T - MIN, async () => { first = await exported(); }, { offline: true });
      delete stored.phone; await on('phone', T, () => { st().applyPlanBackup(first as never); }, { offline: true });
    };
    await lost('itself restored', shared('wrong', T - 4 * DAY, '2026-06-06'), itself(deletes(T - HOUR)), { stays: [64000, '2026-06-06'] });
    await lost('itself restored, after an Undo', null, itself(async () => {   // no entry stays here: the balance alone must be right
      let old: unknown; await on('elsewhere', T - 3 * DAY, async () => { st().setAdvisorActualBlocBalance(64000); old = await exported(); }, { offline: true });
      await on('phone', T - 2 * HOUR, () => { st().applyPlanBackup(old as never); }); await on('phone', T - HOUR, () => { st().undoRestore(); }, { offline: true });
    }));
  }, 150_000);
  // Before Batch 3 a limit, pinned: 64,000 came back on every device, dated June 10, with no reading of it left anywhere. Now the relays' word is
  // only a note of what a reading gave, and no journal gives it any more.
  it('⭐ a wrong reading a relay had stored though the phone never heard its OK, deleted offline: it does not come back either', async () => {
    const WRONG = [64000, '2026-06-10'];
    begin(); await on('home', T - 5 * DAY, () => reading('r0', '2026-06-05', 6400)); await on('phone', T - 5 * DAY + HOUR);
    await on('phone', T, () => reading('wrong', '2026-06-10', 64000), { deaf: true });
    expect((relay.events.get(PLAN_LOG) as Ev).content, 'NO OK HEARD premise: the relay has it').toContain('64000');
    await deletes(T + 10 * MIN)(); let backup: unknown; await on('phone', T + HOUR, async () => { backup = await exported(); }, { offline: true });
    await onANewPhone('NO OK HEARD', backup, T + 2 * DAY, RIGHT, { stays: WRONG });
  }, 90_000);
  it('⭐ …and what it never heard of still wins: a newer balance typed at home before the phone deleted its newest reading', async () => {
    begin();
    await on('home', T - 6 * DAY, () => { reading('r0', '2026-06-04', 6000); reading('wrong', '2026-06-05', 6400); }); await on('phone', T - 5 * DAY);
    await on('home', T - 2 * DAY, () => st().setAdvisorActualBlocBalance(7000));
    let backup: unknown; await on('phone', T, async () => { st().deleteDayEvent('wrong'); backup = await exported(); }, { offline: true });
    await onANewPhone('NEVER HEARD OF', backup, T + 2 * DAY, [7000, '2026-06-08'], { shown: [6000, '2026-06-04'], stays: [7000, '2026-06-08'] });
  }, 90_000);
  it('⭐ …also one typed before the phone, offline, logged two for earlier days: neither stands over it', async () => {
    begin();
    await on('home', T - 20 * DAY, () => reading('r0', '2026-05-20', 6000)); await on('phone', T - 19 * DAY);
    await on('home', T - 8 * DAY, () => st().setAdvisorActualBlocBalance(7000));
    let backup: unknown; await on('phone', T - 7 * DAY, async () => { reading('a', '2026-05-24', 6300); await passes(5000); reading('b', '2026-05-25', 6350); backup = await exported(); }, { offline: true });
    await onANewPhone('LOGGED LATE', backup, T, [7000, '2026-06-02'], { shown: [6350, '2026-05-25'], days: ['a', 'b', 'r0'] });
  }, 90_000);
  it('⭐ an old reading corrected at home, then again on the phone, offline: the phone\'s, the later of the two (v1.10)', async () => {
    begin(); const fix = (strikeBal: number) => () => { const e = st().dayLog.find((x) => x.id === 'r0')!; st().updateDayEvent({ ...e, reading: { strikeBal, strikeLtv: 0.2 } } as never); };
    await on('home', T - 9 * DAY, () => reading('r0', '2026-06-01', 6000)); await on('phone', T - 8 * DAY);
    await on('home', T - 3 * DAY, fix(6300)); let backup: unknown; await on('phone', T - 2 * DAY, async () => { fix(6400)(); backup = await exported(); }, { offline: true });
    await onANewPhone('CORRECTED TWICE', backup, T, [6400, '2026-06-01'], { days: ['r0'] });
  }, 90_000);
  it('⭐ a balance typed on the phone, offline, stands over one for an earlier day entered at home later — and a deleted reading\'s is gone from the phone, and from its backup, as soon as it hears of the deletion alone', async () => {
    begin();
    await on('home', T - 9 * DAY, () => reading('r0', '2026-06-01', 6000)); await on('phone', T - 8 * DAY);
    let backup: unknown; await on('phone', T - 3 * DAY, async () => { st().setAdvisorActualBlocBalance(6500); backup = await exported(); }, { offline: true });
    await on('home', T - 2 * DAY, () => reading('E', '2026-06-04', 6200));
    await onANewPhone('THE LATER DAY', backup, T, [6500, '2026-06-07'], { days: ['E', 'r0'] });
    // Home deletes its newest reading, the app closed at once: the phone hears of the deletion alone. Before Batch 3 it still showed that reading's 6,400,
    // dated June 2, and so did its backup, until home's word came; now it goes back to the reading left, by itself.
    begin();
    await on('home', T - 9 * DAY, () => { reading('r0', '2026-06-01', 6000); reading('R', '2026-06-02', 6400); }); await on('phone', T - 8 * DAY);
    await on('home', T - 4 * DAY, () => st().deleteDayEvent('R'), { closedAtOnce: true });
    await on('phone', T - 3 * DAY, async () => { backup = await exported(); });
    expect([held('phone'), balance('phone')], 'GONE AT ONCE on the phone that has heard of the deletion alone').toEqual([['r0'], [6000, '2026-06-01']]);
    await on('home', T - 2 * DAY);
    await onANewPhone('GONE AT ONCE', backup, T, [6000, '2026-06-01'], { days: ['r0'] });
  }, 150_000);
});

describe('⭐ STAYS, AND IS SAID — a draw the lost phone had deleted, on a new phone that signs in first (v1.10; Claude Code\'s lead 1)', () => {
  it('⭐ the draw stays on every device; the screen is told so, and that its month\'s totals — the backup\'s, rolled without it — don\'t count it; deleted there, all is as on the lost phone', async () => {
    const draw = (id: string, date: string, amount: number) => { st().addDayEvent({ id, date, ts: Date.now(), kind: 'draw', amount } as never); };
    const spent = (device: string) => (stored[device] as S).monthlyLog.filter((m) => m.month === 10).map((m) => m.expensesActual);
    begin();
    await on('home', T - 5 * DAY, () => draw('d0', '2026-06-04', 300)); await on('phone', T - 5 * DAY + HOUR);
    await on('home', T - 4 * DAY, () => draw('wrong', '2026-06-06', 640)); await on('phone', T - 4 * DAY + HOUR);
    expect(spent('phone'), 'STAYS premise').toEqual([940]);
    let backup: unknown; await on('phone', T, async () => { st().deleteDayEvent('wrong'); backup = await exported(); }, { offline: true });
    expect([held('phone'), spent('phone')], 'STAYS premise: as on the lost phone').toEqual([['d0'], [300]]);
    await on('next', T + DAY); let counts!: ReturnType<S['applyPlanBackup']>; await on('next', T + DAY + HOUR, () => { counts = st().applyPlanBackup(backup as never); });
    expect([counts.stays, counts.staleMonths], 'STAYS what the screen is told').toEqual([{ days: 1, months: 0, span: { from: '2026-06-06', to: '2026-06-06' } }, [10]]);
    await on('home', T + DAY + 2 * HOUR); expect([held('next'), held('home'), spent('next'), spent('home')], 'STAYS').toEqual([['d0', 'wrong'], ['d0', 'wrong'], [300], [300]]);
    await on('next', T + DAY + 3 * HOUR, () => st().deleteDayEvent('wrong')); await on('home', T + DAY + 4 * HOUR);
    expect([held('next'), held('home'), spent('next'), spent('home')], 'STAYS deleted there').toEqual([['d0'], ['d0'], [300], [300]]);
  }, 90_000);
});

describe('⭐ BACK WITH ITS BALANCE — whatever happened at home after the deletion (v1.9; Claude Code\'s table 2)', () => {
  const R = [6400, '2026-06-09'], MIDDLE = [6100, '2026-06-05'];
  const middle = () => st().dayLog.find((e) => e.id === 'rm')!;
  /** The reading R is deleted at home, the app closed at once; the phone hears of the deletion alone, and shows what is left (before Batch 3 it went on
   *  showing R's 6,400, dated June 9). Home goes on, offline (`then`). The phone, not having heard, brings R back from an older backup. */
  let file: unknown;   // the older backup
  async function broughtBack({ then, before, bringBack = true }: { then?: (at: number) => Promise<void>; before?: () => Promise<void>; bringBack?: boolean } = {}) {
    begin();
    await on('home', T - 6 * DAY, () => { reading('r0', '2026-06-04', 6000); reading('rm', '2026-06-05', 6100); });
    await on('home', T - DAY, () => reading('R', '2026-06-09', 6400));
    await on('phone', T - DAY + HOUR, async () => { file = await exported(); });
    await before?.();
    await on('home', T, () => st().deleteDayEvent('R'), { closedAtOnce: true });
    const left = balance('home'); await on('phone', T + MIN);
    expect([held('phone').includes('R'), balance('phone'), JSON.stringify(left) === JSON.stringify(R)], 'BACK premise: the phone has the deletion alone, and shows what is left, as home does').toEqual([false, left, false]);
    await then?.(T + 10 * MIN);
    await on('phone', T + HOUR, () => { st().applyPlanBackup(file as never, { bringBack }); expect(st().dayLog.some((e) => e.id === 'R'), 'BACK premise: the reading is back').toBe(bringBack); }, { offline: true });
  }
  /** Each is opened in turn, until both have heard all. */
  async function allSynced(from = T + 2 * HOUR) {
    for (const [d, k] of [['phone', 1], ['home', 2], ['phone', 3], ['home', 4]] as const) await on(d, from + k * MIN);
    expect([balance('phone'), held('phone')], 'BACK the devices agree').toEqual([balance('home'), held('home')]);
    return balance('home');
  }
  const home = (act: () => unknown) => (at: number) => on('home', at, act, { offline: true });
  const rows: [string, unknown[], Parameters<typeof broughtBack>[0]][] = [
    ['nothing more', R, {}],
    ['a reading logged for an earlier day', R, { then: home(() => reading('E', '2026-06-07', 6200)) }],
    ['the older reading corrected', R, { then: home(() => st().updateDayEvent({ ...middle(), reading: { strikeBal: 6150, strikeLtv: 0.2 } } as never)) }],
    ['the older reading deleted and put back', R, { then: home(async () => { const e = middle(); st().deleteDayEvent('rm'); await passes(5000); st().undoDayEventDeletion(e); }) }],
    ['the older reading deleted too', R, { then: home(() => st().deleteDayEvent('rm')) }],
    ['a balance typed, for a later day', [7000, '2026-06-10'], { then: home(() => st().setAdvisorActualBlocBalance(7000)) }],
    ['a balance typed, then an older reading deleted', [7000, '2026-06-10'], { then: home(async () => { st().setAdvisorActualBlocBalance(7000); await passes(5000); st().deleteDayEvent('rm'); }) }],
    ['…both within two seconds, the app closed at once, and the phone has heard of that deletion too', [7000, '2026-06-10'], { then: async (at) => {
      await on('home', at, () => { st().setAdvisorActualBlocBalance(7000); st().deleteDayEvent('rm'); }, { closedAtOnce: true }); await on('phone', at + MIN);
      expect([held('phone'), balance('phone')[0] === 7000], 'BACK premise: the phone has both deletions, and not the balance typed between them').toEqual([['r0'], false]);
    } }],
    ['a newer reading logged', [7100, '2026-06-10'], { then: home(() => reading('N', '2026-06-10', 7100)) }],
    ['nothing, where another device\'s clock ran four seconds fast', R, { before: () => on('third', T + 4 * SEC, () => st().setIncome(4321)) }],
    ['a later reading, not in the backup, deleted', R, {
      before: async () => { await on('home', T - 12 * HOUR, () => reading('L', '2026-06-10', 6500)); await on('phone', T - 11 * HOUR); },
      then: home(() => st().deleteDayEvent('L')),
    }],
  ];
  for (const [what, want, how] of rows) it(`⭐ ${what}`, async () => { await broughtBack(how); expect(await allSynced(), `BACK ${what}`).toEqual(want); }, 60_000);

  it('⭐ …the same backup restored again before the phone has heard, then another and its Undo: the reading is still back, and so is its balance', async () => {
    await broughtBack();
    await on('phone', T + HOUR + MIN, () => { st().applyPlanBackup(file as never); }, { offline: true });
    expect(await allSynced(), 'BACK restored again').toEqual(R);
    await broughtBack();
    const other = JSON.parse(JSON.stringify(file)) as { plan: { settings: Record<string, unknown> } }; other.plan.settings.income = 9999;
    await on('phone', T + HOUR + MIN, () => { st().applyPlanBackup(other as never); expect(st().undoRestore().putBack, 'BACK premise: the Undo put the income back').toBe(1); }, { offline: true });
    expect(await allSynced(), 'BACK another restore, undone').toEqual(R);
  }, 60_000);

  it('⭐ …and deleted again at home once it is back: it stays away, and so does its balance', async () => {
    await broughtBack(); await allSynced();
    await on('home', T + 3 * HOUR, () => st().deleteDayEvent('R'));
    expect(await allSynced(T + 4 * HOUR), 'BACK deleted again').toEqual(MIDDLE);
    expect(held('home'), 'BACK deleted again').toEqual(['r0', 'rm']);
  }, 60_000);
  // With every reading deleted there is no balance to go back to: the last figure stays, and its date goes. (Before Batch 3: 6,100 as of June 5, the day
  // of a reading that is gone.)
  it('⭐ …deleted again there with every other, and an entry logged on the phone as it syncs: a publish of its own ends between the plan and the journal, and both end alike — the last figure, with no date', async () => {
    await broughtBack(); const LEFT = [6100, null];
    await on('phone', T + 2 * HOUR); await on('home', T + 3 * HOUR);   // home hears that it is back
    expect(balance('home'), 'BACK premise: home shows it as soon as it hears (before Batch 3: its own older word stood, until the phone had answered)').toEqual(R);
    await on('home', T + 3 * HOUR + MIN, () => { for (const id of ['R', 'r0', 'rm']) st().deleteDayEvent(id); });
    expect([balance('home'), balance('phone')], 'BACK premise: the phone has not heard').toEqual([LEFT, R]);
    await on('phone', T + 4 * HOUR, async () => {
      st().addDayEvent({ id: 'draw', date: '2026-06-10', ts: Date.now(), kind: 'draw', amount: 5, target: 'cb' } as never);
      const { publishRecordsNowImmediate } = await import('../syncEngine'), { syncNow } = await import('../syncNow');
      relay.off = false; const publishing = publishRecordsNowImmediate();   // on its way out…
      await syncNow({} as never); await publishing;                         // …as the sync begins: its pull of the journal waits behind it
    }, { offline: true });
    expect([balance('phone'), held('phone')], 'BACK deleted again, a publish in between').toEqual([LEFT, ['draw']]);
    expect(await allSynced(T + 5 * HOUR), 'BACK deleted again, a publish in between').toEqual(LEFT);
  }, 60_000);

  it('⭐ …deleted over 90 days ago, by devices that have both heard all since: the word said after the deletion has left the phone\'s log with the bring-back, comes from the relays again, and still does not win', async () => {
    begin();
    await on('home', T - 130 * DAY, () => reading('r0', '2026-01-20', 6000)); await on('home', T - 120 * DAY, () => reading('R', '2026-01-30', 6400));
    let backup: unknown; await on('phone', T - 119 * DAY, async () => { backup = await exported(); });
    await on('home', T - 100 * DAY, () => st().deleteDayEvent('R')); await on('home', T - 99 * DAY, () => reading('r1', '2026-01-22', 6100)); await on('phone', T - 98 * DAY);
    expect([balance('phone'), balance('home')], 'LONG AGO premise: both hold the word said after the deletion').toEqual([[6100, '2026-01-22'], [6100, '2026-01-22']]);
    await on('phone', T, () => { st().applyPlanBackup(backup as never, { bringBack: true }); }, { offline: true });
    expect(await allSynced(T + HOUR), 'LONG AGO').toEqual([6400, '2026-01-30']);
    expect(held('home'), 'LONG AGO').toEqual(['R', 'r0', 'r1']);
  }, 60_000);

  // Before Batch 3 home's word was an answer: the open phone showed 6,100 at once, read the journal, said 6,400 again and sent it. Now it is a note, and
  // moves nothing by itself: what the phone shows is worked out from what it holds, before the journal comes and after.
  it('⭐ LIVE — home\'s word comes alone, on the live line, while the phone is open: nothing moves and nothing is answered; where the reading had been deleted again, that shows once the journal has been read; and in a sync the journal is read once, its list looked at again right before anything is sent (Batch 3b)', async () => {
    const shown = () => [st().advisorActualBlocBalance, st().advisorActualBlocBalanceAsOf];
    const homesWord = async () => {
      const before = relay.events.get(PLAN_LOG)!; await on('home', T + 2 * HOUR);   // home opens: its word goes out
      expect(balance('home'), 'LIVE at home, which has not heard that it is back').toEqual(MIDDLE);
      const word = relay.events.get(PLAN_LOG)!; relay.events.set(PLAN_LOG, before);   // …on its way to the phone, which is open
      return async () => { await (await import('../sync')).applyRemoteEvent(signer as never, 'ownerpk', word as never, 1000); };   // what the live line calls
    };
    /** …and what it calls when home's journal has come: the phone reads it. */
    const journalComes = async () => { const reads = relay.asked; (await import('../sync')).scheduleJournalPull(); await passes(6000); expect(relay.asked > reads, 'LIVE the journal has been read').toBe(true); };
    await broughtBack(); let comes = await homesWord();
    await on('phone', T + 2 * HOUR + MIN, async () => {
      expect(shown(), 'LIVE premise').toEqual(R); const words = st().planEvents.length;
      await comes(); expect([shown(), st().planEvents.length > words], 'LIVE home\'s word is in the log, and moves nothing').toEqual([R, true]);
      await passes(4000); const log = JSON.stringify(st().planEvents), sent = relay.sent;   // (the relays' copy lacks the phone's own words: its log has gone out, once)
      await journalComes(); expect([shown(), JSON.stringify(st().planEvents) === log, relay.sent - sent], 'LIVE nor once the journal has been read; and nothing is said in answer').toEqual([R, true, 0]);
    });
    await on('home', T + 3 * HOUR); expect(balance('home'), 'LIVE …and at home, once it has heard').toEqual(R);
    // Deleted again at home, which has heard that it was back — with every other: the last figure, with no date.
    await broughtBack(); comes = await homesWord(); await on('phone', T + 2 * HOUR + MIN);
    await on('home', T + 3 * HOUR, () => { for (const id of ['R', 'r0', 'rm']) st().deleteDayEvent(id); }, { closedAtOnce: true });
    await on('phone', T + 4 * HOUR, async () => {
      relay.off = false; await comes(); expect(shown(), 'LIVE deleted again, not heard yet').toEqual(R);
      await journalComes(); expect([shown()[1], st().dayLog], 'LIVE deleted again: the journal has been read').toEqual([null, []]);
    }, { offline: true });
    // In a sync the journal comes right after the plan: one that brings home's word asks the relays no more than the one after it — but for the look before
    // the phone's own page goes out (Batch 3b; the one after it sends nothing).
    await broughtBack(); await on('home', T + 2 * HOUR);
    const asked = async (at: number) => { relay.asked = 0; await on('phone', at); return relay.asked; };
    const bringing = await asked(T + 3 * HOUR); expect(balance('phone'), 'LIVE a sync that brings it').toEqual(R);
    expect(bringing, 'LIVE a sync that brings it reads the journal once, and looks once more before it sends').toBe(await asked(T + 4 * HOUR) + 1);
  }, 60_000);

  /** Home logs a newer reading N, closed at once: the phone hears of it by the journal alone. Then home, offline, deletes it. */
  const loggedAndDeleted = async (at: number) => {
    await on('home', at, () => reading('N', '2026-06-10', 6500), { closedAtOnce: true }); await on('phone', at + MIN);
    expect(held('phone').includes('N'), 'FOLLOWS premise: the phone holds it').toBe(true);
    await on('home', at + 2 * MIN, () => st().deleteDayEvent('N'), { offline: true });
  };
  it('⭐ FOLLOWS THE JOURNAL — the restore took the balance from a newer reading that home had deleted, not heard of on the phone: once it is, the balance is that of the reading that is back', async () => {
    await broughtBack({ then: loggedAndDeleted });
    expect(balance('phone'), 'FOLLOWS premise: the journal\'s newest there').toEqual([6500, '2026-06-10']);
    expect([await allSynced(), held('home')], 'FOLLOWS').toEqual([R, ['R', 'r0', 'rm']]);
  }, 60_000);
  it('⭐ …the same with the switch off: nothing came back, and the balance is that of the newest left', async () => {
    await broughtBack({ then: loggedAndDeleted, bringBack: false });
    expect(balance('phone'), 'FOLLOWS premise: the journal\'s newest there').toEqual([6500, '2026-06-10']);
    expect([await allSynced(), held('home')], 'FOLLOWS the switch off').toEqual([MIDDLE, ['r0', 'rm']]);
  }, 60_000);
});

describe('⭐ FOLLOWS THE JOURNAL — on a new phone too (v1.9), and on one that signs in first (v1.10)', () => {
  it('⭐ the reading a lost phone had gone back to was corrected at home, offline: the balance is the corrected one', async () => {
    begin();
    await on('home', T - 6 * DAY, () => { reading('r0', '2026-06-04', 6000); reading('rm', '2026-06-05', 6100); reading('wrong', '2026-06-06', 64000); }); await on('phone', T - 5 * DAY);
    await on('home', T - 3 * HOUR, () => { const e = st().dayLog.find((x) => x.id === 'rm')!; st().updateDayEvent({ ...e, reading: { strikeBal: 6150, strikeLtv: 0.2 } } as never); }, { offline: true });
    let backup: unknown; await on('phone', T, async () => { st().deleteDayEvent('wrong'); backup = await exported(); }, { offline: true });
    await onANewPhone('CORRECTED AT HOME', backup, T + DAY, [6150, '2026-06-05'], { shown: [6100, '2026-06-05'], stays: [64000, '2026-06-06'] });
  }, 90_000);
  it('⭐ the reading its balance came from was deleted at home, which had no other: the figure stays there, with no date (before Batch 3: as of June 6, the day of the reading that is gone); the lost phone had logged one for an earlier day: the balance is that one\'s — though the relays still hold the lost phone\'s own word on it, with the very same time', async () => {
    for (let i = 0; i < 4; i++) {   // (of two words at one time, a random mark says which stands)
      begin();
      await on('phone', T - 4 * DAY, () => reading('r0', '2026-06-06', 6400)); await on('home', T - 3 * DAY);
      let backup: unknown; await on('phone', T - 2 * DAY, async () => { reading('late', '2026-06-04', 6200); backup = await exported(); }, { offline: true });
      await on('home', T - DAY, () => st().deleteDayEvent('r0'));
      expect(balance('home'), 'NOTHING TO SAY premise: nothing left that says it').toEqual([6400, null]);
      await onANewPhone('NOTHING TO SAY', backup, T, [6200, '2026-06-04'], { shown: [6400, '2026-06-06'], days: ['late'] });
    }
  }, 120_000);
  it('⭐ a reading the lost phone had logged late stands over one for an earlier day that home logged between the phone\'s last contact and then', async () => {
    begin();
    await on('home', T - 9 * DAY, () => reading('r0', '2026-06-01', 6000)); await on('phone', T - 8 * DAY);
    await on('home', T - 3 * DAY, () => reading('E', '2026-06-04', 6200));
    let backup: unknown; await on('phone', T - 2 * DAY, async () => { reading('late', '2026-06-06', 6400); backup = await exported(); }, { offline: true });
    await onANewPhone('LOGGED LATE, OVER AN EARLIER DAY', backup, T, [6400, '2026-06-06'], { days: ['E', 'late', 'r0'] });
  }, 90_000);
  // Before Batch 3, with an older reading left, the two orders ended apart: a phone restored before its first sync took every device to 6,000 as of June 1
  // (a limit, pinned: home's word might have been the deleted reading's, for all it could tell). A typed balance is marked as one now.
  it('⭐ TYPED THERE — the reading its balance came from was deleted at home, which had typed a balance of that day the lost phone never heard of: that one stands, with an older reading left or none, restored before the first sync or signed in first', async () => {
    const story = async (r0: boolean) => {
      begin();
      if (r0) await on('home', T - 9 * DAY, () => reading('r0', '2026-06-01', 6000));
      await on('home', T - 5 * DAY, () => reading('R', '2026-06-05', 6500)); await on('phone', T - 5 * DAY + HOUR);
      await on('home', T - 5 * DAY + 2 * HOUR, () => st().setAdvisorActualBlocBalance(6600));   // of R's own day, after it
      let backup: unknown; await on('phone', T - 2 * DAY, async () => {   // its own last word on the balance is a later one: R's again, as another reading goes
        reading('x', '2026-06-08', 6700); await passes(5000); st().deleteDayEvent('x'); backup = await exported();
      }, { offline: true });
      await on('home', T - DAY, () => st().deleteDayEvent('R')); expect(balance('home'), 'TYPED THERE premise').toEqual([6600, '2026-06-05']);
      return backup;
    };
    for (const r0 of [false, true]) await onANewPhone(`TYPED THERE, ${r0 ? 'an older' : 'no'} reading left`, await story(r0), T, [6600, '2026-06-05'], { shown: [6500, '2026-06-05'], days: r0 ? ['r0'] : [] });
  }, 150_000);
  // Before Batch 3 home showed 6,600 and the restored phone took every device away from it: to 6,000, the older reading's, or, with none left, to the
  // backup's 6,500, a deleted reading's. Now what home typed is in force again the moment the reading that went past it is gone, there and everywhere.
  it('⭐ HEARD OF, AND GONE PAST — the lost phone\'s reading was deleted at home, which goes back to the balance typed that day before it: so does every device, with an older reading left or none', async () => {
    for (const r0 of [true, false]) {
      begin();
      if (r0) await on('home', T - 9 * DAY, () => reading('r0', '2026-06-01', 6000)); await on('phone', T - 8 * DAY);
      await on('home', T - 5 * DAY, () => st().setAdvisorActualBlocBalance(6600)); await on('phone', T - 5 * DAY + HOUR);
      let backup: unknown; await on('phone', T - 5 * DAY + 2 * HOUR, () => reading('R', '2026-06-05', 6500), { closedAtOnce: true });   // its journal is out, its plan is not
      await on('phone', T - 5 * DAY + 3 * HOUR, async () => { backup = await exported(); }, { offline: true });
      await on('home', T - DAY, () => st().deleteDayEvent('R')); expect([balance('home'), held('home')], 'HEARD OF premise').toEqual([[6600, '2026-06-05'], r0 ? ['r0'] : []]);
      await onANewPhone(`HEARD OF, AND GONE PAST, ${r0 ? 'a reading' : 'none'} left`, backup, T, [6600, '2026-06-05'], { shown: [6500, '2026-06-05'], days: r0 ? ['r0'] : [] });
    }
  }, 150_000);
});

describe('⭐ NEVER ANSWERED FOR GOOD — two phones restored, whose journals cannot meet (v1.10; Claude Code\'s lead 2)', () => {
  // Before Batch 3 each said its own balance once, and the later of the two words won on both: home showed 6,500, a balance no entry of its journal held.
  it('⭐ each brings back another reading of one day, and one can\'t read the other\'s: each shows what its own journal says, nothing more is sent for it — and the day the journals meet, the two agree', async () => {
    begin();
    // Two readings of one day, deleted since on every device; each of the two phones has a backup that holds one of them.
    await on('home', T - 9 * DAY, () => reading('r0', '2026-06-01', 6000)); const files: Record<string, unknown> = {};
    await on('home', T - 8 * DAY, async () => { reading('H', '2026-06-02', 6400); files.home = await exported(); }); await on('home', T - 7 * DAY, () => st().deleteDayEvent('H'));
    await on('phone', T - 6 * DAY); await on('phone', T - 5 * DAY, async () => { reading('P', '2026-06-02', 6500); files.phone = await exported(); }); await on('phone', T - 4 * DAY, () => st().deleteDayEvent('P')); await on('home', T - 3 * DAY);
    expect([balance('home'), balance('phone')], 'NEVER ANSWERED premise').toEqual([[6000, '2026-06-01'], [6000, '2026-06-01']]);
    for (const d of ['home', 'phone']) await on(d, T, () => { expect(st().applyPlanBackup(files[d] as never, { bringBack: true }).revived, 'NEVER ANSWERED premise: brought back').toBe(1); }, { offline: true });
    relay.hides = 'P'; relay.sent = 0;   // home can't read the page that holds the phone's
    for (let k = 1; k <= 8; k++) await on(k % 2 ? 'phone' : 'home', T + k * MIN);
    expect(held('home').includes('P'), 'NEVER ANSWERED premise: the journals do not meet').toBe(false);
    const settled = [relay.sent, balance('home'), balance('phone')];
    for (let k = 9; k <= 14; k++) await on(k % 2 ? 'phone' : 'home', T + k * MIN);
    expect([relay.sent, balance('home'), balance('phone')], 'NEVER ANSWERED nothing more is sent, and nothing moves').toEqual(settled);
    expect(settled.slice(1), 'NEVER ANSWERED each its own journal\'s').toEqual([[6400, '2026-06-02'], [6500, '2026-06-02']]);
    relay.hides = null; await on('phone', T + HOUR); await on('home', T + HOUR + MIN);
    expect([balance('home'), balance('phone'), relay.sent], 'NEVER ANSWERED the journals meet: the later of the two readings, on both, and nothing was sent for it').toEqual([[6500, '2026-06-02'], [6500, '2026-06-02'], settled[0]]);
  }, 120_000);
});
