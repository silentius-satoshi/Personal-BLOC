// Hardening 2 — the sync's clocks (A3-6), run through the sync itself: one owner key, devices that wake in turn (each
// wake a fresh module graph — the store, the sync, the publish module's memory of its last created_at per tag — as a
// second device or a reload is), and one fake relay that keeps the newest event per d-tag. The real publish, pull and
// merge; the clock moved with fake Date only. Figures invented (the repo is public).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mergeRecords } from '../../../simulation/mergeRecords';

const relay = vi.hoisted(() => ({
  events: new Map<string, { kind: number; created_at: number; tags: string[][]; content: string; id: string; sig: string; pubkey: string }>(),
  published: [] as string[],
}));
const dOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '';

vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync(_r: string[], filter: Record<string, unknown>) {
      const want = (filter['#d'] as string[] | undefined) ?? [];
      return [...relay.events.values()].filter((e) => want.includes(dOf(e)));
    }
    publish(relays: string[], ev: { created_at: number; tags: string[][] }) {
      const d = dOf(ev);
      const prev = relay.events.get(d);
      if (!prev || ev.created_at >= prev.created_at) relay.events.set(d, ev as never);   // a relay keeps the newer copy
      relay.published.push(d);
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

const signer = {
  nip44: { decrypt: async (_pk: string, c: string) => c, encrypt: async (_pk: string, p: string) => p },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => ({ ...e, pubkey: 'ownerpk', id: 'id' + Math.random().toString(16).slice(2), sig: 'sig' }),
};
const DAY = 86_400_000;
const MIN = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0, 0);
const R1 = { id: 'r1', kind: 'cbCollateralReading', date: '2025-12-26', ts: T0 - 10 * DAY, cbCollateral: 1 } as never;
const E = { id: 'e', kind: 'cbCollateralReading', date: '2026-01-05', ts: T0, cbCollateral: 2 } as never;

const KEYS = ['dayLog', 'deletedDayEvents', 'monthlyLog', 'deletedMonths', 'cbCollateralBtc', 'strikeCollateralBtc', 'recordsDirty',
  'lastRecordsSyncAt', 'planEvents', 'income', 'expenses', 'lastPlanEventsSyncAt', 'planDirty', 'simpleMode', 'btcBuyingUnit',
  'lastPrefsSyncAt'] as const;
type Snap = Record<(typeof KEYS)[number], unknown>;
const snap = (): Snap => Object.fromEntries(KEYS.map((k) => [k, structuredClone((useStore.getState() as unknown as Record<string, unknown>)[k])])) as Snap;
const FRESH = { dayLog: [], deletedDayEvents: {}, monthlyLog: [], deletedMonths: {}, recordsDirty: false, lastRecordsSyncAt: null,
  planEvents: [], income: 4000, expenses: 3500, lastPlanEventsSyncAt: null, planDirty: false, simpleMode: false, btcBuyingUnit: 'btc',
  lastPrefsSyncAt: null };

/** A device wakes: its own journal and plan, a fresh session (the journal's known state reset, the first pull not done). */
async function wake(dev: Snap | null) {
  vi.resetModules();
  ({ useStore } = await import('../../../store/useStore'));
  ({ syncNow } = await import('../syncNow'));
  ({ journalIdle } = await import('../journalState'));
  useStore.setState({
    isAuthenticated: true, nostrSigner: signer as never, nostrPubkey: 'ownerpk', nostrSigningMethod: 'local',
    nostrRelays: ['wss://relay.test'], viewerMode: false, keyProvenance: null, backupVerifiedAt: null,
    planLoaded: true, initialSettingsPullDone: false, viewers: [], nextViewerIndex: 0,
    pendingViewerRevocations: [], prefsDirty: false, hasCbLoan: true,
    ...(dev ?? FRESH),
  } as never);
}
const real = (ms: number) => new Promise((r) => globalThis.setTimeout(r, ms));
async function settle() { await real(700); await journalIdle(); await real(50); await journalIdle(); }
async function sync() { const ok = await syncNow({} as never); await settle(); return ok; }
afterEach(() => { vi.useRealTimers(); });

