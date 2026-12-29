// Restore (BL74, call 1; spec `pbloc-spec-restore-v1`) — run through the sync itself: one owner key, devices that wake in
// turn (each wake a fresh module graph — the store, the sync, the publish module's memory — as a second device or a
// reload is), and one fake relay that keeps the newest event per d-tag. The real store action, publish, pull and merge;
// the clock moved with fake Date only. What a restore leaves on THIS device, after a reload, and on a device that has
// never seen the plan. Figures invented (the repo is public).
//
// The first two stories use only what `main` had before this piece (applyPlanBackup, buildPlanBackup): they are its
// red-first — on that code the entry logged after the backup is gone at the first assertion, and the deleted entry is
// back on every device.
//
// v1.2 — every device here is SIGNED IN (`nostrAuthEnabled`), and "a device that never saw the plan" is a real one: it
// has not loaded a plan (`newDevice()`), and each story says it then holds one from the relays. Before, every device
// woke with `planLoaded` already true, so NEW DEVICE passed on a branch a real new device never takes (Claude Code's N5).
import { describe, it, expect, vi, afterEach } from 'vitest';

const relay = vi.hoisted(() => ({
  events: new Map<string, { kind: number; created_at: number; tags: string[][]; content: string; id: string; sig: string; pubkey: string }>(),
  story: 0,
  mute: false,   // the relays answer a pull with nothing (they are up, and return no event) — a first pull that "found no plan"
  hide: '',      // …or with everything but this d-tag — a pull that brings the journal and not the plan
}));
const dOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '';

// Each story has its OWN relay (begin() makes a new one) and signs with its own mark; the relay takes only its story's
// events. So a publish still pending when a story ends — it ends early when an assertion fails, and a plan edit's
// debounce is 2 s — never lands in the next story's relay, whatever the order of the stories (the app makes a pool when
// it needs one, so a late publish would otherwise find the next story's). Every story also ends settled (afterEach).
vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync(_r: string[], filter: Record<string, unknown>) {
      if (relay.mute) return [];
      const want = (filter['#d'] as string[] | undefined) ?? [];
      return [...relay.events.values()].filter((e) => want.includes(dOf(e)) && dOf(e) !== relay.hide);
    }
    publish(relays: string[], ev: { created_at: number; tags: string[][]; sig: string }) {
      if (ev.sig !== `sig-${relay.story}`) return relays.map(() => Promise.resolve('ok'));   // an earlier story's straggler
      const d = dOf(ev);
      const prev = relay.events.get(d);
      if (!prev || ev.created_at >= prev.created_at) relay.events.set(d, ev as never);   // a relay keeps the newer copy
      return relays.map(() => Promise.resolve('ok'));
    }
    listConnectionStatus() { return new Map([['wss://relay.test', true]]); }
    close() {}
    subscribeMany() { return { close() {} }; }
  },
}));

type StoreMod = typeof import('../../../store/useStore');
let useStore: StoreMod['useStore'];
let syncNow: (typeof import('../syncNow'))['syncNow'];
let journalIdle: (typeof import('../journalState'))['journalIdle'];
let buildPlanBackup: (typeof import('../../backup/exportPlan'))['buildPlanBackup'];

/** A signer for the story under way: its mark rides each event's sig, and the relay takes no other story's. */
const signerOf = (story: number) => ({
  nip44: { decrypt: async (_pk: string, c: string) => c, encrypt: async (_pk: string, p: string) => p },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => ({ ...e, pubkey: 'ownerpk', id: 'id' + Math.random().toString(16).slice(2), sig: `sig-${story}` }),
});
const DAY = 86_400_000;
const MIN = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0, 0);
const R1 = { id: 'r1', kind: 'cbCollateralReading', date: '2025-12-26', cbCollateral: 1 };
const X = { id: 'x', kind: 'cbCollateralReading', date: '2025-12-30', cbCollateral: 1.25 };
const E = { id: 'e', kind: 'cbCollateralReading', date: '2026-01-05', cbCollateral: 2 };

const KEYS = ['dayLog', 'deletedDayEvents', 'monthlyLog', 'deletedMonths', 'cbCollateralBtc', 'strikeCollateralBtc', 'recordsDirty',
  'lastRecordsSyncAt', 'planEvents', 'income', 'expenses', 'lastPlanEventsSyncAt', 'planDirty', 'simpleMode', 'btcBuyingUnit',
  'lastPrefsSyncAt', 'advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf', 'cbLoanBalance', 'cbLoanBalanceAsOf'] as const;
