import { describe, it, expect, vi, afterEach } from 'vitest';
import { LEVEL_COLOR, deriveSafetyView, type SafetyViewInputs } from '../../../simulation/safetyView';
import { MAT, wh } from '../enginePalette';
import { MOTOR, TAPE_MS, engineScene, type EngineFacts, type EngineMonthRow, type EngineScene, type TapePoint } from '../engineScene';
import {
  PUSH, drawFrame, gaugeTone, letGo, needleAt, newMotion, pushOf, readBoxX, readPoint, tapePadBottom, travelling, type EngineMotion, type Tones,
} from '../engineDraw';
import { glassWall, pistonDims } from '../machineArt';
import { liqFooter, liqFooters, liqFooterStack, FOOT_STACK_MAX_W, footLead, readoutPrice, readoutTime } from '../engineView';

/**
 * ⚠ The Engine · Micro's drawing (BL61, step 1; v1.5). It computes no figure of the loans (engineWiring LAYERS), but two
 * of its choices are the Dashboard's to make, so they are pinned here: where the gauge's needle points, and the colour of
 * its figure — as functions and as drawn. And every state of the loans draws: no infinite or NaN number reaches the
 * canvas, moving or still. A canvas that draws nothing and notes each call stands in for the real one. Synthetic, round
 * figures (this repo is public). Each assertion carries its tag.
 */

/** $50,000 on 1 ₿ at Coinbase (10% APR, no as-of date, so nothing accrues), $10,000 on 0.5 ₿ at Strike, $100,000. */
const INPUTS: SafetyViewInputs = {
  advisorActualBlocBalance: 10_000, creditLine: 25_000, currentBtcHeld: 0.5, btcPrice: 100_000,
  strikeLiquidationLtvPct: 85, hasCbLoan: true, cbLoanBalance: 50_000, cbAprPct: 10, cbLoanBalanceAsOf: null,
  cbCollateralBtc: 1, cbLtvTriggerPct: 75, cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null,
  cbLimitAtSupport: 0.45, supportToday: 60_000,
};
const ROW: EngineMonthRow = {
  strikeInterestUsd: 100, strikeDrawn: 3_000, strikeRepaidUsd: 200, cbRepaidUsd: 300, strikeMinPaidUsd: 40, cashToCureUsd: 0,
  refinancedFeeUsd: 0, refinancedUsd: 0, cbDebt: 50_116.67, cbCollateralBtc: 1, postLiquidation: false,
};
const NOW = Date.UTC(2026, 10, 23);   // 23 Nov 2026
const CANDLES = Array.from({ length: 61 }, (_, i) => ({ t: NOW - (60 - i) * 60_000, price: 99_000 + i * 20 }));
const facts = (s: Partial<SafetyViewInputs> = {}, o: Partial<EngineFacts> = {}): EngineFacts => ({
  safety: { ...INPUTS, ...s }, month: ROW, moveBringsCbWithin: false, halt: null, cycle: null, candles: CANDLES, feed: 'manual',
  livePrice: null, liveAt: null, ...o,
});
const TONES: Tones = {
  green: '#00ff00', amber: '#ffaa00', red: '#ff0000', btc: '#ff9900', text: '#ffffff', text2: '#aaaaaa', accent: '#ff6600',
  coinbase: '#0055ff', strike: '#aa00ff', card: '#111111', border: '#222222',
};

/** Every state a loan can be in, today or tried — among them the ones that broke the gauge and the charge in v1.4. */
const STATES: [name: string, safety: Partial<SafetyViewInputs>, tried: number | null, o?: Partial<EngineFacts>][] = [
  ['today', {}, null],
  ['live', {}, null, { feed: 'live', livePrice: 100_100, liveAt: NOW + 90_000 }],
  ['tried under the line', {}, 53_000],
  ['tried far under it (a level near 12)', {}, 4_000],
  ['tried far over it', {}, 1_700_000],
  ['no coins behind the debt', { cbCollateralBtc: 0 }, null],
  ['no coins, a liquidation price entered', { cbCollateralBtc: 0, cbLiquidationPrice: 60_000 }, null],
  ['nothing owed', { cbLoanBalance: 0 }, null],
  ['no loan', { hasCbLoan: false }, null],
  ['Strike owed, no Strike coins', { currentBtcHeld: 0 }, null],
  ['nothing anywhere', { cbLoanBalance: 0, cbCollateralBtc: 0, currentBtcHeld: 0, advisorActualBlocBalance: 0 }, null],
];

interface Call { k: string; args: readonly unknown[]; fill: unknown; stroke: unknown; width: unknown }

/** A canvas that draws nothing and notes every call: a number that isn't finite, or a colour made of one, is a fault;
 *  with a log, each call is kept with the fill, stroke and line width it was made under. `without`: a method this browser
 *  hasn't got. */
function recorder(faults: string[], count: { n: number }, log?: Call[], measure?: (text: string, font: string) => number, without?: string): CanvasRenderingContext2D {
  const props: Record<string, unknown> = {};
  const note = (k: string, args: readonly unknown[]): void => {
    count.n++;
    log?.push({ k, args, fill: props.fillStyle, stroke: props.strokeStyle, width: props.lineWidth });
    for (const a of args) {
      if ((typeof a === 'number' && !Number.isFinite(a)) || (typeof a === 'string' && /NaN|Infinity/.test(a))) {
        faults.push(`${k}(${args.map((x) => (typeof x === 'object' ? 'object' : String(x))).join(', ')})`);
        return;
      }
    }
  };
  const gradient = { addColorStop: (...a: unknown[]): void => note('addColorStop', a) };
  return new Proxy(props, {
    get(target, k) {
      if (typeof k !== 'string') return undefined;
      if (k in target) return target[k];
      if (k === without) return undefined;
      if (k === 'measureText') return (text: string) => ({ width: measure ? measure(String(text), String(target.font ?? '')) : String(text).length * 6 });
      if (k.startsWith('create')) return (...a: unknown[]) => { note(k, a); return gradient; };
      return (...a: unknown[]): void => note(k, a);
    },
    set(target, k, v) {
      if (typeof k === 'string') { note(`${k} =`, [v]); target[k] = v; }
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}
const offscreen = (faults: string[], count: { n: number }, without?: string): void => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => recorder(faults, count, undefined, undefined, without) }) });
};
/** The Cycle Clock's leg, a share of the way along it. */
const leg = (rising: boolean, fraction: number): EngineFacts['cycle'] => ({ leg: { rising, fraction }, view: {} } as unknown as EngineFacts['cycle']);

