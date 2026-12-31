import { useStore } from '../../store/useStore';
import { PriceBadge } from '../ui/PriceBadge';
import { fmtUSD } from '../../utils/format';
import { SATS_PER_BTC, fmtUsdLocal } from './converterView';
import styles from './ConverterSidebar.module.css';

// The rates table moved under the converter, into ConverterMain (spec pbloc-spec-sats-rates-v1).
export function ConverterSidebar() {
  const btcPrice             = useStore((s) => s.btcPrice);

  const satsPerDollar = btcPrice > 0 ? SATS_PER_BTC / btcPrice : null;

  return (
    <div className={styles.panel}>
      <div className={styles.sectionHeader}>Sats Per Dollar</div>

      <div className={styles.stat}>
        <div className={styles.statLabel}>1 USD =</div>
        <div className={styles.statValue}>
          {satsPerDollar != null ? `丰 ${Math.round(satsPerDollar).toLocaleString()} sats` : '—'}
        </div>
      </div>

      <hr className={styles.divider} />

      <div className={styles.sectionHeader}>Bitcoin Price</div>

      <div className={styles.stat}>
        <div className={styles.statLabel}>Current Price</div>
        <div className={styles.statValue}>
          {fmtUSD(btcPrice)}
          {' '}
          <PriceBadge />
        </div>
      </div>

      <hr className={styles.divider} />

      <div className={styles.sectionHeader}>Key Equivalences</div>

      {[1, 10, 100, 1_000].map((dollars) => (
        <div key={dollars} className={styles.stat}>
          <div className={styles.statLabel}>${dollars.toLocaleString()}</div>
          <div className={styles.statValue}>
            {btcPrice > 0
              ? `丰 ${Math.round((dollars / btcPrice) * SATS_PER_BTC).toLocaleString()} sats`
              : '—'}
          </div>
        </div>
      ))}

      {[1, 1_000].map((sats) => (
        <div key={sats} className={styles.stat}>
          <div className={styles.statLabel}>{sats.toLocaleString()} {sats === 1 ? 'sat' : 'sats'}</div>
          <div className={styles.statValue}>
            {btcPrice > 0 ? fmtUsdLocal((sats / SATS_PER_BTC) * btcPrice) : '—'}
          </div>
        </div>
      ))}

      <hr className={styles.divider} />

      <div className={styles.sectionHeader}>What is a Satoshi?</div>

      <div className={styles.note}>
        A satoshi (sat) is the smallest unit of Bitcoin.<br />
        1 BTC = 100,000,000 sats.<br />
        Named after Bitcoin's creator, Satoshi Nakamoto.
      </div>
    </div>
  );
}
