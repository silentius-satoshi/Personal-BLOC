// Batch 3 — WHAT SETS A BALANCE: the one rule (`simulation/balances.ts`), and the coins that wait with it. Each ⭐ is one
// sentence of the rule. ⚠ SYNTHETIC figures throughout: round and invented (the repo is public).
import { describe, it, expect } from 'vitest';
import { settleBalance, neverDropped, type BalanceFigure } from '../balances';
import { deriveStrikeCollateral, deriveCbCollateral, deriveColdStorage, coldMovesSinceAnchor, statedCbCollateral, unreconciledCbFlows } from '../logUtils';
import { compactPlanEvents, PLAN_LOG_BUDGET_BYTES } from '../../lib/planEvents/compact';
import { unionPlanEvents } from '../../lib/planEvents/fold';
import type { PlanEvent } from '../../lib/planEvents/types';
import type { DayEvent } from '../types';
import { toLocalISO } from '../../utils/format';

const NOW = new Date(2027, 0, 10, 12).getTime(), DAY = 86_400_000, HOUR = 3_600_000;
type Reading = Extract<DayEvent, { kind: 'balanceReading' }>;
const day = (n: number): string => toLocalISO(new Date(NOW + n * DAY));
/** A reading of day `n` (0 = today), first logged at `ts`. */
const rd = (id: string, n: number, ts: number, r: Partial<Reading['reading']>): Reading => ({ id, date: day(n), ts, kind: 'balanceReading', reading: { strikeBal: 0, strikeLtv: 0, ...r } });
const mv = (id: string, n: number, ts: number, kind: 'deposit' | 'withdraw', target: 'strike' | 'cb' | 'cold', amount: number): DayEvent => ({ id, date: day(n), ts, kind, target, amount });
const S: BalanceFigure = 'advisorActualBlocBalance', C: BalanceFigure = 'cbLoanBalance';
/** A word of the plan's log: a figure and its date, said at one time. `by` left out: a word from before this piece. */
const say = (value: number, n: number | null, ts: number, by?: PlanEvent['by'], f: BalanceFigure = S, more: Partial<PlanEvent> = {}): PlanEvent[] =>
  ([[f, value], [`${f}AsOf`, n === null ? null : day(n)]] as [PlanEvent['field'], unknown][]).map(([field, v]) => ({ id: `${field}-${ts}-ab12`, ts, device: 'd', kind: 'set', field, value: v, ...(by ? { by } : {}), ...more }));
/** What the balance is, with its date. What the screen had (7, long ago) shows only where nothing says one. */
const is = (dayLog: DayEvent[], log: PlanEvent[], f: BalanceFigure = S, now = NOW) => { const b = settleBalance(dayLog, log, f, { value: 7, asOf: '2026-01-01' }, now); return [b.value, b.asOf]; };

