// Batch 3 — WHAT EACH LOAN OWES, worked out the same way on every device: from the journal and the plan's log, two things that already merge the
// same in any order. Nobody sends anybody an answer. (The coins behind the loans have worked this way since v20: `deriveStrikeCollateral`.)
//
// THE RULE, for each of the two balances:
//   the newest READING that states it (by day, then by when it was first logged) — unless one was TYPED for a later day, or for that day later on.
// A reading STATES what was read off the lender; what it only carried along (`carried`) sets nothing. A reading or a typed balance dated more than two
// days ahead sets nothing until its day, and hides nothing: the one before it is in force till then. With nothing left that says a balance, the last
// figure stays, with no date: "not anchored yet".
//
// THE LOG'S WORDS (`PlanEvent.by`). 'hand' — a person typed it. 'reading' — an app's note of what its journal gave, for an app from before this piece,
// which goes by the log alone; here it only tells the last figure, where nothing else says one. 'none' — a restore was undone: the backup's words it
// names were never said, and what was typed anywhere else stands (`takenBack`). No `by` at all — a word from before this piece: it counts as typed
// only while it is the last word of its figure, has a date and no reading of the journal gives it. The first journal action settles which it was, on the
// journal as it stood (`wordsOwed`).
import type { DayEvent, ReadingFigure } from './types';
import type { PlanEvent } from '../lib/planEvents/types';
import type { PlanField } from '../store/settingsFields';
import { MAX_NOTE_NAMES, namesOf, takenBack, wholeMs } from '../lib/planEvents/fold';
import { flowVenue, orderTs, readingHorizon, statedFigure } from './logUtils';
import { toLocalISO } from '../utils/format';

export const BALANCE_FIGURES = ['advisorActualBlocBalance', 'cbLoanBalance'] as const;
export type BalanceFigure = (typeof BALANCE_FIGURES)[number];
export type Balance = { value: number; asOf: string | null };
/** The figures with a date of their own that the plan's log says: the two balances, and cold storage (its date: the moment it was typed, in ms). */
export const DATED_FIGURES = [...BALANCE_FIGURES, 'coldStorageBtc'] as const;
export type DatedFigure = (typeof DATED_FIGURES)[number];
const READS = { advisorActualBlocBalance: 'strikeBal', cbLoanBalance: 'cbBal' } as const;
export const isBalanceField = (field: string): boolean => (BALANCE_FIGURES as readonly string[]).includes(field.replace(/AsOf$/, ''));
export const asOfField = (f: DatedFigure): PlanField => `${f}AsOf` as PlanField;

type Said = { value: number; day: string | null; at: number; id: string };
const later = (a: Said, b: Said): boolean => (a.day !== b.day ? (a.day ?? '') > (b.day ?? '') : a.at !== b.at ? a.at > b.at : a.id > b.id);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The newest reading that states the balance, up to two days ahead of `now` (a device a time zone on may be a day ahead). */
export function newestReading(dayLog: readonly DayEvent[], f: BalanceFigure, now: number): Said | null {
  const horizon = readingHorizon(now);
  let best: Said | null = null;
  for (const e of dayLog) {
    if (e.kind !== 'balanceReading' || e.date > horizon) continue;
    const value = statedFigure(e, READS[f]);
    if (!finite(value)) continue;
    const one = { value, day: e.date, at: orderTs(e), id: e.id };
    if (best === null || later(one, best)) best = one;
  }
  return best;
}
const gives = (dayLog: readonly DayEvent[], f: BalanceFigure, w: Word): boolean =>
  dayLog.some((e) => e.kind === 'balanceReading' && e.date === w.day && statedFigure(e, READS[f]) === w.value);

