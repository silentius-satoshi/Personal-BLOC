import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  planMonthRun, planPathRun, placementInputOf, engineInputsOf, seedsFromMove, planPolicySettingsOf,
  PLAN_ENGINE_CONTEXT, PLAN_RUN_MONTHS, type PlanMonthFacts,
} from '../../Almanac/planRun';
import { buildSupportPath, supportPolicyFor, holdMonthsFrom } from '../../Almanac/supportPolicyInputs';
import { placementPlan } from '../../../simulation/placement';
import { runCyclingSim } from '../../../simulation/cyclingSim';
import { addMonths, plConvergencePath, PL_BAND_LABEL, PL_ON_THE_LINE } from '../../../simulation/powerLaw';
import { cycleConvergencePath } from '../../../simulation/cyclePath';
import { CYCLE_TURNS, cycleLegAt } from '../../../simulation/cycleModel';
import { PLAN_POLICY_DEFAULTS } from '../../../lib/planPolicy';
import {
  MACRO_BACKS, MACRO_BACK_MONTHS, MACRO_MAX_MONTHS, MACRO_OPENS_ON, MACRO_OPENS_YEARS, MACRO_PATHS, MACRO_PATH_LABEL, MACRO_YEARS, macroBackOpensOn, macroCalendar, macroMonths,
  macroPricePath, macroRunOf, type MacroBack, type MacroPath,
} from '../macroRun';

/**
 * The Engine · Macro (BL61 step 2) — the run: the plan of record on a modelled path, to its horizon. Every assertion
 * carries its tag. ⚠ SYNTHETIC round figures — this repo is public; never a real position.
 */

const TODAY = '2026-12-01';
const facts = (over: Partial<PlanMonthFacts> = {}): PlanMonthFacts => ({
  todayISO: TODAY, price: 100_000, plan: { ...PLAN_POLICY_DEFAULTS },
  income: 6_000, expenses: 4_000, blocApr: 13, cbAprPct: 6, creditLine: 40_000,
  strikeBalance: 20_000, strikeCollateralBtc: 1, cbCollateralBtc: 1, coldBtc: 0.5, cbDebt: 50_000,
  strikeLiquidationLtvPct: 85, hold: { inHold: false, throughISO: null }, breakerSeed: null, strikeMinFromIncome: false,
  goalNetBtc: null,
  ...over,
});

/** Positions the app can produce: over the limit, inside it, no Coinbase loan, a fresh line, a deep one, a goal. */
const GRID: Partial<PlanMonthFacts>[] = [];
for (const price of [70_000, 100_000, 250_000]) {
  for (const [cbDebt, cbCollateralBtc] of [[0, 0], [50_000, 1], [90_000, 2]] as const) {
    for (const [strikeBalance, strikeCollateralBtc] of [[0, 0], [20_000, 1]] as const) {
      for (const goalNetBtc of [null, 2]) GRID.push({ price, cbDebt, cbCollateralBtc, strikeBalance, strikeCollateralBtc, goalNetBtc });
    }
  }
}

/** The Decision face's own sequence, written out a second time: its builders, its path, its engine call. */
function decisionRun(f: PlanMonthFacts, path: MacroPath, months: number, window: number) {
  const startDate = new Date(f.todayISO);
  const policySettings = planPolicySettingsOf(f.plan);
  const supportPath = buildSupportPath(startDate, months);
  const supportPolicy = supportPolicyFor(policySettings, supportPath, f.expenses, f.strikeLiquidationLtvPct, 'cycle');
  const placementInput = placementInputOf({
    runLine: f.creditLine, strikeBalance: f.strikeBalance, strikeCollateralBtc: f.strikeCollateralBtc, cbDebt: f.cbDebt,
    cbCollateralBtc: f.cbCollateralBtc, coldBtc: f.coldBtc, price: f.price, support: supportPath[0], policySettings,
    expenses: f.expenses, inHold: f.hold.inHold, broken: f.breakerSeed?.state.broken ?? false, goalNetBtc: f.goalNetBtc,
  });
  const placement = placementPlan(placementInput);
  const pricePath = path === 'fourYear'
    ? cycleConvergencePath(f.price, startDate, months, window, 0)
    : plConvergencePath(f.price, path, startDate, months, window);
  const seedFromMove = seedsFromMove(placement.seeded, { ...PLAN_ENGINE_CONTEXT, supportPolicy, pricePath, expenses: f.expenses });
  const engineInputs = engineInputsOf({
    startDate, seedFromMove, placement, strikeCollateralBtc: f.strikeCollateralBtc, strikeBalance: f.strikeBalance,
    runLine: f.creditLine, cbCollateralBtc: f.cbCollateralBtc, cbDebt: f.cbDebt, coldBtc: f.coldBtc, income: f.income,
    expenses: f.expenses, blocApr: f.blocApr, cbAprPct: f.cbAprPct, supportPolicy, openingBreaker: f.breakerSeed?.state,
    holdMonths: holdMonthsFrom(f.hold.throughISO, startDate), strikeMinFromIncome: f.strikeMinFromIncome, goalNetBtc: f.goalNetBtc,
  });
  return { placement, pricePath, supportPath, sim: runCyclingSim({ ...engineInputs, pricePath }) };
}

