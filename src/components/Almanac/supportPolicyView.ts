import {
  effectivePolicyStops, type CyclingMode, type CyclingResult, type CyclingRow, type PolicyIgnoredReason,
} from '../../simulation/cyclingSim';
import { HARD_BREAKER_DEPTH, HARD_BREAKER_MONTHS, type PolicyState } from '../../simulation/supportPolicy';
import { STRIKE_CURE_LTV, STRIKE_MAX_DRAW_LTV } from '../../simulation/strikeCredit';
import { STRIKE_MARGIN_CALL_LTV } from '../../simulation/emergencyModel';
import { CB_LLTV } from '../../simulation/runCoinbaseLoan';
import { cbSeizurePrice } from '../../simulation/cbMetrics';
import { fmtUSD, DUST_USD, shownUsd } from '../../utils/format';
import { PLAN_POLICY_DEFAULTS, PLAN_POLICY_RANGES } from '../../lib/planPolicy';

/**
 * Support-anchored policy — the faces' pure display math (Run 2a, extended for the faces in Run 2b). No React, no
 * store, and NOTHING from powerLaw / cycleModel: it reads the engine's result and writes the copy. The support path is
 * built in ONE place, `supportPolicyInputs.ts` (the faces' only §2 crossing), so this module never sees a belief.
 *
 * Imports: the engine's types and `effectivePolicyStops` (the ONE stop clamp), the policy leaf's `PolicyState` and
 * breaker constants (so the broken sentence cannot drift from the rule), the lender FACTS the readouts quote
 * (`STRIKE_CURE_LTV` — the 65% a sale restores; `STRIKE_MARGIN_CALL_LTV`, `STRIKE_MAX_DRAW_LTV`, `CB_LLTV`), Coinbase's
 * per-row seizure price (`cbSeizurePrice`, cbMetrics — the card's cliff line, Run B), from utils/format, `fmtUSD`
 * and the dust floor (`DUST_USD` / `shownUsd`, re-exported for the faces), and, from `lib/planPolicy` (the plan of
 * record's one source), the C1 defaults and the sliders' ranges (`PLAN_POLICY_DEFAULTS` / `PLAN_POLICY_RANGES`,
 * re-exported below as `DEFAULT_SUPPORT_POLICY_SETTINGS` / `SUPPORT_POLICY_RANGES`). ⚠ It must never import `cyclingFaceView` — that module imports this one (`strikeCallSentence`).
 * 🔴 Must never be imported by anything in the risk core (the cyclingFaceView discipline).
 *
 * Every sentence must be TRUE of the run it describes. Where the spec's wording would be false for a case it did not
 * cover, the case gets its own true variant — pinned in supportPolicyView.test.ts.
 */

// ── settings, defaults, ranges, the clamp ────────────────────────────────────────────────────────────────────

export interface SupportPolicySettings {
  enabled: boolean;
  cbStopAtSupportPct: number;      // 45
  strikeStopAtSupportPct: number;  // 50
  accumulateBelow: number;         // 2.0
  payDownAbove: number;            // 3.0
  bearBufferMonths: number;        // 12
  cashReserveMonths: number;       // 0
}

/** The locked defaults — Policy v2's C1 (BL6): ON, Coinbase 45% and Strike 50% at support, zones 2.0× / 3.0×, 12 months
 *  of borrowing room kept, no cash reserve. The 45% limit puts Morpho's line 47.7% below support. The six numbers are the
 *  plan of record's defaults (`lib/planPolicy` — the ONE source); `enabled` is a face what-if only (no off switch in the
 *  plan, D1). ⚠ The engine fixtures (`policyFor` in the tests) keep the pre-v2 60 · 1.5 / 2.0 · 12. */
export const DEFAULT_SUPPORT_POLICY_SETTINGS: Readonly<SupportPolicySettings> = Object.freeze({
  enabled: true,
  ...PLAN_POLICY_DEFAULTS,
});

/** The hard breaker's re-arm — the owner's pick from Run 1.1's re-arm table: after a break, N CONSECUTIVE month-ends
 *  at or above support re-arm it. `undefined` = latched for the run. A constant, never a face control. */
export const DEFAULT_BREAKER_REARM_MONTHS: number | undefined = 6;

/** The sliders' ranges — `lib/planPolicy`'s, the plan's clamp on write too. */
export const SUPPORT_POLICY_RANGES = PLAN_POLICY_RANGES;

/** `payDownAbove` sits at least this far above `accumulateBelow`, so the hold band never vanishes (the engine needs
 *  accumulateBelow < payDownAbove, strictly). */
export const PAY_DOWN_MIN_GAP = 0.1;

export interface EffectivePolicySettings extends SupportPolicySettings {
  /** The stops the run USES, as percentages — effectivePolicyStops × 100. */
  cbStopEffPct: number;
  skStopEffPct: number;
  cbClamped: boolean;   // the Coinbase stop was held to the CB defense line
  skClamped: boolean;
  /** `payDownAbove` was pushed above the slider's value to keep the hold band open (the pay-down slider starts at
   *  1.5× while the buy zone reaches 2.5×). Set HERE, beside the two clamps, so a readout never re-derives it. */
  payDownPushed: boolean;
}

const inRange = (v: number, r: { readonly min: number; readonly max: number }, fallback: number): number =>
  Number.isFinite(v) ? Math.min(r.max, Math.max(r.min, v)) : fallback;
const round2 = (x: number): number => Math.round(x * 100) / 100;

/** Clamps every value into its range (junk → the default); pushes payDownAbove up to ≥ accumulateBelow + 0.1; derives
 *  the effective stops through the ENGINE's effectivePolicyStops (never a second copy of the clamp). */
export function effectivePolicySettings(
  raw: SupportPolicySettings, ctx: { cbLtvCapPct: number; strikeCapEffPct: number },
): EffectivePolicySettings {
  const R = SUPPORT_POLICY_RANGES;
  const D = DEFAULT_SUPPORT_POLICY_SETTINGS;
  const cbStopAtSupportPct = inRange(raw.cbStopAtSupportPct, R.cbStopAtSupportPct, D.cbStopAtSupportPct);
  const strikeStopAtSupportPct = inRange(raw.strikeStopAtSupportPct, R.strikeStopAtSupportPct, D.strikeStopAtSupportPct);
  const accumulateBelow = inRange(raw.accumulateBelow, R.accumulateBelow, D.accumulateBelow);
  const payDownSet = inRange(raw.payDownAbove, R.payDownAbove, D.payDownAbove);
  const payDownAbove = Math.max(payDownSet, round2(accumulateBelow + PAY_DOWN_MIN_GAP));
  const bearBufferMonths = inRange(raw.bearBufferMonths, R.bearBufferMonths, D.bearBufferMonths);
  const cashReserveMonths = inRange(raw.cashReserveMonths, R.cashReserveMonths, D.cashReserveMonths);
  const { cbStop, skStop } = effectivePolicyStops(
    cbStopAtSupportPct, strikeStopAtSupportPct, ctx.cbLtvCapPct, ctx.strikeCapEffPct);
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : D.enabled,
    cbStopAtSupportPct, strikeStopAtSupportPct, accumulateBelow, payDownAbove, bearBufferMonths, cashReserveMonths,
    cbStopEffPct: cbStop * 100,
    skStopEffPct: skStop * 100,
    cbClamped: cbStop < cbStopAtSupportPct / 100,
    skClamped: skStop < strikeStopAtSupportPct / 100,
    payDownPushed: payDownAbove > payDownSet,
  };
}

// ── labels ───────────────────────────────────────────────────────────────────────────────────────────────────

export const ZONE_LABEL: Record<PolicyState, string> = {
  accumulate: 'Buy with the line',
  hold: 'Hold — no new debt',
  payDown: 'Pay down',
  paused: 'Paused — below support',
  broken: 'Model broken — decide again',
};

export const ZONE_LETTER: Record<PolicyState, 'A' | 'H' | 'D' | 'P' | 'B'> = {
  accumulate: 'A', hold: 'H', payDown: 'D', paused: 'P', broken: 'B',
};

/** The zones in reading order — the legend, the strip's aria-label and any list of zones follow it. */
export const ZONE_ORDER: readonly PolicyState[] = ['accumulate', 'hold', 'payDown', 'paused', 'broken'];

/**
 * One colour per zone — the strip, its legend and the Milestones column read this ONE map (tokens, never hex). Each
 * reaches ≥ 3:1 on --surface, the --maroon-lift rule for text AND graphical objects: accumulate --green 9.10:1, hold
 * --text-muted 5.29:1, pay down --btc 8.17:1, paused --amber 8.73:1, broken --red 5.07:1. ⚠ Hold is NOT --text-faint:
 * that measures 2.52:1 on --surface and fails. The tones match ZONE_TONE (good / quiet / warn / bad).
 */
