// Batch 3 — the two plan events a dated figure's word becomes: the figure and its date at one time, under one mark (they can never tear). Every such word is made
// here, a restored backup's too: its ids are the app's own, never the file's (D1).
import type { PlanEvent, PlanField } from '../lib/planEvents/types';
import { makePlanEventId, nextPlanEventTs } from '../lib/planEvents/genesis';
import { compactPlanEvents } from '../lib/planEvents/compact';
import { getDeviceTag } from '../lib/nostr/deviceTag';
import { asOfField, type DatedWord } from '../simulation/balances';

/** The events of these words, to go on this log: a word with no time of its own is said now, past every word the log holds of its figure. */
export function eventsOf(log: readonly PlanEvent[], words: readonly DatedWord[]): PlanEvent[] {
  const last: Record<string, number> = {};
  return words.flatMap((w) => {
    const before = last[w.figure] ?? log.reduce((m, e) => (e.field === w.figure || e.field === asOfField(w.figure) ? Math.max(m, e.ts) : m), 0);
    const ts = w.ts ?? nextPlanEventTs(before), rand = Math.random(), { by, file, of, mark } = w;
    last[w.figure] = Math.max(before, ts);
    return ([[w.figure, w.value], [asOfField(w.figure), w.date]] as [PlanField, unknown][]).map(([field, value]): PlanEvent => ({
      id: mark ? `${field}-${ts}-${mark}` : makePlanEventId(field, ts, () => rand), ts, device: file ? 'backup' : getDeviceTag(), kind: 'set', field, value, ...(by ? { by } : {}), ...(file ? { file } : {}), ...(of ? { of } : {}) }));
  });
}
export const stampBalances = (log: PlanEvent[], words: readonly DatedWord[]): PlanEvent[] =>
  (words.length === 0 ? log : compactPlanEvents([...log, ...eventsOf(log, words)], Date.now()));
