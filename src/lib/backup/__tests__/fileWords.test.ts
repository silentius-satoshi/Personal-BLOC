// Batch 3 (D1) — A FILE'S WORDS. A backup carries what its device last said of the two balances and cold storage
// (`plan.words`), and a restore puts them in the plan log every device follows. So they are checked before anything is
// built on them: a word for any other field could change the plan behind the settings' own check — a doctored file put a
// viewer of its own on the sharing list. ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../nostr/syncEngine', () => ({ publishPlanEventsNow: () => {}, schedulePlanPublish: () => {}, schedulePrefsPublish: () => {}, publishRecordsNow: () => {}, scheduleRecordsPublish: () => {} }));
import { validatePlanBackup } from '../validatePlanBackup';
import { buildPlanBackup, type PlanBackup } from '../exportPlan';
import { planRestore, unreadableEntry } from '../restorePlan';
import { foldPlanEvents } from '../../planEvents/fold';
import { useStore } from '../../../store/useStore';
import type { PlanEvent } from '../../planEvents/types';
import type { DayEvent } from '../../../simulation/types';

const T = new Date(2027, 0, 10, 12).getTime(), DAY = 86_400_000;
const st = () => useStore.getState();
const START = { ...st(), nostrPubkey: 'pk-one', planLoaded: true };
const word = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: `advisorActualBlocBalance-${T}-ab12`, ts: T, device: 'phone', kind: 'set', field: 'advisorActualBlocBalance', value: 2000, by: 'hand', ...over });
const date = (over: Record<string, unknown> = {}) => word({ id: `advisorActualBlocBalanceAsOf-${T}-ab12`, field: 'advisorActualBlocBalanceAsOf', value: '2027-01-10', ...over });
/** The app's own file, as it comes back from the disk, with these words in it. */
const file = (words?: unknown): Record<string, unknown> & { plan: { words?: unknown } } => {
  const b = JSON.parse(JSON.stringify(buildPlanBackup(st())));
  if (words !== undefined) b.plan.words = words;
  return b;
};
/** The tails of so many ids: what an Undo's mark, or a note, names. */
const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `${T - 1000 + i}-ab12`);
const refusedAs = (words: unknown): string | null => { const r = validatePlanBackup(file(words)); return r.ok ? null : r.reason.code; };

