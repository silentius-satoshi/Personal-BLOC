import { followLive } from '../../lib/appPrice';
import { usePriceKind } from '../../hooks/useShownPrice';
import styles from './PriceBadge.module.css';

/** The badge beside full mode's Bitcoin price (Batch 1b: A5-1, F7) — one for the five panels that show it, the Converter's in the Almanac too: LIVE only while the
 *  price is live (`lib/shownPrice.ts`), amber otherwise. A tap follows the market again, from the last price heard. */
const FACE = {
  live:  { word: 'LIVE',     title: 'Live price' },
  heard: { word: 'Not live', title: 'Not live right now' },
  typed: { word: 'Manual',   title: 'Manual price — click to restore live' },
  none:  { word: 'Not live', title: 'No price yet' },
};

export function PriceBadge() {
  const kind = usePriceKind();
  return (
    <button type="button" className={`${styles.badge} ${kind === 'live' ? styles.live : ''}`} onClick={followLive} disabled={kind === 'none'} title={FACE[kind].title} data-price-badge="">
      {FACE[kind].word}
    </button>
  );
}
