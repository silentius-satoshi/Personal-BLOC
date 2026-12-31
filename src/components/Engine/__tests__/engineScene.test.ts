import { describe, it, expect } from 'vitest';
import { computeViewerSafety, deriveSafetyView, type SafetyViewInputs } from '../../../simulation/safetyView';
import { CB_ACT_LTV_FACTOR, cbMonthlyInterest } from '../../../simulation/cbMetrics';
import { computeLiquidationAnalysis } from '../../../simulation/runCoinbaseLoan';
import { cycleLegAt } from '../../../simulation/cycleModel';
import { cycleLegView } from '../../Almanac/cycleClockView';
import { planMonthRun } from '../../Almanac/planRun';
import { PLAN_POLICY_DEFAULTS } from '../../../lib/planPolicy';
import { supportToday } from '../../../simulation/powerLaw';
import {
  ENGINE_MAX_W, ENGINE_MIN_W, MOTOR, RING_IDS, TAPE_MS, bayOf, cardPlace, cycleAngleOf, engineFlows, engineLayout, engineScene, motorSpeed,
  planHaltOf, priceOfY, redLineMove, regionAt, roughOf, tagHeights, tapeOf, tubeFrame, yOfPrice, type EngineFacts, type EngineMonthRow, type RegionId,
} from '../engineScene';

/**
 * ⚠ The Engine · Micro's scene (BL61, step 1). Every figure it shows is pinned here to its source — the Dashboard's view
 * (`deriveSafetyView` on the Dashboard's inputs, at the price drawn), Strike's liquidation price (`computeViewerSafety`),
 * THIS MONTH's month row, the CB Loan tab's monthly interest and its liquidation math — and a tried price moves exactly
 * what a price moves on the Dashboard, and nothing else. Its picture is pinned to the owner's prototypes: their phone
 * layout and their tap areas, by the prototype's own numbers (PROTOTYPE); its price scale is its own (FRAME). Synthetic, round figures
 * (this repo is public). Each assertion carries its tag.
 */

/** $50,000 on 1 ₿ at Coinbase (10% APR, no as-of date, so nothing accrues), $10,000 on 0.5 ₿ at Strike, $100,000. */
const INPUTS: SafetyViewInputs = {
  advisorActualBlocBalance: 10_000, creditLine: 25_000, currentBtcHeld: 0.5, btcPrice: 100_000,
  strikeLiquidationLtvPct: 85, hasCbLoan: true, cbLoanBalance: 50_000, cbAprPct: 10, cbLoanBalanceAsOf: null,
  cbCollateralBtc: 1, cbLtvTriggerPct: 75,
  cbLimitAtSupport: 0.45, supportToday: 60_000,
};
const ROW: EngineMonthRow = {
  strikeInterestUsd: 100, strikeDrawn: 3_000, strikeRepaidUsd: 200, cbRepaidUsd: 300, strikeMinPaidUsd: 40, cashToCureUsd: 0,
  refinancedFeeUsd: 0, refinancedUsd: 0, cbDebt: 50_116.67, cbCollateralBtc: 1, postLiquidation: false,
};
const NOW = Date.UTC(2026, 10, 23);   // 23 Nov 2026
const at = (ms: number): EngineFacts['cycle'] => {
  const leg = cycleLegAt(ms);
  const view = cycleLegView(ms);
  return leg !== null && view !== null ? { leg, view } : null;
};
/** Sixty-one one-minute candles, each `t` its minute's start: the last starts at NOW, so its close stands at NOW + 1 min. */
const CANDLES = Array.from({ length: 61 }, (_, i) => ({ t: NOW - (60 - i) * 60_000, price: 99_000 + i * 20 }));
const facts = (o: Partial<EngineFacts> = {}, s: Partial<SafetyViewInputs> = {}): EngineFacts => ({
  safety: { ...INPUTS, ...s }, month: ROW, moveBringsCbWithin: false, halt: null, cycle: at(NOW), candles: CANDLES, feed: 'manual',
  livePrice: null, liveAt: null, ...o,
});
const rel = (a: number, b: number): number => Math.abs(a - b) / Math.max(Math.abs(b), 1e-12);