/** One word of a dated figure: its two events (the figure's and its date's, said at one time under one mark), and what they say. */
export interface Word { events: PlanEvent[]; ts: number; value: unknown; date: unknown; day: string | null; by: PlanEvent['by']; file: boolean; of?: string[] }
const byTsThenId = (a: PlanEvent, b: PlanEvent): number => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** What ends the ids of all that one action put in the log. */
export const markOf = (e: PlanEvent): string => e.id.slice(e.id.lastIndexOf('-') + 1);
/** Every word the log holds of a dated figure, oldest first — what an Undo took back too. */
export function everyWord(log: readonly PlanEvent[], f: DatedFigure): Word[] {
  const dates = log.filter((e) => e.field === asOfField(f)).sort(byTsThenId);
  return log.filter((e) => e.field === f).sort(byTsThenId).map((e) => {
    const same = dates.filter((d) => d.ts === e.ts), date = same.find((d) => markOf(d) === markOf(e)) ?? same[same.length - 1] ?? dates[dates.length - 1];
    return { events: date ? [e, date] : [e], ts: e.ts, value: e.value, date: date?.value ?? null, day: typeof date?.value === 'string' ? date.value : null, by: e.by, file: e.file === true, of: e.of };
  });
}
/** The words that stand: without what an Undo took back, or a note that only repeated it. */
export function wordsOf(log: readonly PlanEvent[], f: DatedFigure): Word[] {
  const back = takenBack(log);
  return everyWord(log, f).filter((w) => !back.has(w.events[0]));
}
/** The backup's words this one rests on, by name (`PlanEvent.of`): itself, or those a note repeats. None: no Undo can take it back. */
const restsOn = (w: Word): string[] => [...(w.by === 'reading' ? w.of ?? [] : []), ...(w.file ? w.events.slice(0, 1).map((e) => e.id.slice(e.field.length + 1)) : [])];
/** A balance's words — and where the log has none of it at all, what the screen shows, with its day, if no reading gives it of the journal it was worked out from
 *  (`was`): typed before the plan had a log, on a phone with no key, and nothing said since. It is a word without `by`, said after that day's readings: at the
 *  day's end, or, where that is still to come, just past them. (A phone may hold the journal and not the plan: what it shows is a reading's, never typed.) */
function heardOf(log: readonly PlanEvent[], f: BalanceFigure, { value, asOf }: Balance, now: number, was: readonly DayEvent[]): Word[] {
  const words = wordsOf(log, f), today = toLocalISO(new Date(now));
  if (words.length > 0 || asOf === null || asOf > today) return words;
  const ts = asOf < today ? Date.parse(`${asOf}T23:59:59`) : Math.max(Date.parse(`${asOf}T00:00:00`), (newestReading(was, f, now)?.at ?? 0) + 1);
  const word: Word = { events: [], ts, value, date: asOf, day: asOf, by: undefined, file: false };
  return gives(was, f, word) ? [] : [word];
}

/** The balance last typed by hand, of those whose day has come — if one was. */
export function typedWord(words: readonly Word[], dayLog: readonly DayEvent[], f: BalanceFigure, now: number): Word | null {
  const horizon = readingHorizon(now), come = words.filter((w) => w.by !== 'none' && finite(w.value) && (w.day ?? '') <= horizon), last = come[come.length - 1];
  if (last !== undefined && last.by === undefined && last.day !== null && !gives(dayLog, f, last)) return last;
  return [...come].reverse().find((w) => w.by === 'hand') ?? null;
}
/** `was` — the journal `shown` was worked out from, where a pull has just brought another. */
export function settleBalance(dayLog: readonly DayEvent[], log: readonly PlanEvent[], f: BalanceFigure, shown: Balance, now: number, was: readonly DayEvent[] = dayLog): Balance {
  const { value, asOf } = standing(dayLog, heardOf(log, f, shown, now, was), f, shown, now);
  return { value, asOf };
}
/** …and where it comes from: a reading, or this word. */
function standing(dayLog: readonly DayEvent[], heard: readonly Word[], f: BalanceFigure, shown: Balance, now: number): Balance & { read?: true; word?: Word } {
  const words = heard.filter((w) => finite(w.value)), typed = typedWord(words, dayLog, f, now), read = newestReading(dayLog, f, now);
  if (typed && (read === null || later({ value: typed.value as number, day: typed.day, at: typed.ts, id: '' }, read))) return { value: typed.value as number, asOf: typed.day, word: typed };
  if (read) return { value: read.value, asOf: read.day, read: true };
  // The last figure: the last word whose day has come; an Undo's mark where no other word is left; one still to come where there is nothing else at all.
  const said = [...words].reverse(), horizon = readingHorizon(now);
  const left = said.find((w) => w.by !== 'none' && (w.day ?? '') <= horizon) ?? said.find((w) => w.by === 'none') ?? said[0];
  return left ? { value: left.value as number, asOf: null, word: left } : { value: shown.value, asOf: null };
}
const says = (w: Word | undefined, b: Balance): boolean => w !== undefined && Object.is(w.value, b.value) && w.day === b.asOf;

