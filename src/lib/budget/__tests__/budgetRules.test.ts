import { describe, expect, it } from 'vitest';
import { emptyBudget, type Budget } from '../types';
import { daysIn, dueIn, leftOf, loanFigures, monthFacts, owedOn, rowsOf, spendFacts, stepFrom, yearFacts, ymAdd } from '../rules';
import { INCOMPLETE, MAX_BYTES, NOT_A_BACKUP, TOO_LARGE, readPlannerBackup, unreadable } from '../readPlanner';
import { plannerBackup, plannerLists } from './plannerBackup';

/** The household budget's skeleton (docs/claude/budget.md): its maths and its backup reader. Invented, round figures. Each
 *  ⭐ names the edit that turns it red. */
const open = (lists = plannerLists()): Budget => {
  const r = readPlannerBackup(plannerBackup(lists));
  if (!r.ok) throw new Error(r.why);
  return r.budget;
};

describe('the budget’s maths', () => {
  it('⭐ WHOLE CENTS — every amount in a budget is whole cents, from a file in dollars (Math.round dropped from `cents`)', () => {
    const b = open();
    const amounts = [...b.bills.map((x) => x.amount), ...b.rows.flatMap((x) => [x.planned, x.amount, x.paid, x.toCoin]), ...b.purchases.map((x) => x.amount), ...b.accounts.flatMap((x) => [x.balance, x.limit]), ...b.categories.map((x) => x.amount)];
    expect(amounts.length).toBeGreaterThan(30);
    for (const a of amounts) expect(a === null || Number.isInteger(a), String(a)).toBe(true);
    expect(b.purchases.map((p) => p.amount)).toEqual([8000, 15010, -2005, 435]);
  });

  it('⭐ THE MONTH — what is left counts a part payment’s rest, never a skipped line; a bill someone else pays and a subscription are in no bill total (`payer === null` or `kind === bill` dropped)', () => {
    const b = open();
    expect(monthFacts(b, '2027-01')).toEqual({ made: true, bills: 3, planned: 110000, paid: 108000, left: 7000, open: 1, noAmount: 0 });
    const skipped = open({ ...plannerLists(), items: { x: { ...plannerLists().items['2027-01_b2'], status: 'skip' } } });
    expect(leftOf(skipped.rows[0])).toBe(0);
  });

  it('⭐ NOT MADE YET — a month not made shows what the lists would put in it: no one-off of another month, nothing switched off, the 31st on its last day', () => {
    const b = open();
    expect(rowsOf(b, '2027-02').map((r) => [r.name, r.due])).toEqual([
      ['Rent', '2027-02-01'], ['Music', '2027-02-05'], ['Phone', '2027-02-10'], ['Pay', '2027-02-15'], ['Card payment', '2027-02-28'], ['Water', null],
    ]);
    expect(monthFacts(b, '2027-02')).toEqual({ made: false, bills: 3, planned: 110000, paid: 0, left: 110000, open: 3, noAmount: 1 });
    expect(rowsOf(b, '2027-03').some((r) => r.name === 'Yearly renewal')).toBe(true);
  });

  it('⭐ SINCE ITS DAY — a balance is moved by what is dated after it, and on its own day by what was entered later (`at > a.at` made `at >= 0`)', () => {
    // 500 typed on the 10th; the 9th's 80 is in it already; +150.10 −20.05 bought, −30 paid, +10 music, −25 of the leftover
    expect(owedOn(open(), 'a1')).toBe(50000 + 15010 - 2005 - 3000 + 1000 - 2500);
    const sameDay = (at: number) => open({ ...plannerLists(), items: {}, months: {}, purchases: { p: { ...plannerLists().purchases.p1, date: '2027-01-10', at } } });
    expect(owedOn(sameDay(999), 'a1')).toBe(50000);
    expect(owedOn(sameDay(1001), 'a1')).toBe(58000);
    expect(owedOn(open(), 'a2')).toBe(300000);
    expect(owedOn(open(), 'gone')).toBe(0);
  });

  it('⭐ SPENT — purchases less refunds, and the subscriptions paid; a budget’s own purchases alone use it', () => {
    const f = spendFacts(open(), '2027-01');
    expect(f.total).toBe(8000 + 15010 - 2005 + 435 + 1000);
    expect([...f.byCard]).toEqual([['a1', 8000 + 15010 - 2005 + 1000]]);
    expect(f.categories).toEqual([{ id: 'g1', name: 'Groceries', used: 21005, amount: 20000, left: -1005 }]);
  });

  it('⭐ THREE FIGURES — for the loan plan: paid onto the loan, borrowed to pay bills, and bitcoin bought, by the leftover and by itself; another coin is not bitcoin (`coin === BTC` dropped)', () => {
    expect(loanFigures(open(), '2027-01')).toEqual({ paidOnLoan: 30000, borrowed: 5000, bitcoinBought: 4000 + 20000 });
    const other = plannerLists(); other.items['2027-01_in-n1'].coinUnit = 'ZEC';
    expect(loanFigures(open(other), '2027-01').bitcoinBought).toBe(4000);
    expect(loanFigures(open(), '2027-02')).toEqual({ paidOnLoan: 0, borrowed: 0, bitcoinBought: 0 });
  });

  it('THE YEAR — its made months and the ones still planned, none before the start; an empty budget has nothing', () => {
    const y = yearFacts(open(), 2027);
    expect(y.months.filter((m) => m.facts?.made).map((m) => m.ym)).toEqual(['2027-01']);
    expect(y.planned).toBe(110000 * 12 + 6000);
    expect(yearFacts(open(), 2026).months.every((m) => m.facts === null)).toBe(true);
    expect(yearFacts(emptyBudget(), 2027).planned).toBe(0);
    expect(rowsOf(emptyBudget(), '2027-01')).toEqual([]);
  });

  it('⭐ NEVER BEFORE THE FIRST — stepping back stops at the budget’s first month (the `to < b.start` dropped)', () => {
    const b = open();
    expect([stepFrom(b, '2027-02', -1), stepFrom(b, '2027-01', -1), stepFrom(b, '2027-05', -12), stepFrom(b, '2028-03', -12), stepFrom(b, '2027-01', 1)]).toEqual(['2027-01', '2027-01', '2027-01', '2027-03', '2027-02']);
    expect(stepFrom(emptyBudget(), '2027-01', -1)).toBe('2026-12');
  });

  it('the calendar’s arithmetic', () => {
    expect([ymAdd('2027-01', -1), ymAdd('2027-12', 1), ymAdd('2027-05', 12), ymAdd('2027-05', -17)]).toEqual(['2026-12', '2028-01', '2028-05', '2025-12']);
    expect([daysIn('2027-02'), daysIn('2028-02'), daysIn('2100-02'), daysIn('2027-04'), daysIn('2027-12')]).toEqual([28, 29, 28, 30, 31]);
    expect([dueIn('2028-02', 31), dueIn('2027-04', 7), dueIn('2027-04', null)]).toEqual(['2028-02-29', '2027-04-07', null]);
  });
});

