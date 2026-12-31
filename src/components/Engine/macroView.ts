import { fmtLtvPct, fmtUSD, shownUsd } from '../../utils/format';
import type { PolicyState } from '../../simulation/supportPolicy';
import { limitText } from '../../simulation/safetyView';
import { STRIKE_CURE_LTV } from '../../simulation/strikeCredit';
import { DISPLAY_DUST_BTC, ZONE_LABEL, owedAfterWords, owedLeftWords } from '../Almanac/supportPolicyView';
import { fmtStepBtc } from '../Tools/crashPlaybookView';
import {
  LEVEL_WORD, atSupportText, btcText, engineStatus, monYear, planHaltText, statusText, usdK, type EngineStatus, type PlanHalt,
} from './engineView';
import type { MacroBack, MacroRun } from './macroRun';
import { macroMonth, macroPlanFig, type LampLevel, type MacroFacts, type MacroMonth, type MacroScene, type MacroVerdict, type StrikeSale, type ValveState } from './macroScene';

/**
 * The Engine · Macro (BL61 step 2) — the words. Every sentence, label and figure Macro shows is built here: the page and
 * the canvas compose none (the house rule), and the drawing prints only what `macroLabels` hands it. Pure; no belief at
 * run time (the paths' names arrive as strings).
 *
 * The month's status is Micro's own sentence (`engineStatus`) on the month's figures, under the month's name — "Today:",
 * or "Mar 2028:" — so the headline, the flywheel's year and the player's date never name two months. The loans are said
 * "at support" and against "the plan's limit", as the Dashboard says them; the months' colours carry the plan's own zone
 * names; cold storage is "cold storage", as in Settings. Dollars print whole, or as the prototypes' short form on the canvas.
 */

// ── the switch ──────────────────────────────────────────────────────────────────────────────────────────────────

export type EngineViewKey = 'micro' | 'macro';
export const ENGINE_VIEW_LABEL = 'Engine view';
/** The Engine opens up close. */
export const ENGINE_OPENS_ON: EngineViewKey = 'micro';
/** The two views, in the prototype's words; Macro names the run's last year. */
export function engineViews(lastYear: number): { key: EngineViewKey; name: string; sub: string }[] {
  return [
    { key: 'micro', name: 'Micro', sub: 'Up close · right now' },
    { key: 'macro', name: 'Macro', sub: `Zoomed out · to ${lastYear}` },
  ];
}

// ── the month's status ──────────────────────────────────────────────────────────────────────────────────────────

/** The month's name: "Today", or "Mar 2028". */
export function macroWhen(s: Pick<MacroScene, 'now' | 'ms'>): string {
  return s.now ? 'Today' : monYear(s.ms);
}

/** Micro's status, under its month: `when` is the month's name, `lead` what the headline opens with ("Today: "). */
export type MacroStatus = EngineStatus & { when: string; lead: string };

/** Strike's modelled margin call brings its loan back to this share of its coins' value (the Support face's 65%). */
const STRIKE_BACK_TO = `${Math.round(STRIKE_CURE_LTV * 100)}%`;

/**
 * The coins a sale took, never "₿0.000": Micro's ₿ (3 dp) from the display floor; under it — a cure that fell a few
 * dollars short sells a sliver — the crash console's floored 5 dp, then 8 (`fmtStepBtc`); under one satoshi, said so.
 * ⚠ Every sale amount in Macro's words reads it (v1.5: v1.4 printed "sold ₿0.000" over a sale of ₿0.00016).
 */
export function soldBtcText(btc: number): string {
  if (!(btc < DISPLAY_DUST_BTC)) return btcText(btc);
  const small = fmtStepBtc(btc);
  return small !== null ? `₿${small}` : 'under ₿0.00000001';
}

/** What went into a call before its sale — cash from the reserve, coins from cold storage — in words, or null. */
function curedWith(k: StrikeSale): string | null {
  const parts = [
    ...(k.cashUsd > 0 ? [`${fmtUSD(k.cashUsd)} from the cash reserve`] : []),
    ...(k.coldBtc > 0 ? [`${btcText(k.coldBtc)} from cold storage`] : []),
  ];
  return parts.length > 0 ? parts.join(' and ') : null;
}

