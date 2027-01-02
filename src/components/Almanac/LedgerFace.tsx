import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/useStore';
import {
  buildLedgerCsv, coldMovedOf, hasColdColumn, coldTotals, coldFootnote, fmtColdBtc, COLD_EPS, PAYDOWN_DAGGER_NOTE,
} from '../../lib/ledgerCsv';
import { CB_LLTV } from '../../simulation/runCoinbaseLoan';
import { cbBarLevel } from '../../simulation/cbMetrics';
import { deriveSafetyView, selectSafetyViewInputs, LEVEL_COLOR } from '../../simulation/safetyView';
import { todayLocalISO, fmtLtvPct } from '../../utils/format';
import { MonthsNotIn } from '../Entry/MonthsNotIn';
import { useSeenAsViewer } from './seenAsViewer';
import styles from './LedgerFace.module.css';

/**
 * Almanac Ledger face (M-L1) — a READ-ONLY accounting table of the owner's `monthlyLog` + CSV export.
 * WRITES NOTHING (the "one Ledger writes actuals" invariant is the Daily surface, not this view).
 * Data-presence gated by AlmanacView (`ledgerFaceAvailable`) → mounts only with ≥1 logged month.
 *
 * Ink hierarchy (spec): flow columns --text-primary, stock columns --text-secondary, the ₿ prefix is
 * the only ornament. Strike LTV is zone-colored by fixed thresholds (Strike-only); CB LTV is colored by
 * the app's SHARED CB gauge logic (cbBarLevel + LEVEL_COLOR) so it matches the SafetyDashboard exactly.
 * "Strike col" is RECORDED (optional) — an unrecorded month shows "—", never 0. "→ Cold" is COMPUTED from the dayLog
 * (coldMovedByMonth), shown when none is logged or a month is placed (BL49): a quiet month "—", the total ₿0.00000.
 * Its total stays row-scoped (it foots); cold movement in months with NO row is disclosed in a ‡ footnote (coldTotals /
 * coldFootnote).
 * BL48 — a trusted viewer reads the owner's table: his months from the snapshot, "→ Cold" from the owner's cold moves
 * (`coldMovedOf`); no Copy or Download for a viewer (V5 A).
 */

// Strike LTV zone thresholds (Strike-only — NOT applied to CB). green < 10%, amber 10–13%, red > 13%.
const LTV_AMBER_AT = 0.10;
const LTV_RED_AT = 0.13;
// The Strike micro-meter fills to the 15% operating ceiling; the CB meter fills to CB_LLTV (0.86).
const STRIKE_METER_CEIL = 0.15;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const fmtUsd0 = (n: number): string => Math.round(n).toLocaleString();
const fmtBtc = (n: number): string => n.toFixed(5);
/** Single app-wide LTV formatter — a local copy is how a surface keeps printing "Infinity%". */
const fmtPct = fmtLtvPct;

/** A ₿ figure, or "—" when the month never recorded it (MonthlyLogEntry.btcHeld is optional — never shown as 0). */
function btcOrDash(n: number | undefined) {
  return n != null ? <><span className={styles.btcPre}>₿</span>{fmtBtc(n)}</> : '—';
}

/** A → Cold figure: "—" for none or float residue (< COLD_EPS), else satoshi-honest (fmtColdBtc — never "0.00000"). */
function coldCell(n: number | undefined) {
  return n == null || Math.abs(n) < COLD_EPS ? '—' : <><span className={styles.btcPre}>₿</span>{fmtColdBtc(n)}</>;
}

function strikeZoneColor(ltv: number): string {
  if (ltv > LTV_RED_AT) return 'var(--red)';
  if (ltv >= LTV_AMBER_AT) return 'var(--amber)';
  return 'var(--green)';
}