type Snap = Record<(typeof KEYS)[number], unknown>;
const snap = (): Snap => Object.fromEntries(KEYS.map((k) => [k, structuredClone((useStore.getState() as unknown as Record<string, unknown>)[k])])) as Snap;
const FRESH = { dayLog: [], deletedDayEvents: {}, monthlyLog: [], deletedMonths: {}, recordsDirty: false, lastRecordsSyncAt: null,
  planEvents: [], income: 4000, expenses: 3500, lastPlanEventsSyncAt: null, planDirty: false, simpleMode: false, btcBuyingUnit: 'btc',
  lastPrefsSyncAt: null, advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, cbLoanBalance: 0, cbLoanBalanceAsOf: null };

/** A device wakes: its own journal and plan, a fresh session (the journal's known state reset, the first pull not done). */
async function wake(dev: Snap | null) {
  vi.resetModules();
  ({ useStore } = await import('../../../store/useStore'));
  ({ syncNow } = await import('../syncNow'));
  ({ journalIdle } = await import('../journalState'));
  ({ buildPlanBackup } = await import('../../backup/exportPlan'));
  useStore.setState({
    isAuthenticated: true, nostrSigner: signerOf(relay.story) as never, nostrPubkey: 'ownerpk', nostrSigningMethod: 'local',
    nostrRelays: ['wss://relay.test'], viewerMode: false, nostrAuthEnabled: true, keyProvenance: null, backupVerifiedAt: null,
    planLoaded: true, initialSettingsPullDone: false, viewers: [], nextViewerIndex: 0,
    pendingViewerRevocations: [], prefsDirty: false, hasCbLoan: true,
    ...(dev ?? FRESH),
  } as never);
}
/** A device that has never seen the plan: signed in, no plan loaded (5c — it writes nothing until it holds one). */
async function newDevice() { await wake(null); useStore.setState({ planLoaded: false } as never); }
const planLoaded = () => useStore.getState().planLoaded;
/** What the relays' plan log says of a field: every value it holds for it, oldest first (the log is plain text here). */
const PLAN_LOG = 'personal-bloc:plan-events:v1';
const onRelays = (field: string) => {
  const ev = relay.events.get(PLAN_LOG);
  if (!ev) return null;
  return (JSON.parse(ev.content) as { events: Array<{ field: string; value: unknown; ts: number }> }).events
    .filter((e) => e.field === field).sort((a, b) => a.ts - b.ts).map((e) => e.value);
};
const real = (ms: number) => new Promise((r) => globalThis.setTimeout(r, ms));
async function settle() { await real(700); await journalIdle(); await real(50); await journalIdle(); }
async function sync() { const ok = await syncNow({} as never); await settle(); return ok; }
const log = (ev: object) => { useStore.getState().addDayEvent({ ...ev, ts: Date.now() } as never); };
const ids = () => (useStore.getState().dayLog as Array<{ id: string }>).map((e) => e.id).sort();
/** The file a person holds: the export, through JSON as a download and a read are. */
const exported = () => JSON.parse(JSON.stringify(buildPlanBackup(useStore.getState())));
const clock = (t: number) => { vi.setSystemTime(t); };
const begin = () => { relay.events = new Map(); relay.story += 1; relay.mute = false; relay.hide = ''; vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true }); };
afterEach(async () => { vi.useRealTimers(); await settle(); });