/** A month's sale by Strike's modelled margin call, whole: what it took first, what it sold, and — when it took every
 *  coin behind the loan — what is still owed, never "back to 65%" (v1.4). The second line under Coinbase's own words. */
export function strikeMonthSentence(k: StrikeSale): string {
  if (k.owedUsd !== null) {
    return `Strike's margin call sold all ${soldBtcText(k.soldBtc)} this month — every coin behind its loan — and ${owedAfterWords(k.owedUsd)}.`;
  }
  const first = curedWith(k);
  return first !== null
    ? `Strike's margin call took ${first}, then sold ${soldBtcText(k.soldBtc)} this month, to bring its loan back to ${STRIKE_BACK_TO} of its coins' value.`
    : `Strike's margin call sold ${soldBtcText(k.soldBtc)} this month, to bring its loan back to ${STRIKE_BACK_TO} of its coins' value.`;
}

/**
 * The status over the picture: the month's name, then Micro's sentence on the month's figures — or, from the month
 * Coinbase sold coins on this path, that. In a month Strike's modelled margin call sold coins (a partial sale: the plan
 * goes on, so the months after it read as before — the Plan lamp keeps it), the chip and the first line stay Coinbase's
 * own — the Dashboard's level for Coinbase, which the sale does not move — and Strike's sale is the second line; with
 * no Coinbase reading (no loan, nothing owed, no coins behind it), Strike's sale is the first line and there is no chip
 * (v1.4: v1.3 put "Poor" over a Safe Coinbase loan). In Coinbase's sale month or after it, Strike's sale joins its line.
 */
export function macroStatus(s: Pick<MacroScene, 'now' | 'ms' | 'card' | 'soldMonth' | 'strikeSale'>, soldMs: number | null): MacroStatus {
  const when = macroWhen(s);
  const lead = `${when}: `;
  const k = s.strikeSale;
  if (s.soldMonth !== null && soldMs !== null) {
    return {
      when, lead, level: 'act', chip: LEVEL_WORD.act,
      head: { pre: 'Coinbase ', strong: 'sold coins', post: ` in ${monYear(soldMs)} on this path.` },
      sub: `The price fell to the liquidation price that month, and Coinbase sold coins to repay the loan.${k !== null ? ` ${strikeMonthSentence(k)}` : ''}`,
    };
  }
  const own = engineStatus(s.card);
  if (k === null) return { when, lead, ...own };
  if (own.level !== null) return { when, lead, ...own, sub: strikeMonthSentence(k) };
  const first = curedWith(k);
  return {
    when, lead, level: null, chip: null,
    head: { pre: "Strike's margin call ", strong: k.owedUsd !== null ? `sold all ${soldBtcText(k.soldBtc)}` : `sold ${soldBtcText(k.soldBtc)}`, post: ' on this path.' },
    sub: k.owedUsd !== null
      ? `Its loan had reached its coins' value, so the sale took every coin behind it, and ${owedAfterWords(k.owedUsd)}.`
      : first !== null
        ? `Its loan reached its margin call: ${first} went in first, and the sale brought it back to ${STRIKE_BACK_TO} of the coins' value.`
        : `Its loan reached its margin call, and the sale brought it back to ${STRIKE_BACK_TO} of the coins' value.`,
  };
}

/** The status's sentence, whole, with its month — what a screen reader and a test read. */
export function macroStatusText(st: MacroStatus): string {
  return `${st.lead}${statusText(st)}`;
}

/** The line under the headline: the at-support reading — the Dashboard's own sentence, on either side of the plan's limit
 *  ("over" or "within"): Macro is the loans against the plan's stops, so a month with a reading says which side it is on
 *  (Micro shows it only while over). Today's also says when this month's move brings Coinbase within (Micro's own clause).
 *  A month the plan is at a halt says that (`planHaltText`): "within the limit if BTC were at support" is no comfort while
 *  BTC is under it, so that half gives way — "over" never does. Null with neither, or after a sale. */
