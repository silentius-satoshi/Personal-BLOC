import { describe, it, expect } from 'vitest';
import {
  CB_MOVE_BRINGS_WITHIN, cbAtSupportLine, deriveSafetyView, ownerAtSupportLine, type SafetyViewInputs,
} from '../../../simulation/safetyView';
import { CYCLE_TURNS, cycleLegAt } from '../../../simulation/cycleModel';
import { cycleLegView } from '../../Almanac/cycleClockView';
import { fmtUSD } from '../../../utils/format';
import { engineScene, type EngineFacts } from '../engineScene';
import {
  LEVEL_WORD, MONTH_TITLE, PART_NAMES, PART_ORDER, PLATE_ASSET, PLATE_DAY, PLATE_LABEL, PLATE_SOURCE, TAPE_READ_NOTE, TRIED_NOTE,
  atSupportNote, atSupportText, btc2, btcText, bufferPctText, engineAria, engineStatus, FIT_FLOOR_PX, fitFontLoop, fitFontPx, FOOT_PX, FOOT_SMALL_PX, liqFooter, liqFooterFit, liqFooterStack, FOOT_STACK_MAX_W, liqFooters, liqShift, partCard,
  monthInLabel, monthOf, monthStroke, planHaltText, plateView, platePill, readoutPrice, readoutTime, sparkPoints, statusText, tapePriceText, tapeTitle,
  redLineText, roughText, tickDelta, turnDate, usdK, type RedLineWhy,
} from '../engineView';

/**
 * ⚠ The Engine · Micro's words (BL61, step 1) — every sentence the face and its canvas show comes from `engineView`, in
 * the Dashboard's own words where it has them. Synthetic, round figures. Each assertion carries its tag.
 */
const INPUTS: SafetyViewInputs = {
  advisorActualBlocBalance: 10_000, creditLine: 25_000, currentBtcHeld: 0.5, btcPrice: 100_000,
  strikeLiquidationLtvPct: 85, hasCbLoan: true, cbLoanBalance: 50_000, cbAprPct: 10, cbLoanBalanceAsOf: null,
  cbCollateralBtc: 1, cbLtvTriggerPct: 75,
  cbLimitAtSupport: 0.45, supportToday: 60_000,
};
const NOW = Date.UTC(2026, 10, 23);
/** The month's end at Coinbase, as the red line reads it: a month's interest on $50,000, no coin moved. */
const LINE = { refinancedUsd: 0, cbDebt: 50_116.67, cbCollateralBtc: 1, postLiquidation: false };
const facts = (s: Partial<SafetyViewInputs> = {}, o: Partial<EngineFacts> = {}): EngineFacts => ({
  safety: { ...INPUTS, ...s },
  month: { strikeInterestUsd: 100, strikeDrawn: 3_000, strikeRepaidUsd: 200, cbRepaidUsd: 300, strikeMinPaidUsd: 40, cashToCureUsd: 0, refinancedFeeUsd: 0, ...LINE },
  moveBringsCbWithin: false, halt: null,
  cycle: { leg: cycleLegAt(NOW)!, view: cycleLegView(NOW)! },
  candles: [], feed: 'manual', livePrice: null, liveAt: null, ...o,
});

