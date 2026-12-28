import { describe, it, expect } from 'vitest';
import { deriveSafetyView, type SafetyViewInputs } from '../../../simulation/safetyView';
import { cbSeizurePrice } from '../../../simulation/cbMetrics';
import { ltvOf } from '../../../simulation/ltv';
import { cycleLegAt } from '../../../simulation/cycleModel';
import { PLAN_POLICY_DEFAULTS } from '../../../lib/planPolicy';
import { shownUsd } from '../../../utils/format';
import { cliffPath } from '../../Almanac/decisionChartView';
import { DISPLAY_DUST_BTC, strikeCallSummary, strikeOwedAfterSale } from '../../Almanac/supportPolicyView';
import { cbOverLimitAtMonthEnd, type PlanMonthFacts } from '../../Almanac/planRun';
import type { CyclingRow } from '../../../simulation/cyclingSim';
import { cycleAngleOf } from '../engineScene';
import { MACRO_PATHS, macroRunOf, type MacroPath } from '../macroRun';
import {
  GYRO_BOX, GYRO_RINGS, LEVEL_TURN, OUTSIDE_CALM_PCT, OUTSIDE_ROUGH_PCT, chartY, gyroTurn, loanY, macroLayout, macroRegionAt, macroScene,
  monthAtAngle, monthAtX, monthX, rowCard, rowSafetyInputs, verdictOf, type LampLevel, type MacroFacts, type MonthCard, macroMonth, macroPlanFig,
  macroPlayEnd, strikeSale,
} from '../macroScene';

/**
 * The Engine · Macro (BL61 step 2) — the scene: every figure pinned to the run's row or the Dashboard's own function.
 * ⚠ SYNTHETIC round figures — this repo is public; never a real position.
 */

const TODAY = '2026-12-01';
const plan = (over: Partial<PlanMonthFacts> = {}): PlanMonthFacts => ({
  todayISO: TODAY, price: 100_000, plan: { ...PLAN_POLICY_DEFAULTS },
  income: 6_000, expenses: 4_000, blocApr: 13, cbAprPct: 6, creditLine: 40_000,
  strikeBalance: 20_000, strikeCollateralBtc: 1, cbCollateralBtc: 1, coldBtc: 0.5, cbDebt: 50_000,
  strikeLiquidationLtvPct: 85, hold: { inHold: false, throughISO: null }, breakerSeed: null, strikeMinFromIncome: false,
  goalNetBtc: null,
  ...over,
});
/** The Dashboard's inputs for the same position. */
const safetyOf = (f: PlanMonthFacts): SafetyViewInputs => ({
  advisorActualBlocBalance: f.strikeBalance, creditLine: f.creditLine, currentBtcHeld: f.strikeCollateralBtc, btcPrice: f.price,
  strikeLiquidationLtvPct: f.strikeLiquidationLtvPct, hasCbLoan: f.cbCollateralBtc > 0 || f.cbDebt > 0, cbLoanBalance: f.cbDebt,
  cbAprPct: f.cbAprPct, cbLoanBalanceAsOf: null, cbCollateralBtc: f.cbCollateralBtc, cbLtvTriggerPct: 75, cbLiquidationPrice: 0,
  cbLimitAtSupport: 0.45,
});
const TODAY_CARD: MonthCard = {
  hasCbLoan: true, cbDebt: 50_000, cbLiq: 58_139.53, cbCoins: 1, cbLtv: 0.5, cbLevel: 'safe', cbLiqFrac: 0.86, drop: 0.4186,
  sells: false, tried: false, price: 100_000, sellBtc: null, skCoins: 1, skDebt: 20_000, skLtv: 0.2, skLevel: 'safe', cbAtSupport: null,
};
/** Today's card for a position, as Micro has it: the Dashboard's view of today's own coins and debts, at today's support. */
const todayOf = (f: PlanMonthFacts, support: number): MonthCard => rowCard(safetyOf(f), {
  price: f.price, cbDebt: f.cbDebt, cbCollateralBtc: f.cbCollateralBtc, strikeBalance: f.strikeBalance, strikeCollateralBtc: f.strikeCollateralBtc,
} as CyclingRow, support);
const factsOf = (f: PlanMonthFacts, path: MacroPath = 'floor', years = 5, over: Partial<MacroFacts> = {}): MacroFacts => {
  const macro = macroRunOf(f, path, years);
  return { safety: safetyOf(f), today: todayOf(f, macro.run.supportPath[0]), halt: null, macro, feed: 'live', dayChangePct: 1.2, ...over };
};

const GRID: Partial<PlanMonthFacts>[] = [
  {}, { price: 70_000 }, { price: 250_000 }, { cbDebt: 0, cbCollateralBtc: 0 }, { strikeBalance: 0, strikeCollateralBtc: 0, creditLine: 0 },
  { cbDebt: 90_000, cbCollateralBtc: 2 }, { goalNetBtc: 2 }, { income: 0, creditLine: 1_000 }, { cbDebt: 95_000 },
  // a cash reserve, and income under the bills: the reserve pays what the line and income don't
  { income: 1_000, creditLine: 1_000, plan: { ...PLAN_POLICY_DEFAULTS, cashReserveMonths: 6 } },
];

describe('⭐ LAYOUT — the prototype\'s phone machine, in its Macro view', () => {
  it('⭐ LAYOUT — at 390 px: the flywheel, the chart, the loan panel, the pipes and the two tanks, where the prototype puts them', () => {
    const L = macroLayout(390);
    expect({ x: L.fly.x, y: L.fly.y, r: L.fly.r }, 'LAYOUT the flywheel').toEqual({ x: 66, y: 80, r: 40 });
    expect(L.nav, 'LAYOUT the chart').toEqual({ x: 8, y: 186, w: 374, h: 160, plotH: 132 });
    expect(L.loan, 'LAYOUT the loan panel').toEqual({ x: 8, y: 376, w: 374, h: 86 });
    expect([L.bot, L.pipeY], 'LAYOUT the pipes').toEqual([460, 488]);
    expect(L.tanks, 'LAYOUT two tanks, side by side').toEqual([{ x: 8, y: 516, w: 182, h: 106 }, { x: 200, y: 516, w: 182, h: 106 }]);
    expect(L.valves, 'LAYOUT a valve over each').toEqual([{ x: 99, y: 501 }, { x: 291, y: 501 }]);
    expect([L.W, L.H], 'LAYOUT the canvas').toEqual([390, 636]);
  });
  it('⭐ LAYOUT — never narrower than 300 px, never wider than 700', () => {
    expect([macroLayout(120).W, macroLayout(1400).W]).toEqual([300, 700]);
    expect(macroLayout(1400).nav.w).toBe(684);
  });
  it('⭐ GEOMETRY — a month\'s place and the month at a place are each other\'s inverse; a higher price sits higher', () => {
    const L = macroLayout(390);
    for (const M of [12, 60, 240]) for (let m = 0; m <= M; m += 7) expect(monthAtX(L, monthX(L, m, M), M), `GEOMETRY ${m}/${M}`).toBe(m);
    expect([monthAtX(L, -50, 60), monthAtX(L, 5000, 60)], 'GEOMETRY held inside the run').toEqual([0, 60]);
    expect(chartY(L, 200_000, Math.log(50_000), Math.log(400_000))).toBeLessThan(chartY(L, 100_000, Math.log(50_000), Math.log(400_000)));
    expect(loanY(L, 0.5, 0.6)).toBeLessThan(loanY(L, 0.1, 0.6));
    expect(loanY(L, 9, 0.6), 'GEOMETRY a level past the scale rests at its top').toBe(loanY(L, 0.6, 0.6));
  });
});