describe('what a balance is', () => {
  it('⭐ THE NEWEST THAT STATES IT — the latest day\'s reading, and within a day the one logged last; an edit moves neither; each loan is looked up apart', () => {
    // mutations: by ts alone → red; by the day alone → red; an edited one by its new ts → red; one reading taken for both loans → red
    const a = rd('a', -3, NOW - HOUR, { strikeBal: 1000, cbBal: 10_000 });   // logged last, for an older day
    const b = rd('z', -1, NOW - 3 * HOUR, { strikeBal: 2000, cbBal: 20_000 }), c = rd('c', -1, NOW - 2 * HOUR, { strikeBal: 3000 });   // (the ids run the other way: they settle an exact tie alone)
    expect(is([c, b, a], []), 'THE NEWEST THAT STATES IT Strike').toEqual([3000, day(-1)]);
    expect(is([c, b, a], [], C), 'THE NEWEST THAT STATES IT Coinbase, apart').toEqual([20_000, day(-1)]);
    const fixed: DayEvent = { ...b, ts: NOW, at: b.ts, reading: { ...b.reading, strikeBal: 2500 } };
    expect(is([c, fixed, a], []), 'THE NEWEST THAT STATES IT an earlier one put right').toEqual([3000, day(-1)]);
    // A note of what the journal once gave is no reading: it sets nothing while a reading does.
    expect(is([a], say(9000, 0, NOW, 'reading')), 'THE NEWEST THAT STATES IT not a note').toEqual([1000, day(-3)]);
  });

  it('⭐ TYPED LATER WINS — for a later day, or for that day later on', () => {
    // mutations: the reading always first → red; the days alone compared → red
    const read = rd('a', -2, NOW - 2 * DAY, { strikeBal: 1000 });
    expect(is([read], say(2000, -1, NOW - DAY, 'hand')), 'TYPED LATER WINS a later day').toEqual([2000, day(-1)]);
    expect(is([read], say(2000, -2, NOW - 2 * DAY + HOUR, 'hand')), 'TYPED LATER WINS that day, later on').toEqual([2000, day(-2)]);
    // …whatever the log's last word is: an app from before this piece may have noted a reading's after it.
    expect(is([read], [...say(2000, -1, NOW - DAY, 'hand'), ...say(1000, -2, NOW - HOUR, 'reading')]), 'TYPED LATER WINS over a note').toEqual([2000, day(-1)]);
  });

  it('⭐ TYPED EARLIER THAT DAY YIELDS — to a reading of that day logged after it, and to one of a later day', () => {
    // mutations: a tie of days to the typed one → red; the typed one always first → red
    const typed = say(2000, -1, NOW - DAY, 'hand');
    expect(is([rd('a', -1, NOW - DAY + HOUR, { strikeBal: 3000 })], typed), 'TYPED EARLIER THAT DAY YIELDS').toEqual([3000, day(-1)]);
    expect(is([rd('a', 0, NOW - 3 * DAY, { strikeBal: 3000 })], typed), 'TYPED EARLIER THAT DAY YIELDS a later day, though logged before').toEqual([3000, day(0)]);
  });

  it('⭐ CARRIED SETS NOTHING — a figure a reading only holds sets no balance, no date and no coins', () => {
    // mutations: `carried` not read for a balance → red; for the coins → red
    const read = rd('a', -3, NOW - 3 * DAY, { strikeBal: 1000, strikeCollateral: 1, cbBal: 10_000, cbCollateral: 2 });
    const box = rd('b', 0, NOW, { strikeBal: 1111, strikeCollateral: 1.1, cbBal: 12_000, cbCollateral: 2.2, carried: ['strikeBal', 'strikeCollateral', 'cbCollateral'] });   // Coinbase's balance alone was read
    expect([is([read, box], []), is([read, box], [], C)], 'CARRIED SETS NOTHING the balances').toEqual([[1000, day(-3)], [12_000, day(0)]]);
    expect([deriveStrikeCollateral([read, box], undefined, NOW), deriveCbCollateral([read, box], undefined, NOW)], 'CARRIED SETS NOTHING the coins').toEqual([1, 2]);
    // No list: from before this piece, or a reading of the sheet's. It states all it holds.
    expect(is([read, { ...box, reading: { ...box.reading, carried: undefined } }], []), 'CARRIED SETS NOTHING no list').toEqual([1111, day(0)]);
  });

  it('⭐ CARRIED COINS STAND IN — the one entry that stated Coinbase\'s coins deleted, the newest that still carries them says them, not a new plan\'s sample; the journal says none all the same', () => {
    // mutations: the stand-in left out → red (1.48); before what is stated → red (2.2); after the figure held here → red (1.48); the oldest one → red (2.1); one dated ahead → red (9); said to be stated → red
    const said = rd('a', -3, NOW - 3 * DAY, { cbBal: 10_000, cbCollateral: 2 });
    const box = (id: string, n: number, c: number) => rd(id, n, NOW + n * DAY, { cbBal: 12_000, cbCollateral: c, carried: ['strikeBal', 'cbCollateral'] });
    const boxes = [box('c', 0, 2.2), box('b', -1, 2.1), box('d', 9, 9)];
    expect(deriveCbCollateral([said, ...boxes], 1.48, NOW), 'CARRIED COINS STAND IN premise: stated').toBe(2);
    expect(deriveCbCollateral(boxes, 1.48, NOW), 'CARRIED COINS STAND IN').toBe(2.2);
    expect(statedCbCollateral(boxes, NOW), 'CARRIED COINS STAND IN still not said: the Safety card asks').toBeNull();
    expect(deriveCbCollateral([rd('s', 0, NOW, { cbBal: 1 })], 1.48, NOW), 'CARRIED COINS STAND IN none carries it either').toBe(1.48);
  });

  it('⭐ DELETED TAKES ITS DATE — the one before it stands, with its own; and with nothing left that says a balance, the last figure stays with no date', () => {
    // mutations: the date kept → red; the figure dropped with it → red
    const a = rd('a', -3, NOW - 3 * DAY, { strikeBal: 1000 }), b = rd('b', -1, NOW - DAY, { strikeBal: 2000 });
    const note = [...say(1000, -3, NOW - 3 * DAY + 1, 'reading'), ...say(2000, -1, NOW - DAY + 1, 'reading')];
    expect(is([a, b], note), 'DELETED TAKES ITS DATE premise').toEqual([2000, day(-1)]);
    expect(is([a], note), 'DELETED TAKES ITS DATE the one before').toEqual([1000, day(-3)]);
    expect(is([], note), 'DELETED TAKES ITS DATE nothing left').toEqual([2000, null]);
    // Nothing in the log either (a phone that never wrote a word): what it showed, as it was.
    expect(is([], []), 'DELETED TAKES ITS DATE nothing ever said').toEqual([7, '2026-01-01']);
  });

  it('⭐ AHEAD WAITS — a reading, its coins or a typed balance dated more than two days ahead sets nothing until its day', () => {
    // mutations: no horizon for a reading → red; for a typed one → red; for the coins → red; a horizon of a day → red (two devices, two time zones)
    const read = rd('a', -1, NOW - DAY, { strikeBal: 1000, strikeCollateral: 1, cbCollateral: 2 });
    const next = (n: number) => rd('b', n, NOW, { strikeBal: 2000, strikeCollateral: 1.5, cbCollateral: 2.5 });
    const all = (e: DayEvent, now = NOW) => [is([read, e], [], S, now), deriveStrikeCollateral([read, e], undefined, now), deriveCbCollateral([read, e], undefined, now)];
    expect(all(next(2)), 'AHEAD WAITS two days ahead counts').toEqual([[2000, day(2)], 1.5, 2.5]);
    expect(all(next(3)), 'AHEAD WAITS three days ahead').toEqual([[1000, day(-1)], 1, 2]);
    expect(all(next(3), NOW + DAY), 'AHEAD WAITS a day on').toEqual([[2000, day(3)], 1.5, 2.5]);
    const typed = say(3000, 3, NOW, 'hand');
    expect([is([read], typed), is([read], typed, S, NOW + DAY)], 'AHEAD WAITS typed').toEqual([[1000, day(-1)], [3000, day(3)]]);
  });

  it('⭐ AHEAD HIDES NOTHING (D6) — typed for two days ago, then one typed on a clock a month fast: the one before it is in force until that day', () => {
    // mutations: the last typed word looked up without its day → red; the last word of all taken for the figure left → red
    const read = rd('a', -5, NOW - 5 * DAY, { strikeBal: 1000 }), before = say(2000, -2, NOW - 2 * DAY, 'hand'), ahead = say(9000, 30, NOW + 30 * DAY, 'hand');
    expect(is([read], [...before, ...ahead]), 'AHEAD HIDES NOTHING').toEqual([2000, day(-2)]);
    expect(is([read], [...before, ...ahead], S, NOW + 30 * DAY), 'AHEAD HIDES NOTHING its day').toEqual([9000, day(30)]);
    // …a word from before this piece too, which counts while it is the last whose day has come
    expect(is([read], [...say(2000, -2, NOW - 2 * DAY), ...ahead]), 'AHEAD HIDES NOTHING an old word').toEqual([2000, day(-2)]);
    // …and nothing left but notes: the last whose day has come is the figure that stays
    expect(is([], [...say(2000, -2, NOW - 2 * DAY, 'reading'), ...say(9000, 30, NOW, 'reading')]), 'AHEAD HIDES NOTHING the figure left').toEqual([2000, null]);
  });

  it('an old word (from before this piece) counts as typed only while it is the last, and no reading gives it', () => {
    const read = rd('a', -3, NOW - 3 * DAY, { strikeBal: 1000 });
    expect(is([read], say(2000, -1, NOW - DAY))).toEqual([2000, day(-1)]);
    expect(is([read], [...say(2000, -1, NOW - DAY), ...say(1000, -3, NOW - HOUR)])).toEqual([1000, day(-3)]);   // the last is the reading's: the one before was not in force
    // …given by a reading that is gone since: still the last word, and no reading gives it now — what tells it from a typed one is settled at the first action (OLD WORDS SETTLE ONCE)
    expect(is([], say(1000, -3, NOW - HOUR))).toEqual([1000, day(-3)]);
    // …and one with no date was never typed: the app dates whatever is typed. mutation: a word with no date taken for a typed one → red
    expect(is([], [...say(2000, -1, NOW - DAY, 'hand'), ...say(60_000, null, NOW - HOUR)]), 'no date').toEqual([2000, day(-1)]);
  });
});

