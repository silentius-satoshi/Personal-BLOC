// Pure builders for the Daily Mode event sheet (P4b-1, the write path). Standalone — NO React/store/UI.
// The sheet's local field-state (SheetState) → DayEvent[] (buildEventsFromSheet) and the Save gate
// (readingComplete). Kept pure so the LD6 atomic flow+reading write + the LTV fraction conversion are unit-tested.
import type { DayEvent, ReadingFigure } from '../../simulation/types';
import type { PlanEvent } from '../../lib/planEvents/types';
import { bucketEventToMonth, coinsHeld, flowVenue, orderTs, priorStocksForMonth, readingHorizon, READING_FIGURES, statedFigure, type UnreconciledCbFlows } from '../../simulation/logUtils';
import { saidNow } from '../../simulation/balances';
import { computeStrikeLtv } from '../../simulation/strikeCredit';
import { cbBorrowFee } from '../../simulation/runCoinbaseLoan';
import { fmtUSDCents } from '../../utils/format';

/** Sweep 2b — the past-date note, a flow logged for an earlier day with its balances skipped. The flow is written alone,
 *  and the month's balances then come from `rollupMonth`: its own reading when it has one; else the month before's,
 *  carried and marked provisional — only when that month has a reading to carry (`priorStocksForMonth`). The note says
 *  so only then: its old "this month is marked provisional" was false for a month with a reading of its own, or none in
 *  the month before. v1.1: and only when the move itself feeds the month (`feedsMonth`) — a Coinbase or cold
 *  collateral move is journal-only (`COLLATERAL_FEEDS_MONTH`, held to `isMonthlyMeaningful`), so skipping its balances
 *  carries nothing. */
export const PAST_BALANCES_NOTE = "Past date — current balances optional. Skip if you don't have them.";

/** Sweep 3 — the delete confirm states `rollupMonth`'s rule, which is always true: a month with flows and no reading
 *  carries the month before's balances, marked provisional, until a reading is logged. Its old "If a today flow loses
 *  its reading, the month is marked provisional" held only with a reading in the month before to carry. */
export const deleteConfirmText = (month: number): string =>
  `Delete this event? Month ${month} will be re-rolled. If that leaves the month with flows but no reading, it carries `
  + "the month before's balances, marked provisional, until a reading is logged.";
export function pastBalancesNote(dayLog: DayEvent[], advisorStartDate: string, month: number, feedsMonth: boolean): string {
  const ownReading = dayLog.some((e) => e.kind === 'balanceReading' && bucketEventToMonth(e.date, advisorStartDate) === month);
  return !feedsMonth || ownReading || priorStocksForMonth(dayLog, advisorStartDate, month) === undefined
    ? PAST_BALANCES_NOTE
    : `${PAST_BALANCES_NOTE} This month carries the month before's balances, marked provisional, until a reading is logged.`;
}

/**
 * The stale-Coinbase-balance warning shown under the reading's "Coinbase loan balance" field (pure copy over
 * unreconciledCbFlows). Null when no CB flow has been logged since the last CB-bearing reading. The suggested figure is
 * a HINT in copy — never a prefill, never an anchor — and it excludes interest, which is why it says "before interest".
 * Every figure to the cent (plan of record Run 2.1, BL19) — the borrow, its fee, the paydown and the hint.
 */
export function staleCbBalanceNote(u: UnreconciledCbFlows): string | null {
  if (u.events.length === 0) return null;
  const parts: string[] = [];
  if (u.drawn > 0) parts.push(`a ${fmtUSDCents(u.drawn)} Coinbase borrow${u.fees > 0 ? ` (+${fmtUSDCents(u.fees)} fee)` : ''}`);
  if (u.paid > 0) parts.push(`a ${fmtUSDCents(u.paid)} Coinbase paydown`);
  const suggest = u.suggestedCbBal !== null ? ` — about ${fmtUSDCents(u.suggestedCbBal)} before interest` : '';
  return `You logged ${parts.join(' and ')} since your last Coinbase reading. Update this to what Coinbase shows now${suggest}.`;
}

export type SheetType = 'draw' | 'buy' | 'paydown' | 'minPayment' | 'collateral' | 'setBalance';

/** Where a draw/paydown lands. Distinct from CollateralTarget (BTC) so the two can never be confused at a call site. */
export type DebtTarget = 'strike' | 'cb';