describe('⭐ the figures are the Dashboard\'s', () => {
  it('⭐ DASHBOARD — at today\'s price every figure is the Dashboard\'s own', () => {
    const sc = engineScene(facts(), 390, null);
    const v = deriveSafetyView(INPUTS);
    expect(sc.price, 'DASHBOARD the price').toBe(100_000);
    expect(sc.tried, 'DASHBOARD not tried').toBe(false);
    expect(sc.cb.ltv, 'DASHBOARD Coinbase\'s level').toBe(v.cbLtv);
    expect(sc.cb.level, 'DASHBOARD Coinbase\'s word').toBe(v.cbLevel);
    expect(sc.cb.liq, 'DASHBOARD the liquidation price').toBe(v.cbLiqPrice);
    expect(sc.cb.liqFrac, 'DASHBOARD the line\'s loan level').toBe(v.cbLiqFrac);
    expect(sc.cb.debt, 'DASHBOARD the accrued debt').toBe(v.accruedBalance);
    expect(sc.sk.ltv, 'DASHBOARD Strike\'s level').toBe(v.strikeLtv);
    expect(sc.sk.level, 'DASHBOARD Strike\'s word').toBe(v.strikeLevel);
    expect(sc.sk.liq, 'DASHBOARD Strike\'s liquidation price').toBe(computeViewerSafety(null, 100_000, INPUTS).figures!.strike.liqPrice);
    expect(sc.drop, 'DASHBOARD the drop: SafetyDashboard\'s liqDropPct').toBe((100_000 - v.cbLiqPrice) / 100_000);
    expect(sc.gaugeFig, 'DASHBOARD the gauge\'s bands are cbBarLevel\'s').toEqual({
      loan: true, ltv: v.cbLtv, level: v.cbLevel, warnAt: 0.75, actAt: v.cbLiqFrac * CB_ACT_LTV_FACTOR, liqAt: v.cbLiqFrac,
      needle: v.cbLtv,
    });
    // the needle rests on the dial, which ends at 100%: past it, or with no coins behind the debt (an infinite level), at
    // the end — its spring never runs to infinity (v1.4). Mutation: the needle on the level itself → red
    const deep = engineScene(facts({}, { cbLoanBalance: 140_000 }), 390, null);
    const bare = engineScene(facts({}, { cbCollateralBtc: 0 }), 390, null);
    expect([deep.gaugeFig.ltv, bare.gaugeFig.ltv], 'DASHBOARD premise: past the dial, and infinite').toEqual([1.4, Number.POSITIVE_INFINITY]);
    expect([sc.gaugeFig.needle, deep.gaugeFig.needle, bare.gaugeFig.needle], 'DASHBOARD the needle on the dial').toEqual([0.5, 1, 1]);
    expect(sc.atSupportOver, 'DASHBOARD the at-support reading').toBe(v.cbAtSupport!.over);
    // the premise: round figures, as worked out by hand
    expect([v.cbLtv, Math.round(v.cbLiqPrice), sc.sk.ltv, Math.round(sc.sk.liq), v.cbAtSupport!.over], 'DASHBOARD premise')
      .toEqual([0.5, 58_140, 0.2, 23_529, true]);
  });

  it('⭐ LIVE — the whole picture rides the price the loans are drawn at: the live one, and once it is no longer live the last one heard, never back to the saved one; typed, or none ever heard, the store\'s; the month unmoved; a tried price over all (BL64, Batch 1b)', () => {
    // mutations: the picture on the saved price while live, or once it is no longer live → red; the live price taken in manual mode → red
    const base = engineScene(facts(), 390, null);
    const live = engineScene(facts({ feed: 'live', livePrice: 90_000, liveAt: NOW }), 390, null);
    const v = deriveSafetyView({ ...INPUTS, btcPrice: 90_000 });
    expect([live.price, live.realPrice, live.tried], 'LIVE the price').toEqual([90_000, 90_000, false]);
    expect([live.cb.ltv, live.cb.level, live.cb.liq], 'LIVE the Dashboard\'s call at it').toEqual([v.cbLtv, v.cbLevel, v.cbLiqPrice]);
    expect(live.drop, 'LIVE the buffer').toBe((90_000 - v.cbLiqPrice) / 90_000);
    expect(live.labels.priceText, 'LIVE the tag').toBe('$90,000');
    expect(live.flows, 'LIVE the month stays the plan\'s, at the saved price').toEqual(base.flows);
    const heard = engineScene(facts({ feed: 'stale', livePrice: 90_000, liveAt: NOW - 3_600_000 }), 390, null);
    expect([heard.price, heard.cb.ltv, heard.cb.liq, heard.labels.priceText], 'LIVE no longer live: still the newest price, the figures with it').toEqual([90_000, v.cbLtv, v.cbLiqPrice, '$90,000']);
    expect(heard.flows, 'LIVE no longer live: the month at the saved price').toEqual(base.flows);
    for (const feed of ['manual', 'off'] as const) {
      expect(engineScene(facts({ feed, livePrice: 90_000, liveAt: NOW }), 390, null).price, `LIVE ${feed}: the store's price`).toBe(100_000);
    }
    expect(engineScene(facts({ feed: 'live', livePrice: 90_000, liveAt: NOW }), 390, 70_000).price, 'LIVE a tried price over it').toBe(70_000);
  });

  it('⭐ LEVELS — each loan\'s word is judged at the levels\' price, as on the Dashboard; its number and the gauge\'s needle at the price drawn; a tried price is judged at itself (Batch 1b)', () => {
    // mutations: the levels' price left out of the scene → red; carried over to a tried price → red
    const held = facts({ feed: 'live', livePrice: 67_000, liveAt: NOW, level: 66_000 });   // $50,000 on 1 ₿: 74.6% at $67,000, 75.8% at $66,000
    const sc = engineScene(held, 390, null);
    const v = deriveSafetyView({ ...INPUTS, btcPrice: 67_000, levelPrice: 66_000 });
    expect([v.cbLevel, deriveSafetyView({ ...INPUTS, btcPrice: 67_000 }).cbLevel], 'LEVELS premise: held at its line').toEqual(['watch', 'safe']);
    expect([sc.price, sc.cb.level, sc.cb.ltv, sc.gaugeFig.level, sc.gaugeFig.needle], 'LEVELS the word held, the number the price\'s').toEqual([67_000, 'watch', v.cbLtv, 'watch', 50_000 / 67_000]);
    expect(engineScene(held, 390, 67_000).cb.level, 'LEVELS a tried price, judged at itself').toBe('safe');
    expect(engineScene(facts({ feed: 'live', livePrice: 67_000, liveAt: NOW }), 390, null).cb.level, 'LEVELS none handed over: the price drawn').toBe('safe');
  });

  it('⭐ TRIED — a tried price is the Dashboard\'s call with the price swapped: the levels move, the lines and the month stay, the facts are untouched', () => {
    const f = facts();
    const before = JSON.stringify(f);
    const base = engineScene(f, 390, null);
    for (const p of [70_000, 58_139, 40_000, 150_000]) {
      const sc = engineScene(f, 390, p);
      const v = deriveSafetyView({ ...INPUTS, btcPrice: p });
      expect(sc.tried, `TRIED ${p} is tried`).toBe(true);
      expect(sc.price, `TRIED ${p} the price drawn`).toBe(p);
      expect(sc.realPrice, `TRIED ${p} today's price kept`).toBe(100_000);
      expect([sc.cb.ltv, sc.cb.level, sc.sk.ltv, sc.sk.level], `TRIED ${p} the levels`).toEqual([v.cbLtv, v.cbLevel, v.strikeLtv, v.strikeLevel]);
      expect(sc.drop, `TRIED ${p} the drop`).toBe((p - v.cbLiqPrice) / p);
      expect([sc.cb.liq, sc.sk.liq], `TRIED ${p} the lines don't move with the price`).toEqual([base.cb.liq, base.sk.liq]);
      expect(sc.flows, `TRIED ${p} the month doesn't move`).toEqual(base.flows);
      expect(sc.chargeUsd, `TRIED ${p} the charge is today's price's`).toBe(base.chargeUsd);
      expect([sc.motorOn, sc.lamp], `TRIED ${p} the motor rests`).toEqual([false, 'tried']);
    }
    const live = facts({ feed: 'live', livePrice: 100_000, liveAt: NOW });
    expect([engineScene(live, 390, null).motorOn, engineScene(live, 390, null).lamp], 'TRIED premise: live, the motor runs').toEqual([true, 'live']);
    expect([engineScene(live, 390, 80_000).motorOn, engineScene(live, 390, 80_000).lamp], 'TRIED live, a price tried: the motor rests').toEqual([false, 'tried']);
    expect(JSON.stringify(f), 'TRIED the facts untouched').toBe(before);
    expect(engineScene(f, 390, 0).tried, 'TRIED a zero price is no price').toBe(false);
    expect(engineScene(f, 390, Number.NaN).tried, 'TRIED NaN is no price').toBe(false);
  });

  it('⭐ SELLS — at or under Coinbase\'s liquidation price Coinbase would sell, at most the CB Loan tab\'s full-repayment case; a cent above, nothing', () => {
    const liq = deriveSafetyView(INPUTS).cbLiqPrice;
    expect(engineScene(facts(), 390, liq).sells, 'SELLS at the line').toBe(true);
    const under = engineScene(facts(), 390, liq - 1);
    const seized = computeLiquidationAnalysis(50_000, 1, liq - 1, liq).scenarios[3];
    expect(seized.repayPct, 'SELLS premise: the fourth case repays it all').toBe(1);
    expect([under.labels.bannerTitle, under.labels.bannerCoins], 'SELLS the banner').toEqual(['Coinbase would sell', `up to ₿${seized.collateralSeizedBtc.toFixed(2)}`]);
    expect(under.labels.bannerCoins, 'SELLS premise: $50,000 × the incentive ÷ $58,139, worked out by hand').toBe('up to ₿0.90');
    const above = engineScene(facts(), 390, liq + 0.01);
    expect([above.sells, above.labels.bannerTitle, above.labels.bannerCoins], 'SELLS a cent above: none').toEqual([false, null, null]);
  });

  it('⭐ NO LOAN — with the Coinbase loan off: no Coinbase coins (never the store\'s seed collateral), no line, no drop, no gauge', () => {
    const sc = engineScene(facts({}, { hasCbLoan: false }), 390, null);
    expect([sc.cb.coins, sc.cb.debt, sc.cb.liq, sc.cb.yF, sc.drop, sc.sells], 'NO LOAN nothing of Coinbase').toEqual([0, 0, 0, null, null, false]);
    expect([sc.cb.owes, sc.gaugeFig.loan], 'NO LOAN no gauge').toEqual([false, false]);
    expect([sc.labels.gaugeText, sc.labels.cbOwe], 'NO LOAN its words').toEqual(['—', 'no loan']);
    expect(sc.flows!.cbInterestUsd, 'NO LOAN no Coinbase interest').toBe(0);
    expect(sc.bay.showS, 'NO LOAN Strike still drawn').toBe(true);
  });
});