describe('the same facts, the same answer', () => {
  it('⭐ ANY ORDER, ONE ANSWER — the journal in any order, the log heard in any order: each balance is the same', () => {
    // mutations: the last in the list taken on a tie → red; the log read as it came, not by its time → red
    const journal: DayEvent[] = [rd('a', -3, NOW - 3 * DAY, { strikeBal: 1000, cbBal: 10_000 }), rd('b', -1, NOW - DAY, { strikeBal: 2000 }), rd('c', -1, NOW - DAY, { strikeBal: 3000, cbBal: 30_000 }),
      rd('d', 0, NOW, { strikeBal: 4000, cbBal: 40_000, carried: ['cbBal'] }), rd('e', 9, NOW, { strikeBal: 5000, cbBal: 50_000 }), mv('m', -1, NOW, 'deposit', 'strike', 0.1)];
    const words = [say(6000, -1, NOW - DAY + 1, 'hand'), say(6500, 0, NOW, 'hand'), say(7000, 0, NOW - 1, 'reading'), say(8000, 20, NOW + DAY, 'hand'), say(60_000, -1, NOW - DAY, 'hand', C), say(61_000, -1, NOW - DAY + 5, undefined, C)];
    let seed = 7; const chance = () => { seed = (seed * 48_271) % 2_147_483_647; return seed / 2_147_483_647; };
    const shuffled = <T,>(list: readonly T[]): T[] => list.map((x) => [chance(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    const answers = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const some = <T,>(list: readonly T[]): T[] => shuffled(list).slice(0, 1 + Math.floor(chance() * list.length)), j = some(journal), few = some(words), one = JSON.stringify([S, C].map((f) => is(j, few.flat(), f)));
      expect(JSON.stringify([S, C].map((f) => is(shuffled(j), shuffled(few.flat()), f))), 'ANY ORDER, ONE ANSWER').toBe(one);
      // …and the log heard in parts, each joined to the last
      const heard = shuffled(few).reduce<PlanEvent[]>((log, w) => unionPlanEvents(log, w), []);
      expect(JSON.stringify([S, C].map((f) => is(shuffled(j), heard, f))), 'ANY ORDER, ONE ANSWER in parts').toBe(one);
      answers.add(one);
    }
    expect(answers.size, 'ANY ORDER, ONE ANSWER premise: they were not all one').toBeGreaterThan(20);
  });
});

describe('⭐ THE TIDY-UP KEEPS THE TYPED ONE', () => {
  const others = (n: number, ts: number, size = 1): PlanEvent[] => Array.from({ length: n }, (_, i) => ({ id: `income-${ts + i * 20_000}-0000`, ts: ts + i * 20_000, device: 'd', kind: 'set', field: 'income', value: 'x'.repeat(size) }));
  const kept = (log: PlanEvent[], now = NOW) => compactPlanEvents(log, now).filter((e) => e.field === S).map((e) => e.value);
  it('⭐ THE TIDY-UP KEEPS THE TYPED ONE — a hundred days old, within a burst, or with no room left; and an Undo\'s mark with it', () => {
    // mutations: `neverDropped` left out of compaction → red, each way; the mark not kept → red
    const typed = say(2000, -100, NOW - 100 * DAY, 'hand');
    expect(kept([...typed, ...say(1000, -99, NOW - 99 * DAY, 'reading')]), 'THE TIDY-UP KEEPS THE TYPED ONE a hundred days on').toEqual([2000, 1000]);
    expect(kept([...say(2000, 0, NOW - 2000, 'hand'), ...say(1000, 0, NOW - 1000, 'reading')]), 'THE TIDY-UP KEEPS THE TYPED ONE in a burst').toEqual([2000, 1000]);
    const full = [...say(2000, -2, NOW - 2 * DAY, 'hand'), ...say(1000, -2, NOW - 2 * DAY + 60_000, 'reading'), ...others(60, NOW - DAY, 900)];
    expect(JSON.stringify(full).length, 'THE TIDY-UP KEEPS THE TYPED ONE premise: too much').toBeGreaterThan(PLAN_LOG_BUDGET_BYTES);
    expect(kept(full), 'THE TIDY-UP KEEPS THE TYPED ONE with no room').toEqual([2000, 1000]);
    const undone = [...say(3000, -100, NOW - 100 * DAY, 'none'), ...say(1000, -99, NOW - 99 * DAY, 'reading')];
    expect(kept(undone), 'THE TIDY-UP KEEPS THE TYPED ONE an Undo\'s mark').toEqual([3000, 1000]);
  });
  it('⭐ THE TIDY-UP KEEPS THE TYPED ONE, all that may yet stand (D5, D6) — under a backup\'s word, which can be taken back; under one that waits for its day; and no more', () => {
    // mutations: the last typed word alone kept → red, both; every typed word kept → red
    const old = say(1000, -120, NOW - 120 * DAY, 'hand'), mine = say(2000, -110, NOW - 110 * DAY, 'hand'), file = say(3000, -100, NOW - 100 * DAY, 'hand', S, { file: true });
    expect(kept([...old, ...mine, ...file]), 'THE TIDY-UP KEEPS THE TYPED ONE under a backup\'s').toEqual([2000, 3000]);
    expect(kept([...old, ...mine, ...say(9000, 30, NOW - 99 * DAY, 'hand')]), 'THE TIDY-UP KEEPS THE TYPED ONE under one ahead').toEqual([2000, 9000]);
    expect(neverDropped([...old, ...mine], NOW).keep.size, 'THE TIDY-UP KEEPS THE TYPED ONE and no more').toBe(2);
    // What an Undo took back holds nothing up: the one before it is the last again.
    const back = say(2000, -110, NOW - 99 * DAY, 'none', S, { of: [`${NOW - 100 * DAY}-ab12`] });
    expect(kept([...old, ...mine, ...file, ...back]), 'THE TIDY-UP KEEPS THE TYPED ONE once undone').toEqual([2000, 2000]);
    // …and no mark is ever dropped, under a word typed since too.
    expect(kept([...file, ...back, ...say(4000, -95, NOW - 95 * DAY, 'hand'), ...say(5000, -94, NOW - 94 * DAY, 'hand')]), 'THE TIDY-UP KEEPS THE TYPED ONE every mark').toEqual([2000, 5000]);
  });
  it('⭐ THE TIDY-UP KEEPS THE TYPED ONE, one mark for many — a mark goes once a later one names all it does (every Undo takes over the names before it); never for a backup\'s, which can be taken back itself', () => {
    // mutations: a mark let go for any later one → red; a backup's counted with the rest → red; every mark kept → red
    const mark = (value: number, ago: number, of: string[], more: Partial<PlanEvent> = {}) => say(value, -ago, NOW - ago * DAY, 'none', S, { of, ...more }), last = say(9000, -92, NOW - 92 * DAY, 'reading');
    const first = mark(1, 100, ['5-aaaa', '6-bbbb']);
    expect(kept([...first, ...mark(2, 99, ['5-aaaa', '6-bbbb', '7-cccc']), ...last]), 'THE TIDY-UP KEEPS THE TYPED ONE one mark for many: all its names').toEqual([2, 9000]);
    expect(kept([...first, ...mark(2, 99, ['6-bbbb', '7-cccc']), ...last]), 'THE TIDY-UP KEEPS THE TYPED ONE one mark for many: some of them').toEqual([1, 2, 9000]);
    expect(kept([...first, ...mark(2, 99, ['5-aaaa', '6-bbbb'], { file: true }), ...last]), 'THE TIDY-UP KEEPS THE TYPED ONE one mark for many: a backup\'s').toEqual([1, 2, 9000]);
    // …and one that was taken back itself says nothing: ordinary history.
    expect(kept([...mark(2, 99, ['5-aaaa'], { file: true }), ...mark(3, 98, [`${NOW - 99 * DAY}-ab12`]), ...last]), 'THE TIDY-UP KEEPS THE TYPED ONE one mark for many: taken back').toEqual([3, 9000]);
  });
  it('⭐ THE TIDY-UP KEEPS THE TYPED ONE, with no room left — two hundred restores never undone: the log fits; the oldest of what an Undo could yet uncover went, and nothing that counts', () => {
    // mutations: they are never let go → red: past what can be sent; let go newest first → red; the one typed here with them → red; a figure without its date → red
    const own = say(2000, -9, NOW - 9 * DAY, 'hand'), theirs = Array.from({ length: 200 }, (_, i) => say(3000 + i, -8, NOW - 8 * DAY + i * 1_800_000, 'hand', S, { file: true }));
    const size = (log: PlanEvent[]) => new TextEncoder().encode(JSON.stringify({ events: log })).length, undo = (n: number) => say(1, 0, NOW - HOUR, 'none', S, { of: theirs.slice(200 - n).map(([e]) => `${e.ts}-ab12`) });
    const log = [...others(200, NOW - 9 * DAY, 40), ...own, ...theirs.flat()], tidy = compactPlanEvents(log, NOW), values = kept(log) as number[];
    expect([size(log) > 2 * PLAN_LOG_BUDGET_BYTES, size(tidy) <= PLAN_LOG_BUDGET_BYTES, tidy.filter((e) => e.field === 'income').length], 'THE TIDY-UP KEEPS THE TYPED ONE, no room: it fits, and the history went first').toEqual([true, true, 1]);
    expect(values, 'THE TIDY-UP KEEPS THE TYPED ONE, no room: the one typed here, and the newest').toEqual([2000, ...Array.from({ length: values.length - 1 }, (_, i) => 3201 - values.length + i)]);
    expect([values.length > 50, tidy.filter((e) => e.field === `${S}AsOf`).length], 'THE TIDY-UP KEEPS THE TYPED ONE, no room: whole words').toEqual([true, values.length]);
    expect(compactPlanEvents(tidy, NOW), 'THE TIDY-UP KEEPS THE TYPED ONE, no room: once is enough').toEqual(tidy);
    for (const [n, v] of [[0, 3199], [1, 3198], [30, 3169], [200, 2000]]) expect(is([], n > 0 ? [...tidy, ...undo(n)] : tidy)[0], `THE TIDY-UP KEEPS THE TYPED ONE, no room: ${n} undone`).toBe(v);
  });
  it('⭐ THE TIDY-UP KEEPS THE TYPED ONE, with no room left, what says the balance as things stand — though it is the oldest there is, under two hundred that wait for a far day', () => {
    // mutations: a backup's word let go with the rest → red; one under an app's note → red; the mark let go, where nothing else says a balance → red; the last word of all let go → red (the last log)
    const own = say(2000, -9, NOW - 9 * DAY, 'hand'), theirs = say(2500, -9, NOW - 9 * DAY + HOUR, 'hand', S, { file: true }), wait = Array.from({ length: 200 }, (_, i) => say(4000 + i, 300, NOW - 8 * DAY + i * 1_800_000, 'hand')).flat();
    const note = say(2700, -9, NOW - 9 * DAY + 2 * HOUR, 'reading'), undone = say(2600, null, NOW - 9 * DAY + 2 * HOUR, 'none', S, { of: [`${NOW - 9 * DAY + HOUR}-ab12`] });
    for (const [what, log, v] of [['a backup\'s', [...own, ...theirs], 2500], ['…under a note', [...own, ...theirs, ...note], 2500], ['an Undo\'s mark', [...theirs, ...undone], 2600]] as [string, PlanEvent[], number][]) {
      const tidy = compactPlanEvents([...log, ...wait], NOW);
      expect([JSON.stringify(tidy).length < PLAN_LOG_BUDGET_BYTES, is([], log)[0], is([], tidy)], `THE TIDY-UP KEEPS THE TYPED ONE, no room: ${what}`).toEqual([true, v, is([], log)]);
    }
    // …and with no room at all (one setting alone is too large) every one that waits goes, but for the last word of all: an app from before this piece goes by it.
    const huge: PlanEvent = { id: `viewers-${NOW}-0000`, ts: NOW, device: 'd', kind: 'set', field: 'viewers', value: 'x'.repeat(PLAN_LOG_BUDGET_BYTES) };
    expect(kept([...own, ...wait, huge]), 'THE TIDY-UP KEEPS THE TYPED ONE, no room: the last word').toEqual([2000, 4199]);
  });
  it('⭐ THE TIDY-UP KEEPS THE TYPED ONE, measured — the tidied log gives what the whole one does: whatever the journal, now or months on, and once an Undo takes the backup\'s words back', () => {
    // mutations: the last word left to age out where it is a note → red; the words before a backup's left to → red; those before one ahead → red; a mark let go → red
    let seed = 11; const chance = () => { seed = (seed * 48_271) % 2_147_483_647; return seed / 2_147_483_647; }, of = <T,>(list: readonly T[]): T => list[Math.floor(chance() * list.length)];
    let dropped = 0, undone = 0, ahead = 0, folded = 0;
    for (let k = 0; k < 4000; k++) {
      const log: PlanEvent[] = [], files: string[] = [], named: string[] = [];   // the words an Undo can take back; those one did
      let at = NOW - 125 * DAY, n = 1000;
      for (let i = 1 + Math.floor(chance() * 12); i > 0; i--) {
        at += of([1000, 4000, HOUR, 9 * DAY, 45 * DAY]);
        const what = chance(), its = Math.round((at - NOW) / DAY) + of([0, 0, -1, -3, 12, 40]), repeated = files.length > 0 && chance() < 0.5 ? of(files) : null;
        const more: Partial<PlanEvent> = what < 0.35 ? { file: true } : what < 0.6 && repeated ? { of: [repeated] } : {};
        if (what >= 0.85 && files.length > 0) {   // an Undo: most take over the names before them; some came with a backup, and can be taken back
          const back = files.splice(0, 1 + Math.floor(chance() * files.length)), theirs = chance() < 0.25, over = chance() < 0.8 ? [...named] : [];
          log.push(...say(n, its, at, 'none', S, { of: [...over, ...back], ...(theirs ? { file: true } : {}) })); folded += over.length > 0 ? 1 : 0;
          if (theirs) files.push(`${at}-ab12`, ...back); else named.push(...back);
        }
        else log.push(...say(chance() < 0.3 ? n : ++n, its, at, what < 0.2 ? 'hand' : what < 0.6 ? 'reading' : what < 0.75 ? 'hand' : undefined, S, more));
        if (more.file) files.push(`${at}-ab12`);
      }
      const words = log.filter((e) => e.field === S), dates = log.filter((e) => e.field !== S), days = [...dates.map((e) => e.value as string), day(-1)];
      const journal = Array.from({ length: Math.floor(chance() * 3) }, (_, i): DayEvent => { const w = Math.floor(chance() * words.length); return { ...rd(`r${i}`, 0, words[w].ts + of([-1, 1]), { strikeBal: chance() < 0.5 ? (words[w].value as number) : 5000 + i }), date: chance() < 0.7 ? days[w] : of(days) }; });
      const tidy = compactPlanEvents(log, NOW), undo = files.length > 0 ? say(9999, 0, at + 1, 'none', S, { of: files }) : [];
      dropped += tidy.length < log.length ? 1 : 0; undone += undo.length > 0 ? 1 : 0;
      for (const now of [NOW, NOW + 3 * DAY, NOW + 20 * DAY, NOW + 120 * DAY]) {
        const whole = [is(journal, log, S, now), is(journal, [...log, ...undo], S, now)]; ahead += now > NOW && whole[0][0] !== is(journal, log)[0] ? 1 : 0;
        expect([is(journal, tidy, S, now), is(journal, [...tidy, ...undo], S, now)], `THE TIDY-UP KEEPS THE TYPED ONE, measured: ${k}`).toEqual(whole);
        expect([is(journal, compactPlanEvents(tidy, now), S, now), is(journal, compactPlanEvents([...tidy, ...undo], now), S, now)], `THE TIDY-UP KEEPS THE TYPED ONE, measured, tidied again: ${k}`).toEqual(whole);
      }
    }
    expect([dropped > 1500, undone > 1000, ahead > 300, folded > 200], `THE TIDY-UP KEEPS THE TYPED ONE, measured: it reached them ${JSON.stringify([dropped, undone, ahead, folded])}`).toEqual([true, true, true, true]);
  }, 60_000);
});

describe('⭐ A MOVE WAITS FOR ITS DAY (D3)', () => {
  const anchor = rd('a', -5, NOW - 5 * DAY, { strikeBal: 20_000, strikeCollateral: 1, cbCollateral: 2 });
  it('⭐ A MOVE WAITS FOR ITS DAY — a deposit dated ten days ahead is not in the coins until then, and with its reading it is counted once', () => {
    const ahead = mv('d', 10, NOW, 'deposit', 'strike', 0.1);
    expect(deriveStrikeCollateral([anchor, ahead], undefined, NOW), 'A MOVE WAITS FOR ITS DAY the deposit').toBe(1);
    // the sheet's own Save: the deposit, and the reading that states the total after it — at one place in one day
    const both = [anchor, ahead, rd('r', 10, NOW, { strikeCollateral: 1.1 })];
    expect(deriveStrikeCollateral(both, undefined, NOW), 'A MOVE WAITS FOR ITS DAY with its reading').toBe(1);
    expect(deriveStrikeCollateral(both, undefined, NOW + 8 * DAY), 'A MOVE WAITS FOR ITS DAY two days before it, both').toBe(1.1);
    // a reading of today that never heard of it, then the day comes: on top of that one, once
    const today = rd('t', 0, NOW + 1, { strikeCollateral: 1 });
    expect([deriveStrikeCollateral([...both, today], undefined, NOW), deriveStrikeCollateral([...both, today], undefined, NOW + 10 * DAY)], 'A MOVE WAITS FOR ITS DAY with today\'s reading').toEqual([1, 1.1]);
  });
  it('⭐ A MOVE WAITS FOR ITS DAY, its other half — coins sent from Strike to cold storage leave the one as they reach the other', () => {
    const log = [anchor, mv('w', 10, NOW, 'withdraw', 'strike', 0.25), mv('c', 10, NOW, 'deposit', 'cold', 0.25)], typedAt = NOW - 5 * DAY;
    const coins = (at: number) => [deriveStrikeCollateral(log, undefined, at), deriveColdStorage(log, 0.5, typedAt, at), coldMovesSinceAnchor(log, typedAt, at)];
    expect(coins(NOW), 'A MOVE WAITS FOR ITS DAY neither half').toEqual([1, 0.5, 0]);
    expect(coins(NOW + 8 * DAY), 'A MOVE WAITS FOR ITS DAY both halves').toEqual([0.75, 0.75, 1]);
    // Never dated (from before cold storage had a date): every move counts, but for one still to come.
    expect(deriveColdStorage(log, 0.5, null, NOW), 'A MOVE WAITS FOR ITS DAY no date').toBe(0.5);
  });
  it('⭐ A MOVE WAITS FOR ITS DAY, to Coinbase — the reading that states its coins waits with it', () => {
    const log = [anchor, mv('w', 10, NOW, 'withdraw', 'strike', 0.25), mv('c', 10, NOW, 'deposit', 'cb', 0.25), rd('r', 10, NOW, { strikeCollateral: 0.75, cbCollateral: 2.25 })];
    const coins = (at: number) => [deriveStrikeCollateral(log, undefined, at), deriveCbCollateral(log, undefined, at)];
    expect([coins(NOW), coins(NOW + 8 * DAY)], 'A MOVE WAITS FOR ITS DAY Coinbase').toEqual([[1, 2], [0.75, 2.25]]);
  });
  it('⭐ A MOVE WAITS FOR ITS DAY, a loan — a Coinbase borrow dated ahead is not yet missing from the balance, nor does a reading dated ahead answer one', () => {
    const read = rd('b', -3, NOW - 3 * DAY, { cbBal: 30_000 });
    const borrow = (id: string, n: number): DayEvent => ({ id, date: day(n), ts: NOW + n, kind: 'draw', target: 'cb', amount: 1_000 });
    const none = unreconciledCbFlows([read, borrow('x', 10)], NOW);
    expect([none.events.length, none.suggestedCbBal], 'A MOVE WAITS FOR ITS DAY the borrow').toEqual([0, 30_000]);
    const open = unreconciledCbFlows([read, borrow('y', -1), rd('later', 10, NOW, { cbBal: 40_000 })], NOW);
    expect([open.events.map((e) => e.id), open.anchorCbBal, open.suggestedCbBal], 'A MOVE WAITS FOR ITS DAY the reading').toEqual([['y'], 30_000, 31_000]);
    expect(unreconciledCbFlows([read, borrow('x', 10)], NOW + 8 * DAY).events.length, 'A MOVE WAITS FOR ITS DAY its day').toBe(1);
  });
});
