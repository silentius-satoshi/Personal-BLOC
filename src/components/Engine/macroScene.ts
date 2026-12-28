import { deriveSafetyView, type CbAtSupport, type SafetyLevel, type SafetyViewInputs } from '../../simulation/safetyView';
import { cbSeizurePrice, worseLevel } from '../../simulation/cbMetrics';
import { ltvOf } from '../../simulation/ltv';
import type { CyclingRow } from '../../simulation/cyclingSim';
import { ceilingHeadroomUsd, type PolicyState } from '../../simulation/supportPolicy';
import { shownUsd } from '../../utils/format';
import { DISPLAY_DUST_BTC, strikeOwedAfterSale } from '../Almanac/supportPolicyView';
import { cbOverLimitAtMonthEnd } from '../Almanac/planRun';
import { ENGINE_MAX_W, ENGINE_MIN_W, cycleAngleOf, rotorDims, type Rect } from './engineScene';
import type { FeedState, LabelFigures, PlanHalt } from './engineView';
import type { MacroPath, MacroRun, MacroTurn } from './macroRun';

/**
 * The Engine · Macro (BL61 step 2, BL69) — THE pure scene: the whole machine, today to the run's end, at one month.
 *
 * The run, the month and the canvas's width in; every figure, place and tap area the canvas and the page show out, at
 * rest. No store, no DOM, no clock, no belief: the run arrives built (`macroRun.ts`, on the plan of record's facts), and
 * the cycle's legs and turns arrive in it as plain values.
 *
 * Every figure is the app's own:
 * - the path, the support line and each month's row are the run's (`planPathRun` — the Decision face's builders);
 * - "Coinbase sells below" is the Decision chart's own line (`cbSeizurePrice`, the Dashboard's formula, row by row);
 * - MONTH 0 IS TODAY, AS IT STANDS: its status is Micro's own card (`facts.today`), and every month-0 figure on the
 *   picture is that position's — the liquidation price, each loan at support, cold storage. The run's own opening is
 *   the position AFTER this month's move, when one is made (`seedFromMove`): it is never shown, so the headline and the
 *   picture never say two things about today. Months 1 on are the plan's month-ends;
 * - a travelled month's status is the DASHBOARD'S view of that month's position — `deriveSafetyView` on today's inputs
 *   with the row's coins, debts, price and support swapped in (as a tried price swaps the price on Micro);
 * - each loan "at support" is `ltvOf` at that month's support, against the plan's own stops (`policySettings`);
 * - the months' colours are the plan's zones (`policyZone`), the tanks the row's own flows (`strikeDrawn`, `coldBtc`),
 *   the Plan lamp the run's `liqMonth`, `totalUnfundedUsd` and each month's `strikeLiquidatedBtc`.
 * The picture is the owner's prototype's Macro view (`personal-bloc-engine-prototype-v2.html`): its phone layout, its
 * flywheel, its plan chart, its loan panel, its pipes, valves and tanks. The family's valves are step 3's.
 */

/** A valve: flowing in full, in part, or shut. */
export type ValveState = 'open' | 'part' | 'closed';
/** A lamp of the alignment board, as the prototypes grade them: fine, a little out, out, coins sold — or nothing to read. */
export type LampLevel = 'ok' | 'watch' | 'off' | 'liq' | 'idle';
export type MacroVerdict = 'ok' | 'watch' | 'off' | 'liq';

/** The figures the month's status reads (`engineStatus`'s own), with the at-support reading and Strike's level. */
export type MonthCard = Pick<LabelFigures, 'hasCbLoan' | 'cbDebt' | 'cbLiq' | 'cbCoins' | 'cbLtv' | 'cbLevel' | 'cbLiqFrac'
  | 'drop' | 'sells' | 'tried' | 'price' | 'sellBtc' | 'skCoins' | 'skDebt'> & {
  skLtv: number;
  skLevel: SafetyLevel;
  cbAtSupport: CbAtSupport | null;
};

export interface MacroFacts {
  /** The Dashboard's inputs today — the object Micro's scene reads (`useEngineFacts`'s `safety`). */
  safety: SafetyViewInputs;
  /** Today's status figures, as Micro's scene has them at the price it draws (its `card`): month 0 reads these. */
  today: MonthCard;
  /** The plan at a halt today, as Micro says it (`useEngineFacts`), or null: month 0 reads this. */
  halt: PlanHalt | null;
  macro: MacroRun;
  /** The live feed's state, and the day's move in percent — the price bar's own (`lineChangePct` on the Dashboard chart's
   *  1D line) — while that line is fresh; else null. */
  feed: FeedState;
  dayChangePct: number | null;
}