describe('⭐ ONE SEQUENCE — the plan of record runs through one builder, on any path', () => {
  it('⭐ ONE SEQUENCE — THIS MONTH\'s run is the path run on its flat year, field for field; the run carries its facts', () => {
    // mutation: planMonthRun keeps a body of its own that drifts (a fact dropped from one of the two) → red
    for (const g of GRID) {
      const f = facts(g);
      const month = planMonthRun(f);
      const flat = planPathRun(f, Array.from({ length: PLAN_RUN_MONTHS + 1 }, () => f.price));
      expect(month, 'ONE SEQUENCE the month is the flat path').toEqual(flat);
      expect(month.facts, 'ONE SEQUENCE the run carries the facts it was built from').toBe(f);
      expect(month.pricePath, 'ONE SEQUENCE a flat year at today\'s price').toEqual(Array(PLAN_RUN_MONTHS + 1).fill(f.price));
    }
  });

  it('⭐ ONE SEQUENCE — a path of any length: the support line, the rows and the path are as long as it', () => {
    for (const n of [1, 12, 60, 240]) {
      const f = facts();
      const run = planPathRun(f, plConvergencePath(f.price, 'floor', new Date(TODAY), n, PL_ON_THE_LINE));
      expect(run.pricePath.length, `ONE SEQUENCE ${n} the path`).toBe(n + 1);
      expect(run.supportPath, `ONE SEQUENCE ${n} the support line, through its one builder`).toEqual(buildSupportPath(new Date(TODAY), n));
      expect(run.sim.rows.length, `ONE SEQUENCE ${n} a row a month, and today's`).toBe(n + 1);
    }
  });

  it('⭐ ONE SEQUENCE — the caller\'s path is never kept or changed: the run holds a copy', () => {
    const f = facts();
    const path = plConvergencePath(f.price, 'fair', new Date(TODAY), 24, PL_ON_THE_LINE);
    const before = path.slice();
    const run = planPathRun(f, path);
    expect(run.pricePath, 'ONE SEQUENCE a copy').not.toBe(path);
    run.pricePath[3] = -1;
    expect(path, 'ONE SEQUENCE the caller\'s untouched').toEqual(before);
  });
});