describe('⭐ FIGURES — every figure is the run\'s row, or the Dashboard\'s view of it', () => {
  it('⭐ SERIES — the chart draws the run\'s path and support line, the Decision chart\'s own liquidation line, and the plan\'s zones', () => {
    // mutation: a second formula for the liquidation line; the support line re-built; the zones off by a month → red
    let seen = 0;
    for (const g of GRID) for (const path of MACRO_PATHS) {
      const F = factsOf(plan(g), path);
      const s = macroScene(F, 390, 7);
      const run = F.macro.run;
      expect(s.chart.price, 'SERIES the path').toEqual(run.pricePath);
      expect(s.chart.support, 'SERIES the support line').toEqual(run.supportPath);
      // "Coinbase sells below": month-ends, the Decision chart's own line; today, the Dashboard's liquidation price
      expect(s.chart.cliff.slice(1), 'SERIES the price Coinbase would sell at').toEqual(cliffPath(run.sim.rows).slice(1));
      const dash = deriveSafetyView(safetyOf(run.facts));
      expect(s.chart.cliff[0], 'SERIES …today\'s is the Dashboard\'s').toBe(run.facts.cbDebt > 0 && run.facts.cbCollateralBtc > 0 ? dash.cbLiqPrice : null);
      expect(s.chart.zones, 'SERIES each month\'s zone').toEqual(run.sim.rows.map((r) => r.policyZone));
      expect(s.months, 'SERIES the run\'s length').toBe(60);
      for (const v of [...s.chart.price, ...s.chart.support, ...s.chart.cliff.filter((x): x is number => x !== null)]) {
        expect(Math.log(v), 'SERIES inside the scale').toBeGreaterThan(s.chart.lo);
        expect(Math.log(v), 'SERIES inside the scale').toBeLessThan(s.chart.hi);
        seen++;
      }
      expect(s.chart.hi - s.chart.lo, 'SERIES never a flat scale').toBeGreaterThanOrEqual(0.5 - 1e-12);
    }
    expect(seen, 'SERIES non-vacuous').toBeGreaterThan(3_000);
  });

  it('⭐ ROW VIEW — a travelled month\'s status is the Dashboard\'s view of that row: its formulas, on the row\'s coins and debts', () => {
    // mutation: the month's level from thresholds of Macro's own; the liquidation price from a second formula; accrual applied → red
    let owed = 0;
    for (const g of GRID) for (const path of MACRO_PATHS) {
      const F = factsOf(plan(g), path);
      const run = F.macro.run;
      for (const t of [1, 2, 13, 37, 60]) {
        const row = run.sim.rows[t];
        const s = macroScene(F, 390, t);
        const view = deriveSafetyView(rowSafetyInputs(F.safety, row, run.supportPath[t]));
        expect(s.card, 'ROW VIEW the scene\'s card is rowCard').toEqual(rowCard(F.safety, row, run.supportPath[t]));
        expect(s.card.price, 'ROW VIEW the row\'s price').toBe(row.price);
        expect(s.card.cbLevel, 'ROW VIEW Coinbase\'s level, the Dashboard\'s').toBe(view.cbLevel);
        expect(s.card.skLevel, 'ROW VIEW Strike\'s level, the Dashboard\'s').toBe(view.strikeLevel);
        expect(s.card.cbAtSupport, 'ROW VIEW at that month\'s support, against the plan\'s limit').toEqual(view.cbAtSupport);
        expect(view.accruedBalance, 'ROW VIEW no accrual on a row').toBe(s.card.hasCbLoan ? row.cbDebt : 0);
        expect(s.card.skLtv, 'ROW VIEW Strike\'s loan level').toBe(ltvOf(row.strikeBalance, row.strikeCollateralBtc, row.price));
        const liq = cbSeizurePrice(row);
        if (liq !== null && !row.postLiquidation) {
          owed++;
          expect(s.card.cbLiq, 'ROW VIEW the liquidation price is the Decision chart\'s line').toBe(liq);
          expect(s.card.cbLtv, 'ROW VIEW Coinbase\'s loan level').toBe(ltvOf(row.cbDebt, row.cbCollateralBtc, row.price));
          expect(s.card.drop, 'ROW VIEW the buffer, the Dashboard\'s drop').toBe((row.price - liq) / row.price);
        }
        if (!shownUsd(row.cbDebt)) expect(s.card.drop, 'ROW VIEW nothing owed, no buffer').toBeNull();
      }
    }
    expect(owed, 'ROW VIEW non-vacuous: months with a Coinbase loan').toBeGreaterThan(40);
  });

  it('⭐ ROW VIEW — a row is the engine\'s month-end: the Dashboard\'s as-of date and an entered liquidation price are today\'s, and never reach it', () => {
    // mutation: the as-of date left on a row's inputs (interest accrued a second time, from today's clock) or the entered
    // liquidation price kept (every month read against today's entered price) → red
    const F = factsOf(plan());
    const dated: SafetyViewInputs = { ...F.safety, cbLoanBalanceAsOf: '2026-01-01', cbLiquidationPrice: 70_000, cbLiquidationPriceAsOf: '2026-11-01' };
    const today = deriveSafetyView(dated);
    expect(today.accruedBalance, 'ROW VIEW premise: today the Dashboard accrues from the as-of date').toBeGreaterThan(dated.cbLoanBalance);
    expect(today.cbLiqPrice, 'ROW VIEW premise: today it reads the entered liquidation price (carried on from its date), not the worked-out one')
      .toBeGreaterThanOrEqual(70_000);
    expect(deriveSafetyView(F.safety).cbLiqPrice, 'ROW VIEW premise: …which is $58,140 here').toBeCloseTo(58_139.53, 1);
    let rows = 0;
    for (const t of [1, 13, 37, 60]) {
      const row = F.macro.run.sim.rows[t];
      const S = F.macro.run.supportPath[t];
      const inputs = rowSafetyInputs(dated, row, S);
      expect([inputs.cbLoanBalanceAsOf, inputs.cbLiquidationPrice, inputs.cbLiquidationPriceAsOf], 'ROW VIEW neither reaches a row').toEqual([null, 0, null]);
      const view = deriveSafetyView(inputs);
      expect(view.accruedBalance, 'ROW VIEW the row\'s debt, not accrued again').toBe(row.cbDebt);
      expect(view.cbLiqPrice, 'ROW VIEW the row\'s own liquidation price').toBe(cbSeizurePrice(row));
      expect(rowCard(dated, row, S), 'ROW VIEW the same card, with or without them').toEqual(rowCard(F.safety, row, S));
      expect(macroScene({ ...F, safety: dated }, 390, t).card, 'ROW VIEW …and the scene\'s').toEqual(rowCard(F.safety, row, S));
      rows++;
    }
    expect(rows).toBe(4);
  });

  it('⭐ TODAY — month 0 reads today\'s own figures (Micro\'s), never the run\'s opening', () => {
    const F = factsOf(plan());
    const s = macroScene(F, 390, 0);
    expect(s.now).toBe(true);
    expect(s.card, 'TODAY Micro\'s card, the very object').toBe(F.today);
    expect(s.price, 'TODAY the price Micro draws').toBe(F.today.price);
    expect(s.soldMonth, 'TODAY nothing sold today').toBeNull();
    expect([s.bills.state, s.bills.lineUsd, s.cold.deltaBtc], 'TODAY nothing flows yet').toEqual(['closed', 0, 0]);
  });

  it('⭐ TODAY — with a move to make this month, month 0 is still the position as it stands: the run\'s opening (after the move) is never shown', () => {
    // mutation: month 0's liquidation price, loans at support or cold storage read from the run's opening row → with a move
    // made, the picture says one thing about today and the headline another → red
    const f = plan({ strikeBalance: 0, strikeCollateralBtc: 2 });   // 2 ₿ on Strike, nothing drawn: the move sends coins to Coinbase
    const F = factsOf(f);
    const run = F.macro.run;
    const open = run.sim.rows[0];
    expect(run.seedFromMove, 'TODAY premise: this month\'s move is made').toBe(true);
    expect(open.cbCollateralBtc, 'TODAY premise: the run opens after the move, with more coins at Coinbase').toBeGreaterThan(f.cbCollateralBtc + 0.01);
    const s = macroScene(F, 390, 0);
    const dash = deriveSafetyView({ ...safetyOf(f), supportToday: run.supportPath[0] });
    expect(s.chart.cliff[0], 'TODAY the liquidation price, as it stands').toBe(dash.cbLiqPrice);
    expect(s.chart.cliff[0], 'TODAY …not the opening\'s').not.toBe(cbSeizurePrice(open));
    expect(s.loans.cbNow, 'TODAY Coinbase at support, as it stands: the status\'s own reading').toBe(dash.cbAtSupport!.ltv);
    expect(s.loans.cbNow, 'TODAY …not the opening\'s').not.toBe(ltvOf(open.cbDebt, open.cbCollateralBtc, run.supportPath[0]));
    expect(s.loans.skNow, 'TODAY nothing owed on Strike').toBeNull();
    expect(s.loans.cbOver, 'TODAY over the limit as it stands, the Dashboard\'s word').toBe(dash.cbAtSupport!.over);
    expect(s.loans.cbOver).toBe(true);
    expect(s.card.cbAtSupport, 'TODAY the status reads the same').toEqual(dash.cbAtSupport);
    expect(s.cold.btc, 'TODAY cold storage, as it stands').toBe(f.coldBtc);
    // a month on, the plan's month-end — after the move
    const s1 = macroScene(F, 390, 1);
    expect(s1.loans.cbNow, 'TODAY month 1 is the plan\'s').toBe(ltvOf(run.sim.rows[1].cbDebt, run.sim.rows[1].cbCollateralBtc, run.supportPath[1]));
    expect(s1.loans.cbOver, 'TODAY …within the limit after the move').toBe(false);
    expect(s1.chart.cliff[0], 'TODAY the series keeps today at its head, whatever month is shown').toBe(dash.cbLiqPrice);
    // coins to spare at Coinbase: this month's move sends some to cold storage — today's tank holds what is there today,
    // and the move shows as month 1's
    const spare = plan({ cbCollateralBtc: 4 });
    const FS = factsOf(spare);
    const rowsS = FS.macro.run.sim.rows;
    expect(rowsS[0].coldBtc, 'TODAY premise: the run opens with the move already in cold storage').toBeGreaterThan(spare.coldBtc + 0.01);
    expect(macroScene(FS, 390, 0).cold.btc, 'TODAY cold storage, as it stands').toBe(spare.coldBtc);
    const cold1 = macroScene(FS, 390, 1).cold;
    expect(cold1.deltaBtc, 'TODAY the move is month 1\'s: from today\'s own cold storage').toBe(rowsS[1].coldBtc - spare.coldBtc);
    expect(cold1.state, 'TODAY …filling').toBe('open');
    // Strike today, by the same rule as a month-end: over its stop past the dust floor
    const heavy = plan({ strikeBalance: 60_000, strikeCollateralBtc: 1 });
    const sH = macroScene(factsOf(heavy), 390, 0);
    expect(sH.loans.skNow, 'TODAY Strike at support').toBe(ltvOf(60_000, 1, factsOf(heavy).macro.run.supportPath[0]));
    expect(sH.loans.skOver, 'TODAY Strike over its stop at support').toBe(true);
    expect(macroScene(F, 390, 0).loans.skOver, 'TODAY nothing owed, never over').toBe(false);
  });

  it('⭐ LOANS — each loan at that month\'s support, by the app\'s one LTV rule, against the plan\'s own stops', () => {
    // mutation: read at the month's price, not support; a stop of Macro's own; "over" by the ratio, not the plan's 50¢ rule → red
    let read = 0;
    for (const g of GRID) for (const path of MACRO_PATHS) {
      const F = factsOf(plan(g), path);
      const run = F.macro.run;
      const s = macroScene(F, 390, 9);
      expect([s.loans.cbStop, s.loans.skStop], 'LOANS the plan\'s stops').toEqual([run.policySettings.cbStopEffPct / 100, run.policySettings.skStopEffPct / 100]);
      run.sim.rows.forEach((r, m) => {
        if (m === 0) return;   // today's own position: below
        const S = run.supportPath[m];
        expect(s.loans.cb[m], `LOANS Coinbase ${m}`).toBe(r.postLiquidation || !shownUsd(r.cbDebt) ? null : ltvOf(r.cbDebt, r.cbCollateralBtc, S));
        expect(s.loans.sk[m], `LOANS Strike ${m}`).toBe(shownUsd(r.strikeBalance) ? ltvOf(r.strikeBalance, r.strikeCollateralBtc, S) : null);
        if (s.loans.cb[m] !== null) read++;
      });
      // month 0 is today as it stands: the Dashboard's own at-support reading, and Strike's by the same rule
      const f = run.facts;
      const dash = deriveSafetyView({ ...safetyOf(f), supportToday: run.supportPath[0] });
      expect(s.loans.cb[0], 'LOANS today, Coinbase: the Dashboard\'s reading').toBe(shownUsd(f.cbDebt) ? dash.cbAtSupport!.ltv : null);
      expect(s.loans.sk[0], 'LOANS today, Strike').toBe(shownUsd(f.strikeBalance) ? ltvOf(f.strikeBalance, f.strikeCollateralBtc, run.supportPath[0]) : null);
      const row = run.sim.rows[9];
      expect([s.loans.cbNow, s.loans.skNow], 'LOANS this month\'s readings').toEqual([s.loans.cb[9], s.loans.sk[9]]);
      expect(s.loans.cbOver, 'LOANS over Coinbase\'s limit, by the plan\'s own rule').toBe(!row.postLiquidation && cbOverLimitAtMonthEnd(row));
      expect(s.loans.top, 'LOANS the scale').toBeGreaterThanOrEqual(0.5);
      expect(s.loans.top).toBeLessThanOrEqual(1);
    }
    expect(read, 'LOANS non-vacuous').toBeGreaterThan(500);
  });

  it('⭐ TANKS — the bills the line has paid so far and this month, and the coins in cold storage, are the rows\' own', () => {
    // mutation: the tank counts income as the line's; cold read from a flow; the level over another total → red
    let draws = 0;
    const seen = { income: 0, cash: 0, unpaid: 0, goal: 0, split: 0 };
    for (const g of GRID) for (const path of MACRO_PATHS) {
      const F = factsOf(plan(g), path);
      const rows = F.macro.run.sim.rows;
      const total = rows.slice(1).reduce((a, r) => a + r.strikeDrawn, 0);
      const peak = Math.max(F.macro.run.facts.coldBtc, ...rows.slice(1).map((r) => r.coldBtc));
      for (const t of [1, 6, 30, 60]) {
        const s = macroScene(F, 390, t);
        const cum = rows.slice(1, t + 1).reduce((a, r) => a + r.strikeDrawn, 0);
        expect(s.bills.monthUsd, 'TANKS the month\'s bills are the engine\'s').toBe(F.macro.run.engineInputs.expenses);
        expect(s.bills.lineUsd, 'TANKS what the line paid this month').toBe(rows[t].strikeDrawn);
        expect(s.bills.unpaidUsd, 'TANKS what nothing paid').toBe(rows[t].unfundedUsd);
        // who paid the rest, in the engine's order: the line, then income, then the cash reserve
        expect(s.bills.cashUsd, 'TANKS what the cash reserve paid').toBe(rows[t].cashToBillsUsd);
        expect(s.bills.incomeUsd, 'TANKS what is left is income\'s').toBeCloseTo(s.bills.monthUsd - rows[t].strikeDrawn - rows[t].cashToBillsUsd - rows[t].unfundedUsd, 6);
        expect(s.bills.incomeUsd, 'TANKS income never pays more than it is').toBeLessThanOrEqual(F.macro.run.facts.income + 1e-6);
        expect(s.bills.lineUsd + s.bills.incomeUsd + s.bills.cashUsd + s.bills.unpaidUsd, 'TANKS the four parts are the bill').toBeCloseTo(s.bills.monthUsd, 6);
        expect(s.bills.atGoal, 'TANKS at the goal, the row\'s own flag').toBe(rows[t].atGoal === true);
        if (shownUsd(s.bills.incomeUsd)) seen.income++;
        if (shownUsd(s.bills.cashUsd)) seen.cash++;
        if (shownUsd(s.bills.unpaidUsd)) seen.unpaid++;
        if (s.bills.atGoal) seen.goal++;
        if ([s.bills.lineUsd, s.bills.incomeUsd, s.bills.cashUsd, s.bills.unpaidUsd].filter((v) => shownUsd(v)).length >= 2) seen.split++;
        expect(s.bills.cumLineUsd, 'TANKS so far').toBeCloseTo(cum, 6);
        expect(s.bills.level, 'TANKS its level').toBeCloseTo(total > 0 ? cum / total : 0, 9);
        expect(s.bills.state, 'TANKS the valve').toBe(!shownUsd(rows[t].strikeDrawn) ? 'closed' : rows[t].strikeDrawn + 0.5 >= s.bills.monthUsd ? 'open' : 'part');
        expect(s.cold.btc, 'TANKS cold storage').toBe(rows[t].coldBtc);
        // month 1's move is from today's own cold storage (the run's opening may already hold this month's move)
        expect(s.cold.deltaBtc, 'TANKS this month\'s move').toBe(rows[t].coldBtc - (t === 1 ? F.macro.run.facts.coldBtc : rows[t - 1].coldBtc));
        expect(s.cold.level, 'TANKS its level').toBeCloseTo(peak > 0 ? rows[t].coldBtc / peak : 0, 9);
        if (shownUsd(rows[t].strikeDrawn)) draws++;
      }
    }
    expect(draws, 'TANKS non-vacuous: months the line pays').toBeGreaterThan(10);
    for (const k of ['income', 'cash', 'unpaid', 'goal', 'split'] as const) expect(seen[k], `TANKS non-vacuous: ${k}`).toBeGreaterThan(0);
    // cold storage drawn on: on Macro's three paths the plan never takes coins back out (asserted), so the scene is handed a
    // run whose cold storage rises to month 30 and falls after — its level is against the run's PEAK, and a fall reads "part"
    const F0 = factsOf(plan({ coldBtc: 0 }));
    const rows0 = F0.macro.run.sim.rows;
    for (const g of GRID) for (const path of MACRO_PATHS) {
      const rs = factsOf(plan(g), path).macro.run.sim.rows;
      expect(rs.every((r, i) => i <= 1 || r.coldBtc >= rs[i - 1].coldBtc - 1e-9), 'TANKS premise: on these paths cold storage never falls from one month-end to the next').toBe(true);
    }
    const hump = rows0.map((r, m) => ({ ...r, coldBtc: m <= 30 ? m * 0.01 : 0.3 - (m - 30) * 0.005 }));
    const H: MacroFacts = { ...F0, macro: { ...F0.macro, run: { ...F0.macro.run, sim: { ...F0.macro.run.sim, rows: hump } } } };
    const at = (t: number) => macroScene(H, 390, t).cold;
    expect([at(15).state, at(30).state, at(31).state, at(60).state], 'TANKS filling, then drawn on').toEqual(['open', 'open', 'part', 'part']);
    expect(at(15).level, 'TANKS half-way up to the peak').toBeCloseTo(0.15 / 0.3, 9);
    expect(at(30).level, 'TANKS at its peak, full').toBeCloseTo(1, 9);
    expect(at(60).level, 'TANKS after the fall: against the peak, not the run\'s end').toBeCloseTo(0.15 / 0.3, 9);
    expect(at(31).deltaBtc, 'TANKS the month\'s move out').toBeCloseTo(-0.005, 9);
    const flat = rows0.map((r) => ({ ...r, coldBtc: 0.25 }));
    const flatScene = macroScene({ ...F0, macro: { ...F0.macro, run: { ...F0.macro.run, sim: { ...F0.macro.run.sim, rows: flat } } } }, 390, 9).cold;
    expect([flatScene.state, flatScene.deltaBtc, flatScene.level], 'TANKS nothing moved: steady, and full').toEqual(['closed', 0, 1]);
    // today: nothing has flowed yet
    const now = macroScene(factsOf(plan()), 390, 0).bills;
    expect([now.lineUsd, now.incomeUsd, now.cashUsd, now.unpaidUsd, now.cumLineUsd, now.atGoal, now.state]).toEqual([0, 0, 0, 0, 0, false, 'closed']);
  });
});