/**
 * Per-venue rules for a draw/paydown (mirrors COLLATERAL_TARGET_RULES).
 *  - needsReading: the flow is written WITH a balanceReading (LD6). A Coinbase borrow/paydown is JOURNAL-ONLY — CB debt
 *                  comes from a reading, and the sheet isn't asking you to reconcile that venue — so it is written
 *                  ALONE. Writing one would also re-state the stale pre-filled Coinbase balance as today's.
 */
export const DEBT_TARGET_RULES: Record<DebtTarget, { needsReading: boolean }> = {
  strike: { needsReading: true },
  cb:     { needsReading: false },
};

/** Where a collateral move goes. 'cb' needs a CB loan; 'cold' (self-custody) never does. */
export type CollateralTarget = 'strike' | 'cb' | 'cold';

/**
 * Per-target rules. Every branch that used to be a two-way `cb ? … : <Strike>` — which cold silently fell into —
 * reads this table instead, so the branches are three-way by construction and a forgotten target is a compile error.
 *  - needsReading:  the move is written WITH a balanceReading (LD6). Lenders have a statement; cold does not, and a
 *                   cold move changes neither lender's balance, so demanding their balances would be pure friction.
 *  - ltvWarnVenue:  whose LTV a withdraw can push toward its limit (D5). Cold is pledged to nobody.
 */
export const COLLATERAL_TARGET_RULES: Record<CollateralTarget, { needsReading: boolean; ltvWarnVenue: 'strike' | 'cb' | null }> = {
  strike: { needsReading: true,  ltvWarnVenue: 'strike' },
  cb:     { needsReading: true,  ltvWarnVenue: 'cb' },
  cold:   { needsReading: false, ltvWarnVenue: null },
};

/** Sweep 2b v1.1 — whether a collateral move feeds its month's rollup, as the store decides (`isMonthlyMeaningful`,
 *  dailyRouting.ts): Strike's does; a Coinbase or cold move is journal-only. The past-date note promises a carried,
 *  provisional month only for a move that feeds one (`pastBalancesNote`'s `feedsMonth`); every other sheet that shows
 *  the note feeds its month. ⭐ PAST NOTE holds this table to `isMonthlyMeaningful`, target by target. */
export const COLLATERAL_FEEDS_MONTH: Record<CollateralTarget, boolean> = { strike: true, cb: false, cold: false };

/**
 * EDIT-mode rebuild of a draw/paydown (was inlined in EventSheet.handleSave as `{id,date,ts,kind,amount}` — which
 * DROPPED target: editing a Coinbase borrow's amount silently turned it into a Strike draw, monthly-meaningful again,
 * straight into expensesActual). Preserves id/date/ts/kind (updateDayEvent bumps ts) and the venue.
 *  - Strike → { id, date, ts, kind, amount } — byte-identical to the pre-CB shape.
 *  - CB paydown → + target:'cb' (never a fee).
 *  - CB borrow → + target:'cb' + fee: the STORED fee when the amount is unchanged; otherwise recomputed from
 *    currentCbBalance. ⚠ Approximation: at edit time the balance may already include this borrow (if a reading has
 *    landed since), which can shift the bracket near $250k. Re-typing the same amount never moves the fee.
 */
export function rebuildEditedFlow(
  ev: Extract<DayEvent, { kind: 'draw' | 'paydown' }>, amount: number, currentCbBalance: number,
): DayEvent {
  const { id, date, ts, kind } = ev;
  if (flowVenue(ev) !== 'cb') return { id, date, ts, kind, amount };
  if (kind === 'paydown') return { id, date, ts, kind, amount, target: 'cb' };
  const fee = amount === ev.amount && ev.fee !== undefined ? ev.fee : cbBorrowFee(amount, currentCbBalance);
  return { id, date, ts, kind, amount, target: 'cb', fee };
}

/** The withdraw cap: the target venue's live balance + (edit mode) the original withdraw being replaced. */
export function collateralAvailableFor(
  target: CollateralTarget, bal: { strike: number; cb: number; cold: number }, originalWithdraw: number,
): number {
  return bal[target] + originalWithdraw;
}