describe('the planner’s backup', () => {
  const why = (text: string): string => { const r = readPlannerBackup(text); return r.ok ? 'read' : r.why; };
  it('⭐ ALL OR NOTHING — one entry that can’t be read refuses the file, never a budget with a bill missing (an unreadable entry passed over)', () => {
    const with1 = (list: 'bills' | 'items' | 'purchases' | 'accounts', id: string, ch: Record<string, unknown>) => { const l = plannerLists(); l[list][id] = { ...l[list][id], ...ch }; return why(plannerBackup(l)); };
    expect(why(plannerBackup())).toBe('read');
    for (const [where, ...rs] of [
      ['bills', with1('bills', 'b1', { amount: '1000' }), with1('bills', 'b1', { name: ' ' }), with1('bills', 'b1', { dueDay: 32 }), with1('bills', 'b1', { kind: 'gift' }), with1('bills', 'b1', { onlyYm: '2027-13' }), why(plannerBackup({ ...plannerLists(), bills: { b1: 'Rent' } }))],
      ['months’ bills', with1('items', '2027-01_b1', { status: 'maybe' }), with1('items', '2027-01_b1', { paidOn: 'Jan 1' }), with1('items', '2027-01_b1', { ym: null }), with1('items', '2027-01_in-n1', { coinUnit: 'ETH' })],
      ['purchases', with1('purchases', 'p1', { amount: null }), with1('purchases', 'p1', { date: '' })], ['cards and loans', with1('accounts', 'a1', { kind: 'bank' })],
      ['settings', why(plannerBackup({ ...plannerLists(), meta: { app: { start: 'soon' } } }))], ['months', why(plannerBackup({ ...plannerLists(), months: { January: {} } }))],
    ]) for (const r of rs) expect(r).toBe(unreadable(where));
  });

  it('a file that is something else, incomplete or too large is refused in its own words', () => {
    const { ious: _gone, ...rest } = plannerLists();
    expect([why('hello'), why('[]'), why('{}'), why(JSON.stringify({ app: 'Personal BLOC', data: plannerLists() }))]).toEqual(Array(4).fill(NOT_A_BACKUP));
    expect(why(plannerBackup(rest))).toBe(INCOMPLETE);
    expect(why(' '.repeat(MAX_BYTES + 1))).toBe(TOO_LARGE);
  });

  it('⭐ ANY HOUSEHOLD — people come from the file, you first and the shared home last: no name is written in the code', () => {
    expect(open().people).toEqual([{ id: 'you', name: 'You' }, { id: 'sam', name: 'Sam' }, { id: 'home', name: 'Home' }]);
    expect(open().start).toBe('2027-01');
    expect(open({ ...plannerLists(), meta: {} }).start).toBe('2027-01');
  });
});