export interface MacroLine { text: string; over: boolean; halt: PlanHalt['state'] | null }
export function macroAtSupport(s: Pick<MacroScene, 'now' | 'card' | 'soldMonth' | 'halt'>, moveBringsCbWithin: boolean): MacroLine | null {
  if (s.soldMonth !== null) return null;
  const r = s.card.cbAtSupport;
  const at = r !== null && (r.over || s.halt === null) ? atSupportText(r, s.now && moveBringsCbWithin) : null;
  const halt = s.halt !== null ? planHaltText(s.halt, s.now) : null;
  if (at === null && halt === null) return null;
  return { text: at !== null && halt !== null ? `${at}. ${halt}` : at ?? halt!, over: r?.over ?? false, halt: s.halt?.state ?? null };
}

// ── the alignment board ─────────────────────────────────────────────────────────────────────────────────────────

export const BOARD_LABEL = 'Alignment board';
export const BOARD_NAME = 'Alignment';
export const VERDICT_WORD: Record<MacroVerdict, string> = { ok: 'Aligned', watch: 'Nearly aligned', off: 'Not aligned', liq: 'Not aligned' };
export type LampKey = 'outside' | 'engine' | 'plan';
export const LAMP_ORDER: readonly LampKey[] = ['outside', 'engine', 'plan'];
export const LAMP_NAME: Record<LampKey, string> = { outside: 'Outside', engine: 'Engine', plan: 'Plan' };
/** A lamp's mark beside its colour, so its state never rests on colour alone. */
export const LAMP_MARK: Record<LampLevel, string> = { ok: '✓', watch: '!', off: '✕', liq: '✕', idle: '–' };

/** Which of the three are out of line, in words (the prototype's line). */
export function boardSub(out: readonly LampKey[]): string {
  if (out.length === 0) return 'all three in line';
  if (out.length === 3) return 'all three out of line';
  if (out.length === 2) return 'two out of line';
  return `${LAMP_NAME[out[0]].toLowerCase()} out of line`;
}

const signedPct1 = (pct: number): string => `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(1)}%`;
const plural = (n: number, one: string): string => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

export interface LampWords { read: string; full: string }

/** Outside — what bitcoin is doing: today, the day's move — or, while the plan is at a halt and that is the worse of the
 *  two, the price against support, as on a travelled month. */
export function outsideWords(s: Pick<MacroScene, 'now' | 'outsideFig'>): LampWords {
  const f = s.outsideFig;
  if (s.now && f.zone === null) {
    if (f.feed === 'manual') return { read: 'your price', full: 'the price is one you typed: no live price to check' };
    if (f.feed === 'off') return { read: 'no price yet', full: 'no price yet: this is an example' };
    if (f.dayChangePct === null || !Number.isFinite(f.dayChangePct)) {
      return f.feed === 'live' ? { read: 'live', full: 'the price is live' } : { read: 'not live', full: 'the price is the last one heard, not a live one' };
    }
    const up = f.dayChangePct >= 0;
    return {
      read: `${signedPct1(f.dayChangePct)} today`,
      full: `bitcoin is ${up ? 'up' : 'down'} ${Math.abs(f.dayChangePct).toFixed(1)}% in 24 hours`,
    };
  }
  if (f.zone === null || f.multiple === null || !Number.isFinite(f.multiple)) return { read: 'no reading', full: "the plan's rule is not applied on this run" };
  const k = f.multiple;
  const zone = ZONE_LABEL[f.zone];
  if (k >= 1.05) return { read: `${k.toFixed(1)}× support`, full: `the price is ${k.toFixed(1)} times support (${zone})` };
  if (k >= 0.98) return { read: 'at support', full: `the price is at support (${zone})` };
  return { read: `${fmtLtvPct(1 - k, 0)} under support`, full: `the price is ${fmtLtvPct(1 - k, 0)} under support (${zone})` };
}

