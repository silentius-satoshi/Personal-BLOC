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
//     "deleted" note is newer than the backup's copy. The note is KEPT whatever its age: the merge drops a note past
//     its 90 days from its result, and the entry would then come back the next time the same file is restored
//     (measured — "twice is once" failed). Where this device holds no note any more, the entry comes back (BL74,
//     call 2: not fixed; the preview says so for a backup that old). `deletedHere` lists the backup's copies of what
//     stays deleted: the screen says how many, and offers to bring them back (BL75 — the store then runs the
//     journal's own undo of a delete on each, which stamps it past its note so every device keeps it).
//  R3 SETTINGS ARE THE BACKUP'S — every APPLY_FIELDS key the file carries, as before. Two exceptions: R4, and on a
//     device IN USE the five device-taste prefs (PREFS_FIELDS: the layout, the tabs, the unit, the colours) stay as
//     this device has them — a backup's are an older taste, and its `simpleMode` would swap the shell under the
//     Restore screen itself (on a computer the screen vanished mid-restore: measured). A device NOT in use — no plan
//     loaded and nothing logged — takes them, as before: the backup becomes its plan, every key (R4 does not run).
//     ⚠ `planLoaded` is the sync's word (5c): a device with no key never sets it, so "in use" there is its journal. A
//     no-key device with settings typed and nothing logged is a new device to a restore — as before this piece.
//  R4 A DATED FIGURE KEEPS ITS NEWER DATE — a figure that carries its own date (`x` with `xAsOf`: Strike's balance,
//     Coinbase's balance, Coinbase's liquidation price, cold storage) stays this device's, on a device in use, where
//     this device's date is the newer, whether a reading set it or it was typed. A figure the file never dated is
//     older than any date. A kept pair is NOT WRITTEN at all (but where the journal's rule moves it: R4b): it stands
//     exactly as it was, so no event of this
//     restore's goes over another device's newer one either. Two edges: the file's side counts only with both halves
//     (a date with no figure is dropped — it would date this device's figure with the file's day), and a date of this
//     device's that is still to come is "can't tell", so the file's wins — dated, where the file never dated it, with
//     the day the backup was made, or today if that is later (the figure was true then; an undated one would let any
//     older reading take over).
//     BY WHEN EACH WAS SAID (v1.10; Claude Code's plan for v1.9's run, its lead 1). The day alone can't tell a newer balance
//     from one the backup's device had HEARD OF AND PUT BEHIND IT — a wrong reading it deleted — and a new phone that signs
//     in first, as one that is online does, holds just that when the backup comes: it stayed, on every device, where the
//     same backup restored before the first sync put it right. So where both times are known — this device's plan log has
//     its own word on the figure, the file its device's, and when that device last heard from the others (`figureTimes`) —
//     one that device had heard of, and gone past, gives way. Else the newer day stands, as above; and of one day the
//     later said. The backup's stands so only where it surely stood there: on a reading of its journal, or typed since
//     the last deletion that journal knows of (`sound`) — else it may be a deleted reading's, left showing.
//     ACROSS DEVICES (v1.7, the owner's call; v1.9): another device may have entered a figure this one has not pulled. So a
//     dated figure is not sent out as said NOW, as every other setting is: `said` gives it a time, and the store stamps its
//     plan event with that (past this device's own last word on the pair, so this device's log still folds to what the
//     restore wrote). When the relays' plan arrives, the later word wins on every device, as ever. For a figure of the
//     backup's the time is chosen (`placeOf`) so that what its device had heard of and put behind it stays behind, and what
//     it NEVER HEARD OF wins where it is for a later day: the end of the figure's own day, or that device's last contact
//     with the others where that is later, and never later than the device said it. One without the times goes by the day
//     alone, and so does a balance taken from a reading. What the times alone can't settle — one for an earlier day said
//     since, one of the same day said before — the store settles by this same rule once the others' words are in
//     (`there`; syncSlice's followJournal, v1.10). So a new phone ends the same whether it is restored first or signs in
//     first (replayed: `restoreDevices.test.ts`, A PHONE LOST; row by row through the sync: `restoreRows.test.ts`).
//  R4b A BALANCE FOLLOWS THE JOURNAL'S READINGS — the three figures a balance reading sets (Strike's balance, Coinbase's
//     balance and liquidation price) are re-derived by the journal at every add, edit, delete and undo
//     (`deriveReadingAnchors`: the date-latest reading, then the later in the day). Each side's figures were kept against
//     ITS readings. The journal's own rule decides them here, once, inside the one commit — so they stand as the next entry
//     would leave them — in two cases:
//     (a) the journal after the restore has another reading for its newest than the newest of the side R4 took the figure
//         from. The backup's: one logged here since, this device's newer copy of one, or an older one left newest because
//         this device deleted or moved the file's newest (v1.4). R4 alone gave the file's figure and the next entry took it
//         back (measured: BL75's run; the reviewer's history replay). This device's (v1.10; until then the next entry moved
//         it): one the backup brought in, or its newer copy of one. But a balance TYPED for that reading's own day after it
//         was last written stands (`typedSince`, v1.10), as on one device: the next entry sets the reading's.
//     (b) the figure RESTS ON A READING THE JOURNAL NO LONGER HOLDS as its side has it: the backup's, deleted here or
//         changed by this device's newer copy (v1.5); this device's, changed by the backup's, or deleted here where the
//         backup still shows whose it was (v1.10). (The backup's is asked of its own journal alone, so the same file again
//         answers the same.) "Rests on" is the
//         journal's own test for a figure's source — a reading with that figure at that date. It falls back as it does when
//         a reading is deleted in the Journal: to the newest reading left. R4 is then asked again, of the other side's pair
//         — it stands where its date is the newer; and where the newest reading left does not carry the figure (the rule
//         reads the newest reading alone, so there is nothing to fall back to), wherever that side HAS a figure: a dated
//         one — but never one whose own reading is gone too, nor one of this device's the backup's device had gone past
//         (v1.10). A reading that stays deleted takes its balance with it only where another stands in its place.
//         A device that never dated the figure has none (the paired setters and `deriveReadingAnchors` date every
//         figure they write; one last typed before the dates existed is undated, and gives way as R4 has it
//         everywhere): there the file's pair stands (v1.6 — v1.5 left
//         such a device at the app's starting figure, with the loan the same restore switched on at 0, and the
//         preview called that "more up to date": Claude Code's plan for v1.5's run, its lead 2; measured). The
//         bring-back puts the reading back by the journal's own undo of a delete, and that sets the balances by the
//         journal's rule: the brought-back reading's where it is then the newest (⚠ not a Coinbase figure under a
//         newer reading that carries none — the rule reads the newest reading alone, so that figure stays this
//         device's: 199 figure-pairs in 30,000 replayed histories; pinned, THE SWITCH, UNDER A STRIKE-ONLY READING). Before,
//         the deleted reading's balance came back with the settings while the reading stayed deleted — over a figure
//         typed here the same day, in 244 of 30,000 replayed histories (Claude Code's run of v1.4).
//     Otherwise R4 stands: the backup's figure against the backup's own readings, key for key; this device's as it was. A pair
//     that lands on this device's own is kept, not written. Cold storage has no reading behind it: R4 alone. ⚠ This is the
//     one place outside a journal action that runs the rule — with what is left of a restore's work at the next sync
//     (syncSlice's followJournal); a reading that reaches this device by any other sync does not move a balance (as
//     before this piece). ⚠ A balance an Undo had put back there, older than the file's own newest reading, is shown here as
//     the file has it, and is that reading's from the first sync on.
//  R5 UNDO IS THE SETTINGS — `undo` lists each field the restore changes, with its value before and after, in units
//     that go back together (a figure and its date). Journal entries are never part of it: to take one back is to
//     delete it on every device, and this device cannot tell an entry the backup brought back from one the relays hold
//     and had not delivered yet. A record is left (`counts.undoable`) only on a device in use, and never on a
//     signed-in device that had not loaded its plan (5c's `planMissing`): its settings may be the seeds, and an Undo
//     would write them forward. The store keeps the record on that word, and the screen promises the Undo on it.
//     A dated figure goes back stamped just past the restore's own word on it, never as said now (v1.7, R4's reason).
//     ⚠ THE LIMIT: the Undo never touches the journal, so a balance it puts back to a day before a reading the restore
//     brought in is set from that reading again at the next entry. The store counts those (`undoRestore().follows`)
//     and the card says so. Whether the Undo should leave such a balance alone is the owner's call (backlog).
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
import { bucketEventToMonth, orderTs, deriveReadingAnchors } from '../../simulation/logUtils';
import { isMonthlyMeaningful } from '../../store/dailyRouting';
import { APPLY_FIELDS, PREFS_FIELDS } from '../../store/settingsFields';
import { incomingSetting } from '../venueColors';
import { toLocalISO } from '../../utils/format';
import { planMissing } from '../nostr/planLoad';
import type { PlanEvent } from '../planEvents/types';
import type { PlanBackup } from './exportPlan';