export interface MacroLayout {
  W: number;
  H: number;
  fly: { x: number; y: number; r: number; Ro: number };
  /** The plan's chart: its box, and the height of its plot (the months' ribbon and the years sit under it). */
  nav: Rect & { plotH: number };
  loan: Rect;
  /** The loan panel's foot, and the height the pipes run along. */
  bot: number;
  pipeY: number;
  /** Where the main pipe comes down. */
  stemX: number;
  tanks: [Rect, Rect];
  valves: [{ x: number; y: number }, { x: number; y: number }];
}

/** The board's gyro (the prototype's): three rings — Outside, Engine, Plan, the outermost first — each a circle with a gap.
 *  A ring in line keeps its gap at the top; one out of line turns away, further the worse it is, so the three gaps line up
 *  only when all three are in line. `dash` is the ring's arc and its gap (together its circumference); `offset` centres
 *  the gap on the ring's start. */
export const GYRO_BOX = '-12 -12 24 24';
export const GYRO_RINGS: readonly { key: 'outside' | 'engine' | 'plan'; r: number; dash: string; offset: number }[] = [
  { key: 'outside', r: 10, dash: '52.4 10.4', offset: -5.2 },
  { key: 'engine', r: 6.6, dash: '33.5 8', offset: -4 },
  { key: 'plan', r: 3.2, dash: '14.9 5.2', offset: -2.6 },
];
/** How far a ring turns from the top, in degrees, by its lamp's level. */
export const LEVEL_TURN: Record<LampLevel, number> = { ok: 0, idle: 0, watch: 38, off: 112, liq: 180 };
/** The ring's rotation: its start (3 o'clock) brought to the top, then turned by its level. */
export function gyroTurn(level: LampLevel): number {
  return -90 + LEVEL_TURN[level];
}

/** Play's third face, once the plan has played to its end: an open circle with an arrowhead — play it again. Drawn as two
 *  strokes in a 22-unit box: the arc from ten o'clock round by six to half past twelve, and the head on its end. */
export const AGAIN_ICON = { box: '0 0 22 22', arc: 'M5.37 8.25A6.5 6.5 0 1 0 12.68 5.22', head: 'M14.75 8.17 12.68 5.22 15.94 3.7' } as const;

export type MacroRegionId = 'wheel' | 'nav' | 'loan' | 'bills' | 'cold';
export type MacroPart = 'cycle' | 'plan' | 'loans' | 'bills' | 'cold';
export interface MacroRegion extends Rect { id: MacroRegionId; part: MacroPart; travel?: 'drag' | 'turn' }

export interface MacroLampFig { level: LampLevel }