describe('⭐ the month is THIS MONTH\'s', () => {
  it('⭐ MONTH — in: Coinbase\'s monthly interest (the CB Loan tab\'s), Strike\'s interest and the bills\' draw; out: spare income\'s repayments, the minimum from income, the cure', () => {
    const sc = engineScene(facts(), 390, null);
    const v = deriveSafetyView(INPUTS);
    expect(sc.flows, 'MONTH the flows').toEqual({
      cbInterestUsd: cbMonthlyInterest(v.accruedBalance, 10), strikeInterestUsd: 100, drawnUsd: 3_000, feeUsd: 0, repaidUsd: 500,
      minPaidUsd: 40, cureUsd: 0,
      inUsd: cbMonthlyInterest(v.accruedBalance, 10) + 100 + 3_000, outUsd: 500 + 40 + 0,
    });
    expect(cbMonthlyInterest(50_000, 10), 'MONTH the CB Loan tab\'s expression').toBe(50_000 * (10 / 100 / 12));
    expect(engineScene(facts({ month: null }), 390, null).flows, 'MONTH no run yet: no flows').toBe(null);
  });

  it('⭐ MOVES BETWEEN — a refinance or a defense moves debt between the loans: neither in nor out; a refinance\'s fee is new debt, in (v1.4)', () => {
    // mutation: the fee left out of in → red
    const moved = { ...ROW, refinancedUsd: 9_000, defenseDrawnUsd: 7_000 } as EngineMonthRow;
    const base = engineFlows(ROW, 50_000, 10);
    expect(engineFlows(moved, 50_000, 10), 'MOVES BETWEEN the moves: unchanged').toEqual(base);
    const fee = engineFlows({ ...moved, refinancedFeeUsd: 90 }, 50_000, 10);
    expect([fee.feeUsd, fee.inUsd, fee.outUsd], 'MOVES BETWEEN the fee: in').toEqual([90, base.inUsd + 90, base.outUsd]);
  });

  it('⭐ SHARES — each pipe runs at its share of the larger flow; nothing under the dust floor runs', () => {
    const sc = engineScene(facts(), 390, null);
    const big = Math.max(sc.flows!.inUsd, sc.flows!.outUsd);
    expect(sc.flowShares, 'SHARES').toEqual({ in: sc.flows!.inUsd / big, out: sc.flows!.outUsd / big });
    const still = engineScene(facts({ month: { ...ROW, strikeRepaidUsd: 0, cbRepaidUsd: 0, strikeMinPaidUsd: 0, cashToCureUsd: 0.4 } }), 390, null);
    expect(still.flowShares.out, 'SHARES dust is still').toBe(0);
  });
});