/** Engine — how safe the loans are that month, in the Dashboard's levels. */
export function engineWords(s: Pick<MacroScene, 'card' | 'soldMonth'>): LampWords {
  const c = s.card;
  if (s.soldMonth !== null) return { read: 'coins sold', full: 'Coinbase sold coins to repay the loan' };
  if (c.sells) return { read: 'under liquidation', full: 'the price is under the liquidation price' };
  const strike = shownUsd(c.skDebt) ? `Strike's loan is ${fmtLtvPct(c.skLtv)} of its coins' value (${LEVEL_WORD[c.skLevel]})` : 'nothing is owed on Strike';
  if (!c.hasCbLoan || !shownUsd(c.cbDebt)) {
    return { read: shownUsd(c.skDebt) ? `Strike ${fmtLtvPct(c.skLtv, 0)}` : 'no loan', full: `there is no Coinbase loan; ${strike}` };
  }
  return {
    read: `${fmtLtvPct(c.cbLtv, 0)} loan level`,
    full: `Coinbase's loan is ${fmtLtvPct(c.cbLtv)} of its coins' value (${LEVEL_WORD[c.cbLevel]}); ${strike}`,
  };
}

/** What Strike's modelled margin calls sell over the run, in the Support face's terms: the coins, the month (the first,
 *  of several), and the share its loan is brought back to — or, when the last sale took every coin behind the loan, that
 *  and what the sale left owed (v1.4; v1.5 `owedLeftWords`: the run's own words, whatever month is shown — the run may
 *  repay it later, and the Engine lamp then says nothing is owed). */
function strikeSoldText(k: NonNullable<MacroScene['planFig']['strikeSold']>, monthMs: (m: number) => number): string {
  const when = monYear(monthMs(k.firstMonth));
  if (k.months > 1) {
    const last = k.owedAfterUsd !== null ? `, the last taking every coin left and ${owedLeftWords(k.owedAfterUsd)}` : '';
    return `Strike's margin calls sell ${soldBtcText(k.btc)} over ${k.months} months, the first in ${when}${last}`;
  }
  return k.owedAfterUsd !== null
    ? `Strike's margin call sells every coin behind its loan (${soldBtcText(k.btc)}) in ${when}, ${owedLeftWords(k.owedAfterUsd)}`
    : `Strike's margin call sells ${soldBtcText(k.btc)} in ${when} to bring its loan back to ${STRIKE_BACK_TO} of its coins' value`;
}

/** Plan — does this run pay every bill and keep every coin: the whole path, whatever month is shown. Coins sold come
 *  first — Coinbase's sale, which ends the plan; then Strike's modelled margin call, which sells part of its coins as the
 *  plan goes on — then the bills nothing paid. */
export function planWords(s: Pick<MacroScene, 'planFig'>, monthMs: (m: number) => number): LampWords {
  const f = s.planFig;
  const strike = f.strikeSold !== null ? strikeSoldText(f.strikeSold, monthMs) : null;
  if (f.soldMonth !== null) {
    const when = monYear(monthMs(f.soldMonth));
    return { read: `sold ${when}`, full: `on this path Coinbase sells coins in ${when}${strike !== null ? `, and ${strike}` : ''}` };
  }
  const unpaid = f.unpaidMonths > 0
    ? `nothing pays ${fmtUSD(f.unpaidUsd)} of bills over ${plural(f.unpaidMonths, 'month')}${f.firstUnpaid !== null ? `, from ${monYear(monthMs(f.firstUnpaid))}` : ''}`
    : null;
  if (f.strikeSold !== null && strike !== null) {
    return { read: `Strike sold ${monYear(monthMs(f.strikeSold.firstMonth))}`, full: `on this path ${strike}${unpaid !== null ? `; and ${unpaid}` : ''}` };
  }
  if (unpaid !== null) return { read: `${plural(f.unpaidMonths, 'unpaid month')}`, full: `on this path ${unpaid}` };
  return { read: 'every bill paid', full: 'on this path every bill is paid and no coins are sold' };
}

export function lampWords(s: Pick<MacroScene, 'now' | 'outsideFig' | 'card' | 'soldMonth' | 'planFig'>, monthMs: (m: number) => number): Record<LampKey, LampWords> {
  return { outside: outsideWords(s), engine: engineWords(s), plan: planWords(s, monthMs) };
}