describe('⭐ the drawing\'s two choices and its numbers', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('⭐ GAUGE — the needle rests on its dial and trembles within it; its figure wears the Dashboard\'s bar colour, in every state — as drawn too (v1.5)', () => {
    // the canvas reads these from the tokens the Dashboard's LEVEL_COLOR names (engineWiring TOKENS)
    const VARS: Tones = { ...TONES, green: 'var(--green)', amber: 'var(--amber)', red: 'var(--red)' };
    const clocks = Array.from({ length: 61 }, (_, i) => i / 60);   // a second at 60 frames, from the first (clock 0)
    const reached = new Set<string>();
    for (const [name, s, tried, o] of STATES) {
      const sc = engineScene(facts(s, o), 390, tried);
      const v = deriveSafetyView({ ...INPUTS, ...s, btcPrice: sc.price });
      const gf = sc.gaugeFig;
      // the needle: moving, within (rest − 0.6) × 0.012 of its rest past 60%, and so on the dial; still, at its rest.
      // Mutation: the tremble on the level itself (v1.4) → red: NaN at clock 0 with no coins, a swing far past the dial
      const amp = gf.needle > 0.6 ? (gf.needle - 0.6) * 0.012 : 0;
      for (const c of clocks) {
        const p = needleAt(gf, gf.needle, c, false);
        expect(Number.isFinite(p) && Math.abs(p - gf.needle) <= amp + 1e-12, `GAUGE ${name}: the needle trembles on its dial at ${c} s`).toBe(true);
        expect(needleAt(gf, gf.needle, c, true), `GAUGE ${name}: still under reduced motion`).toBe(gf.needle);
      }
      // the figure: the Dashboard's bar colour — SafetyDashboard's LEVEL_COLOR[cbLevel] — whenever the loan is on; grey
      // with none. Mutation: an infinite level's figure green, whatever the bar says → red
      expect(gaugeTone(VARS, gf), `GAUGE ${name}: the bar's colour`).toBe(gf.loan ? LEVEL_COLOR[v.cbLevel] : MAT.muted);

      // …and the drawing draws them: after a few frames, the figure in that colour and the needle's tip where needleAt
      // puts it. Mutation: drawGauge's own colour (v1.4's `s.cb.owes ? … : t.green`) or its own tremble (v1.4's) → red
      const faults: string[] = [];
      const count = { n: 0 };
      offscreen(faults, count);
      const m = newMotion();
      let log: Call[] = [];
      for (let f = 0; f < 10; f++) {
        log = [];
        drawFrame(recorder(faults, count, log), sc, m, TONES, { ts: 1_000 + f * 17, now: NOW + 60_000, dpr: 2, reduce: false, openPart: null });
      }
      const { cx, cy, r } = sc.gauge;
      const fig = log.filter((c) => c.k === 'fillText' && c.args[0] === sc.labels.gaugeText && c.args[1] === cx && c.args[2] === cy + r * 0.66);
      expect(fig.map((c) => c.fill), `GAUGE ${name}: the figure, drawn once, in the bar's colour`).toEqual([gaugeTone(TONES, gf)]);
      // the needle is a blade in the text's colour: two edges, the first out to its tip
      const tip = log.filter((c) => c.k === 'lineTo' && c.fill === TONES.text);
      expect(tip.length, `GAUGE ${name} premise: the needle drawn once`).toBe(2);
      const a0 = Math.PI * 0.75;
      const na = a0 + (Math.PI * 2.25 - a0) * Math.max(0, Math.min(1, needleAt(gf, m.gauge, m.clock, false)));
      expect(m.clock, `GAUGE ${name} premise: the picture has moved`).toBeGreaterThan(0.1);
      expect(tip[0].args[0] as number, `GAUGE ${name}: the needle's tip, x`).toBeCloseTo(cx + Math.cos(na) * r * 0.84, 9);
      expect(tip[0].args[1] as number, `GAUGE ${name}: the needle's tip, y`).toBeCloseTo(cy + Math.sin(na) * r * 0.84, 9);
      // …and the liquidation level's number lies over it: at 82–91% the needle is where the number is. Mutation: the number first → red
      const mark = log.map((c, n) => (c.k === 'fillText' && c.args[0] === sc.labels.gaugeLiqMark ? n : -1)).filter((n) => n >= 0);
      expect(mark.length, `GAUGE ${name} premise: the number, with a loan alone`).toBe(gf.loan ? 1 : 0);
      if (gf.loan) expect(mark[0], `GAUGE ${name}: the number over the needle`).toBeGreaterThan(log.indexOf(tip[1]));

      if (!Number.isFinite(v.cbLtv)) reached.add('infinite');
      if (Number.isFinite(v.cbLtv) && v.cbLtv > 1) reached.add('past the dial');
      if (gf.loan && !sc.cb.owes && v.cbLevel === 'act') reached.add('Poor with no line');
      if (!gf.loan) reached.add('no loan');
    }
    expect([...reached].sort(), 'GAUGE premise: the states that broke in v1.4 are reached, and the loan off')
      .toEqual(['Poor with no line', 'infinite', 'no loan', 'past the dial'].sort());
  });

  it('⭐ FINITE — every state draws: no infinite or NaN number, nor a colour made of one, reaches the canvas, moving or still (v1.5)', () => {
    for (const [name, s, tried, o] of STATES) {
      for (const reduce of [false, true]) {
        for (const warm of [false, true]) {
          const faults: string[] = [];
          const count = { n: 0 };
          offscreen(faults, count);
          const today = engineScene(facts(), 390, null);
          const sc = engineScene(facts(s, o), 390, tried);
          const m = newMotion();
          const ctx = recorder(faults, count);
          // from the first frame (clock 0), or from today's picture half a second in — the loans moving to this state; the
          // tape read out under a mouse from the second half second, and a finger's readout pinned from the third
          for (let f = 0; f < 90; f++) {
            if (f === 30) m.read = { x: sc.tape.x + sc.tape.w / 2, at: null };
            if (f === 60) m.read = { x: sc.tape.x + 20, at: NOW + 60_000 - 10 * 60_000 };
            drawFrame(ctx, warm && f < 30 ? today : sc, m, TONES, { ts: 1_000 + f * 17, now: NOW + 60_000 + f * 17, dpr: 2, reduce, openPart: null });
          }
          const how = `${name}${reduce ? ', reduced motion' : ''}${warm ? ', from today' : ''}`;
          expect(count.n, `FINITE premise: ${how} draws`).toBeGreaterThan(1_000);
          // Mutation: the needle's tremble on the level (v1.4) → NaN on the first frame with no coins → red; the charge's
          // shake on an infinite level (v1.4) → its particles at ±∞ with no coins and a liquidation price entered → red
          expect(faults.slice(0, 3), `FINITE ${how}: no infinite or NaN number reaches the canvas`).toEqual([]);
        }
      }
    }
    // …at every width the canvas has, and wherever the cycle stands: the parts are sized by the one and turned by the other
    for (const width of [300, 320, 372, 460, 700]) {
      for (const cycle of [leg(true, 0), leg(true, 0.5), leg(false, 0), leg(false, 0.4), leg(false, 1)]) {
        for (const s of [{}, { cbCollateralBtc: 0.02, currentBtcHeld: 3 }, { currentBtcHeld: 0.01 }]) {
          const faults: string[] = [];
          const count = { n: 0 };
          offscreen(faults, count);
          const sc = engineScene(facts(s, { cycle }), width, null);
          const m = newMotion();
          for (let f = 0; f < 4; f++) drawFrame(recorder(faults, count), sc, m, TONES, { ts: 1_000 + f * 17, now: NOW + 60_000, dpr: 3, reduce: false, openPart: null });
          expect(faults.slice(0, 3), `FINITE ${width} px, ${JSON.stringify(s)}`).toEqual([]);
        }
      }
    }
  });

  it('⭐ FOOT — the tape\'s foot is never cut: at every width it is drawn inside the tape\'s box — on a phone\'s tape its three lines (BL72), wider the wording its width names, a step smaller where it must be, or the next shorter one that fits (BL71 v1.1)', () => {
    // The foot is drawn from 8 px inside the box's right end, inside the box's clip: a line wider than the box loses its
    // first letters. This canvas measures 6 px a letter at 11 px, less at a smaller size.
    // Mutations: the width's wording whatever its room (v1.0) → red; nothing kept clear at the box's ends → red; one line on
    // a phone's tape (v1.1) → red; the three lines on one baseline, or under the times → red
    const sizeOf = (font: string): number => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 11);
    const wide = (text: string, font: string): number => text.length * 6 * sizeOf(font) / 11;
    const drawn = new Set<string>();
    let stepped = 0;
    let smaller = 0;
    for (let W = 300; W <= 760; W += 2) {
      const sc = engineScene(facts(), W, null);
      const box = sc.regions.find((r) => r.id === 'tape')!;   // the tape's box: its left edge and its width
      const all = liqFooters(sc.labels.liqText, sc.labels.bufferText);
      const stack = liqFooterStack(sc.labels.liqText, sc.labels.bufferText);
      const faults: string[] = [];
      const count = { n: 0 };
      offscreen(faults, count);
      const m = newMotion();
      let log: Call[] = [];
      for (let f = 0; f < 3; f++) {
        log = [];
        drawFrame(recorder(faults, count, log, wide), sc, m, TONES, { ts: 1_000 + f * 17, now: NOW + 60_000, dpr: 2, reduce: false, openPart: null });
      }
      const at = log.map((c, n) => (c.k === 'fillText' && (all.includes(String(c.args[0])) || stack.includes(String(c.args[0]))) ? n : -1)).filter((n) => n >= 0);
      const lines = at.map((n) => String(log[n].args[0]));
      const fonts = log.slice(0, at[0]).filter((c) => c.k === 'font =');
      const size = sizeOf(String(fonts[fonts.length - 1].args[0]));
      expect([10, 11], `FOOT at ${W}: its type at its size, or a step smaller`).toContain(size);
      expect(String(fonts[fonts.length - 1].args[0]), `FOOT at ${W}: in the foot's weight`).toMatch(/^600 1[01]px /);
      for (const n of at) expect(log[n].args[1], `FOOT at ${W}: drawn from 8 px inside the box's right end`).toBe(box.x + box.w - 8);
      const bottom = sc.tape.y + sc.tape.h;
      if (box.w <= FOOT_STACK_MAX_W) {
        // a phone's tape: the three lines, the price between, each inside the box 4 px clear of its left edge — or, where
        // even the smaller size doesn't fit, the price alone; the last over the times, the others above it, the plot
        // clear of the top one's capitals
        const alone = lines.length === 1 && lines[0] === all[3];
        expect(alone || lines.join(' / ') === stack.join(' / '), `FOOT at ${W}: three lines on a phone's tape, or the price alone`).toBe(true);
        if (!alone) {
          for (const line of lines) expect(box.x + box.w - 8 - line.length * 6 * size / 11 >= box.x + 4 - 1e-9, `FOOT at ${W}: "${line}" at ${size} px starts inside the box`).toBe(true);
          expect(at.map((n) => log[n].args[2]), `FOOT at ${W}: the last line over the times, the others above it`).toEqual([2, 1, 0].map((k) => bottom - 26 - k * (size + 2)));
          expect(size === 11 || stack.some((l) => l.length * 6 > box.w - 12), `FOOT at ${W}: a step smaller only where 11 px doesn't fit`).toBe(true);
          drawn.add('stack');
        } else drawn.add('alone');
        if (size === 10) smaller++;
        continue;
      }
      expect(at.length, `FOOT premise at ${W}: one line drawn`).toBe(1);
      const text = lines[0];
      const right = log[at[0]].args[1] as number;
      expect(log[at[0]].args[2], `FOOT at ${W}: one line over the times`).toBe(bottom - 26);
      const i = all.indexOf(text);
      const from = all.indexOf(liqFooter(box.w, sc.labels.liqText, sc.labels.bufferText));
      const left = (k: number, q: number): number => right - all[k].length * 6 * q / 11;
      drawn.add(String(i));
      if (i !== from) stepped++;
      if (size === 10) smaller++;
      // inside the box, 4 px clear of its left edge — or the price alone, the last resort
      expect(i === 3 || left(i, size) >= box.x + 4 - 1e-9, `FOOT at ${W}: "${text}" at ${size} px starts inside the box (${box.w} px wide)`).toBe(true);
      // the first that fits, from the width's own wording at its size
      const before: [number, number][] = [];
      for (let k = from; k <= i && k < 3; k++) for (const q of [11, 10]) if (k < i || q > size) before.push([k, q]);
      expect(i >= from && before.every(([k, q]) => left(k, q) < box.x + 4 - 1e-9), `FOOT at ${W}: the first that fits, from the width's own`).toBe(true);
    }
    expect([...drawn].sort(), 'FOOT premise: the stack, the two one-line wordings a wider tape names and the next shorter, each drawn somewhere').toEqual(['0', '1', '2', 'stack']);
    expect([stepped > 5, smaller > 5], 'FOOT premise: widths where the width\'s own wording gave way, and where a foot went a step smaller').toEqual([true, true]);
    // the plot keeps the three lines' room on a phone's tape with a Coinbase loan: their top line's capitals (8 px) and 2 px
    // more over its baseline. Mutation: the plot's usual room (50) under three lines → red
    expect([tapePadBottom(false), tapePadBottom(true)], 'FOOT the plot\'s room under its lowest price: one line, three').toEqual([50, 62]);
    expect(tapePadBottom(true) >= 26 + 2 * footLead(11) + 8 + 2, 'FOOT the plot clear of the top line').toBe(true);
  });

  it('⭐ READOUT — the tape reads out as the Dashboard\'s chart: the nearest price, a line, a dot and a box beside it; a finger\'s stays on its moment as the tape moves on (2026-11-25)', () => {
    // the snap: the nearest of the tape's prices from its left edge on, and the pen; none before the edge
    const P: TapePoint[] = [{ t: 0, p: 1 }, { t: 60, p: 2 }, { t: 120, p: 3 }];
    const pen = { t: 200, p: 9 };
    expect([29, 31, 89, 95, 161, 170, 260].map((at) => readPoint(P, pen, at, 0)?.p), 'READOUT the nearest, the pen too').toEqual([1, 2, 2, 3, 9, 9, 9]);
    expect(readPoint(P, pen, 70, 61)?.p, 'READOUT none left of the edge: the next').toBe(3);
    expect(readPoint(P, pen, 40, 61), 'READOUT a moment the tape has moved past: none').toBe(null);
    expect(readPoint([], pen, 50, 0)?.p, 'READOUT the pen alone').toBe(9);
    // the box: 10 px right of its line, or left of it where the chart ends, inside the chart either way
    expect([readBoxX(100, 80, 8, 300), readBoxX(250, 80, 8, 300), readBoxX(20, 280, 8, 300)], 'READOUT the box beside its line').toEqual([110, 160, 12]);

    // as drawn: a mouse a little right of a minute's close, over the tape's middle
    const sc = engineScene(facts(), 390, null);
    const now = NOW + 60_000;
    const faults: string[] = [];
    const count = { n: 0 };
    offscreen(faults, count);
    const m = newMotion();
    const frame = (at: number): Call[] => {
      const log: Call[] = [];
      drawFrame(recorder(faults, count, log), sc, m, TONES, { ts: 1_000 + (at - now) / 10, now: at, dpr: 2, reduce: false, openPart: null });
      return log;
    };
    for (let f = 0; f < 3; f++) frame(now);
    const c = m.chart!;
    expect(c, 'READOUT premise: the chart as drawn').not.toBe(null);
    expect(frame(now).some((q) => q.k === 'fillText' && String(q.args[0]).startsWith('BTC : ')), 'READOUT premise: none until asked').toBe(false);
    const x = c.x0 + (c.x1 - c.x0) / 2 + 3;
    m.read = { x, at: null };
    const want = c.t0 + (x - c.x0) / (c.x1 - c.x0) * c.span;
    const pts = sc.tapePrices.closes.filter((q) => q.t >= now - TAPE_MS - 90e3);
    const q = readPoint(pts, { t: now, p: sc.realPrice }, want, c.t0)!;
    expect(Math.abs(q.t - want), 'READOUT premise: off the close by seconds, not on it').toBeGreaterThan(5_000);
    const qx = c.x0 + (q.t - c.t0) / c.span * (c.x1 - c.x0);
    const lineTone = MAT.faint;   // a manual price: the tape's line is the paint's faint grey, as the prototypes draw it held
    expect(sc.feed, 'READOUT premise: a held price').toBe('manual');
    const drawn = (log: Call[]) => ({
      line: log.filter((k) => k.k === 'moveTo' && k.stroke === wh(0.7)).map((k) => k.args[0] as number),
      dot: log.filter((k) => k.k === 'arc' && k.args[2] === 4 && k.fill === lineTone && k.stroke === wh(1)).map((k) => k.args[0] as number),
      text: log.filter((k) => k.k === 'fillText' && (k.args[0] === readoutTime(q.t) || k.args[0] === readoutPrice(q.p))).map((k) => [k.args[0], k.fill]),
      box: log.filter((k) => k.k === 'fill' && k.fill === TONES.card).length,
    });
    // Mutation: the line at the pointer, not the price → red; the time or the price off the snapped point → red
    const a = drawn(frame(now));
    expect(a.line.length, 'READOUT one line').toBe(1);
    expect(a.line[0], 'READOUT the line at the nearest price, not under the pointer').toBeCloseTo(qx, 9);
    expect(a.dot, 'READOUT the dot on it, in the line\'s colour, ringed').toHaveLength(1);
    expect(a.dot[0], 'READOUT the dot\'s place').toBeCloseTo(qx, 9);
    expect(a.text, 'READOUT the box: the moment, then the price in the line\'s colour').toEqual([[readoutTime(q.t), TONES.text], [readoutPrice(q.p), lineTone]]);
    expect(a.box, 'READOUT the box on the card\'s colour').toBe(1);
    // a finger lets go there: pinned to its moment, it rides the tape as it moves on — five minutes on, further left by
    // five minutes of tape. Mutation: a pinned readout drawn where the finger was → red
    m.read = { x, at: q.t };
    const later = now + 5 * 60_000;
    const b = drawn(frame(later));
    const c2 = m.chart!;
    expect(b.text, 'READOUT pinned: the same price').toEqual(a.text);
    expect(b.line[0], 'READOUT pinned: it rides the tape').toBeCloseTo(c2.x0 + (q.t - c2.t0) / c2.span * (c2.x1 - c2.x0), 9);
    expect(a.line[0] - b.line[0], 'READOUT pinned: five minutes further left').toBeGreaterThan(20);
    // …until its moment leaves the tape: gone. Mutation: kept → red
    frame(q.t + TAPE_MS + 5 * 60_000);
    expect(m.read, 'READOUT past the tape\'s left edge: gone').toBe(null);
    // the box flips at the chart's right end, inside the chart. Mutation: always to the right → red
    m.read = { x: c.x1 - 2, at: null };
    const edge = frame(now).filter((k) => k.k === 'fillText' && String(k.args[0]).startsWith('BTC : '));
    expect(edge, 'READOUT premise: at the right end').toHaveLength(1);
    expect(edge[0].args[1] as number, 'READOUT the box flips left of its line').toBeLessThan(c.x1 - 20);
    expect(faults, 'READOUT no infinite or NaN number').toEqual([]);
  });
});

