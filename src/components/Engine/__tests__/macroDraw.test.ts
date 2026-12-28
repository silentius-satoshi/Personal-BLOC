import { describe, it, expect, vi, afterEach } from 'vitest';
import { PLAN_POLICY_DEFAULTS } from '../../../lib/planPolicy';
import type { SafetyViewInputs } from '../../../simulation/safetyView';
import type { CyclingRow } from '../../../simulation/cyclingSim';
import type { PlanMonthFacts } from '../../Almanac/planRun';
import type { Tones } from '../engineDraw';
import { MACRO_PATHS, macroRunOf, type MacroPath } from '../macroRun';
import { macroScene, monthX, rowCard, type MacroFacts, type MacroScene } from '../macroScene';
import { macroLabels, type MacroLabels } from '../macroView';
import { MAT } from '../enginePalette';
import { drawMacroFrame, macroTravelling, nearAngle, newMacroMotion } from '../macroDraw';

/**
 * ⚠ The Engine · Macro's drawing (BL61 step 2). It computes no figure and prints no word of its own (macroWiring LAYERS
 * reads that off the source); here it is DRAWN, on a canvas that draws nothing and notes each call: every position, path,
 * month and width draws with no infinite or NaN number; every word it prints is one it was handed; under reduced motion
 * a frame is the scene at rest; the playhead comes to the scene's month; a tank's words fit their tank.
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
const safetyOf = (f: PlanMonthFacts): SafetyViewInputs => ({
  advisorActualBlocBalance: f.strikeBalance, creditLine: f.creditLine, currentBtcHeld: f.strikeCollateralBtc, btcPrice: f.price,
  strikeLiquidationLtvPct: f.strikeLiquidationLtvPct, hasCbLoan: f.cbCollateralBtc > 0 || f.cbDebt > 0, cbLoanBalance: f.cbDebt,
  cbAprPct: f.cbAprPct, cbLoanBalanceAsOf: null, cbCollateralBtc: f.cbCollateralBtc, cbLtvTriggerPct: 75, cbLiquidationPrice: 0,
  cbLimitAtSupport: 0.45,
});
const factsOf = (f: PlanMonthFacts, path: MacroPath = 'floor', years = 5): MacroFacts => {
  const macro = macroRunOf(f, path, years);
  const today = rowCard(safetyOf(f), {
    price: f.price, cbDebt: f.cbDebt, cbCollateralBtc: f.cbCollateralBtc, strikeBalance: f.strikeBalance, strikeCollateralBtc: f.strikeCollateralBtc,
  } as CyclingRow, macro.run.supportPath[0]);
  return { safety: safetyOf(f), today, halt: null, macro, feed: 'live', dayChangePct: 1.2 };
};
/** Every kind of position: the plain one, no Coinbase loan, nothing on Strike, a debt with no coins behind it, a sale on
 *  the path, unpaid bills, a goal, a cash reserve, nothing anywhere. */
const STATES: [name: string, f: Partial<PlanMonthFacts>][] = [
  ['the round loan', {}],
  ['no Coinbase loan', { cbDebt: 0, cbCollateralBtc: 0 }],
  ['nothing on Strike', { strikeBalance: 0, strikeCollateralBtc: 0, creditLine: 0 }],
  ['a Coinbase debt with no coins behind it', { cbCollateralBtc: 0 }],
  ['a Strike debt with no coins behind it', { strikeCollateralBtc: 0 }],
  ['coins sold on the path', { cbDebt: 95_000 }],
  ['unpaid bills', { income: 0, creditLine: 1_000 }],
  ['a goal', { goalNetBtc: 2 }],
  ['a cash reserve', { income: 1_000, creditLine: 1_000, plan: { ...PLAN_POLICY_DEFAULTS, cashReserveMonths: 6 } }],
  ['a move to make', { strikeBalance: 0, strikeCollateralBtc: 2 }],
  ['no bills', { expenses: 0 }],
  ['nothing anywhere', { cbDebt: 0, cbCollateralBtc: 0, strikeBalance: 0, strikeCollateralBtc: 0, coldBtc: 0, creditLine: 0 }],
];
const TONES: Tones = {
  green: '#00ff00', amber: '#ffaa00', red: '#ff0000', btc: '#ff9900', text: '#ffffff', text2: '#aaaaaa', accent: '#ff6600',
  coinbase: '#0055ff', strike: '#aa00ff', card: '#111111', border: '#222222',
};

interface Call { k: string; args: readonly unknown[]; font: string; align: unknown }

/** How wide a letter is, of the size the font is set to: 0.55, or what a test sets for a wider font. */
let LETTER = 0.55;
/** A canvas that draws nothing and notes every call. A number that isn't finite, or a colour made of one, is a fault. Text
 *  is as wide as its letters at the size the font is set to (`LETTER` of the size a letter), so a fit can be measured. */
