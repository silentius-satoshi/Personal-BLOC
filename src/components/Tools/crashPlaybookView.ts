import type { CrashPlaybookInput, CrashPlaybookResult, CrashPlaybookStep } from '../../simulation/crashPlaybook';
import { ceilingLiquidationMultiple } from '../../simulation/cbDefense';
import { CB_LLTV } from '../../simulation/runCoinbaseLoan';
import { STRIKE_MAX_DRAW_LTV, STRIKE_RETRIEVE_MAX_LTV } from '../../simulation/strikeCredit';
import { STRIKE_MARGIN_CALL_LTV } from '../../simulation/emergencyModel';
import { effectivePolicyStops } from '../../simulation/cyclingSim';
import { cbMetrics } from '../../simulation/cbMetrics';
import { ltvOf } from '../../simulation/ltv';
import { SUPPORT_EPS } from '../../simulation/supportPolicy';
import type { DayEvent } from '../../simulation/types';
import { latestStrikeDepositISO } from '../../simulation/logUtils';
import { DEFAULT_SUPPORT_POLICY_SETTINGS, shownUsd, fmtPolicyPct } from '../Almanac/supportPolicyView';
import { clampPlanPolicy } from '../../lib/planPolicy';
import { fmtTurnDate } from '../Almanac/cyclingFaceView';
import { fmtColdBtc } from '../../lib/ledgerCsv';
import { fmtUSD, fmtUSDCents, fmtLtvPct } from '../../utils/format';

/**
 * THE CRASH PLAYBOOK, LIVE — the one front-end that runs `crashPlaybook` on the owner's real position (crash playbook
 * Runs 2 and 3). The Emergency Console and the Monthly Playbook's THIS MONTH line (Run 3) both build through it — never
 * copy it: the console, the Playbook and the engine must give ONE answer.
 *
 * Pure: plain numbers in, plain strings out. It imports nothing from the power law, the cycle model, the store or React
 * (a layering test pins it) — support arrives as a number, and the component keeps the power-law crossing.
 *
 *   strikeHoldAt            Strike's 60-day hold from its one fact, the latest logged Strike deposit's date
 *   strikeDepositOf         that fact on this device: the owner's journal, or a trusted viewer's copy (D9)
 *   strikeHoldFrom          the hold read straight from a journal (strikeHoldAt over latestStrikeDepositISO)
 *   isCrashDay              D13 — the crash day THIS MONTH and Daily read (the console's own gate: the Coinbase loan)
 *   playbookInputFromLive   the one builder of a live CrashPlaybookInput
 *   fmtStepBtc / fmtStepUsd step amounts, FLOORED to their printed precision
 *   fmtMultiplePair         the support multiple and the liquidation depth, widened until they differ
 *   waitingCard             Coinbase between its target and its trigger — the plan waits
 *   playbookCard            the crash-day card
 *   monthPlaybookLine       the Monthly Playbook's THIS MONTH line — the card's steps, gap and outcome, compact
 *
 * The card and the line read ONE private reading (listSteps / gapKind / outcomeKind), so the console and the Playbook
 * can never disagree on a step, a gap or an outcome.
 *
 * ⚠ THE DOOM WARNING READS THE AFTER-STATE (`after.cbLtv >= lltv`), NEVER `result.doomed`. `doomed` is read at the
 * open, from collateral alone (`possible < need`). So a doomed-at-open run can still be brought under 86% by the debt
 * shift — held or short, never doom — and an exact tie (e.g. zero needed at an exact-86% open with nothing movable) is
 * not doomed, yet ends AT 86% — doom, under whichever badge its order gives. The after-state is the only honest read.
 *
 * ⚠ STEP AMOUNTS ARE FLOORED to their printed precision. A binding Strike release is 0.5999999996 ₿: rounded to 5 dp it
 * prints 0.60000 — exactly the 50% Strike refuses — and a line-capped shift of $3,487.50 must print $3,487, never a
 * draw over the line.
 *
 * Every sentence must be TRUE of the run it describes (the supportPolicyView discipline).
 */

/** Strike releases nothing within this many days of a deposit into its collateral pool. */
export const STRIKE_HOLD_DAYS = 60;
/** One satoshi. A BTC figure under it is float residue, never a step. */
export const SAT_BTC = 1e-8;