export const ZONE_COLOR: Record<PolicyState, string> = {
  accumulate: 'var(--green)',
  hold: 'var(--text-muted)',
  payDown: 'var(--btc)',
  paused: 'var(--amber)',
  broken: 'var(--red)',
};

// ── formatting (the view writes the numbers) ─────────────────────────────────────────────────────────────────

/** A live multiple of support, 2 dp — "1.35". */
const fmtK = (k: number): string => k.toFixed(2);
/** A threshold (a setting), trailing zeros trimmed — "1.5", "2". */
const fmtThreshold = (x: number): string => String(Number(x.toFixed(2)));
/** 4 dp + ₿ (the strikeCapNote convention), widening to 8 dp when 4 dp would print a real amount as zero. */
const fmtBtc = (x: number): string => `${x >= 5e-5 ? x.toFixed(4) : x.toFixed(8)} ₿`;
/** A stop as a percentage for copy: float residue trimmed (0.55 × 100 = 55.00000000000001 → "55"), a real half point
 *  kept ("66.5"). */
export const fmtPolicyPct = (pct: number): string => String(Number(pct.toFixed(1)));
/** The dust floor — a dollar amount below it prints as "$0". ⚠ DEFINED ONCE, in utils/format (Coinbase's seizure
 *  price in src/simulation reads it too), and re-exported here so every face and view keeps its import. */
export { DUST_USD, shownUsd };
/** A BTC figure below this prints as 0.000 at the cold card's 3 dp — never a statement worth a line. ⚠ THE one display
 *  floor for a BTC figure the cold card prints (the reserve part, the "used" part, `coldShown`'s reserve term). ⚠ NOT
 *  `DUST_BTC`: supportPolicy.ts has a module-private `DUST_BTC = 1e-12` (engine float noise) — one name with two meanings
 *  would invite a wrong import. */
export const DISPLAY_DUST_BTC = 0.0005;
export const shownBtc = (x: number): boolean => Number.isFinite(x) && x >= DISPLAY_DUST_BTC;
const monthsLabel = (n: number): string => (n === 1 ? '1 month' : `${n} months`);
/** How far below support the effective Coinbase / Strike stop is liquidated / called, as a whole percentage. */
const cbBreakBelowPct = (s: EffectivePolicySettings): number => Math.round((1 - s.cbStopEffPct / 100 / CB_LLTV) * 100);
const skCallBelowPct = (s: EffectivePolicySettings): number =>
  Math.round((1 - s.skStopEffPct / 100 / STRIKE_MARGIN_CALL_LTV) * 100);
const COUNT_WORD = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const countWord = (n: number): string => COUNT_WORD[n] ?? String(n);

// ── the modelled Strike call — ONE sentence for the card and for strikeCapNote ────────────────────────────────

export interface StrikeCallSummary {
  firstMonth: number;
  /** Months whose call was cured (nothing sold) / ended in a sale. */
  cured: number;
  sold: number;
  /** Run totals: cure cash spent, cold moved in to cure, Strike collateral sold. */
  cashUsd: number;
  coldBtc: number;
  soldBtc: number;
  /** When the run's last sale took every coin behind the loan: what it left owed (0 when the coins covered it all) —
   *  else null (`strikeOwedAfterSale`). v1.4: the sentence said "back to 65%" over a sale that left debt on no coins. */
  owedAfterUsd: number | null;
}

/**
 * A month Strike's modelled margin call sold coins in, read for one thing: did the sale take EVERY coin behind the loan
 * (a loan at or over its coins' value: `resolveStrikeCall`'s immediate sale cannot bring it back to 65%, so it sells
 * what there is and the rest stays owed)? Then what is still owed — the row's balance, or 0 under a whole dollar; else
 * null (no sale, or a sale that brought the loan back to 65%). The call is the month's last move on Strike's loan
 * (cyclingSim: after the top-up, and the sweep moves Coinbase's coins alone), so the row's month-end collateral and
 * balance are the sale's own. Only a collateral provably under the display floor counts as none. ⚠ THE one test — the
 * faces' sentence and Macro's words (macroScene `strikeSale`) both read it.
 */
export function strikeOwedAfterSale(row: Pick<CyclingRow, 'strikeLiquidatedBtc' | 'strikeCollateralBtc' | 'strikeBalance'>): number | null {
  if (!(row.strikeLiquidatedBtc > 0) || !(row.strikeCollateralBtc < DISPLAY_DUST_BTC)) return null;
  return shownUsd(row.strikeBalance) ? row.strikeBalance : 0;
}

/** "$X is still owed", or — when the coins covered it all — "nothing more is owed". ⚠ The sale's OWN MONTH's words
 *  alone (Macro's status, its second line, its aria): there the row's balance is what is owed. A run's summary says
 *  `owedLeftWords` — the run goes on, and may repay it. */
export function owedAfterWords(owedUsd: number): string {
  return shownUsd(owedUsd) ? `${fmtUSD(owedUsd)} is still owed` : 'nothing more is owed';
}

/** A run's summary of that sale — the faces' sentence, Macro's Plan lamp: "leaving $X owed", or "leaving nothing owed".
 *  What the sale left, never what "is" owed: the run goes on and often repays it (v1.5: v1.4's summaries said "…is still
 *  owed" over a debt the run had repaid, beside an Engine lamp saying "nothing is owed on Strike"). */
export function owedLeftWords(owedUsd: number): string {
  return shownUsd(owedUsd) ? `leaving ${fmtUSD(owedUsd)} owed` : 'leaving nothing owed';
}

/** The run's modelled Strike margin calls (support policy), or null when there were none — always null with the
 *  policy off, where a call is only flagged (`strikeMarginMonth`). */
export function strikeCallSummary(sim: Pick<CyclingResult,
  'firstStrikeCallMonth' | 'strikeCallsCured' | 'strikeCallsSold' | 'totalCashToCureUsd' | 'totalStrikeCureColdBtc'
  | 'totalStrikeLiquidatedBtc' | 'rows'>): StrikeCallSummary | null {
  if (sim.firstStrikeCallMonth === null) return null;
  // the run's LAST sale says how it ended: every coin gone with debt left, or back to 65%
  let owedAfterUsd: number | null = null;
  for (let i = sim.rows.length - 1; i >= 0; i--) {
    if (sim.rows[i].strikeLiquidatedBtc > 0) { owedAfterUsd = strikeOwedAfterSale(sim.rows[i]); break; }
  }
  return {
    firstMonth: sim.firstStrikeCallMonth,
    cured: sim.strikeCallsCured,
    sold: sim.strikeCallsSold,
    cashUsd: sim.totalCashToCureUsd,
    coldBtc: sim.totalStrikeCureColdBtc,
    soldBtc: sim.totalStrikeLiquidatedBtc,
    owedAfterUsd,
  };
}

/**
 * cured → "Strike margin call in month 18 — cured with $4,000 of cash and 0.0500 ₿ from cold; nothing sold."
 * sold  → "Strike margin call in month 18 — 0.1429 ₿ sold to bring it back to 65%."
 * a last sale that took every coin (`owedAfterUsd`) → "… — 0.5000 ₿ sold, every coin behind the loan, leaving $600
 * owed." (v1.4: never "back to 65%" there — the loan is left on no coins; v1.5: what the sale LEFT, `owedLeftWords` —
 * the run may repay it later).
 * Calls in several months → "Strike margin calls in 3 months, the first in month 18 — …" (the amounts are run totals,
 * so a single-month head would pin them all on the first call). A cure names only the sources it actually used.
 */
export function strikeCallSentence(c: StrikeCallSummary): string {
  const months = c.cured + c.sold;
  const head = months > 1
    ? `Strike margin calls in ${months} months, the first in month ${c.firstMonth}`
    : `Strike margin call in month ${c.firstMonth}`;
  if (c.sold > 0) {
    return c.owedAfterUsd !== null
      ? `${head} — ${fmtBtc(c.soldBtc)} sold, every coin behind the loan, ${owedLeftWords(c.owedAfterUsd)}.`
      : `${head} — ${fmtBtc(c.soldBtc)} sold to bring it back to ${Math.round(STRIKE_CURE_LTV * 100)}%.`;
  }
  const sources = [
    ...(shownUsd(c.cashUsd) ? [`${fmtUSD(c.cashUsd)} of cash`] : []),
    ...(c.coldBtc > 0 ? [`${fmtBtc(c.coldBtc)} from cold`] : []),
  ];
  return sources.length > 0 ? `${head} — cured with ${sources.join(' and ')}; nothing sold.` : `${head} — cured; nothing sold.`;
}