describe('⭐ RED LINE — Coinbase\'s line by next month, off the plan\'s own month', () => {
  it('⭐ RED LINE — over a sweep of plans, the way it moves is the plan\'s next month\'s, and the reason is true of that month', () => {
    // mutation: the direction off the two loans' total (v2's); the coins' share given to the debt → red
    const why: Record<string, number> = {};
    let backwards = 0; let n = 0;
    const support = supportToday('2026-12-23');
    for (const share of [0.55, 0.68, 0.95, 1.3, 1.9, 2.6, 3.4]) {
      for (const [cbDebt, cb] of [[22_000, 1], [600, 1], [90_000, 2], [30_000, 0.8]] as const) {
        for (const [sk, skc] of [[0, 0.5], [6_000, 0.6]] as const) {
          for (const [income, cold, below] of [[5_000, 0.3, 1], [9_000, 0, 0], [3_000, 1, 0]] as const) {
            const row = planMonthRun({
              todayISO: '2026-12-23', price: support * share, plan: { ...PLAN_POLICY_DEFAULTS }, income, expenses: 4_000, blocApr: 13, cbAprPct: 6.27,
              creditLine: 25_000, strikeBalance: sk, strikeCollateralBtc: skc, cbCollateralBtc: cb, coldBtc: cold, cbDebt, strikeLiquidationLtvPct: 85,
              hold: { inHold: false, throughISO: null }, strikeMinFromIncome: false, goalNetBtc: null,
              breakerSeed: { state: { monthsBelow: below, monthsAtOrAbove: 0, broken: false, brokenMonth: null }, lastMonthEndISO: '2026-11-30' },
            }).sim.rows[1];
            const r = redLineMove(row, cbDebt, cb);
            const price = (d: number, c: number): number => d / (c * 0.86);          // Coinbase sells at 86%: written out a second time
            if (row.postLiquidation) { expect(r, 'RED LINE Coinbase sells on the way').toBeNull(); continue; }
            n++;
            expect(r, 'RED LINE a line today').not.toBeNull();
            why[r!.why] = (why[r!.why] ?? 0) + 1;
            if (r!.why === 'gone') { expect(row.cbDebt, 'RED LINE gone: nothing owed').toBeLessThan(0.5); continue; }
            const by = price(row.cbDebt, row.cbCollateralBtc) - price(cbDebt, cb);
            expect(r!.byUsd, 'RED LINE how far').toBeCloseTo(by, 6);
            const up = by > 0;
            if (r!.why === 'coinsIn') expect([up, row.cbCollateralBtc > cb]).toEqual([false, true]);
            if (r!.why === 'coinsOut') expect([up, row.cbCollateralBtc < cb]).toEqual([true, true]);
            if (r!.why === 'repaid') expect([up, row.cbDebt < cbDebt]).toEqual([false, true]);
            if (r!.why === 'moved') expect([up, row.refinancedUsd > 0.5]).toEqual([true, true]);
            if (r!.why === 'interest' || r!.why === 'interestStrike') expect([up, row.cbDebt > cbDebt, row.refinancedUsd > 0.5]).toEqual([true, true, false]);
            if (r!.why === 'interestStrike') expect([row.strikeRepaidUsd > 0.5, row.cbRepaidUsd > 0.5]).toEqual([true, false]);
            const flows = engineFlows(row, cbDebt, 6.27);
            const net = flows.inUsd - flows.outUsd;
            if (Math.abs(net) > 0.5 && Math.abs(by) > 1 && net > 0 !== up) backwards++;   // where v2's sentence said the wrong way
          }
        }
      }
    }
    expect(Object.keys(why).sort(), `RED LINE reasons reached: ${JSON.stringify(why)}`).toEqual(expect.arrayContaining(['coinsIn', 'gone', 'interest', 'interestStrike', 'moved', 'repaid']));
    expect(backwards / n, `RED LINE v2's sentence pointed the wrong way in ${backwards} of ${n}`).toBeGreaterThan(0.1);
  });

  it('⭐ RED LINE — debt moved in is the reason only when it did more than the month\'s interest', () => {
    // mutation: any debt moved in named (v1.2: "Debt moved onto Coinbase's loan" over $88 of it and $914 of interest) → red
    const why = (interest: number, moved: number, fee: number, repaid = 0): string =>
      redLineMove({ ...ROW, strikeRepaidUsd: 0, refinancedUsd: moved, refinancedFeeUsd: fee, cbRepaidUsd: repaid, cbDebt: 150_000 + interest + moved + fee - repaid, cbCollateralBtc: 3 }, 150_000, 3)!.why;
    expect(why(900, 88, 2), 'RED LINE a little moved in').toBe('interest');
    expect(why(900, 5_000, 100), 'RED LINE a lot moved in').toBe('moved');
    expect([why(900, 885, 10), why(900, 885, 20)], 'RED LINE the fee is debt moved in').toEqual(['interest', 'moved']);
    expect(why(900, 880, 0, 300), 'RED LINE what is repaid is not taken off the interest').toBe('interest');
  });

  it('⭐ RED LINE — on the scene: today\'s position against the plan\'s month; none with no line, no month, or a sale on the way', () => {
    const month: EngineMonthRow = { ...ROW, cbDebt: 50_416.67, cbCollateralBtc: 1 };
    expect(engineScene(facts({ month }), 390, null).redLine!.byUsd, 'RED LINE the month\'s interest').toBeCloseTo(416.67 / 0.86, 2);
    expect(engineScene(facts({ month }), 390, 20_000).redLine, 'RED LINE a tried price moves no loan').toEqual(engineScene(facts({ month }), 390, null).redLine);
    expect(engineScene(facts({ month: null }), 390, null).redLine).toBeNull();
    expect(engineScene(facts({ month }, { hasCbLoan: false }), 390, null).redLine).toBeNull();
    expect(engineScene(facts({ month: { ...month, postLiquidation: true } }), 390, null).redLine).toBeNull();
    expect(engineScene(facts({ month: { ...month, cbDebt: 0 } }), 390, null).redLine!.why).toBe('gone');
  });
});

describe('⭐ HALT — the plan\'s state today', () => {
  it('⭐ HALT — THE MOVE\'s own state: broken, else paused by the zone; the month-end that decides only when one short, and known', () => {
    // mutation: the zone read past a tripped breaker, or THE MOVE's own state taken for the breaker's; the count said at none, or from a cache that can't know → red
    const seed = (monthsBelow: number, broken = false, monthsAtOrAbove = 0) =>
      ({ state: { monthsBelow, monthsAtOrAbove, broken, brokenMonth: broken ? 0 : null }, lastMonthEndISO: '2026-11-30' });
    const next = { monthEndISO: '2026-12-31', tripUsd: 62_533 };
    const paused = { state: 'paused' as const, rearm: 6, backSoFar: null };
    expect(planHaltOf({ state: 'paused', zone: 'paused' }, seed(1), next, 6)).toEqual({ ...paused, decides: { monthEndISO: '2026-12-31', usd: 62_533 } });
    expect(planHaltOf({ state: 'paused', zone: 'paused' }, seed(0), next, 6), 'HALT none counted yet').toEqual({ ...paused, decides: null });
    expect(planHaltOf({ state: 'paused', zone: 'paused' }, seed(1), null, 6), 'HALT an old cache').toEqual({ ...paused, decides: null });
    expect(planHaltOf({ state: 'paused', zone: 'paused' }, null, null, 6), 'HALT no history').toEqual({ ...paused, decides: null });
    expect(planHaltOf({ state: 'cbPastLiquidation', zone: 'paused' }, seed(0), next, 6), 'HALT past the liquidation price, still under support').toEqual({ ...paused, decides: null });
    expect(planHaltOf({ state: 'broken', zone: 'accumulate' }, seed(2, true, 3), next, 6), 'HALT broken outlasts the price').toEqual({ state: 'broken', rearm: 6, backSoFar: 3, decides: null });
    // THE MOVE puts a sale (and the goal's stand-down) before the breaker: a break is said all the same, at any price
    for (const [state, zone] of [['cbPastLiquidation', 'paused'], ['ready', 'paused'], ['ready', 'accumulate']] as const) {
      expect(planHaltOf({ state, zone }, seed(4, true, 0), next, 6), `HALT broken, and THE MOVE says ${state} (${zone})`).toEqual({ state: 'broken', rearm: 6, backSoFar: 0, decides: null });
    }
    expect(planHaltOf({ state: 'unavailable', zone: 'paused' }, seed(4, true, 0), next, 6), 'HALT broken, nothing to say from').toBeNull();
    expect(planHaltOf({ state: 'ready', zone: 'accumulate' }, seed(1), next, 6), 'HALT it runs').toBeNull();
    expect(planHaltOf({ state: 'unavailable', zone: 'paused' }, seed(1), next, 6), 'HALT nothing to say from').toBeNull();
  });
});

