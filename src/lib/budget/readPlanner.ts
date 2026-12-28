/**
 * Reads the private planner's backup file into a `Budget`. All or nothing: an entry that can't be read refuses the whole
 * file, in words, since a budget with a bill quietly missing looks right and isn't. Dollars become whole cents here and
 * nowhere else. Pure: the text comes in, nothing is kept. ⚠ It takes what the page draws: the planner's cash on hand,
 * leftover order, last year's months and coin amounts are passed over (docs/claude/budget.md), so it is not yet an import.
 */
import type { Account, Bill, Budget, Category, Cents, Income, Iou, Leftover, MonthRow, PaidFrom, Purchase } from './types';

export type PlannerRead = { ok: true; budget: Budget; savedOn: string | null } | { ok: false; why: string };

export const NOT_A_BACKUP = 'That is not a backup from your budget planner.';
export const INCOMPLETE = 'This backup is incomplete, so it was not opened.';
/** Says which list the entry is in: the owner can look there. */
export const unreadable = (where: string): string => `This backup has an entry that can’t be read, in its ${where}, so it was not opened.`;
export const TOO_LARGE = 'That file is too large to be a backup from your budget planner.';
export const MAX_BYTES = 5_000_000;

const LISTS = ['meta', 'bills', 'accounts', 'budgets', 'income', 'ious', 'items', 'purchases', 'months'] as const;
const WHERE: Record<typeof LISTS[number], string> = {
  meta: 'settings', bills: 'bills', accounts: 'cards and loans', budgets: 'budgets', income: 'money in', ious: 'IOUs', items: 'months’ bills', purchases: 'purchases', months: 'months',
};
type Entry = Record<string, unknown>;
const isObj = (x: unknown): x is Entry => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Thrown inside, answered at the door: one unreadable value ends the read. */
class Unreadable extends Error {}
const bad = (): never => { throw new Unreadable(); };

const str = (v: unknown): string => (v == null ? '' : typeof v === 'string' ? v : bad());
const strOrNull = (v: unknown): string | null => str(v) || null;
const name = (v: unknown): string => str(v).trim() || bad();
const num = (v: unknown): number | null => (v == null ? null : typeof v === 'number' && Number.isFinite(v) ? v : bad());
const cents = (v: unknown): Cents | null => { const n = num(v); return n === null ? null : Math.round(n * 100) || 0; };   // `|| 0`: never −0
const need = <T,>(v: T | null): T => (v === null ? bad() : v);
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
const day = (v: unknown): string | null => { const s = str(v); return s === '' ? null : DAY.test(s) ? s : bad(); };
const ym = (v: unknown): string | null => { const s = str(v); return s === '' ? null : YM.test(s) ? s : bad(); };
const dayOfMonth = (v: unknown): number | null => { const n = num(v); return n === null || n === 0 ? null : Number.isInteger(n) && n >= 1 && n <= 31 ? n : bad(); };
const pct = (v: unknown): number => Math.min(100, Math.max(0, num(v) ?? 0));
const from = (v: unknown): PaidFrom => { const s = str(v); return s === '' || s === 'strike' ? 'cash' : s; };
const oneOf = <T extends string>(v: unknown, xs: readonly T[], fallback: T): T => (v == null || v === '' ? fallback : xs.includes(v as T) ? (v as T) : bad());
const coin = (v: unknown): 'BTC' | 'ZEC' => oneOf(v, ['BTC', 'ZEC'], 'BTC');   // none named: bitcoin, the planner's own default. Another is refused, never counted as bitcoin

