import { followLive } from '../../lib/appPrice';
import { usePriceState } from '../../hooks/useShownPrice';
import { fmtUSD } from '../../utils/format';
import styles from './PriceNote.module.css';

/** Batch 1b — under the loans' status where their price needs a word of its own: a typed price, with the way back (the big price above is the market's), or none at all.
 *  A price heard a while ago says so beside the status (`priceWord`). `money` — the screen's own dollars: to the cent on the Journal (BL19). */
export function PriceNote({ money = fmtUSD }: { money?: (n: number) => string }) {
  const { kind, price } = usePriceState();
  if (kind === 'none') return <p className={styles.note} data-testid="price-note">No Bitcoin price yet. Your loan levels need one, and show as soon as it comes.</p>;
  if (kind !== 'typed' || price === null) return null;
  return (
    <p className={styles.note} data-testid="price-note">
      Loan figures use your own price, {money(price)}. <button className={styles.use} onClick={followLive}>Use the live price</button>
    </p>
  );
}