/** The board's verdict, for a screen reader: the word, and which of the three are out. */
export function boardVerdict(s: Pick<MacroScene, 'verdict' | 'out'>): string {
  const out = s.out.length > 0 ? ` Not in line: ${s.out.map((k) => LAMP_NAME[k].toLowerCase()).join(', ')}.` : '';
  return `${BOARD_NAME}: ${VERDICT_WORD[s.verdict]}.${out}`;
}
/** A lamp's button, named: the lamp and its sentence. */
export function lampLabel(k: LampKey, w: LampWords): string {
  return `${LAMP_NAME[k]}: ${w.full}.`;
}
/** The bar's first cell: the verdict and which are out — or, while a lamp is pressed, that lamp's reading over its name,
 *  in the lamp's own level (so the bar says each reading without ever changing height). */
export function boardCell(s: Pick<MacroScene, 'verdict' | 'out' | 'lamps'>, w: Record<LampKey, LampWords>, peek: LampKey | null): { word: string; sub: string; level: LampLevel } {
  return peek === null
    ? { word: VERDICT_WORD[s.verdict], sub: boardSub(s.out), level: s.verdict }
    : { word: w[peek].read, sub: LAMP_NAME[peek], level: s.lamps[peek].level };
}

// ── every month's words at once: what the status's height is kept for ─────────────────────

/** The status's words for one month, as they wrap: the chip (null: none), the headline, the line under it, and the
 *  at-support line (null: none). */
export interface SteadyText { chip: string | null; head: string; sub: string; at: string | null }
export function steadyTextOf(st: MacroStatus, at: { text: string } | null): SteadyText {
  return { chip: st.chip, head: `${st.lead}${st.head.pre}${st.head.strong}${st.head.post}`, sub: st.sub, at: at === null ? null : at.text };
}
/** The run's month in the calendar's own instants, held inside the run (what `monthWords` names a month by). */
export function monthMsOf(macro: MacroFacts['macro']): (m: number) => number {
  const ms = macro.calendar.ms;
  return (m) => ms[Math.max(0, Math.min(ms.length - 1, m))];
}
/** The month's words, built the one way: the page's and the list's (`macroSteady`). */
export function monthWords(mo: MacroMonth, monthMs: (m: number) => number, moveBringsCbWithin: boolean): {
  status: MacroStatus; atSupport: MacroLine | null; lamps: Record<LampKey, LampWords>;
} {
  return {
    status: macroStatus(mo, mo.soldMonth !== null ? monthMs(mo.soldMonth) : null),
    atSupport: macroAtSupport(mo, moveBringsCbWithin),
    lamps: lampWords(mo, monthMs),
  };
}

/**
 * EVERY month's words, each once: the status's texts, the bar's first cell (the verdict, and each lamp's reading while
 * it is pressed) and the lamps' own readings. The page measures them all at its width and keeps the status that tall
 * for the whole run, so the picture under it never moves while the plan plays, whatever a month's words wrap to — a
 * figure gaining a digit, "Today" giving way to a longer month, the at-support line leaving after a sale.
 */
export interface MacroSteady { texts: SteadyText[]; cells: { word: string; sub: string }[]; reads: string[] }
export function macroSteady(facts: MacroFacts, moveBringsCbWithin: boolean): MacroSteady {
  const planFig = macroPlanFig(facts.macro);
  const monthMs = monthMsOf(facts.macro);
  const texts = new Map<string, SteadyText>();
  const cells = new Map<string, { word: string; sub: string }>();
  const reads = new Set<string>();
  const M = macroMonth(facts, 0, planFig).months;
  for (let t = 0; t <= M; t++) {
    const mo = macroMonth(facts, t, planFig);
    const w = monthWords(mo, monthMs, moveBringsCbWithin);
    const text = steadyTextOf(w.status, w.atSupport);
    texts.set(JSON.stringify(text), text);
    for (const peek of [null, ...LAMP_ORDER]) {
      const c = boardCell(mo, w.lamps, peek);
      cells.set(`${c.word}\n${c.sub}`, { word: c.word, sub: c.sub });
    }
    for (const k of LAMP_ORDER) reads.add(w.lamps[k].read);
  }
  return { texts: [...texts.values()], cells: [...cells.values()], reads: [...reads] };
}

