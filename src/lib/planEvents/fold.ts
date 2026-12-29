// Phase 4b — plan-events pure core: fold + union. Design authority: phase-4a-plan-events-design-lock §5/§9.
// Pure, node-testable, no store/runtime dependency (types only).
import type { PlanEvent, PlanState } from './types';

// Deterministic total order: ts ascending, id string-compare as the tie-break (the dayLog discipline).
const byTsThenId = (a: PlanEvent, b: PlanEvent): number =>
  (a.ts - b.ts) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * 5c (BL74, call 3) — `removedViewers`, what is never to be used again, only GROWS: every event of it counts, all they say
 * together, and not the last alone. It holds a key that was replaced; and of a viewer removed, their key and their number, so
 * that a new key another device had given them is out too. The list itself (`viewers`) is saved whole, and the last save wins: a
 * device that had not heard of a removal could bring the viewer back. Compaction keeps an event that still adds (compact.ts).
 */
export const joinKeys = (a: readonly string[], b: readonly string[]): string[] => [...new Set([...a, ...b])].sort();

/**
 * Batch 3 (D5) — the words a restore's Undo took back, and nothing else: its mark (`by: 'none'`) names each by its time and its own mark
 * (`of`: the tail of the id — two words can share a time: a backup's copy and the same word typed on the backup's own phone, which
 * stands). By its time alone where a mark names none: the one said just before it. Of its own field only: a mark can never take back a
 * viewer's removal. Read from the newest, so that a mark which was taken back itself (a restored backup's) names nothing. An app's note that
 * only repeats such a word names it too, and goes with it: whichever was heard first, and when the word itself is tidied away.
 */
export const namesOf = (mark: { ts: number; of?: string[] }): string[] => mark.of ?? [`${mark.ts - 1}`];
/** A time a word or an entry can have: a whole number of ms, less than fifty years from now. What is said next is said past it, so the bound moves with the
 *  clock: past a time just short of a fixed one, this device's own next backup would be refused (validatePlanBackup). */
export const wholeMs = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < Date.now() + 50 * 365 * 24 * 60 * 60 * 1000;
/** How many a note names, at most: the word it repeats, and one more for each backup that one came through (balances' wordsOwed; a file's: validatePlanBackup). */
export const MAX_NOTE_NAMES = 50;
export function takenBack(events: readonly PlanEvent[]): ReadonlySet<PlanEvent> {
  const back = new Set<PlanEvent>(), named = new Set<string>();
  if (!events.some((e) => e.by === 'none')) return back;
  for (const e of [...events].sort(byTsThenId).reverse()) {
    const name = `${e.field}-${e.ts}`;
    if (named.has(name) || named.has(e.id)) back.add(e);
    else if (e.by === 'none') for (const word of namesOf(e)) named.add(`${e.field}-${word}`);
  }
  for (const e of events) if (e.by === 'reading' && e.of?.some((word) => named.has(`${e.field}-${word}`) || named.has(`${e.field}-${word.split('-')[0]}`))) back.add(e);
  return back;
}

/**
 * Fold an event log to the latest value per field. Sort (ts, id), take the last event per field — but for `removedViewers`,
 * which grows (joinKeys). A viewer whose key or number is there is not in the list, whichever list was saved last.
 * ABSENT fields are ABSENT from the output — fold never seeds defaults (that is the store's seed layer).
 * A set-to-empty event (viewers=[], blocStatementMinimum=null) DOES appear in the output (§6). Pure; the
 * input is not mutated. Values are `unknown` (the type authority is the 4c emit layer), assigned via a
 * Record cast. Batch 3: what a restore's Undo took back is not said, and its mark says its figure only where nothing else does.
 */
export function foldPlanEvents(events: PlanEvent[]): Partial<PlanState> {
  const back = takenBack(events), said = new Set<string>();
  const sorted = events.filter((e) => !back.has(e)).sort(byTsThenId);
  const out: Record<string, unknown> = {};
  for (const e of sorted) {   // ascending order → last write per field wins
    if (e.by !== 'none') said.add(e.field); else if (said.has(e.field)) continue;
    out[e.field] = e.field === 'removedViewers' ? joinKeys((out.removedViewers as string[] | undefined) ?? [], e.value as string[]) : e.value;
  }
  const { viewers, removedViewers } = out as Partial<PlanState>;
  if (viewers && removedViewers) out.viewers = viewers.filter((v) => !removedViewers.includes(v.pubkeyHex) && !removedViewers.includes(`${v.index}`));
  return out as Partial<PlanState>;
}

/**
 * Union two logs by id. Append-only means ids are unique by construction, so a duplicated id is a self-pull
 * echo of the IDENTICAL event → keep the first (deliberately UNLIKE mergeRecords' higher-ts-wins, which
 * exists because dayLog events are edited in place; plan events are never edited — a new value is a new
 * event with a new id). Deterministic (ts, id) sorted output. Pure.
 */
export function unionPlanEvents(a: PlanEvent[], b: PlanEvent[]): PlanEvent[] {
  const byId = new Map<string, PlanEvent>();
  for (const e of a) if (!byId.has(e.id)) byId.set(e.id, e);
  for (const e of b) if (!byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()].sort(byTsThenId);
}
