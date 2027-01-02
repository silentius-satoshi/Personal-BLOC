import type { MonthlyLogEntry, DayEvent } from './types';
import { canonicalJson } from '../utils/canonicalJson';

export interface RecordsState {
  entries:   MonthlyLogEntry[];
  deletions: Record<number, number>;   // month → deletedAt (Unix ms); tombstones for synced deletes
  // Daily Mode P3 — the granular journal rides the SAME records:v1 channel as entries.
  dayLog:          DayEvent[];
  dayLogDeletions: Record<string, number>;   // event id → deletedAt (Unix ms); tombstones for synced dayLog deletes
}

/**
 * A deletion's note is kept for good (Batch 7): the newest 400 of each kind, however old, and beside them any younger than 90 days — until then all went at 90 days, and an
 * entry came back, its balance with it, from a device put away for longer (the hunt's B4). By count, not by the clock: of the same notes every device keeps the same ones,
 * so two that agree on the journal agree on its list too, and neither sends it back to the other. 400 are 21 KB of the list's 40.
 */
export const NOTES_KEPT = 400;
const NOTE_YOUNG_MS = 90 * 24 * 60 * 60 * 1000;   // 90 days
/** One that an app from before Batch 7 would have dropped by now. */
export const isOldNote = (at: number, now: number): boolean => at < now - NOTE_YOUNG_MS;
function keptNotes<K extends string | number>(notes: Record<K, number>, now: number): Record<K, number> {
  const all = Object.entries(notes) as [string, number][];
  if (all.length <= NOTES_KEPT) return notes;
  all.sort(([a, s], [b, t]) => t - s || (a < b ? -1 : 1));
  return Object.fromEntries(all.filter(([, at], i) => i < NOTES_KEPT || !isOldNote(at, now))) as Record<K, number>;
}

/** Of two copies under one stamp (two devices whose clocks ran behind an entry both write the stamp after it), which one stands: decided by what they say, so it is the same one on
 *  every device, whichever came first. Kept each its own, the two sent the journal back and forth. */
export function standsOver(a: object, b: object): boolean {
  return JSON.stringify(a) !== JSON.stringify(b) && canonicalJson(a) > canonicalJson(b);
}

/** A3-6 — the journal's version clock never steps back: a stamp written over an entry (an edit, a delete, an undo, a
 *  month's write, its delete) is at least one past every stamp it supersedes — the plan's guard (`nextPlanEventTs`) —
 *  so a device whose clock runs behind still writes the newest copy, and its delete, correction or sign-off holds. */
export const nextJournalStamp = (...superseded: Array<number | undefined>): number =>
  Math.max(Date.now(), ...superseded.map((t) => (t ?? 0) + 1));

export const entryTs = (e: MonthlyLogEntry): number => e.updatedAt ?? e.loggedAt ?? 0;   // 5b: exported for unionParts

/**
 * Deterministic merge of two records states across BOTH collections. Months: union by month; the newer
 * entry (updatedAt, falling back to loggedAt) wins; a deletion tombstone newer than the winning entry
 * deletes the month; an entry newer than the tombstone survives (re-log) and drops it. DayLog (P3):
 * union by event id; the higher-ts event wins (edits replace in place); a tombstone strictly newer than
 * the event suppresses it; an event at/after its tombstone survives (edit-after-delete) and drops it.
 * Both maps keep their newest notes (`keptNotes`). Idempotent — applying any fetched state is always safe.
 * `byContent` (the sync's, Batch 7) — of two copies under one stamp the same one stands on every device (`standsOver`); a restore keeps
 * the device's own.
 *
 * CONTRACT: dayLog `ts` is the merge version clock — dayLog edits MUST carry a fresh ts (updateDayEvent
 * bumps it with nextJournalStamp — past the copy it replaces, A3-6); a preserved-ts edit ties with the stale remote copy
 * by what the two say (a restore: tie → local).
 */
export function mergeRecords(
  local: RecordsState,
  remote: RecordsState,
  opts: { preferLocalOnTie: boolean; byContent?: true },
): RecordsState {
  const now = Date.now();

  // --- monthlyLog (entries) merge — UNCHANGED from P2a ---
  // JSON-parsed deletions keys are strings while entry months are numbers — coerce the union.
  const months = new Set<number>();
  for (const e of local.entries)  months.add(e.month);
  for (const e of remote.entries) months.add(e.month);
  for (const k of Object.keys(local.deletions))  months.add(Number(k));
  for (const k of Object.keys(remote.deletions)) months.add(Number(k));

  const entries: MonthlyLogEntry[] = [];
  const deletions: Record<number, number> = {};

  for (const m of months) {
    const l = local.entries.find((e) => e.month === m);
    const r = remote.entries.find((e) => e.month === m);

    let candidate: MonthlyLogEntry | undefined;
    if (l && r) {
      const lt = entryTs(l), rt = entryTs(r);
      candidate = lt > rt ? l : rt > lt ? r : (opts.byContent ? !standsOver(r, l) : opts.preferLocalOnTie) ? l : r;
    } else {
      candidate = l ?? r;
    }

    const d = Math.max(local.deletions[m] ?? 0, remote.deletions[m] ?? 0);

    if (!candidate) {
      if (d > 0) deletions[m] = d;
    } else if (d > entryTs(candidate)) {
      // Deletion is newer than the surviving entry — month is deleted.
      deletions[m] = d;
    } else {
      // Entry newer than (or untouched by) the tombstone — it survives; drop the tombstone (re-log).
      entries.push(candidate);
    }
  }

  entries.sort((a, b) => a.month - b.month);

  // --- dayLog merge (P3) — union by id, higher ts wins; tombstone suppression (strict >) ---
  const ids = new Set<string>();
  for (const e of local.dayLog)  ids.add(e.id);
  for (const e of remote.dayLog) ids.add(e.id);
  for (const k of Object.keys(local.dayLogDeletions))  ids.add(k);
  for (const k of Object.keys(remote.dayLogDeletions)) ids.add(k);

  const dayLog: DayEvent[] = [];
  const dayLogDeletions: Record<string, number> = {};

  for (const id of ids) {
    const l = local.dayLog.find((e) => e.id === id);
    const r = remote.dayLog.find((e) => e.id === id);

    // Higher ts wins (edit replaces in place); exact tie → by what they say, or (a restore) local.
    const candidate: DayEvent | undefined = l && r ? (r.ts > l.ts || (opts.byContent && r.ts === l.ts && standsOver(r, l)) ? r : l) : (l ?? r);

    const d = Math.max(local.dayLogDeletions[id] ?? 0, remote.dayLogDeletions[id] ?? 0);

    if (!candidate) {
      if (d > 0) dayLogDeletions[id] = d;
    } else if (d > candidate.ts) {
      // Tombstone strictly newer than the event — suppressed (deleted).
      dayLogDeletions[id] = d;
    } else {
      // Event at/after its tombstone — it survives (edit-after-delete); drop the stale tombstone.
      dayLog.push(candidate);
    }
  }

  // Deterministic, idempotent ordering: ts asc, id tiebreak.
  dayLog.sort((a, b) => (a.ts - b.ts) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return { entries, deletions: keptNotes(deletions, now), dayLog, dayLogDeletions: keptNotes(dayLogDeletions, now) };
}