// ── the canvas's words ──────────────────────────────────────────────────────────────────────────────────────────

/** The plan's zones, short, for the chart's key (each the first words of its own name on the Decision face). */
export const ZONE_SHORT: Record<PolicyState, string> = {
  accumulate: 'buy', hold: 'hold', payDown: 'pay down', paused: 'paused', broken: 'broken',
};
/** The month's zone, named for the Bills tank. */
const ZONE_NAME: Record<PolicyState, string> = {
  accumulate: 'buy zone', hold: 'hold zone', payDown: 'pay-down zone', paused: 'paused', broken: 'model broken',
};
/** Why the line pays nothing in the month's zone. In the buy zone it would, had it room: the plan's two limits at support
 *  and the line's own credit decide that (the engine's `policyAvailable`), so the words name neither alone. */
const ZONE_HOLDS: Record<PolicyState, string> = {
  accumulate: 'buy zone: no room to borrow',
  hold: 'hold zone: no new debt',
  payDown: 'pay-down zone: no new debt',
  paused: 'paused below support',
  broken: 'model broken: no new debt',
};
/** At the owner's goal the plan borrows nothing (BL14), whatever the zone. */
export const BILLS_AT_GOAL = 'at your goal: no new debt';
/** Once Coinbase has sold coins on the path the line draws nothing more (the engine's rule), whatever the zone. */
export const BILLS_AFTER_SALE = 'coins sold: no new debt';

/** Who pays the month's bills, in the tank's corner: the line, or what paid in its place. */
export function billsWord(s: MacroScene): string {
  const b = s.bills;
  if (s.now) return 'Today';
  if (!shownUsd(b.monthUsd)) return 'No bills';
  if (shownUsd(b.unpaidUsd)) return 'Unpaid';
  if (b.state === 'open') return 'Line pays';
  if (b.state === 'part') return 'Line pays part';
  const cash = shownUsd(b.cashUsd);
  return cash && shownUsd(b.incomeUsd) ? 'Income + cash' : cash ? 'Cash pays' : 'Income pays';
}
/** Why: the month's zone, and what the line did in it. */
export function billsWhy(s: MacroScene): string {
  const b = s.bills;
  if (s.now) return 'the plan starts next month';
  if (s.soldMonth !== null) return BILLS_AFTER_SALE;
  if (s.zone === null) return 'no plan rule this run';
  if (!shownUsd(b.monthUsd)) return `${ZONE_NAME[s.zone]}: no bills to pay`;
  if (b.state === 'open') return `${ZONE_NAME[s.zone]}: the line pays`;
  if (b.state === 'part') return `${ZONE_NAME[s.zone]}: line pays ${fmtUSD(b.lineUsd)}`;
  return b.atGoal ? BILLS_AT_GOAL : ZONE_HOLDS[s.zone];
}
/** The same, as a sentence for a screen reader. */
function billsSentence(s: MacroScene): string {
  const b = s.bills;
  if (s.now || !shownUsd(b.monthUsd)) return '';
  if (shownUsd(b.unpaidUsd)) return ` ${fmtUSD(b.unpaidUsd)} of this month's bills go unpaid.`;
  if (b.state !== 'closed') return ` The line pays ${fmtUSD(b.lineUsd)} of this month's bills.`;
  const cash = shownUsd(b.cashUsd);
  return cash && shownUsd(b.incomeUsd) ? " Income and the cash reserve pay this month's bills."
    : cash ? " The cash reserve pays this month's bills." : " Income pays this month's bills.";
}
const COLD_WORD: Record<ValveState, string> = { open: 'Filling', part: 'Drawn on', closed: 'Steady' };

