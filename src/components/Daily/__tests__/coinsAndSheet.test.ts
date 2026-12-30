// Batch 3b (BL101; spec `pbloc-spec-batch-3b-v1`, rules 4, 5 and 6) — the coins at both lenders are the last total stated and every move since, each as it now
// stands; the entry sheet states only what was typed in it; and a move corrected, deleted or brought back takes its coins along in the total saved with it, never
// in one that was typed. Played by hand in the real store, on the sheet's own rules (how EventSheet hands them on: WIRED, below, and e2e/sheetFigures.spec.ts).
// ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../../lib/nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
import { useStore } from '../../../store/useStore';
import { autoCbCollateral, autoStrikeCollateral, buildEventsFromSheet, neverStated, rebuildEditedReading, saidTogether, sheetPrefill, type SheetState } from '../eventSheetModel';
import { bucketEventToMonth, coinsHeld, READING_FIGURES, statedCbCollateral } from '../../../simulation/logUtils';
import { accruedCbBalance, cbMetrics } from '../../../simulation/cbMetrics';
import { cbFieldStart } from '../../CoinbaseLoan/cbLoanCards';
import { DAY, HOUR, MIN, T0, shown, world, type Reading } from '../../../store/__tests__/balanceWorld';
import { todayLocalISO } from '../../../utils/format';
import type { DayEvent, ReadingFigure } from '../../../simulation/types';

type Move = Extract<DayEvent, { kind: 'deposit' | 'withdraw' }>;
type Lender = 'strike' | 'cb';
const st = () => useStore.getState(), sats = (btc: number): number => Math.round(btc * 1e8) / 1e8;
const FIGURE = { strike: 'strikeCollateral', cb: 'cbCollateral' } as const;
/** The coins as the screens have them. */
const coins = (at: Lender): number => sats(at === 'cb' ? st().cbCollateralBtc : st().getCurrentBtcHeld());
const entry = <E extends DayEvent>(id: string): E => st().dayLog.find((e) => e.id === id) as E;
const stated = (id: string, at: Lender) => entry<Reading>(id).reading[FIGURE[at]];

let n = 0;
interface Hand { type: SheetState['type']; amount?: number; dir?: 'deposit' | 'withdraw'; at?: Lender; typed?: Partial<Record<ReadingFigure, number>>; day?: string }
/** The sheet, used by a person: opened, `typed` typed into its boxes and the rest left alone, saved. `day` — one picked on the calendar: its balances are left out. */
function sheet({ type, amount, dir = 'deposit', at = 'strike', typed = {}, day }: Hand): DayEvent[] {
  const s = st(), held = s.getCurrentBtcHeld(), move = { type, collateralDir: dir, effectiveTarget: at, amount: amount ?? null };
  const start = day ? null : sheetPrefill(s.dayLog, {
    strikeBal: s.advisorActualBlocBalanceAsOf === null ? null : s.advisorActualBlocBalance, strikeCollateral: held,
    cbBal: s.cbLoanBalanceAsOf === null ? null : cbFieldStart(s.cbLoanBalance, s.cbAprPct, s.cbLoanBalanceAsOf), cbCollateral: s.cbCollateralBtc, price: s.btcPrice,
  });
  const boxes: SheetState = {
    type, amount: move.amount, collateralDir: dir, collateralTarget: at, debtTarget: 'strike', pledgeToStrike: false, buyUsd: null,
    strikeBal: typed.strikeBal ?? start?.strikeBal ?? null, strikeLtv: (start?.strikeLtv ?? 0) * 100, strikeCollateral: typed.strikeCollateral ?? autoStrikeCollateral(held, { ...move, pledgeToStrike: false }),
    cbBal: typed.cbBal ?? start?.cbBal ?? null, cbLtv: (start?.cbLtv ?? 0) * 100, cbCollateral: typed.cbCollateral ?? autoCbCollateral(start?.cbCollateral ?? null, coinsHeld(s.dayLog, 'cb'), move),
    untouched: READING_FIGURES.filter((f) => !(f in typed)), neverStated: neverStated(s.dayLog),
  };
  const built = buildEventsFromSheet(boxes, s.hasCbLoan, s.btcPrice, day ?? todayLocalISO(), Date.now(), () => `e${n++}`, held, s.cbLoanBalance).filter((e) => !day || e.kind !== 'balanceReading');
  const saved = saidTogether(built, s.dayLog, s.planEvents, Date.now(), day);
  saved.forEach((e) => st().addDayEvent(e));
  return saved;
}
/** The move and the reading of one save. */
const pairOf = (saved: DayEvent[]): [Move, Reading] => [saved.find((e) => e.kind !== 'balanceReading') as Move, saved.find((e) => e.kind === 'balanceReading') as Reading];
/** All four read off the two lenders: 1 ₿ at each. */
const READ_ALL: Hand = { type: 'setBalance', typed: { strikeBal: 10_000, strikeCollateral: 1, cbBal: 43_000, cbCollateral: 1 } };

