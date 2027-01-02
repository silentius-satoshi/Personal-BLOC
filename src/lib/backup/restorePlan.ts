// Restore (BL74, call 1; spec `pbloc-spec-restore-v1`) — what restoring a backup does to THIS device, worked out before
// anything is written. PURE and node-tested: the Restore screen's preview and the store's apply both read `planRestore`,
// so the counts a person confirms are the counts that are applied (the apply works them out again on the state as it is
// at the tap, and the screen then shows those).
//
// THE RULES (each pinned in `restorePlan.test.ts`):
//  R1 ADD ONLY — the backup's journal is ADDED to this device's: the journal's own merge (`mergeRecords`, the one a pull
//     runs), with this device as the local side. Nothing this device holds is removed: a "deleted" note in the backup
//     never deletes an entry or a month this device holds (those notes are left out of the merge) — it stays, and the
//     screen says so (`counts.stays`, v1.10): a new phone that signs in first holds what the lost one had deleted offline,
//     and a person who had deleted it there would look for it to be gone. And a month the
//     backup numbers the same but holds for ANOTHER CALENDAR MONTH never replaces this device's. Months are keyed by
//     their number from the plan's start date, so two calendar months under one number come from two start dates.
//     The test is the two entries' own dates, by year and month (`otherCalendarMonth`): two dates in one calendar month
//     are one month, and so are the plan's month for that number with the month before it — the app's writers have
//     dated one month three ways (the 1st, the plan's start day, and before the date fix a day or a whole month EARLY
//     in some time zones). Any other two are two months. "The plan's month" is by the start date in force AFTER the
//     restore, never this device's before it: the first restore makes the two start dates equal, and a rule that read
//     this device's would answer otherwise the second time (measured: start dates one month apart).
//     ⚠ So a file whose plan starts exactly one calendar month after this device's cannot be told from the old
//     writers' early dates: there its newer month replaces this device's — as a sync's merge, which reads no date,
//     always would. (The other way round — this device's plan the later — this device's month stays.)
//  R2 A DELETION HERE HOLDS — an entry deleted in this device's journal after it was last written stays deleted: its
//     "deleted" note is newer than the backup's copy. The note is KEPT whatever its age: the merge drops one past the
//     newest 400 once it is over 90 days old (`NOTES_KEPT`), and the entry would then come back the next time the same
//     file is restored (measured — "twice is once" failed). Where this device holds no note any more, the entry comes
//     back (BL74, call 2: not fixed; the preview says so for an old backup). `deletedHere` lists the backup's copies of what
//     stays deleted: the screen says how many, and offers to bring them back (BL75 — the store then runs the
//     journal's own undo of a delete on each, which stamps it past its note so every device keeps it).
//  R3 SETTINGS ARE THE BACKUP'S — every APPLY_FIELDS key the file carries, as before. Two exceptions: R4, and on a
//     device IN USE the five device-taste prefs (PREFS_FIELDS: the layout, the tabs, the unit, the colours) stay as
//     this device has them — a backup's are an older taste, and its `simpleMode` would swap the shell under the
//     Restore screen itself (on a computer the screen vanished mid-restore: measured). A device NOT in use — no plan
//     loaded and nothing logged — takes them, as before: the backup becomes its plan, every key (its dated figures by R4, as everywhere).
//     ⚠ `planLoaded` is the sync's word (5c): a device with no key never sets it, so "in use" there is its journal. A
//     no-key device with settings typed and nothing logged is a new device to a restore — as before this piece.
//  R4 A DATED FIGURE IS NOT WRITTEN: IT IS WORKED OUT (Batch 3) — the two loans' balances and cold
//     storage. The backup carries what its device last SAID of each (`plan.words`: typed, undone, or a note of what its journal gave), with when. A restore
//     adds those words to this device's log and the backup's entries to its journal, as if the backup's phone had synced one last time; then each balance
//     is what the app's one rule makes of the two (`simulation/balances.ts`: the newest reading that states it, unless one was typed for a later day, or
//     for that day later on), and cold storage is the later word. So a phone restored before its first sync ends as one that signs in first, the same file
//     twice is once, and there is nothing to settle when the others' words come in.
//     A file from before this piece has no words: its figure counts as typed unless a reading of its own journal gives it (`fileWords`), said when the file
//     says (`figureTimes`) or, failing that, at the end of its day. ⚠ THE LIMIT: two of one day are then told apart by that time alone.
//     ⚠ The words are checked before this runs (D1, `validatePlanBackup`), and their ids are never the file's: `fileWords` takes the dated figures' alone.
//     Coinbase's liquidation price is in no restore: the app works it out.
//  R5 UNDO IS THE SETTINGS — `undo` lists each field the restore changes, with its value before and after, in units
//     that go back together (a figure and its date). Journal entries are never part of it: to take one back is to
//     delete it on every device, and this device cannot tell an entry the backup brought back from one the relays hold
//     and had not delivered yet. A record is left (`counts.undoable`) only on a device in use, and never on a
//     signed-in device that had not loaded its plan (5c's `planMissing`): its settings may be the seeds, and an Undo
//     would write them forward. The store keeps the record on that word, and the screen promises the Undo on it.
//     OF A DATED FIGURE IT TAKES BACK THE BACKUP'S WORDS, AND THOSE ALONE (Batch 3, D5; `undoMarks`): a mark in the log names them, and
//     what was typed anywhere else — before them or after, heard of here or not — stands. Nothing is said again. The measure: once
//     every device has synced, each balance is what it would be had the backup's words never come; the entries it added stay. So A
//     BALANCE THE JOURNAL SETS IS LEFT ALONE, and counted (the owner's B, 2026-12-20): the journal keeps the backup's readings.
//
// ⚠ No month is re-rolled here (as on a pull). A month whose entry this device rolled AFTER the backup, and that now
// gains a day entry from the backup, keeps totals that don't count it until its next edit; so does one whose entry is the
// backup's, rolled there without an entry only this device holds (v1.10): `staleMonths` names them, and the screen says
// so. Re-rolling inside a restore would run the roll-up under the backup's start date — the path of the
// 5c incident (`useMonthBucketReconcile`'s header).
// ⚠ THE PROMISE IS CHECKED, not assumed: `counts.lost` counts what this device holds that the result no longer holds
// at its own copy or a newer one. It is 0 on every journal tried (an id held twice — the one way a restore lost an
// entry — is read as its newest copy before the merge); were it ever above 0, the store applies nothing and the
// screen refuses the file.
// ⚠ So a restore does NOT repair a month this device damaged after the backup — rolled under a start date changed by
// mistake, or deleted when its entries were moved out: the newer copy, or the deletion, stays (R1, R2). The start date
// itself comes back with the settings, and the screen says the months may need updating. Before this piece a restore
// did repair them, by replacing the journal — and lost every entry logged since.
import type { DayEvent, MonthlyLogEntry } from '../../simulation/types';
import { mergeRecords, entryTs, type RecordsState } from '../../simulation/mergeRecords';
import { bucketEventToMonth, orderTs, READING_FIGURES } from '../../simulation/logUtils';
import { DATED_FIGURES, everyWord, isBalanceField, markOf, newestReading, settleBalance, wordsOf, wordsOwed, type BalanceFigure, type DatedFigure, type DatedWord } from '../../simulation/balances';
import { foldPlanEvents, namesOf, wholeMs } from '../planEvents/fold';
import { balanceShown, isMonthlyMeaningful } from '../../store/dailyRouting';
import { eventsOf, stampBalances } from '../../store/balanceWords';
import { APPLY_FIELDS, PLAN_EVENT_FIELDS, PREFS_FIELDS } from '../../store/settingsFields';
import { incomingSetting } from '../venueColors';
import { planMissing } from '../nostr/planLoad';
import { realDay } from './validatePlanBackup';
import type { PlanEvent } from '../planEvents/types';
import type { PlanBackup } from './exportPlan';