describe('⭐ what a live price does to the machine', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  const T0 = NOW + 90_000;
  const live = (p: number, t: number, held: EngineScene | null = null, o: Partial<EngineFacts> = {}): EngineScene =>
    engineScene(facts({ btcPrice: p }, { feed: 'live', livePrice: p, liveAt: t, ...o }), 390, null, held?.frame ?? null);
  /** Frames of one scene, 60 a second; the piston's height in each. */
  const play = (m: EngineMotion, sc: EngineScene, from: number, n: number, now = T0, log?: Call[]): number[] => {
    const faults: string[] = [];
    const count = { n: 0 };
    offscreen(faults, count);
    const ys: number[] = [];
    for (let f = 0; f < n; f++) {
      if (log !== undefined && f === n - 1) log.length = 0;
      ys.push(drawFrame(recorder(faults, count, log), sc, m, TONES, { ts: from + f * (1000 / 60), now: now + f * (1000 / 60), dpr: 2, reduce: false, openPart: null }));
    }
    expect(faults, 'premise: every number finite').toEqual([]);
    return ys;
  };

  it('⭐ PUSH — a price that rose lifts the piston, one that fell drops it, further the bigger the move; the first one heard, no move yet, does neither', () => {
    // the push itself. Mutation: the prototypes' 2.4 px down whichever way the price went → red
    const by = (usd: number) => pushOf({ size: Math.abs(usd) / 100_000, by: usd });
    expect([by(40), by(-40)], 'PUSH up is up (a smaller height), down is down').toEqual([-0.0004 * PUSH.perShare, 0.0004 * PUSH.perShare]);
    expect([by(1), by(-1), by(5_000), by(-5_000)], 'PUSH never too small to see, nor out of the tube').toEqual([-PUSH.min, PUSH.min, -PUSH.max, PUSH.max]);
    expect(by(0), 'PUSH no move, no push').toBe(0);

    // as drawn: two engines alike but for the way the price went — their idle stroke is the same, frame for frame
    const run = (usd: number): number[] => {
      const m = newMotion();
      const a = live(100_000, T0);
      play(m, a, 1_000, 60);
      return play(m, live(100_000 + usd, T0 + 1_000, a), 2_000, 90, T0 + 1_000);
    };
    const gap = (usd: number): number => {
      const [up, down] = [run(usd), run(-usd)];
      return Math.max(...up.map((y, i) => down[i] - y));
    };
    const still = (usd: number): number => {   // the same two prices on the tube's own scale, no push
      const sc = live(100_000, T0);
      return Math.abs(live(100_000 + usd, T0, sc).yP - live(100_000 - usd, T0, sc).yP);
    };
    // Mutation: the push drawn the same way for both, or not at all → red
    expect(still(40), 'PUSH premise: $40 is a fifth of a pixel on the tube\'s own scale').toBeLessThan(0.3);
    expect(gap(40), 'PUSH drawn: $40 up and $40 down stand well apart').toBeGreaterThan(1.6 * 0.0004 * PUSH.perShare);
    expect(gap(400), 'PUSH drawn: $400 further').toBeGreaterThan(gap(40) + 3);

    // the first price heard: the motor catches, the piston stays. Mutation: it lifts as if the price had risen → red
    const m = newMotion();
    const cold = engineScene(facts(), 390, null);
    play(m, cold, 1_000, 60, NOW + 60_000);
    const first = live(100_000, T0, cold);
    const ys = play(m, first, 2_000, 90);
    expect(m.ticks.length, 'PUSH premise: the first price is heard').toBe(1);
    expect(Math.max(...ys.map((y) => Math.abs(y - first.yP))), 'PUSH the first price: the idle stroke alone').toBeLessThan(1.4);
  });

  it('⭐ TURN — the motor settles at the last half hour\'s roughness, not at how often prices land', () => {
    const quiet = CANDLES.map((c) => ({ ...c, price: 100_000 }));
    const rough = CANDLES.map((c, i) => ({ ...c, price: i % 2 === 0 ? 100_000 : 102_000 }));
    const settled = (candles: typeof CANDLES): number => {
      const m = newMotion();
      play(m, live(100_000, T0, null, { candles }), 1_000, 600);   // ten seconds, no new price
      return m.spinV;
    };
    // Mutation: the prices' own pace back in the speed → red (both would turn alike)
    expect(settled(quiet), 'TURN a flat half hour').toBeCloseTo(MOTOR.calm, 1);
    expect(settled(rough), 'TURN 2% in half an hour').toBeCloseTo(MOTOR.rough, 1);
  });

  it('⭐ SLEPT — after the phone sleeps the tape runs through the minutes it missed, not straight across them; under the gap it goes on', () => {
    const m = newMotion();
    const before = live(100_000, T0);
    play(m, before, 1_000, 5);
    play(m, live(100_020, T0 + 1_000, before), 2_000, 5, T0 + 1_000);
    expect(m.ticks.length, 'SLEPT premise: two prices heard').toBe(2);
    // ten minutes on: the minute closes for them have come, with a dip in the middle
    const wake = T0 + 11 * 60_000;
    const missed = Array.from({ length: 61 }, (_, i) => ({ t: wake - 60_000 - (60 - i) * 60_000, price: i >= 53 && i <= 57 ? 98_000 : 100_000 }));
    const log: Call[] = [];
    const sc = live(100_040, wake, before, { candles: missed });
    play(m, sc, 700_000, 40, wake, log);
    expect(m.ticks, 'SLEPT the tape starts over from the new price').toEqual([{ t: wake, p: 100_040 }]);
    const c = m.chart!;
    const slept = sc.tapePrices.closes.filter((q) => q.t > T0 + 1_000 && q.t < wake - 20_000);
    expect(slept.length, 'SLEPT premise: a close for each minute slept').toBeGreaterThan(8);
    expect(Math.min(...slept.map((q) => q.p)), 'SLEPT premise: the dip is among them').toBe(98_000);
    const xs = log.filter((k) => k.k === 'lineTo').map((k) => k.args[0] as number);
    // Mutation: the old prices kept (a flat line over the dip, as the Engine drew it until now) → red
    for (const q of slept) {
      const x = c.x0 + (q.t - c.t0) / c.span * (c.x1 - c.x0);
      expect(xs.some((v) => Math.abs(v - x) < 0.01), `SLEPT the line runs through the close ${Math.round((wake - q.t) / 60_000)} minutes back`).toBe(true);
    }
    // a minute without a price is no gap. Mutation: any pause starts it over → red
    const k = newMotion();
    play(k, before, 1_000, 5);
    play(k, live(100_010, T0 + 60_000, before), 2_000, 5, T0 + 60_000);
    expect(k.ticks.map((q) => q.p), 'SLEPT a minute apart: the next point').toEqual([100_000, 100_010]);
  });
});