export interface MacroScene extends MacroLayout {
  path: MacroPath;
  /** The run's length, and the month shown (0 = today). */
  months: number;
  t: number;
  now: boolean;
  /** The month's instant (ms, UTC — m calendar months from today), its year, its price and its support. */
  ms: number;
  year: number;
  lastYear: number;
  price: number;
  support: number;
  /** The plan's zone this month (month 0: the opening's); null when the plan's rule is not applied. */
  zone: PolicyState | null;
  /** The month's status figures — today's (Micro's) at month 0, else the Dashboard's view of the row. */
  card: MonthCard;
  /** Coinbase sold coins on this run at or before this month: the month it did, or null. */
  soldMonth: number | null;
  /** This month's sale by Strike's modelled margin call, the row's own (`strikeSale`); null at today and in any month it
   *  sold nothing. The plan goes on after it, so it is said in its month alone (the Plan lamp keeps it). */
  strikeSale: StrikeSale | null;
  /** The plan at a halt this month: today, the plan's own state; travelled, the run's zone. Null while it runs, and from the
   *  month Coinbase sells coins (other words say that). */
  halt: PlanHalt | null;
  /** The flywheel: 0 at a projected peak, π at a floor; null outside the projection. */
  cycle: { angle: number; rising: boolean; nextKind: 'high' | 'low'; nextYear: number } | null;
  /** The flywheel's angle at every month of the run, never turning back (each turn adds 2π): what a hand on the wheel
   *  travels along (`monthAtAngle`). */
  wheelAngles: number[];
  chart: {
    /** The log-price scale: under the lowest line, over the highest. */
    lo: number;
    hi: number;
    price: readonly number[];
    support: readonly number[];
    /** The price Coinbase would sell at, month by month (month 0: today's, as the status says it) — null with no loan
     *  there, and from a sale on. */
    cliff: readonly (number | null)[];
    /** Each month's zone (months 1 on; index 0 is the opening's). */
    zones: readonly (PolicyState | null)[];
    zonesSeen: PolicyState[];
    turns: readonly MacroTurn[];
    years: { month: number; year: number }[];
    sold: { month: number; price: number } | null;
  };
  loans: {
    /** Each loan against its coins' value AT SUPPORT, month by month (month 0: today's position) — null with nothing owed. */
    cb: (number | null)[];
    sk: (number | null)[];
    /** The plan's stops, as fractions, and the scale's top. */
    cbStop: number;
    skStop: number;
    top: number;
    /** This month's two readings. */
    cbNow: number | null;
    skNow: number | null;
    cbOver: boolean;
    skOver: boolean;
  };
  bills: {
    state: ValveState;
    /** The month's bills and who paid them, in the engine's own order — the line, then income, then the cash reserve,
     *  then nothing (`lineUsd + incomeUsd + cashUsd + unpaidUsd = monthUsd`) — and what the line has paid so far. */
    monthUsd: number;
    lineUsd: number;
    incomeUsd: number;
    cashUsd: number;
    unpaidUsd: number;
    cumLineUsd: number;
    /** BL14 — net coins are at the owner's goal this month, so the plan borrows nothing for the bills. */
    atGoal: boolean;
    level: number;
  };
  cold: {
    state: ValveState;
    btc: number;
    /** The month's net move: into cold (positive) or back out to the loans (negative). */
    deltaBtc: number;
    /** Month 1 of a run that opens after this month's move (`seedFromMove`) when that move moved cold coins: its net move
     *  counts from today, so it holds the move (today's, not month 1's own) and is said as such. */
    withMove: boolean;
    level: number;
  };
  lamps: { outside: MacroLampFig; engine: MacroLampFig; plan: MacroLampFig };
  verdict: MacroVerdict;
  /** The lamps that are out of line, in the board's order. */
  out: ('outside' | 'engine' | 'plan')[];
  /** The run's unpaid bills: their total, how many months, and the first; the month Coinbase sells; and what Strike's
   *  modelled margin calls sell — the first month, how many months, the coins in all (null: none). */
  planFig: {
    unpaidUsd: number; unpaidMonths: number; firstUnpaid: number | null; soldMonth: number | null;
    strikeSold: { firstMonth: number; months: number; btc: number; owedAfterUsd: number | null } | null;
  };
  outsideFig: { dayChangePct: number | null; zone: PolicyState | null; multiple: number | null; feed: FeedState };
  regions: MacroRegion[];
}

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

/** THE layout: the prototypes' phone machine in its Macro view. */
export function macroLayout(width: number): MacroLayout {
  const W = clamp(Math.floor(width), ENGINE_MIN_W, ENGINE_MAX_W);
  const r = 40;
  const nav = { x: 8, y: 186, w: W - 16, h: 160, plotH: 132 };
  const loan = { x: 8, y: nav.y + nav.h + 30, w: W - 16, h: 86 };
  const bot = loan.y + loan.h - 2;
  const pipeY = bot + 28;
  const w2 = (W - 16 - 10) / 2;
  const ty = pipeY + 28;
  const tanks: [Rect, Rect] = [{ x: 8, y: ty, w: w2, h: 106 }, { x: 18 + w2, y: ty, w: w2, h: 106 }];
  return {
    W, H: ty + 106 + 14,
    fly: { x: 66, y: 80, r, Ro: rotorDims(r).Ro },
    nav, loan, bot, pipeY, stemX: 26, tanks,
    valves: [{ x: tanks[0].x + w2 / 2, y: pipeY + 13 }, { x: tanks[1].x + w2 / 2, y: pipeY + 13 }],
  };
}