const DAY_MS = 86_400_000;
/** The dayLog's date convention. Anything else is junk — V8 would read '2026-9-30' as LOCAL time, not UTC midnight. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// ── the crash day (D13) ─────────────────────────────────────────────────────────────────────────────────────────

/** D13 — a crash day: Coinbase at or past its trigger at today's price, with a Coinbase loan switched on — the console's
 *  own gate (D3, the plan of record's Run 4: the loan, no longer the LTV-triggered strategy). The ONE rule THIS MONTH and
 *  Daily read. */
export function isCrashDay(f: {
  hasCbLoan: boolean; cbDebt: number; cbCollateralBtc: number; price: number; triggerPct: number;
}): boolean {
  if (!f.hasCbLoan) return false;
  const value = f.cbCollateralBtc * f.price;
  return value > 0 && f.cbDebt / value >= f.triggerPct / 100;
}

// ── the console's words where another screen points to it (the plan of record's Run 4) ───────────────────────────

/** The tap-through to the console, wherever a screen offers one. */
export const CONSOLE_LINK = 'Open the Emergency Console';

/** At or past the trigger today — the Decision face's alert and the CB Loan tab's banner, one sentence. `consoleRuns`
 *  false names its gate, the Coinbase loan's switch (D3, Run 4). */
export function atTriggerLine(triggerPct: number, consoleRuns: boolean): string {
  return `Coinbase is at or past your ${triggerPct}% trigger at today's price — work from the Emergency Console`
    + `${consoleRuns ? '' : ' (it runs once your Coinbase loan is switched on)'}.`;
}

/** Batch 1b — the crash day holds while BTC is just back above the trigger (the levels' price, `levelAfter`'s CLEAR_RISE): the console and the CB Loan tab's banner say so,
 *  one sentence. */
export const JUST_BACK_LINE = 'BTC is just back above your trigger. The Emergency steps stay until it has risen 1.5% from its low.';

/** The CB Loan tab's crash day — the console's, never a fourth answer: where it starts (the owner's trigger, at the price
 *  it fires today) and who answers it. Replaced the tab's typed "Emergency Protocol" (income to Coinbase at 70%, back to
 *  Smart BLOC under 60%). No price when there is none to show — a paid-off loan, no collateral, or a figure under the 50¢
 *  dust floor (`shownUsd`): "BTC at $0 today" is not a price. */
export function cbTabCrashDayLine(triggerPct: number, triggerPriceUsd: number): string {
  const at = shownUsd(triggerPriceUsd) ? ` — BTC at ${fmtUSD(triggerPriceUsd)} today —` : ',';
  return `At your ${triggerPct}% trigger${at} work from the Emergency Console: `
    + 'it names the day\'s moves from your live position and your cold storage.';
}

// ── Strike's 60-day hold ─────────────────────────────────────────────────────────────────────────────────────────

export interface StrikeHold { inHold: boolean; depositISO: string | null; throughISO: string | null }

/**
 * In hold iff a `deposit` with `target: 'strike'` is dated at most 60 days before `todayISO` — Strike releases collateral
 * only once the line is MORE than 60 days past its last collateral add. A future-dated deposit counts. Withdrawals,
 * `'cb'` / `'cold'` deposits and junk dates never do. Both dates are yyyy-mm-dd at UTC midnight (the calendarModel
 * convention), so the gap is whole days. The latest such deposit sets `depositISO`; `throughISO` is 60 days after it.
 * ⚠ The app sees only the deposits you LOGGED — a collateral increase entered only as a balance reading is invisible.
 */
export function strikeHoldFrom(dayLog: readonly DayEvent[], todayISO: string): StrikeHold {
  return strikeHoldAt(latestStrikeDepositISO(dayLog), todayISO);
}

/**
 * D9 — the hold's ONE fact on this device: the owner's latest LOGGED Strike deposit — read from the journal on the
 * owner's device, and from the trusted snapshot on a viewer, which has no journal (`viewerStrikeDepositISO`). Every
 * reader of Strike's hold — THIS MONTH and Daily, the Decision face, the Emergency Console and THIS MONTH's crash line —
 * selects it here and reads the hold through `strikeHoldAt`, so a viewer's screens hold exactly when the owner's do.
 */
