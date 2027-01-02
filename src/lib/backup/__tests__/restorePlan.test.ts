// Restore (BL74, call 1; spec `pbloc-spec-restore-v1`) — `planRestore`, the PURE account of what a restore does to a
// device: its rules R1–R5, the counts the Restore screen shows, and a seeded sweep that holds the rules over devices and
// backups nobody wrote by hand. Each ⭐ names the rule it pins; the spec's Appendix P lists the planted bug that turns it
// red. ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect } from 'vitest';
import { planRestore, sameSetting, unreadableEntry, saidAt, undoPutsBack, type RestoreCounts, type RestoreDevice, type RestorePlan } from '../restorePlan';
import { orderTs } from '../../../simulation/logUtils';
import { asOfField, BALANCE_FIGURES, DATED_FIGURES, newestReading, wordsOwed, type BalanceFigure } from '../../../simulation/balances';
import { balanceShown, settled } from '../../../store/dailyRouting';
import { stampBalances } from '../../../store/balanceWords';
import { mergeRecords } from '../../../simulation/mergeRecords';
import { APPLY_FIELDS } from '../../../store/settingsFields';
import { CURRENT_STORE_VERSION } from '../../storeVersion';
import type { PlanBackup } from '../exportPlan';
import type { DayEvent, MonthlyLogEntry } from '../../../simulation/types';
import type { PlanEvent } from '../../planEvents/types';
import { toLocalISO } from '../../../utils/format';

const H = 3_600_000, DAY = 86_400_000;
const NOW = Date.now();
const T = (daysAgo: number) => NOW - daysAgo * DAY;   // inside 90 days, unless a test says otherwise: a "deleted" note past them stays only among the newest 400
const START = '2026-01-01';

const draw = (id: string, date: string, ts: number, amount = 100): DayEvent => ({ id, date, ts, kind: 'draw', amount });
const coldMove = (id: string, date: string, ts: number): DayEvent => ({ id, date, ts, kind: 'deposit', amount: 0.01, target: 'cold' });
const reading = (id: string, date: string, ts: number, strikeBal: number): DayEvent =>
  ({ id, date, ts, kind: 'balanceReading', reading: { strikeBal, strikeLtv: 0.2 } });
const month = (n: number, date: string, at: number, extra: Partial<MonthlyLogEntry> = {}): MonthlyLogEntry => ({
  month: n, date, btcBought: 0, income: 0, paydown: 0, strikeBal: 1000 * n, strikeLtv: 0.2, loggedAt: at, updatedAt: at,
  expensesActual: 0, source: 'daily', confirmed: false, ...extra,
} as MonthlyLogEntry);

const SEED_CB = 60_000;   // the app's own starting Coinbase balance, never dated (cbLoanSlice)
type Dev = RestoreDevice & Record<string, unknown>;
const READS: Record<string, string> = { advisorActualBlocBalance: 'strikeBal', cbLoanBalance: 'cbBal' };
/** Batch 3 — what a log holds of the dated figures its device shows, as the app writes it: a note where a reading of the journal gives the figure, else a balance
 *  typed at that hour of its day (cold storage: at its own stamp). A figure with no date was never said. */
const wordsFor = (shown: Record<string, unknown>, dayLog: DayEvent[], hour = 12): PlanEvent[] => DATED_FIGURES.flatMap((f) => {
  const value = shown[f], date = shown[asOfField(f)];
  if (value === undefined || date === null || date === undefined) return [];
  const from = dayLog.find((e) => e.kind === 'balanceReading' && e.date === date && (e.reading as Record<string, unknown> | undefined)?.[READS[f]] === value);
  const ts = typeof date === 'number' ? date : from ? orderTs(from) + 1 : new Date(`${date as string}T00:00:00`).getTime() + hour * H;
  return ([[f, value], [asOfField(f), date]] as const).map(([field, v]): PlanEvent => ({ id: `${field}-${ts}-ab12`, ts, device: 'd', kind: 'set', field, value: v, by: from ? 'reading' : 'hand' }));
});
const device = (over: Partial<Dev> = {}): Dev => {
  const d: Dev = {
    planLoaded: true, advisorStartDate: START, monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {}, planEvents: [],
    income: 4000, expenses: 3000,
    advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01',
    cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null,
    ...over,
  };
  return { ...d, planEvents: over.planEvents ?? wordsFor(d, d.dayLog) };
};
const endOf = (y: number, m: number, d: number) => new Date(y, m - 1, d + 1).getTime() - 1;   // this device's own midnight, less a millisecond
const backup = (records: Partial<PlanBackup['plan']['records']> = {}, settings: Record<string, unknown> = {}): PlanBackup => ({
  format: 'personal-bloc-plan-backup', schemaVersion: 1, storeVersion: CURRENT_STORE_VERSION, exportedAt: new Date(T(5)).toISOString(),
  plan: { settings, records: { monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {}, ...records } },
});
const ids = (log: DayEvent[]) => log.map((e) => e.id).sort();
/** The device as it is after a restore — the plan applied the way the store applies it. */
const applied = (dev: Dev, p: RestorePlan): Dev => ({ ...dev, ...p.settings, ...p.figures, planLoaded: true, planEvents: p.log,
  monthlyLog: p.records.entries, deletedMonths: p.records.deletions, dayLog: p.records.dayLog, deletedDayEvents: p.records.dayLogDeletions });
/** The balances the journal's next action would move on a device after a restore: [] when none. */
const nextEntryMoves = (after: Dev, now: number): string[] => {
  const shown = after as unknown as Parameters<typeof balanceShown>[0];
  const planEvents = stampBalances(after.planEvents, wordsOwed(after.dayLog, after.dayLog, after.planEvents, balanceShown(shown), now));
  const next = settled({ ...shown, dayLog: after.dayLog, planEvents }, now) as Record<string, unknown>;
  return Object.keys(next).filter((k) => !sameSetting(next[k], after[k]));
};

describe('⭐ Restore — R1: the backup\'s journal is added; nothing this device holds is removed', () => {
  it('⭐ LATER ENTRY — an entry logged after the backup stays, and is counted "kept"', () => {
    const a = draw('a', '2026-02-03', T(20)), later = draw('later', '2026-02-20', T(2));
    const p = planRestore(device({ dayLog: [a, later] }), backup({ dayLog: [a] }));
    expect(ids(p.records.dayLog), 'LATER ENTRY both stay').toEqual(['a', 'later']);
    expect(p.counts.days, 'LATER ENTRY the counts').toEqual({ broughtBack: 0, updated: 0, already: 1, kept: 1, stayDeleted: 0 });
  });

  it('⭐ BROUGHT BACK — an entry and a month the device lacks come back, with the dates of what came back', () => {
    const a = draw('a', '2026-02-03', T(20)), lost1 = draw('lost1', '2026-02-10', T(15)), lost2 = draw('lost2', '2026-02-14', T(12));
    const p = planRestore(device({ dayLog: [a] }), backup({ dayLog: [a, lost1, lost2], monthlyLog: [month(2, '2026-02-01', T(11))] }));
    expect(ids(p.records.dayLog)).toEqual(['a', 'lost1', 'lost2']);
    expect(p.records.entries.map((e) => e.month)).toEqual([2]);
    expect(p.counts.days.broughtBack, 'BROUGHT BACK entries').toBe(2);
    expect(p.counts.months.broughtBack, 'BROUGHT BACK months').toBe(1);
    expect(p.counts.broughtBackSpan, 'BROUGHT BACK the span').toEqual({ from: '2026-02-10', to: '2026-02-14' });
  });

  it('⭐ BACKUP\'S NOTE — a "deleted" note in the backup, newer than this device\'s copy, removes nothing here', () => {
    const held = draw('x', '2026-02-03', T(30));
    const heldMonth = month(2, '2026-02-01', T(30));
    const p = planRestore(
      device({ dayLog: [held], monthlyLog: [heldMonth] }),
      backup({ deletedDayEvents: { x: T(10) }, deletedMonths: { 2: T(10) } }),
    );
    // PREMISE — the journal's plain merge WOULD delete both: this is the rule's own work, not the merge's.
    const plain = mergeRecords(
      { entries: [heldMonth], deletions: {}, dayLog: [held], dayLogDeletions: {} },
      { entries: [], deletions: { 2: T(10) }, dayLog: [], dayLogDeletions: { x: T(10) } }, { preferLocalOnTie: true });
    expect(plain.dayLog, 'BACKUP\'S NOTE premise: a plain merge deletes the entry').toEqual([]);
    expect(plain.entries, 'BACKUP\'S NOTE premise: and the month').toEqual([]);
    expect(p.records.dayLog, 'BACKUP\'S NOTE the entry stays').toEqual([held]);
    expect(p.records.entries, 'BACKUP\'S NOTE the month stays').toEqual([heldMonth]);
  });

  it('⭐ STAYS, SAID — what stays though the backup had deleted it is counted, with its dates: an entry; a month only where no such entry falls in it; never one whose copy here is the newer (v1.10; Claude Code\'s lead 1)', () => {
    const wrong = draw('wrong', '2026-02-03', T(30)), late = draw('late', '2026-02-20', T(29)), mine = draw('mine', '2026-02-10', T(2)), away = draw('away', '2026-02-12', T(30));
    const notes = { wrong: T(10), late: T(10), mine: T(10), gone: T(10) };   // …`mine` written here since, `gone` not held here; `away` only here, and in no note
    const stays = (dev: Partial<Dev>, records: Partial<PlanBackup['plan']['records']>) => planRestore(device(dev), backup(records)).counts.stays;
    expect(stays({ dayLog: [wrong, late, mine, away] }, { deletedDayEvents: notes }), 'STAYS two').toEqual({ days: 2, months: 0, span: { from: '2026-02-03', to: '2026-02-20' } });
    expect(stays({ dayLog: [mine, away] }, { deletedDayEvents: notes }), 'STAYS none').toEqual({ days: 0, months: 0, span: null });
    expect(stays({ dayLog: [wrong], deletedDayEvents: { wrong: T(1) } }, { deletedDayEvents: notes }), 'STAYS one deleted here too is not held').toEqual({ days: 0, months: 0, span: null });
    // A month: its last entry deleted there took it along — the entry is the one named. One deleted by itself is counted.
    const months = { monthlyLog: [month(2, '2026-02-01', T(30)), month(3, '2026-03-01', T(30)), month(4, '2026-04-01', T(2))] }, gone = { 2: T(10), 3: T(10), 4: T(10) };
    expect(stays({ ...months, dayLog: [wrong] }, { deletedDayEvents: notes, deletedMonths: gone }), 'STAYS an entry, and a month of its own').toEqual({ days: 1, months: 1, span: { from: '2026-02-03', to: '2026-02-03' } });
    expect(stays(months, { deletedMonths: gone }), 'STAYS two months').toEqual({ days: 0, months: 2, span: null });
  });

  it('BACKUP\'S NOTE, carried — a note for something this device does NOT hold is kept, to go on doing its work', () => {
    const p = planRestore(device(), backup({ deletedDayEvents: { gone: T(10) }, deletedMonths: { 4: T(10) } }));
    expect(p.records.dayLogDeletions).toEqual({ gone: T(10) });
    expect(p.records.deletions).toEqual({ 4: T(10) });
  });

  it('⭐ OTHER MONTH — under another start date, the backup\'s month for another calendar month never replaces this device\'s', () => {
    const mine = month(3, '2026-03-01', T(40));
    const theirs = month(3, '2025-03-01', T(1), { strikeBal: 99 });   // NEWER, and another calendar month
    const otherPlan = { advisorStartDate: '2025-01-01' };
    const p = planRestore(device({ monthlyLog: [mine] }), backup({ monthlyLog: [theirs] }, otherPlan));
    expect(p.records.entries, 'OTHER MONTH this device\'s stays').toEqual([mine]);
    expect(p.counts.months, 'OTHER MONTH counted, and this device\'s is "kept"').toMatchObject({ otherMonth: 1, kept: 1, updated: 0, already: 0 });
    // CONTROL — another start date, but the SAME calendar month (a start date changed by mistake: the months are still
    // the plan's own): the newer copy is the same month's later version, and wins.
    const same = planRestore(device({ monthlyLog: [mine] }), backup({ monthlyLog: [month(3, '2026-03-15', T(1), { strikeBal: 99 })] }, otherPlan));
    expect(same.records.entries[0].strikeBal, 'OTHER MONTH control: the same calendar month → the newer copy').toBe(99);
    expect(same.counts.months).toMatchObject({ otherMonth: 0, updated: 1 });
  });

  it('⭐ THE MONTH BEFORE — the plan\'s month and the month before it are one month (the old writers\' early date); any other two are two', () => {
    // START is 2026-01-01, so month 3 is March. The app's writers have dated it the 1st, the plan's start day, and —
    // before the date fix — a day or a whole month EARLY in some time zones: the same month all the same, either side.
    const march = month(3, '2026-03-01', T(40));
    for (const [mine, theirs] of [['2026-03-01', '2026-03-15'], ['2026-03-01', '2026-02-28'], ['2026-03-01', '2026-02-01'], ['2026-02-28', '2026-03-01'], ['2026-02-01', '2026-02-28']]) {
      for (const settings of [{ advisorStartDate: START }, {}]) {   // the file's start date, or none: this device's
        const p = planRestore(device({ monthlyLog: [month(3, mine, T(40))] }), backup({ monthlyLog: [month(3, theirs, T(1), { strikeBal: 77 })] }, settings));
        expect(p.records.entries[0].strikeBal, `THE MONTH BEFORE ${mine} / ${theirs}: the newer copy`).toBe(77);
        expect(p.counts.months, `THE MONTH BEFORE ${mine} / ${theirs}`).toMatchObject({ otherMonth: 0, updated: 1 });
        expect(p.counts.noOverlap).toBe(false);
      }
    }
    // Any other two calendar months are two months, and this device's stays: the month AFTER the plan's (no writer
    // dated a month late), two early months that are not the plan's, a year apart.
    for (const [mine, theirs] of [['2026-03-01', '2026-04-01'], ['2026-04-01', '2026-03-01'], ['2026-02-01', '2026-01-01'], ['2026-03-01', '2025-03-01']]) {
      const held = month(3, mine, T(40));
      const p = planRestore(device({ monthlyLog: [held] }), backup({ monthlyLog: [month(3, theirs, T(1), { strikeBal: 77 })] }, { advisorStartDate: START }));
      expect(p.records.entries, `THE MONTH BEFORE ${mine} / ${theirs}: this device's stays`).toEqual([held]);
      expect(p.counts.months.otherMonth, `THE MONTH BEFORE ${mine} / ${theirs}`).toBe(1);
    }
    expect(march.month).toBe(3);
  });

  it('⭐ A MONTH APART — two plans that start a month apart: the same answer when the file is restored again', () => {
    // The first restore makes the two start dates equal, so a rule that read this device's start date answered
    // otherwise the second time (measured). The plan's month is by the start date in force AFTER the restore.
    const again = (dev: Dev, b: PlanBackup) => {
      const first = planRestore(dev, b);
      const after = { ...dev, ...first.settings, monthlyLog: first.records.entries, deletedMonths: first.records.deletions, dayLog: first.records.dayLog, deletedDayEvents: first.records.dayLogDeletions };
      return { first, second: planRestore(after, b) };
    };
    // This device's plan the LATER one (starts February; its month 3 is April): the file's March is another month.
    const mine = month(3, '2026-04-01', T(40));
    const later = again(device({ advisorStartDate: '2026-02-01', monthlyLog: [mine] }), backup({ monthlyLog: [month(3, '2026-03-01', T(1), { strikeBal: 77 })] }, { advisorStartDate: START }));
    expect(later.first.records.entries, 'A MONTH APART this device the later: its month stays').toEqual([mine]);
    expect(later.second.records.entries, 'A MONTH APART … and stays when restored again').toEqual([mine]);
    expect([later.first.counts.months.otherMonth, later.second.counts.months.otherMonth]).toEqual([1, 1]);
    // ⚠ The LIMIT, pinned as it is: this device's plan the EARLIER one. Its March beside the file's April reads exactly
    // as the old writers' early date does, so the newer copy wins — as a sync's merge would have it — both times.
    const earlier = again(device({ monthlyLog: [month(3, '2026-03-01', T(40))] }), backup({ monthlyLog: [month(3, '2026-04-01', T(1), { strikeBal: 77 })] }, { advisorStartDate: '2026-02-01' }));
    expect(earlier.first.records.entries[0].strikeBal, 'A MONTH APART this device the earlier: the newer copy (the limit)').toBe(77);
    expect(earlier.second.counts.months, 'A MONTH APART … and nothing more the second time').toMatchObject({ updated: 0, broughtBack: 0, otherMonth: 0 });
    expect(earlier.second.records.entries).toEqual(earlier.first.records.entries);
  });

  it('⭐ NO DATE — a month whose date cannot be read is not "another month": the two merge as a pull would merge them', () => {
    // '' reads as a number (Number('') is 0): it was taken for a calendar month, and the file's newer copy left out.
    for (const [mine, theirs] of [['', '2026-03-01'], ['2026-03-01', ''], ['2026-03-01', 'March'], ['03/01/2026', '2026-03-01']]) {
      const p = planRestore(device({ monthlyLog: [month(3, mine, T(40))] }), backup({ monthlyLog: [month(3, theirs, T(1), { strikeBal: 77 })] }));
      expect(p.counts.months, `NO DATE "${mine}" / "${theirs}"`).toMatchObject({ otherMonth: 0, updated: 1 });
      expect(p.records.entries[0].strikeBal, `NO DATE "${mine}" / "${theirs}": the newer copy`).toBe(77);
    }
  });

  it('⭐ TIE — the same stamp on both: this device\'s copy stays, for an entry and for a month', () => {
    const p = planRestore(
      device({ dayLog: [draw('t', '2026-02-03', T(9), 100)], monthlyLog: [month(2, '2026-02-01', T(9), { strikeBal: 100 })] }),
      backup({ dayLog: [draw('t', '2026-02-03', T(9), 999)], monthlyLog: [month(2, '2026-02-01', T(9), { strikeBal: 999 })] }),
    );
    expect((p.records.dayLog[0] as { amount: number }).amount, 'TIE the entry').toBe(100);
    expect(p.records.entries[0].strikeBal, 'TIE the month').toBe(100);
    expect([p.counts.days.already, p.counts.months.already]).toEqual([1, 1]);
  });

  it('NEWER COPY — where both hold an entry, the newer stays: the backup\'s is "updated", this device\'s "already"', () => {
    const p = planRestore(
      device({ dayLog: [draw('old', '2026-02-03', T(30), 100), draw('new', '2026-02-04', T(3), 200)] }),
      backup({ dayLog: [draw('old', '2026-02-03', T(20), 111), draw('new', '2026-02-04', T(9), 222)] }),
    );
    const by = Object.fromEntries(p.records.dayLog.map((e) => [e.id, (e as { amount: number }).amount]));
    expect(by).toEqual({ old: 111, new: 200 });
    expect(p.counts.days).toMatchObject({ updated: 1, already: 1, broughtBack: 0, kept: 0 });
    expect(p.counts.broughtBackSpan, 'NEWER COPY its date is among what comes back').toEqual({ from: '2026-02-03', to: '2026-02-03' });
  });
});