/** A word to be written in the log (`store/balanceWords.ts` makes its two events). `ts` absent: now. `mark` — of the word it says again: the same on every device. */
export interface DatedWord { figure: DatedFigure; value: unknown; date: unknown; by?: PlanEvent['by']; ts?: number; file?: true; of?: string[]; mark?: string }
/** What a journal action writes in the log (`was`: the journal before it; the same one, where a word of the plan or a restore is what was done). First, once:
 *  a word from before this piece is settled on the journal AS IT WAS — a typed one is said again as such, a millisecond on (the one in force, one still
 *  waiting for its day, and the one that would be in force without a restored backup's words: an Undo leaves it); one a reading gave was never typed, and
 *  needs no more than the note below: a millisecond on too, where it still stands. Then the note, where the log's last word isn't what the journal gives now:
 *  it names the backup's word it repeats, if it does (`restsOn`). Under such a word, what the journal gives alone is noted first, so that an Undo leaves what
 *  this plan itself last said. With nothing left that says one, the last figure is what a reading gave just before.
 *  `file` — a restore's own (syncSlice): all it writes goes with its Undo. */
export function wordsOwed(was: readonly DayEvent[], dayLog: readonly DayEvent[], log: readonly PlanEvent[], shown: Record<BalanceFigure, Balance>, now: number, file?: true): DatedWord[] {
  return BALANCE_FIGURES.flatMap((f): DatedWord[] => {
    const heard = heardOf(log, f, shown[f], now, was), words = heard.filter((w) => w.by !== 'none' && finite(w.value));
    // Which were typed: going by every word in the log; and by this plan's own alone, for a restored backup's may come after the balance typed last, until its Undo (D5).
    const typedOf = (side: readonly Word[]): Word[] => { const typed = typedWord(side, was, f, now); return side.filter((w, i) => w.by === undefined && w.day !== null && (w === typed || (i === side.length - 1 && !gives(was, f, w)))); };
    const again = [...new Set([words, words.filter((w) => restsOn(w).length === 0)].flatMap(typedOf))].map((w): Word => ({ ...w, by: 'hand', ts: w.ts + 1 }));
    const all = [...heard.map((w): Word => (w.by === undefined ? { ...w, by: 'reading' } : w)), ...again].sort((a, b) => a.ts - b.ts), own = all.filter((w) => restsOn(w).length === 0);
    const gave = was === dayLog ? null : newestReading(was, f, now), had: Word[] = gave ? [{ events: [], ts: now, value: gave.value, date: gave.day, day: gave.day, by: 'reading', file: false }] : [];
    const is = standing(dayLog, [...all, ...had], f, shown[f], now), alone = standing(dayLog, [...own, ...had], f, shown[f], now);
    const note = (b: Balance & { word?: Word }): DatedWord => { const of = b.word ? restsOn(b.word).slice(-MAX_NOTE_NAMES) : []; return { figure: f, value: b.value, date: b.asOf, by: 'reading', ...(of.length > 0 ? { of } : {}), ...(file ? { file } : {}) }; };
    const say = again.map((w): DatedWord => ({ figure: f, value: w.value, date: w.day, by: 'hand', ts: w.ts, ...(file || w.file ? { file: true } : w.events[0] ? { mark: markOf(w.events[0]) } : {}) }));
    // The log's last word, as an app from before this piece reads it: whatever it is.
    let last = [...everyWord(log, f), ...again].sort((a, b) => a.ts - b.ts).pop();
    if (gave && own.length < all.length && (alone.read || alone.word === had[0]) && !says(own.filter((w) => w.by !== 'none').pop(), alone)) {
      say.push(note(alone)); last = { ...had[0], value: alone.value, day: alone.asOf };
    }
    if (last === undefined ? !is.read && !is.word : (last.by !== undefined || last.day === null) && says(last, is)) return say;
    // An old word that still says it is noted at its own time, not now: a balance typed on another device since, before its update, and not heard of here yet counts
    // only while no word comes after it. (Under an id of its own: a device that has not the journal yet takes the same word for a typed one, and says that.)
    return [...say, { ...note(is), ...(last !== undefined && last.by === undefined && says(last, is) ? { ts: last.ts + 1 } : {}) }];
  });
}

