// Restore (BL74, call 1; spec `pbloc-spec-restore-v1`) — `planRestore`, the PURE account of what a restore does to a
// device: its rules R1–R5, the counts the Restore screen shows, and a seeded sweep that holds the rules over devices and
// backups nobody wrote by hand. Each ⭐ names the rule it pins; the spec's Appendix P lists the planted bug that turns it
// red. ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi } from 'vitest';
import { planRestore, sameSetting, latestReading, unreadableEntry, saidAt, type RestoreDevice, type RestorePlan } from '../restorePlan';
import { deriveReadingAnchors } from '../../../simulation/logUtils';
import { mergeRecords } from '../../../simulation/mergeRecords';
import { APPLY_FIELDS } from '../../../store/settingsFields';
import { CURRENT_STORE_VERSION } from '../../storeVersion';
import type { PlanBackup } from '../exportPlan';
import type { DayEvent, MonthlyLogEntry } from '../../../simulation/types';
import type { PlanEvent } from '../../planEvents/types';
import { toLocalISO } from '../../../utils/format';

const DAY = 86_400_000;
const NOW = Date.now();
const T = (daysAgo: number) => NOW - daysAgo * DAY;   // inside the 90 days a "deleted" note lasts, unless a test says otherwise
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
const device = (over: Partial<Dev> = {}): Dev => ({
  planLoaded: true, advisorStartDate: START, monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {}, planEvents: [],
  income: 4000, expenses: 3000,
  advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01',
  cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null,
  ...over,
});
const endOf = (y: number, m: number, d: number) => new Date(y, m - 1, d + 1).getTime() - 1;   // this device's own midnight, less a millisecond
const backup = (records: Partial<PlanBackup['plan']['records']> = {}, settings: Record<string, unknown> = {}): PlanBackup => ({
  format: 'personal-bloc-plan-backup', schemaVersion: 1, storeVersion: CURRENT_STORE_VERSION, exportedAt: new Date(T(5)).toISOString(),
  plan: { settings, records: { monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {}, ...records } },
});
const ids = (log: DayEvent[]) => log.map((e) => e.id).sort();
/** The device as it is after a restore — the plan applied the way the store applies it. */
const applied = (dev: Dev, p: RestorePlan): Dev => ({ ...dev, ...p.settings, planLoaded: true,
  monthlyLog: p.records.entries, deletedMonths: p.records.deletions, dayLog: p.records.dayLog, deletedDayEvents: p.records.dayLogDeletions });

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

  it('⭐ OLD NOTE HOLDS — a "deleted" note this device still holds past its 90 days holds the entry back, and is KEPT: the same file again answers the same', () => {
    // Measured on v1.1: restore one left the entry deleted and dropped the note (the merge drops a note past 90 days
    // from its result); restore two then brought the entry back — "twice is once" failed.
    const old = draw('x', '2025-06-03', T(200)), oldMonth = month(2, '2025-06-01', T(200));
    const dev = device({ dayLog: [draw('k', '2026-02-05', T(19))], deletedDayEvents: { x: T(100) }, deletedMonths: { 2: T(100) } });
    const file = backup({ dayLog: [old], monthlyLog: [oldMonth] });
    // PREMISE — the plain merge holds the entry back and drops the note.
    const plain = mergeRecords({ entries: [], deletions: dev.deletedMonths, dayLog: dev.dayLog, dayLogDeletions: dev.deletedDayEvents },
      { entries: [oldMonth], deletions: {}, dayLog: [old], dayLogDeletions: {} }, { preferLocalOnTie: true });
    expect([ids(plain.dayLog), plain.dayLogDeletions, plain.deletions], 'OLD NOTE HOLDS premise: held back, both notes dropped').toEqual([['k'], {}, {}]);
    const first = planRestore(dev, file);
    expect(ids(first.records.dayLog), 'OLD NOTE HOLDS the entry stays deleted').toEqual(['k']);
    expect(first.records.dayLogDeletions, 'OLD NOTE HOLDS the note is kept, at its own stamp').toEqual({ x: T(100) });
    expect(first.records.deletions, 'OLD NOTE HOLDS the month\'s note too').toEqual({ 2: T(100) });
    expect([first.counts.days.stayDeleted, first.counts.months.stayDeleted]).toEqual([1, 1]);
    const second = planRestore(applied(dev, first), file);
    expect(ids(second.records.dayLog), 'OLD NOTE HOLDS again: still deleted').toEqual(['k']);
    expect(second.counts.days, 'OLD NOTE HOLDS again: the same answer').toEqual(first.counts.days);
    expect(second.counts.months).toEqual(first.counts.months);
    // CONTROL — an old note for an id the backup does NOT hold is dropped as ever (it holds nothing back).
    expect(planRestore(device({ deletedDayEvents: { other: T(100) } }), file).records.dayLogDeletions, 'OLD NOTE HOLDS control').toEqual({});
  });

  it('OLD DELETION — past 90 days the note is gone, so the entry comes back (BL74, call 2: counted, not fixed)', () => {
    const p = planRestore(device(), backup({ dayLog: [draw('x', '2025-06-03', T(200))] }));
    expect(ids(p.records.dayLog)).toEqual(['x']);
    expect(p.counts.days.broughtBack).toBe(1);
  });
});