export function strikeDepositOf(st: {
  viewerMode: boolean; viewerStrikeDepositISO: string | null; dayLog: readonly DayEvent[];
}): string | null {
  return st.viewerMode ? st.viewerStrikeDepositISO : latestStrikeDepositISO(st.dayLog);
}

/** The hold from that one date (`strikeHoldFrom`'s rule): in hold iff it is at most 60 days before `todayISO`. */
export function strikeHoldAt(depositISO: string | null, todayISO: string): StrikeHold {
  const free: StrikeHold = { inHold: false, depositISO: null, throughISO: null };
  if (depositISO === null || !ISO_DATE.test(todayISO) || !ISO_DATE.test(depositISO)) return free;
  const today = Date.parse(todayISO);
  const t = Date.parse(depositISO);
  if (!Number.isFinite(today) || !Number.isFinite(t) || (today - t) / DAY_MS > STRIKE_HOLD_DAYS) return free;
  return {
    inHold: true,
    depositISO,
    throughISO: new Date(t + STRIKE_HOLD_DAYS * DAY_MS).toISOString().slice(0, 10),
  };
}

// ── the one live builder ─────────────────────────────────────────────────────────────────────────────────────────

export interface LivePlaybookFigures {
  price: number;               // the console's effective price — simulated while simulating
  support: number;             // support(t), a plain number
  cbDebt: number;              // ALREADY accrued (accruedCbBalance) — the accrual boundary stays in the component
  cbCollateralBtc: number;
  strikeBalance: number;       // advisorActualBlocBalance — the LIVE balance, never the last logged month's
  strikeCollateralBtc: number; // getCurrentBtcHeld()
  creditLine: number;
  coldBtc: number;             // getCurrentColdBtc()
  cbLtvTargetPct: number;
  /** The plan of record's Coinbase limit at support (the store's `policyCbStopAtSupportPct`, C1 45%) — the console and
   *  THIS MONTH's crash line run the owner's saved plan, never the defaults (Run 1). */
  planCbStopAtSupportPct: number;
  /** Strike's 60-day hold's one fact — `strikeDepositOf(store)` (the journal's latest Strike deposit; a viewer's copy). */
  strikeDepositISO: string | null;
  todayISO: string;            // todayLocalISO()
}

/** The Coinbase stop at support for a live target — the one clamp (`effectivePolicyStops`) on the plan's Coinbase limit,
 *  read through the plan's own clamp first, as every face reads it (the plan of record; the Strike half of the pair
 *  never reaches `cbStop`). */
function cbStopAtSupportFor(targetPct: number, planCbStopPct: number): number {
  return effectivePolicyStops(
    clampPlanPolicy('cbStopAtSupportPct', planCbStopPct), DEFAULT_SUPPORT_POLICY_SETTINGS.strikeStopAtSupportPct, targetPct, 0,
  ).cbStop;
}

/**
 * THE one builder of a live `CrashPlaybookInput` — the console and the Monthly Playbook's THIS MONTH line both build
 * through it; never copy it. The live figures pass through untouched, with:
 *  - cold under a satoshi (or not finite) → 0: netted cold moves leave ~1e-17 of residue, and without this the playbook
 *    would "move 0.00000000 ₿";
 *  - the Coinbase stop AT SUPPORT through `effectivePolicyStops` on the plan of record's Coinbase limit — the one stop
 *    clamp, never a copy of it here (Run 1: the saved plan, no longer the defaults);
 *  - the lender facts (Morpho's 86% and Strike's three lines) and Strike's 60-day hold.
 */
export function playbookInputFromLive(live: LivePlaybookFigures): CrashPlaybookInput {
  return {
    price: live.price,
    support: live.support,
    cbDebt: live.cbDebt,
    cbCollateralBtc: live.cbCollateralBtc,
    strikeBalance: live.strikeBalance,
    strikeCollateralBtc: live.strikeCollateralBtc,
    strikeCreditLine: live.creditLine,
    coldBtc: Number.isFinite(live.coldBtc) && live.coldBtc >= SAT_BTC ? live.coldBtc : 0,
    targetCbLtvPct: live.cbLtvTargetPct,
    cbStopAtSupport: cbStopAtSupportFor(live.cbLtvTargetPct, live.planCbStopAtSupportPct),
    lltv: CB_LLTV,
    maxDrawLtv: STRIKE_MAX_DRAW_LTV,
    marginLtv: STRIKE_MARGIN_CALL_LTV,
    retrieveMaxLtv: STRIKE_RETRIEVE_MAX_LTV,
    strikeInHold: strikeHoldAt(live.strikeDepositISO, live.todayISO).inHold,
  };
}