const bill = (id: string, d: Entry): Bill => ({
  id, name: name(d.name), who: str(d.owner) || 'you', kind: oneOf(d.kind, ['bill', 'sub'], 'bill'), amount: cents(d.amount), dueDay: dayOfMonth(d.dueDay),
  from: from(d.payFrom), pays: strOrNull(d.cardId), payer: strOrNull(d.payer), only: ym(d.onlyYm), active: d.active !== false, note: str(d.note),
});
const income = (id: string, d: Entry): Income => ({
  id, name: name(d.name), amount: cents(d.amount), day: dayOfMonth(d.day), coinPct: pct(d.btcPct), coin: coin(d.unit), only: ym(d.onlyYm), active: d.active !== false,
});
const account = (id: string, d: Entry): Account => ({
  id, name: name(d.name), who: str(d.owner) || 'you', kind: oneOf(d.kind, ['card', 'loan'], 'card'), balance: cents(d.balance) ?? 0, asOf: day(d.asOf), at: num(d.at),
  limit: cents(d.limit), apr: num(d.apr), spends: d.payWith === true,
});
const category = (id: string, d: Entry): Category => ({ id, name: name(d.name), amount: cents(d.amount) ?? 0, card: strOrNull(d.cardId), order: num(d.order) ?? 0 });
const row = (id: string, d: Entry): MonthRow => {
  const kind = oneOf(d.kind, ['bill', 'sub', 'income'], 'bill');
  return {
    id, ym: need(ym(d.ym)), kind, name: name(d.name), who: kind === 'income' ? '' : str(d.owner) || 'you', due: day(d.due), planned: cents(d.planned), amount: cents(d.amount),
    status: oneOf(d.status, ['due', 'part', 'paid', 'skip'], 'due'), paid: cents(d.paid), paidOn: day(d.paidOn), at: num(d.at),
    from: kind === 'income' ? null : from(d.paidFrom), pays: strOrNull(d.cardId), payer: strOrNull(d.payer), note: str(d.note),
    coinPct: pct(d.btcPct), coin: coin(d.coinUnit), toCoin: cents(d.toCoin),
  };
};
const purchase = (id: string, d: Entry): Purchase => {
  const date = need(day(d.date));
  return { id, ym: ym(d.ym) ?? date.slice(0, 7), date, at: num(d.at), amount: need(cents(d.amount)), category: strOrNull(d.budgetId), label: str(d.label), card: strOrNull(d.cardId), note: str(d.note) };
};
const leftover = (v: unknown): Leftover | null => (v == null ? null : !isObj(v) ? bad() : {
  cash: cents(v.cash) ?? 0, cards: cents(v.cards) ?? 0, card: strOrNull(v.cardId), loan: cents(v.loan) ?? 0, btc: cents(v.btc) ?? 0, on: day(v.on), at: num(v.at),
});
const iou = (id: string, d: Entry): Iou => ({ id, person: name(d.person), amount: cents(d.amount) ?? 0, note: str(d.note) });

/** The household, from whose name is on what: 'you' first, the shared 'home' last, the rest by name. */
function peopleOf(ids: Iterable<string>): Budget['people'] {
  const rank = (id: string): number => (id === 'you' ? 0 : id === 'home' ? 2 : 1);
  return [...new Set(ids)].filter(Boolean).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).map((id) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1) }));
}

export function readPlannerBackup(text: string): PlannerRead {
  if (text.length > MAX_BYTES) return { ok: false, why: TOO_LARGE };
  let file: unknown;
  try { file = JSON.parse(text.trim()); } catch { return { ok: false, why: NOT_A_BACKUP }; }
  if (!isObj(file) || file.app !== 'Budget planner' || !isObj(file.data)) return { ok: false, why: NOT_A_BACKUP };
  const data = file.data;
  if (LISTS.some((l) => !isObj(data[l]))) return { ok: false, why: INCOMPLETE };
  let at: typeof LISTS[number] = 'meta';
  const read = <T,>(list: typeof LISTS[number], one: (id: string, d: Entry) => T): T[] => {
    at = list;
    return Object.entries(data[list] as Entry).map(([id, d]) => (id && isObj(d) ? one(id, d) : bad()));
  };
  try {
    const app = (data.meta as Entry).app;
    const start = isObj(app) ? ym(app.start) : null;
    const bills = read('bills', bill); const accounts = read('accounts', account); const rows = read('items', row);
    const months = read('months', (id, d) => ({ ym: need(ym(id)), left: leftover(d.left) })).sort((a, b) => a.ym.localeCompare(b.ym));
    const budget: Budget = {
      start: start ?? months[0]?.ym ?? null,
      people: peopleOf([...bills, ...accounts, ...rows].map((x) => x.who)),
      bills, accounts, rows, months, income: read('income', income), categories: read('budgets', category), ious: read('ious', iou), purchases: read('purchases', purchase),
    };
    const saved = typeof file.exportedOn === 'string' && DAY.test(file.exportedOn) ? file.exportedOn : null;
    return { ok: true, budget, savedOn: saved };
  } catch (e) {
    if (e instanceof Unreadable) return { ok: false, why: unreadable(WHERE[at]) };
    throw e;
  }
}
