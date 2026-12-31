import { describe, it, expect } from 'vitest';
import { PLAN_POLICY_DEFAULTS } from '../../../lib/planPolicy';
import type { SafetyViewInputs } from '../../../simulation/safetyView';
import type { PlanMonthFacts } from '../../Almanac/planRun';
import { DISPLAY_DUST_BTC, ZONE_LABEL, ZONE_ORDER, strikeCallSentence, strikeCallSummary, strikeOwedAfterSale } from '../../Almanac/supportPolicyView';
import { fmtUSD, shownUsd } from '../../../utils/format';
import { btcText, engineStatus, statusText, usdK } from '../engineView';
import { MACRO_BACKS, MACRO_PATHS, macroRunOf, type MacroBack, type MacroPath } from '../macroRun';
import { macroPlanFig, macroScene, type MacroFacts, type MacroScene, type MonthCard } from '../macroScene';
import {
  AGAIN_LABEL, BACK_LABEL, BILLS_AFTER_SALE, BILLS_AT_GOAL, BOARD_NAME, BACK_ON_TEXT, LAMP_MARK, LAMP_NAME, LAMP_ORDER, MACRO_NOTE, MACRO_OPENS_SPEED, macroNote, PAUSE_LABEL, SPEEDS, VERDICT_WORD,
  ZONE_SHORT, billsWhy, billsWord, boardCell, boardSub, boardVerdict, engineViews, lampLabel, engineWords, lampWords, macroAria, macroAtSupport, macroLabels, macroStatus, macroStatusText,
  macroWhen, outsideWords, planWords, playLabel, playWordOf, whenText, yearsText, ENGINE_OPENS_ON, macroSteady, monthMsOf, monthWords, soldBtcText, steadyTextOf,
} from '../macroView';