describe('⭐ the picture', () => {
  it('⭐ PROTOTYPE — the phone layout, the bay, the flywheel, the worm, the motor and every tap area, by the prototype\'s own numbers', () => {
    // personal-bloc-engine-prototype-v2.html's Micro view at a 372 px canvas (a 390 px phone), 2 ₿ at Coinbase and 1.2 ₿ at
    // Strike (a stack the prototype's bay and this one size alike), its regions as it registers them
    const sc = engineScene(facts({}, { cbCollateralBtc: 2, cbLoanBalance: 100_000, currentBtcHeld: 1.2, advisorActualBlocBalance: 24_000 }), 372, null);
    const PROTO: Partial<Record<RegionId, [number, number, number, number]>> = {
      tape: [8, 118, 149.18464, 260],
      strike: [254.40633811322022, 110, 35.533018867911856, 268],
      dots: [189.18464, 110, 59.22169811322023, 268],
      wheel: [180.33464, 14.149999999999999, 87.7, 87.7],
      worm: [261.03464, 39, 27, 38],
      motor: [279.03464, 29, 58, 58],
      gauge: [14.100000000000001, 9.100000000000001, 79.8, 79.8],
    };
    for (const [id, [x, y, w, h]] of Object.entries(PROTO)) {
      const r = sc.regions.find((q) => q.id === id)!;
      for (const [k, a, b] of [['x', r.x, x], ['y', r.y, y], ['w', r.w, w], ['h', r.h, h]] as const) {
        expect(a, `PROTOTYPE ${id}.${k}`).toBeCloseTo(b, 9);
      }
    }
    const price = sc.regions.find((q) => q.id === 'price')!;
    expect([price.x, price.w], 'PROTOTYPE the price\'s tag').toEqual([302, 62]);
    expect([sc.top, sc.bot, sc.under, sc.flowY, sc.H], 'PROTOTYPE Micro\'s heights').toEqual([118, 378, 404, 472, 516]);
    expect(sc.motorAt.x, 'PROTOTYPE the motor beside the worm').toBeCloseTo(308.03464, 9);
  });

  it('⭐ FRAME — the tube hangs on the loan: a price moves the piston alone, the loan the red line alone, and one height is one buffer; held until the price or the line runs out of room', () => {
    const LIQ = 50_000 / 0.86;
    // its ends: a fifth under the liquidation price, up to the price that leaves the first of these buffers with room over it.
    // Mutation: the prototypes' rule back (12% over the price, re-fitted at every price) → red
    for (const [buffer, top] of [[0.5, 0.65], [0.61, 0.65], [0.7, 0.8], [0.85, 0.9], [0.93, 0.95], [0.97, 0.98]] as const) {
      const f = tubeFrame(null, LIQ / (1 - buffer), LIQ);
      expect(rel(f.lo, LIQ * 0.8), `FRAME ${buffer} a fifth under the line`).toBeLessThan(1e-12);
      expect(rel(f.hi, LIQ / (1 - top)), `FRAME ${buffer} its top is the ${top} buffer`).toBeLessThan(1e-12);
    }
    const safest = tubeFrame(null, LIQ / 0.001, LIQ);   // a loan next to nothing: the price has its room all the same
    expect(rel(safest.hi, LIQ / 0.001 * 1.15), 'FRAME past the last: the price and its room').toBeLessThan(1e-12);
    // one height, one buffer: a loan twice the size, at the same buffer, stands exactly as high
    const high = (liq: number): number => yOfPrice(liq / 0.55, tubeFrame(null, liq / 0.55, liq), 118, 378);
    expect(high(20_000), 'FRAME the same buffer, the same height').toBeCloseTo(high(90_000), 9);

    // held, price after price: the very same frame, the red line where it was, the piston where the price is
    const day = engineScene(facts(), 390, null);
    let held = day.frame;
    let last = day;
    let moved = 0;
    for (let p = 99_000; p >= LIQ * 0.95; p -= 1_000) {
      const sc = engineScene(facts({}, { btcPrice: p }), 390, null, held);
      expect(sc.frame, `FRAME ${p} the very frame it held`).toBe(held);
      expect(sc.cb.yF, `FRAME ${p} the red line stays`).toBe(day.cb.yF);
      expect(sc.yP, `FRAME ${p} the piston falls`).toBeGreaterThan(last.yP);
      held = sc.frame; last = sc; moved++;
    }
    expect(moved, 'FRAME premise: a fall of 45%, a thousand dollars at a time').toBeGreaterThan(40);
    // …and the loan the red line alone. Mutation: the frame re-made with each new liquidation price → red
    const more = engineScene(facts({}, { cbLoanBalance: 52_000 }), 390, null, day.frame);
    expect([more.frame === day.frame, more.yP], 'FRAME a loan $2,000 larger: the frame and the piston stay').toEqual([true, day.yP]);
    expect(more.cb.yF!, 'FRAME …and the red line rises').toBeLessThan(day.cb.yF! - 2);

    // out of room: a new frame, with room in it again. Mutation: held for ever → red (the piston pinned at the tube's end)
    const f = day.frame;
    for (const [name, price, liq] of [['the price at its top', f.hi * 0.98, LIQ], ['the price at its foot', f.lo * 1.01, LIQ],
      ['the line high in it', f.hi * 0.9, f.lo * (f.hi / f.lo) ** 0.65], ['the line at its foot', 100_000, f.lo * 1.05]] as const) {
      const g = tubeFrame(f, price, liq);
      expect(g, `FRAME ${name}: a new one`).not.toBe(f);
      expect(price > g.lo * 1.02 && price < g.hi * 0.97, `FRAME ${name}: the price has room`).toBe(true);
      expect(tubeFrame(g, price, liq), `FRAME ${name}: …and is held from then on`).toBe(g);
    }
    // a loan taken out or paid off: a frame of its own; with none it frames the price
    const none = tubeFrame(f, 100_000, 0);
    expect([none.onLine, rel(none.lo, 70_000) < 1e-12, rel(none.hi, 135_000) < 1e-12], 'FRAME no line: the price alone').toEqual([false, true, true]);
    expect(tubeFrame(none, 100_000, LIQ).onLine, 'FRAME a line again').toBe(true);
    // and no number breaks it
    for (const price of [0, -5, NaN, Infinity, 1e-9, 1e9]) for (const liq of [0, -5, NaN, Infinity, 1, 1e8]) {
      const g = tubeFrame(null, price, liq);
      expect(Number.isFinite(g.lo) && Number.isFinite(g.hi) && g.lo > 0 && g.hi > g.lo, `FRAME ${price}, ${liq}: finite, and the right way up`).toBe(true);
    }
  });

  it('⭐ STAYS — a dragged price stays where the finger leaves it: the tube only stretches when a tried price has no room, and is itself again after', () => {
    const day = engineScene(facts(), 390, null);
    let n = 0;
    // every price the hand can reach: the canvas keeps it between these two (EngineCanvas's `onTry`)
    const reach = [day.scale.hi * 0.985, day.scale.lo * 1.01].map((p) => yOfPrice(p, day.scale, day.top, day.bot));
    for (let i = 0; i <= 48; i++) {
      const y = reach[0] + (reach[1] - reach[0]) * (i / 48);
      const p = priceOfY(y, day.scale, day.top, day.bot);
      const sc = engineScene(facts(), 390, p, day.frame);
      // Mutation: the scale fitted to the tried price (the piston sprang back 94 of 123 px, and the red line jumped) → red
      expect(sc.yP, `STAYS at ${y}`).toBeCloseTo(Math.min(day.bot - 2, Math.max(day.top + 2, y)), 9);
      expect([sc.scale, sc.cb.yF], `STAYS at ${y}: the scale and the red line, untouched`).toEqual([day.scale, day.cb.yF]);
      n++;
    }
    expect([n, reach[1] - reach[0] > 240], 'STAYS premise: the tube, from top to foot').toEqual([49, true]);
    // a price with no room: stretched to hold it, the frame kept for after. Mutation: the stretch kept as the frame → red
    for (const p of [400_000, 12_000]) {
      const far = engineScene(facts(), 390, p, day.frame);
      expect(far.scale, `STAYS ${p}: stretched`).not.toBe(day.scale);
      expect(far.frame, `STAYS ${p}: its frame kept`).toBe(day.frame);
      expect(engineScene(facts(), 390, null, far.frame).scale, `STAYS ${p}: back at today's price, as it was`).toBe(day.scale);
    }
    for (const p of [100_000, 61_000, 58_140, 30_000, 400_000]) {
      const sc = engineScene(facts(), 390, p);
      expect(sc.yP, `STAYS ${p} the piston in the tube`).toBeGreaterThanOrEqual(sc.top + 2);
      expect(sc.yP, `STAYS ${p} the piston in the tube`).toBeLessThanOrEqual(sc.bot - 2);
      if (sc.cb.yF !== null && p > sc.cb.liq) expect(sc.yP, `STAYS ${p} the piston above the line`).toBeLessThan(sc.cb.yF);
      expect(priceOfY(yOfPrice(p, sc.scale, sc.top, sc.bot), sc.scale, sc.top, sc.bot) / p, `STAYS ${p} the drag inverts`).toBeCloseTo(1, 12);
    }
  });

  it('⭐ RAIL — beside the tube, where the loan\'s level turns: at every price the rail says what the Dashboard\'s bar says', () => {
    const seen = new Set<string>();
    for (const s of [{}, { cbLtvTriggerPct: 60 }, { cbLtvTriggerPct: 84 }, { cbLoanBalance: 22_000 }, { cbLoanBalance: 80_000, cbCollateralBtc: 1.4 }] as Partial<SafetyViewInputs>[]) {
      const rail = engineScene(facts({}, s), 390, null).rail!;
      const liq = engineScene(facts({}, s), 390, null).cb.liq;
      expect(rail.act <= rail.watch && rail.act > liq, `RAIL ${JSON.stringify(s)} red, then amber, then green, all over the line`).toBe(true);
      for (let i = 0; i <= 240; i++) {
        const p = liq * 1.0005 * (5 ** (i / 240));
        // Mutation: the trigger alone for both lines, or the liquidation level for the red one → red
        const says = p < rail.act ? 'act' : p < rail.watch ? 'watch' : 'safe';
        const level = deriveSafetyView({ ...INPUTS, ...s, btcPrice: p }).cbLevel;
        if (Math.abs(p / rail.act - 1) < 1e-9 || Math.abs(p / rail.watch - 1) < 1e-9) continue;   // on the line itself: rounding's
        expect(says, `RAIL ${JSON.stringify(s)} at ${p}`).toBe(level);
        seen.add(level);
      }
    }
    expect([...seen].sort(), 'RAIL premise: all three levels').toEqual(['act', 'safe', 'watch']);
    expect(engineScene(facts({}, { hasCbLoan: false }), 390, null).rail, 'RAIL no loan: none').toBe(null);
    expect(engineScene(facts({}, { cbLoanBalance: 0 }), 390, null).rail, 'RAIL nothing owed: none').toBe(null);
    expect(engineScene(facts({}, { cbCollateralBtc: 0 }), 390, null).rail, 'RAIL no coins behind it: none').toBe(null);
  });

  it('⭐ ROUGH — the motor turns as fast as the last half hour was rough: its high over its low, the live price counted, nothing older', () => {
    const T = NOW + 60_000;
    const flat = Array.from({ length: 40 }, (_, i) => ({ t: T - (39 - i) * 60_000, p: 100_000 }));
    const with1 = (i: number, p: number) => flat.map((q, k) => (k === i ? { ...q, p } : q));
    expect(roughOf({ closes: flat, live: null }), 'ROUGH a flat half hour').toBe(0);
    expect(roughOf({ closes: with1(30, 101_000), live: null }), 'ROUGH 1% up and back').toBeCloseTo(1, 12);
    expect(roughOf({ closes: with1(30, 99_000), live: null }), 'ROUGH of its low').toBeCloseTo(100 / 99, 12);
    // Mutation: the whole hour, or the live price left out → red
    expect(roughOf({ closes: with1(3, 120_000), live: null }), 'ROUGH nothing older than the half hour').toBe(0);
    expect(roughOf({ closes: flat, live: { t: T + 5_000, p: 100_700 } }), 'ROUGH the live price counts').toBeCloseTo(0.7, 12);
    expect([roughOf({ closes: [], live: null }), roughOf({ closes: [], live: { t: T, p: 100_000 } })], 'ROUGH too few prices to say').toEqual([null, null]);
    expect(engineScene(facts(), 390, null).roughPct, 'ROUGH the scene\'s, on the tape\'s own prices').toBe(roughOf(tapeOf(facts())));
    // the speed: from a calm turn to a rough one, by the range alone. Mutation: a speed that forgets the range → red
    expect([null, 0, MOTOR.fullAtPct, 9].map(motorSpeed), 'ROUGH the speed\'s ends').toEqual([MOTOR.calm, MOTOR.calm, MOTOR.rough, MOTOR.rough]);
    expect(motorSpeed(MOTOR.fullAtPct / 2), 'ROUGH half as rough, half-way').toBeCloseTo((MOTOR.calm + MOTOR.rough) / 2, 12);
    expect(MOTOR.rough / MOTOR.calm, 'ROUGH premise: the two are told apart by eye').toBeGreaterThan(5);
  });

  it('⭐ BAY — each tube as wide as its coins, the two filling the bay the layout keeps; no floor of anyone\'s coins', () => {
    const L = engineLayout(390);
    for (const [cb, sk] of [[1, 0.5], [0.1, 0.05], [2.28, 0.6], [5, 1]] as const) {
      const b = bayOf(L, cb, sk);
      expect(rel(b.cW + b.sW, L.area / 1.06), `BAY ${cb}+${sk} the two fill the bay`).toBeLessThan(1e-12);
      expect(rel(b.cW / b.sW, cb / sk), `BAY ${cb}+${sk} in proportion`).toBeLessThan(1e-12);
      expect(b.right, `BAY ${cb}+${sk} clear of the tags`).toBeLessThan(L.tagX);
    }
    expect(bayOf(L, 0, 0.5).cW, 'BAY no Coinbase coins: a sliver').toBeGreaterThan(0);
    expect(bayOf(L, 1, 0.01).showS, 'BAY a speck of Strike: not drawn').toBe(false);
  });

  it('⭐ WIDTH — the phone layout from 300 to 700 px: everything inside the canvas', () => {
    for (const w of [200, 300, 320, 372, 390, 430, 700, 1200]) {
      const sc = engineScene(facts(), w, null);
      expect(sc.W, `WIDTH ${w}`).toBe(Math.min(ENGINE_MAX_W, Math.max(ENGINE_MIN_W, w)));
      expect(sc.tape.w, `WIDTH ${w} the tape has room`).toBeGreaterThan(100);
      expect(sc.bay.right, `WIDTH ${w} the bay clears the tags`).toBeLessThan(sc.tagX);
      expect(sc.tagX + sc.tagW, `WIDTH ${w} the tags inside`).toBeLessThanOrEqual(sc.W);
      expect(sc.motorAt.x + sc.motorAt.tr, `WIDTH ${w} the motor inside`).toBeLessThanOrEqual(sc.W);
      for (const r of sc.regions) expect(r.x + r.w, `WIDTH ${w} ${r.id} inside`).toBeLessThanOrEqual(sc.W + 1);
    }
  });

  it('⭐ CYCLE — the flywheel: a peak at the top, a floor at the bottom, from the Cycle Clock\'s own leg', () => {
    expect(cycleAngleOf({ rising: false, fraction: 0 }), 'CYCLE a peak').toBe(0);
    expect(cycleAngleOf({ rising: true, fraction: 0 }), 'CYCLE a floor').toBe(Math.PI);
    const justAfterLow = Date.UTC(2026, 9, 5, 1);   // an hour after the 5 Oct 2026 low
    const sc = engineScene(facts({ cycle: at(justAfterLow) }), 390, null);
    expect(sc.cycle!.rising, 'CYCLE rising after the low').toBe(true);
    expect(sc.cycle!.angle, 'CYCLE at the bottom').toBeCloseTo(Math.PI, 3);
    const leg = cycleLegAt(NOW)!;
    expect(engineScene(facts(), 390, null).cycle!.angle, 'CYCLE today').toBe(Math.PI + leg.fraction * Math.PI);
    expect(engineScene(facts({ cycle: null }), 390, null).cycle, 'CYCLE none outside the projection').toBe(null);
  });

  it('⭐ TAPE — each minute\'s close at its minute\'s end, oldest first, the half hour and three minutes before the newest; the live price while the feed has one', () => {
    const t = tapeOf(facts());
    expect(t.closes.length, 'TAPE the half hour and a little more').toBe(34);
    expect(t.closes[t.closes.length - 1], 'TAPE the newest close, at its minute\'s end').toEqual({ t: NOW + 60_000, p: 100_200 });
    expect(t.closes[0].t, 'TAPE the oldest kept').toBe(NOW + 60_000 - TAPE_MS - 3 * 60_000);
    expect(t.closes.every((q, i) => i === 0 || q.t > t.closes[i - 1].t), 'TAPE oldest first').toBe(true);
    expect(t.live, 'TAPE manual: no live price').toBe(null);
    expect(tapeOf(facts({ feed: 'live', livePrice: 100_500, liveAt: NOW + 10_000 })).live, 'TAPE a live price inside the newest minute joins')
      .toEqual({ t: NOW + 10_000, p: 100_500 });
    expect(tapeOf(facts({ feed: 'stale', livePrice: 100_500, liveAt: NOW + 10_000 })).live, 'TAPE stale: still shown').toEqual({ t: NOW + 10_000, p: 100_500 });
    expect(tapeOf(facts({ feed: 'live', livePrice: 100_500, liveAt: NOW - 120_000 })).live, 'TAPE an older one doesn\'t').toBe(null);
    expect(tapeOf(facts({ feed: 'off', livePrice: 100_500, liveAt: NOW + 10_000 })).live, 'TAPE off: none').toBe(null);
    expect(tapeOf(facts({ candles: [], feed: 'live', livePrice: 100_500, liveAt: NOW })), 'TAPE no closes yet: the live price alone')
      .toEqual({ closes: [], live: { t: NOW, p: 100_500 } });
    expect(engineScene(facts(), 390, null).tapePrices, 'TAPE the scene\'s').toEqual(t);
  });

  it('⭐ CHARGE — one particle for each slice of debt worth today\'s price × 3 ÷ 260 (the prototype\'s U at today), whatever price is tried', () => {
    expect(engineScene(facts(), 390, null).chargeUsd, 'CHARGE').toBe(100_000 * 3 / 260);
    expect(engineScene(facts({}, { btcPrice: 0 }), 390, null).chargeUsd, 'CHARGE no price: none').toBe(0);
  });

  it('⭐ TAGS — one rule for the scene at rest and the canvas in motion', () => {
    const sc = engineScene(facts(), 390, null);
    expect(sc.tags, 'TAGS the scene\'s').toEqual(tagHeights(sc.yP, sc.cb.yF, sc.top, sc.bot));
    expect(tagHeights(200, null, 118, 378).ry, 'TAGS no line, no tag').toBe(null);
    expect(tagHeights(370, 376, 118, 378).py, 'TAGS kept above the bed plate, where the pipes run').toBe(378 - 52);
  });

  it('⭐ REGIONS — the prototype\'s order, the last drawn winning; each part where it is drawn; a fingertip finds a small one; nothing outside', () => {
    const sc = engineScene(facts(), 390, null);
    expect(sc.regions.map((r) => r.id), 'REGIONS the prototype\'s order').toEqual(
      ['month', 'tape', 'strike', 'dots', 'redline', 'piston', 'wheel', 'worm', 'motor', 'gauge', 'price', 'redtag']);
    const centre = (id: RegionId): [number, number] => { const r = sc.regions.find((q) => q.id === id)!; return [r.x + r.w / 2, r.y + r.h / 2]; };
    const b = sc.bay;
    expect(regionAt(sc, b.cX + b.cW / 2, sc.yP - 6)?.part, 'REGIONS the piston').toBe('price');
    expect(regionAt(sc, b.cX + b.cW / 2, sc.yP - 6)?.drag, 'REGIONS a drag').toBe(true);
    expect(regionAt(sc, b.cX + b.cW / 2, sc.cb.yF!)?.part, 'REGIONS the line').toBe('sale');
    expect(regionAt(sc, b.cX + b.cW / 2, (sc.bot + sc.cb.yF!) / 2 + 20)?.part, 'REGIONS Coinbase').toBe('coinbase');
    expect(regionAt(sc, b.sX + b.sW / 2, sc.bot - 4)?.part, 'REGIONS Strike').toBe('strike');
    const parts: [RegionId, string][] = [['gauge', 'gauge'], ['wheel', 'cycle'], ['motor', 'tape'], ['worm', 'tape'], ['price', 'price'], ['redtag', 'sale'], ['month', 'month'], ['tape', 'tape']];
    for (const [id, part] of parts) expect(regionAt(sc, ...centre(id))?.part, `REGIONS ${id}`).toBe(part);
    expect(regionAt(sc, -5, -5), 'REGIONS nothing outside').toBe(null);
    // a fingertip: beside the red line, outside every region, but within 44 px of the line's thin one
    const off: [number, number] = [b.cX - 8, sc.cb.yF! + 12];
    expect([regionAt(sc, ...off), regionAt(sc, ...off, true)?.id], 'REGIONS a fingertip finds the line').toEqual([null, 'redline']);
    const tried = engineScene(facts(), 390, 80_000);
    const back = tried.regions.find((r) => r.id === 'untest')!;
    expect([back.part, regionAt(tried, back.x + 4, back.y + 4)?.id], 'REGIONS a tried price: the way back, over its tag').toEqual([null, 'untest']);
    expect(sc.regions.some((r) => r.id === 'untest'), 'REGIONS no way back at today\'s price').toBe(false);
    expect([...RING_IDS].sort(), 'REGIONS the ringed ones').toEqual(['dots', 'gauge', 'motor', 'price', 'redtag', 'strike', 'wheel']);
  });

  it('⭐ PLACE — a card on a computer goes where the prototypes put theirs: beside its part, or above its button; always on the screen (2026-11-25)', () => {
    const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
    // a part on the picture: 12 px to its right, level with it. Mutation: under it, or over it → red
    expect(cardPlace(at(400, 200, 80, 80), 'canvas', 330, 280, 1280, 800), 'PLACE beside the part').toEqual({ x: 492, y: 100 });
    // the screen ends: to its left. Mutation: no flip → red (it would run off the screen, clamped over the part)
    expect(cardPlace(at(1100, 300, 60, 30), 'canvas', 330, 200, 1280, 800), 'PLACE left where the screen ends').toEqual({ x: 758, y: 215 });
    // neither side fits: centred over it, inside the screen
    expect(cardPlace(at(200, 300, 300, 40), 'canvas', 330, 200, 640, 800), 'PLACE centred where neither fits').toEqual({ x: 185, y: 220 });
    // a button: above it, beside it; with no room above, under it, from its left edge
    expect(cardPlace(at(500, 700, 90, 36), 'button', 330, 200, 1280, 800), 'PLACE above a button').toEqual({ x: 602, y: 490 });
    expect(cardPlace(at(500, 150, 90, 36), 'button', 330, 200, 1280, 800), 'PLACE under it, with no room above').toEqual({ x: 500, y: 196 });
    // always 8 px inside the screen. Mutation: no clamp → red
    expect(cardPlace(at(400, 760, 80, 30), 'canvas', 330, 300, 1280, 800), 'PLACE on the screen, low down').toEqual({ x: 492, y: 492 });
    expect(cardPlace(at(10, 10, 20, 20), 'canvas', 330, 300, 1280, 800), 'PLACE on the screen, up top').toEqual({ x: 42, y: 8 });
  });
});
