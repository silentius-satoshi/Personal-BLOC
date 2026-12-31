import { useStore } from '../../store/useStore';
import { usePriceKind } from '../../hooks/useShownPrice';
import { PriceBadge } from '../ui/PriceBadge';
import { SavedPriceAge } from '../ui/SavedPriceAge';
import { NumberInput } from '../ui/NumberInput';
import { accruedCbBalance } from '../../simulation/cbMetrics';
import { cbBalanceAsOfLine, cbFieldStart, cbLiqPriceLine } from './cbLoanCards';
import styles from './CoinbaseLoanSidebar.module.css';

export function CoinbaseLoanSidebar() {
  const btcPrice         = useStore((s) => s.btcPrice);
  const setBtcPrice      = useStore((s) => s.setBtcPrice);
  const setBtcPriceMode  = useStore((s) => s.setBtcPriceMode);
  const cbLoanBalance    = useStore((s) => s.cbLoanBalance);
  const cbCollateralBtc  = useStore((s) => s.cbCollateralBtc);
  const cbAprPct         = useStore((s) => s.cbAprPct);
  const cbLoanBalanceAsOf = useStore((s) => s.cbLoanBalanceAsOf);
  const setCbLoanBalance    = useStore((s) => s.setCbLoanBalance);
  const setCbCollateralBtc  = useStore((s) => s.setCbCollateralBtc);
  const setCbAprPct         = useStore((s) => s.setCbAprPct);

  const owedToday = accruedCbBalance(cbLoanBalance, cbAprPct, cbLoanBalanceAsOf);   // CB-FIELDS — interest in, as every screen shows it
  const asOfLine  = cbBalanceAsOfLine(cbLoanBalanceAsOf);
  const liqLine   = cbLiqPriceLine(owedToday, cbCollateralBtc);

  const live = usePriceKind() === 'live';

  return (
    <div className={styles.sidebar}>
      <div className={styles.section}>
        <div className={styles.btcPriceLabelRow}>
          <span className={styles.label}>BTC PRICE</span>
          <PriceBadge />
        </div>
        <NumberInput
          value={btcPrice}
          onChange={(v) => { setBtcPrice(v); setBtcPriceMode('manual'); }}
          min={1000}
          max={5000000}
          step={1000}
          prefix="$"
          save="leave"
        />
        {live && <div className={styles.note}>Live — just updated</div>}
        <SavedPriceAge className={styles.note} />
      </div>

      <div className={styles.divider} />

      <div className={styles.sectionLabel}>COINBASE LOAN</div>

      <div className={styles.section}>
        <span className={styles.label}>LOAN BALANCE</span>
        <NumberInput
          value={cbFieldStart(cbLoanBalance, cbAprPct, cbLoanBalanceAsOf)}
          onChange={setCbLoanBalance}
          prefix="$"
          min={0}
          step={500}
          save="button"
        />
        {asOfLine && <p className={styles.hint}>{asOfLine}</p>}
      </div>

      <div className={styles.section}>
        <span className={styles.label}>BTC COLLATERAL</span>
        <NumberInput
          value={cbCollateralBtc}
          onChange={setCbCollateralBtc}
          suffix=" BTC"
          decimals={5}
          min={0.001}
          step={0.00001}
          save="button"
        />
        {liqLine && <p className={styles.hint}>{liqLine}</p>}
      </div>

      <div className={styles.section}>
        <span className={styles.label}>APR %</span>
        <NumberInput
          value={cbAprPct}
          onChange={setCbAprPct}
          suffix="%"
          decimals={2}
          min={0}
          step={0.01}
          save="leave"
        />
        <p className={styles.hint}>Variable — Morpho market rate</p>
      </div>

      <div className={styles.divider} />

      <div className={styles.riskNote}>
        <div className={styles.riskRow}>
          <span className={styles.riskLabel}>LIQUIDATION</span>
          <span className={styles.riskValue}>86% LLTV · instant</span>
        </div>
        <div className={styles.riskRow}>
          <span className={styles.riskLabel}>GRACE PERIOD</span>
          <span className={styles.riskValue}>None · self-monitor</span>
        </div>
        <div className={styles.riskRow}>
          <span className={styles.riskLabel}>PENALTY</span>
          <span className={styles.riskValue}>4.38% on liquidated amount</span>
        </div>
      </div>
    </div>
  );
}