// ── formatting ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Float-noise guard for the floors: 0.3 − 0.25 is 0.04999999999999999, and must still print 0.05000. The Decision
 *  face's sub-threshold ₿ (`fmtMoveBtc3`) floors by it too (Sweep 3). */
export const FLOOR_GUARD = 1e-7;

/** A step's BTC, FLOORED to its printed precision: 5 dp; when that is 0, 8 dp; under one satoshi → null (not a step).
 *  Non-finite or ≤ 0 → null. */
export function fmtStepBtc(btc: number): string | null {
  if (!Number.isFinite(btc) || !(btc > 0)) return null;
  const five = Math.floor(btc * 1e5 + FLOOR_GUARD) / 1e5;
  if (five > 0) return five.toFixed(5);
  const eight = Math.floor(btc * 1e8 + FLOOR_GUARD) / 1e8;
  return eight > 0 ? eight.toFixed(8) : null;
}

/** A step's dollars, FLOORED to whole dollars (the same guard), then fmtUSD; under $1 → null (not a step). */
export function fmtStepUsd(usd: number): string | null {
  if (!Number.isFinite(usd)) return null;
  const whole = Math.floor(usd + FLOOR_GUARD);
  return whole >= 1 ? fmtUSD(whole) : null;
}

/** THIS MONTH's crash line prints a step to the cent (plan of record Run 2.1, BL19): FLOORED to the cent (the same
 *  guard), and still under $1 → null, so the line lists exactly the card's steps. The Emergency Console keeps
 *  `fmtStepUsd`'s whole dollars. */
export function fmtStepUsdCents(usd: number): string | null {
  if (!Number.isFinite(usd) || Math.floor(usd + FLOOR_GUARD) < 1) return null;
  return fmtUSDCents(Math.floor(usd * 100 + FLOOR_GUARD) / 100);
}

/** The support multiple and the liquidation depth, printed to the fewest decimals (2 → 6) that tell them apart — at a
 *  round 0.52× support both read "0.52" at 2 dp. Still equal at 6 dp → `equal: true`, and the copy says "at" / "just
 *  below". */
export function fmtMultiplePair(k: number, depth: number): { k: string; depth: string; equal: boolean } {
  for (let dp = 2; dp <= 6; dp++) {
    const a = k.toFixed(dp);
    const b = depth.toFixed(dp);
    if (a !== b) return { k: a, depth: b, equal: false };
  }
  return { k: k.toFixed(6), depth: depth.toFixed(6), equal: true };
}

// ── the cards ────────────────────────────────────────────────────────────────────────────────────────────────────

export interface PlaybookCard {
  badge: 'Top up first' | 'Shift first' | 'No action' | 'Check figures';
  depth: string;
  pastLiquidation: string | null;
  steps: string[];
  gap: string | null;
  strikeNote: string | null;
  after: string | null;
  outcome: { kind: 'held' | 'short' | 'doom'; text: string } | null;
}

/** A card that is only a badge and one sentence. */
const onlyText = (badge: PlaybookCard['badge'], depth: string): PlaybookCard => ({
  badge, depth, pastLiquidation: null, steps: [], gap: null, strikeNote: null, after: null, outcome: null,
});

/** ` (~$X)` for a PRINTED BTC figure at price P — only when the dollars clear the $0.50 dust floor. */
const usdAside = (printedBtc: string, price: number): string => {
  const usd = Number(printedBtc) * price;
  return shownUsd(usd) ? ` (~${fmtUSD(usd)})` : '';
};

/** A lender line as a whole percentage — 0.86 → 86. */
const pct = (fraction: number): number => Math.round(fraction * 100);

/**
 * The plan WAITS between the target and the trigger (A0): the defense fires at the trigger (THIS MONTH's and Daily's
 * crash day, `isCrashDay`, read `>= cbLtvTriggerPct`; so did the Advisor's cbLtvTriggered) and restores the target. A
 * card only when target < LTV < trigger and LTV < the liquidation line; otherwise null, and the playbook runs — at or
 * under the target it reads "nothing to do", at or over the trigger (or past 86%) it acts.
 */