/** What the log's tidy-up (`planEvents/compact`) never drops, so that it changes no answer, whatever the journal, now or later (`keep`): an Undo's mark, until a
 *  later one names all it does; the last word, and the last one typed — each with every one after it that an Undo could take back, or that waits for its day.
 *  `spare` — of those, the ones that say nothing as things stand: only an Undo still to come would ask for them, or a device that was away. Restores enough, and
 *  they alone would be more than the log can send: then the oldest go. */
export function neverDropped(log: readonly PlanEvent[], now: number): { keep: ReadonlySet<PlanEvent>; spare: ReadonlySet<PlanEvent> } {
  const horizon = readingHorizon(now), back = takenBack(log), keep = new Set<PlanEvent>(), spare = new Set<PlanEvent>();
  for (const f of DATED_FIGURES) {
    const balance = isBalanceField(f), named = new Set<string>();   // …by the marks after this word that no Undo can take back: a backup's can be
    let last = true, typed = true;                           // still looking for them: none after this word is there to stay
    let said = false, saidByHand = false, marked = false;    // …though one after it stands today: any word; a typed one; a mark
    for (const w of everyWord(log, f).reverse()) {
      const mark = w.by === 'none', hand = w.by === 'hand' || !balance;
      if (back.has(w.events[0]) || (mark ? namesOf(w).every((name) => named.has(name)) : !(hand ? typed : last))) continue;
      const come = !balance || (w.day ?? '') <= horizon, stays = restsOn(w).length === 0, silent = mark ? said || marked : !come || (!stays && (hand ? saidByHand : said));
      for (const e of w.events) { keep.add(e); if (silent) spare.add(e); }
      if (mark) { marked = true; if (!w.file) for (const name of namesOf(w)) named.add(name); }
      if (mark || !come) continue;
      said = true;
      if (hand) saidByHand = true;
      if (!stays) continue;
      last = false;
      if (hand) typed = false;
    }
  }
  return { keep, spare };
}

/** WHAT IS SAID NOW IS NEVER BEHIND what it answers (rule 3): its day is the later of today and theirs — a device a time zone on may have dated one a day
 *  ahead — and its time is just past the newest of that day, for a clock may run behind (one no clock says is passed over: `wholeMs`). `states` — the figures it states. `day` — a day picked for it: the
 *  time alone is then found. `typed` — a word of the plan's log: it answers the readings alone, for the log's own order puts it past the words there. */
export function saidNow(dayLog: readonly DayEvent[], log: readonly PlanEvent[], states: readonly ReadingFigure[], now: number, how: { day?: string; typed?: boolean } = {}): { date: string; ts: number } {
  const answers: { day: string | null; at: number }[] = [], on = (f: ReadingFigure): boolean => states.includes(f), horizon = readingHorizon(now);
  const moves = (e: DayEvent): boolean => (e.kind === 'cbCollateralReading' ? on('cbCollateral')
    : e.kind === 'deposit' || e.kind === 'withdraw' ? (e.target === 'strike' && on('strikeCollateral')) || (e.target === 'cb' && on('cbCollateral'))
    : (e.kind === 'draw' || e.kind === 'paydown') && flowVenue(e) === 'cb' && on('cbBal'));
  for (const e of dayLog) if (e.kind === 'balanceReading' ? states.some((f) => statedFigure(e, f) !== undefined) : !how.typed && moves(e)) answers.push({ day: e.date, at: orderTs(e) });
  if (!how.typed) for (const f of BALANCE_FIGURES) if (on(READS[f])) for (const w of wordsOf(log, f)) if (w.by !== 'none' && w.by !== 'reading') answers.push({ day: w.day, at: w.ts });
  const date = how.day ?? answers.reduce((d, a) => (a.day !== null && a.day > d && a.day <= horizon ? a.day : d), toLocalISO(new Date(now)));
  return { date, ts: answers.reduce((t, a) => (a.day === date && a.at >= t && wholeMs(a.at) ? a.at + 1 : t), now) };
}
