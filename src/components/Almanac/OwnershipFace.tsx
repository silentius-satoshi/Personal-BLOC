import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, Legend,
} from 'recharts';
import { useStore } from '../../store/useStore';
import { runCyclingSim, effectiveStrikeCapPct, CB_LIQUIDATION_PENALTY, type CyclingMode } from '../../simulation/cyclingSim';
import { plBandsAt, plConvergencePath, PL_BAND_LABEL, PL_ON_THE_LINE, type PlBand } from '../../simulation/powerLaw';
import {
  cycleConvergencePath, cycleTurnsInHorizon, upcomingCycleTurns, CYCLE_PHASE_SHIFT_MAX_MONTHS, type PathKind,
} from '../../simulation/cyclePath';
import { accruedCbBalance, barLevel } from '../../simulation/cbMetrics';
import {
  CB_LLTV, CB_FEE_TIER1_PCT, CB_FEE_TIER2_PCT, CB_FEE_TIER_BREAK, CB_PLATFORM_FEE_PCT, cbLiquidationPrice,
} from '../../simulation/runCoinbaseLoan';
import { STRIKE_MAX_DRAW_LTV, strikeAvailableCredit } from '../../simulation/strikeCredit';
import { STRIKE_MARGIN_CALL_LTV } from '../../simulation/emergencyModel';
import { LEVEL_COLOR, CREDIT_WARN_USED, CREDIT_ACT_USED, creditUsedOf } from '../../simulation/safetyView';
import { deriveOwnership } from '../../simulation/ownership';
import {
  applyPathStress, debtSplit, clampMonth, holdingsSplit,
  fmtLtvPct, refinanceFeeFraction, refinanceBreakEvenMonths, rateStopNote, cashFlowAtMonth,
  mergeMilestoneRows, fmtTurnDate, fmtPhaseShift, nextTurnsText,
  cbZoneLevel, strikeLiqLtvOf, strikeZoneLevel, isBelowSupport, fixedMilestoneMonths,
  strikeCapReading, strikeCapNote, strikeCapReadout, STRIKE_CAP_TIP,
  DEFAULT_STRIKE_CAP_PCT, DEFAULT_STRIKE_CAP_ON, STRIKE_CAP_RANGE,
  noBillsNote, OPENING_CASH_FLOW_NOTE, seedLine, minimumPaidNote,
  playbookNote, defendedFromSub, collateralMovedFlag, unheldMonth, openPastLltvNote,
  msYearLabel, MS_TABLE_OWNERSHIP, MS_VIEWS_OWNERSHIP,
} from './cyclingFaceView';
import {
  ownershipGained, chartOwnershipRows, ownershipHero, modeConstraints, unfundedNote, strikeCallVerdict, liquidationVerdict,
  strikeLimitTail, MODE_NOTE, shownDefense, shiftShown, btcAxisDecimals,
} from './ownershipFaceView';
import {
  DEFAULT_SUPPORT_POLICY_SETTINGS, effectivePolicySettings, policyReading, policyAlert, policyPauseReason,
  policyUnpaidNote, neverDrawsNote, policyStopSentence, defenseLineNote, billsRemainderTail, coldShown, shownUsd,
  ZONE_COLOR, ZONE_LABEL, ZONE_LETTER, policyCardState, type SupportPolicySettings,
} from './supportPolicyView';
import { buildSupportPath, supportPolicyFor } from './supportPolicyInputs';
import SupportPolicyCard, { SupportPolicyControls } from './SupportPolicyCard';
import { ColdStorageCard } from './ColdStorageCard';
import { coldCardView } from './coldCardView';
import { usePlanPolicy } from './usePlanPolicy';
import { planGoalOf } from '../../lib/planGoal';
import ControlDock, { type DockPanel } from './ControlDock';
import MilestoneSwitchTable, { type MilestoneRow } from './MilestoneSwitchTable';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { parentDockTabs, monthReadout, stressPct } from './controlDockView';
import { useStressLens } from './useStressLens';
import { futuresAnchor, type FuturesJob } from './futuresRun';
import { useFutures } from './useFutures';
import { futuresCardLine } from './futuresView';
import { SliderInput } from '../ui/SliderInput';
import { InfoTip } from '../ui/InfoTip';
import { useMorphoRateOnDemand, CB_REALIZED_NET_APR } from '../../hooks/useMorphoRate';
import { ALL_IN, ALL_IN_CAPS, fmtUSD, todayLocalISO } from '../../utils/format';
import { planCbCollateralOf, planCbLoanBalanceOf } from './planRun';
import styles from './OwnershipFace.module.css';

/**
 * Almanac Ownership face (S3) — the same engine as the Cycling face, under the ownership wrapper:
 * the hero is YOURS in bitcoin, and every surface reads held · owed · yours rather than LTV first.
 *
 * READ-ONLY by construction: zero store writes. Every control is seeded from the live plan and
 * overridden only in session-local `overlay` state (the CyclingFace pattern).
 *
 * 🔴 THE §2 CROSSING LIVES HERE (as in CyclingFace): this view imports the power law and the 4-yr cycle
 * path (BELIEFS) AND the risk constants (FACTS), builds a plain number[] price path, and hands it to an
 * engine that has heard of neither. Neither wall moves.
 *
 * C2: when the stop-draw cap sits at/below the OPENING CB LTV the draw never runs — "cycling"
 * degenerates into refinancing the legacy Strike balance at the cheaper rate (pure rate arbitrage), so a
 * mode comparison at that cap measures the refinance, not the strategy. The notice surfaces it.
 *
 * C1: in a no-draw mode with expenses > income, the deficit is funded by NOTHING (no coins sold, no
 * debt grown) — the deliberate approximation, surfaced as a constraint notice rather than modeled away.
 *
 * C3: `hold` IS the never-draw baseline, so no baseline comparison renders in that mode.
 */

// ⚠ 70, not 50. It is still FACE-LOCAL and still NOT `cbLtvTriggerPct` (the owner's trigger is the
// PAYDOWN threshold — a different action from stopping the draw). 50 was chosen when the opening CB LTV
// was 50.58%, so the cap bound immediately and the default view stopped drawing at month 1 — with the
// faces now opening ON THE LINE at support, that made the whole default frame inert. At 70 the draw runs
// and the honest cost is visible instead: peak CB LTV ~69% (Cycling) / ~70% (Ownership), about 16 points
// under the 86% liquidation line, for roughly +0.73 ₿ over the horizon. Verified NOT to liquidate on any
// band, out to 240 months. ⚠ The cap bounds the DRAW, not the refinance sweep, so peak LTV can end a
// month just past it (70.1% observed) — see the unbounded-refinance note in the review.
const DEFAULT_CAP_PCT = 70;
// Mirrors the Cycling face: the sweep is ON by default at the 30% buffer (= 60% CB LTV), the setting that
// matches a 30% overshoot of the FITTED cycle-bottom floor. Both faces run the same engine, so a different
// default here would make the two disagree about the same position.
const DEFAULT_COLD_BUFFER_PCT = 30;
const DEFAULT_COLD_ON = true;
// ⚠ Opens ON THE LINE. `REVERT_PRESET_MONTHS` is what the chip restores and MUST differ from the
// default, or the toggle silently does nothing.
const DEFAULT_CONVERGE_MONTHS = PL_ON_THE_LINE;
const REVERT_PRESET_MONTHS = 60;
const DEFAULT_HORIZON_MONTHS = 24;
const DEFAULT_CYCLE_MONTHS = 1;      // monthly refinance — the review's "monthly cadence"
const DEFAULT_PATH: PlBand = 'floor';   // Support
const DEFAULT_PHASE_SHIFT = 0;           // the 4-yr cycle on schedule

// ⚠ No `color` field: this face's buttons render only the label (segBtnOn styles the active one), and a
// styling value nobody reads invites a future edit to "use" it at a contrast that was never checked.
// The 4-yr cycle label is "Ride …", not "To …": an oscillating path is not headed to one line.
const PATH_META: { key: PathKind; label: string }[] = [
  { key: 'floor',    label: `To ${PL_BAND_LABEL.floor.toLowerCase()}` },
  { key: 'fair',     label: `To ${PL_BAND_LABEL.fair.toLowerCase()}` },
  { key: 'ceiling',  label: `To ${PL_BAND_LABEL.ceiling.toLowerCase()}` },
  { key: 'fourYear', label: 'Ride the 4-yr cycle' },
];

/** The four price paths as buttons — ONE picker for the strategy card's Price path and the control dock's Path panel
 *  (sticky controls, Run 2), so the two can never offer different paths. The card's buttons keep their exact classes. */
function PathPicker({ pathKind, onPick }: { pathKind: PathKind; onPick: (k: PathKind) => void }) {
  return (
    <div className={styles.segRow}>
      {PATH_META.map((p) => (
        <button key={p.key} type="button"
          className={`${styles.segBtn} ${pathKind === p.key ? styles.segBtnOn : ''}`}
          aria-pressed={pathKind === p.key}
          onClick={() => onPick(p.key)}>
          {p.label}
        </button>
      ))}
    </div>
  );
}

interface Overlay {
  pathKind?: PathKind;
  /** 4-yr cycle only: months the schedule runs late (+) or early (−). A robustness check, not a fit. */
  phaseShiftMonths?: number;
  convergeMonths?: number;
  months?: number;
  income?: number;
  expenses?: number;
  cycleMonths?: number;
  cbLtvCapPct?: number;
  /** Strike LTV cap, as a percentage — 0 = off. Session-local like every other control. */
  strikeLtvCapPct?: number;
  coldStoreBufferPct?: number;
  strikeAprPct?: number;
  cbAprPct?: number;
  mode?: CyclingMode;
  /** The support policy's settings, patched over the owner's saved plan (usePlanPolicy) ("Reset to live" clears it). */
  supportPolicy?: Partial<SupportPolicySettings>;
}