/** What a restore reads of this device: its journal, whether it holds a plan, and every setting by its key. */
export interface RestoreDevice {
  planLoaded: boolean;
  nostrAuthEnabled?: boolean;   // with viewerMode and planLoaded: is this a signed-in device without its plan (5c)?
  viewerMode?: boolean;
  hasCbLoan?: boolean;          // is the Coinbase loan on here? (`counts.cbLoanOff`)
  advisorStartDate: string;
  monthlyLog: MonthlyLogEntry[];
  deletedMonths: Record<number, number>;
  dayLog: DayEvent[];
  deletedDayEvents: Record<string, number>;
  planEvents: PlanEvent[];      // its plan's log: when each dated figure was last said (R4)
}

export interface RestoreTally {
  broughtBack: number;   // in the backup, not on this device → added
  updated: number;       // on both; the backup's copy is the newer one → it replaces this device's older copy
  already: number;       // on both; this device's copy is the same or newer → nothing changes
  kept: number;          // on this device, not in the backup → stays
  stayDeleted: number;   // in the backup; deleted in this device's journal → stays deleted (R2)
}

export interface RestoreCounts {
  inUse: boolean;                 // this device has loaded a plan, or holds a journal entry or a "deleted" note — else the backup simply becomes its plan
  days: RestoreTally;
  months: RestoreTally & { otherMonth: number };   // otherMonth — the backup's month under a number this device holds for another calendar month: not brought in (R1)
  broughtBackSpan: { from: string; to: string } | null;   // the dates (ISO) of the day entries that come back (gained, or a newer copy), first and last
  settingsChanged: number;        // settings whose value differs after the restore (a figure and its date are one)
  undoable: boolean;              // the restore leaves an Undo record (R5): the screen promises an Undo only then
  undoableAnyway: boolean;        // …and something goes back whatever is brought back with it: a setting that is no balance (an entry brought back can be the reading that sets one)
  startDate: { from: string; to: string } | null;   // the plan's start date, where a device in use gets another
  datedKept: number;              // R4: the dated figures the file carries that this device already shows as they come out
  keptDiffering: string[];        // …of those, the figures (their setting's name) that DIFFER from the backup's — what the preview owes a word for
  fromReadings: number;           // R4: the figures that move, and not to the backup's own: the journal has a newer reading
  balancesSet: boolean;           // R4: a loan's balance or the cold total isn't what this device showed: the last step says to check them
  cbLoanOff: boolean;             // the Coinbase loan is on here and off in the backup: the restore switches it off
  staleMonths: number[];          // months whose stored totals don't count a day entry the restore adds (see the header)
  staleDeleted: number[];         // …of those, the months this device has DELETED: the entry is in no month's totals until the month is next edited
  noOverlap: boolean;             // this device holds entries the backup could have held, and they share none — the file may be another plan's
  deletedSpan: { from: string; to: string } | null;   // the dates (ISO) of the day entries that stay deleted (`days.stayDeleted`), first and last
  stays: { days: number; months: number; span: { from: string; to: string } | null };   // R1 — held here though the backup's journal had DELETED them (a month only where no such entry falls in it): they stay, and the screen says so; `span` — the entries' dates
  lost: number;                   // what this device holds that the result would no longer hold, or hold older — 0, or the restore is refused
  revived: number;                // the deleted entries brought back on the owner's word (0 from planRestore; the store's apply sets it)
  unreadable: number;             // the backup's day entries the journal cannot read (`unreadableEntry`) — 0, or the restore is refused
  reopened: number[];             // months a bring-back took out of their sign-off ([] from planRestore; the store's apply sets it)
  revivedMoved: number;           // how many of the two loans' balances a bring-back's readings set again (0 from planRestore; the store's apply sets it)
  bringBackStopped: boolean;      // the bring-back stopped on an error after the commit (false from planRestore; the store's apply sets it)
}