/** What a restore reads of this device: its journal, whether it holds a plan, and every setting by its key. */
export interface RestoreDevice {
  planLoaded: boolean;
  nostrAuthEnabled?: boolean;   // with viewerMode and planLoaded: is this a signed-in device without its plan (5c)?
  viewerMode?: boolean;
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
  settingsChanged: number;        // settings whose value differs after the restore (by field: a figure and its date are two)
  undoable: boolean;              // the restore leaves an Undo record (R5): the screen promises an Undo only then
  startDate: { from: string; to: string } | null;   // the plan's start date, where a device in use gets another
  datedKept: number;              // R4, R4b: the dated figures the file carries that the restore does not write (this device's stay)
  keptDiffering: string[];        // …of those, the figures (their setting's name) that DIFFER from the backup's — what the preview owes a word for
  fromReadings: number;           // R4b: the figures the restore writes from a reading in the journal, not as the backup has them
  staleMonths: number[];          // months whose stored totals don't count a day entry the restore adds (see the header)
  staleDeleted: number[];         // …of those, the months this device has DELETED: the entry is in no month's totals until the month is next edited
  noOverlap: boolean;             // this device holds entries the backup could have held, and they share none — the file may be another plan's
  deletedSpan: { from: string; to: string } | null;   // the dates (ISO) of the day entries that stay deleted (`days.stayDeleted`), first and last
  stays: { days: number; months: number; span: { from: string; to: string } | null };   // R1 — held here though the backup's journal had DELETED them (a month only where no such entry falls in it): they stay, and the screen says so; `span` — the entries' dates
  lost: number;                   // what this device holds that the result would no longer hold, or hold older — 0, or the restore is refused
  revived: number;                // the deleted entries brought back on the owner's word (0 from planRestore; the store's apply sets it)
  unreadable: number;             // the backup's day entries the journal cannot read (`unreadableEntry`) — 0, or the restore is refused
  reopened: number[];             // months a bring-back took out of their sign-off ([] from planRestore; the store's apply sets it)
  revivedMoved: number;           // how many of the three balances a bring-back's readings set again (0 from planRestore; the store's apply sets it)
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
}