describe('⭐ Restore, through the sync — nothing logged after the backup is lost, anywhere', () => {
  it('⭐ ONE DEVICE — an older backup restored on the device that made it: the later entry is here, after a reload, and on a new device', async () => {
    begin();
    clock(T0 - 10 * DAY); await wake(null); await sync();
    log(R1); await settle();
    const file = exported();                                   // the backup: R1 only
    clock(T0); log(E); await settle();                         // logged after it
    clock(T0 + 10 * MIN);
    useStore.getState().applyPlanBackup(file);
    expect(ids(), 'ONE DEVICE on this device, at once').toEqual(['e', 'r1']);
    await settle();
    expect(ids(), 'ONE DEVICE after its own publish and pull').toEqual(['e', 'r1']);
    const A = snap();
    clock(T0 + 20 * MIN); await wake(A); await sync();
    expect(ids(), 'ONE DEVICE after a reload').toEqual(['e', 'r1']);
    clock(T0 + 30 * MIN); await newDevice(); await sync();
    expect(planLoaded(), 'ONE DEVICE a device that never saw the plan loads it from the relays').toBe(true);
    expect(ids(), 'ONE DEVICE on a device that never saw the plan').toEqual(['e', 'r1']);
    expect(useStore.getState().cbCollateralBtc, 'ONE DEVICE and its collateral is the later reading\'s').toBe(2);
  }, 60_000);

  it('⭐ DELETED STAYS — an entry deleted after the backup is not brought back, here or on any device', async () => {
    begin();
    clock(T0 - 10 * DAY); await wake(null); await sync();
    log(R1); log(X); await settle();
    const file = exported();                                   // the backup holds X
    clock(T0); useStore.getState().deleteDayEvent('x'); await settle();
    expect(ids(), 'DELETED STAYS premise: the delete took').toEqual(['r1']);
    clock(T0 + 10 * MIN);
    useStore.getState().applyPlanBackup(file);
    expect(ids(), 'DELETED STAYS on this device').toEqual(['r1']);
    await settle();
    clock(T0 + 30 * MIN); await newDevice(); await sync();
    expect(planLoaded(), 'DELETED STAYS a device that never saw the plan loads it from the relays').toBe(true);
    expect(ids(), 'DELETED STAYS on a device that never saw the plan').toEqual(['r1']);
  }, 60_000);

  it('⭐ NEW DEVICE — a backup restored before the first sync is added to what the relays hold, goes out only after a pull has read them, and reaches the first device', async () => {
    begin();
    clock(T0 - 10 * DAY); await wake(null); await sync();
    log(R1); useStore.getState().setIncome(4100); await real(2300); await settle();   // a plan edit: the relays hold a plan log
    const A0 = snap();
    clock(T0); log(E); await settle();
    const A = snap();
    // The file is an old one that also holds X, an entry the relays have never had.
    await wake(A0); log(X);
    const file = exported();                                   // R1 and X — never synced from here
    clock(T0 + 10 * MIN); await newDevice();                   // a new device, before its first sync
    expect(planLoaded(), 'NEW DEVICE premise: it holds no plan yet').toBe(false);
    const held = relay.events.get(PLAN_LOG);                   // the relays' plan log, as the first device left it
    const counts = useStore.getState().applyPlanBackup(file);
    expect([counts.inUse, planLoaded()], 'NEW DEVICE the backup becomes its plan').toEqual([false, true]);
    await settle(); await real(2300);                          // the publishes' own debounce, and more
    expect(onRelays('income'), 'NEW DEVICE premise: the relays hold the first device\'s plan').toEqual([4100]);
    expect(relay.events.get(PLAN_LOG), 'NEW DEVICE nothing of the restore went out before a pull read the relays').toBe(held);
    await sync();
    expect(relay.events.get(PLAN_LOG), 'NEW DEVICE … and after the pull, its plan went out').not.toBe(held);
    expect(ids(), 'NEW DEVICE the backup and the relays\' journal').toEqual(['e', 'r1', 'x']);
    clock(T0 + 20 * MIN); await wake(A); await sync();
    expect(ids(), 'NEW DEVICE and the first device has X').toEqual(['e', 'r1', 'x']);
  }, 60_000);
});