describe('⭐ GYRO — the board\'s three rings', () => {
  it('⭐ GYRO — a ring in line keeps its gap at the top; out of line it turns away, further the worse; each ring\'s arc and gap are its circle', () => {
    // mutation: a ring's dash not its circumference (a second gap opens); "watch" turned as far as "off" → red
    expect(GYRO_BOX).toBe('-12 -12 24 24');
    expect(GYRO_RINGS.map((g) => g.key), 'GYRO Outside outermost, the Plan at the heart').toEqual(['outside', 'engine', 'plan']);
    for (const g of GYRO_RINGS) {
      const [arc, gap] = g.dash.split(' ').map(Number);
      expect(arc + gap, `GYRO ${g.key}: arc + gap is the ring's circumference`).toBeCloseTo(2 * Math.PI * g.r, 0);
      expect(g.offset, `GYRO ${g.key}: the gap centred on the ring's start`).toBeCloseTo(-gap / 2, 6);
      expect(g.r + 1, `GYRO ${g.key}: inside the box`).toBeLessThanOrEqual(12);
    }
    expect(GYRO_RINGS.map((g) => g.r), 'GYRO three rings that do not touch (2 px strokes)').toEqual([10, 6.6, 3.2]);
    expect(LEVEL_TURN).toEqual({ ok: 0, idle: 0, watch: 38, off: 112, liq: 180 });
    expect((['ok', 'idle', 'watch', 'off', 'liq'] as LampLevel[]).map(gyroTurn)).toEqual([-90, -90, -52, 22, 90]);
  });
});