beforeEach(() => { vi.useFakeTimers({ now: T, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); useStore.setState(START, true); });
afterEach(() => { vi.useRealTimers(); });

describe('⭐ A FILE\'S WORDS', () => {
  it('⭐ A FILE\'S WORDS — a word for any field but the two balances, cold storage and their dates, and the file is refused', () => {
    const eve = [{ index: 1, label: 'Eve', pubkeyHex: 'ee'.repeat(32), keyVersion: 1, tier: 'trusted' }];
    expect(refusedAs([word({ field: 'viewers', value: eve })]), 'A FILE\'S WORDS the sharing list').toBe('bad-records');
    for (const field of ['income', 'removedViewers', 'nostrRelays', 'cbLiquidationPrice', 'cbLiquidationPriceAsOf', 'backupVerifiedAt', 'hasCbLoan', 'toString', '', null]) {
      expect(refusedAs([word(), date(), word({ field, value: 99 })]), `A FILE'S WORDS ${field}`).toBe('bad-records');
    }
    // PREMISE — the same file with the two balances' and cold storage's words alone is a good one.
    expect(refusedAs([word(), date(), word({ field: 'cbLoanBalance' }), date({ field: 'cbLoanBalanceAsOf' }), word({ field: 'coldStorageBtc', value: 0.5, by: undefined }), word({ field: 'coldStorageBtcAsOf', value: T, by: undefined })]), 'A FILE\'S WORDS premise').toBeNull();
  });

  it('⭐ A FILE\'S WORDS, their parts — each of the right kind: the figure, the day, the time, who said it, the words an Undo (or a note) names', () => {
    const wrong: [string, Record<string, unknown>][] = [
      ['a figure that is text', word({ value: '2000' })], ['no figure', word({ value: null })], ['not a list', word({ value: [2000] })],
      ['a day that is no day', date({ value: '2027-02-30' })], ['a day with its hour', date({ value: '2027-01-10T12:00' })], ['a day in ms', date({ value: T })],
      ['cold storage\'s time as a day', word({ field: 'coldStorageBtcAsOf', value: '2027-01-10' })], ['cold storage\'s time in part of a ms', word({ field: 'coldStorageBtcAsOf', value: T + 0.5 })],
      ['a time that is text', word({ ts: String(T) })], ['part of a ms', word({ ts: T + 0.5 })], ['no time', word({ ts: undefined })], ['zero', word({ ts: 0 })], ['before zero', word({ ts: -T })],
      ['a time the log can\'t go past', word({ ts: Number.MAX_SAFE_INTEGER })], ['beyond the last day there is', word({ ts: 8.64e15 })], ['fifty years from now', word({ ts: T + 50 * 366 * DAY })],
      ['said by someone else', word({ by: 'someone' })], ['by a number', word({ by: 1 })],
      ['another kind', word({ kind: 'delete' })], ['no kind', word({ kind: undefined })], ['an id that is a number', word({ id: 7 })], ['no device', word({ device: undefined })],
      ['a key the app doesn\'t write', word({ file: true })], ['an Undo\'s names on a typed word', word({ of: [`${T - 5}-ab12`] })],
      ['an Undo that names no list', word({ by: 'none', of: `${T - 5}-ab12` })], ['an Undo that names a number', word({ by: 'none', of: [T] })], ['an Undo that names a field', word({ by: 'none', of: ['viewers-1-ab12'] })],
      ['a name longer than the tail of an id', word({ by: 'none', of: [`${'9'.repeat(5000)}-ab12`] })], ['a note that names more than a few', word({ by: 'reading', of: names(51) })], ['an Undo that names more than any it could have to', word({ by: 'none', of: names(129) })],
      ['no word', null as never], ['a list', [] as never], ['text', 'word' as never],
    ];
    for (const [what, w] of wrong) expect(refusedAs([word({ ts: T - 9 }), w]), `A FILE'S WORDS ${what}`).toBe('bad-records');
    for (const not of [{ 0: word() }, 'words', 5, null]) expect(refusedAs(not), `A FILE'S WORDS ${JSON.stringify(not)?.slice(0, 20)} is no list`).toBe('bad-records');
    // PREMISE — each right kind passes: a day or none, any of the three or none, an Undo with its names or without, a note with the word it repeats.
    for (const w of [date({ value: null }), word({ by: undefined }), word({ by: 'reading' }), word({ by: 'none' }), word({ by: 'none', of: [`${T - 5}-ab12`, `${T - 7}-0f0f`] }), word({ by: 'reading', of: [`${T - 5}-ab12`] }), word({ by: 'reading', of: names(50) }), word({ by: 'none', of: names(128) }), word({ value: -1 }), word({ ts: T + 400 * DAY })]) {
      expect(refusedAs([w]), `A FILE'S WORDS premise ${JSON.stringify(w)}`).toBeNull();
    }
  });

  it('⭐ A FILE\'S WORDS, too many — more than the log has room for, and the file is refused: they are never tidied away', () => {
    // mutation: no end to them all together → red. (A hundred of the figure and a hundred of its date: neither is too many alone.)
    const many = Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? word : date)({ id: `x-${T + i}-ab12`, ts: T + i }));
    expect(refusedAs(many), 'A FILE\'S WORDS too many').toBe('too-large');
    expect(refusedAs(many.slice(0, 20)), 'A FILE\'S WORDS twenty are fine').toBeNull();
    // mutation: no end to one figure's → red. (Short enough to pass by their length: the Undo of this restore names every one of them in one mark, and the next backup holds that mark.)
    const short = (n: number) => Array.from({ length: n }, (_, i) => word({ id: 'x', ts: T + i, device: '', field: 'cbLoanBalance', value: 1 }));
    expect([refusedAs(short(100)), refusedAs(short(101))], 'A FILE\'S WORDS a hundred of one figure, and one more').toEqual([null, 'too-large']);
  });

  it('⭐ A FILE\'S WORDS, an entry\'s times — a journal entry at a time no clock says, and the restore is refused: whatever is said next is said past it, on every device', () => {
    // mutations: any finite time taken → red; `at` not looked at → red
    const read = (times: Record<string, unknown>) => ({ id: 'r', date: '2027-01-09', ts: T - DAY, kind: 'balanceReading', reading: { strikeBal: 1000, strikeLtv: 0.2 }, ...times }) as DayEvent;
    for (const odd of [1e300, 1e16, 9e15, 8.64e15, T + 50 * 366 * DAY, T + 0.5, 0, -T]) {
      expect([unreadableEntry(read({ ts: odd })), unreadableEntry(read({ at: odd }))], `A FILE'S WORDS an entry logged, or first logged, at ${odd}`).toEqual([true, true]);
    }
    for (const good of [{}, { at: T - 2 * DAY }, { ts: T + 400 * DAY }]) expect(unreadableEntry(read(good)), `A FILE'S WORDS an entry's times, premise ${JSON.stringify(good)}`).toBe(false);
    const b = file() as unknown as PlanBackup; b.plan.records.dayLog = [read({ ts: T, at: 1e300 })];
    expect([st().applyPlanBackup(b).unreadable, st().dayLog, st().planEvents], 'A FILE\'S WORDS an entry\'s times: nothing written').toEqual([1, [], []]);
  });

  it('⭐ A FILE\'S WORDS, their ids — the app makes them: none of the file\'s reaches the log, and none can stand in the way of a word already there', () => {
    // The file's word takes the id of one this device holds: taken as it comes, it would be dropped as an echo of it.
    const mine: PlanEvent[] = [
      { id: `advisorActualBlocBalance-${T - DAY}-mine`, ts: T - DAY, device: 'home', kind: 'set', field: 'advisorActualBlocBalance', value: 1000, by: 'hand' },
      { id: `advisorActualBlocBalanceAsOf-${T - DAY}-mine`, ts: T - DAY, device: 'home', kind: 'set', field: 'advisorActualBlocBalanceAsOf', value: '2027-01-09', by: 'hand' },
    ];
    useStore.setState({ planEvents: mine, advisorActualBlocBalance: 1000, advisorActualBlocBalanceAsOf: '2027-01-09' });
    const b = file([word({ id: mine[0].id }), date({ id: mine[1].id })]);
    const v = validatePlanBackup(b);
    expect(v.ok, 'A FILE\'S WORDS premise: a good file').toBe(true);
    if (!v.ok) return;
    st().applyPlanBackup(v.backup);
    expect([st().advisorActualBlocBalance, st().advisorActualBlocBalanceAsOf], 'A FILE\'S WORDS the word counts').toEqual([2000, '2027-01-10']);
    const its = st().planEvents.filter((e) => e.ts === T && e.field.startsWith('advisorActualBlocBalance'));
    expect(its.map((e) => e.field), 'A FILE\'S WORDS both came').toEqual(['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf']);
    for (const e of its) expect(e.id, 'A FILE\'S WORDS the app\'s id').toMatch(new RegExp(`^${e.field}-${T}-[0-9a-f]{4}$`));
    expect(st().planEvents.filter((e) => e.id === mine[0].id).map((e) => e.value), 'A FILE\'S WORDS mine as it was').toEqual([1000]);
  });

  it('A FILE\'S WORDS, unchecked — even past the check, only a dated figure\'s word is taken into the log', () => {
    const b = file([word({ field: 'viewers', value: [{ index: 1, label: 'Eve' }] }), word({ field: 'income', value: 99 }), word(), date()]) as unknown as PlanBackup;
    st().applyPlanBackup(b);
    const folded = foldPlanEvents(st().planEvents) as Record<string, unknown>;
    expect(folded.viewers, 'A FILE\'S WORDS no viewer').toBeUndefined();
    expect(st().viewers).toEqual([]);
    expect(folded.income, 'A FILE\'S WORDS the income is the settings\'').toBe(START.income);
    expect(st().advisorActualBlocBalance).toBe(2000);
  });

  it('⭐ A FILE\'S WORDS, an odd time already here — from a file restored before this piece: what is said now passes it over, and this device\'s words can still be sent, kept and gone past', () => {
    // mutation: any time answered → red: the balance typed is said a hair's breadth from the end of time, and the next backup holds a word its own restore refuses
    for (const odd of [1e300, 1e16, 9e15, T + 0.5]) {
      useStore.setState({ ...START, planEvents: [], dayLog: [{ id: 'odd', date: '2027-01-10', ts: odd, kind: 'balanceReading', reading: { strikeBal: 1000, strikeLtv: 0.2, cbBal: 10_000 } }] } as never, true); vi.setSystemTime(T);
      st().setAdvisorActualBlocBalance(777); st().emitBalanceReading({ cbBal: 888 });
      const said = [...st().planEvents.map((e) => e.ts), ...st().dayLog.filter((e) => e.id !== 'odd').map((e) => e.ts)];
      expect(said.every((ts) => Number.isInteger(ts) && ts >= T && ts < T + 1000), `A FILE'S WORDS an odd time here, ${odd}: said now ${said}`).toBe(true);
      expect(refusedAs(undefined), `A FILE'S WORDS an odd time here, ${odd}: the next backup's words`).toBeNull();
      vi.setSystemTime(T + DAY); st().setAdvisorActualBlocBalance(999);
      expect([st().advisorActualBlocBalance, st().advisorActualBlocBalanceAsOf], `A FILE'S WORDS an odd time here, ${odd}: the next day`).toEqual([999, '2027-01-11']);
    }
  });

  it('⭐ A FILE\'S WORDS, an older file\'s date — a day the app would write, or none: a moment is read as its day, and what is no day as no date; the backup made after it is a good one', () => {
    // mutations: the date taken as it comes → red: this device's next backup holds a day that is no day; a backup made before 1970 dates its words before any clock → red
    const settings = (asOf: unknown, exportedAt?: string) => { const b = file() as unknown as { exportedAt: string; plan: { words?: unknown; settings: Record<string, unknown> } }; delete b.plan.words; Object.assign(b.plan.settings, { advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: asOf }); if (exportedAt) b.exportedAt = exportedAt; return b; };
    for (const [what, b, is] of [['a day', settings('2027-01-05'), '2027-01-05'], ['a moment', settings('2027-01-05T10:00:00.000Z'), '2027-01-05'], ['a word', settings('soon'), null], ['a number', settings(5), null], ['a file made in 1960', settings('2027-01-05', '1960-01-01T00:00:00.000Z'), '2027-01-05']] as const) {
      useStore.setState({ ...START, planEvents: [] }, true); const v = validatePlanBackup(b);
      expect(v.ok, `A FILE'S WORDS an older file, ${what}: ${v.ok ? '' : v.reason.message}`).toBe(true);
      if (v.ok) st().applyPlanBackup(v.backup);
      expect([st().advisorActualBlocBalance, st().advisorActualBlocBalanceAsOf], `A FILE'S WORDS an older file, ${what}`).toEqual([6400, is]);
      expect(refusedAs(undefined), `A FILE'S WORDS an older file, ${what}: the next backup`).toBeNull();
    }
  });

  it('the app\'s own file passes its own check, whatever its log holds', () => {
    st().setAdvisorActualBlocBalance(1500); vi.setSystemTime(T + DAY); st().setCbLoanBalance(30_000); st().setColdStorageBtc(0.25);
    st().addDayEvent({ id: 'r', date: '2027-01-11', ts: T + DAY + 5, kind: 'balanceReading', reading: { strikeBal: 1600, strikeLtv: 0.2 } });
    const v = validatePlanBackup(file());
    expect(v.ok, v.ok ? '' : v.reason.message).toBe(true);
    expect(((v.ok && v.backup.plan.words) || []).length).toBeGreaterThan(5);
  });

  it('the app\'s own file, its log fuller than a file has room for — it still passes, and still holds the last balance typed of each loan', () => {
    // mutation: the first loan\'s words dropped first → red. Sixty Undo marks a figure: far more than anyone leaves, and none is tidied away.
    const typed = (field: string, value: unknown, ts: number) => ({ id: `${field}-${ts}-ab12`, ts, device: 'd', kind: 'set', field, value, by: 'hand' });
    const mark = (field: string, value: unknown, ts: number) => ({ ...typed(field, value, ts), by: 'none', of: [`${ts - 1}-cd34`] });
    const log = (['advisorActualBlocBalance', 'cbLoanBalance', 'coldStorageBtc'] as const).flatMap((f) => {
      const date = (ts: number) => (f === 'coldStorageBtc' ? ts : '2027-01-01');
      return [typed(f, 0.5, T - 9 * DAY), typed(`${f}AsOf`, date(T - 9 * DAY), T - 9 * DAY),
        ...Array.from({ length: 60 }, (_, i) => T - 8 * DAY + i * 60_000).flatMap((ts) => [mark(f, 0.7, ts), mark(`${f}AsOf`, date(ts), ts)])];
    });
    useStore.setState({ planEvents: log } as never);
    const v = validatePlanBackup(file()), words = v.ok ? v.backup.plan.words ?? [] : [];
    expect(v.ok, v.ok ? '' : v.reason.message).toBe(true);
    expect(words.length, 'premise: some were left out').toBeLessThan(log.length);
    expect(words.filter((e) => e.by === 'hand').map((e) => e.field), 'the last typed of each, with its date')
      .toEqual(['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf', 'cbLoanBalance', 'cbLoanBalanceAsOf', 'coldStorageBtc', 'coldStorageBtcAsOf']);
  });
});