// ── the reading — one structured object, then plain-words renderers ───────────────────────────────────────────

/**
 * Why a run that applied the policy never drew. TOTAL: whenever `policyApplied && firstDrawMonth === null` there is
 * exactly one, and it is TRUE — read only from the result:
 *   liquidated   — Coinbase was liquidated first; the loop ended before any draw. Checked FIRST.
 *   ceiling      — the buy zone came, and in some buy-zone month Strike had room but the limits at support did not
 *                  (`firstCeilingThrottleMonth` — with no draw at all, the limits cut it to zero there). Other buy-zone
 *                  months may have been blocked by Strike's own line instead, so the sentence names both.
 *   line         — the buy zone came and no limit ever cut the draw, so Strike's OWN capacity was 0 in every buy-zone
 *                  month (any month with capacity and no cut would have drawn).
 *   zone         — the buy zone never came, and at least one month sat above it (hold / pay down).
 *   belowSupport — every month was paused (under support) or broken.
 *   goal         — BL14: the buy zone came, but net coins were at the owner's goal in EVERY buy-zone month, so the plan
 *                  borrowed nothing there (checked before ceiling / line: in a goal month neither was ever asked).
 *   goalMixed    — BL14: some buy-zone months at the goal, the rest with no room (any of those with room would have drawn):
 *                  so neither "never leave room" nor "at your goal" alone is true of every one of them.
 */
export type NeverDraws = 'zone' | 'ceiling' | 'belowSupport' | 'line' | 'liquidated' | 'goal' | 'goalMixed';

export interface PolicyRoom {
  /** Room under the limit at support, in dollars; negative only when `over`. */
  roomUsd: number;
  /** Months of bills the room covers (rounded); null when bills are ≤ 0 — never "Infinity months". */
  roomMonths: number | null;
  over: boolean;
}

export interface PolicyReading {
  applied: boolean;
  zone: PolicyState | null; multiple: number | null;            // at the inspected month
  cb: PolicyRoom | null;
  sk: PolicyRoom | null;
  brokenMonth: number | null; rearmMonth: number | null; breakCount: number;
  /** The breaker's re-arm rule the faces hand the engine — `DEFAULT_BREAKER_REARM_MONTHS` (null = a true latch). The
   *  result does not carry its inputs, so the reading supplies the constant; the broken sentence states the rule
   *  from here even when it never fires in-run (v1.2 #12). */
  rearmRule: number | null;
  /** The run ENDS broken (a latched break, or a later one that never re-armed). Decides the break's tone. */
  brokenAtEnd: boolean;
  /** The run OPENED broken — the Decision face seeded the breaker from month-end prices (`openingBreaker`). ⚠ The
   *  engine leaves `brokenMonth` (`modelBrokenMonth`) NULL for a seeded break, so every reader that asks "did this
   *  run have a break" must go through `hadBreak`, never `brokenMonth` alone. */
  openingBroken: boolean;
  call: StrikeCallSummary | null;
  cash: { openingUsd: number; leftUsd: number; toBillsUsd: number; toCureUsd: number };
  /** `zone` is the state of the FIRST unpaid month — the cause the unpaid line names. */
  /** BL14 (δ1): `atGoal` — the first unpaid month sat at the goal (absent ⇒ no). */
  /** Sweep 3 (A1-6): `afterLiquidation` — the first unpaid month came after Coinbase was seized (absent ⇒ no), by the
   *  reading's own rule: strictly after a month-end seizure, from the seizure month on the way down. */
  unpaid: {
    firstMonth: number; totalUsd: number; zone: PolicyState | null; atGoal?: boolean; afterLiquidation?: boolean;
  } | null;
  coldAboveSupportBtc: number;
  firstThrottleMonth: number | null;
  /** Months (m ≥ 1) in each state — the engine's own count. */
  monthsInZone: Record<PolicyState, number>;
  liqMonth: number | null;
  neverDraws: NeverDraws | null;
  /** The inspected month comes AFTER a Coinbase liquidation. At a MONTH-END seizure strictly after — the liquidation
   *  row is pushed pre-seizure and its restore still paid Coinbase first, so it keeps today's words. On the way down
   *  (Policy v2) the liquidation month itself — the seizure came before the month acted, so its row is the survivor,
   *  already repaying Strike first. The engine repays Strike first from then on, in every zone. */
  afterLiquidation: boolean;
  /** Strike still owes at the inspected month (above the dust floor) — after a liquidation, spare income repays
   *  Coinbase's leftover only after Strike while this holds; once Strike is repaid it goes straight to Coinbase. */
  strikeOwes: boolean;
  /** Policy v2, Run B (B1) — where Coinbase seizes at the inspected month: `cbSeizurePrice` of its row (null with no
   *  loan, on and after a liquidation, and under the dust floor), only while it sits UNDER the month's price. Measured
   *  on the grids, it always does; at or above the price a seizure is the verdict's to report, never a detail line. */
  cliff: { seizeUsd: number; priceUsd: number; month: number } | null;
  /** BL14 — the inspected month acted at the owner's goal (its row's `atGoal`): it borrowed and bought nothing, whatever
   *  its zone. False with no goal. */
  atGoal: boolean;
  /** BL14 — that goal month's crash defense drew on Strike to pay Coinbase down (`goalDefenseOf`), so its words say it
   *  borrowed only for the defense. False with no goal. */
  goalDefense: boolean;
}

const zeroZones = (): Record<PolicyState, number> => ({ paused: 0, accumulate: 0, hold: 0, payDown: 0, broken: 0 });

function room(headroomUsd: number | null, expenses: number): PolicyRoom | null {
  if (headroomUsd === null || !Number.isFinite(headroomUsd)) return null;
  const over = headroomUsd <= -DUST_USD;
  const roomUsd = over ? headroomUsd : Math.max(0, headroomUsd);   // dust under the line reads as "at the limit"
  return {
    roomUsd,
    roomMonths: Number.isFinite(expenses) && expenses > 0 ? Math.max(0, Math.round(roomUsd / expenses)) : null,
    over,
  };
}

function neverDrawsOf(sim: CyclingResult): NeverDraws | null {
  if (!sim.policyApplied || sim.firstDrawMonth !== null) return null;
  if (sim.liqMonth !== null) return 'liquidated';
  const z = sim.monthsInZone;
  if (z.accumulate > 0) {
    // BL14 — a buy-zone month at the goal never asked the limits or the line (the engine skips the draw there).
    const buyMonths = sim.rows.filter((r) => r.m > 0 && r.policyZone === 'accumulate');
    const atGoal = buyMonths.filter((r) => r.atGoal === true).length;
    if (atGoal === buyMonths.length) return 'goal';
    if (atGoal > 0) return 'goalMixed';
    return sim.firstCeilingThrottleMonth !== null ? 'ceiling' : 'line';
  }
  if (z.hold + z.payDown > 0) return 'zone';
  // A zero-month run has nothing to explain (unreachable from a face — the horizon is never 0).
  return z.paused + z.broken > 0 ? 'belowSupport' : null;
}