/**
 * Total holdings (Strike + Coinbase + cold) after a COLD move — the same sum the owner Dashboard shows (OwnershipBar,
 * deriveVenueSplit). ⚠ A transfer between venues is TWO entries: log only the cold deposit and this total rises by the
 * amount until the source withdrawal is logged. The sheet shows it before save so the double-count can't be missed.
 * Non-finite inputs count as 0; cold is clamped at 0.
 */
export function totalHoldingsAfter(
  strike: number, cb: number, cold: number, dir: 'deposit' | 'withdraw', amount: number | null,
): number {
  const f = (n: number | null) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
  return f(strike) + f(cb) + Math.max(0, f(cold) + (dir === 'withdraw' ? -1 : 1) * f(amount));
}

export interface SheetState {
  type: SheetType;
  amount: number | null;              // USD (draw/paydown) | BTC (buy/collateral) | null (setBalance)
  collateralDir: 'deposit' | 'withdraw';  // only meaningful when type === 'collateral'
  collateralTarget: CollateralTarget; // only meaningful when type === 'collateral'; 'cb' needs a loan, 'cold' never does
  debtTarget: DebtTarget;             // only meaningful for draw/paydown; 'cb' needs a loan (collapses to Strike without one)
  strikeBal: number | null;
  strikeLtv: number | null;           // PERCENT as typed by the user (e.g. 11.2 = 11.2%)
  strikeCollateral: number | null;    // BTC — v20 reading-anchored Strike collateral (POST-move total on a strike move; auto-tracked)
  pledgeToStrike: boolean;            // buy-only — ON emits a paired deposit target:'strike' (add path)
  cbBal: number | null;
  cbLtv: number | null;               // PERCENT
  cbCollateral: number | null;        // BTC
  untouched?: readonly ReadingFigure[]; // the hunt's E1 — the balances and coins nobody typed in this sheet: what the app showed, or its own sum. Absent: all were read
  neverStated?: readonly ReadingFigure[]; // …and the coins no entry ever stated (`neverStated`, below): a new plan's sample may stand there
  buyUsd: number | null;              // 5d (BL13) — buy-only: "Dollars spent (incl. fee)" as typed; null → the app's guess (buyUsdGuess)
}

/**
 * 5d (BL13) — a buy's dollars are stored to the cent: what the field shows is what is saved. One definition for the
 * typed figure and the guess, so the two can never round differently.
 */