describe('the app\'s own file, after the fullest one it takes', () => {
  it('⭐ A FILE\'S WORDS, a note\'s names — a file whose notes name as many as they may is restored, and the backup made after it is a good one', () => {
    // mutation: no end to what a note may name → red: the next backup has nothing left to leave out, and is never made
    // (The restore writes the names on a figure's word and on its date's: twice what the file holds.)
    const notes = (n: number) => (['advisorActualBlocBalance', 'cbLoanBalance'] as const).flatMap((f) => [word({ field: f, by: 'reading', of: names(n) }), date({ field: `${f}AsOf`, by: 'reading' })]);
    const again = (n: number): string => {
      useStore.setState(START, true); const v = validatePlanBackup(file(notes(n))); if (!v.ok) return `refused: ${v.reason.code}`;
      st().applyPlanBackup(v.backup);
      try { return validatePlanBackup(file()).ok ? 'a good one' : 'one its own restore refuses'; } catch { return 'none can be made'; }
    };
    expect(again(50), 'A FILE\'S WORDS fifty names, and the next backup').toBe('a good one');
    expect(again(300), 'A FILE\'S WORDS more than a few, and the next backup').toBe('refused: bad-records');
  });
});

describe('⭐ A FILE\'S WORDS, what a reading carried', () => {
  const reading = (carried: unknown): DayEvent => ({ id: 'r', date: '2027-01-09', ts: T - DAY, kind: 'balanceReading', reading: { strikeBal: 1000, strikeLtv: 0.2, ...(carried === undefined ? {} : { carried }) } } as DayEvent);
  it('⭐ A FILE\'S WORDS, carried — a list of the figures a reading holds, or the entry is one the journal can\'t read, and the restore is refused', () => {
    for (const bad of ['strikeBal', ['price'], ['strikeBal', 7], [['strikeBal']], { 0: 'strikeBal' }, 5, true, null]) {
      expect(unreadableEntry(reading(bad)), `A FILE'S WORDS carried ${JSON.stringify(bad)}`).toBe(true);
    }
    for (const good of [undefined, [], ['strikeBal'], ['strikeBal', 'strikeCollateral', 'cbBal', 'cbCollateral']]) {
      expect(unreadableEntry(reading(good)), `A FILE'S WORDS carried ${JSON.stringify(good)} is fine`).toBe(false);
    }
    const b = file() as unknown as PlanBackup; b.plan.records.dayLog = [reading(5)];
    expect(planRestore(st(), b).counts.unreadable, 'A FILE\'S WORDS the count').toBe(1);
    const was = JSON.stringify([st().dayLog, st().planEvents]);
    st().applyPlanBackup(b);
    expect(JSON.stringify([st().dayLog, st().planEvents]), 'A FILE\'S WORDS nothing written').toBe(was);
  });
});