beforeEach(() => { vi.useFakeTimers({ now: T0, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); n = 0; });
afterEach(() => { vi.useRealTimers(); });

describe('the coins at a lender: the last total stated, and every move since (rule 4)', () => {
  for (const [at, name] of [['cb', 'COINBASE'], ['strike', 'STRIKE']] as const) {
    it(`⭐ LATE AT ${name} — a move logged for an earlier day, one corrected after a later entry, one another device logged meanwhile, and one whose balance row was deleted: each counts, once, as it now stands; one from before the total was read is in it`, () => {
      // Mutations: Coinbase's moves left out, as they were → red at COINBASE; what the sheet only carried taken for the last total → red, both: the late move is lost; a move dated before the stated total counted → red; no move counted → red, both; more taken out than there is, shown below zero → red, both
      const held = (w: ReturnType<typeof world>, d: string) => w.on(d, () => coins(at)), start = () => { const w = world(['mac', 'phone']); w.on('mac', () => sheet(READ_ALL)); w.settle(); w.wait(5 * DAY); return w; };

      const late = start(); late.on('mac', () => sheet({ type: 'draw', amount: 500, typed: { strikeBal: 10_500 } })); late.wait(DAY);
      const [out] = late.on('mac', () => sheet({ type: 'collateral', dir: 'withdraw', at, amount: 0.4, day: late.day(3) }));
      expect(held(late, 'mac'), `LATE AT ${name} for an earlier day`).toBe(0.6);
      if (at === 'cb') expect(late.on('mac', () => Math.round(cbMetrics(st().cbLoanBalance, st().cbCollateralBtc, 100_000, 75).liqPrice)), `LATE AT ${name} the liquidation price: not $50,000`).toBe(83_333);
      late.on('mac', () => sheet({ type: 'collateral', dir: 'withdraw', at, amount: 0.1, day: late.day(9) })); expect(held(late, 'mac'), `LATE AT ${name} from before the total was read`).toBe(0.6);
      late.on('mac', () => st().updateDayEvent({ ...out, amount: 0.3 } as DayEvent)); expect(held(late, 'mac'), `LATE AT ${name} corrected`).toBe(0.7);
      late.on('mac', () => st().deleteDayEvent(out.id)); expect(held(late, 'mac'), `LATE AT ${name} deleted`).toBe(1);
      late.on('mac', () => sheet({ type: 'collateral', dir: 'withdraw', at, amount: 5, day: late.day(3) })); expect(held(late, 'mac'), `LATE AT ${name} a slip that takes out more than there is: none, never less`).toBe(0);

      const slip = start(), [typo] = slip.on('mac', () => sheet({ type: 'collateral', at, amount: 0.5 })); slip.wait(DAY); slip.on('mac', () => sheet({ type: 'buy', amount: 0.01 })); slip.wait(DAY);
      slip.on('mac', () => st().updateDayEvent({ ...typo, amount: 0.05 } as DayEvent)); expect(held(slip, 'mac'), `LATE AT ${name} corrected after a later entry`).toBe(1.05);

      const two = start(); two.on('mac', () => sheet({ type: 'collateral', dir: 'withdraw', at, amount: 0.4 })); two.wait(HOUR); two.on('phone', () => sheet({ type: 'draw', amount: 500, typed: { strikeBal: 10_500 } })); two.settle();
      expect([held(two, 'mac'), held(two, 'phone')], `LATE AT ${name} on two devices`).toEqual([0.6, 0.6]);

      const row = start(), [, reading] = pairOf(row.on('mac', () => sheet({ type: 'collateral', dir: 'withdraw', at, amount: 0.4 }))); row.on('mac', () => st().deleteDayEvent(reading.id));
      expect(held(row, 'mac'), `LATE AT ${name} its balance row deleted`).toBe(0.6);
    });
  }

  it('⭐ LATE AT STRIKE, the month\'s record — a month keeps the coins as the journal gives them at its last reading: where that one only carried them, a move logged late for before it is in', () => {
    // mutation: the carried total recorded as it stands → red (1)
    const w = world(['mac']); w.on('mac', () => sheet(READ_ALL)); w.wait(5 * DAY); w.on('mac', () => sheet({ type: 'draw', amount: 500 })); w.wait(DAY);
    w.on('mac', () => sheet({ type: 'collateral', dir: 'withdraw', at: 'strike', amount: 0.4, day: w.day(3) }));
    const month = w.on('mac', () => st().monthlyLog.find((m) => m.month === bucketEventToMonth(todayLocalISO(), st().advisorStartDate)));
    expect(sats(month!.btcHeld!), 'LATE AT STRIKE the month').toBe(0.6);
  });

  for (const [at, name] of [['cb', 'COINBASE'], ['strike', 'STRIKE']] as const) {
    it(`⭐ SAID NOW, at ${name} — on a phone whose clock runs ten minutes behind: a total typed there just after the Mac's deposit has that deposit in it, and a withdrawal logged there just after the Mac's total comes off it`, () => {
      // Mutations: the lender's moves not among what a total answers (saidNow) → red (2: the deposit is counted on top); the total not among what a move answers (saidTogether) → red (1.5: the withdrawal is held to be in it)
      const w = world(['mac', 'phone']), phone = <R,>(act: () => R): R => w.on('phone', () => { vi.setSystemTime(w.now() - 10 * MIN); return act(); });
      const both = (): number[] => { w.settle(); return [w.on('mac', () => coins(at)), w.on('phone', () => coins(at))]; };
      w.on('mac', () => sheet(READ_ALL)); w.wait(DAY); w.on('mac', () => sheet({ type: 'collateral', at, amount: 0.5 })); expect(both(), `SAID NOW premise, ${name}`).toEqual([1.5, 1.5]);
      w.wait(MIN); phone(() => sheet({ type: 'setBalance', typed: { [FIGURE[at]]: 1.5 } })); expect(both(), `SAID NOW a total after a move, ${name}`).toEqual([1.5, 1.5]);
      w.wait(DAY); w.on('mac', () => sheet({ type: 'setBalance', typed: { [FIGURE[at]]: 1.5 } })); w.settle(); w.wait(MIN);
      phone(() => sheet({ type: 'collateral', dir: 'withdraw', at, amount: 0.4 })); expect(both(), `SAID NOW a move after a total, ${name}`).toEqual([1.1, 1.1]);
    });
  }
});

describe('a move, and the total saved with it (rule 6)', () => {
  for (const [at, name] of [['cb', 'Coinbase'], ['strike', 'Strike']] as const) {
    it(`⭐ DELETED, AND BACK, at ${name} — a move deleted takes its coins out of the total the sheet worked out, and its Undo puts them back; a total that was typed stands through both`, () => {
      // Mutations: a delete that moves no total, as it was → red (1.8); an Undo that puts nothing back → red; a typed total moved → red (1.5 to 1)
      const w = world(['mac']); w.on('mac', () => sheet(READ_ALL)); w.wait(DAY);
      const [slip, its] = pairOf(w.on('mac', () => sheet({ type: 'collateral', at, amount: 0.8 }))), now = () => w.on('mac', () => [coins(at), stated(its.id, at)]);
      expect(now(), 'DELETED premise').toEqual([1.8, 1.8]);
      w.wait(HOUR); w.on('mac', () => st().deleteDayEvent(slip.id)); expect(now(), 'DELETED').toEqual([1, 1]);
      w.wait(HOUR); w.on('mac', () => st().undoDayEventDeletion(slip)); expect(now(), 'AND BACK').toEqual([1.8, 1.8]);
      w.on('mac', () => st().undoDayEventDeletion(slip)); expect(now(), 'AND BACK a second tap').toEqual([1.8, 1.8]);

      w.wait(DAY); const [real, read] = pairOf(w.on('mac', () => sheet({ type: 'collateral', at, amount: 0.8, typed: { [FIGURE[at]]: 1.5 } }))), typed = () => w.on('mac', () => [coins(at), stated(read.id, at)]);
      expect(typed(), 'DELETED a typed total, premise').toEqual([1.5, 1.5]);
      w.on('mac', () => st().updateDayEvent({ ...real, amount: 0.3 } as DayEvent)); expect(typed(), 'DELETED a typed total, the move corrected').toEqual([1.5, 1.5]);
      w.on('mac', () => st().deleteDayEvent(real.id)); expect(typed(), 'DELETED a typed total').toEqual([1.5, 1.5]);
      w.on('mac', () => st().undoDayEventDeletion(real)); expect(typed(), 'AND BACK a typed total').toEqual([1.5, 1.5]);
    });

    it(`⭐ DELETED, AND BACK, an entry from before the list, at ${name} — nothing on it says what was typed: its total goes with the move where it holds it, and where it doesn't it stands, deleted, put back, and brought back by a restore; and so on a phone whose clock runs behind`, () => {
      // Mutations: an Undo that looks at the figures alone → red (a typed 1 comes back as 0.55); every old total moved → red; the deletion and the total it moved with two stamps → red (the move is back, its total stays 1);
      // the deletion stamped past the move alone → red, the last (0.25: on that clock the total typed and the deletion carry one stamp, by chance)
      const old = (total: number): [Move, Reading] => { const on = { date: todayLocalISO(), ts: Date.now() };
        return [{ id: 'm', ...on, kind: 'withdraw', target: at, amount: 0.45 }, { id: 'r', ...on, kind: 'balanceReading', reading: { strikeBal: 10_000, strikeLtv: 0.1, strikeCollateral: 1, cbBal: 43_000, cbLtv: 0.4, cbCollateral: 1, [FIGURE[at]]: total } }]; };
      for (const [what, total, without] of [['worked out by the sheet', 0.55, 1], ['typed', 1, 1]] as const) {
        const w = world(['mac', 'phone']); w.on('mac', () => sheet(READ_ALL)); w.wait(DAY);
        const [move, reading] = w.on('mac', () => old(total)); w.on('mac', () => { st().addDayEvent(move); st().addDayEvent(reading); }); w.settle();
        const now = (d = 'mac') => w.on(d, () => [coins(at), stated('r', at)]), backup = w.export('mac');
        expect(now(), `DELETED, an old entry, ${what}: premise`).toEqual([total, total]);
        w.wait(HOUR); w.on('mac', () => st().deleteDayEvent('m')); expect(now(), `DELETED, an old entry, ${what}`).toEqual([without, without]);
        w.settle(); expect(now('phone'), `DELETED, an old entry, ${what}: on the phone`).toEqual([without, without]);
        const there = w.fork();
        w.on('mac', () => st().undoDayEventDeletion(move)); expect(now(), `AND BACK, an old entry, ${what}`).toEqual([total, total]);
        w.settle(); expect(now('phone'), `AND BACK, an old entry, ${what}: on the phone`).toEqual([total, total]);
        there(); w.wait(HOUR); w.restore('mac', backup, true);
        expect([w.on('mac', () => entry('m') !== undefined), now()], `AND BACK, an old entry, ${what}: by a restore`).toEqual([true, [total, total]]);
      }
      // The Mac has just logged one; on the phone, ten minutes behind, its total is typed over, and the move deleted and put back.
      const w = world(['mac', 'phone']), phone = <R,>(act: () => R): R => w.on('phone', () => { vi.setSystemTime(w.now() - 10 * MIN); return act(); });
      w.on('mac', () => sheet(READ_ALL)); w.wait(DAY); const [move] = w.on('mac', () => { const saved = old(0.55); saved.forEach((e) => st().addDayEvent(e)); return saved; }); w.settle();
      phone(() => st().updateDayEvent(rebuildEditedReading(entry<Reading>('r'), { ...READ_BOXES, strikeBal: 10_000, cbBal: 43_000, strikeCollateral: 1, cbCollateral: 1, [FIGURE[at]]: 0.7 }, 100_000)));
      phone(() => st().deleteDayEvent('m')); phone(() => st().undoDayEventDeletion(move));
      expect(phone(() => [coins(at), stated('r', at)]), 'AND BACK, an old entry, on a clock that runs behind').toEqual([0.7, 0.7]);
    });
  }
});

describe('the sheet states only what was typed in it (rule 5)', () => {
  it('⭐ ONLY WHAT WAS TYPED — a balance and coins typed in Settings, then a Buy with no box touched: what Settings says stands, with its day, at both lenders; and so on another device', () => {
    // Mutations: the boxes filled from the last entry, as they were → red; what nobody typed said as read → red (dated today)
    const w = world(['mac', 'phone']); w.on('mac', () => sheet(READ_ALL)); w.wait(3 * DAY);
    w.on('mac', () => { st().setCbCollateralBtc(0.5); st().setCbLoanBalance(21_000); st().setAdvisorActualBlocBalance(9000); }); w.settle(); w.wait(2 * DAY);
    const said = w.day(2), saved = w.on('mac', () => sheet({ type: 'buy', amount: 0.01 })); w.settle();
    for (const d of ['mac', 'phone']) expect(w.on(d, () => [shown(st(), 'cb'), coins('cb'), shown(st(), 'strike'), coins('strike')]), `ONLY WHAT WAS TYPED on the ${d}`).toEqual([[21_000, said], 0.5, [9000, said], 1]);
    expect(pairOf(saved)[1].reading, 'ONLY WHAT WAS TYPED what the entry says it only carried').toMatchObject({ strikeBal: 9000, cbBal: 21_000, cbCollateral: 0.5, carried: ['strikeBal', 'strikeCollateral', 'cbBal', 'cbCollateral'] });
    w.wait(DAY); w.on('mac', () => sheet({ type: 'draw', amount: 500, typed: { strikeBal: 9500 } }));
    expect(w.on('mac', () => [shown(st(), 'strike'), shown(st(), 'cb')]), 'ONLY WHAT WAS TYPED one box typed').toEqual([[9500, w.day(0)], [21_000, said]]);
    w.wait(DAY); w.on('mac', () => sheet({ type: 'setBalance' }));
    expect(w.on('mac', () => [shown(st(), 'strike'), shown(st(), 'cb'), coins('cb')]), 'ONLY WHAT WAS TYPED "Set balance", nothing typed: all of it stands, as of today').toEqual([[9500, w.day(0)], [21_000, w.day(0)], 0.5]);
  });

  it('⭐ ONLY WHAT WAS TYPED, Coinbase\'s interest — its box opens with what is owed today: "Set balance" saved with nothing typed keeps the interest since, and a second Save that day adds none', () => {
    // mutation: the box opened with the balance as it was last said, as it was → red: 60 days' interest is gone
    const w = world(['mac']); w.on('mac', () => { useStore.setState({ cbAprPct: 7.3 }); sheet(READ_ALL); }); w.wait(60 * DAY);
    const owed = () => w.on('mac', () => Math.round(accruedCbBalance(st().cbLoanBalance, st().cbAprPct, st().cbLoanBalanceAsOf) * 100) / 100), before = owed();
    expect(before, 'ONLY WHAT WAS TYPED premise: 43,000 and 60 days of interest').toBeGreaterThan(43_500);
    for (const time of ['first', 'second']) {
      w.on('mac', () => sheet({ type: 'setBalance' }));
      expect(w.on('mac', () => shown(st(), 'cb')), `ONLY WHAT WAS TYPED interest, the ${time} Save`).toEqual([before, w.day(0)]);
    }
  });

  it('⭐ ONLY WHAT WAS TYPED, a new plan\'s sample — never said, Save after Save: a loan added later, its balance typed and its coins not: they stay carried, and the Safety card goes on asking for them; typed once, they are yours', () => {
    // Mutations: "Set balance" says all of it, the sample too → red; the coins taken for stated once one Save has carried them → red, the second
    const w = world(['mac']); w.on('mac', () => { useStore.setState({ hasCbLoan: false, cbCollateralBtc: 1.48 }); sheet({ type: 'setBalance', typed: { strikeBal: 10_000, strikeCollateral: 1 } }); }); w.wait(DAY);
    w.on('mac', () => { useStore.setState({ hasCbLoan: true }); st().setCbLoanBalance(43_000); }); w.wait(DAY);
    for (const time of ['first', 'second']) {
      const [saved] = w.on('mac', () => sheet({ type: 'setBalance' })) as Reading[];
      expect([saved.reading.cbCollateral, saved.reading.carried], `ONLY WHAT WAS TYPED a sample, the ${time} Save says`).toEqual([1.48, ['cbCollateral']]);
      expect(w.on('mac', () => [statedCbCollateral(st().dayLog), coins('cb'), shown(st(), 'cb')]), `ONLY WHAT WAS TYPED a sample, the ${time} Save`).toEqual([null, 1.48, [43_000, w.day(0)]]); w.wait(DAY);
    }
    w.on('mac', () => sheet({ type: 'setBalance', typed: { cbCollateral: 0.9 } })); expect(w.on('mac', () => [statedCbCollateral(st().dayLog), coins('cb')]), 'ONLY WHAT WAS TYPED once typed').toEqual([0.9, 0.9]);
  });

  it('⭐ ONLY WHAT WAS TYPED, every carried figure typed over later — the entry keeps its list, empty: the total typed there stands when its move is deleted', () => {
    // mutation: an empty list dropped, as if the entry were from before it → red (0.7: what is typed is just what the journal gives there, a move logged late since counted in)
    for (const at of ['cb', 'strike'] as const) {
      const w = world(['mac']); w.on('mac', () => sheet(READ_ALL)); w.wait(2 * DAY);
      const [move, reading] = pairOf(w.on('mac', () => sheet({ type: 'collateral', at, amount: 0.5, typed: { strikeBal: 10_100, cbBal: 43_100, [FIGURE[at === 'cb' ? 'strike' : 'cb']]: 1 } })));
      expect(reading.reading.carried, `ONLY WHAT WAS TYPED premise (${at}): its own sum alone is carried`).toEqual([FIGURE[at]]);
      const { strikeBal, cbBal, strikeCollateral, cbCollateral } = reading.reading, box = { ...READ_BOXES, strikeBal, cbBal: cbBal!, strikeCollateral: strikeCollateral!, cbCollateral: cbCollateral!, [FIGURE[at]]: 1.2 };
      w.on('mac', () => sheet({ type: 'collateral', dir: 'withdraw', at, amount: 0.3, day: w.day(1) })); expect(w.on('mac', () => coins(at)), `ONLY WHAT WAS TYPED premise (${at}): 0.7, and the move`).toBe(1.2);
      w.on('mac', () => { st().updateDayEvent(rebuildEditedReading(reading, box, 100_000)); st().deleteDayEvent(move.id); });
      expect(w.on('mac', () => [coins(at), entry<Reading>(reading.id).reading.carried]), `ONLY WHAT WAS TYPED (${at})`).toEqual([1.2, []]);
    }
  });

  it('⭐ ONLY WHAT WAS TYPED, wired — the sheet opens with what the app shows, marks a box as typed when it is, and hands on which were not; an edit hands on none', () => {
    // mutations: a box that doesn't mark itself → red; the marks kept from the last opening → red; the list handed to an edit → red
    const src = readFileSync('src/components/Daily/EventSheet.tsx', 'utf8').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    expect(src).toMatch(/sheetPrefill\(dayLog, \{\s*strikeBal: s\.advisorActualBlocBalanceAsOf === null \? null : s\.advisorActualBlocBalance, strikeCollateral: currentBtcHeld,\s*cbBal: s\.cbLoanBalanceAsOf === null \? null : cbFieldStart\(s\.cbLoanBalance, s\.cbAprPct, s\.cbLoanBalanceAsOf\), cbCollateral: s\.cbCollateralBtc, price: s\.btcPrice,\s*\}\)/);
    for (const [label, mark] of [['Strike BLOC balance', 'setBalTyped((t) => ({ ...t, strikeBal: true }))'], ['Coinbase loan balance', 'setBalTyped((t) => ({ ...t, cbBal: true }))'], ['Coinbase collateral (BTC)', 'setCbCollTouched(true)'], ['Strike collateral (BTC)', 'setStrikeCollTouched(true)']])
      expect(src.split('<NumberInput').find((x) => x.includes(`label="${label}"`)), `ONLY WHAT WAS TYPED ${label}`).toContain(mark);
    expect(src).toContain('untouched: READING_FIGURES.filter((f) => !{ ...balTyped, strikeCollateral: strikeCollateralTouched, cbCollateral: cbCollTouched }[f]), neverStated: neverStated(dayLog) })');
    expect(src, 'ONLY WHAT WAS TYPED an edit').toContain('...(isEdit ? {} : { untouched:');
    expect(src.match(/if \(!open\) return;\s*setConfirmDelete\(false\);\s*setBalTyped\(\{\}\);/), 'ONLY WHAT WAS TYPED at each opening, none is').not.toBeNull();
  });
});

/** The boxes an edit opens on, to be filled from the entry. */
const READ_BOXES: SheetState = { type: 'setBalance', amount: null, collateralDir: 'deposit', collateralTarget: 'strike', debtTarget: 'strike', strikeBal: 0, strikeLtv: 10, strikeCollateral: 0, pledgeToStrike: false, cbBal: 0, cbLtv: 40, cbCollateral: 0, buyUsd: null };