describe('⭐ SAME RUN — Macro\'s run is the Decision face\'s at the same window back to the line', () => {
  it('⭐ SAME RUN — on each path, horizon and window, the rows are the Decision face\'s own sequence\'s, exactly', () => {
    // mutation: a window of Macro's own in place of the one asked; a phase shift on the cycle; a builder skipped → red
    let rows = 0;
    for (const g of GRID) {
      const f = facts(g);
      for (const path of MACRO_PATHS) {
        for (const [years, back, window] of [[5, 'month', 1], [20, 'month', 1], [5, 'two', 24], [20, 'two', 24]] as const) {   // the face's slider holds 1 to 120
          const macro = macroRunOf(f, path, years, back);
          const want = decisionRun(f, path, years * 12, window);
          expect(macro.back, `SAME RUN ${path} the window asked`).toBe(back);
          expect(macro.months, `SAME RUN ${path} ${years} months`).toBe(years * 12);
          expect(macro.run.pricePath, `SAME RUN ${path} ${years} the path`).toEqual(want.pricePath);
          expect(macro.run.supportPath, `SAME RUN ${path} ${years} the support line`).toEqual(want.supportPath);
          expect(macro.run.placement, `SAME RUN ${path} ${years} THE MOVE`).toEqual(want.placement);
          expect(macro.run.sim, `SAME RUN ${path} ${years} the engine's result`).toEqual(want.sim);
          rows += macro.run.sim.rows.length;
        }
      }
    }
    expect(rows, 'SAME RUN non-vacuous').toBeGreaterThan(GRID.length * 3 * 600);
  }, 60_000);   // 12 runs a position, twice: room for a loaded full suite

  it('⭐ MONTH 0 — Macro starts where THIS MONTH starts: the same move, the same support, today\'s price exactly', () => {
    // mutation: Macro's month 0 computed from the band (drifts ~0.3% off today's price); a move of its own → red
    for (const g of GRID) {
      const f = facts(g);
      const month = planMonthRun(f);
      for (const path of MACRO_PATHS) {
        const whole = macroRunOf(f, path, 5);
        const macro = whole.run;
        expect(whole.calendar.ms[0], `MONTH 0 ${path} the calendar starts on the run's own start date`).toBe(macro.startDate.getTime());
        expect(macro.startDate.getTime(), `MONTH 0 ${path} …which is THIS MONTH's`).toBe(month.startDate.getTime());
        expect(macro.pricePath[0], `MONTH 0 ${path} today's price, exactly`).toBe(f.price);
        expect(macro.supportPath[0], `MONTH 0 ${path} today's support`).toBe(month.supportPath[0]);
        expect(macro.placementInput, `MONTH 0 ${path} THE MOVE's input`).toEqual(month.placementInput);
        expect(macro.placement, `MONTH 0 ${path} THE MOVE`).toEqual(month.placement);
        expect(macro.facts, `MONTH 0 ${path} the same facts`).toBe(f);
      }
    }
  });

  it('⭐ PATHS — three futures, each the Decision face\'s of that name, and they differ', () => {
    const start = new Date(TODAY);
    const floor = macroPricePath('floor', 100_000, start, 60, 'month');
    const fair = macroPricePath('fair', 100_000, start, 60, 'month');
    const cycle = macroPricePath('fourYear', 100_000, start, 60, 'month');
    expect(floor, 'PATHS Support').toEqual(plConvergencePath(100_000, 'floor', start, 60, PL_ON_THE_LINE));
    expect(fair, 'PATHS Fair').toEqual(plConvergencePath(100_000, 'fair', start, 60, PL_ON_THE_LINE));
    expect(cycle, 'PATHS the 4-yr cycle, unshifted').toEqual(cycleConvergencePath(100_000, start, 60, PL_ON_THE_LINE, 0));
    expect(floor[12]).not.toBe(fair[12]);
    expect(fair[12]).not.toBe(cycle[12]);
    expect(fair[36], 'PATHS Fair runs over Support').toBeGreaterThan(floor[36]);
    expect(MACRO_PATHS, 'PATHS the three, in the Decision face\'s order').toEqual(['floor', 'fair', 'fourYear']);
    expect(MACRO_PATH_LABEL, 'PATHS its names for them').toEqual({ floor: PL_BAND_LABEL.floor, fair: PL_BAND_LABEL.fair, fourYear: '4-yr cycle' });
  });
});