/** The face passes its render-time `clampMonth` index; an index outside the rows reads as no row (zone null). */
export function policyReading(sim: CyclingResult, monthIdx: number, expenses: number): PolicyReading {
  if (!sim.policyApplied) {
    return {
      applied: false, zone: null, multiple: null, cb: null, sk: null,
      brokenMonth: null, rearmMonth: null, breakCount: 0, rearmRule: DEFAULT_BREAKER_REARM_MONTHS ?? null,
      brokenAtEnd: false, openingBroken: false, call: null,
      cash: { openingUsd: 0, leftUsd: 0, toBillsUsd: 0, toCureUsd: 0 }, unpaid: null, coldAboveSupportBtc: 0,
      firstThrottleMonth: null, monthsInZone: zeroZones(), liqMonth: null, neverDraws: null,
      afterLiquidation: false, strikeOwes: false, cliff: null, atGoal: false, goalDefense: false,
    };
  }
  const row: CyclingRow | undefined = sim.rows[monthIdx];
  const first = sim.firstUnfundedMonth;
  return {
    applied: true,
    zone: row?.policyZone ?? null,
    multiple: row?.multiple ?? null,
    cb: row ? room(row.cbCeilingHeadroomUsd, expenses) : null,
    sk: row ? room(row.strikeCeilingHeadroomUsd, expenses) : null,
    brokenMonth: sim.modelBrokenMonth,
    rearmMonth: sim.firstRearmMonth,
    breakCount: sim.breakCount,
    rearmRule: DEFAULT_BREAKER_REARM_MONTHS ?? null,
    brokenAtEnd: sim.last.policyZone === 'broken',
    openingBroken: sim.openingBroken,
    call: strikeCallSummary(sim),
    cash: {
      openingUsd: sim.openingCashUsd, leftUsd: sim.cashLeftUsd,
      toBillsUsd: sim.totalCashToBillsUsd, toCureUsd: sim.totalCashToCureUsd,
    },
    unpaid: first === null ? null
      : {
        firstMonth: first, totalUsd: sim.totalUnfundedUsd, zone: sim.rows[first]?.policyZone ?? null,
        atGoal: sim.rows[first]?.atGoal === true,   // BL14 — the first unpaid month sat at the goal (δ1)
        ...(sim.liqMonth !== null && (first > sim.liqMonth || (first === sim.liqMonth && sim.seizedOnTheWayDown))
          ? { afterLiquidation: true } : {}),
      },
    coldAboveSupportBtc: sim.coldRetrievedAboveSupportBtc,
    firstThrottleMonth: sim.firstCeilingThrottleMonth,
    monthsInZone: { ...sim.monthsInZone },
    liqMonth: sim.liqMonth,
    neverDraws: neverDrawsOf(sim),
    afterLiquidation: sim.liqMonth !== null
      && (monthIdx > sim.liqMonth || (monthIdx === sim.liqMonth && sim.seizedOnTheWayDown)),
    strikeOwes: row !== undefined && shownUsd(row.strikeBalance),
    cliff: cliffOf(row),
    atGoal: row?.atGoal === true,
    goalDefense: row !== undefined && row.atGoal === true && goalDefenseOf(row),
  };
}

function cliffOf(row: CyclingRow | undefined): PolicyReading['cliff'] {
  if (row === undefined) return null;
  const p = cbSeizurePrice(row);
  return p !== null && p < row.price ? { seizeUsd: p, priceUsd: row.price, month: row.m } : null;
}

/**
 * How far below a price a seizure price sits — F11's way. Under 1% reads "less than 1%", never "0% below" (a cliff a
 * third of a percent under the price is the most urgent one there is); from 99.5% "more than 99%", never "100% below"
 * (a broken-zone sliver of a loan — on the grids 1,163 rows, P6 at C1 among them). ONE definition: the card's cliff
 * line and THE MOVE's (decisionView) both read it.
 */
export function fmtBelowPct(fraction: number): string {
  if (fraction < 0.01) return 'less than 1%';
  const pct = Math.round(fraction * 100);
  return pct >= 100 ? 'more than 99%' : `${pct}%`;
}

export type PolicyTone = 'good' | 'quiet' | 'warn' | 'bad';

const ZONE_TONE: Record<PolicyState, PolicyTone> = {
  accumulate: 'good', payDown: 'good', hold: 'quiet', paused: 'warn', broken: 'bad',
};

function zoneLine(r: PolicyReading): string {
  if (r.zone === null) return '';
  const k = r.multiple !== null && Number.isFinite(r.multiple) ? ` · ${fmtK(r.multiple)}× support` : '';
  return `${ZONE_LABEL[r.zone]}${k}`;
}

/** The breaker tripped INSIDE the run — so there is a month to name. The ONLY reader of `brokenMonth` as a
 *  break test; everything that asks "did this run have a break" uses `hadBreak`. */
const brokeInRun = (r: PolicyReading): boolean => r.brokenMonth !== null;

/**
 * A run HAD a break: it tripped in-run, or it OPENED broken (a seeded breaker — the Decision face's memory from
 * prices). ⚠ ONE predicate, read by BOTH the headline and the detail lines. Gating either on `brokenMonth` alone
 * showed a seeded break in one and dropped it from the other.
 */
export const hadBreak = (r: PolicyReading): boolean => brokeInRun(r) || r.openingBroken;

function brokenSentence(r: PolicyReading): string {
  const spent = `spent ${countWord(HARD_BREAKER_MONTHS)} month-ends more than ${Math.round(HARD_BREAKER_DEPTH * 100)}% `
    + 'under support';
  const broke = ' — the model is treated as broken: no new debt.';
  // A SEEDED break (the Decision face folds the breaker over real month-end closes) has no in-run month to name,
  // so it says WHEN instead of WHICH month; an in-run trip after it is then a SECOND break.
  const head = r.openingBroken
    ? `Before today, price ${spent}${broke}`
    : `Price ${spent} in month ${r.brokenMonth}${broke}`;
  const againInRun = r.openingBroken && brokeInRun(r) ? ` It broke again in month ${r.brokenMonth}.` : '';
  // v1.2 #12: with a re-arm rule the break is NOT "for the rest of this run" just because the rule never fired in it —
  // say the rule, and that the run ends first. Only a true latch (no rule) stays that way.
  if (r.rearmMonth === null) {
    return r.rearmRule !== null
      ? `${head} It re-arms after ${r.rearmRule} months back on the line — that doesn't happen before this run ends.`
      : `${head} It stays that way for the rest of this run.`;
  }
  const rearm = r.rearmRule !== null
    ? ` It re-arms after ${r.rearmRule} months back on the line (month ${r.rearmMonth}).`
    : ` It re-armed in month ${r.rearmMonth}.`;
  // ⚠ `breakCount` counts IN-RUN trips only, so a run that opened broken has one more break than it says.
  const totalBreaks = r.breakCount + (r.openingBroken ? 1 : 0);
  const again = totalBreaks > 1
    ? ` It broke ${totalBreaks} times in all${r.brokenAtEnd ? ' and stays broken to the end of this run' : ''}.`
    : '';
  // The total comes AFTER the second break is named, or it reads as the count of something not yet mentioned.
  return `${head}${rearm}${againInRun}${again}`;
}

/** When spare income reaches a leg that is over its limit. Before a liquidation Coinbase is repaid first (it liquidates
 *  instantly); after one, Strike is — while it still owes. */
type RepayOrder = 'first' | 'afterCoinbase' | 'afterStrike';
const REPAY_WHEN: Record<RepayOrder, string> = { first: 'first', afterCoinbase: 'after Coinbase', afterStrike: 'after Strike' };

function overSentence(leg: 'Coinbase' | 'Strike', roomUsd: number, order: RepayOrder): string {
  return `${leg} is ${fmtUSD(-roomUsd)} over its limit at support — spare income repays it ${REPAY_WHEN[order]}`;
}

/** The Coinbase line AFTER a Coinbase liquidation. Over its limit: the leftover is repaid after Strike while Strike still
 *  owes, else first (once Strike is repaid, spare income goes straight to Coinbase). Not over: the policy borrows nothing
 *  more — never "room at support", which reads as borrowing runway. */
function liquidatedCbSentence(r: PolicyReading, rm: PolicyRoom): string {
  const head = `Coinbase was liquidated in month ${r.liqMonth}`;
  return rm.over
    ? `${head} and is still ${fmtUSD(-rm.roomUsd)} over its limit at support — spare income repays it `
      + REPAY_WHEN[r.strikeOwes ? 'afterStrike' : 'first']
    : `${head} — the policy borrows nothing more`;
}

function roomSentence(leg: 'Coinbase' | 'Strike', rm: PolicyRoom, withMonths: boolean): string {
  if (!shownUsd(rm.roomUsd)) return `${leg}: at its limit at support`;
  const months = !withMonths || rm.roomMonths === null ? ''
    : rm.roomMonths === 0 ? ' — under a month of bills'
    : rm.roomMonths === 1 ? ' — 1 month of bills'
    : ` — ${rm.roomMonths} months of bills`;
  return `${leg}: ${fmtUSD(rm.roomUsd)} of room at support${months}`;
}

const cbLine = (r: PolicyReading): string | null =>
  r.cb === null ? null
    : r.afterLiquidation ? liquidatedCbSentence(r, r.cb)
    : r.cb.over ? overSentence('Coinbase', r.cb.roomUsd, 'first') : roomSentence('Coinbase', r.cb, true);
/** B1 — where Coinbase seizes at the inspected month. Month 0 is today. */
const cliffLine = (r: PolicyReading): string | null =>
  r.cliff === null ? null
    : `Coinbase seizes at ${fmtUSD(r.cliff.seizeUsd)} — ${fmtBelowPct(1 - r.cliff.seizeUsd / r.cliff.priceUsd)} below `
      + (r.cliff.month === 0 ? "today's price" : `the price at month ${r.cliff.month}`);
/** After a liquidation Strike is repaid FIRST whenever it is over its limit, and a Strike that is inside its limit gets no
 *  line at all: the policy borrows nothing more, so "room at support" would read as borrowing runway. */