export interface RestorePlan {
  records: RecordsState;                 // this device's journal after the restore
  settings: Record<string, unknown>;     // every setting the restore writes → its value (R3, R4)
  said: Record<string, number>;          // R4, across devices — each dated figure the restore writes → the time it goes out with (ms; 0: never dated)
  there: Record<string, { said: number; rested: boolean; stands: boolean }>;   // …and, of one written as the backup has it: when its device had said it (0: the file does not say), whether it rested on a reading there, and whether it stands over one for an earlier day (R4)
  heard: number;                         // …and when the backup's device had last heard from the others (ms; 0: never, or the file does not say)
  undo: RestoreUndoField[][];            // R5 — the units the restore changes; [] when it changes no setting
  deletedHere: DayEvent[];               // R2 — the backup's copies of the day entries that stay deleted (the bring-back offer's)
  deletedMonthsHere: number[];           // R2 — the months of the backup's that this device's notes hold back (`months.stayDeleted` counts them)
  counts: RestoreCounts;
}

/** Two values are the same setting when they print the same — what a reload gives back, so the Undo's check survives one. */
export const sameSetting = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// R4 — is this device's date the newer? ISO days compare as strings, stamps as numbers; a figure never dated is older
// than any date; two dates of different kinds are not compared (the file's stands).
export function newerDate(mine: unknown, theirs: unknown): boolean {
  if (typeof mine !== 'string' && typeof mine !== 'number') return false;
  if (theirs == null) return true;
  return typeof mine === typeof theirs && (mine as string | number) > (theirs as string | number);
}

