// Restore (BL74, call 1) — every word the Restore screen and the Backup page say about a restore, as PURE functions of
// what `planRestore` counted (lib/backup/restorePlan). Node-tested (`restoreView.test.ts`): the components only place
// these. Kept SIMPLE on the owner's word (2026-12-15): a few plain lines — what comes back, that nothing is removed, how
// many settings change — and a warning only when one applies. ⚠ Counts and dates only: no amount is worded here.
import type { RestoreCounts } from '../../lib/backup/restorePlan';

/** Until Batch 7a a deletion was forgotten after this many days; since then the newest 400 of each kind are kept, however
 *  old (simulation/mergeRecords' NOTES_KEPT). What was forgotten before stays so: a backup older than this can bring back
 *  an entry deleted long ago (BL74, call 2: said, not fixed). */
export const DELETED_NOTE_DAYS = 90;

/** One line of the preview's list; `sub` is a quieter second line; `offer` — the line carries the one choice of the
 *  screen, "Bring them back too" (BL75). */
export interface RestoreLine { text: string; sub?: string; offer?: boolean }

/** The one choice on the preview (BL75): put back the entries that are deleted in this journal. Off unless asked. */
export const bringBackLabel = (c: RestoreCounts): string => (c.days.stayDeleted === 1 ? 'Bring it back too' : 'Bring them back too');

const count = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** "12 entries and 1 month" — day entries, then months; '' when neither. */
export function entriesAndMonths(days: number, months: number): string {
  const parts: string[] = [];
  if (days > 0) parts.push(count(days, 'entry', 'entries'));
  if (months > 0) parts.push(count(months, 'month', 'months'));
  return parts.join(' and ');
}

// ISO yyyy-mm-dd → "Dec 9, 2026" (local, no UTC shift — parse the parts, as the Journal does).
export function fmtDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