describe('⭐ Restore — the promise is checked: nothing this device holds is lost', () => {
  it('⭐ HELD TWICE — an id this device holds twice is read at its NEWEST copy: the file\'s older copy never replaces it', () => {
    // No journal the app writes holds an id twice. The merge reads the FIRST copy it finds, so with the older copy first
    // the file's copy (between the two) won, and this device's newest was gone (measured on v1.1).
    const older = draw('x', '2026-02-03', T(20), 100), newest = draw('x', '2026-02-03', T(10), 300), files = draw('x', '2026-02-03', T(15), 200);
    // PREMISE — the plain merge loses the newest copy: this is the rule's own work.
    const plain = mergeRecords({ entries: [], deletions: {}, dayLog: [older, newest], dayLogDeletions: {} },
      { entries: [], deletions: {}, dayLog: [files], dayLogDeletions: {} }, { preferLocalOnTie: true });
    expect((plain.dayLog[0] as { amount: number }).amount, 'HELD TWICE premise: a plain merge keeps the file\'s').toBe(200);
    for (const held of [[older, newest], [newest, older]]) {
      const p = planRestore(device({ dayLog: held }), backup({ dayLog: [files] }));
      expect(p.records.dayLog, 'HELD TWICE the newest copy, once').toEqual([newest]);
      expect(p.counts.lost, 'HELD TWICE nothing lost').toBe(0);
      expect(p.counts.days, 'HELD TWICE counted once').toMatchObject({ already: 1, updated: 0, kept: 0 });
    }
    // The same for a month number held twice.
    const m = planRestore(device({ monthlyLog: [month(2, '2026-02-01', T(20), { strikeBal: 1 }), month(2, '2026-02-01', T(10), { strikeBal: 3 })] }),
      backup({ monthlyLog: [month(2, '2026-02-01', T(15), { strikeBal: 2 })] }));
    expect(m.records.entries.map((e) => e.strikeBal), 'HELD TWICE the month').toEqual([3]);
    expect(m.counts.lost).toBe(0);
  });

  it('TWICE IN THE FILE — the file\'s side is read as a pull reads it (its first copy); this device\'s newer copy stays either way', () => {
    const mine = draw('x', '2026-02-03', T(10), 300);
    const p = planRestore(device({ dayLog: [mine] }), backup({ dayLog: [draw('x', '2026-02-03', T(20), 100), draw('x', '2026-02-03', T(15), 200)] }));
    expect(p.records.dayLog).toEqual([mine]);
    expect([p.counts.days.already, p.counts.lost]).toEqual([1, 0]);
  });
});

describe('⭐ Restore — R2: a deletion made on this device holds', () => {
  it('⭐ DELETED HERE — an entry and a month deleted after their last write stay deleted, and are counted', () => {
    const p = planRestore(
      device({ deletedDayEvents: { x: T(4) }, deletedMonths: { 2: T(4) } }),
      backup({ dayLog: [draw('x', '2026-02-03', T(20))], monthlyLog: [month(2, '2026-02-01', T(20))] }),
    );
    expect(p.records.dayLog, 'DELETED HERE the entry').toEqual([]);
    expect(p.records.entries, 'DELETED HERE the month').toEqual([]);
    expect(p.counts.days.stayDeleted).toBe(1);
    expect(p.counts.months.stayDeleted).toBe(1);
    expect(p.counts.days.broughtBack + p.counts.months.broughtBack).toBe(0);
  });

  it('⭐ DELETED, LISTED — the backup\'s copies of what stays deleted are handed back with their dates, for the offer to bring them back', () => {
    const x = draw('x', '2026-02-03', T(20)), y = draw('y', '2026-02-14', T(18)), kept = draw('k', '2026-02-05', T(19));
    const p = planRestore(device({ dayLog: [kept], deletedDayEvents: { x: T(4), y: T(3) } }), backup({ dayLog: [y, kept, x] }));
    expect(p.deletedHere, 'DELETED, LISTED the file\'s copies, as the file has them').toEqual([y, x]);
    expect(p.counts.deletedSpan, 'DELETED, LISTED first and last day').toEqual({ from: '2026-02-03', to: '2026-02-14' });
    expect(p.counts.days.stayDeleted, 'DELETED, LISTED the count is the list\'s').toBe(p.deletedHere.length);
    expect(p.counts.revived, 'DELETED, LISTED none brought back by the plan itself').toBe(0);
    // Nothing deleted here: no list, no dates.
    const none = planRestore(device({ dayLog: [kept] }), backup({ dayLog: [kept, x] }));
    expect([none.deletedHere, none.counts.deletedSpan]).toEqual([[], null]);
    // An entry deleted here and EDITED in the backup since (its copy is the newer): it comes back, and is not listed.
    const edited = planRestore(device({ deletedDayEvents: { x: T(4) } }), backup({ dayLog: [draw('x', '2026-02-03', T(2))] }));
    expect([edited.counts.days.broughtBack, edited.deletedHere.length], 'DELETED, LISTED a copy newer than the note comes back').toEqual([1, 0]);
  });

  it('⭐ OLD NOTE HOLDS — a "deleted" note this device still holds past 90 days holds the entry back, and is KEPT, though four hundred newer ones stand before it: the same file again answers the same', () => {
    // Measured on v1.1: restore one left the entry deleted and dropped the note (the merge dropped a note past 90 days
    // from its result); restore two then brought the entry back — "twice is once" failed. Since Batch 7a the merge keeps
    // the newest four hundred of a kind, however old, and drops an old one past them: there the rule is needed yet.
    const old = draw('x', '2025-06-03', T(200)), oldMonth = month(2, '2025-06-01', T(200));
    const file = backup({ dayLog: [old], monthlyLog: [oldMonth] });
    const newer = (name: (i: number) => string) => Object.fromEntries(Array.from({ length: 400 }, (_, i) => [name(i), T(99) - i * 1000]));
    for (const [how, days, months] of [['alone', {}, {}], ['the 401st', newer((i) => `n${i}`), newer((i) => String(1000 + i))]] as const) {
      const dev = device({ dayLog: [draw('k', '2026-02-05', T(19))], deletedDayEvents: { x: T(100), ...days }, deletedMonths: { 2: T(100), ...months } });
      // PREMISE — the plain merge holds the entry back; alone it keeps the notes, and past the four hundred it drops them.
      const plain = mergeRecords({ entries: [], deletions: dev.deletedMonths, dayLog: dev.dayLog, dayLogDeletions: dev.deletedDayEvents },
        { entries: [oldMonth], deletions: {}, dayLog: [old], dayLogDeletions: {} }, { preferLocalOnTie: true });
      expect([ids(plain.dayLog), plain.dayLogDeletions, plain.deletions], `OLD NOTE HOLDS premise, ${how}`).toEqual([['k'], how === 'alone' ? { x: T(100) } : days, how === 'alone' ? { 2: T(100) } : months]);
      const first = planRestore(dev, file);
      expect(ids(first.records.dayLog), `OLD NOTE HOLDS the entry stays deleted, ${how}`).toEqual(['k']);
      expect(first.records.dayLogDeletions, `OLD NOTE HOLDS the note is kept, at its own stamp, ${how}`).toEqual({ x: T(100), ...days });
      expect(first.records.deletions, `OLD NOTE HOLDS the month's note too, ${how}`).toEqual({ 2: T(100), ...months });
      expect([first.counts.days.stayDeleted, first.counts.months.stayDeleted]).toEqual([1, 1]);
      const second = planRestore(applied(dev, first), file);
      expect(ids(second.records.dayLog), `OLD NOTE HOLDS again: still deleted, ${how}`).toEqual(['k']);
      expect(second.counts.days, `OLD NOTE HOLDS again: the same answer, ${how}`).toEqual(first.counts.days);
      expect(second.counts.months).toEqual(first.counts.months);
    }
    // CONTROL — an old note for an id the backup does NOT hold goes the merge's way (it holds nothing back): kept alone, dropped as the 401st.
    const other = (days: Record<string, number>) => planRestore(device({ deletedDayEvents: { other: T(100), ...days } }), file).records.dayLogDeletions;
    const days = newer((i) => `n${i}`); expect([other({}), other(days)], 'OLD NOTE HOLDS control').toEqual([{ other: T(100) }, days]);
  });

  it('OLD DELETION — where the note is gone (until Batch 7a, any past 90 days), the entry comes back (BL74, call 2: counted, not fixed)', () => {
    const p = planRestore(device(), backup({ dayLog: [draw('x', '2025-06-03', T(200))] }));
    expect(ids(p.records.dayLog)).toEqual(['x']);
    expect(p.counts.days.broughtBack).toBe(1);
  });
});

describe('⭐ Restore — R3: the settings are the backup\'s; a device in use keeps its look', () => {
  it('⭐ SETTINGS — every APPLY field the file carries, and no other key', () => {
    const p = planRestore(device(), backup({}, { income: 7000, expenses: 2500, backupVerifiedAt: 123, viewers: [], nostrRelays: ['wss://x'] }));
    expect(p.settings).toEqual({ income: 7000, expenses: 2500 });
    expect(Object.keys(p.settings).every((k) => APPLY_FIELDS.has(k))).toBe(true);
    expect(p.counts.settingsChanged, 'SETTINGS both differ from the device\'s').toBe(2);
  });

  it('⭐ PREFS STAY — a device in use keeps its layout, tabs, unit and colours; a device with no plan takes the file\'s', () => {
    const prefs = { simpleMode: false, tabOrder: ['advisor'], hiddenTabs: ['mining'], btcBuyingUnit: 'sats', venueColors: { strike: '#ff8800' } };
    const inUse = planRestore(device({ simpleMode: true }), backup({}, { income: 7000, ...prefs }));
    expect(inUse.settings, 'PREFS STAY in use: only the plan\'s setting').toEqual({ income: 7000 });
    expect(inUse.undo.map((u) => u[0].field), 'PREFS STAY in use: no pref in the Undo').toEqual(['income']);
    const fresh = planRestore(device({ planLoaded: false }), backup({}, { income: 7000, ...prefs }));
    expect(fresh.settings, 'PREFS STAY no plan: the file\'s, prefs and all').toEqual({ income: 7000, ...prefs });
    expect(planRestore(device({ planLoaded: false }), backup({}, { venueColors: 'junk' })).settings, 'PREFS STAY junk colours read as absent').toEqual({});
  });

  it('⭐ DATE WITHOUT A FIGURE — the file\'s side counts only with both halves: a date alone never dates this device\'s figure', () => {
    // Measured on v1.1: a file with the date and no figure wrote its date beside this device's balance.
    const p = planRestore(device({ advisorActualBlocBalance: 5800, advisorActualBlocBalanceAsOf: '2026-02-20' }), backup({}, { income: 4100, advisorActualBlocBalanceAsOf: '2026-03-09' }));
    expect(p.settings, 'DATE WITHOUT A FIGURE dropped').toEqual({ income: 4100 });
    expect([p.counts.settingsChanged, p.counts.datedKept]).toEqual([1, 0]);
    expect(planRestore(device(), backup({}, { coldStorageBtcAsOf: T(9) })).log.filter((e) => e.file), 'DATE WITHOUT A FIGURE no word of it').toEqual([]);
  });

});