export function waitingCard(input: CrashPlaybookInput, triggerPct: number): PlaybookCard | null {
  const open = ltvOf(input.cbDebt, input.cbCollateralBtc, input.price);
  if (!(open > input.targetCbLtvPct / 100 && open < triggerPct / 100 && open < input.lltv)) return null;
  const t = fmtPolicyPct(input.targetCbLtvPct);
  return onlyText('No action',
    `Coinbase is at ${fmtLtvPct(open, 1)} — between your ${t}% target and your ${fmtPolicyPct(triggerPct)}% trigger, `
    + `where your plan waits. At the trigger the playbook brings it back to ${t}%.`);
}

const GAP_NO_ROOM = 'No step is available — the Strike line has no room.';
const GAP_NOTHING =
  'No step is available — no cold, no Strike collateral Strike will release, and no room on the Strike line.';
const GAP_NO_SHIFT = 'The Strike line has no room to shift debt, so collateral goes in instead.';
const GAP_NO_TOP_UP =
  'Nothing can top up first — no cold, and no Strike collateral Strike will release now — so the debt shifts.';

// ── the shared reading — the card and the THIS MONTH line read it, so they can never disagree ──────────────────────

/** A step as LISTED: its amount already floored to its printed precision (fmtStepBtc / fmtStepUsd). */
interface ListedStep { kind: CrashPlaybookStep['kind']; amount: string }

/** The steps as LISTED — floored to their printed precision; a step that floors to nothing is not listed. The
 *  dollars print whole on the card and to the cent on THIS MONTH (`stepUsd`); both list the same steps. */
function listSteps(result: CrashPlaybookResult, stepUsd: (usd: number) => string | null = fmtStepUsd): ListedStep[] {
  const listed: ListedStep[] = [];
  for (const step of result.steps) {
    const amount = step.kind === 'shiftToStrike' ? stepUsd(step.usd) : fmtStepBtc(step.btc);
    if (amount !== null) listed.push({ kind: step.kind, amount });
  }
  return listed;
}

type GapKind = 'noRoom' | 'nothing' | 'noShift' | 'noTopUp';
/** Read on the LISTED steps: none listed → noRoom (after ≥ lltv) / nothing; shiftFirst without a listed shift →
 *  noShift; topUpFirst without a listed collateral step → noTopUp; else null. */
function gapKind(result: CrashPlaybookResult, listed: readonly ListedStep[], lltv: number): GapKind | null {
  if (listed.length === 0) return result.after.cbLtv >= lltv ? 'noRoom' : 'nothing';
  if (result.order === 'shiftFirst' && !listed.some((s) => s.kind === 'shiftToStrike')) return 'noShift';
  if (result.order === 'topUpFirst' && !listed.some((s) => s.kind !== 'shiftToStrike')) return 'noTopUp';
  return null;
}

/** Doom reads the AFTER-state, never result.doomed (the docblock says why); then short (≥ SAT_BTC), else held. */
function outcomeKind(result: CrashPlaybookResult, lltv: number): 'held' | 'short' | 'doom' {
  if (result.after.cbLtv >= lltv) return 'doom';
  return result.shortfallBtc >= SAT_BTC ? 'short' : 'held';
}

const GAP_TEXT: Record<GapKind, string> = {
  noRoom: GAP_NO_ROOM, nothing: GAP_NOTHING, noShift: GAP_NO_SHIFT, noTopUp: GAP_NO_TOP_UP,
};

/**
 * The crash-day card for a playbook result. Shapes: `'none'` → "nothing to do" (or "Check figures" on junk); otherwise
 * the depth sentence (why this order), the past-liquidation note (opening ≥ 86%), the steps in the playbook's order
 * (floored; a step that floors to nothing is not listed), a gap note read on the LISTED steps, the Strike note (the
 * hold with its dates, else Strike's release rules when a release is named), the after line, and the outcome —
 * doom from the after-state (see the docblock), else short or held.
 */
