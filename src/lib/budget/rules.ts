/**
 * The budget's maths — pure, whole cents in and out, no clock and no store: a screen hands in the budget and the month.
 * Each rule is the private planner's, so its figures and the skeleton's can be laid side by side.
 */
import type { Bill, Budget, Cents, Income, MonthRow, Ym } from './types';

const sum = (xs: readonly Cents[]): Cents => xs.reduce((a, b) => a + b, 0);
const pad = (n: number): string => String(n).padStart(2, '0');

export const ymAdd = (ym: Ym, k: number): Ym => {
  const n = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + k;
  return `${Math.floor(n / 12)}-${pad((n % 12) + 1)}`;
};
export const daysIn = (ym: Ym): number => {
  const y = Number(ym.slice(0, 4)); const m = Number(ym.slice(5, 7));
  return m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;
};
/** The due day in that month; the 31st of a shorter month is its last day. */
export const dueIn = (ym: Ym, day: number | null): string | null => (day == null ? null : `${ym}-${pad(Math.min(day, daysIn(ym)))}`);

/** `k` months on, never to before the budget's first: there is nothing there, and its lists would read as bills long overdue. */
export const stepFrom = (b: Budget, ym: Ym, k: number): Ym => { const to = ymAdd(ym, k); return b.start !== null && to < b.start ? b.start : to; };

export const isMade = (b: Budget, ym: Ym): boolean => b.months.some((m) => m.ym === ym);
export const isOpen = (r: MonthRow): boolean => r.status === 'due' || r.status === 'part';
const hasPaid = (r: MonthRow): boolean => r.status === 'paid' || r.status === 'part';
/** What a line still asks for: nothing once paid or skipped, the rest of a part payment, and 0 while it has no amount. */
export const leftOf = (r: MonthRow): Cents => (isOpen(r) ? Math.max(0, (r.amount ?? 0) - (r.status === 'part' ? r.paid ?? 0 : 0)) : 0);

const inMonth = (x: { active: boolean; only: Ym | null }, ym: Ym): boolean => x.active && (x.only === null || x.only === ym);
const rowOfBill = (b: Bill, ym: Ym): MonthRow => ({
  id: `${ym}_${b.id}`, ym, kind: b.kind, name: b.name, who: b.who, due: dueIn(ym, b.dueDay), planned: b.amount, amount: b.amount,
  status: 'due', paid: null, paidOn: null, at: null, from: b.from, pays: b.pays, payer: b.payer, note: b.note, coinPct: 0, coin: 'BTC', toCoin: null,
});
const rowOfIncome = (n: Income, ym: Ym): MonthRow => ({
  id: `${ym}_in-${n.id}`, ym, kind: 'income', name: n.name, who: '', due: dueIn(ym, n.day), planned: n.amount, amount: n.amount,
  status: 'due', paid: null, paidOn: null, at: null, from: null, pays: null, payer: null, note: '', coinPct: n.coinPct, coin: n.coin, toCoin: null,
});
const byDue = (a: MonthRow, b: MonthRow): number => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.name.localeCompare(b.name);

/** A month's lines: its own once it is made, else what the lists would put in it. By due day, no day last. */
export const rowsOf = (b: Budget, ym: Ym): MonthRow[] =>
  (isMade(b, ym) ? b.rows.filter((r) => r.ym === ym)
    : [...b.bills.filter((x) => inMonth(x, ym)).map((x) => rowOfBill(x, ym)), ...b.income.filter((x) => inMonth(x, ym)).map((x) => rowOfIncome(x, ym))])
    .sort(byDue);

export interface MonthFacts { made: boolean; bills: number; planned: Cents; paid: Cents; left: Cents; open: number; noAmount: number }
/** A month's bills: subscriptions are spending, and a bill someone else pays is in no total. */
export function monthFacts(b: Budget, ym: Ym): MonthFacts {
  const bills = rowsOf(b, ym).filter((r) => r.kind === 'bill' && r.payer === null);
  const open = bills.filter(isOpen);
  return {
    made: isMade(b, ym), bills: bills.length, planned: sum(bills.map((r) => r.planned ?? 0)), paid: sum(bills.filter(hasPaid).map((r) => r.paid ?? 0)),
    left: sum(bills.map(leftOf)), open: open.length, noAmount: open.filter((r) => r.amount === null).length,
  };
}