/** One field of an Undo unit. `before` is absent when the device held no value (it is then left as restored). */
export interface RestoreUndoField { field: string; before?: unknown; after: unknown }

/** R5 — the Undo's record, kept on this device only (the store's `restoreUndo`): what the last restore changed. */
export interface RestoreUndo {
  at: number;               // when the restore ran (ms)
  exportedAt: string;       // the backup's own date
  pubkey: string | null;    // the key this device held — the record is another plan's under any other
  units: RestoreUndoField[][];
  words?: string[];         // Batch 3 — the ids of the words it put in the log on the dated figures. Absent: a restore made before this piece
}

export interface RestorePlan {
  records: RecordsState;                 // this device's journal after the restore
  settings: Record<string, unknown>;     // every setting the restore writes → its value (R3, R4)
  figures: Record<string, unknown>;      // R4 — the dated figures and their dates, as they come out
  log: PlanEvent[];                      // Batch 3 — this device's plan log with the backup's words in it (the settings' own events are the store's to add)
  own: PlanEvent[];                      // …and as it was, its words from before this piece settled: what `log` holds beyond it, the restore brought
  undo: RestoreUndoField[][];            // R5 — the units the restore changes; [] when it changes no setting
  deletedHere: DayEvent[];               // R2 — the backup's copies of the day entries that stay deleted (the bring-back offer's)
  deletedMonthsHere: number[];           // R2 — the months of the backup's that this device's notes hold back (`months.stayDeleted` counts them)
  counts: RestoreCounts;
}

/** Two values are the same setting when they print the same — what a reload gives back, so the Undo's check survives one. */
export const sameSetting = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A number JSON cannot carry (NaN, ±∞ — it prints null): the Undo's record goes through JSON at every reload. */
const unprintable = (v: unknown): boolean => typeof v === 'number' && !Number.isFinite(v);

// R1 — do two month entries under number `n` stand for two calendar months? Not when their dates share one; and not
// when they are the plan's month for `n` with the month before it (the old writers' early date — the header).
// A date that does not begin year-and-month ('' included — Number('') is 0, a finite number) is "can't tell": the
// two are then merged as a pull would merge them.
const monthIndex = (date: string): number => (/^\d{4}-\d{2}/.test(date) ? Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) : NaN);
function otherCalendarMonth(mine: string, theirs: string, n: number, startAfter: string): boolean {
  const a = monthIndex(mine), b = monthIndex(theirs);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return false;
  return !(Math.abs(a - b) === 1 && Math.max(a, b) === monthIndex(startAfter) + n - 1);
}