describe('⭐ what is drawn beside the tube, and when every frame counts', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const draw = (sc: EngineScene, m: EngineMotion = newMotion(), n = 3, from = 1_000): Call[] => {
    const faults: string[] = [];
    const count = { n: 0 };
    offscreen(faults, count);
    let log: Call[] = [];
    for (let f = 0; f < n; f++) {
      log = [];
      drawFrame(recorder(faults, count, log), sc, m, TONES, { ts: from + f * (1000 / 60), now: NOW + 60_000, dpr: 2, reduce: false, openPart: null });
    }
    return log;
  };

  it('⭐ RAIL DRAWN — the room over the red line in the colours the loan would wear there: green, amber, red, each as far as its price', () => {
    // each stretch of the rail as drawn: its colour, where it starts and where it ends
    const rail = (sc: EngineScene): [unknown, number, number][] => {
      const x = sc.bay.right + 9.5;
      const log = draw(sc);
      return log.flatMap((c, i) => (c.k === 'moveTo' && c.args[0] === x && log[i + 1]?.k === 'lineTo' && log[i + 1].args[0] === x
        ? [[c.stroke, c.args[1] as number, log[i + 1].args[1] as number] as [unknown, number, number]] : []));
    };
    const heightOf = (sc: EngineScene, p: number): number => sc.bot - (Math.log(p) - Math.log(sc.scale.lo)) / (Math.log(sc.scale.hi) - Math.log(sc.scale.lo)) * (sc.bot - sc.top);
    const day = engineScene(facts(), 390, null);
    const got = rail(day);
    expect(got.map((r) => r[0]), 'RAIL DRAWN from the piston down').toEqual([TONES.green, TONES.amber, TONES.red]);
    // Mutation: the whole of it in today's colour (as it was), or the two turns swapped → red
    expect(got[0][2], 'RAIL DRAWN green ends where the level turns Fair').toBeCloseTo(heightOf(day, day.rail!.watch), 6);
    expect(got[1][2], 'RAIL DRAWN amber ends where it turns Poor').toBeCloseTo(heightOf(day, day.rail!.act), 6);
    expect([got[1][1], got[2][1]], 'RAIL DRAWN each from where the last ended').toEqual([got[0][2], got[1][2]]);
    expect(got[2][2], 'RAIL DRAWN red down to the liquidation price').toBeCloseTo(day.cb.yF! - 2, 6);
    // a price inside the amber, then the red: only what is under the piston is drawn
    const at = (p: number) => rail(engineScene(facts(), 390, p, day.frame)).map((r) => r[0]);
    expect([at(64_000), at(60_800)], 'RAIL DRAWN only what is left').toEqual([[TONES.amber, TONES.red], [TONES.red]]);
  });

  it('⭐ TRAVELLING — every frame counts while a hand, a price or a scale is on its way, and only then', () => {
    const m = newMotion();
    const day = engineScene(facts(), 390, null);
    expect(travelling(day, m), 'TRAVELLING the first frame').toBe(true);
    draw(day, m, 120);
    expect(travelling(day, m), 'TRAVELLING at rest').toBe(false);
    // Mutation: a price's way drawn at thirty a second → red
    const fell = engineScene(facts({ btcPrice: 90_000 }), 390, null, day.frame);
    expect(travelling(fell, m), 'TRAVELLING a price on its way').toBe(true);
    draw(fell, m, 120, 5_000);
    expect(travelling(fell, m), 'TRAVELLING …and there').toBe(false);
    const wide = engineScene(facts({ btcPrice: 90_000 }), 390, 400_000, fell.frame);
    expect(travelling(wide, m), 'TRAVELLING a new scale').toBe(true);
    draw(wide, m, 240, 9_000);
    expect(travelling(wide, m), 'TRAVELLING …settled').toBe(false);
    m.held = true;
    expect(travelling(wide, m), 'TRAVELLING a hand on the piston, moving or not').toBe(true);
    // with no loan there is no red line to wait for
    const bare = newMotion();
    const none = engineScene(facts({ hasCbLoan: false }), 390, null);
    draw(none, bare, 120);
    expect(travelling(none, bare), 'TRAVELLING no loan: at rest too').toBe(false);
  });
});