describe('⭐ the Dashboard\'s words', () => {
  it('⭐ WORDS — the level words and the at-support line, the Dashboard\'s own; the buffer, the prototype\'s (BL64)', () => {
    expect(LEVEL_WORD, 'WORDS the Coinbase badge\'s words').toEqual({ safe: 'Safe', watch: 'Fair', act: 'Poor' });
    expect([0.4186, 0.005, 0.995, 0, -0.2].map(bufferPctText), 'WORDS the buffer, two decimals (BL71)').toEqual(['41.86%', '0.50%', '99.50%', '0.00%', '0.00%']);
    expect([0.418699, 0.4199999, 0.09999].map(bufferPctText), 'WORDS rounded down, as v3\'s pctDown1 a place on').toEqual(['41.86%', '41.99%', '9.99%']);
    for (let x = 0; x <= 1; x += 0.00137) expect(parseFloat(bufferPctText(x)), `WORDS never more room than there is (${x})`).toBeLessThanOrEqual(x * 100 + 1e-9);
    const sc = engineScene(facts(), 390, null);
    const v = deriveSafetyView(INPUTS);
    expect(atSupportNote(sc.card), 'WORDS the at-support line is cbAtSupportLine\'s').toBe(cbAtSupportLine(v.cbAtSupport!, fmtUSD));
    expect(atSupportNote(engineScene(facts({ supportToday: 200_000 }), 390, null).card), 'WORDS within: no line').toBe(null);
    // this month's move's clause, as the owner's Dashboard says it (`ownerAtSupportLine`) — v1.4. Mutation: never → red
    const r = v.cbAtSupport!;
    expect(ownerAtSupportLine({ ...r, over: true }, true), 'WORDS premise: the Dashboard says the clause').toMatch(/; this month's move brings it within$/);
    for (const over of [true, false]) {
      for (const within of [true, false]) {
        const rr = { ...r, over };
        const dashboardSays = ownerAtSupportLine(rr, within).endsWith(CB_MOVE_BRINGS_WITHIN);
        expect(atSupportText(rr, within), `WORDS the clause as the Dashboard (over ${over}, the move ${within})`)
          .toBe(cbAtSupportLine(rr, fmtUSD) + (dashboardSays ? CB_MOVE_BRINGS_WITHIN : ''));
      }
    }
    expect(atSupportNote(engineScene(facts({}, { moveBringsCbWithin: true }), 390, null).card), 'WORDS over, and the move brings it within')
      .toBe(cbAtSupportLine(r, fmtUSD) + CB_MOVE_BRINGS_WITHIN);
    const cbCard = partCard('coinbase', engineScene(facts({}, { moveBringsCbWithin: true }), 390, null).card).lines;
    expect(cbCard[cbCard.length - 1], 'WORDS the Coinbase card too').toBe(`${cbAtSupportLine(r, fmtUSD)}${CB_MOVE_BRINGS_WITHIN}.`);
  });

  it('⭐ STATUS — v2\'s readout in the app\'s figures: the Dashboard\'s level in the pill, the buffer, the line under it; tried, under it, no loan, said (BL68)', () => {
    const today = engineStatus(engineScene(facts(), 390, null).card);
    expect(today, 'STATUS today').toEqual({
      level: 'safe', chip: 'Safe', head: { pre: '', strong: '41.86%', post: ' buffer to the liquidation price' },
      sub: "Coinbase sells coins to repay the loan only if bitcoin falls below $58,140. The loan is 50.0% of the coins' value; its limit is 86.0%.",
    });
    expect(statusText(today), 'STATUS the sentence, whole').toBe('41.86% buffer to the liquidation price');
    const tried = engineStatus(engineScene(facts(), 390, 80_000).card);
    expect([tried.chip, tried.head.strong, tried.sub], 'STATUS tried').toEqual(['Safe', '27.32%',
      "Coinbase sells coins to repay the loan only if bitcoin falls below $58,140. The loan is 62.5% of the coins' value; its limit is 86.0%. This is a price you're trying, not the live one."]);
    // The level is the Dashboard's (BL68 call 1): past the owner's trigger, Fair. Mutation: the pill on v2's zones → red
    const watch = engineScene(facts(), 390, 64_000).card;
    expect([watch.cbLevel, engineStatus(watch).chip, engineStatus(watch).level], 'STATUS the Dashboard\'s level').toEqual(['watch', 'Fair', 'watch']);
    const under = engineStatus(engineScene(facts(), 390, 50_000).card);
    expect(under.level, 'STATUS under it: Poor, always').toBe('act');
    expect(statusText(under), 'STATUS under it').toBe('At $50,000 Coinbase would sell coins to repay the loan.');
    expect(under.head.strong, 'STATUS the bold part').toBe('would sell coins');
    expect(under.sub, 'STATUS what it would sell').toMatch(/^That is under the liquidation price of \$58,140\. It would sell up to ₿\d\.\d{3} of the ₿1\.000 behind the loan\. This is a price you're trying, not the live one\.$/);
    expect(engineStatus(engineScene(facts({ hasCbLoan: false }), 390, null).card), 'STATUS no loan').toEqual({
      level: null, chip: null, head: { pre: 'There is no Coinbase loan, so Coinbase can sell nothing.', strong: '', post: '' },
      sub: 'With no loan there is no liquidation price. Strike holds ₿0.500.',
    });
    expect(statusText(engineStatus(engineScene(facts({ cbLoanBalance: 0 }), 390, null).card)), 'STATUS nothing owed')
      .toBe('Coinbase: nothing owed, so Coinbase can sell nothing.');
    // a debt with no coins held against it is owed, not "nothing" (v1.4). Mutation: the no-coins words gone → red
    const bare = engineScene(facts({ cbCollateralBtc: 0 }), 390, null).card;
    expect([statusText(engineStatus(bare)), engineStatus(bare).level], 'STATUS owed, no coins').toEqual(['Coinbase: $50,000 owed, with no coins held against it.', null]);
    expect(partCard('sale', bare).lines, 'STATUS its liquidation card').toEqual(['Coinbase: $50,000 owed, with no coins held against it, so there is no liquidation price.']);
    expect(engineAria(bare), 'STATUS the screen reader').toBe('The Engine, right now. Bitcoin $100,000. Coinbase: $50,000 owed, with no coins held against it. This month $3,517 flows into the loans and $540 is paid out.');
  });

  it('⭐ MONTH — v2\'s "One month, one stroke" in the pipes\' figures and THIS MONTH\'s logged "paid": its words, each 50¢ its threshold; the red line only with one (BL68 call 3)', () => {
    expect(MONTH_TITLE).toBe('One month, one stroke');
    expect(monthStroke({ inUsd: 3517.2, outUsd: 540, drawnUsd: 2000, feeUsd: 0 }, 250, { byUsd: 135.66, why: 'interest' }), 'MONTH grows').toEqual({
      inLabel: 'Interest and draws in', inText: '+$3,517', outText: '−$540', loggedText: '$250 logged so far', netText: '+$2,977',
      pin: (3517.2 / 4057.2) * 100,
      aria: 'Of everything moving through the loans this month, 87% drips in and 13% flows out.',
      say: 'More drips in than flows out, so the loans grow this month. Interest lifts the red line $136 by next month.',
    });
    const shrink = monthStroke({ inUsd: 100, outUsd: 600, drawnUsd: 0.4, feeUsd: 0 }, 0, null);
    expect([shrink.inLabel, shrink.netText, shrink.say], 'MONTH shrinks, no red line').toEqual(['Interest in', '−$500', 'More flows out than drips in, so the loans shrink this month.']);
    expect(monthStroke({ inUsd: 500, outUsd: 500.4, drawnUsd: 0, feeUsd: 0 }, 0, { byUsd: 0.4, why: 'interest' }).say, 'MONTH even').toBe('What drips in and what flows out are about even, so the loans hold still. The red line holds still.');
    expect(monthStroke({ inUsd: 500, outUsd: 500.4, drawnUsd: 0, feeUsd: 0 }, 0, null).say, 'MONTH even, no line').toBe('What drips in and what flows out are about even, so the loans hold still.');
    const none = monthStroke({ inUsd: 0.4, outUsd: 0.2, drawnUsd: 0, feeUsd: 0 }, 0, { byUsd: 50, why: 'moved' });
    expect([none.outText, none.netText, none.say], 'MONTH nothing').toEqual(['$0', '$0', 'Nothing is owed, so nothing moves through the loans this month.']);
    expect(monthStroke({ inUsd: 0, outUsd: 0, drawnUsd: 0, feeUsd: 0 }, 0, null).pin, 'MONTH an empty bar, never NaN').toBe(0);
    // v1.1 (D9): the strategy month its figures are, named as THIS MONTH's card names it. Mutation: the calendar's month → red
    expect([monthOf(3), monthOf(12)], 'MONTH the month, named as THIS MONTH names it').toEqual(['Month 3 of 12', 'Month 12 of 12']);
    // v1.1 (D11): what drips in, named for what it holds — a refinance's fee too. Mutation: the fee unnamed → red
    expect([
      monthInLabel({ drawnUsd: 0, feeUsd: 0 }), monthInLabel({ drawnUsd: 2000, feeUsd: 0 }),
      monthInLabel({ drawnUsd: 0, feeUsd: 120 }), monthInLabel({ drawnUsd: 2000, feeUsd: 120 }),
      monthInLabel({ drawnUsd: 0.4, feeUsd: 0.4 }),
    ], 'MONTH IN what drips in, named').toEqual(['Interest in', 'Interest and draws in', 'Interest and fee in', 'Interest, draws and fee in', 'Interest in']);
    expect(monthStroke({ inUsd: 620, outUsd: 540, drawnUsd: 0, feeUsd: 120 }, 0, null).inLabel, 'MONTH IN the panel\'s label is the rule\'s').toBe('Interest and fee in');
  });

  it('⭐ RED LINE WORDS — what moves Coinbase\'s line, which way and how far, never read off the two loans\' total', () => {
    // mutation: the direction taken from the total (v2's); a "rises" printed for a fall; the reason dropped → red
    const say = (byUsd: number, why: RedLineWhy): string => redLineText({ byUsd, why });
    expect([
      say(134.2, 'interestStrike'), say(134.2, 'interest'), say(10_007, 'moved'), say(900, 'coinsOut'), say(-403, 'coinsIn'), say(-581, 'repaid'),
      say(-25_581, 'gone'), say(0.99, 'interest'), say(-0.99, 'coinsIn'),
    ], 'RED LINE WORDS each reason').toEqual([
      'The payments go to Strike, so interest still lifts the red line $134 by next month.', 'Interest lifts the red line $134 by next month.',
      "Debt moved onto Coinbase's loan lifts the red line $10,007 by next month.", 'Coins leaving Coinbase lift the red line $900 by next month.',
      'Coins added at Coinbase lower the red line $403 by next month.', "Coinbase's loan shrinks, which lowers the red line $581 by next month.",
      "By next month Coinbase's loan is repaid, and the red line goes.", 'The red line holds still.', 'The red line holds still.',
    ]);
    // the case v2's words had backwards: more flows out than in, all of it to Strike — the loans shrink, and the line still rises
    expect(monthStroke({ inUsd: 180, outUsd: 1000, drawnUsd: 0, feeUsd: 0 }, 0, { byUsd: 134, why: 'interestStrike' }).say)
      .toBe('More flows out than drips in, so the loans shrink this month. The payments go to Strike, so interest still lifts the red line $134 by next month.');
  });

  it('⭐ HALT WORDS — paused below support, one month-end short of the break, or broken: what holds, and until when', () => {
    // mutation: the month-end or its line dropped; "today" on a travelled month; a count said that isn't known → red
    const paused = { state: 'paused' as const, rearm: 6, backSoFar: null, decides: null };
    expect(planHaltText(paused, true)).toBe('Today the plan is paused below support: no new debt.');
    expect(planHaltText({ ...paused, decides: { monthEndISO: '2026-12-31', usd: 62_532.6 } }, true))
      .toBe('Today the plan is paused below support: no new debt. If December closes under $62,533 too, that lasts until 6 month-ends in a row back at support.');
    expect(planHaltText({ state: 'broken', rearm: 6, backSoFar: 2, decides: null }, true)).toBe('Today the model is broken: no new debt until 6 month-ends in a row back at support (2 so far).');
    expect([planHaltText(paused, false), planHaltText({ state: 'broken', rearm: 6, backSoFar: null, decides: null }, false)], 'HALT WORDS a travelled month')
      .toEqual(['The plan is paused below support: no new debt.', 'The model is broken: no new debt until 6 month-ends in a row back at support.']);
    expect(planHaltText({ state: 'broken', rearm: null, backSoFar: 0, decides: null }, false), 'HALT WORDS a break nothing re-arms').toBe('The model is broken: no new debt for the rest of this run.');
    const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => planHaltText({ ...paused, decides: { monthEndISO: `2027-${String(m).padStart(2, '0')}-28`, usd: 1 } }, true));
    expect(new Set(all).size, 'HALT WORDS every month named').toBe(12);
    for (const t of all) expect(t, 'HALT WORDS states a rule, gives no advice').not.toMatch(/should|guarantee|recommend|undefined|NaN/i);
  });

  it('⭐ FIT — the price line shrinks just enough to fit its width, never more, never at all when it fits (BL68, amended 2026-11-26)', () => {
    expect(fitFontPx(12, 300, 274), 'FIT shrinks').toBe(10.8);
    expect(fitFontPx(12, 300, 274) * (300 / 12), 'FIT fits').toBeLessThanOrEqual(274);
    expect(fitFontPx(12, 274, 274), 'FIT an exact fit is kept').toBe(12);
    expect(fitFontPx(12, 200, 274), 'FIT room to spare').toBe(12);
    expect([fitFontPx(12, 0, 274), fitFontPx(12, 300, 0)], 'FIT unmeasured: as styled').toEqual([12, 12]);
  });

  it('⭐ FIT LOOP — measured again until it fits: a font that loosens as it shrinks still ends inside its width (v1.1, Claude Code\'s C1)', () => {
    // mutation: the loop cut to one step (fitFontPx's alone) → red at APPLE; the floor or the step's tenth gone → red at FLOOR
    const counted = (w: (px: number) => number) => { const sizes: number[] = []; return { sizes, widthAt: (px: number) => { sizes.push(px); return w(px); } }; };
    // a width in proportion to the size: one step is enough, and the loop takes no other
    const even = counted((px) => px * 25);
    expect(fitFontLoop(12, even.widthAt, 274), 'FIT LOOP in proportion: one step\'s size').toBe(fitFontPx(12, 300, 274));
    expect(even.sizes, 'FIT LOOP in proportion: measured at its size, then once more').toEqual([12, 10.8]);
    // Apple's system font, as measured on the owner's Mac at 320 px (276 wide at 12 px in 274): its width is not its size
    // times a constant — a part of it does not shrink with the type
    const apple = (px: number) => 8 * px + 180;
    expect(apple(12), 'FIT LOOP premise: 2 px over at its size').toBe(276);
    expect(apple(fitFontPx(12, 276, 274)), 'FIT LOOP premise: one step leaves it over').toBeGreaterThan(274);
    const a = counted(apple);
    const px = fitFontLoop(12, a.widthAt, 274);
    expect(px, 'FIT LOOP APPLE: the size it ends at').toBe(11.6);
    expect(apple(px), 'FIT LOOP APPLE: inside its width').toBeLessThanOrEqual(274);
    expect(a.sizes, 'FIT LOOP APPLE: measured at each size it tried').toEqual([12, 11.8, 11.6]);
    // already fitting: measured once, kept; no width: as styled, unmeasured
    const fits = counted(() => 200);
    expect([fitFontLoop(12, fits.widthAt, 274), fits.sizes.length], 'FIT LOOP room to spare').toEqual([12, 1]);
    const none = counted(() => 300);
    expect([fitFontLoop(12, none.widthAt, 0), none.sizes.length], 'FIT LOOP no width measured').toEqual([12, 0]);
    // FLOOR: a line that can never fit stops at the floor, every step at least a tenth smaller — never a loop without end
    const never = counted(() => 1000);
    expect(fitFontLoop(12, never.widthAt, 274), 'FIT LOOP FLOOR').toBe(FIT_FLOOR_PX);
    expect(never.sizes.every((s, i) => i === 0 || s <= never.sizes[i - 1] - 0.1 + 1e-9), 'FIT LOOP FLOOR each step smaller').toBe(true);
    const slow = counted((px) => (px > 11.95 ? 275 : 274.5));
    expect(fitFontLoop(12, slow.widthAt, 274), 'FIT LOOP FLOOR a width that barely moves').toBe(FIT_FLOOR_PX);
    expect(slow.sizes.length, 'FIT LOOP FLOOR bounded').toBeLessThanOrEqual(41);
  });

  it('⭐ FORMATS — coins to three places in the cards (two from ₿10), two on the canvas; the prototype\'s short dollars; turns as the Cycle Clock prints them', () => {
    expect([0.5, 1, 12.345, Number.NaN].map(btcText), 'FORMATS coins').toEqual(['₿0.500', '₿1.000', '₿12.35', '₿—']);
    expect([0.5, 1, 12.3456, Number.NaN].map(btc2), 'FORMATS coins on the canvas').toEqual(['₿0.50', '₿1.00', '₿12.35', '₿—']);
    expect([400, 9_999, 10_000, 50_000, 150_000, 1_250_000, 12_500_000, -50_000, Number.POSITIVE_INFINITY].map(usdK), 'FORMATS the prototype\'s usdK')
      .toEqual(['$400', '$9,999', '$10.0K', '$50.0K', '$150K', '$1.25M', '$12.5M', '−$50.0K', '—']);
    expect(CYCLE_TURNS.slice(0, 4).map((t) => turnDate(t.date)), 'FORMATS the turns')
      .toEqual(['6 Oct 2025', '5 Oct 2026', '3 Sep 2029', '2 Sep 2030']);
  });
});

describe('⭐ the canvas\'s words — the prototype\'s', () => {
  it('⭐ CANVAS WORDS — the tags, the names, the motor, the wheel, the pipes, as the prototype writes them, its buffer too (BL64)', () => {
    const l = engineScene(facts(), 390, null).labels;
    expect([l.priceTitle, l.priceText, l.dragHint, l.liqTitle, l.liqText, l.bufferText, l.bufferWord], 'CANVAS WORDS the tags')
      .toEqual(['Price', '$100,000', '↕ drag', 'Liquidation', '$58,140', '41.86%', 'buffer']);
    expect([l.cbName, l.cbCoins, l.cbOwe, l.skName, l.skCoins, l.skOwe], 'CANVAS WORDS the names')
      .toEqual(['Coinbase', '₿1.00', 'owe $50.0K', 'Strike', '₿0.50', 'owe $10.0K']);
    expect([l.motorName, l.wheelTop, l.gaugeText, l.gaugeLiqMark], 'CANVAS WORDS the motor, the wheel, the gauge').toEqual(['Price motor', 'Top', '50%', '86']);
    expect([l.inTitle, l.inText, l.outTitle, l.outText], 'CANVAS WORDS the pipes').toEqual(['INTEREST AND DRAWS IN', '+$3,517 a month', 'PAYMENTS FLOW OUT', '−$540 a month']);
    const quiet = engineScene(facts({}, {}), 390, null);
    expect(quiet.labels.bannerTitle, 'CANVAS WORDS no banner above the line').toBe(null);
    const t = engineScene(facts(), 390, 80_000).labels;
    expect([t.priceTitle, t.priceText, t.backHint], 'CANVAS WORDS a tried price').toEqual(['Test price', '$80,000', '↺ back to live']);
    const paid = engineScene(facts({ advisorActualBlocBalance: 0, cbLoanBalance: 0 }), 390, null).labels;
    expect([paid.cbOwe, paid.skOwe], 'CANVAS WORDS nothing owed').toEqual(['no loan', 'paid']);
    const dripping = engineScene(facts({}, { month: { strikeInterestUsd: 100, strikeDrawn: 0, strikeRepaidUsd: 200, cbRepaidUsd: 300, strikeMinPaidUsd: 40, cashToCureUsd: 0, refinancedFeeUsd: 0, ...LINE } }), 390, null).labels;
    expect(dripping.inTitle, 'CANVAS WORDS no draw: it drips').toBe('INTEREST DRIPS IN');
    const refinanced = engineScene(facts({}, { month: { strikeInterestUsd: 100, strikeDrawn: 0, strikeRepaidUsd: 200, cbRepaidUsd: 300, strikeMinPaidUsd: 40, cashToCureUsd: 0, refinancedFeeUsd: 90, ...LINE } }), 390, null).labels;
    expect([refinanced.inTitle, refinanced.inText], 'CANVAS WORDS no draw but a refinance\'s fee (v1.4)').toEqual(['INTEREST AND A FEE IN', '+$607 a month']);
  });

  it('⭐ TAPE WORDS — the title by what the tape shows; the foot by its width; a tick\'s move; a line\'s shift', () => {
    expect([tapeTitle('live', 30, 0, true), tapeTitle('live', 30, 0, false), tapeTitle('live', 1, 0, true), tapeTitle('live', 1, 0, false)], 'TAPE WORDS live')
      .toEqual(['Last 30 min', 'Price · live, last 30 minutes', 'Live', 'Price · live']);
    expect([tapeTitle('stale', 30, 4, true), tapeTitle('stale', 30, 0, true)], 'TAPE WORDS stale').toEqual(['Last price 4 min ago', 'Last price 1 min ago']);
    // it opens on last night's price, with its time (Batch 1b): in hours, then days. Mutation: minutes whatever the age ("Last price 1440 min ago") → red
    expect([59, 60, 540, 1_439, 1_440, 5_000].map((m) => tapeTitle('stale', 30, m, false)), 'TAPE WORDS an old one')
      .toEqual(['Last price 59 min ago', 'Last price 1 hour ago', 'Last price 9 hours ago', 'Last price 23 hours ago', 'Last price 1 day ago', 'Last price 3 days ago']);
    expect([tapeTitle('manual', 30, 0, true), tapeTitle('off', 30, 0, false), tapeTitle('manual', 1, 0, true)], 'TAPE WORDS held or off')
      .toEqual(['Last 30 min', 'Price · last 30 minutes', 'Price']);
    expect([400, 250, 160, 120].map((w) => liqFooter(w, '$58,140', '41.86%')), 'TAPE WORDS the foot').toEqual([
      'Liquidation price $58,140 · 41.86% below ↓', 'Liquidation $58,140 · 41.86% below ↓', '$58,140 · 41.86% below ↓', '$58,140 ↓']);
    // the foot as drawn. Wider than FOOT_STACK_MAX_W (BL71 v1.1): the wording the width names — at its 11 px, or a step
    // smaller (10) where it is wider than its room — or the next shorter one that fits the same way; the price alone always
    // may. Two decimals made each wording a figure longer; at the narrow end of a width's band it no longer fitted, and the
    // tape's clip cut its first letters (a 393 px phone: "$58,140 · 41.86% below ↓" at its "$").
    // Mutation: the width's wording whatever its room (v1.0) → red; no smaller step → red
    const six = (w: string, px: number): number => w.length * 6 * px / 11;   // 6 px a letter at 11 px: 252, 216, 144, 54
    const all = liqFooters('$58,140', '41.86%');
    expect(all, 'FOOT FIT the four wordings, longest first').toEqual([400, 250, 160, 120].map((w) => liqFooter(w, '$58,140', '41.86%')));
    expect(all.map((w) => six(w, 11)), 'FOOT FIT premise: their widths').toEqual([252, 216, 144, 54]);
    expect([FOOT_PX, FOOT_SMALL_PX, FOOT_STACK_MAX_W], 'FOOT FIT its type, one step smaller, and the widest tape that stacks').toEqual([11, 10, 190]);
    const one = (tapeW: number, room: number, buf = '41.86%', by = six): [number, number] => {
      const f = liqFooterFit(tapeW, '$58,140', buf, room, by);
      return [f.lines.length === 1 ? liqFooters('$58,140', buf).indexOf(f.lines[0]) : -1, f.px];
    };
    expect([one(400, 252), one(250, 216)], 'FOOT FIT room enough: the width\'s own, at its size').toEqual([[0, 11], [1, 11]]);
    expect([one(400, 251), one(400, 230), one(250, 197)], 'FOOT FIT a little short: the same words, a step smaller').toEqual([[0, 10], [0, 10], [1, 10]]);
    expect([one(400, 229), one(250, 196)], 'FOOT FIT too short for the smaller step: the next wording, at its size').toEqual([[1, 11], [2, 11]]);
    expect([one(400, 200), one(400, 100), one(250, 100)], 'FOOT FIT …or the first one down that fits').toEqual([[1, 10], [3, 11], [3, 11]]);
    expect([one(400, 0), one(191, 0)], 'FOOT FIT the price alone always may').toEqual([[3, 11], [3, 11]]);
    expect([one(250, 999), one(191, 999)], 'FOOT FIT never longer than its width names').toEqual([[1, 11], [1, 11]]);
    // …and on a phone's tape — FOOT_STACK_MAX_W or narrower — three lines (BL72, the owner's look of 2026-12-09: "for
    // phone, i'd need more context than just '$n ↓'"): "Liq price:", the price, "Buffer: …", at 11 px or a step smaller;
    // where even that doesn't fit, the price alone. Mutations: one line on a phone (v1.1) → red; the stack at a size its
    // widest line doesn't fit → red
    const stack = liqFooterStack('$58,140', '41.86%');
    expect(stack, 'FOOT STACK his words, the price between').toEqual(['Liq price:', '$58,140 ↓', 'Buffer: 41.86%']);
    expect(stack.map((w) => six(w, 11)), 'FOOT STACK premise: their widths at 11 px').toEqual([60, 54, 84]);
    const st = (tapeW: number, room: number, buf = '41.86%', by = six): [number, number] => {
      const f = liqFooterFit(tapeW, '$58,140', buf, room, by);
      expect(f.lines.length === 1 ? f.lines : f.lines.slice(1, 2), `FOOT STACK ${tapeW}/${room}: the price is always there`).toEqual(['$58,140 ↓']);
      return [f.lines.length, f.px];
    };
    expect([st(190, 84), st(120, 84), st(100, 999)], 'FOOT STACK room for its widest line: three lines at 11 px').toEqual([[3, 11], [3, 11], [3, 11]]);
    expect([st(160, 83), st(160, 77)], 'FOOT STACK a little short: three lines a step smaller').toEqual([[3, 10], [3, 10]]);
    expect([st(160, 76), st(98, 0)], 'FOOT STACK too short even then: the price alone').toEqual([[1, 11], [1, 11]]);
    // measured with steady digits: where a "1" is narrow, "41.11%" and "40.00%" fit alike — the words and their size must
    // not change from one live price to the next. Mutation: measured as shown → red (one line at 11, the other at 10)
    const own = (w: string, px: number): number => [...w].reduce((n, c) => n + (c === '1' ? 3 : 6), 0) * px / 11;
    expect([own(liqFooters('$58,140', '41.11%')[2], 11), own(liqFooters('$58,140', '40.00%')[2], 11)], 'FOOT FIT premise: digits of their own widths').toEqual([132, 141]);
    expect([one(250, 135, '41.11%', own), one(250, 135, '40.00%', own)], 'FOOT FIT the same words and size whichever digits show').toEqual([[2, 10], [2, 10]]);
    expect([own('Buffer: 41.11%', 11), own('Buffer: 40.00%', 11)], 'FOOT STACK premise: digits of their own widths').toEqual([75, 84]);
    expect([st(160, 80, '41.11%', own), st(160, 80, '40.00%', own)], 'FOOT STACK the same lines and size whichever digits show').toEqual([[3, 10], [3, 10]]);
    // every width and room: what is drawn fits, or is the price alone; wider than a phone's, it is the first one-liner that
    // fits from the width's own; a phone's, the three lines at the larger size that fits
    let stepped = 0;
    let smaller = 0;
    let stacked11 = 0;
    let stacked10 = 0;
    for (let tapeW = 100; tapeW <= 420; tapeW += 3) {
      for (let room = 0; room <= 420; room += 7) {
        const f = liqFooterFit(tapeW, '$58,140', '41.86%', room, six);
        const fits = f.lines.every((l) => six(l, f.px) <= room);
        const alone = f.lines.length === 1 && f.lines[0] === all[3];
        expect(fits || alone, `FOOT FIT ${tapeW}/${room}: fits, or the price alone`).toBe(true);
        if (tapeW <= FOOT_STACK_MAX_W) {
          expect(f.lines.length === 3 || alone, `FOOT STACK ${tapeW}/${room}: three lines or the price alone`).toBe(true);
          const at11 = stack.every((l) => six(l, 11) <= room);
          const at10 = stack.every((l) => six(l, 10) <= room);
          expect([f.lines.length, f.px], `FOOT STACK ${tapeW}/${room}: the larger size that fits`).toEqual(at11 ? [3, 11] : at10 ? [3, 10] : [1, 11]);
          if (f.lines.length === 3) { if (f.px === 11) stacked11++; else stacked10++; }
          continue;
        }
        const from = all.indexOf(liqFooter(tapeW, '$58,140', '41.86%'));
        const [got, px] = one(tapeW, room);
        if (got !== from) stepped++;
        if (px === 10) smaller++;
        const before: [number, number][] = [];
        for (let k = from; k <= got && k < 3; k++) for (const q of [11, 10]) if (k < got || q > px) before.push([k, q]);
        expect(got >= from && before.every(([k, q]) => six(all[k], q) > room), `FOOT FIT ${tapeW}/${room}: the first that fits, from the width's own`).toBe(true);
      }
    }
    expect([stepped > 300, smaller > 60, stacked11 > 100, stacked10 > 0], 'FOOT FIT premise: the sweep reaches one-liners that stepped down and ones a step smaller, and stacks at both sizes').toEqual([true, true, true, true]);
    expect([tickDelta(21), tickDelta(-7), tickDelta(1234.4)], 'TAPE WORDS a tick').toEqual(['+$21', '−$7', '+$1,234']);
    expect([liqShift(-1240), liqShift(15_000)], 'TAPE WORDS a shift').toEqual(['▼ $1,240', '▲ $15.0K']);
    // the tape's dollars, the app's one format — never the drawing's own (v1.4)
    expect([tapePriceText(99_850.4), tapePriceText(124_000)], 'TAPE WORDS its dollars').toEqual([fmtUSD(99_850.4), '$124,000']);
  });

  it('⭐ READOUT WORDS — the tape\'s readout in the Dashboard chart\'s words: its clock, to the second, and "BTC : $…" (2026-11-25)', () => {
    // the device's own time, as the Dashboard's tooltip prints it (en-US), with the seconds the tape holds
    const t = (h: number, m: number, sec: number): number => new Date(2026, 10, 23, h, m, sec).getTime();
    expect([readoutTime(t(8, 34, 12)), readoutTime(t(14, 5, 0)), readoutTime(t(0, 0, 9))].map((x) => x.replace(/\s/g, ' ')), 'READOUT WORDS the clock')
      .toEqual(['8:34:12 AM', '2:05:00 PM', '12:00:09 AM']);
    expect([readoutPrice(100_011.4), readoutPrice(99_850.6)], 'READOUT WORDS the price, the Dashboard\'s name and the Almanac\'s whole dollars')
      .toEqual(['BTC : $100,011', 'BTC : $99,851']);
    const lines = partCard('tape', engineScene(facts(), 390, null).card).lines;
    expect(lines[lines.length - 1], 'READOUT WORDS the live price card says how').toBe(TAPE_READ_NOTE);
    expect(TAPE_READ_NOTE, 'READOUT WORDS the note').toBe('Slide a finger along the tape, or point at it, to read its price at any moment.');
  });

  it('⭐ LIVE WORDS — the live price\'s card says what its motion means: each price moves the piston its way, and the motor turns with the market\'s roughness', () => {
    const live = (candles: EngineFacts['candles']): string => partCard('tape', engineScene(facts({}, { candles, feed: 'live', livePrice: 100_000, liveAt: NOW + 61_000 }), 390, null).card).lines[0];
    // Mutation: the range of something other than the tape's own half hour, or the old words (a motor that turns "while the price is live") → red
    expect(live(Array.from({ length: 31 }, (_, i) => ({ t: NOW - (30 - i) * 60_000, price: i === 12 ? 101_250 : 100_000 }))), 'LIVE WORDS').toBe(
      "The market's last half hour, price by price: each new one sparks down the wire, and lifts or drops the piston its way. The motor turns faster the rougher the market: bitcoin ranged 1.25% in this half hour.");
    expect(live([]), 'LIVE WORDS one price: no range to say').toBe(
      "The market's last half hour, price by price: each new one sparks down the wire, and lifts or drops the piston its way. The motor turns while the price is live, faster the rougher the market.");
    expect([roughText(0), roughText(0.004)], 'LIVE WORDS to two decimals').toEqual([0, 0].map(() => 'The motor turns faster the rougher the market: bitcoin ranged 0.00% in this half hour.'));
    // not live: the motor rests, and the card says why, as before
    expect(partCard('tape', engineScene(facts(), 390, null).card).lines[0], 'LIVE WORDS a typed price').toMatch(/^A manual price is set, so the motor rests;/);
  });
});

describe('⭐ the price bar (BL67) — the prototypes\' nameplate, where the framing sentence was', () => {
  // the device's clock, the same as the readout's; a day's line, oldest first (the Dashboard chart's 1D, the live price last)
  const AT = new Date(2026, 10, 25, 13, 46, 34).getTime();
  const at = readoutTime(AT);
  const UP = [{ price: 50_000 }, { price: 50_400 }, { price: 51_000 }];
  const DOWN = [{ price: 60_000 }, { price: 59_400 }];

  it('⭐ PLATE WORDS — the feed\'s state in the prototypes\' words; the day\'s move, one decimal, its arrow; where and when the price came from', () => {
    expect((['live', 'stale', 'manual', 'off'] as const).map(platePill), 'PLATE WORDS the pill').toEqual(['Live', 'Last seen', 'Your price', 'Not live']);
    expect([PLATE_ASSET, PLATE_SOURCE, PLATE_LABEL, PLATE_DAY], 'PLATE WORDS its names').toEqual(['Bitcoin', 'Coinbase', "Bitcoin's price", 'Past 24 hours']);
    const live = plateView('live', AT, UP);
    expect(live.change, 'PLATE WORDS up 2%, as the Dashboard\'s 1D moves').toEqual({ up: true, text: '▲ 2.0%' });
    expect(live.note, 'PLATE WORDS live: the source, the time, the day\'s range in the prototypes\' short dollars').toBe(`Coinbase · ${at} · 24h range $50.0K to $51.0K`);
    expect(plateView('live', AT, DOWN).change, 'PLATE WORDS down 1%').toEqual({ up: false, text: '▼ 1.0%' });
    expect(plateView('live', AT, [{ price: 100_000 }, { price: 100_000 }]).change, 'PLATE WORDS flat is up, as the Dashboard').toEqual({ up: true, text: '▲ 0.0%' });
    expect(plateView('live', AT, [{ price: 98_000 }, { price: 100_250 }]).note, 'PLATE WORDS the ends as the canvas prints them (usdK)')
      .toBe(`Coinbase · ${at} · 24h range $98.0K to $100K`);
    const stale = plateView('stale', AT, UP);
    expect([stale.change?.text, stale.note], 'PLATE WORDS last seen: the move kept, the time it was heard, no range').toEqual(['▲ 2.0%', `Coinbase · last price at ${at}`]);
    const manual = plateView('manual', AT, UP);
    expect([manual.change, manual.spark, manual.note], 'PLATE WORDS your typed price: no market move beside it').toEqual([null, null, 'Using the price you typed.']);
    // Batch 1b — heard before today: its day too, so a price from last night never reads as this morning's. Mutation: the time alone → red
    const NEXT = new Date(2026, 10, 26, 8, 0, 0).getTime();
    expect(plateView('stale', AT, UP, NEXT).note, 'PLATE WORDS last seen, yesterday').toBe('Coinbase · last price on Nov 25, 1:46 PM');
    expect(plateView('stale', AT, UP, AT + 3 * 3_600_000).note, 'PLATE WORDS last seen, earlier today').toBe(`Coinbase · last price at ${at}`);
    const off = plateView('off', null, UP);
    expect([off.change, off.spark, off.note], 'PLATE WORDS no price ever heard: a new plan\'s sample, and said')
      .toEqual([null, null, 'No price yet: this is an example']);
    const old = plateView('live', AT, null);
    expect([old.change, old.spark, old.note], 'PLATE WORDS an old line (the Dashboard\'s "as of"): no move, no range').toEqual([null, null, `Coinbase · ${at}`]);
    expect(plateView('live', AT, [{ price: 50_000 }]).change, 'PLATE WORDS one price is no move').toBeNull();
  });

  it('⭐ PLATE LINE — the day\'s line in the prototypes\' 58 × 18 box, oldest at the left, its colour the move\'s', () => {
    expect(sparkPoints([{ price: 1 }, { price: 3 }, { price: 2 }]), 'PLATE LINE lowest at the bottom, highest at the top').toBe('1.0,16.0 29.0,2.0 57.0,9.0');
    expect(sparkPoints([{ price: 7 }, { price: 7 }]), 'PLATE LINE flat across the middle').toBe('1.0,9.0 57.0,9.0');
    expect(plateView('live', AT, UP).spark, 'PLATE LINE up').toEqual({ up: true, points: sparkPoints(UP) });
    expect(plateView('stale', AT, DOWN).spark?.up, 'PLATE LINE down').toBe(false);
  });
});

describe('⭐ the cards', () => {
  const FORBIDDEN = /\bshould\b|\bguarantee|\brecommend|NaN|Infinity|undefined|\$-|−\$0\b/;

  it('⭐ CARDS — every part has a card, in every state: loan or none, today or tried, under the line; no banned word', () => {
    const states = [
      engineScene(facts(), 390, null), engineScene(facts(), 390, 70_000), engineScene(facts(), 390, 50_000),
      engineScene(facts({ hasCbLoan: false }), 390, null), engineScene(facts({ cbLoanBalance: 0 }), 390, null),
      engineScene(facts({ advisorActualBlocBalance: 0 }, { month: null, cycle: null, feed: 'off' }), 390, null),
      engineScene(facts({ cbCollateralBtc: 0 }), 390, null),
    ];
    expect(PART_ORDER.map((p) => PART_NAMES[p]), 'CARDS the row').toEqual(
      ['Price', 'Liquidation', 'Coinbase', 'Strike', 'Loan level', 'Cycle', 'Live price', 'This month']);
    for (const sc of states) {
      for (const p of PART_ORDER) {
        const c = partCard(p, sc.card);
        expect(c.title.length, `CARDS ${p} a title`).toBeGreaterThan(0);
        expect(c.lines.length, `CARDS ${p} a line`).toBeGreaterThan(0);
        for (const l of [c.title, ...c.lines]) expect(l, `CARDS ${p} no banned word`).not.toMatch(FORBIDDEN);
      }
      expect(engineAria(sc.card), 'CARDS the screen reader\'s line').not.toMatch(FORBIDDEN);
      expect(Object.values(sc.labels).join(' '), 'CARDS the canvas\'s words').not.toMatch(FORBIDDEN);
    }
  });

  it('⭐ PRICE — the price card says what is tried and that nothing is saved', () => {
    const tried = partCard('price', engineScene(facts(), 390, 70_000).card);
    expect(tried.title, 'PRICE tried').toBe('Test price $70,000');
    expect(tried.lines, 'PRICE today\'s, and nothing saved').toEqual([
      "Today's price is $100,000. The piston, the loan levels, the buffer and the gauge follow the price you're trying; the month's two pipes stay the plan's, at today's price.", TRIED_NOTE,
    ]);
    expect(TRIED_NOTE, 'PRICE the note').toBe("A price you're trying: nothing is saved, and the plan doesn't change.");
    expect(partCard('price', engineScene(facts(), 390, null).card).title, 'PRICE today').toBe('Bitcoin $100,000');
    // Batch 1b — the card says what the price is: "kept live" only while it is live. Mutation: one line for them all → red
    const says = (feed: EngineFacts['feed']) => partCard('price', engineScene(facts({}, { feed, livePrice: 100_000, liveAt: NOW }), 390, null).card).lines[0];
    expect((['live', 'stale', 'manual', 'off'] as const).map(says), 'PRICE what it is').toEqual([
      'The price every screen reads, kept live while the app is open.', 'The last price heard: every screen reads it until a new one comes.',
      'Your manual price — the one every screen reads while it is set.', 'No price yet: this is an example.',
    ]);
  });

  it('⭐ MONTH CARD — the month\'s parts by name and their sums; moves between the loans said to be left out', () => {
    expect(partCard('month', engineScene(facts(), 390, null).card).lines, 'MONTH CARD').toEqual([
      "In: Coinbase's interest $417 (at today's balance), Strike's interest $100, $3,000 drawn for the bills — $3,517.",
      "Out: $500 repaid from spare income, Strike's minimum, $40, paid from income — $540.",
      "The plan's month, as THIS MONTH shows it; moves between the two loans are left out, but a refinance's fee is new debt, so it is in.",
    ]);
    const refi = { strikeInterestUsd: 100, strikeDrawn: 3_000, strikeRepaidUsd: 200, cbRepaidUsd: 300, strikeMinPaidUsd: 40, cashToCureUsd: 0, refinancedFeeUsd: 90, ...LINE };
    expect(partCard('month', engineScene(facts({}, { month: refi }), 390, null).card).lines[0], 'MONTH CARD a refinance\'s fee, in (v1.4)')
      .toBe("In: Coinbase's interest $417 (at today's balance), Strike's interest $100, $3,000 drawn for the bills, Coinbase's fee on the refinance $90 — $3,607.");
  });

  it('⭐ CYCLE CARD — the Cycle Clock\'s leg, in its words', () => {
    const c = partCard('cycle', engineScene(facts(), 390, null).card);
    const v = cycleLegView(NOW)!;
    expect(c.title, 'CYCLE CARD the phase').toBe(`${v.phase} ~${v.pct}%`);
    expect(c.lines[0], 'CYCLE CARD the turns').toContain('from the 5 Oct 2026 floor toward the 3 Sep 2029 peak');
  });
});