export function playbookCard(result: CrashPlaybookResult, input: CrashPlaybookInput, hold: StrikeHold): PlaybookCard {
  const t = fmtPolicyPct(input.targetCbLtvPct);
  const L = pct(input.lltv);
  const P = input.price;
  const k = P / input.support;
  const depth = ceilingLiquidationMultiple(input.cbStopAtSupport, input.lltv);
  const open = ltvOf(input.cbDebt, input.cbCollateralBtc, P);
  const a = result.after;

  // 1 · 'none' — at or under the target, or figures the playbook can't read (crashPlaybook returns 'none' on junk).
  if (result.order === 'none') {
    return P > 0 && input.support > 0 && Number.isFinite(open) && open <= input.targetCbLtvPct / 100
      ? onlyText('No action', `Coinbase is at or under your ${t}% target — nothing to do.`)
      : onlyText('Check figures', `The playbook can't read these figures — check your loan details.`);
  }

  // 2 · the depth sentence — why this order.
  const m = fmtMultiplePair(k, depth);
  let depthText: string;
  if (result.order === 'topUpFirst') {
    depthText = `Price is ${m.k}× support — ${m.equal ? 'at' : 'above'} the ${m.depth}× liquidation depth, `
      + `so top up first.`;
  } else if (k >= 1 - SUPPORT_EPS) {
    depthText = `Price is ${k.toFixed(2)}× support — at or above support, so shift debt first.`;
  } else if (k < depth) {
    depthText = `Price is ${m.k}× support — ${m.equal ? 'just below' : 'below'} the ${m.depth}× liquidation depth, `
      + `so shift debt first.`;
  } else {
    // In the band yet shift-first ⇒ doomed at the open.
    depthText = `Price is ${m.k}× support — ${m.equal ? 'at' : 'above'} the ${m.depth}× liquidation depth, `
      + `but the collateral you can move can't clear ${L}%, so shift debt first.`;
  }

  // 3 · already past the line at this price.
  const pastLiquidation = open >= input.lltv
    ? `At this price Coinbase is at ${fmtLtvPct(open, 1)} — past its ${L}% liquidation line. Morpho liquidates `
      + `instantly, so in a real crash you would have to act before the price fell this far.`
    : null;

  // 4 · the steps, in the playbook's order — the shared reading's listed steps.
  const listed = listSteps(result);
  const steps = listed.map((s) => {
    if (s.kind === 'shiftToStrike') return `Draw ${s.amount} on Strike and pay Coinbase down with it.`;
    if (s.kind === 'coldToCoinbase') return `Move ${s.amount} ₿${usdAside(s.amount, P)} from cold storage into Coinbase.`;
    return `Release ${s.amount} ₿${usdAside(s.amount, P)} of Strike collateral into Coinbase.`;
  });
  const listedRelease = listed.some((s) => s.kind === 'strikeToCoinbase');

  // 5 · the gap — read on the LISTED steps.
  const gk = gapKind(result, listed, input.lltv);
  const gap = gk === null ? null : GAP_TEXT[gk];

  // 6 · the Strike note — the hold with its dates; else the release rules, when a release is listed or the gap names
  //     Strike's releases and there is Strike collateral to speak of.
  let strikeNote: string | null = null;
  if (hold.inHold && hold.throughISO !== null && hold.depositISO !== null) {
    strikeNote = `Strike's collateral is on hold through ${fmtTurnDate(new Date(hold.throughISO))} — you logged a `
      + `Strike deposit on ${fmtTurnDate(new Date(hold.depositISO))}, and Strike releases nothing within `
      + `${STRIKE_HOLD_DAYS} days of one.`;
  } else if (listedRelease || ((gk === 'nothing' || gk === 'noTopUp') && input.strikeCollateralBtc > 0)) {
    strikeNote = `Strike releases collateral only at or under ${pct(STRIKE_RETRIEVE_MAX_LTV)}% LTV, only down to under `
      + `${pct(STRIKE_MAX_DRAW_LTV)}%, and only on a line more than ${STRIKE_HOLD_DAYS} days old — the app assumes `
      + `yours is.`;
  }

  // 7 · the after-state — only when a step is listed.
  let after: string | null = null;
  if (steps.length > 0) {
    const cbLiq = a.cbCollateralBtc > 0
      ? `, liquidation at ${fmtUSD(cbMetrics(a.cbDebt, a.cbCollateralBtc, P, input.targetCbLtvPct).liqPrice)}`
      : '';
    const marginCall = a.strikeCollateralBtc > 0
      ? `, margin call at ${fmtUSD(a.strikeBalance / (a.strikeCollateralBtc * input.marginLtv))}`
      : '';
    const strike = shownUsd(a.strikeBalance) ? `Strike ${fmtLtvPct(a.strikeLtv, 1)} LTV${marginCall}` : 'no Strike balance';
    after = `After: Coinbase ${fmtLtvPct(a.cbLtv, 1)} LTV${cbLiq} · ${strike}.`;
  }

  // 8 · the outcome — doom reads the AFTER-state, never result.doomed (the docblock says why).
  const kind = outcomeKind(result, input.lltv);
  let outcome: PlaybookCard['outcome'];
  if (kind === 'doom') {
    outcome = {
      kind,
      text: `Coinbase can't clear ${L}% even with every coin the rules allow — only the last resorts below remain.`,
    };
  } else if (kind === 'short') {
    const sf = fmtColdBtc(result.shortfallBtc);
    outcome = {
      kind,
      text: `Still ${sf} ₿${usdAside(sf, P)} short of your ${t}% target — Coinbase ends at ${fmtLtvPct(a.cbLtv, 1)}, `
        + `under its ${L}% liquidation line.`,
    };
  } else {
    outcome = { kind, text: `Coinbase is back at your ${t}% target.` };
  }

  return {
    badge: result.order === 'topUpFirst' ? 'Top up first' : 'Shift first',
    depth: depthText, pastLiquidation, steps, gap, strikeNote, after, outcome,
  };
}