describe('A3-6 — a device whose clock runs behind: its delete, correction, undo, sign-off, plan edit and preference hold', () => {
  /** The phone (right clock) logs E at T0; the laptop, its clock `skew` off, deletes or corrects E ten minutes later. */
  async function story(skew: number, action: 'delete' | 'edit') {
    relay.events.clear(); relay.published.length = 0;
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0 - 10 * DAY); await wake(null); await sync();
    useStore.getState().addDayEvent(R1); await settle();
    vi.setSystemTime(T0); useStore.getState().addDayEvent(E); await settle();
    let A = snap();
    vi.setSystemTime(T0 + 10 * MIN + skew); await wake(null); await sync();
    if (action === 'delete') useStore.getState().deleteDayEvent('e');
    else useStore.getState().updateDayEvent({ ...(E as object), cbCollateral: 1.5 } as never);
    await settle();
    let B = snap();
    const took = (B.dayLog as Array<{ id: string; cbCollateral?: number }>).find((x) => x.id === 'e');
    vi.setSystemTime(T0 + 15 * MIN); await wake(A); await sync(); A = snap();
    vi.setSystemTime(T0 + 20 * MIN + skew); await wake(B); await sync(); B = snap();
    return { A, B, took };
  }
  const eOf = (s: Snap) => (s.dayLog as Array<{ id: string; cbCollateral?: number }>).find((x) => x.id === 'e');

  it('⭐ DELETE — the laptop an hour slow: its delete holds on both devices', async () => {
    const { A, B, took } = await story(-60 * MIN, 'delete');
    expect(took, 'PREMISE the delete took on the laptop').toBeUndefined();
    expect(eOf(A), 'the phone loses it').toBeUndefined();
    expect(eOf(B), 'the laptop keeps it deleted').toBeUndefined();
    expect(A.cbCollateralBtc, 'both read R1\'s 1 ₿').toBe(1);
    expect(B.cbCollateralBtc).toBe(1);
  }, 60_000);

  it('DELETE CONTROL — the clocks agreeing: the same', async () => {
    const { A, B } = await story(0, 'delete');
    expect(eOf(A)).toBeUndefined(); expect(eOf(B)).toBeUndefined();
  }, 60_000);

  it('⭐ EDIT — the laptop an hour slow: its correction holds on both devices', async () => {
    const { A, B, took } = await story(-60 * MIN, 'edit');
    expect(took?.cbCollateral, 'PREMISE the edit took on the laptop').toBe(1.5);
    expect(eOf(A)?.cbCollateral, 'the phone takes it').toBe(1.5);
    expect(eOf(B)?.cbCollateral, 'the laptop keeps it').toBe(1.5);
  }, 60_000);

  it('EDIT CONTROL — the clocks agreeing: the same', async () => {
    const { A, B } = await story(0, 'edit');
    expect(eOf(A)?.cbCollateral).toBe(1.5); expect(eOf(B)?.cbCollateral).toBe(1.5);
  }, 60_000);

  it('⭐ SIGN-OFF — a month signed off on a clock an hour slow is stamped past the copy it replaces, and holds at the merge', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0 + 10 * MIN - 60 * MIN);   // the laptop's clock: ten minutes after the phone's write, an hour slow
    await wake(null);
    const onPhone = { month: 3, date: '2026-01-05', loggedAt: T0, updatedAt: T0, source: 'daily', confirmed: false } as never;
    useStore.setState({ monthlyLog: [onPhone] } as never);
    useStore.getState().upsertLogEntry({ ...(onPhone as object), confirmed: true } as never);
    const stamped = (useStore.getState().monthlyLog as Array<{ updatedAt: number }>)[0].updatedAt;
    expect(stamped, 'past the phone\'s stamp, not the laptop\'s clock').toBe(T0 + 1);
    const none = { deletions: {}, dayLog: [], dayLogDeletions: {} };
    const merged = mergeRecords({ entries: useStore.getState().monthlyLog, ...none }, { entries: [onPhone], ...none }, { preferLocalOnTie: false });
    expect((merged.entries[0] as { confirmed?: boolean }).confirmed, 'the sign-off holds').toBe(true);
    await settle();   // its own journal timer ends here, not in the next test (5d, m9)
  });

  it('⭐ RE-LOG — a month logged again on a clock an hour slow is stamped past the tombstone it lifts, and holds at the merge (5d, m4)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0 + 10 * MIN - 60 * MIN);
    await wake(null);
    // the phone deleted month 3 at T0 — its tombstone reached this device, which holds no entry for the month
    useStore.setState({ monthlyLog: [], deletedMonths: { 3: T0 } } as never);
    useStore.getState().upsertLogEntry({ month: 3, date: '2026-01-05', loggedAt: T0 - DAY, source: 'daily', confirmed: true } as never);
    const stamped = (useStore.getState().monthlyLog as Array<{ updatedAt: number }>)[0].updatedAt;
    expect(Date.now(), 'PREMISE the laptop\'s clock is behind the tombstone').toBeLessThan(T0);
    expect(stamped, 'past the tombstone, not the laptop\'s clock').toBe(T0 + 1);
    const none = { dayLog: [], dayLogDeletions: {} };
    // the phone still holds its tombstone: the month logged again outlives it
    const merged = mergeRecords({ entries: useStore.getState().monthlyLog, deletions: useStore.getState().deletedMonths, ...none }, { entries: [], deletions: { 3: T0 }, ...none }, { preferLocalOnTie: false });
    expect(merged.entries.map((e) => e.month), 'the month logged again holds').toEqual([3]);
    expect(merged.deletions[3], 'and its tombstone is dropped').toBeUndefined();
    await settle();
  });

  it('⭐ MONTH DELETE — a month deleted on a clock an hour slow: its tombstone is past the entry\'s stamp, and holds at the merge', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0 + 10 * MIN - 60 * MIN);
    await wake(null);
    const onPhone = { month: 3, date: '2026-01-05', loggedAt: T0, updatedAt: T0, source: 'daily', confirmed: false } as never;
    useStore.setState({ monthlyLog: [onPhone] } as never);
    useStore.getState().deleteLogEntry(3);
    const tomb = (useStore.getState().deletedMonths as Record<number, number>)[3];
    expect(Date.now(), 'PREMISE the laptop\'s clock is behind the entry\'s stamp').toBeLessThan(T0);
    expect(tomb, 'past the phone\'s stamp, not the laptop\'s clock').toBe(T0 + 1);
    const none = { dayLog: [], dayLogDeletions: {} };
    const merged = mergeRecords({ entries: [], deletions: useStore.getState().deletedMonths, ...none }, { entries: [onPhone], deletions: {}, ...none }, { preferLocalOnTie: false });
    expect(merged.entries, 'the delete holds').toEqual([]);
    await settle();   // its own journal timer ends here, not in the next test (5d, m9)
  });

  it('⭐ UNDO — a delete undone on a clock an hour slow: the restored event is past its tombstone, and survives the merge', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0 + 10 * MIN - 60 * MIN);
    await wake(null);
    useStore.setState({ dayLog: [R1, E] } as never);
    useStore.getState().deleteDayEvent('e');
    const tomb = (useStore.getState().deletedDayEvents as Record<string, number>).e;
    expect(tomb, 'PREMISE the tombstone is one past the event').toBe(T0 + 1);
    useStore.getState().undoDayEventDeletion(E);
    const back = (useStore.getState().dayLog as Array<{ id: string; ts: number }>).find((x) => x.id === 'e');
    expect(back?.ts, 'past the tombstone it lifts, not the laptop\'s clock').toBe(T0 + 2);
    // the phone still holds the tombstone the laptop published before the Undo: the restored event outlives it
    const none = { entries: [], deletions: {} };
    const merged = mergeRecords({ ...none, dayLog: useStore.getState().dayLog, dayLogDeletions: useStore.getState().deletedDayEvents },
      { ...none, dayLog: [R1], dayLogDeletions: { e: tomb } }, { preferLocalOnTie: false });
    expect(merged.dayLog.map((x) => x.id).sort(), 'the Undo holds').toEqual(['e', 'r1']);
    expect(merged.dayLogDeletions.e, 'and its tombstone is dropped').toBeUndefined();
    await settle();   // its own journal timer ends here, not in the next test (5d, m9)
  });

  it('⭐ OWN READING — a Strike move corrected on a slow clock is stamped past its own reading too, so the reading\'s new total holds', async () => {
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0 + 10 * MIN - 60 * MIN);
    await wake(null);
    const move = { id: 'm', kind: 'deposit', target: 'strike', date: '2026-01-05', ts: T0, amount: 0.1 } as never;
    // its own reading — same day, same place — last written five minutes after the move, on a clock that was right
    const reading = { id: 'rd', kind: 'balanceReading', date: '2026-01-05', ts: T0 + 5 * MIN, at: T0, reading: { strikeCollateral: 1.1 } } as never;
    useStore.setState({ dayLog: [move, reading] } as never);
    useStore.getState().updateDayEvent({ ...(move as object), amount: 0.2 } as never);
    const log = useStore.getState().dayLog as Array<{ id: string; ts: number; amount?: number; reading?: { strikeCollateral?: number } }>;
    const m = log.find((x) => x.id === 'm')!; const r = log.find((x) => x.id === 'rd')!;
    expect(r.reading?.strikeCollateral, 'PREMISE the reading moved with the move').toBe(1.2);
    expect(m.ts, 'one stamp for both, past the reading\'s').toBe(T0 + 5 * MIN + 1);
    expect(r.ts).toBe(T0 + 5 * MIN + 1);
    const none = { entries: [], deletions: {}, dayLogDeletions: {} };
    const merged = mergeRecords({ ...none, dayLog: useStore.getState().dayLog }, { ...none, dayLog: [move, reading] }, { preferLocalOnTie: false });
    expect((merged.dayLog.find((x) => x.id === 'rd') as { reading: { strikeCollateral: number } }).reading.strikeCollateral, 'the new total holds').toBe(1.2);
    await settle();   // its own journal timer ends here, not in the next test (5d, m9)
  });

  async function planStory(skew: number) {
    relay.events.clear(); relay.published.length = 0;
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0); await wake(null); await sync();
    useStore.getState().emitPlanSets([['income', 5000]]); await real(2600); await settle();
    let A = snap();
    vi.setSystemTime(T0 + 10 * MIN + skew); await wake(null); await sync();
    useStore.getState().emitPlanSets([['expenses', 3000]]); await real(2600); await settle();
    const B = snap();
    vi.setSystemTime(T0 + 15 * MIN); await wake(A); await sync(); A = snap();
    return { A, B };
  }

  it('⭐ PLAN — the laptop an hour slow: its plan edit reaches the relays, newer than the copy it last saw, and the phone takes it', async () => {
    const { A, B } = await planStory(-60 * MIN);
    expect(B.expenses, 'PREMISE the edit took on the laptop').toBe(3000);
    expect(A.income, 'the phone keeps its own edit').toBe(5000);
    expect(A.expenses, 'and takes the laptop\'s').toBe(3000);
  }, 60_000);

  it('PLAN CONTROL — the clocks agreeing: the same', async () => {
    const { A } = await planStory(0);
    expect(A.income).toBe(5000);
    expect(A.expenses).toBe(3000);
  }, 60_000);

  async function prefsStory(skew: number) {
    relay.events.clear(); relay.published.length = 0;
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(T0); await wake(null); await sync();
    useStore.getState().setSimpleMode(true); await real(2600); await settle();
    let A = snap();
    vi.setSystemTime(T0 + 10 * MIN + skew); await wake(null); await sync();
    const took = snap();
    useStore.getState().setBtcBuyingUnit('sats'); await real(2600); await settle();
    const B = snap();
    vi.setSystemTime(T0 + 15 * MIN); await wake(A); await sync(); A = snap();
    return { A, B, took };
  }

  it('⭐ PREFS — the laptop an hour slow: its preference reaches the relays, newer than the copy it last saw, and the phone takes it', async () => {
    const { A, B, took } = await prefsStory(-60 * MIN);
    expect(took.simpleMode, 'PREMISE the laptop took the phone\'s preference first').toBe(true);
    expect(B.btcBuyingUnit, 'PREMISE the change took on the laptop').toBe('sats');
    expect(A.btcBuyingUnit, 'the phone takes it').toBe('sats');
    expect(A.simpleMode, 'and keeps its own').toBe(true);
  }, 60_000);

  it('PREFS CONTROL — the clocks agreeing: the same', async () => {
    const { A } = await prefsStory(0);
    expect(A.btcBuyingUnit).toBe('sats');
    expect(A.simpleMode).toBe(true);
  }, 60_000);
});