describe('⭐ BOARD — Outside · Engine · Plan, and one verdict', () => {
  const lamp = (over: Partial<MacroFacts>, t = 0, g: Partial<PlanMonthFacts> = {}) => macroScene(factsOf(plan(g), 'floor', 5, over), 390, t);

  it('⭐ OUTSIDE — today: the day\'s move, calm under 5%, rough from 10%; no market price, nothing to read', () => {
    // mutation: the thresholds moved; a typed price graded as the market's → red
    expect([OUTSIDE_CALM_PCT, OUTSIDE_ROUGH_PCT]).toEqual([5, 10]);
    const at = (pct: number | null, feed: MacroFacts['feed'] = 'live'): LampLevel => lamp({ dayChangePct: pct, feed }).lamps.outside.level;
    expect([0, 4.99, -4.99, 5, -5, 9.99, 10, -10, 30].map((p) => at(p)), 'OUTSIDE the day\'s move')
      .toEqual(['ok', 'ok', 'ok', 'watch', 'watch', 'watch', 'off', 'off', 'off']);
    expect(at(2, 'stale'), 'OUTSIDE the last price seen still reads').toBe('ok');
    expect([at(20, 'manual'), at(20, 'off'), at(null), at(NaN)], 'OUTSIDE nothing to read').toEqual(['idle', 'idle', 'idle', 'idle']);
    expect(lamp({ dayChangePct: 20, feed: 'manual' }).outsideFig.dayChangePct, 'OUTSIDE a typed price shows no move').toBeNull();
  });

  it('⭐ OUTSIDE — today at a halt: the worse of the day\'s move and the plan\'s state is the lamp\'s, and the one it says; never aligned', () => {
    // mutation: today graded on the day's move alone (as it shipped: green, 32% under support) → red
    const paused = { state: 'paused' as const, rearm: 6, backSoFar: null, decides: null };
    const broken = { ...paused, state: 'broken' as const, backSoFar: 0 };
    const g = { price: 45_000, cbDebt: 12_000 };
    const at = (halt: MacroFacts['halt'], dayChangePct: number | null, feed: MacroFacts['feed'] = 'live') => lamp({ halt, dayChangePct, feed }, 0, g);
    const F = factsOf(plan(g));
    const k = 45_000 / F.macro.run.supportPath[0];
    expect(k, 'OUTSIDE premise: under support').toBeLessThan(0.7);
    for (const [halt, pct, level, says] of [
      [paused, 0.4, 'watch', 'paused'], [paused, 7, 'watch', 'paused'], [paused, -14, 'off', null], [broken, -14, 'off', 'broken'], [broken, 0, 'off', 'broken'], [paused, null, 'watch', 'paused'],
    ] as const) {
      const s = at(halt, pct);
      expect([s.lamps.outside.level, s.outsideFig.zone], `OUTSIDE ${halt.state} on a ${pct}% day`).toEqual([level, says]);
      expect(s.outsideFig.dayChangePct, 'OUTSIDE one reading, not two').toBe(says === null ? pct : null);
      if (says !== null) expect(s.outsideFig.multiple).toBeCloseTo(k, 12);
      expect(s.verdict, 'OUTSIDE never aligned at a halt').not.toBe('ok');
      expect(s.out).toContain('outside');
    }
    expect(at(paused, null, 'manual').lamps.outside.level, 'OUTSIDE a typed price under support says so').toBe('watch');
    expect(at(null, 0.4).lamps.outside.level, 'OUTSIDE no halt: the day\'s move').toBe('ok');
  });

  it('⭐ HALT — each month\'s is the run\'s own zone, with its re-arm; today\'s is the plan\'s; none after Coinbase sells', () => {
    // mutation: today's halt carried onto a travelled month; a halt said over a sale → red
    const today = { state: 'paused' as const, rearm: 6, backSoFar: null, decides: { monthEndISO: '2026-12-31', usd: 60_000 } };
    const F = factsOf(plan({ price: 45_000, cbDebt: 12_000 }), 'floor', 5, { halt: today });
    const kinds = new Set<string>();
    F.macro.run.sim.rows.forEach((r, t) => {
      const h = macroScene(F, 390, t).halt;
      if (t === 0) { expect(h).toBe(today); return; }
      const want = r.policyZone === 'paused' || r.policyZone === 'broken' ? { state: r.policyZone, rearm: 6, backSoFar: null, decides: null } : null;
      expect(h, `HALT month ${t}`).toEqual(want);
      kinds.add(h?.state ?? 'runs');
    });
    expect([...kinds].sort(), 'HALT non-vacuous').toEqual(['broken', 'paused', 'runs']);
    // a loan past its level under support: Coinbase sells, and months after it the price is still under support
    const sold = factsOf(plan({ price: 45_000, cbDebt: 41_000 }), 'floor', 5);
    const liq = sold.macro.run.sim.liqMonth;
    expect(liq, 'HALT premise: coins are sold').not.toBeNull();
    let under = 0;
    for (let t = Math.max(1, liq!); t <= 60; t++) {
      if (['paused', 'broken'].includes(String(sold.macro.run.sim.rows[t].policyZone))) under++;
      expect(macroScene(sold, 390, t).halt, `HALT month ${t}, after a sale: other words`).toBeNull();
    }
    expect(under, 'HALT premise: months at a halt, sold').toBeGreaterThan(10);
  });

  it('⭐ OUTSIDE — travelling: the plan\'s own zone that month — below support a little out, the breaker out', () => {
    const F = factsOf(plan());
    for (const t of [1, 5, 40]) {
      const s = macroScene(F, 390, t);
      const z = F.macro.run.sim.rows[t].policyZone;
      expect(s.outsideFig.zone, 'OUTSIDE the row\'s zone').toBe(z);
      expect(s.outsideFig.multiple, 'OUTSIDE the row\'s price over support').toBe(F.macro.run.sim.rows[t].multiple);
      expect(s.lamps.outside.level).toBe(z === null ? 'idle' : z === 'paused' ? 'watch' : z === 'broken' ? 'off' : 'ok');
      expect(s.outsideFig.dayChangePct, 'OUTSIDE no day\'s move on a travelled month').toBeNull();
    }
  });

  it('⭐ ENGINE — the Dashboard\'s levels: Safe in line, Fair a little out, Poor out; coins sold when they are', () => {
    const card = (over: Partial<MonthCard>): MonthCard => ({ ...TODAY_CARD, ...over });
    const at = (c: MonthCard): LampLevel => lamp({ today: c }).lamps.engine.level;
    expect([at(card({})), at(card({ cbLevel: 'watch' })), at(card({ cbLevel: 'act' })), at(card({ skLevel: 'act' })), at(card({ sells: true }))])
      .toEqual(['ok', 'watch', 'off', 'off', 'liq']);
    expect(at(card({ hasCbLoan: false, cbLevel: 'act', skLevel: 'watch' })), 'ENGINE no Coinbase loan: Strike alone').toBe('watch');
  });

  it('⭐ PLAN — the whole run: every bill paid and no coins sold, or what went wrong; the same at every month', () => {
    // mutation: the lamp reads the month shown, not the run; an unpaid bill passes → red
    const fine = lamp({}, 3);
    expect([fine.lamps.plan.level, fine.planFig.unpaidMonths, fine.planFig.soldMonth], 'PLAN fine').toEqual(['ok', 0, null]);
    // no income and a line too small for the bills: bills go unpaid
    const short = { income: 0, creditLine: 1_000, strikeBalance: 0, strikeCollateralBtc: 0.2, cbDebt: 0, cbCollateralBtc: 0, coldBtc: 0 };
    const F = factsOf(plan(short));
    const sim = F.macro.run.sim;
    expect(sim.totalUnfundedUsd, 'PLAN premise: bills go unpaid on this run').toBeGreaterThan(1_000);
    for (const t of [0, 1, 30, 60]) {
      const s = macroScene(F, 390, t);
      expect(s.lamps.plan.level, `PLAN unpaid, at month ${t}`).toBe(sim.liqMonth !== null ? 'liq' : 'off');
      expect(s.planFig.unpaidUsd).toBe(sim.totalUnfundedUsd);
      expect(s.planFig.unpaidMonths).toBe(sim.rows.filter((r) => r.m > 0 && shownUsd(r.unfundedUsd)).length);
      expect(s.planFig.firstUnpaid).toBe(sim.firstUnfundedMonth);
    }
    // a Coinbase loan past its limit at today's price: coins are sold on the run
    const S = factsOf(plan({ cbDebt: 95_000 }));
    const liq = S.macro.run.sim.liqMonth;
    expect(liq, 'PLAN premise: Coinbase sells on this run').not.toBeNull();
    const before = macroScene(S, 390, 0);
    const after = macroScene(S, 390, Math.max(1, liq!) + 2);
    expect([before.lamps.plan.level, after.lamps.plan.level], 'PLAN coins sold, whatever month is shown').toEqual(['liq', 'liq']);
    expect(after.soldMonth, 'PLAN the month it sold').toBe(liq);
    expect(after.lamps.engine.level, 'PLAN from that month the Engine lamp says so too').toBe('liq');
    expect(after.chart.sold?.month).toBe(liq);
    expect(after.loans.cbNow, 'PLAN no Coinbase reading after a sale').toBeNull();
  });

  it('⭐ VERDICT — nothing out: aligned; one a little out: nearly; anything more: not aligned', () => {
    expect(verdictOf(['ok', 'ok', 'ok'])).toBe('ok');
    expect(verdictOf(['idle', 'ok', 'ok']), 'VERDICT nothing to read is not out of line').toBe('ok');
    expect(verdictOf(['watch', 'ok', 'ok'])).toBe('watch');
    expect(verdictOf(['watch', 'watch', 'ok'])).toBe('off');
    expect(verdictOf(['ok', 'off', 'ok'])).toBe('off');
    expect(verdictOf(['ok', 'ok', 'liq'])).toBe('liq');
    const s = lamp({ dayChangePct: 7 });
    expect([s.verdict, s.out], 'VERDICT which are out, in the board\'s order').toEqual(['watch', ['outside']]);
  });
});