describe('⭐ Restore, through the sync — the relays\' plan is read before the restore\'s goes out (BL75)', () => {
  it('⭐ FIRST PULL EMPTY — a new device whose first pull found nothing restores a backup: the sharing roster on the relays is still there after', async () => {
    // Measured on v1.1 (Claude Code's C1, in four starts; here in one): the restore forced the first-pull gate open, so
    // this device's own log — which holds no roster, a backup never carries one — replaced the relays' at once: the
    // next viewer slot went from 2 to nothing, and the next viewer added would get slot 0's key again.
    // ⚠ Only the NUMBER `nextViewerIndex` is written here: no viewer is made, so nothing in the keys area runs.
    begin();
    clock(T0 - 10 * DAY); await wake(null); await sync();            // the plan's home
    log(R1); useStore.getState().setIncome(4100); await settle();
    useStore.getState().emitPlanSets([['nextViewerIndex', 2]] as never);   // two viewer slots handed out
    await real(2600); await sync();
    expect(onRelays('nextViewerIndex'), 'FIRST PULL EMPTY premise: the relays\' plan holds the next slot').toEqual([2]);
    const file = exported();                                         // income 4,100
    expect('nextViewerIndex' in file.plan.settings || 'viewers' in file.plan.settings, 'FIRST PULL EMPTY premise: a backup carries no roster').toBe(false);
    clock(T0 - 5 * DAY); useStore.getState().setIncome(4600); await real(2600); await sync();   // changed since: the relays' plan says 4,600

    clock(T0); await newDevice();
    relay.mute = true; await sync(); relay.mute = false;             // its first pull comes back with nothing
    expect([useStore.getState().initialSettingsPullDone, planLoaded()], 'FIRST PULL EMPTY premise: the pull is done, and found no plan').toEqual([true, false]);
    useStore.getState().applyPlanBackup(file);
    expect([useStore.getState().initialSettingsPullDone, planLoaded()], 'FIRST PULL EMPTY the backup is its plan; the gate is shut until a pull reads the relays').toEqual([false, true]);
    await settle(); await real(2600);                                // the publishes' own debounce, and more
    expect(onRelays('nextViewerIndex'), 'FIRST PULL EMPTY nothing went out over the relays\' plan').toEqual([2]);
    await sync();                                                    // the next sync: it reads the relays first
    expect(onRelays('nextViewerIndex'), 'FIRST PULL EMPTY after it: the roster is still on the relays').toEqual([2]);
    expect(useStore.getState().nextViewerIndex, 'FIRST PULL EMPTY and this device holds it').toBe(2);
    expect(ids(), 'FIRST PULL EMPTY with the journal').toEqual(['r1']);
    // The pull that came first took nothing from the restore: the backup's settings are still this device's, and the
    // relays' (its events are the newest — the pull unions the two logs, it does not replace this device's).
    expect(useStore.getState().income, 'FIRST PULL EMPTY the backup\'s setting stands after the pull').toBe(4100);
    expect(onRelays('income')?.at(-1), 'FIRST PULL EMPTY … and is the relays\' newest').toBe(4100);
    expect(useStore.getState().planDirty, 'FIRST PULL EMPTY and its own plan has gone out').toBe(false);
    clock(T0 + 20 * MIN); await newDevice(); await sync();
    expect([useStore.getState().nextViewerIndex, useStore.getState().income, planLoaded()], 'FIRST PULL EMPTY a device after it loads the roster and the backup\'s setting').toEqual([2, 4100, true]);
  }, 90_000);

  it('⭐ EMPTY RELAYS — relays that hold nothing of this key: the restore waits for one pull, then goes out — it is never stranded', async () => {
    // The other side of the gate: a key whose relays are empty (new relays, or the plan lived on a device now gone).
    begin();
    clock(T0 - 10 * DAY); await wake(null); log(R1); useStore.getState().setIncome(4100);
    const file = exported();                                         // a backup made on a device that never synced
    begin();                                                         // …and the relays hold nothing
    clock(T0); await newDevice();
    await sync();
    expect([useStore.getState().initialSettingsPullDone, planLoaded()], 'EMPTY RELAYS premise: pulled, no plan found').toEqual([true, false]);
    useStore.getState().applyPlanBackup(file);
    await settle(); await real(2600);
    expect(relay.events.has(PLAN_LOG), 'EMPTY RELAYS nothing of the plan goes out before a pull').toBe(false);
    await sync();
    expect(onRelays('income'), 'EMPTY RELAYS after one sync the relays hold the restored plan').toEqual([4100]);
    expect([useStore.getState().planDirty, useStore.getState().recordsDirty], 'EMPTY RELAYS nothing left to send').toEqual([false, false]);
    clock(T0 + 20 * MIN); await newDevice(); await sync();
    expect([ids(), useStore.getState().income, planLoaded()], 'EMPTY RELAYS and a new device loads it').toEqual([['r1'], 4100, true]);
  }, 90_000);

  it('⭐ BROUGHT BACK TRAVELS — an entry deleted here and brought back on the owner\'s word is back on every device, the one that still holds its "deleted" note too', async () => {
    begin();
    clock(T0 - 10 * DAY); await wake(null); await sync();
    log(R1); log(X); await settle();
    const file = exported();                                   // the backup holds X
    clock(T0); useStore.getState().deleteDayEvent('x'); await settle();
    const withNote = snap();                                   // a second device, as it is now: no X, and X's "deleted" note
    expect([ids(), Object.keys(useStore.getState().deletedDayEvents)], 'BROUGHT BACK TRAVELS premise: deleted, with its note').toEqual([['r1'], ['x']]);
    clock(T0 + 10 * MIN);
    const counts = useStore.getState().applyPlanBackup(file, { bringBack: true });
    expect([counts.days.stayDeleted, counts.revived, ids()], 'BROUGHT BACK TRAVELS on this device').toEqual([1, 1, ['r1', 'x']]);
    await settle();
    clock(T0 + 20 * MIN); await wake(withNote); await sync();
    expect(ids(), 'BROUGHT BACK TRAVELS the device that held the note takes the entry: it is stamped past the note').toEqual(['r1', 'x']);
    expect(useStore.getState().deletedDayEvents, 'BROUGHT BACK TRAVELS … and drops the note').toEqual({});
    clock(T0 + 30 * MIN); await newDevice(); await sync();
    expect(ids(), 'BROUGHT BACK TRAVELS and a device that never saw the plan').toEqual(['r1', 'x']);
  }, 60_000);
});

