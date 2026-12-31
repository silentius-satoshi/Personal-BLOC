import { useStore } from '../../store/useStore';
import { useNow } from '../../hooks/useClock';
import { EXAMPLE_PRICE, oldPriceWord } from '../../lib/shownPrice';

/** Beside the saved price on the screens that stand on it — THIS MONTH, the Advisor and CB Loan tabs (Batch 1b): its time, once it is more than 15 minutes old;
 *  that it is an example, where none was ever heard. A typed price is said elsewhere on each. Its own clock, so nothing else is drawn again. */
export function SavedPriceAge({ className }: { className: string }) {
  const now = useNow(60_000);
  const at = useStore((s) => s.btcPriceUpdatedAt);
  const typed = useStore((s) => s.btcPriceMode === 'manual');
  const word = typed ? null : at === null ? EXAMPLE_PRICE : oldPriceWord(at, now);
  return word === null ? null : <span className={className} data-testid="saved-price-age">{word}</span>;
}