function firstBy<T, K>(list: T[], key: (e: T) => K): T[] {
  const seen = new Set<K>();
  return list.filter((e) => (seen.has(key(e)) ? false : (seen.add(key(e)), true)));
}
function newestDays(list: DayEvent[]): DayEvent[] {
  const byId = new Map<string, DayEvent>();
  for (const e of list) { const seen = byId.get(e.id); if (!seen || e.ts > seen.ts) byId.set(e.id, e); }
  return byId.size === list.length ? list : [...byId.values()];
}
function newestMonths(list: MonthlyLogEntry[]): MonthlyLogEntry[] {
  const byMonth = new Map<number, MonthlyLogEntry>();
  for (const e of list) { const seen = byMonth.get(e.month); if (!seen || entryTs(e) > entryTs(seen)) byMonth.set(e.month, e); }
  return byMonth.size === list.length ? list : [...byMonth.values()];
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const AMOUNT_KINDS: ReadonlySet<string> = new Set(['draw', 'paydown', 'minPayment', 'buy', 'deposit', 'withdraw']);
/** An entry the journal cannot read: a figure it does arithmetic on is not a number it can use, or its date is not a day. The app writes none;
 *  a file made or mended by hand can hold one, and the validator (outside this piece) checks none of it.
 *  - v1.3: a balance reading whose `reading` is not an object — the journal's rules read inside it.
 *  - v1.5 (Claude Code's run of v1.4, measured in a browser): a figure that is a string, missing, null or not finite
 *    — a stamp, an amount, a collateral, a reading's balance — breaks the Journal and most screens, or leaves "NaN" in
 *    a month; and since a restore only adds, no later backup can take the entry out again (on `main` one could).
 *  - v1.5, measured here: a date that is not a calendar day as the app writes one (yyyy-mm-dd). A reading dated
 *    "abc" sorts after every real day, so it is the journal's newest for good: the next entry sets the balances from
 *    it, every later one sets them back to it, and the Journal — which shows the plan's months up to this one — cannot
 *    reach it to delete it.
 *  - Batch 3: a stamp no clock says (`wholeMs`). What is said next is said past it, in the journal and in the plan's log, on every device that hears it.
 *  ⚠ NOT refused, each for a reason: an LTV or a reading's price that is null — debt with no collateral is ∞, which
 *  the app's own file writes as null (the validator's Hotfix 1); a buy's dollars that are null (the same way); a
 *  figure below zero — wrong, not unreadable: nothing breaks and the Journal can delete the entry; a real day still
 *  TO COME — a device whose clock ran ahead writes one, so the file may be a person's own. It sets nothing until its
 *  day (`readingHorizon`, Batch 3), and the Journal lists it under "Dated ahead", where it can be deleted. */
export const unreadableEntry = (e: DayEvent): boolean => {
  const x = e as unknown as Record<string, unknown>;
  if (!wholeMs(x.ts) || (x.at !== undefined && !wholeMs(x.at)) || !realDay(x.date)) return true;
  if (AMOUNT_KINDS.has(e.kind)) return !finite(x.amount) || (e.kind === 'buy' && x.usd !== undefined && x.usd !== null && !finite(x.usd));
  if (e.kind === 'cbCollateralReading') return !finite(x.cbCollateral);
  const v = x.reading;
  if (typeof v !== 'object' || v === null) return true;
  const reading = v as Record<string, unknown>;
  if (!finite(reading.strikeBal)) return true;   // (a list has none either)
  if (['strikeCollateral', 'cbBal', 'cbCollateral', 'cbLiqPrice'].some((k) => reading[k] !== undefined && !finite(reading[k]))) return true;
  // a number, or blank: Strike's LTV is always in the file (a number, or null for ∞); Coinbase's and the price may be absent
  if (reading.strikeLtv !== null && typeof reading.strikeLtv !== 'number') return true;
  if (['cbLtv', 'price'].some((k) => reading[k] !== undefined && reading[k] !== null && typeof reading[k] !== 'number')) return true;
  // Batch 3 (D1) — what it only carried: a list of the figures a reading holds
  return reading.carried !== undefined && !(Array.isArray(reading.carried) && reading.carried.every((k) => (READING_FIGURES as readonly unknown[]).includes(k)));
};

// A figure and its date go back together: `xAsOf` belongs to `x`'s unit.
export const unitOf = (field: string): string => (field.endsWith('AsOf') ? field.slice(0, -4) : field);
/** When a plan log last said a figure, or its date — they are said together (ms; 0: never). */
export const lastWord = (log: readonly PlanEvent[], unit: string): number => log.reduce((last, e) => (unitOf(e.field) === unit && e.ts > last ? e.ts : last), 0);

/** When a figure with this date was last true, at the latest (ms): the end of that day here, or the stamp itself. 0 for a
 *  figure never dated — older than any date (R4). */
export function saidAt(date: unknown): number {
  if (typeof date === 'number') return Number.isFinite(date) ? date : 0;
  const day = typeof date === 'string' ? date.slice(0, 10) : '';
  if (!realDay(day)) return 0;
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + 1).getTime() - 1;
}

/** Batch 3 — the backup's own words on the dated figures: what was said there, at the time it was said. A file from before this piece holds none: its figure
 *  is a typed one unless a reading of its journal gives it, said when the file says or, failing that, at the end of its day. One with no date was never typed:
 *  a last figure, whose reading is gone, or the sample a plan starts with. It is only a note. */
function fileWords(backup: PlanBackup, days: DayEvent[], madeMs: number): DatedWord[] {
  const { settings, words, figureTimes } = backup.plan, said = (figureTimes as { said?: Record<string, unknown> } | undefined)?.said;
  const theirs = (Array.isArray(words) ? words : []) as PlanEvent[], out: DatedWord[] = [];
  for (const figure of DATED_FIGURES) {
    const its = everyWord(theirs, figure), value = settings[figure], dated = settings[`${figure}AsOf`], day = String(dated).slice(0, 10);
    const date = isBalanceField(figure) ? (realDay(day) ? day : null) : wholeMs(dated) ? dated : null;   // a day as the app writes one, or a moment
    out.push(...its.map((w): DatedWord => ({ figure, value: w.value, date: w.date, by: w.by, ts: w.ts, of: w.of, file: true })));
    if (!finite(value) || (value === 0 && date === null)) continue;
    if (isBalanceField(figure) ? its.length > 0 : its.some((w) => sameSetting(w.value, value))) continue;
    // A file from before this piece. Its figure is a reading's where its journal gives it: then only a note, for a device left with nothing that says one.
    const ts = date === null ? 1 : wholeMs(said?.[figure]) ? (said![figure] as number) : Math.max(1, Math.min(saidAt(date), Number.isFinite(madeMs) ? madeMs : Infinity));
    const read = isBalanceField(figure) ? newestReading(days, figure as BalanceFigure, madeMs || Date.now()) : null;
    out.push({ figure, value, date, by: !isBalanceField(figure) ? undefined : date === null || (read?.value === value && read?.day === date) ? 'reading' : 'hand', ts, file: true });
  }
  return out;
}
/** Is this word said in the log already — by this device, or by one it has heard? A restore brings it once. (One an Undo took back is not said: the same file again brings it anew.) */
const saidIn = (log: readonly PlanEvent[], w: DatedWord): boolean =>
  wordsOf(log, w.figure).some((x) => x.ts === w.ts && x.by === w.by && sameSetting([x.value, x.date, x.of], [w.value, w.date, w.of]));