describe('⭐ Restore\'s Undo, through the sync', () => {
  it('⭐ UNDO TRAVELS — the setting put back is the one a new device loads; the journal is as the restore left it', async () => {
    begin();
    clock(T0 - 10 * DAY); await wake(null); await sync();
    log(R1); useStore.getState().setIncome(4100); await settle();
    const file = exported();                                   // income 4,100
    clock(T0); useStore.getState().setIncome(4600); log(E); await settle();
    clock(T0 + 10 * MIN);
    const counts = useStore.getState().applyPlanBackup(file);
    expect(useStore.getState().income, 'UNDO TRAVELS premise: the restore set the backup\'s').toBe(4100);
    expect(counts.settingsChanged, 'UNDO TRAVELS premise: one setting changed').toBe(1);
    await settle();
    clock(T0 + 12 * MIN);
    expect(useStore.getState().undoRestore(), 'UNDO TRAVELS the undo').toEqual({ putBack: 1, left: 0, follows: 0, stays: [], moves: [] });
    expect(useStore.getState().income).toBe(4600);
    await real(2300); await settle();                          // the Undo is a plan edit: it goes out by the edit's own 2 s debounce
    expect(useStore.getState().planDirty, 'UNDO TRAVELS it went out by itself').toBe(false);
    clock(T0 + 30 * MIN); await newDevice(); await sync();
    expect(useStore.getState().income, 'UNDO TRAVELS a new device loads the value put back').toBe(4600);
    expect(ids(), 'UNDO TRAVELS and the whole journal').toEqual(['e', 'r1']);
  }, 60_000);
});