describe('⭐ MONTH PART — the status and the board are read by one function, the scene\'s own', () => {
  it('⭐ PLAY END — Play stops at the run\'s last month, or at the first month that says Coinbase sold coins: never at today', () => {
    // mutation: the sale's own month for a run that sells in its opening month (0: Play stops before it starts) → red
    const fig = (soldMonth: number | null) => ({ unpaidUsd: 0, unpaidMonths: 0, firstUnpaid: null, soldMonth, strikeSold: null });
    expect(macroPlayEnd(fig(null), 60), 'PLAY END no sale: the last month').toBe(60);
    expect(macroPlayEnd(fig(7), 60), 'PLAY END a sale ahead: its month').toBe(7);
    expect(macroPlayEnd(fig(1), 60)).toBe(1);
    expect(macroPlayEnd(fig(60), 60), 'PLAY END a sale in the last month').toBe(60);
    expect(macroPlayEnd(fig(0), 60), 'PLAY END a sale in the opening month is first said at month 1').toBe(1);
    // on real runs: a loan already past its liquidation level today sells in the run's opening month
    const now0 = factsOf(plan({ cbDebt: 95_000 }));
    expect(now0.macro.run.sim.liqMonth, 'PLAY END premise: this run sells in its opening month').toBe(0);
    const s0 = macroScene(now0, 390, 0);
    const end0 = macroPlayEnd(s0.planFig, s0.months);
    expect(end0, 'PLAY END …so Play has a month to play').toBe(1);
    expect([s0.soldMonth, macroScene(now0, 390, end0).soldMonth], 'PLAY END today is as it stands; the month Play stops at says the sale').toEqual([null, 0]);
    // a loan that month 1's price puts past it
    const next = factsOf(plan({ cbDebt: 84_000 }));
    expect(next.macro.run.sim.liqMonth, 'PLAY END premise: this run sells next month').toBe(1);
    const s1 = macroScene(next, 390, 0);
    expect(macroPlayEnd(s1.planFig, s1.months)).toBe(1);
    expect(macroScene(next, 390, 1).soldMonth).toBe(1);
    // a run that keeps its coins plays to its end
    const fine = macroScene(factsOf(plan()), 390, 0);
    expect([fine.planFig.soldMonth, macroPlayEnd(fine.planFig, fine.months)], 'PLAY END no sale').toEqual([null, 60]);
    // every run of the grid: the stop is a month of the run, after today, and no later than the first month that says the sale
    for (const g of GRID) for (const path of MACRO_PATHS) {
      const F = factsOf(plan(g), path);
      const sc = macroScene(F, 390, 0);
      const end = macroPlayEnd(sc.planFig, sc.months);
      expect(end >= 1 && end <= sc.months, `PLAY END ${JSON.stringify(g)} ${path}: ${end}`).toBe(true);
      if (sc.planFig.soldMonth !== null) expect(macroScene(F, 390, end).soldMonth, `PLAY END ${JSON.stringify(g)} ${path}: the stop says the sale`).toBe(sc.planFig.soldMonth);
    }
  });

  it('⭐ MONTH PART — for every month of every kind of run, `macroMonth` is the scene\'s month, status figures, lamps and verdict; with the run\'s figures handed in, the same', () => {
    // mutation: a second derivation of the card, a lamp or the verdict for the list of every month's words (the status's
    // height is then kept for words the page never shows) → red
    let months = 0;
    for (const g of GRID) {
      for (const path of ['floor', 'fourYear'] as const) {
        const F = factsOf(plan(g), path, 5);
        const fig = macroPlanFig(F.macro);
        const M = F.macro.run.sim.rows.length - 1;
        for (let t = 0; t <= M; t++) {
          const s = macroScene(F, 390, t);
          const want = { months: s.months, t: s.t, now: s.now, ms: s.ms, card: s.card, soldMonth: s.soldMonth, strikeSale: s.strikeSale, halt: s.halt, lamps: s.lamps, verdict: s.verdict, out: s.out, planFig: s.planFig, outsideFig: s.outsideFig };
          expect(macroMonth(F, t), `MONTH PART ${JSON.stringify(g)} ${path} month ${t}`).toEqual(want);
          expect(macroMonth(F, t, fig), `MONTH PART …with the run's figures handed in`).toEqual(want);
          months++;
        }
        expect(fig, `MONTH PART the run's figures ${JSON.stringify(g)} ${path}`).toEqual(macroScene(F, 390, 0).planFig);
      }
    }
    expect(months, 'MONTH PART every month of twenty runs').toBe(GRID.length * 2 * 61);
    // the month is held inside the run, as the scene holds it
    const F = factsOf(plan());
    expect([macroMonth(F, -3).t, macroMonth(F, 999).t, macroMonth(F, 2.6).t, macroMonth(F, Number.NaN).t]).toEqual([0, 60, 3, 0]);
  });
});