describe('⭐ BACK — how soon the price gets to its path', () => {
  const start = new Date(TODAY);
  const line = (path: MacroPath): number[] => macroPricePath(path, 1e-9, start, 240, 'month');   // from month 1, the path's line whatever the start

  it('⭐ BACK — next month, in two years, or never: on the line from then on, and never keeps today\'s distance, month after month', () => {
    // mutation: two years as one; "never" capped at a long window (it would drift back to the line) → red
    expect([MACRO_BACKS, MACRO_BACKS.map((b) => MACRO_BACK_MONTHS[b])]).toEqual([['month', 'two', 'never'], [PL_ON_THE_LINE, 24, Infinity]]);
    for (const path of MACRO_PATHS) {
      for (const price of [20_000, 46_900, 100_000, 400_000]) {
        const at = (b: MacroBack): number[] => macroPricePath(path, price, start, 240, b);
        const L = line(path);
        for (const b of MACRO_BACKS) expect(at(b)[0], `BACK ${path} ${b} today's price, exactly`).toBe(price);
        expect(at('month').slice(1), `BACK ${path} next month`).toEqual(L.slice(1));
        expect(at('two').slice(24), `BACK ${path} two years`).toEqual(L.slice(24));
        const off = (p: number[], m: number): number => Math.abs(Math.log(p[m] / L[m]));
        for (let m = 2; m <= 23; m++) expect(off(at('two'), m), `BACK ${path} ${price} month ${m}: nearer each month`).toBeLessThan(off(at('two'), m - 1) + 1e-12);
        for (const m of [2, 24, 120, 240]) expect(off(at('never'), m), `BACK ${path} ${price} never, month ${m}`).toBeCloseTo(off(at('never'), 1), 9);
      }
    }
  });

  it('⭐ OPENS — a step up next month is never assumed: under the path\'s line it opens on two years; the owner\'s pick stands', () => {
    // mutation: Macro opening on next month whatever the price (as it shipped: +51% in a month, five green years) → red
    const picks = new Set<string>();
    for (const path of MACRO_PATHS) {
      for (let price = 10_000; price <= 600_000; price *= 1.07) {
        const back = macroBackOpensOn(path, price, start);
        picks.add(`${path} ${back}`);
        const run = macroRunOf(facts({ price }), path, 5);
        expect(run.back, `OPENS ${path} ${price} the run is on it`).toBe(back);
        const step = run.run.pricePath[1] / price - 1;
        if (back === 'month') expect(step, `OPENS ${path} ${price} next month: a step down, or none`).toBeLessThanOrEqual(0);
        else expect(step, `OPENS ${path} ${price} two years: a twenty-fourth of the way, and the line's own growth`).toBeLessThan(0.17);
        for (const b of MACRO_BACKS) expect(macroRunOf(facts({ price }), path, 5, b).back, 'OPENS the pick stands').toBe(b);
      }
    }
    expect(picks.size, 'OPENS non-vacuous: both windows on every path').toBe(6);
  });

  it('⭐ ONE STORY — under support neither view borrows next month: THIS MONTH\'s run and Macro\'s agree on Support; on the others only a month back over support borrows', () => {
    // mutation: Macro opening on next month: it borrows for the bills while Micro repays the loan → red
    let halts = 0; let borrowed = 0; let climbed = 0;
    const support = buildSupportPath(start, 1)[0];
    for (const share of [0.35, 0.5, 0.68, 0.8, 0.89, 0.92, 0.97, 0.995]) {
      for (const monthsBelow of [0, 1]) {
        const f = facts({ price: support * share, cbDebt: 12_000, strikeBalance: 6_000,
          breakerSeed: { state: { monthsBelow, monthsAtOrAbove: 0, broken: false, brokenMonth: null }, lastMonthEndISO: '2026-11-30' } });
        const month = planMonthRun(f).sim.rows[1];
        for (const path of MACRO_PATHS) {
          const macro = macroRunOf(f, path, 5).run.sim.rows[1];
          expect(month.strikeDrawn, `ONE STORY ${share} THIS MONTH`).toBe(0);
          if (path !== 'floor' && macro.multiple! >= 1) { climbed++; continue; }   // Fair from just under support is over it in a month
          expect(macro.strikeDrawn, `ONE STORY ${share} ${path}`).toBe(0);
          expect(['paused', 'broken'], `ONE STORY ${share} ${path} at a halt`).toContain(macro.policyZone);
          halts++;
        }
        if (macroRunOf(f, 'floor', 5, 'month').run.sim.rows[1].strikeDrawn > 0) borrowed++;
      }
    }
    expect([halts + climbed, borrowed], 'ONE STORY non-vacuous: on the old start the same months borrow').toEqual([48, 16]);
    expect(halts, 'ONE STORY non-vacuous: the halts').toBeGreaterThanOrEqual(40);
  });
});