const monthNames = (ns: number[]): string => {
  const names = ns.map((n) => `Month ${n}`);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

// The balances a restore works out (restorePlan's R4), as the app's screens name them. ⚠ The preview's "is kept" is never said
// of cold storage (`LOANS`): the figure a restore keeps there is the ANCHOR, and the balance the app shows is the anchor plus the
// cold moves logged after it — a cold move the restore brings in changes it, so it could be false of what a person sees.
const LOANS = ['advisorActualBlocBalance', 'cbLoanBalance'];
const FIGURE_NAMES: Record<string, string> = { advisorActualBlocBalance: 'Strike balance', cbLoanBalance: 'Coinbase balance', coldStorageBtc: 'cold storage balance' };
/** "Your Strike balance stays", "Your Strike balance and Coinbase balance stay" — the balances by name, then the words for one or for several. */
function ofBalances(figures: string[], one: string, several: string): string {
  const names = figures.map((figure) => FIGURE_NAMES[figure] ?? figure);
  return names.length === 1 ? `Your ${names[0]} ${one}` : `Your ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} ${several}`;
}
/** Under the settings line: the loan balances here that differ from the backup's and are kept. "Is kept, not the backup's" is true of each way one is
 *  kept: a newer reading, a figure typed later, or the backup's resting on an entry this journal has deleted ("more up to date" was not always). */
const keptLine = (figures: string[]): string => ofBalances(figures, 'here is kept, not the backup’s', 'here are kept, not the backup’s');

/** What comes back: entries and months this device gains, and newer copies of ones it holds. */
const comingBack = (c: RestoreCounts) => ({ days: c.days.broughtBack + c.days.updated, months: c.months.broughtBack + c.months.updated });

const dated = (span: { from: string; to: string }): string =>
  (span.from === span.to ? `Dated ${fmtDay(span.from)}` : `Dated ${fmtDay(span.from)} to ${fmtDay(span.to)}`);

/** What this device holds and the backup's journal had deleted (v1.10): it stays, for a restore removes nothing — and it is
 *  said, for a person who had deleted it on the lost phone would look for it to be gone. */
const deletedThere = (c: RestoreCounts) => ({ what: entriesAndMonths(c.stays.days, c.stays.months), one: c.stays.days + c.stays.months === 1 });

/** The preview's list, for a device in use: what comes back, that nothing is removed, what changes — and, only where
 *  the backup holds entries this journal has deleted, that they are, with the offer to bring them back; or the other way
 *  round, that they stay. */
export function previewLines(c: RestoreCounts, bringBack = false): RestoreLine[] {
  const back = comingBack(c);
  const lines: RestoreLine[] = [];
  if (back.days + back.months > 0) {
    lines.push({ text: `Brings back ${entriesAndMonths(back.days, back.months)}`, ...(c.broughtBackSpan ? { sub: dated(c.broughtBackSpan) } : {}) });
  } else if (c.days.stayDeleted + c.months.stayDeleted === 0) {
    // never beside deleted entries: "nothing is missing" is not what a person who came for them should read
    lines.push({ text: 'Nothing is missing from your journal' });
  }
  lines.push({ text: 'Keeps everything on this device', sub: 'Nothing you logged is removed' });
  const there = deletedThere(c);
  if (there.what) {
    lines.push({ text: `${there.what} in your journal ${there.one ? 'was' : 'were'} deleted in the backup`, sub: `${there.one ? 'It stays' : 'They stay'} here${c.stays.span ? `. ${dated(c.stays.span)}` : ''}` });
  }
  // "No settings will change", never "already match the backup": a figure this device keeps can differ from the
  // backup's (R4), and so can its look. Where a loan balance does, the line under says it is kept. ⚠ Not with
  // the switch on: an entry brought back can be a newer reading than the one that sets it now (measured: 1 in 20
  // bring-backs of the replay) — the last step says what it did.
  // "To the backup's" only where every figure written IS the backup's: a balance can come out of a reading in the
  // journal instead (`fromReadings`) — the newest one left where the backup's own reading is deleted here.
  const staying = bringBack && c.days.stayDeleted > 0 ? [] : c.keptDiffering.filter((figure) => LOANS.includes(figure));
  const changes = `Changes ${count(c.settingsChanged, 'setting', 'settings')}`;
  lines.push({
    text: c.settingsChanged === 0 ? 'No settings will change' : c.fromReadings > 0 ? changes : `${changes} to the backup’s`,
    ...(staying.length > 0 ? { sub: keptLine(staying) } : {}),
  });
  // "are deleted in your journal" — true whoever deleted them and whenever (not "you deleted", not "since the backup":
  // the app removes a month itself, a deletion can come from another device, and it can be older than the backup)
  if (c.days.stayDeleted > 0) {
    lines.push({
      text: `${count(c.days.stayDeleted, 'entry', 'entries')} in the backup ${c.days.stayDeleted === 1 ? 'is' : 'are'} deleted in your journal`,
      ...(c.deletedSpan ? { sub: dated(c.deletedSpan) } : {}),
      offer: true,
    });
  }
  if (c.months.stayDeleted > 0) {
    // with the switch on, an entry brought back rolls its month again — the month then comes back with it
    const unless = bringBack && c.days.stayDeleted > 0 ? `, unless an entry you bring back restores ${c.months.stayDeleted === 1 ? 'it' : 'one'}` : '';
    lines.push({ text: `${count(c.months.stayDeleted, 'deleted month', 'deleted months')} ${c.months.stayDeleted === 1 ? 'stays' : 'stay'} deleted${unless}` });
  }
  if (c.months.otherMonth > 0) {
    lines.push({ text: `${count(c.months.otherMonth, 'month', 'months')} dated differently from yours ${c.months.otherMonth === 1 ? 'is' : 'are'} left out` });
  }
  return lines;
}

/** A restore is refused — said at the read, and again at the tap — when the backup holds an entry the journal can't
 *  read (`counts.unreadable`: the app never writes one), or when it would lose anything this device holds
 *  (`counts.lost` — never, for a journal the app wrote). */
export function refusedLine(c: RestoreCounts): string | null {
  if (c.unreadable > 0) return 'This backup has an entry the app can’t read, so it can’t be restored. Nothing was changed.';
  return c.lost > 0 ? 'This backup can’t be added without losing entries on this device. Nothing was changed.' : null;
}

/** Said when a restore stops on an error the checks above did not foresee. True before the commit (nothing was
 *  written) and after it (the commit only adds, and a bring-back only adds back). */
export const failedLine = 'The restore stopped on an error. Nothing you logged was removed.';

/** For a device not in use (no plan loaded, nothing logged): the backup simply becomes its plan. `days`, `months` —
 *  what the file holds. "Nothing logged", not "no plan": a device with no key may hold settings typed by hand. */
export function newPlanLine(days: number, months: number): string {
  const holds = entriesAndMonths(days, months);
  return `Nothing is logged on this device yet, so the backup becomes its plan${holds ? ` — ${holds}` : ''}.`;
}

/** The preview's promise of an Undo — only where the restore will leave one (`undoable`), and, with the switch on, where it does so whatever comes back. */
export function undoPromise(c: RestoreCounts, bringBack = false): string | null {
  return c.undoable && (c.undoableAnyway || !bringBack || c.days.stayDeleted === 0) ? 'You can undo the settings change afterwards.' : null;
}

/** A reason to stop and look, each only when it is true. `ageDays` — the backup's age. */
export function previewWarnings(c: RestoreCounts, ageDays: number): string[] {
  const out: string[] = [];
  const back = comingBack(c);
  if (c.noOverlap) out.push('This backup doesn’t seem to be from this plan. Check you picked the right file.');
  if (c.startDate) out.push(`Your plan’s start date will change to ${fmtDay(c.startDate.to)}.`);
  if (c.cbLoanOff) out.push('The Coinbase loan will be switched off.');   // its tabs, its coins and its debt leave every screen
  if (back.days + back.months > 0 && ageDays > DELETED_NOTE_DAYS) {
    out.push(`This backup is over ${DELETED_NOTE_DAYS} days old. It may bring back entries you deleted a long time ago.`);
  }
  return out;
}

/** The last step's line: what the restore did. `revived` — the deleted entries brought back on the owner's word;
 *  `reopened` — the signed-off months a bring-back opened again (its entry changes their totals); `revivedMoved` — the
 *  balances its readings set again; `bringBackStopped` — it stopped on an error (the restore itself stands). "Nothing
 *  was missing" only when no other clause has something to say — as the preview's "Nothing is missing". */
export function doneLine(c: RestoreCounts): string {
  if (!c.inUse) return 'The backup is now this device’s plan.';
  const back = comingBack(c);
  const left = c.days.stayDeleted - c.revived;
  const parts: string[] = [];
  if (back.days + back.months > 0) parts.push(`${entriesAndMonths(back.days, back.months)} brought back.`);
  if (c.revived > 0) parts.push(`${count(c.revived, 'deleted entry', 'deleted entries')} brought back.`);
  // a reading brought back can be the newest one that states a balance: the balance is then its — said, beside it
  if (c.revivedMoved > 0) parts.push(`Your ${c.revivedMoved === 1 ? 'balance was' : 'balances were'} updated from your newest reading.`);
  // said whenever it stopped — also where every entry is back and only the last one's month was left unrolled
  if (c.bringBackStopped) parts.push(left > 0 ? `Bringing back deleted entries stopped on an error: ${left} ${left === 1 ? 'is' : 'are'} still deleted.` : 'Bringing back deleted entries stopped on an error.');
  else if (left > 0) parts.push(`${count(left, 'deleted entry', 'deleted entries')} stayed deleted.`);
  if (c.months.stayDeleted > 0) parts.push(`${count(c.months.stayDeleted, 'deleted month', 'deleted months')} stayed deleted.`);
  if (c.months.otherMonth > 0) {
    parts.push(`${count(c.months.otherMonth, 'month', 'months')} dated differently from yours ${c.months.otherMonth === 1 ? 'was' : 'were'} left out.`);
  }
  const there = deletedThere(c);
  if (there.what) parts.push(`${there.what} deleted in the backup ${there.one ? 'is' : 'are'} still in your journal.`);
  if (parts.length === 0) parts.push('Nothing was missing from your journal.');
  if (c.reopened.length > 0) parts.push(`${monthNames(c.reopened)} ${c.reopened.length === 1 ? 'is open again and awaits' : 'are open again and await'} sign-off.`);
  parts.push(c.settingsChanged === 0 ? 'No settings changed.' : `${count(c.settingsChanged, 'setting', 'settings')} changed.`);
  return parts.join(' ');
}

/** The last step's one sentence on the balances, where the restore set one: they are the backup's, as old as it is. `syncs` — this device syncs:
 *  only there does another device's newer balance come (a device with no key hears of none). */
export function balancesLine(c: RestoreCounts, exportedAt: string, syncs: boolean, now: Date = new Date()): string | null {
  if (!c.balancesSet) return null;
  const made = new Date(exportedAt), year = made.getFullYear() === now.getFullYear() ? undefined : 'numeric' as const;
  const day = made.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year });
  return `Check your balances: this backup is from ${day}${syncs ? ', and a newer one from another device comes with the next sync' : ''}.`;
}