const fmtK = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${n < 0 ? '−' : ''}$${(a / 1_000_000).toFixed(1)}M`;
  if (a >= 1_000) return `${n < 0 ? '−' : ''}$${Math.round(a / 1_000)}k`;
  return `${n < 0 ? '−' : ''}$${Math.round(a)}`;
};
const fmtSigned = (n: number): string => `${n >= 0 ? '+' : '−'}${fmtUSD(Math.abs(n))}`;
const fmtBtc = (n: number): string => `${n.toFixed(4)} ₿`;
const sBtc = (n: number): string => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(3)} ₿`;
/** Liquidation PRICES have no meaningful ∞ rendering through fmtK (it prints "$InfinityM"). */
const fmtLiqK = (n: number): string => (Number.isFinite(n) ? fmtK(n) : '∞');
const fmtHorizon = (v: number): string => {
  const y = Math.floor(v / 12), m = v % 12;
  if (y === 0) return `${m} mo`;
  if (m === 0) return `${y} yr`;
  return `${y}y ${m}m`;
};

interface TipItem { name?: string; dataKey?: string | number; value?: number; color?: string }
function ChartTip({ active, payload, label, kind }: {
  active?: boolean; payload?: TipItem[]; label?: string | number; kind?: 'pct' | 'btc' | 'money';
}) {
  if (!active || !payload?.length) return null;
  const fmt = (v: number): string => {
    if (kind === 'btc') return `${v.toFixed(3)} ₿`;
    if (kind === 'money') return fmtUSD(v);
    return `${v.toFixed(1)}%`;
  };
  return (
    <div className={styles.tooltip}>
      <div className={styles.tooltipHead}>{label}</div>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className={styles.tooltipRow}>
          <span style={{ color: p.color }}>{p.name}</span>
          <strong>{p.value == null ? '—' : fmt(p.value)}</strong>
        </div>
      ))}
    </div>
  );
}

/**
 * Bar pins at 100%; the figure is free to read past it (from the v5 prototype). The fill is the gauge
 * colour; an over-100% figure turns the number + fill red while the bar stays full.
 */
function SafetyLine({ label, value, warn, act, right, flag }: {
  label: string; value: number; warn: number; act: number; right?: string; flag?: string | null;
}) {
  const lv = barLevel(value, warn, act);
  const over = value > 1;
  const color = over ? 'var(--red)' : LEVEL_COLOR[lv];
  return (
    <div className={styles.safetyLine}>
      <div className={styles.slHead}>
        <span className={styles.slLabel}>{label}</span>
        <span className={styles.slValue} style={{ color }}>
          {fmtLtvPct(value)}
          {right && <span className={styles.slRight}>{right}</span>}
        </span>
      </div>
      <div className={styles.slTrack}>
        <div className={styles.slFill} style={{ width: `${Math.max(1.5, Math.min(100, (value / act) * 100))}%`, background: color }} />
      </div>
      {flag && <div className={styles.slFlag}>{flag}</div>}
    </div>
  );
}