const TO_COME_SLACK_MS = 2 * 24 * 60 * 60 * 1000;
/** Two words of one figure within a second of each other are not two entries by hand: the later is an Undo's or a restore's,
 *  said just past the one it goes over. */
export const BY_HAND_MS = 1000;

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

type Reading = Extract<DayEvent, { kind: 'balanceReading' }>;
/** R4b — the reading the journal's own rule takes (`deriveReadingAnchors` in `simulation/logUtils.ts`: the date-latest,
 *  then the later `orderTs`, then the later in the list). Copied, because that file is outside this piece's fence;
 *  ⭐ SAME READING holds the two together. */
export function latestReading(dayLog: readonly DayEvent[]): Reading | null {
  let latest: Reading | null = null;
  for (const e of dayLog) {
    if (e.kind !== 'balanceReading') continue;
    if (latest === null || e.date > latest.date || (e.date === latest.date && orderTs(e) >= orderTs(latest))) latest = e;
  }
  return latest;
}
// The three figures a reading sets, each with its date (R4b).
const READING_PAIRS = [
  ['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf'],
  ['cbLoanBalance', 'cbLoanBalanceAsOf'],
  ['cbLiquidationPrice', 'cbLiquidationPriceAsOf'],
] as const;
// The reading's field behind each of the three figures.
const READS = { advisorActualBlocBalance: 'strikeBal', cbLoanBalance: 'cbBal', cbLiquidationPrice: 'cbLiqPrice' } as const;
type Figure = keyof typeof READS;
const gives = (e: DayEvent, figure: string, value: unknown, date: unknown): boolean =>
  e.kind === 'balanceReading' && e.date === date && figure in READS && sameSetting(e.reading?.[READS[figure as Figure]], value);
/** A balance "rests on a reading" of this journal: one with this figure at this date — the journal's own proxy for an
 *  anchor's source (date AND value, `deriveReadingAnchors`). */
export const restsOnReading = (dayLog: readonly DayEvent[], figure: Figure, value: unknown, date: unknown): boolean =>
  dayLog.some((e) => gives(e, figure, value, date));
/** A balance TYPED for the day of the journal's newest reading after that reading was last written (`said`: when; 0: can't
 *  tell). It stands until the journal's next action, as on one device; one said before gives way to the reading. */
export const typedSince = (newest: Reading | null, dayLog: readonly DayEvent[], figure: Figure, value: unknown, date: unknown, said: number): boolean =>
  newest !== null && date === newest.date && said > newest.ts && !restsOnReading(dayLog, figure, value, date);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const AMOUNT_KINDS: ReadonlySet<string> = new Set(['draw', 'paydown', 'minPayment', 'buy', 'deposit', 'withdraw']);