/** What a dated figure is, with its date: a balance by the app's one rule, cold storage as it was last said. `shown` — where nothing says it. */
export function figureIn(dayLog: readonly DayEvent[], log: readonly PlanEvent[], figure: DatedFigure, shown: [unknown, unknown], now: number): [unknown, unknown] {
  if (isBalanceField(figure)) {
    const b = settleBalance(dayLog, log, figure as BalanceFigure, { value: (shown[0] as number) ?? 0, asOf: (shown[1] as string | null) ?? null }, now);
    return [b.value, b.asOf];
  }
  const said = foldPlanEvents(log.filter((e) => unitOf(e.field) === figure)) as Record<string, unknown>;
  return figure in said ? [said[figure], said[`${figure}AsOf`] ?? null] : shown;
}

/** What a restore made before this piece wrote of a dated figure: it left no names. Its word says what it wrote, and ends in the one mark all it put in the log ends in, its
 *  settings too; an equal balance typed anywhere else ends in its own. Named with it: what settles it (wordsOwed: said again under its mark, a millisecond on). This device may
 *  have tidied either away, and another may hold it still, or settle it yet. */
function unnamed(log: readonly PlanEvent[], figure: DatedFigure, unit: RestoreUndoField[]): string[] {
  const settings = new Set(log.filter((e) => !isFigure(unitOf(e.field)) && unitOf(e.field) !== 'cbLiquidationPrice').map(markOf));
  return everyWord(log, figure).filter(({ events: [e], value, date }) => settings.has(markOf(e)) && sameSetting([value, date], [unit[0].after, unit[1]?.after ?? null]))
    .flatMap(({ events: [e], ts, by }) => [0, 1].map((ms) => `${figure}-${(by === 'hand' ? ts - 1 : ts) + ms}-${markOf(e)}`));
}
/** How many words one mark names, at most — but its own restore's always, every one. */
const MARK_NAMES = 100;
/** R5 — the marks an Undo writes, one for each dated figure the restore brought words of: it names them, and says what stands without them — for an app from
 *  before this piece, which goes by the log's last word, and for a plan that says the figure nowhere else (then what it was before the restore).
 *  It takes over what this plan's own marks before it name (a backup's mark can be taken back itself), so that one a figure is enough: the log has room for a few
 *  dozen, and none may be dropped that says something the others don't (`neverDropped`). */
export function undoMarks(device: RestoreDevice, record: RestoreUndo, now: number): DatedWord[] {
  const read = device as unknown as Record<string, unknown>, log = device.planEvents;
  return DATED_FIGURES.flatMap((figure): DatedWord[] => {
    const unit = record.units.find((u) => u[0]?.field === figure), was: [unknown, unknown] = unit ? [unit[0].before, unit[1]?.before ?? null] : [read[figure], read[`${figure}AsOf`] ?? null];
    const its = record.words ?? (unit ? unnamed(log, figure, unit) : []);
    const names = its.filter((id) => id.startsWith(`${figure}-`)).map((id) => id.slice(figure.length + 1));
    if (names.length === 0) return [];
    const of = [...new Set([...wordsOf(log, figure).filter((w) => w.by === 'none' && !w.file).flatMap(namesOf), ...names])].slice(-Math.max(MARK_NAMES, names.length));
    const ts = Math.max(lastWord(log, figure), ...names.map((name) => Number(name.split('-')[0]))) + 1;   // past all it names, unheard ones too: it is read before them
    const mark: DatedWord = { figure, value: was[0], date: was[1], by: 'none', ts, of };
    const [value, date] = figureIn(device.dayLog, [...log, ...eventsOf(log, [mark])], figure, was, now);
    return [{ ...mark, value, date }];
  });
}

/** Is this setting one of the dated figures (R4)? */
export const isFigure = (field: string): field is DatedFigure => (DATED_FIGURES as readonly string[]).includes(field);

/** R5 — what an Undo writes back of a unit that is no dated figure: nothing where a field of it was changed since, or none can go. */
export function undoFields(unit: RestoreUndoField[], read: Record<string, unknown>): RestoreUndoField[] {
  const canGo = unit.filter((f) => f.before !== undefined && (PLAN_EVENT_FIELDS as readonly string[]).includes(f.field));
  return unit.every((f) => sameSetting(read[f.field], f.after)) && canGo.some((f) => !sameSetting(f.before, f.after)) ? canGo : [];
}

/** Does an Undo put this dated figure back? `alone` — it and its date without the backup's words: where that is the figure it was (`was`), and not what is shown already. */
const comesBack = (alone: [unknown, unknown], was: unknown, shown: [unknown, unknown]): boolean => sameSetting(alone[0], was) && !sameSetting(alone, shown);

/** How many settings an Undo would put back as things stand: what its card offers. A figure and its date are one, and a balance the journal sets is none (rule 8). */
export function undoPutsBack(device: RestoreDevice, record: RestoreUndo, now: number = Date.now()): number {
  const read = device as unknown as Record<string, unknown>, marks = undoMarks(device, record, now);
  return record.units.filter((unit) => {
    const figure = unitOf(unit[0].field), mark = marks.find((m) => m.figure === figure);
    if (!isFigure(figure)) return undoFields(unit, read).length > 0;
    return mark !== undefined && comesBack([mark.value, mark.date], unit[0].before, [read[figure], read[`${figure}AsOf`] ?? null]);
  }).length;
}