/** The last step's follow-up, only when a month's totals may be out of step with its entries (restorePlan's ⚠ — no
 *  re-roll): the start date changed, so every month is counted from another day; or a month's totals are from before an
 *  entry it now holds — one the restore brought in, or one only this device had. A month
 *  this journal has DELETED has no totals to lag (`staleDeleted`): its entry is in no month's until the month is rolled. */
export function doneNote(c: RestoreCounts): string | null {
  if (c.startDate) return 'Your plan’s start date changed, so some months’ totals may be out of date until you next add, edit or delete an entry in them.';
  if (c.staleMonths.length === 0) return null;
  const gone = c.staleDeleted;   // deleted in this journal: there are no totals to lag — the entry is in no month's yet
  const lagging = c.staleMonths.filter((m) => !gone.includes(m));
  const notes: string[] = [];
  if (lagging.length > 0) {
    const one = lagging.length === 1;
    notes.push(`${one ? `${monthNames(lagging)}’s totals` : `The totals for ${monthNames(lagging)}`} may not count every entry until you next add, edit or delete one in ${one ? 'that month' : 'those months'}.`);
  }
  if (gone.length > 0) {
    const one = gone.length === 1;
    notes.push(`${monthNames(gone)} ${one ? 'is' : 'are'} deleted in your journal, so what was brought back for ${one ? 'it' : 'them'} isn’t in any month’s totals yet. Add, edit or delete an entry in ${one ? 'that month' : 'each'} and it will be counted.`);
  }
  return notes.join(' ');
}