const skLine = (r: PolicyReading): string | null =>
  r.sk === null ? null
    : r.sk.over ? overSentence('Strike', r.sk.roomUsd, !r.afterLiquidation && r.cb?.over === true ? 'afterCoinbase' : 'first')
    : r.afterLiquidation ? null
    : roomSentence('Strike', r.sk, false);

const coldAlarm = (r: PolicyReading): string =>
  `${fmtBtc(r.coldAboveSupportBtc)} came out of cold while price was above support — the position opened over its limits.`;
const COLD_PROMISE = 'Cold is never touched while price is at or above support.';

function cashLine(r: PolicyReading): string | null {
  if (!shownUsd(r.cash.openingUsd)) return null;
  const uses = [
    ...(shownUsd(r.cash.toBillsUsd) ? [`${fmtUSD(r.cash.toBillsUsd)} paid bills`] : []),
    ...(shownUsd(r.cash.toCureUsd) ? [`${fmtUSD(r.cash.toCureUsd)} cured a Strike call`] : []),
  ];
  return `Cash reserve: ${fmtUSD(r.cash.leftUsd)} left of ${fmtUSD(r.cash.openingUsd)}`
    + `${uses.length > 0 ? ` (${uses.join(', ')})` : ''}.`;
}

/** Why the FIRST unpaid month went unpaid — the spec's "won't borrow below support" is true only of a paused month. */
const UNPAID_CAUSE: Record<PolicyState, string> = {
  paused: "the policy won't borrow below support",
  broken: "the policy won't borrow while the model is treated as broken",
  hold: 'the policy takes on no new debt above the buy zone',
  payDown: 'the policy takes on no new debt above the buy zone',
  accumulate: "the credit line and the limits at support couldn't cover them",
};

/** The unpaid line — ONE sentence for the card's details and each face's constraints slot, which shows it in place of
 *  `unfundedNote` while the policy applies (v1.2 #8: that note's "income and the credit line can't cover" is false in a
 *  month the policy chose not to borrow). Null when nothing went unpaid, or only float dust did. */
export function policyUnpaidNote(r: PolicyReading): string | null {
  if (r.unpaid === null || !shownUsd(r.unpaid.totalUsd)) return null;
  // BL14 (δ1) — at the goal the plan borrows nothing for the bills in ANY zone: the line had room; the goal skipped the draw.
  // Sweep 3 (A1-6) — after a seizure the plan borrows nothing in any zone: the seizure is the cause, never the limits.
  const cause = r.unpaid.atGoal === true ? GOAL_UNPAID_CAUSE
    : r.unpaid.afterLiquidation === true && r.liqMonth !== null
      ? `Coinbase was liquidated in month ${r.liqMonth}, and the policy borrows nothing more`
      : r.unpaid.zone === null ? 'nothing in the model paid them' : UNPAID_CAUSE[r.unpaid.zone];
  const act = shownUsd(r.cash.openingUsd) ? 'A larger cash reserve would cover them.' : 'Set a cash reserve to cover them.';
  return `From month ${r.unpaid.firstMonth}, ${fmtUSD(r.unpaid.totalUsd)} of bills went unpaid — ${cause}. ${act}`;
}

/**
 * ONE line for the face's state area. Precedence — the bad tone first (each adjacent pair is tested):
 *   latched break > call sold > re-armed break > over the limit > cold pulled above support > call cured > paused > zone
 * Run-level events (the breaker, calls, cold) read the result; over / paused / zone read the inspected month.
 * After a Coinbase liquidation the over lines use the post-liquidation order (`cbLine` / `skLine`), and an accumulate
 * month's zone line becomes "…the policy borrows nothing more" (quiet) — never "Buy with the line", since nothing is
 * borrowed once Coinbase is gone. Every other zone line stays true there.
 */
export function policyHeadline(r: PolicyReading, _s: EffectivePolicySettings): { tone: PolicyTone; text: string } {
  if (!r.applied) return { tone: 'quiet', text: '' };
  const broken = hadBreak(r);
  if (broken && r.brokenAtEnd) return { tone: 'bad', text: brokenSentence(r) };
  if (r.call !== null && r.call.sold > 0) return { tone: 'bad', text: strikeCallSentence(r.call) };
  if (broken) return { tone: 'warn', text: brokenSentence(r) };
  if (r.cb?.over) {
    return { tone: 'warn', text: r.afterLiquidation ? liquidatedCbSentence(r, r.cb) : overSentence('Coinbase', r.cb.roomUsd, 'first') };
  }
  if (r.sk?.over) return { tone: 'warn', text: overSentence('Strike', r.sk.roomUsd, 'first') };
  if (r.coldAboveSupportBtc > 0) return { tone: 'warn', text: coldAlarm(r) };
  if (r.call !== null) return { tone: 'warn', text: strikeCallSentence(r.call) };
  if (r.zone === null) return { tone: 'quiet', text: '' };
  if (r.afterLiquidation && r.zone === 'accumulate') {
    return { tone: 'quiet', text: `Coinbase was liquidated in month ${r.liqMonth} — the policy borrows nothing more` };
  }
  if (r.atGoal) {
    // BL14 — the zone still reads; the goal decides. Never "Buy with the line" when the plan neither borrows for the bills
    // nor buys (the after-liquidation rule above): the buy zone reads as a zone (δ-L4).
    const label = r.zone === 'accumulate' ? GOAL_BUY_ZONE_LABEL : ZONE_LABEL[r.zone];
    const k = r.multiple !== null && Number.isFinite(r.multiple) ? ` · ${fmtK(r.multiple)}× support` : '';
    return { tone: ZONE_TONE[r.zone], text: `${label}${k}${goalHeadlineTail(r.goalDefense)}` };
  }
  return { tone: ZONE_TONE[r.zone], text: zoneLine(r) };
}

/** The card's detail lines, in a fixed order: room (CB), where Coinbase seizes (Run B), room (Strike), breaker, call,
 *  cash, unpaid, cold promise or alarm. */
export function policyDetails(r: PolicyReading, _s: EffectivePolicySettings): string[] {
  if (!r.applied) return [];
  const lines = [
    cbLine(r),
    cliffLine(r),
    skLine(r),
    hadBreak(r) ? brokenSentence(r) : null,
    r.call !== null ? strikeCallSentence(r.call) : null,
    cashLine(r),
    policyUnpaidNote(r),
    r.coldAboveSupportBtc > 0 ? coldAlarm(r) : COLD_PROMISE,
  ];
  return lines.filter((l): l is string => l !== null);
}

/**
 * The headline for a face's ALERT slot — Strategy's state line, Ownership's verdict list, Cycling's constraints box
 * (spec B3): only a warn or bad tone, and read WITHOUT the Strike call. Every face already shows a modelled call through
 * `strikeCapNote` (the extended strikeCapReading), so a sold / cured call here would print the same sentence twice —
 * and hide whatever ranks below it. Null when there is nothing to warn about.
 */
export function policyAlert(r: PolicyReading, s: EffectivePolicySettings): { tone: 'warn' | 'bad'; text: string } | null {
  const h = policyHeadline({ ...r, call: null }, s);
  return h.tone === 'warn' || h.tone === 'bad' ? { tone: h.tone, text: h.text } : null;
}

/** The sentence for `neverDraws` — '' when there is none. Each is TRUE of every run its kind covers. */
export function neverDrawsNote(r: PolicyReading, s: EffectivePolicySettings): string {
  const buy = `${fmtThreshold(s.accumulateBelow)}×`;
  switch (r.neverDraws) {
    case null:
      return '';
    case 'liquidated':
      return r.liqMonth === null || r.liqMonth === 0
        ? 'Coinbase starts this scenario past its liquidation line, so the policy never borrows.'
        : `Coinbase is liquidated in month ${r.liqMonth}, before the policy ever borrows.`;
    case 'ceiling':
      // "(or Strike's own line)": in some such runs the line, not a limit, blocked a few buy-zone months — the limits
      // blocked at least one month where the line had room, but a row cannot say which bound in every month.
      return "The buy zone comes, but the limits at support (or Strike's own line) never leave room to borrow on this path, "
        + 'so the policy never borrows.';
    case 'line':
      return "Strike's line has no room to draw, so the bills come from income.";
    case 'zone':
      return r.monthsInZone.paused + r.monthsInZone.broken === 0
        ? `Price never comes back to ${buy} support or below on this path, so the policy never borrows.`
        : `The policy's buy zone — support to ${buy} support — never opens on this path, so the policy never borrows.`;
    case 'belowSupport':
      return r.monthsInZone.broken === 0
        ? 'Price stays under support on this path, so the policy never borrows.'
        : 'Price stays under support, or the model stays broken, for this whole path, so the policy never borrows.';
    case 'goal':
      return 'Net coins are at your goal in every buy-zone month on this path, so the plan never borrows.';
    case 'goalMixed':
      return "The buy zone comes, but in each of its months either the limits at support (or Strike's own line) leave no "
        + 'room to borrow, or net coins are at your goal — so the plan never borrows.';
  }
}