describe('⭐ TRAVEL — the month, the flywheel and the hand', () => {
  it('⭐ MONTH — the month shown is a whole month inside the run', () => {
    const F = factsOf(plan());
    expect([-5, 0, 12.4, 12.6, 60, 999, NaN, Infinity].map((m) => macroScene(F, 390, m).t)).toEqual([0, 0, 12, 13, 60, 60, 0, 0]);
    const s = macroScene(F, 390, 14);
    expect(s.ms, 'MONTH its date').toBe(F.macro.calendar.ms[14]);
    expect(s.year).toBe(new Date(F.macro.calendar.ms[14]).getUTCFullYear());
    expect(s.lastYear, 'MONTH the run\'s last year').toBe(2031);
  });

  it('⭐ WHEEL — the flywheel stands where the Cycle Clock\'s leg is that month, and never turns back', () => {
    // mutation: the wheel reads today's leg at every month; a turn lost at a peak → red
    const F = factsOf(plan(), 'fourYear', 20);
    const s = macroScene(F, 390, 30);
    const leg = cycleLegAt(F.macro.calendar.ms[30])!;
    expect(s.cycle, 'WHEEL the leg at that month').toEqual({
      angle: cycleAngleOf(leg), rising: leg.rising, nextKind: leg.next.kind, nextYear: new Date(leg.next.date).getUTCFullYear(),
    });
    expect(s.wheelAngles.length).toBe(241);
    for (let m = 1; m <= 240; m++) {
      expect(s.wheelAngles[m], `WHEEL never back at ${m}`).toBeGreaterThanOrEqual(s.wheelAngles[m - 1]);
      const a = cycleAngleOf(cycleLegAt(F.macro.calendar.ms[m])!);
      const turns = (s.wheelAngles[m] - a) / (Math.PI * 2);
      expect(Math.abs(turns - Math.round(turns)), `WHEEL the same place on the wheel at ${m}`).toBeLessThan(1e-9);
    }
    expect(s.wheelAngles[240] - s.wheelAngles[0], 'WHEEL about five turns in twenty years').toBeGreaterThan(Math.PI * 2 * 4.5);
    // a hand that has turned the wheel to a month's angle has travelled to that month
    for (const m of [0, 1, 17, 100, 240]) expect(monthAtAngle(s.wheelAngles, s.wheelAngles[m]), `WHEEL the hand at ${m}`).toBe(m);
    expect([monthAtAngle(s.wheelAngles, -99), monthAtAngle(s.wheelAngles, 999)], 'WHEEL never before today or past the end').toEqual([0, 240]);
  });

  it('⭐ REGIONS — the flywheel turns, the chart drags; the loan panel and the tanks are parts', () => {
    const s = macroScene(factsOf(plan()), 390, 0);
    expect(macroRegionAt(s, s.fly.x, s.fly.y)).toMatchObject({ id: 'wheel', travel: 'turn' });
    expect(macroRegionAt(s, 200, s.nav.y + 60)).toMatchObject({ id: 'nav', travel: 'drag' });
    expect(macroRegionAt(s, 200, s.loan.y + 40)?.id).toBe('loan');
    expect(macroRegionAt(s, s.tanks[0].x + 20, s.tanks[0].y + 50)?.id).toBe('bills');
    expect(macroRegionAt(s, s.tanks[1].x + 20, s.tanks[1].y + 50)?.id).toBe('cold');
    expect(macroRegionAt(s, 385, 20)).toBeNull();
  });
});