// ── the Monthly Playbook's THIS MONTH line (crash playbook Run 3) ────────────────────────────────────────────────

export interface MonthPlaybookLine {
  order: string;
  pastLiquidation: string | null;
  gap: string | null;
  steps: string[];
  outcome: { kind: 'held' | 'short' | 'doom'; text: string };
}

/** The line's gap notes — the card's four, compact. */
const LINE_GAP: Record<GapKind, string> = {
  noRoom: 'No step available',
  nothing: 'No step available',
  noShift: 'No room on the Strike line',
  noTopUp: 'Nothing to top up with',
};

/**
 * The crash-day card, compact, for the Monthly Playbook's THIS MONTH box — a third of the row even on a phone, so a
 * LIST (one line per item), never a sentence: the order, the past-liquidation note, the gap, EVERY listed step (a
 * shift-first day can list three — a line-capped shift, then cold, then a Strike release — so never "the first two")
 * and the outcome. It reads the card's own reading, so the box and the console print the same steps, floored the same
 * way, and agree on the gap and the outcome — doom from the after-state. It prints no LTV. `'none'` → null.
 */
export function monthPlaybookLine(result: CrashPlaybookResult, input: CrashPlaybookInput): MonthPlaybookLine | null {
  if (result.order === 'none') return null;
  const t = fmtPolicyPct(input.targetCbLtvPct);
  const L = pct(input.lltv);
  const open = ltvOf(input.cbDebt, input.cbCollateralBtc, input.price);
  const listed = listSteps(result, fmtStepUsdCents);   // to the cent on THIS MONTH (BL19)
  const gk = gapKind(result, listed, input.lltv);
  const kind = outcomeKind(result, input.lltv);
  return {
    order: result.order === 'topUpFirst' ? 'Crash playbook: top up first' : 'Crash playbook: shift debt first',
    pastLiquidation: open >= input.lltv ? `Coinbase is at or past ${L}%` : null,
    gap: gk === null ? null : LINE_GAP[gk],
    steps: listed.map((s) => {
      if (s.kind === 'shiftToStrike') return `Shift ${s.amount} to Strike`;   // the amount carries its $
      if (s.kind === 'coldToCoinbase') return `Move ₿${s.amount} from cold`;
      return `Release ₿${s.amount} from Strike`;
    }),
    outcome: kind === 'doom' ? { kind, text: `Can't clear ${L}% — see Emergency` }
      : kind === 'short' ? { kind, text: `Still ₿${fmtColdBtc(result.shortfallBtc)} short of ${t}%` }
      : { kind, text: `Coinbase back to ${t}%` },
  };
}