function recorder(faults: string[], log?: Call[]): CanvasRenderingContext2D {
  const props: Record<string, unknown> = { font: '10px sans-serif' };
  const note = (k: string, args: readonly unknown[]): void => {
    log?.push({ k, args, font: String(props.font), align: props.textAlign });
    for (const a of args) {
      if ((typeof a === 'number' && !Number.isFinite(a)) || (typeof a === 'string' && /NaN|Infinity|undefined/.test(a))) {
        faults.push(`${k}(${args.map((x) => (typeof x === 'object' ? 'object' : String(x))).join(', ')})`);
        return;
      }
    }
  };
  const gradient = { addColorStop: (...a: unknown[]): void => note('addColorStop', a) };
  const px = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(String(props.font))?.[1] ?? 10);
  return new Proxy(props, {
    get(target, k) {
      if (typeof k !== 'string') return undefined;
      if (k in target) return target[k];
      if (k === 'measureText') return (text: string) => ({ width: String(text).length * px() * LETTER });
      if (k.startsWith('create')) return (...a: unknown[]) => { note(k, a); return gradient; };
      return (...a: unknown[]): void => note(k, a);
    },
    set(target, k, v) {
      if (typeof k === 'string') { note(`${k} =`, [v]); target[k] = v; }
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}
const offscreen = (faults: string[]): void => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => recorder(faults) }) });
};
/** Draw `frames` frames of a scene, 17 ms apart from `from`; the last frame's calls. */
function draw(s: MacroScene, l: MacroLabels, faults: string[],
  o: { frames?: number; reduce?: boolean; motion?: ReturnType<typeof newMacroMotion>; from?: number } = {}): Call[] {
  const m = o.motion ?? newMacroMotion();
  let log: Call[] = [];
  for (let f = 0; f < (o.frames ?? 1); f++) {
    log = [];
    drawMacroFrame(recorder(faults, log), s, l, m, TONES, { ts: (o.from ?? 1_000) + f * 17, dpr: 2, reduce: o.reduce === true });
  }
  return log;
}
/** Every word the drawing was handed: the labels', and the years the scene marks (the turns', the axis's). */
function handed(s: MacroScene, l: MacroLabels): Set<string> {
  const words = new Set<string>();
  const take = (v: unknown): void => {
    if (typeof v === 'string') words.add(v);
    else if (Array.isArray(v)) v.forEach(take);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(take);
  };
  take(l);
  for (const t of s.chart.turns) words.add(String(t.year));
  for (const y of s.chart.years) words.add(String(y.year));
  return words;
}
const texts = (log: Call[]): string[] => log.filter((c) => c.k === 'fillText').map((c) => String(c.args[0]));