/** A month's place across the chart and the loan panel (they share their left and right edges). */
export function monthX(L: Pick<MacroLayout, 'nav'>, m: number, months: number): number {
  return L.nav.x + (months > 0 ? m / months : 0) * L.nav.w;
}
/** The month at a place across them — `monthX`'s inverse, to the nearest whole month inside the run. */
export function monthAtX(L: Pick<MacroLayout, 'nav'>, x: number, months: number): number {
  return clamp(Math.round((x - L.nav.x) / L.nav.w * months), 0, months);
}
/** A price's height on the chart's log scale. */
export function chartY(L: Pick<MacroLayout, 'nav'>, p: number, lo: number, hi: number): number {
  return L.nav.y + L.nav.plotH - (Math.log(Math.max(p, 1e-9)) - lo) / (hi - lo) * L.nav.plotH;
}
/** A loan level's height in the loan panel. */
export function loanY(L: Pick<MacroLayout, 'loan'>, v: number, top: number): number {
  return L.loan.y + L.loan.h - 2 - clamp(v / top, 0, 1) * (L.loan.h - 8);
}

/** The Dashboard's inputs for a month of the run: today's, with the row's coins, debts, price and support swapped in. A
 *  row carries no entered liquidation price and no as-of date: the Dashboard then works the price out itself. */
export function rowSafetyInputs(base: SafetyViewInputs, row: CyclingRow, support: number): SafetyViewInputs {
  return {
    ...base,
    btcPrice: row.price,
    advisorActualBlocBalance: row.strikeBalance,
    currentBtcHeld: row.strikeCollateralBtc,
    hasCbLoan: shownUsd(row.cbDebt) || row.cbCollateralBtc >= DISPLAY_DUST_BTC,
    cbLoanBalance: row.cbDebt,
    cbLoanBalanceAsOf: null,
    cbCollateralBtc: row.cbCollateralBtc,
    cbLiquidationPrice: 0,
    cbLiquidationPriceAsOf: null,
    supportToday: support,
  };
}

/** A month's status figures: the Dashboard's view of the row. */
export function rowCard(base: SafetyViewInputs, row: CyclingRow, support: number): MonthCard {
  const inputs = rowSafetyInputs(base, row, support);
  const view = deriveSafetyView(inputs);
  const owes = inputs.hasCbLoan && shownUsd(view.accruedBalance) && view.cbLiqPrice > 0;
  return {
    hasCbLoan: inputs.hasCbLoan,
    cbDebt: view.accruedBalance,
    cbLiq: view.cbLiqPrice,
    cbCoins: inputs.hasCbLoan ? row.cbCollateralBtc : 0,
    cbLtv: view.cbLtv,
    cbLevel: view.cbLevel,
    cbLiqFrac: view.cbLiqFrac,
    drop: owes ? (row.price > 0 ? (row.price - view.cbLiqPrice) / row.price : 0) : null,
    sells: owes && row.price <= view.cbLiqPrice,
    tried: false,
    price: row.price,
    sellBtc: null,
    skCoins: row.strikeCollateralBtc,
    skDebt: row.strikeBalance,
    skLtv: view.strikeLtv,
    skLevel: view.strikeLevel,
    cbAtSupport: view.cbAtSupport,
  };
}

const LEVEL_LAMP: Record<SafetyLevel, LampLevel> = { safe: 'ok', watch: 'watch', act: 'off' };
const LAMP_RANK: Record<LampLevel, number> = { idle: 0, ok: 0, watch: 1, off: 2, liq: 3 };
/** The day's move the Outside lamp calls calm, and the one it calls rough (the prototypes' 5% and 10%). */
export const OUTSIDE_CALM_PCT = 5;
export const OUTSIDE_ROUGH_PCT = 10;
const ZONE_LAMP: Record<PolicyState, LampLevel> = { accumulate: 'ok', hold: 'ok', payDown: 'ok', paused: 'watch', broken: 'off' };

/** THE verdict (the prototypes' rule): nothing out — aligned; one lamp a little out — nearly; else not aligned (coins
 *  sold, when any lamp says so). */
export function verdictOf(levels: readonly LampLevel[]): MacroVerdict {
  const ranks = levels.map((l) => LAMP_RANK[l]);
  const worst = Math.max(0, ...ranks);
  const out = ranks.filter((r) => r > 0).length;
  if (out === 0) return 'ok';
  if (out === 1 && worst === 1) return 'watch';
  return worst >= 3 ? 'liq' : 'off';
}

/**
 * A month Strike's modelled margin call sold coins (`resolveStrikeCall`), from its row: the coins sold; what went in first
 * — cash from the reserve, coins from cold storage (a call met in part, then sold; each 0 under the display floor); and,
 * when the sale took every coin behind the loan, what it left owed (`strikeOwedAfterSale`: 0 when the coins covered it
 * all) — else null, the sale brought the loan back to 65% (v1.4: v1.3 said "back to 65%" over a sale that left $608
 * owed on no coins, and never named the cure's cash or cold).
 */