describe('⭐ Restore — R3, R4: the settings are the backup\'s; a device in use keeps its look; a dated figure keeps its newer date', () => {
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

  it('⭐ NEWER DATE STAYS — a balance this device dated after the file\'s stays, whether a reading set it or it was typed', () => {
    // No reading newer than the file's: the balance was TYPED, on Mar 5.
    const p = planRestore(
      device({ dayLog: [reading('r-old', '2026-02-01', T(30), 5000)], advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-05' }),
      backup({ dayLog: [reading('r-old', '2026-02-01', T(30), 5000)] }, { income: 4000, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' }),
    );
    // NOT WRITTEN: the pair stands exactly as it was, so the restore sends no event that could go over a newer one
    // another device wrote (on v1.1 the device's own values were re-written at the restore's ts, and won everywhere).
    expect(['advisorActualBlocBalance' in p.settings, 'advisorActualBlocBalanceAsOf' in p.settings], 'NEWER DATE STAYS the pair is left as it stands — not written').toEqual([false, false]);
    expect(p.settings, 'NEWER DATE STAYS the other settings are still the file\'s').toEqual({ income: 4000 });
    expect(p.counts.datedKept).toBe(1);
    expect(p.counts.settingsChanged, 'NEWER DATE STAYS so nothing changes').toBe(0);
    expect(p.undo, 'NEWER DATE STAYS and nothing to undo').toEqual([]);
    // Not on a device that is not in use (no plan loaded, nothing logged): there the backup becomes its plan.
    const fresh = planRestore(device({ planLoaded: false, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-05' }),
      backup({}, { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01' }));
    expect([fresh.settings.advisorActualBlocBalance, fresh.counts.datedKept], 'NEWER DATE STAYS not in use: the file\'s').toEqual([5000, 0]);
  });

  it('⭐ OLDER DATE GOES — the file\'s where its date is the newer or the same; a figure the file never dated is the older', () => {
    const dev = { advisorActualBlocBalance: 5800, advisorActualBlocBalanceAsOf: '2026-02-20' };
    const newer = planRestore(device(dev), backup({}, { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-01' }));
    expect([newer.settings.advisorActualBlocBalance, newer.settings.advisorActualBlocBalanceAsOf], 'OLDER DATE GOES the file\'s newer').toEqual([5000, '2026-03-01']);
    const same = planRestore(device(dev), backup({}, { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-20' }));
    expect(same.settings.advisorActualBlocBalance, 'OLDER DATE GOES the same day: the file\'s').toBe(5000);
    expect([newer.counts.datedKept, same.counts.datedKept]).toEqual([0, 0]);
    // The file never dated it (null), or carries the figure with no date at all: this device's dated figure stays.
    for (const file of [{ advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: null }, { advisorActualBlocBalance: 5000 }]) {
      const p = planRestore(device(dev), backup({}, file));
      expect([p.settings, p.counts.datedKept], 'OLDER DATE GOES never dated: this device\'s stands, unwritten').toEqual([{}, 1]);
    }
    // …and a device that never dated its own takes the file's, dated or not.
    const undated = planRestore(device({ advisorActualBlocBalance: 5800, advisorActualBlocBalanceAsOf: null }), backup({}, { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: null }));
    expect(undated.settings.advisorActualBlocBalance).toBe(5000);
  });

  it('⭐ DATE WITHOUT A FIGURE — the file\'s side counts only with both halves: a date alone never dates this device\'s figure', () => {
    // Measured on v1.1: a file with the date and no figure wrote its date beside this device's balance.
    const p = planRestore(device({ advisorActualBlocBalance: 5800, advisorActualBlocBalanceAsOf: '2026-02-20' }), backup({}, { income: 4100, advisorActualBlocBalanceAsOf: '2026-03-09' }));
    expect(p.settings, 'DATE WITHOUT A FIGURE dropped').toEqual({ income: 4100 });
    expect([p.counts.settingsChanged, p.counts.datedKept]).toEqual([1, 0]);
  });

  it('⭐ A DATE TO COME — this device\'s date is past any day it could be today: "can\'t tell", so the file\'s figure it is', () => {
    const NOON = Date.parse('2026-06-15T12:00:00');   // local noon: the day is the same in every zone the test runs in
    const fileSide = { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-02-01', coldStorageBtc: 0.5, coldStorageBtcAsOf: NOON - 30 * DAY };
    const at = (iso: string | null, ms: number | null, file: Record<string, unknown> = fileSide) => planRestore(
      device({ advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: iso, coldStorageBtc: 0.9, coldStorageBtcAsOf: ms }), backup({}, file), NOON);
    // Mistyped a year ahead (a day), and a stamp a year ahead: the file's pairs.
    const ahead = at('2027-06-15', NOON + 365 * DAY);
    expect(ahead.settings, 'A DATE TO COME the file\'s').toEqual(fileSide);
    expect(ahead.counts.datedKept).toBe(0);
    // Two days of slack — a device a time zone ahead dated it "tomorrow", or its clock runs a little fast: not a mistake.
    const tomorrow = at('2026-06-16', NOON + DAY);
    expect([tomorrow.settings, tomorrow.counts.datedKept], 'A DATE TO COME within the slack: this device\'s stands').toEqual([{}, 2]);
    expect(at('2026-06-18', NOON + 3 * DAY).counts.datedKept, 'A DATE TO COME just past the slack').toBe(0);
    // ON THE HORIZON — two days ahead to the day (and to the ms) is still today somewhere: not to come.
    expect(at('2026-06-17', NOON + 2 * DAY).counts.datedKept, 'A DATE TO COME on the horizon is within the slack').toBe(2);
    // The file never dated its figure: this device's date to come must not go on labelling the file's figure — the day
    // the backup was made does, a stamp for a stamp (v1.3; undated, any older reading brought back took over: Claude
    // Code's run of v1.2, its Minor 5).
    const undatedAt = (made: number) => planRestore(
      device({ advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2027-06-15', coldStorageBtc: 0.9, coldStorageBtcAsOf: NOON + 365 * DAY }),
      { ...backup({}, { advisorActualBlocBalance: 5000, coldStorageBtc: 0.5 }), exportedAt: new Date(made).toISOString() }, NOON);
    expect(undatedAt(NOON - 3 * DAY).settings, 'A DATE TO COME the file\'s figure, dated the day the backup was made').toEqual(
      { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-06-12', coldStorageBtc: 0.5, coldStorageBtcAsOf: NOON - 3 * DAY });
    // …and never a day still to come: a backup a fast clock dated tomorrow dates the figure today.
    expect(undatedAt(NOON + DAY).settings, 'A DATE TO COME a backup dated ahead dates the figure today').toEqual(
      { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-06-15', coldStorageBtc: 0.5, coldStorageBtcAsOf: NOON });
  });

  it('⭐ THE BACKUP\'S DAY IS THIS DEVICE\'S — the day a figure the file never dated takes is the local one, never UTC\'s (ui.md § Date Formatting)', () => {
    vi.stubEnv('TZ', 'America/New_York');
    try {
      const made = new Date(2026, 5, 10, 21, 0).getTime();   // 9 pm on 10 June in New York — 01:00 UTC on the 11th
      expect(new Date(made).toISOString().slice(0, 10), 'THE BACKUP\'S DAY premise: UTC has turned the day').toBe('2026-06-11');
      const p = planRestore(device({ advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2027-06-15' }),
        { ...backup({}, { advisorActualBlocBalance: 5000 }), exportedAt: new Date(made).toISOString() }, made + 3 * DAY);
      expect(p.settings, 'THE BACKUP\'S DAY the evening it was made, here').toEqual({ advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-06-10' });
    } finally { vi.unstubAllEnvs(); }
  });

  it('EVERY DATED FIGURE — Coinbase\'s balance and price (days) and cold storage (a stamp) by the same rule; a file with none is untouched', () => {
    const p = planRestore(
      device({ cbLoanBalance: 41000, cbLoanBalanceAsOf: '2026-03-02', cbLiquidationPrice: 52000, cbLiquidationPriceAsOf: '2026-01-02', coldStorageBtc: 0.9, coldStorageBtcAsOf: T(3) }),
      backup({}, { cbLoanBalance: 40000, cbLoanBalanceAsOf: '2026-02-02', cbLiquidationPrice: 50000, cbLiquidationPriceAsOf: '2026-02-02', coldStorageBtc: 0.5, coldStorageBtcAsOf: T(30) }),
    );
    expect(p.settings, 'EVERY DATED FIGURE only the pair the file dates later is written').toEqual({ cbLiquidationPrice: 50000, cbLiquidationPriceAsOf: '2026-02-02' });
    expect(p.counts.datedKept).toBe(2);
    expect(planRestore(device({ cbLoanBalance: 41000, cbLoanBalanceAsOf: '2026-03-02' }), backup({}, { income: 4100 })).settings, 'a file with no dated figure: none is added').toEqual({ income: 4100 });
  });
});

describe('⭐ Restore — R4 by when each balance was said (v1.10; Claude Code\'s lead 1)', () => {
  const H = 3_600_000, dayOf = (t: number) => toLocalISO(new Date(t));
  const noon = (daysAgo: number) => new Date(NOW - daysAgo * DAY).setHours(12, 0, 0, 0);
  type Pair = [value: number, day: string, said: number];   // said: 0 — the log, or the file, does not say
  const word = ([value, day, ts]: Pair): PlanEvent[] => (ts === 0 ? [] : [['advisorActualBlocBalance', value], ['advisorActualBlocBalanceAsOf', day]].map(([field, v]) => ({ id: `${field}-${ts}`, ts, device: 'other', kind: 'set', field, value: v }) as PlanEvent));
  /** This device's balance against the backup's: neither rests on a reading, so R4 alone decides. */
  const stands = (mine: Pair, theirs: Pair, heard: number, days: { here?: DayEvent[]; there?: DayEvent[]; notes?: Record<string, number> } = {}) => {
    const file = backup({ dayLog: days.there ?? [] }, { advisorActualBlocBalance: theirs[0], advisorActualBlocBalanceAsOf: theirs[1] });
    file.exportedAt = new Date(NOW - H).toISOString();
    if (theirs[2] > 0 || heard > 0) file.plan.figureTimes = { said: theirs[2] > 0 ? { advisorActualBlocBalance: theirs[2] } : {}, heard };
    const dev = device({ advisorActualBlocBalance: mine[0], advisorActualBlocBalanceAsOf: mine[1], planEvents: word(mine), dayLog: days.here ?? [], deletedDayEvents: days.notes ?? {} });
    const p = planRestore(dev, file), after = applied(dev, p);
    expect('advisorActualBlocBalance' in p.settings, 'a pair that stands is not written').toBe(after.advisorActualBlocBalance !== mine[0]);
    return [after.advisorActualBlocBalance, after.advisorActualBlocBalanceAsOf, p.there.advisorActualBlocBalance?.said];
  };
  const D = noon(8), PHONE: Pair = [6400, dayOf(D), D];   // the phone's own, eight days ago at noon
  const rows: [string, mine: Pair, theirs: Pair, heard: number, 'here' | 'the backup\'s'][] = [
    ['one for a later day the backup\'s phone had heard of, and put behind it', [64000, dayOf(noon(6)), noon(6)], [6400, dayOf(D), noon(2)], noon(4), 'the backup\'s'],
    ['one for a later day it had never heard of', [7000, dayOf(noon(3)), noon(3)], [6400, dayOf(D), noon(2)], noon(4), 'here'],
    ['one for an earlier day, entered later', [6200, dayOf(noon(9)), noon(1)], PHONE, D - H, 'the backup\'s'],
    ['one of that day, said later', [6500, dayOf(D), D + H], PHONE, D - H, 'here'],
    ['one of that day, said before', [6500, dayOf(D), D - H], PHONE, D - 2 * H, 'the backup\'s'],
    ['one for an old day, corrected here, then on the phone', [6300, dayOf(D), noon(3)], [6400, dayOf(D), noon(2)], noon(5), 'the backup\'s'],
    ['…or on the phone, then here', [6300, dayOf(D), noon(1)], [6400, dayOf(D), noon(2)], noon(5), 'here'],
    ['one said just past it: an Undo\'s — the same file restored again', [5000, dayOf(D), D + 1], PHONE, D + H, 'the backup\'s'],
    ['a phone never in touch with another had put nothing behind it: the newer day', [7000, dayOf(noon(6)), noon(6)], [6400, dayOf(D), noon(2)], 0, 'here'],
    ['a backup without the times: the newer day', [64000, dayOf(noon(6)), noon(6)], [6400, dayOf(D), 0], 0, 'here'],
    ['…and the earlier one', [6200, dayOf(noon(9)), noon(1)], [6400, dayOf(D), 0], 0, 'the backup\'s'],
    ['a log that does not say: the newer day', [64000, dayOf(noon(6)), 0], [6400, dayOf(D), noon(2)], noon(4), 'here'],
    ['one never dated is older than any', [900, null as never, noon(1)], [6400, dayOf(D), noon(2)], noon(4), 'the backup\'s'],
    ['…the backup\'s too: the app\'s own starting figure, which a log may have a word on', [6200, dayOf(noon(9)), noon(9)], [60_000, null as never, noon(2)], noon(4), 'here'],
  ];
  it('⭐ BY WHEN IT WAS SAID — a balance this device shows stands for a later day, or said later for the same — not where the backup\'s phone had heard of it and gone past it: signed in first, a new phone holds what the lost one had put right', () => {
    for (const [what, mine, theirs, heard, want] of rows) expect(stands(mine, theirs, heard), `BY WHEN ${what}`).toEqual(want === 'here' ? [mine[0], mine[1], undefined] : [theirs[0], theirs[1], theirs[2]]);
  });

  it('⭐ …BUT NOT WHERE THE BACKUP\'S MAY BE A DELETED READING\'S, LEFT SHOWING — it stands over one for an earlier day, or said earlier for its own, on a reading of its journal, or typed since the last deletion that journal knows of; cold storage, which no reading gives, always', () => {
    const at = (deleted: number, there: DayEvent[] = []) => {
      const file = backup({ dayLog: there, deletedDayEvents: { gone: deleted } }, { advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: dayOf(D), coldStorageBtc: 2, coldStorageBtcAsOf: D });
      file.plan.figureTimes = { said: { advisorActualBlocBalance: D, coldStorageBtc: D }, heard: 0 };
      const mine = (['coldStorageBtc', 'coldStorageBtcAsOf'] as const).map((field, i) => ({ id: field, ts: noon(1), device: 'other', kind: 'set', field, value: [1, noon(9)][i] }) as PlanEvent);
      const p = planRestore(device({ planEvents: [...word([6200, dayOf(noon(9)), noon(1)]), ...mine], advisorActualBlocBalance: 6200, advisorActualBlocBalanceAsOf: dayOf(noon(9)), coldStorageBtc: 1, coldStorageBtcAsOf: noon(9), dayLog: [draw('d', dayOf(noon(9)), noon(9))] }), file);
      return [p.settings.advisorActualBlocBalance ?? 'here', p.settings.coldStorageBtc ?? 'here', p.there.advisorActualBlocBalance?.stands];
    };
    expect(at(D - H), 'LEFT SHOWING typed since').toEqual([6400, 2, true]);
    expect(at(D + H), 'LEFT SHOWING said before the deletion, and on no reading').toEqual(['here', 2, undefined]);
    expect(at(D + H, [reading('its', dayOf(D), D, 6400)]), 'LEFT SHOWING …on a reading that is there').toEqual([6400, 2, true]);
  });

  it('⭐ …ASKED AGAIN — where the backup\'s balance falls back, its reading deleted here: one its phone had put behind it does not stand in its place; one it never heard of, for a later day, does', () => {
    const old = reading('old', dayOf(noon(12)), noon(12), 5000), its = reading('its', dayOf(D), D, 6400), there = [old, its], notes = { its: noon(1) };
    const put: Pair = [64000, dayOf(noon(6)), noon(6)], theirs: Pair = [6400, dayOf(D), noon(2)];
    expect(stands(put, theirs, noon(4), { here: [old], there, notes }), 'ASKED AGAIN put behind: the newest reading left').toEqual([5000, dayOf(noon(12)), undefined]);
    expect(stands(put, theirs, noon(4), { there: [its], notes }), 'ASKED AGAIN put behind, and no reading is left').toEqual([6400, dayOf(D), noon(2)]);
    expect(stands([7000, dayOf(noon(3)), noon(3)], theirs, noon(4), { here: [old], there, notes }), 'ASKED AGAIN never heard of').toEqual([7000, dayOf(noon(3)), undefined]);
    expect(stands([7000, '2099-01-01', noon(3)], theirs, noon(4), { here: [old], there, notes }), 'ASKED AGAIN one dated to come').toEqual([5000, dayOf(noon(12)), undefined]);
    // This device's own is of a reading too, which the backup has moved to an earlier day: gone as well, it does not stand.
    const y = reading('y', dayOf(noon(3)), noon(3), 7000), moved = reading('y', dayOf(noon(10)), noon(2), 6900);
    expect(stands([7000, dayOf(noon(3)), noon(3)], theirs, noon(4), { here: [old, y], there: [...there, moved], notes }), 'ASKED AGAIN its own reading gone too').toEqual([6900, dayOf(noon(10)), undefined]);
    // The very same balance, its reading gone here: it falls with the backup's.
    expect(stands([6400, dayOf(D), D], [6400, dayOf(D), D], D + H, { here: [old], there, notes }), 'ASKED AGAIN the same one').toEqual([5000, dayOf(noon(12)), undefined]);
  });

  it('⭐ …TYPED AFTER THAT READING — a balance the backup\'s phone typed for the day of the journal\'s newest reading stands where it was said after that reading was last written, as on one device; else, and without the times, the reading\'s', () => {
    const here = (ts: number) => ({ here: [reading('noon', dayOf(D), ts, 6100)] });
    const mine: Pair = [6100, dayOf(D), D - 2 * H];
    expect(stands(mine, PHONE, D - 3 * H, here(D - 2 * H)), 'TYPED AFTER').toEqual(PHONE);
    expect(stands(mine, PHONE, D - 3 * H, here(D + H)), 'TYPED AFTER the reading written again since').toEqual([6100, dayOf(D), undefined]);
    expect(stands([6100, dayOf(D), 0], [6400, dayOf(D), 0], 0, here(D - 2 * H)), 'TYPED AFTER no times').toEqual([6100, dayOf(D), undefined]);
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

// ── The sweep: devices and backups nobody wrote by hand ─────────────────────────────────────────────────────────────
const H = 3_600_000;
const fullReading = (id: string, date: string, ts: number, strikeBal: number, extra: Record<string, unknown> = {}): DayEvent =>
  ({ id, date, ts, kind: 'balanceReading', reading: { strikeBal, strikeLtv: 0.2, cbBal: strikeBal / 4, cbLiqPrice: 40000 + strikeBal }, ...extra } as DayEvent);
/** The three figures as a reading sets them (in step with it, as the journal keeps them). */
const fromReading = (e: DayEvent) => {
  const v = (e as Extract<DayEvent, { kind: 'balanceReading' }>).reading;
  return { advisorActualBlocBalance: v.strikeBal, advisorActualBlocBalanceAsOf: e.date, cbLoanBalance: v.cbBal, cbLoanBalanceAsOf: e.date,
    cbLiquidationPrice: v.cbLiqPrice, cbLiquidationPriceAsOf: e.date };
};
const THREE = ['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf', 'cbLoanBalance', 'cbLoanBalanceAsOf', 'cbLiquidationPrice', 'cbLiquidationPriceAsOf'];
/** What the journal's own rule would do at the next entry, on the device after the restore: {} when nothing moves. */
const nextEntryMoves = (dev: Dev, p: RestorePlan) => {
  const after = applied(dev, p) as Record<string, unknown>;
  return deriveReadingAnchors(p.records.dayLog, {
    advisorActualBlocBalance: after.advisorActualBlocBalance as number, advisorActualBlocBalanceAsOf: (after.advisorActualBlocBalanceAsOf ?? null) as string | null,
    cbLoanBalance: after.cbLoanBalance as number, cbLoanBalanceAsOf: (after.cbLoanBalanceAsOf ?? null) as string | null,
    cbLiquidationPrice: after.cbLiquidationPrice as number, cbLiquidationPriceAsOf: (after.cbLiquidationPriceAsOf ?? null) as string | null,
  });
};

describe('⭐ Restore — R4b: where the journal\'s newest reading is not the file\'s own newest, or the file\'s figure rests on a reading this journal no longer holds, the journal\'s rule decides (Claude Code\'s runs of v1.2, Medium A, and of v1.4, Minor 6; v1.4, v1.5)', () => {
  it('⭐ R4B TIE — a backup made in the morning, a reading logged that afternoon: the afternoon\'s figures stand, all three, and are not written', () => {
    const am = fullReading('am', '2026-03-05', NOW - 10 * H, 6000), pm = fullReading('pm', '2026-03-05', NOW - 4 * H, 6400);
    const dev = device({ dayLog: [am, pm], ...fromReading(pm) });
    const p = planRestore(dev, backup({ dayLog: [am] }, { income: 4000, ...fromReading(am) }));
    expect(latestReading(p.records.dayLog)?.id, 'R4B TIE premise: the newest reading is this device\'s own, which the file never saw').toBe('pm');
    expect(THREE.filter((k) => k in p.settings), 'R4B TIE none of the three is written').toEqual([]);
    expect([p.counts.settingsChanged, p.counts.datedKept], 'R4B TIE nothing changes; three pairs kept').toEqual([0, 3]);
    expect(nextEntryMoves(dev, p), 'R4B TIE the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B TO COME — this device\'s reading dated ahead is still its journal\'s newest: it stands', () => {
    const NOON = Date.parse('2026-06-15T12:00:00');
    const mine = fullReading('ahead', '2026-06-25', NOON - DAY, 6400), filed = fullReading('filed', '2026-06-10', NOON - 5 * DAY, 6000);
    const dev = device({ dayLog: [filed, mine], ...fromReading(mine) });
    const p = planRestore(dev, backup({ dayLog: [filed] }, fromReading(filed)), NOON);
    expect(THREE.filter((k) => k in p.settings), 'R4B TO COME none is written').toEqual([]);
    expect(nextEntryMoves(dev, p), 'R4B TO COME the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B THE FILE\'S OWN — the file\'s figure against the file\'s own readings stays as the file has it, key for key', () => {
    // A backup whose figure is older than its own newest reading (a reading that reached that device by a sync, which
    // moves no figure): the restore writes the file's figure, not the reading's — as the file holds it.
    const mine = fullReading('mine', '2026-02-01', T(40), 5000), filed = fullReading('filed', '2026-02-14', T(30), 5835);
    const dev = device({ dayLog: [mine], ...fromReading(mine) });
    const p = planRestore(dev, backup({ dayLog: [filed] }, { advisorActualBlocBalance: 5500, advisorActualBlocBalanceAsOf: '2026-02-10' }));
    expect([p.settings.advisorActualBlocBalance, p.settings.advisorActualBlocBalanceAsOf], 'R4B THE FILE\'S OWN').toEqual([5500, '2026-02-10']);
  });

  it('⭐ R4B A NEWER COPY — a reading both hold, edited here since the backup: this device\'s copy is one the file never saw', () => {
    const filed = fullReading('r', '2026-03-05', NOW - 10 * H, 6000), edited = { ...fullReading('r', '2026-03-05', NOW - 2 * H, 6400), at: NOW - 10 * H } as DayEvent;
    const dev = device({ dayLog: [edited], ...fromReading(edited) });
    const p = planRestore(dev, backup({ dayLog: [filed] }, fromReading(filed)));
    expect(p.counts.days.already, 'R4B A NEWER COPY premise: this device\'s copy is the newer').toBe(1);
    expect(THREE.filter((k) => k in p.settings), 'R4B A NEWER COPY none is written').toEqual([]);
    // …and where the file's figure rests on NO reading (typed on the file's device that day), only the copy's stamp
    // tells this device's newer copy from the file's own: the journal's rule decides, and this device's figure stands.
    const typedThere = planRestore(dev, backup({ dayLog: [filed] }, { ...fromReading(filed), advisorActualBlocBalance: 6050 }));
    expect('advisorActualBlocBalance' in typedThere.settings, 'R4B A NEWER COPY a figure typed there: not written over this device\'s').toBe(false);
    expect(nextEntryMoves(dev, typedThere), 'R4B A NEWER COPY a figure typed there: the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B DELETED HERE — the file\'s newest reading was deleted on this device since: an older reading of the same day is left the journal\'s newest, and this device\'s figures stand (v1.4)', () => {
    // The backup holds two readings of one day and keeps its figures by the later. This device deleted the later since
    // (its note holds it back), and its figures fell back to the earlier — the same day, so R4 gives the file's. The
    // journal's newest reading is then one the file HOLDS, only not the file's newest: v1.3 asked the first, wrote the
    // deleted reading's figures, and the next entry took them back (found by the reviewer's replay of histories).
    const am = fullReading('am', '2026-03-05', NOW - 10 * H, 6000), pm = fullReading('pm', '2026-03-05', NOW - 8 * H, 6400);
    const dev = device({ dayLog: [am], deletedDayEvents: { pm: NOW - 2 * H }, ...fromReading(am) });
    const p = planRestore(dev, backup({ dayLog: [am, pm] }, { income: 4000, ...fromReading(pm) }));
    expect([p.counts.days.stayDeleted, latestReading(p.records.dayLog)?.id], 'R4B DELETED HERE premise: the later reading stays deleted; the journal\'s newest is one the file holds').toEqual([1, 'am']);
    expect(THREE.filter((k) => k in p.settings), 'R4B DELETED HERE none of the three is written').toEqual([]);
    expect(nextEntryMoves(dev, p), 'R4B DELETED HERE the next entry moves nothing').toEqual({});
    // The same, the file's figure typed on its device that day (it rests on no reading, so it is not the fallback's
    // case): the journal's newest is not the file's own newest, and the journal's rule decides — v1.4's trigger.
    const typedThere = planRestore(dev, backup({ dayLog: [am, pm] }, { income: 4000, ...fromReading(pm), advisorActualBlocBalance: 6450 }));
    expect('advisorActualBlocBalance' in typedThere.settings, 'R4B DELETED HERE, typed there: not written').toBe(false);
    expect(nextEntryMoves(dev, typedThere), 'R4B DELETED HERE, typed there: the next entry moves nothing').toEqual({});
    // A deleted reading dated AFTER what is left (v1.4's limit, settled in v1.5). Its date is the newer, so R4 gives the
    // file's figures — the deleted reading's own. They rest on a reading this journal no longer holds: they fall back, as
    // the journal's rule does on a deletion, to the newest reading left; that is this device's own pair, so nothing is
    // written. A reading that stays deleted takes its balance with it.
    const later = fullReading('pm', '2026-03-06', NOW - 8 * H, 6400);
    const q = planRestore(dev, backup({ dayLog: [am, later] }, { income: 4000, ...fromReading(later) }));
    expect([q.counts.days.stayDeleted, latestReading(q.records.dayLog)?.id], 'R4B DELETED HERE, a later day, premise').toEqual([1, 'am']);
    expect(THREE.filter((k) => k in q.settings), 'R4B DELETED HERE, a later day: the deleted reading\'s figures do not come back').toEqual([]);
    expect([q.counts.datedKept, q.counts.keptDiffering], 'R4B DELETED HERE, a later day: three pairs stay this device\'s, each differing from the backup\'s').toEqual([3, ['advisorActualBlocBalance', 'cbLoanBalance', 'cbLiquidationPrice']]);
    expect(nextEntryMoves(dev, q), 'R4B DELETED HERE, a later day: the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B THE TRAP — the fallback is never written over a figure this device dated later (R4, asked again)', () => {
    // This device read 6,000 on Mar 4 and typed 6,100 on Mar 5. A reading of Mar 6 reached it by a sync (a sync sets no
    // balance) and was deleted here. The file's figure is that reading's. Falling back to Mar 4's reading and WRITING it
    // would put an older date over this device's own (Claude Code's fix14a, bare: 118 pairs in 30,000 histories).
    const am = fullReading('am', '2026-03-04', NOW - 30 * H, 6000), gone = fullReading('gone', '2026-03-06', NOW - 8 * H, 6400);
    const typed = { ...fromReading(am), advisorActualBlocBalance: 6100, advisorActualBlocBalanceAsOf: '2026-03-05' };
    const dev = device({ dayLog: [am], deletedDayEvents: { gone: NOW - 2 * H }, ...typed });
    const p = planRestore(dev, backup({ dayLog: [am, gone] }, { income: 4000, ...fromReading(gone) }));
    expect([p.counts.days.stayDeleted, latestReading(p.records.dayLog)?.id], 'R4B THE TRAP premise: the file\'s newest stays deleted; Mar 4\'s reading is left newest').toEqual([1, 'am']);
    expect(['advisorActualBlocBalance' in p.settings, 'advisorActualBlocBalanceAsOf' in p.settings], 'R4B THE TRAP the typed pair stands, not written').toEqual([false, false]);
    expect(THREE.filter((k) => k in p.settings), 'R4B THE TRAP Coinbase\'s pairs fall back to this device\'s own, not written').toEqual([]);
    expect(nextEntryMoves(dev, p), 'R4B THE TRAP the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B FALLS BACK, WRITTEN — where this device\'s own figure is OLDER than the newest reading left, that reading\'s figure is written: settled at the restore, not at the next entry', () => {
    // Mar 5's reading reached this device by a sync (a sync sets no balance): its figure is still Mar 1's. The file's
    // figure is Mar 6's reading's, deleted here. The fallback is the journal's own on a deletion — to the newest reading
    // left, though it is dated before the deleted one (the plain rule never takes an older reading: it would leave the
    // file's figure, or this device's stale one for the next entry to move).
    const am = fullReading('am', '2026-03-05', NOW - 30 * H, 6000), gone = fullReading('gone', '2026-03-06', NOW - 8 * H, 6400);
    const stale = { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-01', cbLoanBalance: 1250, cbLoanBalanceAsOf: '2026-03-01', cbLiquidationPrice: 45000, cbLiquidationPriceAsOf: '2026-03-01' };
    const dev = device({ dayLog: [am], deletedDayEvents: { gone: NOW - 2 * H }, ...stale });
    expect(nextEntryMoves(dev, { settings: {}, records: { entries: [], deletions: {}, dayLog: [am], dayLogDeletions: {} } } as unknown as RestorePlan),
      'R4B FALLS BACK, WRITTEN premise: before the restore, this device\'s next entry would take Mar 5\'s reading').toEqual(fromReading(am));
    const p = planRestore(dev, backup({ dayLog: [am, gone] }, { income: 4000, ...fromReading(gone) }));
    expect(p.counts.days.stayDeleted, 'R4B FALLS BACK, WRITTEN premise: the file\'s newest stays deleted').toBe(1);
    expect(Object.fromEntries(THREE.map((k) => [k, p.settings[k]])), 'R4B FALLS BACK, WRITTEN the reading left, not the deleted one, and not this device\'s stale figure').toEqual(fromReading(am));
    expect(nextEntryMoves(dev, p), 'R4B FALLS BACK, WRITTEN the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B NO READING LEFT — the file\'s only reading is deleted here: nothing to fall back to, so this device\'s figure stands', () => {
    const only = reading('only', '2026-03-06', NOW - 8 * H, 6400);
    const dev = device({ dayLog: [draw('d', '2026-03-01', T(20))], deletedDayEvents: { only: NOW - 2 * H }, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-02' });
    const p = planRestore(dev, backup({ dayLog: [only] }, { income: 4000, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06' }));
    expect([p.counts.days.stayDeleted, latestReading(p.records.dayLog)], 'R4B NO READING LEFT premise').toEqual([1, null]);
    expect(['advisorActualBlocBalance' in p.settings, 'advisorActualBlocBalanceAsOf' in p.settings], 'R4B NO READING LEFT not written').toEqual([false, false]);
    expect([p.counts.datedKept, p.counts.keptDiffering], 'R4B NO READING LEFT counted as kept, and as differing').toEqual([1, ['advisorActualBlocBalance']]);
    // …and a figure that rests on NO reading of the file's (typed there) is R4's as ever: written
    const typedThere = planRestore(dev, backup({ dayLog: [only] }, { advisorActualBlocBalance: 6450, advisorActualBlocBalanceAsOf: '2026-03-06' }));
    expect([typedThere.settings.advisorActualBlocBalance, typedThere.settings.advisorActualBlocBalanceAsOf], 'R4B NO READING LEFT a figure typed on the file\'s device is the file\'s').toEqual([6450, '2026-03-06']);
  });

  it('⭐ R4B NO FIGURE HERE — a device that never dated the figure has none to keep: the file\'s stands, though its reading is deleted here (v1.6; Claude Code\'s lead 2)', () => {
    // The control is R4B NO READING LEFT above: a DATED figure of this device's stands. Here it has none, so there is
    // nothing to stand in the deleted reading's place, and v1.5 left the
    // app's starting figure there (and said it was more up to date).
    const only = fullReading('only', '2026-03-06', NOW - 8 * H, 6400), theirs = fromReading(only) as Record<string, unknown>;
    const file = () => backup({ dayLog: [only] }, { income: 4000, ...theirs });
    const none = { advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null };
    const dev = device({ dayLog: [draw('d', '2026-03-01', T(20))], deletedDayEvents: { only: NOW - 2 * H }, ...none });
    const p = planRestore(dev, file());
    expect([p.counts.days.stayDeleted, latestReading(p.records.dayLog)], 'R4B NO FIGURE HERE premise: the reading stays deleted, and no reading is left').toEqual([1, null]);
    expect(THREE.map((k) => p.settings[k]), 'R4B NO FIGURE HERE the file\'s three pairs are written').toEqual(THREE.map((k) => theirs[k]));
    expect([p.counts.datedKept, p.counts.keptDiffering, p.counts.fromReadings, p.counts.settingsChanged], 'R4B NO FIGURE HERE nothing kept, nothing from a reading, six settings changed').toEqual([0, [], 0, 6]);
    expect(nextEntryMoves(dev, p), 'R4B NO FIGURE HERE the next entry moves nothing').toEqual({});
    expect(planRestore(applied(dev, p), file()).counts.settingsChanged, 'R4B NO FIGURE HERE the same file again changes nothing').toBe(0);
    // Pair by pair: one figure dated here stands; the two this device never had are the file's.
    const half = device({ dayLog: [draw('d', '2026-03-01', T(20))], deletedDayEvents: { only: NOW - 2 * H }, advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-02' });
    const q = planRestore(half, file());
    expect(['advisorActualBlocBalance' in q.settings, q.settings.cbLoanBalance, q.settings.cbLiquidationPrice, q.counts.keptDiffering], 'R4B NO FIGURE HERE pair by pair')
      .toEqual([false, theirs.cbLoanBalance, theirs.cbLiquidationPrice, ['advisorActualBlocBalance']]);
    // "A figure of its own" is a DATED one, whatever its size: a Coinbase balance of 0 this device dated (a loan paid
    // off) stands, as any other; only a figure never dated is none.
    const paidOff = device({ dayLog: [draw('d', '2026-03-01', T(20))], deletedDayEvents: { only: NOW - 2 * H }, ...none, cbLoanBalance: 0, cbLoanBalanceAsOf: '2026-03-02' });
    const z = planRestore(paidOff, file());
    expect(['cbLoanBalance' in z.settings, z.settings.advisorActualBlocBalance, z.counts.keptDiffering], 'R4B NO FIGURE HERE a dated 0 is a figure of this device\'s').toEqual([false, 6400, ['cbLoanBalance']]);
    // With a reading left to fall back to, a device with no figure takes the journal's — as the next entry would.
    const am = fullReading('am', '2026-03-05', NOW - 30 * H, 6000);
    const withOne = planRestore(device({ dayLog: [am], deletedDayEvents: { only: NOW - 2 * H }, ...none }), backup({ dayLog: [am, only] }, { ...theirs }));
    expect(THREE.map((k) => withOne.settings[k]), 'R4B NO FIGURE HERE a reading left: the journal\'s figures').toEqual(THREE.map((k) => (fromReading(am) as Record<string, unknown>)[k]));
  });

  it('⭐ FROM READINGS — a figure the restore writes from a reading in the journal, not as the backup has it, is counted: the preview does not call it "the backup\'s" (v1.6; Claude Code\'s lead 1)', () => {
    const am = fullReading('am', '2026-03-05', NOW - 30 * H, 6000), pm = fullReading('pm', '2026-03-06', NOW - 8 * H, 6400);
    const theirs = { advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06' };
    const typed = { advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: '2026-03-02' };
    // the backup's reading is deleted here: the figure falls back to the reading left, which is neither side's setting
    const fell = planRestore(device({ dayLog: [am], deletedDayEvents: { pm: NOW - 2 * H }, ...typed }), backup({ dayLog: [am, pm] }, theirs));
    expect([fell.settings.advisorActualBlocBalance, fell.settings.advisorActualBlocBalanceAsOf, fell.counts.fromReadings, fell.counts.settingsChanged], 'FROM READINGS the reading left, counted')
      .toEqual([6000, '2026-03-05', 1, 2]);
    // the control: nothing deleted — R4 writes the backup's own figure, and none is counted
    const plain = planRestore(device({ dayLog: [am], ...typed }), backup({ dayLog: [am, pm] }, theirs));
    expect([plain.settings.advisorActualBlocBalance, plain.counts.fromReadings, plain.counts.settingsChanged], 'FROM READINGS the backup\'s own: none counted').toEqual([6400, 0, 2]);
    // a kept figure is not a written one, and a device not in use has no rule to run
    const kept = planRestore(device({ dayLog: [am], deletedDayEvents: { pm: NOW - 2 * H }, advisorActualBlocBalance: 7000, advisorActualBlocBalanceAsOf: '2026-03-07' }), backup({ dayLog: [am, pm] }, theirs));
    const fresh = planRestore(device({ planLoaded: false }), backup({ dayLog: [am, pm] }, theirs));
    expect([kept.counts.fromReadings, fresh.counts.inUse, fresh.counts.fromReadings], 'FROM READINGS a kept figure; a device not in use').toEqual([0, false, 0]);
  });

  it('⭐ SAID — each dated figure the restore writes says when it was last true: the end of its own day, never after the backup was made for a figure of the backup\'s; a reading\'s own day for a reading\'s; 0 where it was never dated (v1.7: R4, across devices)', () => {
    expect([saidAt('2026-03-06'), saidAt('2026-12-31'), saidAt(1234), saidAt(null), saidAt(undefined), saidAt('abc'), saidAt('2026-13-01'), saidAt(NaN)], 'SAID the day\'s end, a stamp as it is, 0 for no date')
      .toEqual([endOf(2026, 3, 6), endOf(2026, 12, 31), 1234, 0, 0, 0, 0, 0]);
    const made = new Date(2026, 2, 10, 9, 30).getTime(), now = made + 40 * DAY;
    const file = (settings: Record<string, unknown>, dayLog: DayEvent[] = []) => ({ ...backup({ dayLog }, settings), exportedAt: new Date(made).toISOString() });
    // the backup's own figures, on a device in use: one dated days before it, one the day it was made, one never dated; cold storage by its stamp
    const none = { advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, coldStorageBtc: 0, coldStorageBtcAsOf: null };
    const theirs = { income: 4200, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06', cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-03-10',
      cbLiquidationPrice: 41000, cbLiquidationPriceAsOf: null, coldStorageBtc: 0.5, coldStorageBtcAsOf: made - 5 * DAY };
    const d = draw('d', '2026-03-01', T(20));
    const said = { advisorActualBlocBalance: endOf(2026, 3, 6), cbLoanBalance: made, cbLiquidationPrice: 0, coldStorageBtc: made - 5 * DAY };
    expect(planRestore(device({ dayLog: [d], ...none }), file(theirs), now).said, 'SAID the backup\'s figures; a setting with no date says nothing').toEqual(said);
    expect(planRestore(device({ planLoaded: false, ...none }), file(theirs), now).said, 'SAID … the same on a device not in use').toEqual(said);
    // dated ahead by a fast clock: no later than the backup was made
    expect(planRestore(device({ dayLog: [d], ...none }), file({ advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-12', coldStorageBtc: 0.5, coldStorageBtcAsOf: made + 9 * DAY }), now).said, 'SAID never after the backup was made')
      .toEqual({ advisorActualBlocBalance: made, coldStorageBtc: made });
    // a figure this device keeps is not written, so nothing is said of it
    expect(planRestore(device({ dayLog: [d], ...none, advisorActualBlocBalance: 7000, advisorActualBlocBalanceAsOf: '2026-03-20' }), file({ income: 4200, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06' }), now).said, 'SAID a kept figure: nothing').toEqual({});
    // the journal's newer reading decides (R4b): the figure is the reading's word, and its day may be after the backup
    const later = reading('later', '2026-03-15', T(4), 7100);
    const byReading = planRestore(device({ dayLog: [later], ...none }), file({ advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06' }), now);
    expect([byReading.settings.advisorActualBlocBalance, byReading.said], 'SAID a reading\'s figure: the reading\'s own day').toEqual([7100, { advisorActualBlocBalance: endOf(2026, 3, 15) }]);
  });

  it('⭐ SAID, BY THE FILE — a backup that carries when its device said each balance, and when it last heard from the others: at the end of the balance\'s day, or at that contact where it is later, and never later than it was said; without the times, or unreadable, the day (v1.9)', () => {
    const at = (d: number, h: number) => new Date(2026, 2, d, h).getTime(), made = at(20, 9), later = made + 40 * DAY, dayEnd = endOf(2026, 3, 6);
    const said = (figureTimes: unknown, dayLog: DayEvent[] = [], now = later) => {
      const b = backup({}, { advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-03-06' });
      const file = { ...b, exportedAt: new Date(made).toISOString(), plan: { ...b.plan, figureTimes } } as unknown as PlanBackup;
      const own = { advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null };
      const [inUse, fresh] = [{ dayLog: [draw('d', '2026-03-01', T(20)), ...dayLog] }, { planLoaded: false, dayLog: [] }].map((d) => planRestore(device({ ...own, ...d }), file, now).said.advisorActualBlocBalance);
      if (dayLog.length === 0) expect(fresh, 'BY THE FILE the same on a device not in use').toBe(inUse);
      return inUse;
    };
    const times = (balance: unknown, heard: unknown) => ({ said: { advisorActualBlocBalance: balance }, heard });
    expect(said(times(at(6, 9), at(2, 9))), 'BY THE FILE typed that day at nine: at nine — one typed elsewhere that afternoon wins').toBe(at(6, 9));
    expect(said(times(at(12, 9), at(2, 9))), 'BY THE FILE logged days later, in contact before that day: the end of its day').toBe(dayEnd);
    expect(said(times(at(12, 9), at(10, 9))), 'BY THE FILE set back by a deletion after the last contact: at that contact — what it had heard of stays behind').toBe(at(10, 9));
    expect(said(times(at(12, 9), at(15, 9))), 'BY THE FILE in contact since: when it was said').toBe(at(12, 9));
    for (const none of [0, 'x', null]) expect(said(times(at(12, 9), none)), `BY THE FILE never in contact, or a contact it can't read (${none}): the end of its day`).toBe(dayEnd);
    expect(said(times(at(6, 9), 0)), 'BY THE FILE …never later than it was said').toBe(at(6, 9));
    const fast = later + 3 * 3_600_000;
    expect(said(times(fast, fast)), 'BY THE FILE a clock that ran three hours fast there: its times are in order all the same').toBe(fast);
    expect(said(times(9e15, 9e15)), 'BY THE FILE a time no clock gave: a day ahead at most').toBe(later + DAY);
    for (const junk of [undefined, null, 7, 'x', [], {}, { said: null, heard: at(10, 9) }, { said: {}, heard: at(10, 9) }, times('x', at(10, 9)), times(NaN, Infinity), times(-5, at(10, 9)), times(at(12, 9) + 0.5, at(10, 9)), times(String(at(12, 9)), at(10, 9))])
      expect(said(junk), `BY THE FILE unreadable (${JSON.stringify(junk)}): the end of its day`).toBe(dayEnd);
    // …and it is the FILE's word: a balance the journal's newer reading decides (R4b) goes by the reading's day — or by now, while that day lasts.
    const newest = [reading('later', '2026-03-08', T(4), 7100)];
    expect(said(times(at(6, 9), at(19, 9)), newest), 'BY THE FILE a reading\'s balance: the reading\'s day').toBe(endOf(2026, 3, 8));
    expect(said(times(at(6, 9), at(19, 9)), newest, at(8, 15)), 'BY THE FILE a reading\'s balance, on its day: now').toBe(at(8, 15));
  });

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

  it('⭐ R4B FILE\'S OWN, ONE PAIR ORPHANED — the journal\'s newest IS the file\'s own newest, and still a pair that rests on a reading deleted here is not written', () => {
    // The newest reading carries Strike's figure alone and both hold it: R4 stands for Strike's pair. Coinbase's two
    // rest on an older reading this device deleted; the newest reading carries neither, so there is nothing to fall
    // back to and this device's stand.
    const top = reading('top', '2026-03-08', T(10), 2000), older = fullReading('older', '2026-03-03', T(15), 1200);
    const dev = device({ dayLog: [top], deletedDayEvents: { older: T(5) }, advisorActualBlocBalance: 1900, advisorActualBlocBalanceAsOf: '2026-03-07',
      cbLoanBalance: 200, cbLoanBalanceAsOf: '2026-03-01', cbLiquidationPrice: 32000, cbLiquidationPriceAsOf: '2026-03-01' });
    const p = planRestore(dev, backup({ dayLog: [older, top] }, { ...fromReading(older), advisorActualBlocBalance: 2000, advisorActualBlocBalanceAsOf: '2026-03-08' }));
    expect([latestReading(p.records.dayLog)?.id, p.counts.days.stayDeleted], 'R4B FILE\'S OWN premise: the journal\'s newest is the file\'s own newest').toEqual(['top', 1]);
    expect([p.settings.advisorActualBlocBalance, p.settings.advisorActualBlocBalanceAsOf], 'R4B FILE\'S OWN Strike\'s pair is the file\'s (R4)').toEqual([2000, '2026-03-08']);
    expect(['cbLoanBalance' in p.settings, 'cbLiquidationPrice' in p.settings], 'R4B FILE\'S OWN Coinbase\'s pairs, resting on the deleted reading, are not written').toEqual([false, false]);
    expect([p.counts.datedKept, p.counts.keptDiffering], 'R4B FILE\'S OWN the counts').toEqual([2, ['cbLoanBalance', 'cbLiquidationPrice']]);
    expect(nextEntryMoves(dev, p), 'R4B FILE\'S OWN the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B MOVED HERE — the file\'s newest reading was moved to an earlier day on this device since (its newer copy): the same', () => {
    const am = fullReading('am', '2026-03-05', NOW - 10 * H, 6000), pm = fullReading('pm', '2026-03-05', NOW - 8 * H, 6400);
    const moved = { ...fullReading('pm', '2026-03-01', NOW - 2 * H, 6400), at: NOW - 8 * H } as DayEvent;
    const dev = device({ dayLog: [am, moved], ...fromReading(am) });
    const p = planRestore(dev, backup({ dayLog: [am, pm] }, { income: 4000, ...fromReading(pm) }));
    expect(latestReading(p.records.dayLog)?.id, 'R4B MOVED HERE premise: the journal\'s newest is the reading the file holds').toBe('am');
    expect(THREE.filter((k) => k in p.settings), 'R4B MOVED HERE none of the three is written').toEqual([]);
    expect(nextEntryMoves(dev, p), 'R4B MOVED HERE the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B BROUGHT IN — a reading the backup brings in is newer than a figure this device keeps: the figure is that reading\'s at once, not at the next entry (the limit until v1.10)', () => {
    // Two devices. The file's newest reading carries Strike's figure alone and was deleted here since; an older reading
    // of the file's, which this device never held, carries Coinbase's figures and is dated after this device's own.
    // (Strike's pair: the file's rests on the deleted reading and this device's own is dated later than the reading
    // left — so since v1.5 this device's stands too. Before, the deleted reading's 2,000 went over the 7,750 typed here.)
    const top = reading('top', '2026-03-08', T(10), 2000), brought = fullReading('brought', '2026-03-07', T(9), 3500);
    const dev = device({ dayLog: [draw('d', '2026-03-01', T(20))], deletedDayEvents: { top: T(5) }, advisorActualBlocBalance: 7750, advisorActualBlocBalanceAsOf: '2026-03-08',
      cbLoanBalance: 200, cbLoanBalanceAsOf: '2026-03-04', cbLiquidationPrice: 32000, cbLiquidationPriceAsOf: '2026-03-04' });
    const p = planRestore(dev, backup({ dayLog: [brought, top] }, { advisorActualBlocBalance: 2000, advisorActualBlocBalanceAsOf: '2026-03-08',
      cbLoanBalance: SEED_CB, cbLoanBalanceAsOf: null, cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null }));
    expect([latestReading(p.records.dayLog)?.id, p.counts.datedKept, p.counts.fromReadings], 'R4B BROUGHT IN the journal\'s newest is the reading brought in; one pair is kept, two are its').toEqual(['brought', 1, 2]);
    expect('advisorActualBlocBalance' in p.settings, 'R4B BROUGHT IN the deleted reading\'s figure is not written over the one typed here').toBe(false);
    expect(p.settings, 'R4B BROUGHT IN the brought-in reading\'s figures')
      .toMatchObject({ cbLoanBalance: 875, cbLoanBalanceAsOf: '2026-03-07', cbLiquidationPrice: 43500, cbLiquidationPriceAsOf: '2026-03-07' });
    expect([p.said.cbLoanBalance, p.said.cbLiquidationPrice], 'R4B BROUGHT IN said when that reading\'s day ended: a newer one another device has said since still wins').toEqual([endOf(2026, 3, 7), endOf(2026, 3, 7)]);
    expect(nextEntryMoves(dev, p), 'R4B BROUGHT IN the next entry moves nothing').toEqual({});
  });

  it('⭐ R4B MOVED THERE — the other story: the backup holds a newer copy of the reading a kept figure rests on: the figure is that of the reading left newest, at once (the limit until v1.10)', () => {
    // This device holds two readings of Mar 8 and its figure is the later one's. On the device that made the file, that
    // reading was moved a day back and the earlier one deleted. A restore adds: it takes the move (the newer copy) and
    // keeps the reading the file deleted — now the journal's newest. R4 keeps this device's pair (its date is the
    // newer), and the journal's rule moves it. (Claude Code's run of v1.4: 1 of 30,000 replayed histories, 2 of its own.)
    const early = reading('early', '2026-03-08', T(10), 4900), top = reading('top', '2026-03-08', T(9), 4100);
    const movedThere = { ...reading('top', '2026-03-07', T(4), 4100), at: T(9) } as DayEvent;
    const dev = device({ dayLog: [early, top], advisorActualBlocBalance: 4100, advisorActualBlocBalanceAsOf: '2026-03-08' });
    const p = planRestore(dev, backup({ dayLog: [movedThere], deletedDayEvents: { early: T(4) } }, { advisorActualBlocBalance: 4100, advisorActualBlocBalanceAsOf: '2026-03-07' }));
    expect([latestReading(p.records.dayLog)?.id, p.records.dayLog.find((e) => e.id === 'top')?.date, p.counts.days.updated],
      'R4B MOVED THERE premise: the move is taken, the reading the file deleted stays and is left newest').toEqual(['early', '2026-03-07', 1]);
    expect(p.settings, 'R4B MOVED THERE').toMatchObject({ advisorActualBlocBalance: 4900, advisorActualBlocBalanceAsOf: '2026-03-08' });
    expect([p.counts.datedKept, nextEntryMoves(dev, p)], 'R4B MOVED THERE the next entry moves nothing').toEqual([0, {}]);
  });

  it('⭐ R4B CHANGED THERE — the reading a kept figure rests on was corrected, or moved to an earlier day, on the device that made the backup: its copy is the newer, and the figure is what the journal\'s newest gives now, at once (v1.10)', () => {
    const mine = reading('r', '2026-03-08', T(9), 4100), old = reading('old', '2026-03-01', T(20), 3900);
    const dev = device({ dayLog: [old, mine], advisorActualBlocBalance: 4100, advisorActualBlocBalanceAsOf: '2026-03-08' });
    const [corrected, moved] = [{ ...reading('r', '2026-03-08', T(4), 4150), at: T(9) }, { ...reading('r', '2026-03-05', T(4), 4150), at: T(9) }] as DayEvent[];
    for (const [what, copy] of [['corrected', corrected], ['moved', moved]] as const) {
      const p = planRestore(dev, backup({ dayLog: [old, copy] }, { advisorActualBlocBalance: 4000, advisorActualBlocBalanceAsOf: '2026-03-02' }));
      expect(p.settings, `R4B CHANGED THERE ${what}`).toMatchObject({ advisorActualBlocBalance: 4150, advisorActualBlocBalanceAsOf: copy.date });
    }
    // …or it was deleted here, with none to go back to, and the backup shows that the balance was its: the one the backup brings in is the newest (seed 2,416 of A PHONE LOST).
    const left = planRestore(device({ dayLog: [], deletedDayEvents: { r: T(3) }, advisorActualBlocBalance: 4100, advisorActualBlocBalanceAsOf: '2026-03-08' }), backup({ dayLog: [old, mine] }, { advisorActualBlocBalance: 4000, advisorActualBlocBalanceAsOf: '2026-03-02' }));
    expect(left.settings, 'R4B CHANGED THERE left showing').toMatchObject({ advisorActualBlocBalance: 3900, advisorActualBlocBalanceAsOf: '2026-03-01' });
    // …and with no reading of Strike's balance left, it stays: there is nothing to go back to.
    const none = { ...corrected, kind: 'cbCollateralReading', cbCollateral: 1 } as unknown as DayEvent;
    const p = planRestore(device({ dayLog: [mine], advisorActualBlocBalance: 4100, advisorActualBlocBalanceAsOf: '2026-03-08' }), backup({ dayLog: [none] }, { advisorActualBlocBalance: 4000, advisorActualBlocBalanceAsOf: '2026-03-02' }));
    expect(['advisorActualBlocBalance' in p.settings, p.counts.datedKept], 'R4B CHANGED THERE nothing to go back to').toEqual([false, 1]);
  });

  it('⭐ R4B BY ITS OWN JOURNAL — whether the backup\'s balance is of a reading that is gone is asked of the backup\'s own journal, never of this one\'s older copy of a reading its device moved: so the same file again changes nothing (v1.10)', () => {
    // There, a reading was moved to an earlier day, under one with Strike's balance alone: the Coinbase balance it had given
    // stays, dated as it was. Here, that reading is as it was, and a balance was typed for its day. (HISTORIES' seed 318,749.)
    const top = reading('top', '2026-03-08', T(10), 9000), was = { ...reading('r', '2026-03-08', T(9), 2000), reading: { strikeBal: 2000, strikeLtv: 0.2, cbBal: 300 } } as DayEvent;
    const dev = device({ dayLog: [top, was], advisorActualBlocBalance: 2000, advisorActualBlocBalanceAsOf: '2026-03-08', cbLoanBalance: 645, cbLoanBalanceAsOf: '2026-03-08' });
    const file = backup({ dayLog: [top, { ...was, date: '2026-03-02', ts: T(8) } as DayEvent] }, { advisorActualBlocBalance: 9000, advisorActualBlocBalanceAsOf: '2026-03-08', cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-03-08' });
    const after = applied(dev, planRestore(dev, file));
    expect([after.cbLoanBalance, after.cbLoanBalanceAsOf], 'R4B BY ITS OWN JOURNAL of one day, and the file has no times: the file\'s').toEqual([300, '2026-03-08']);
    expect(planRestore(after, file).counts.settingsChanged, 'R4B BY ITS OWN JOURNAL the same file again').toBe(0);
  });

  it('⭐ R4B AS IT WAS — a pair R4 keeps is not written where the journal\'s newest reading is this device\'s own: the restore has changed nothing it rests on, whatever the journal\'s rule would say', () => {
    // This device read its balances on Mar 8, then typed Strike's balance that day (no reading behind it), so R4 keeps
    // it: its date is newer than the file's. The file dates Coinbase's price later than this device does, so R4b runs —
    // and this device's own reading is the newest: the typed balance stands until the next entry, as before the restore.
    const mine = fullReading('mine', '2026-03-08', T(10), 6000);
    const dev = device({ dayLog: [mine], ...fromReading(mine), advisorActualBlocBalance: 6100 });
    const p = planRestore(dev, backup({}, { advisorActualBlocBalance: 5900, advisorActualBlocBalanceAsOf: '2026-03-02',
      cbLiquidationPrice: 47000, cbLiquidationPriceAsOf: '2026-03-09' }));
    expect([p.settings.cbLiquidationPrice, p.settings.cbLiquidationPriceAsOf], 'R4B NOT KEPT premise: R4b runs (a pair is written: the file\'s newer price)').toEqual([47000, '2026-03-09']);
    expect(['advisorActualBlocBalance' in p.settings, 'advisorActualBlocBalanceAsOf' in p.settings], 'R4B NOT KEPT the typed pair stands').toEqual([false, false]);
  });

  it('⭐ SAME READING — R4b\'s copy of the journal\'s choice of reading is the journal\'s own, over 400 seeded journals', () => {
    let reached = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed * 7919);
      const log: DayEvent[] = [];
      for (let i = 0, n = 1 + Math.floor(r() * 7); i < n; i++) {
        const ts = NOW - Math.floor(r() * 4) * H;   // equal stamps happen: the tie goes to the later in the list
        const e = fullReading(`r${i}`, `2026-03-0${1 + Math.floor(r() * 3)}`, ts, 1000 + i);
        log.push(r() < 0.3 ? ({ ...e, at: ts - Math.floor(r() * 5) * H } as DayEvent) : e);
        if (r() < 0.3) log.push(draw(`d${i}`, '2026-03-09', ts));
      }
      const pick = latestReading(log)!;
      const NONE = { advisorActualBlocBalance: NaN, advisorActualBlocBalanceAsOf: null, cbLoanBalance: NaN, cbLoanBalanceAsOf: null, cbLiquidationPrice: NaN, cbLiquidationPriceAsOf: null };
      const patch = deriveReadingAnchors(log, NONE);
      expect([patch.advisorActualBlocBalance, patch.advisorActualBlocBalanceAsOf], `SAME READING seed ${seed}`).toEqual([(pick as Extract<DayEvent, { kind: 'balanceReading' }>).reading.strikeBal, pick.date]);
      reached += log.filter((e) => e.kind === 'balanceReading' && e.date === pick.date).length > 1 ? 1 : 0;
    }
    expect(reached, 'SAME READING non-vacuity: same-day readings, where the order decides').toBeGreaterThan(50);
  });

  it('⭐ UNREADABLE — a balance reading with no reading is counted, not merged, and nothing throws (Claude Code\'s run of v1.2, Minor 6)', () => {
    const broken = { id: 'b', date: '2026-03-05', ts: T(6), kind: 'balanceReading' } as unknown as DayEvent;
    const mine = fullReading('mine', '2026-03-01', T(10), 6000);
    const dev = device({ dayLog: [mine], ...fromReading(mine) });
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
      expect(planRestore(device({ dayLog: [mine], ...fromReading(mine) }), backup({ dayLog: [mine, e] })).counts.unreadable, `UNREADABLE SHAPES ${name}, merged`).toBe(1);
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

  it('⭐ KEPT, DIFFERING — a dated figure this device keeps is counted once where it differs from the backup\'s, never where it is the same (Minor 1)', () => {
    const mine = fullReading('mine', '2026-03-08', T(10), 6400);
    const dev = device({ dayLog: [mine], ...fromReading(mine) });
    // the backup's balance is older and different; its two Coinbase figures are older and the same
    const p = planRestore(dev, backup({ dayLog: [mine] }, { advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-01',
      cbLoanBalance: 1600, cbLoanBalanceAsOf: '2026-03-01', cbLiquidationPrice: 46400, cbLiquidationPriceAsOf: '2026-03-01' }));
    expect([p.counts.settingsChanged, p.counts.datedKept, p.counts.keptDiffering], 'KEPT, DIFFERING three kept, one of them differing, nothing changed').toEqual([0, 3, ['advisorActualBlocBalance']]);
    // a device that is not in use keeps nothing: the backup becomes its plan
    const fresh = planRestore(device({ planLoaded: false, advisorActualBlocBalanceAsOf: '2026-03-09' }), backup({}, { advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-03-01' }));
    expect([fresh.counts.inUse, fresh.counts.keptDiffering], 'KEPT, DIFFERING not on a device that is not in use').toEqual([false, []]);
    // the cold-storage balance is dated too (a stamp): kept where this device's is the newer, and named
    const cold = planRestore(device({ coldStorageBtc: 2, coldStorageBtcAsOf: T(1) }), backup({}, { coldStorageBtc: 1.5, coldStorageBtcAsOf: T(9) }));
    expect(['coldStorageBtc' in cold.settings, cold.counts.keptDiffering], 'KEPT, DIFFERING the cold balance').toEqual([false, ['coldStorageBtc']]);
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

// A seeded generator (mulberry32) over a small pool of ids and months, so every pairing turns up: only here, only in
// the backup, both (either copy newer), deleted here (the note newer or older than the backup's copy), noted in the
// backup, a "deleted" note older than the 90 days a note lasts, the same id twice in a file, a device whose own journal
// holds an entry under its own newer note (no consistent journal does: a pull drops it, and so does this), the same
// month under two dates (the same calendar month, the month before, the month after, another year), start dates the
// same, a month apart either way and a year apart, dated figures either side newer, prefs in the file — and, since
// v1.2 (each a gap Claude Code's run of v1.1 found the sweep never reached): a file entry OLDER than a note past its 90
// days (so an old note holds an entry back), an id twice on the DEVICE, a device with months and no entries, a device
// with notes and nothing else, an empty backup, a signed-in device that has not loaded its plan, a month with no date.
// (No Coinbase reading: nothing in planRestore reads a reading since R4 goes by the figure's own date.)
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
// storage's dated pairs; and the three figures IN STEP with each side's own newest reading, as the journal keeps them —
// with a reading this device logged after the backup on a day the backup holds one, and one dated ahead (Medium A's
// ground: ⭐ NEXT ENTRY KEEPS IT).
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
  const dev = { ...w.dev }, bak = { ...w.bak, plan: { settings: { ...w.bak.plan.settings }, records: { ...w.bak.plan.records } } };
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
  // The three figures in step with each side's own newest reading; Coinbase's and cold's pairs carried as well.
  const inStep = (log: DayEvent[], notes: Record<string, number>, newest: boolean) => { const R = latestReading(visible(log, notes, newest)); return R ? fromReading(R) : {}; };
  Object.assign(dev, { cbLoanBalance: 1000, cbLoanBalanceAsOf: '2026-01-05', cbLiquidationPrice: 40000, cbLiquidationPriceAsOf: '2026-01-05',
    coldStorageBtc: 0.9, coldStorageBtcAsOf: r() < 0.2 ? null : T(Math.floor(r() * 60)) }, inStep(dev.dayLog, dev.deletedDayEvents, true));
  Object.assign(bak.plan.settings, { coldStorageBtc: 0.5, ...(r() < 0.8 ? { coldStorageBtcAsOf: T(Math.floor(r() * 60)) } : {}) },
    inStep(bak.plan.records.dayLog as DayEvent[], bak.plan.records.deletedDayEvents, false));
  return { dev, bak };
}
function world(seed: number) {
  return seed > 600 ? enrich(baseWorld(seed), seed) : baseWorld(seed);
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
  const RICH = SEEDS.filter((seed) => seed > 600);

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
      variantD: 0, keptByTheRule: 0, restsOnDeleted: 0,
    };
    const PAIRS = [...APPLY_FIELDS].filter((k) => k.endsWith('AsOf') && APPLY_FIELDS.has(k.slice(0, -4))).map((a) => [a.slice(0, -4), a] as const);
    expect(PAIRS.length, 'COUNTS the four dated pairs').toBe(4);
    for (const seed of SEEDS) {
      const { dev, bak } = world(seed);
      const { records, settings, counts: c, undo, deletedHere } = planRestore(dev, bak);
      const r = bak.plan.records, fileDays = r.dayLog as DayEvent[], fileMonths = r.monthlyLog as MonthlyLogEntry[];
      const after = new Set(records.dayLog.map((e) => e.id)), monthsAfter = new Set(records.entries.map((e) => e.month));
      const held = new Set(dev.dayLog.filter((e) => !underOwnNote(dev, e) && after.has(e.id)).map((e) => e.id)).size, heldMonths = dev.monthlyLog.filter((e) => monthsAfter.has(e.month)).length;
      expect(records.dayLog.length, `COUNTS seed ${seed}: entries after = held + brought back`).toBe(held + c.days.broughtBack);
      expect(c.days.kept + c.days.already + c.days.updated, `COUNTS seed ${seed}: every held entry is counted once`).toBe(held);
      expect(records.entries.length, `COUNTS seed ${seed}: months after = held + brought back`).toBe(heldMonths + c.months.broughtBack);
      expect(c.months.kept + c.months.already + c.months.updated, `COUNTS seed ${seed}: every held month is counted once`).toBe(heldMonths);
      expect('simpleMode' in settings, `COUNTS seed ${seed}: prefs are written only on a device not in use`).toBe(!c.inUse);
      const noPlanYet = dev.nostrAuthEnabled === true && !dev.planLoaded;   // signed in, its plan not loaded (5c)
      expect(c.undoable, `COUNTS seed ${seed}: an Undo is promised where there is something to undo on a device in use that holds its plan`).toBe(c.inUse && undo.length > 0 && !noPlanYet);
      // What stays deleted is listed, absent from the journal, and its note is this device's own — whatever its age.
      expect(deletedHere.length, `COUNTS seed ${seed}: the list is the count`).toBe(c.days.stayDeleted);
      for (const e of deletedHere) {
        expect(after.has(e.id), `COUNTS seed ${seed}: ${e.id} is listed as deleted and is in the journal`).toBe(false);
        expect(records.dayLogDeletions[e.id], `COUNTS seed ${seed}: ${e.id}'s note is kept`).toBe(dev.deletedDayEvents[e.id]);
        reached.agedNoteHolds += dev.deletedDayEvents[e.id] < T(90) ? 1 : 0;
      }
      // A dated figure this device keeps is not written at all.
      // A pair is written whole or not at all; `datedKept` is the pairs the file carries and the restore does not write.
      for (const [figure, asOf] of PAIRS) if (asOf in settings) expect(figure in settings, `COUNTS seed ${seed}: ${asOf} written without its figure`).toBe(true);
      if (c.inUse) expect(c.datedKept, `COUNTS seed ${seed}: a kept pair is written`).toBe(PAIRS.filter(([f, a]) => f in bak.plan.settings && !(f in settings) && !(a in settings)).length);
      reached.rich += seed > 600 ? 1 : 0;
      // R4b's own work, reached (v1.5): a pair kept though this device's date is NOT the newer — the journal's rule kept
      // it, not R4 — and a figure of the file's that rests on a reading deleted here and held in no other copy.
      const FIELD: Record<string, 'strikeBal' | 'cbBal' | 'cbLiqPrice'> = { advisorActualBlocBalance: 'strikeBal', cbLoanBalance: 'cbBal', cbLiquidationPrice: 'cbLiqPrice' };
      const devSide = dev as Record<string, unknown>, fileSide = bak.plan.settings;
      for (const [f, a] of PAIRS) {
        if (!c.inUse || !(f in FIELD) || !(f in fileSide)) continue;
        const mineNewer = typeof devSide[a] === 'string' && (devSide[a] as string) < '2090' && (fileSide[a] == null || (devSide[a] as string) > (fileSide[a] as string));
        reached.keptByTheRule += !(f in settings) && !mineNewer ? 1 : 0;
        const rests = (e: DayEvent) => e.kind === 'balanceReading' && e.date === fileSide[a] && e.reading[FIELD[f]] === fileSide[f];
        const orphaned = deletedHere.some(rests) && !records.dayLog.some(rests);
        reached.restsOnDeleted += orphaned ? 1 : 0;
        // …and such a figure is never written as the file has it over a figure of this device's: it fell back, or this
        // device's stands (v1.6: a device that never dated the figure has none to stand — ⭐ R4B NO FIGURE HERE, HISTORIES)
        if (orphaned && typeof devSide[a] === 'string') expect(f in settings && settings[f] === fileSide[f] && settings[a] === fileSide[a], `COUNTS seed ${seed}: ${f} rests on a reading that stays deleted, and is written`).toBe(false);
      }
      reached.variantD += seed > 600 && deletedHere.some((e) => e.id === 'xf') ? 1 : 0;
      reached.newestIsMine += seed > 600 && c.inUse && ['xd', 'xa'].includes(latestReading(records.dayLog)?.id ?? '') ? 1 : 0;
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
      reached.datedGoes += c.datedKept === 0 && settings.advisorActualBlocBalance === 5000 ? 1 : 0;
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
    // R4b's own grounds, exactly (v1.6): "above 0" would pass on a single world (Claude Code's lead 8).
    expect([reached.variantD, reached.keptByTheRule, reached.restsOnDeleted], 'NON-VACUITY: R4b\'s grounds, counted').toEqual([87, 511, 288]);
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

  it('⭐ NEXT ENTRY KEEPS IT — where both sides hold their figures in step with their readings, the journal\'s own rule moves nothing after the restore (Medium A)', () => {
    let moved = 0;
    for (const seed of RICH) {
      const { dev, bak } = world(seed);
      const p = planRestore(dev, bak);
      expect(nextEntryMoves(dev, p), `NEXT ENTRY seed ${seed}`).toEqual({});
      moved += p.counts.inUse && ['xd', 'xa'].includes(latestReading(p.records.dayLog)?.id ?? '') ? 1 : 0;
    }
    expect(moved, 'NEXT ENTRY non-vacuity: seeds where this device\'s own reading is the newest').toBeGreaterThan(30);
  });

  it('⭐ EMPTY DEVICE — no plan loaded, nothing logged: the journal is the backup\'s as a pull\'s merge holds it, and the settings the file\'s, key for key', () => {
    for (const seed of SEEDS) {
      const { bak } = world(seed);
      const r = bak.plan.records;
      // …even a figure this device typed and dated after the file's, and its own layout: the backup becomes its plan.
      const p = planRestore(device({ planLoaded: false, simpleMode: true, advisorActualBlocBalance: 7, advisorActualBlocBalanceAsOf: '2026-12-01' }), bak);
      const alone = mergeRecords({ entries: [], deletions: {}, dayLog: [], dayLogDeletions: {} },
        { entries: r.monthlyLog as MonthlyLogEntry[], deletions: r.deletedMonths, dayLog: r.dayLog as DayEvent[], dayLogDeletions: r.deletedDayEvents }, { preferLocalOnTie: true });
      expect(journal(p.records), `EMPTY DEVICE seed ${seed}: the journal`).toBe(journal(alone));
      expect(p.settings, `EMPTY DEVICE seed ${seed}: the settings`).toEqual(bak.plan.settings);
      expect(p.counts.inUse).toBe(false);
    }
  });
});