export default function LedgerFace() {
  const monthlyLog = useStore((s) => s.monthlyLog);
  const dayLog = useStore((s) => s.dayLog);
  const advisorStartDate = useStore((s) => s.advisorStartDate);
  const viewerMode = useStore((s) => s.viewerMode);   // the device's own copy of the months (`coldMovedOf`): data
  const viewerColdMovedByMonth = useStore((s) => s.viewerColdMovedByMonth);
  const seenAsViewer = useSeenAsViewer();   // BL50 — the copies' gate, and the Mining column's (below)
  const hasCbLoan = useStore((s) => s.hasCbLoan);
  // BL48 (F1) — the Mining column draws with this device's own switch (Settings → Customize, which a viewer doesn't
  // get): never on a viewer's Ledger — and, BL50, never in the owner's trusted preview, whatever his own switch says.
  const showMining = useStore((s) => s.showMiningInLog) && !seenAsViewer;
  const cbLtvTriggerPct = useStore((s) => s.cbLtvTriggerPct);
  // CB cell coloring reuses the live CB gauge boundary — cbLiqFrac from the same derivation SafetyDashboard uses.
  const cbLiqFrac = deriveSafetyView(useStore(useShallow(selectSafetyViewInputs))).cbLiqFrac;

  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'err'>('idle');

  const rows = useMemo(() => [...monthlyLog].sort((a, b) => a.month - b.month), [monthlyLog]);
  // → Cold — net BTC into cold per month, computed from the dayLog (never stored; see coldMovedByMonth) — or, on a
  // trusted viewer's device, the owner's, from his snapshot (BL48 — `coldMovedOf`, the one rule).
  const coldByMonth = useMemo(
    () => coldMovedOf({ viewerMode, viewerColdMovedByMonth, dayLog, advisorStartDate }),
    [viewerMode, viewerColdMovedByMonth, dayLog, advisorStartDate],
  );
  const showCold = hasColdColumn(coldByMonth);   // BL49 — none logged, or a month this device can place
  const csv = useMemo(
    () => buildLedgerCsv(monthlyLog, { hasCbLoan, showMining, coldByMonth }),
    [monthlyLog, hasCbLoan, showMining, coldByMonth],
  );

  const cbZoneColor = (cbLtv: number): string => LEVEL_COLOR[cbBarLevel(cbLtv, cbLtvTriggerPct, cbLiqFrac)];

  async function copyCsv() {
    try {
      await navigator.clipboard.writeText(csv);
      setCopyState('ok');
    } catch {
      setCopyState('err');
    }
    setTimeout(() => setCopyState('idle'), 2000);
  }

  // Blob + <a download> — mirrors downloadPlanBackup. NOTE: iOS-PWA standalone can open-instead-of-save;
  // Copy CSV is the always-present reliable fallback there.
  function downloadCsv() {
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `personal-bloc-ledger-${todayLocalISO()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const colCount = 7 + (showCold ? 1 : 0) + (hasCbLoan ? 2 : 0) + (showMining ? 1 : 0);
  const anyNote = rows.some((e) => e.ndpPaid != null || e.strikeMinPaid != null);

  // Totals — FLOWS are SUMMED (income/paydown/btcBought/→ Cold/miningSats accumulate over the period);
  // STOCKS SHOW LATEST (balances/collateral/LTVs are point-in-time, so the last month's value stands).
  const latest = rows[rows.length - 1];
  const totIncome = rows.reduce((s, e) => s + e.income, 0);
  const totPaydown = rows.reduce((s, e) => s + e.paydown, 0);
  const totBought = rows.reduce((s, e) => s + e.btcBought, 0);
  const totMining = rows.reduce((s, e) => s + (e.miningSats ?? 0), 0);

  // → Cold — the total is ROW-SCOPED (it foots against the cells above); movement in months with no row is disclosed.
  const { logged: totCold, unlogged: unloggedCold } = useMemo(() => coldTotals(rows, coldByMonth), [rows, coldByMonth]);
  const coldNote = coldFootnote(unloggedCold, showCold);

  const copyLabel = copyState === 'ok' ? 'Copied ✓' : copyState === 'err' ? 'Copy failed' : 'Copy CSV';

  return (
    <div className={styles.face}>
      <div className={styles.head}>
        <div className={styles.title}>Ledger</div>
        <div className={styles.framing}>Your logged months, top to bottom.</div>
      </div>

      {/* BL48 (V5 A) — no copy or download for a viewer: when his access ends the app wipes the owner's figures from his
          device, but not a file he saved. */}
      {!seenAsViewer && (
        <div className={styles.actions}>
          <button type="button" className={styles.actionBtn} onClick={copyCsv}>{copyLabel}</button>
          <button type="button" className={styles.actionBtn} onClick={downloadCsv}>Download .csv</button>
        </div>
      )}
      <MonthsNotIn />

      {rows.length === 0 ? (
        <div className={styles.empty}>No months logged yet.</div>
      ) : (
        <>
        {/* The wide table scrolls horizontally in its own overflow container (no face-pager to
            arbitrate against since face switching is tap-only). */}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={`${styles.th} ${styles.moCell}`}>Mo</th>
                <th className={styles.th}>Income→BTC</th>
                <th className={styles.th}>Paydown</th>
                <th className={styles.th}>BTC bought</th>
                <th className={styles.th}>Strike bal</th>
                <th className={styles.th}>Strike col</th>
                {showCold && <th className={styles.th}>→ Cold</th>}
                <th className={styles.th}>Strike LTV</th>
                {hasCbLoan && <th className={styles.th}>CB bal</th>}
                {hasCbLoan && <th className={styles.th}>CB LTV</th>}
                {showMining && <th className={styles.th}>Mining</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((e, i) => {
                const rowNote = e.ndpPaid != null || e.strikeMinPaid != null;
                const sc = strikeZoneColor(e.strikeLtv);
                return (
                  <tr
                    key={e.month}
                    className={e.confirmed === false ? styles.rowReview : undefined}
                    style={{ animationDelay: `${i * 15}ms` }}
                  >
                    <td className={`${styles.td} ${styles.moCell} ${e.provisional ? styles.moProvisional : ''}`}>
                      {e.month}
                    </td>
                    <td className={`${styles.td} ${styles.flow}`}>{fmtUsd0(e.income)}</td>
                    <td className={`${styles.td} ${styles.flow}`}>
                      {fmtUsd0(e.paydown)}
                      {rowNote && <sup className={styles.note}>†</sup>}
                    </td>
                    <td className={`${styles.td} ${styles.flow}`}>
                      <span className={styles.btcPre}>₿</span>{fmtBtc(e.btcBought)}
                    </td>
                    <td className={`${styles.td} ${styles.stock}`}>{fmtUsd0(e.strikeBal)}</td>
                    <td className={`${styles.td} ${styles.stock}`}>{btcOrDash(e.btcHeld)}</td>
                    {showCold && (
                      <td className={`${styles.td} ${styles.flow}`}>{coldCell(coldByMonth?.[e.month])}</td>
                    )}
                    <td className={styles.td}>
                      <div className={styles.ltvCell}>
                        <span style={{ color: sc }}>{fmtPct(e.strikeLtv)}</span>
                        <span className={styles.meterTrack}>
                          <span
                            className={styles.meterFill}
                            style={{ width: `${clamp01(e.strikeLtv / STRIKE_METER_CEIL) * 100}%`, background: sc }}
                          />
                        </span>
                      </div>
                    </td>
                    {hasCbLoan && (
                      <td className={`${styles.td} ${styles.stock}`}>{e.cbBal != null ? fmtUsd0(e.cbBal) : '—'}</td>
                    )}
                    {hasCbLoan && (
                      <td className={styles.td}>
                        {e.cbLtv != null ? (
                          <div className={styles.ltvCell}>
                            <span style={{ color: cbZoneColor(e.cbLtv) }}>{fmtPct(e.cbLtv)}</span>
                            <span className={styles.meterTrack}>
                              <span
                                className={styles.meterFill}
                                style={{ width: `${clamp01(e.cbLtv / CB_LLTV) * 100}%`, background: cbZoneColor(e.cbLtv) }}
                              />
                            </span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                    {showMining && (
                      <td className={`${styles.td} ${styles.stock}`}>
                        {e.miningSats != null ? e.miningSats.toLocaleString() : '—'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              {/* Double hairline — the accounting close (two 1px --line rules, 3px apart). */}
              <tr className={styles.closeRule}>
                <td colSpan={colCount} />
              </tr>
              <tr>
                <td className={`${styles.totalTd} ${styles.moCell} ${styles.totalLabel}`}>Total</td>
                <td className={styles.totalTd}>{fmtUsd0(totIncome)}</td>
                <td className={styles.totalTd}>{fmtUsd0(totPaydown)}</td>
                <td className={styles.totalTd}><span className={styles.btcPre}>₿</span>{fmtBtc(totBought)}</td>
                <td className={styles.totalTd}>{fmtUsd0(latest.strikeBal)}</td>
                <td className={styles.totalTd}>{btcOrDash(latest.btcHeld)}</td>
                {showCold && (
                  <td className={styles.totalTd}>
                    {/* Always a number — a column that nets to zero totals ₿0.00000, never "—" (totCold is snapped). */}
                    <span className={styles.btcPre}>₿</span>{fmtColdBtc(totCold)}
                    {coldNote && <sup className={styles.note}>‡</sup>}
                  </td>
                )}
                <td className={styles.totalTd}>{fmtPct(latest.strikeLtv)}</td>
                {hasCbLoan && <td className={styles.totalTd}>{latest.cbBal != null ? fmtUsd0(latest.cbBal) : '—'}</td>}
                {hasCbLoan && <td className={styles.totalTd}>{latest.cbLtv != null ? fmtPct(latest.cbLtv) : '—'}</td>}
                {showMining && <td className={styles.totalTd}>{totMining.toLocaleString()}</td>}
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Footnote sits OUTSIDE .tableWrap so the horizontal scrollbar can't overlay it (P3.1 fix). */}
        {anyNote && (
          <div className={styles.footnote}>{PAYDOWN_DAGGER_NOTE}</div>
        )}
        {coldNote && <div className={styles.footnote}>{coldNote}</div>}
        </>
      )}
    </div>
  );
}