function without<V>(map: Record<string, V>, held: (key: string) => boolean): Record<string, V> {
  const out: Record<string, V> = {};
  for (const [k, v] of Object.entries(map)) if (!held(k)) out[k] = v;
  return out;
}

export function planRestore(device: RestoreDevice, backup: PlanBackup, now: number = Date.now()): RestorePlan {
  const r = backup.plan.records;
  // One copy per id and per month number on each side. No journal the app writes holds one twice; the merge reads the
  // FIRST copy it finds (`find`). The file's side is read just so (as a pull would read it). This device's side is read
  // at its NEWEST copy: read at its first, an id held twice lost its newer copy to the file's (measured — the one way a
  // restore lost an entry).
  const bDays = firstBy(r.dayLog as DayEvent[], (e) => e.id);
  const bMonths = firstBy(r.monthlyLog as MonthlyLogEntry[], (e) => e.month);
  const dDays = newestDays(device.dayLog);
  const dMonths = newestMonths(device.monthlyLog);
  const read = device as unknown as Record<string, unknown>;
  // An entry the journal can't read is refused, not merged: it would throw in the journal's own rules — here (R4), at
  // a bring-back, and at every journal action after the restore. Counted on every entry the restore reads from the
  // file: the first copy of an id, as the merge reads it (a second copy is never merged, offered or brought back).
  const unreadable = bDays.filter(unreadableEntry).length;

  // What this device HOLDS: its entries and months, less any its own journal marks deleted (an entry under its own newer
  // "deleted" note — no consistent journal has one; a pull's merge drops it, and so does this one).
  const heldDay = new Map(dDays.filter((e) => !((device.deletedDayEvents[e.id] ?? 0) > e.ts)).map((e) => [e.id, e]));
  const heldMonth = new Map(dMonths.filter((e) => !((device.deletedMonths[e.month] ?? 0) > entryTs(e))).map((e) => [e.month, e]));

  // In use: a plan loaded, or anything in the journal — an entry, a month, or a "deleted" note (a device that deleted
  // all it logged is not a new device: its notes hold the backup's entries back, and it must be told so).
  const inUse = device.planLoaded || device.dayLog.length > 0 || device.monthlyLog.length > 0
    || Object.keys(device.deletedDayEvents).length > 0 || Object.keys(device.deletedMonths).length > 0;

  // R3 — the settings the file carries, by the one rule for a setting on its way in; a device in use keeps its prefs.
  const settings: Record<string, unknown> = {};
  for (const [k, raw] of Object.entries(backup.plan.settings)) {
    const v = incomingSetting(k, raw);
    if (!APPLY_FIELDS.has(k) || v === undefined) continue;
    if (inUse && (PREFS_FIELDS as readonly string[]).includes(k)) continue;
    settings[k] = v;
  }

  const carried = { ...settings };   // every setting the file carries, as it would be written
  // R4 — the dated figures are no settings to write: they are worked out, below, from what both sides SAID and both journals.
  for (const f of [...DATED_FIGURES, 'cbLiquidationPrice']) { delete settings[f]; delete settings[`${f}AsOf`]; }
  // This device's words from before this piece are settled first, on its journal as it stands, as a journal action would; then the backup's are added.
  const own = stampBalances(device.planEvents, wordsOwed(device.dayLog, device.dayLog, device.planEvents, balanceShown(device as unknown as Parameters<typeof balanceShown>[0]), now));
  const words = unreadable === 0 ? fileWords(backup, bDays, Math.min(Date.parse(backup.exportedAt), now)).filter((w) => !saidIn(own, w)) : [];

  // The start date in force after the restore: the file's where it carries one.
  const startAfter = typeof settings.advisorStartDate === 'string' ? settings.advisorStartDate : device.advisorStartDate;

  // R1 — the backup's side of the merge: every entry; a month only where this device doesn't hold that number for
  // another calendar month; a "deleted" note only for what this device does not hold.
  const otherMonth = new Set<number>();
  for (const b of bMonths) {
    const l = heldMonth.get(b.month);
    if (l && typeof l.date === 'string' && typeof b.date === 'string' && otherCalendarMonth(l.date, b.date, b.month, startAfter)) otherMonth.add(b.month);
  }
  const remote: RecordsState = {
    entries: bMonths.filter((b) => !otherMonth.has(b.month)),
    deletions: without(r.deletedMonths as Record<string, number>, (k) => heldMonth.has(Number(k))) as Record<number, number>,
    dayLog: bDays,
    dayLogDeletions: without(r.deletedDayEvents, (k) => heldDay.has(k)),
  };
  const local: RecordsState = { entries: dMonths, deletions: device.deletedMonths, dayLog: dDays, dayLogDeletions: device.deletedDayEvents };
  const merged = mergeRecords(local, remote, { preferLocalOnTie: true });

  // The counts — read off the merge's own result, never worked out beside it.
  const mergedDay = new Map(merged.dayLog.map((e) => [e.id, e]));
  const mergedMonth = new Map(merged.entries.map((e) => [e.month, e]));
  const days: RestoreTally = { broughtBack: 0, updated: 0, already: 0, kept: 0, stayDeleted: 0 };
  const months: RestoreTally & { otherMonth: number } = { broughtBack: 0, updated: 0, already: 0, kept: 0, stayDeleted: 0, otherMonth: otherMonth.size };
  const added: DayEvent[] = [];   // the day entries this device gains or takes a newer copy of
  const deletedHere: DayEvent[] = [];   // R2 — the backup's copies of the entries this device's notes hold back
  const keptNotes: Record<string, number> = {};
  const keptMonthNotes: Record<number, number> = {};
  const seenDay = new Set(bDays.map((b) => b.id));
  for (const b of bDays) {
    const l = heldDay.get(b.id);
    const m = mergedDay.get(b.id);
    if (l) {
      if (m && m.ts > l.ts) { days.updated++; added.push(m); } else if (m) days.already++;
    } else if (m) { days.broughtBack++; added.push(m); }
    else if ((device.deletedDayEvents[b.id] ?? 0) > b.ts) { days.stayDeleted++; deletedHere.push(b); keptNotes[b.id] = device.deletedDayEvents[b.id]; }
  }
  for (const e of dDays) if (!seenDay.has(e.id) && mergedDay.has(e.id)) days.kept++;

  const seenMonth = new Set(bMonths.map((b) => b.month));
  for (const b of bMonths) {
    if (otherMonth.has(b.month)) continue;   // counted in otherMonth; this device's month is `kept` below
    const l = heldMonth.get(b.month);
    const m = mergedMonth.get(b.month);
    if (l) {
      if (m && entryTs(m) > entryTs(l)) months.updated++; else if (m) months.already++;
    } else if (m) months.broughtBack++;
    else if ((device.deletedMonths[b.month] ?? 0) > entryTs(b)) { months.stayDeleted++; keptMonthNotes[b.month] = device.deletedMonths[b.month]; }
  }
  for (const e of dMonths) if ((!seenMonth.has(e.month) || otherMonth.has(e.month)) && mergedMonth.has(e.month)) months.kept++;

  // R2, whatever a note's age: the notes that hold the backup's entries back stay in the journal (the merge drops an
  // old one past the newest 400), so the same file restored again finds them and answers the same.
  const records: RecordsState = {
    ...merged,
    deletions: { ...merged.deletions, ...keptMonthNotes },
    dayLogDeletions: { ...merged.dayLogDeletions, ...keptNotes },
  };

  // R4 — what each dated figure is after the restore: the same rule as after a sync, over the two journals and both sides' words.
  const log = [...own, ...eventsOf(own, words)], figures: Record<string, unknown> = {}, shownOf = (f: string): [unknown, unknown] => [read[f], read[`${f}AsOf`] ?? null];
  if (unreadable === 0) for (const f of DATED_FIGURES) if (f in read || f in carried) [figures[f], figures[`${f}AsOf`]] = figureIn(records.dayLog, log, f, shownOf(f), now);
  const balancesSet = DATED_FIGURES.some((f) => f in figures && !sameSetting([figures[f], figures[`${f}AsOf`]], shownOf(f)));
  let datedKept = 0, fromReadings = 0;
  const keptDiffering: string[] = [];
  if (inUse) for (const f of DATED_FIGURES) {
    if (!(f in carried) || !(f in figures)) continue;
    const moved = !sameSetting([figures[f], figures[`${f}AsOf`]], shownOf(f));
    if (!moved) { datedKept++; if (!sameSetting(carried[f], read[f])) keptDiffering.push(f); }
    else if (!sameSetting(figures[f], carried[f])) fromReadings++;
  }

  // The promise, checked on the result: what this device holds must still be held, at its own copy or a newer one.
  let lost = 0;
  for (const e of heldDay.values()) { const m = mergedDay.get(e.id); if (!m || m.ts < e.ts) lost++; }
  for (const e of heldMonth.values()) { const m = mergedMonth.get(e.month); if (!m || entryTs(m) < entryTs(e)) lost++; }

  // R5 — what changes, in units.
  const units = new Map<string, RestoreUndoField[]>();
  const moved = new Set<string>();   // a figure and its date are one setting (COUNT-SETTINGS)
  for (const [field, value] of Object.entries({ ...settings, ...figures })) {
    const before = read[field];
    if (!sameSetting(before, value)) moved.add(unitOf(field));
    const unit = units.get(unitOf(field)) ?? [];
    unit.push({ field, before, after: value });
    units.set(unitOf(field), unit);
  }
  const settingsChanged = moved.size;
  // Only what changes — and never a unit holding a number JSON cannot carry: after a reload the Undo would write null.
  const undo = [...units.values()].filter((unit) => unit.some((f) => !sameSetting(f.before, f.after)) && !unit.some((f) => unprintable(f.before)));
  // Would anything go back? Without the backup's words a balance is what the journal, with the backup's entries in it, and this device's own words make of
  // it: where that is another figure, or the one the restore leaves, the Undo has nothing to put back, and it alone is no Undo to promise (rule 8; the owner's B).
  const goesBack = (unit: RestoreUndoField[]): boolean => {
    const f = unitOf(unit[0].field) as DatedFigure, was: [unknown, unknown] = [unit[0].before, unit[1]?.before ?? null];
    return !isBalanceField(f) || comesBack(figureIn(records.dayLog, own, f, was, now), was[0], [unit[0].after, unit[1]?.after ?? null]);
  };

  // R1 — what this device holds and the backup's journal had deleted: its note there is newer than the copy here.
  const staying = [...heldDay.values()].filter((e) => (r.deletedDayEvents[e.id] ?? 0) > e.ts);
  const theirMonths = new Set(staying.map((e) => bucketEventToMonth(e.date, startAfter)));
  const stayingMonths = [...heldMonth.values()].filter((e) => ((r.deletedMonths as Record<number, number>)[e.month] ?? 0) > entryTs(e) && !theirMonths.has(e.month));

  // The months whose stored totals don't count an entry the restore adds: this device's own entry stays (it is newer
  // than the backup's, or the backup has none, or holds that number for another calendar month) and nothing re-rolls it here.
  const stale = new Set<number>();
  const staleDeleted = new Set<number>();
  const bMonth = new Map(bMonths.map((e) => [e.month, e]));
  for (const e of added) {
    if (!isMonthlyMeaningful(e)) continue;
    const n = bucketEventToMonth(e.date, startAfter);
    const l = heldMonth.get(n);
    if (!l) {
      // A month this device deleted, whose backup copy its note holds back (R2): the entry is counted in no month until
      // the month is next edited (which rolls it again). Otherwise the month is the backup's, or absent as in the backup.
      if (n in keptMonthNotes) { stale.add(n); staleDeleted.add(n); }
      continue;
    }
    const b = bMonth.get(n);
    if (!b || otherMonth.has(n) || entryTs(l) > entryTs(b)) stale.add(n);
  }
  // …and the other way round: where the month is the backup's, its totals can't count what only this device holds — logged
  // or corrected here since, or deleted there and staying here (v1.10).
  const fileCopy = new Map(bDays.map((b) => [b.id, b.ts]));
  for (const e of heldDay.values()) {
    if (!isMonthlyMeaningful(e) || (fileCopy.get(e.id) ?? 0) >= e.ts) continue;
    const n = bucketEventToMonth(e.date, startAfter), b = bMonth.get(n);
    if (b !== undefined && mergedMonth.get(n) === b) stale.add(n);
  }

  const dates = added.map((e) => e.date).sort();   // what comes back: gained, or a newer copy — the line counts both
  const deletedDates = deletedHere.map((e) => e.date).sort();
  const stayingDates = staying.map((e) => e.date).sort();

  // "Not from this plan?" — asked only of what the backup COULD have held: an entry first logged at or before the
  // backup was made (a new device that logged one entry today shares nothing with its own backup, and is not warned).
  // An id is shared when both sides know it, as an entry or as a "deleted" note (a device that deleted the backup's
  // entries still knows them). Where both sides hold day entries, they alone are the evidence: months match by number,
  // which any two plans that start in the same month share.
  const exported = Date.parse(backup.exportedAt);
  const couldHold = (t: number): boolean => !Number.isFinite(exported) || t <= exported;
  const devDayIds = new Set([...device.dayLog.map((e) => e.id), ...Object.keys(device.deletedDayEvents)]);
  const fileDayIds = new Set([...bDays.map((e) => e.id), ...Object.keys(r.deletedDayEvents)]);
  const devMonths = new Set([...device.monthlyLog.map((e) => e.month), ...Object.keys(device.deletedMonths).map(Number)]);
  const fileMonths = new Set([...bMonths.map((e) => e.month), ...Object.keys(r.deletedMonths).map(Number)]);
  const sharedDays = [...fileDayIds].filter((id) => devDayIds.has(id)).length;
  const sharedMonths = [...fileMonths].filter((n) => devMonths.has(n) && !otherMonth.has(n)).length;   // a month dated otherwise is not a shared one
  const oldDays = device.dayLog.some((e) => couldHold(orderTs(e)));
  const oldMonths = device.monthlyLog.some((e) => couldHold(e.loggedAt ?? entryTs(e)));
  const noOverlap = fileDayIds.size + fileMonths.size > 0
    && (oldDays && fileDayIds.size > 0 ? sharedDays === 0 : (oldDays || oldMonths) && sharedDays + sharedMonths === 0);

  return {
    records, settings, figures, log, own, undo, deletedHere,
    deletedMonthsHere: Object.keys(keptMonthNotes).map(Number).sort((a, b) => a - b),
    counts: {
      inUse, days, months,
      broughtBackSpan: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
      settingsChanged,
      undoable: inUse && undo.some(goesBack)
        && !planMissing({ nostrAuthEnabled: device.nostrAuthEnabled === true, viewerMode: device.viewerMode === true, planLoaded: device.planLoaded }),
      undoableAnyway: undo.some((unit) => !isBalanceField(unitOf(unit[0].field))),
      startDate: inUse && typeof settings.advisorStartDate === 'string' && settings.advisorStartDate !== device.advisorStartDate
        ? { from: device.advisorStartDate, to: settings.advisorStartDate } : null,
      datedKept, keptDiffering, fromReadings, balancesSet,
      cbLoanOff: device.hasCbLoan === true && settings.hasCbLoan === false,
      staleMonths: [...stale].sort((a, b) => a - b),
      staleDeleted: [...staleDeleted].sort((a, b) => a - b),
      noOverlap,
      deletedSpan: deletedDates.length ? { from: deletedDates[0], to: deletedDates[deletedDates.length - 1] } : null,
      stays: { days: staying.length, months: stayingMonths.length, span: stayingDates.length ? { from: stayingDates[0], to: stayingDates[stayingDates.length - 1] } : null },
      lost,
      revived: 0,
      unreadable,
      reopened: [],
      revivedMoved: 0,
      bringBackStopped: false,
    },
  };
}