// ── R4 (batch 3): a dated figure is not written, it is worked out ──────────────────────────────────────────────────────
// Each story is asked of two files: one made since batch 3, which carries what its phone said of each figure, and when
// (`plan.words`); and one from before it, which carries the figure alone, or with the time it was last said
// (`figureTimes`). The two answers are one, but where a row says so. Many of these stories were R4's clauses and R4b: the
// rules are gone, and what they were for is asked of the one rule.
describe('⭐ Restore — R4: a dated figure is worked out, from what both sides said and both journals (batch 3)', () => {
  const at = (daysAgo: number, hour = 12) => { const n = new Date(NOW); return new Date(n.getFullYear(), n.getMonth(), n.getDate() - daysAgo, hour).getTime(); };
  const day = (daysAgo: number) => toLocalISO(new Date(at(daysAgo)));
  /** A reading of the day `daysAgo`, first logged at that hour of it. */
  const rd = (id: string, daysAgo: number, hour: number, strikeBal: number, cbBal?: number, more: Partial<DayEvent> = {}): DayEvent =>
    ({ id, date: day(daysAgo), ts: at(daysAgo, hour), kind: 'balanceReading', reading: { strikeBal, strikeLtv: 0.2, ...(cbBal === undefined ? {} : { cbBal }) }, ...more } as DayEvent);
  const S = (value: number, daysAgo: number | null) => ({ advisorActualBlocBalance: value, advisorActualBlocBalanceAsOf: daysAgo === null ? null : day(daysAgo) });
  const C = (value: number, daysAgo: number | null) => ({ cbLoanBalance: value, cbLoanBalanceAsOf: daysAgo === null ? null : day(daysAgo) });
  /** A backup made yesterday evening. */
  const made = (records: Parameters<typeof backup>[0], settings: Record<string, unknown>): PlanBackup => ({ ...backup(records, settings), exportedAt: new Date(at(1, 20)).toISOString() });
  type Is = { S?: [number, number | null]; C?: [number, number | null] };
  /** The restore of this file on this device: what each balance ends as. For every story, too: no dated figure is among the settings it writes, the next
   *  journal action moves nothing, and the same file again changes nothing. */
  const ends = (what: string, dev: Dev, file: PlanBackup, is: Is, now = NOW): RestorePlan => {
    const p = planRestore(dev, file, now), after = applied(dev, p);
    const want = (x: [number, number | null] | undefined, f: BalanceFigure) => (x ? [x[0], x[1] === null ? null : day(x[1])] : [after[f], after[asOfField(f)]]);
    expect({ S: [after.advisorActualBlocBalance, after.advisorActualBlocBalanceAsOf], C: [after.cbLoanBalance, after.cbLoanBalanceAsOf] }, what)
      .toEqual({ S: want(is.S, 'advisorActualBlocBalance'), C: want(is.C, 'cbLoanBalance') });
    expect(Object.keys(p.settings).filter((k) => (DATED_FIGURES as readonly string[]).includes(k.replace(/AsOf$/, ''))), `${what}: not written as a setting`).toEqual([]);
    expect(nextEntryMoves(after, now), `${what}: the next entry moves nothing`).toEqual([]);
    expect(planRestore(after, file, now).counts, `${what}: the same file again`).toMatchObject({ settingsChanged: 0, balancesSet: false });
    return p;
  };
  const KINDS = ['a file since batch 3', 'one from before it'] as const;
  type Story = { dev?: Partial<Dev>; there?: DayEvent[]; notes?: Record<string, number>; theirs: Record<string, unknown>; hour?: number; is: Is; before?: Is; now?: number };
  /** Both kinds of file; `hour` — when, on its day, the backup's figure was typed; `before` — the other answer of a file from before, which can't say. */
  const story = (what: string, s: Story, counts?: Partial<RestoreCounts>) => KINDS.map((kind, old) => {
    const file = made({ dayLog: s.there ?? [], deletedDayEvents: s.notes ?? {} }, s.theirs);
    if (!old) file.plan.words = wordsFor(s.theirs, s.there ?? [], s.hour);
    const p = ends(`${what} · ${kind}`, device({ dayLog: [draw('d', day(40), at(40))], ...s.dev }), file, old && s.before ? s.before : s.is, s.now);
    if (counts) expect(p.counts, `${what} · ${kind}: the counts`).toMatchObject(counts);
    return p;
  });

  it('⭐ NEWER DATE STAYS — a balance typed here for a later day than the file\'s stays, on a device in use and on one that is not', () => {
    const r = rd('r', 30, 12, 5000);
    for (const p of story('NEWER DATE STAYS', { dev: { dayLog: [r], ...S(6400, 3) }, there: [r], theirs: { income: 4000, ...S(5000, 30) }, is: { S: [6400, 3] } }, { datedKept: 1, settingsChanged: 0, balancesSet: false })) {
      expect([p.settings, p.undo], 'NEWER DATE STAYS the other settings are the file\'s; nothing to undo').toEqual([{ income: 4000 }, []]);
    }
    // Before batch 3 a device not in use took the file's older figure: a phone on which only the balance had been typed lost it.
    story('NEWER DATE STAYS not in use', { dev: { planLoaded: false, dayLog: [], ...S(6400, 3) }, theirs: S(5000, 20), is: { S: [6400, 3] } }, { inUse: false, datedKept: 0 });
  });

  it('⭐ OLDER DATE GOES — the file\'s where its day is the later, or where it was typed later on the same day; a figure the file never dated is the older', () => {
    story('OLDER DATE GOES the file\'s newer', { dev: S(5800, 10), theirs: S(5000, 5), is: { S: [5000, 5] } }, { datedKept: 0, settingsChanged: 1 });
    story('OLDER DATE GOES the same day, typed there that evening', { dev: S(5800, 10), theirs: S(5000, 10), hour: 18, is: { S: [5000, 10] } });
    story('OLDER DATE GOES …typed there that morning: this device\'s, but where the file can\'t say', { dev: S(5800, 10), theirs: S(5000, 10), hour: 9, is: { S: [5800, 10] }, before: { S: [5000, 10] } });
    for (const theirs of [S(5000, null), { advisorActualBlocBalance: 5000 }]) story('OLDER DATE GOES never dated there: this device\'s', { dev: S(5800, 10), theirs, is: { S: [5800, 10] } }, { datedKept: 1 });
    story('OLDER DATE GOES never dated here either: the file\'s', { dev: S(5800, null), theirs: S(5000, null), is: { S: [5000, null] } });
  });

  it('⭐ A DATE TO COME — a balance typed here on a clock a month fast waits for its day: until then the file\'s is in force, and from that day on it is', () => {
    const file = { theirs: S(5000, 20) };
    story('A DATE TO COME', { dev: S(6400, -30), ...file, is: { S: [5000, 20] } });
    story('A DATE TO COME on its day', { dev: S(6400, -30), ...file, is: { S: [6400, -30] }, now: at(-30, 18) });
    // Two days of slack — a device a time zone ahead dated it "tomorrow", or its clock runs a little fast: not a mistake.
    story('A DATE TO COME within the slack', { dev: S(6400, -2), ...file, is: { S: [6400, -2] } }, { datedKept: 1 });
    story('A DATE TO COME just past the slack', { dev: S(6400, -3), ...file, is: { S: [5000, 20] } }, { datedKept: 0 });
    // The file never dated its figure, so nobody typed it: it is not an answer. This device's own waits for its day, and is the last figure there is: it stays, with no date.
    story('A DATE TO COME an undated figure answers nothing', { dev: S(6400, -30), theirs: S(5000, null), is: { S: [6400, null] } });
  });

  it('EVERY DATED FIGURE — Coinbase\'s balance by the same rule, cold storage as it was last typed; Coinbase\'s liquidation price is in no restore', () => {
    const price = { cbLiquidationPrice: 50_000, cbLiquidationPriceAsOf: day(2) }, cold = (btc: number, daysAgo: number) => ({ coldStorageBtc: btc, coldStorageBtcAsOf: at(daysAgo) });
    for (const p of story('EVERY DATED FIGURE this device\'s later', { dev: { ...C(41_000, 3), ...cold(0.9, 3) }, theirs: { ...C(40_000, 20), ...cold(0.5, 20), ...price }, is: { C: [41_000, 3] } }, { datedKept: 2, settingsChanged: 0 })) {
      expect([p.figures.coldStorageBtc, 'cbLiquidationPrice' in p.settings, 'cbLiquidationPrice' in p.figures], 'EVERY DATED FIGURE cold storage; the price nowhere').toEqual([0.9, false, false]);
    }
    for (const p of story('EVERY DATED FIGURE the file\'s later', { dev: { ...C(41_000, 20), ...cold(0.9, 20) }, theirs: { ...C(40_000, 3), ...cold(0.5, 3) }, is: { C: [40_000, 3] } }, { datedKept: 0, settingsChanged: 2 })) {
      expect([p.figures.coldStorageBtc, p.figures.coldStorageBtcAsOf], 'EVERY DATED FIGURE cold storage and its stamp').toEqual([0.5, at(3)]);
    }
    for (const p of story('EVERY DATED FIGURE a file with none', { dev: C(41_000, 3), theirs: { income: 4100 }, is: { C: [41_000, 3] } }, { settingsChanged: 1 })) expect(p.settings).toEqual({ income: 4100 });
  });

  it('⭐ BY WHEN IT WAS SAID — of two typed balances the one typed last is in force, whichever device typed it, and whether the other had heard of it or not', () => {
    const D = at(8);
    const rows: [string, mine: [number, number, number], theirs: [number, number, number], 'here' | 'the backup\'s'][] = [
      ['put right on the lost phone after its last sync: the new phone signed in first and holds the wrong one', [64_000, 6, at(6)], [6400, 4, at(4)], 'the backup\'s'],
      ['one for a later day the lost phone had never heard of', [7000, 3, at(3)], [6400, 8, D], 'here'],
      ['one for an earlier day', [6200, 9, at(9)], [6400, 8, D], 'the backup\'s'],
      ['one of that day, typed later', [6500, 8, D + H], [6400, 8, D], 'here'],
      ['one of that day, typed before', [6500, 8, D - H], [6400, 8, D], 'the backup\'s'],
      ['typed here last, on a clock some days behind', [6300, 8, at(1)], [6400, 6, at(6)], 'here'],
    ];
    for (const [what, mine, theirs, want] of rows) {
      const hand = ([value, daysAgo, ts]: [number, number, number]) => wordsFor(S(value, daysAgo), []).map((e): PlanEvent => ({ ...e, id: `${e.field}-${ts}-ab12`, ts }));
      for (const kind of KINDS) {
        const file = made({}, S(theirs[0], theirs[1]));
        file.plan.figureTimes = { said: { advisorActualBlocBalance: theirs[2] }, heard: 0 };
        if (kind === KINDS[0]) file.plan.words = hand(theirs);
        const [value, daysAgo] = want === 'here' ? mine : theirs;
        ends(`BY WHEN ${what} · ${kind}`, device({ dayLog: [draw('d', day(40), at(40))], ...S(mine[0], mine[1]), planEvents: hand(mine) }), file, { S: [value, daysAgo] });
      }
    }
  });

  it('⭐ LEFT SHOWING — a balance that only a deleted reading gave never stands over one typed; where nothing else says one it is the last figure, with no date', () => {
    // The lost phone's reading of eight days ago was deleted there: since batch 3 its log says the figure was a reading's, and the file shows it undated.
    const file = () => { const b = made({}, S(6400, null)); b.plan.words = wordsFor(S(6400, 8), [rd('gone', 8, 12, 6400)]); return b; };
    ends('LEFT SHOWING over one typed for an earlier day', device(S(6200, 9)), file(), { S: [6200, 9] });
    ends('LEFT SHOWING on a new phone', device({ planLoaded: false, ...S(0, null) }), file(), { S: [6400, null] });
    // THE LIMIT — a file from before batch 3 can't say it was a reading's: it kept the deleted entry's date, and counts as typed.
    ends('LEFT SHOWING …a file from before', device(S(6200, 9)), made({}, S(6400, 8)), { S: [6400, 8] });
  });

  it('⭐ TYPED AFTER THAT READING — a balance the backup\'s phone typed for the day of the journal\'s newest reading stands where it was typed after that reading was first logged, corrected since or not', () => {
    const here = (more: Partial<DayEvent> = {}) => ({ dayLog: [rd('noon', 8, 10, 6100, undefined, more)], ...S(6100, 8) });
    story('TYPED AFTER', { dev: here(), theirs: S(6400, 8), hour: 12, is: { S: [6400, 8] } });
    story('TYPED BEFORE: the reading\'s, but where the file can\'t say', { dev: here(), theirs: S(6400, 8), hour: 9, is: { S: [6100, 8] }, before: { S: [6400, 8] } });
    // Before batch 3 a reading corrected since counted as the later word; now an edit doesn't move an entry in its day (spec §6, its last limit).
    story('TYPED AFTER the reading corrected since', { dev: here({ ts: at(6), at: at(8, 10) }), theirs: S(6400, 8), hour: 12, is: { S: [6400, 8] } });
  });

  it('⭐ READ THAT AFTERNOON — a backup made in the morning, a reading logged here that afternoon: the afternoon\'s balances stand', () => {
    const am = rd('am', 5, 9, 6000, 1500), pm = rd('pm', 5, 15, 6400, 1600);
    story('READ THAT AFTERNOON', { dev: { dayLog: [am, pm], ...S(6400, 5), ...C(1600, 5) }, there: [am], theirs: { ...S(6000, 5), ...C(1500, 5) }, is: { S: [6400, 5], C: [1600, 5] } }, { datedKept: 2, settingsChanged: 0 });
  });

  it('⭐ DATED AHEAD — this device\'s reading dated ten days ahead waits: the newest whose day has come sets the balance, and from its day on it does', () => {
    const filed = rd('filed', 5, 12, 6000), ahead = rd('ahead', -10, 12, 6400, undefined, { ts: at(1) }), s = { dev: { dayLog: [filed, ahead], ...S(6000, 5) }, there: [filed], theirs: S(6000, 5) };
    story('DATED AHEAD', { ...s, is: { S: [6000, 5] } });   // before batch 3: 6,400, dated ten days from now
    story('DATED AHEAD on its day', { ...s, is: { S: [6400, -10] }, now: at(-10, 18) });
  });

  it('⭐ THE FILE\'S NEWER READING — the file\'s balance is older than the newest reading in its own journal: the reading sets it', () => {
    // An app from before batch 3 set no balance when a reading came by a sync, so its file can hold one it doesn't show.
    story('THE FILE\'S NEWER READING', { dev: { dayLog: [rd('mine', 40, 12, 5000)], ...S(5000, 40) }, there: [rd('filed', 20, 12, 5835)], theirs: S(5500, 25), is: { S: [5835, 20] } }, { fromReadings: 1 });
  });

  it('⭐ CORRECTED HERE — a reading both hold, put right here since the backup: this device\'s copy sets the balances', () => {
    const filed = rd('r', 5, 9, 6000, 1500), fixed = rd('r', 5, 9, 6400, 1600, { ts: at(4), at: at(5, 9) });
    for (const p of story('CORRECTED HERE', { dev: { dayLog: [fixed], ...S(6400, 5), ...C(1600, 5) }, there: [filed], theirs: { ...S(6000, 5), ...C(1500, 5) }, is: { S: [6400, 5], C: [1600, 5] } })) {
      expect(p.counts.days.already, 'CORRECTED HERE premise: this device\'s copy is the newer').toBe(1);
    }
  });

  it('⭐ DELETED HERE, ITS BALANCE — a reading that stays deleted takes its balance with it: the newest left sets it, of the same day or an earlier one', () => {
    const am = rd('am', 5, 9, 6000, 1500), dev = { dayLog: [am], deletedDayEvents: { pm: at(3) }, ...S(6000, 5), ...C(1500, 5) };
    for (const pm of [rd('pm', 5, 11, 6400, 1600), rd('pm', 4, 11, 6400, 1600)]) {
      for (const p of story(`DELETED HERE, ITS BALANCE ${pm.date}`, { dev, there: [am, pm], theirs: { ...S(6400, null), advisorActualBlocBalanceAsOf: pm.date, ...C(1600, null), cbLoanBalanceAsOf: pm.date }, is: { S: [6000, 5], C: [1500, 5] } },
        { datedKept: 2, keptDiffering: ['advisorActualBlocBalance', 'cbLoanBalance'], settingsChanged: 0 })) expect(p.counts.days.stayDeleted, 'DELETED HERE, ITS BALANCE premise').toBe(1);
    }
  });

  it('⭐ TYPED STANDS — a balance typed here after the newest reading left stands, though a later reading was deleted here, and though that reading\'s phone had heard of it', () => {
    const am = rd('am', 6, 9, 6000, 1500), gone = rd('gone', 4, 9, 6400, 1600);
    story('TYPED STANDS', { dev: { dayLog: [am], deletedDayEvents: { gone: at(2) }, ...S(6100, 5), ...C(1500, 6) }, there: [am, gone], theirs: { ...S(6400, 4), ...C(1600, 4) }, is: { S: [6100, 5], C: [1500, 6] } });
    // HEARD OF AND GONE PAST — before batch 3 the file's `heard` told that the lost phone had put it behind: the reading before it stood. The typed one stands now.
    const old = rd('old', 12, 12, 5000), its = rd('its', 8, 12, 6400);
    story('HEARD OF AND GONE PAST', { dev: { dayLog: [old], deletedDayEvents: { its: at(1) }, ...S(64_000, 6) }, there: [old, its], theirs: S(6400, 8), is: { S: [64_000, 6] } });
  });

  it('⭐ FALLS BACK — this device\'s own figure is older than the newest reading left: that reading\'s sets the balance at the restore, not at the next entry', () => {
    const am = rd('am', 5, 9, 6000, 1500), gone = rd('gone', 4, 9, 6400, 1600);
    story('FALLS BACK', { dev: { dayLog: [am], deletedDayEvents: { gone: at(2) }, ...S(5000, 9), ...C(1250, 9) }, there: [am, gone], theirs: { ...S(6400, 4), ...C(1600, 4) }, is: { S: [6000, 5], C: [1500, 5] } });
  });

  it('⭐ NO READING LEFT — the file\'s only reading is deleted here: a balance typed here stands; one typed on the file\'s phone since is the file\'s', () => {
    const only = rd('only', 4, 9, 6400), dev = { dayLog: [draw('d', day(20), at(20))], deletedDayEvents: { only: at(2) }, ...S(5000, 9) };
    story('NO READING LEFT', { dev, there: [only], theirs: S(6400, 4), is: { S: [5000, 9] } }, { datedKept: 1, keptDiffering: ['advisorActualBlocBalance'] });
    story('NO READING LEFT typed there', { dev, there: [only], theirs: S(6450, 4), is: { S: [6450, 4] } });
  });

  it('⭐ NO FIGURE HERE — a device that never had one takes the file\'s figure though its reading is deleted here, but not its date: nothing says it any more', () => {
    const only = rd('only', 4, 9, 6400, 1600), dev = { dayLog: [draw('d', day(20), at(20))], deletedDayEvents: { only: at(2) }, ...S(0, null) }, file = { there: [only], theirs: { ...S(6400, 4), ...C(1600, 4) } };
    story('NO FIGURE HERE', { dev, ...file, is: { S: [6400, null], C: [1600, null] } }, { datedKept: 0, settingsChanged: 2 });   // before batch 3: dated the deleted entry's day
    story('NO FIGURE HERE each loan apart', { dev: { ...dev, ...S(5000, 9) }, ...file, is: { S: [5000, 9], C: [1600, null] } }, { keptDiffering: ['advisorActualBlocBalance'] });
    story('NO FIGURE HERE a loan paid off is a figure: a 0 typed here stands', { dev: { ...dev, ...C(0, 9) }, ...file, is: { S: [6400, null], C: [0, 9] } });
    story('NO FIGURE HERE a reading left', { dev: { ...dev, dayLog: [rd('am', 5, 9, 6000, 1500)] }, ...file, is: { S: [6000, 5], C: [1500, 5] } });
  });

  it('⭐ FROM READINGS — a balance that moves, and not to the backup\'s own figure, is counted: the preview does not call it "the backup\'s"', () => {
    const am = rd('am', 5, 9, 6000), pm = rd('pm', 4, 9, 6400), notes = { pm: at(2) }, file = { there: [am, pm], theirs: S(6400, 4) };
    story('FROM READINGS the reading left', { dev: { dayLog: [am], deletedDayEvents: notes, ...S(5000, 8) }, ...file, is: { S: [6000, 5] } }, { fromReadings: 1, settingsChanged: 1 });
    story('FROM READINGS the backup\'s own', { dev: { dayLog: [am], ...S(5000, 8) }, ...file, is: { S: [6400, 4] } }, { fromReadings: 0, settingsChanged: 1 });
    story('FROM READINGS one that stays', { dev: { dayLog: [am], deletedDayEvents: notes, ...S(7000, 3) }, ...file, is: { S: [7000, 3] } }, { fromReadings: 0, settingsChanged: 0 });
    story('FROM READINGS not in use', { dev: { planLoaded: false, dayLog: [], ...S(0, null) }, ...file, is: { S: [6400, 4] } }, { inUse: false, fromReadings: 0 });
  });

  it('⭐ ONE LOAN ALONE — the newest reading states Strike\'s balance alone: Coinbase\'s, whose reading is deleted here, is what was typed here', () => {
    const top = rd('top', 3, 9, 2000), older = rd('older', 8, 9, 1200, 300);
    story('ONE LOAN ALONE', { dev: { dayLog: [top], deletedDayEvents: { older: at(2) }, ...S(1900, 4), ...C(200, 10) }, there: [older, top], theirs: { ...S(2000, 3), ...C(300, 8) }, is: { S: [2000, 3], C: [200, 10] } }, { datedKept: 1, keptDiffering: ['cbLoanBalance'] });
  });

  it('⭐ MOVED — a reading moved to an earlier day, here or on the file\'s phone (the newer copy), sets nothing for the day it left', () => {
    const am = rd('am', 5, 9, 6000, 1500), pm = rd('pm', 5, 11, 6400, 1600), moved = rd('pm', 9, 11, 6400, 1600, { ts: at(2), at: at(5, 11) });
    story('MOVED here', { dev: { dayLog: [am, moved], ...S(6000, 5), ...C(1500, 5) }, there: [am, pm], theirs: { ...S(6400, 5), ...C(1600, 5) }, is: { S: [6000, 5], C: [1500, 5] } });
    // …and there, where the earlier one was deleted too: a restore adds, so this device's stays, and is the newest.
    for (const p of story('MOVED there', { dev: { dayLog: [am, pm], ...S(6400, 5), ...C(1600, 5) }, there: [moved], notes: { am: at(2) }, theirs: { ...S(6400, 9), ...C(1600, 9) }, is: { S: [6000, 5], C: [1500, 5] } })) {
      expect([p.records.dayLog.find((e) => e.id === 'pm')?.date, p.counts.days.updated], 'MOVED there premise: the move is taken').toEqual([day(9), 1]);
    }
  });

  it('⭐ BROUGHT IN — a reading the backup brings in is newer than the balance typed here: it sets it at once', () => {
    const top = rd('top', 3, 9, 2000), brought = rd('brought', 4, 9, 3500, 875);
    story('BROUGHT IN', { dev: { deletedDayEvents: { top: at(2) }, ...S(7750, 3), ...C(200, 7) }, there: [brought, top], theirs: { ...S(2000, 3), ...C(SEED_CB, null) }, is: { S: [7750, 3], C: [875, 4] } }, { datedKept: 1, fromReadings: 1 });
  });

  it('⭐ CHANGED THERE — the reading a balance rests on was corrected, or moved, on the file\'s phone: the newest reading gives it now; where it was deleted here, the one the backup brings in does', () => {
    const mine = rd('r', 3, 9, 4100), old = rd('old', 20, 9, 3900), file = (copy: DayEvent) => ({ there: [old, copy], theirs: S(4000, 15) });
    for (const daysAgo of [3, 6]) story(`CHANGED THERE ${daysAgo}`, { dev: { dayLog: [old, mine], ...S(4100, 3) }, ...file(rd('r', daysAgo, 9, 4150, undefined, { ts: at(2), at: at(3, 9) })), is: { S: [4150, daysAgo] } });
    // The device's note says the balance it still shows was a reading's; the file's own was typed fifteen days ago, after `old`.
    const left = device({ dayLog: [], deletedDayEvents: { r: at(1) }, ...S(4100, null), planEvents: wordsFor(S(4100, 3), [mine]) });
    ends('CHANGED THERE left showing here', left, made({ dayLog: [old, mine] }, S(4000, 15)), { S: [4000, 15] });
    ends('CHANGED THERE …and nothing typed there', left, made({ dayLog: [old, mine] }, S(3900, 20)), { S: [3900, 20] });
  });

  it('⭐ TYPED THAT DAY — a balance typed here on the day of this device\'s newest reading, later on, stays as it is', () => {
    const mine = rd('mine', 3, 9, 6000, 1500);
    story('TYPED THAT DAY', { dev: { dayLog: [mine], ...S(6100, 3), ...C(1500, 3) }, theirs: S(5900, 9), is: { S: [6100, 3], C: [1500, 3] } }, { settingsChanged: 0 });
  });

  it('⭐ THE FILE\'S OWN JOURNAL — whether the file\'s balance is a reading\'s is asked of the file\'s own journal, never of this one\'s older copy: so the same file again changes nothing', () => {
    // There, a reading was moved to an earlier day, and the Coinbase balance it had given kept its date (an app from before batch 3): it counts as typed.
    const top = rd('top', 3, 9, 9000), was = rd('r', 3, 11, 2000, 300), moved = rd('r', 9, 11, 2000, 300, { ts: at(2), at: at(3, 11) });
    ends('THE FILE\'S OWN JOURNAL', device({ dayLog: [top, was], ...S(2000, 3), ...C(645, 3) }), made({ dayLog: [top, moved] }, { ...S(9000, 3), ...C(300, 3) }), { S: [9000, 3], C: [300, 3] });
  });

  it('⭐ SAID — the backup\'s word goes in the log at the time it was said: by a file since batch 3, as it stands there; by one from before, when it says, else at the end of its day, never after the backup was made; typed, but where a reading of its own journal gives it', () => {
    expect([saidAt('2026-03-06'), saidAt('2026-12-31'), saidAt(1234), saidAt(null), saidAt(undefined), saidAt('abc'), saidAt('2026-13-01'), saidAt(NaN)], 'SAID the day\'s end, a stamp as it is, 0 for no date')
      .toEqual([endOf(2026, 3, 6), endOf(2026, 12, 31), 1234, 0, 0, 0, 0, 0]);
    const madeAt = at(4, 9), dayEnd = saidAt(day(8));
    const said = (settings: Record<string, unknown>, more: Partial<PlanBackup['plan']> = {}, dayLog: DayEvent[] = []) => {
      const b = backup({ dayLog }, settings), p = planRestore(device({ dayLog: [draw('d', day(40), at(40))], ...S(0, null) }), { ...b, exportedAt: new Date(madeAt).toISOString(), plan: { ...b.plan, ...more } } as PlanBackup);
      const words = p.log.filter((e) => !p.own.includes(e));
      expect(words.every((e) => e.file === true && e.id.startsWith(`${e.field}-${e.ts}-`)), 'SAID marked as a file\'s, under an id of the app\'s').toBe(true);
      return words.filter((e) => !e.field.endsWith('AsOf')).map((e) => [e.value, e.ts, e.by]);
    };
    expect(said(S(6400, 8)), 'SAID the end of its day').toEqual([[6400, dayEnd, 'hand']]);
    expect([said(S(6400, 4)), said(S(6400, 2))], 'SAID the day it was made, or a day ahead by a fast clock: when it was made').toEqual([[[6400, madeAt, 'hand']], [[6400, madeAt, 'hand']]]);
    expect([said(S(6400, null)), said(S(0, null))], 'SAID a figure never dated: a note, before anything, for nobody typed it; the app\'s own 0 is no word').toEqual([[[6400, 1, 'reading']], []]);
    expect(said({ coldStorageBtc: 0.5, coldStorageBtcAsOf: at(9) }), 'SAID cold storage, by its stamp').toEqual([[0.5, at(9), undefined]]);
    expect(said(S(6400, 8), {}, [rd('its', 8, 9, 6400)]), 'SAID a reading of its journal gives it: a note').toEqual([[6400, dayEnd, 'reading']]);
    // …with the times the file carries (v1.9), and where they can't be read
    const times = (t: unknown) => ({ figureTimes: { said: { advisorActualBlocBalance: t }, heard: 0 } }) as Partial<PlanBackup['plan']>;
    for (const t of [at(8, 9), at(5), at(-1)]) expect(said(S(6400, 8), times(t)), 'SAID, BY THE FILE when it says').toEqual([[6400, t, 'hand']]);
    for (const junk of [undefined, null, 'x', NaN, -5, 0, at(8, 9) + 0.5, String(at(8, 9)), 9e15]) expect(said(S(6400, 8), times(junk)), `SAID, BY THE FILE unreadable (${String(junk)}): the end of its day`).toEqual([[6400, dayEnd, 'hand']]);
    for (const none of [undefined, null, 7, [], { said: null }]) expect(said(S(6400, 8), { figureTimes: none } as unknown as Partial<PlanBackup['plan']>), 'SAID, BY THE FILE no times').toEqual([[6400, dayEnd, 'hand']]);
    // …and since batch 3, by its own words, whatever the times say
    const words = [...wordsFor(S(6300, 9), []), ...wordsFor(S(6400, 8), [], 9)];
    expect(said(S(6400, 8), { ...times(at(5)), words }), 'SAID its own words, each at its own time').toEqual([[6300, at(9), 'hand'], [6400, at(8, 9), 'hand']]);
  });

  it('⭐ KEPT, DIFFERING — a dated figure that comes out as this device shows it is counted once where it differs from the backup\'s, never where it is the same', () => {
    const mine = rd('mine', 3, 9, 6400, 1600), dev = { dayLog: [mine], ...S(6400, 3), ...C(1600, 3) };
    story('KEPT, DIFFERING', { dev, there: [mine], theirs: { ...S(6000, 10), ...C(1600, 10) }, is: { S: [6400, 3], C: [1600, 3] } }, { settingsChanged: 0, datedKept: 2, keptDiffering: ['advisorActualBlocBalance'] });
    story('KEPT, DIFFERING not on a device that is not in use', { dev: { planLoaded: false, dayLog: [], ...S(6400, 3) }, theirs: S(6000, 10), is: { S: [6400, 3] } }, { inUse: false, keptDiffering: [] });
    story('KEPT, DIFFERING cold storage', { dev: { coldStorageBtc: 2, coldStorageBtcAsOf: at(1) }, theirs: { coldStorageBtc: 1.5, coldStorageBtcAsOf: at(9) }, is: {} }, { keptDiffering: ['coldStorageBtc'] });
  });
});