export default function OwnershipFace() {
  const s = useStore(useShallow((st) => ({
    btcPrice: st.btcPrice,
    btcPriceMode: st.btcPriceMode,   // 'live' polls; 'manual' is the owner typing — see useStressLens
    income: st.income,
    expenses: st.expenses,
    blocApr: st.blocApr,
    cbAprPct: st.cbAprPct,
    creditLine: st.creditLine,
    cbLtvTriggerPct: st.cbLtvTriggerPct,
    strikeLiquidationLtvPct: st.strikeLiquidationLtvPct,
    strikeCollateralBtc: st.getCurrentBtcHeld(),   // reading-anchored, Strike-only (v20)
    strikeBalance: st.advisorActualBlocBalance,
    // Derive INSIDE the selector (C6 precedent) so the value stays a primitive — neither dep array changes.
    cbCollateralBtc: planCbCollateralOf(st),   // D-R2-4 — the owner's only with the Coinbase loan switched on
    // The owner's REAL cold reserve — it seeds the engine's cold pool (real-cold spec v1). A primitive, like the legs.
    openingColdBtc: st.getCurrentColdBtc(),
    cbLoanBalance: planCbLoanBalanceOf(st),   // D-R2-4 — 0 with the Coinbase loan switched off
    strikeMinFromIncome: st.blocMinPaymentSource === 'income',   // D-R2-7 — the owner's minimum, as every run reads it
    goalNetBtc: planGoalOf(st.planGoalNetBtc),   // BL14 — the owner's saved goal: every plan reader runs it (one plan)
    cbLoanBalanceAsOf: st.cbLoanBalanceAsOf,
  })));

  const [overlay, setOverlay] = useState<Overlay>({});
  const set = <K extends keyof Overlay>(k: K, v: Overlay[K]) => setOverlay((o) => ({ ...o, [k]: v }));
  const dirty = Object.keys(overlay).length > 0;

  const pathKind: PathKind = overlay.pathKind ?? DEFAULT_PATH;
  const phaseShiftMonths = overlay.phaseShiftMonths ?? DEFAULT_PHASE_SHIFT;
  const convergeMonths = overlay.convergeMonths ?? DEFAULT_CONVERGE_MONTHS;
  const months = overlay.months ?? DEFAULT_HORIZON_MONTHS;
  const income = overlay.income ?? s.income;
  const expenses = overlay.expenses ?? s.expenses;
  const cycleMonths = overlay.cycleMonths ?? DEFAULT_CYCLE_MONTHS;
  const capPct = overlay.cbLtvCapPct ?? DEFAULT_CAP_PCT;
  // The Strike-side twin of the CB stop (0 = off); `strikeCapEff` is the clamped cap the engine runs.
  const strikeCapPct = overlay.strikeLtvCapPct ?? (DEFAULT_STRIKE_CAP_ON ? DEFAULT_STRIKE_CAP_PCT : 0);
  const strikeCapEff = effectiveStrikeCapPct(strikeCapPct, STRIKE_MARGIN_CALL_LTV);
  const coldBufferPct = overlay.coldStoreBufferPct ?? (DEFAULT_COLD_ON ? DEFAULT_COLD_BUFFER_PCT : 0);
  const strikeAprPct = overlay.strikeAprPct ?? s.blocApr;
  const cbAprPct = overlay.cbAprPct ?? s.cbAprPct;
  const mode: CyclingMode = overlay.mode ?? 'cycle';

  // ⚠ UTC-midnight of the LOCAL calendar day — the repo's date-only convention (see CyclingFace:123).
  const startDate = useMemo(() => new Date(todayLocalISO()), []);
  const cbDebt = useMemo(
    () => accruedCbBalance(s.cbLoanBalance, s.cbAprPct, s.cbLoanBalanceAsOf),
    [s.cbLoanBalance, s.cbAprPct, s.cbLoanBalanceAsOf],
  );

  // ── The support policy — every object memoised on STABLE identities. One built during render would get a new
  // identity every render: `engineInputs` would rebuild, both engine calls re-run, and the lens reset below would fire
  // on every render, killing an engaged stress (the bug class useStressLens exists for). Only a policy edit moves them.
  const plan = usePlanPolicy();   // the owner's saved plan (the plan of record, D1) — the face's what-if starts from it
  const policyRaw = useMemo(
    () => ({ ...DEFAULT_SUPPORT_POLICY_SETTINGS, ...plan, ...overlay.supportPolicy }),
    [plan, overlay.supportPolicy],
  );
  const policySettings = useMemo(
    () => effectivePolicySettings(policyRaw, { cbLtvCapPct: capPct, strikeCapEffPct: strikeCapEff }),
    [policyRaw, capPct, strikeCapEff],
  );
  // 🔴 Built ONLY through buildSupportPath (the faces' one §2 crossing for the policy) and NEVER stressed or
  // phase-shifted: the stress run spreads the same `engineInputs`, so the lens moves the price, never the line.
  const supportPath = useMemo(() => buildSupportPath(startDate, months), [startDate, months]);
  const supportPolicy = useMemo(
    () => supportPolicyFor(policySettings, supportPath, expenses, s.strikeLiquidationLtvPct, mode),
    [policySettings, supportPath, expenses, s.strikeLiquidationLtvPct, mode],
  );
  const setPolicy = (patch: Partial<SupportPolicySettings>) =>
    setOverlay((o) => ({ ...o, supportPolicy: { ...o.supportPolicy, ...patch } }));
  const resetPolicy = () => setOverlay(({ supportPolicy: _dropped, ...rest }) => rest);

  // ⚠ DECLARED ABOVE `pricePath` ON PURPOSE. The live feed rewrites `s.btcPrice` on a 0.1% move or a minute,
  // as often as about every 10 s (lib/liveFeed.ts);
  // feeding that straight into the path rebuilt it under an engaged lens and tripped the reset effect
  // below, so a stress scenario could not outlive one quote. `anchorPrice` holds still while stressed.
  const { lens, setLens, anchorPrice, priceHeld, livePrice, drift } = useStressLens(s.btcPrice, s.btcPriceMode);

  // The 4-yr cycle oscillates support ↔ fair on cycleModel's schedule; the bands ride one line. Both take the
  // same held anchor, so the anchor split carries over unchanged. The else branch narrows to PlBand.
  const pricePath = useMemo(
    () => (pathKind === 'fourYear'
      ? cycleConvergencePath(anchorPrice, startDate, months, convergeMonths, phaseShiftMonths)
      : plConvergencePath(anchorPrice, pathKind, startDate, months, convergeMonths)),
    [anchorPrice, pathKind, startDate, months, convergeMonths, phaseShiftMonths],
  );

  // 🔴 ON-DEMAND ONLY — never polls (see CyclingFace). Session overlay, never the store.
  const morpho = useMorphoRateOnDemand();
  const liveApy = morpho.rate.borrowApy;

  // Opt-in "on the line": month 1 lands ON the band, so the path opens with a visible step.
  const onTheLine = convergeMonths === PL_ON_THE_LINE;
  const lineStep = pricePath.length > 1 && pricePath[0] > 0 ? pricePath[1] / pricePath[0] - 1 : 0;
  const stepPct = `${lineStep >= 0 ? '+' : '−'}${Math.abs(lineStep * 100).toFixed(1)}%`;

  // Engine inputs shared by the base run and the stress run. `defendCbLtv` is AUTOMATIC and ON: the face
  // models the strategy WITH its cap-defense policy (the same Strike→CB paydown the Advisor's ltvTriggered
  // mode runs), not an undefended hypothetical.
  const engineInputs = useMemo(() => ({
    startYear: startDate.getUTCFullYear(),
    strikeCollateralBtc: s.strikeCollateralBtc,
    strikeBalance: s.strikeBalance,
    strikeCreditLine: s.creditLine,
    strikeMaxDrawLtv: STRIKE_MAX_DRAW_LTV,
    strikeMarginLtv: STRIKE_MARGIN_CALL_LTV,
    cbCollateralBtc: s.cbCollateralBtc,
    cbDebt,
    openingColdBtc: s.openingColdBtc,
    income, expenses, strikeAprPct, cbAprPct, cycleMonths,
    cbLtvCapPct: capPct,
    strikeLtvCapPct: strikeCapPct,
    coldStoreBufferPct: coldBufferPct,
    defendCbLtv: true,
    mode,
    supportPolicy,
    strikeMinFromIncome: s.strikeMinFromIncome,
    goalNetBtc: s.goalNetBtc,
  }), [
    startDate, s.strikeCollateralBtc, s.strikeBalance, s.creditLine, s.cbCollateralBtc, s.openingColdBtc,
    cbDebt, income, expenses, strikeAprPct, cbAprPct, cycleMonths, capPct, strikeCapPct, coldBufferPct, mode,
    supportPolicy, s.strikeMinFromIncome, s.goalNetBtc,
  ]);

  const baseSim = useMemo(() => runCyclingSim({ ...engineInputs, pricePath }), [engineInputs, pricePath]);

  // The futures (spec pbloc-spec-policy-v2-lenses-v1): this face's own engine inputs run over the price futures, in a
  // worker — the Support policy card's last line. The futures stand in for the price path, so neither the path nor
  // the stress lens enters; the anchor sits on its 1% grid, so a live quote moves them only at a grid line.
  const futuresJob = useMemo((): FuturesJob => ({
    inputs: engineInputs, anchorPrice: futuresAnchor(anchorPrice), startISO: startDate.toISOString().slice(0, 10), months,
  }), [engineInputs, anchorPrice, startDate, months]);
  const futures = useFutures(futuresJob);
  const baseRowCount = baseSim.rows.length;

  const [selectedMonth, setSelectedMonth] = useState(baseRowCount - 1);
  const [view, setView] = useState<'ownership' | 'ltv' | 'price'>('ownership');

  // ⚠ CLAMP AT RENDER TIME (the crash fix) — `rows[selectedMonth]` must never appear.
  const monthIdx = clampMonth(selectedMonth, baseRowCount);

  // The stress rollout: months from the selected month onward carry the lens factor (the band path keeps
  // its SHAPE), and the WHOLE face switches to that run — projection, charts, milestones, venue split.
  const stressPath = useMemo(() => applyPathStress(pricePath, monthIdx, lens), [pricePath, monthIdx, lens]);
  const sim = useMemo(
    () => (lens === 1 ? baseSim : runCyclingSim({ ...engineInputs, pricePath: stressPath })),
    [lens, baseSim, engineInputs, stressPath],
  );

  const { rows, last } = sim;
  const liqMonth = sim.liqMonth;
  // Sweep 3 (A1-10) — the shifts a face shows (`shownDefense`): a float overage under SHIFT_DUST_USD is no defense.
  const defense = shownDefense(rows);
  const defenseActive = defense.count > 0;
  // What the Strike cap did. The verdict's call branch carries a call (plus the yield sentence); the note
  // under the verdict carries everything else — including a call the liquidation verdict pushed aside. A call is
  // flagged (policy off) or MODELLED (the support policy's cure or sale) — both enter the call branch (C2).
  const capReading = strikeCapReading(sim, strikeCapEff);
  const isCall = capReading.state === 'called' || capReading.state === 'sold' || capReading.state === 'cured';
  const capNoteShown = capReading.state === 'defended' || capReading.state === 'short'
    || capReading.state === 'yielded' || (isCall && liqMonth !== null);

  const selRow = rows[monthIdx] ?? last;
  const atEnd = monthIdx === rows.length - 1;
  const gained = ownershipGained(selRow, rows[0]);
  const off = Math.abs(lens - 1) > 0.005;

  // The support policy's reading of the DISPLAYED run. Every relabel below is gated on the engine having APPLIED it
  // (non-cycle modes, or a policy the engine ignored, read exactly as before).
  const applied = sim.policyApplied;
  const reading = policyReading(sim, monthIdx, expenses);
  const alert = policyAlert(reading, policySettings);
  // BL33 — the cold-storage card, the four faces' ONE view, in this face's month labels. This face has no sweep controls:
  // with the policy off, its run sweeps at the default buffer (DEFAULT_COLD_BUFFER_PCT).
  const coldView = coldCardView(sim, policySettings, coldBufferPct, {
    end: `month ${sim.last.m}`,
    firstCold: sim.firstColdMonth === null ? null : `at month ${sim.firstColdMonth}`,
  });
  // Policy v2, Run B (B5) — with the policy off, the month the month-end reading hides a seizure on the way down.
  const openPastNote = openPastLltvNote(sim);
  // A month the policy did not borrow in, and why (null in a drawing month, month 0, or with no bills).
  const pauseReason = applied ? policyPauseReason(selRow, policySettings, expenses) : null;
  // D-R2-7 — when income paid Strike's minimum, the month's sentence says so (the buy is net of it).
  const minNote = minimumPaidNote(selRow);
  // The first month the defense could not hold the line — unheldMonth (cyclingFaceView), the one definition: policy
  // off, the top-up's exhaustion once a top-up fired, else the shift's; policy on, the crash playbook's own measure.
  const unhedgedMonth = unheldMonth(sim, applied);
  // The crash playbook's run in one sentence (policy on only — the policy-off note below is unchanged).
  const playbook = playbookNote(sim, capPct);

  // Break-even on the refinance: the fee is paid once per dollar moved, the rate saving accrues forever.
  // ⚠ Use the run's REALIZED blended fee, not tier 1: the fee is marginal (2% below the $250k break, 1%
  // above), so assuming 2% overstates the fee and understates the break-even once the balance crosses it.
  const feeFraction = refinanceFeeFraction(sim.totalCbFees, sim.totalRefinancedUsd);
  const feeBreakEvenMonths = refinanceBreakEvenMonths(feeFraction, strikeAprPct, cbAprPct);

  // The SUPPORT line at the selected month — the deepest fitted drawdown. The stress may go below it;
  // that is flagged, never blocked. One source: the SAME path the engine's policy reads (bit-equal to plBandAt
  // 'floor'), never stressed.
  const supportAtMonth = supportPath[monthIdx];
  // ⚠ A float-equality guard, not a gate — see isBelowSupport (cyclingFaceView), the one definition.
  const belowSupport = isBelowSupport(selRow.price, supportAtMonth);

  useEffect(() => { setSelectedMonth((m) => Math.min(m, baseRowCount - 1)); }, [baseRowCount]);

  // ⚠ C7 — mirrors the engine-inputs memo, INCLUDING `mode`: a stale stress scenario would test the wrong
  // strategy. If an input is added to runCyclingSim, add it here too. (Changing the month/input clears the
  // stress so the face returns to "as modeled".) `pathKind`/`phaseShiftMonths` flow through `pricePath`.
  // ⚠ The comment alone let `coldBufferPct` drift out; __tests__/resetMirror.test.ts now enforces it.
  useEffect(() => { setLens(1); }, [
    monthIdx,
    pricePath, cbDebt,
    s.strikeCollateralBtc, s.strikeBalance, s.creditLine, s.cbCollateralBtc, s.openingColdBtc,
    income, expenses, strikeAprPct, cbAprPct, cycleMonths, capPct, strikeCapPct, coldBufferPct, mode,
    supportPolicy, s.strikeMinFromIncome, s.goalNetBtc,
  ]);

  // ── the ownership wrapper — ownershipHero (ownershipFaceView), the one definition ──
  const hero = ownershipHero(selRow, rows[0]);
  const owedBtc = hero.owedBtc;
  const yoursBtc = hero.yoursDisplayBtc;   // hero clamp — display only
  const netToday = hero.netToday;
  const delta = hero.deltaVsToday;
  const yoursShare = hero.yoursShare;

  // The share bar reads the CLAMPED shares directly (they sum to 1 when hasData — B3), never 1 − yours.
  const lendersShare = hero.lendersShare;

  // Every opening figure includes the cold reserve — the engine's month 0 holds it (real-cold spec v1). The Held tile
  // already reads rows[0]; the seed row and "Opening position" read this.
  const openingBtc = s.strikeCollateralBtc + s.cbCollateralBtc + s.openingColdBtc;
  const openingDebt = cbDebt + s.strikeBalance;

  const bands = plBandsAt(startDate);
  const strikeLiqLtv = strikeLiqLtvOf(s.strikeLiquidationLtvPct);
  // ⚠ Positive debt with no collateral has NO finite liquidation price — it is liquidatable at any price.
  // Rendering 0 here would read as "never liquidates", the inverse of the truth. 0 is reserved for the
  // genuinely debt-free leg.
  const strikeLiq = selRow.strikeCollateralBtc > 0 && strikeLiqLtv > 0
    ? selRow.strikeBalance / (selRow.strikeCollateralBtc * strikeLiqLtv)
    : selRow.strikeBalance > 0 ? Number.POSITIVE_INFINITY : 0;
  // The liquidation price is the ONE expression (cbLiquidationPrice — the engine's and cbMetrics'); only the unbacked
  // shell around it is this tile's.
  const cbLiq = selRow.cbCollateralBtc > 0
    ? cbLiquidationPrice(selRow.cbDebt, selRow.cbCollateralBtc)
    : selRow.cbDebt > 0 ? Number.POSITIVE_INFINITY : 0;
  const nearestLiq = Math.max(strikeLiq, cbLiq);
  const liqDist = nearestLiq > 0 && Number.isFinite(nearestLiq) && selRow.price > 0
    ? 1 - nearestLiq / selRow.price : Number.NaN;
  const unbackedLeg =
    !Number.isFinite(strikeLiq) && selRow.strikeBalance > 0 ? 'the Strike pledge is zero but its balance is not'
    : !Number.isFinite(cbLiq) && selRow.cbDebt > 0 ? 'the Coinbase collateral is zero but its debt is not'
    : null;

  // ⚠ creditUsed matches deriveSafetyView (A10): one rule, creditUsedOf — BL73, of what Strike lets you borrow at the
  // row's own price (the row's LTV; a plan figure, never the live price), as the "open" beside it is.
  const creditUsed = creditUsedOf(s.creditLine > 0 ? selRow.strikeBalance / s.creditLine : 0, selRow.strikeLtv);
  const cap = strikeAvailableCredit(s.creditLine, selRow.strikeCollateralBtc, selRow.price, selRow.strikeBalance);
  const overLine = selRow.strikeBalance > s.creditLine;

  // C2 (the cap never lets the draw run — judged on the engine's firstDrawMonth, never the opening LTV) and
  // C1 (a no-draw mode with a deficit) — modeConstraints (ownershipFaceView), the one definition.
  // cycleUnfunded reads the SAME `sim` as firstDrawMonth — the displayed run, so the stress lens moves it.
  const { degenerateCap, deficitMode, cycleUnfunded } = modeConstraints(
    mode, sim.firstDrawMonth, income, expenses, sim.totalUnfundedUsd);
  // Under the policy the unpaid line names the real cause (v1.2 #8); off, the baseline's own gap is required.
  const unpaidNote = applied ? policyUnpaidNote(reading)
    : cycleUnfunded ? unfundedNote(sim.firstUnfundedMonth, sim.totalUnfundedUsd, sim.baselineUnfundedUsd) : null;

  const cbZone = (ltv: number): string => LEVEL_COLOR[cbZoneLevel(ltv, s.cbLtvTriggerPct)];

  // The effective Coinbase stop feeds the dashed policy-limit series only while the policy applies (a primitive dep).
  const limitStopPct = applied ? policySettings.cbStopEffPct : undefined;
  const chartRows = useMemo(() => chartOwnershipRows(rows, limitStopPct), [rows, limitStopPct]);
  const btcDecimals = btcAxisDecimals(chartRows);   // Sweep 3 (A4-9) — a small stack's axis never repeats a label
  const milestones = fixedMilestoneMonths(months);
  // 4-yr cycle only: turns inside the horizon become peak/trough rows. View-only, derived from the shifted
  // schedule — the SAME source the path note reads (unclipped), so the two can never disagree.
  const horizonTurns = useMemo(
    () => (pathKind === 'fourYear' ? cycleTurnsInHorizon(startDate, months, phaseShiftMonths) : []),
    [pathKind, startDate, months, phaseShiftMonths],
  );
  const milestoneRows = mergeMilestoneRows(milestones, horizonTurns);
  const nextTurns = pathKind === 'fourYear' ? upcomingCycleTurns(startDate, 2, phaseShiftMonths) : [];
  // The Milestones where the table doesn't fit — a phone and the side column (R1): its own figures, a few columns at a
  // time (the switch table, spec pbloc-spec-milestones-phone-v1).
  const msTable = useMediaQuery(MS_TABLE_OWNERSHIP);
  const msRows: MilestoneRow[] = milestoneRows.flatMap(({ month: m, turn }) => {
    const r = rows[m];
    if (!r) return [];
    const g = ownershipGained(r, rows[0]);
    const y = deriveOwnership(r.btcHeld, r.debt, r.price).yoursBtc;
    return [{
      month: m,
      year: msYearLabel(m),
      flags: [
        ...(shiftShown(r) ? [{ text: '⇄', title: 'debt shifted to Strike' }] : []),
        ...(collateralMovedFlag(r, applied) ? [{ text: '⇡', title: 'collateral moved into Coinbase' }] : []),
        ...(r.postLiquidation ? [{ text: '⚑' }] : []),
      ],
      turn: turn ? `${turn.kind === 'high' ? 'peak' : 'trough'} · ${fmtTurnDate(turn.date)}` : null,
      selected: m === monthIdx,
      post: r.postLiquidation,
      onPick: () => setSelectedMonth(m),
      // Every figure of the table's row but the year, under its header and in its column order — a view picks by header.
      cells: [
        ...(applied
          ? [r.policyZone
            ? { label: 'Zone', value: ZONE_LETTER[r.policyZone], color: ZONE_COLOR[r.policyZone], name: ZONE_LABEL[r.policyZone] }
            : { label: 'Zone', value: '—' }]
          : []),
        { label: 'Price', value: fmtK(r.price) },
        { label: 'Held', value: r.btcHeld.toFixed(3) },
        { label: 'Owed', value: (r.debt / r.price).toFixed(3) },
        { label: 'Yours', value: y.toFixed(3), color: 'var(--btc)' },
        { label: 'CB LTV', value: fmtLtvPct(r.cbLtv), color: cbZone(r.cbLtv) },
        { label: 'Net gain', value: sBtc(g.yours), color: g.yours >= 0 ? 'var(--green)' : 'var(--red)', sub: `${sBtc(g.gross)} gross` },
      ],
    }];
  });

  const statTiles: Array<readonly [string, string, string, string]> = [
    ['Held', fmtBtc(selRow.btcHeld), `from ${fmtBtc(rows[0].btcHeld)}`, 'var(--green)'],
    ['Owed', fmtBtc(owedBtc), `${fmtK(selRow.debt)} of debt`, 'var(--text-muted)'],
    ['Coinbase LTV', fmtLtvPct(selRow.cbLtv),
      // In a defended month the headline sits at the cap — show the shock that was absorbed right there (under the
      // policy, a month the playbook moved collateral in counts too: it can hold the line with no shift).
      defendedFromSub(selRow, applied) ?? `liq ${fmtLiqK(cbLiq)} · 86% instant`,
      cbZone(selRow.cbLtv)],
    // BL53 — at the liquidation LTV Strike sells at once; the 72-hour cure is the 70% margin call's (the disclaimer).
    ['Strike LTV', fmtLtvPct(selRow.strikeLtv), `liq ${fmtLiqK(strikeLiq)} · ${Math.round(strikeLiqLtv * 100)}% instant`,
      LEVEL_COLOR[strikeZoneLevel(selRow.strikeLtv, strikeLiqLtv)]],
    ['Net ownership', sBtc(gained.yours), `gross ${sBtc(gained.gross)}`,
      gained.yours >= 0 ? 'var(--green)' : 'var(--red)'],
    ['Net equity', fmtK(selRow.equity),
      atEnd ? `strike interest ${fmtK(sim.totalStrikeInterest)}` : `at month ${monthIdx}`,
      atEnd ? (selRow.equity >= 0 ? 'var(--green)' : 'var(--red)') : 'var(--text-primary)'],
  ];
  if (defenseActive) {
    statTiles.push([
      'Debt shifted', fmtK(defense.totalUsd),
      `${defense.count} mo · CB → Strike${unhedgedMonth !== null ? ` · unheld from mo ${unhedgedMonth}` : ''}`,
      'var(--btc)',
    ]);
  }

  const verdict = (() => {
    const liquidation = liquidationVerdict(sim);
    if (liquidation !== null) return liquidation;
    // ⚠ Entered on the READING (C2), never on strikeMarginMonth alone: under the support policy a cure or a clean
    // sale leaves that flag null, and the verdict fell through to the stop sentence without naming the call.
    const call = strikeCallVerdict(capReading);
    if (call !== null) return call;
    if (sim.creditExhaustedMonth !== null) {
      return {
        color: 'var(--amber)' as const,
        text: `Strike's line first falls short of the full bill in month ${sim.creditExhaustedMonth}. In those months your paycheck covers what it can, so fewer sats get bought — self-limiting, not a hard stop.`,
      };
    }
    if (sim.stopMonth !== null) {
      return {
        color: 'var(--amber)' as const,
        // Under the policy the zone or the limits at support stopped the draw — never "the 70% Coinbase stop".
        text: applied ? policyStopSentence(sim, policySettings)
          : sim.drawingResumedMonth === null
            ? `Drawing stops in month ${sim.stopMonth} at the ${capPct}% Coinbase stop. Bills come from income after that.`
            : `The draw pauses at month ${sim.stopMonth} (above the ${capPct}% stop) and runs again from month ${sim.drawingResumedMonth}, as the rising path pulls LTV back under it.`,
      };
    }
    const d = last.btcHeld - last.debt / last.price - netToday;
    return {
      color: d >= 0 ? ('var(--green)' as const) : ('var(--amber)' as const),
      text: `Survives ${months} months. Net ownership ends ${sBtc(d)} against today — ${d >= 0 ? 'the debt grew slower than the stack' : 'the debt outran the stack'}.`,
    };
  })();

  // ⚠ An oscillating path tracks no line, and PL_BAND_LABEL is a Record<PlBand> that 'fourYear' is not — so
  // the 4-yr cycle gets its own sentence rather than an indexed band label.
  const pathNote = pathKind === 'fourYear'
    ? (onTheLine
        ? `Rides the 4-yr cycle from next month — tops on the fair line, troughs on the support line. `
          + `Month 1 steps ${stepPct} to ${fmtUSD(pricePath[1] ?? 0)}. `
        : `Converges from ${priceHeld ? 'the held' : "today's"} ${fmtUSD(anchorPrice)} toward the 4-yr cycle over ${convergeMonths} months — tops on the fair line, troughs on the support line. `)
      + (nextTurns.length > 0 ? `${nextTurnsText(nextTurns)}. ` : '')
      + `Today: ${PL_BAND_LABEL.floor.toLowerCase()} ${fmtK(bands.floor)} · ${PL_BAND_LABEL.fair.toLowerCase()} ${fmtK(bands.fair)}.`
    : (onTheLine
        ? `Sits on the ${PL_BAND_LABEL[pathKind].toLowerCase()} line from next month — month 1 steps ${stepPct} `
          + `to ${fmtUSD(pricePath[1] ?? 0)} and tracks the line from there. `
        : `Converges from ${priceHeld ? 'the held' : "today's"} ${fmtUSD(anchorPrice)} toward the ${PL_BAND_LABEL[pathKind].toLowerCase()} line over ${convergeMonths} months. `)
      + `Today: ${PL_BAND_LABEL.floor.toLowerCase()} ${fmtK(bands.floor)} · ${PL_BAND_LABEL.fair.toLowerCase()} ${fmtK(bands.fair)} · ${PL_BAND_LABEL.ceiling.toLowerCase()} ${fmtK(bands.ceiling)}.`;

  // ── The control dock (sticky controls, Run 2 — spec pbloc-spec-sticky-controls-v1). The month and the stress live ONLY
  // here; Path and Policy are remote controls for the cards below — the same overlay, so the two always agree. The
  // readouts are the dock's shared words (Δ10) and its sliders the faces' 44px range (Δ11: .dockScrub composes
  // Cycling's .scrub — this face's own .scrub is a 28px native range).
  const stress = stressPct(lens);
  const dockContent: Record<string, ReactNode> = {
    month: (
      <>
        <div className={styles.scrubHead}>
          <span className={styles.cardLabel}>Inspect month</span>
          <span className={styles.scrubValue}>
            {monthReadout(monthIdx)}
            {selRow.postLiquidation && <span className={styles.msFlag}> post-liq</span>}
          </span>
        </div>
        <input
          type="range" className={styles.dockScrub}
          min={0} max={Math.max(0, rows.length - 1)} step={1} value={monthIdx}
          onChange={(e) => setSelectedMonth(Number(e.target.value))}
          aria-label="Inspect month"
        />
      </>
    ),
    stress: (
      <>
        <div className={styles.scrubHead}>
          <span className={styles.cardLabel}>Price stress</span>
          <span className={styles.scrubValue}>
            {fmtUSD(selRow.price)}{' · '}
            {stress === null ? 'as modeled' : (
              <span style={{ color: lens > 1 ? 'var(--green)' : 'var(--red)' }}>{stress}</span>
            )}
          </span>
        </div>
        <input
          type="range" className={styles.dockScrub}
          min={0.2} max={2.2} step={0.01} value={lens}
          onChange={(e) => setLens(Number(e.target.value))}
          aria-label="Price stress multiplier"
        />
      </>
    ),
    path: (
      <>
        <span className={styles.cardLabel}>Price path</span>
        <PathPicker pathKind={pathKind} onPick={(k) => set('pathKind', k)} />
        {/* The card's 4-yr timing slider, while the 4-yr path is on (D7) — the same range; its note stays in the card. */}
        {pathKind === 'fourYear' && (
          <div className={styles.shiftBlock}>
            <div className={styles.scrubHead}>
              <span className={styles.cardLabel}>4-yr cycle timing</span>
              <span className={styles.scrubValue}>{fmtPhaseShift(phaseShiftMonths)}</span>
            </div>
            <input
              type="range" className={styles.dockScrub}
              min={-CYCLE_PHASE_SHIFT_MAX_MONTHS} max={CYCLE_PHASE_SHIFT_MAX_MONTHS} step={1}
              value={phaseShiftMonths}
              onChange={(e) => set('phaseShiftMonths', Number(e.target.value))}
              aria-label="4-yr cycle timing"
            />
          </div>
        )}
      </>
    ),
    policy: (
      <SupportPolicyControls
        sim={sim} raw={policyRaw} settings={policySettings} onChange={setPolicy} onReset={resetPolicy}
        mode={mode} expenses={expenses} layout="grid"
      />
    ),
  };
  const dockPanels: DockPanel[] = parentDockTabs({
    monthIdx, lens, path: pathKind,
    policy: policyCardState(mode, policySettings.enabled, sim.policyApplied),
  }).map((t) => ({ ...t, live: t.id === 'month' || t.id === 'stress', content: dockContent[t.id] }));

  return (
    <div className={`${styles.face} ${styles.faceDocked}`}>
      <div className={styles.head}>
        <div className={styles.title}>Ownership</div>
        <div className={styles.framing}>Held · owed · yours — never sell.</div>
      </div>

      <div className={styles.seedRow}>
        <span className={styles.seedLabel}>{seedLine(openingBtc, s.openingColdBtc, openingDebt)}</span>
        {dirty && (
          <button type="button" className={styles.ghostBtn} onClick={() => setOverlay({})}>Reset to live</button>
        )}
      </div>

      <div className={styles.shell}>
        <div className={styles.main}>
          {/* ── HERO — the ownership wrapper ── */}
          <div className={styles.heroEyebrow}>
            Yours in bitcoin · {monthIdx === 0 ? 'today' : `+${monthIdx} mo`}
          </div>
          <div className={`${styles.heroValue} ${off ? styles.heroLensed : ''}`}>
            {yoursBtc.toFixed(4)} ₿
          </div>
          <div className={styles.heroLine}>
            {selRow.btcHeld.toFixed(3)} held − {owedBtc.toFixed(3)} owed at {fmtUSD(selRow.price)} ·{' '}
            <span style={{ color: delta >= 0 ? 'var(--green)' : 'var(--red)' }}>{sBtc(delta)} vs today</span>
          </div>

          <div
            role="img"
            aria-label={`${Math.round(yoursShare * 100)} percent yours, ${Math.round(lendersShare * 100)} percent owed`}
            className={styles.segBar}
          >
            <span aria-hidden="true" className={styles.segYours} style={{ width: `${yoursShare * 100}%` }} />
            <span aria-hidden="true" className={styles.segLenders} style={{ width: `${lendersShare * 100}%` }} />
          </div>

          <div className={styles.verdict} style={verdict.color === 'var(--green)'
            ? undefined
            : { borderColor: verdict.color, color: verdict.color }}>
            {verdict.text}
          </div>
          {/* Run B (B5) — policy off only: the month the month-end reading hides a seizure on the way down. */}
          {openPastNote !== null && <p className={styles.noteQuiet} style={{ color: 'var(--amber)' }}>{openPastNote}</p>}
          {capNoteShown && (
            <p className={styles.noteQuiet}
              style={capReading.state === 'defended' ? undefined
                : { color: capReading.state === 'sold' ? 'var(--red)' : 'var(--amber)' }}>
              {strikeCapNote(capReading)}
            </p>
          )}
          {/* The policy's own warning (over a limit, broken, cold pulled above support) — the call itself is never
              repeated here: it reads through the verdict or the cap note above. */}
          {alert && (
            <p className={styles.noteQuiet}
              style={{ color: alert.tone === 'bad' ? 'var(--red)' : 'var(--amber)' }}>
              {alert.text}
            </p>
          )}

          {/* The policy-off defense note — its words unchanged. Under the policy the crash playbook's note replaces it. */}
          {!applied && defenseActive && (
            <p className={styles.noteQuiet}>
              LTV stop defense: {fmtK(defense.totalUsd)} of Coinbase debt shifted to Strike across{' '}
              {defense.count} month{defense.count === 1 ? '' : 's'}
              {defense.firstMonth !== null ? `, starting month ${defense.firstMonth}` : ''}.
              {sim.totalTopUpBtc > 0 && (
                <> When the line ran short, {fmtBtc(sim.totalTopUpBtc)} of collateral was moved into Coinbase —
                {' '}{fmtBtc(sim.totalTopUpFromColdBtc)} from cold storage, {fmtBtc(sim.totalTopUpFromStrikeBtc)} from the
                Strike pledge{sim.firstTopUpMonth !== null ? `, starting month ${sim.firstTopUpMonth}` : ''}.</>
              )}
              {unhedgedMonth !== null
                ? ` From month ${unhedgedMonth} even the available collateral could not hold the ${capPct}% stop — the residual is unhedged.`
                : ` The ${capPct}% stop held; the refinance shifts the debt back to Coinbase as the price recovers.`}
            </p>
          )}
          {applied && playbook !== null && <p className={styles.noteQuiet}>{playbook}</p>}

          {/* ── The month and the stress live in the control dock (sticky controls, Run 2); their notes stay where the
              scrubber card was, above the tiles they move. The market keeps ticking while the scenario holds still —
              the anchor freezes the projection, never the face. Only shown while held. ── */}
          {priceHeld && (
            <p className={styles.noteQuiet}>
              Anchored {fmtUSD(anchorPrice)} · spot {fmtUSD(livePrice)}{' '}
              <span style={{ color: drift >= 0 ? 'var(--green)' : 'var(--red)' }}>
                {drift >= 0 ? '+' : '−'}{Math.abs(drift * 100).toFixed(1)}%
              </span>
            </p>
          )}
          <p className={styles.noteQuiet}>
            Stress from this month forward — the projection, charts, and holdings all follow. The starting
            price is held while stressed, so a live tick can't wipe your scenario — spot above keeps
            updating. Any input change resets.
          </p>
          <p className={styles.noteQuiet}>
            Support line at this month: {fmtUSD(supportAtMonth)}.
          </p>
          {belowSupport && (
            <p className={styles.noteQuiet} style={{ color: 'var(--amber)' }}>
              Below the power-law support line — outside the fitted drawdown envelope. The simulation keeps
              running, but nothing calibrates this depth.
            </p>
          )}

          {/* ── STAT GRID ── */}
          <div className={styles.statGrid}>
            {statTiles.map(([label, value, sub, color]) => (
              <div key={label} className={styles.stat}>
                <span className={styles.statLabel}>{label}</span>
                <div className={styles.statValue} style={{ color }}>{value}</div>
                <div className={styles.statSub}>{sub}</div>
              </div>
            ))}
          </div>

          {/* ── SAFETY SECTION ── */}
          <section className={styles.safety}>
            <div className={styles.safetyTitle}>Where the position stands at month {monthIdx}</div>
            <SafetyLine label="Coinbase LTV" value={selRow.cbLtv} warn={0.65} act={CB_LLTV} right={`liq ${fmtLiqK(cbLiq)}`} />
            <SafetyLine label="Strike LTV" value={selRow.strikeLtv} warn={STRIKE_MAX_DRAW_LTV} act={strikeLiqLtv} right={`liq ${fmtLiqK(strikeLiq)}`} />
            <SafetyLine label="Strike credit used" value={creditUsed} warn={CREDIT_WARN_USED} act={CREDIT_ACT_USED}
              right={`${fmtK(cap.available)} open`}
              flag={overLine ? `Balance is ${fmtK(selRow.strikeBalance - s.creditLine)} past the line — the draw is capped but the interest on it is not.` : null} />
            <div className={styles.nearest}>
              {nearestLiq <= 0
                ? 'No liquidation price — the position carries no debt.'
                : unbackedLeg
                  ? `No finite liquidation price — ${unbackedLeg}.`
                  : liqDist > 0
                    ? `Nearest liquidation ${fmtUSD(nearestLiq)}, ${fmtLtvPct(liqDist)} below ${fmtUSD(selRow.price)}.`
                    : `Price is at or below the nearest liquidation (${fmtUSD(nearestLiq)}).`}
              {' '}{strikeLimitTail(cap, selRow, fmtK)}
            </div>
          </section>

          {/* ── HOLDINGS BY VENUE — the venue tokens (Strike white, Coinbase blue by default): the v5
              prototype palette, restored by owner decision (was provisionally --btc/--green under A2). */}
          <section className={styles.card}>
            <span className={styles.cardLabel}>Holdings by venue</span>
            {(() => {
              const h = holdingsSplit(selRow);
              const d = debtSplit(selRow);
              const pct = (n: number) => (h.combined > 0 ? (n / h.combined) * 100 : 0);
              return (
                <>
                  <div className={styles.venueBar}>
                    <span className={styles.venueSegStrike} style={{ width: `${pct(h.strike)}%` }} />
                    <span className={styles.venueSegCb} style={{ width: `${pct(h.coinbase)}%` }} />
                    {h.cold > 0 && <span className={styles.venueSegCold} style={{ width: `${pct(h.cold)}%` }} />}
                  </div>
                  <div className={styles.venueRow}>
                    <span className={styles.venueDotStrike} />
                    <span className={styles.venueName}>Strike</span>
                    <span className={styles.venueBtc}>{h.strike.toFixed(4)} ₿</span>
                    <span className={styles.venueUsd}>{fmtK(h.strike * selRow.price)}</span>
                  </div>
                  <div className={styles.venueRow}>
                    <span className={styles.venueDotCb} />
                    <span className={styles.venueName}>Coinbase</span>
                    <span className={styles.venueBtc}>{h.coinbase.toFixed(4)} ₿</span>
                    <span className={styles.venueUsd}>{fmtK(h.coinbase * selRow.price)}</span>
                  </div>
                  {h.cold > 0 && (
                    <div className={styles.venueRow}>
                      <span className={styles.venueDotCold} />
                      <span className={styles.venueName}>Cold storage</span>
                      <span className={styles.venueBtc}>{h.cold.toFixed(4)} ₿</span>
                      <span className={styles.venueUsd}>{fmtK(h.cold * selRow.price)}</span>
                    </div>
                  )}
                  <div className={`${styles.venueRow} ${styles.venueCombined}`}>
                    <span className={styles.venueDotNone} />
                    <span className={styles.venueName}>Combined</span>
                    <span className={styles.venueBtc}>{h.combined.toFixed(4)} ₿</span>
                    <span className={styles.venueUsd}>{fmtK(h.combined * selRow.price)}</span>
                  </div>
                  {/* Debt sits with its venue: a refinance/debt shift moves DOLLARS, never coins, so this
                      is where the cap defense is visible. */}
                  <p className={styles.noteQuiet}>
                    Debt · {fmtK(d.strikeUsd)} Strike · {fmtK(d.coinbaseUsd)} Coinbase
                    {d.shiftedUsd > 0 && ` · ${fmtK(d.shiftedUsd)} shifted this month`}
                  </p>
                </>
              );
            })()}
          </section>

          {/* BL33 — COLD STORAGE, the four engine faces' ONE card: where the venue split's cold ends up by the run's end,
              where it came from, when new coins first move, and, while the support policy applies, its rules folded. */}
          <ColdStorageCard view={coldView} />

          {/* ── CHART — each series a DIRECT child; never wrap conditional chart children in fragments
              (recharts walks its children to find series and silently renders an empty grid). */}
          <section className={`${styles.card} ${styles.chartCard}`}>
            <div className={styles.chartSeg}>
              {([
                ['ownership', 'Held · owed'],
                ['ltv', 'LTV'],
                ['price', 'Price & liq'],
              ] as const).map(([k, label]) => (
                <button key={k} type="button"
                  className={`${styles.chartSegBtn} ${view === k ? styles.chartSegOn : ''}`}
                  aria-pressed={view === k}
                  onClick={() => setView(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div className={styles.chartBox}>
              {view === 'ownership' && (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartRows} margin={{ top: 4, right: 12, bottom: 2, left: 4 }}>
                    <CartesianGrid stroke="var(--line-2)" vertical={false} />
                    <XAxis dataKey="m" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} stroke="var(--line-2)" />
                    <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 10 }} stroke="var(--line-2)" width={44}
                      tickFormatter={(x) => `${x.toFixed(btcDecimals)}₿`} />
                    <Tooltip content={<ChartTip kind="btc" />} />
                    <Legend wrapperStyle={{ fontSize: 10.5, color: 'var(--text-muted)' }} />
                    <ReferenceLine x={monthIdx} stroke="var(--line-2)" />
                    <Line type="monotone" dataKey="held" name="Held" stroke="var(--text-muted)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="yours" name="Yours" stroke="var(--btc)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="owed" name="Owed" stroke="var(--text-faint)" strokeWidth={1.5} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                    {/* Cold is a SUBSET of Held, so it plots UNDER Yours as a floor: the part no lender can
                        reach at any price. Rendered only when cold is in play (the sweep on, or the support policy
                        deciding it), and as a direct child — wrapping a conditional series in a fragment makes
                        recharts render an empty grid. */}
                    {coldShown(coldBufferPct, sim) && (
                      <Line type="monotone" dataKey="cold" name="Cold" stroke="var(--venue-cold)" strokeWidth={1.5} strokeDasharray="2 3" dot={false} isAnimationActive={false} />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              )}
              {view === 'ltv' && (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartRows} margin={{ top: 4, right: 12, bottom: 2, left: 4 }}>
                    <CartesianGrid stroke="var(--line-2)" vertical={false} />
                    <XAxis dataKey="m" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} stroke="var(--line-2)" />
                    <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 10 }} stroke="var(--line-2)" width={40}
                      domain={[0, 95]} tickFormatter={(x) => `${x}%`} />
                    <Tooltip content={<ChartTip />} />
                    <ReferenceLine y={86} stroke="var(--red)" strokeDasharray="4 4"
                      label={{ value: 'CB liquidation', fill: 'var(--red)', fontSize: 9.5, position: 'insideTopLeft' }} />
                    <ReferenceLine y={50} stroke="var(--venue-strike)" strokeDasharray="4 4"
                      label={{ value: 'Strike draw cap', fill: 'var(--venue-strike)', fontSize: 9.5, position: 'insideBottomLeft' }} />
                    <ReferenceLine x={monthIdx} stroke="var(--line-2)" />
                    {/* The venue tokens (Strike white, Coinbase blue by default) — match the venue section. */}
                    <Line type="monotone" dataKey="cbLtv" name="Coinbase" stroke="var(--venue-coinbase)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="strikeLtv" name="Strike" stroke="var(--venue-strike)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    {/* The policy's Coinbase limit at today's price — dashed in the colour of the Coinbase line it bounds ON
                        THIS CHART (--venue-coinbase here; the Cycling face's CB line is --btc). Don't "unify" the two. */}
                    {applied && (
                      <Line type="monotone" dataKey="cbLimit" name="Policy limit" stroke="var(--venue-coinbase)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              )}
              {view === 'price' && (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartRows} margin={{ top: 4, right: 12, bottom: 2, left: 4 }}>
                    <CartesianGrid stroke="var(--line-2)" vertical={false} />
                    <XAxis dataKey="m" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} stroke="var(--line-2)" />
                    <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 10 }} stroke="var(--line-2)" width={48}
                      tickFormatter={(x) => `$${Math.round(x / 1000)}k`} />
                    <Tooltip content={<ChartTip kind="money" />} />
                    <ReferenceLine x={monthIdx} stroke="var(--line-2)" />
                    <Line type="monotone" dataKey="price" name="Bitcoin" stroke="var(--text-primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line dataKey="liq" name="Coinbase seizes" stroke="var(--red)" strokeWidth={1.25} strokeDasharray="1 3" dot={false} isAnimationActive={false} connectNulls={false} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>
        </div>

        {/* ── CONTROLS + MILESTONES ── */}
        <div className={styles.side}>
          <div className={styles.controlCard}>
            <span className={styles.cardLabel}>Strategy</span>
            <div className={styles.segRow}>
              {([
                ['cycle', 'Cycle'], ['hold', 'Hold'],
                ['clearStrike', 'Clear Strike'], ['clearBoth', 'Clear both'],
              ] as const).map(([k, label]) => (
                <button key={k} type="button"
                  className={`${styles.segBtn} ${mode === k ? styles.segBtnOn : ''}`}
                  aria-pressed={mode === k}
                  onClick={() => set('mode', k)}>
                  {label}
                </button>
              ))}
            </div>
            <p className={styles.noteQuiet}>{MODE_NOTE[mode]}</p>

            <SliderInput label="Monthly income" value={income} onChange={(v) => set('income', v)}
              min={0} max={12000} step={100} display={fmtUSD(income)} minLabel="$0" maxLabel="$12k" />
            <SliderInput label="Monthly expenses" value={expenses} onChange={(v) => set('expenses', v)}
              min={0} max={12000} step={100} display={fmtUSD(expenses)} minLabel="$0" maxLabel="$12k" />

            <div className={styles.surplusNote} style={{ color: income - expenses >= 0 ? 'var(--text-muted)' : 'var(--amber)' }}>
              Surplus {fmtSigned(income - expenses)}/mo against {fmtUSD(
                (selRow.cbDebt * cbAprPct / 100 + selRow.strikeBalance * strikeAprPct / 100) / 12,
              )}/mo of interest at month {monthIdx}.
              {/* ⚠ Surplus-vs-interest is a SOLVENCY read and stays. But it is not what buys bitcoin:
                  while the flywheel draws, the line pays the bill and the whole income buys. Stating
                  only the surplus here is what made the Cycling card understate the flywheel 4x.
                  ⚠ C1: in a drawing month the paycheck covers `incomeCoveredUsd` (≤ income — never the raw
                  shortfall, which can exceed the paycheck), and whatever neither paid is named by the tail. */}
              {(() => {
                const cf = cashFlowAtMonth(selRow, income, expenses, mode === 'cycle');
                const covering = cf.mode === 'drawing' && shownUsd(cf.incomeCoveredUsd);
                // The remainder tail in EVERY drawing month (a pause reason carries its own, and never shares one).
                const coverLine = (covering ? ` Income is covering ${fmtUSD(cf.incomeCoveredUsd)} of the bill this month.` : '')
                  + (cf.mode === 'drawing' ? billsRemainderTail(selRow) : '');
                if (selRow.m === 0) return <> {OPENING_CASH_FLOW_NOTE}</>;
                // No bills → nothing for the line or a pause to fund — checked FIRST (v1.2 #9), never a cash-flow mode.
                if (mode === 'cycle' && !(expenses > 0)) return <> {noBillsNote(selRow)}</>;
                // The buy figure is printed only above the ONE dust floor (2b.3): a sub-50¢ leveraged month falls
                // through to the last branch, "No bitcoin bought this month." — never "$0/mo is buying bitcoin".
                if (cf.leveraged && shownUsd(cf.buysUsd)) {
                  return (
                    <>{coverLine} <strong>{fmtUSD(cf.buysUsd)}/mo is buying bitcoin</strong>
                      {covering
                        ? ` — the line pays ${fmtUSD(selRow.strikeDrawn)} of the bills.`
                        : " — the line pays the bills, so your paycheck doesn't have to."}
                      {' '}Those bills are borrowed, not spare cash.</>
                  );
                }
                // A month the policy did not borrow in names its real cause (the pause reason carries its own tail).
                if (pauseReason !== null) {
                  return (
                    <>{coverLine} {pauseReason} {shownUsd(cf.buysUsd)
                      ? `${fmtUSD(cf.buysUsd)}/mo is buying bitcoin this month.`
                      : 'No bitcoin bought this month.'}</>
                  );
                }
                return (
                  <>{coverLine} {shownUsd(cf.buysUsd)
                    ? `${fmtUSD(cf.buysUsd)}/mo is buying bitcoin this month.`
                    : 'No bitcoin bought this month.'}</>
                );
              })()}
              {minNote !== null && ` ${minNote}`}
            </div>

            <span className={styles.cardLabel}>Price path</span>
            <PathPicker pathKind={pathKind} onPick={(k) => set('pathKind', k)} />
            <p className={styles.noteQuiet}>{pathNote}</p>
            {pathKind === 'fourYear' && (
              <div className={styles.shiftBlock}>
                {/* "4-yr cycle timing", never bare "Cycle timing": this card also holds the Strategy "Cycle" button. */}
                <div className={styles.scrubHead}>
                  <span className={styles.cardLabel}>4-yr cycle timing</span>
                  <span className={styles.scrubValue}>{fmtPhaseShift(phaseShiftMonths)}</span>
                </div>
                <input
                  type="range" className={styles.scrub}
                  min={-CYCLE_PHASE_SHIFT_MAX_MONTHS} max={CYCLE_PHASE_SHIFT_MAX_MONTHS} step={1}
                  value={phaseShiftMonths}
                  onChange={(e) => set('phaseShiftMonths', Number(e.target.value))}
                  aria-label="4-yr cycle timing"
                />
                <p className={styles.noteQuiet}>
                  A robustness check, not a calibration: does the answer survive the cycle running late or
                  early? If ownership swings hard with a few months of timing, the plan depends on the calendar.
                </p>
              </div>
            )}

            <SliderInput label="Convergence" value={convergeMonths} onChange={(v) => set('convergeMonths', v)}
              min={PL_ON_THE_LINE} max={120} step={1}
              display={onTheLine ? 'on the line' : fmtHorizon(convergeMonths)}
              minLabel="on the line" maxLabel="10 yr" />
            <div className={styles.presetRow}>
              <button type="button" className={styles.ghostBtn}
                onClick={() => set('convergeMonths', onTheLine ? REVERT_PRESET_MONTHS : PL_ON_THE_LINE)}>
                {onTheLine ? `Back to converging (${fmtHorizon(REVERT_PRESET_MONTHS)})` : 'On the line'}
              </button>
            </div>

            <SliderInput label={applied ? 'Coinbase defense line' : 'Coinbase LTV stop'} value={capPct}
              onChange={(v) => set('cbLtvCapPct', v)}
              min={20} max={85} step={1} display={`${capPct}%`} minLabel="20%" maxLabel="85%" />
            {applied && <p className={styles.noteQuiet}>{defenseLineNote('coinbase', policySettings)}</p>}
            <div className={styles.presetRow}>
              <button type="button" className={styles.ghostBtn} onClick={() => set('cbLtvCapPct', s.cbLtvTriggerPct)}>
                Use my paydown trigger ({s.cbLtvTriggerPct}%)
              </button>
            </div>

            {/* The Strike-side twin of the stop above — a face-local 44px range (.capScrub), never
                ui/SliderInput, which Mining/Living share. */}
            <div className={styles.capBlock}>
              <div className={styles.scrubHead}>
                <span className={styles.cardLabel}>
                  {applied ? 'Strike defense line' : 'Strike LTV cap'}
                  <InfoTip label="About the Strike LTV cap">
                    {STRIKE_CAP_TIP.map((line) => <p key={line}>{line}</p>)}
                    <p><strong>This run:</strong> {strikeCapNote(capReading)}</p>
                  </InfoTip>
                </span>
                <span className={styles.scrubValue}>{strikeCapReadout(strikeCapPct, strikeCapEff)}</span>
              </div>
              {strikeCapPct > 0 && (
                <input
                  type="range" className={`${styles.scrub} ${styles.capScrub}`}
                  min={STRIKE_CAP_RANGE.min} max={STRIKE_CAP_RANGE.max} step={STRIKE_CAP_RANGE.step}
                  value={strikeCapPct}
                  onChange={(e) => set('strikeLtvCapPct', Number(e.target.value))}
                  aria-label={applied ? 'Strike defense line' : 'Strike LTV cap'}
                />
              )}
              <div className={styles.presetRow}>
                <button type="button" className={styles.ghostBtn}
                  onClick={() => set('strikeLtvCapPct', strikeCapPct > 0 ? 0 : DEFAULT_STRIKE_CAP_PCT)}>
                  {strikeCapPct > 0 ? `Turn Strike ${applied ? 'defense' : 'cap'} off` : `Defend Strike at ${DEFAULT_STRIKE_CAP_PCT}%`}
                </button>
              </div>
              {applied && (
                <p className={styles.noteQuiet}>{defenseLineNote('strike', policySettings, strikeCapPct > 0)}</p>
              )}
            </div>
            <SliderInput label="Horizon" value={months} onChange={(v) => set('months', v)}
              min={12} max={240} step={1} display={fmtHorizon(months)} minLabel="1 yr" maxLabel="20 yr" />
            <SliderInput label="Refinance cadence" value={cycleMonths} onChange={(v) => set('cycleMonths', v)}
              min={1} max={12} step={1} display={`${cycleMonths} mo`} minLabel="1 mo" maxLabel="12 mo" />
            <SliderInput label="Strike APR" value={strikeAprPct} onChange={(v) => set('strikeAprPct', v)}
              min={0} max={25} step={0.25} display={`${strikeAprPct}%`} minLabel="0%" maxLabel="25%" />
            <SliderInput label="Coinbase APR" value={cbAprPct} onChange={(v) => set('cbAprPct', v)}
              min={0} max={20} step={0.25} display={`${cbAprPct}%`} minLabel="0%" maxLabel="20%" />
            <div className={styles.presetRow}>
              {liveApy !== null ? (
                <button type="button" className={styles.ghostBtn}
                  onClick={() => set('cbAprPct', Number((liveApy + CB_PLATFORM_FEE_PCT).toFixed(2)))}>
                  Use live {(liveApy + CB_PLATFORM_FEE_PCT).toFixed(2)}%
                </button>
              ) : (
                <button type="button" className={styles.ghostBtn} onClick={morpho.fetchNow} disabled={morpho.loading}>
                  {morpho.loading ? 'checking Morpho…' : morpho.fetched ? 'Retry live rate' : 'Check live rate'}
                </button>
              )}
              {liveApy !== null && (
                <button type="button" className={styles.ghostBtn} onClick={morpho.fetchNow} disabled={morpho.loading}>
                  {morpho.loading ? 'refreshing…' : 'Refetch'}
                </button>
              )}
            </div>
                <p className={styles.noteQuiet}>
              {liveApy !== null
                ? `Morpho cbBTC/USDC (Base) is ${liveApy.toFixed(2)}% right now — ${(liveApy + CB_PLATFORM_FEE_PCT).toFixed(2)}% once Coinbase's ${CB_PLATFORM_FEE_PCT}% platform fee is on top, which is what you actually pay. `
                : morpho.error ? 'Morpho market rate unavailable. ' : ''}
              The Coinbase APR here is {ALL_IN_CAPS}: Morpho's market rate plus Coinbase's {CB_PLATFORM_FEE_PCT}%
              platform fee, which is billed onto the balance monthly.
              This loan has cost {CB_REALIZED_NET_APR.p10}–{CB_REALIZED_NET_APR.p90}% {ALL_IN} over{' '}
              {CB_REALIZED_NET_APR.months} months since {CB_REALIZED_NET_APR.since} (max {CB_REALIZED_NET_APR.max}%) —
              one cycle, so it says what has happened, not what can.{' '}{rateStopNote(applied)}
              {' '}Each sweep to Coinbase also pays their origination fee — {CB_FEE_TIER1_PCT * 100}% under{' '}
              {fmtK(CB_FEE_TIER_BREAK)}, {CB_FEE_TIER2_PCT * 100}% above, added to principal so it compounds.
              This run: {fmtUSD(Math.round(sim.totalCbFees))} over {sim.cbFeeCount} borrows — a blended{' '}
              {(feeFraction * 100).toFixed(2)}% of the amount moved.
              {feeBreakEvenMonths !== null
                && ` The Strike→Coinbase move still pays for itself after ~${feeBreakEvenMonths.toFixed(1)} months at that blended fee.`}
            </p>
          </div>

          <SupportPolicyCard sim={sim} monthIdx={monthIdx} raw={policyRaw} settings={policySettings}
            onChange={setPolicy} onReset={resetPolicy} mode={mode} expenses={expenses}
            futuresLine={futuresCardLine(futures.summary)} futuresRunning={futures.running} />

          {/* ⚠ C1 + C2 — the constraint notices (read like the credit-exhausted case). */}
          {(degenerateCap || deficitMode || unpaidNote) && (
            <div className={styles.constraints}>
              {degenerateCap && (
                <div>
                  {applied ? neverDrawsNote(reading, policySettings) : (
                    <>
                      The draw never runs on this path at a {capPct}% stop (it opens at{' '}
                      {fmtLtvPct(rows[0].cbLtv)} CB LTV). This run measures the refinance, not the strategy.
                      Raise the stop to model the draw.
                    </>
                  )}
                </div>
              )}
              {deficitMode && (
                <div>
                  Expenses exceed income and this mode never draws — the deficit is funded by nothing. BTC held
                  stays flat and debt only accrues; the curve is optimistic exactly here.
                </div>
              )}
              {unpaidNote && <div>{unpaidNote}</div>}
            </div>
          )}

          {/* MILESTONES — clickable rows jump the scrubber. The table follows the scenario — under stress these rows come from the stressed run. */}
          <div className={styles.msWrap}>
            {msTable ? (
              <table className={styles.msTable}>
                <thead>
                  <tr>
                    <th className={`${styles.msTh} ${styles.msYear}`}>Year</th>
                    {applied && <th className={styles.msTh}>Zone</th>}
                    <th className={styles.msTh}>Price</th>
                    <th className={styles.msTh}>Held</th>
                    <th className={styles.msTh}>Owed</th>
                    <th className={styles.msTh}>Yours</th>
                    <th className={styles.msTh}>CB LTV</th>
                    <th className={styles.msTh}>Net gain</th>
                  </tr>
                </thead>
                <tbody>
                  {milestoneRows.map(({ month: m, turn }) => {
                    const r = rows[m];
                    if (!r) return null;
                    const g = ownershipGained(r, rows[0]);
                    const y = deriveOwnership(r.btcHeld, r.debt, r.price).yoursBtc;
                    return (
                      <tr key={m} role="button" tabIndex={0}
                        onClick={() => setSelectedMonth(m)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedMonth(m); } }}
                        className={`${styles.msRow} ${m === monthIdx ? styles.msRowOn : ''} ${r.postLiquidation ? styles.msPost : ''}`}>
                        <td className={`${styles.msTd} ${styles.msYear}`}>
                          {Number.isInteger(m / 12) ? m / 12 : (m / 12).toFixed(1)}
                          {shiftShown(r) && <span className={styles.msFlag} title="debt shifted to Strike"> ⇄</span>}
                          {collateralMovedFlag(r, applied) && <span className={styles.msFlag} title="collateral moved into Coinbase"> ⇡</span>}
                          {r.postLiquidation && <span className={styles.msFlag}> ⚑</span>}
                          {/* A 4-yr cycle turn, with its REAL date — the row can sit up to a month off the turn. */}
                          {turn && (
                            <span className={styles.msTurn}>
                              {turn.kind === 'high' ? 'peak' : 'trough'} · {fmtTurnDate(turn.date)}
                            </span>
                          )}
                        </td>
                        {applied && (
                          <td className={styles.msTd}
                            style={r.policyZone ? { color: ZONE_COLOR[r.policyZone] } : undefined}
                            title={r.policyZone ? ZONE_LABEL[r.policyZone] : undefined}
                            aria-label={r.policyZone ? ZONE_LABEL[r.policyZone] : undefined}>
                            {r.policyZone ? ZONE_LETTER[r.policyZone] : '—'}
                          </td>
                        )}
                        <td className={styles.msTd}>{fmtK(r.price)}</td>
                        <td className={styles.msTd}>{r.btcHeld.toFixed(3)}</td>
                        <td className={styles.msTd}>{(r.debt / r.price).toFixed(3)}</td>
                        <td className={`${styles.msTd} ${styles.msYours}`}>{y.toFixed(3)}</td>
                        <td className={styles.msTd} style={{ color: cbZone(r.cbLtv) }}>{fmtLtvPct(r.cbLtv)}</td>
                        <td className={styles.msTd}>
                          <div className={styles.gainNet} style={{ color: g.yours >= 0 ? 'var(--green)' : 'var(--red)' }}>
                            {sBtc(g.yours)}
                          </div>
                          <div className={styles.gainGross}>{sBtc(g.gross)} gross</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <MilestoneSwitchTable rows={msRows} views={MS_VIEWS_OWNERSHIP} label="Milestones" switchLabel="Milestones figures"
                yearHead="Year" />
            )}
          </div>

          <div className={styles.disclaimer}>
            Opening position {fmtBtc(openingBtc)} — Strike {strikeAprPct.toFixed(0)}% APR, line capped at 50% of
            posted collateral, margin call at {Math.round(STRIKE_MARGIN_CALL_LTV * 100)}% with a 72-hour cure, partial
            liquidation at {Math.round(strikeLiqLtv * 100)}% with no cure window. Coinbase {cbAprPct.toFixed(2)}%
            variable, liquidation at 86% with no cure window and a{' '}
            {(CB_LIQUIDATION_PENALTY * 100).toFixed(2)}% penalty. The two collateral pools are never combined —
            Strike collateral is fixed and every purchase lands on Coinbase. Held is display only and is never a
            denominator. Power law bands are a pattern, not a forecast.
          </div>
        </div>
      </div>

      {/* THE CONTROL DOCK — the face's LAST child, after the two-column shell, so it spans both columns and settles
          under them (sticky controls, Run 2; F16). */}
      <ControlDock panels={dockPanels} />
    </div>
  );
}
