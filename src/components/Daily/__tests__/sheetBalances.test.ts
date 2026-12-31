// Batch 3 — what the entry sheet, the Safety card's boxes and Quick Setup say of each loan's balance: only what was read or changed there (D2), and never
// behind what it answers (D4). The rule they feed is tested in simulation/__tests__/balances.test.ts. ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../../lib/nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
import { useStore } from '../../../store/useStore';
import {
  aheadNote, autoCbCollateral, buildEventsFromSheet, collateralAvailableFor, moveDone, rebuildEditedReading, saidTogether, sheetPrefill, totalHoldingsAfter, waitsForItsDay, type SheetState,
} from '../eventSheetModel';
import { planCbCollateralOf } from '../../Almanac/planRun';
import { changedHere } from '../../SimpleMode/balanceBoxes';
import { bucketEventToMonth, coinsHeld } from '../../../simulation/logUtils';
import { cbMetrics } from '../../../simulation/cbMetrics';
import { DAY, HOUR, MIN, START, T0, shown, type Reading } from '../../../store/__tests__/balanceWorld';
import { toLocalISO, todayLocalISO } from '../../../utils/format';
import type { DayEvent } from '../../../simulation/types';

const st = () => useStore.getState();
const day = (n: number): string => toLocalISO(new Date(T0 + n * DAY));
const rd = (id: string, n: number, ts: number, reading: Partial<Reading['reading']>): Reading => ({ id, date: day(n), ts, kind: 'balanceReading', reading: { strikeBal: 0, strikeLtv: 0, ...reading } });
const code = (file: string): string => readFileSync(`src/components/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const readings = (): Reading[] => st().dayLog.filter((e): e is Reading => e.kind === 'balanceReading');

let n = 0;
/** The sheet as a person leaves it: these figures, for today unless a day is given. */
const SHEET: SheetState = {
  type: 'setBalance', amount: null, collateralDir: 'deposit', collateralTarget: 'strike', debtTarget: 'strike', strikeBal: 7770, strikeLtv: 10, strikeCollateral: 1.77,
  pledgeToStrike: false, cbBal: 77_700, cbLtv: 40, cbCollateral: 2.77, buyUsd: null,
};
/** Save, as EventSheet does it for an entry to add. */
const save = (s: Partial<SheetState>, on?: string): DayEvent[] => {
  const events = saidTogether(buildEventsFromSheet({ ...SHEET, ...s }, true, 100_000, on ?? todayLocalISO(), Date.now(), () => `s${n++}`, 0, 0), st().dayLog, st().planEvents, Date.now(), on);
  events.forEach((e) => st().addDayEvent(e));
  return events;
};
/** What today's sheet opens with: what the app shows, a balance with no date being none yet (EventSheet does this; ONLY WHAT WAS TYPED in coinsAndSheet.test.ts pins it wired). */
const opens = (at = T0) => sheetPrefill(st().dayLog, {
  strikeBal: st().advisorActualBlocBalanceAsOf === null ? null : st().advisorActualBlocBalance, strikeCollateral: st().getCurrentBtcHeld(),
  cbBal: st().cbLoanBalanceAsOf === null ? null : st().cbLoanBalance, cbCollateral: st().cbCollateralBtc, price: 100_000,
}, at);
/** The fields as an edit opens them, some then changed. */
const fields = (e: Reading, changed: Partial<SheetState>): SheetState => ({
  ...SHEET, strikeBal: e.reading.strikeBal, strikeLtv: e.reading.strikeLtv * 100, strikeCollateral: e.reading.strikeCollateral ?? null,
  cbBal: e.reading.cbBal ?? null, cbLtv: (e.reading.cbLtv ?? 0) * 100, cbCollateral: e.reading.cbCollateral ?? null, ...changed,
});

beforeEach(() => { vi.useFakeTimers({ now: T0, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); useStore.setState({ ...START }, true); n = 0; });
afterEach(() => { vi.useRealTimers(); });

describe('⭐ STAYS CARRIED (D2)', () => {
  it('⭐ STAYS CARRIED, an edit — the Coinbase box\'s entry corrected in the sheet: Strike\'s balance beside it was never read, and still sets nothing', () => {
    // mutations: the list left behind by the edit → red (Strike back at the mistyped $5,000); a changed figure kept on the list → red below
    st().addDayEvent(rd('typo', -3, T0 - 3 * DAY, { strikeBal: 5000, cbBal: 9000 }));
    vi.setSystemTime(T0 - DAY); st().emitBalanceReading({ cbBal: 10_000 });
    vi.setSystemTime(T0);
    const typo = readings().find((e) => e.id === 'typo')!, box = readings().find((e) => e.id !== 'typo')!;
    expect(box.reading.carried, 'STAYS CARRIED premise: the box read Coinbase\'s balance alone').toEqual(['strikeBal', 'cbCollateral']);
    st().updateDayEvent({ ...typo, reading: { ...typo.reading, strikeBal: 5500 } });
    st().updateDayEvent(rebuildEditedReading(box, fields(box, { cbBal: 10_100 }), 100_000));
    expect(shown(st(), 'cb'), 'STAYS CARRIED the correction lands').toEqual([10_100, day(-1)]);
    expect(shown(st(), 'strike'), 'STAYS CARRIED Strike, from the entry that read it').toEqual([5500, day(-3)]);
  });
  it('⭐ STAYS CARRIED, less what was changed — a figure corrected in the sheet is read from then on, and only that one; the list stays, though nothing is left on it', () => {
    // mutation: an empty list dropped → red (a reading without one is from before it, and a deleted move could take its coins out of a total typed here)
    const box = rd('box', -1, 7, { strikeBal: 5000, cbBal: 10_000, cbLtv: 0.4, cbCollateral: 2, carried: ['strikeBal', 'cbCollateral'] });
    const after = (changed: Partial<SheetState>) => (rebuildEditedReading(box, fields(box, changed), 100_000) as Reading).reading.carried;
    expect(after({ strikeBal: 5100 }), 'STAYS CARRIED Strike changed').toEqual(['cbCollateral']);
    expect(after({ cbCollateral: 2.1 }), 'STAYS CARRIED the coins changed').toEqual(['strikeBal']);
    expect(after({ strikeBal: 5100, cbCollateral: 2.1 }), 'STAYS CARRIED both: all of it read').toEqual([]);
    expect(after({ strikeBal: 5000 }), 'STAYS CARRIED typed as it was').toEqual(['strikeBal', 'cbCollateral']);
    const all = rd('all', -1, 7, { strikeBal: 5000, cbBal: 10_000, cbCollateral: 2 });
    expect('carried' in (rebuildEditedReading(all, fields(all, { cbBal: 11_000 }), 100_000) as Reading).reading, 'STAYS CARRIED an entry that read them all').toBe(false);
  });
  it('⭐ STAYS CARRIED, the boxes — what was left alone isn\'t said again: no entry, and no new date', () => {
    // mutations: every figure said, changed or not → red (Strike dated today); an entry written that states nothing → red
    st().addDayEvent(rd('r', -3, T0 - 3 * DAY, { strikeBal: 5000, strikeCollateral: 1, cbBal: 9000 }));
    const saved = (draft: { strikeBal: number; strikeCollateral: number }) => st().emitBalanceReading(changedHere(draft, { strikeBal: 5000, strikeCollateral: 1 }));
    saved({ strikeBal: 5000, strikeCollateral: 1 });   // Quick Setup saved for its income, the Strike box for its credit line
    expect(readings().map((e) => e.id), 'STAYS CARRIED nothing changed: nothing logged').toEqual(['r']);
    expect(shown(st(), 'strike')).toEqual([5000, day(-3)]);
    saved({ strikeBal: 5000, strikeCollateral: 1.2 });
    expect(st().getCurrentBtcHeld(), 'STAYS CARRIED the coins it states').toBe(1.2);
    expect(shown(st(), 'strike'), 'STAYS CARRIED the balance beside them').toEqual([5000, day(-3)]);
    saved({ strikeBal: 5200, strikeCollateral: 1 });
    expect(shown(st(), 'strike'), 'STAYS CARRIED changed: read today').toEqual([5200, day(0)]);
    expect(st().getCurrentBtcHeld()).toBe(1.2);
  });
  it('⭐ STAYS CARRIED, wired — the Strike box and Quick Setup hand on what changed since they opened; the Coinbase box, with its one figure, always says it', () => {
    // mutations: the Strike box or Quick Setup back on handing its figures over as they stand → red; the Coinbase box behind changedHere → red
    const card = code('SimpleMode/SafetyDashboard.tsx'), setup = code('SimpleMode/SimpleModeView.tsx');
    // (Batch 1b, rule 10: with the price the card shows)
    expect(card.match(/emitBalanceReading\([^;]*;/g)).toEqual(['emitBalanceReading({ cbBal: draftBal }, priced.price);', 'emitBalanceReading(changedHere({ strikeBal: draftStrikeBal }, strikeShown), priced.price);']);
    expect(setup.match(/emitBalanceReading\([^;]*;/g)).toEqual(['emitBalanceReading(changedHere({ strikeBal: modalDraft.blocBalance, strikeCollateral: modalDraft.btcHeld }, modalShown));']);
  });
});

describe('⭐ AT THE PRICE BESIDE IT (Batch 1b, rule 10)', () => {
  it('⭐ AT THE PRICE BESIDE IT — a balance saved on the Safety card works its LTVs out at the price that card shows, not at the saved one a minute behind it; with none known, at the saved one', () => {
    // mutation: the LTVs worked out at the saved price, the card's not handed over or not used → red (8% and 40%, under a card that says 10% and 50%)
    useStore.setState({ hasCbLoan: true, btcPrice: 100_000 });
    st().addDayEvent(rd('r', -3, T0 - 3 * DAY, { strikeBal: 5000, strikeCollateral: 1, cbBal: 9000, cbCollateral: 1 }));
    const wrote = (figure: { strikeBal: number } | { cbBal: number }, shownAt: number | null) => {
      const before = new Set(readings().map((e) => e.id));
      st().emitBalanceReading(figure, shownAt);
      const [mine] = readings().filter((e) => !before.has(e.id));
      return [mine.reading.price, mine.reading.strikeLtv, mine.reading.cbLtv];
    };
    expect(wrote({ strikeBal: 8000 }, 80_000), 'AT THE PRICE BESIDE IT the line').toEqual([80_000, 0.1, undefined]);
    expect(wrote({ cbBal: 40_000 }, 80_000), 'AT THE PRICE BESIDE IT Coinbase\'s').toEqual([80_000, 0.1, 0.5]);
    expect(wrote({ cbBal: 40_000 }, null), 'AT THE PRICE BESIDE IT none known').toEqual([100_000, 0.08, 0.4]);
    // …and both of the card's boxes hand its price over
    expect(code('SimpleMode/SafetyDashboard.tsx').match(/emitBalanceReading\([^;]*, priced\.price\);/g), 'AT THE PRICE BESIDE IT handed over, by both boxes').toHaveLength(2);
  });
});

describe('⭐ SAID NOW IS NEVER BEHIND, a save from the sheet (D4)', () => {
  // Another device's entry, already here: its clock runs ten minutes ahead of this one's, or its day is a day on (another time zone).
  for (const [what, d, ts] of [['in time: a clock ten minutes behind', 0, T0 + 10 * MIN], ['in day: an entry dated tomorrow', 1, T0 - HOUR]] as const) {
    it(`⭐ SAID NOW IS NEVER BEHIND, a save, ${what} — its balances and coins are the ones shown, the move beside them counted once`, () => {
      // mutation: the sheet's events left on today and Date.now() → red
      for (const s of [{}, { type: 'draw', amount: 100 }, { type: 'collateral', amount: 0.1 }, { type: 'buy', amount: 0.1, buyUsd: 5000, pledgeToStrike: true }] as Partial<SheetState>[]) {
        useStore.setState({ ...START }, true);
        st().addDayEvent(rd('theirs', d, ts, { strikeBal: 1000, strikeCollateral: 1, cbBal: 10_000, cbCollateral: 2 }));
        const wrote = save(s);
        expect([shown(st(), 'strike'), shown(st(), 'cb'), st().getCurrentBtcHeld(), st().cbCollateralBtc], `SAID NOW ${s.type ?? 'setBalance'}`)
          .toEqual([[7770, day(d)], [77_700, day(d)], 1.77, 2.77]);
        expect(new Set(wrote.map((e) => `${e.date} ${e.ts}`)).size, `SAID NOW ${s.type ?? 'setBalance'}: one save, one moment`).toBe(1);
      }
    });
  }
  it('SAID NOW, a day picked on the calendar — it keeps its day, and answers what is there that day', () => {
    st().addDayEvent(rd('theirs', -2, T0 + 10 * MIN, { strikeBal: 1000, cbBal: 10_000 }));
    st().addDayEvent(rd('later', -1, T0 - DAY, { strikeBal: 2000, cbBal: 20_000 }));
    const [mine] = save({ strikeCollateral: null }, day(-2));
    expect([mine.date, mine.ts], 'SAID NOW a picked day').toEqual([day(-2), T0 + 10 * MIN + 1]);
    expect(shown(st(), 'strike'), 'SAID NOW the day after stands').toEqual([2000, day(-1)]);
    st().deleteDayEvent('later');
    expect(shown(st(), 'strike'), 'SAID NOW the newest of its day').toEqual([7770, day(-2)]);
    expect(bucketEventToMonth(mine.date, st().advisorStartDate)).toBe(bucketEventToMonth(day(-2), st().advisorStartDate));
  });
  it('SAID NOW, alone — what is saved without its balances answers nothing: today, and now', () => {
    st().addDayEvent(rd('theirs', 1, T0 + 10 * MIN, { strikeBal: 1000, cbBal: 10_000 }));
    for (const s of [{ type: 'minPayment', amount: 50 }, { type: 'draw', debtTarget: 'cb', amount: 100 }, { type: 'collateral', collateralTarget: 'cold', amount: 0.1 }] as Partial<SheetState>[]) {
      expect(save(s).map((e) => [e.date, e.ts]), `SAID NOW ${s.type}`).toEqual([[day(0), T0]]);
    }
  });
  it('⭐ SAID NOW, wired — the sheet writes what saidTogether gives, and nothing else; and the day it names at the top is the day it writes to', () => {
    // mutation: "adds to" left on today, for a save that lands on tomorrow → red
    const sheet = code('Daily/EventSheet.tsx');
    expect(sheet).toContain('const saveDay = isEdit || effectiveDate !== today ? effectiveDate : saidTogether(build(), dayLog, planEvents, Date.now())[0].date;');
    expect(sheet).toContain('`adds to ${fmtDay(saveDay)} · Month ${bucketEventToMonth(saveDay, advisorStartDate)}`');
    expect(sheet.match(/\bbuild\(\)/g), 'SAID NOW one build: the caption\'s and the Save\'s').toHaveLength(2);
    expect(sheet, 'SAID NOW the year, where it is another').toContain("...(y === new Date().getFullYear() ? {} : { year: 'numeric' })");
    expect(sheet.match(/addDayEvent\([^)]*\)/g), 'SAID NOW one way in').toEqual(['addDayEvent(e)']);
    expect(sheet).toMatch(/saidTogether\(toWrite, now\.dayLog, now\.planEvents, Date\.now\(\), effectiveDate === today \? undefined : effectiveDate\)\.forEach\(\(e\) => addDayEvent\(e\)\)/);
  });
});

describe('the sheet and an entry dated ahead (rule 3, D3; AHEAD-ENTRY)', () => {
  const move = (kind: 'deposit' | 'withdraw', d: number): DayEvent => ({ id: 'm', date: day(d), ts: 1, kind, target: 'strike', amount: 0.25 });
  it('⭐ AHEAD-ENTRY, the sentence — on a balance, and on coins at either lender (Batch 3b: a move counts there by itself), dated more than two days ahead; two days on is not ahead', () => {
    // mutations: the note gone from the sheet → red; shown for a day that counts already → red
    expect([1, 2, 3].map((d) => waitsForItsDay(day(d), T0))).toEqual([false, false, true]);
    expect(aheadNote('balance')).toBe('This date is in the future. The balance counts from that day.');
    expect(aheadNote('coins')).toBe('This date is in the future. The coins count from that day.');
    const sheet = code('Daily/EventSheet.tsx');
    expect(sheet, 'AHEAD-ENTRY what it is asked about: the entry\'s own day, else the day the sheet writes to').toMatch(/const ahead = !waitsForItsDay\(editEvent \? editEvent\.date : effectiveDate, Date\.now\(\)\) \? null\s*: type === 'setBalance' \? 'balance' : type === 'collateral' \? 'coins' : null;/);
    expect(sheet).toContain('{ahead && <div className={styles.note} data-testid="ahead-note">{aheadNote(ahead)}</div>}');
  });
  it('the sheet\'s start — the last reading it goes by is one that counts, never one that waits for its day: with it came figures that aren\'t today\'s', () => {
    const log = [rd('now', 0, T0, { strikeBal: 5000 }), rd('near', 2, T0, { strikeBal: 6000 }), rd('far', 9, T0, { strikeBal: 7000 })];
    const start = (at: number) => sheetPrefill(log, { strikeBal: null, strikeCollateral: 0, cbBal: null, cbCollateral: 0, price: 100_000 }, at)?.strikeBal;
    expect(start(T0)).toBe(6000);
    expect(start(T0 + 7 * DAY), 'its day come').toBe(7000);
  });
  it('⭐ ONLY WHAT WAS TYPED, the sheet\'s start — its boxes open with what the app shows now, whoever said it and wherever; an LTV is the last reading\'s while its own figures stand, else worked out; empty where the journal has no reading', () => {
    // mutations: the last reading's figures taken → red (Strike back at 1,000, the coins at 2); its LTV kept beside another balance → red
    const start = (...log: DayEvent[]) => { useStore.setState({ ...START }, true); log.forEach((e) => st().addDayEvent(e)); const r = opens(); return r && [r.strikeBal, r.strikeLtv, r.cbBal, r.cbLtv, r.cbCollateral]; };
    const whole = rd('a', -3, T0 - 3 * DAY, { strikeBal: 1000, strikeLtv: 0.1, strikeCollateral: 1, cbBal: 10_000, cbLtv: 0.3, cbCollateral: 2 }), strike = rd('b', -1, T0 - DAY, { strikeBal: 5200, strikeLtv: 0.25, strikeCollateral: 1 });
    const box = rd('c', 0, T0, { strikeBal: 1000, strikeLtv: 0.1, cbBal: 12_000, cbLtv: 0.35, cbCollateral: 2, carried: ['strikeBal', 'cbCollateral'] });   // the Coinbase box, on a phone that hadn't heard of b
    expect(start(whole, strike, box), 'ONLY WHAT Strike as b read it, its LTV from it: 5,200 on 1 ₿').toEqual([5200, 0.052, 12_000, 0.35, 2]);
    expect(start(whole, strike, box, { id: 'k', date: day(0), ts: T0 - HOUR, kind: 'cbCollateralReading', cbCollateral: 2.5 }), 'ONLY WHAT the coins as Settings has them: 12,000 on 2.5 ₿').toEqual([5200, 0.052, 12_000, 0.048, 2.5]);
    expect(start(whole), 'ONLY WHAT the last reading\'s own figures stand: its LTVs too').toEqual([1000, 0.1, 10_000, 0.3, 2]);
    expect(start(), 'ONLY WHAT no reading yet').toBeNull();
  });
  it('a move being edited — backed out of the total only where it has counted, and a withdrawal given back to its cap', () => {
    expect([move('deposit', 0), move('withdraw', 0), move('deposit', 9), move('withdraw', 9)].map((e) => moveDone(e, T0))).toEqual([0.25, -0.25, 0, 0]);
    expect([moveDone(undefined, T0), moveDone(rd('r', 0, 1, {}), T0)]).toEqual([0, 0]);
    // 1 coin held, a withdrawal of 0.25 logged: one that counted leaves 0.75, and may be raised to all of it; one that waits left the 1 as it is.
    expect([collateralAvailableFor('strike', { strike: 0.75, cb: 0, cold: 0 }, Math.max(0, -moveDone(move('withdraw', 0), T0))), collateralAvailableFor('strike', { strike: 1, cb: 0, cold: 0 }, Math.max(0, -moveDone(move('withdraw', 9), T0)))]).toEqual([1, 1]);
  });
});

describe('⭐ THE COINS FOLLOW THE MOVE', () => {
  // Until this piece a move at Coinbase asked for the new liquidation price, and that one moved the Safety card. Now it is worked out from the coins.
  const field = (dir: 'deposit' | 'withdraw', amount: number | null, over: Partial<{ type: SheetState['type']; effectiveTarget: 'strike' | 'cb' | 'cold' }> = {}, held: number | null = coinsHeld(st().dayLog, 'cb')) =>
    autoCbCollateral(1, held, { type: 'collateral', collateralDir: dir, effectiveTarget: 'cb', amount, ...over });
  /** The Safety card's liquidation price, for $43,000 owed. */
  const price = () => Math.round(cbMetrics(43_000, st().cbCollateralBtc, 100_000, 75).liqPrice);
  it('⭐ THE COINS FOLLOW THE MOVE — 0.45 taken out of the 1 ₿ at Coinbase, saved with no figure touched: $43,000 owed on 0.55 ₿ is liquidated at $90,909, not at $50,000; corrected to 0.35, at $76,923', () => {
    // mutations: the coins left as the last reading said → red ($50,000); a corrected amount left out of them → red ($90,909 still)
    st().addDayEvent(rd('r', -3, T0 - 3 * DAY, { strikeBal: 7770, strikeCollateral: 1.77, cbBal: 43_000, cbCollateral: 1 }));
    expect(price(), 'THE COINS premise').toBe(50_000);
    const [move] = save({ type: 'collateral', collateralDir: 'withdraw', collateralTarget: 'cb', amount: 0.45, cbBal: 43_000, cbCollateral: field('withdraw', 0.45) });
    expect([st().cbCollateralBtc, price()], 'THE COINS taken out').toEqual([0.55, 90_909]);
    vi.setSystemTime(T0 + HOUR);
    st().updateDayEvent({ ...move, amount: 0.35 } as DayEvent);
    expect([st().cbCollateralBtc, price()], 'THE COINS the amount corrected').toEqual([0.65, 76_923]);
    save({ type: 'collateral', collateralTarget: 'cb', amount: 0.1, cbBal: 43_000, cbCollateral: field('deposit', 0.1) });
    expect(st().cbCollateralBtc, 'THE COINS put in').toBe(0.75);
    expect(st().getCurrentBtcHeld(), 'THE COINS Strike\'s are its own').toBe(1.77);
  });
  it('⭐ THE COINS FOLLOW THE MOVE, from what is held now — a figure typed in Settings since the last reading included; and only a move at Coinbase, on a journal that says what is there', () => {
    // mutation: counted from the last reading's figure → red (0.9)
    st().addDayEvent(rd('r', -3, T0 - 3 * DAY, { cbBal: 43_000, cbCollateral: 1 })); st().setCbCollateralBtc(2);
    expect([field('withdraw', 0.1), field('deposit', 0.1), field('withdraw', null), field('withdraw', 5)], 'THE COINS held, moved; none typed yet; more than there are').toEqual([1.9, 2.1, 2, 0]);
    expect([field('withdraw', 0.1, { effectiveTarget: 'strike' }), field('withdraw', 0.1, { effectiveTarget: 'cold' }), field('withdraw', 100, { type: 'draw' }), field('withdraw', 0.1, {}, null)], 'THE COINS the field as it was').toEqual([1, 1, 1, 1]);
    expect(coinsHeld([], 'cb'), 'THE COINS a new plan\'s sample is nobody\'s').toBeNull();
  });
  it('⭐ THE COINS FOLLOW THE MOVE, wired — the field shows them until they are typed; never on an edit or a past day, where the move counts by itself (Batch 3b) and the sheet says no more that the price waits', () => {
    // mutations: the field on the last reading's coins → red; a typed figure overwritten by the next keystroke in the amount → red; the edited withdrawal counted twice in the warning → red; the old sentence back → red
    const sheet = code('Daily/EventSheet.tsx');
    expect(sheet).toMatch(/const cbCoins = isEdit \|\| isPast \|\| cbCollTouched \? cbCollateral\s*: autoCbCollateral\(cbCollateral, coinsHeld\(dayLog, 'cb'\), \{ type, collateralDir, effectiveTarget, amount \}\);/);
    expect(sheet, 'what is saved').toMatch(/const state: SheetState = \{[^}]* cbCollateral: cbCoins, buyUsd,/);
    expect(sheet, 'what is shown').toContain('label="Coinbase collateral (BTC)" value={cbCoins ?? 0} onChange={(v) => { setCbCollateral(v); setCbCollTouched(true); }}');
    expect(sheet.match(/setCbCollTouched\(false\)/g), 'at each opening, and when it closes').toHaveLength(2);
    expect(sheet, 'the warning: the cap less the amount, for the cap gives an edit its own back').toMatch(/if \(targetRules\.ltvWarnVenue === 'cb'\) \{\s*const postColl = collateralAvailable - amt;/);
    expect(sheet).toContain("? 'Removing collateral raises your liquidation price.'");
    expect(sheet, 'it shows now').not.toContain('once you log your Coinbase balances');
  });
});

describe('the sheet\'s Coinbase figures', () => {
  it('"Total holdings after" leaves Coinbase\'s coins out while that loan is off, as the Dashboard\'s total does (N4)', () => {
    // mutation: the coins as stored handed to it, loan or none → red
    const after = (hasCbLoan: boolean) => totalHoldingsAfter(1, planCbCollateralOf({ hasCbLoan, dayLog: [], cbCollateralBtc: 1.5 }), 0.5, 'deposit', 0.25);
    expect([after(true), after(false)]).toEqual([3.25, 1.75]);
    const sheet = code('Daily/EventSheet.tsx');
    expect(sheet).toMatch(/const cbHeldBtc\s+= useStore\(\(s\) => planCbCollateralOf\(s\)\);/);
    expect(sheet.match(/totalHoldingsAfter\([^;]*;/g)).toEqual(['totalHoldingsAfter(currentBtcHeld, cbHeldBtc, currentColdBtc - origEffect, collateralDir, amount);']);
  });
  it('the withdrawal warning reads what is owed today, interest in (N18)', () => {
    // mutation: back on the balance as entered → red
    const sheet = code('Daily/EventSheet.tsx');
    expect(sheet).toContain('const currentCbBalance = accruedCbBalance(cbLoanBalance, cbAprPct, cbLoanBalanceAsOf);');
    expect(sheet).toContain('const est = postColl > 0 ? currentCbBalance / (postColl * btcPrice) : Infinity;');
    expect(sheet.match(/\bcbLoanBalance\b/g), 'the balance as entered: picked, handed to its interest, and what the box opens with — that alone').toHaveLength(4);
  });
});