describe('⭐ Restore — R5: the Undo\'s units', () => {
  it('⭐ UNITS — only what changes; a figure and its date in one unit, both listed when either changes', () => {
    const p = planRestore(
      device({ income: 4000, expenses: 3000, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' }),
      backup({}, { income: 4000, expenses: 2500, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-10' }),
    );
    const fields = p.undo.map((unit) => unit.map((f) => f.field).sort());
    expect(fields, 'UNITS income is unchanged: no unit').toEqual([['expenses'], ['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf']]);
    const pair = p.undo[1];
    expect(pair.find((f) => f.field === 'advisorActualBlocBalanceAsOf'), 'UNITS before and after').toEqual(
      { field: 'advisorActualBlocBalanceAsOf', before: '2026-02-01', after: '2026-02-10' });
    expect(p.counts.settingsChanged, 'UNITS two settings change (the unit lists three fields)').toBe(2);
    expect(planRestore(device({ advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' }), backup({}, { advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-02-10' })).counts.settingsChanged, 'UNITS both halves change: one setting').toBe(1);
  });

  it('⭐ UNPRINTABLE — a number JSON cannot carry is never recorded: after a reload the Undo would write null', () => {
    const p = planRestore(device({ income: Infinity, expenses: 3000 }), backup({}, { income: 4500, expenses: 2500 }));
    expect(p.undo.map((u) => u[0].field), 'UNPRINTABLE only the unit that survives JSON').toEqual(['expenses']);
    expect(p.counts.settingsChanged, 'UNPRINTABLE both still count as changed').toBe(2);
  });

  it('UNITS — nothing changes: no unit', () => {
    expect(planRestore(device(), backup({}, { income: 4000, expenses: 3000 })).undo).toEqual([]);
  });
});

describe('⭐ Restore — what the screen is told', () => {
  it('⭐ STALE MONTH — this device rolled the month AFTER the backup, and the backup adds a monthly entry to it', () => {
    const mine = month(2, '2026-02-01', T(2));               // rolled 2 days ago
    const theirs = month(2, '2026-02-01', T(10));            // the backup's, older
    const lost = draw('lost', '2026-02-10', T(15));
    const p = planRestore(device({ monthlyLog: [mine] }), backup({ dayLog: [lost], monthlyLog: [theirs] }));
    expect(p.records.entries, 'STALE MONTH this device\'s newer entry stays').toEqual([mine]);
    expect(p.counts.staleMonths, 'STALE MONTH named').toEqual([2]);
  });

  it('STALE MONTH, controls — the backup\'s month is the newer one; the entry is journal-only; the device has no month', () => {
    const lost = draw('lost', '2026-02-10', T(15));
    const newerInBackup = planRestore(device({ monthlyLog: [month(2, '2026-02-01', T(20))] }), backup({ dayLog: [lost], monthlyLog: [month(2, '2026-02-01', T(10))] }));
    expect(newerInBackup.counts.staleMonths, 'the backup\'s month wins: it counts the entry').toEqual([]);
    const journalOnly = planRestore(device({ monthlyLog: [month(2, '2026-02-01', T(2))] }), backup({ dayLog: [coldMove('c', '2026-02-10', T(15))] }));
    expect(journalOnly.counts.staleMonths, 'a cold move feeds no month').toEqual([]);
    const none = planRestore(device(), backup({ dayLog: [lost] }));
    expect(none.counts.staleMonths, 'no month of this device\'s to be stale').toEqual([]);
  });

  it('⭐ STALE MONTH, THE OTHER WAY — the month is the backup\'s, rolled there later: its totals can\'t count what only this device holds — logged here, corrected here since, or deleted there and staying (v1.10)', () => {
    const shared = draw('s', '2026-02-05', T(30), 300), wrong = draw('w', '2026-02-06', T(30), 640);
    const there = month(2, '2026-02-01', T(8)), stale = (here: DayEvent[], fileDays: DayEvent[] = [shared], over: Partial<PlanBackup['plan']['records']> = {}, monthly = [month(2, '2026-02-01', T(20))]) =>
      planRestore(device({ dayLog: here, monthlyLog: monthly }), backup({ dayLog: fileDays, monthlyLog: [there], ...over })).counts.staleMonths;
    expect(stale([shared, wrong], [shared], { deletedDayEvents: { w: T(9) } }), 'THE OTHER WAY deleted there, staying here').toEqual([2]);
    expect(stale([shared, draw('mine', '2026-02-07', T(12))]), 'THE OTHER WAY logged here only').toEqual([2]);
    expect(stale([{ ...shared, ts: T(9), amount: 350 } as DayEvent]), 'THE OTHER WAY corrected here').toEqual([2]);
    expect(stale([shared, wrong], [shared], {}, []), 'THE OTHER WAY a month this device had not').toEqual([2]);
    expect(stale([shared]), 'THE OTHER WAY nothing of its own').toEqual([]);
    expect(stale([shared, coldMove('cold', '2026-02-08', T(12))]), 'THE OTHER WAY journal-only').toEqual([]);
    expect(stale([shared, wrong], [shared], { deletedDayEvents: { w: T(9) } }, [month(2, '2026-02-01', T(7))]), 'THE OTHER WAY this device\'s month is the newer').toEqual([]);
  });

  it('⭐ START DATE — named when a device in use gets another start date; not on a device with nothing of its own', () => {
    const b = backup({}, { advisorStartDate: '2025-06-01' });
    expect(planRestore(device(), b).counts.startDate).toEqual({ from: START, to: '2025-06-01' });
    expect(planRestore(device({ planLoaded: false }), b).counts.startDate).toBeNull();
    // A device with no key never "loads a plan" (that is the sync's word): it is in use by its journal.
    expect(planRestore(device({ planLoaded: false, dayLog: [draw('a', '2026-02-03', T(20))] }), b).counts.startDate, 'START DATE no key, a journal').toEqual({ from: START, to: '2025-06-01' });
    expect(planRestore(device(), backup({}, { advisorStartDate: START })).counts.startDate).toBeNull();
  });

  it('⭐ NO OVERLAP — asked only of what the backup could have held; a month dated otherwise is not a shared one', () => {
    const mine = draw('mine', '2026-02-03', T(20)), theirs = draw('theirs', '2025-02-03', T(300));   // the backup was made 5 days ago
    expect(planRestore(device({ dayLog: [mine] }), backup({ dayLog: [theirs] })).counts.noOverlap).toBe(true);
    expect(planRestore(device({ dayLog: [mine] }), backup({ dayLog: [mine, theirs] })).counts.noOverlap, 'one shared entry').toBe(false);
    expect(planRestore(device(), backup({ dayLog: [theirs] })).counts.noOverlap, 'an empty device').toBe(false);
    const p = planRestore(device({ monthlyLog: [month(3, '2026-03-01', T(40))] }), backup({ monthlyLog: [month(3, '2025-03-01', T(400))] }, { advisorStartDate: '2025-01-01' }));
    expect(p.counts.noOverlap, 'the same number, another calendar month, under another start date').toBe(true);
    expect(planRestore(device({ monthlyLog: [month(3, '2026-03-01', T(40))] }), backup({ monthlyLog: [month(3, '2026-03-01', T(41))] })).counts.noOverlap, 'months alone, one shared').toBe(false);
  });

  it('⭐ NOT THIS PLAN — another plan whose months line up is still another plan: where both hold entries, the entries are the evidence', () => {
    // Measured on v1.1: two plans that start in the same month share every month NUMBER, so the warning never showed.
    const mine = draw('mine', '2026-02-03', T(20)), theirs = draw('theirs', '2026-02-04', T(21));
    const p = planRestore(device({ dayLog: [mine], monthlyLog: [month(2, '2026-02-01', T(20))] }), backup({ dayLog: [theirs], monthlyLog: [month(2, '2026-02-01', T(21))] }));
    expect(p.counts.months.updated + p.counts.months.already, 'NOT THIS PLAN premise: the month IS shared by number').toBe(1);
    expect(p.counts.noOverlap, 'NOT THIS PLAN warned all the same').toBe(true);
  });

  it('⭐ LOGGED SINCE — a device whose every entry is newer than the backup shares nothing with it and is NOT warned: the backup could not have held them', () => {
    // Measured on v1.1: a new device that logged one entry today was told its own backup was not from this plan.
    const today = draw('today', '2026-12-16', T(0)), rolled = month(12, '2026-12-01', T(0));
    const file = backup({ dayLog: [draw('a', '2026-02-03', T(20))], monthlyLog: [month(2, '2026-02-01', T(20))] });
    expect(planRestore(device({ planLoaded: false, dayLog: [today], monthlyLog: [rolled] }), file).counts.noOverlap, 'LOGGED SINCE').toBe(false);
    // An entry EDITED since the backup but first logged before it could have been in it: `at` is when it was first logged.
    const editedSince = { ...draw('older', '2026-02-09', T(1)), at: T(30) } as DayEvent;
    expect(planRestore(device({ dayLog: [editedSince] }), file).counts.noOverlap, 'LOGGED SINCE an old entry edited since still asks').toBe(true);
  });

  it('⭐ A NOTE IS EVIDENCE — a device that deleted the backup\'s entries still knows them; an empty backup never warns', () => {
    const mine = draw('mine', '2026-02-03', T(20)), theirs = draw('theirs', '2026-02-04', T(21));
    expect(planRestore(device({ dayLog: [mine], deletedDayEvents: { theirs: T(3) } }), backup({ dayLog: [theirs] })).counts.noOverlap, 'this device\'s note').toBe(false);
    expect(planRestore(device({ dayLog: [mine] }), backup({ dayLog: [theirs], deletedDayEvents: { mine: T(30) } })).counts.noOverlap, 'the file\'s note').toBe(false);
    expect(planRestore(device({ dayLog: [mine], monthlyLog: [month(2, '2026-02-01', T(20))] }), backup()).counts.noOverlap, 'A NOTE IS EVIDENCE an empty backup').toBe(false);
  });

  it('⭐ MONTH NOTES ARE EVIDENCE — either side\'s "deleted" note for a month makes it shared, as a day note does (Claude Code\'s run of v1.2, mutants N3 and N4)', () => {
    const mine = month(2, '2026-02-01', T(20));
    // This device deleted month 4; the backup holds a copy of it: the two know the same month.
    expect(planRestore(device({ monthlyLog: [mine], deletedMonths: { 4: T(8) } }), backup({ monthlyLog: [month(4, '2026-04-01', T(10))] })).counts.noOverlap,
      'MONTH NOTES this device\'s').toBe(false);
    // The backup deleted month 2, which this device holds.
    expect(planRestore(device({ monthlyLog: [mine] }), backup({ monthlyLog: [month(6, '2026-06-01', T(10))], deletedMonths: { 2: T(9) } })).counts.noOverlap,
      'MONTH NOTES the file\'s').toBe(false);
    // Premise: with neither note, the same two journals share nothing, and are warned.
    expect(planRestore(device({ monthlyLog: [mine] }), backup({ monthlyLog: [month(6, '2026-06-01', T(10))] })).counts.noOverlap, 'MONTH NOTES premise').toBe(true);
  });

  it('⭐ A MONTH\'S AGE — a month could be in the backup if it was first logged before it, whenever it was last edited (mutant N2)', () => {
    const editedSince = month(2, '2026-02-01', T(20), { updatedAt: T(1) });   // logged before the backup, edited after it
    expect(planRestore(device({ monthlyLog: [editedSince] }), backup({ monthlyLog: [month(6, '2026-06-01', T(10))] })).counts.noOverlap,
      'A MONTH\'S AGE is its first logging').toBe(true);
  });

  it('⭐ CAN UNDO — the screen promises an Undo only where the restore leaves a record', () => {
    const change = backup({}, { income: 4500 }), entry = draw('a', '2026-02-03', T(20));
    expect(planRestore(device(), change).counts.undoable, 'CAN UNDO in use, a setting changes').toBe(true);
    expect(planRestore(device(), backup({}, { income: 4000 })).counts.undoable, 'CAN UNDO nothing changes').toBe(false);
    expect(planRestore(device({ planLoaded: false }), change).counts.undoable, 'CAN UNDO not in use').toBe(false);
    // No key: `planLoaded` is never set there (it is the sync's word) — in use by its journal, and it can undo.
    expect(planRestore(device({ planLoaded: false, nostrAuthEnabled: false, dayLog: [entry] }), change).counts.undoable, 'CAN UNDO no key, a journal').toBe(true);
    // Signed in, the plan not loaded (5c): its settings may be the seeds — no record, journal or not. A viewer never waits.
    expect(planRestore(device({ planLoaded: false, nostrAuthEnabled: true, dayLog: [entry] }), change).counts.undoable, 'CAN UNDO signed in, the plan not loaded').toBe(false);
    expect(planRestore(device({ planLoaded: true, nostrAuthEnabled: true }), change).counts.undoable, 'CAN UNDO signed in, the plan loaded').toBe(true);
    // The only change is one the record cannot hold (a number JSON cannot carry): nothing to undo, so no promise.
    expect(planRestore(device({ income: Infinity }), change).counts.undoable, 'CAN UNDO only an unprintable unit').toBe(false);
  });

  it('⭐ IN USE — a plan, or anything in the journal: an entry, a month, or a "deleted" note; else the backup simply becomes the device\'s plan', () => {
    expect(planRestore(device({ planLoaded: false }), backup()).counts.inUse).toBe(false);
    expect(planRestore(device({ planLoaded: false, dayLog: [draw('a', '2026-02-03', T(20))] }), backup()).counts.inUse, 'IN USE an entry').toBe(true);
    expect(planRestore(device({ planLoaded: false, monthlyLog: [month(2, '2026-02-01', T(20))] }), backup()).counts.inUse, 'IN USE a month and no entry').toBe(true);
    expect(planRestore(device(), backup()).counts.inUse).toBe(true);
    // A device that deleted all it logged is not a new device: its notes hold the backup's entries back, and the
    // screen must say so — on v1.1 it read "the backup becomes its plan — 1 entry", and gave none.
    const x = draw('x', '2026-02-03', T(20));
    const cleared = planRestore(device({ planLoaded: false, deletedDayEvents: { x: T(4) } }), backup({ dayLog: [x] }, { income: 4500, simpleMode: false }));
    expect([cleared.counts.inUse, cleared.counts.days.stayDeleted, cleared.deletedHere], 'IN USE a note alone').toEqual([true, 1, [x]]);
    expect('simpleMode' in cleared.settings, 'IN USE … so it keeps its look').toBe(false);
    expect(planRestore(device({ planLoaded: false, deletedMonths: { 2: T(4) } }), backup()).counts.inUse, 'IN USE a month\'s note alone').toBe(true);
  });
});

/** A reading as an app from before batch 3 wrote one: both balances, and the liquidation price that was typed then. */
const fullReading = (id: string, date: string, ts: number, strikeBal: number, extra: Record<string, unknown> = {}): DayEvent =>
  ({ id, date, ts, kind: 'balanceReading', reading: { strikeBal, strikeLtv: 0.2, cbBal: strikeBal / 4, cbLiqPrice: 40000 + strikeBal }, ...extra } as DayEvent);

describe('⭐ Restore — a file the journal cannot read, and a month deleted here that gains an entry', () => {
  it('⭐ ONE ID TWICE, ONE UNREADABLE — the restore reads the FIRST copy of an id, as the merge does: a second copy is never merged, offered or brought back; an unreadable first copy refuses the file (Claude Code\'s lead 9)', () => {
    const good = reading('r', '2026-03-05', T(12), 6000);
    const bad = { id: 'r', date: '2026-03-05', ts: T(6), kind: 'balanceReading', reading: { strikeBal: 'six thousand', strikeLtv: 0.2 } } as unknown as DayEvent;
    const dev = (notes: Record<string, number> = {}) => device({ dayLog: [draw('d', '2026-03-01', T(20))], deletedDayEvents: notes });
    // the readable copy first: the unreadable second copy is in no part of the result
    const first = planRestore(dev(), backup({ dayLog: [good, bad] }));
    expect([first.counts.unreadable, first.records.dayLog.filter((e) => e.id === 'r').map(unreadableEntry)], 'ONE ID TWICE good first: not refused, and the copy merged is the readable one').toEqual([0, [false]]);
    const offered = planRestore(dev({ r: T(1) }), backup({ dayLog: [good, bad] }));
    expect([offered.counts.unreadable, offered.deletedHere.map(unreadableEntry)], 'ONE ID TWICE good first, deleted here: the copy offered is the readable one').toEqual([0, [false]]);
    // the unreadable copy first: refused, whatever follows it
    expect([planRestore(dev(), backup({ dayLog: [bad, good] })).counts.unreadable, planRestore(dev({ r: T(1) }), backup({ dayLog: [bad, good] })).counts.unreadable], 'ONE ID TWICE bad first: refused').toEqual([1, 1]);
  });

  it('⭐ UNREADABLE — a balance reading with no reading is counted, not merged, and nothing throws (Claude Code\'s run of v1.2, Minor 6)', () => {
    const broken = { id: 'b', date: '2026-03-05', ts: T(6), kind: 'balanceReading' } as unknown as DayEvent;
    const mine = fullReading('mine', '2026-03-01', T(10), 6000);
    const dev = device({ dayLog: [mine], advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-01' });
    expect(planRestore(dev, backup({ dayLog: [broken] }, { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-06' })).counts.unreadable, 'UNREADABLE merged').toBe(1);
    // …and where this device's note holds it back (the bring-back would put it in the journal)
    expect(planRestore(device({ deletedDayEvents: { b: T(2) } }), backup({ dayLog: [broken] })).counts.unreadable, 'UNREADABLE held back').toBe(1);
    expect(planRestore(dev, backup({ dayLog: [mine] })).counts.unreadable, 'UNREADABLE a readable file').toBe(0);
  });

  it('⭐ UNREADABLE SHAPES — an entry whose figure the journal does arithmetic on is not a number is refused: each shape, merged or held back (Claude Code\'s run of v1.4, M-1)', () => {
    const base = { id: 'b', date: '2026-03-05', ts: T(6) };
    const good = { strikeBal: 5000, strikeLtv: 0.2 };
    const shapes: [string, Record<string, unknown>][] = [
      ['a reading that is null', { ...base, kind: 'balanceReading', reading: null }],
      ['a reading that is a list', { ...base, kind: 'balanceReading', reading: [] }],
      ['a reading of {}', { ...base, kind: 'balanceReading', reading: {} }],
      ['Strike\'s balance as text', { ...base, kind: 'balanceReading', reading: { ...good, strikeBal: '5000' } }],
      ['Strike\'s balance blank', { ...base, kind: 'balanceReading', reading: { ...good, strikeBal: null } }],
      ['Strike\'s balance not finite', { ...base, kind: 'balanceReading', reading: { ...good, strikeBal: Infinity } }],
      ['no LTV for Strike', { ...base, kind: 'balanceReading', reading: { strikeBal: 5000 } }],
      ['Strike\'s LTV as text', { ...base, kind: 'balanceReading', reading: { ...good, strikeLtv: '0.2' } }],
      ['Strike\'s collateral as text', { ...base, kind: 'balanceReading', reading: { ...good, strikeCollateral: '1.5' } }],
      ['Coinbase\'s balance blank', { ...base, kind: 'balanceReading', reading: { ...good, cbBal: null } }],
      ['Coinbase\'s collateral not finite', { ...base, kind: 'balanceReading', reading: { ...good, cbCollateral: Infinity } }],
      ['Coinbase\'s liquidation price as text', { ...base, kind: 'balanceReading', reading: { ...good, cbLiqPrice: '40000' } }],
      ['Coinbase\'s LTV as text', { ...base, kind: 'balanceReading', reading: { ...good, cbLtv: '0.3' } }],
      ['a price as text', { ...base, kind: 'balanceReading', reading: { ...good, price: '90000' } }],
      ['a collateral reading as text', { ...base, kind: 'cbCollateralReading', cbCollateral: '1.5' }],
      ['a collateral reading not finite', { ...base, kind: 'cbCollateralReading', cbCollateral: Infinity }],
      ['a collateral reading with none', { ...base, kind: 'cbCollateralReading' }],
      ['a draw with no amount', { ...base, kind: 'draw' }],
      ['a paydown\'s amount as text', { ...base, kind: 'paydown', amount: '120' }],
      ['a minimum payment blank', { ...base, kind: 'minPayment', amount: null }],
      ['a buy with no amount', { ...base, kind: 'buy', usd: 100 }],
      ['a buy\'s dollars as text', { ...base, kind: 'buy', amount: 0.01, usd: '100' }],
      ['a deposit not finite', { ...base, kind: 'deposit', amount: Infinity, target: 'strike' }],
      ['a withdrawal with no amount', { ...base, kind: 'withdraw', target: 'cold' }],
      ['a stamp that is not finite', { ...base, ts: Infinity, kind: 'draw', amount: 10 }],
      ['a date that is text', { ...base, date: 'abc', kind: 'balanceReading', reading: good }],
      ['a date that is no day (a 13th month)', { ...base, date: '2026-13-45', kind: 'draw', amount: 10 }],
      ['a date that is no day (29 February of a common year)', { ...base, date: '2026-02-29', kind: 'draw', amount: 10 }],
      ['a date with a time after it', { ...base, date: '2026-03-05T10:00:00.000Z', kind: 'draw', amount: 10 }],
    ];
    const mine = fullReading('mine', '2026-03-01', T(10), 6000);
    for (const [name, entry] of shapes) {
      const e = entry as unknown as DayEvent;
      expect(unreadableEntry(e), `UNREADABLE SHAPES ${name}`).toBe(true);
      expect(planRestore(device({ dayLog: [mine] }), backup({ dayLog: [mine, e] })).counts.unreadable, `UNREADABLE SHAPES ${name}, merged`).toBe(1);
      expect(planRestore(device({ deletedDayEvents: { b: T(2) } }), backup({ dayLog: [e] })).counts.unreadable, `UNREADABLE SHAPES ${name}, held back by a note`).toBe(1);
    }
    expect(shapes.length, 'UNREADABLE SHAPES non-vacuity').toBe(29);
  });

  it('⭐ READABLE — what the app\'s own file can hold is never refused: a blank LTV or price (∞ and NaN print as null), a buy with no dollars, a leap day, every kind as the app writes it', () => {
    const base = { date: '2026-03-05', ts: T(6) };
    const fine: Record<string, unknown>[] = [
      { ...base, id: 'r1', kind: 'balanceReading', reading: { strikeBal: 5000, strikeLtv: null } },                       // debt, no collateral: ∞
      { ...base, id: 'r2', kind: 'balanceReading', reading: { strikeBal: 0, strikeLtv: 0, cbBal: 100, cbLtv: null, cbCollateral: 0, price: null } },
      { ...base, id: 'r3', kind: 'balanceReading', reading: { strikeBal: 5000, strikeLtv: Infinity, strikeCollateral: 1.5, cbBal: 0, cbLtv: 0.3, cbCollateral: 2, cbLiqPrice: 41000, price: 90000 } },
      { ...base, id: 'r4', kind: 'balanceReading', at: T(8), reading: { strikeBal: 5000, strikeLtv: 0.2 } },
      { ...base, id: 'd1', kind: 'draw', amount: 0 }, { ...base, id: 'd2', kind: 'draw', amount: 250, target: 'cb', fee: 5 },
      { ...base, id: 'p1', kind: 'paydown', amount: 120 }, { ...base, id: 'm1', kind: 'minPayment', amount: 35 },
      { ...base, id: 'b1', kind: 'buy', amount: 0.01 }, { ...base, id: 'b2', kind: 'buy', amount: 0.01, usd: null }, { ...base, id: 'b3', kind: 'buy', amount: 0.01, usd: 900 },
      { ...base, id: 'w1', kind: 'withdraw', amount: 0.5, target: 'cold' }, { ...base, id: 'x1', kind: 'deposit', amount: 0.5, target: 'strike' },
      { ...base, id: 'c1', kind: 'cbCollateralReading', cbCollateral: 0 },
      { ...base, id: 'l1', date: '2028-02-29', kind: 'draw', amount: 5 },   // a leap day is a day
      // wrong, not unreadable (the validator's to refuse, on the backlog): an amount below zero breaks nothing and the
      // Journal can delete it; a real day still to come is what a device with its clock ahead writes
      { ...base, id: 'n1', kind: 'draw', amount: -5 }, { ...base, id: 'n2', date: '9999-12-31', kind: 'draw', amount: 5 },
    ];
    for (const entry of fine) expect(unreadableEntry(entry as unknown as DayEvent), `READABLE ${String(entry.id)}`).toBe(false);
    const p = planRestore(device({ dayLog: [draw('mine', '2026-02-03', T(20))] }), backup({ dayLog: fine as unknown as DayEvent[] }));
    expect([p.counts.unreadable, p.counts.days.broughtBack], 'READABLE all of them come back').toEqual([0, fine.length]);
  });

  it('⭐ A DELETED MONTH GAINS AN ENTRY — counted in no month until its next edit, and the last step says so (Minor 3)', () => {
    const p = planRestore(device({ deletedMonths: { 3: T(2) }, dayLog: [draw('mine', '2026-02-03', T(20))] }),
      backup({ monthlyLog: [month(3, '2026-03-01', T(10))], dayLog: [draw('march', '2026-03-10', T(12))] }));
    expect(p.counts.months.stayDeleted, 'DELETED MONTH premise: this device\'s note holds the backup\'s month back').toBe(1);
    expect(p.counts.staleMonths, 'A DELETED MONTH GAINS AN ENTRY').toEqual([3]);
    expect([p.counts.staleDeleted, p.deletedMonthsHere], 'A DELETED MONTH GAINS AN ENTRY named as deleted, for the last step\'s words').toEqual([[3], [3]]);
    // …a month this device HOLDS that gains an entry is stale and not "deleted"
    const held = planRestore(device({ monthlyLog: [month(3, '2026-03-01', T(30))], dayLog: [draw('mine', '2026-03-03', T(20))] }), backup({ dayLog: [draw('march', '2026-03-10', T(12))] }));
    expect([held.counts.staleMonths, held.counts.staleDeleted], 'A DELETED MONTH GAINS AN ENTRY a held month is not named as deleted').toEqual([[3], []]);
  });
});

// ── The sweep: devices and backups nobody wrote by hand ─────────────────────────────────────────────────────────────
// A seeded generator (mulberry32) over a small pool of ids and months, so every pairing turns up: only here, only in
// the backup, both (either copy newer), deleted here (the note newer or older than the backup's copy), noted in the
// backup, a "deleted" note over 90 days old, the same id twice in a file, a device whose own journal
// holds an entry under its own newer note (no consistent journal does: a pull drops it, and so does this), the same
// month under two dates (the same calendar month, the month before, the month after, another year), start dates the
// same, a month apart either way and a year apart, dated figures either side newer, prefs in the file — and, since
// v1.2 (each a gap Claude Code's run of v1.1 found the sweep never reached): a file entry OLDER than a note past 90
// days (so an old note holds an entry back), an id twice on the DEVICE, a device with months and no entries, a device
// with notes and nothing else, an empty backup, a signed-in device that has not loaded its plan, a month with no date.
// Batch 3: this device's log says what it shows, and every other backup carries its phone's words. (Seeds 1–600: the readings state Strike's balance alone.)
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function baseWorld(seed: number) {
  const r = rng(seed);
  const recent = () => T(1 + Math.floor(r() * 80));
  const pickTs = () => (r() < 0.15 ? T(160 + Math.floor(r() * 40)) : recent());   // some entries are older than any note
  const noteTs = () => (r() < 0.25 ? T(95 + Math.floor(r() * 60)) : recent());   // a quarter of the notes are past the 90 days
  const side = (isFile: boolean) => {
    const dayLog: DayEvent[] = [], deletedDayEvents: Record<string, number> = {};
    const monthlyLog: MonthlyLogEntry[] = [], deletedMonths: Record<number, number> = {};
    for (let i = 0; i < 10; i++) {
      const roll = r(), id = `e${i}`, date = `2026-${String(1 + (i % 6)).padStart(2, '0')}-1${i % 9}`;
      if (roll < 0.5) {
        dayLog.push(i % 4 === 0 ? reading(id, date, pickTs(), 1000 + Math.floor(r() * 9000)) : draw(id, date, pickTs(), 100 + i));
        if (isFile && r() < 0.08) dayLog.push(draw(id, date, pickTs(), 900 + i));                    // the same id twice in a file
        if (!isFile && r() < 0.06) deletedDayEvents[id] = dayLog[dayLog.length - 1].ts + 5;          // an entry under its own newer note
        if (!isFile && r() < 0.06) dayLog.push(draw(id, date, pickTs(), 700 + i));                   // the same id twice on the device
      } else if (roll < 0.7) deletedDayEvents[id] = noteTs();   // deleted: a note and no entry
    }
    for (let n = 1; n <= 6; n++) {
      // Mostly the plan's own month (START's), by either writer's day; sometimes the month before (the old writers), the
      // month after, or another year's.
      const roll = r(), dated = r(), day = r() < 0.4 ? '15' : '01';
      const at = 2026 * 12 + n + (dated < 0.6 ? 0 : dated < 0.78 ? -1 : dated < 0.88 ? 1 : -12);   // an index: year × 12 + month
      // …and now and then a month with no date at all (an old entry; a hand-made file): "can't tell".
      if (roll < 0.5) monthlyLog.push(month(n, dated > 0.97 ? '' : `${Math.floor((at - 1) / 12)}-${String(((at - 1) % 12) + 1).padStart(2, '0')}-${day}`, pickTs()));
      else if (roll < 0.7) deletedMonths[n] = noteTs();
    }
    return { dayLog, deletedDayEvents, monthlyLog, deletedMonths };
  };
  const day = () => (r() < 0.2 ? null : `2026-0${1 + Math.floor(r() * 6)}-10`);
  const blank = r() < 0.06;   // now and then a device with no plan and no journal: the backup becomes its plan
  const none = () => ({ dayLog: [] as DayEvent[], deletedDayEvents: {} as Record<string, number>, monthlyLog: [] as MonthlyLogEntry[], deletedMonths: {} as Record<number, number> });
  const d = blank ? none() : side(false), b = r() < 0.04 ? none() : side(true);   // …and now and then an empty backup
  const shape = r();
  if (!blank && shape < 0.06) { d.dayLog = []; d.deletedDayEvents = {}; }                    // months and no entries
  else if (!blank && shape < 0.12) { d.dayLog = []; d.monthlyLog = []; }                     // notes and nothing else
  const fileStart = r(), devStart = r();
  const planLoaded = blank ? false : r() < 0.8;
  return {
    dev: device({ ...d, planLoaded, nostrAuthEnabled: !planLoaded && r() < 0.4, simpleMode: true, advisorActualBlocBalance: 5100, advisorActualBlocBalanceAsOf: day(),
      advisorStartDate: devStart < 0.85 ? START : '2026-02-01' }),
    bak: backup(b, {
      income: 4000 + Math.floor(r() * 3) * 500, simpleMode: false,
      advisorStartDate: fileStart < 0.55 ? START : fileStart < 0.7 ? '2026-02-01' : fileStart < 0.85 ? '2025-12-01' : '2025-01-01',
      advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: day(),
    }),
  };
}
// v1.3 — seeds 601–900 enrich the same worlds with what Claude Code's run of v1.2 found the sweep never made (its Minor
// 9): every kind of entry, not only draws and readings; an entry edited since it was first logged (`at` ≠ `ts`); a month
// edited since it was logged, and signed off; stamps and an export date ahead of the clock; Coinbase's and cold
// storage's dated pairs; and both balances IN STEP with each side's own newest reading, as the journal keeps them —
// with a reading this device logged after the backup on a day the backup holds one, and one dated ahead (which waits).
const KIND_OF: Record<string, (e: DayEvent) => DayEvent> = {
  e1: (e) => ({ ...e, kind: 'buy', amount: 0.01 } as DayEvent),
  e2: (e) => ({ ...e, kind: 'deposit', amount: 0.02, target: 'cold' } as DayEvent),
  e3: (e) => ({ ...e, kind: 'minPayment', amount: 50 } as DayEvent),
  e5: (e) => ({ ...e, kind: 'cbCollateralReading', cbCollateral: 0.3 } as DayEvent),
  e6: (e) => ({ ...e, kind: 'withdraw', amount: 0.01, target: 'strike' } as DayEvent),
  e7: (e) => ({ ...e, kind: 'paydown', amount: 120 } as DayEvent),
  e9: (e) => ({ ...e, kind: 'deposit', amount: 0.05, target: 'cb' } as DayEvent),
};
/** A side's journal as it reads it: one copy per id (the newest on a device, the first in a file), none under its own newer note. */
const visible = (log: DayEvent[], notes: Record<string, number>, newest: boolean) => {
  const by = new Map<string, DayEvent>();
  for (const e of log) { const seen = by.get(e.id); if (!seen || (newest && e.ts > seen.ts)) by.set(e.id, e); }
  return [...by.values()].filter((e) => !((notes[e.id] ?? 0) > e.ts));
};
function enrich(w: { dev: Dev; bak: PlanBackup }, seed: number) {
  const r = rng(seed * 31 + 7);
  const dev = { ...w.dev }, bak: PlanBackup = { ...w.bak, plan: { settings: { ...w.bak.plan.settings }, records: { ...w.bak.plan.records } } };
  const touch = (log: DayEvent[]) => log.map((e0) => {
    let e = e0.kind === 'balanceReading' ? fullReading(e0.id, e0.date, e0.ts, (e0 as Extract<DayEvent, { kind: 'balanceReading' }>).reading.strikeBal) : (KIND_OF[e0.id] && e0.kind === 'draw' ? KIND_OF[e0.id](e0) : e0);
    if (r() < 0.2) e = { ...e, at: e.ts - (1 + Math.floor(r() * 5)) * H } as DayEvent;   // edited since it was first logged
    if (r() < 0.05) e = { ...e, ts: NOW + (1 + Math.floor(r() * 3)) * DAY } as DayEvent;   // stamped ahead of the clock
    return e;
  });
  const months = (log: MonthlyLogEntry[]) => log.map((m) => ({ ...m, ...(r() < 0.3 ? { confirmed: true } : {}),
    ...(r() < 0.3 ? { updatedAt: (m.loggedAt ?? 0) + (1 + Math.floor(r() * 9)) * H } : {}) }));
  dev.dayLog = touch(dev.dayLog); dev.monthlyLog = months(dev.monthlyLog);
  bak.plan.records.dayLog = touch(bak.plan.records.dayLog as DayEvent[]); bak.plan.records.monthlyLog = months(bak.plan.records.monthlyLog as MonthlyLogEntry[]);
  const inUseDev = dev.planLoaded || dev.dayLog.length + dev.monthlyLog.length > 0;
  if (inUseDev && r() < 0.45) dev.dayLog = [...dev.dayLog, fullReading('xd', '2026-05-14', NOW - H, 7100)];          // logged after the backup, on a day it holds e4
  if (inUseDev && r() < 0.15) dev.dayLog = [...dev.dayLog, fullReading('xa', '2099-01-10', NOW - 2 * H, 7300)];      // dated ahead
  if (r() < 0.3) bak.plan.records.dayLog = [...(bak.plan.records.dayLog as DayEvent[]), fullReading('xf', '2026-05-14', NOW - 6 * H, 6900)];
  if (r() < 0.1) bak.exportedAt = new Date(NOW + DAY).toISOString();   // a fast clock made it
  // v1.5 — variant D (Claude Code's run of v1.4: the sweep never made v1.4's ground, so none of its worlds caught
  // v1.3's fault): an older reading of the same day on BOTH sides, and the file's newest deleted here. The journal's
  // newest is then a reading the file holds, only not its newest — and the file's figures rest on a reading that
  // stays deleted (v1.5's ground). Its own generator, so the worlds above are the worlds they were.
  const d = rng(seed * 131 + 3);
  if (inUseDev && d() < 0.3) {
    const both = fullReading('xo', '2026-05-14', NOW - 9 * H, 6700);
    dev.dayLog = [...dev.dayLog.filter((e) => e.id !== 'xd' && e.id !== 'xa'), both];
    dev.deletedDayEvents = { ...dev.deletedDayEvents, xf: NOW - 2 * H };
    bak.plan.records.dayLog = [...(bak.plan.records.dayLog as DayEvent[]).filter((e) => e.id !== 'xf'), both, fullReading('xf', '2026-05-14', NOW - 6 * H, 6900)];
  }
  // Both balances in step with each side's own newest reading; cold's pair carried as well, and a price typed before batch 3.
  const inStep = (log: DayEvent[], notes: Record<string, number>, newest: boolean) => Object.fromEntries(BALANCE_FIGURES.flatMap((f) => {
    const read = newestReading(visible(log, notes, newest), f, NOW);
    return read ? [[f, read.value], [asOfField(f), read.day]] : [];
  }));
  Object.assign(dev, { cbLoanBalance: 1000, cbLoanBalanceAsOf: '2026-01-05', cbLiquidationPrice: 40000, cbLiquidationPriceAsOf: '2026-01-05',
    coldStorageBtc: 0.9, coldStorageBtcAsOf: r() < 0.2 ? null : T(Math.floor(r() * 60)) }, inStep(dev.dayLog, dev.deletedDayEvents, true));
  Object.assign(bak.plan.settings, { cbLiquidationPrice: 45_000, cbLiquidationPriceAsOf: '2026-05-14', coldStorageBtc: 0.5, ...(r() < 0.8 ? { coldStorageBtcAsOf: T(Math.floor(r() * 60)) - 60_000 } : {}) },
    inStep(bak.plan.records.dayLog as DayEvent[], bak.plan.records.deletedDayEvents, false));
  return { dev, bak };
}
function world(seed: number) {
  const { dev, bak } = seed > 600 ? enrich(baseWorld(seed), seed) : baseWorld(seed);
  if (seed % 2 === 0) bak.plan.words = wordsFor(bak.plan.settings, bak.plan.records.dayLog as DayEvent[], 18);   // …typed in the evening: no two at one moment
  return { dev: { ...dev, planEvents: wordsFor(dev, dev.dayLog) }, bak };
}
const underOwnNote = (dev: Dev, e: DayEvent) => (dev.deletedDayEvents[e.id] ?? 0) > e.ts;
const idx = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));   // a calendar month, as a number
/** The rule, said again here and not read from the code: two dates are ONE month when they share a calendar month, or
 *  are the plan's month for that number (by the start date after the restore) with the month before it — or when
 *  either cannot be read as a date (then nothing says they are two). */
const oneMonth = (a: string, b: string, n: number, startAfter: string) =>
  a === '' || b === '' || idx(a) === idx(b) || (Math.abs(idx(a) - idx(b)) === 1 && Math.max(idx(a), idx(b)) === idx(startAfter) + n - 1);
/** A journal for comparing: the notes' maps by sorted key (a merge writes them in the order it met the ids). */
const journal = (r: { entries: unknown; deletions: Record<string, number>; dayLog: unknown; dayLogDeletions: Record<string, number> }) =>
  JSON.stringify([r.entries, r.dayLog, Object.entries(r.deletions).sort(), Object.entries(r.dayLogDeletions).sort()]);

describe('⭐ Restore — the sweep (900 seeded device × backup pairs)', () => {
  const SEEDS = Array.from({ length: 900 }, (_, i) => i + 1);   // 601–900 enriched (v1.3)

  it('⭐ SUPERSET — every entry and month this device holds is still held after, at its own copy or a newer one of the same', () => {
    for (const seed of SEEDS) {
      const { dev, bak } = world(seed);
      const p = planRestore(dev, bak);
      expect(p.counts.lost, `SUPERSET seed ${seed}: the planner's own check counts a loss`).toBe(0);
      const after = new Map(p.records.dayLog.map((e) => [e.id, e]));
      expect(after.size, `SUPERSET seed ${seed}: an id is in the journal twice`).toBe(p.records.dayLog.length);
      for (const e of dev.dayLog) {
        if (underOwnNote(dev, e)) continue;   // this device's own journal marks it deleted
        const kept = after.get(e.id);
        expect(kept, `SUPERSET seed ${seed}: entry ${e.id} is gone`).toBeDefined();
        expect(kept!.ts, `SUPERSET seed ${seed}: entry ${e.id} went back`).toBeGreaterThanOrEqual(e.ts);
      }
      const monthsAfter = new Map(p.records.entries.map((e) => [e.month, e]));
      const startAfter = bak.plan.settings.advisorStartDate as string;
      for (const e of dev.monthlyLog) {
        const kept = monthsAfter.get(e.month);
        expect(kept, `SUPERSET seed ${seed}: month ${e.month} is gone`).toBeDefined();
        expect(kept!.updatedAt!, `SUPERSET seed ${seed}: month ${e.month} went back`).toBeGreaterThanOrEqual(e.updatedAt!);
        expect(oneMonth(kept!.date, e.date, e.month, startAfter), `SUPERSET seed ${seed}: month ${e.month} became another calendar month (${e.date} → ${kept!.date})`).toBe(true);
      }
    }
  });

  it('⭐ NOTHING INVENTED — every entry after is this device\'s copy or the backup\'s, untouched', () => {
    for (const seed of SEEDS) {
      const { dev, bak } = world(seed);
      const p = planRestore(dev, bak);
      const sources = [...dev.dayLog, ...(bak.plan.records.dayLog as DayEvent[])];
      for (const e of p.records.dayLog) expect(sources.some((s) => sameSetting(s, e)), `NOTHING INVENTED seed ${seed}: ${e.id}`).toBe(true);
      const monthSources = [...dev.monthlyLog, ...(bak.plan.records.monthlyLog as MonthlyLogEntry[])];
      for (const e of p.records.entries) expect(monthSources.some((s) => sameSetting(s, e)), `NOTHING INVENTED seed ${seed}: month ${e.month}`).toBe(true);
    }
  });

  it('⭐ THE COUNTS ADD UP — and the sweep reaches every kind it claims to', () => {
    const reached: Record<string, number> = {
      broughtBack: 0, updated: 0, already: 0, kept: 0, stayDeleted: 0, mBroughtBack: 0, mUpdated: 0, mAlready: 0, mKept: 0, mStayDeleted: 0,
      otherMonth: 0, twoDatesOneMonth: 0, theMonthBefore: 0, aMonthApartOther: 0, startsAMonthApart: 0, startsAYearApart: 0,
      stale: 0, staleDeleted: 0, datedKept: 0, datedGoes: 0, prefsStay: 0, prefsTaken: 0, undo: 0, startChanges: 0,
      noteLeftOut: 0, noteCarried: 0, noteAged: 0, sameIdTwice: 0, underOwnNote: 0, notInUse: 0,
      agedNoteHolds: 0, heldTwice: 0, monthsOnly: 0, notesOnly: 0, emptyBackup: 0, signedInNoPlan: 0, warned: 0, notWarned: 0, noDate: 0,
      rich: 0, newestIsMine: 0, signedOff: 0, editedSince: 0, monthEdited: 0, stampedAhead: 0, exportAhead: 0, otherKinds: 0, coldPair: 0,
      variantD: 0, keptByTheRule: 0, restsOnDeleted: 0, waits: 0, itsWords: 0, noWords: 0, nothingGoesBack: 0,
    };
    const PAIRS = [...APPLY_FIELDS].filter((k) => k.endsWith('AsOf') && APPLY_FIELDS.has(k.slice(0, -4))).map((a) => a.slice(0, -4));
    expect(PAIRS.filter((f) => f !== 'cbLiquidationPrice').sort(), 'COUNTS every dated figure is worked out, but the liquidation price: that one is in no restore').toEqual([...DATED_FIGURES].sort());
    for (const seed of SEEDS) {
      const { dev, bak } = world(seed);
      const p = planRestore(dev, bak, NOW), { records, settings, figures, counts: c, undo, deletedHere } = p;
      const r = bak.plan.records, fileDays = r.dayLog as DayEvent[], fileMonths = r.monthlyLog as MonthlyLogEntry[];
      const after = new Set(records.dayLog.map((e) => e.id)), monthsAfter = new Set(records.entries.map((e) => e.month));
      const held = new Set(dev.dayLog.filter((e) => !underOwnNote(dev, e) && after.has(e.id)).map((e) => e.id)).size, heldMonths = dev.monthlyLog.filter((e) => monthsAfter.has(e.month)).length;
      expect(records.dayLog.length, `COUNTS seed ${seed}: entries after = held + brought back`).toBe(held + c.days.broughtBack);
      expect(c.days.kept + c.days.already + c.days.updated, `COUNTS seed ${seed}: every held entry is counted once`).toBe(held);
      expect(records.entries.length, `COUNTS seed ${seed}: months after = held + brought back`).toBe(heldMonths + c.months.broughtBack);
      expect(c.months.kept + c.months.already + c.months.updated, `COUNTS seed ${seed}: every held month is counted once`).toBe(heldMonths);
      expect('simpleMode' in settings, `COUNTS seed ${seed}: prefs are written only on a device not in use`).toBe(!c.inUse);
      const noPlanYet = dev.nostrAuthEnabled === true && !dev.planLoaded;   // signed in, its plan not loaded (5c)
      const record = { at: NOW, exportedAt: bak.exportedAt, pubkey: null, units: undo, words: p.log.filter((e) => !p.own.includes(e)).map((e) => e.id) };
      const wouldGoBack = undoPutsBack(applied(dev, p), record, NOW);   // the Undo card's own count, on the device after the restore
      expect(c.undoable, `COUNTS seed ${seed}: an Undo is promised where it would put something back, on a device in use that holds its plan`).toBe(c.inUse && wouldGoBack > 0 && !noPlanYet);
      reached.nothingGoesBack += undo.length > 0 && wouldGoBack === 0 ? 1 : 0;
      // What stays deleted is listed, absent from the journal, and its note is this device's own — whatever its age.
      expect(deletedHere.length, `COUNTS seed ${seed}: the list is the count`).toBe(c.days.stayDeleted);
      for (const e of deletedHere) {
        expect(after.has(e.id), `COUNTS seed ${seed}: ${e.id} is listed as deleted and is in the journal`).toBe(false);
        expect(records.dayLogDeletions[e.id], `COUNTS seed ${seed}: ${e.id}'s note is kept`).toBe(dev.deletedDayEvents[e.id]);
        reached.agedNoteHolds += dev.deletedDayEvents[e.id] < T(90) ? 1 : 0;
      }
      // No dated figure is written as a setting; `datedKept` is those the file carries that come out as this device showed them.
      const mine = dev as Record<string, unknown>, theirs = bak.plan.settings, stays = (f: string) => sameSetting([figures[f], figures[`${f}AsOf`]], [mine[f], mine[`${f}AsOf`]]);
      for (const f of PAIRS) expect(f in settings || `${f}AsOf` in settings, `COUNTS seed ${seed}: ${f} written as a setting`).toBe(false);
      if (c.inUse) expect(c.datedKept, `COUNTS seed ${seed}: the figures that stay`).toBe(DATED_FIGURES.filter((f) => f in theirs && stays(f)).length);
      reached.rich += seed > 600 ? 1 : 0;
      // The rule's own work, reached: a balance that stays though the file dates its own no earlier, and one of the file's that rests on a reading deleted
      // here and held in no other copy.
      for (const f of BALANCE_FIGURES) {
        const a = asOfField(f), day = (side: Record<string, unknown>) => (side[a] as string | null) ?? '';
        if (!c.inUse || !(f in theirs)) continue;
        reached.keptByTheRule += stays(f) && day(theirs) >= day(mine) ? 1 : 0;
        const rests = (e: DayEvent) => e.kind === 'balanceReading' && e.date === theirs[a] && (e.reading as Record<string, unknown>)[READS[f]] === theirs[f];
        const orphaned = deletedHere.some(rests) && !records.dayLog.some(rests);
        reached.restsOnDeleted += orphaned ? 1 : 0;
        // …and such a balance never comes out as the file has it: it is another's, or the last figure with no date.
        if (orphaned) expect([figures[f], figures[a]], `COUNTS seed ${seed}: ${f} rests on a reading that stays deleted, and comes out dated by it`).not.toEqual([theirs[f], theirs[a]]);
      }
      reached.variantD += seed > 600 && deletedHere.some((e) => e.id === 'xf') ? 1 : 0;
      const newest = newestReading(records.dayLog, 'advisorActualBlocBalance', NOW)?.id;
      reached.newestIsMine += c.inUse && newest === 'xd' ? 1 : 0; reached.waits += records.dayLog.some((e) => e.id === 'xa') && newest !== 'xa' ? 1 : 0;
      reached.itsWords += bak.plan.words ? 1 : 0; reached.noWords += bak.plan.words ? 0 : 1;
      reached.signedOff += [...dev.monthlyLog, ...(r.monthlyLog as MonthlyLogEntry[])].filter((m) => m.confirmed).length;
      reached.editedSince += [...dev.dayLog, ...fileDays].filter((e) => e.at !== undefined && e.at !== e.ts).length;
      reached.monthEdited += [...dev.monthlyLog, ...(r.monthlyLog as MonthlyLogEntry[])].filter((m) => m.updatedAt !== m.loggedAt).length;
      reached.stampedAhead += [...dev.dayLog, ...fileDays].filter((e) => e.ts > NOW).length;
      reached.exportAhead += Date.parse(bak.exportedAt) > NOW ? 1 : 0;
      reached.otherKinds += fileDays.filter((e) => e.kind !== 'draw' && e.kind !== 'balanceReading').length;
      reached.coldPair += 'coldStorageBtc' in bak.plan.settings && c.inUse ? 1 : 0;
      reached.heldTwice += dev.dayLog.length - new Set(dev.dayLog.map((e) => e.id)).size;
      reached.monthsOnly += dev.dayLog.length === 0 && Object.keys(dev.deletedDayEvents).length === 0 && dev.monthlyLog.length > 0 ? 1 : 0;
      reached.notesOnly += dev.dayLog.length + dev.monthlyLog.length === 0 && c.inUse && !dev.planLoaded ? 1 : 0;
      reached.emptyBackup += fileDays.length + fileMonths.length + Object.keys(r.deletedDayEvents).length + Object.keys(r.deletedMonths).length === 0 ? 1 : 0;
      reached.signedInNoPlan += noPlanYet && undo.length > 0 ? 1 : 0;
      reached.warned += c.noOverlap ? 1 : 0; reached.notWarned += c.noOverlap ? 0 : 1;
      reached.noDate += fileMonths.filter((b) => dev.monthlyLog.some((l) => l.month === b.month && (l.date === '' || b.date === ''))).length;
      if (fileDays.length + fileMonths.length + Object.keys(r.deletedDayEvents).length + Object.keys(r.deletedMonths).length === 0) expect(c.noOverlap, `COUNTS seed ${seed}: an empty backup warns`).toBe(false);
      reached.broughtBack += c.days.broughtBack; reached.updated += c.days.updated; reached.already += c.days.already; reached.kept += c.days.kept;
      reached.stayDeleted += c.days.stayDeleted; reached.mBroughtBack += c.months.broughtBack; reached.mUpdated += c.months.updated;
      reached.mAlready += c.months.already; reached.mKept += c.months.kept; reached.mStayDeleted += c.months.stayDeleted;
      // Two ways a month is named stale, counted apart so neither hides the other: a month this device holds, and (v1.3)
      // a month this device deleted that gains an entry.
      const holdsMonth = (n: number) => dev.monthlyLog.some((m) => m.month === n && !((dev.deletedMonths[n] ?? 0) > (m.updatedAt ?? m.loggedAt ?? 0)));
      reached.otherMonth += c.months.otherMonth; reached.stale += c.staleMonths.filter(holdsMonth).length;
      reached.staleDeleted += c.staleMonths.filter((n) => !holdsMonth(n)).length; reached.datedKept += c.datedKept;
      reached.datedGoes += c.datedKept === 0 && figures.advisorActualBlocBalance === 5000 ? 1 : 0;
      reached.prefsStay += c.inUse ? 1 : 0; reached.prefsTaken += c.inUse ? 0 : 1; reached.notInUse += c.inUse ? 0 : 1;
      reached.undo += undo.length; reached.startChanges += c.startDate ? 1 : 0;
      reached.twoDatesOneMonth += fileMonths.filter((b) => dev.monthlyLog.some((l) => l.month === b.month && l.date !== b.date)).length - c.months.otherMonth;
      const startAfter = bak.plan.settings.advisorStartDate as string;
      const aMonthApart = fileMonths.filter((b) => dev.monthlyLog.some((l) => l.month === b.month && Math.abs(idx(l.date) - idx(b.date)) === 1));
      const tolerated = aMonthApart.filter((b) => dev.monthlyLog.some((l) => l.month === b.month && oneMonth(l.date, b.date, b.month, startAfter))).length;
      reached.theMonthBefore += tolerated; reached.aMonthApartOther += aMonthApart.length - tolerated;
      const startsApart = Math.abs(idx(startAfter) - idx(dev.advisorStartDate));
      reached.startsAMonthApart += startsApart === 1 ? 1 : 0; reached.startsAYearApart += startsApart >= 12 ? 1 : 0;
      // The count the screen shows is the rule's own: every held month the file dates otherwise is `otherMonth`, and no other.
      expect(c.months.otherMonth, `COUNTS seed ${seed}: months dated otherwise`).toBe(fileMonths.filter((b, i) => fileMonths.findIndex((x) => x.month === b.month) === i
        && dev.monthlyLog.some((l) => l.month === b.month && !oneMonth(l.date, b.date, b.month, startAfter))).length);
      const heldIds = new Set(dev.dayLog.map((e) => e.id));
      reached.noteLeftOut += Object.keys(r.deletedDayEvents).filter((id) => heldIds.has(id)).length;
      reached.noteCarried += Object.keys(r.deletedDayEvents).filter((id) => !heldIds.has(id) && id in records.dayLogDeletions).length;
      reached.noteAged += [...Object.values(r.deletedDayEvents), ...Object.values(dev.deletedDayEvents)].filter((t) => t < T(90)).length;
      reached.sameIdTwice += fileDays.length - new Set(fileDays.map((e) => e.id)).size;
      reached.underOwnNote += dev.dayLog.filter((e) => underOwnNote(dev, e)).length;
    }
    for (const [kind, n] of Object.entries(reached)) expect(n, `NON-VACUITY: the sweep never reached "${kind}"`).toBeGreaterThan(0);
    // The rule's own grounds, exactly (v1.6): "above 0" would pass on a single world (Claude Code's lead 8).
    expect([reached.variantD, reached.keptByTheRule, reached.restsOnDeleted, reached.waits, reached.nothingGoesBack], 'NON-VACUITY: the rule\'s grounds, counted').toEqual([87, 296, 192, 30, 84]);
  });

  it('⭐ TWICE IS ONCE — the same backup restored again brings back nothing, updates nothing and changes no setting', () => {
    for (const seed of SEEDS) {
      const { dev, bak } = world(seed);
      const first = planRestore(dev, bak);
      const second = planRestore(applied(dev, first), bak);
      expect(second.counts.days.broughtBack + second.counts.days.updated + second.counts.months.broughtBack + second.counts.months.updated, `TWICE seed ${seed}`).toBe(0);
      expect(second.counts.settingsChanged, `TWICE seed ${seed}: settings`).toBe(0);
      expect(journal(second.records), `TWICE seed ${seed}: the journal`).toBe(journal(first.records));
      // …and the screen says the same of what stays deleted, and of the dated figures.
      expect([second.counts.days.stayDeleted, second.counts.months.stayDeleted], `TWICE seed ${seed}: what stays deleted`).toEqual([first.counts.days.stayDeleted, first.counts.months.stayDeleted]);
      expect(second.counts.lost, `TWICE seed ${seed}: lost`).toBe(0);
    }
  });

  it('⭐ NEXT ENTRY KEEPS IT — the journal\'s next action moves no balance after the restore: it is what the journal and the log give from the start (Medium A)', () => {
    let mine = 0;
    for (const seed of SEEDS) {
      const { dev, bak } = world(seed);
      const p = planRestore(dev, bak, NOW), after = applied(dev, p);
      expect(nextEntryMoves(after, NOW), `NEXT ENTRY seed ${seed}`).toEqual([]);
      mine += p.counts.inUse && newestReading(p.records.dayLog, 'advisorActualBlocBalance', NOW)?.id === 'xd' ? 1 : 0;
    }
    expect(mine, 'NEXT ENTRY non-vacuity: seeds where this device\'s own reading is the newest').toBeGreaterThan(30);
  });

  it('⭐ EMPTY DEVICE — no plan loaded, nothing logged: the journal is the backup\'s as a pull\'s merge holds it, the settings the file\'s, key for key, and each balance what its phone showed; one typed here for a later day stays', () => {
    /** What the backup's phone shows of a balance, worked out again here: the later of its newest reading and what was typed on it (that evening; a file from before batch 3: at that day's end). */
    const itsPhone = (bak: PlanBackup, f: BalanceFigure): [unknown, unknown] => {
      const { settings, records: r, words } = bak.plan, day = settings[asOfField(f)] as string | null | undefined;
      const said = visible(r.dayLog as DayEvent[], r.deletedDayEvents, false).flatMap((e) => (e.kind === 'balanceReading' && (e.reading as Record<string, unknown>)[READS[f]] !== undefined
        ? [{ day: e.date, at: e.at ?? e.ts, value: (e.reading as Record<string, unknown>)[READS[f]] }] : []));
      const read = said.some((x) => x.day === day && x.value === settings[f]);
      if (day && !read) said.push({ day, at: words ? new Date(`${day}T18:00:00`).getTime() : endOf(+day.slice(0, 4), +day.slice(5, 7), +day.slice(8)), value: settings[f] });
      const last = said.sort((x, y) => (x.day === y.day ? x.at - y.at : x.day < y.day ? -1 : 1)).pop();
      return last ? [last.value, last.day] : [settings[f], null];
    };
    let typed = 0, read = 0, undated = 0;
    for (const seed of SEEDS) {
      const { bak } = world(seed);
      const r = bak.plan.records;
      // …its own layout too is the backup's: the backup becomes its plan. A balance typed here since is a later word than the file's, and stays.
      const typedHere = device({ planLoaded: false, simpleMode: true, advisorActualBlocBalance: 7, advisorActualBlocBalanceAsOf: '2026-12-01' }), p = planRestore(typedHere, bak, NOW);
      const alone = mergeRecords({ entries: [], deletions: {}, dayLog: [], dayLogDeletions: {} },
        { entries: r.monthlyLog as MonthlyLogEntry[], deletions: r.deletedMonths, dayLog: r.dayLog as DayEvent[], dayLogDeletions: r.deletedDayEvents }, { preferLocalOnTie: true });
      expect(journal(p.records), `EMPTY DEVICE seed ${seed}: the journal`).toBe(journal(alone));
      expect(p.settings, `EMPTY DEVICE seed ${seed}: the settings`).toEqual(Object.fromEntries(Object.entries(bak.plan.settings).filter(([k]) => !/^(advisorActualBlocBalance|cbLoanBalance|coldStorageBtc|cbLiquidationPrice)(AsOf)?$/.test(k))));
      expect(p.counts.inUse).toBe(false);
      expect([p.figures.advisorActualBlocBalance, p.figures.advisorActualBlocBalanceAsOf], `EMPTY DEVICE seed ${seed}: typed here for a later day`).toEqual([7, '2026-12-01']);
      const fresh = planRestore(device({ planLoaded: false, advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null }), bak, NOW).figures;
      for (const f of BALANCE_FIGURES) {
        const is = f in bak.plan.settings || f === 'advisorActualBlocBalance' ? itsPhone(bak, f) : [SEED_CB, null];
        expect([fresh[f], fresh[asOfField(f)]], `EMPTY DEVICE seed ${seed}: ${f}`).toEqual(is);
        if (is[1] === null) undated++; else if (is[0] === 5000) typed++; else read++;
      }
    }
    expect([typed, read, undated].every((n) => n > 50), `EMPTY DEVICE non-vacuity: typed ${typed}, read ${read}, neither ${undated}`).toBe(true);
  });
});