export function roundUsdCents(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * 5d (BL13) — the app's guess for a buy's dollars: its BTC at today's price, to the cent. It only PREFILLS the field;
 * the owner types what was actually paid (a buy is often logged days after it was made, at another price).
 */
export function buyUsdGuess(amount: number, btcPrice: number): number {
  return roundUsdCents(amount * btcPrice);
}

/** 5d — the price per ₿ a buy's dollars imply (dollars ÷ BTC); null until both are positive. A readout, never stored. */
export function impliedBtcPrice(usd: number | null, amount: number | null): number | null {
  if (usd === null || amount === null || !(usd > 0) || !(amount > 0)) return null;
  return usd / amount;
}

/**
 * 5d (BL13) — EDIT-mode rebuild of a buy: the dollars are the owner's, kept as typed. The old inline rebuild re-priced
 * every edit at today's price (`usd: amount * btcPrice`), so correcting a buy's BTC — or merely re-saving it — rewrote
 * what was paid. Preserves id/date/ts/kind (updateDayEvent bumps ts).
 */
export function rebuildEditedBuy(ev: Extract<DayEvent, { kind: 'buy' }>, amount: number, usd: number): DayEvent {
  const { id, date, ts } = ev;
  return { id, date, ts, kind: 'buy', amount, usd: roundUsdCents(usd) };
}

/**
 * N1 — EDIT-mode rebuild of a balance reading (was inlined in EventSheet.handleSave). An edit keeps the reading's Strike
 * collateral as recorded: one that records a figure stores the field's figure (else its own — never today's total); one
 * that records none stores none, whatever the field holds. The old inline `strikeCollateral ?? currentBtcHeld` stamped
 * today's total on an earlier date, and once that reading was the latest-dated to state collateral, every Strike move
 * dated after it counted twice. The rest as before: id/date/ts kept (updateDayEvent bumps ts), the balances as typed
 * (LTV percent ÷100 → fraction), today's price, the Coinbase fields only on a reading that has them (the reading's own,
 * not the loan switch). Batch 3 (D2): what the reading only carried stays on its list, less what was changed here — a figure
 * corrected is read from then on. The list stays though nothing is left on it: a reading without one is from before it, and its
 * total may be the sheet's own sum (ownReadingAfterEdit). A liquidation price typed into an entry before Batch 3 goes with the edit: it is worked out.
 */
export function rebuildEditedReading(
  ev: Extract<DayEvent, { kind: 'balanceReading' }>,
  s: Pick<SheetState, 'strikeBal' | 'strikeLtv' | 'strikeCollateral' | 'cbBal' | 'cbLtv' | 'cbCollateral'>,
  btcPrice: number,
): DayEvent {
  const { id, date, ts } = ev;
  const recorded = ev.reading.strikeCollateral;
  const reading: Extract<DayEvent, { kind: 'balanceReading' }>['reading'] = {
    strikeBal: s.strikeBal ?? 0,
    strikeLtv: (s.strikeLtv ?? 0) / 100,   // percent → fraction
    ...(recorded !== undefined ? { strikeCollateral: s.strikeCollateral ?? recorded } : {}),   // none stays none
    price: btcPrice,
  };
  if (ev.reading.cbBal != null) {   // a CB-bearing reading keeps its CB fields
    reading.cbBal = s.cbBal ?? 0;
    reading.cbLtv = (s.cbLtv ?? 0) / 100;
    reading.cbCollateral = s.cbCollateral ?? 0;
  }
  if (ev.reading.carried) reading.carried = ev.reading.carried.filter((f) => reading[f] === ev.reading[f]);
  return { id, date, ts, kind: 'balanceReading', reading };
}

/**
 * Batch 3 (D4) — one save, one moment. What it writes shares its day and its time (a flow, its other half and the reading: LD6), and is never behind what the
 * reading answers (`saidNow`): a clock that runs behind another device's, or a day that has yet to turn here, can't put a balance read now under an older one.
 * `day` — a day picked on the calendar: it is kept, and the time alone is found.
 */
export function saidTogether(events: DayEvent[], dayLog: readonly DayEvent[], log: readonly PlanEvent[], now: number, day?: string): DayEvent[] {
  const states = events.flatMap((e) => (e.kind === 'balanceReading' ? READING_FIGURES.filter((f) => statedFigure(e, f) !== undefined)
    : (e.kind === 'deposit' || e.kind === 'withdraw') && e.target !== 'cold' ? [e.target === 'cb' ? 'cbCollateral' as const : 'strikeCollateral' as const] : []));   // (a move comes after the total it adds to)
  const at = saidNow(dayLog, log, states, now, { day });
  return events.map((e) => ({ ...e, ...at }));
}

/** Batch 3 (rule 3) — an entry of this date sets nothing yet: it is dated more than two days ahead. */
export const waitsForItsDay = (date: string, now: number): boolean => date > readingHorizon(now);
/** …and what the sheet says of one (AHEAD-ENTRY): of a balance, and — since moves wait too (D3) — of coins moved at either lender or in cold storage. */
export const aheadNote = (what: 'balance' | 'coins'): string => `This date is in the future. The ${what === 'balance' ? 'balance counts' : 'coins count'} from that day.`;

/**
 * Batch 3 (D3) — what the move being edited has already done to the total the app shows: +, − or nothing, for one dated more than two days ahead waits for its
 * day. The sheet backs it out before it shows the total with the figure typed (and gives a withdrawal back to its cap).
 */
export function moveDone(ev: DayEvent | undefined, now: number): number {
  if (ev === undefined || (ev.kind !== 'deposit' && ev.kind !== 'withdraw') || waitsForItsDay(ev.date, now)) return 0;
  return ev.kind === 'withdraw' ? -ev.amount : ev.amount;
}

/** What the app shows of the two loans now, as the sheet opens. A balance nobody ever gave a date is no figure yet: null. */
export interface Shown { strikeBal: number | null; strikeCollateral: number; cbBal: number | null; cbCollateral: number; price: number }

/**
 * What the today sheet's balances open with (the hunt's E1): what the app shows now — so nothing older can come back by a Save, wherever the newer figure was
 * typed (Settings, the Safety card, another device). Null: the journal has no reading yet, and the boxes open empty, to be filled. The LTVs are the last reading's
 * while its figures stand, else worked out. The last reading: by day, then by its place (Hotfix 1: never a backfilled or a just-edited older one), none that waits for its day.
 */
export function sheetPrefill(dayLog: DayEvent[], shown: Shown, now: number = Date.now()): { strikeBal: number; strikeLtv: number; cbBal?: number; cbLtv?: number; cbCollateral?: number } | null {
  let last: Extract<DayEvent, { kind: 'balanceReading' }> | null = null;
  for (const e of dayLog) {
    if (e.kind !== 'balanceReading' || waitsForItsDay(e.date, now)) continue;
    if (last === null || e.date > last.date || (e.date === last.date && orderTs(e) > orderTs(last))) last = e;
  }
  if (last === null) return null;
  const was = last.reading, strikeBal = shown.strikeBal ?? was.strikeBal, cbBal = shown.cbBal ?? was.cbBal;
  const pct = (bal: number, btc: number, then: number): number => { const ltv = computeStrikeLtv(bal, btc, shown.price); return Number.isFinite(ltv) ? Math.round(ltv * 1e4) / 1e4 : then; };
  return {
    strikeBal,
    strikeLtv: strikeBal === was.strikeBal && (was.strikeCollateral ?? shown.strikeCollateral) === shown.strikeCollateral ? was.strikeLtv : pct(strikeBal, shown.strikeCollateral, was.strikeLtv),
    ...(cbBal === undefined ? {} : {
      cbBal, cbCollateral: shown.cbCollateral,
      cbLtv: cbBal === was.cbBal && was.cbCollateral === shown.cbCollateral && was.cbLtv !== undefined ? was.cbLtv : pct(cbBal, shown.cbCollateral, was.cbLtv ?? 0),
    }),
  };
}

/** The coins no entry ever STATED (the hunt's E3): the app may show the sample a new plan starts with. An entry that only carried them states none, however often it was saved. */
export const neverStated = (dayLog: DayEvent[], now?: number): ReadingFigure[] =>
  (['strikeCollateral', 'cbCollateral'] as const).filter((f) => coinsHeld(dayLog, f === 'cbCollateral' ? 'cb' : 'strike', now, true) === null);

/**
 * The Save gate's reading half (D1): the balance-reading fields must be non-empty.
 * strikeBal + strikeLtv always; strikeCollateral (v20) unless `requireStrikeCollateral` is false (a past-dated add, or
 * an edit of a reading that records none — see readingCollateralPolicy); + cbBal + cbLtv + cbCollateral iff hasCbLoan.
 * The flow/collateral amount>0 gate is checked in the component (a separate clause of the Save gate).
 */
export function readingComplete(s: SheetState, hasCbLoan: boolean, requireStrikeCollateral = true): boolean {
  if (s.strikeBal === null || s.strikeLtv === null) return false;
  if (requireStrikeCollateral && s.strikeCollateral === null) return false;
  if (hasCbLoan && (s.cbBal === null || s.cbLtv === null || s.cbCollateral === null)) return false;
  return true;
}

/**
 * What a reading built on this sheet may say about Strike collateral (provisional-clears-on-reading-spec-v1, 3b; N1).
 *  - TODAY's add: the auto-tracked total is REQUIRED and is the builder's fallback — load-bearing, see
 *    autoStrikeCollateral.
 *  - A PAST-dated ADD: never. The only figure the sheet knows is TODAY's (getCurrentBtcHeld). Stamping it on a past
 *    date is the app inferring history; and if that reading becomes the latest-dated collateral anchor,
 *    deriveStrikeCollateral counts every Strike move logged after it a SECOND time. The field is hidden, and the
 *    reading omits strikeCollateral (absent = never recorded — the month's btcHeld is the owner's to state).
 *  - An EDIT (N1, `edited`): as recorded. A reading that records a figure requires one and falls back to its own — the
 *    field starts there, never at today's total; a reading that records none keeps none: hidden, not required, no
 *    fallback. Today's total stamped on an earlier reading is the same double count. Save: rebuildEditedReading.
 */
export function readingCollateralPolicy(
  isPastAdd: boolean, currentStrikeCollateral: number, edited?: Extract<DayEvent, { kind: 'balanceReading' }>,
): { required: boolean; fallback: number | null } {
  if (edited) {
    const recorded = edited.reading.strikeCollateral;
    return recorded !== undefined ? { required: true, fallback: recorded } : { required: false, fallback: null };
  }
  return isPastAdd ? { required: false, fallback: null } : { required: true, fallback: currentStrikeCollateral };
}

/**
 * v20 — the POST-move Strike collateral total for the reading paired with a target:'strike' move. PURE, so the
 * EventSheet's auto-track (untouched field) and its unit tests share one definition. The reading MUST state the
 * post-move total because the flow + reading share a ts and deriveStrikeCollateral EXCLUDES the same-ts move.
 *  - collateral + effectiveTarget 'strike' → base + (deposit +, withdraw −)·amount
 *  - buy + pledgeToStrike                  → base + amount (the pledged buy adds a strike deposit)
 *  - anything else (setBalance/draw/paydown/unpledged buy/cb move) → base (unchanged; an idempotent re-anchor)
 */
export function autoStrikeCollateral(
  base: number,
  s: { type: SheetType; collateralDir: 'deposit' | 'withdraw'; effectiveTarget: CollateralTarget; amount: number | null; pledgeToStrike: boolean },
): number {
  const amt = s.amount ?? 0;
  if (s.type === 'collateral' && s.effectiveTarget === 'strike') return base + (s.collateralDir === 'withdraw' ? -amt : amt);
  if (s.type === 'buy' && s.pledgeToStrike) return base + amt;
  return base;
}

/**
 * Batch 3 — Coinbase's coins after a move there: what the journal says it holds (`held`, `coinsHeld`) with the move in it, in whole sats. The
 * liquidation price is worked out from them, so a withdrawal saved with the coins as they were would leave it, and the cushion, where they stood; until
 * this piece the sheet asked for the new price. Any other entry, and a journal that says none, keep what the field shows (`shown`).
 */
export function autoCbCollateral(
  shown: number | null, held: number | null,
  s: { type: SheetType; collateralDir: 'deposit' | 'withdraw'; effectiveTarget: CollateralTarget; amount: number | null },
): number | null {
  if (held === null || s.type !== 'collateral' || s.effectiveTarget !== 'cb') return shown;
  return Math.max(0, Math.round((held + (s.collateralDir === 'withdraw' ? -1 : 1) * (s.amount ?? 0)) * 1e8) / 1e8);
}

/**
 * SheetState → the DayEvent[] to write (LD6: a flow writes the flow AND a balanceReading atomically).
 *  - setBalance  → [balanceReading]
 *  - draw/paydown → [{kind}, balanceReading]            (amount = USD) — Strike
 *                   [{kind, target:'cb'[, fee]}]          — Coinbase: written ALONE; a borrow carries its computed
 *                                                          origination fee. target:'cb' collapses to Strike without a loan.
 *  - buy          → [{buy, usd}, reading]  (amount = BTC; usd = the typed dollars, else the guess — to the cent, 5d)
 *  - collateral   → [{deposit|withdraw, target}, balanceReading]  (amount = BTC magnitude, positive; kind by
 *                   collateralDir — the store signs withdraw negative in collateralDelta; target='strike' when !hasCbLoan)
 * LTV is stored as a FRACTION (e.g. 0.112) — the user-entered PERCENT is divided by 100 here.
 * Each event gets a FRESH id from idFn(); the flow and its reading share date + ts.
 */
export function buildEventsFromSheet(
  s: SheetState,
  hasCbLoan: boolean,
  btcPrice: number,
  today: string,
  ts: number,
  idFn: () => string,
  currentStrikeCollateral: number | null,   // v20 — fallback if s.strikeCollateral is null; null (a past-dated add —
                                            // readingCollateralPolicy) → the reading OMITS strikeCollateral
  currentCbBalance: number,          // the ACCRUED Coinbase balance — the fee bracket basis for a CB borrow
): DayEvent[] {
  const strikeCollateral = s.strikeCollateral ?? currentStrikeCollateral;   // null → not stated (a past-dated add)
  const reading: {
    strikeBal: number; strikeLtv: number; strikeCollateral?: number;
    cbBal?: number; cbLtv?: number; cbCollateral?: number; price?: number; carried?: readonly ReadingFigure[];
  } = {
    strikeBal: s.strikeBal ?? 0,
    strikeLtv: (s.strikeLtv ?? 0) / 100,   // percent → fraction
    // BTC — no conversion; the POST-move total. OMITTED (never 0) when the sheet doesn't state it.
    ...(strikeCollateral !== null ? { strikeCollateral } : {}),
    price: btcPrice,
  };
  if (hasCbLoan) {
    reading.cbBal = s.cbBal ?? 0;
    reading.cbLtv = (s.cbLtv ?? 0) / 100;  // percent → fraction
    reading.cbCollateral = s.cbCollateral ?? 0;
  }

  // The hunt's E1 — only what was typed is stated; the rest is carried (Batch 3's list), and sets nothing. "Set balance" with nothing typed says that all of it
  // stands, but for coins never stated: those the Safety card still asks for.
  const untouched = s.untouched?.filter((f) => reading[f] !== undefined);
  if (untouched) reading.carried = s.type === 'setBalance' && READING_FIGURES.every((f) => reading[f] === undefined || untouched.includes(f))
    ? untouched.filter((f) => s.neverStated?.includes(f)) : untouched;

  const readingEvent: DayEvent = { id: idFn(), date: today, ts, kind: 'balanceReading', reading };
  const amount = s.amount ?? 0;

  switch (s.type) {
    case 'setBalance':
      return [readingEvent];
    case 'draw':
    case 'paydown': {
      // ⚠ Collapse 'cb' to Strike WITHOUT a loan — you cannot borrow from a loan you don't have. The OPPOSITE of the
      // cold rule (cold never needs a loan); don't "fix" one to match the other.
      const venue: DebtTarget = s.debtTarget === 'cb' && hasCbLoan ? 'cb' : 'strike';
      const flow: DayEvent = {
        id: idFn(), date: today, ts, kind: s.type, amount,
        // ⚠ target is written ONLY for Coinbase — a Strike flow serialises byte-identically to every existing row.
        ...(venue === 'cb' ? { target: 'cb' as const } : {}),
        // The fee is a FACT (the brackets), computed not typed — cbBorrowFee is the single definition.
        ...(venue === 'cb' && s.type === 'draw' ? { fee: cbBorrowFee(amount, currentCbBalance) } : {}),
      };
      return DEBT_TARGET_RULES[venue].needsReading ? [flow, readingEvent] : [flow];
    }
    case 'minPayment':
      // Balance-neutral; reading-free (a one-field sheet). No atomic balanceReading — paying the billed
      // minimum doesn't move the position, so LD6 doesn't apply.
      return [{ id: idFn(), date: today, ts, kind: 'minPayment', amount }];
    case 'buy': {
      // 5d (BL13) — the dollars as typed ("Dollars spent (incl. fee)"); untyped → the app's guess. Both to the cent.
      const usd = s.buyUsd !== null && Number.isFinite(s.buyUsd) && s.buyUsd > 0 ? roundUsdCents(s.buyUsd) : buyUsdGuess(amount, btcPrice);
      const buyEvent: DayEvent = { id: idFn(), date: today, ts, kind: 'buy', amount, usd };
      // v20 pledge — ON emits a paired deposit target:'strike' (the buy's BTC pledged as collateral). Three events,
      // shared date+ts, independent ids; the reading states the post-move total (currentStrikeCollateral + amount).
      if (s.pledgeToStrike) {
        return [buyEvent, { id: idFn(), date: today, ts, kind: 'deposit', amount, target: 'strike' }, readingEvent];
      }
      return [buyEvent, readingEvent];
    }
    case 'collateral': {
      // ⚠ Collapse ONLY 'cb' without a loan. Cold is self-custody and never needs a loan — the old
      // `hasCbLoan ? target : 'strike'` turned a no-loan owner's cold deposit into a STRIKE deposit.
      const target: CollateralTarget = s.collateralTarget === 'cb' && !hasCbLoan ? 'strike' : s.collateralTarget;
      const move: DayEvent = {
        id: idFn(), date: today, ts,
        kind: s.collateralDir === 'withdraw' ? 'withdraw' : 'deposit',
        amount, target,
      };
      // Cold has no statement and moves neither lender, so it is written ALONE — no balanceReading.
      return COLLATERAL_TARGET_RULES[target].needsReading ? [move, readingEvent] : [move];
    }
  }
}