export interface StrikeSale { soldBtc: number; cashUsd: number; coldBtc: number; owedUsd: number | null }

export function strikeSale(row: Pick<CyclingRow, 'strikeLiquidatedBtc' | 'cashToCureUsd' | 'strikeCureColdBtc' | 'strikeCollateralBtc' | 'strikeBalance'>): StrikeSale | null {
  if (!(row.strikeLiquidatedBtc > 0)) return null;
  return {
    soldBtc: row.strikeLiquidatedBtc,
    cashUsd: shownUsd(row.cashToCureUsd) ? row.cashToCureUsd : 0,
    coldBtc: row.strikeCureColdBtc >= DISPLAY_DUST_BTC ? row.strikeCureColdBtc : 0,
    owedUsd: strikeOwedAfterSale(row),
  };
}

/** The run's own figures, whatever month is shown: the bills nothing paid, the month Coinbase sells coins, and the coins
 *  Strike's modelled margin calls sell — each month's `strikeLiquidatedBtc`, the engine's own (it counts a call as a
 *  sale when it sells more than nothing, as here), over the months shown — and, when the LAST of them took every coin
 *  behind the loan, what it left owed (a top-up from cold can put coins back behind it, so an earlier one may not be
 *  the last). */
export function macroPlanFig(macro: MacroFacts['macro']): MacroScene['planFig'] {
  const { run, months } = macro;
  const rows = run.sim.rows;
  const M = Math.min(months, rows.length - 1);
  const liqMonth = run.sim.liqMonth;
  let unpaidMonths = 0;
  for (let m = 1; m <= M; m++) if (shownUsd(rows[m].unfundedUsd)) unpaidMonths++;
  const runSold = liqMonth !== null && liqMonth <= M ? liqMonth : null;
  let firstSale: number | null = null;
  let saleMonths = 0;
  let soldBtc = 0;
  let owedAfterUsd: number | null = null;
  for (let m = 1; m <= M; m++) {
    const sale = strikeSale(rows[m]);
    if (sale === null) continue;
    if (firstSale === null) firstSale = m;
    saleMonths++;
    soldBtc += sale.soldBtc;
    owedAfterUsd = sale.owedUsd;   // the last sale's, whatever came before it
  }
  const strikeSold = firstSale === null ? null : { firstMonth: firstSale, months: saleMonths, btc: soldBtc, owedAfterUsd };
  return { unpaidUsd: run.sim.totalUnfundedUsd, unpaidMonths, firstUnpaid: run.sim.firstUnfundedMonth, soldMonth: runSold, strikeSold };
}

/** Where Play stops: at the run's last month, or — on a path where Coinbase sells coins — at the first month that says so.
 *  That is the sale's own month, but for a run that sells in its opening month (today's price is already under the
 *  liquidation price): month 0 is today as it stands — "would sell" — so the sale is first said at month 1. Never 0: Play
 *  would stop before it started, under the name "Play the plan again". */
export function macroPlayEnd(planFig: MacroScene['planFig'], months: number): number {
  return planFig.soldMonth === null ? months : Math.min(months, Math.max(1, planFig.soldMonth));
}

/** One month as the status and the board read it — and nothing of the picture: which month it is, its status figures,
 *  whether coins were sold by then, the three lamps and their verdict. `macroScene` is this plus the picture, so the two
 *  cannot say different things; with the run's figures handed in (`macroPlanFig`) it costs the same for any run's
 *  length, which is what lets every month's words be listed at once (`macroSteady`). */
