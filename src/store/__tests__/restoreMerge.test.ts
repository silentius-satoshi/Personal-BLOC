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
import { planRestore, latestReading, saidAt } from '../../lib/backup/restorePlan';
import { foldPlanEvents, unionPlanEvents } from '../../lib/planEvents/fold';
import { deriveReadingAnchors } from '../../simulation/logUtils';
import { mergeRecords } from '../../simulation/mergeRecords';
import { toLocalISO, todayLocalISO } from '../../utils/format';
import { validatePlanBackup } from '../../lib/backup/validatePlanBackup';
import { journalKnown, type JournalCheck } from '../../lib/nostr/journalState';
import { getDeviceTag } from '../../lib/nostr/deviceTag';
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
const st = () => useStore.getState();
/** The newest plan event for a field (the log is compacted as it grows — a burst leaves one event per field). */
const latest = (field: string) => st().planEvents.filter((e) => e.field === field).reduce((a, b) => (b.ts >= a.ts ? b : a));
const read = (k: string) => (st() as unknown as Record<string, unknown>)[k];
const ids = () => st().dayLog.map((e) => e.id).sort();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });   // no publish kick ever fires
  useStore.setState({
    isAuthenticated: false, nostrSigner: null, nostrPubkey: 'pk-one', viewerMode: false, nostrAuthEnabled: false, keyProvenance: 'imported',
    planLoaded: true, initialSettingsPullDone: true, planEvents: [], planDirty: false, prefsDirty: false, recordsDirty: false, restoreUndo: null, restoreFollows: null,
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
    useStore.setState({ dayLog: [LATER] } as never);
    seen.length = 0;
    st().applyPlanBackup(backup());
    stop();
    // Two events: income and expenses. The balance is this device's newer-dated one — it stands, unwritten.
    expect(seen, 'ONE COMMIT').toEqual([{ income: 5000, days: 3, events: 2 }]);
  });

  it('⭐ THE BALANCE STANDS — this device\'s newer-dated balance is left exactly as it is: no event of the restore\'s for it; the rest at ONE ts', () => {
    // The balance's own event, as another device wrote it two days ago. On v1.1 the restore re-wrote this device's
    // figure at its own (newest) ts, so it went over any newer event this device had not pulled yet.
    const theirs = (field: string, value: unknown) => ({ id: `${field}-other`, ts: T(2), device: 'other', kind: 'set' as const, field, value });
    useStore.setState({ planEvents: [theirs('advisorActualBlocBalance', 6400), theirs('advisorActualBlocBalanceAsOf', '2026-03-05')] } as never);
    const counts = st().applyPlanBackup(backup());
    expect(counts.datedKept, 'THE BALANCE STANDS premise: the rule kept it').toBe(1);
    expect([read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')], 'THE BALANCE STANDS the scalar').toEqual([6400, '2026-03-05']);
    const evs = st().planEvents;
    expect(evs.filter((e) => e.field.startsWith('advisorActualBlocBalance')).map((e) => [e.device, e.ts]), 'THE BALANCE STANDS its events are the ones that were there')
      .toEqual([['other', T(2)], ['other', T(2)]]);
    const restores = evs.filter((e) => e.device !== 'other');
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

  it('⭐ R4B ON THE STORE — the morning\'s backup restored after an afternoon reading: the afternoon\'s balance stands, with no event, and the next entry keeps it', () => {
    useStore.setState({ dayLog: [AM, PM], advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-05' } as never);
    const counts = st().applyPlanBackup(morning());
    expect(st().advisorActualBlocBalance, 'R4B after the restore').toBe(6400);
    expect(counts.settingsChanged, 'R4B only income and expenses change (the file\'s); the balance does not').toBe(2);
    expect(st().planEvents.filter((e) => e.field.startsWith('advisorActualBlocBalance')), 'R4B no event for the balance').toEqual([]);
    st().addDayEvent(draw('next', '2026-03-06', NOW, 10));
    expect(st().advisorActualBlocBalance, 'R4B after the next entry').toBe(6400);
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

describe('⭐ Restore\'s Undo — the settings, and only while they are as the restore left them', () => {
  it('⭐ UNDO — the settings the restore changed go back; the record is used up', () => {
    st().applyPlanBackup(backup({ advisorStartDate: st().advisorStartDate }));   // a setting the file carries unchanged
    expect([st().income, st().expenses], 'UNDO premise: the restore changed them').toEqual([5000, 2500]);
    expect(st().restoreUndo?.units.map((u) => u.map((f) => f.field)), 'UNDO the record lists what changed').toEqual([['income'], ['expenses']]);
    const restoredAt = latest('income').ts;
    const result = st().undoRestore();
    expect(result, 'UNDO what it says it did').toEqual({ putBack: 2, left: 0, follows: 0 });
    expect([st().income, st().expenses], 'UNDO back as they were').toEqual([4000, 3000]);
    expect(st().restoreUndo, 'UNDO used up').toBeNull();
    expect([latest('income').value, latest('expenses').value], 'UNDO forward events, like any edit').toEqual([4000, 3000]);
    expect(latest('income').ts, 'UNDO newer than the restore\'s own events').toBeGreaterThan(restoredAt);
    expect(latest('advisorStartDate').ts, 'UNDO a setting the restore did not change gets no event').toBe(restoredAt);
    expect(st().planDirty, 'UNDO and it goes out').toBe(true);
    expect(st().undoRestore(), 'UNDO a second tap finds nothing').toEqual({ putBack: 0, left: 0, follows: 0 });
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
    expect(st().undoRestore(), 'AN EDIT SINCE').toEqual({ putBack: 1, left: 1, follows: 0 });
    expect([st().income, st().expenses]).toEqual([5500, 3000]);
  });

  it('⭐ A FIGURE AND ITS DATE — the pair goes back at one ts, or stays whole when either was changed since', () => {
    // The FILE's balance is the newer-dated one here (Mar 1 against this device's Feb 20), so the restore takes it.
    const newerInFile = { income: 4000, expenses: 3000, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-01' };
    useStore.setState({ dayLog: [OLD, A], advisorActualBlocBalance: 5800, advisorActualBlocBalanceAsOf: '2026-02-20' } as never);
    st().applyPlanBackup(backup(newerInFile));
    expect([read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')], 'PAIR premise').toEqual([5000, '2026-03-01']);
    const unit = st().restoreUndo!.units[0];
    expect(unit.map((f) => f.field), 'PAIR one unit').toEqual(['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf']);
    const restoredAt = latest('advisorActualBlocBalance').ts;
    expect(st().undoRestore()).toEqual({ putBack: 2, left: 0, follows: 0 });
    expect([read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')], 'PAIR back together').toEqual([5800, '2026-02-20']);
    expect([latest('advisorActualBlocBalance').value, latest('advisorActualBlocBalanceAsOf').value], 'PAIR the events').toEqual([5800, '2026-02-20']);
    expect(latest('advisorActualBlocBalance').ts, 'PAIR one ts').toBe(latest('advisorActualBlocBalanceAsOf').ts);
    expect(latest('advisorActualBlocBalance').ts, 'PAIR after the restore').toBeGreaterThan(restoredAt);

    // The same again, but the DATE alone moved since (the balance re-entered at the same figure): the pair stays whole.
    useStore.setState({ advisorActualBlocBalance: 5800, advisorActualBlocBalanceAsOf: '2026-02-20', restoreUndo: null } as never);
    st().applyPlanBackup(backup(newerInFile));
    st().emitPlanSets([['advisorActualBlocBalanceAsOf', '2026-03-09']]);
    expect(st().undoRestore(), 'PAIR whole: neither goes back').toEqual({ putBack: 0, left: 2, follows: 0 });
    expect([read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')]).toEqual([5000, '2026-03-09']);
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
    expect(st().undoRestore(), 'NO KEY the Undo').toEqual({ putBack: 2, left: 0, follows: 0 });
    expect([st().income, st().expenses], 'NO KEY the settings are back').toEqual([4000, 3000]);
    // Signed in, the plan not loaded (its settings may be the seeds — an Undo would write them forward): no record,
    // journal or not.
    useStore.setState({ planLoaded: false, nostrAuthEnabled: true, nostrPubkey: 'pk-one', income: 4000, expenses: 3000 } as never);
    expect(st().applyPlanBackup(backup()).undoable, 'NO KEY signed in, the plan not loaded: no Undo promised').toBe(false);
    expect(st().restoreUndo, 'NO KEY signed in, the plan not loaded: none').toBeNull();
    useStore.setState({ nostrAuthEnabled: false } as never);
  });

  it('⭐ ANOTHER PLAN — the record goes with each in-place reset of the plan, and so do the balances that follow its journal; under another key, or before the plan has loaded, it is dropped unused', () => {
    const arm = () => { useStore.setState({ planLoaded: true, income: 4000, restoreUndo: null, nostrPubkey: 'pk-one', viewerMode: false } as never); st().applyPlanBackup(backup()); useStore.setState({ restoreFollows: { pubkey: 'pk-one', at: 78, heard: 0, left: { advisorActualBlocBalance: { pair: [5000, '2026-02-01'], said: 77, rested: true, stands: false } } } } as never); };
    arm(); expect(st().restoreUndo, 'ANOTHER PLAN premise').not.toBeNull();
    st().clearViewerData();
    expect([st().restoreUndo, st().restoreFollows], 'ANOTHER PLAN clearViewerData').toEqual([null, null]);
    arm(); st().resetPlanToSeeds();
    expect([st().restoreUndo, st().restoreFollows], 'ANOTHER PLAN resetPlanToSeeds').toEqual([null, null]);
    arm(); useStore.setState({ nostrPubkey: 'pk-two', income: 5000 } as never);
    expect(st().undoRestore(), 'ANOTHER PLAN another key: nothing goes back').toEqual({ putBack: 0, left: 0, follows: 0 });
    expect(st().income).toBe(5000);
    expect(st().restoreUndo, 'ANOTHER PLAN and the record is dropped').toBeNull();
    // A signed-in device that does not hold its plan (5c) makes no plan edit — the Undo is one.
    arm(); useStore.setState({ nostrAuthEnabled: true, planLoaded: false } as never);
    expect(st().undoRestore(), 'ANOTHER PLAN the plan not loaded: nothing goes back').toEqual({ putBack: 0, left: 0, follows: 0 });
    expect([st().income, st().restoreUndo], 'ANOTHER PLAN and the record is dropped').toEqual([5000, null]);
    useStore.setState({ nostrAuthEnabled: false } as never);
  });

  it('⭐ DEVICE-LOCAL — persisted with the blob; in no sync, backup or viewer payload and no field list', () => {
    st().applyPlanBackup(backup({ income: 123_457 }));
    useStore.setState({ restoreFollows: { pubkey: 'pk-one', at: 78, heard: 0, left: { advisorActualBlocBalance: { pair: [5000, '2026-02-01'], said: 77, rested: true, stands: false } } } } as never);
    const blob = JSON.parse(JSON.stringify(partializeState(st())));
    expect(blob.restoreUndo.units[0][0], 'DEVICE-LOCAL in the blob').toEqual({ field: 'income', before: 4000, after: 123_457 });
    expect(blob.restoreFollows, 'DEVICE-LOCAL …and the other').toEqual({ pubkey: 'pk-one', at: 78, heard: 0, left: { advisorActualBlocBalance: { pair: [5000, '2026-02-01'], said: 77, rested: true, stands: false } } });
    useStore.setState({ income: 7000 } as never);   // so the figure the record holds is in no live setting
    const s = st();
    const prefs = Object.fromEntries(PREFS_FIELDS.map((f) => [f, (s as unknown as Record<string, unknown>)[f]]));
    const payloads: [string, unknown][] = [
      ['settings', buildSettingsPayload(s)], ['backup', buildPlanBackup(s)], ['trusted snapshot', buildViewerSnapshotPayload(s, 'trusted')],
      ['safe snapshot', buildViewerSnapshotPayload(s, 'safe')], ['prefs', prefs],
    ];
    for (const [name, p] of payloads) expect(JSON.stringify(p), `DEVICE-LOCAL ${name}`).not.toMatch(/restoreUndo|restoreFollows/);
    const lists: [string, readonly string[]][] = [
      ['SETTINGS_FIELDS', SETTINGS_FIELDS], ['VIEWER_SETTINGS_FIELDS', VIEWER_SETTINGS_FIELDS], ['PREFS_FIELDS', PREFS_FIELDS],
      ['PLAN_EVENT_FIELDS', PLAN_EVENT_FIELDS], ['VALIDATE_WHITELIST', [...VALIDATE_WHITELIST]], ['APPLY_FIELDS', [...APPLY_FIELDS]],
    ];
    for (const [name, list] of lists) expect(list.filter((f) => f === 'restoreUndo' || f === 'restoreFollows'), `DEVICE-LOCAL ${name}`).toEqual([]);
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
// deleted and edited. Two devices share a history, part ways, one exports and the other restores. Found with it, on
// v1.3: a restore that wrote the balance of a reading this device had since deleted or moved, where an older reading of
// the SAME day was left the journal's newest — the next entry took the figure back (R4b asked only whether the file
// HELD the journal's newest reading).
const MIN = 60_000;
// The replay's own clock: 1 June 2026, noon on this device — the same histories whenever and wherever the test runs
// (`Date` is faked for the whole test; no summer-time change falls in the weeks a history spans).
const EPOCH = new Date(2026, 5, 1, 12).getTime();
const PAIRS = [['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf'], ['cbLoanBalance', 'cbLoanBalanceAsOf'], ['cbLiquidationPrice', 'cbLiquidationPriceAsOf']] as const;
const figures = (s: unknown = st()) => Object.fromEntries(PAIRS.flat().map((k) => [k, (s as Record<string, unknown>)[k] ?? null])) as Record<string, unknown>;
/** What the journal's own rule would do to these figures at the next journal action: {} when nothing moves. */
const pending = (log: DayEvent[], f: Record<string, unknown>) => deriveReadingAnchors(log, {
  advisorActualBlocBalance: f.advisorActualBlocBalance as number, advisorActualBlocBalanceAsOf: f.advisorActualBlocBalanceAsOf as string | null,
  cbLoanBalance: f.cbLoanBalance as number, cbLoanBalanceAsOf: f.cbLoanBalanceAsOf as string | null,
  cbLiquidationPrice: f.cbLiquidationPrice as number, cbLiquidationPriceAsOf: f.cbLiquidationPriceAsOf as string | null }) as Record<string, unknown>;
/** What this device's plan log says of the three figures and their dates — what a reload's pull, or another device, reads. */
const logSays = () => { const f = foldPlanEvents(st().planEvents) as Record<string, unknown>; return Object.fromEntries(PAIRS.flat().map((k) => [k, k in f ? f[k] : null])); };
/** …of which the log holds nothing (a figure never set on this device): not compared. */
const logGaps = () => { const f = foldPlanEvents(st().planEvents) as Record<string, unknown>; return Object.fromEntries(PAIRS.flat().filter((k) => !(k in f)).map((k) => [k, null])); };
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe('⭐ Restore v1.5 on the store — a balance whose reading stays deleted, what a bring-back did, the Undo\'s limit, the shapes the app can\'t read (Claude Code\'s run of v1.4)', () => {
  const H = 3_600_000;
  const AM = reading('r-am', '2026-03-05', NOW - 30 * H, 6000, 1.5), GONE = reading('r-gone', '2026-03-06', NOW - 8 * H, 6400, 1.75);
  const theFile = () => backup({ advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06' }, [AM, GONE]);
  const deletedSince = () => useStore.setState({ dayLog: [AM], deletedDayEvents: { 'r-gone': NOW - 2 * H }, advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-05' } as never);
  const feb = (over: Record<string, unknown> = {}) => ({ month: 2, date: '2026-02-01', btcBought: 0, income: 0, paydown: 0, strikeBal: 5000, strikeLtv: 0.2,
    loggedAt: T(20), updatedAt: T(20), expensesActual: 300, source: 'daily', confirmed: false, ...over });
  const balance = () => [st().advisorActualBlocBalance, st().advisorActualBlocBalanceAsOf];

  it('⭐ A DELETED READING\'S BALANCE — stays out with its reading: no event for it, the next entry keeps this device\'s; the switch brings both back, and the Undo leaves what the reading set (Minor 6)', () => {
    deletedSince();
    const off = st().applyPlanBackup(theFile());
    expect([off.days.stayDeleted, off.keptDiffering], 'A DELETED READING\'S BALANCE premise: the reading stays deleted; the balance is kept, and differs').toEqual([1, ['advisorActualBlocBalance']]);
    expect(balance(), 'A DELETED READING\'S BALANCE this device\'s stands').toEqual([6000, '2026-03-05']);
    expect(st().planEvents.filter((e) => e.field.startsWith('advisorActualBlocBalance')), 'A DELETED READING\'S BALANCE no event for it').toEqual([]);
    expect(st().restoreUndo?.units.flat().some((f) => f.field.startsWith('advisorActualBlocBalance')), 'A DELETED READING\'S BALANCE not in the Undo').toBe(false);
    st().addDayEvent(draw('next', '2026-03-07', NOW, 10));
    expect(balance(), 'A DELETED READING\'S BALANCE after the next entry').toEqual([6000, '2026-03-05']);
    // The switch: the reading comes back by the journal's own undo of a delete, and that sets the balance — said.
    deletedSince();
    useStore.setState({ planEvents: [], restoreUndo: null } as never);
    const on = st().applyPlanBackup(theFile(), { bringBack: true });
    expect([on.revived, on.revivedMoved, on.bringBackStopped], 'A DELETED READING\'S BALANCE the switch: one entry back, one balance set by it').toEqual([1, 1, false]);
    expect(balance(), 'A DELETED READING\'S BALANCE the switch brings both back').toEqual([6400, '2026-03-06']);
    const undone = st().undoRestore();
    expect([balance(), undone.follows], 'A DELETED READING\'S BALANCE the Undo leaves what the reading set (it was never the commit\'s)').toEqual([[6400, '2026-03-06'], 0]);
  });

  it('THE SWITCH, UNDER A STRIKE-ONLY READING — the limit, pinned: a brought-back reading that is not the newest sets nothing, so a Coinbase figure the newest reading does not carry stays this device\'s', () => {
    // Both hold a newer reading with Strike's figure alone (as the Strike box logs). An older reading with Coinbase's
    // figure was deleted here; the backup's Coinbase balance is that reading's. Off: not written (it is a deleted
    // reading's). On: the reading is back, and the journal's rule — the newest reading alone — sets no Coinbase figure.
    const top = reading('r-top', '2026-03-08', NOW - 20 * H, 2000, 1.5);
    const full = { id: 'r-full', date: '2026-03-03', ts: NOW - 90 * H, kind: 'balanceReading', reading: { strikeBal: 1900, strikeLtv: 0.2, cbBal: 300, cbLtv: 0.3, cbCollateral: 1 } } as DayEvent;
    const setUp = () => useStore.setState({ dayLog: [top], deletedDayEvents: { 'r-full': NOW - 2 * H }, advisorActualBlocBalance: 2000, advisorActualBlocBalanceAsOf: '2026-03-08',
      cbLoanBalance: 200, cbLoanBalanceAsOf: '2026-03-01', planEvents: [], restoreUndo: null } as never);
    const file = () => backup({ advisorActualBlocBalance: 2000, advisorActualBlocBalanceAsOf: '2026-03-08', cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-03-03' }, [full, top]);
    const cb = () => [st().cbLoanBalance, st().cbLoanBalanceAsOf];
    setUp();
    expect([st().applyPlanBackup(file()).keptDiffering, cb()], 'UNDER A STRIKE-ONLY READING off: the deleted reading\'s Coinbase balance is not written').toEqual([['cbLoanBalance'], [200, '2026-03-01']]);
    setUp();
    const on = st().applyPlanBackup(file(), { bringBack: true });
    expect([on.revived, st().dayLog.some((e) => e.id === 'r-full'), on.revivedMoved], 'UNDER A STRIKE-ONLY READING on, premise: the reading is back, and it set nothing').toEqual([1, true, 0]);
    expect(cb(), 'UNDER A STRIKE-ONLY READING the limit: this device\'s Coinbase figure stays').toEqual([200, '2026-03-01']);
  });

  it('⭐ THE UNDO FOLLOWS — a balance put back to a day before a reading the restore brought in is counted: the next entry sets it again, and the card says so (Minor 8, in full)', () => {
    // The backup is from a device that went on: it brings in a newer reading and its balance. The Undo puts the old
    // balance back and never touches the journal — so the reading is still the newest, and the next entry applies it.
    useStore.setState({ dayLog: [AM], advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-05' } as never);
    st().applyPlanBackup(theFile());
    expect(balance(), 'THE UNDO FOLLOWS premise: the restore wrote the newer reading\'s balance').toEqual([6400, '2026-03-06']);
    const undone = st().undoRestore();
    expect([balance(), undone.follows], 'THE UNDO FOLLOWS the old balance is back, and counted as one the next entry sets again').toEqual([[6000, '2026-03-05'], 1]);
    st().addDayEvent(draw('next', '2026-03-07', NOW, 10));
    expect(balance(), 'THE UNDO FOLLOWS …as the next entry does').toEqual([6400, '2026-03-06']);
    // An Undo that puts back no balance, or one no reading moves, counts none.
    useStore.setState({ dayLog: [OLD, A, LATER, NEWER], advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-05', planEvents: [], restoreUndo: null } as never);
    st().applyPlanBackup(backup());
    expect(st().undoRestore(), 'THE UNDO FOLLOWS none where the balance was kept').toEqual({ putBack: 2, left: 0, follows: 0 });
    // v1.6 — nor one whose FIGURE the reading would not change: the backup's newer reading carries the same figure, so
    // the next entry only re-dates it, and "your balance will update" would be said of a number that stays (Claude
    // Code's plan for v1.5's run, its lead 5).
    const same = reading('r-same', '2026-03-06', NOW - 8 * H, 6000, 1.5);
    useStore.setState({ dayLog: [AM], deletedDayEvents: {}, advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-05', planEvents: [], restoreUndo: null } as never);
    st().applyPlanBackup(backup({ advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-06' }, [AM, same]));
    expect(balance(), 'THE UNDO FOLLOWS premise: the restore moved the date alone').toEqual([6000, '2026-03-06']);
    const redated = st().undoRestore();
    expect([balance(), redated.follows], 'THE UNDO FOLLOWS the date went back; the figure will not move, so none is counted').toEqual([[6000, '2026-03-05'], 0]);
    st().addDayEvent(draw('next2', '2026-03-07', NOW, 10));
    expect(balance(), 'THE UNDO FOLLOWS …and the next entry re-dates it, the figure as it was').toEqual([6000, '2026-03-06']);
  });

  it('⭐ NO BALANCE OF ITS OWN — a device that never had the balances takes the backup\'s, also where their reading is deleted in its journal: never left at the app\'s starting figure (v1.6; Claude Code\'s lead 2)', () => {
    // A device that holds the journal as the relays have it — a draw, and the "deleted" note for the backup's only
    // reading — and whose balances were never set (no reading logged here, none typed: the app dates every
    // figure it writes). v1.5 kept "this device's figure" there: the app's starting 0, with the Coinbase loan the same
    // restore switched on — and the preview called it more up to date. v1.4 wrote the backup's.
    const only = { id: 'r-only', date: '2026-03-06', ts: NOW - 8 * H, kind: 'balanceReading', reading: { strikeBal: 6400, strikeLtv: 0.3, cbBal: 300, cbLiqPrice: 41000 } } as DayEvent;
    const theirs = { hasCbLoan: true, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06', cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-03-06', cbLiquidationPrice: 41000, cbLiquidationPriceAsOf: '2026-03-06' };
    const setUp = (own: Record<string, unknown> = {}) => useStore.setState({ dayLog: [A], deletedDayEvents: { 'r-only': NOW - 2 * H }, hasCbLoan: false,
      advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null,
      planEvents: [], restoreUndo: null, ...own } as never);
    setUp();
    const off = st().applyPlanBackup(backup(theirs, [A, only]));
    expect([off.days.stayDeleted, st().dayLog.some((e) => e.id === 'r-only')], 'NO BALANCE OF ITS OWN premise: the reading stays deleted').toEqual([1, false]);
    expect(figures(), 'NO BALANCE OF ITS OWN the backup\'s three figures, with their dates').toEqual(figures(theirs));
    expect([st().hasCbLoan, off.keptDiffering, off.fromReadings], 'NO BALANCE OF ITS OWN the loan is on WITH its balance; nothing is said to be kept').toEqual([true, [], 0]);
    st().addDayEvent(draw('next', '2026-03-07', NOW, 10));
    expect(figures(), 'NO BALANCE OF ITS OWN the next entry keeps them').toEqual(figures(theirs));
    // The same file again changes nothing (the figures are this device's own now, dated).
    expect(planRestore(st() as never, backup(theirs, [A, only])).counts.settingsChanged, 'NO BALANCE OF ITS OWN the same file again').toBe(0);
    // The switch on: the same figures, and nothing for the bring-back to move.
    setUp();
    const on = st().applyPlanBackup(backup(theirs, [A, only]), { bringBack: true });
    expect([figures(), on.revived, on.revivedMoved], 'NO BALANCE OF ITS OWN the switch on').toEqual([figures(theirs), 1, 0]);
    // The control — a device WITH a figure of its own, dated earlier, keeps it (v1.5's rule, unchanged): the deleted
    // reading's balance does not replace a balance of this device's.
    setUp({ advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-02' });
    const kept = st().applyPlanBackup(backup(theirs, [A, only]));
    expect([st().advisorActualBlocBalance, st().advisorActualBlocBalanceAsOf, kept.keptDiffering], 'NO BALANCE OF ITS OWN the control: a dated figure of this device\'s stands')
      .toEqual([5000, '2026-03-02', ['advisorActualBlocBalance']]);
    expect([st().cbLoanBalance, st().cbLiquidationPrice], 'NO BALANCE OF ITS OWN …and the two it never had are the backup\'s').toEqual([300, 41000]);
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
      expect(st().restoreFollows, 'BRING-BACK STOPS and the balances keep in step with the journal, as after any restore').not.toBeNull();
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
  it('⭐ HISTORIES — after a restore the next entry moves a balance only as it would have without the restore; the same file again changes nothing; the Undo puts every figure back', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const START = { ...st() };
    const reached = { worlds: 0, mine: 0, strikeOnly: 0, leftNewest: 0, asTheFile: 0, asBefore: 0, broughtIn: 0, undone: 0, broughtBack: 0, orphaned: 0, laterDay: 0, backMoved: 0, undoFollows: 0, undoFollowsOn: 0,
      noFigure: 0, noFigureOrphaned: 0, redatedOnly: 0, typedAfter: 0, changedThere: 0 };
    // What the journal's NEXT ENTRY does to the three balances, by doing it: log one journal-only entry on the store as
    // it stands, read the figures, and put the store back. An oracle that acts — it shares no formula with the code.
    const nextEntryDoes = (tag: string) => {
      const HELD = { ...st() }, was = figures();
      st().addDayEvent({ id: tag, date: todayLocalISO(), ts: Date.now(), kind: 'draw', amount: 5, target: 'cb' } as DayEvent);
      const now = figures();
      useStore.setState(HELD as never, true);
      return { was, now };
    };
    const FIELD = { advisorActualBlocBalance: 'strikeBal', cbLoanBalance: 'cbBal', cbLiquidationPrice: 'cbLiqPrice' } as const;
    for (let seed = 1; seed <= 1200; seed++) {
      const r = mulberry(seed * 7919 + 13); Math.random = mulberry(seed * 7_368_787 + 3);
      let clock = EPOCH + Math.floor(r() * 3) * DAY, n = 0;
      const tick = (ms: number) => { clock += ms; vi.setSystemTime(clock); };
      tick(0);
      useStore.setState({ ...START, advisorStartDate: toLocalISO(new Date(EPOCH - 25 * DAY)), planEvents: [], restoreUndo: null, restoreFollows: null, monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {},
        advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, strikeCollateralBtc: 0 } as never, true);
      const cb = r() < 0.4;   // most plans have no Coinbase loan: their readings carry Strike's figure alone
      const readingsNow = () => st().dayLog.filter((e): e is Extract<DayEvent, { kind: 'balanceReading' }> => e.kind === 'balanceReading');
      const aDay = () => toLocalISO(new Date(clock - (r() < 0.6 ? 0 : Math.floor(r() * 5)) * DAY));
      const read = (tag: string, date = aDay()) => {
        const part = r();
        st().addDayEvent({ id: `${tag}${n++}`, date, ts: Date.now(), kind: 'balanceReading', reading: { strikeBal: 1000 * (1 + Math.floor(r() * 9)), strikeLtv: 0.2,
          ...(cb && part > 0.3 ? { cbBal: 100 * (1 + Math.floor(r() * 9)) } : {}), ...(cb && part > 0.6 ? { cbLiqPrice: 30000 + 1000 * Math.floor(r() * 9) } : {}),
          ...(r() < 0.5 ? { strikeCollateral: 1 + Math.floor(r() * 4) / 4 } : {}) } } as DayEvent);
      };
      const act = (tag: string) => {
        tick((1 + Math.floor(r() * 50)) * MIN);
        const roll = r(), all = readingsNow();
        const one = () => (r() < 0.6 ? latestReading(st().dayLog)! : all[Math.floor(r() * all.length)]);   // more often the journal's newest
        if (roll < 0.34) read(tag);
        else if (roll < 0.47) st().setAdvisorActualBlocBalance(1050 + 100 * Math.floor(r() * 80));         // typed: dated today, no reading behind it
        else if (roll < 0.53 && cb) st().setCbLoanBalance(55 + 10 * Math.floor(r() * 80));
        else if (roll < 0.58 && cb) st().setCbLiquidationPrice(30500 + 100 * Math.floor(r() * 80));
        else if (roll < 0.72) st().addDayEvent({ id: `${tag}${n++}`, date: aDay(), ts: Date.now(), kind: 'draw', amount: 10 + Math.floor(r() * 9), ...(r() < 0.5 ? { target: 'cb' } : {}) } as DayEvent);
        else if (roll < 0.80 && all.length) st().deleteDayEvent(one().id);
        else if (roll < 0.88 && all.length) { const e = one(); st().updateDayEvent({ ...e, date: r() < 0.5 ? e.date : aDay(), reading: { ...e.reading, strikeBal: e.reading.strikeBal + 500 } }); }
        else tick((1 + Math.floor(r() * 3)) * DAY);
      };
      // One history, then two devices.
      for (let i = Math.floor(r() * 9); i > 0; i--) act('p');
      const twoToday = r() < 0.2;   // two readings of one day, both devices holding them: the ground of v1.4's fix
      if (twoToday) { tick(MIN); read('p', todayLocalISO()); tick(MIN); read('p', todayLocalISO()); }
      const forkAt = clock, FORK = { ...st() };
      for (let i = r() < (twoToday ? 0.6 : 0.3) ? 0 : 1 + Math.floor(r() * 6); i > 0; i--) act('f');   // the device that makes the file goes on, or not
      const fileEnd = clock;
      const checked = validatePlanBackup(JSON.parse(JSON.stringify(buildPlanBackup(st()))));
      expect(checked.ok, `HISTORIES seed ${seed} premise: the app's own export validates`).toBe(true);
      if (!checked.ok) return;
      const file = checked.backup, fileLog = file.plan.records.dayLog as DayEvent[];
      if (seed % 2) delete file.plan.figureTimes;   // a backup made before v1.9 (HISTORIES' other half carries the times)
      const asTheFile = pending(fileLog, figures(file.plan.settings));   // what the next entry would have moved on the device that made the file
      useStore.setState(FORK as never, true); clock = forkAt; tick(0);   // this device, from the parting
      // v1.6 — one history in twelve: a device that holds the journal and NEVER HAD THE BALANCES (a journal that arrived
      // without its plan: the journal pulled, the plan not). It logs nothing itself; the deletions it holds were made
      // elsewhere and came with the journal. Its own generator, so every other seed's history is as it was.
      const noFigure = seed % 12 === 0;
      if (noFigure) {
        const q = mulberry(seed * 104729 + 7);
        const gone = readingsNow().filter(() => q() < 0.6);
        useStore.setState({ dayLog: st().dayLog.filter((e) => !gone.includes(e as never)), deletedDayEvents: { ...st().deletedDayEvents, ...Object.fromEntries(gone.map((e) => [e.id, e.ts + 1])) },
          advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null, planEvents: [] } as never);
        reached.noFigure++;
      } else {
      if (twoToday) { tick(MIN); const top = latestReading(st().dayLog) as Extract<DayEvent, { kind: 'balanceReading' }>; if (r() < 0.5) st().deleteDayEvent(top.id); else st().updateDayEvent({ ...top, date: toLocalISO(new Date(clock - 3 * DAY)) }); }
      for (let i = r() < 0.15 ? 0 : 1 + Math.floor(r() * 6); i > 0; i--) act('d');
      }
      clock = Math.max(clock, fileEnd); tick((5 + Math.floor(r() * 600)) * MIN + (r() < 0.3 ? Math.floor(r() * 4) * DAY : 0));

      const before = figures(), newestBefore = latestReading(st().dayLog), asBefore = pending(st().dayLog, before), DEVICE = { ...st() };
      const plan = planRestore(st() as never, file);
      expect([plan.counts.unreadable, plan.counts.lost], `HISTORIES seed ${seed}: nothing the app wrote is unreadable, nothing is lost`).toEqual([0, 0]);
      const counts = st().applyPlanBackup(file);
      const after = figures(), AFTER = { ...st() }, newest = latestReading(st().dayLog), filesNewest = latestReading(fileLog);
      expect(logSays(), `HISTORIES seed ${seed}: this device's own plan log folds to the figures the restore left`).toEqual({ ...after, ...logGaps() });
      const fileCopy = newest ? fileLog.find((e) => e.id === newest.id) : undefined;
      const next = pending(st().dayLog, after);
      // v1.5 — no balance the restore WRITES rests on a reading that stays deleted (or that this device has since
      // changed): a reading with the figure at its date that the file holds and the journal, after the restore, does not.
      // And none is dated before this device's own (the trap of falling back bare).
      for (const [figure, asOf] of PAIRS) {
        const carries = (value: unknown, date: unknown) => (e: DayEvent) => e.kind === 'balanceReading' && e.date === date && Object.is(e.reading[FIELD[figure]], value);
        const fileRests = carries(file.plan.settings[figure], file.plan.settings[asOf]);
        if (fileLog.some(fileRests) && !st().dayLog.some(fileRests)) {   // the ground: the FILE's figure rests on such a reading
          reached.orphaned++;
          if (typeof before[asOf] === 'string' && (file.plan.settings[asOf] as string) > (before[asOf] as string)) reached.laterDay++;   // …dated after this device's own: v1.4 wrote it
        }
        // v1.6 — a device that never had the figure is not left without it: where the file carries a dated one, the
        // restore sets the pair (the file's, or the journal's by its own rule) — never the app's starting figure.
        if (before[asOf] === null && typeof file.plan.settings[asOf] === 'string') {
          expect(after[asOf], `HISTORIES seed ${seed}: ${figure} — this device had none, the file carries one, and it is left unset`).not.toBeNull();
          if (fileLog.some(fileRests) && !st().dayLog.some(fileRests) && Object.is(after[figure], file.plan.settings[figure])) reached.noFigureOrphaned++;   // v1.6's ground
        }
        if (!(figure in plan.settings)) continue;
        const rests = carries(after[figure], after[asOf]);
        // …but for a device that had no figure of its own (never dated): there is none to stand in its place (v1.6).
        expect(before[asOf] !== null && fileLog.some(rests) && !st().dayLog.some(rests), `HISTORIES seed ${seed}: ${figure}, written by the restore over a figure of this device's, rests on a reading this journal does not hold`).toBe(false);
        // …unless this device's own figure rested on a reading that is gone: changed there — moved to an earlier day, say — or deleted here, as the file shows (v1.10).
        const own = carries(before[figure], before[asOf]), ownGone = [...DEVICE.dayLog, ...fileLog].some(own) && !st().dayLog.some(own);
        if (typeof before[asOf] === 'string' && typeof after[asOf] === 'string' && (before[asOf] as string) > (after[asOf] as string)) { expect(ownGone, `HISTORIES seed ${seed}: ${figure} is written at a date before this device's own`).toBe(true); reached.changedThere++; }
      }
      for (const [figure, asOf] of PAIRS) {
        if (!(figure in next) && !(asOf in next)) continue;
        const moves = [next[figure], next[asOf]];
        // A balance typed for the day of the journal's newest reading, after it was last written — on the device that made the
        // file, or here — stands until the next entry, which sets that reading's, as on one device (v1.10; with the times alone).
        const said = figure in plan.settings ? file.plan.figureTimes?.said[figure] ?? 0 : DEVICE.planEvents.reduce((last, e) => (e.field === figure && e.ts > last ? e.ts : last), 0);
        if (newest !== null && after[asOf] === newest.date && said > newest.ts && (figure in plan.settings ? JSON.stringify(moves) !== JSON.stringify([asTheFile[figure], asTheFile[asOf]]) : newest.id !== newestBefore?.id || newest.ts !== newestBefore.ts)) {
          expect(moves, `HISTORIES seed ${seed}: ${figure}, typed after the newest reading of its day, moves to another than that reading's`).toEqual([newest.reading[FIELD[figure]], newest.date]); reached.typedAfter++;
        } else if (figure in plan.settings) {
          // A figure the restore WROTE moves only as it would have on the device that made the file (a balance typed there
          // on the day of a reading, which that device's next entry would have moved too) — never because of the restore.
          expect(moves, `HISTORIES seed ${seed}: ${figure}, written by the restore, moves at the next entry`).toEqual([asTheFile[figure], asTheFile[asOf]]);
          reached.asTheFile++;
        } else if (newest !== null && newestBefore !== null && newest.id === newestBefore.id && newest.ts === newestBefore.ts) {
          // A figure the restore LEFT moves as it would have before the restore.
          expect(moves, `HISTORIES seed ${seed}: ${figure}, left by the restore, moves otherwise than before it`).toEqual([asBefore[figure], asBefore[asOf]]);
          reached.asBefore++;
        } else reached.broughtIn++;   // a reading the backup brought in is newer than a figure this device keeps: v1.10 sets it at the restore, so none
      }
      reached.worlds++;
      if (newest !== null && !(fileCopy && fileCopy.ts >= newest.ts)) reached.mine++;
      if (cb && newest !== null && newest.reading.cbBal === undefined) reached.strikeOnly++;
      // v1.4's ground: the journal's newest is a reading the file holds, yet not the file's own newest — and the file's figure did not stand.
      if (newest !== null && fileCopy && fileCopy.ts >= newest.ts && filesNewest?.id !== newest.id && !('advisorActualBlocBalance' in plan.settings)
        && file.plan.settings.advisorActualBlocBalance !== before.advisorActualBlocBalance && file.plan.settings.advisorActualBlocBalanceAsOf === before.advisorActualBlocBalanceAsOf) reached.leftNewest++;
      // …and the store's next entry does exactly that.
      tick(3 * MIN);
      st().addDayEvent({ id: `x${seed}`, date: todayLocalISO(), ts: Date.now(), kind: 'draw', amount: 5, target: 'cb' } as DayEvent);
      expect(figures(), `HISTORIES seed ${seed}: the next entry`).toEqual({ ...after, ...next });
      // The same file again: nothing to bring back, no setting to change.
      useStore.setState(AFTER as never, true);
      const again = planRestore(st() as never, file).counts;
      expect([again.settingsChanged, again.days.broughtBack + again.days.updated], `HISTORIES seed ${seed}: the same file again`).toEqual([0, 0]);
      // The Undo, straight after: every figure as before the restore.
      if (st().restoreUndo) {
        const undone = st().undoRestore();
        expect(figures(), `HISTORIES seed ${seed}: the Undo`).toEqual(before);
        expect(logSays(), `HISTORIES seed ${seed}: … and the plan log folds to them`).toEqual({ ...before, ...logGaps() });
        // R5's limit, counted by doing it (v1.6): log the next entry, and count the balances the Undo put back whose
        // FIGURE that entry changes — from a reading the restore brought in (the Undo is the settings'; the journal is
        // never undone). A figure that is only re-dated is no change a person sees, and is not counted.
        const did = nextEntryDoes(`u${seed}`);
        const putBack = ([figure, asOf]: readonly [string, string]) => !Object.is(before[figure], after[figure]) || before[asOf] !== after[asOf];
        const follows = PAIRS.filter((pair) => putBack(pair) && !Object.is(did.now[pair[0]], did.was[pair[0]])).length;
        expect(undone.follows, `HISTORIES seed ${seed}: the Undo says how many balances the next entry sets again`).toBe(follows);
        if (follows > 0) reached.undoFollows++;
        if (PAIRS.some((pair) => putBack(pair) && Object.is(did.now[pair[0]], did.was[pair[0]]) && did.now[pair[1]] !== did.was[pair[1]])) reached.redatedOnly++;
        reached.undone++;
      }
      // The switch on, from the same start: the bring-back runs the journal's rule itself, so the next entry moves nothing it has not just decided.
      useStore.setState(DEVICE as never, true);
      if (counts.days.stayDeleted > 0) {
        const committed = planRestore(st() as never, file).settings;
        const on = st().applyPlanBackup(file, { bringBack: true });
        expect([on.revived, on.bringBackStopped], `HISTORIES seed ${seed}: the switch on`).toEqual([counts.days.stayDeleted, false]);
        expect(logSays(), `HISTORIES seed ${seed}: the switch on — the plan log folds to the figures`).toEqual({ ...figures(), ...logGaps() });
        if (plan.deletedHere.some((e) => e.kind === 'balanceReading')) expect(pending(st().dayLog, figures()), `HISTORIES seed ${seed}: after a bring-back of a reading`).toEqual({});
        // `revivedMoved` is what the bring-back did to the three balances, past the commit — against the figures the
        // store held after the SAME restore without the switch (`after`, observed above), not against the plan's own.
        expect(Object.fromEntries(PAIRS.flat().map((k) => [k, k in committed ? committed[k] : before[k]])), `HISTORIES seed ${seed} premise: the commit is the same with the switch on`).toEqual(after);
        expect(on.revivedMoved, `HISTORIES seed ${seed}: the balances a bring-back set again, counted`).toBe(PAIRS.filter(([figure]) => !Object.is(figures()[figure], after[figure])).length);
        if (on.revivedMoved > 0) reached.backMoved++;
        // The Undo after a bring-back: the same limit, the same count (a balance the bring-back set since is left as it is).
        if (st().restoreUndo) {
          const was = figures(), undone = st().undoRestore();
          const now = figures(), did = nextEntryDoes(`v${seed}`);
          const follows = PAIRS.filter(([figure, asOf]) => (!Object.is(now[figure], was[figure]) || now[asOf] !== was[asOf]) && !Object.is(did.now[figure], did.was[figure])).length;
          expect(undone.follows, `HISTORIES seed ${seed}: the Undo after a bring-back`).toBe(follows);
          if (follows > 0) reached.undoFollowsOn++;
        }
        reached.broughtBack++;
      }
    }
    // The replay reaches what it claims to.
    expect(reached.worlds, 'HISTORIES worlds').toBe(1200);
    expect(reached.mine, 'HISTORIES: this device\'s own reading is the journal\'s newest').toBeGreaterThan(300);
    expect(reached.strikeOnly, 'HISTORIES: a Coinbase plan whose newest reading carries Strike\'s figure alone').toBeGreaterThan(40);
    expect(reached.leftNewest, 'HISTORIES: v1.4\'s ground — the file\'s newest deleted or moved here, an older reading of the same day left newest').toBeGreaterThan(25);
    expect(reached.asTheFile, 'HISTORIES: a written figure that moves as on the device that made the file').toBeGreaterThan(10);
    expect(reached.asBefore, 'HISTORIES: a kept figure that moves as before the restore').toBeGreaterThan(10);
    expect(reached.undone, 'HISTORIES: restores with an Undo').toBeGreaterThan(300);
    expect(reached.broughtBack, 'HISTORIES: restores with entries to bring back').toBeGreaterThan(60);
    expect(reached.typedAfter, 'HISTORIES: a balance typed for a day after its reading, which the next entry sets again').toBeGreaterThan(8);
    expect(reached.changedThere, 'HISTORIES: this device\'s figure falls back: the reading it rested on was moved on the device that made the file').toBeGreaterThan(0);
    expect(reached.broughtIn, 'HISTORIES: a kept figure the next entry moves because the restore changed which reading is newest: none (the limit until v1.10)').toBe(0);
    // v1.5's ground, and R5's limit, each reached and counted
    expect(reached.orphaned, 'HISTORIES: v1.5\'s ground — a figure of the file\'s resting on a reading this journal does not hold').toBeGreaterThan(150);
    expect(reached.laterDay, 'HISTORIES: …dated after this device\'s own (what v1.4 wrote)').toBeGreaterThan(8);
    expect(reached.backMoved, 'HISTORIES: a bring-back that set a balance again').toBeGreaterThan(30);
    expect(reached.undoFollows, 'HISTORIES: R5\'s limit — an Undo whose balance the next entry sets again').toBeGreaterThan(150);
    expect(reached.undoFollowsOn, 'HISTORIES: …and after a bring-back').toBeGreaterThan(15);
    expect(reached.noFigure, 'HISTORIES: v1.6 — a device that never had the balances (one seed in twelve)').toBe(100);
    expect(reached.noFigureOrphaned, 'HISTORIES: v1.6\'s ground — such a device takes the file\'s figure though its reading is deleted in this journal').toBeGreaterThan(10);
    expect(reached.redatedOnly, 'HISTORIES: an Undo whose balance the next entry only re-dates (not counted as following)').toBeGreaterThan(0);
  }, 90_000);
});

describe('⭐ Restore v1.7 on the store — a dated figure goes out as said when it was true, not now (the owner\'s call, 2026-12-22)', () => {
  const on = (field: string) => st().planEvents.filter((e) => e.field === field).map((e) => [e.value, e.ts]);
  const EMPTY = { dayLog: [LATER], planEvents: [], advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null } as never;

  it('⭐ STAMPED WHEN TRUE — the backup\'s balance and its date carry one stamp, the time the balance was last true; every other setting is this device\'s newest word; and never behind this device\'s own last word on the pair', () => {
    useStore.setState(EMPTY);
    const file = backup(), t0 = Date.now();
    st().applyPlanBackup(file);
    const [[value, at]] = on('advisorActualBlocBalance') as [[number, number]];
    expect([value, at, on('advisorActualBlocBalanceAsOf')], 'STAMPED WHEN TRUE the pair, at the end of its day').toEqual([5000, saidAt('2026-02-01'), [['2026-02-01', at]]]);
    expect(latest('income').ts, 'STAMPED WHEN TRUE the other settings are said now').toBeGreaterThanOrEqual(t0);
    // This device's own last word on the pair is later than the backup's day, and gives way by R4 (its date is older: a
    // reading deleted since, say). Its own log must still fold to what the restore wrote.
    const own = (field: string, v: unknown) => ({ id: `${field}-own`, ts: T(3), device: 'me', kind: 'set' as const, field, value: v });
    useStore.setState({ dayLog: [LATER], planEvents: [own('advisorActualBlocBalance', 900), own('advisorActualBlocBalanceAsOf', '2026-01-20')], advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
    st().applyPlanBackup(file);
    expect([latest('advisorActualBlocBalance').value, latest('advisorActualBlocBalance').ts, latest('advisorActualBlocBalanceAsOf').ts], 'STAMPED WHEN TRUE just past this device\'s own last word').toEqual([5000, T(3) + 1, T(3) + 1]);
    expect(foldPlanEvents(st().planEvents), 'STAMPED WHEN TRUE the log folds to it').toMatchObject({ advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' });
    // A log whose two halves were last said apart: the pair goes past the later of them, together.
    useStore.setState({ dayLog: [LATER], planEvents: [own('advisorActualBlocBalance', 900), { ...own('advisorActualBlocBalanceAsOf', '2026-01-20'), ts: T(2) }], advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
    st().applyPlanBackup(file);
    expect([latest('advisorActualBlocBalance').ts, latest('advisorActualBlocBalanceAsOf').ts], 'STAMPED WHEN TRUE one stamp for the pair').toEqual([T(2) + 1, T(2) + 1]);
    // A backup that carries the times (v1.9): at its device's last contact with the others, where that is past the day —
    // also where the clock there ran an hour ahead of this one's.
    const ahead = Date.now() + 3_600_000;
    useStore.setState(EMPTY);
    st().applyPlanBackup({ ...file, plan: { ...file.plan, figureTimes: { said: { advisorActualBlocBalance: T(5) }, heard: T(9) } } });
    expect([latest('advisorActualBlocBalance').ts, latest('advisorActualBlocBalanceAsOf').ts], 'STAMPED WHEN TRUE by the backup\'s times').toEqual([T(9), T(9)]);
    useStore.setState(EMPTY);
    st().applyPlanBackup({ ...file, plan: { ...file.plan, figureTimes: { said: { advisorActualBlocBalance: ahead }, heard: ahead } } });
    expect(latest('advisorActualBlocBalance').ts, 'STAMPED WHEN TRUE a clock that ran ahead there').toBe(ahead);
  });

  it('⭐ NEVER PAST NOW — a balance the restore takes from a reading of TODAY is stamped now, not at the end of today: one typed later today on another device still wins', () => {
    const today = todayLocalISO();   // the reading reached this device's journal by a sync; its balance did not
    useStore.setState({ dayLog: [reading('r-today', today, T(0) - 1000, 7000, 1.5)], planEvents: [], advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
    st().applyPlanBackup(backup());
    const said = latest('advisorActualBlocBalance');
    expect([said.value, read('advisorActualBlocBalanceAsOf')], 'NEVER PAST NOW premise: the reading\'s balance, today\'s').toEqual([7000, today]);
    expect(said.ts, 'NEVER PAST NOW').toBeLessThanOrEqual(Date.now());
    const typed = (field: string, v: unknown) => ({ id: `${field}-typed`, ts: Date.now() + 60_000, device: 'other', kind: 'set' as const, field, value: v });
    const met = foldPlanEvents(unionPlanEvents(st().planEvents, [typed('advisorActualBlocBalance', 7300), typed('advisorActualBlocBalanceAsOf', today)] as never));
    expect(met.advisorActualBlocBalance, 'NEVER PAST NOW the one typed a minute later wins').toBe(7300);
  });

  it('⭐ TWO RESTORES, ONE STAMP — two devices, each restoring its own file just past the same last word, stamp the pair the same: the logs meet at one device\'s pair, whole', () => {
    const shared = (field: string, v: unknown) => ({ id: `${field}-shared`, ts: T(3), device: 'other', kind: 'set' as const, field, value: v });
    const at = (balance: number, day: string) => {
      useStore.setState({ dayLog: [LATER], planEvents: [shared('advisorActualBlocBalance', 900), shared('advisorActualBlocBalanceAsOf', '2026-01-20')], advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
      st().applyPlanBackup(backup({ advisorActualBlocBalance: balance, advisorActualBlocBalanceAsOf: day }, []));
      return st().planEvents;
    };
    for (let i = 0; i < 40; i++) {   // the tie is broken by a random mark: forty draws
      const one = at(5000, '2026-02-01'), two = at(5200, '2026-02-03');
      const last = (log: typeof one) => log.filter((e) => e.field === 'advisorActualBlocBalance').at(-1)!.ts;
      expect([last(one), last(two)], 'TWO RESTORES premise: one stamp').toEqual([T(3) + 1, T(3) + 1]);
      const met = foldPlanEvents(unionPlanEvents(one, two));
      expect([[5000, '2026-02-01'], [5200, '2026-02-03']], 'TWO RESTORES a pair whole').toContainEqual([met.advisorActualBlocBalance, met.advisorActualBlocBalanceAsOf]);
    }
  });

  it('⭐ PUT BACK, NOT SAID NOW — the Undo puts a balance back just past the restore\'s own word on it: a newer one another device entered since still wins; a setting with no date goes back as said now', () => {
    const mine = (field: string, v: unknown) => ({ id: `${field}-mine`, ts: T(40), device: 'me', kind: 'set' as const, field, value: v });
    useStore.setState({ dayLog: [LATER], planEvents: [mine('advisorActualBlocBalance', 900), mine('advisorActualBlocBalanceAsOf', '2026-01-20')], advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
    st().applyPlanBackup(backup());
    const restored = latest('advisorActualBlocBalance').ts, t0 = Date.now();
    st().undoRestore();
    expect([read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf'), read('income')], 'PUT BACK as before the restore').toEqual([900, '2026-01-20', 4000]);
    expect([latest('advisorActualBlocBalance').ts, latest('advisorActualBlocBalanceAsOf').ts], 'PUT BACK the pair, just past the restore\'s word').toEqual([restored + 1, restored + 1]);
    expect(latest('income').ts, 'PUT BACK a setting with no date is said now').toBeGreaterThanOrEqual(t0);
    expect(st().planDirty, 'PUT BACK it goes out').toBe(true);
    const theirs = (field: string, v: unknown) => ({ id: `${field}-theirs`, ts: T(1), device: 'other', kind: 'set' as const, field, value: v });
    const pulled = foldPlanEvents(unionPlanEvents(st().planEvents, [theirs('advisorActualBlocBalance', 7000), theirs('advisorActualBlocBalanceAsOf', '2026-03-10')] as never));
    expect([pulled.advisorActualBlocBalance, pulled.advisorActualBlocBalanceAsOf], 'PUT BACK the other device\'s newer balance wins').toEqual([7000, '2026-03-10']);
  });

  // The app's own shape of it: a reading deleted on a device sets the balance back to an older reading's, said a moment
  // after the note. `theirs` is that device's word on the pair (or any other's), as the relays would bring it.
  const theirs = (value: number, day: string, ts: number) => [['advisorActualBlocBalance', value], ['advisorActualBlocBalanceAsOf', day]]
    .map(([field, v]) => ({ id: `${field}-theirs-${ts}`, ts, device: 'other', kind: 'set' as const, field, value: v }));
  const afterSync = (log: unknown) => { const met = foldPlanEvents(unionPlanEvents(st().planEvents, log as never)); return [met.advisorActualBlocBalance, met.advisorActualBlocBalanceAsOf]; };
  const BACK = reading('back', '2026-02-20', T(20), 5600, 1.5);
  const deletedHere = (over: object = {}) => useStore.setState({ dayLog: [OLD, A], deletedDayEvents: { back: T(5) }, planEvents: [], restoreFollows: null, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01', ...over } as never);
  const holdsBack = (back: DayEvent = BACK) => backup({ advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' }, [OLD, A, back]);

  // What a sync does to this store, in its order (`lib/nostr/sync.ts`): the relays' plan, then their journal. On the live line
  // each comes alone, in either order.
  const journalRead = (at: number) => { journalKnown('pk-one').check = { at } as JournalCheck; };   // what a journal pull notes as it ends
  type Journal = { dayLog?: DayEvent[]; notes?: Record<string, number> };
  const planCame = (log: unknown) => { const union = unionPlanEvents(st().planEvents, log as never); st().setPlanEvents(union); st().applyPlanFold(foldPlanEvents(union)); return balance(); };
  const journalCame = (journal: Journal = {}) => {
    const m = mergeRecords({ entries: [], deletions: {}, dayLog: st().dayLog, dayLogDeletions: st().deletedDayEvents }, { entries: [], deletions: {}, dayLog: journal.dayLog ?? [], dayLogDeletions: journal.notes ?? {} }, { preferLocalOnTie: true });
    st().setDayLog(m.dayLog); st().setDeletedDayEvents(m.dayLogDeletions); journalRead(Date.now()); st().setLastRecordsSyncAt(1);
    return balance();
  };
  const arrives = (log: unknown, journal: Journal = {}) => { planCame(log); return journalCame(journal); };
  const balance = () => [read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')];

  it('⭐ BROUGHT BACK, SAID WHEN TRUE — a balance set by a reading the switch brings back carries the time it was true, not now: one stamp for the pair, and none said now stays in the log (v1.7)', () => {
    deletedHere();
    const counts = st().applyPlanBackup(holdsBack(), { bringBack: true });
    expect([counts.revived, counts.revivedMoved, ...balance()], 'SAID WHEN TRUE premise: the reading set the balance').toEqual([1, 1, 5600, '2026-02-20']);
    const said = saidAt('2026-02-20');
    expect([latest('advisorActualBlocBalance').ts, latest('advisorActualBlocBalanceAsOf').ts], 'SAID WHEN TRUE').toEqual([said, said]);
    expect(st().planEvents.filter((e) => e.field.startsWith('advisorActualBlocBalance') && e.ts > said), 'SAID WHEN TRUE the journal\'s own stamp for it does not stay').toEqual([]);
    // …and a reading of today, brought back today: now, not the end of today.
    const today = todayLocalISO(), late = { ...BACK, date: today, ts: T(0) - 5000 } as DayEvent;
    deletedHere({ deletedDayEvents: { back: T(0) - 1000 } });
    st().applyPlanBackup(holdsBack(late), { bringBack: true });
    expect([balance(), latest('advisorActualBlocBalance').ts <= Date.now()], 'SAID WHEN TRUE never past now').toEqual([[5600, today], true]);
  });

  it('⭐ FOLLOWS THE JOURNAL, A READING BROUGHT BACK — what its deletion had set comes after it, said later than the reading\'s own balance: the reading\'s is said again, just past it, once the journal has been read — and a balance for a later day, or one said since the restore, is left alone (v1.9; Claude Code\'s lead 2)', () => {
    const DELETION = theirs(5000, '2026-02-01', T(5) + 40), OWN = [5600, '2026-02-20'];
    const bringBack = (over: object = {}, back: DayEvent = BACK) => { deletedHere(over); st().applyPlanBackup(holdsBack(back), { bringBack: true }); useStore.setState({ planDirty: false } as never); };
    // The word alone: it stands until the journal is in — the reading may have been deleted again.
    bringBack(); journalRead(Date.now() - 1000);   // the last sync's
    expect(planCame(DELETION), 'BROUGHT BACK not before the journal is in').toEqual([5000, '2026-02-01']);
    st().setLastRecordsSyncAt(2); expect(balance(), 'BROUGHT BACK nor as a publish of this device\'s own ends: the journal has not been read since').toEqual([5000, '2026-02-01']);
    expect(journalCame(), 'BROUGHT BACK then').toEqual(OWN);
    expect([latest('advisorActualBlocBalance').ts, latest('advisorActualBlocBalanceAsOf').ts, st().planDirty], 'BROUGHT BACK said just past the word, one stamp, and it goes out').toEqual([T(5) + 41, T(5) + 41, true]);
    const log = st().planEvents; arrives([]); expect(st().planEvents, 'BROUGHT BACK once: nothing more is said').toEqual(log);
    // Whatever the others said before the restore, the reading is the journal's newest and its balance stands; a later day's stays.
    const older = reading('older', '2026-02-10', T(3), 5200, 1.5), sameDay = reading('am', '2026-02-20', T(21), 5500, 1.5);
    const cases: [string, unknown, Journal, unknown[]][] = [
      ['a reading logged for an earlier day since', theirs(5200, '2026-02-10', T(3) + 40), { dayLog: [older] }, OWN],
      ['an earlier one of the same day', theirs(5500, '2026-02-20', T(5) + 40), { dayLog: [sameDay] }, OWN],
      ['a balance of a reading of that day, deleted since — or one typed for it, as at any entry', theirs(5550, '2026-02-20', T(4)), {}, OWN],
      ['a balance typed after the deletion', theirs(7000, '2026-03-10', T(4)), {}, [7000, '2026-03-10']],
      ['…typed before the deletion, and not pulled though the deletion was', theirs(7000, '2026-03-10', T(8)), {}, [7000, '2026-03-10']],
      ['a newer reading, and what the deletion had set', DELETION, { dayLog: [NEWER] }, [6400, '2026-03-05']],
      ['an older day\'s, said after the restore', theirs(5000, '2026-02-01', Date.now() + 60_000), {}, [5000, '2026-02-01']],
      ['the reading deleted again elsewhere, once it was back', DELETION, { notes: { back: Date.now() + 60_000 } }, [5000, '2026-02-01']],
      ['…and the older one with it: nothing left to go back to, and the word stands', DELETION, { notes: { back: Date.now() + 60_000, 'r-old': Date.now() + 60_000 } }, [5000, '2026-02-01']],
    ];
    for (const [what, word, journal, want] of cases) {
      bringBack(); expect(arrives(word, journal), `BROUGHT BACK ${what}`).toEqual(want);
      bringBack(); journalCame(journal); planCame(word); expect(journalCame(), `BROUGHT BACK ${what} — the journal first, then the word, and the pull it asks for`).toEqual(want);
    }
    // Each of the three balances by its own word.
    const both = { ...BACK, reading: { strikeBal: 5600, strikeLtv: 0.2, cbBal: 300 } } as DayEvent;
    bringBack({ cbLoanBalance: 350, cbLoanBalanceAsOf: '2026-02-01' }, both);
    arrives([...DELETION, ...theirs(290, '2026-03-10', T(4)).map((e) => ({ ...e, id: `cb-${e.id}`, field: String(e.field).replace('advisorActualBloc', 'cbLoan') }))]);
    expect([balance(), read('cbLoanBalance'), read('cbLoanBalanceAsOf')], 'BROUGHT BACK each by its own word').toEqual([OWN, 290, '2026-03-10']);
  });

  it('⭐ FOLLOWS THE JOURNAL, ITS READING GONE — a balance a restore took from a reading that another device had deleted, corrected or gone past, not heard of here: when the journal comes in it is the newest reading\'s, for whatever day; one that rests on no reading is left alone (v1.9)', () => {
    const N = reading('n', '2026-02-20', T(20), 5600, 1.5), TAKEN = [5600, '2026-02-20'];
    const restore = (figure: [number, string] = [5600, '2026-02-20'], days = [OLD, A, N]) => {
      useStore.setState({ dayLog: [OLD], deletedDayEvents: {}, planEvents: [], restoreFollows: null, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' } as never);
      st().applyPlanBackup(backup({ advisorActualBlocBalance: figure[0], advisorActualBlocBalanceAsOf: figure[1] }, days)); useStore.setState({ planDirty: false } as never);
      expect(balance(), 'ITS READING GONE premise: as the file has it').toEqual(figure);
    };
    const GONE: Journal = { notes: { n: T(1) } }, corrected = { ...N, ts: T(1), reading: { strikeBal: 5650, strikeLtv: 0.2 } } as DayEvent;
    const cases: [string, Journal, unknown[]][] = [
      ['deleted', GONE, [5000, '2026-02-01']],
      ['corrected', { dayLog: [corrected] }, [5650, '2026-02-20']],
      ['moved to an earlier day', { dayLog: [{ ...N, date: '2026-02-12', ts: T(1) } as DayEvent] }, [5600, '2026-02-12']],
      ['gone past', { dayLog: [NEWER] }, [6400, '2026-03-05']],
      ['untouched', {}, TAKEN],
      ['every one deleted: nothing left to go back to, as with the app\'s own delete', { notes: { n: T(1), 'r-old': T(1) } }, TAKEN],
      ['deleted, and the newest left has no Strike balance', { notes: { n: T(1) }, dayLog: [{ id: 'cb', date: '2026-02-10', ts: T(12), kind: 'balanceReading', reading: { cbBal: 300 } } as never] }, TAKEN],
    ];
    for (const [what, journal, want] of cases) { restore(); const own = latest('advisorActualBlocBalance').ts; expect(journalCame(journal), `ITS READING GONE ${what}`).toEqual(want);
      const moved = JSON.stringify(want) !== JSON.stringify(TAKEN); expect([latest('advisorActualBlocBalance').ts, latest('advisorActualBlocBalanceAsOf').ts, st().planDirty], `ITS READING GONE ${what}: just past its own word, one stamp, sent`).toEqual([own + Number(moved), own + Number(moved), moved]); }
    // What it said then is followed too: the corrected one deleted later on.
    restore(); journalCame({ dayLog: [corrected] }); expect(journalCame(GONE), 'ITS READING GONE …corrected, then deleted: a copy later than the note stays').toEqual([5650, '2026-02-20']);
    expect(journalCame({ notes: { n: Date.now() + 1000 } }), 'ITS READING GONE …corrected, then deleted').toEqual([5000, '2026-02-01']);
    // …and where the answer goes out at the restore's own stamp: over a balance of today's, said at that moment.
    const M = { ...N, id: 'm', date: todayLocalISO(), ts: T(0) - 5000 } as DayEvent, held = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    deletedHere({ dayLog: [OLD, A, M], advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' }); st().applyPlanBackup(holdsBack(), { bringBack: true });
    const at = st().restoreFollows!.at;
    expect([balance(), journalCame({ dayLog: [{ ...M, ts: T(0) - 4000, reading: { strikeBal: 5650, strikeLtv: 0.2 } } as DayEvent] })], 'ITS READING GONE premise: today\'s, then corrected').toEqual([[5600, todayLocalISO()], [5650, todayLocalISO()]]);
    expect(latest('advisorActualBlocBalance').ts, 'ITS READING GONE premise: the answer at the restore\'s own stamp').toBe(at); held.mockRestore();
    expect(journalCame({ notes: { m: Date.now() + 1000 } }), 'ITS READING GONE …today\'s, corrected, then deleted').toEqual([5600, '2026-02-20']);
    // Restored again, nothing changes: it follows as before.
    restore(); st().applyPlanBackup(backup({ advisorActualBlocBalance: 5600, advisorActualBlocBalanceAsOf: '2026-02-20' }, [OLD, A, N])); expect(journalCame(GONE), 'ITS READING GONE restored twice').toEqual([5000, '2026-02-01']);
    // …also where its reading is gone by then and none could take its place: the next reading with a Strike balance does.
    restore(); journalCame(cases[6][1]); st().applyPlanBackup(backup({ advisorActualBlocBalance: 5600, advisorActualBlocBalanceAsOf: '2026-02-20' }, [OLD, A, N]));
    expect([balance(), journalCame({ dayLog: [reading('late', '2026-02-15', T(1), 5300, 1.5)] })], 'ITS READING GONE restored again after it, and a reading logged since').toEqual([TAKEN, [5300, '2026-02-15']]);
    // …and so does one the restore left as it was, though another device said it: it rests on the same journal.
    useStore.setState({ dayLog: [OLD, N], deletedDayEvents: {}, planEvents: theirs(5600, '2026-02-20', T(20)), restoreFollows: null, advisorActualBlocBalance: 5600, advisorActualBlocBalanceAsOf: '2026-02-20' } as never);
    st().applyPlanBackup(backup()); expect([balance(), latest('advisorActualBlocBalance').device], 'ITS READING GONE premise: kept').toEqual([TAKEN, 'other']);
    expect(journalCame(GONE), 'ITS READING GONE one the restore kept').toEqual([5000, '2026-02-01']);
    // …and with none left to go back to it stays, as after the app's own delete: this device had said it over what the others had. (`again`'s seed 3687.)
    useStore.setState({ dayLog: [N], deletedDayEvents: {}, planEvents: [...theirs(5200, '2026-02-10', T(15)), ...theirs(5600, '2026-02-20', T(14)).map((e) => ({ ...e, device: getDeviceTag() }))], restoreFollows: null, advisorActualBlocBalance: 5600, advisorActualBlocBalanceAsOf: '2026-02-20' } as never);
    st().applyPlanBackup(backup({}, [])); expect([balance(), latest('advisorActualBlocBalance').ts], 'ITS READING GONE premise: this device\'s own, kept').toEqual([TAKEN, T(14)]);
    expect(journalCame(GONE), 'ITS READING GONE one of its own the restore kept, and none left').toEqual(TAKEN);
    // …and one the bring-back took from another reading than the one that came back (the restore had kept a balance typed here).
    deletedHere({ dayLog: [OLD, A, { ...N, date: '2026-02-25' } as DayEvent], advisorActualBlocBalance: 5900, advisorActualBlocBalanceAsOf: '2026-02-25' });
    st().applyPlanBackup(holdsBack(), { bringBack: true }); expect(balance(), 'ITS READING GONE premise: the bring-back set it').toEqual([5600, '2026-02-25']);
    expect(journalCame(GONE), 'ITS READING GONE one the bring-back took').toEqual([5600, '2026-02-20']);
    // …and whichever word of it stands: the relays may hold the backup's device's own, with the very same time.
    const stamped = (word: number) => { restore(); useStore.setState({ planEvents: st().planEvents.map((e) => (e.field.startsWith('advisorActualBlocBalance') ? { ...e, ts: word } : e)) } as never); };
    stamped(T(20)); planCame(theirs(5600, '2026-02-20', T(20))); expect(latest('advisorActualBlocBalance').device, 'ITS READING GONE premise: the other word stands, at the same time').toBe('other');
    expect(journalCame(GONE), 'ITS READING GONE the same word, said by the backup\'s device').toEqual([5000, '2026-02-01']);
    restore(); planCame(theirs(5600, '2026-02-20', Date.now() + 1000)); expect(journalCame(GONE), 'ITS READING GONE the same balance, entered again elsewhere since').toEqual(TAKEN);
    // It is this balance that follows, not whatever stands there: a word of anyone's since is left alone, and so is a balance no reading gave.
    restore([5700, '2026-02-22']); expect(journalCame(GONE), 'ITS READING GONE a balance typed, in the file').toEqual([5700, '2026-02-22']);
    restore(); st().setAdvisorActualBlocBalance(7777); expect(journalCame(GONE), 'ITS READING GONE one typed here since').toEqual([7777, todayLocalISO()]);
    restore(); arrives(theirs(7000, '2026-03-10', Date.now() + 1000)); expect(journalCame(GONE), 'ITS READING GONE one entered elsewhere').toEqual([7000, '2026-03-10']);
    restore(); arrives(theirs(5000, '2026-02-01', Date.now() + 1000)); expect(balance(), 'ITS READING GONE an older day\'s, said elsewhere: the plan\'s, as ever').toEqual([5000, '2026-02-01']);
  });

  it('⭐ NEVER STOPS A SYNC — a journal the rule can\'t read is left as it is: the plan and the journal are applied all the same (v1.9)', () => {
    deletedHere(); st().applyPlanBackup(holdsBack(), { bringBack: true });
    useStore.setState({ dayLog: [...st().dayLog, { id: 'bad', date: '2026-03-09', ts: T(1), kind: 'balanceReading', reading: null }] } as never);
    expect(() => deriveReadingAnchors(st().dayLog, st()), 'NEVER STOPS premise').toThrow();
    expect(() => { planCame(theirs(5000, '2026-02-01', T(5) + 40)); journalRead(Date.now()); st().setLastRecordsSyncAt(7); }, 'NEVER STOPS').not.toThrow();
    expect([balance(), st().lastRecordsSyncAt], 'NEVER STOPS').toEqual([[5000, '2026-02-01'], 7]);
  });

  it('⭐ GONE PAST — what another device had said before the restore, for an earlier day than the journal\'s newest reading or of a reading that is not the newest, gives way to the newest, with nothing brought back too; one typed for that reading\'s own day, one for a later day and one said since the restore do not (v1.9)', () => {
    const N = reading('n', '2026-02-20', T(20), 5600, 1.5), am = reading('am', '2026-02-20', T(21), 5500, 1.5), NEWEST = [5600, '2026-02-20'];
    const cases: [string, [number, string], number, unknown[]][] = [
      ['a balance typed for an earlier day', [5200, '2026-02-10'], T(5), NEWEST],
      ['one of an earlier reading of that day', [5500, '2026-02-20'], T(5), NEWEST],
      ['one typed for that day', [5550, '2026-02-20'], T(5), [5550, '2026-02-20']],
      ['…before its reading was last written', [5550, '2026-02-20'], T(20.5), NEWEST],
      ['one for a later day', [7000, '2026-03-10'], T(5), [7000, '2026-03-10']],
      ['one for an earlier day, said since', [5200, '2026-02-10'], Date.now() + 60_000, [5200, '2026-02-10']],
    ];
    for (const [what, said, ts, want] of cases) {
      useStore.setState({ dayLog: [OLD, am], deletedDayEvents: {}, planEvents: [], restoreFollows: null, advisorActualBlocBalance: 5500, advisorActualBlocBalanceAsOf: '2026-02-20' } as never);
      expect([st().applyPlanBackup(backup({ advisorActualBlocBalance: 5600, advisorActualBlocBalanceAsOf: '2026-02-20' }, [OLD, A, N])).revived, balance()], 'GONE PAST premise').toEqual([0, NEWEST]);
      expect(arrives(theirs(...said, ts)), `GONE PAST ${what}`).toEqual(want);
    }
  });

  it('⭐ THE LATER DAY STANDS — R4 again, once the others\' words are in: the balance a restore left stands over one for an earlier day, and over one of its own day said before it, whoever\'s a sync would let stand; not where its reading is gone, nor where the Undo has put another back (v1.10; Claude Code\'s lead 1)', () => {
    const N = reading('n', '2026-02-20', T(20), 5600, 1.5), TYPED: [number, string] = [6100, '2026-02-25'], TAKEN: [number, string] = [5600, '2026-02-20'];
    // The backup's phone last heard from the others 12 days ago, and said its balance an hour later: it goes out with the first of the two.
    const restore = (pair: [number, string], days: DayEvent[] = [OLD, A, N]) => {
      useStore.setState({ dayLog: [OLD], deletedDayEvents: {}, planEvents: [], restoreFollows: null, advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
      const file = backup({ advisorActualBlocBalance: pair[0], advisorActualBlocBalanceAsOf: pair[1] }, days);
      st().applyPlanBackup({ ...file, exportedAt: new Date(T(10)).toISOString(), plan: { ...file.plan, figureTimes: { said: { advisorActualBlocBalance: T(12) + 3_600_000 }, heard: T(12) } } });
      expect([balance(), latest('advisorActualBlocBalance').ts], 'THE LATER DAY premise: as the file has it, said at that contact').toEqual([pair, T(12)]);
    };
    const cases: [string, [number, string], unknown, Journal, unknown[]][] = [
      ['a typed one, over one for an earlier day entered later elsewhere', TYPED, theirs(5200, '2026-02-10', T(5)), {}, TYPED],
      ['…that another reading gave', TYPED, theirs(5700, '2026-02-22', T(5)), { dayLog: [reading('m', '2026-02-22', T(5), 5700, 1.5)] }, TYPED],
      ['one for a later day wins', TYPED, theirs(7000, '2026-03-10', T(5)), {}, [7000, '2026-03-10']],
      ['of its own day, said elsewhere before it', TYPED, theirs(6050, '2026-02-25', T(12) + 60_000), {}, TYPED],
      ['…and after it', TYPED, theirs(6050, '2026-02-25', T(5)), {}, [6050, '2026-02-25']],
      ['its reading is gone: the other\'s, for a later day than the newest left', TAKEN, theirs(5200, '2026-02-10', T(5)), { notes: { n: T(5) - 1000 } }, [5200, '2026-02-10']],
      ['…but not that very balance, though the other said it last: the newest left\'s', TAKEN, theirs(5600, '2026-02-20', T(12) + 3_600_000), { notes: { n: T(5) } }, [5000, '2026-02-01']],
      ['one said since the restore', TYPED, theirs(5200, '2026-02-10', Date.now() + 60_000), {}, [5200, '2026-02-10']],
    ];
    for (const [what, pair, word, journal, want] of cases) { restore(pair); expect(arrives(word, journal), `THE LATER DAY ${what}`).toEqual(want); }
    // Its reading is there, though a later one of that day, without a Coinbase balance, is the journal's newest.
    const cb = (value: number, day: string, ts: number) => theirs(value, day, ts).map((e) => ({ ...e, id: `cb-${e.id}`, field: String(e.field).replace('advisorActualBloc', 'cbLoan') }));
    restore(TAKEN, [OLD, A, { ...N, reading: { strikeBal: 5600, strikeLtv: 0.2, cbBal: 300 } } as DayEvent, reading('pm', '2026-02-20', T(19), 5600, 1.5)]);
    useStore.setState({ restoreFollows: null, cbLoanBalance: 0, cbLoanBalanceAsOf: null, planEvents: [] } as never);
    const file = backup({ cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-02-20' }, st().dayLog); st().applyPlanBackup({ ...file, plan: { ...file.plan, figureTimes: { said: { cbLoanBalance: T(11) }, heard: T(12) } } });
    arrives([...cb(280, '2026-02-08', T(8)), ...cb(290, '2026-02-10', T(5))]); expect([read('cbLoanBalance'), read('cbLoanBalanceAsOf')], 'THE LATER DAY its reading is not the newest, which has none').toEqual([300, '2026-02-20']);
    arrives([]); expect([read('cbLoanBalance'), read('cbLoanBalanceAsOf')], 'THE LATER DAY …nor at the next sync: its reading is there, so nothing is asked again').toEqual([300, '2026-02-20']);
    // The Undo has put an older balance back: the restore's is not brought back over what comes in.
    restore(TYPED); expect(st().undoRestore().putBack, 'THE LATER DAY premise: undone').toBeGreaterThan(0); expect(balance()).toEqual([900, '2026-01-20']);
    expect(arrives(theirs(5200, '2026-02-10', T(5))), 'THE LATER DAY undone: the journal\'s newest, not the restore\'s').toEqual(TAKEN);
    // …nor on a device that never had a balance, and took the backup\'s though its reading is deleted here: what its deletion had set stands over it.
    for (const figureTimes of [undefined, { said: { advisorActualBlocBalance: T(12) }, heard: T(12) }]) {
      useStore.setState({ dayLog: [], deletedDayEvents: { n: T(4) }, planEvents: [], restoreFollows: null, advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null } as never);
      const old = backup({ advisorActualBlocBalance: 5600, advisorActualBlocBalanceAsOf: '2026-02-20' }, [N]);
      st().applyPlanBackup({ ...old, plan: { ...old.plan, ...(figureTimes ? { figureTimes } : {}) } }); expect([balance(), st().dayLog], 'THE LATER DAY premise: the backup\'s, and its reading is not here').toEqual([TAKEN, []]);
      expect(arrives(theirs(5000, '2026-02-01', T(4) + 40), { dayLog: [OLD] }), 'THE LATER DAY its reading deleted here before the restore').toEqual([5000, '2026-02-01']);
    }
    // Said again just past the other's word, one stamp, and sent; and what is said then stands in its turn.
    restore(TYPED); arrives(theirs(5200, '2026-02-10', T(5))); expect([latest('advisorActualBlocBalance').ts, latest('advisorActualBlocBalanceAsOf').ts, st().planDirty], 'THE LATER DAY said just past it').toEqual([T(5) + 1, T(5) + 1, true]);
    const log = st().planEvents; arrives([]); expect(st().planEvents, 'THE LATER DAY once').toEqual(log);
    expect(arrives(theirs(5300, '2026-02-12', T(5) + 2)), 'THE LATER DAY another, said before it').toEqual(TYPED);
    // An answer that is another reading's stands no longer than that reading does: deleted there in its turn, the balance is
    // the newest left's — not one the other had said before, of a reading long gone. (IN STEP's seeds 400,026 and 404,707.)
    restore(TAKEN);
    expect(arrives([...theirs(5800, '2026-02-24', T(6)), ...theirs(5200, '2026-02-10', T(5))], { dayLog: [reading('top', '2026-02-26', T(4) - 1000, 5900, 1.5)], notes: { n: T(5) - 1000 } }), 'THE LATER DAY premise: the journal\'s newest').toEqual([5900, '2026-02-26']);
    expect(arrives([], { notes: { top: T(4) } }), 'THE LATER DAY and that one deleted too').toEqual([5000, '2026-02-01']);
    // "Before the restore" is before the stamp this device's next word would have had then: one at that very stamp is said since.
    restore(TYPED); expect(arrives(theirs(5200, '2026-02-10', st().restoreFollows!.at - 1)), 'THE LATER DAY the last moment before').toEqual(TYPED);
    restore(TYPED); expect(arrives(theirs(5200, '2026-02-10', st().restoreFollows!.at)), 'THE LATER DAY at the very stamp').toEqual([5200, '2026-02-10']);
    // The word that stands is the fold's, in whatever order the log lies.
    restore(TYPED); planCame(theirs(5200, '2026-02-10', T(5))); st().setPlanEvents([...st().planEvents].reverse()); expect(journalCame(), 'THE LATER DAY a log out of order').toEqual(TYPED);
  });

  it('⭐ KEPT THROUGH A BRING-BACK — it writes the record anew: when the backup\'s phone had said its balance, that it stands, and what that phone had heard of, are as the restore left them; and of two restores, the later contact (v1.10)', () => {
    const N = reading('n', '2026-02-20', T(20), 5600, 1.5), TYPED = [6100, '2026-02-25'], gone = draw('gone', '2026-02-12', T(20), 100);
    const restore = (heard = T(12)) => {
      const file = backup({ advisorActualBlocBalance: 6100, advisorActualBlocBalanceAsOf: '2026-02-25' }, [OLD, A, N, gone]);
      return st().applyPlanBackup({ ...file, exportedAt: new Date(T(10)).toISOString(), plan: { ...file.plan, figureTimes: { said: { advisorActualBlocBalance: T(12) + 3_600_000 }, heard } } }, { bringBack: true });
    };
    const start = () => { useStore.setState({ dayLog: [OLD], deletedDayEvents: { gone: T(4) }, planEvents: [], restoreFollows: null, advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never); expect([restore().revived, balance()], 'KEPT THROUGH premise: an entry came back, and the balance is the backup\'s').toEqual([1, TYPED]); };
    start(); expect(arrives(theirs(5200, '2026-02-10', T(5))), 'KEPT THROUGH it stands over an earlier day\'s').toEqual(TYPED);
    start(); expect(arrives(theirs(6050, '2026-02-25', T(12) + 60_000)), 'KEPT THROUGH and over one of its day said before it').toEqual(TYPED);
    start(); expect(st().restoreFollows?.heard, 'KEPT THROUGH the contact').toBe(T(12));
    restore(T(30)); expect(st().restoreFollows?.heard, 'KEPT THROUGH another backup, of an earlier one').toBe(T(12));
    restore(T(11)); expect(st().restoreFollows?.heard, 'KEPT THROUGH …and of a later one').toBe(T(11));
  });

  it('⭐ TYPED, AND ITS DAY\'S READING WRITTEN AGAIN — a balance typed on the lost phone after that day\'s reading stands; once the reading is written again elsewhere it is the reading\'s, as on one device — whoever\'s word it is (v1.10)', () => {
    const N = reading('n', '2026-02-20', T(20), 5600, 1.5), TYPED = [5650, '2026-02-20'];
    const restore = () => {
      useStore.setState({ dayLog: [OLD], deletedDayEvents: {}, planEvents: [], restoreFollows: null, advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
      const file = backup({ advisorActualBlocBalance: 5650, advisorActualBlocBalanceAsOf: '2026-02-20' }, [OLD, A, N]);
      st().applyPlanBackup({ ...file, exportedAt: new Date(T(10)).toISOString(), plan: { ...file.plan, figureTimes: { said: { advisorActualBlocBalance: T(11) }, heard: T(12) } } });
    };
    restore(); expect(arrives([]), 'WRITTEN AGAIN not').toEqual(TYPED);
    restore(); expect(arrives([], { dayLog: [{ ...N, ts: T(5), reading: { strikeBal: 5600, strikeLtv: 0.3 } } as DayEvent] }), 'WRITTEN AGAIN').toEqual([5600, '2026-02-20']);
    restore(); expect(arrives([], { dayLog: [{ ...N, ts: T(11) - 1000, reading: { strikeBal: 5600, strikeLtv: 0.3 } } as DayEvent] }), 'WRITTEN AGAIN before it was typed').toEqual(TYPED);
    restore(); expect(arrives(theirs(5650, '2026-02-20', T(4)), { dayLog: [{ ...N, ts: T(5), reading: { strikeBal: 5600, strikeLtv: 0.3 } } as DayEvent] }), 'WRITTEN AGAIN and then the same balance typed again elsewhere').toEqual(TYPED);
  });

  it('⭐ NEVER ANSWERED IN TURN — another phone\'s answer, stamped just past this one\'s and for the same day, is left alone: two whose journals cannot meet would answer each other for good (v1.10; Claude Code\'s lead 2)', () => {
    const answered = () => { deletedHere(); st().applyPlanBackup(holdsBack(), { bringBack: true }); expect(arrives(theirs(5000, '2026-02-01', T(5) + 40)), 'ANSWERED premise').toEqual([5600, '2026-02-20']); return latest('advisorActualBlocBalance').ts; };
    let at = answered(); expect([arrives(theirs(5500, '2026-02-20', at + 1)), latest('advisorActualBlocBalance').ts], 'ANSWERED the other phone\'s').toEqual([[5500, '2026-02-20'], at + 1]);
    at = answered(); expect(arrives(theirs(5500, '2026-02-20', at + 1500)), 'ANSWERED one said by hand, later than that').toEqual([5600, '2026-02-20']);
    at = answered(); expect(arrives(theirs(5500, '2026-02-10', at + 1)), 'ANSWERED one for an earlier day').toEqual([5600, '2026-02-20']);
    // One said BEFORE this one's is no answer to it: it goes by the journal, whose reading for that day was written since.
    useStore.setState({ dayLog: [OLD], deletedDayEvents: {}, planEvents: [], restoreFollows: null, advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null } as never);
    const file = backup({ advisorActualBlocBalance: 6100, advisorActualBlocBalanceAsOf: '2026-02-25' }, [OLD]);   // (it may be a deleted reading's, left showing: it does not stand over another's)
    st().applyPlanBackup({ ...file, plan: { ...file.plan, records: { ...file.plan.records, deletedDayEvents: { z: T(11) } }, figureTimes: { said: { advisorActualBlocBalance: T(12) + 3_600_000 }, heard: T(12) } } });
    expect([balance(), st().restoreFollows!.left.advisorActualBlocBalance!.stands], 'ANSWERED premise: the backup\'s, on a device that had none').toEqual([[6100, '2026-02-25'], false]);
    expect(arrives(theirs(5650, '2026-02-25', T(12) + 60_000), { dayLog: [reading('m', '2026-02-25', T(5), 5600, 1.5)] }), 'ANSWERED one said before').toEqual([5600, '2026-02-25']);
  });

  it('⭐ UNDER ANOTHER KEY — what a restore left is that plan\'s: under another key no balance follows, nor is another\'s word answered; one made before this device had a key stands (v1.9)', () => {
    const restored = (key: string | null, then: string) => {
      deletedHere({ nostrPubkey: key }); st().applyPlanBackup(holdsBack(), { bringBack: true }); useStore.setState({ nostrPubkey: then } as never);
      journalKnown('pk-one').check = null; const answered = arrives(theirs(5000, '2026-02-01', T(5) + 40));
      deletedHere({ nostrPubkey: key }); st().applyPlanBackup(holdsBack(), { bringBack: true }); useStore.setState({ nostrPubkey: then } as never);
      return [answered, journalCame({ notes: { back: Date.now() + 1000 } })];
    };
    expect(restored('pk-one', 'pk-two'), 'UNDER ANOTHER KEY').toEqual([[5000, '2026-02-01'], [5600, '2026-02-20']]);
    expect(restored(null, 'pk-one'), 'UNDER ANOTHER KEY made before there was one').toEqual([[5600, '2026-02-20'], [5000, '2026-02-01']]);
    // …nor does a later restore under it follow on what the first one left: a balance whose reading is gone by then.
    const again = (then: string) => {
      deletedHere({ nostrPubkey: 'pk-one' }); st().applyPlanBackup(holdsBack(), { bringBack: true }); useStore.setState({ nostrPubkey: then, dayLog: [], deletedDayEvents: { back: Date.now() } } as never);
      st().applyPlanBackup(backup({}, [A])); expect(balance(), 'UNDER ANOTHER KEY premise: the balance is as the first restore left it').toEqual([5600, '2026-02-20']);
      return [st().restoreFollows!.pubkey, st().restoreFollows!.left.advisorActualBlocBalance!.rested];
    };
    expect([again('pk-one'), again('pk-two')], 'UNDER ANOTHER KEY restored again').toEqual([['pk-one', true], ['pk-two', false]]);
  });

  it('⭐ STILL BACK — what is back stays back after a later restore, and after an Undo: so what its deletion had set is answered all the same (v1.9)', () => {
    const after = (what: string, act: () => void) => {
      deletedHere({ income: 1 }); expect(st().applyPlanBackup(holdsBack(), { bringBack: true }).revived, 'STILL BACK premise').toBe(1);
      act(); expect(arrives(theirs(5000, '2026-02-01', T(5) + 40)), `STILL BACK: ${what}`).toEqual([5600, '2026-02-20']);
    };
    after('the same file again', () => { st().applyPlanBackup(holdsBack()); });
    after('…with the switch on, and nothing left to bring back', () => { st().applyPlanBackup(holdsBack(), { bringBack: true }); });
    after('another file', () => { st().applyPlanBackup(backup({ income: 7000 })); });
    after('undone', () => { expect(st().undoRestore().putBack, 'STILL BACK premise: the income goes back').toBe(1); });
    after('another file, undone', () => { st().applyPlanBackup(backup({ income: 7000 })); st().undoRestore(); });
  });

  it('⭐ NOT THE UNDO\'S — a balance the Undo puts back is older than a reading the restore added: it stays until the next entry, as the card says, and no sync moves it; another device\'s word for an earlier day is answered (v1.9)', () => {
    const mine = [['advisorActualBlocBalance', 900], ['advisorActualBlocBalanceAsOf', '2026-01-20']].map(([field, v]) => ({ id: `${field}-mine`, ts: T(40), device: 'me', kind: 'set', field, value: v }));
    useStore.setState({ dayLog: [OLD], deletedDayEvents: { a: T(5) }, planEvents: mine, advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
    const counts = st().applyPlanBackup(backup({ advisorActualBlocBalance: 5600, advisorActualBlocBalanceAsOf: '2026-02-20' }, [OLD, A, BACK]), { bringBack: true });
    expect([counts.revived, ...balance()], 'NOT THE UNDO\'S premise: something was brought back, and the restore wrote the balance').toEqual([1, 5600, '2026-02-20']);
    expect([st().undoRestore().follows, ...balance()], 'NOT THE UNDO\'S premise: put back, and the card says a reading will set it again').toEqual([1, 900, '2026-01-20']);
    expect(arrives([]), 'NOT THE UNDO\'S after a sync').toEqual([900, '2026-01-20']);
    expect(arrives(theirs(5000, '2026-02-01', T(5) + 40)), 'NOT THE UNDO\'S another device\'s').toEqual([5600, '2026-02-20']);
    // …and a balance typed on the backup's device, undone here, is not said again over another device's for an earlier day (v1.10).
    const start = () => {
      useStore.setState({ dayLog: [OLD], deletedDayEvents: {}, planEvents: mine, restoreFollows: null, advisorActualBlocBalance: 900, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
      const file = backup({ advisorActualBlocBalance: 6500, advisorActualBlocBalanceAsOf: '2026-02-20' }, [OLD]); file.plan.figureTimes = { said: { advisorActualBlocBalance: T(4) }, heard: T(6) };
      st().applyPlanBackup(file); expect(balance(), 'NOT THE UNDO\'S premise: typed there').toEqual([6500, '2026-02-20']);
    };
    start(); expect(arrives(theirs(5000, '2026-02-01', T(5) + 40)), 'NOT THE UNDO\'S the restore\'s, said again').toEqual([6500, '2026-02-20']);
    start(); st().undoRestore(); expect(balance(), 'NOT THE UNDO\'S premise: undone').toEqual([900, '2026-01-20']);
    expect(arrives(theirs(5000, '2026-02-01', T(5) + 40)), 'NOT THE UNDO\'S and undone: not again').toEqual([5000, '2026-02-01']);
  });

  it('⭐ A COPY WRITTEN AFTER THE NOTE — a reading deleted, then put back on another device: the backup brings it back without the switch, with the time its device said its balance again — past what the deletion had set (v1.9)', () => {
    const later = { ...BACK, ts: T(4) } as DayEvent;   // the undo of the delete, on the device that made the file
    const restore = (figureTimes?: PlanBackup['plan']['figureTimes']) => {
      deletedHere();
      const file = backup({ advisorActualBlocBalance: 5600, advisorActualBlocBalanceAsOf: '2026-02-20' }, [OLD, A, later]);
      st().applyPlanBackup({ ...file, exportedAt: new Date(T(3)).toISOString(), plan: { ...file.plan, ...(figureTimes ? { figureTimes } : {}) } });
      expect([ids(), balance()], 'WRITTEN AFTER premise: back, with its balance').toEqual([['a', 'back', 'r-old'], [5600, '2026-02-20']]);
    };
    restore({ said: { advisorActualBlocBalance: T(4) + 40 }, heard: T(4) });
    expect(arrives(theirs(5000, '2026-02-01', T(5) + 40)), 'WRITTEN AFTER over what the deletion set').toEqual([5600, '2026-02-20']);
    expect(arrives(theirs(7000, '2026-03-10', T(4) + 60_000)), 'WRITTEN AFTER a balance entered since wins').toEqual([7000, '2026-03-10']);
    restore();   // a backup made before it carried the times goes by the day alone — and the reading is the journal's newest all the same
    expect(arrives(theirs(5000, '2026-02-01', T(5) + 40)), 'WRITTEN AFTER an old backup').toEqual([5600, '2026-02-20']);
  });

  // The word is this device's own latest, said after the deletion: a reading for an earlier day, logged since.
  const ownWord = (ts: number) => theirs(5000, '2026-02-01', ts).map((e) => ({ ...e, id: `${e.field}-own` }));
  const fullLog = Array.from({ length: 400 }, (_, i) => ({ id: `income-${i}`, ts: T(60) + i * 60_000, device: 'me', kind: 'set' as const, field: 'income', value: 1000 + i }));
  for (const [when, ts, rest] of [['over 90 days old', T(120), []], ['in a log past its budget', T(61), fullLog]] as const) {
    it(`⭐ ITS OWN WORD, KEPT — this device's last word on a balance is ${when}: the bring-back's own steps drop it, and the balance is said past it all the same — another device that still holds that word does not win (v1.8; Claude Code's lead 1)`, () => {
      deletedHere({ planEvents: [...ownWord(ts), ...rest], deletedDayEvents: { back: ts - 60_000 } });
      if (rest.length) expect(JSON.stringify(rest).length, 'ITS OWN WORD premise: past the budget').toBeGreaterThan(32_768);
      st().applyPlanBackup(holdsBack({ ...BACK, ts: T(150) } as DayEvent), { bringBack: true });
      expect(read('advisorActualBlocBalance'), 'ITS OWN WORD premise').toBe(5600);
      expect(st().planEvents.some((e) => e.id === 'advisorActualBlocBalance-own'), 'ITS OWN WORD premise: the outdated word is gone from this log').toBe(false);
      expect(afterSync(ownWord(ts)), 'ITS OWN WORD: another device still holds it').toEqual([5600, '2026-02-20']);
    });
  }

  it('⭐ THE PAIR GOES BACK WHOLE — the Undo of a restore that changed only the date writes the figure beside it: another device\'s restore at the same stamp cannot leave its figure under this one\'s date (v1.8)', () => {
    for (let i = 0; i < 40; i++) {   // the tie at the restore's stamp is broken by a random mark
      const shared = theirs(5000, '2026-01-20', T(3));
      const at = (balance: number, day: string) => {
        useStore.setState({ dayLog: [LATER], planEvents: shared, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-01-20' } as never);
        st().applyPlanBackup(backup({ advisorActualBlocBalance: balance, advisorActualBlocBalanceAsOf: day }, []));
      };
      at(5200, '2026-02-03'); const other = st().planEvents;
      at(5000, '2026-02-01'); st().undoRestore();   // the figure is the same: only its date changed
      expect([read('advisorActualBlocBalance'), read('advisorActualBlocBalanceAsOf')], 'PAIR WHOLE premise').toEqual([5000, '2026-01-20']);
      expect(afterSync(other), 'PAIR WHOLE').toEqual([5000, '2026-01-20']);
    }
  });

  it('⭐ TWO DEVICES — replayed: a device restores before it has pulled what another entered since. When both have synced, no older dated figure the restore wrote stands over a newer one, what the backup\'s device or this one had put behind it stays there, what was said after that device last spoke of it wins, and a reading brought back keeps its balance (v1.7, v1.9)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const START = { ...st() };
    const FOUR = [...PAIRS, ['coldStorageBtc', 'coldStorageBtcAsOf']] as const;
    const reached = { worlds: 0, pairs: 0, newerWon: 0, restoreWon: 0, late: 0, undone: 0, undoLimit: 0, broughtBack: 0, cold: 0, behind: 0, longAgo: 0, keptPast: 0, answered: 0, followed: 0, blank: 0, putBehind: 0, pastItsDay: 0, unheard: 0, saidLater: 0, oldFiles: 0, laterDay: 0, theirsAgain: 0 };
    type S = ReturnType<typeof st>;
    const pairOf = (s: unknown, [figure, asOf]: readonly [string, string]) => [(s as Record<string, unknown>)[figure] ?? null, (s as Record<string, unknown>)[asOf] ?? null];
    const lastWord = (s: S, [figure, asOf]: readonly [string, string]) => s.planEvents.reduce((m, e) => ((e.field === figure || e.field === asOf) && e.ts > m ? e.ts : m), 0);
    // When the backup's device last said each figure: read off its log here, not off the file.
    type Words = Record<string, number>;
    const wordsOf = (s: S): Words => Object.fromEntries(FOUR.map((pair) => [pair[0], lastWord(s, pair)]));
    const newer = (a: unknown, b: unknown) => a != null && (b == null || (a as string | number) > (b as string | number));
    for (let seed = 1; seed <= 1500; seed++) {
      const r = mulberry(seed * 6151 + 29); Math.random = mulberry(seed * 7_368_787 + 3);
      let clock = EPOCH + Math.floor(r() * 3) * DAY, n = 0;
      const tick = (ms: number) => { clock += ms; vi.setSystemTime(clock); };
      tick(0);
      useStore.setState({ ...START, advisorStartDate: toLocalISO(new Date(EPOCH - 25 * DAY)), planEvents: [], restoreUndo: null, restoreFollows: null, monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {},
        advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null, coldStorageBtc: 0, coldStorageBtcAsOf: null } as never, true);
      const del = (id: string) => st().deleteDayEvent(id);
      const act = (tag: string) => {
        tick((1 + Math.floor(r() * 50)) * MIN);
        const roll = r(), all = st().dayLog.filter((e) => e.kind === 'balanceReading');
        const day = toLocalISO(new Date(clock - (r() < 0.7 ? 0 : Math.floor(r() * 4)) * DAY));
        if (roll < 0.25) st().addDayEvent({ id: `${tag}${n++}`, date: day, ts: Date.now(), kind: 'balanceReading', reading: { strikeBal: 1000 * (1 + Math.floor(r() * 9)), strikeLtv: 0.2, ...(r() < 0.6 ? { cbBal: 100 * (1 + Math.floor(r() * 9)), cbLiqPrice: 30000 + 1000 * Math.floor(r() * 9) } : {}) } } as DayEvent);
        else if (roll < 0.40) st().setAdvisorActualBlocBalance(1050 + 100 * Math.floor(r() * 80));
        else if (roll < 0.50) st().setCbLoanBalance(55 + 10 * Math.floor(r() * 80));
        else if (roll < 0.56) st().setCbLiquidationPrice(30500 + 100 * Math.floor(r() * 80));
        else if (roll < 0.66) st().setColdStorageBtc(1 + Math.floor(r() * 90) / 100);
        else if (roll < 0.76 && all.length) del(all[Math.floor(r() * all.length)].id);
        else tick((1 + Math.floor(r() * 3)) * DAY);
      };
      const as = (device: string) => localStorage.setItem('bloc-device-tag', device);   // whose words they are
      const run = (tag: string, k: number) => { as(tag); for (let i = k; i > 0; i--) act(tag); };
      const put = (s: S, at: number) => { useStore.setState(s as never, true); clock = at; tick(0); };
      let words: Words = {};
      const synced = () => { useStore.setState({ planDirty: false, lastPlanEventsSyncAt: Math.floor(clock / 1000) } as never); tick(2000); };   // all of the log is out, by the publish's own stamp
      const exported = () => { words = wordsOf(st()); const v = validatePlanBackup(JSON.parse(JSON.stringify(buildPlanBackup(st())))); if (!v.ok) throw new Error('premise: the export validates'); return v.backup; };
      run('p', 1 + Math.floor(r() * 5));
      if (seed % 4 < 2) {   // a reading of a later day than the rest: the one a phone deletes before it is lost (below)
        tick(DAY); st().addDayEvent({ id: `w${n++}`, date: toLocalISO(new Date(clock)), ts: Date.now(), kind: 'balanceReading', reading: { strikeBal: 64000 + n, strikeLtv: 0.2, ...(r() < 0.6 ? { cbBal: 640 + n, cbLiqPrice: 64000 + n } : {}) } } as DayEvent);
      }
      // Sometimes the backup is from before the parting, and its newest reading was deleted then: each device holds the
      // deletion and what it set — and long after, only the one that has not written over it still does (lead 1).
      synced();
      const longAgo = r() < 0.15, early = longAgo ? exported() : null, earlyWords = words;
      if (early) { const top = latestReading(early.plan.records.dayLog as DayEvent[]); tick(DAY + MIN); if (top) del(top.id);
        // …and logs one for an earlier day after it: a word on the balance later than the deletion's.
        if (top && r() < 0.6) { tick(10 * MIN); st().addDayEvent({ id: `e${n++}`, date: toLocalISO(new Date(new Date(`${top.date}T12:00:00`).getTime() - DAY)), ts: Date.now(), kind: 'balanceReading', reading: { strikeBal: 777, strikeLtv: 0.2, cbBal: 77, cbLiqPrice: 27700 } } as DayEvent); }
      }
      synced();
      const FORK = { ...st() } as S, forkAt = clock;
      // Who made the backup: the other device part-way, this one at the parting, or a third that went its own way.
      const maker = Math.floor(r() * 3);
      let file = exported(), end = clock, knew = forkAt;   // the other device's words up to here, the backup's device knew
      if (maker === 2) {
        run('t', 1 + Math.floor(r() * 3));
        // …and is lost: what it did last never reached the relays. Often it had just deleted its newest reading.
        const wrong = latestReading(st().dayLog); if (wrong && seed % 4 < 2) { tick(MIN); del(wrong.id); }
        file = exported(); end = clock; put(FORK, forkAt);
      }
      run('h', Math.floor(r() * 3)); if (maker === 0) { synced(); file = exported(); knew = clock; }
      const top = latestReading(file.plan.records.dayLog as DayEvent[]);   // …and often deletes the backup's newest reading since: the ground of the switch
      if (top && r() < 0.6 && st().dayLog.some((e) => e.id === top.id)) { tick(MIN); del(top.id); }
      run('h', longAgo ? 0 : 1 + Math.floor(r() * 4));
      if (early) { file = early; words = earlyWords; knew = 0; reached.longAgo++; }
      const old = seed % 2 === 0;   // half the backups are from before v1.9: no times of the balances in them
      if (old) { delete file.plan.figureTimes; reached.oldFiles++; }
      const HOME = { ...st() } as S; end = Math.max(end, clock);
      put(FORK, forkAt); as('d');
      const late = r() < 0.3;   // a new device, signed in: the other's journal came, its plan did not
      if (late) { useStore.setState({ planLoaded: false, nostrAuthEnabled: true, planEvents: [], dayLog: HOME.dayLog, deletedDayEvents: HOME.deletedDayEvents, ...Object.fromEntries(FOUR.flatMap(([f, a]) => [[f, f === 'cbLoanBalance' ? SEED_CB : 0], [a, null]])) } as never); reached.late++;
        if (!longAgo && seed % 3 === 0) { useStore.setState({ dayLog: [], deletedDayEvents: {} } as never); reached.blank++; }   // …or nothing had come yet
      } else run('d', Math.floor(r() * 3));
      // …or a device in use: the other's journal came (its deletions too), its plan's last words did not.
      if (!late && !longAgo && r() < 0.35) {
        const both = mergeRecords({ entries: [], deletions: {}, dayLog: st().dayLog, dayLogDeletions: st().deletedDayEvents }, { entries: [], deletions: {}, dayLog: HOME.dayLog, dayLogDeletions: HOME.deletedDayEvents }, { preferLocalOnTie: true });
        useStore.setState({ dayLog: both.dayLog, deletedDayEvents: both.dayLogDeletions } as never); reached.behind++;
      }
      clock = Math.max(clock, end) + (longAgo ? 100 * DAY : 0); tick((5 + Math.floor(r() * 600)) * MIN + (r() < 0.5 ? Math.floor(r() * 5) * DAY : 0));
      const MINE = { ...st() } as S, bringBack = longAgo || r() < 0.4;
      const counts = st().applyPlanBackup(file, { bringBack });
      if (counts.revivedMoved > 0) reached.broughtBack++;
      const RESTORED = { ...st() } as S;
      const undone = !!st().restoreUndo && r() < 0.35;
      if (undone) { tick(MIN); st().undoRestore(); reached.undone++; }
      const NOWS = { ...st() } as S;
      arrives(HOME.planEvents, { dayLog: HOME.dayLog, notes: HOME.deletedDayEvents });   // the sync, in its order; then the other's
      const MET = { ...st() } as S, atHome = foldPlanEvents(unionPlanEvents(HOME.planEvents, MET.planEvents));
      for (const pair of FOUR) {
        const tag = `TWO DEVICES seed ${seed}: ${pair[0]}`, result = pairOf(MET, pair);
        if (pair[0] in atHome) expect(pairOf(atHome, pair), `${tag}: the devices agree`).toEqual(result);
        const mine = pairOf(NOWS, pair), theirs = pairOf(HOME, pair), theirWord = lastWord(HOME, pair);
        const field = ({ advisorActualBlocBalance: 'strikeBal', cbLoanBalance: 'cbBal', cbLiquidationPrice: 'cbLiqPrice' } as Record<string, 'strikeBal' | 'cbBal' | 'cbLiqPrice'>)[pair[0]];
        if (lastWord(MET, pair) > Math.max(lastWord(NOWS, pair), theirWord)) {   // the journal's word, said as the other's came in: the newest reading's
          const newest = latestReading(MET.dayLog), stood = pairOf(foldPlanEvents(unionPlanEvents(NOWS.planEvents, HOME.planEvents)), pair);   // the balance that stood before it
          const again = pairOf(RESTORED, pair);   // …or R4's, asked again: the balance the restore left, over one for an earlier day, or of its own day said before it (v1.10)
          if (JSON.stringify(result) === JSON.stringify(again) && !(newest && newest.date === result[1] && newest.reading[field] === result[0])) {
            expect([JSON.stringify(mine) !== JSON.stringify(again), newer(again[1], stood[1]) || (again[1] === stood[1] && words[pair[0]] > theirWord)], `${tag}: the restore's again, over ${JSON.stringify(stood)}`).toEqual([false, true]);
            reached.laterDay++; continue;
          }
          // …or the other device's own, said again: the reading the restore's balance rested on is gone, and the journal has none to go back to (v1.10).
          const gives = (days: readonly DayEvent[], [value, date]: unknown[]) => days.some((e) => e.kind === 'balanceReading' && e.date === date && e.reading[field] === value);
          if (JSON.stringify(result) === JSON.stringify(theirs) && !(newest && newest.reading[field] !== undefined)) {
            expect([gives([...RESTORED.dayLog, ...file.plan.records.dayLog as DayEvent[]], again), gives(MET.dayLog, again)], `${tag}: the other's again, over ${JSON.stringify(again)}`).toEqual([true, false]);
            reached.theirsAgain++; continue;
          }
          if (!newest) throw new Error(`${tag}: said again, and no reading to follow`);
          if (newest.reading[field] !== undefined) expect(result, `${tag}: it follows the journal`).toEqual([newest.reading[field], newest.date]);   // (a newest that does not carry it leaves the one that did)
          // …over a balance that rested on a reading as the restore left it, whoever said it; or over one — the other device's, or as
          // the restore left it — that the journal has gone past: for an earlier day, or of a reading of that day that is not the newest, or typed for that day before the newest was last written.
          const of = (days: readonly DayEvent[], [value, date]: unknown[]) => days.some((e) => e.kind === 'balanceReading' && e.date === date && e.reading[field] === value);
          const left = pairOf(RESTORED, pair), rested = JSON.stringify(stood) === JSON.stringify(left) && of(RESTORED.dayLog, left);
          const [past, at] = JSON.stringify(stood) === JSON.stringify(left) ? [left, lastWord(NOWS, pair)] : [theirs, theirWord];
          if (!rested) expect(past[1] == null || String(past[1]) < newest.date || (past[1] === newest.date && (at <= newest.ts || of(MET.dayLog, past))), `${tag}: the journal has gone past ${JSON.stringify(past)}`).toBe(true);
          if (rested) reached.followed++; else reached.answered++;
          continue;
        }
        if (lastWord(NOWS, pair) === lastWord(MINE, pair)) continue;   // the restore wrote nothing of it
        reached.pairs++;
        expect([JSON.stringify(mine), JSON.stringify(theirs)], `${tag} is one device's pair whole, never one's figure with the other's date`).toContain(JSON.stringify(result));
        if (JSON.stringify(mine) === JSON.stringify(theirs)) continue;
        if (theirWord <= lastWord(MINE, pair)) {   // a word this device had already written over, or holds as its last: never the last word again
          expect(result, `${tag}: a word this device had outdated before the restore is back`).toEqual(mine);
          reached.keptPast++; continue;
        }
        // The backup's own figure, on a device that had nothing later of its own to say of it. (Where its reading was deleted here
        // and came back, the journal may have said it again: only what the backup's device had put behind it is judged.)
        const said = words[pair[0]], reversed = MET.dayLog.some((e) => field && e.kind === 'balanceReading' && e.date === mine[1] && e.reading[field] === mine[0] && e.id in MINE.deletedDayEvents);
        if (!old && !undone && JSON.stringify(mine) === JSON.stringify(pairOf(file.plan.settings, pair)) && said > lastWord(MINE, pair) && theirWord !== said) {   // (said in the same millisecond: the ids settle it, as ever)
          if (theirWord <= Math.min(said, knew)) { expect(result, `${tag}: a word the backup's device had put behind it is back`).toEqual(mine); reached.putBehind++; if (theirWord > saidAt(mine[1])) reached.pastItsDay++; continue; }   // …also where its reading came back
          if (!reversed && theirWord > said) { expect(result, `${tag}: said after the backup's device last spoke of it, and lost`).toEqual(theirs); reached.saidLater++; }
          else if (!reversed && newer(theirs[1], mine[1])) reached.unheard++;   // said before the backup's device last spoke, and never heard there: the newer day still wins (below)
        }
        const theirsWon = JSON.stringify(result) === JSON.stringify(theirs);
        // The other's word won: it was said on the day this figure was true, or after.
        if (theirsWon) expect(mine[1] == null || new Date(theirWord).getTime() >= (typeof mine[1] === 'number' ? mine[1] : new Date(`${mine[1]}T00:00:00`).getTime()), `${tag}: the other device's word is not from before this figure's day`).toBe(true);
        // The restore's stands: then the other's is not the newer — but for the Undo's limit: a balance put back is stamped
        // past the restore's own word, and so goes over one entered before the backup's was last said.
        const limit = undone && theirWord <= lastWord(RESTORED, pair);
        if (!theirsWon) expect(newer(theirs[1], mine[1]) && !limit, `${tag}: an older figure the restore wrote (${JSON.stringify(mine)}) stands over a newer one (${JSON.stringify(theirs)})`).toBe(false);
        if (newer(theirs[1], mine[1])) { if (theirsWon) { reached.newerWon++; if (pair[0] === 'coldStorageBtc') reached.cold++; } else reached.undoLimit++; }
        else if (!theirsWon && newer(mine[1], theirs[1])) reached.restoreWon++;
      }
      reached.worlds++;
    }
    // The replay reaches what it claims to.
    if (process.env.TWO_LOG) console.log('TWO', JSON.stringify(reached));
    expect([reached.worlds, reached.late > 300, reached.blank > 80, reached.behind > 200, reached.longAgo > 150, reached.undone > 100, reached.broughtBack > 8], `TWO DEVICES the ground: ${JSON.stringify(reached)}`).toEqual([1500, true, true, true, true, true, true]);
    expect([reached.newerWon > 700, reached.cold > 100, reached.restoreWon > 20, reached.keptPast > 60, reached.answered > 12, reached.followed > 12], `TWO DEVICES whose word stood: ${JSON.stringify(reached)}`).toEqual([true, true, true, true, true, true]);
    expect([reached.saidLater > 150, reached.putBehind > 12, reached.undoLimit > 40], `TWO DEVICES the backup's own word, and the Undo's limit: ${JSON.stringify(reached)}`).toEqual([true, true, true]);
  }, 90_000);
});
