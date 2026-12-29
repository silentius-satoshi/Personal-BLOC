import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Restore (BL74, call 1; spec `pbloc-spec-restore-v1`) on the REAL store: the backup's journal is ADDED to this device's
// in one commit, the settings are the backup's, and the Undo puts back the settings a restore changed — never the
// journal. The rules themselves are lib/backup/restorePlan's (its own test has them and the sweep); here: that the store
// applies exactly that plan, atomically, and what the Undo record is, does and never does. Round synthetic figures only
// (the repo is public). Each ⭐ carries its tag; the spec's Appendix P lists the planted bug that turns it red.
vi.hoisted(() => {
  const shim = () => {
    const mem = new Map<string, string>();
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)); },
      removeItem: (k: string) => { mem.delete(k); },
      clear: () => { mem.clear(); },
    };
  };
  (globalThis as unknown as { localStorage: unknown }).localStorage = shim();
  (globalThis as unknown as { sessionStorage: unknown }).sessionStorage = shim();
});

import { useStore, partializeState } from '../useStore';
import { buildSettingsPayload, buildViewerSnapshotPayload } from '../payloads';
import { SETTINGS_FIELDS, VIEWER_SETTINGS_FIELDS, PREFS_FIELDS, PLAN_EVENT_FIELDS, VALIDATE_WHITELIST, APPLY_FIELDS } from '../settingsFields';
import { buildPlanBackup, type PlanBackup } from '../../lib/backup/exportPlan';
import { planRestore, saidAt } from '../../lib/backup/restorePlan';
import { foldPlanEvents, unionPlanEvents } from '../../lib/planEvents/fold';
import { newestReading } from '../../simulation/balances';
import { mergeRecords } from '../../simulation/mergeRecords';
import { toLocalISO, todayLocalISO } from '../../utils/format';
import { validatePlanBackup } from '../../lib/backup/validatePlanBackup';
import { CURRENT_STORE_VERSION } from '../../lib/storeVersion';
import type { DayEvent } from '../../simulation/types';

const DAY = 86_400_000;
const SEED_CB = 60_000;   // the app's own starting Coinbase balance, never dated (cbLoanSlice): what a device that never had one shows
const NOW = Date.now();
const T = (daysAgo: number) => NOW - daysAgo * DAY;   // one clock for the file: the same call gives the same stamp
const reading = (id: string, date: string, ts: number, strikeBal: number, strikeCollateral: number): DayEvent =>
  ({ id, date, ts, kind: 'balanceReading', reading: { strikeBal, strikeLtv: 0.2, strikeCollateral } });
const draw = (id: string, date: string, ts: number, amount: number): DayEvent => ({ id, date, ts, kind: 'draw', amount });

const OLD = reading('r-old', '2026-02-01', T(30), 5000, 1.5);
const A = draw('a', '2026-02-03', T(28), 300);
const LATER = draw('later', '2026-03-02', T(4), 250);               // logged AFTER the backup
const NEWER = reading('r-new', '2026-03-05', T(2), 6400, 1.75);     // …and a reading after it

/** The backup: the device as it was a month ago — its journal without the two later entries, its settings then. */
const backup = (settings: Record<string, unknown> = {}, dayLog: DayEvent[] = [OLD, A]): PlanBackup => ({
  format: 'personal-bloc-plan-backup', schemaVersion: 1, storeVersion: CURRENT_STORE_VERSION, exportedAt: new Date(T(27)).toISOString(),
  plan: {
    settings: { income: 5000, expenses: 2500, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01', ...settings },
    records: { monthlyLog: [], deletedMonths: {}, dayLog, deletedDayEvents: {} },
  },
});
/** What a log holds of a balance: the figure and its date, said at one time — typed ('hand'), or the app's note of what its journal gave ('reading'). */
const word = (value: number, day: string | null, ts: number, by: 'hand' | 'reading' = 'hand', device = 'me', figure = 'advisorActualBlocBalance') =>
  [[figure, value], [`${figure}AsOf`, day]].map(([field, v]) => ({ id: `${field}-${ts}-${device}`, ts, device, kind: 'set' as const, field, value: v, by }));
const st = () => useStore.getState();
/** The newest plan event for a field (the log is compacted as it grows — a burst leaves one event per field). */
const latest = (field: string) => st().planEvents.filter((e) => e.field === field).reduce((a, b) => (b.ts >= a.ts ? b : a));
const read = (k: string) => (st() as unknown as Record<string, unknown>)[k];
const ids = () => st().dayLog.map((e) => e.id).sort();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });   // no publish kick ever fires
  useStore.setState({
    isAuthenticated: false, nostrSigner: null, nostrPubkey: 'pk-one', viewerMode: false, nostrAuthEnabled: false, keyProvenance: 'imported',
    planLoaded: true, initialSettingsPullDone: true, planEvents: word(6400, '2026-03-05', T(2) + 1, 'reading'), planDirty: false, prefsDirty: false, recordsDirty: false, restoreUndo: null,
    advisorStartDate: '2026-01-01',
    income: 4000, expenses: 3000, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-05',
    monthlyLog: [], deletedMonths: {}, dayLog: [OLD, A, LATER, NEWER], deletedDayEvents: {},
    cbCollateralBtc: 0, strikeCollateralBtc: 9.9,
  } as never);
});
const chance = Math.random;   // a word's id ends in a random mark, which settles a tie of two at one time: each seed of a replay draws its own marks, so it plays the same every time
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  Math.random = chance;
});