export type MacroMonth = Pick<MacroScene, 'months' | 't' | 'now' | 'ms' | 'card' | 'soldMonth' | 'strikeSale' | 'halt' | 'lamps' | 'verdict' | 'out' | 'planFig' | 'outsideFig'>;
export function macroMonth(facts: MacroFacts, month: number, planFig: MacroScene['planFig'] = macroPlanFig(facts.macro)): MacroMonth {
  const { run, calendar, months } = facts.macro;
  const rows = run.sim.rows;
  const M = Math.min(months, rows.length - 1);
  const t = clamp(Number.isFinite(month) ? Math.round(month) : 0, 0, M);
  const now = t === 0;
  const row = rows[t];
  const support = run.supportPath[t];
  const liqMonth = run.sim.liqMonth;
  const soldMonth = liqMonth !== null && t >= liqMonth && !now ? liqMonth : null;
  const sale = now ? null : strikeSale(row);

  // Month 0 is today as it stands — Micro's card, before this month's move.
  const today = facts.today;
  const card = now ? today : rowCard(facts.safety, row, support);

  const halt: PlanHalt | null = now ? facts.halt : soldMonth === null && (row.policyZone === 'paused' || row.policyZone === 'broken')
    ? { state: row.policyZone, rearm: run.supportPolicy?.breakerRearmMonths ?? null, backSoFar: null, decides: null } : null;

  // ── the alignment board ──
  const market = facts.feed === 'live' || facts.feed === 'stale';
  let outside: LampLevel;
  let zoneSpeaks = !now;                                               // a travelled month reads the plan's zone alone
  if (now) {
    const d = market && facts.dayChangePct !== null && Number.isFinite(facts.dayChangePct) ? Math.abs(facts.dayChangePct) : null;
    const day: LampLevel = d === null ? 'idle' : d < OUTSIDE_CALM_PCT ? 'ok' : d < OUTSIDE_ROUGH_PCT ? 'watch' : 'off';
    // today has two readings, the day's move and the plan's halt: the worse one is the lamp's, and the one it says
    const zone: LampLevel | null = halt !== null ? ZONE_LAMP[halt.state] : null;
    zoneSpeaks = zone !== null && LAMP_RANK[zone] >= LAMP_RANK[day];
    outside = zoneSpeaks && zone !== null ? zone : day;
  } else {
    outside = row.policyZone !== null ? ZONE_LAMP[row.policyZone] : 'idle';
  }
  const zoneNow: PolicyState | null = now ? halt?.state ?? null : row.policyZone;
  const multipleNow: number | null = now ? (support > 0 ? run.facts.price / support : null) : row.multiple;
  const loansLevel = card.hasCbLoan ? worseLevel(card.cbLevel, card.skLevel) : card.skLevel;
  const engine: LampLevel = soldMonth !== null || card.sells ? 'liq' : LEVEL_LAMP[loansLevel];
  // coins sold — Coinbase's, or Strike's modelled margin call — is the lamp's worst; unpaid bills are out
  const plan: LampLevel = planFig.soldMonth !== null || planFig.strikeSold !== null ? 'liq' : planFig.unpaidMonths > 0 ? 'off' : 'ok';
  const lampList: ['outside' | 'engine' | 'plan', LampLevel][] = [['outside', outside], ['engine', engine], ['plan', plan]];
  return {
    months: M, t, now, ms: calendar.ms[t], card, soldMonth, strikeSale: sale, halt,
    lamps: { outside: { level: outside }, engine: { level: engine }, plan: { level: plan } },
    verdict: verdictOf([outside, engine, plan]),
    out: lampList.filter(([, l]) => LAMP_RANK[l] > 0).map(([k]) => k),
    planFig,
    outsideFig: {
      dayChangePct: now && market && !zoneSpeaks ? facts.dayChangePct : null,
      zone: zoneSpeaks ? zoneNow : null, multiple: zoneSpeaks ? multipleNow : null, feed: facts.feed,
    },
  };
}

