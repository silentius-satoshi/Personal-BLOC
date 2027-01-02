import { useSyncExternalStore } from 'react';
import { monthsNotIn, onMonthsNotIn } from '../../lib/nostr/journalState';
import { useSeenAsViewer } from '../Almanac/seenAsViewer';
import styles from './MonthsNotIn.module.css';

/** A month's name. (The page of the entries with no date has none: `UNDATED_KEY`.) */
const nameOf = (month: string): string => { const [y, m] = month.split('-').map(Number); return m ? new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : 'part of the journal'; };
/** The words, for the months still awaited: null when all are in. */
export function monthsNotInWords(months: readonly string[]): string | null {
  if (!months.length) return null;
  const who = months.length === 1 ? `${nameOf(months[0])} isn't` : months.length === 2 ? `${nameOf(months[0])} and ${nameOf(months[1])} aren't` : `${months.length} months aren't`;
  return `${who[0].toUpperCase()}${who.slice(1)} all here yet. Totals and balances may be off until ${months.length === 1 ? 'it comes' : 'they come'} in.`;
}

/** Batch 7 — a weak line brought the journal's list, and not every month it names: one quiet line on the owner's screens that add the journal up (the
 *  Dashboard, both Journal pages, the Ledger), for as long as it is so. The journal is his: no viewer has the line, nor his "Preview as viewer". */
export function MonthsNotIn() {
  const words = monthsNotInWords(useSyncExternalStore(onMonthsNotIn, monthsNotIn, monthsNotIn)), seenAsViewer = useSeenAsViewer();
  return words && !seenAsViewer ? <p className={styles.line} role="status">{words}</p> : null;
}