describe('⭐ Restore, through the sync — an older balance from a backup never goes over a newer one another device entered (v1.7; the owner\'s call, 2026-12-22)', () => {
  // On v1.6 (and v1.4, and `main`) a restore sent every setting as said now: the backup's older balance was the newest
  // word, and won on every device once the logs met — the first story from a phone that had only not synced yet.
  const RD = { id: 'rd', kind: 'balanceReading', date: '2025-12-28', reading: { strikeBal: 6400, strikeLtv: 0.1, cbBal: 300, cbLiqPrice: 41000 } };
  const balances = () => { const s = useStore.getState(); return [s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf, s.cbLoanBalance, s.cbLoanBalanceAsOf]; };
  const BACKUPS = [6400, '2025-12-28', 300, '2025-12-28'], NEWER = [7000, '2026-01-04', 250, '2026-01-04'];
  const typeNewer = () => { useStore.getState().setAdvisorActualBlocBalance(7000); useStore.getState().setCbLoanBalance(250); };
  const sent = async () => { await settle(); await real(2300); await settle(); };   // a plan edit's own debounce, and more

  // Batch 3 — the Undo leaves the two balances alone: the reading the restore brought stays in the journal, and is newer than the 6,000 typed on Dec 24.
  // Before, the phone went back to 6,000 as of Dec 24 for as long as it had not synced, under a journal that said 6,400 as of Dec 28.
  it('⭐ NEWER ELSEWHERE — a phone that has not synced since restores an older backup: the balances typed at home since are every device\'s once it syncs; the same where it taps Undo first, which leaves the ones its journal sets, and says so', async () => {
    begin();
    clock(T0 - 12 * DAY); await wake(null); await sync();
    useStore.getState().setAdvisorActualBlocBalance(6000); log(R1); await sent();
    const phone = snap();                                      // the phone's last sync: 6,000
    clock(T0 - 8 * DAY); log(RD); await sent();
    const file = exported();                                   // the backup: 6,400 and 300, from the reading
    clock(T0 - DAY); typeNewer(); await sent();
    const home = snap(), held = new Map(relay.events);
    for (const undo of [false, true]) {
      const tag = `NEWER ELSEWHERE${undo ? ', UNDONE' : ''}`;
      relay.events = new Map(held);
      clock(T0); await wake(phone);
      expect(balances().slice(0, 2), `${tag} premise: the phone does not know`).toEqual([6000, '2025-12-24']);
      useStore.getState().applyPlanBackup(file);
      expect(balances(), `${tag} right after: the backup's, as the preview said`).toEqual(BACKUPS);
      if (undo) { clock(T0 + MIN); expect([useStore.getState().undoRestore().stays, balances()], `${tag} the reading it brought sets them still`).toEqual([['advisorActualBlocBalance', 'cbLoanBalance'], BACKUPS]); }
      clock(T0 + 5 * MIN); await sync(); await sent();
      expect(balances(), `${tag} the phone, once it has synced`).toEqual(NEWER);
      clock(T0 + 20 * MIN); await wake(home); await sync();
      expect(balances(), `${tag} at home nothing moved`).toEqual(NEWER);
    }
  }, 90_000);

  // Batch 3 — with the switch off the reading stays deleted, and nothing in the journal says these balances: they show with no date. (Before: as of
  // Dec 28, the deleted reading's day.)
  it('⭐ THE PLAN COMES LATE — a new device that pulled its journal and not its plan restores: it shows the backup\'s balances, with their date only where the reading they came from is back, and the newer ones when the plan arrives', async () => {
    begin();
    clock(T0 - 8 * DAY); await wake(null); await sync();
    log(R1); log(RD); await sent();
    const file = exported();
    clock(T0 - 5 * DAY); useStore.getState().deleteDayEvent('rd'); await settle();
    clock(T0 - DAY); typeNewer(); await sent();
    const home = snap(), held = new Map(relay.events);
    for (const bringBack of [false, true]) {
      const tag = `THE PLAN COMES LATE${bringBack ? ', THE SWITCH ON' : ''}`;
      relay.events = new Map(held); relay.hide = PLAN_LOG;
      clock(T0); await newDevice(); await sync();
      expect([planLoaded(), ids(), Object.keys(useStore.getState().deletedDayEvents), balances()], `${tag} premise: the journal and its note, no plan, no balances`).toEqual([false, ['r1'], ['rd'], [0, null, 0, null]]);
      useStore.getState().applyPlanBackup(file, { bringBack });
      expect(balances(), `${tag} right after: the backup's — never the app's starting 0 (v1.6)`).toEqual(bringBack ? BACKUPS : [6400, null, 300, null]);
      relay.hide = ''; await settle();
      clock(T0 + 5 * MIN); await sync(); await sent();
      expect(balances(), `${tag} the plan has come: the newer balances`).toEqual(NEWER);
      expect(ids(), `${tag} the journal`).toEqual(bringBack ? ['r1', 'rd'] : ['r1']);
      clock(T0 + 20 * MIN); await wake(home); await sync();
      expect(balances(), `${tag} at home nothing moved`).toEqual(NEWER);
    }
  }, 90_000);

  it('⭐ NO PLAN COMES — the control: where the relays hold no plan any more, the backup\'s balances are the plan\'s, here and on the next new device', async () => {
    begin();
    clock(T0 - 8 * DAY); await wake(null); await sync();
    log(R1); log(RD); await sent();
    const file = exported();
    relay.events.delete(PLAN_LOG);
    clock(T0); await newDevice(); await sync();
    expect(planLoaded(), 'NO PLAN COMES premise').toBe(false);
    useStore.getState().applyPlanBackup(file);
    await settle(); clock(T0 + 5 * MIN); await sync(); await sent();
    // (Batch 3: said twice there, by the backup's own word and by this device's note of what its journal gives. One balance.)
    expect([balances(), [...new Set(onRelays('advisorActualBlocBalance'))]], 'NO PLAN COMES the backup\'s, and the relays hold it').toEqual([BACKUPS, [6400]]);
    clock(T0 + 20 * MIN); await newDevice(); await sync();
    expect([planLoaded(), balances()], 'NO PLAN COMES a device after it').toEqual([true, BACKUPS]);
  }, 60_000);
});