export interface MacroLabels {
  wheelTop: string;
  wheelTitle: string;
  year: string;
  /** The leg: its word, and the rest of the line; null outside the projection. */
  leg: { word: string; rest: string } | null;
  wheelFoot: string;
  /** The chart's title, and a shorter one for where the zones' key needs the room (the drawing takes the one that fits). */
  chartTitle: string;
  chartTitleShort: string;
  keySupport: string;
  keyCliff: string;
  sold: string;
  zoneKey: { zone: PolicyState; word: string }[];
  loansTitle: string;
  loansNow: string;
  cbTag: string;
  skTag: string;
  /** One name for both limits, where the plan sets them alike (their two lines are then one); else null. */
  limitsTag: string | null;
  pipeNote: string;
  bills: { name: string; state: string; line1: string; line2: string; why: string; alert: string | null };
  cold: { name: string; state: string; line1: string; line2: string };
}

const signedBtc = (b: number): string => `${b >= 0 ? '+' : '−'}${btcText(Math.abs(b))}`;

/** Everything the canvas prints, for the scene at its month. */
export function macroLabels(s: MacroScene): MacroLabels {
  const wide = s.W >= 360;
  const loanParts: string[] = [];
  if (s.loans.cbNow !== null) loanParts.push(`Coinbase ${fmtLtvPct(s.loans.cbNow, 0)}`);
  if (s.loans.skNow !== null) loanParts.push(`Strike ${fmtLtvPct(s.loans.skNow, 0)}`);
  const b = s.bills;
  const cliffNow = s.chart.cliff[s.t] ?? null;
  return {
    wheelTop: 'Top',
    wheelTitle: '4-YEAR FLYWHEEL',
    year: String(s.year),
    leg: s.cycle === null ? null : {
      word: s.cycle.rising ? 'rising' : 'descending',
      rest: ` · next ${s.cycle.nextKind === 'high' ? 'peak' : 'floor'} ${s.cycle.nextYear}`,
    },
    wheelFoot: s.now ? 'turn it to travel in time' : `${monYear(s.ms)} · ${usdK(s.price)}`,
    chartTitle: 'The plan · drag to travel',
    chartTitleShort: 'The plan · drag',
    // the key names each line, with its figure at the month shown — where the playhead crosses it
    keySupport: `support ${usdK(s.support)}`,
    keyCliff: cliffNow !== null ? `Coinbase sells below ${usdK(cliffNow)}` : 'Coinbase sells below',
    sold: 'coins sold',
    zoneKey: s.chart.zonesSeen.map((zone) => ({ zone, word: ZONE_SHORT[zone] })),
    loansTitle: wide ? 'The loans, read at support' : 'At support',
    loansNow: s.soldMonth !== null ? 'coins sold' : loanParts.length > 0 ? loanParts.join(' · ') : 'nothing owed',
    // the plan's limits, printed as the at-support line prints them (`limitText`): a held limit keeps its decimals
    cbTag: `Coinbase's limit ${limitText(s.loans.cbStop)}`,
    skTag: `Strike's limit ${limitText(s.loans.skStop)}`,
    limitsTag: limitText(s.loans.cbStop) === limitText(s.loans.skStop) ? `Both limits ${limitText(s.loans.cbStop)}` : null,
    // over the pipe, left and right as the tanks are (the drawing prints it only where it fits between the valves)
    pipeNote: 'bills paid · coins to cold',
    bills: {
      name: 'Bills',
      state: billsWord(s),
      line1: `${fmtUSD(b.monthUsd)}/mo`,
      line2: `the line so far ${usdK(b.cumLineUsd)}`,
      why: billsWhy(s),
      alert: shownUsd(b.unpaidUsd) ? `${fmtUSD(b.unpaidUsd)} unpaid` : null,
    },
    cold: {
      name: 'Cold storage',
      state: s.now ? 'Today' : COLD_WORD[s.cold.state],
      line1: btcText(s.cold.btc),
      line2: s.now ? 'held today'
        : s.cold.state === 'closed' ? 'no move this month'
          : s.cold.withMove ? `${signedBtc(s.cold.deltaBtc)} since today`
            : `${signedBtc(s.cold.deltaBtc)} this month`,
    },
  };
}