/** THE scene: the facts, the canvas's width and the month in; the picture out. */
export function macroScene(facts: MacroFacts, width: number, month: number): MacroScene {
  const L = macroLayout(width);
  const { run, calendar, path } = facts.macro;
  const rows = run.sim.rows;
  // the month, its status and its lamps
  const mo = macroMonth(facts, month);
  const { months: M, t, now, ms, card, soldMonth, strikeSale: sale } = mo;
  const row = rows[t];
  const support = run.supportPath[t];
  const liqMonth = run.sim.liqMonth;
  const today = facts.today;
  const todayOwes = today.hasCbLoan && shownUsd(today.cbDebt);

  // ── the flywheel: the cadence's leg at this month ──
  const leg = calendar.legs[t];
  const cycle = leg !== null
    ? { angle: cycleAngleOf(leg), rising: leg.rising, nextKind: leg.next.kind, nextYear: new Date(leg.next.date).getUTCFullYear() }
    : null;

  const wheelAngles: number[] = [];
  let prevAngle = 0;
  let seen = false;
  for (let m = 0; m <= M; m++) {
    const lg = calendar.legs[m];
    if (lg === null) { wheelAngles.push(prevAngle); continue; }
    let a = cycleAngleOf(lg);
    if (seen) while (a < prevAngle - 1e-9) a += Math.PI * 2;
    wheelAngles.push(a); prevAngle = a; seen = true;
  }

  // ── the plan as a chart ──
  const price = run.pricePath.slice(0, M + 1);
  const supportPath = run.supportPath.slice(0, M + 1);
  // "Coinbase sells below": today, the Dashboard's liquidation price as the status says it; then each month-end's
  const cliff = rows.slice(0, M + 1).map((r, m) => (m === 0 ? (todayOwes && today.cbLiq > 0 ? today.cbLiq : null) : cbSeizurePrice(r)));
  let lo = Infinity;
  let hi = 0;
  for (let m = 0; m <= M; m++) {
    // every line inside the scale: a path may run under support (the plan pauses there), so support counts at the top too
    for (const v of [price[m], supportPath[m], cliff[m]]) {
      if (v === null || !(v > 0) || !Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (!(lo < Infinity) || !(hi > 0)) { lo = 1; hi = 2; }
  let lnLo = Math.log(lo * 0.8);
  let lnHi = Math.log(hi * 1.18);
  if (lnHi - lnLo < 0.5) { const mid = (lnHi + lnLo) / 2; lnLo = mid - 0.25; lnHi = mid + 0.25; }
  const zones = rows.slice(0, M + 1).map((r) => r.policyZone);
  const zonesSeen: PolicyState[] = [];
  for (let m = 1; m <= M; m++) { const z = zones[m]; if (z !== null && !zonesSeen.includes(z)) zonesSeen.push(z); }
  const years: { month: number; year: number }[] = [];
  const y0 = new Date(calendar.ms[0]).getUTCFullYear() + 1;
  const y1 = new Date(calendar.ms[M]).getUTCFullYear();
  for (let yy = y0; yy <= y1; yy++) {
    const at = Date.UTC(yy, 0, 1);
    let m = 0;
    while (m < M && calendar.ms[m + 1] <= at) m++;
    const span = calendar.ms[Math.min(M, m + 1)] - calendar.ms[m];
    years.push({ month: m + (span > 0 ? clamp((at - calendar.ms[m]) / span, 0, 1) : 0), year: yy });
  }
  const sold = liqMonth !== null && liqMonth <= M
    ? { month: liqMonth, price: run.sim.seizurePriceUsd ?? price[liqMonth] } : null;

  // ── the loans, read at support, against the plan's stops ──
  const cbStop = run.policySettings.cbStopEffPct / 100;
  const skStop = run.policySettings.skStopEffPct / 100;
  const atSupport = (debt: number, coins: number, m: number): number | null => (shownUsd(debt) ? ltvOf(debt, coins, supportPath[m]) : null);
  // today: the Dashboard's own at-support reading (the status's line), and Strike's by the same rule
  const cbToday = todayOwes ? today.cbAtSupport?.ltv ?? ltvOf(today.cbDebt, today.cbCoins, supportPath[0]) : null;
  const cbAt = rows.slice(0, M + 1).map((r, m) => (m === 0 ? cbToday : r.postLiquidation ? null : atSupport(r.cbDebt, r.cbCollateralBtc, m)));
  const skAt = rows.slice(0, M + 1).map((r, m) => (m === 0 ? atSupport(today.skDebt, today.skCoins, 0) : atSupport(r.strikeBalance, r.strikeCollateralBtc, m)));
  // over a stop: today, the Dashboard's reading and the same rule for Strike; a month-end, the plan's own rule
  // (`cbOverLimitAtMonthEnd`) on the engine's headroom, for each
  const cbOver = now ? today.cbAtSupport?.over === true : !row.postLiquidation && cbOverLimitAtMonthEnd(row);
  const skOver = cbOverLimitAtMonthEnd({
    cbCeilingHeadroomUsd: now
      ? (shownUsd(today.skDebt) ? ceilingHeadroomUsd(today.skDebt, today.skCoins, supportPath[0], skStop) : null)
      : row.strikeCeilingHeadroomUsd,
  });
  let peak = Math.max(cbStop, skStop);
  for (const v of [...cbAt, ...skAt]) if (v !== null && Number.isFinite(v) && v > peak) peak = v;
  const top = clamp(peak + 0.12, 0.5, 1);

  // ── the tanks: the bills the line paid, and the coins in cold ──
  const monthUsd = run.engineInputs.expenses;
  let cumLineUsd = 0;
  let totalLineUsd = 0;
  // cold storage, month by month: today's own, then each month-end's
  const coldAt = (m: number): number => (m === 0 ? run.facts.coldBtc : rows[m].coldBtc);
  let peakCold = 0;
  for (let m = 0; m <= M; m++) {
    if (m >= 1) { totalLineUsd += rows[m].strikeDrawn; if (m <= t) cumLineUsd += rows[m].strikeDrawn; }
    if (coldAt(m) > peakCold) peakCold = coldAt(m);
  }
  const lineUsd = now ? 0 : row.strikeDrawn;
  const unpaidUsd = now ? 0 : row.unfundedUsd;
  const cashUsd = now ? 0 : row.cashToBillsUsd;
  // what is left is income's: the engine pays a bill from the line, then income, then the cash reserve
  const incomeUsd = now ? 0 : Math.max(0, monthUsd - lineUsd - cashUsd - unpaidUsd);
  const billsState: ValveState = now || !shownUsd(lineUsd) ? 'closed' : lineUsd + 0.5 >= monthUsd ? 'open' : 'part';
  const coldBtc = coldAt(t);
  const deltaBtc = now ? 0 : coldBtc - coldAt(t - 1);
  // month 1 counts from today: on a run that opens after this month's move, its net move holds what that move sent to cold
  const withMove = t === 1 && run.seedFromMove && Math.abs(rows[0].coldBtc - coldAt(0)) >= DISPLAY_DUST_BTC;
  const coldState: ValveState = deltaBtc >= DISPLAY_DUST_BTC ? 'open' : deltaBtc <= -DISPLAY_DUST_BTC ? 'part' : 'closed';

  const F = L.fly;
  const regions: MacroRegion[] = [
    { id: 'loan', part: 'loans', x: L.loan.x, y: L.loan.y - 20, w: L.loan.w, h: L.loan.h + 22 },
    { id: 'bills', part: 'bills', x: L.tanks[0].x, y: L.pipeY - 2, w: L.tanks[0].w, h: L.tanks[0].y + L.tanks[0].h - L.pipeY + 2 },
    { id: 'cold', part: 'cold', x: L.tanks[1].x, y: L.pipeY - 2, w: L.tanks[1].w, h: L.tanks[1].y + L.tanks[1].h - L.pipeY + 2 },
    { id: 'nav', part: 'plan', x: L.nav.x - 8, y: L.nav.y - 12, w: L.nav.w + 16, h: L.nav.h + 8, travel: 'drag' },
    { id: 'wheel', part: 'cycle', x: F.x - F.Ro - 4, y: F.y - F.Ro - 4, w: F.Ro * 2 + 8, h: F.Ro * 2 + 8, travel: 'turn' },
  ];

  return {
    ...L,
    path, months: M, t, now, ms, year: new Date(ms).getUTCFullYear(), lastYear: new Date(calendar.ms[M]).getUTCFullYear(),
    price: now ? card.price : row.price, support, zone: row.policyZone, card, soldMonth, strikeSale: sale, halt: mo.halt, cycle, wheelAngles,
    chart: { lo: lnLo, hi: lnHi, price, support: supportPath, cliff, zones, zonesSeen, turns: calendar.turns, years, sold },
    loans: {
      cb: cbAt, sk: skAt, cbStop, skStop, top,
      cbNow: cbAt[t], skNow: skAt[t], cbOver, skOver,
    },
    bills: {
      state: billsState, monthUsd, lineUsd, incomeUsd, cashUsd, unpaidUsd, cumLineUsd, atGoal: !now && row.atGoal === true,
      level: totalLineUsd > 0 ? clamp(cumLineUsd / totalLineUsd, 0, 1) : 0,
    },
    cold: { state: coldState, btc: coldBtc, deltaBtc, withMove, level: peakCold > 0 ? clamp(coldBtc / peakCold, 0, 1) : 0 },
    lamps: mo.lamps, verdict: mo.verdict, out: mo.out, planFig: mo.planFig, outsideFig: mo.outsideFig,
    regions,
  };
}

/** The month whose flywheel angle is nearest `angle` — where a hand that has turned the wheel that far has travelled to. */
export function monthAtAngle(angles: readonly number[], angle: number): number {
  let best = 0;
  let bd = Infinity;
  for (let m = 0; m < angles.length; m++) {
    const d = Math.abs(angles[m] - angle);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

/** The region at a point: the last in the list that holds it (the wheel and the chart over the rest). */
export function macroRegionAt(scene: Pick<MacroScene, 'regions'>, x: number, y: number): MacroRegion | null {
  const rs = scene.regions;
  for (let i = rs.length - 1; i >= 0; i--) {
    const r = rs[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
  }
  return null;
}