describe('⭐ HORIZON — whole years, never past the faces\' cap', () => {
  it('⭐ HORIZON — 5, 10 and 20 years; junk opens on five; at least one year, at most twenty', () => {
    expect([5, 10, 20].map(macroMonths), 'HORIZON the three').toEqual([60, 120, 240]);
    expect(MACRO_YEARS, 'HORIZON offered').toEqual([5, 10, 20]);
    expect([NaN, Infinity, -3, 0, 0.4, 1, 21, 500].map(macroMonths), 'HORIZON held in range')
      .toEqual([60, 60, 12, 12, 12, 12, MACRO_MAX_MONTHS, MACRO_MAX_MONTHS]);
    expect(macroRunOf(facts(), 'floor', 500).months, 'HORIZON a run never longer than the cap').toBe(240);
  });

  it('⭐ DEFAULTS — Macro opens where the Decision face opens: Support, five years, capped at twenty; its window alone follows the price (⭐ OPENS)', () => {
    // mutation: the Decision face's default horizon or path changes and Macro's doesn't → red
    const face = readFileSync(join(process.cwd(), 'src/components/Almanac/DecisionFace.tsx'), 'utf8');
    expect(face, 'DEFAULTS the face\'s horizon').toContain('const DEFAULT_HORIZON_MONTHS = 60;');
    expect(face, 'DEFAULTS the face\'s path').toContain("const DEFAULT_PATH: DecisionPath = 'floor';");
    expect(face, 'DEFAULTS the face rides the line').toContain('const DEFAULT_CONVERGE_MONTHS = PL_ON_THE_LINE;');
    expect(face, 'DEFAULTS the face\'s cap').toMatch(/label="Horizon"[\s\S]{0,120}?min=\{12\} max=\{240\}/);
    expect(face, 'DEFAULTS the face\'s cycle, unshifted').toContain('cycleConvergencePath(anchorPrice, startDate, months, convergeMonths, 0)');
    expect(MACRO_OPENS_ON, 'DEFAULTS Macro\'s path').toBe('floor');
    expect(macroMonths(MACRO_OPENS_YEARS), 'DEFAULTS Macro\'s horizon').toBe(60);
    expect(MACRO_MAX_MONTHS, 'DEFAULTS Macro\'s cap').toBe(240);
  });
});

describe('⭐ CALENDAR — each month\'s date, the cadence\'s leg and its turns, as plain values', () => {
  it('⭐ CALENDAR — month m is m calendar months on; its leg is the Cycle Clock\'s at that instant', () => {
    const start = new Date(TODAY);
    const cal = macroCalendar(start, 240);
    expect(cal.ms.length).toBe(241);
    for (const m of [0, 1, 13, 60, 240]) {
      expect(cal.ms[m], `CALENDAR month ${m}`).toBe(addMonths(start, m).getTime());
      expect(cal.legs[m], `CALENDAR leg ${m}`).toEqual(cycleLegAt(cal.ms[m]));
    }
    expect(cal.legs.every((l) => l !== null), 'CALENDAR twenty years from 2026 are inside the projection').toBe(true);
  });

  it('⭐ CALENDAR — the turns strictly inside the run, each in the month that holds it', () => {
    // mutation: a turn placed a month off; a turn on the run's first day drawn → red
    const start = new Date(TODAY);
    const cal = macroCalendar(start, 120);
    const inside = CYCLE_TURNS.filter((t) => t.date > cal.ms[0] && t.date < cal.ms[120]);
    expect(inside.length, 'CALENDAR premise: turns in ten years').toBeGreaterThanOrEqual(4);
    expect(cal.turns.map((t) => t.kind), 'CALENDAR every turn, in order').toEqual(inside.map((t) => t.kind));
    cal.turns.forEach((t, i) => {
      const m = Math.floor(t.month);
      expect(cal.ms[m], `CALENDAR turn ${i} after its month's start`).toBeLessThanOrEqual(inside[i].date);
      expect(cal.ms[m + 1], `CALENDAR turn ${i} before the next`).toBeGreaterThan(inside[i].date);
      expect(t.month - m, `CALENDAR turn ${i} how far into it`).toBeCloseTo((inside[i].date - cal.ms[m]) / (cal.ms[m + 1] - cal.ms[m]), 12);
      expect(t.year, `CALENDAR turn ${i} its year`).toBe(new Date(inside[i].date).getUTCFullYear());
    });
    // a run that starts on a turn doesn't draw it
    const onTurn = macroCalendar(new Date(CYCLE_TURNS[2].date), 12);
    expect(onTurn.turns.some((t) => t.month === 0), 'CALENDAR never the first day').toBe(false);
  });
});
