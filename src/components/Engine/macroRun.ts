import { addMonths, plConvergencePath, PL_BAND_LABEL, PL_ON_THE_LINE } from '../../simulation/powerLaw';
import { cycleConvergencePath } from '../../simulation/cyclePath';
import { CYCLE_TURNS, cycleLegAt, type CycleLeg } from '../../simulation/cycleModel';
import { planPathRun, type PlanMonthFacts, type PlanMonthRun } from '../Almanac/planRun';

/**
 * The Engine · Macro (BL61 step 2, BL69) — the run: the plan of record to its horizon, on a modelled path.
 *
 * THE ENGINE'S ONE §2 CROSSING for prices. The power law and the 4-year cycle are beliefs; here, and nowhere else in the
 * Engine, they become plain numbers — a price for each month, the cycle's leg at each month, the cycle's turns in the
 * run — before the plan's builder (`planPathRun`) or the scene (`macroScene`) sees them. Pure: no store, no React, no
 * clock; `PlanMonthFacts` arrive from THIS MONTH's own gathering (`usePlanMonth`), so Macro's month 0 is THIS MONTH's.
 *
 * The run is the Decision face's, with no what-if: the same builders (`planPathRun` runs
 * `placementInputOf`, `placementPlan`, `seedsFromMove`, `engineInputsOf` and the engine), the same paths
 * (`plConvergencePath`, `cycleConvergencePath` at phase 0), the same default horizon, and the same window back to the path's
 * line. What differs is where that window opens (`macroBackOpensOn`): the Decision face opens "on the line" next month
 * (`PL_ON_THE_LINE`), and Macro does too while that is a step down, or none; a step UP is never assumed — it opens on two
 * years, and the dial says so. At the same window the two runs are one (⭐ SAME RUN).
 * One input differs: the breaker. The face's is a fresh fold alone (null while it loads or offline), with its today held
 * from when it opened; Macro's is THIS MONTH's (`usePlanMonth`), fresh or cached, on today's date.
 * `macroWiring.test.ts` holds the Decision face's own defaults to these.
 */

/** The paths Macro can run the plan on — the Decision face's three single-model futures it opens with. */
export type MacroPath = 'floor' | 'fair' | 'fourYear';
export const MACRO_PATHS: readonly MacroPath[] = ['floor', 'fair', 'fourYear'];
/** The Decision face's own names for them. */
export const MACRO_PATH_LABEL: Record<MacroPath, string> = {
  floor: PL_BAND_LABEL.floor, fair: PL_BAND_LABEL.fair, fourYear: '4-yr cycle',
};
/** Macro opens where the Decision face opens: on Support, five years out. */
export const MACRO_OPENS_ON: MacroPath = 'floor';
export const MACRO_YEARS: readonly number[] = [5, 10, 20];
export const MACRO_OPENS_YEARS = 5;
/** The faces' cap on a run (the Decision face's Horizon slider ends at 20 years). */
export const MACRO_MAX_MONTHS = 240;

/** A horizon in months: whole years, at least one, never past the faces' cap. */
export function macroMonths(years: number): number {
  const y = Number.isFinite(years) ? Math.floor(years) : MACRO_OPENS_YEARS;
  return Math.max(12, Math.min(MACRO_MAX_MONTHS, y * 12));
}

/** How soon the price gets from today to the path's line: next month (the Decision face's opening), in two years, or never —
 *  as far from it, in proportion, as today. The faces' own window (`convergeMonths`), at three of its settings: with no end
 *  to the window the same formula keeps today's distance, so "never" is no path of its own. */
export type MacroBack = 'month' | 'two' | 'never';
export const MACRO_BACKS: readonly MacroBack[] = ['month', 'two', 'never'];
export const MACRO_BACK_MONTHS: Record<MacroBack, number> = { month: PL_ON_THE_LINE, two: 24, never: Infinity };

/** The price for each month, 0 (today's price, exactly) to `months` — the Decision face's path of that name, back on its
 *  line in `back`. */
export function macroPricePath(path: MacroPath, price: number, startDate: Date, months: number, back: MacroBack): number[] {
  const window = MACRO_BACK_MONTHS[back];
  return path === 'fourYear'
    ? cycleConvergencePath(price, startDate, months, window, 0)
    : plConvergencePath(price, path, startDate, months, window);
}

/** The window Macro opens on: never a step UP to the line next month. Under the path's line, two years; on it or over it,
 *  next month — the step down is the careful side. The two years are a setting, not a measurement (no spell under support
 *  since 2010 to measure from): said on the dial, and one press changes them. */
export function macroBackOpensOn(path: MacroPath, price: number, startDate: Date): MacroBack {
  return macroPricePath(path, price, startDate, 1, 'month')[1] > price ? 'two' : 'month';
}

/** A turn of the 4-year cadence inside the run: the month it falls in (a fraction), its year and its kind. */
export interface MacroTurn { month: number; year: number; kind: 'high' | 'low' }

/** What the scene needs beyond the run, month by month — each a plain value. */
export interface MacroCalendar {
  /** Each month's instant (ms, UTC): month 0 is today, month m is m calendar months on (the run's own start date). */
  ms: number[];
  /** The cadence's leg at each month — null outside the projection. */
  legs: (CycleLeg | null)[];
  /** The cadence's turns strictly inside the run, oldest first. */
  turns: MacroTurn[];
}

export function macroCalendar(startDate: Date, months: number): MacroCalendar {
  const n = Math.max(0, Math.floor(months));
  const ms = Array.from({ length: n + 1 }, (_, m) => addMonths(startDate, m).getTime());
  const legs = ms.map((t) => cycleLegAt(t));
  const turns: MacroTurn[] = [];
  for (const t of CYCLE_TURNS) {
    if (!(t.date > ms[0] && t.date < ms[n])) continue;
    // the month it falls in: the last month that starts at or before it, and how far into that month
    let m = 0;
    while (m < n && ms[m + 1] <= t.date) m++;
    const span = ms[Math.min(n, m + 1)] - ms[m];
    turns.push({ month: m + (span > 0 ? (t.date - ms[m]) / span : 0), year: new Date(t.date).getUTCFullYear(), kind: t.kind });
  }
  return { ms, legs, turns };
}

export interface MacroRun {
  path: MacroPath;
  /** The window the run is on: the owner's pick, or the one Macro opens on. */
  back: MacroBack;
  months: number;
  run: PlanMonthRun;
  calendar: MacroCalendar;
}

/** THE run: the plan of record's facts, on `path`, `years` out, back on the path's line in `picked` (null: not picked — the
 *  window Macro opens on, which follows the price). */
export function macroRunOf(facts: PlanMonthFacts, path: MacroPath, years: number, picked: MacroBack | null = null): MacroRun {
  const months = macroMonths(years);
  const startDate = new Date(facts.todayISO);
  const back = picked ?? macroBackOpensOn(path, facts.price, startDate);
  const run = planPathRun(facts, macroPricePath(path, facts.price, startDate, months, back));
  return { path, back, months, run, calendar: macroCalendar(startDate, months) };
}
