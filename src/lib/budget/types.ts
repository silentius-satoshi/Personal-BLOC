/**
 * The household budget's shapes — the skeleton (docs/claude/budget.md). The lists are set up once (people, bills, cards
 * and loans, spending categories, money in); a month is made from them; every payment and purchase is one entry; every
 * figure on screen is worked out from those (rules.ts), never stored.
 *
 * Apart from the loan plan by construction: nothing here is a store field, a plan event, a journal entry or a setting,
 * and nothing in the store, the sync, the backup or a viewer's copy reads it (⭐ APART holds the wall).
 */

/** Whole cents. A budget is never a float: a file's dollars are rounded to the cent once, as they are read. */
export type Cents = number;
/** 'yyyy-mm'. */
export type Ym = string;
/** 'yyyy-mm-dd', the wall-clock day. */
export type Day = string;

/** `id` is a household member's key in the lists; `name` is what a screen says. */
export interface Person { id: string; name: string }

export type BillKind = 'bill' | 'sub';
/** What pays: cash, a draw on the loan, something else, or a card by its account's id. */
export type PaidFrom = 'cash' | 'loan' | 'other' | (string & {});

export interface Bill {
  id: string; name: string; who: string; kind: BillKind;
  /** null: it changes each month, so a month asks for it. */
  amount: Cents | null;
  dueDay: number | null;
  from: PaidFrom;
  /** The card or loan it pays down. */
  pays: string | null;
  /** Someone outside the household pays it: shown, never in a total. */
  payer: string | null;
  /** A one-off: in this month alone. */
  only: Ym | null;
  active: boolean;
  note: string;
}

/** Money in. `coinPct` of it buys a coin before it can pay a bill. */
export interface Income { id: string; name: string; amount: Cents | null; day: number | null; coinPct: number; coin: 'BTC' | 'ZEC'; only: Ym | null; active: boolean }

/** A card or a loan. `balance` is as typed at the end of `asOf`; entries dated after it move it (`owedOn`). */
export interface Account {
  id: string; name: string; who: string; kind: 'card' | 'loan';
  balance: Cents; asOf: Day | null; at: number | null;
  limit: Cents | null; apr: number | null;
  /** Purchases are made with it. */
  spends: boolean;
}

export interface Category { id: string; name: string; amount: Cents; card: string | null; order: number }

/** One line of a made month: the list's line, copied, so what was paid stays as it was when the list changes. */
export interface MonthRow {
  id: string; ym: Ym; kind: BillKind | 'income'; name: string; who: string;
  due: Day | null; planned: Cents | null; amount: Cents | null;
  status: 'due' | 'part' | 'paid' | 'skip';
  paid: Cents | null; paidOn: Day | null; at: number | null;
  from: PaidFrom | null; pays: string | null; payer: string | null; note: string;
  coinPct: number; coin: 'BTC' | 'ZEC'; toCoin: Cents | null;
}

/** A minus amount is a refund. */
export interface Purchase { id: string; ym: Ym; date: Day; at: number | null; amount: Cents; category: string | null; label: string; card: string | null; note: string }

/** Where a month's leftover went. */
export interface Leftover { cash: Cents; cards: Cents; card: string | null; loan: Cents; btc: Cents; on: Day | null; at: number | null }

export interface Iou { id: string; person: string; amount: Cents; note: string }

export interface BudgetMonth { ym: Ym; left: Leftover | null }

export interface Budget {
  /** The first month. null: nothing set up yet. */
  start: Ym | null;
  people: Person[];
  bills: Bill[]; income: Income[]; accounts: Account[]; categories: Category[]; ious: Iou[];
  months: BudgetMonth[]; rows: MonthRow[]; purchases: Purchase[];
}

export const emptyBudget = (): Budget => ({
  start: null, people: [], bills: [], income: [], accounts: [], categories: [], ious: [], months: [], rows: [], purchases: [],
});