/** The Undo card's offer: how many settings would go back (restorePlan's `undoPutsBack`: a figure and its date are one). `when` — "Dec 15, 10:55 PM" on the Backup page; absent on the last step. "As they were
 *  before this restore" — after two restores that is the first one's settings, not the device's from before both; and
 *  "your journal isn't touched" holds whether or not any entry came back. */
export function undoOffer(changed: number, when?: string): string {
  const what = `Undo puts ${count(changed, 'setting', 'settings')} back as ${changed === 1 ? 'it was' : 'they were'} before this restore. Your journal isn’t touched.`;
  return when ? `You restored a backup on ${when}. ${what}` : `Changed your mind? ${what}`;
}

/** After an Undo: what went back, what a change since kept — and each balance that didn't go back, with what sets it now (Batch 3; the owner's B): a
 *  reading, for the journal is never undone (`stays`), or the newest one that is left (`moves`). */
export function undoneLine(r: { putBack: number; left: number; stays?: string[]; moves?: string[] }): string {
  const stays = r.stays ?? [], moves = r.moves ?? [];
  if (r.putBack + r.left + stays.length + moves.length === 0) return 'There was nothing to undo.';
  const parts = [r.putBack === 0 ? 'No settings were put back.' : `${count(r.putBack, 'setting', 'settings')} put back.`];
  // "changed since", not "you changed": a sync from another device changes a setting too
  if (r.left > 0) parts.push(`${count(r.left, 'setting', 'settings')} changed since the restore ${r.left === 1 ? 'was left as it is' : 'were left as they are'}.`);
  if (stays.length > 0) parts.push(`${ofBalances(stays, 'stays: your journal sets it', 'stay: your journal sets them')}.`);
  if (moves.length > 0) parts.push(`${ofBalances(moves, 'is now the newest one in your plan', 'are now the newest ones in your plan')}.`);
  return parts.join(' ');
}