// ── the goal (BL14) — the words the faces share for a month at the owner's goal ─────────────────────────────────

/** BL14 (δ-L2) — a goal month's crash defense drew on Strike to pay Coinbase down: the schedule's "Draw $X on Strike and
 *  pay Coinbase down with it", through the same dust floor. The defense still runs at the goal (it moves debt, never a
 *  coin), so such a month borrows — for the defense alone. */
export const goalDefenseOf = (row: Partial<Pick<CyclingRow, 'defenseDrawnUsd'>>): boolean => shownUsd(row.defenseDrawnUsd ?? 0);

/** What a month at the goal does, in every sentence that says so: it borrows and buys nothing — or, in a month whose
 *  crash defense drew on Strike (`goalDefenseOf`), it buys nothing and borrows only for that defense. */
export const goalActs = (defense: boolean): string =>
  (defense ? 'buys nothing and borrows only for a crash defense' : 'borrows and buys nothing');

/** A month at the goal, in one sentence, whatever its zone (the pause reason's head, and `noBillsNote`'s). THIS MONTH's
 *  own goal line (`planGoalLine`) names the amounts. */
export const goalStopWords = (defense: boolean): string => `Net coins are at your goal, so the plan ${goalActs(defense)}.`;

/** The policy card's zone line at such a month: the zone still reads; the goal decides. */
export const goalHeadlineTail = (defense: boolean): string => ` — at your goal, the plan ${goalActs(defense)}`;

/** The buy zone's name at a goal month — never "Buy with the line" when nothing is borrowed for the bills or bought (δ-L4). */
export const GOAL_BUY_ZONE_LABEL = 'Buy zone';

/** Why bills went unpaid when the first unpaid month sat at the goal (δ1): the line had room; the goal skipped the draw. */
export const GOAL_UNPAID_CAUSE = 'net coins are at your goal, so the plan borrows nothing for them';

/** What spare income kept at the goal once both loans were repaid (`goalHeldUsd`) — '' under the dust floor. */
export function goalKeptTail(row: Partial<Pick<CyclingRow, 'goalHeldUsd'>>): string {
  const kept = row.goalHeldUsd ?? 0;
  return shownUsd(kept) ? ` ${fmtUSD(kept)} of spare income stays with you.` : '';
}

/** BL32 (G3-B) — THE STAND-DOWN, in words: at the goal with both loans repaid, nothing is kept back for Strike's line or
 *  Coinbase's buffer. ONE phrase — THE MOVE's card, the cold-storage card and "Why this plan?" all say it so. */
export const GOAL_STAND_DOWN_WORDS = 'the plan keeps nothing on Strike or Coinbase: every coin goes to cold storage';

// ── why a month did not borrow ───────────────────────────────────────────────────────────────────────────────

/**
 * What the cash reserve and unpaid bills did this month — the tail EVERY month's cash-flow sentence shares (the pause
 * reason's and the drawing month's, C1), so it has one definition. '' when neither passed the dust floor.
 */
export function billsRemainderTail(row: Pick<CyclingRow, 'cashToBillsUsd' | 'unfundedUsd'>): string {
  return (shownUsd(row.cashToBillsUsd) ? ` Your cash reserve paid ${fmtUSD(row.cashToBillsUsd)} of bills.` : '')
    + (shownUsd(row.unfundedUsd) ? ` ${fmtUSD(row.unfundedUsd)} of bills went unpaid.` : '');
}

/**
 * What spare income repaid on each leg this month (the engine's `strikeRepaidUsd` / `cbRepaidUsd` — the restore plus the
 * pay-down). Four shapes: both legs · Strike only · Coinbase only · '' (neither passes the dust floor). NO order word: a
 * broken month's restore and pay-down run in different orders, and after a liquidation the order changes again.
 */
export function repaidTail(row: Pick<CyclingRow, 'strikeRepaidUsd' | 'cbRepaidUsd'>): string {
  const sk = shownUsd(row.strikeRepaidUsd);
  const cb = shownUsd(row.cbRepaidUsd);
  if (sk && cb) {
    return ` Spare income repaid ${fmtUSD(row.strikeRepaidUsd)} of Strike debt and ${fmtUSD(row.cbRepaidUsd)} of Coinbase debt.`;
  }
  if (sk) return ` Spare income repaid ${fmtUSD(row.strikeRepaidUsd)} of Strike debt.`;
  if (cb) return ` Spare income repaid ${fmtUSD(row.cbRepaidUsd)} of Coinbase debt.`;
  return '';
}

/** Null when the month drew, the policy is off, it is the opening (month 0 takes no action), or there are NO bills —
 *  a month with nothing to fund borrows nothing and needs no reason (v1.2 #9: the faces print `noBillsNote` there;
 *  "no room to borrow" would be false). Else ONE sentence naming the real reason, plus what spare income, the cash
 *  reserve and unpaid bills did that month. `expenses` is the face's effective bills.
 *  The post-liquidation and broken months name what spare income repaid on EACH leg (`repaidTail`) — the restore tail
 *  ("repaid a loan over its limit first") is false after a liquidation (Strike is repaid first, over its limit or not)
 *  and silent about a broken month's pay-down. Every other month keeps the restore tail. */
export function policyPauseReason(row: CyclingRow, s: EffectivePolicySettings, expenses: number): string | null {
  if (!(expenses > 0) || row.policyZone === null || row.m === 0 || row.strikeDrawn > 0) return null;
  const k = row.multiple !== null && Number.isFinite(row.multiple) ? fmtK(row.multiple) : '—';
  // "pays the bills" is true only when nothing else paid them and none went unpaid.
  const paycheck = shownUsd(row.cashToBillsUsd) || shownUsd(row.unfundedUsd)
    ? 'your paycheck pays what it can' : 'your paycheck pays the bills';
  const payDownAt = `${fmtThreshold(s.payDownAbove)}×`;
  let head: string;
  let repaid = false;   // the post-liquidation, broken and goal months name what was repaid on each leg
  let kept = '';        // BL14 — at the goal with both loans repaid, what spare income kept
  if (row.postLiquidation) {
    head = 'Coinbase has been liquidated — the policy borrows nothing more.';
    repaid = true;
  } else if (row.atGoal === true) {
    // BL14 — at the goal the zone decides nothing: the month borrowed and bought nothing, in any zone. Name what spare
    // income repaid on each leg, or — both loans repaid — what it kept.
    head = `${goalStopWords(goalDefenseOf(row))} ${paycheck.charAt(0).toUpperCase()}${paycheck.slice(1)}.`;
    repaid = true;
    kept = goalKeptTail(row);
  } else {
    switch (row.policyZone) {
      case 'hold':
        head = `Price is ${k}× support — above the ${fmtThreshold(s.accumulateBelow)}× buy zone, so no new debt: ${paycheck}.`;
        break;
      case 'payDown':
        head = shownUsd(row.payDownUsd)
          ? `Price is ${k}× support — above ${payDownAt}, so spare income pays debt down (${fmtUSD(row.payDownUsd)} this month) before buying.`
          : row.debt > 0
            // v1.2 #10: "(there was none this month)" read as "no debt" in a sentence that exists because there IS debt.
            ? `Price is ${k}× support — above ${payDownAt}, so spare income pays debt down before buying (nothing was left for it this month).`
            : `Price is ${k}× support — above ${payDownAt}, and there's no debt left to pay down, so spare income buys.`;
        break;
      case 'paused':
        head = `Price is under support (${k}×) — the policy borrows nothing until it is back on the line.`;
        break;
      case 'broken':
        head = 'The model is treated as broken — no new debt.';
        repaid = true;
        break;
      case 'accumulate':
        // The draw is capped by the limits at support AND by Strike's own line; a row cannot say which one bound.
        head = `The limits at support (or Strike's own line) leave no room to borrow this month, so ${paycheck}.`;
        break;
    }
  }
  const restoreTail = shownUsd(row.restoreUsd) ? ` ${fmtUSD(row.restoreUsd)} of spare income repaid a loan over its limit first.` : '';
  return head + (repaid ? repaidTail(row) : restoreTail) + kept + billsRemainderTail(row);
}