/** A real calendar day, written as the app writes one: yyyy-mm-dd. */
const realDay = (v: unknown): boolean => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d;
};
/** An entry the journal cannot read: a figure it does arithmetic on is not a number it can use, or its date is not a day. The app writes none;
 *  a file made or mended by hand can hold one, and the validator (outside this piece) checks none of it.
 *  - v1.3: a balance reading whose `reading` is not an object — `deriveReadingAnchors` throws on it.
 *  - v1.5 (Claude Code's run of v1.4, measured in a browser): a figure that is a string, missing, null or not finite
 *    — a stamp, an amount, a collateral, a reading's balance — breaks the Journal and most screens, or leaves "NaN" in
 *    a month; and since a restore only adds, no later backup can take the entry out again (on `main` one could).
 *  - v1.5, measured here: a date that is not a calendar day as the app writes one (yyyy-mm-dd). A reading dated
 *    "abc" sorts after every real day, so it is the journal's newest for good: the next entry sets the balances from
 *    it, every later one sets them back to it, and the Journal — which shows the plan's months up to this one — cannot
 *    reach it to delete it.
 *  ⚠ NOT refused, each for a reason: an LTV or a reading's price that is null — debt with no collateral is ∞, which
 *  the app's own file writes as null (the validator's Hotfix 1); a buy's dollars that are null (the same way); a
 *  figure below zero — wrong, not unreadable: nothing breaks and the Journal can delete the entry; a real day still
 *  TO COME — a device whose clock ran ahead writes one, so the file may be a person's own (R4 reads such a date as
 *  "can't tell"). ⚠ A reading dated ahead is the journal's newest until its day comes, and the Journal cannot show a
 *  month to come: the journal's own gap, not this piece's (backlog). */
