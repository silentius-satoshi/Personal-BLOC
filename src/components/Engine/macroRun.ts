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
 * The run is the Decision face's at its opening state, with no what-if: the same builders (`planPathRun` runs
 * `placementInputOf`, `placementPlan`, `seedsFromMove`, `engineInputsOf` and the engine), the same paths
 * (`plConvergencePath`, `cycleConvergencePath` at phase 0), "on the line" (`PL_ON_THE_LINE`), the same default horizon.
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

/** The price for each month, 0 (today's price, exactly) to `months` — the Decision face's path of that name. */
export function macroPricePath(path: MacroPath, price: number, startDate: Date, months: number): number[] {
  return path === 'fourYear'
    ? cycleConvergencePath(price, startDate, months, PL_ON_THE_LINE, 0)
    : plConvergencePath(price, path, startDate, months, PL_ON_THE_LINE);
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
  months: number;
  run: PlanMonthRun;
  calendar: MacroCalendar;
}

/** THE run: the plan of record's facts, on `path`, `years` out. */
export function macroRunOf(facts: PlanMonthFacts, path: MacroPath, years: number): MacroRun {
  const months = macroMonths(years);
  const startDate = new Date(facts.todayISO);
  const run = planPathRun(facts, macroPricePath(path, facts.price, startDate, months));
  return { path, months, run, calendar: macroCalendar(startDate, months) };
}