/** The pause clause's reason at the stop month, under the policy — the goal first (BL14): a month at it borrows nothing in
 *  any zone, and it is the reason borrowing stays off while net coins stay at it. */
function stopReason(row: Pick<CyclingRow, 'policyZone' | 'atGoal'> | undefined, s: EffectivePolicySettings): string {
  if (row?.atGoal === true) return 'at your goal';
  const zone = row?.policyZone ?? null;
  switch (zone) {
    case 'hold':
    case 'payDown':
      return `price above ${fmtThreshold(s.accumulateBelow)}× support`;
    case 'paused':
      return 'price under support';
    case 'broken':
      return 'model treated as broken';
    case 'accumulate':
      return 'no room to borrow';
    case null:
      return '';
  }
}

/** The verdict's pause clause. Policy off → today's words exactly (' · drawing stopped at month N' /
 *  ' · drawing paused at month N, resumed at M'). Policy on → the zone:
 *  ' · borrowing paused at month 12 (price above 1.5× support), resumed at 40'. */
export function drawPauseClause(
  sim: Pick<CyclingResult, 'stopMonth' | 'drawingResumedMonth' | 'policyApplied'>
    & { rows: ReadonlyArray<Pick<CyclingRow, 'policyZone' | 'atGoal'>> },
  s: EffectivePolicySettings | null,
): string {
  if (sim.stopMonth === null) return '';
  if (!sim.policyApplied || s === null) {
    return sim.drawingResumedMonth === null
      ? ` · drawing stopped at month ${sim.stopMonth}`
      : ` · drawing paused at month ${sim.stopMonth}, resumed at ${sim.drawingResumedMonth}`;
  }
  const why = stopReason(sim.rows[sim.stopMonth], s);
  const reason = why === '' ? '' : ` (${why})`;
  return sim.drawingResumedMonth === null
    ? ` · borrowing stopped at month ${sim.stopMonth}${reason}`
    : ` · borrowing paused at month ${sim.stopMonth}${reason}, resumed at ${sim.drawingResumedMonth}`;
}

/**
 * Ownership's verdict for the first month the policy stopped borrowing — the pause clause's reason, as a sentence. Its
 * policy-off sentence ("Drawing stops … at the 70% Coinbase stop") is false under the policy: the zone or the limits
 * at support stopped the draw, not Coinbase's LTV. '' when the policy is off or the run never stopped.
 */
export function policyStopSentence(
  sim: Pick<CyclingResult, 'stopMonth' | 'drawingResumedMonth' | 'policyApplied'>
    & { rows: ReadonlyArray<Pick<CyclingRow, 'policyZone' | 'atGoal'>> },
  s: EffectivePolicySettings,
): string {
  if (!sim.policyApplied || sim.stopMonth === null) return '';
  const why = stopReason(sim.rows[sim.stopMonth], s);
  const reason = why === '' ? '' : ` (${why})`;
  return sim.drawingResumedMonth === null
    ? `Borrowing stops in month ${sim.stopMonth}${reason} and doesn't resume on this path.`
    : `Borrowing pauses in month ${sim.stopMonth}${reason} and runs again from month ${sim.drawingResumedMonth}.`;
}

// ── the strip, the chart line, the cold gate ─────────────────────────────────────────────────────────────────

/** Month-by-month zones for the strip (one cell per month, m0..N) plus the counts its aria-label reads — over m ≥ 1,
 *  so they are the engine's own `monthsInZone` and sum to the horizon. Empty when the policy was not applied. */
export function zoneStrip(rows: ReadonlyArray<Pick<CyclingRow, 'm' | 'policyZone'>>):
  { zones: PolicyState[]; counts: Record<PolicyState, number> } {
  const counts = zeroZones();
  const zones: PolicyState[] = [];
  for (const r of rows) {
    if (r.policyZone === null) return { zones: [], counts: zeroZones() };
    zones.push(r.policyZone);
    if (r.m >= 1) counts[r.policyZone] += 1;
  }
  return { zones, counts };
}

/** The policy's Coinbase limit expressed at TODAY'S price, as a percentage: cbStopEffPct ÷ multiple. At the faces'
 *  45% it is a flat 45 on the support line, and 22.5 at 2× support. Null when the row has no multiple. Drawn as a dashed
 *  series on the LTV charts — the whole idea of the policy in one line. */
export function policyLimitPct(row: Pick<CyclingRow, 'multiple'>, cbStopEffPct: number): number | null {
  const k = row.multiple;
  return k !== null && Number.isFinite(k) && k > 0 && Number.isFinite(cbStopEffPct) ? cbStopEffPct / k : null;
}

/** Whether cold can be non-zero, so the cold card, the Cold column and the cold chart series show: the classic sweep is
 *  on, the policy's own sweep runs (it replaces the buffer while the policy applies), or the owner holds cold today —
 *  the reserve seeds the pool (`openingColdBtc`), so it is there from month 0 with no sweep at all. */
export function coldShown(coldBufferPct: number, sim: Pick<CyclingResult, 'policyApplied' | 'openingColdBtc'>): boolean {
  return sim.policyApplied || coldBufferPct > 0 || shownBtc(sim.openingColdBtc);
}

// ── the card's copy and the faces' policy notes (Run 2b) ──────────────────────────────────────────────────────

const ZONE_WORDS: Record<PolicyState, string> = {
  accumulate: 'buy with the line', hold: 'hold', payDown: 'pay down', paused: 'paused below support', broken: 'model broken',
};

/** The zone strip's accessible name, from `zoneStrip().counts` (m ≥ 1, the engine's own count): "Zones by month: buy
 *  with the line 29 months, hold 23, pay down 20." — the zones that occur, in reading order. */
export function zoneStripLabel(counts: Record<PolicyState, number>): string {
  const parts = ZONE_ORDER.filter((z) => counts[z] > 0)
    .map((z, i) => `${ZONE_WORDS[z]} ${counts[z]}${i === 0 ? ` ${counts[z] === 1 ? 'month' : 'months'}` : ''}`);
  return parts.length === 0 ? 'Zones by month: none.' : `Zones by month: ${parts.join(', ')}.`;
}

const IGNORED_WHY: Record<PolicyIgnoredReason, string> = {
  mode: 'it applies to the Cycle strategy only',
  supportPath: "the support line doesn't cover this horizon",
  cbStop: 'the Coinbase defense line leaves no room for a limit',
  strikeStop: `the Strike limit must sit under Strike's ${Math.round(STRIKE_MARGIN_CALL_LTV * 100)}% margin call`,
  zones: 'the buy zone must sit under the pay-down line',
  buffer: 'the borrowing room kept must be zero or more',
  cash: 'the cash reserve must be zero or more',
  strikeLadder: `Strike's liquidation LTV (edited on the safety dashboard) must sit above its `
    + `${Math.round(STRIKE_MARGIN_CALL_LTV * 100)}% margin call`,
  retrieveLtv: `Strike's retrieval LTV must sit at or under its ${Math.round(STRIKE_MAX_DRAW_LTV * 100)}% draw limit`,
  rearm: "the breaker's re-arm must be a whole number of months",
};

/** Why the engine IGNORED a policy the face asked for — so the card never renders an empty "on" state. Reachable from a
 *  face: a Strike liquidation LTV at or under the 70% call (the dashboard allows 0–100) fails the engine's
 *  `strikeLadder` check. '' when nothing was ignored. */
export function policyIgnoredNote(reason: PolicyIgnoredReason | null): string {
  if (reason === null) return '';
  return `The policy can't run here: ${IGNORED_WHY[reason]}. Limits are measured at today's price instead.`;
}

/** The Support policy card's four states — ONE branch, read by the card and by the control dock's Policy panel
 *  (sticky controls), so the two can never disagree about what the policy is doing. 'notRun': asked for, but the
 *  engine could not run it (`policyIgnoredNote` says why). */
export type PolicyCardState = 'notCycle' | 'off' | 'notRun' | 'on';
export function policyCardState(mode: CyclingMode, enabled: boolean, applied: boolean): PolicyCardState {
  if (mode !== 'cycle') return 'notCycle';
  if (!enabled) return 'off';
  if (!applied) return 'notRun';
  return 'on';
}

export interface SettingReadout {
  /** The slider's big value. */
  value: string;
  /** A quiet line under the slider ('' for none) — so the 20px value never wraps into three lines at phone width. */
  clause: string;
}

/** The plan's six settings by name — the sliders' labels, ONE copy: Settings' "Your plan", every face's policy card and
 *  (the plan of record's Run 4) the Advisor tab's sidebar read them. */