export const unreadableEntry = (e: DayEvent): boolean => {
  const x = e as unknown as Record<string, unknown>;
  if (!finite(x.ts) || !realDay(x.date)) return true;
  if (AMOUNT_KINDS.has(e.kind)) return !finite(x.amount) || (e.kind === 'buy' && x.usd !== undefined && x.usd !== null && !finite(x.usd));
  if (e.kind === 'cbCollateralReading') return !finite(x.cbCollateral);
  const v = x.reading;
  if (typeof v !== 'object' || v === null) return true;
  const reading = v as Record<string, unknown>;
  if (!finite(reading.strikeBal)) return true;   // (a list has none either)
  if (['strikeCollateral', 'cbBal', 'cbCollateral', 'cbLiqPrice'].some((k) => reading[k] !== undefined && !finite(reading[k]))) return true;
  // a number, or blank: Strike's LTV is always in the file (a number, or null for ∞); Coinbase's and the price may be absent
  if (reading.strikeLtv !== null && typeof reading.strikeLtv !== 'number') return true;
  return ['cbLtv', 'price'].some((k) => reading[k] !== undefined && reading[k] !== null && typeof reading[k] !== 'number');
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

const DAY_MS = 24 * 60 * 60 * 1000;
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
/** The time a figure of the backup's goes out with (v1.9; R4, across devices). `day`: the end of its own day. Its device
 *  may have SAID it long after that — a deletion set it back to an older reading's, it was logged late — and what that
 *  device had put behind it by then must not come back: all it had HEARD of from the others, and all it had sent, is from
 *  before its last contact with them. So the later of the two, day and contact; and not later than it was said: from then
 *  on, others' words were said after it. What it never heard of is from after both, where it is for a later day — it wins.
 *  A device that had never been in contact had heard of nothing: the day. (One that was itself restored, and not in touch
 *  since, hands on what its backup's had heard: exportPlan's `figureTimes`.) A file without the times (made before v1.9):
 *  the day, never after the backup was made — a guess. (A day ahead of now at most: the clock there may have run ahead, and
 *  its times are in order all the same; a file mended by hand could hold any.)
 *  ⚠ THE LIMITS: a word that did reach a relay though the device never learned it had (then deleted offline); one entered
 *  elsewhere before that last contact and not read there by then — sent after it, or the contact was a send, which reads
 *  nothing; one of a reading the backup's device deleted, corrected elsewhere before that and not heard of there. */
function placeOf(said: unknown, heard: unknown, day: number, madeMs: number, now: number): number {
  if (whole(said)) return Math.min(said, Math.max(day, whole(heard) ? heard : 0), now + DAY_MS);
  return Number.isFinite(madeMs) ? Math.min(day, madeMs) : day;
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
  // An entry the journal can't read is refused, not merged: it would throw in the journal's own rule — here (R4b), at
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

  const carried = { ...settings };   // every setting the file carries, as it would be written — before R4 keeps any

  // R4 — each dated figure the file carries: this device's pair, or the backup's. Not on a device that is not in use: there
  // the backup becomes its plan, key for key.
  // "To come": past any day a device anywhere on the globe could call today (two days of slack — a figure dated on a
  // device a time zone ahead is not a mistake).
  const horizon = toLocalISO(new Date(now + TO_COME_SLACK_MS));
  // The day the backup was made — never later than today (a fast clock may have dated the file ahead).
  const madeMs = Math.min(Date.parse(backup.exportedAt), now);
  const exportDate = (like: unknown): string | number | null => (!Number.isFinite(madeMs) ? null
    : typeof like === 'number' ? madeMs : toLocalISO(new Date(madeMs)));
  const toCome = (d: unknown): boolean => (typeof d === 'string' ? d.slice(0, 10) > horizon : typeof d === 'number' && d > now + TO_COME_SLACK_MS);
  // When the backup's device last said a figure, and last heard from the others (0: the file does not say).
  const times = (typeof backup.plan.figureTimes === 'object' ? backup.plan.figureTimes : null) as { said?: Record<string, unknown> | null; heard?: unknown } | null;
  const saidThere = (figure: string): number => { const v = times?.said?.[figure]; return whole(v) ? v : 0; };
  const heardThere = whole(times?.heard) ? times.heard : 0;
  // Whose stands goes by when each was SAID (v1.10): the newer day's, and of one day the later said. But —
  // · the backup's only where it surely stood there: on a reading of its journal, or typed since the last deletion that
  //   journal knows of. It may be a deleted reading's, left showing: the deletion had come, and what it set had not.
  const lastDeletion = Object.values(r.deletedDayEvents).reduce((last, at) => Math.max(last, at), 0);
  const sound = (figure: string, asOf: string): boolean =>
    !(figure in READS) || saidThere(figure) > lastDeletion || bDays.some((e) => gives(e, figure, carried[figure], carried[asOf]));
  // · this device's not where the backup's device had heard of it and gone past it: as a sync would have it, the backup's goes
  //   out later (or a moment before: this one is an Undo's, just past an earlier restore of the same word).
  const mineStands = (figure: string, asOf: string): boolean => {
    const mine = lastWord(device.planEvents, figure), theirs = saidThere(figure);
    if (theirs === 0 || read[asOf] == null || settings[asOf] == null) return newerDate(read[asOf], settings[asOf]);   // its time or a day is missing: the newer day
    if (mine > 0 && mine <= placeOf(theirs, heardThere, Math.min(saidAt(settings[asOf]), now), madeMs, now) + BY_HAND_MS) return false;
    const theirsLater = sameSetting(read[asOf], settings[asOf]) ? theirs >= mine : newerDate(settings[asOf], read[asOf]);
    return !(theirsLater && sound(figure, asOf));
  };
  for (const asOf of APPLY_FIELDS) {
    if (!inUse || !asOf.endsWith('AsOf')) continue;
    const figure = unitOf(asOf);
    if (!APPLY_FIELDS.has(figure)) continue;
    if (!(figure in settings)) { delete settings[asOf]; continue; }   // a date with no figure: dropped
    if (toCome(read[asOf]) || !mineStands(figure, asOf)) {
      // the file's figure it is; where the file never dated it, this device's date must not go on labelling it: it
      // takes the day the backup was made (a stamp for a stamp) — never none, or any older reading would take over
      if (!(asOf in settings) && read[asOf] != null) settings[asOf] = exportDate(read[asOf]);
      continue;
    }
    delete settings[figure];   // this device's stands: left exactly as it is — not written
    delete settings[asOf];
  }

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

  // R2, whatever a note's age: the notes that hold the backup's entries back stay in the journal (the merge dropped
  // any past its 90 days), so the same file restored again finds them and answers the same.
  const records: RecordsState = {
    ...merged,
    deletions: { ...merged.deletions, ...keptMonthNotes },
    dayLogDeletions: { ...merged.dayLogDeletions, ...keptNotes },
  };

  // R4b — the three figures a reading sets, in step with the journal as the restore leaves it (the header): the backup's
  // pair, or this device's where R4 left it. Not on a device not in use (it holds no reading of its own), nor where the
  // restore is refused. Pair by pair:
  //  · it RESTS ON A READING THE JOURNAL NO LONGER HOLDS as one of the two had it — the backup's, deleted here or changed by
  //    this device's newer copy (v1.5); this device's, changed by the backup's, or one it deleted that the backup still
  //    shows (v1.10): it falls back as the journal's own rule does on a deletion, to the newest reading left. R4 is then
  //    asked again, and the other side's pair stands where its date is the newer — or, where the newest reading left does
  //    not carry the figure, wherever that side has a dated one (v1.6: one that was never dated is no figure to keep). The
  //    switch brings the reading back, and the journal's rule then sets the balances from the newest reading.
  //  · else, where the journal's newest reading is not the newest of the side the pair comes from, the journal's rule
  //    decides (v1.3, v1.4; this device's own pair too, v1.10) — but for one typed for that reading's day after it;
  //  · else the pair stands: the backup's as the file has it against its own readings, this device's as it is.
  const byReading = new Set<string>();   // the figures the journal's rule set here: a reading's word, not the file's
  if (inUse && unreadable === 0) {
    const newest = latestReading(records.dayLog);
    // A side's own newest: the same rule over its journal. "The same reading" is the same id at that side's copy — a newer
    // copy of the other's is a reading it never saw.
    const itsOwn = (days: readonly DayEvent[]): boolean => { const own = latestReading(days); return newest !== null && own !== null && own.id === newest.id && own.ts >= newest.ts; };
    const mineDays = [...heldDay.values()], filesOwn = itsOwn(bDays), mineOwn = itsOwn(mineDays);
    // Orphaned: a pair that rests on a reading the journal after the restore no longer holds so. The backup's by its own
    // journal (as after a first sync, which knows no other: `there`); this device's by either — the backup may still show the
    // reading it has deleted.
    const orphan = (theirs: boolean, figure: Figure, value: unknown, date: unknown): boolean =>
      typeof date === 'string' && restsOnReading(theirs ? bDays : [...bDays, ...mineDays], figure, value, date) && !restsOnReading(records.dayLog, figure, value, date);
    const leaves = (k: string): unknown => (k in settings ? settings[k] : read[k]);
    const asOfOf = (k: string): string | null => { const v = leaves(k); return typeof v === 'string' ? v : null; };
    for (const [figure, asOf] of READING_PAIRS) {
      if (!(figure in carried)) continue;   // the file has nothing to say of it
      const taken = figure in settings;     // the backup's pair — or this device's
      const value = leaves(figure), dated = leaves(asOf), word = lastWord(device.planEvents, figure), said = taken ? saidThere(figure) : word;
      const orphaned = orphan(taken, figure, value, dated);
      if (!orphaned && (newest === null || (taken ? filesOwn : mineOwn) || typedSince(newest, records.dayLog, figure, value, dated, said))) continue;
      const patch = deriveReadingAnchors(records.dayLog, {
        advisorActualBlocBalance: leaves('advisorActualBlocBalance') as number, advisorActualBlocBalanceAsOf: asOfOf('advisorActualBlocBalanceAsOf'),
        cbLoanBalance: leaves('cbLoanBalance') as number, cbLoanBalanceAsOf: asOfOf('cbLoanBalanceAsOf'),
        cbLiquidationPrice: leaves('cbLiquidationPrice') as number, cbLiquidationPriceAsOf: asOfOf('cbLiquidationPriceAsOf'),
      }, orphaned ? { oldDate: dated as string, [READS[figure]]: value as number } : undefined) as Record<string, unknown>;
      const moved = figure in patch;
      if (moved) { settings[figure] = patch[figure]; settings[asOf] = patch[asOf]; byReading.add(figure); }
      // It fell: R4 is asked again, of the other side's pair, a dated one (one never dated is no figure to keep). This device's
      // stands unless the backup's device had heard of it and gone past it; the backup's where it is sound. Not over the
      // reading fallen back to where its own reading is gone too, or its day is not the later; with none to fall back to,
      // only the backup's must still have its reading: a gone one is not written over another.
      const [other, otherDate] = taken ? [read[figure], read[asOf]] : [carried[figure], carried[asOf]];
      const may = taken ? !(word > 0 && word <= Math.min(said, heardThere)) : sound(figure, asOf);
      if (orphaned && typeof otherDate === 'string' && may && (taken && !moved ? true : !orphan(!taken, figure, other, otherDate))
        && (!moved || (!toCome(otherDate) && newerDate(otherDate, settings[asOf])))) {
        settings[figure] = other; settings[asOf] = otherDate; byReading.delete(figure);
      }
      // It lands on this device's own pair: kept, not written (R4).
      if (sameSetting(leaves(figure), read[figure]) && sameSetting(leaves(asOf), read[asOf])) { delete settings[figure]; delete settings[asOf]; }
    }
  }

  // The figures the restore WRITES from a reading in the journal rather than as the backup has them (R4b): the
  // preview must not say those settings change "to the backup's".
  const fromReadings = inUse ? READING_PAIRS.filter(([figure]) => figure in settings && !sameSetting(settings[figure], carried[figure])).length : 0;

  // R4, across devices — the time each dated figure the restore writes goes out with. A balance taken from a reading has no
  // word of its own in the file: it goes by the reading's day (this journal may hold it from another device).
  const said: Record<string, number> = {}, there: RestorePlan['there'] = {};
  for (const asOf of APPLY_FIELDS) {
    const figure = unitOf(asOf);
    if (figure === asOf || !(figure in settings)) continue;
    const date = asOf in settings ? settings[asOf] : read[asOf], day = Math.min(saidAt(date), now);   // the end of its day, or now while that day lasts
    said[figure] = byReading.has(figure) ? day : placeOf(saidThere(figure), heardThere, day, madeMs, now);
    if (!byReading.has(figure)) there[figure] = { said: saidThere(figure), rested: bDays.some((e) => gives(e, figure, settings[figure], date)), stands: saidThere(figure) > 0 && sound(figure, asOf) };
  }

  // The dated figures left as this device's; and of those, the ones that differ from the backup's: the preview says they stay.
  let datedKept = 0;
  const keptDiffering: string[] = [];
  for (const asOf of APPLY_FIELDS) {
    const figure = unitOf(asOf);
    if (!inUse || !asOf.endsWith('AsOf') || !APPLY_FIELDS.has(figure) || !(figure in carried) || figure in settings) continue;
    datedKept++;
    if (!sameSetting(carried[figure], read[figure])) keptDiffering.push(figure);
  }

  // The promise, checked on the result: what this device holds must still be held, at its own copy or a newer one.
  let lost = 0;
  for (const e of heldDay.values()) { const m = mergedDay.get(e.id); if (!m || m.ts < e.ts) lost++; }
  for (const e of heldMonth.values()) { const m = mergedMonth.get(e.month); if (!m || entryTs(m) < entryTs(e)) lost++; }

  // R5 — what changes, in units.
  const units = new Map<string, RestoreUndoField[]>();
  let settingsChanged = 0;
  for (const [field, after] of Object.entries(settings)) {
    const before = read[field];
    if (!sameSetting(before, after)) settingsChanged++;
    const unit = units.get(unitOf(field)) ?? [];
    unit.push({ field, before, after });
    units.set(unitOf(field), unit);
  }
  // Only what changes — and never a unit holding a number JSON cannot carry: after a reload the Undo would write null.
  const undo = [...units.values()].filter((unit) => unit.some((f) => !sameSetting(f.before, f.after)) && !unit.some((f) => unprintable(f.before)));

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
    records, settings, said, there, heard: heardThere, undo, deletedHere,
    deletedMonthsHere: Object.keys(keptMonthNotes).map(Number).sort((a, b) => a - b),
    counts: {
      inUse, days, months,
      broughtBackSpan: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null,
      settingsChanged,
      undoable: inUse && undo.length > 0
        && !planMissing({ nostrAuthEnabled: device.nostrAuthEnabled === true, viewerMode: device.viewerMode === true, planLoaded: device.planLoaded }),
      startDate: inUse && typeof settings.advisorStartDate === 'string' && settings.advisorStartDate !== device.advisorStartDate
        ? { from: device.advisorStartDate, to: settings.advisorStartDate } : null,
      datedKept, keptDiffering, fromReadings,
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