describe('⭐ Restore on the store — the journal is added, in one commit', () => {
  it('⭐ ONE DEVICE — an older backup restored on the device that made it loses nothing logged since', () => {
    const counts = st().applyPlanBackup(backup());
    expect(ids(), 'ONE DEVICE the two later entries are still here').toEqual(['a', 'later', 'r-new', 'r-old']);
    expect(counts.days, 'ONE DEVICE the counts').toEqual({ broughtBack: 0, updated: 0, already: 2, kept: 2, stayDeleted: 0 });
    expect(st().recordsDirty, 'ONE DEVICE the journal goes out').toBe(true);
    expect(st().strikeCollateralBtc, 'ONE DEVICE Strike\'s collateral is the newest reading\'s (the merged journal\'s)').toBe(1.75);
  });

  it('⭐ BROUGHT BACK — entries the device lost come back, beside what it logged since', () => {
    useStore.setState({ dayLog: [LATER, NEWER] } as never);   // it lost the two older ones
    const counts = st().applyPlanBackup(backup());
    expect(ids()).toEqual(['a', 'later', 'r-new', 'r-old']);
    expect(counts.days).toMatchObject({ broughtBack: 2, kept: 2 });
  });

  it('⭐ SAME COUNTS — what the preview counted is what the apply returns and does, in all four parts of the journal', () => {
    const month = (n: number, at: number) => ({ month: n, date: `2026-0${n}-01`, btcBought: 0, income: 0, paydown: 0, strikeBal: 1000 * n,
      strikeLtv: 0.2, loggedAt: at, updatedAt: at, expensesActual: 0, source: 'daily', confirmed: false });
    useStore.setState({ dayLog: [LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [month(3, T(3))], deletedMonths: { 1: T(1) } } as never);
    const file = backup();
    file.plan.records.monthlyLog = [month(1, T(29)), month(2, T(28))];   // month 1 deleted here since; month 2 lost
    file.plan.records.deletedDayEvents = { gone: T(40) };                // a note for an entry this device does not hold
    const preview = planRestore(st(), file);
    const applied = st().applyPlanBackup(file);
    expect(applied, 'SAME COUNTS').toEqual(preview.counts);
    expect({ entries: st().monthlyLog, deletions: st().deletedMonths, dayLog: st().dayLog, dayLogDeletions: st().deletedDayEvents },
      'SAME COUNTS the journal is the plan\'s, all four parts').toEqual(preview.records);
    expect(applied.days, 'SAME COUNTS premise: the entries are not trivial').toMatchObject({ broughtBack: 1, stayDeleted: 1, kept: 2 });
    expect(applied.months, 'SAME COUNTS premise: nor the months').toMatchObject({ broughtBack: 1, stayDeleted: 1, kept: 1 });
    expect(st().monthlyLog.map((e) => e.month), 'SAME COUNTS the months after').toEqual([2, 3]);
    expect(st().deletedDayEvents, 'SAME COUNTS both notes are held').toEqual({ a: T(1), gone: T(40) });
  });

  it('⭐ ONE COMMIT — a watcher sees the old plan, then the new one whole: one change', () => {
    const seen: Array<{ income: number; days: number; events: number }> = [];
    const stop = useStore.subscribe((s) => seen.push({ income: s.income, days: s.dayLog.length, events: s.planEvents.length }));
    useStore.setState({ dayLog: [LATER], planEvents: word(6400, '2026-03-05', T(2)) } as never);
    seen.length = 0;
    st().applyPlanBackup(backup());
    stop();
    // Six events: this device's word on its balance (two), the backup's behind it (two), income and expenses.
    expect(seen, 'ONE COMMIT').toEqual([{ income: 5000, days: 3, events: 6 }]);
  });

  it('⭐ THE BALANCE STANDS — this device\'s newer-dated balance is left exactly as it is: the backup\'s word on it goes in the log at the time it was said, behind it; the rest at ONE ts', () => {
    // The balance as another device typed it two days ago. On v1.1 the restore re-wrote this device's figure at its own
    // (newest) ts, so it went over any newer event this device had not pulled yet.
    useStore.setState({ dayLog: [OLD, A, LATER], planEvents: word(6400, '2026-03-05', T(2), 'hand', 'other') } as never);
    const counts = st().applyPlanBackup(backup());
    expect(counts.datedKept, 'THE BALANCE STANDS premise: the rule kept it').toBe(1);
    expect([read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')], 'THE BALANCE STANDS the scalar').toEqual([6400, '2026-03-05']);
    const evs = st().planEvents;
    expect(evs.filter((e) => e.field.startsWith('advisorActualBlocBalance')).map((e) => [e.value, e.ts, e.device]), 'THE BALANCE STANDS its words: the one that was there, and the backup\'s behind it')
      .toEqual([[6400, T(2), 'other'], ['2026-03-05', T(2), 'other'], [5000, saidAt('2026-02-01'), 'backup'], ['2026-02-01', saidAt('2026-02-01'), 'backup']]);
    const restores = evs.filter((e) => e.device !== 'other' && e.device !== 'backup');
    expect(restores.map((e) => e.field).sort(), 'THE BALANCE STANDS the restore\'s own events').toEqual(['expenses', 'income']);
    expect(new Set(restores.map((e) => e.ts)).size, 'THE BALANCE STANDS one ts for the whole restore').toBe(1);
    expect(restores.find((e) => e.field === 'income')!.value, 'THE BALANCE STANDS the other settings are the file\'s').toBe(5000);
  });

  it('⭐ PAST THE LOG — the restore\'s events are stamped past every event this device holds, so they win the fold on any clock', () => {
    // An event a device whose clock ran ahead wrote "tomorrow". Stamped by this device's clock alone, the restore's
    // income would lose the fold to it everywhere.
    const ahead = NOW + DAY;
    useStore.setState({ planEvents: [{ id: 'income-ahead', ts: ahead, device: 'other', kind: 'set', field: 'income', value: 4000 }] } as never);
    st().applyPlanBackup(backup());
    expect(latest('income').value, 'PAST THE LOG the newest income is the restore\'s').toBe(5000);
    expect(latest('income').ts, 'PAST THE LOG … stamped past the one ahead').toBeGreaterThan(ahead);
  });

  it('⭐ CB COLLATERAL — Coinbase\'s collateral is the newest reading\'s in the MERGED journal: this device\'s where it is newer, the backup\'s where it brings back a newer one', () => {
    const cb = (id: string, date: string, ts: number, btc: number): DayEvent => ({ id, date, ts, kind: 'cbCollateralReading', cbCollateral: btc });
    const older = cb('cb-old', '2026-02-02', T(29), 1.25), newer = cb('cb-new', '2026-03-04', T(3), 2.5);
    useStore.setState({ dayLog: [older, newer], cbCollateralBtc: 2.5 } as never);
    st().applyPlanBackup(backup({}, [older]));
    expect(st().cbCollateralBtc, 'CB COLLATERAL this device\'s newer reading stays the source').toBe(2.5);
    useStore.setState({ dayLog: [older], cbCollateralBtc: 1.25 } as never);   // it lost the newer one
    st().applyPlanBackup(backup({}, [older, newer]));
    expect(st().cbCollateralBtc, 'CB COLLATERAL a newer reading brought back becomes the source').toBe(2.5);
  });

  it('⭐ FIRST PULL — the restore never forces the first-pull gate open: only a device that has pulled AND holds its plan publishes at once', () => {
    // BL75 (C1). Forced open — as it was, "to let the publishes proceed at once" — a device that had not read the
    // relays' plan replaced it with a log that holds no sharing roster (restoreSync's FIRST PULL EMPTY has the relays).
    const gate = (before: { initialSettingsPullDone: boolean; planLoaded: boolean }) => {
      useStore.setState({ ...before, nostrAuthEnabled: true } as never);
      st().applyPlanBackup(backup());
      const after = [st().initialSettingsPullDone, st().planLoaded];
      useStore.setState({ nostrAuthEnabled: false } as never);
      return after;
    };
    expect(gate({ initialSettingsPullDone: true, planLoaded: true }), 'FIRST PULL pulled, and holds its plan: open, as it was').toEqual([true, true]);
    expect(gate({ initialSettingsPullDone: false, planLoaded: true }), 'FIRST PULL not pulled this session: stays shut').toEqual([false, true]);
    expect(gate({ initialSettingsPullDone: true, planLoaded: false }), 'FIRST PULL pulled and found nothing: shut again, until a pull reads the relays').toEqual([false, true]);
    expect(gate({ initialSettingsPullDone: false, planLoaded: false }), 'FIRST PULL neither').toEqual([false, true]);
  });

  it('EVERY FIELD AN EVENT — a setting the file carries rides as an event even where it does not change', () => {
    st().applyPlanBackup(backup({ income: 4000 }));   // income is already 4,000
    expect(st().planEvents.some((e) => e.field === 'income' && e.value === 4000)).toBe(true);
  });
});

describe('⭐ Restore — entries deleted in this journal: they stay deleted, or come back on the owner\'s word (BL75)', () => {
  const deletedHere = () => useStore.setState({ dayLog: [LATER, NEWER], deletedDayEvents: { a: T(1), 'r-old': T(1) } } as never);

  it('⭐ STAYS DELETED — by default: the backup\'s copies are counted and dated for the screen, and the journal is as it was', () => {
    deletedHere();
    const counts = st().applyPlanBackup(backup());
    expect(ids(), 'STAYS DELETED').toEqual(['later', 'r-new']);
    expect([counts.days.stayDeleted, counts.revived, counts.deletedSpan], 'STAYS DELETED what the screen is told').toEqual([2, 0, { from: '2026-02-01', to: '2026-02-03' }]);
    expect(st().deletedDayEvents, 'STAYS DELETED the notes hold').toEqual({ a: T(1), 'r-old': T(1) });
    expect(st().applyPlanBackup(backup(), { bringBack: false }).revived, 'STAYS DELETED said in so many words').toBe(0);
  });

  it('⭐ BRING BACK — on the owner\'s word each comes back by the journal\'s own undo of a delete: past its note, in its old place, its month re-rolled', () => {
    deletedHere();
    const counts = st().applyPlanBackup(backup(), { bringBack: true });
    expect(ids(), 'BRING BACK both are back').toEqual(['a', 'later', 'r-new', 'r-old']);
    expect([counts.days.stayDeleted, counts.revived], 'BRING BACK counted: two were deleted here, two brought back').toEqual([2, 2]);
    expect(st().deletedDayEvents, 'BRING BACK the notes are lifted').toEqual({});
    const a = st().dayLog.find((e) => e.id === 'a')!;
    expect(a.ts, 'BRING BACK stamped past the note it lifts, so every device keeps it').toBeGreaterThan(T(1));
    expect((a as { at?: number }).at, 'BRING BACK … and it keeps its place in its day (first logged)').toBe(A.ts);
    expect({ ...a, ts: 0, at: 0 }, 'BRING BACK otherwise the backup\'s copy').toEqual({ ...A, ts: 0, at: 0 });
    const feb = st().monthlyLog.find((m) => m.month === 2);
    expect(feb?.expensesActual, 'BRING BACK its month is re-rolled: February counts the draw again').toBe(300);
    expect(st().recordsDirty, 'BRING BACK and the journal goes out').toBe(true);
    // Again, with nothing left deleted: nothing more comes back.
    const again = st().applyPlanBackup(backup(), { bringBack: true });
    expect([again.revived, again.days.stayDeleted, ids().length], 'BRING BACK twice is once').toEqual([0, 0, 4]);
  });

  it('BRING BACK, nothing to bring — the option changes nothing where the backup holds no entry deleted here', () => {
    const plain = structuredClone(st().dayLog);
    expect(st().applyPlanBackup(backup(), { bringBack: true }).revived).toBe(0);
    expect(st().dayLog).toEqual(plain);
  });
});

describe('⭐ Restore v1.3 on the store — the balances, a reopened month, the totals, an unreadable file', () => {
  const H = 3_600_000;
  const AM = reading('r-am', '2026-03-05', NOW - 10 * H, 6000, 1.5), PM = reading('r-pm', '2026-03-05', NOW - 4 * H, 6400, 1.75);
  const morning = (dayLog: DayEvent[] = [AM]) => backup({ advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-05' }, dayLog);
  const feb = (over: Record<string, unknown> = {}) => ({ month: 2, date: '2026-02-01', btcBought: 0, income: 0, paydown: 0, strikeBal: 5000, strikeLtv: 0.2,
    loggedAt: T(20), updatedAt: T(20), expensesActual: 300, source: 'daily', confirmed: false, ...over });

  it('⭐ READ THAT AFTERNOON, ON THE STORE — the morning\'s backup restored after an afternoon reading: the afternoon\'s balance stands, and the next entry keeps it', () => {
    useStore.setState({ dayLog: [AM, PM], planEvents: word(6400, '2026-03-05', PM.ts + 1, 'reading') } as never);
    const counts = st().applyPlanBackup(morning());
    expect(st().advisorActualBlocBalance, 'READ THAT AFTERNOON after the restore').toBe(6400);
    expect(counts.settingsChanged, 'READ THAT AFTERNOON only income and expenses change (the file\'s); the balance does not').toBe(2);
    st().addDayEvent(draw('next', '2026-03-06', NOW, 10));
    expect([st().advisorActualBlocBalance, st().advisorActualBlocBalanceAsOf], 'READ THAT AFTERNOON after the next entry').toEqual([6400, '2026-03-05']);
  });

  it('⭐ REOPENED — a bring-back into a signed-off month opens it again, and the counts say which', () => {
    useStore.setState({ dayLog: [OLD, LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [feb({ confirmed: true })] } as never);
    const counts = st().applyPlanBackup(backup(), { bringBack: true });
    expect(counts.revived, 'REOPENED premise: the February draw came back').toBe(1);
    expect(st().monthlyLog.find((m) => m.month === 2)?.confirmed, 'REOPENED February is open again').toBe(false);
    expect(counts.reopened, 'REOPENED counted').toEqual([2]);
    useStore.setState({ dayLog: [OLD, LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [feb({ confirmed: true })] } as never);
    expect(st().applyPlanBackup(backup()).reopened, 'REOPENED off: nothing opens').toEqual([]);
  });

  it('⭐ STALE AFTER A BRING-BACK — a month the bring-back rolled counts every entry again, so it is no longer named', () => {
    const gained = draw('g', '2026-02-10', T(25), 80);   // only in the backup; February's own copy here is the newer
    const setUp = () => useStore.setState({ dayLog: [OLD, LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [feb({ updatedAt: T(1) })] } as never);
    const file = backup({}, [OLD, A, gained]);
    (file.plan.records as { monthlyLog: unknown[] }).monthlyLog = [feb()];
    setUp();
    expect(st().applyPlanBackup(file).staleMonths, 'STALE off: February may not count the gained draw').toEqual([2]);
    setUp();
    expect(st().applyPlanBackup(file, { bringBack: true }).staleMonths, 'STALE on: February was rolled').toEqual([]);
  });

  it('⭐ UNREADABLE REFUSED — a backup with a balance reading that holds no reading writes nothing', () => {
    const before = structuredClone({ dayLog: st().dayLog, planEvents: st().planEvents, income: st().income });
    const broken = { id: 'b', date: '2026-03-05', ts: T(6), kind: 'balanceReading' } as unknown as DayEvent;
    const counts = st().applyPlanBackup(backup({}, [OLD, broken]), { bringBack: true });
    expect(counts.unreadable, 'UNREADABLE counted').toBe(1);
    expect({ dayLog: st().dayLog, planEvents: st().planEvents, income: st().income }, 'UNREADABLE nothing written').toEqual(before);
    expect(st().restoreUndo, 'UNREADABLE no record').toBeNull();
  });
});

/** What an Undo says it did: how many settings went back, how many were changed since — and, of the balances, those another word sets (none, where not said). */
const did = (over: Partial<ReturnType<ReturnType<typeof st>['undoRestore']>> = {}) => ({ putBack: 0, left: 0, follows: 0, stays: [], moves: [], ...over });

describe('⭐ Restore\'s Undo — the settings, and only while they are as the restore left them', () => {
  it('⭐ UNDO — the settings the restore changed go back; the record is used up', () => {
    st().applyPlanBackup(backup({ advisorStartDate: st().advisorStartDate }));   // a setting the file carries unchanged
    expect([st().income, st().expenses], 'UNDO premise: the restore changed them').toEqual([5000, 2500]);
    expect(st().restoreUndo?.units.map((u) => u.map((f) => f.field)), 'UNDO the record lists what changed').toEqual([['income'], ['expenses']]);
    const restoredAt = latest('income').ts;
    const result = st().undoRestore();
    expect(result, 'UNDO what it says it did').toEqual(did({ putBack: 2 }));
    expect([st().income, st().expenses], 'UNDO back as they were').toEqual([4000, 3000]);
    expect(st().restoreUndo, 'UNDO used up').toBeNull();
    expect([latest('income').value, latest('expenses').value], 'UNDO forward events, like any edit').toEqual([4000, 3000]);
    expect(latest('income').ts, 'UNDO newer than the restore\'s own events').toBeGreaterThan(restoredAt);
    expect(latest('advisorStartDate').ts, 'UNDO a setting the restore did not change gets no event').toBe(restoredAt);
    expect(st().planDirty, 'UNDO and it goes out').toBe(true);
    expect(st().undoRestore(), 'UNDO a second tap finds nothing').toEqual(did());
  });

  it('⭐ NEVER THE JOURNAL — an Undo leaves every entry the restore brought back, and writes no "deleted" note', () => {
    useStore.setState({ dayLog: [LATER, NEWER] } as never);
    st().applyPlanBackup(backup());
    const journal = structuredClone({ dayLog: st().dayLog, deletedDayEvents: st().deletedDayEvents, monthlyLog: st().monthlyLog, deletedMonths: st().deletedMonths });
    expect(journal.dayLog.length, 'NEVER THE JOURNAL premise: two came back').toBe(4);
    st().undoRestore();
    expect({ dayLog: st().dayLog, deletedDayEvents: st().deletedDayEvents, monthlyLog: st().monthlyLog, deletedMonths: st().deletedMonths }, 'NEVER THE JOURNAL').toEqual(journal);
  });

  it('⭐ AN EDIT SINCE STAYS — a setting changed after the restore is the newer word; the rest go back', () => {
    st().applyPlanBackup(backup());
    st().setIncome(5500);                                                    // edited since
    expect(st().undoRestore(), 'AN EDIT SINCE').toEqual(did({ putBack: 1, left: 1 }));
    expect([st().income, st().expenses]).toEqual([5500, 3000]);
  });

  it('⭐ A FIGURE AND ITS DATE — the pair goes back together, as one setting, on one mark; or stays whole where the balance was entered again since', () => {
    // The FILE's balance is the newer one here (typed on Mar 1; this device's on Feb 20), so it stands after the restore.
    const newerInFile = { income: 4000, expenses: 3000, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-01' };
    const balance = () => [read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')];
    const start = () => {
      useStore.setState({ dayLog: [OLD, A], planEvents: word(5800, '2026-02-20', saidAt('2026-02-20') - DAY / 2), restoreUndo: null, advisorActualBlocBalance: 5800, advisorActualBlocBalanceAsOf: '2026-02-20' } as never);
      expect(st().applyPlanBackup(backup(newerInFile)).settingsChanged, 'PAIR the restore counts it once').toBe(1);
      expect(balance(), 'PAIR premise').toEqual([5000, '2026-03-01']);
    };
    start();
    expect(st().restoreUndo!.units.map((u) => u.map((f) => f.field)), 'PAIR one unit').toEqual([['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf']]);
    expect(st().undoRestore()).toEqual(did({ putBack: 1 }));
    expect(balance(), 'PAIR back together').toEqual([5800, '2026-02-20']);
    const marks = st().planEvents.filter((e) => e.by === 'none');
    expect(marks.map((e) => [e.field, e.value]), 'PAIR the mark says what stands, for an app that goes by the log alone').toEqual([['advisorActualBlocBalance', 5800], ['advisorActualBlocBalanceAsOf', '2026-02-20']]);
    expect(new Set(marks.map((e) => e.ts)).size, 'PAIR one ts').toBe(1);

    // The same again, but the balance entered anew since, at the same figure: only its date moved. It is the newer word, and stays whole.
    start();
    st().setAdvisorActualBlocBalance(5000);
    expect(st().undoRestore(), 'PAIR whole: neither goes back').toEqual(did({ left: 1 }));
    expect(balance()).toEqual([5000, todayLocalISO()]);
  });

  it('⭐ PREFS STAY — a device in use keeps its layout and sends no prefs; a device with no plan takes the file\'s', () => {
    const file = () => backup({ simpleMode: false, btcBuyingUnit: 'sats', venueColors: { strike: '#ff8800' } });
    useStore.setState({ simpleMode: true, btcBuyingUnit: 'btc', venueColors: undefined, prefsDirty: false } as never);
    st().applyPlanBackup(file());
    expect([read('simpleMode'), read('btcBuyingUnit'), read('venueColors')], 'PREFS STAY in use').toEqual([true, 'btc', undefined]);
    expect(st().prefsDirty, 'PREFS STAY in use: nothing to send').toBe(false);
    expect(st().income, 'PREFS STAY premise: the restore applied').toBe(5000);
    expect(st().restoreUndo!.units.flat().map((f) => f.field), 'PREFS STAY in use: the Undo holds plan settings only').toEqual(['income', 'expenses']);
    // No plan, no journal: the backup becomes this device's plan, look and all.
    useStore.setState({ planLoaded: false, dayLog: [], monthlyLog: [], simpleMode: true, btcBuyingUnit: 'btc', venueColors: undefined, prefsDirty: false, restoreUndo: null } as never);
    st().applyPlanBackup(file());
    expect([read('simpleMode'), read('btcBuyingUnit'), read('venueColors')], 'PREFS STAY no plan').toEqual([false, 'sats', { strike: '#ff8800' }]);
    expect(st().prefsDirty, 'PREFS STAY no plan: they go out').toBe(true);
  });

  it('⭐ THE RECORD — none on a device not in use, none where nothing changed; the next restore replaces it', () => {
    useStore.setState({ planLoaded: false, dayLog: [], monthlyLog: [] } as never);   // no plan loaded, nothing logged
    st().applyPlanBackup(backup());
    expect(st().restoreUndo, 'THE RECORD not in use: nothing to go back to').toBeNull();
    expect(st().planLoaded).toBe(true);
    st().applyPlanBackup(backup());                                          // the same settings again: nothing changes
    expect(st().restoreUndo, 'THE RECORD nothing changed').toBeNull();
    st().applyPlanBackup(backup({ income: 6000 }));
    expect(st().restoreUndo?.units.map((u) => u[0].field), 'THE RECORD a restore that changes one').toEqual(['income']);
    st().applyPlanBackup(backup({ income: 6000, expenses: 2000 }));
    expect(st().restoreUndo?.units.map((u) => u[0].field), 'THE RECORD replaced, not added to').toEqual(['expenses']);
    st().applyPlanBackup(backup({ income: 6000, expenses: 2000 }));
    expect(st().restoreUndo, 'THE RECORD a restore that changes nothing leaves none — the earlier one is not kept').toBeNull();
    st().applyPlanBackup(backup({ income: 6000, expenses: 2500 }));
    st().dismissRestoreUndo();
    expect(st().restoreUndo, 'THE RECORD dismissed').toBeNull();
    expect(st().expenses, 'THE RECORD a dismiss changes nothing').toBe(2500);
  });

  it('⭐ NO KEY — a device that never signed in is in use by its journal: its restore has an Undo; a signed-in device that had not loaded its plan has none', () => {
    // `planLoaded` is the sync's word (5c): a device with no key never sets it. Its settings and journal are its plan.
    useStore.setState({ planLoaded: false, nostrAuthEnabled: false, nostrPubkey: null } as never);
    const counts = st().applyPlanBackup(backup());
    expect([counts.inUse, counts.undoable], 'NO KEY premise: in use by its journal; the screen was told an Undo follows').toEqual([true, true]);
    expect(st().restoreUndo?.units.map((u) => u[0].field), 'NO KEY the record').toEqual(['income', 'expenses']);
    expect(st().undoRestore(), 'NO KEY the Undo').toEqual(did({ putBack: 2 }));
    expect([st().income, st().expenses], 'NO KEY the settings are back').toEqual([4000, 3000]);
    // Signed in, the plan not loaded (its settings may be the seeds — an Undo would write them forward): no record,
    // journal or not.
    useStore.setState({ planLoaded: false, nostrAuthEnabled: true, nostrPubkey: 'pk-one', income: 4000, expenses: 3000 } as never);
    expect(st().applyPlanBackup(backup()).undoable, 'NO KEY signed in, the plan not loaded: no Undo promised').toBe(false);
    expect(st().restoreUndo, 'NO KEY signed in, the plan not loaded: none').toBeNull();
    useStore.setState({ nostrAuthEnabled: false } as never);
  });

  it('⭐ ANOTHER PLAN — the record goes with each in-place reset of the plan; under another key, or before the plan has loaded, it is dropped unused', () => {
    const arm = () => { useStore.setState({ planLoaded: true, income: 4000, restoreUndo: null, nostrPubkey: 'pk-one', viewerMode: false } as never); st().applyPlanBackup(backup()); };
    arm(); expect(st().restoreUndo, 'ANOTHER PLAN premise').not.toBeNull();
    st().clearViewerData();
    expect(st().restoreUndo, 'ANOTHER PLAN clearViewerData').toBeNull();
    arm(); st().resetPlanToSeeds();
    expect(st().restoreUndo, 'ANOTHER PLAN resetPlanToSeeds').toBeNull();
    arm(); useStore.setState({ nostrPubkey: 'pk-two', income: 5000 } as never);
    expect(st().undoRestore(), 'ANOTHER PLAN another key: nothing goes back').toEqual(did());
    expect(st().income).toBe(5000);
    expect(st().restoreUndo, 'ANOTHER PLAN and the record is dropped').toBeNull();
    // A signed-in device that does not hold its plan (5c) makes no plan edit — the Undo is one.
    arm(); useStore.setState({ nostrAuthEnabled: true, planLoaded: false } as never);
    expect(st().undoRestore(), 'ANOTHER PLAN the plan not loaded: nothing goes back').toEqual(did());
    expect([st().income, st().restoreUndo], 'ANOTHER PLAN and the record is dropped').toEqual([5000, null]);
    useStore.setState({ nostrAuthEnabled: false } as never);
  });

  it('⭐ DEVICE-LOCAL — persisted with the blob; in no sync, backup or viewer payload and no field list', () => {
    st().applyPlanBackup(backup({ income: 123_457 }));
    const blob = JSON.parse(JSON.stringify(partializeState(st())));
    expect(blob.restoreUndo.units[0][0], 'DEVICE-LOCAL in the blob').toEqual({ field: 'income', before: 4000, after: 123_457 });
    useStore.setState({ income: 7000 } as never);   // so the figure the record holds is in no live setting
    const s = st();
    const prefs = Object.fromEntries(PREFS_FIELDS.map((f) => [f, (s as unknown as Record<string, unknown>)[f]]));
    const payloads: [string, unknown][] = [
      ['settings', buildSettingsPayload(s)], ['backup', buildPlanBackup(s)], ['trusted snapshot', buildViewerSnapshotPayload(s, 'trusted')],
      ['safe snapshot', buildViewerSnapshotPayload(s, 'safe')], ['prefs', prefs],
    ];
    for (const [name, p] of payloads) expect(JSON.stringify(p), `DEVICE-LOCAL ${name}`).not.toMatch(/restoreUndo/);
    const lists: [string, readonly string[]][] = [
      ['SETTINGS_FIELDS', SETTINGS_FIELDS], ['VIEWER_SETTINGS_FIELDS', VIEWER_SETTINGS_FIELDS], ['PREFS_FIELDS', PREFS_FIELDS],
      ['PLAN_EVENT_FIELDS', PLAN_EVENT_FIELDS], ['VALIDATE_WHITELIST', [...VALIDATE_WHITELIST]], ['APPLY_FIELDS', [...APPLY_FIELDS]],
    ];
    for (const [name, list] of lists) expect(list.filter((f) => f === 'restoreUndo'), `DEVICE-LOCAL ${name}`).toEqual([]);
  });

  it('⭐ ROUND TRIP — the app\'s own export, restored on the device that made it, changes nothing and offers no Undo', () => {
    const file = JSON.parse(JSON.stringify(buildPlanBackup(st())));
    const checked = validatePlanBackup(file);
    expect(checked.ok, 'ROUND TRIP premise: the export validates').toBe(true);
    if (!checked.ok) return;
    const journal = structuredClone(st().dayLog);
    const counts = st().applyPlanBackup(checked.backup);
    expect(counts, 'ROUND TRIP').toMatchObject({ settingsChanged: 0, days: { broughtBack: 0, updated: 0, already: 4, kept: 0, stayDeleted: 0 } });
    expect(st().dayLog).toEqual(journal);
    expect(st().restoreUndo).toBeNull();
  });
});

// ── v1.4 — histories the app can make, replayed on the real store ──────────────────────────────────────────────────
// The sweep in lib/backup's own test pairs devices and backups nobody wrote by hand; its readings carry every field and
// its figures are set in step by the test. Here each side's state is MADE by the store's own actions, on a clock that
// moves: readings (Strike's figure alone on a plan with no Coinbase loan), balances typed in Settings, draws, readings
// deleted and edited. Two devices share a history, part ways, one exports and the other restores. (Found with it, on
// v1.3: a restore that wrote the balance of a reading this device had since deleted or moved. Since batch 3 no balance is
// written: each is worked out. What is right is judged in `balancesBench.test.ts`; here, that nothing moves it after.)
const MIN = 60_000;
// The replay's own clock: 1 June 2026, noon on this device — the same histories whenever and wherever the test runs
// (`Date` is faked for the whole test; no summer-time change falls in the weeks a history spans).
const EPOCH = new Date(2026, 5, 1, 12).getTime();
const PAIRS = [['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf'], ['cbLoanBalance', 'cbLoanBalanceAsOf']] as const;
const figures = (s: unknown = st()) => Object.fromEntries(PAIRS.flat().map((k) => [k, (s as Record<string, unknown>)[k] ?? null])) as Record<string, unknown>;
/** What this device's plan log says of the two balances and their dates by its last word on each, whatever it is: what an app from before batch 3 shows. (Not those it says nothing of.) */
const logSays = () => {
  const said = [...st().planEvents].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1)).filter((e) => (PAIRS.flat() as string[]).includes(e.field));
  return Object.fromEntries(said.map((e) => [e.field, e.value]));
};
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe('⭐ Restore v1.5 on the store — a balance whose reading stays deleted, what a bring-back did, what the Undo leaves, the shapes the app can\'t read (Claude Code\'s run of v1.4)', () => {
  const H = 3_600_000;
  const AM = reading('r-am', '2026-03-05', NOW - 30 * H, 6000, 1.5), GONE = reading('r-gone', '2026-03-06', NOW - 8 * H, 6400, 1.75);
  const theFile = () => backup({ advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06' }, [AM, GONE]);
  const deletedSince = () => useStore.setState({ dayLog: [AM], deletedDayEvents: { 'r-gone': NOW - 2 * H }, planEvents: word(6000, '2026-03-05', NOW - 2 * H + 1, 'reading'), advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-05' } as never);
  const feb = (over: Record<string, unknown> = {}) => ({ month: 2, date: '2026-02-01', btcBought: 0, income: 0, paydown: 0, strikeBal: 5000, strikeLtv: 0.2,
    loggedAt: T(20), updatedAt: T(20), expensesActual: 300, source: 'daily', confirmed: false, ...over });
  const balance = () => [st().advisorActualBlocBalance, st().advisorActualBlocBalanceAsOf];

  it('⭐ A DELETED READING\'S BALANCE — stays out with its reading, and the next entry keeps this device\'s; the switch brings both back, and the Undo leaves what the reading set (Minor 6)', () => {
    deletedSince();
    const off = st().applyPlanBackup(theFile());
    expect([off.days.stayDeleted, off.keptDiffering], 'A DELETED READING\'S BALANCE premise: the reading stays deleted; the balance is kept, and differs').toEqual([1, ['advisorActualBlocBalance']]);
    expect(balance(), 'A DELETED READING\'S BALANCE this device\'s stands').toEqual([6000, '2026-03-05']);
    expect(st().restoreUndo?.units.flat().some((f) => f.field.startsWith('advisorActualBlocBalance')), 'A DELETED READING\'S BALANCE not in the Undo').toBe(false);
    st().addDayEvent(draw('next', '2026-03-07', NOW, 10));
    expect(balance(), 'A DELETED READING\'S BALANCE after the next entry').toEqual([6000, '2026-03-05']);
    // The switch: the reading comes back by the journal's own undo of a delete, and that sets the balance — said.
    deletedSince();
    useStore.setState({ restoreUndo: null, income: 4000, expenses: 3000 } as never);
    const on = st().applyPlanBackup(theFile(), { bringBack: true });
    expect([on.revived, on.revivedMoved, on.bringBackStopped], 'A DELETED READING\'S BALANCE the switch: one entry back, one balance set by it').toEqual([1, 1, false]);
    expect(balance(), 'A DELETED READING\'S BALANCE the switch brings both back').toEqual([6400, '2026-03-06']);
    expect([st().undoRestore(), balance()], 'A DELETED READING\'S BALANCE the Undo leaves what the reading set (it was never the commit\'s)').toEqual([did({ putBack: 2 }), [6400, '2026-03-06']]);
  });

  it('⭐ THE SWITCH, UNDER A STRIKE-ONLY READING — each loan is looked up by itself: a reading brought back sets Coinbase\'s balance where it is the newest that states it, though a later one states Strike\'s alone (the limit until batch 3)', () => {
    // Both hold a newer reading with Strike's figure alone (as the Strike box logs). An older reading with Coinbase's figure was deleted here; the
    // backup's Coinbase balance is that reading's. Off: it stays out with it. On: the reading is back, and it is the newest word on Coinbase's loan.
    const top = reading('r-top', '2026-03-08', NOW - 20 * H, 2000, 1.5);
    const full = { id: 'r-full', date: '2026-03-03', ts: NOW - 90 * H, kind: 'balanceReading', reading: { strikeBal: 1900, strikeLtv: 0.2, cbBal: 300, cbLtv: 0.3, cbCollateral: 1 } } as DayEvent;
    const setUp = () => useStore.setState({ dayLog: [top], deletedDayEvents: { 'r-full': NOW - 2 * H }, advisorActualBlocBalance: 2000, advisorActualBlocBalanceAsOf: '2026-03-08',
      cbLoanBalance: 200, cbLoanBalanceAsOf: '2026-03-01', planEvents: [...word(2000, '2026-03-08', top.ts + 1, 'reading'), ...word(200, '2026-03-01', NOW - 100 * H, 'hand', 'me', 'cbLoanBalance')], restoreUndo: null } as never);
    const file = () => backup({ advisorActualBlocBalance: 2000, advisorActualBlocBalanceAsOf: '2026-03-08', cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-03-03' }, [full, top]);
    const cb = () => [st().cbLoanBalance, st().cbLoanBalanceAsOf];
    setUp();
    expect([st().applyPlanBackup(file()).keptDiffering, cb()], 'UNDER A STRIKE-ONLY READING off: the deleted reading\'s Coinbase balance stays out').toEqual([['cbLoanBalance'], [200, '2026-03-01']]);
    setUp();
    const on = st().applyPlanBackup(file(), { bringBack: true });
    expect([on.revived, st().dayLog.some((e) => e.id === 'r-full'), on.revivedMoved], 'UNDER A STRIKE-ONLY READING on: the reading is back, and set one balance').toEqual([1, true, 1]);
    expect([cb(), balance()], 'UNDER A STRIKE-ONLY READING Coinbase\'s is the reading\'s; Strike\'s the later one\'s').toEqual([[300, '2026-03-03'], [2000, '2026-03-08']]);
  });

  it('⭐ THE UNDO LEAVES WHAT THE JOURNAL SETS — a balance a reading the restore brought in gives is left as it is, and named; it never goes back for a moment, only for the next entry to set it again (Minor 8)', () => {
    // The backup is from a device that went on: it brings in a newer reading and its balance. The Undo never touches the journal, so the reading is
    // still the newest word. (Before batch 3 the old balance was written back over it, and the next entry, or no more than a sync, took it away.)
    const start = () => useStore.setState({ dayLog: [AM], deletedDayEvents: {}, planEvents: word(6000, '2026-03-05', AM.ts + 1, 'reading'), restoreUndo: null, income: 4000, expenses: 3000, advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-05' } as never);
    start(); st().applyPlanBackup(theFile());
    expect(balance(), 'THE UNDO LEAVES premise: the newer reading\'s balance').toEqual([6400, '2026-03-06']);
    expect([st().undoRestore(), balance()], 'THE UNDO LEAVES the balance as it is, and says so; the other two settings go back').toEqual([did({ putBack: 2, follows: 1, stays: ['advisorActualBlocBalance'] }), [6400, '2026-03-06']]);
    st().addDayEvent(draw('next', '2026-03-07', NOW, 10));
    expect(balance(), 'THE UNDO LEAVES …and the next entry moves nothing').toEqual([6400, '2026-03-06']);
    // The same where the reading gives the figure it was, for a later day: its date is the reading's.
    start(); st().applyPlanBackup(backup({ advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-06' }, [AM, reading('r-same', '2026-03-06', NOW - 8 * H, 6000, 1.5)]));
    expect([st().undoRestore().stays, balance()], 'THE UNDO LEAVES the date alone moved').toEqual([['advisorActualBlocBalance'], [6000, '2026-03-06']]);
    // An Undo of a restore that moved no balance names none.
    useStore.setState({ dayLog: [OLD, A, LATER, NEWER], advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-05', planEvents: word(6400, '2026-03-05', T(2) + 1, 'reading'), restoreUndo: null, income: 4000, expenses: 3000 } as never);
    st().applyPlanBackup(backup());
    expect(st().undoRestore(), 'THE UNDO LEAVES none where the balance was kept').toEqual(did({ putBack: 2 }));
  });

  it('⭐ NO BALANCE OF ITS OWN — a device that never had the balances takes the backup\'s, also where their reading is deleted in its journal: never left at the app\'s starting figure, and with no date, for nothing says it any more (v1.6; Claude Code\'s lead 2)', () => {
    // A device that holds the journal as the relays have it — a draw, and the "deleted" note for the backup's only reading — and whose balances were
    // never set (no reading logged here, none typed). v1.5 kept "this device's figure" there: the app's starting 0, with the Coinbase loan the same
    // restore switched on. v1.6 took the backup's, dated by the deleted entry; since batch 3 the last figure stays without a date (spec, rule 4).
    const only = { id: 'r-only', date: '2026-03-06', ts: NOW - 8 * H, kind: 'balanceReading', reading: { strikeBal: 6400, strikeLtv: 0.3, cbBal: 300 } } as DayEvent;
    const theirs = { hasCbLoan: true, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06', cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-03-06' };
    const undated = { ...figures(theirs), advisorActualBlocBalanceAsOf: null, cbLoanBalanceAsOf: null };
    const setUp = (own: Record<string, unknown> = {}) => useStore.setState({ dayLog: [A], deletedDayEvents: { 'r-only': NOW - 2 * H }, hasCbLoan: false,
      advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, planEvents: [], restoreUndo: null, ...own } as never);
    setUp();
    const off = st().applyPlanBackup(backup(theirs, [A, only]));
    expect([off.days.stayDeleted, st().dayLog.some((e) => e.id === 'r-only')], 'NO BALANCE OF ITS OWN premise: the reading stays deleted').toEqual([1, false]);
    expect(figures(), 'NO BALANCE OF ITS OWN the backup\'s two balances, with no date').toEqual(undated);
    expect([st().hasCbLoan, off.keptDiffering, off.fromReadings], 'NO BALANCE OF ITS OWN the loan is on WITH its balance; nothing is said to be kept').toEqual([true, [], 0]);
    st().addDayEvent(draw('next', '2026-03-07', NOW, 10));
    expect(figures(), 'NO BALANCE OF ITS OWN the next entry keeps them').toEqual(undated);
    expect(planRestore(st() as never, backup(theirs, [A, only])).counts.settingsChanged, 'NO BALANCE OF ITS OWN the same file again').toBe(0);
    // The switch on: the reading is back, and its day with it.
    setUp();
    const on = st().applyPlanBackup(backup(theirs, [A, only]), { bringBack: true });
    expect([figures(), on.revived, on.revivedMoved], 'NO BALANCE OF ITS OWN the switch on').toEqual([figures(theirs), 1, 0]);
    // The control — a device WITH a balance of its own, typed for an earlier day, keeps it: the deleted reading's does not replace it.
    setUp({ advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-02', planEvents: word(5000, '2026-03-02', NOW - 100 * H) });
    const kept = st().applyPlanBackup(backup(theirs, [A, only]));
    expect([balance(), kept.keptDiffering], 'NO BALANCE OF ITS OWN the control: a typed balance of this device\'s stands').toEqual([[5000, '2026-03-02'], ['advisorActualBlocBalance']]);
    expect([st().cbLoanBalance, st().cbLoanBalanceAsOf], 'NO BALANCE OF ITS OWN …and the one it never had is the backup\'s').toEqual([300, null]);
  });

  it('⭐ BRING-BACK, RECOUNTED — a deleted month the bring-back rolls again is no longer "stayed deleted", nor named as holding an uncounted entry (Minors 2, 3)', () => {
    const gained = draw('g', '2026-02-10', T(25), 80);   // only in the backup
    const setUp = () => useStore.setState({ dayLog: [OLD, LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [], deletedMonths: { 2: T(1) } } as never);
    const file = backup({}, [OLD, A, gained]);
    (file.plan.records as { monthlyLog: unknown[] }).monthlyLog = [feb()];
    setUp();
    const off = st().applyPlanBackup(file);
    expect([off.months.stayDeleted, off.staleMonths, off.staleDeleted], 'BRING-BACK, RECOUNTED off: February stays deleted, and the gained draw is in no month\'s totals').toEqual([1, [2], [2]]);
    expect(st().monthlyLog.some((m) => m.month === 2), 'BRING-BACK, RECOUNTED off: no February').toBe(false);
    setUp();
    const on = st().applyPlanBackup(file, { bringBack: true });
    expect(st().monthlyLog.find((m) => m.month === 2)?.expensesActual, 'BRING-BACK, RECOUNTED premise: the bring-back rolled February, with both draws').toBe(380);
    expect([on.revived, on.months.stayDeleted, on.staleMonths, on.staleDeleted], 'BRING-BACK, RECOUNTED on: nothing stayed deleted, nothing uncounted').toEqual([1, 0, [], []]);
  });

  it('⭐ BRING-BACK STOPS — an error inside the bring-back comes after the commit: the restore stands, what came back is counted, and nothing is thrown (Minor 4)', () => {
    useStore.setState({ dayLog: [LATER, NEWER], deletedDayEvents: { a: T(1), 'r-old': T(1) } } as never);
    const real = st().undoDayEventDeletion;
    let calls = 0;
    useStore.setState({ undoDayEventDeletion: (e: DayEvent) => { if (++calls === 2) throw new Error('synthetic'); real(e); } } as never);
    try {
      let counts: ReturnType<ReturnType<typeof st>['applyPlanBackup']> | null = null;
      expect(() => { counts = st().applyPlanBackup(backup(), { bringBack: true }); }, 'BRING-BACK STOPS nothing is thrown').not.toThrow();
      expect([counts!.revived, counts!.bringBackStopped, counts!.days.stayDeleted], 'BRING-BACK STOPS one of two came back, and the stop is said').toEqual([1, true, 2]);
      expect([st().income, st().dayLog.length, Object.keys(st().deletedDayEvents).length], 'BRING-BACK STOPS the commit stands: the settings, three entries, one note left').toEqual([5000, 3, 1]);
      expect(st().restoreUndo, 'BRING-BACK STOPS the Undo is offered as ever').not.toBeNull();
    } finally { useStore.setState({ undoDayEventDeletion: real } as never); }
  });

  it('⭐ BRING-BACK STOPS, THE LAST ENTRY — it stopped after the last entry was back and before its month was rolled: said, and the month named as one whose totals may lag (v1.6; Claude Code\'s lead 4)', () => {
    // The journal's undo of a delete puts the entry back first, then re-rolls its month. An error between the two
    // leaves every entry back — nothing "still deleted" — and the last one's month not counted. v1.5 said nothing.
    useStore.setState({ dayLog: [OLD, LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [] } as never);
    const real = st().upsertLogEntry;
    let armed = false;
    useStore.setState({ upsertLogEntry: ((...args: Parameters<typeof real>) => { if (armed) throw new Error('synthetic'); return real(...args); }) } as never);
    const realUndo = st().undoDayEventDeletion;
    useStore.setState({ undoDayEventDeletion: (e: DayEvent) => { armed = true; try { realUndo(e); } finally { armed = false; } } } as never);
    try {
      let counts: ReturnType<ReturnType<typeof st>['applyPlanBackup']> | null = null;
      expect(() => { counts = st().applyPlanBackup(backup(), { bringBack: true }); }, 'THE LAST ENTRY nothing is thrown').not.toThrow();
      expect([st().dayLog.some((e) => e.id === 'a'), 'a' in st().deletedDayEvents], 'THE LAST ENTRY premise: the entry is back, its note lifted').toEqual([true, false]);
      expect(st().monthlyLog.some((m) => m.month === 2), 'THE LAST ENTRY premise: its month was not rolled').toBe(false);
      expect([counts!.revived, counts!.days.stayDeleted - counts!.revived, counts!.bringBackStopped], 'THE LAST ENTRY every entry back, none left, and it stopped').toEqual([1, 0, true]);
      expect(counts!.staleMonths, 'THE LAST ENTRY its month is named: its totals may not count the entry').toEqual([2]);
    } finally { useStore.setState({ upsertLogEntry: real, undoDayEventDeletion: realUndo } as never); }
    // The control: a bring-back that does not stop names no month it rolled.
    useStore.setState({ dayLog: [OLD, LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [], planEvents: [], restoreUndo: null } as never);
    const fine = st().applyPlanBackup(backup(), { bringBack: true });
    expect([fine.bringBackStopped, fine.staleMonths, st().monthlyLog.some((m) => m.month === 2)], 'THE LAST ENTRY the control').toEqual([false, [], true]);
  });

  it('⭐ REOPENED, ONLY THOSE — a signed-off month the bring-back did not touch is not named; one the COMMIT brought back signed and the bring-back then opened is', () => {
    const march = { ...feb({ confirmed: true }), month: 3, date: '2026-03-01', expensesActual: 250 };
    useStore.setState({ dayLog: [OLD, LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [feb({ confirmed: true }), march] } as never);
    const counts = st().applyPlanBackup(backup(), { bringBack: true });
    expect([counts.revived, st().monthlyLog.find((m) => m.month === 3)?.confirmed], 'REOPENED, ONLY THOSE premise: February\'s draw came back; March is still signed off').toEqual([1, true]);
    expect(counts.reopened, 'REOPENED, ONLY THOSE February alone').toEqual([2]);
    // The signed-off months are read AFTER the commit: February comes back signed with the backup, then is opened.
    useStore.setState({ dayLog: [OLD, LATER, NEWER], deletedDayEvents: { a: T(1) }, monthlyLog: [] } as never);
    const file = backup();
    (file.plan.records as { monthlyLog: unknown[] }).monthlyLog = [feb({ confirmed: true })];
    const after = st().applyPlanBackup(file, { bringBack: true });
    expect([after.months.broughtBack, st().monthlyLog.find((m) => m.month === 2)?.confirmed], 'REOPENED, ONLY THOSE premise: the commit brought February back; the bring-back opened it').toEqual([1, false]);
    expect(after.reopened, 'REOPENED, ONLY THOSE a month signed by the commit counts').toEqual([2]);
  });

  it('⭐ UNREADABLE SHAPES REFUSED — text, a blank or nothing where the journal does arithmetic: nothing is written; a blank LTV from the app\'s own file is restored (M-1)', () => {
    const base = { id: 'b', date: '2026-03-05', ts: T(6) };
    const shapes: Record<string, unknown>[] = [
      { ...base, kind: 'balanceReading', reading: { strikeBal: '5000', strikeLtv: '0.2', strikeCollateral: '1.5' } },
      { ...base, kind: 'balanceReading', reading: { strikeBal: 5000, strikeLtv: 0.2, cbBal: null, cbCollateral: null } },
      { ...base, kind: 'balanceReading', reading: {} },
      { ...base, kind: 'cbCollateralReading', cbCollateral: '2' },
      { ...base, kind: 'buy', usd: 100 },
      { ...base, kind: 'paydown', amount: '120' },
      { ...base, date: 'abc', kind: 'balanceReading', reading: { strikeBal: 5000, strikeLtv: 0.2 } },   // "abc" sorts after every real day: the balances would stick to it
    ];
    const held = () => structuredClone({ dayLog: st().dayLog, planEvents: st().planEvents, income: st().income, deleted: st().deletedDayEvents });
    for (const [i, shape] of shapes.entries()) {
      const before = held();
      const counts = st().applyPlanBackup(backup({}, [OLD, shape as unknown as DayEvent]), { bringBack: true });
      expect(counts.unreadable, `UNREADABLE SHAPES REFUSED shape ${i} counted`).toBe(1);
      expect([held(), st().restoreUndo], `UNREADABLE SHAPES REFUSED shape ${i}: nothing written`).toEqual([before, null]);
    }
    // The app's own file: debt with no collateral is an LTV of ∞, which JSON prints as null — restored, never refused.
    st().addDayEvent({ id: 'inf', date: '2026-03-06', ts: NOW - H, kind: 'balanceReading', reading: { strikeBal: 7000, strikeLtv: Infinity, cbBal: 100, cbLtv: Infinity, cbCollateral: 0, price: NaN } } as DayEvent);
    const checked = validatePlanBackup(JSON.parse(JSON.stringify(buildPlanBackup(st()))));
    expect(checked.ok, 'UNREADABLE SHAPES REFUSED premise: the app\'s own export validates').toBe(true);
    if (!checked.ok) return;
    const inFile = (checked.backup.plan.records.dayLog as DayEvent[]).find((e) => e.id === 'inf') as unknown as { reading: Record<string, unknown> };
    expect([inFile.reading.strikeLtv, inFile.reading.cbLtv, inFile.reading.price], 'UNREADABLE SHAPES REFUSED premise: the file holds them blank').toEqual([null, null, null]);
    useStore.setState({ dayLog: [OLD], deletedDayEvents: {}, monthlyLog: [], deletedMonths: {} } as never);
    const counts = st().applyPlanBackup(checked.backup);
    expect([counts.unreadable, st().dayLog.some((e) => e.id === 'inf')], 'UNREADABLE SHAPES REFUSED a blank LTV or price comes back').toEqual([0, true]);
  });
});

describe('⭐ Restore v1.4 — histories the app can make (the real store, a moving clock)', () => {
  it('⭐ HISTORIES — after a restore the next entry moves no balance, and the same file again changes nothing; an Undo is promised where it puts one back, and leaves each as if the backup had brought its entries alone; the same with the switch on', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const START = { ...st() };
    const reached = { worlds: 0, itsWords: 0, mine: 0, strikeOnly: 0, orphaned: 0, moved: 0, undone: 0, undoStays: 0, undoMoves: 0, noPromise: 0, broughtBack: 0, backMoved: 0, undoneAfterBack: 0, noFigure: 0, noDate: 0 };
    /** What the journal's NEXT ENTRY does, by doing it: one journal-only entry logged on the store as it stands; then the store is put back. `log` — what the plan's log then says last, for an app that goes by it alone. */
    const nextEntryDoes = (tag: string) => {
      const HELD = { ...st() };
      st().addDayEvent({ id: tag, date: todayLocalISO(), ts: Date.now(), kind: 'draw', amount: 5, target: 'cb' } as DayEvent);
      const now = figures(), log = { ...now, ...logSays() };
      useStore.setState(HELD as never, true);
      return { now, log };
    };
    /** The balances this device would show had it only heard this journal: no word of the backup's (the Undo's measure). */
    const entriesAlone = (device: ReturnType<typeof st>, dayLog: DayEvent[]) => {
      const HELD = { ...st() };
      useStore.setState(device as never, true); st().setDayLog(dayLog);
      const is = figures();
      useStore.setState(HELD as never, true);
      return is;
    };
    type Figures = ReturnType<typeof figures>;
    const differ = (a: Figures, b: Figures) => PAIRS.filter(([f, d]) => !Object.is(a[f], b[f]) || a[d] !== b[d]);
    for (let seed = 1; seed <= 1200; seed++) {
      const r = mulberry(seed * 7919 + 13); Math.random = mulberry(seed * 7_368_787 + 3);
      let clock = EPOCH + Math.floor(r() * 3) * DAY, n = 0;
      const tick = (ms: number) => { clock += ms; vi.setSystemTime(clock); };
      tick(0);
      useStore.setState({ ...START, advisorStartDate: toLocalISO(new Date(EPOCH - 25 * DAY)), planEvents: [], restoreUndo: null, monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {},
        advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, strikeCollateralBtc: 0 } as never, true);
      const cb = r() < 0.4;   // most plans have no Coinbase loan: their readings carry Strike's figure alone
      type Reading = Extract<DayEvent, { kind: 'balanceReading' }>;
      const readingsNow = () => st().dayLog.filter((e): e is Reading => e.kind === 'balanceReading');
      const newestNow = () => readingsNow().find((e) => e.id === newestReading(st().dayLog, 'advisorActualBlocBalance', clock)?.id) as Reading;   // (every reading here states Strike's)
      const aDay = () => toLocalISO(new Date(clock - (r() < 0.6 ? 0 : Math.floor(r() * 5)) * DAY));
      const read = (tag: string, date = aDay()) => {
        const part = r();
        st().addDayEvent({ id: `${tag}${n++}`, date, ts: Date.now(), kind: 'balanceReading', reading: { strikeBal: 1000 * (1 + Math.floor(r() * 9)), strikeLtv: 0.2,
          ...(cb && part > 0.3 ? { cbBal: 100 * (1 + Math.floor(r() * 9)) } : {}), ...(r() < 0.5 ? { strikeCollateral: 1 + Math.floor(r() * 4) / 4 } : {}) } } as DayEvent);
      };
      const act = (tag: string) => {
        tick((1 + Math.floor(r() * 50)) * MIN);
        const roll = r(), all = readingsNow();
        const one = () => (r() < 0.6 ? newestNow() : all[Math.floor(r() * all.length)]);   // more often the journal's newest
        if (roll < 0.34) read(tag);
        else if (roll < 0.47) st().setAdvisorActualBlocBalance(1050 + 100 * Math.floor(r() * 80));         // typed: dated today, no reading behind it
        else if (roll < 0.55 && cb) st().setCbLoanBalance(55 + 10 * Math.floor(r() * 80));
        else if (roll < 0.72) st().addDayEvent({ id: `${tag}${n++}`, date: aDay(), ts: Date.now(), kind: 'draw', amount: 10 + Math.floor(r() * 9), ...(r() < 0.5 ? { target: 'cb' } : {}) } as DayEvent);
        else if (roll < 0.80 && all.length) st().deleteDayEvent(one().id);
        else if (roll < 0.88 && all.length) { const e = one(); st().updateDayEvent({ ...e, date: r() < 0.5 ? e.date : aDay(), reading: { ...e.reading, strikeBal: e.reading.strikeBal + 500 } }); }
        else tick((1 + Math.floor(r() * 3)) * DAY);
      };
      // One history, then two devices.
      for (let i = Math.floor(r() * 9); i > 0; i--) act('p');
      const twoToday = r() < 0.2;   // two readings of one day, both devices holding them
      if (twoToday) { tick(MIN); read('p', todayLocalISO()); tick(MIN); read('p', todayLocalISO()); }
      const forkAt = clock, FORK = { ...st() };
      for (let i = r() < (twoToday ? 0.6 : 0.3) ? 0 : 1 + Math.floor(r() * 6); i > 0; i--) act('f');   // the device that makes the file goes on, or not
      const fileEnd = clock;
      const checked = validatePlanBackup(JSON.parse(JSON.stringify(buildPlanBackup(st()))));
      expect(checked.ok, `HISTORIES seed ${seed} premise: the app's own export validates`).toBe(true);
      if (!checked.ok) return;
      const file = checked.backup, fileLog = file.plan.records.dayLog as DayEvent[];
      if (seed % 2) { delete file.plan.words; if (seed % 4 === 1) delete file.plan.figureTimes; } else reached.itsWords++;   // half the backups are from before batch 3, half of those from before v1.9
      useStore.setState(FORK as never, true); clock = forkAt; tick(0);   // this device, from the parting
      // v1.6 — one history in twelve: a device that holds the journal and NEVER HAD THE BALANCES (a journal that arrived
      // without its plan: the journal pulled, the plan not). It logs nothing itself; the deletions it holds were made
      // elsewhere and came with the journal. Its own generator, so every other seed's history is as it was.
      const noFigure = seed % 12 === 0;
      if (noFigure) {
        const q = mulberry(seed * 104729 + 7);
        const gone = readingsNow().filter(() => q() < 0.6);
        useStore.setState({ dayLog: st().dayLog.filter((e) => !gone.includes(e as never)), deletedDayEvents: { ...st().deletedDayEvents, ...Object.fromEntries(gone.map((e) => [e.id, e.ts + 1])) },
          advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, planEvents: [] } as never);
        reached.noFigure++;
      } else {
        if (twoToday) { tick(MIN); const top = newestNow(); if (r() < 0.5) st().deleteDayEvent(top.id); else st().updateDayEvent({ ...top, date: toLocalISO(new Date(clock - 3 * DAY)) }); }
        for (let i = r() < 0.15 ? 0 : 1 + Math.floor(r() * 6); i > 0; i--) act('d');
      }
      clock = Math.max(clock, fileEnd); tick((5 + Math.floor(r() * 600)) * MIN + (r() < 0.3 ? Math.floor(r() * 4) * DAY : 0));

      const before = figures(), DEVICE = { ...st() };
      const plan = planRestore(st() as never, file);
      expect([plan.counts.unreadable, plan.counts.lost], `HISTORIES seed ${seed}: nothing the app wrote is unreadable, nothing is lost`).toEqual([0, 0]);
      const counts = st().applyPlanBackup(file);
      const after = figures(), AFTER = { ...st() }, moved = differ(before, after);
      if (moved.length > 0) reached.moved++;
      // The next entry moves nothing — and leaves the log saying the same, for an app that goes by it alone.
      expect(nextEntryDoes(`x${seed}`), `HISTORIES seed ${seed}: the next entry`).toEqual({ now: after, log: after });
      // A device that never had a balance is not left without it: where the file carries one, it is never the app's starting figure.
      for (const [figure, asOf] of PAIRS) {
        const of = file.plan.settings;
        if (before[asOf] === null && typeof of[asOf] === 'string') expect(after[figure], `HISTORIES seed ${seed}: ${figure} — this device had none, the file carries one, and it is left unset`).not.toBe(figure === 'cbLoanBalance' ? SEED_CB : 0);
        const rests = (e: DayEvent) => e.kind === 'balanceReading' && e.date === of[asOf] && Object.is(figure === 'cbLoanBalance' ? e.reading.cbBal : e.reading.strikeBal, of[figure]);
        if (fileLog.some(rests) && !st().dayLog.some(rests)) { reached.orphaned++; expect([after[figure], after[asOf]], `HISTORIES seed ${seed}: ${figure} rests on a reading this journal does not hold`).not.toEqual([of[figure], of[asOf]]); }
        if (after[asOf] === null && before[figure] !== after[figure]) reached.noDate++;
      }
      reached.worlds++;
      const newest = newestNow(), copy = newest && fileLog.find((e) => e.id === newest.id);
      if (newest && !(copy && copy.ts >= newest.ts)) reached.mine++;
      if (cb && newest && newest.reading.cbBal === undefined) reached.strikeOnly++;
      // The same file again: nothing to bring back, no setting to change.
      const again = planRestore(st() as never, file).counts;
      expect([again.settingsChanged, again.days.broughtBack + again.days.updated], `HISTORIES seed ${seed}: the same file again`).toEqual([0, 0]);
      // The Undo, straight after. Its measure: the balances as they would be had the backup brought its entries and no word of its own.
      const undoes = (tag: string, was: Figures) => {
        const alone = entriesAlone(DEVICE, st().dayLog), changed = differ(before, was), back = changed.filter(([f, d]) => Object.is(alone[f], before[f]) && !(Object.is(alone[f], was[f]) && alone[d] === was[d]));
        const record = st().restoreUndo, undone = record ? st().undoRestore() : null;
        if (undone) {
          expect(figures(), `HISTORIES seed ${seed}: ${tag}`).toEqual(alone);
          expect(nextEntryDoes(`${tag}${seed}`), `HISTORIES seed ${seed}: ${tag}, the next entry`).toEqual({ now: alone, log: alone });
        }
        return { undone, back: back.length };
      };
      const first = undoes('the Undo', after);
      expect([counts.undoable, first.undone !== null], `HISTORIES seed ${seed}: an Undo is promised where it puts a balance back`).toEqual([first.back > 0, first.back > 0]);
      if (first.undone) {
        expect(first.undone, `HISTORIES seed ${seed}: what the Undo says it did`).toMatchObject({ putBack: first.back, left: 0, follows: moved.length - first.back });
        reached.undone++; reached.undoStays += first.undone.stays.length; reached.undoMoves += first.undone.moves.length;
      } else if (moved.length > 0) reached.noPromise++;
      // The switch on, from the same start.
      useStore.setState(DEVICE as never, true);
      if (counts.days.stayDeleted > 0) {
        const on = st().applyPlanBackup(file, { bringBack: true }), now = figures();
        expect([on.revived, on.bringBackStopped], `HISTORIES seed ${seed}: the switch on`).toEqual([counts.days.stayDeleted, false]);
        expect(nextEntryDoes(`y${seed}`), `HISTORIES seed ${seed}: the switch on, the next entry`).toEqual({ now, log: now });
        // `revivedMoved`: the balances that differ from the same restore's without the switch (observed above).
        expect(on.revivedMoved, `HISTORIES seed ${seed}: the balances a bring-back set again, counted`).toBe(PAIRS.filter(([f]) => !Object.is(now[f], after[f])).length);
        if (on.revivedMoved > 0) reached.backMoved++;
        if (undoes('the Undo after a bring-back', now).undone) reached.undoneAfterBack++;
        reached.broughtBack++;
      }
      useStore.setState(AFTER as never, true);
    }
    // The replay reaches what it claims to.
    if (process.env.HISTORIES_LOG) console.log('HISTORIES', JSON.stringify(reached));
    expect([reached.worlds, reached.itsWords, reached.noFigure], 'HISTORIES worlds: half the backups carry their words; one device in twelve never had the balances').toEqual([1200, 600, 100]);
    const least = { mine: 300, strikeOnly: 40, orphaned: 100, moved: 300, undone: 100, undoStays: 5, undoMoves: 0, noPromise: 50, broughtBack: 60, backMoved: 20, undoneAfterBack: 10, noDate: 10 } as const;
    for (const [what, n] of Object.entries(least)) expect(reached[what as keyof typeof least], `HISTORIES reached: ${what}, ${JSON.stringify(reached)}`).toBeGreaterThan(n);
  }, 90_000);
});

// v1.7 to v1.10 — WHAT FOLLOWED A RESTORE is gone with its rule (batch 3): no balance is stamped past another, no device answers one, and no record is kept to
// follow. What comes in after a restore is worked out as at any pull: `balancesRestore.test.ts` asks those stories again, with real dates. Here, on the store alone:
describe('⭐ Restore on the store — the backup\'s words in this device\'s log, and what a pull makes of them', () => {
  const balance = () => [read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')];
  const noonOf = (day: string) => saidAt(day) - DAY / 2;
  // `theirs` is another device's word on the pair, as the relays would bring it.
  const theirs = (value: number, day: string, ts: number, by: 'hand' | 'reading' = 'hand') => word(value, day, ts, by, 'other');
  const BACK = reading('back', '2026-02-20', T(20), 5600, 1.5);
  const deletedHere = (over: object = {}) => useStore.setState({ dayLog: [OLD, A], deletedDayEvents: { back: T(5) }, planEvents: word(5000, '2026-02-01', T(5) + 1, 'reading'), advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01', ...over } as never);
  const holdsBack = (back: DayEvent = BACK) => backup({ advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' }, [OLD, A, back]);
  // What a sync does to this store, in its order (`lib/nostr/sync.ts`): the relays' plan, then their journal.
  type Journal = { dayLog?: DayEvent[]; notes?: Record<string, number> };
  const planCame = (log: unknown) => { const union = unionPlanEvents(st().planEvents, log as never); st().setPlanEvents(union); st().applyPlanFold(foldPlanEvents(union)); return balance(); };
  const journalCame = (journal: Journal = {}) => {
    const m = mergeRecords({ entries: [], deletions: {}, dayLog: st().dayLog, dayLogDeletions: st().deletedDayEvents }, { entries: [], deletions: {}, dayLog: journal.dayLog ?? [], dayLogDeletions: journal.notes ?? {} }, { preferLocalOnTie: true });
    st().setDayLog(m.dayLog); st().setDeletedDayEvents(m.dayLogDeletions); st().setLastRecordsSyncAt(1);
    return balance();
  };
  const arrives = (log: unknown, journal: Journal = {}) => { planCame(log); return journalCame(journal); };
  /** What the plan's log says of the pair, once another device's words are in: what an app from before batch 3 shows. */
  const logAfter = (log: unknown) => { const met = foldPlanEvents(unionPlanEvents(st().planEvents, log as never)); return [met.advisorActualBlocBalance, met.advisorActualBlocBalanceAsOf]; };

  it('⭐ NEVER PAST NOW — the note of a balance that a reading of TODAY gives is said now, not at the end of today: one typed later today on another device still wins', () => {
    const today = todayLocalISO();   // the reading reached this device's journal by a sync; its balance did not
    useStore.setState({ dayLog: [reading('r-today', today, T(0) - 1000, 7000, 1.5)], planEvents: [], advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
    st().applyPlanBackup(backup());
    const said = latest('advisorActualBlocBalance');
    expect([said.value, said.by, ...balance()], 'NEVER PAST NOW premise: the reading\'s balance, today\'s').toEqual([7000, 'reading', 7000, today]);
    expect(said.ts, 'NEVER PAST NOW').toBeLessThanOrEqual(Date.now());
    expect(logAfter(theirs(7300, today, Date.now() + 60_000)), 'NEVER PAST NOW the log of an older app: the one typed a minute later').toEqual([7300, today]);
    expect(arrives(theirs(7300, today, Date.now() + 60_000)), 'NEVER PAST NOW …and this one').toEqual([7300, today]);
  });

  it('⭐ TWO WORDS OF ONE MOMENT — two backups on two devices, their balances typed at the very same moment: the logs meet at one\'s balance and day, whole, here and in an older app', () => {
    const at = (balance: number, day: string) => {
      useStore.setState({ dayLog: [LATER], planEvents: [], advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null } as never);
      const file = backup({ advisorActualBlocBalance: balance, advisorActualBlocBalanceAsOf: day }, []); file.plan.figureTimes = { said: { advisorActualBlocBalance: T(30) }, heard: 0 };
      st().applyPlanBackup(file);
      return st().planEvents;
    };
    const met = new Set<string>();
    for (let i = 0; i < 40; i++) {   // the tie is broken by a random mark: forty draws
      const one = at(5000, '2026-02-01'), two = at(5200, '2026-02-03'), told = (log: typeof one) => log.filter((e) => e.field === 'advisorActualBlocBalance').map((e) => e.ts);
      expect([told(one), told(two)], 'TWO WORDS premise: one moment').toEqual([[T(30)], [T(30)]]);
      const log = logAfter(one), here = planCame(one);
      expect([[5000, '2026-02-01'], [5200, '2026-02-03']], 'TWO WORDS a pair whole').toContainEqual(here);
      expect(log, 'TWO WORDS the same in an older app').toEqual(here);
      met.add(JSON.stringify(here));
    }
    expect(met.size, 'TWO WORDS premise: either may win').toBe(2);
  });

  it('⭐ PUT BACK, NOT SAID AGAIN — the Undo puts a balance back under the time it was typed at: a newer one another device entered since still wins; a setting with no date is said now', () => {
    useStore.setState({ dayLog: [LATER], planEvents: word(900, '2026-01-20', noonOf('2026-01-20')), advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
    st().applyPlanBackup(backup({}, [A]));
    expect(balance(), 'PUT BACK premise: the backup\'s, typed later').toEqual([5000, '2026-02-01']);
    const t0 = Date.now();
    st().undoRestore();
    expect([...balance(), read('income')], 'PUT BACK as before the restore').toEqual([900, '2026-01-20', 4000]);
    expect(st().planEvents.filter((e) => e.field === 'advisorActualBlocBalance' && e.value === 900 && e.by === 'hand').map((e) => e.ts), 'PUT BACK once in the log, at its own time').toEqual([noonOf('2026-01-20')]);
    expect(latest('income').ts, 'PUT BACK a setting with no date is said now').toBeGreaterThanOrEqual(t0);
    expect(st().planDirty, 'PUT BACK it goes out').toBe(true);
    expect(arrives(theirs(7000, '2026-02-10', noonOf('2026-02-10'))), 'PUT BACK the other device\'s newer balance wins').toEqual([7000, '2026-02-10']);
  });

  it('⭐ THE DATE ALONE — a restore that changed only a balance\'s date: the Undo puts the date back, with the figure beside it', () => {
    useStore.setState({ dayLog: [LATER], planEvents: word(5000, '2026-01-20', noonOf('2026-01-20')), advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
    st().applyPlanBackup(backup({ income: 4000, expenses: 3000 }, []));
    expect([balance(), st().restoreUndo?.units.map((u) => u.map((f) => f.field))], 'THE DATE ALONE premise').toEqual([[5000, '2026-02-01'], [['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf']]]);
    expect([st().undoRestore().putBack, balance()], 'THE DATE ALONE').toEqual([1, [5000, '2026-01-20']]);
    expect(logAfter([]), 'THE DATE ALONE the log\'s last word, whole').toEqual([5000, '2026-01-20']);
  });

  it('⭐ NEVER STOPS A SYNC — an entry the rule can\'t read, in the journal a pull brings: it is passed over, and the plan and the journal are applied', () => {
    deletedHere(); st().applyPlanBackup(holdsBack(), { bringBack: true });
    const bad = [{ id: 'bad', date: '2026-03-09', ts: T(1), kind: 'balanceReading', reading: null }, { id: 'bad2', date: '2026-03-10', ts: T(1), kind: 'balanceReading', reading: { strikeBal: '7000', strikeLtv: 0.2 } }] as never as DayEvent[];
    expect(() => { useStore.setState({ dayLog: [...st().dayLog, ...bad] } as never); planCame(theirs(5000, '2026-02-01', T(5) + 40, 'reading')); st().setLastRecordsSyncAt(7); }, 'NEVER STOPS').not.toThrow();
    expect([balance(), st().lastRecordsSyncAt], 'NEVER STOPS').toEqual([[5600, '2026-02-20'], 7]);
  });

  it('⭐ STILL BACK — a reading brought back stays back after a later restore, and after an Undo: what its deletion had set, heard after it, does not stand over it (v1.9)', () => {
    const after = (what: string, act: () => void) => {
      deletedHere({ income: 1 }); expect(st().applyPlanBackup(holdsBack(), { bringBack: true }).revived, 'STILL BACK premise').toBe(1);
      act(); expect(arrives(theirs(5000, '2026-02-01', Date.now() + 1000, 'reading')), `STILL BACK: ${what}`).toEqual([5600, '2026-02-20']);
    };
    after('the same file again', () => { st().applyPlanBackup(holdsBack()); });
    after('…with the switch on, and nothing left to bring back', () => { st().applyPlanBackup(holdsBack(), { bringBack: true }); });
    after('another file', () => { st().applyPlanBackup(backup({ income: 7000 })); });
    after('undone', () => { expect(st().undoRestore().putBack, 'STILL BACK premise: the income goes back').toBe(1); });
    after('another file, undone', () => { st().applyPlanBackup(backup({ income: 7000 })); st().undoRestore(); });
  });

  // The word is this device's own latest, said after the deletion: a reading for an earlier day, logged since.
  const ownWord = (ts: number) => word(5000, '2026-02-01', ts, 'reading', 'own');
  const fullLog = Array.from({ length: 400 }, (_, i) => ({ id: `income-${i}`, ts: T(60) + i * 60_000, device: 'me', kind: 'set' as const, field: 'income', value: 1000 + i }));
  for (const [when, ts, rest] of [['over 90 days old', T(120), []], ['in a log past its budget', T(61), fullLog]] as const) {
    it(`⭐ ITS OWN WORD, KEPT — this device's last note of a balance is ${when}: the bring-back's own steps drop it, and the new one is said past it all the same — another device that still holds the old one does not win, in an older app either (v1.8; Claude Code's lead 1)`, () => {
      deletedHere({ planEvents: [...ownWord(ts), ...rest], deletedDayEvents: { back: ts - 60_000 } });
      if (rest.length) expect(JSON.stringify(rest).length, 'ITS OWN WORD premise: past the budget').toBeGreaterThan(32_768);
      st().applyPlanBackup(holdsBack({ ...BACK, ts: T(150) } as DayEvent), { bringBack: true });
      expect(read('advisorActualBlocBalance'), 'ITS OWN WORD premise').toBe(5600);
      expect(st().planEvents.some((e) => e.id === `advisorActualBlocBalance-${ts}-own`), 'ITS OWN WORD premise: the outdated note is gone from this log').toBe(false);
      expect(logAfter(ownWord(ts)), 'ITS OWN WORD in an older app: another device still holds it').toEqual([5600, '2026-02-20']);
      expect(arrives(ownWord(ts)), 'ITS OWN WORD …and in this one').toEqual([5600, '2026-02-20']);
    });
  }
});