/**
 * The Engine · Macro (BL61 step 2) — the words. ⚠ SYNTHETIC round figures — this repo is public; never a real position.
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
const safetyOf = (f: PlanMonthFacts): SafetyViewInputs => ({
  advisorActualBlocBalance: f.strikeBalance, creditLine: f.creditLine, currentBtcHeld: f.strikeCollateralBtc, btcPrice: f.price,
  strikeLiquidationLtvPct: f.strikeLiquidationLtvPct, hasCbLoan: f.cbCollateralBtc > 0 || f.cbDebt > 0, cbLoanBalance: f.cbDebt,
  cbAprPct: f.cbAprPct, cbLoanBalanceAsOf: null, cbCollateralBtc: f.cbCollateralBtc, cbLtvTriggerPct: 75,
  cbLimitAtSupport: 0.45,
});
const TODAY_CARD: MonthCard = {
  hasCbLoan: true, cbDebt: 50_000, cbLiq: 58_139.53, cbCoins: 1, cbLtv: 0.5, cbLevel: 'safe', cbLiqFrac: 0.86, drop: 0.4186,
  sells: false, tried: false, price: 100_000, sellBtc: null, skCoins: 1, skDebt: 20_000, skLtv: 0.2, skLevel: 'safe', cbAtSupport: null,
};
const factsOf = (f: PlanMonthFacts, path: MacroPath = 'floor', years = 5, over: Partial<MacroFacts> = {}): MacroFacts => ({
  safety: safetyOf(f), today: TODAY_CARD, halt: null, macro: macroRunOf(f, path, years), feed: 'live', dayChangePct: 1.23, ...over,
});
const scene = (t: number, g: Partial<PlanMonthFacts> = {}, over: Partial<MacroFacts> = {}, path: MacroPath = 'floor') => {
  const F = factsOf(plan(g), path, 5, over);
  return { s: macroScene(F, 390, t), F, ms: (m: number) => F.macro.calendar.ms[m] };
};

describe('⭐ SWITCH — Micro and Macro, in the prototype\'s words', () => {
  it('⭐ SWITCH — the two views say what they are; Macro names the run\'s last year; the Engine opens up close', () => {
    expect(engineViews(2031)).toEqual([
      { key: 'micro', name: 'Micro', sub: 'Up close · right now' },
      { key: 'macro', name: 'Macro', sub: 'Zoomed out · to 2031' },
    ]);
    expect(ENGINE_OPENS_ON).toBe('micro');
  });
});

describe('⭐ STATUS — the month\'s name, then Micro\'s own sentence', () => {
  it('⭐ ONE MONTH — today says "Today:", a travelled month its own name; the sentence is Micro\'s on the month\'s figures', () => {
    // mutation: a sentence of Macro's own; the month's name from the device's locale; the headline a month off → red
    const { s } = scene(0);
    const st = macroStatus(s, null);
    expect([st.when, st.lead], 'ONE MONTH today').toEqual(['Today', 'Today: ']);
    expect(macroStatusText(st), 'ONE MONTH today\'s sentence').toBe('Today: 41.86% buffer to the liquidation price');
    expect(statusText(st), 'ONE MONTH …is Micro\'s').toBe(statusText(engineStatus(TODAY_CARD)));
    const m14 = scene(14);
    const st14 = macroStatus(m14.s, null);
    expect(st14.when, 'ONE MONTH month 14 from Dec 2026').toBe('Feb 2028');
    expect(macroWhen(m14.s)).toBe('Feb 2028');
    expect(st14.chip, 'ONE MONTH the Dashboard\'s level word').toBe(engineStatus(m14.s.card).chip);
    expect(statusText(st14), 'ONE MONTH Micro\'s sentence on the row').toBe(statusText(engineStatus(m14.s.card)));
    expect(whenText(m14.s), 'ONE MONTH the player\'s date names the same month').toMatch(/^Feb 2028 · \$/);
    expect(macroLabels(m14.s).year, 'ONE MONTH the flywheel\'s year too').toBe('2028');
  });

  it('⭐ SOLD — from the month Coinbase sells coins on the path, the status says so, in the Engine\'s word', () => {
    const { s, F, ms } = scene(6, { cbDebt: 95_000 });
    const liq = F.macro.run.sim.liqMonth!;
    expect(s.soldMonth).toBe(liq);
    const st = macroStatus(s, ms(liq));
    expect([st.level, st.chip], 'SOLD the Dashboard\'s worst level').toEqual(['act', 'Poor']);
    expect(macroStatusText(st)).toMatch(/^[A-Z][a-z]{2} \d{4}: Coinbase sold coins in [A-Z][a-z]{2} \d{4} on this path\.$/);
    expect(macroAtSupport(s, true), 'SOLD no at-support line after a sale').toBeNull();
    expect(macroLabels(s).loansNow, 'SOLD the loan panel says it').toBe('coins sold');
    // after the sale the line draws nothing more — the engine's rule, and the tank says that, not "no room"
    expect(liq, 'SOLD premise: months after the sale').toBeLessThan(6);
    expect(F.macro.run.sim.rows.slice(liq + 1).every((r) => r.strikeDrawn === 0), 'SOLD premise: the engine draws nothing after a sale').toBe(true);
    expect(billsWhy(s), 'SOLD why the line rests').toBe(BILLS_AFTER_SALE);
    expect(BILLS_AFTER_SALE).toBe('coins sold: no new debt');
  });

  it('⭐ AT SUPPORT — the Dashboard\'s own line, on either side of the plan\'s limit, every month with a reading; the move\'s clause today only', () => {
    // mutation: "within" hidden (the line then comes and goes as the plan plays); the move's clause on a travelled month → red
    const over = { support: 60_000, ltv: 0.5, limit: 0.45, over: true, level: 'watch' as const };
    const within = { ...over, ltv: 0.4, over: false, level: 'safe' as const };
    const withCard = (c: Partial<MonthCard>, t: number) => scene(t, {}, { today: { ...TODAY_CARD, ...c } }).s;
    const now = withCard({ cbAtSupport: over }, 0);
    expect(macroAtSupport(now, false)).toEqual({ text: "If BTC were at support ($60,000): 50.0% LTV — over the plan's 45% limit", over: true, halt: null });
    expect(macroAtSupport(now, true), 'AT SUPPORT today, the move\'s clause')
      .toEqual({ text: "If BTC were at support ($60,000): 50.0% LTV — over the plan's 45% limit; this month's move brings it within", over: true, halt: null });
    expect(macroAtSupport(withCard({ cbAtSupport: within }, 0), true), 'AT SUPPORT within: said, and no move to speak of')
      .toEqual({ text: "If BTC were at support ($60,000): 40.0% LTV — within the plan's 45% limit", over: false, halt: null });
    expect(macroAtSupport(withCard({ cbAtSupport: null }, 0), true), 'AT SUPPORT no reading, no line').toBeNull();
    // a travelled month: the row's own reading, never this month's move — and a line every month there is a Coinbase loan
    let sides = 0;
    for (const t of [1, 3, 12, 30, 60]) {
      const later = scene(t).s;
      const line = macroAtSupport(later, true);
      expect(line === null, `AT SUPPORT month ${t}: a line exactly when the month has a reading`).toBe(later.card.cbAtSupport === null);
      if (line === null) continue;
      expect(line.text, 'AT SUPPORT a travelled month, no move clause').not.toContain("this month's move");
      expect(line.over).toBe(later.card.cbAtSupport!.over);
      expect(line.text).toMatch(line.over ? /— over the plan's 45% limit$/ : /— within the plan's 45% limit$/);
      sides |= line.over ? 1 : 2;
    }
    expect(sides, 'AT SUPPORT non-vacuous: a month over the limit and a month within it').toBe(3);
    // after a sale there is nothing to read
    expect(macroAtSupport({ ...now, soldMonth: 4 }, true)).toBeNull();
    // at a halt the plan's state is the line; "within … if BTC were at support" gives way to it, "over" never does
    // mutation: the comforting half kept beside a price under support; the warning dropped with it → red
    const halt = { state: 'paused' as const, rearm: 6, backSoFar: null, decides: null };
    const said = 'Today the plan is paused below support: no new debt.';
    expect(macroAtSupport({ ...withCard({ cbAtSupport: within }, 0), halt }, false)).toEqual({ text: said, over: false, halt: 'paused' });
    expect(macroAtSupport({ ...withCard({ cbAtSupport: null }, 0), halt }, false)).toEqual({ text: said, over: false, halt: 'paused' });
    expect(macroAtSupport({ ...now, halt }, false)).toEqual({ text: `If BTC were at support ($60,000): 50.0% LTV — over the plan's 45% limit. ${said}`, over: true, halt: 'paused' });
    expect(macroAtSupport({ ...now, halt: { ...halt, state: 'broken' }, soldMonth: 4 }, true), 'AT SUPPORT after a sale, neither').toBeNull();
  });
});

describe('⭐ BOARD — the lamps\' words', () => {
  it('⭐ OUTSIDE WORDS — today the day\'s move, signed, to a tenth; a typed price says so; a travelled month, the price against support', () => {
    expect(outsideWords(scene(0).s)).toEqual({ read: '+1.2% today', full: 'bitcoin is up 1.2% in 24 hours' });
    expect(outsideWords(scene(0, {}, { dayChangePct: -7.06 }).s)).toEqual({ read: '−7.1% today', full: 'bitcoin is down 7.1% in 24 hours' });
    expect(outsideWords(scene(0, {}, { feed: 'manual' }).s).read).toBe('your price');
    // Batch 1b — no price ever heard: the picture is a new plan's sample, and says so
    expect(outsideWords(scene(0, {}, { feed: 'off' }).s)).toEqual({ read: 'no price yet', full: 'no price yet: this is an example' });
    // with no day's move to say, "live" only where it is. Mutation: 'live' for one heard a while ago → red
    expect(outsideWords(scene(0, {}, { dayChangePct: null }).s).read).toBe('live');
    expect(outsideWords(scene(0, {}, { feed: 'stale', dayChangePct: null }).s)).toEqual({ read: 'not live', full: 'the price is the last one heard, not a live one' });
    // on Support the price sits on the line: "at support"; on Fair it runs over it
    const onLine = scene(12).s;
    expect(outsideWords(onLine).read, 'OUTSIDE WORDS on the Support path').toBe('at support');
    expect(outsideWords(onLine).full).toBe(`the price is at support (${ZONE_LABEL[onLine.outsideFig.zone!]})`);
    const fair = scene(12, {}, {}, 'fair').s;
    expect(outsideWords(fair).read, 'OUTSIDE WORDS on the Fair path').toBe(`${fair.outsideFig.multiple!.toFixed(1)}× support`);
    const under = { ...onLine, outsideFig: { ...onLine.outsideFig, multiple: 0.8, zone: 'paused' as const } };
    expect(outsideWords(under)).toEqual({ read: '20% under support', full: 'the price is 20% under support (Paused — below support)' });
    // today at a halt: the same words, off today's own price — the day's move only when that is the worse of the two
    const halt = { state: 'paused' as const, rearm: 6, backSoFar: null, decides: null };
    const low = { price: 45_000, cbDebt: 12_000 };
    const pct = Math.round((1 - 45_000 / scene(0, low).F.macro.run.supportPath[0]) * 100);
    expect(outsideWords(scene(0, low, { halt, dayChangePct: 0.5 }).s)).toEqual({ read: `${pct}% under support`, full: `the price is ${pct}% under support (Paused — below support)` });
    expect(outsideWords(scene(0, low, { halt, dayChangePct: -14 }).s).read).toBe('−14.0% today');
  });

  it('⭐ ENGINE WORDS — the loan level and the Dashboard\'s word for it; Strike named beside it', () => {
    expect(engineWords(scene(0).s)).toEqual({
      read: '50% loan level',
      full: "Coinbase's loan is 50.0% of its coins' value (Safe); Strike's loan is 20.0% of its coins' value (Safe)",
    });
    const none = scene(0, {}, { today: { ...TODAY_CARD, hasCbLoan: false, cbDebt: 0 } }).s;
    expect(engineWords(none)).toEqual({ read: 'Strike 20%', full: "there is no Coinbase loan; Strike's loan is 20.0% of its coins' value (Safe)" });
    const clear = scene(0, {}, { today: { ...TODAY_CARD, hasCbLoan: false, cbDebt: 0, skDebt: 0 } }).s;
    expect(engineWords(clear).read).toBe('no loan');
    expect(engineWords(scene(0, {}, { today: { ...TODAY_CARD, sells: true } }).s).read).toBe('under liquidation');
    expect(engineWords(scene(6, { cbDebt: 95_000 }).s).read).toBe('coins sold');
  });

  it('⭐ PLAN WORDS — every bill paid; or how many months go unpaid, how much and from when; or the month coins are sold', () => {
    const fine = scene(0);
    expect(planWords(fine.s, fine.ms)).toEqual({ read: 'every bill paid', full: 'on this path every bill is paid and no coins are sold' });
    const short = scene(0, { income: 0, creditLine: 1_000, strikeBalance: 0, strikeCollateralBtc: 0.2, cbDebt: 0, cbCollateralBtc: 0, coldBtc: 0 });
    const w = planWords(short.s, short.ms);
    expect(w.read).toMatch(/^\d+ unpaid months$/);
    expect(w.full).toMatch(/^on this path nothing pays \$[\d,]+ of bills over \d+ months, from [A-Z][a-z]{2} \d{4}$/);
    const sold = scene(0, { cbDebt: 95_000 });
    expect(planWords(sold.s, sold.ms).read).toMatch(/^sold [A-Z][a-z]{2} \d{4}$/);
    expect(planWords({ planFig: { unpaidUsd: 500, unpaidMonths: 1, firstUnpaid: 2, soldMonth: null, strikeSold: null } }, fine.ms).read, 'PLAN WORDS one month, singular').toBe('1 unpaid month');
  });

  it('⭐ BOARD WORDS — the verdict, which are out in words, a mark for every level; each lamp\'s button names its sentence', () => {
    expect(VERDICT_WORD).toEqual({ ok: 'Aligned', watch: 'Nearly aligned', off: 'Not aligned', liq: 'Not aligned' });
    expect([boardSub([]), boardSub(['plan']), boardSub(['outside', 'plan']), boardSub(['outside', 'engine', 'plan'])])
      .toEqual(['all three in line', 'plan out of line', 'two out of line', 'all three out of line']);
    expect(LAMP_ORDER.map((k) => LAMP_NAME[k])).toEqual(['Outside', 'Engine', 'Plan']);
    expect(new Set(Object.values(LAMP_MARK)).size, 'BOARD WORDS never colour alone: in line, a little out, out and nothing-to-read differ').toBeGreaterThanOrEqual(4);
    const { s, ms } = scene(0, {}, { dayChangePct: 7 });
    const w = lampWords(s, ms);
    expect(boardVerdict(s), 'BOARD WORDS the verdict, said').toBe(`${BOARD_NAME}: Nearly aligned. Not in line: outside.`);
    expect(boardVerdict(scene(0).s)).toBe(`${BOARD_NAME}: Aligned.`);
    expect(LAMP_ORDER.map((k) => lampLabel(k, w[k])), 'BOARD WORDS each lamp, said').toEqual([
      'Outside: bitcoin is up 7.0% in 24 hours.',
      "Engine: Coinbase's loan is 50.0% of its coins' value (Safe); Strike's loan is 20.0% of its coins' value (Safe).",
      'Plan: on this path every bill is paid and no coins are sold.',
    ]);
  });

  it('⭐ BOARD CELL — the bar\'s first cell: the verdict and which are out; a pressed lamp\'s reading over its name, in its own level', () => {
    // mutation: the pressed lamp's reading in the verdict's colour; the verdict lost while a lamp is pressed and none is → red
    const { s, ms } = scene(0, {}, { dayChangePct: 7 });
    const w = lampWords(s, ms);
    expect(boardCell(s, w, null)).toEqual({ word: 'Nearly aligned', sub: 'outside out of line', level: 'watch' });
    expect(boardCell(s, w, 'outside')).toEqual({ word: '+7.0% today', sub: 'Outside', level: 'watch' });
    expect(boardCell(s, w, 'engine')).toEqual({ word: '50% loan level', sub: 'Engine', level: 'ok' });
    expect(boardCell(s, w, 'plan')).toEqual({ word: 'every bill paid', sub: 'Plan', level: 'ok' });
    for (const k of LAMP_ORDER) expect(boardCell(s, w, k).level, `BOARD CELL ${k}: the lamp's own level`).toBe(s.lamps[k].level);
  });
});

describe('⭐ STEADY — every month\'s words, listed once, for the status to keep its height', () => {
  const RUNS: [name: string, g: Partial<PlanMonthFacts>, path: MacroPath, years: number][] = [
    ['the round loan', {}, 'floor', 5],
    ['the round loan on the cycle, twenty years', {}, 'fourYear', 20],
    ['coins sold on the path', { cbDebt: 95_000 }, 'floor', 5],
    ['unpaid bills', { income: 0, creditLine: 1_000 }, 'floor', 5],
    ['no Coinbase loan', { cbDebt: 0, cbCollateralBtc: 0 }, 'fair', 10],
    ['nothing anywhere', { cbDebt: 0, cbCollateralBtc: 0, strikeBalance: 0, strikeCollateralBtc: 0, coldBtc: 0, creditLine: 0 }, 'floor', 5],
  ];
  it('⭐ STEADY LIST — whatever the page shows at any month, with any lamp pressed, is in the list: the status\'s four texts, the bar\'s first cell, each lamp\'s reading', () => {
    // mutation: the list built from a month's part of its own, or without the pressed lamps' readings, or one month short
    // (the status is then not kept tall enough for a month the page does show, and the picture moves) → red
    for (const [name, g, path, years] of RUNS) {
      for (const moves of [false, true]) {
        const F = factsOf(plan(g), path, years);
        const list = macroSteady(F, moves);
        const texts = new Set(list.texts.map((t) => JSON.stringify(t)));
        const cells = new Set(list.cells.map((c) => `${c.word}|${c.sub}`));
        const reads = new Set(list.reads);
        const M = F.macro.run.sim.rows.length - 1;
        expect(M, `STEADY LIST ${name}: the run's length`).toBe(years * 12);
        for (let t = 0; t <= M; t++) {
          // as the page builds them: the whole scene, at a width, then the month's words
          const s = macroScene(F, 390 + (t % 3) * 150, t);
          const w = monthWords(s, monthMsOf(F.macro), moves);
          expect(w.status, `STEADY LIST ${name} month ${t}: the page's status is macroStatus's`).toEqual(macroStatus(s, s.soldMonth !== null ? F.macro.calendar.ms[s.soldMonth] : null));
          expect(w.atSupport, `STEADY LIST ${name} month ${t}: …and its at-support line`).toEqual(macroAtSupport(s, moves));
          expect(texts.has(JSON.stringify(steadyTextOf(w.status, w.atSupport))), `STEADY LIST ${name} month ${t}: the status's texts are listed`).toBe(true);
          for (const peek of [null, ...LAMP_ORDER]) {
            const c = boardCell(s, w.lamps, peek);
            expect(cells.has(`${c.word}|${c.sub}`), `STEADY LIST ${name} month ${t}, ${peek ?? 'no lamp'} pressed: "${c.word}" over "${c.sub}" is listed`).toBe(true);
          }
          for (const k of LAMP_ORDER) expect(reads.has(w.lamps[k].read), `STEADY LIST ${name} month ${t}: ${k}'s reading is listed`).toBe(true);
        }
        // each once
        expect(texts.size, `STEADY LIST ${name}: no text twice`).toBe(list.texts.length);
        expect(cells.size, `STEADY LIST ${name}: no cell twice`).toBe(list.cells.length);
        expect(reads.size, `STEADY LIST ${name}: no reading twice`).toBe(list.reads.length);
      }
    }
  });

  it('⭐ STEADY TEXT — a month\'s texts as they wrap: the headline whole, the chip and the at-support line only where the month has them', () => {
    const F = factsOf(plan({ cbDebt: 95_000 }), 'floor', 5, { today: { ...TODAY_CARD, cbAtSupport: { support: 60_000, ltv: 0.9, limit: 0.45, over: true, level: 'watch' } } });
    const list = macroSteady(F, true);
    const today = list.texts.find((t) => t.head.startsWith('Today: '))!;
    expect(today.head, 'STEADY TEXT today\'s headline, whole').toBe('Today: 41.86% buffer to the liquidation price');
    expect(today.at, 'STEADY TEXT today\'s at-support line, with the move\'s clause').toMatch(/over the plan's 45% limit; this month's move brings it within$/);
    expect(today.chip).toBe('Safe');
    // premise: this run has a sale, so some months have no at-support line — and the list holds both kinds
    expect(F.macro.run.sim.liqMonth, 'STEADY TEXT premise: coins are sold on this path').not.toBeNull();
    const sold = list.texts.filter((t) => /sold coins/.test(t.head));
    expect(sold.length, 'STEADY TEXT the months after the sale').toBeGreaterThan(0);
    for (const t of sold) expect(t.at, 'STEADY TEXT after a sale there is no at-support line').toBeNull();
    expect(list.texts.some((t) => t.at !== null), 'STEADY TEXT …and before it there is').toBe(true);
    // no loan at all: no chip, and the headline stands first
    const none = macroSteady(factsOf(plan({ cbDebt: 0, cbCollateralBtc: 0, strikeBalance: 0, strikeCollateralBtc: 0, coldBtc: 0, creditLine: 0 }), 'floor', 5, {
      today: { ...TODAY_CARD, hasCbLoan: false, cbDebt: 0, cbCoins: 0, cbLiq: 0, cbLtv: 0, drop: null, skCoins: 0, skDebt: 0, skLtv: 0 },
    }), false);
    expect(steadyTextOf({ when: 'Today', lead: 'Today: ', level: null, chip: null, head: { pre: 'a', strong: 'b', post: 'c' }, sub: 'd' }, null))
      .toEqual({ chip: null, head: 'Today: abc', sub: 'd', at: null });
    // every month has its own name in its headline, so each month's texts are listed (and no two the same)
    expect(none.texts.length, 'STEADY TEXT one for each month of the run').toBe(61);
    expect(none.texts.every((t) => t.chip === null && t.at === null), 'STEADY TEXT with nothing owed: no chip, no at-support line, any month').toBe(true);
  });
});

describe('⭐ CANVAS WORDS — what the picture prints', () => {
  it('⭐ LABELS — the flywheel, the chart, the loans at support and the two tanks, in the app\'s own words', () => {
    // mutation: a dollar printed by the drawing; the cycle in other words than the Clocks'; "cycle-low" for support → red
    const now = macroLabels(scene(0).s);
    expect([now.wheelTitle, now.wheelTop, now.year, now.wheelFoot]).toEqual(['4-YEAR FLYWHEEL', 'Top', '2026', 'turn it to travel in time']);
    expect(now.leg, 'LABELS the Clocks\' words: rising toward a peak').toEqual({ word: 'rising', rest: ' · next peak 2029' });
    // the chart's key names each line with its figure at the month shown: today's support, and the status's own price
    expect([now.keySupport, now.keyCliff, now.loansTitle], 'LABELS the key, with the month\'s figures')
      .toEqual([`support ${usdK(scene(0).s.support)}`, 'Coinbase sells below $58.1K', 'The loans, read at support']);
    expect(usdK(scene(0).s.chart.cliff[0]!), 'LABELS …the cliff the chart draws at that month').toBe('$58.1K');
    expect([now.cbTag, now.skTag, now.limitsTag], 'LABELS the plan\'s limits, each named').toEqual(["Coinbase's limit 45%", "Strike's limit 50%", null]);
    // …printed as the at-support line prints the limit (a held limit keeps its decimals), and named once where they are alike
    const base0 = scene(0).s;
    const held = macroLabels({ ...base0, loans: { ...base0.loans, cbStop: 0.4247, skStop: 0.455 } });
    expect([held.cbTag, held.skTag, held.limitsTag], 'LABELS a held limit').toEqual(["Coinbase's limit 42.47%", "Strike's limit 45.5%", null]);
    const alike = macroLabels(scene(0, { plan: { ...PLAN_POLICY_DEFAULTS, cbStopAtSupportPct: 45, strikeStopAtSupportPct: 45 } }).s);
    expect(alike.limitsTag, 'LABELS both limits alike: one name for the one line').toBe('Both limits 45%');
    expect(macroAtSupport(scene(3).s, false)?.text ?? '', 'LABELS …the same figure the at-support line prints, a month on').toMatch(/the plan's 45% limit$/);
    expect(now.bills, 'LABELS today, nothing flows yet').toMatchObject({ name: 'Bills', state: 'Today', line1: '$4,000/mo', why: 'the plan starts next month', alert: null });
    expect(now.cold).toMatchObject({ name: 'Cold storage', state: 'Today', line2: 'held today' });
    const later = scene(20);
    const l = macroLabels(later.s);
    expect(l.wheelFoot, 'LABELS a travelled month: its name and the path\'s price').toMatch(/^Aug 2028 · \$[\d.,]+[KM]?$/);
    expect(l.loansNow).toMatch(/^(Coinbase \d+%)?( · )?(Strike \d+%)?$|^nothing owed$/);
    expect(l.zoneKey.map((k) => k.word), 'LABELS the key names only the zones this run has').toEqual(later.s.chart.zonesSeen.map((z) => ZONE_SHORT[z]));
    expect(Object.keys(ZONE_SHORT).sort(), 'LABELS a short word for every zone').toEqual([...ZONE_ORDER].sort());
    expect(l.keySupport, 'LABELS a travelled month: its own support').toBe(`support ${usdK(later.s.support)}`);
    expect(l.keyCliff).toBe(later.s.chart.cliff[20] !== null ? `Coinbase sells below ${usdK(later.s.chart.cliff[20]!)}` : 'Coinbase sells below');
    // a month with no Coinbase loan has no such price: the line keeps its name and prints no figure
    let bare = 0;
    for (const g of [{ cbDebt: 0, cbCollateralBtc: 0 }, { cbDebt: 0, cbCollateralBtc: 0, strikeBalance: 0, creditLine: 0 }, { cbDebt: 95_000 }]) {
      for (const t of [0, 1, 6, 30]) {
        const sc = scene(t, g).s;
        const cliff = sc.chart.cliff[t];
        expect(macroLabels(sc).keyCliff, 'LABELS the figure is the chart\'s own at that month, or none')
          .toBe(cliff !== null ? `Coinbase sells below ${usdK(cliff)}` : 'Coinbase sells below');
        if (cliff === null) bare++;
      }
    }
    expect(bare, 'LABELS non-vacuous: months with no cliff').toBeGreaterThan(0);
    // two titles for the chart (the drawing takes the one that fits beside the zones' key), one note over the pipe
    expect([now.chartTitle, now.chartTitleShort, now.pipeNote]).toEqual(['The plan · drag to travel', 'The plan · drag', 'bills paid · coins to cold']);
    // a narrow canvas: the loans' title shortens
    expect(macroLabels(macroScene(scene(0).F, 300, 0)).loansTitle).toBe('At support');
  });

  it('⭐ TANK WORDS — who pays the bills: the line, or what paid in its place; why the line rests; a bill nothing pays, in red', () => {
    // mutation: "the line pays" on a month it paid nothing; "Income pays" on a month the cash reserve paid → red
    const base = scene(5).s;
    const none = { lineUsd: 0, incomeUsd: 0, cashUsd: 0, unpaidUsd: 0, atGoal: false };
    const bills = (b: Partial<typeof base.bills>, zone: typeof base.zone = 'accumulate') =>
      macroLabels({ ...base, zone, bills: { ...base.bills, monthUsd: 4_000, ...none, ...b } }).bills;
    expect(bills({ state: 'open', lineUsd: 4_000, cumLineUsd: 20_000 }))
      .toEqual({ name: 'Bills', state: 'Line pays', line1: '$4,000/mo', line2: 'the line so far $20.0K', why: 'buy zone: the line pays', alert: null });
    expect(bills({ state: 'part', lineUsd: 1_500, incomeUsd: 2_500 }), 'TANK WORDS the line pays what it can: the month\'s bill stays the big figure')
      .toMatchObject({ state: 'Line pays part', line1: '$4,000/mo', why: 'buy zone: line pays $1,500', alert: null });
    // the line pays nothing: who paid in its place, and why the line rests — never "the line pays"
    expect(bills({ state: 'closed', incomeUsd: 4_000 }), 'TANK WORDS the buy zone, but no room under the limits or on the line')
      .toMatchObject({ state: 'Income pays', line1: '$4,000/mo', why: 'buy zone: no room to borrow' });
    expect(bills({ state: 'closed', incomeUsd: 4_000, atGoal: true }).why, 'TANK WORDS at the goal the plan borrows nothing (BL14)').toBe(BILLS_AT_GOAL);
    expect(BILLS_AT_GOAL).toBe('at your goal: no new debt');
    expect(bills({ state: 'closed', incomeUsd: 4_000 }, 'hold')).toMatchObject({ state: 'Income pays', why: 'hold zone: no new debt' });
    expect(bills({ state: 'closed', incomeUsd: 4_000 }, 'payDown').why).toBe('pay-down zone: no new debt');
    expect(bills({ state: 'closed', incomeUsd: 4_000 }, 'paused').why).toBe('paused below support');
    expect(bills({ state: 'closed', cashUsd: 4_000 }, 'paused').state, 'TANK WORDS the cash reserve paid, not income').toBe('Cash pays');
    expect(bills({ state: 'closed', incomeUsd: 1_000, cashUsd: 3_000 }, 'paused').state).toBe('Income + cash');
    expect(bills({ state: 'closed', incomeUsd: 1_500, unpaidUsd: 2_500 }, 'broken')).toMatchObject({ state: 'Unpaid', alert: '$2,500 unpaid', why: 'model broken: no new debt' });
    expect(bills({ state: 'closed', monthUsd: 0 }).state, 'TANK WORDS no bills, nobody pays').toBe('No bills');
    // mutation: a month with no bills read by its zone ("buy zone: no room to borrow" — the line had room) → red
    expect(bills({ state: 'closed', monthUsd: 0 }).why, 'TANK WORDS no bills: nothing to pay, not "no room"').toBe('buy zone: no bills to pay');
    const noBills = factsOf(plan({ expenses: 0 }));
    let said = 0;
    for (let t = 1; t <= 60; t++) {
      const why = billsWhy(macroScene(noBills, 390, t));
      expect(why, `TANK WORDS a run with no bills, month ${t}`).not.toMatch(/no room|pays/);
      if (why.endsWith(': no bills to pay')) said++;
    }
    expect(said, 'TANK WORDS non-vacuous: a run with no bills says so').toBeGreaterThan(30);
    expect(bills({ state: 'open', lineUsd: 4_000 }, null).why, 'TANK WORDS a run with no plan rule').toBe('no plan rule this run');
    for (const z of ZONE_ORDER) {
      expect(bills({ state: 'closed', incomeUsd: 4_000 }, z).why, `TANK WORDS ${z}: a resting line never "pays"`).not.toMatch(/pays/);
      expect(bills({ state: 'open', lineUsd: 4_000 }, z).why, `TANK WORDS ${z}: a paying line says so`).toMatch(/: the line pays$/);
    }
    expect(billsWord({ ...base, now: true }), 'TANK WORDS today, nothing flows yet').toBe('Today');
    expect(billsWhy({ ...base, now: true })).toBe('the plan starts next month');
    const cold = (c: Partial<typeof base.cold>) => macroLabels({ ...base, cold: { ...base.cold, ...c } }).cold;
    expect(cold({ state: 'open', btc: 0.75, deltaBtc: 0.25 })).toEqual({ name: 'Cold storage', state: 'Filling', line1: '₿0.750', line2: '+₿0.250 this month' });
    expect(cold({ state: 'part', btc: 0.25, deltaBtc: -0.25 })).toMatchObject({ state: 'Drawn on', line2: '−₿0.250 this month' });
    expect(cold({ state: 'closed', deltaBtc: 0 })).toMatchObject({ state: 'Steady', line2: 'no move this month' });
    // v1.4 (Claude Code's M4): short enough to read on a phone — "…, with this month's move" drew at 6 px at 320
    expect(cold({ state: 'open', btc: 1.25, deltaBtc: 1.25, withMove: true }).line2, 'TANK WORDS month 1 holds today\'s move').toBe('+₿1.250 since today');
  });

  it('⭐ COLD MOVE — on a run that opens after this month\'s move, month 1\'s coins into cold count from today: the move is said as today\'s', () => {
    // mutation: month 1 saying today's move as its own ("+₿1.212 this month") → red
    const F = factsOf(plan({ cbCollateralBtc: 4, cbDebt: 50_000, strikeBalance: 20_000, strikeCollateralBtc: 1, coldBtc: 0 }));
    const run = F.macro.run;
    expect([run.seedFromMove, run.sim.rows[0].coldBtc > 0.5], 'COLD MOVE premise: the run opens after a move that sends coins to cold').toEqual([true, true]);
    const s1 = macroScene(F, 390, 1);
    expect([s1.cold.withMove, s1.cold.deltaBtc > 0.5], 'COLD MOVE month 1 holds the move').toEqual([true, true]);
    expect(macroLabels(s1).cold.line2).toBe(`+${btcText(s1.cold.deltaBtc)} since today`);
    for (let t = 2; t <= 60; t++) {
      const s = macroScene(F, 390, t);
      expect([s.cold.withMove, /since today/.test(macroLabels(s).cold.line2)], `COLD MOVE month ${t}: its own move`).toEqual([false, false]);
    }
    // a run with no move this month: month 1's move is its own
    const G = factsOf(plan());
    const g1 = macroScene(G, 390, 1);
    expect(G.macro.run.seedFromMove && Math.abs(G.macro.run.sim.rows[0].coldBtc - 0.5) >= 1e-8, 'COLD MOVE premise: no move to cold here').toBe(false);
    expect(g1.cold.withMove).toBe(false);
  });

  it('⭐ ARIA — the picture, said whole: the month, the path, the cycle, the price, the loans at support, the bills and cold storage', () => {
    const now = macroAria(scene(0).s, 'Support');
    expect(now).toMatch(/^The whole machine, at today, on the Support path\. The 4-year cycle is rising\. Bitcoin is \$100,000\. At support: .+\. The line has paid \$0 of bills so far\. Cold storage holds ₿[\d.]+\.$/);
    const later = macroAria(scene(20, {}, {}, 'fourYear').s, '4-yr cycle');
    expect(later).toMatch(/^The whole machine, at Aug 2028, on the 4-yr cycle path\./);
    // who paid, as the tank says it
    const base = scene(5).s;
    const said = (b: Partial<typeof base.bills>): string =>
      macroAria({ ...base, bills: { ...base.bills, monthUsd: 4_000, lineUsd: 0, incomeUsd: 0, cashUsd: 0, unpaidUsd: 0, ...b } }, 'Support');
    expect(said({ state: 'open', lineUsd: 4_000 })).toContain(" The line pays $4,000 of this month's bills.");
    expect(said({ state: 'part', lineUsd: 1_500, incomeUsd: 2_500 })).toContain(" The line pays $1,500 of this month's bills.");
    expect(said({ state: 'closed', incomeUsd: 4_000 })).toContain(" Income pays this month's bills.");
    expect(said({ state: 'closed', cashUsd: 4_000 })).toContain(" The cash reserve pays this month's bills.");
    expect(said({ state: 'closed', incomeUsd: 1_000, cashUsd: 3_000 })).toContain(" Income and the cash reserve pay this month's bills.");
    expect(said({ state: 'closed', incomeUsd: 1_000, unpaidUsd: 3_000 })).toContain(" $3,000 of this month's bills go unpaid.");
    expect(said({ state: 'closed', monthUsd: 0 }), 'ARIA no bills, no sentence about them').not.toMatch(/this month's bills/);
  });
});

describe('⭐ PLAYER — the player\'s words', () => {
  it('⭐ PLAYER — Play names where it goes; the date is the month and the path\'s price; three speeds; nothing promised', () => {
    expect([playLabel(2031), PAUSE_LABEL, AGAIN_LABEL, BACK_LABEL]).toEqual(['Play the plan to 2031', 'Pause', 'Play the plan again', 'Back to today']);
    // mutations: Play naming the run's last year where a sale stops it years before → red; "again" at a month a hand took
    // it to, never played → red
    const y = (year: number): number => Date.UTC(year, 10, 1);
    expect(playWordOf({ playing: true, atEnd: false, reached: false, endMs: y(2031) }), 'PLAYER while it plays').toBe('Pause');
    expect(playWordOf({ playing: false, atEnd: false, reached: false, endMs: y(2031) }), 'PLAYER where it goes').toBe('Play the plan to 2031');
    expect(playWordOf({ playing: false, atEnd: false, reached: false, endMs: y(2026) }), 'PLAYER a sale stops it in 2026').toBe('Play the plan to 2026');
    expect(playWordOf({ playing: false, atEnd: true, reached: true, endMs: y(2031) }), 'PLAYER a Play reached the stop').toBe('Play the plan again');
    expect(playWordOf({ playing: false, atEnd: true, reached: false, endMs: y(2026) }), 'PLAYER a hand took it there: where Play goes').toBe('Play the plan to 2026');
    expect(playWordOf({ playing: false, atEnd: false, reached: true, endMs: y(2031) }), 'PLAYER moved off the stop').toBe('Play the plan to 2031');
    expect(whenText(scene(0).s)).toBe('Today · $100K');
    expect(SPEEDS).toEqual([{ months: 4, label: '1×' }, { months: 8, label: '2×' }, { months: 16, label: '4×' }]);
    expect(SPEEDS.map((v) => v.months), 'PLAYER it opens on one of its speeds: the prototype\'s 2×').toContain(MACRO_OPENS_SPEED);
    expect(MACRO_OPENS_SPEED).toBe(8);
    expect([5, 10, 20].map(yearsText)).toEqual(['5 yr', '10 yr', '20 yr']);
    expect(MACRO_NOTE).toMatch(/a model, not a forecast/);
    expect(MACRO_BACKS.map((b) => BACK_ON_TEXT[b])).toEqual(['1 month', '2 years', 'Never']);
    // a step next month the run rests on is said, either way; a small one isn't. Mutation: the note silent on +51% → red
    const F = (price: number, back: MacroBack) => macroNote(macroRunOf(plan({ price }), 'floor', 5, back).run);
    const S1 = macroRunOf(plan(), 'floor', 5, 'month').run.pricePath[1];
    expect(F(S1 / 1.51, 'month')).toBe(`This path has bitcoin 51% higher next month. ${MACRO_NOTE}`);
    expect(F(S1 / 0.6, 'month')).toBe(`This path has bitcoin 40% lower next month. ${MACRO_NOTE}`);
    expect([F(S1 / 1.51, 'two'), F(S1 / 1.04, 'month'), F(S1 / 1.51, 'never')], 'PLAYER no step to speak of').toEqual([MACRO_NOTE, MACRO_NOTE, MACRO_NOTE]);
    expect(MACRO_NOTE, 'PLAYER never a promise').not.toMatch(/\b(safe|guaranteed|will|should|recommend|best)\b/i);
  });
});

describe('⭐ STRIKE WORDS — Strike\'s modelled margin call, said where it sells', () => {
  /** A sale's coins printed as nothing — "sold ₿0.000", "sells ₿0.000", "(₿0.000)" (cold storage may well hold ₿0.000). */
  const ZERO_SALE = /(sold|sold all|sells?) ₿0\.000(?!\d)|its loan \(₿0\.000\)/;
  // ⚠ synthetic round figures: a Strike loan half its coins' value today, with income that buys no new collateral — the
  // Support path's first month calls it
  const SELLS: Partial<PlanMonthFacts> = {
    strikeBalance: 25_000, strikeCollateralBtc: 0.5, creditLine: 40_000, income: 4_000, expenses: 3_500, cbAprPct: 10, coldBtc: 0,
  };

  it('⭐ STRIKE WORDS — the Plan lamp names the sale at every month, never "no coins are sold"; its month\'s status and the picture say it; the month after reads as before', () => {
    // mutations: the lamp's all-clear over a run Strike's call sells in → red; the sale's month read as any other → red
    const F = factsOf(plan(SELLS));
    const ms = (m: number): number => F.macro.calendar.ms[m];
    const s1 = macroScene(F, 390, 1);
    const k = s1.planFig.strikeSold!;
    expect(k, 'STRIKE WORDS premise: one month of sales, month 1').toMatchObject({ firstMonth: 1, months: 1 });
    expect(s1.strikeSale?.soldBtc, 'STRIKE WORDS premise: month 1 is the sale').toBe(k.btc);
    const lamp = { read: 'Strike sold Jan 2027', full: `on this path Strike's margin call sells ${btcText(k.btc)} in Jan 2027 to bring its loan back to 65% of its coins' value` };
    for (const t of [0, 1, 2, 60]) expect(planWords(macroScene(F, 390, t), ms), `STRIKE WORDS the lamp, month ${t}`).toEqual(lamp);
    const st = macroStatus(s1, null);
    // v1.4 (Claude Code's M2): the chip and the headline are Coinbase's own — the Dashboard's level for Coinbase, which
    // Strike's sale does not move — and the sale is the second line (mutation: the chip "Poor" in the sale's month → red)
    const own = engineStatus(s1.card);
    expect(own.level, 'STRIKE WORDS premise: the Dashboard calls Coinbase Safe that month').toBe('safe');
    expect(st, 'STRIKE WORDS the sale\'s month').toEqual({
      when: 'Jan 2027', lead: 'Jan 2027: ', ...own,
      sub: `Strike's margin call sold ${btcText(k.btc)} this month, to bring its loan back to 65% of its coins' value.`,
    });
    expect(monthWords(s1, ms, false).status, 'STRIKE WORDS the page\'s status is the same').toEqual(st);
    expect(macroAria(s1, 'Support'), 'STRIKE WORDS the picture says it').toContain(` Strike's margin call sold ${btcText(k.btc)} this month.`);
    const s2 = macroScene(F, 390, 2);
    expect(macroStatus(s2, null), 'STRIKE WORDS the month after: Micro\'s sentence again').toEqual({ when: 'Feb 2027', lead: 'Feb 2027: ', ...engineStatus(s2.card) });
    expect(macroAria(s2, 'Support')).not.toContain("Strike's margin call");
    // the words the status keeps its height for hold the sale's month
    expect(macroSteady(F, false).texts).toContainEqual(steadyTextOf(st, macroAtSupport(s1, false)));
    // with no Coinbase loan there is no Coinbase reading: the sale is the headline, with no chip (v1.4)
    const G = factsOf(plan({ ...SELLS, cbDebt: 0, cbCollateralBtc: 0 }));
    const g1 = macroScene(G, 390, 1);
    const sg = macroStatus(g1, null);
    expect([engineStatus(g1.card).level, g1.strikeSale !== null], 'STRIKE WORDS premise: no Coinbase reading; month 1 sells').toEqual([null, true]);
    expect(sg).toEqual({
      when: 'Jan 2027', lead: 'Jan 2027: ', level: null, chip: null,
      head: { pre: "Strike's margin call ", strong: `sold ${btcText(g1.strikeSale!.soldBtc)}`, post: ' on this path.' },
      sub: "Its loan reached its margin call, and the sale brought it back to 65% of the coins' value.",
    });
    expect(macroStatusText(macroStatus(macroScene(G, 390, 2), null)), 'STRIKE WORDS the month after: Micro\'s sentence (v1.4, Claude Code\'s M1)')
      .toBe('Feb 2027: There is no Coinbase loan, so Coinbase can sell nothing.');
  });

  it('⭐ STRIKE WORDS — several months of sales; with Coinbase\'s sale; with bills nothing pays: each said, none "no coins are sold"', () => {
    const { ms } = scene(0);
    const fig = (over: Partial<MacroScene['planFig']>): Pick<MacroScene, 'planFig'> => ({
      planFig: { unpaidUsd: 0, unpaidMonths: 0, firstUnpaid: null, soldMonth: null, strikeSold: { firstMonth: 3, months: 1, btc: 0.25, owedAfterUsd: null }, ...over },
    });
    const one = "Strike's margin call sells ₿0.250 in Mar 2027 to bring its loan back to 65% of its coins' value";
    const words = [
      planWords(fig({}), ms),
      planWords(fig({ strikeSold: { firstMonth: 3, months: 3, btc: 0.4, owedAfterUsd: null } }), ms),
      planWords(fig({ soldMonth: 7 }), ms),
      planWords(fig({ unpaidUsd: 1_000, unpaidMonths: 2, firstUnpaid: 4 }), ms),
    ];
    expect(words).toEqual([
      { read: 'Strike sold Mar 2027', full: `on this path ${one}` },
      { read: 'Strike sold Mar 2027', full: "on this path Strike's margin calls sell ₿0.400 over 3 months, the first in Mar 2027" },
      { read: 'sold Jul 2027', full: `on this path Coinbase sells coins in Jul 2027, and ${one}` },
      { read: 'Strike sold Mar 2027', full: `on this path ${one}; and nothing pays $1,000 of bills over 2 months, from Apr 2027` },
    ]);
    for (const w of words) expect(w.full).not.toMatch(/no coins are sold|every bill is paid/);
    // v1.4 (Claude Code's M3): a sale that took every coin behind the loan says so, and what is still owed — never "back
    // to 65%"; in several months, the last one's (mutation: the 65% sentence over a loan left on no coins → red)
    const every = [
      planWords(fig({ strikeSold: { firstMonth: 3, months: 1, btc: 0.5, owedAfterUsd: 600 } }), ms).full,
      planWords(fig({ strikeSold: { firstMonth: 3, months: 3, btc: 0.6, owedAfterUsd: 600 } }), ms).full,
      planWords(fig({ strikeSold: { firstMonth: 3, months: 1, btc: 0.5, owedAfterUsd: 0 } }), ms).full,
    ];
    expect(every).toEqual([
      "on this path Strike's margin call sells every coin behind its loan (₿0.500) in Mar 2027, leaving $600 owed",
      "on this path Strike's margin calls sell ₿0.600 over 3 months, the first in Mar 2027, the last taking every coin left and leaving $600 owed",
      "on this path Strike's margin call sells every coin behind its loan (₿0.500) in Mar 2027, leaving nothing owed",
    ]);
    for (const w of every) expect(w).not.toMatch(/65%/);
  });

  it('⭐ STRIKE MONTH — the sale\'s month whole: what went in first, what it sold, and — every coin gone — what is still owed', () => {
    // mutations (v1.4, Claude Code's M3, m1, m2): the cure's cash or cold unnamed → red; "back to 65%" over every coin → red;
    // Strike's sale unsaid in or after Coinbase's sale month → red
    const base = scene(5).s;
    const at = (k: MacroScene['strikeSale'], soldMonth: number | null = null) => {
      const s = { ...base, strikeSale: k, soldMonth };
      const st = macroStatus(s, soldMonth === null ? null : base.ms);
      return { st, aria: macroAria(s, 'Support') };
    };
    const own = engineStatus(base.card);
    expect(own.level, 'STRIKE MONTH premise: a Coinbase reading').not.toBeNull();
    const k = { soldBtc: 0.07, cashUsd: 3_500, coldBtc: 0, owedUsd: null };
    expect(at(k).st.sub).toBe("Strike's margin call took $3,500 from the cash reserve, then sold ₿0.070 this month, to bring its loan back to 65% of its coins' value.");
    expect(at({ ...k, coldBtc: 0.02 }).st.sub).toBe("Strike's margin call took $3,500 from the cash reserve and ₿0.020 from cold storage, then sold ₿0.070 this month, to bring its loan back to 65% of its coins' value.");
    expect(at({ ...k, cashUsd: 0, coldBtc: 0.02 }).st.sub).toBe("Strike's margin call took ₿0.020 from cold storage, then sold ₿0.070 this month, to bring its loan back to 65% of its coins' value.");
    const all = { soldBtc: 0.5, cashUsd: 0, coldBtc: 0, owedUsd: 608 };
    expect(at(all).st.sub).toBe("Strike's margin call sold all ₿0.500 this month — every coin behind its loan — and $608 is still owed.");
    expect(at({ ...all, owedUsd: 0 }).st.sub).toBe("Strike's margin call sold all ₿0.500 this month — every coin behind its loan — and nothing more is owed.");
    expect(at(all).aria).toContain(" Strike's margin call sold all ₿0.500 this month, and $608 is still owed.");
    for (const x of [k, all]) expect([at(x).st.level, at(x).st.chip, at(x).st.head], 'STRIKE MONTH the chip and headline stay Coinbase\'s').toEqual([own.level, own.chip, own.head]);
    // in or after Coinbase's sale month: Coinbase's sale heads it, and Strike's is said too — in the status and the picture
    const cb = at(k, 3);
    expect(macroStatusText(cb.st)).toMatch(/: Coinbase sold coins in .+ on this path\.$/);
    expect(cb.st.sub).toBe("The price fell to the liquidation price that month, and Coinbase sold coins to repay the loan. Strike's margin call took $3,500 from the cash reserve, then sold ₿0.070 this month, to bring its loan back to 65% of its coins' value.");
    expect(cb.aria).toContain(" Coinbase sold coins on this path. Strike's margin call sold ₿0.070 this month.");
    expect(at(null, 3).aria, 'STRIKE MONTH no sale, none said').not.toContain("Strike's margin call");
    // with no Coinbase reading, the sale heads the status, with no chip
    const none = (x: NonNullable<MacroScene['strikeSale']>) => macroStatus({ ...base, card: { ...base.card, hasCbLoan: false }, strikeSale: x, soldMonth: null }, null);
    expect(none(all)).toMatchObject({ level: null, chip: null, sub: "Its loan had reached its coins' value, so the sale took every coin behind it, and $608 is still owed." });
    expect(macroStatusText(none(all))).toMatch(/: Strike's margin call sold all ₿0\.500 on this path\.$/);
    expect(none(k).sub).toBe("Its loan reached its margin call: $3,500 from the cash reserve went in first, and the sale brought it back to 65% of the coins' value.");
  });

  it('⭐ SLIVER — a sale under the display floor is never "sold ₿0.000": its coins to five places, then eight; a run that sells one says it so', () => {
    // mutations (v1.5, Claude Code's m1): a sale's coins through Micro's 3 dp → "₿0.000" → red; the floor left out of one
    // sentence (the status, its second line, the aria, the lamp) → red
    expect(["Strike's margin call sold ₿0.000 this month.", 'sold all ₿0.000 on', 'call sells ₿0.000 in', 'calls sell ₿0.000 over', 'behind its loan (₿0.000) in'].every((x) => ZERO_SALE.test(x)), 'SLIVER premise: the pattern reads every sale sentence').toBe(true);
    expect(ZERO_SALE.test('sold ₿0.00016 this month. Cold storage holds ₿0.000.'), 'SLIVER premise: …and no other figure').toBe(false);
    expect([0.5, 12.3456, 0.0005, 0.00049, 0.00016, 0.000061, 0.0000004, 1e-10].map(soldBtcText))
      .toEqual(['₿0.500', '₿12.35', '₿0.001', '₿0.00049', '₿0.00016', '₿0.00006', '₿0.00000040', 'under ₿0.00000001']);
    const base = scene(5).s;
    const k = { soldBtc: 0.00016, cashUsd: 3_500, coldBtc: 0, owedUsd: null };
    const s = { ...base, strikeSale: k, soldMonth: null };
    expect(macroStatus(s, null).sub).toBe("Strike's margin call took $3,500 from the cash reserve, then sold ₿0.00016 this month, to bring its loan back to 65% of its coins' value.");
    expect(macroAria(s, 'Support')).toContain(" Strike's margin call sold ₿0.00016 this month.");
    const none = macroStatus({ ...s, card: { ...base.card, hasCbLoan: false } }, null);
    expect(macroStatusText(none)).toMatch(/: Strike's margin call sold ₿0\.00016 on this path\.$/);
    const ms = scene(0).ms;
    const fig = (strikeSold: NonNullable<MacroScene['planFig']['strikeSold']>): Pick<MacroScene, 'planFig'> =>
      ({ planFig: { unpaidUsd: 0, unpaidMonths: 0, firstUnpaid: null, soldMonth: null, strikeSold } });
    expect(planWords(fig({ firstMonth: 1, months: 1, btc: 0.00016, owedAfterUsd: null }), ms).full)
      .toBe("on this path Strike's margin call sells ₿0.00016 in Jan 2027 to bring its loan back to 65% of its coins' value");
    expect(planWords(fig({ firstMonth: 1, months: 2, btc: 0.00041, owedAfterUsd: null }), ms).full)
      .toBe("on this path Strike's margin calls sell ₿0.00041 over 2 months, the first in Jan 2027");
    expect(planWords(fig({ firstMonth: 1, months: 1, btc: 0.0003, owedAfterUsd: 40 }), ms).full)
      .toBe("on this path Strike's margin call sells every coin behind its loan (₿0.00030) in Jan 2027, leaving $40 owed");
    // against the engine: a cash cure a few dollars short sells a sliver — found by a scan, so the engine's next figure
    // moves the balance, not the test (⚠ synthetic: Strike on ₿0.5, no Coinbase loan, a one-month reserve, no cold)
    let slivers = 0;
    let sales = 0;
    for (const path of ['floor', 'fourYear'] as const) for (let strikeBalance = 25_000; strikeBalance <= 29_000; strikeBalance += 5) {
      const F = factsOf(plan({ ...SELLS, strikeBalance, cbDebt: 0, cbCollateralBtc: 0, plan: { ...PLAN_POLICY_DEFAULTS, cashReserveMonths: 1 } }), path);
      const rows = F.macro.run.sim.rows;
      for (let t = 1; t <= F.macro.months; t++) {
        if (!(rows[t].strikeLiquidatedBtc > 0)) continue;
        sales++;
        const sc = macroScene(F, 390, t);
        const st = monthWords(sc, monthMsOf(F.macro), false).status;
        const said = `${macroStatusText(st)} ${st.sub} ${macroAria(sc, 'Support')} ${planWords(sc, monthMsOf(F.macro)).full}`;
        expect(said, `SLIVER ${path} $${strikeBalance} month ${t}`).not.toMatch(ZERO_SALE);
        if (rows[t].strikeLiquidatedBtc < DISPLAY_DUST_BTC) {
          slivers++;
          expect(said, `SLIVER ${path} $${strikeBalance}: the sliver, to five places`).toContain(`sold ${soldBtcText(rows[t].strikeLiquidatedBtc)}`);
          expect(soldBtcText(rows[t].strikeLiquidatedBtc), 'SLIVER five places').toMatch(/^₿0\.000\d\d$/);
        }
      }
    }
    expect(sales, 'SLIVER non-vacuous: sales').toBeGreaterThan(100);
    expect(slivers, 'SLIVER non-vacuous: a sale under the display floor').toBeGreaterThan(0);
  });

  it('⭐ STRIKE SAYS — over a grid, every month Strike\'s call sells in says it whole, by the one test the faces read; the month after says nothing of it', () => {
    // mutations (v1.4): "back to 65%" over a sale that took every coin → red; a sale unsaid in or after Coinbase's sale month
    // → red; the chip "Poor" over a Coinbase loan the Dashboard reads otherwise → red; the cure's cash or cold unnamed →
    // red; the faces and Macro reading "every coin" two ways → red
    const seen = { runs: 0, sales: 0, every: 0, back: 0, cash: 0, cold: 0, cbSold: 0, afterCb: 0, cbChip: 0, noChip: 0, after: 0, owedLeft: 0, repaid: 0 };
    const esc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Coinbase: as given; none; selling in month 1; and already over its line today, so sold in today's month — Strike's
    // sale then comes in a month after Coinbase's (Claude Code's m1: unsaid in 182 sale months, and in 91 after)
    const CB = [{}, { cbDebt: 0, cbCollateralBtc: 0 }, { cbDebt: 66_000 }, { cbDebt: 66_000, price: 70_000 }];
    for (const strikeBalance of [22_500, 27_500, 35_000]) for (const cb of CB) {
      for (const extra of [{}, { plan: { ...PLAN_POLICY_DEFAULTS, cashReserveMonths: 1 } }, { coldBtc: 0.02 }]) for (const path of MACRO_PATHS) {
        const F = factsOf(plan({ ...SELLS, strikeBalance, ...cb, ...extra }), path);
        const ms = (m: number): number => F.macro.calendar.ms[m];
        const rows = F.macro.run.sim.rows;
        const fig = macroPlanFig(F.macro);
        const run = `${strikeBalance}/${JSON.stringify(cb)}/${'plan' in extra ? 'reserve' : JSON.stringify(extra)}/${path}`;
        seen.runs++;
        for (let t = 1; t <= F.macro.months; t++) {
          const r = rows[t];
          const sold = r.strikeLiquidatedBtc > 0;
          if (!sold && !(rows[t - 1].strikeLiquidatedBtc > 0 && t > 1)) continue;   // a sale's month, or the month after one
          const s = macroScene(F, 390, t);
          const st = monthWords(s, ms, false).status;
          const all = `${macroStatusText(st)} ${st.sub}`;
          const aria = macroAria(s, 'Support');
          const at = `STRIKE SAYS ${run} month ${t}`;
          if (!sold) {
            seen.after++;
            expect(`${all} ${aria}`, `${at}: the month after a sale says nothing of it`).not.toMatch(/Strike's margin call/);
            continue;
          }
          seen.sales++;
          // the kind by the row's own coins — never by the test under check (v1.5, Claude Code's nit): the two must agree
          const everyCoin = r.strikeCollateralBtc < DISPLAY_DUST_BTC;
          const owed = strikeOwedAfterSale(r);
          expect(owed !== null, `${at}: \`strikeOwedAfterSale\` reads every coin as the row's coins do`).toBe(everyCoin);
          const btc = soldBtcText(r.strikeLiquidatedBtc);
          expect(`${all} ${aria}`, `${at}: a sale's coins are never "₿0.000"`).not.toMatch(ZERO_SALE);
          if (everyCoin && owed !== null) {
            seen.every++;
            expect([r.cashToCureUsd, r.strikeCureColdBtc], `${at}: premise — every coin is an immediate sale, with no cure`).toEqual([0, 0]);
            expect(all, at).toMatch(new RegExp(`sold all ${esc(btc)}`));
            expect(all, at).toContain(shownUsd(owed) ? `${fmtUSD(owed)} is still owed` : 'nothing more is owed');
            expect(aria, at).toContain(`Strike's margin call sold all ${btc} this month, and `);
            expect(`${all} ${aria}`, at).not.toMatch(/back to 65%/);
          } else {
            seen.back++;
            expect(all, at).toMatch(new RegExp(`sold ${esc(btc)}.*back to 65% of (its|the) coins' value`));
            expect(all, at).not.toMatch(/every coin|still owed|sold all/);
            expect(aria, at).toContain(` Strike's margin call sold ${btc} this month.`);
          }
          const cash = shownUsd(r.cashToCureUsd);
          const cold = r.strikeCureColdBtc >= DISPLAY_DUST_BTC;
          if (cash) seen.cash++;
          if (cold) seen.cold++;
          expect(all.includes(`${fmtUSD(r.cashToCureUsd)} from the cash reserve`), `${at}: the cure's cash`).toBe(cash);
          expect(all.includes(`${btcText(r.strikeCureColdBtc)} from cold storage`), `${at}: the cure's cold`).toBe(cold);
          // the chip: Coinbase's sale; or the Dashboard's level for Coinbase, which Strike's sale does not move; or none
          const own = engineStatus(s.card);
          if (s.soldMonth !== null) {
            seen.cbSold++;
            if (t > s.soldMonth) seen.afterCb++;
            expect([st.level, st.chip, st.head.strong], `${at}: Coinbase's sale heads it`).toEqual(['act', 'Poor', 'sold coins']);
          } else if (own.level !== null) {
            seen.cbChip++;
            expect([st.level, st.chip, st.head], `${at}: Coinbase's own chip and headline`).toEqual([own.level, own.chip, own.head]);
          } else {
            seen.noChip++;
            expect([st.level, st.chip], `${at}: no Coinbase reading, no chip`).toEqual([null, null]);
            expect(macroStatusText(st), at).toMatch(/: Strike's margin call sold /);
          }
        }
        // the run, once: the Plan lamp and the Almanac's faces, by the one test
        const summary = strikeCallSummary(F.macro.run.sim);
        expect(fig.strikeSold === null, `STRIKE SAYS ${run}: a sale on the lamp iff the faces have one`).toBe(summary === null || summary.sold === 0);
        if (fig.strikeSold === null || summary === null) continue;
        const lamp = planWords(macroScene(F, 390, 0), ms).full;
        expect(summary.owedAfterUsd, `STRIKE SAYS ${run}: the faces and Macro, one reading`).toBe(fig.strikeSold.owedAfterUsd);
        expect(/every coin/.test(lamp), `STRIKE SAYS ${run}: the lamp`).toBe(fig.strikeSold.owedAfterUsd !== null);
        expect(/every coin/.test(strikeCallSentence(summary)), `STRIKE SAYS ${run}: the faces' sentence`).toBe(fig.strikeSold.owedAfterUsd !== null);
        // v1.5 (Claude Code's M1): the run's words say what the sale LEFT — never what "is still owed", which the run may repay
        expect(`${lamp} ${strikeCallSentence(summary)}`, `STRIKE SAYS ${run}: the run's words`).not.toMatch(/still owed|more is owed/);
        expect(/leaving (\$[\d,]+|nothing) owed/.test(lamp), `STRIKE SAYS ${run}: the lamp, what the sale left`).toBe(fig.strikeSold.owedAfterUsd !== null);
        expect(/leaving (\$[\d,]+|nothing) owed\.$/.test(strikeCallSentence(summary)), `STRIKE SAYS ${run}: the faces, what the sale left`).toBe(fig.strikeSold.owedAfterUsd !== null);
        if (fig.strikeSold.owedAfterUsd !== null && shownUsd(fig.strikeSold.owedAfterUsd)) {
          seen.owedLeft++;
          if (!shownUsd(rows[rows.length - 1].strikeBalance)) seen.repaid++;   // …and the run went on to repay it
        }
      }
    }
    // non-vacuous: every kind of month the words take
    expect(seen.runs, 'STRIKE SAYS every run').toBe(3 * CB.length * 3 * MACRO_PATHS.length);
    for (const [k, n] of Object.entries(seen)) expect(n, `STRIKE SAYS non-vacuous: ${k}`).toBeGreaterThan(0);
  });
});