describe('⭐ STRIKE SOLD — a sale by Strike\'s modelled margin call is the run\'s own figure: in its month, and on the Plan lamp', () => {
  // ⚠ synthetic round figures: a Strike loan half its coins' value today, with income that buys no new collateral — the
  // Support path's first month calls it
  const SELLS: Partial<PlanMonthFacts> = {
    strikeBalance: 25_000, strikeCollateralBtc: 0.5, creditLine: 40_000, income: 4_000, expenses: 3_500, cbAprPct: 10, coldBtc: 0,
  };

  it('⭐ STRIKE SOLD — the plan\'s figure is each month\'s `strikeLiquidatedBtc` over the months shown; a month\'s sale is its row\'s; today\'s, none', () => {
    // mutation: the plan's figure reading Coinbase's sale alone → red; the month's sale set at today → red
    const F = factsOf(plan(SELLS));
    const sim = F.macro.run.sim;
    expect([sim.firstStrikeLiquidationMonth, sim.liqMonth], 'STRIKE SOLD premise: Strike\'s call sells in month 1; Coinbase never sells').toEqual([1, null]);
    const rows = sim.rows;
    const shown = rows.map((r, m) => (m >= 1 && m <= F.macro.months ? r.strikeLiquidatedBtc : 0));
    const fig = macroPlanFig(F.macro);
    expect(rows[1].strikeCollateralBtc, 'STRIKE SOLD premise: a sale back to 65% leaves coins behind the loan').toBeGreaterThan(0.1);
    expect(fig.strikeSold, 'STRIKE SOLD the run\'s own months and coins; no sale took every coin').toEqual({
      firstMonth: 1, months: shown.filter((b) => b > 0).length, btc: shown.reduce((a, b) => a + b, 0), owedAfterUsd: null,
    });
    expect(fig.strikeSold!.btc, 'STRIKE SOLD every sale inside the five years: the engine\'s total').toBeCloseTo(sim.totalStrikeLiquidatedBtc, 12);
    for (let t = 0; t <= F.macro.months; t++) {
      const sale = macroScene(F, 390, t).strikeSale;
      expect(sale?.soldBtc ?? 0, `STRIKE SOLD month ${t}`).toBe(t === 0 ? 0 : rows[t].strikeLiquidatedBtc);
      expect(sale === null, `STRIKE SOLD month ${t}: a sale, or none`).toBe(t === 0 || !(rows[t].strikeLiquidatedBtc > 0));
    }
  });

  it('⭐ EVERY COIN — a sale that takes every coin behind the loan says what is still owed; a sale back to 65% says nothing owed; the cure\'s cash and cold are the row\'s', () => {
    // mutations (v1.4, Claude Code's M3 and m2): "owed" read from the balance alone — a sale back to 65% leaves one too
    // → red; from the collateral alone, with the debt it left unread → red; the cure's cash or cold dropped → red
    const every = factsOf(plan({ ...SELLS, strikeBalance: 35_000 }));
    const r1 = every.macro.run.sim.rows[1];
    expect([r1.strikeCall, r1.strikeCollateralBtc < DISPLAY_DUST_BTC, r1.strikeBalance > 100],
      'EVERY COIN premise: the loan is over its coins\' value in month 1 — the sale takes them all and debt stays').toEqual(['soldImmediate', true, true]);
    const s1 = macroScene(every, 390, 1);
    expect(s1.strikeSale).toEqual({ soldBtc: r1.strikeLiquidatedBtc, cashUsd: 0, coldBtc: 0, owedUsd: r1.strikeBalance });
    expect(s1.planFig.strikeSold, 'EVERY COIN the run\'s last sale took every coin').toMatchObject({ firstMonth: 1, months: 1, owedAfterUsd: r1.strikeBalance });
    expect(strikeCallSummary(every.macro.run.sim)!.owedAfterUsd, 'EVERY COIN the Almanac\'s faces read the same test, on the same run').toBe(r1.strikeBalance);
    // the run's LAST sale says how it ended: every coin gone — or, coins back behind the loan (a top-up from cold), a later
    // sale back to 65% (mutation: an earlier sale's "every coin" kept → red)
    const r = (sold: number, coll: number, bal: number) => ({ unfundedUsd: 0, strikeLiquidatedBtc: sold, cashToCureUsd: 0, strikeCureColdBtc: 0, strikeCollateralBtc: coll, strikeBalance: bal });
    const figOf = (rows: ReturnType<typeof r>[]) => macroPlanFig({
      months: rows.length - 1, run: { sim: { rows, liqMonth: null, totalUnfundedUsd: 0, firstUnfundedMonth: null } },
    } as unknown as MacroFacts['macro']).strikeSold;
    expect(figOf([r(0, 0.5, 30_000), r(0.5, 0, 600), r(0, 0.3, 610), r(0.1, 0.2, 9_000)]), 'EVERY COIN a later sale back to 65%: the last sale\'s')
      .toEqual({ firstMonth: 1, months: 2, btc: 0.6, owedAfterUsd: null });
    expect(figOf([r(0, 0.5, 30_000), r(0.1, 0.4, 20_000), r(0.4, 0, 600)]), 'EVERY COIN the last sale took every coin').toEqual({ firstMonth: 1, months: 2, btc: 0.5, owedAfterUsd: 600 });
    // the coins covered the loan exactly: every coin gone, and nothing owed — still every coin, never "back to 65%"
    expect(strikeOwedAfterSale({ strikeLiquidatedBtc: 0.5, strikeCollateralBtc: 0, strikeBalance: 0.2 })).toBe(0);
    expect(strikeOwedAfterSale({ strikeLiquidatedBtc: 0.5, strikeCollateralBtc: 0.1, strikeBalance: 13_000 }), 'EVERY COIN coins left: back to 65%').toBeNull();
    expect(strikeOwedAfterSale({ strikeLiquidatedBtc: 0, strikeCollateralBtc: 0, strikeBalance: 13_000 }), 'EVERY COIN no sale, nothing to say').toBeNull();
    expect(strikeOwedAfterSale({ strikeLiquidatedBtc: 0.5, strikeCollateralBtc: Number.NaN, strikeBalance: 13_000 }), 'EVERY COIN coins unknown: never "every coin"').toBeNull();
    // a call met in part by the cash reserve, then sold: the cash is the row's
    const part = factsOf(plan({ ...SELLS, strikeBalance: 27_500, plan: { ...PLAN_POLICY_DEFAULTS, cashReserveMonths: 1 } }));
    const p1 = part.macro.run.sim.rows[1];
    expect([p1.strikeCall, shownUsd(p1.cashToCureUsd), p1.strikeCollateralBtc > 0.1], 'EVERY COIN premise: cash first, then a sale back to 65%').toEqual(['sold', true, true]);
    expect(macroScene(part, 390, 1).strikeSale).toEqual({ soldBtc: p1.strikeLiquidatedBtc, cashUsd: p1.cashToCureUsd, coldBtc: 0, owedUsd: null });
    expect(strikeSale({ ...p1, strikeCureColdBtc: 0.0004 })!.coldBtc, 'EVERY COIN cold under the display floor is none').toBe(0);
    expect(strikeSale({ ...p1, strikeCureColdBtc: 0.02 })!.coldBtc).toBe(0.02);
  });

  it('⭐ STRIKE LAMP — the Plan lamp says coins are sold at every month of the run; Play plays the run (a partial sale ends no plan)', () => {
    // mutation: the lamp's all-clear over the run → red; Play stopping at Strike's sale → red
    const F = factsOf(plan(SELLS));
    for (const t of [0, 1, 2, 30, 60]) {
      const s = macroScene(F, 390, t);
      expect([s.lamps.plan.level, s.verdict, s.out.includes('plan')], `STRIKE LAMP month ${t}`).toEqual(['liq', 'liq', true]);
    }
    expect(macroPlayEnd(macroPlanFig(F.macro), 60), 'STRIKE LAMP Play plays to the run\'s last month').toBe(60);
  });

  it('⭐ STRIKE SWEEP — over a grid, the plan\'s figure says a sale exactly where the engine sells Strike\'s coins inside the horizon', () => {
    // mutation: any run the engine sells in, unsaid; any run it doesn't, said → red
    let runs = 0;
    let sells = 0;
    for (const strikeBalance of [10_000, 25_000, 35_000]) for (const strikeCollateralBtc of [0.3, 0.5, 1]) for (const price of [70_000, 100_000]) {
      for (const path of MACRO_PATHS) {
        const F = factsOf(plan({ ...SELLS, strikeBalance, strikeCollateralBtc, price }), path);
        const rows = F.macro.run.sim.rows;
        const engineSells = rows.some((r, m) => m >= 1 && m <= F.macro.months && r.strikeLiquidatedBtc > 0);
        const fig = macroPlanFig(F.macro);
        const at = `${strikeBalance}/${strikeCollateralBtc}/${price}/${path}`;
        expect(fig.strikeSold !== null, `STRIKE SWEEP ${at}`).toBe(engineSells);
        expect(macroScene(F, 390, 0).lamps.plan.level === 'liq', `STRIKE SWEEP the lamp ${at}`).toBe(engineSells || fig.soldMonth !== null);
        runs++;
        if (engineSells) sells++;
      }
    }
    expect(sells, 'STRIKE SWEEP non-vacuous: runs Strike\'s call sells in').toBeGreaterThan(5);
    expect(runs - sells, 'STRIKE SWEEP …and runs it does not').toBeGreaterThan(5);
  });
});
