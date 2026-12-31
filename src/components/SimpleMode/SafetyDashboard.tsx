import { useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import { CB_LLTV, CB_WARN_LTV, CB_PLATFORM_FEE_PCT, cbNetApr } from '../../simulation/runCoinbaseLoan';
import {
  deriveSafetyView, selectSafetyViewInputs, LEVEL_COLOR, ownerAtSupportLine, ownerSafetyVerdict,
} from '../../simulation/safetyView';
import { supportToday } from '../../simulation/powerLaw';
import { strikeAvailableCredit } from '../../simulation/strikeCredit';
import { statedCbCollateral } from '../../simulation/logUtils';
import { useMorphoRate, MORPHO_WINDOW } from '../../hooks/useMorphoRate';
import { PriceChart } from './PriceChart';
import { NumberInput } from '../ui/NumberInput';
import { ALL_IN, fmtBufferPct, fmtUSDCents, fmtLtvPct, todayLocalISO } from '../../utils/format';
import { cbBalanceAsOfLine, cbFieldStart } from '../CoinbaseLoan/cbLoanCards';
import { changedHere } from './balanceBoxes';
import styles from './SafetyDashboard.module.css';
import { useNow } from '../../hooks/useClock';
import { usePriceState } from '../../hooks/useShownPrice';
import { PriceNote } from '../ui/PriceNote';

interface SafetyDashboardProps {
  /** Run 4 (D-R4-1) — the screen's own plan run: this month's move brings Coinbase within its limit at support
   *  (`planMoveBringsCbWithin`). THIS MONTH and Daily pass it; the line says so. */
  moveBringsCbWithin?: boolean;
}

/** A balance over 30 days old is said in amber: its interest is worked out, but the rate moves and a payment may be missing. */
const isStale = (asOf: string | null): boolean => asOf !== null && Date.now() - Date.parse(asOf) > 31 * 86_400_000;

export function SafetyDashboard({ moveBringsCbWithin = false }: SafetyDashboardProps = {}) {
  // BL72 — the card's figures ride the live price, as the Engine's do (the owner's look of 2026-12-09): the app's one
  // price state, the newest price known (Batch 1b). Once a price, this card alone re-renders; the screen under it never
  // does, and in manual mode nothing does.
  const priced                 = usePriceState();
  const btcPrice               = priced.price ?? 0;   // none known: the card draws no figure from it (below)
  useNow(60_000);                                     // the Coinbase debt's cents move with the clock where no price does: a typed one (LP-LABELS)
  const hasCbLoan              = useStore((s) => s.hasCbLoan);
  const setHasCbLoan           = useStore((s) => s.setHasCbLoan);
  const cbAprPct               = useStore((s) => s.cbAprPct);
  const setCbAprPct            = useStore((s) => s.setCbAprPct);
  const { rate: morphoRate, loading: morphoLoading } = useMorphoRate();   // Morpho's average (MORPHO_WINDOW), cbBTC/USDC on Base — reference only
  const cbLtvTriggerPct        = useStore((s) => s.cbLtvTriggerPct);
  const cbLoanBalance          = useStore((s) => s.cbLoanBalance);
  const cbLoanBalanceAsOf      = useStore((s) => s.cbLoanBalanceAsOf);
  const emitBalanceReading     = useStore((s) => s.emitBalanceReading);   // §5b — re-anchor by emitting a journaled reading

  const advisorActualBlocBalance    = useStore((s) => s.advisorActualBlocBalance);
  const creditLine               = useStore((s) => s.creditLine);
  const setCreditLine            = useStore((s) => s.setCreditLine);
  const strikeLiquidationLtvPct  = useStore((s) => s.strikeLiquidationLtvPct);
  const setStrikeLiquidationLtvPct = useStore((s) => s.setStrikeLiquidationLtvPct);
  const currentBtcHeld           = useStore((s) => s.getCurrentBtcHeld());   // reading-anchored Strike collateral — readout only

  const viewerMode = useStore((s) => s.viewerMode);   // read-only viewer → inline editors disabled (view-flip still allowed)
  const coinsSaid = useStore((s) => s.viewerMode || statedCbCollateral(s.dayLog) !== null);   // else the cushion is worked out from a new plan's sample coins
  const [strikeView, setStrikeView] = useState<'capacity' | 'liquidation'>('capacity');
  const [editing, setEditing]       = useState(false);
  const [draftBal, setDraftBal]     = useState(0);   // seeded on open, from what is owed today

  // Strike inline editor — own state (CB's editing/draftBal are CB-specific)
  const [strikeEditing, setStrikeEditing]   = useState(false);
  const [draftStrikeBal, setDraftStrikeBal] = useState(advisorActualBlocBalance);
  const [strikeShown, setStrikeShown]       = useState({ strikeBal: advisorActualBlocBalance });   // what the box opened with: only a change is said (D2)
  const [draftCreditLine, setDraftCreditLine] = useState(creditLine);
  const [draftLiqLtv, setDraftLiqLtv]       = useState(strikeLiquidationLtvPct);

  // ── Price chart slot — BTC candles (1H/1D/1W), top of the dashboard ──
  const priceSlot = <PriceChart />;   // whole dollars, as everywhere the chart stands (BL72; to the cent from Run 2.1 until then)

  // ── Safety math — single source of truth (deriveSafetyView, shared with the viewer home) ──────
  // selectSafetyViewInputs is the ONE store→inputs mapping (no drift). useShallow re-renders only when
  // one of the 12 mapped values changes (incl. getCurrentBtcHeld() + cbCollateralBtc, and since the plan of record's
  // Run 4 the plan's Coinbase limit at support) → value-identical
  // reactivity, incl. recompute-on-price-tick, without listing every field a second time here.
  // D7 (Run 4) — today's support, keyed on the day (an open screen re-reads it at midnight); the at-support reading runs on
  // the same inputs as the bar.
  const todayISO = todayLocalISO();
  const support = useMemo(() => supportToday(todayISO), [todayISO]);
  const view = deriveSafetyView({ ...useStore(useShallow(selectSafetyViewInputs)), btcPrice, levelPrice: priced.level ?? 0, supportToday: support });
  // creditLevel is intentionally NOT destructured — the owner's capacity bar is ALWAYS green (the
  // viewer colors it via creditLevel; wiring it up here is the single most likely future regression).
  const {
    creditUsed, strikeLtv, strikeLevel,
    cbLtv, cbLevel, accruedBalance, cbLiqPrice, cbLiqFrac, cbAtSupport,
  } = view;
  const activeLiqPrice = cbLiqPrice; // alias → downstream JSX names unchanged

  // ── CB bar display (from view) ────────────────────────────────────────
  // P4c-3c — distance-to-liquidation (display-only). From btcPrice → the authoritative activeLiqPrice.
  const liqDropUsd = Math.max(0, btcPrice - activeLiqPrice);                    // $ cushion to liquidation
  const liqDropPct = btcPrice > 0 ? (btcPrice - activeLiqPrice) / btcPrice : 0; // the buffer: the drop to liquidation, a share of today's price
  const cbFillPct  = Math.max(0, Math.min(100, (cbLtv / cbLiqFrac) * 100));
  const trigMarker = (cbLtvTriggerPct / 100 / cbLiqFrac) * 100;           // trigger as % of the 0..liquidation track
  const cbFillColor = LEVEL_COLOR[cbLevel];
  const cbBadge    = cbLevel === 'safe' ? 'Safe' : cbLevel === 'watch' ? 'Fair' : 'Poor';
  // ── Strike bar display (from view) ────────────────────────────────────
  // Strike available credit — the LTV-capped truth (matches the trio pill + viewer figures); NOT naive creditLine − drawn.
  const cap = strikeAvailableCredit(creditLine, currentBtcHeld, btcPrice, advisorActualBlocBalance);
  const strikeLiqLtv  = strikeLiquidationLtvPct / 100;
  // Strike liquidation cushion — mirrors safetyView.ts's trusted computeViewerSafety formula exactly.
  const strikeLiqPrice = currentBtcHeld > 0
    ? advisorActualBlocBalance / (currentBtcHeld * strikeLiqLtv)
    : 0;
  const strikeDropUsd = Math.max(0, btcPrice - strikeLiqPrice);
  const strikeDropPct = btcPrice > 0 ? strikeDropUsd / btcPrice : 0;
  // BL73 — "% used" is of what Strike lets you borrow now (the "$X of $Y" below), so it rides the price with the LTV.
  const strikeFillPct = strikeView === 'capacity'
    ? Math.max(0, Math.min(100, creditUsed * 100))
    : Math.max(0, Math.min(100, (strikeLtv / strikeLiqLtv) * 100));
  const strikeFillColor = strikeView === 'capacity' ? 'var(--green)' : LEVEL_COLOR[strikeLevel];

  // ── State line — CREDIT-EXCLUDED (unlike deriveViewerOverall, which folds creditLevel). The owner
  // state = the nearer of the two bars actually shown (Strike, +CB when present); capacity is
  // always-green so it never drives. Strike-only when no CB loan. D7 (Run 4): and Coinbase at support against the plan's
  // limit — the worse reading wins, amber at most. ONE pure rule: ownerSafetyVerdict. ──
  const { state, copy: stateCopy } = ownerSafetyVerdict(view, hasCbLoan);

  const saveReanchor = () => {
    // §5b — emit a journaled reading: Coinbase's balance, read today. The box holds that one figure, so Save says it, changed or not (D2).
    emitBalanceReading({ cbBal: draftBal }, priced.price);
    setEditing(false);
  };

  // Whole-CB-card tap-to-anchor (mirrors the Strike card's whole-container tap).
  const toggleEdit = () => {
    if (viewerMode) return;   // read-only viewer — no anchoring
    if (!editing) setDraftBal(cbFieldStart(cbLoanBalance, cbAprPct, cbLoanBalanceAsOf));   // CB-FIELDS — starts from what is owed today, interest in
    setEditing((v) => !v);
  };
  const asOfLine = cbBalanceAsOfLine(cbLoanBalanceAsOf);

  // Strike card: body tap flips the view; the edit control opens a view-aware inline editor.
  const flipStrike = () => setStrikeView((v) => (v === 'capacity' ? 'liquidation' : 'capacity'));
  const openStrikeEdit = () => {
    if (viewerMode) return;   // read-only viewer — no inline edit
    if (!strikeEditing) {
      setDraftStrikeBal(advisorActualBlocBalance);
      setStrikeShown({ strikeBal: advisorActualBlocBalance });
      setDraftCreditLine(creditLine);
      setDraftLiqLtv(strikeLiquidationLtvPct);
    }
    setStrikeEditing((v) => !v);
  };
  const saveStrike = () => {
    // §5b — emit a journaled reading of the balance, where it was changed here (D2: saved for its credit line alone, the box
    // says nothing of it); creditLine / strikeLiquidationLtvPct are not reading fields → keep their direct setters.
    emitBalanceReading(changedHere({ strikeBal: draftStrikeBal }, strikeShown), priced.price);
    if (strikeView === 'capacity') setCreditLine(draftCreditLine);
    else setStrikeLiquidationLtvPct(draftLiqLtv);
    setStrikeEditing(false);
  };

  if (priced.price === null) return <div className={styles.dashboard}>{priceSlot}<div className={styles.safetyCard}><PriceNote money={fmtUSDCents} /></div></div>;   // Batch 1b
  return (
    <div className={styles.dashboard}>
      {priceSlot}

      <div className={styles.safetyCard}>
      {/* ── Verdict eyebrow (card title) ───────────────────────────── */}
      <div className={styles.eyebrow}>
        <span className={styles.eyebrowLabel}>Safety ·</span>{' '}
        <span className={styles.eyebrowVerdict} style={{ color: LEVEL_COLOR[state] }}>{stateCopy}</span>
      </div>
      <PriceNote money={fmtUSDCents} />

      {/* ── Strike bar (primary; body tap flips, edit control opens inline editor) ── */}
      <div
        className={styles.barRow}
        onClick={flipStrike}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flipStrike(); } }}
      >
        <div className={styles.barHeader}>
          <span className={styles.barHeaderLeft}>
            <span className={styles.barLabel}>STRIKE BLOC</span>
            <span className={styles.barValue}>
              {strikeView === 'capacity' ? `${fmtLtvPct(creditUsed, 0)} used` : `${fmtLtvPct(strikeLtv)} LTV`}
            </span>
            <span className={styles.badge} style={{ color: LEVEL_COLOR[strikeLevel], borderColor: LEVEL_COLOR[strikeLevel] }}>
              {strikeLevel === 'safe' ? 'Safe' : strikeLevel === 'watch' ? 'Fair' : 'Poor'}
            </span>
          </span>
          <button
            className={styles.editLink}
            onClick={(e) => { e.stopPropagation(); openStrikeEdit(); }}
          >
            edit
          </button>
        </div>
        <div className={styles.barTrack}>
          <div className={styles.barFill} style={{ width: `${strikeFillPct}%`, background: strikeFillColor }} />
          {strikeView === 'liquidation' && (
            <div className={styles.marker} style={{ left: '100%' }}>
              <span className={styles.markerLabelRight}>{strikeLiquidationLtvPct}% liq</span>
            </div>
          )}
        </div>
        <div className={styles.cushionRow}>
          {strikeView === 'capacity' ? (
            <span className={styles.cushion}>{fmtUSDCents(advisorActualBlocBalance)} of {fmtUSDCents(cap.limit)} · {fmtUSDCents(cap.available)} available</span>
          ) : (
            <span className={styles.cushion}>₿{currentBtcHeld.toFixed(5)} · {fmtUSDCents(strikeDropUsd)} above liq ~{fmtUSDCents(strikeLiqPrice)} · {fmtBufferPct(strikeDropPct)} buffer · {fmtUSDCents(advisorActualBlocBalance)} balance</span>
          )}
          <span className={styles.flipHint}>
            {strikeEditing ? 'editing…' : strikeView === 'capacity' ? '⇄ liquidation' : '⇄ capacity'}
          </span>
        </div>

        {strikeEditing && (
          <div className={styles.editBox} onClick={(e) => e.stopPropagation()}>
            <span className={styles.editHint}>
              {strikeView === 'capacity' ? 'Adjust your drawn balance & approved credit line.' : 'Adjust your drawn balance & liquidation LTV.'}
            </span>
            <NumberInput label="BLOC balance" value={draftStrikeBal} onChange={setDraftStrikeBal} prefix="$" min={0} step={100} save="live" />
            {strikeView === 'capacity' ? (
              <NumberInput label="Credit line" value={draftCreditLine} onChange={setDraftCreditLine} prefix="$" min={0} step={1000} save="live" />
            ) : (
              <NumberInput label="Liquidation LTV" value={draftLiqLtv} onChange={setDraftLiqLtv} suffix="%" min={0} max={100} step={1} save="live" />
            )}
            <div className={styles.editBtns}>
              <button className={styles.saveBtn} onClick={saveStrike}>Save</button>
              <button className={styles.cancelBtn} onClick={() => setStrikeEditing(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      <div className={styles.barDiv} />

      {/* ── CB bar (secondary) — or CB-setup prompt in the CB slot when no loan ── */}
      {hasCbLoan ? (
      <div
        className={styles.barRow}
        onClick={toggleEdit}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggleEdit(); } }}
      >
        <div className={styles.barHeader}>
          <span className={styles.barHeaderLeft}>
            <span className={styles.barLabel}>COINBASE LOAN</span>
            <span className={styles.barValue}>{fmtLtvPct(cbLtv)} LTV</span>
            <span className={styles.badge} style={{ color: cbFillColor, borderColor: cbFillColor }}>{cbBadge}</span>
          </span>
          <span className={styles.chevron}>›</span>
        </div>

        <div className={styles.barTrack}>
          <div className={styles.barFill} style={{ width: `${cbFillPct}%`, background: cbFillColor }} />
          <div className={styles.marker} style={{ left: `${trigMarker}%` }}>
            <span className={styles.markerLabel}>{cbLtvTriggerPct}%</span>
          </div>
          <div className={styles.marker} style={{ left: '100%' }}>
            <span className={styles.markerLabelRight}>86%</span>
          </div>
        </div>

        <div className={styles.cushionRow}>
          <span className={styles.cushion}>{fmtUSDCents(liqDropUsd)} above liq ~{fmtUSDCents(cbLiqPrice)} · {fmtBufferPct(liqDropPct)} buffer · {fmtUSDCents(accruedBalance)} balance</span>
        </div>
        {/* D7 (Run 4) — Coinbase at today's support against the plan's limit: amber when over, never red. */}
        {cbAtSupport && (
          <p className={styles.atSupport} style={{ color: cbAtSupport.over ? LEVEL_COLOR.watch : undefined }}>
            {ownerAtSupportLine(cbAtSupport, moveBringsCbWithin)}
          </p>
        )}
        {(asOfLine === null || !coinsSaid) && (
          <p className={styles.anchorNudge}>{asOfLine === null ? 'Tap to anchor your Coinbase balance' : 'Set your Coinbase collateral in Settings'} for an accurate cushion.</p>
        )}

        {editing && (
          <div className={styles.editBox} onClick={(e) => e.stopPropagation()}>
            {activeLiqPrice > 0 && (
              <div className={styles.cbDistance} style={{ borderColor: cbFillColor }}>
                <div className={styles.cbDistanceMain} style={{ color: cbFillColor }}>
                  {fmtUSDCents(liqDropUsd)} <span className={styles.cbDistanceSub}>above liquidation</span>
                </div>
                <div className={styles.cbDistanceNote}>
                  a <b>{fmtBufferPct(liqDropPct)} buffer</b> to the {fmtUSDCents(activeLiqPrice)} liquidation price
                </div>
              </div>
            )}
            <div className={styles.cbDetail}>
              <div className={styles.cbDetailRow}>
                <span className={styles.cbDetailLabel}>CB loan balance</span>
                <span className={styles.cbDetailVal}>{fmtUSDCents(accruedBalance)}</span>
              </div>
              <div className={styles.cbDetailRow}>
                <span className={styles.cbDetailLabel}>Warn · liquidate</span>
                <span className={styles.cbDetailVal}>
                  <span style={{ color: 'var(--amber)' }}>{(CB_WARN_LTV * 100).toFixed(0)}%</span> · {(CB_LLTV * 100).toFixed(0)}%
                </span>
              </div>
            </div>
            <span className={styles.editHint}>Read it from your Coinbase Loan Center, then save.</span>
            <NumberInput label="CB loan balance" value={draftBal} onChange={setDraftBal} prefix="$" min={0} step={100} save="live" />
            {asOfLine !== null && (
              <span className={isStale(cbLoanBalanceAsOf) ? styles.freshStale : styles.fresh}>{asOfLine}</span>
            )}
            {morphoRate.borrowApy !== null ? (
              <>
                <span className={styles.editHint}>
                  Morpho cbBTC/USDC (Base), {MORPHO_WINDOW.words}: {morphoRate.borrowApy.toFixed(2)}% ·
                  {' '}{ALL_IN} {cbNetApr(morphoRate.borrowApy)!.toFixed(2)}% with Coinbase's
                  {' '}{CB_PLATFORM_FEE_PCT}% platform fee
                </span>
                {/* ⚠ Compare against the ALL-IN rate, not the market rate. Comparing the raw Morpho
                    number to a correctly-set cbAprPct differs by the 1.5pt fee ALWAYS, so this warning
                    fired permanently and the "use this" button then seeded the understated figure —
                    the same defect the Almanac faces had. The old copy ("Coinbase may add a margin")
                    was guessing at exactly this fee; it is now named and applied. */}
                {Math.abs(cbNetApr(morphoRate.borrowApy)! - cbAprPct) > 1 && (
                  <span className={styles.editHint}>
                    Your APR differs from Morpho's {MORPHO_WINDOW.words}, {ALL_IN}.{' '}
                    <button
                      className={styles.editLink}
                      onClick={() => setCbAprPct(Number(cbNetApr(morphoRate.borrowApy)!.toFixed(2)))}
                    >
                      Use {cbNetApr(morphoRate.borrowApy)!.toFixed(2)}%
                    </button>
                  </span>
                )}
              </>
            ) : (
              <span className={styles.editHint}>
                {morphoLoading ? 'checking Morpho rate…' : 'Morpho market rate unavailable'}
              </span>
            )}
            <div className={styles.editBtns}>
              <button className={styles.saveBtn} onClick={saveReanchor}>Save — anchors to today</button>
              <button className={styles.cancelBtn} onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
      ) : (
        <div className={styles.setupCard}>
          <span className={styles.setupTitle}>COINBASE LOAN</span>
          <span className={styles.setupHint}>
            Track a Coinbase/Morpho loan to watch your liquidation cushion here.
          </span>
          <button className={styles.setupBtn} onClick={() => setHasCbLoan(true)}>
            Set up CB monitoring
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