export const PLAN_RULE_LABEL = {
  cbStopAtSupportPct: 'Coinbase limit at support',
  strikeStopAtSupportPct: 'Strike limit at support',
  accumulateBelow: 'Buy with the line up to',
  payDownAbove: 'Pay down above',
  bearBufferMonths: 'Borrowing room kept',
  cashReserveMonths: 'Cash reserve',
} as const;

/** Run 4 — the plan's rules as data, where the Advisor's typed PRIORITY RULES (55 / 65 / 70) stood: each setting's
 *  label and its value as the plan runs it — a limit held to its defense line shows the line it is held to. */
export function planRuleRows(s: EffectivePolicySettings, expenses: number): { key: string; label: string; value: string }[] {
  const r = settingReadouts(s, expenses);
  const held = (eff: number, asked: string, clamped: boolean): string => (clamped ? `${fmtPolicyPct(eff)}%` : asked);
  return [
    { key: 'cbStop', label: PLAN_RULE_LABEL.cbStopAtSupportPct, value: held(s.cbStopEffPct, r.cbStop.value, s.cbClamped) },
    { key: 'skStop', label: PLAN_RULE_LABEL.strikeStopAtSupportPct, value: held(s.skStopEffPct, r.skStop.value, s.skClamped) },
    { key: 'accumulateBelow', label: PLAN_RULE_LABEL.accumulateBelow, value: r.accumulateBelow.value },
    { key: 'payDownAbove', label: PLAN_RULE_LABEL.payDownAbove, value: r.payDownAbove.value },
    { key: 'bearBuffer', label: PLAN_RULE_LABEL.bearBufferMonths, value: r.bearBuffer.value },
    { key: 'cashReserve', label: PLAN_RULE_LABEL.cashReserveMonths, value: r.cashReserve.value },
  ];
}

/**
 * The six settings' readouts. The stops name the EFFECTIVE stop — the one the run uses (v1.2 #13) — and how far below
 * support it liquidates (Coinbase, `1 − stop/0.86`) or is called (Strike, `1 − stop/0.70`); a clamped stop says it
 * was held to its defense line. A pushed pay-down line says so (`payDownPushed`), so the value never disagrees with the
 * run in silence.
 */
export function settingReadouts(s: EffectivePolicySettings, expenses: number): {
  cbStop: SettingReadout; skStop: SettingReadout; accumulateBelow: SettingReadout; payDownAbove: SettingReadout;
  bearBuffer: SettingReadout; cashReserve: SettingReadout;
} {
  const bills = Number.isFinite(expenses) && expenses > 0 ? expenses : 0;
  const held = (effPct: number): string => `held to your ${fmtPolicyPct(effPct)}% defense line: `;
  const months = (n: number): SettingReadout =>
    (n > 0 ? { value: monthsLabel(n), clause: `${fmtUSD(n * bills)} of bills` } : { value: 'none', clause: '' });
  return {
    cbStop: {
      value: `${fmtPolicyPct(s.cbStopAtSupportPct)}%`,
      clause: `${s.cbClamped ? held(s.cbStopEffPct) : ''}liquidated ${cbBreakBelowPct(s)}% below support`,
    },
    skStop: {
      value: `${fmtPolicyPct(s.strikeStopAtSupportPct)}%`,
      clause: `${s.skClamped ? held(s.skStopEffPct) : ''}margin call ${skCallBelowPct(s)}% below support`,
    },
    accumulateBelow: { value: `${s.accumulateBelow.toFixed(2)}× support`, clause: '' },
    payDownAbove: {
      value: `${s.payDownAbove.toFixed(2)}× support`,
      clause: s.payDownPushed ? `held above your ${s.accumulateBelow.toFixed(2)}× buy zone` : '',
    },
    bearBuffer: months(s.bearBufferMonths),
    cashReserve: months(s.cashReserveMonths),
  };
}

/** The line a defense-line control shows while the policy applies. Every "limit X% at support" is the EFFECTIVE stop
 *  (C4) — never the slider's value. With the Strike cap off there is no Strike defense line to describe. */
export function defenseLineNote(leg: 'coinbase' | 'strike', s: EffectivePolicySettings, capOn = true): string {
  const eff = leg === 'coinbase' ? s.cbStopEffPct : s.skStopEffPct;
  const clamped = leg === 'coinbase' ? s.cbClamped : s.skClamped;
  const asked = leg === 'coinbase' ? s.cbStopAtSupportPct : s.strikeStopAtSupportPct;
  const limit = clamped
    ? `The policy's own limit (${fmtPolicyPct(asked)}%) is held to this line: ${fmtPolicyPct(eff)}% at support.`
    : `The policy's own limit is ${fmtPolicyPct(eff)}% at support.`;
  return capOn
    ? `Where the defenses fire if price breaks below support. ${limit}`
    : `Off — the Strike top-up doesn't fire if price breaks below support. ${limit}`;
}

/** The CB LTV tile's sub-line while the policy applies — the EFFECTIVE limit at support and the defense line (C4). */
export function policyTileSub(s: EffectivePolicySettings, cbLtvCapPct: number): string {
  return `limit ${fmtPolicyPct(s.cbStopEffPct)}% at support · defense ${fmtPolicyPct(cbLtvCapPct)}%`;
}

/** The cold-storage card's rule while the policy applies (its sweep replaces the buffer's). ⚠ "unless the model is
 *  treated as broken": the engine never sweeps while broken, even with price back above support.
 *  BL33 — one fact a line in the card's folded rules (coldCardView): the goal's sentence is policyColdGoalNote's. */
export function policyColdNote(s: EffectivePolicySettings): string {
  const buffer = s.bearBufferMonths > 0 ? ` plus ${monthsLabel(s.bearBufferMonths)} of bills` : '';
  return `The support policy decides what goes to cold: Coinbase keeps what it needs at support${buffer}; the rest goes `
    + 'to cold whenever price is at or above support, unless the model is treated as broken.';
}

/** BL32 — the cold card's goal sentence, with a goal the run applied (`sim.goalNetBtc`): at the goal with both loans
 *  repaid the plan stands down, below support and broken alike. `null` without one. BL33: its own line in the rules. */
export function policyColdGoalNote(goal: number | null): string | null {
  return goal !== null ? `At your goal with both loans repaid, ${GOAL_STAND_DOWN_WORDS}, at any price.` : null;
}

/**
 * The reserve's line in the cold card's rules — after the rule and the goal's line (BL33) — when the owner holds cold
 * (real-cold spec v1); gated per run, so every clause is TRUE of the run it describes:
 *  • '' when the policy is off, there is no reserve worth a line, or cold came out AT OR ABOVE support — the first clause
 *    is false then (a position that opened over a ceiling), and the policy card's `coldAlarm` already says so;
 *  • the second clause is dropped when cold went into Coinbase in ANY month up to and including the one it was
 *    liquidated in. The doom gate keeps the reserve out of the month Coinbase dies, but the futility check
 *    (`cbDoomedThisMonth`) is SAME-MONTH by design: cold topped into a Coinbase that was still savable then can be
 *    lost to a later liquidation, and "never on a loan that can't be saved" is false for that run. It errs one way
 *    only — the pool is fungible, so cold swept back out before the liquidation still drops the clause: the copy
 *    may say less than it could, never more.
 */
export function policyReserveNote(sim: Pick<CyclingResult,
  'policyApplied' | 'openingColdBtc' | 'coldRetrievedAboveSupportBtc' | 'liqMonth'>
  & { rows: ReadonlyArray<Pick<CyclingRow, 'topUpFromColdBtc'>> }): string {
  if (!sim.policyApplied || !shownBtc(sim.openingColdBtc) || sim.coldRetrievedAboveSupportBtc > 0) return '';
  const intoLiquidatedCoinbase = sim.liqMonth !== null
    && sim.rows.slice(0, sim.liqMonth + 1).some((r) => r.topUpFromColdBtc > 0);
  return intoLiquidatedCoinbase
    ? ' Your reserve is spent only in a break below support.'
    : " Your reserve is spent only in a break below support, and never on a loan that can't be saved.";
}

/** The card's InfoTip — what it does, the three rules, the evidence — from the settings the run uses (C4). */
export function policyTip(s: EffectivePolicySettings): string[] {
  return [
    "Every limit is measured at the power-law support line instead of today's price, so borrowing can't grow with a rally.",
    `Buy with the line up to ${fmtThreshold(s.accumulateBelow)}× support; hold to ${fmtThreshold(s.payDownAbove)}×; `
      + 'pay down above; pause below support.',
    `Every recorded cycle low sat at or above ~0.98× support; a ${fmtPolicyPct(s.cbStopEffPct)}% Coinbase limit set `
      + `there survives a ${cbBreakBelowPct(s)}% break below it.`,
  ];
}