export interface SpendFacts { total: Cents; byCard: Map<string, Cents>; categories: { id: string; name: string; used: Cents; amount: Cents; left: Cents }[] }
/** A month's spending: its purchases, refunds taken off, and the subscriptions paid. */
export function spendFacts(b: Budget, ym: Ym): SpendFacts {
  const buys = b.purchases.filter((p) => p.ym === ym);
  const subs = isMade(b, ym) ? rowsOf(b, ym).filter((r) => r.kind === 'sub' && hasPaid(r)) : [];
  const byCard = new Map<string, Cents>();
  for (const a of b.accounts) if (a.spends) byCard.set(a.id, sum(buys.filter((p) => p.card === a.id).map((p) => p.amount)) + sum(subs.filter((r) => r.from === a.id).map((r) => r.paid ?? 0)));
  return {
    total: sum(buys.map((p) => p.amount)) + sum(subs.map((r) => r.paid ?? 0)), byCard,
    categories: [...b.categories].sort((x, y) => x.order - y.order).map((c) => {
      const used = sum(buys.filter((p) => p.category === c.id).map((p) => p.amount));
      return { id: c.id, name: c.name, used, amount: c.amount, left: c.amount - used };
    }),
  };
}

/** What a card or a loan owes now: the balance typed, moved by every entry dated after it — on its own day, by those made later that day. */
export function owedOn(b: Budget, id: string): Cents {
  const a = b.accounts.find((x) => x.id === id);
  if (!a) return 0;
  const since = (day: string | null, at: number | null): boolean => day !== null && (day > (a.asOf ?? '') || (day === a.asOf && !!at && !!a.at && at > a.at));
  let c = a.balance;
  for (const r of b.rows) {
    if (!hasPaid(r) || r.kind === 'income' || !since(r.paidOn, r.at)) continue;
    if (r.pays === id) c -= r.paid ?? 0;
    if (r.from === id) c += r.paid ?? 0;
  }
  for (const p of b.purchases) if (p.card === id && since(p.date, p.at)) c += p.amount;
  for (const m of b.months) if (m.left && m.left.card === id && since(m.left.on, m.left.at)) c -= m.left.cards;
  return c;
}

export const yearFacts = (b: Budget, year: number): { months: { ym: Ym; facts: MonthFacts | null }[]; planned: Cents } => {
  const months = Array.from({ length: 12 }, (_, k) => `${year}-${pad(k + 1)}`)
    .map((ym) => ({ ym, facts: b.start === null || ym < b.start ? null : monthFacts(b, ym) }));
  return { months, planned: sum(months.map((m) => m.facts?.planned ?? 0)) };
};

/**
 * What the budget hands the loan plan, three figures a month: paid onto the loan, borrowed to pay bills, and bitcoin
 * bought — the leftover's, and what the money in bought by itself. Worked out to be shown; nothing writes them into the
 * journal or the month's log: the owner logs them, as today.
 */
export function loanFigures(b: Budget, ym: Ym): { paidOnLoan: Cents; borrowed: Cents; bitcoinBought: Cents } {
  const left = b.months.find((m) => m.ym === ym)?.left ?? null;
  const rows = isMade(b, ym) ? rowsOf(b, ym) : [];
  return {
    paidOnLoan: left?.loan ?? 0,
    borrowed: sum(rows.filter((r) => r.kind !== 'income' && r.payer === null && r.from === 'loan' && hasPaid(r)).map((r) => r.paid ?? 0)),
    bitcoinBought: (left?.btc ?? 0) + sum(rows.filter((r) => r.kind === 'income' && r.status === 'paid' && r.coin === 'BTC').map((r) => r.toCoin ?? 0)),
  };
}