/** What the picture says to a screen reader. */
export function macroAria(s: MacroScene, pathName: string): string {
  const l = macroLabels(s);
  const leg = l.leg !== null ? ` The 4-year cycle is ${l.leg.word}.` : '';
  const k = s.strikeSale;
  // Strike's sale is said in its month whatever Coinbase did (v1.4: v1.3 dropped it in or after Coinbase's sale month)
  const loans = (s.soldMonth !== null ? ' Coinbase sold coins on this path.' : ` At support: ${l.loansNow}.`)
    + (k === null ? '' : k.owedUsd !== null
      ? ` Strike's margin call sold all ${soldBtcText(k.soldBtc)} this month, and ${owedAfterWords(k.owedUsd)}.`
      : ` Strike's margin call sold ${soldBtcText(k.soldBtc)} this month.`);
  const bills = billsSentence(s);
  return `The whole machine, at ${s.now ? 'today' : monYear(s.ms)}, on the ${pathName} path.${leg} Bitcoin is ${fmtUSD(s.price)}.${loans}${bills}`
    + ` The line has paid ${fmtUSD(s.bills.cumLineUsd)} of bills so far. Cold storage holds ${btcText(s.cold.btc)}.`;
}

// ── the player and the dials ────────────────────────────────────────────────────────────────────────────────────

export const PLAYER_LABEL = 'Player';
export function playLabel(endYear: number): string { return `Play the plan to ${endYear}`; }
export const PAUSE_LABEL = 'Pause';
export const AGAIN_LABEL = 'Play the plan again';
/** The player's word: Pause while it plays; "again" once a Play has reached the month it stops at (`macroPlayEnd`) and
 *  the month is still there; else where it goes — the year of that month, which a sale can bring years before the run's
 *  last (a month travelled to by hand is not one Play reached). */
export function playWordOf(p: { playing: boolean; atEnd: boolean; reached: boolean; endMs: number }): string {
  return p.playing ? PAUSE_LABEL : p.atEnd && p.reached ? AGAIN_LABEL : playLabel(new Date(p.endMs).getUTCFullYear());
}
export const BACK_LABEL = 'Back to today';
export const SCRUB_LABEL = 'Travel through the plan, month by month';
export const SPEED_LABEL = 'Speed';
/** Months a second, as the prototype plays — and it opens on the middle one (five years in seven and a half seconds). */
export const SPEEDS: readonly { months: number; label: string }[] = [
  { months: 4, label: '1×' }, { months: 8, label: '2×' }, { months: 16, label: '4×' },
];
export const MACRO_OPENS_SPEED = 8;
/** The player's date: the month and the price on the path. */
export function whenText(s: Pick<MacroScene, 'now' | 'ms' | 'price'>): string {
  return `${macroWhen(s)} · ${usdK(s.price)}`;
}
export const PATH_LABEL = 'Price path';
/** The window's dial (`MacroBack`), beside the path's: how soon the price gets there. */
export const BACK_ON_LABEL = 'Gets there in';
export const BACK_ON_NAME = 'How soon the price gets to its path';
export const BACK_ON_TEXT: Record<MacroBack, string> = { month: '1 month', two: '2 years', never: 'Never' };
export const YEARS_LABEL = 'How far';
export function yearsText(years: number): string { return `${years} yr`; }
export const MACRO_NOTE = 'Your saved plan, run on this path: a model, not a forecast. Nothing here is saved.';
/** A step next month this large, either way, is said over the note: the run rests on it. */
export const STEP_SAID = 0.05;
export function macroNote(run: Pick<MacroRun['run'], 'pricePath'>): string {
  const step = run.pricePath.length > 1 && run.pricePath[0] > 0 ? run.pricePath[1] / run.pricePath[0] - 1 : 0;
  if (!Number.isFinite(step) || Math.abs(step) < STEP_SAID) return MACRO_NOTE;
  return `This path has bitcoin ${Math.round(Math.abs(step) * 100)}% ${step > 0 ? 'higher' : 'lower'} next month. ${MACRO_NOTE}`;
}