describe('⭐ the machine\'s parts, made to look their best (2026-12-23)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const T0 = NOW + 90_000;
  const at = (p: number, t: number, held: EngineScene | null = null, o: Partial<SafetyViewInputs> = {}, width = 390): EngineScene =>
    engineScene(facts({ btcPrice: p, ...o }, { feed: 'live', livePrice: p, liveAt: t }), width, null, held?.frame ?? null);

  it('⭐ DRAWN ONCE — a part that stands still is painted once and kept: live or falling, a frame paints none again; a new width, sharpness or holding paints them anew', () => {
    const faults: string[] = [];
    const paints = { n: 0 };   // every call made off the screen, where the parts are painted
    offscreen(faults, paints);
    const m = newMotion();
    let ts = 1_000;
    const run = (sc: EngineScene, n: number, dpr = 3): number => {
      const before = paints.n;
      for (let f = 0; f < n; f++) { ts += 1000 / 60; drawFrame(recorder(faults, { n: 0 }), sc, m, TONES, { ts, now: T0 + ts, dpr, reduce: false, openPart: null }); }
      return paints.n - before;
    };
    const day = at(100_000, T0);
    expect(run(day, 1), 'DRAWN ONCE premise: the first frame paints the parts').toBeGreaterThan(2_000);
    run(at(100_040, T0 + 1_000, day), 60); run(at(100_000, T0 + 2_000, day), 60);   // a rise and a fall: their sparks' two glows
    // Mutation: a part keyed on what moves (the piston's height, the clock), or none kept at all → red
    expect(run(day, 240), 'DRAWN ONCE at rest: nothing').toBe(0);
    expect(run(at(99_600, T0 + 3_000, day), 120), 'DRAWN ONCE a price on its way: nothing').toBe(0);
    expect(run(at(99_600, T0 + 3_000, day), 2, 2), 'DRAWN ONCE a new sharpness').toBeGreaterThan(2_000);
    expect(run(at(99_600, T0 + 3_000, null, {}, 400), 2, 2), 'DRAWN ONCE a new width').toBeGreaterThan(500);
    const more = at(99_600, T0 + 3_000, null, { cbCollateralBtc: 1.4 }, 400);
    expect(run(more, 2, 2), 'DRAWN ONCE more coins, a wider tube').toBeGreaterThan(500);
    run(more, 180, 2);
    expect(run(more, 60, 2), 'DRAWN ONCE …and kept again once they are there').toBe(0);
    expect(faults, 'DRAWN ONCE every number finite').toEqual([]);
  });

  it('⭐ LET GO — a picture that closes frees every canvas it kept, and its own; drawn again, it paints them anew', () => {
    const faults: string[] = [];
    const paints = { n: 0 };
    offscreen(faults, paints);
    const m = newMotion();
    const frame = (ts: number): void => { drawFrame(recorder(faults, { n: 0 }), at(100_000, T0), m, TONES, { ts, now: T0, dpr: 3, reduce: false, openPart: null }); };
    frame(1_000);
    const kept = [...[...m.layers.values()].map((l) => l.cv), ...m.sprites.values()];
    expect(kept.length, 'LET GO premise: it keeps its parts and its glows').toBeGreaterThan(10);
    expect(kept.every((c) => c.width > 0 && c.height > 0), 'LET GO premise: each a picture').toBe(true);
    const own = { width: 1_170, height: 2_064 } as HTMLCanvasElement;
    letGo(m, own);
    // Mutation: the lists emptied alone, the canvases left to the browser (as it shipped) → red
    expect([...kept, own].map((c) => c.width * c.height).filter((px) => px !== 0), 'LET GO every one of them is empty').toEqual([]);
    expect([m.layers.size, m.sprites.size], 'LET GO …and forgotten').toEqual([0, 0]);
    const before = paints.n;
    frame(1_017);
    expect(paints.n - before, 'LET GO drawn again, painted again').toBeGreaterThan(2_000);
    expect(faults, 'LET GO every number finite').toEqual([]);
  });

  it('⭐ ONE HEIGHT — the piston\'s foot stands at the price and the red line at the liquidation price, each inside its glass, wherever the two are', () => {
    for (const [p, owed] of [[100_000, 50_000], [62_000, 50_000], [140_000, 30_000], [100_000, 70_000]] as const) {
      const faults: string[] = [];
      const count = { n: 0 };
      offscreen(faults, count);
      const sc = at(p, T0, null, { cbLoanBalance: owed });
      const log: Call[] = [];
      const y = drawFrame(recorder(faults, count, log), sc, newMotion(), TONES, { ts: 1_000, now: T0, dpr: 3, reduce: true, openPart: null });
      expect(y, `ONE HEIGHT premise: $${p}, still, at its place`).toBeCloseTo(sc.yP, 9);
      const { cX, cW, sX, sW } = sc.bay;
      for (const [x, w] of [[cX, cW], [sX, sW]] as const) {
        const wall = glassWall(w);
        const room = w - wall * 2;
        const d = pistonDims(room);
        // the piston's own picture: as wide as the room inside the glass, a pixel of air round it
        const pic = log.filter((c) => c.k === 'drawImage' && c.args.length === 5 && Math.abs((c.args[1] as number) - (x + wall - 1)) < 1e-6);
        // Mutation: the piston as wide as the tube (it hung over the glass, as a lid) → red
        expect(pic.length, `ONE HEIGHT $${p}: a piston in the glass at ${x.toFixed(0)}`).toBe(1);
        // Mutation: its foot off its place by the crown's height → red
        expect((pic[0].args[2] as number) + d.h + d.ry + 1, `ONE HEIGHT $${p}: its foot at the price`).toBeCloseTo(sc.yP, 9);
      }
      // the red line across the glass. Mutation: drawn at the plate's thick edge, or at the piston → red
      const line = log.filter((c) => c.k === 'fillRect' && c.fill === TONES.red && c.args[0] === cX && c.args[2] === cW);
      expect(line.length, `ONE HEIGHT $${p} premise: the red line drawn once`).toBe(1);
      expect((line[0].args[1] as number) + (line[0].args[3] as number) / 2, `ONE HEIGHT $${p}: the red line at the liquidation price`).toBeCloseTo(sc.cb.yF!, 9);
    }
  });

  it('⭐ NAMES CLEAR — the two pipes pass outside the names under the tubes, at every width and size of loan: nothing is drawn behind a word', () => {
    // a letter as wide as this type's widest line runs ("owe $22.0K" is 69 px at 12)
    const measure = (text: string, font: string): number => text.length * 0.58 * Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
    const seen = new Set<string>();
    for (let width = 300; width <= 760; width += 4) {
      for (const [how, s] of [
        ['both', {}], ['a big Coinbase loan', { cbLoanBalance: 1_250_000, cbCollateralBtc: 30, advisorActualBlocBalance: 420_000, currentBtcHeld: 12 }],
        ['a wide Strike', { currentBtcHeld: 3, advisorActualBlocBalance: 96_000, cbCollateralBtc: 0.4, cbLoanBalance: 12_000 }], ['no Strike coins', { currentBtcHeld: 0, advisorActualBlocBalance: 0 }],
        ['nothing owed', { cbLoanBalance: 0, advisorActualBlocBalance: 0 }], ['a narrow Coinbase', { cbCollateralBtc: 0.02, cbLoanBalance: 900, currentBtcHeld: 3 }],
      ] as const) {
        const faults: string[] = [];
        const count = { n: 0 };
        offscreen(faults, count);
        const sc = engineScene(facts(s), width, null);
        const log: Call[] = [];
        drawFrame(recorder(faults, count, log, measure), sc, newMotion(), TONES, { ts: 1_000, now: NOW, dpr: 2, reduce: true, openPart: null });
        // the upright stretch of each pipe: where the flow turns off the floor's level
        const turns = log.filter((c) => c.k === 'arcTo' && c.args[1] === sc.flowY).map((c) => c.args[0] as number);
        expect(new Set(turns).size, `NAMES CLEAR ${how}, ${width} px premise: the two pipes`).toBe(2);
        const words = [sc.labels.cbName, sc.labels.cbCoins, sc.labels.cbOwe, sc.labels.skName, sc.labels.skCoins, sc.labels.skOwe];
        const names = log.filter((c) => c.k === 'fillText' && words.includes(c.args[0] as string) && (c.args[2] as number) >= sc.under && (c.args[2] as number) <= sc.under + 28);
        expect(names.length, `NAMES CLEAR ${how}, ${width} px premise: the names are drawn`).toBeGreaterThanOrEqual(2);
        for (const n of names) {
          const w = measure(n.args[0] as string, '12px') / 2;
          const x = n.args[1] as number;
          for (const at of turns) {
            // Mutation: a pipe that goes down beside the bed, whatever the names' width (a narrow bay's ran through them) → red
            const gap = at < x ? x - w - at : at - (x + w);
            expect(gap, `NAMES CLEAR ${how}, ${width} px: "${String(n.args[0])}" and the pipe at ${at.toFixed(0)}`).toBeGreaterThan(5.2);
          }
          seen.add(how);
        }
      }
    }
    expect(seen.size, 'NAMES CLEAR premise: every kind of loan').toBe(6);
  });

  it('⭐ OLD BROWSER — one without a gradient that goes round still draws every part, lit straight across', () => {
    const faults: string[] = [];
    const count = { n: 0 };
    offscreen(faults, count, 'createConicGradient');
    const m = newMotion();
    const ctx = recorder(faults, count, undefined, undefined, 'createConicGradient');
    // Mutation: the round gradient called without asking → red (it throws)
    expect(() => { for (let f = 0; f < 3; f++) drawFrame(ctx, at(100_000, T0), m, TONES, { ts: 1_000 + f * 17, now: T0, dpr: 3, reduce: false, openPart: null }); },
      'OLD BROWSER it draws').not.toThrow();
    expect(count.n, 'OLD BROWSER premise: it drew the parts').toBeGreaterThan(2_000);
    expect(faults, 'OLD BROWSER every number finite').toEqual([]);
  });
});
