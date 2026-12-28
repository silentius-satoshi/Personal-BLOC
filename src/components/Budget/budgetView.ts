// The Budget page's words and row lines — pure, so they are tested without a screen.
import type { Budget, Cents, MonthRow, Ym } from '../../lib/budget/types';
import { isMade } from '../../lib/budget/rules';
import { fmtUSDCents } from '../../utils/format';

export const BUDGET_TITLE = 'Budget';
export const BUDGET_ROW = 'Being built. Nothing is saved yet';
export const BUDGET_LEAD = 'Your budget planner is being built here. Open a backup from it to see how it will look.';
export const BUDGET_NOT_SAVED = 'Nothing is saved: it’s gone when you leave this page.';
export const BUDGET_OPEN = 'Open a planner backup';
export const BUDGET_CLEAR = 'Clear';

export const BUDGET_TABS = [
  { key: 'month', label: 'Month' }, { key: 'calendar', label: 'Calendar' }, { key: 'spend', label: 'Spend' }, { key: 'debts', label: 'Debts' }, { key: 'year', label: 'Year' },
] as const;
export type BudgetTab = typeof BUDGET_TABS[number]['key'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (ym: Ym): string => MONTHS[Number(ym.slice(5, 7)) - 1];
export const monthLabel = (ym: Ym): string => `${monthName(ym)} ${ym.slice(0, 4)}`;
export const dayLabel = (iso: string): string => `${monthName(iso.slice(0, 7)).slice(0, 3)} ${Number(iso.slice(8, 10))}`;
export const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Dollars and cents, always: a bill is paid to the cent. */
export const money = (c: Cents): string => `${c < 0 ? '−' : ''}${fmtUSDCents(c / 100)}`;

/** The month the page opens on: today's, never one before the budget starts. */
export const openingMonth = (b: Budget, today: string): Ym => { const now = today.slice(0, 7); return b.start !== null && now < b.start ? b.start : now; };

const who = (b: Budget, id: string): string => b.people.find((p) => p.id === id)?.name ?? '';
export const accountName = (b: Budget, id: string | null): string => b.accounts.find((a) => a.id === id)?.name ?? '';

/** A line's second line: whose it is, and where it stands. In a month not made yet nothing is overdue: its lines are the lists', not bills of that month. */
export function rowLine(b: Budget, r: MonthRow, today: string): string {
  const due = r.due === null ? '' : dayLabel(r.due);
  const stands = r.status === 'paid' ? `${r.kind === 'income' ? 'Received' : 'Paid'}${r.paidOn ? ` ${dayLabel(r.paidOn)}` : ''}`
    : r.status === 'skip' ? 'Skipped'
    : r.kind === 'income' ? (due ? `Expected ${due}` : 'Expected this month')
    : !due ? 'No due date' : r.due! < today && isMade(b, r.ym) ? `Overdue, was due ${due}` : `Due ${due}`;
  return [who(b, r.who), stands, r.status === 'part' ? `${money(r.paid ?? 0)} paid so far` : '', r.payer ? `${r.payer} pays` : ''].filter(Boolean).join(' · ');
}

/** A line's figure: what was paid once it is, else its amount; words where it has none yet. */
export const rowAmount = (r: MonthRow): string => { const c = r.status === 'paid' ? r.paid : r.amount; return c === null ? 'No amount yet' : money(c); };
