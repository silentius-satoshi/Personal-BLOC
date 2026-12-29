import { describe, it, expect } from 'vitest';
import type { DayEvent } from '../types';
import type { PlanEvent } from '../../lib/planEvents/types';
import { asOfField, settleBalance, wordsOwed, type Balance, type BalanceFigure } from '../balances';

// §5b's questions, asked of batch 3's rule (`simulation/balances.ts`). There, a journal action copied the newest reading's figures into the store, held
// off by the date already there; here each balance is worked out from the journal and the plan's log, and "typed" is a word of that log. Selection is by the
// reading's DATE (not ts), a balance typed since stands, and a deleted reading falls back to the newest left. ⚠ SYNTHETIC figures.

const S: BalanceFigure = 'advisorActualBlocBalance', C: BalanceFigure = 'cbLoanBalance';
const NOW = new Date(2025, 0, 20, 12).getTime();
const noon = (date: string): number => new Date(`${date}T12:00:00`).getTime();
let seq = 0;
const reading = (date: string, r: { strikeBal: number; strikeLtv?: number; cbBal?: number; cbLtv?: number }, ts = noon(date) + ++seq): DayEvent =>
  ({ id: `r${++seq}`, date, ts, kind: 'balanceReading', reading: { strikeLtv: 0.1, ...r } });
/** A balance typed that day at noon, as the log keeps it. */
const typed = (value: number, date: string, f: BalanceFigure = S): PlanEvent[] =>
  ([[f, value], [asOfField(f), date]] as const).map(([field, v]) => ({ id: `${field}-${noon(date)}-aaaa`, ts: noon(date), device: 'd', kind: 'set', field, value: v, by: 'hand' }));
/** What the store shows before anything says a balance. */
const FRESH: Balance = { value: 0, asOf: null };
const is = (dayLog: DayEvent[], log: PlanEvent[] = [], f: BalanceFigure = S, shown = FRESH): Balance => settleBalance(dayLog, log, f, shown, NOW);

describe('a reading and a typed balance — the later day wins', () => {
  it('a reading dated after a typed balance sets the balance, and its date', () => {
    expect(is([reading('2025-01-10', { strikeBal: 5000 })], typed(4000, '2025-01-01'))).toEqual({ value: 5000, asOf: '2025-01-10' });
  });

  it('a reading dated before a typed balance does NOT clobber it (manual freshness protected)', () => {
    expect(is([reading('2025-01-10', { strikeBal: 5000 })], typed(4000, '2025-01-15'))).toEqual({ value: 4000, asOf: '2025-01-15' });
  });

  it('nothing said before (never anchored) → the reading applies', () => {
    expect(is([reading('2025-01-10', { strikeBal: 5000 })])).toEqual({ value: 5000, asOf: '2025-01-10' });
  });

  it('idempotent — the log already says what this reading gives → no word is owed (no redundant publish)', () => {
    const log = [reading('2025-01-10', { strikeBal: 5000 })], none = { [S]: FRESH, [C]: FRESH } as Record<BalanceFigure, Balance>;
    const note = wordsOwed([], log, [], none, NOW);
    expect(note, 'premise: the first time, a note of it').toEqual([{ figure: S, value: 5000, date: '2025-01-10', by: 'reading' }]);
    const heard = typed(5000, '2025-01-10').map((e): PlanEvent => ({ ...e, by: 'reading' }));
    expect(wordsOwed(log, log, heard, { ...none, [S]: { value: 5000, asOf: '2025-01-10' } }, NOW)).toEqual([]);
  });
});

describe('the newest reading — by DATE, not ts', () => {
  it('an older-dated reading with a NEWER ts (edited) does NOT win', () => {
    const older = reading('2025-01-01', { strikeBal: 1000 }, 9999);   // edited → high ts
    const newer = reading('2025-01-05', { strikeBal: 5000 }, 100);    // low ts, later DATE
    expect(is([older, newer]).value).toBe(5000);   // date-latest, ignoring ts
  });

  it('same date → latest ts breaks the tie', () => {
    const a = reading('2025-01-05', { strikeBal: 1000 }, 100);
    const b = reading('2025-01-05', { strikeBal: 7000 }, 200);
    expect(is([a, b]).value).toBe(7000);
  });
});

describe('a reading deleted, or moved to another day', () => {
  const note = typed(5000, '2025-01-10').map((e): PlanEvent => ({ ...e, by: 'reading' }));   // what the log noted while the 2025-01-10 reading stood
  it('deleting the reading that WAS the source falls back to the date-latest survivor', () => {
    expect(is([reading('2025-01-05', { strikeBal: 3000 })], note)).toEqual({ value: 3000, asOf: '2025-01-05' });
  });

  it('no reading left → the last figure stays (never nulled), with no date', () => {
    // Before batch 3 its date stayed too: the screen said "as of Jan 10", the day of an entry that is gone.
    expect(is([], note)).toEqual({ value: 5000, asOf: null });
  });

  it('KNOB-SET IMMUNITY — deleting an unrelated same-day reading does NOT clobber a balance typed that day', () => {
    // 8000 typed on Jan 10; an UNRELATED reading of that day (5000) is deleted; the one left is older.
    expect(is([reading('2025-01-05', { strikeBal: 3000 })], typed(8000, '2025-01-10'))).toEqual({ value: 8000, asOf: '2025-01-10' });
  });
});

describe('each loan apart', () => {
  it('a Strike-only reading (no cbBal) → Coinbase untouched, Strike still set', () => {
    const log = [reading('2025-01-10', { strikeBal: 5000 })], words = typed(40_000, '2025-01-01', C);
    expect(is(log, words)).toEqual({ value: 5000, asOf: '2025-01-10' });
    expect(is(log, words, C)).toEqual({ value: 40_000, asOf: '2025-01-01' });
  });

  it('no balanceReading at all, and nothing typed → what the store shows', () => {
    const draw: DayEvent = { id: 'd', date: '2025-01-10', ts: 1, kind: 'draw', amount: 500 };
    expect(is([draw], [], S, { value: 6000, asOf: '2025-01-02' })).toEqual({ value: 6000, asOf: '2025-01-02' });
  });
});