describe('⭐ DRAWN — the picture, on a canvas that notes each call', () => {
  afterEach(() => { vi.unstubAllGlobals(); LETTER = 0.55; });

  it('⭐ FINITE — every position, path, month and width draws: no infinite or NaN number reaches the canvas, moving or still', () => {
    // mutation: a scale with nothing to hold (log of 0), a level over no coins, a month past the run → a NaN coordinate → red
    const faults: string[] = [];
    offscreen(faults);
    let frames = 0;
    let calls = 0;
    for (const [name, g] of STATES) {
      for (const path of MACRO_PATHS) {
        const F = factsOf(plan(g), path, path === 'fourYear' ? 20 : 5);
        for (const width of [300, 390, 700]) {
          for (const t of [0, 1, 7, 30, F.macro.months]) {
            const s = macroScene(F, width, t);
            const l = macroLabels(s);
            const before = faults.length;
            calls += draw(s, l, faults, { frames: 4 }).length;
            calls += draw(s, l, faults, { reduce: true }).length;
            expect(faults.slice(before), `FINITE ${name}, ${path}, ${width} px, month ${t}`).toEqual([]);
            frames += 5;
          }
        }
      }
    }
    expect(frames, 'FINITE non-vacuous: frames drawn').toBe(STATES.length * 3 * 3 * 5 * 5);
    expect(calls / frames, 'FINITE non-vacuous: a frame is hundreds of calls').toBeGreaterThan(200);
  });

  it('⭐ WORDS — every word the drawing prints is one it was handed: the labels\', and the scene\'s years', () => {
    // mutation: a dollar, a percent or a word composed in the drawing → red
    const faults: string[] = [];
    offscreen(faults);
    let printed = 0;
    for (const [name, g] of STATES) {
      for (const path of MACRO_PATHS) {
        const F = factsOf(plan(g), path);
        for (const width of [300, 390, 700]) {
          for (const t of [0, 1, 30, 60]) {
            const s = macroScene(F, width, t);
            const l = macroLabels(s);
            const ok = handed(s, l);
            for (const word of texts(draw(s, l, faults, { reduce: true }))) {
              expect(ok.has(word), `WORDS ${name}, ${path}, ${width} px, month ${t}: "${word}" was handed`).toBe(true);
              printed++;
            }
          }
        }
      }
    }
    expect(printed, 'WORDS non-vacuous').toBeGreaterThan(5_000);
    // the words that must be there: the flywheel's, the chart's title and key, the loans', each tank's
    const s = macroScene(factsOf(plan()), 390, 30);
    const l = macroLabels(s);
    const said = texts(draw(s, l, faults, { reduce: true }));
    for (const word of [l.wheelTop, l.wheelTitle, l.year, l.leg!.word, l.leg!.rest, l.wheelFoot, l.chartTitle, l.keySupport, l.keyCliff,
      l.loansTitle, l.loansNow, l.cbTag, l.skTag, l.pipeNote, l.bills.name, l.bills.state, l.bills.line1, l.bills.line2, l.bills.why,
      l.cold.name, l.cold.state, l.cold.line1, l.cold.line2]) {
      expect(said, `WORDS "${word}" is printed`).toContain(word);
    }
  });

  it('⭐ NARROW — the key names every zone the run has, at any width; the title gives way to it: the long one, the short one, then none; the pipe\'s note only where it fits', () => {
    // mutation: the key cut short where the title is in its way (a zone's colour on the ribbon with no name) → red
    const faults: string[] = [];
    offscreen(faults);
    // twenty years on the cycle: two zones in the key
    const F = factsOf(plan(), 'fourYear', 20);
    const wide = macroScene(F, 700, 30);
    const lw = macroLabels(wide);
    const saidWide = texts(draw(wide, lw, faults, { reduce: true }));
    expect(saidWide, 'NARROW a wide canvas: the whole title').toContain(lw.chartTitle);
    expect(saidWide, 'NARROW …and the note between the valves').toContain(lw.pipeNote);
    expect(wide.chart.zonesSeen.length, 'NARROW premise: more than one zone in the key').toBeGreaterThan(1);
    for (const k of lw.zoneKey) expect(saidWide, `NARROW the key names ${k.word}`).toContain(k.word);
    // a run with every zone, on the narrowest canvas: the key whole, each name left of the one after it and inside the
    // chart; the title is whichever fits beside it
    const every: MacroScene['chart']['zonesSeen'] = ['accumulate', 'hold', 'payDown', 'paused', 'broken'];
    const titles: (string | null)[] = [];
    for (const [width, zones] of [[700, 5], [390, 3], [390, 4], [300, 3], [300, 4], [300, 5]] as const) {
      const base = macroScene(F, width, 30);
      const s = { ...base, chart: { ...base.chart, zonesSeen: every.slice(0, zones) } };
      const l = macroLabels(s);
      const log = draw(s, l, faults, { reduce: true });
      const said = texts(log);
      const key = l.zoneKey.map((k) => log.find((c) => c.k === 'fillText' && c.args[0] === k.word));
      key.forEach((c, i) => expect(c, `NARROW ${width} px, ${zones} zones: "${l.zoneKey[i].word}" is in the key`).toBeDefined());
      const xs = key.map((c) => Number(c!.args[1]));   // right-aligned: each word's right edge
      expect(xs, `NARROW ${width} px, ${zones} zones: in the ribbon's order, left to right`).toEqual([...xs].sort((p, q) => p - q));
      const first = key[0]!;
      const left = Number(first.args[1]) - String(first.args[0]).length * 11 * 0.55 - 13;
      expect(left, `NARROW ${width} px, ${zones} zones: the key inside the chart`).toBeGreaterThanOrEqual(s.nav.x);
      const title = said.includes(l.chartTitle) ? l.chartTitle : said.includes(l.chartTitleShort) ? l.chartTitleShort : null;
      if (title !== null) {
        expect(s.nav.x + 2 + title.length * 11.5 * 0.55, `NARROW ${width} px, ${zones} zones: the title clear of the key`).toBeLessThanOrEqual(left);
      }
      expect(said.filter((w) => w === l.chartTitle || w === l.chartTitleShort).length, 'NARROW never both titles').toBeLessThanOrEqual(1);
      titles.push(title);
    }
    expect(titles, 'NARROW the long title, the short one, or none — as the key leaves room')
      .toEqual(['The plan · drag to travel', 'The plan · drag to travel', 'The plan · drag', 'The plan · drag', null, null]);
    const narrow = macroScene(F, 300, 30);
    const ln = macroLabels(narrow);
    const saidNarrow = texts(draw(narrow, ln, faults, { reduce: true }));
    expect(saidNarrow, 'NARROW no note where it would run into the valves').not.toContain(ln.pipeNote);
    for (const tag of [ln.cbTag, ln.skTag]) expect(saidNarrow, `NARROW ${tag}`).toContain(tag);
    // the limits set alike: one name for the one line
    const alike = macroScene(factsOf(plan({ plan: { ...PLAN_POLICY_DEFAULTS, cbStopAtSupportPct: 45, strikeStopAtSupportPct: 45 } })), 390, 30);
    const la = macroLabels(alike);
    const saidAlike = texts(draw(alike, la, faults, { reduce: true }));
    expect(saidAlike, 'NARROW both limits, named once').toContain(la.limitsTag!);
    expect(saidAlike.filter((w) => w === la.cbTag || w === la.skTag), 'NARROW …and not twice over').toEqual([]);
    expect(faults).toEqual([]);
  });

  it('⭐ FIT — a tank\'s words are drawn at the size that fits the tank: smaller on a narrow canvas, never past its wall', () => {
    // mutation: the words at a fixed 12 px (a 300 px canvas cuts "buy zone: no room to borrow" at the tank's wall) → red
    const faults: string[] = [];
    offscreen(faults);
    const F = factsOf(plan());
    const rows = F.macro.run.sim.rows;
    const resting = rows.findIndex((r, m) => m > 0 && r.policyZone === 'accumulate' && r.strikeDrawn === 0);
    expect(resting, 'FIT premise: a buy-zone month the line rests').toBeGreaterThan(0);
    const sizeOf = (c: Call): number => Number(/(\d+(?:\.\d+)?)px/.exec(c.font)![1]);
    for (const width of [300, 320, 390, 700]) {
      const s = macroScene(F, width, resting);
      const l = macroLabels(s);
      const log = draw(s, l, faults, { reduce: true });
      const room = s.tanks[0].w - 24;
      for (const word of [l.bills.line1, l.bills.line2, l.bills.why, l.cold.line1, l.cold.line2]) {
        const c = log.find((x) => x.k === 'fillText' && x.args[0] === word)!;
        expect(c, `FIT ${width} px: "${word}" is drawn`).toBeDefined();
        const w = word.length * sizeOf(c) * 0.55;
        expect(w, `FIT ${width} px: "${word}" inside its tank`).toBeLessThanOrEqual(room + 0.01);
      }
      const why = log.find((x) => x.k === 'fillText' && x.args[0] === l.bills.why)!;
      if (l.bills.why.length * 12 * 0.55 <= room) expect(sizeOf(why), `FIT ${width} px: room enough, its own size`).toBe(12);
      else expect(sizeOf(why), `FIT ${width} px: no room, smaller`).toBeLessThan(12);
    }
    const why300 = macroLabels(macroScene(F, 300, resting)).bills.why;
    expect(why300.length * 12 * 0.55, 'FIT premise: at 300 px the line is wider than its tank at 12 px').toBeGreaterThan(macroScene(F, 300, resting).tanks[0].w - 24);
    expect(faults).toEqual([]);
  });

  it('⭐ NOT STRUCK OUT — a tank\'s level passes behind its words in half the months: no line in the tank\'s own colour crosses a word stronger than a trace', () => {
    // mutation: the surface drawn at 0.6 (v1.2: "+₿0.038 this month" read as crossed out) → red
    const faults: string[] = [];
    offscreen(faults);
    const F = factsOf(plan());
    let crossed = 0;
    for (let month = 1; month < F.macro.run.sim.rows.length; month += 2) {
      const s = macroScene(F, 390, month);
      const log = draw(s, macroLabels(s), faults, { reduce: true });
      let ink = ''; let ys: number[] = []; let xs: number[] = [];
      const lines: { alpha: number; y: number; x0: number; x1: number }[] = [];
      for (const c of log) {
        if (c.k === 'strokeStyle =') ink = String(c.args[0]);
        else if (c.k === 'beginPath') { ys = []; xs = []; }
        else if (c.k === 'moveTo' || c.k === 'lineTo') { xs.push(c.args[0] as number); ys.push(c.args[1] as number); }
        else if (c.k === 'stroke' && ys.length > 4 && Math.max(...ys) - Math.min(...ys) < 0.01) {
          lines.push({ alpha: Number(/,([\d.]+)\)$/.exec(ink)?.[1] ?? 1), y: ys[0], x0: Math.min(...xs), x1: Math.max(...xs) });
        }
      }
      for (const box of s.tanks) {
        const words = log.filter((c) => c.k === 'fillText' && (c.args[1] as number) >= box.x && (c.args[1] as number) <= box.x + box.w && (c.args[2] as number) > box.y && (c.args[2] as number) < box.y + box.h);
        for (const line of lines.filter((q) => q.x0 >= box.x - 1 && q.x1 <= box.x + box.w + 7 && q.y > box.y && q.y < box.y + box.h)) {
          if (!words.some((c) => line.y < (c.args[2] as number) && line.y > (c.args[2] as number) - 10)) continue;
          crossed++;
          expect(line.alpha, `NOT STRUCK OUT month ${month}`).toBeLessThanOrEqual(0.2);
        }
      }
    }
    expect(crossed, 'NOT STRUCK OUT premise: months whose level is behind a word').toBeGreaterThan(10);
    expect(faults).toEqual([]);
  });

  it('⭐ READABLE — month 1\'s cold line on a run that opens after this month\'s move reads on a phone: 10 px or more at 300 and 320', () => {
    // mutation (v1.4, Claude Code's M4): "+₿X since today, with this month's move" — 43 letters, drawn at the 6 px floor
    // on a 320 px canvas → red
    const faults: string[] = [];
    offscreen(faults);
    const F = factsOf(plan({ cbCollateralBtc: 4, cbDebt: 50_000, strikeBalance: 20_000, strikeCollateralBtc: 1, coldBtc: 0 }));
    const sizeOf = (c: Call): number => Number(/(\d+(?:\.\d+)?)px/.exec(c.font)![1]);
    for (const width of [300, 320, 390]) {
      const s = macroScene(F, width, 1);
      expect(s.cold.withMove, `READABLE premise: month 1 holds today's move (${width} px)`).toBe(true);
      const l = macroLabels(s);
      const c = draw(s, l, faults, { reduce: true }).find((x) => x.k === 'fillText' && x.args[0] === l.cold.line2)!;
      expect(c, `READABLE ${width} px: "${l.cold.line2}" is drawn`).toBeDefined();
      expect(sizeOf(c), `READABLE ${width} px: "${l.cold.line2}" at a size a phone reads`).toBeGreaterThanOrEqual(10);
    }
    expect(faults).toEqual([]);
  });

  it('⭐ FIT — the flywheel\'s words keep inside the picture on either leg: on a narrow canvas "descending · next floor 2030" is drawn smaller, never past the edge', () => {
    // mutation: the leg's line at a fixed 12.5 px (a 300 px canvas cuts it at the picture's right edge) → red; the foot's
    // at a fixed 11 px (on a font a fifth wider, a 300 px canvas cuts "turn it to travel in time") → red
    const faults: string[] = [];
    offscreen(faults);
    const F = factsOf(plan(), 'fourYear', 20);
    const legs = F.macro.calendar.legs;
    const rising = legs.findIndex((g, m) => m > 0 && g !== null && g.rising);
    const falling = legs.findIndex((g, m) => m > 0 && g !== null && !g.rising);
    expect([rising > 0, falling > 0], 'FIT premise: the run has a rising month and a falling one').toEqual([true, true]);
    const sizeOf = (c: Call): number => Number(/(\d+(?:\.\d+)?)px/.exec(c.font)![1]);
    const sizes: Record<string, number> = {};
    for (const width of [300, 320, 390, 700]) {
      for (const t of [0, rising, falling]) {
        const s = macroScene(F, width, t);
        const l = macroLabels(s);
        const log = draw(s, l, faults, { reduce: true });
        const one = (word: string): Call => {
          const c = log.find((x) => x.k === 'fillText' && x.args[0] === word);
          expect(c, `FIT ${width} px, month ${t}: "${word}" is drawn`).toBeDefined();
          return c!;
        };
        const right = (c: Call): number => Number(c.args[1]) + String(c.args[0]).length * sizeOf(c) * LETTER;
        for (const word of [l.wheelTitle, l.year, l.wheelFoot]) expect(right(one(word)), `FIT ${width} px, month ${t}: "${word}" inside the picture`).toBeLessThanOrEqual(s.W);
        if (l.leg !== null) {
          const a = one(l.leg.word);
          const b = one(l.leg.rest);
          expect(sizeOf(a), `FIT ${width} px, month ${t}: the leg's two parts at one size`).toBe(sizeOf(b));
          expect(Number(b.args[1]), `FIT ${width} px, month ${t}: the rest starts where the word ends`).toBeCloseTo(right(a), 6);
          expect(right(b), `FIT ${width} px, month ${t}: "${l.leg.word}${l.leg.rest}" inside the picture`).toBeLessThanOrEqual(s.W);
          sizes[`${width}/${l.leg.word}`] = sizeOf(a);
        }
      }
    }
    // room enough: its own size; none: smaller — and the test can tell (at 12.5 px the falling line is past a 300 px edge)
    expect(sizes['700/descending'], 'FIT a wide canvas: its own size').toBe(12.5);
    expect(sizes['700/rising']).toBe(12.5);
    expect(sizes['300/descending'], 'FIT a 300 px canvas: smaller').toBeLessThan(12.5);
    const s300 = macroScene(F, 300, falling);
    const l300 = macroLabels(s300);
    const rx = s300.fly.x + s300.fly.Ro + 22;
    expect(rx + `${l300.leg!.word}${l300.leg!.rest}`.length * 12.5 * 0.55, 'FIT premise: at 12.5 px it would pass the edge').toBeGreaterThan(s300.W);

    // a font a fifth wider (a phone's own font is not this workspace's): every one of the flywheel's words still ends inside
    LETTER = 0.66;
    const today300 = macroScene(F, 300, 0);
    const lt = macroLabels(today300);
    expect(rx + lt.wheelFoot.length * 11 * LETTER, 'FIT premise: on this font the foot at its own 11 px would pass a 300 px edge').toBeGreaterThan(today300.W);
    let shrunk = 0;
    for (const width of [300, 320, 390, 700]) {
      for (const t of [0, rising, falling]) {
        const s = macroScene(F, width, t);
        const l = macroLabels(s);
        const log = draw(s, l, faults, { reduce: true });
        const words = [l.wheelTitle, l.year, l.wheelFoot, ...(l.leg !== null ? [l.leg.rest] : [])];
        for (const word of words) {
          const c = log.find((x) => x.k === 'fillText' && x.args[0] === word)!;
          expect(Number(c.args[1]) + word.length * sizeOf(c) * LETTER, `FIT wider font, ${width} px, month ${t}: "${word}" inside the picture`).toBeLessThanOrEqual(s.W);
          if (word === l.wheelFoot && sizeOf(c) < 11) shrunk++;
        }
      }
    }
    expect(shrunk, 'FIT wider font: the foot was drawn smaller where it had to be').toBeGreaterThan(0);
    expect(faults).toEqual([]);
  });

  it('⭐ KEY CLEAR — no turn\'s year is printed over the chart\'s key; the turn keeps its mark', () => {
    // mutation: every peak's year printed wherever it falls (at 320 px on the cycle, "2037" lands on "Coinbase sells
    // below …") → red
    const faults: string[] = [];
    offscreen(faults);
    let skipped = 0;
    let printed = 0;
    for (const [path, years] of [['fourYear', 20], ['fourYear', 10], ['fair', 20], ['floor', 5]] as const) {
      const F = factsOf(plan(), path, years);
      const M = F.macro.run.sim.rows.length - 1;
      for (const width of [300, 320, 390, 700]) {
        for (const t of [0, Math.round(M / 6), Math.round(M / 2), M]) {
          const s = macroScene(F, width, t);
          const l = macroLabels(s);
          const log = draw(s, l, faults, { reduce: true });
          const at = (word: string): Call | undefined => log.find((c) => c.k === 'fillText' && c.args[0] === word);
          const sup = at(l.keySupport)!;
          const cliff = at(l.keyCliff);
          expect(sup, `KEY CLEAR ${path} ${years} yr, ${width} px: the key is drawn`).toBeDefined();
          // on a plate of its own: a path that starts under support has its lines run behind the words, not through them.
          // Mutation: no plate → red
          const words = log.indexOf(sup);
          const ground = log.map((c, n) => (n < words && c.k === 'fillStyle =' && c.args[0] === MAT.labelBack ? n : -1)).filter((n) => n >= 0).pop() ?? words;
          expect(log.slice(ground, words).some((c) => c.k === 'fill'), `KEY CLEAR ${path} ${years} yr, ${width} px: its words stand on a plate`).toBe(true);
          // the key's words: from where they start to their end, a 10 px line each
          const keyRight = Math.max(...[sup, cliff].filter((c): c is Call => c !== undefined).map((c) => Number(c.args[1]) + String(c.args[0]).length * 10 * 0.55));
          const keyTop = Number(sup.args[2]) - 10;
          const keyBottom = Number((cliff ?? sup).args[2]) + 2;
          const peaks = s.chart.turns.filter((tn) => tn.kind === 'high' && tn.month > 1 && tn.month < M - 0.5);
          for (const tn of peaks) {
            const c = log.find((x) => x.k === 'fillText' && x.args[0] === String(tn.year) && x.align === 'center' && /^500 10px/.test(x.font));
            if (c === undefined) continue;
            printed++;
            const half = 4 * 10 * 0.55 / 2;
            const x = Number(c.args[1]);
            const y = Number(c.args[2]);
            const over = x - half < keyRight && y - 10 < keyBottom && y + 2 > keyTop;
            expect(over, `KEY CLEAR ${path} ${years} yr, ${width} px, month ${t}: ${tn.year} at (${x.toFixed(0)}, ${y.toFixed(0)}) is clear of the key (to ${keyRight.toFixed(0)}, ${keyTop.toFixed(0)}–${keyBottom.toFixed(0)})`).toBe(false);
          }
          // a peak whose year would have landed on the key: left out, its mark still drawn
          for (const tn of peaks) {
            const x = monthX(s, tn.month, M);
            const drawn = log.some((c) => c.k === 'fillText' && c.args[0] === String(tn.year) && c.align === 'center' && /^500 10px/.test(c.font));
            const mark = log.some((c) => c.k === 'arc' && Math.abs(Number(c.args[0]) - x) < 1e-6 && c.args[2] === 2.6);
            expect(mark, `KEY CLEAR ${path} ${years} yr, ${width} px: the ${tn.year} peak keeps its mark`).toBe(true);
            if (!drawn && x - 11 < keyRight) skipped++;
          }
        }
      }
    }
    expect(printed, 'KEY CLEAR premise: years are printed').toBeGreaterThan(20);
    expect(skipped, 'KEY CLEAR premise: at least one year gave way to the key').toBeGreaterThan(0);
    expect(faults).toEqual([]);
  });

  it('⭐ STILL — under reduced motion a frame is the scene at rest: forty frames on, the same calls; no light, no steam, no bubbles, no wave; the playhead stands on the month', () => {
    // mutation: bubbles, the liquid's wave, the pipes' moving dashes, a shut valve's steam or the opening's light drawn
    // under reduced motion; the playhead easing → red
    const faults: string[] = [];
    offscreen(faults);
    const F = factsOf(plan(), 'fourYear', 20);
    const rows = F.macro.run.sim.rows;
    // v1.4 (Claude Code's m7): each thing that could move is one these months have — a tank the line pays into, deep
    // enough for bubbles (they rise only through more than 8 px of liquid), and a shut valve, for steam — and every chance
    // is taken (Math.random held at 0), so with motion each shows in forty frames: the test can tell, for each
    const deep = (s: MacroScene): boolean => 2 + s.bills.level * (s.tanks[0].h - 4) > 8;
    const t = rows.findIndex((r, m) => m > 24 && r.strikeDrawn > 0 && deep(macroScene(F, 390, m)));
    expect(t, 'STILL premise: a month the line pays, into liquid deep enough for bubbles').toBeGreaterThan(24);
    const shutAt = rows.findIndex((_, m) => m > 0 && macroScene(F, 390, m).bills.state === 'closed');
    expect(shutAt, 'STILL premise: a month the bills valve is shut').toBeGreaterThan(0);
    // (a gradient is each canvas's own object: compared as "a gradient")
    const plain = (log: Call[]): unknown[] => log.map((c) => [c.k, c.args.map((x) => (x !== null && typeof x === 'object' ? 'object' : x))]);
    const m = newMacroMotion();
    const chance = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      for (const [month, what] of [[t, 'bubbles'], [shutAt, 'steam']] as const) {
        const s = macroScene(F, 390, month);
        const l = macroLabels(s);
        const still = month === t ? m : newMacroMotion();
        const first = plain(draw(s, l, faults, { reduce: true, motion: still }));
        const later = plain(draw(s, l, faults, { reduce: true, motion: still, frames: 40, from: 1_017 }));   // two thirds of a second on
        expect(later, `STILL the same frame, forty frames on (${what})`).toEqual(first);
        expect([still.t, still.sweep, still.puffs.length, still.bubbles[0].length + still.bubbles[1].length], `STILL on its month, no light, no steam, no bubbles (${what})`)
          .toEqual([month, 1, 0, 0]);
        // with motion the same scene does move — by the thing this month has: the test can tell
        const mm = newMacroMotion();
        const a = plain(draw(s, l, faults, { motion: mm }));
        const b = plain(draw(s, l, faults, { motion: mm, frames: 40, from: 1_017 }));
        expect(b, `STILL premise: with motion, frames differ (${what})`).not.toEqual(a);
        if (what === 'bubbles') expect(mm.bubbles[0].length, 'STILL premise: with motion, bubbles rise in the bills tank').toBeGreaterThan(0);
        else expect(mm.puffs.length, 'STILL premise: with motion, the shut valve steams').toBeGreaterThan(0);
      }
    } finally {
      chance.mockRestore();
    }
    // a new month is there at once
    const s90 = macroScene(F, 390, 90);
    const c = draw(s90, macroLabels(s90), faults, { reduce: true, motion: m, from: 3_000 });
    expect(m.t, 'STILL the next month at once').toBe(90);
    // the playhead's line is drawn at the month's place, on the chart and on the loan panel
    const x = monthX(s90, 90, s90.months);
    const heads = c.filter((q) => q.k === 'moveTo' && q.args[0] === x);
    expect(heads.length, 'STILL the playhead, on the chart and the loans').toBeGreaterThanOrEqual(2);
    expect(faults).toEqual([]);
  });

  it('⭐ BOTH FLOW — in a month the loans pay both tanks, each colour runs in the trunk they share, turn about: no steel is laid over either', () => {
    const faults: string[] = [];
    offscreen(faults);
    const F = factsOf(plan(), 'floor', 20);
    const month = F.macro.run.sim.rows.findIndex((_, m) => {
      if (m === 0) return false;
      const s = macroScene(F, 390, m);
      return s.bills.state !== 'closed' && s.cold.state === 'open';
    });
    expect(month, 'BOTH FLOW premise: a month that pays both').toBeGreaterThan(0);
    const s = macroScene(F, 390, month);
    const log = draw(s, macroLabels(s), faults, { frames: 3 });
    // each run of drops as drawn: its dash's period, how far along it is, and its colour
    const runs = log.flatMap((c, i) => {
      const dash = c.k === 'setLineDash' ? (c.args[0] as number[]) : [];
      if (dash.length !== 2 || dash[0] !== 3.6) return [];
      const next = log.slice(i, i + 24);
      const off = next.find((q) => q.k === 'lineDashOffset =')!.args[0] as number;
      const cols = next.filter((q) => q.k === 'strokeStyle =').map((q) => q.args[0]);
      return [{ i, period: dash[0] + dash[1], off, colour: cols[1] }];
    });
    expect(runs.map((r) => r.colour), 'BOTH FLOW the stem, then each tank\'s own colour').toEqual([TONES.text2, TONES.accent, TONES.btc]);
    // Mutation: both at one place along it (the second hides the first) → red
    expect(Math.abs(runs[2].off - runs[1].off), 'BOTH FLOW half a period apart').toBeCloseTo(runs[1].period / 2, 9);
    // Mutation: each tank's pipe drawn whole, the far one's over the near one's drops (as it was) → red
    const steel = log.findIndex((c, i) => i > runs[0].i && c.k === 'strokeStyle =' && MAT.pipe.some((p) => p === c.args[0]));
    expect(steel, 'BOTH FLOW no steel over what flows').toBe(-1);
    expect(faults).toEqual([]);
  });

  it('⭐ DRAWN ONCE — the pipes, the valves\' bodies and the tanks\' frames are painted once and kept, the flywheel once it rests; on the move it is drawn straight on the picture', () => {
    const faults: string[] = [];
    const paints: Call[] = [];   // every call made off the screen, where the parts are painted
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => recorder(faults, paints) }) });
    const F = factsOf(plan(), 'floor', 20);
    const s = macroScene(F, 390, 30);
    const m = newMacroMotion();
    const run = (sc: MacroScene, frames: number, from: number): number => {
      const before = paints.length;
      draw(sc, macroLabels(sc), faults, { motion: m, frames, from });
      return paints.length - before;
    };
    const first = run(s, 1, 1_000);
    expect(first, 'DRAWN ONCE premise: the first frame paints the parts').toBeGreaterThan(1_500);
    // Mutation: a part keyed on what moves (the clock, a tank's level), or none kept at all → red
    expect(run(s, 120, 1_017), 'DRAWN ONCE at rest: nothing').toBe(0);
    // on the way to another month every frame's wheel is a new one: a picture painted aside and laid on would cost it twice.
    // Mutation: the wheel painted aside on the move too (as it shipped) → red
    const far = macroScene(F, 390, 48);
    const from = m.angle;
    expect(run(far, 8, 4_000), 'DRAWN ONCE on the move: nothing aside').toBe(0);
    expect(Math.abs(m.angle - from), 'DRAWN ONCE premise: it turned').toBeGreaterThan(0.3);
    const wheel = run(far, 400, 4_136);
    expect(wheel, 'DRAWN ONCE there: the flywheel').toBeGreaterThan(0);
    // a pipe bends and a tank's frame has round corners; a wheel has neither
    const cornered = (log: Call[]): number => log.filter((c) => c.k === 'arcTo').length;
    expect(cornered(paints.slice(0, first)), 'DRAWN ONCE premise: the pipes and the frames are among the first').toBeGreaterThan(20);
    expect(cornered(paints.slice(-wheel)), 'DRAWN ONCE …and nothing else').toBe(0);
    expect(run(far, 60, 11_000), 'DRAWN ONCE and kept again').toBe(0);
    expect(faults).toEqual([]);
  });

  it('⭐ PLAYHEAD — with motion the playhead and the flywheel come to the scene\'s month, never past it; held by a hand, at once', () => {
    // mutation: the ease overshooting, or never arriving (the picture a month behind the status) → red
    const faults: string[] = [];
    offscreen(faults);
    const F = factsOf(plan(), 'fourYear', 20);
    const m = newMacroMotion();
    const s0 = macroScene(F, 390, 0);
    draw(s0, macroLabels(s0), faults, { motion: m });
    expect(m.t, 'PLAYHEAD it opens on its month').toBe(0);
    const s40 = macroScene(F, 390, 40);
    const l40 = macroLabels(s40);
    let last = m.t;
    for (let f = 1; f <= 240; f++) {
      drawMacroFrame(recorder(faults), s40, l40, m, TONES, { ts: 2_000 + f * 17, dpr: 2, reduce: false });
      expect(m.t, `PLAYHEAD frame ${f}: on its way, never back, never past`).toBeGreaterThanOrEqual(last);
      expect(m.t).toBeLessThanOrEqual(40);
      last = m.t;
    }
    expect(m.t, 'PLAYHEAD it arrives').toBe(40);
    expect(m.angle, 'PLAYHEAD the flywheel at the month\'s angle, by the shortest way round').toBeCloseTo(nearAngle(m.angle, s40.cycle!.angle), 9);
    // a hand holds the plan: the playhead is where the hand is, at once
    const s200 = macroScene(F, 390, 200);
    m.held = true;
    drawMacroFrame(recorder(faults), s200, macroLabels(s200), m, TONES, { ts: 9_000, dpr: 2, reduce: false });
    expect(m.t, 'PLAYHEAD held: at once').toBe(200);
    expect(faults).toEqual([]);
  });

  it('⭐ TRAVELLING — every frame counts while the light sweeps in, the playhead is on its way or a hand holds the plan; at rest thirty a second do', () => {
    const faults: string[] = [];
    offscreen(faults);
    const F = factsOf(plan(), 'fourYear', 20);
    const m = newMacroMotion();
    const s0 = macroScene(F, 390, 0);
    expect(macroTravelling(s0, m), 'TRAVELLING the first frame').toBe(true);
    draw(s0, macroLabels(s0), faults, { motion: m, frames: 10 });
    expect(macroTravelling(s0, m), 'TRAVELLING the opening light').toBe(true);
    draw(s0, macroLabels(s0), faults, { motion: m, frames: 240, from: 2_000 });
    // Mutation: always (the battery) → red
    expect(macroTravelling(s0, m), 'TRAVELLING at rest').toBe(false);
    // a month on in which no tank moves, so the playhead alone is on its way. Mutation: Play drawn at thirty a second → red
    const level = (t: number): [number, number] => { const s = macroScene(F, 390, t); return [s.bills.level, s.cold.level]; };
    const t0 = Array.from({ length: 238 }, (_, i) => i + 1).find((t) => level(t).every((v, k) => Math.abs(v - level(t + 1)[k]) < 0.003))!;
    expect(t0, 'TRAVELLING premise: such a month').toBeGreaterThan(0);
    const [here, next] = [macroScene(F, 390, t0), macroScene(F, 390, t0 + 1)];
    draw(here, macroLabels(here), faults, { motion: m, frames: 600, from: 9_000 });
    expect([m.t, macroTravelling(here, m)], 'TRAVELLING there, at rest').toEqual([t0, false]);
    expect(macroTravelling(next, m), 'TRAVELLING a month on').toBe(true);
    draw(next, macroLabels(next), faults, { motion: m, frames: 400, from: 30_000 });
    expect([m.t, macroTravelling(next, m)], 'TRAVELLING …and there').toEqual([t0 + 1, false]);
    // …and a tank that fills, with the playhead already there. Mutation: the tanks forgotten → red
    m.tank[1] = Math.max(0, next.cold.level - 0.2);
    expect(macroTravelling(next, m), 'TRAVELLING a tank on its way').toBe(true);
    draw(next, macroLabels(next), faults, { motion: m, frames: 400, from: 50_000 });
    expect(macroTravelling(next, m), 'TRAVELLING …full').toBe(false);
    m.held = true;
    expect(macroTravelling(next, m), 'TRAVELLING a hand on the plan').toBe(true);
    expect(faults).toEqual([]);
  });

  it('⭐ NEAR — the flywheel turns the short way round to its month, never back a whole turn', () => {
    const TAU = Math.PI * 2;
    expect(nearAngle(0, 0.1)).toBeCloseTo(0.1, 12);
    expect(nearAngle(TAU * 3 + 0.05, 0.1), 'NEAR three turns on, the same place').toBeCloseTo(TAU * 3 + 0.1, 12);
    expect(nearAngle(TAU - 0.1, 0.1), 'NEAR across the top, forward').toBeCloseTo(TAU + 0.1, 12);
    expect(nearAngle(0.1, TAU - 0.1), 'NEAR …and back across it').toBeCloseTo(-0.1, 12);
    for (const from of [-7, -1, 0, 2, 9, 40]) for (const to of [0, 1, 3, 6]) {
      expect(Math.abs(nearAngle(from, to) - from), `NEAR ${from} → ${to}: at most half a turn`).toBeLessThanOrEqual(Math.PI + 1e-9);
    }
  });
});
