import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MAT, al, wh } from '../../Engine/enginePalette';
import type { TapePoint } from '../../Engine/engineScene';
import { readoutTime, tapeClock } from '../../Engine/engineView';
import { TAPE_FILL_TOP, TAPE_GAP_MS, readPoint } from '../../Engine/tapeDraw';
import { fmtUSD, fmtUSDCents } from '../../../utils/format';
import { drawStrip, hearStrip, newStripMotion, type StripFrame, type StripMotion, type StripTones } from '../liveStripDraw';
import {
  LIVE_OPENS_ON, LIVE_PILL, PEN_GUTTER, STRIP_H, STRIP_NO_PRICES, STRIP_PAD_BOTTOM, STRIP_PAD_TOP, STRIP_WAITING,
  otherWindow, stripAria, stripEmpty, stripFeed, stripGrey, stripReadPrice, stripTitle, stripTone,
} from '../liveStripView';

/**
 * ⚠ The price chart's LIVE strip (BL65): the chart opens on the Engine's tape — the market's price second by second — its
 * pill before 1H · 1D · 1W. Its frame is pure, so it is drawn here on a canvas that draws nothing and notes each call; the
 * component's wiring (the per-second channel only while on screen, the frame loop, the hand) is read off its source: this
 * repo has no component-render harness. Synthetic, round prices (this repo is public). Each ⭐ names the edit that turns
 * it red.
 */

const ROOT = process.cwd();
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const importsOf = (src: string): string[] => [...src.matchAll(/^import[\s\S]*?from '([^']+)';/gm)].map((m) => m[1]);
const DIR = 'src/components/SimpleMode';
const STRIP = strip(read(`${DIR}/LiveStrip.tsx`));
const FRAME = read(`${DIR}/liveStripDraw.ts`);
const WORDS = read(`${DIR}/liveStripView.ts`);
const CHART = strip(read(`${DIR}/PriceChart.tsx`));
const CSS = strip(read(`${DIR}/LiveStrip.module.css`));

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) { if (name !== '__tests__') out.push(...sources(p)); }
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const TONES: StripTones = { green: '#00ff00', red: '#ff0000', muted: '#888888', card: '#111111', border: '#222222', text: '#ffffff', font: 'Test Sans' };
const NOW = new Date(2026, 10, 23, 14, 7, 3).getTime();   // 23 Nov 2026, 2:07:03 PM on this device
const W = 358;
const X1 = W - PEN_GUTTER;
/** Forty invented minute closes, the newest 20 s ago: $100,000 rising $10 a minute to $100,390. */
const CLOSES: TapePoint[] = Array.from({ length: 40 }, (_, i) => ({ t: NOW - 20_000 - (39 - i) * 60_000, p: 100_000 + i * 10 }));
const LIVE: TapePoint = { t: NOW - 1_000, p: 100_500 };

interface Call { k: string; args: readonly unknown[]; fill: unknown; stroke: unknown; width: unknown; font: unknown }

/** A canvas that draws nothing and notes every call, with the fill, stroke, line width and font it was made under; a
 *  number that isn't finite, or a colour made of one, is a fault. */
function recorder(faults: string[], log: Call[]): CanvasRenderingContext2D {
  const props: Record<string, unknown> = {};
  const note = (k: string, args: readonly unknown[]): void => {
    log.push({ k, args, fill: props.fillStyle, stroke: props.strokeStyle, width: props.lineWidth, font: props.font });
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
      if (k === 'measureText') return (text: string) => ({ width: String(text).length * 6 });
      if (k.startsWith('create')) return (...a: unknown[]) => { note(k, a); return gradient; };
      return (...a: unknown[]): void => note(k, a);
    },
    set(target, k, v) {
      if (typeof k === 'string') { note(`${k} =`, [v]); target[k] = v; }
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** One frame of the strip at `at` (16 ms of frame time for every 16 ms of clock), noted. */
function shoot(m: StripMotion, at: number, o: Partial<StripFrame> = {}): { log: Call[]; faults: string[]; out: ReturnType<typeof drawStrip> } {
  const log: Call[] = [];
  const faults: string[] = [];
  const out = drawStrip(recorder(faults, log), m, TONES, {
    ts: 1_000 + (at - NOW), now: at, dpr: 2, reduce: false, W, H: STRIP_H, closes: CLOSES, live: LIVE, isLive: true, failed: false, windowMin: 5,
    money: fmtUSDCents, tone: 'up', ...o,
  });
  return { log, faults, out };
}
const texts = (log: Call[]): string[] => log.filter((c) => c.k === 'fillText').map((c) => String(c.args[0]));
const arcs = (log: Call[]): number[] => log.filter((c) => c.k === 'arc').map((c) => c.args[2] as number);
/** The price line as drawn: the points of the path stroked in `tone`, 2 px wide. */
function linePoints(log: Call[], tone: string): [number, number][] {
  const end = log.findIndex((c) => c.k === 'stroke' && c.stroke === tone && c.width === 2);
  if (end < 0) return [];
  let start = end;
  while (start > 0 && log[start].k !== 'beginPath') start--;
  return log.slice(start, end).filter((c) => c.k === 'moveTo' || c.k === 'lineTo').map((c) => [c.args[0] as number, c.args[1] as number]);
}
/** Where the plot puts a price, by the strip's own pads (the scale as the frame left it). */
const yOf = (m: StripMotion, p: number): number => STRIP_H - STRIP_PAD_BOTTOM - (p - m.llo) / (m.lhi - m.llo) * (STRIP_H - STRIP_PAD_TOP - STRIP_PAD_BOTTOM);

describe('⭐ the price chart\'s LIVE strip (BL65) — its words and its frame', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('⭐ STRIP WORDS — the pill, the window in the corner by the feed\'s state, what a press does, the readout\'s price in the chart\'s dollars', () => {
    expect(LIVE_PILL, 'STRIP WORDS the pill').toBe('LIVE');
    // Mutation: opening on 5 again (BL65's default, until BL71) → red; a third window → red
    expect([LIVE_OPENS_ON, otherWindow(5), otherWindow(30)], 'STRIP WORDS it opens on 30; a tap goes to the other').toEqual([30, 30, 5]);
    expect([stripTitle('live', 5, 0), stripTitle('live', 30, 0), stripTitle('off', 5, 0), stripTitle('off', 30, 3)], 'STRIP WORDS the window, named')
      .toEqual(['Live · last 5 min', 'Live · last 30 min', 'Last 5 min', 'Last 30 min']);
    expect([stripTitle('stale', 5, 7), stripTitle('stale', 30, 0), stripTitle('stale', 30, 540)], 'STRIP WORDS a last price that is old says so, whatever the window')
      .toEqual(['Last price 7 min ago', 'Last price 1 min ago', 'Last price 9 hours ago']);
    // the feed, as everywhere: "live" is its own to say (Batch 1b, `LiveTick.live`), never an age read here. Mutation: the strip's own limit → red
    expect([stripFeed(null, false), stripFeed(null, true), stripFeed(NOW - 1_000, true), stripFeed(NOW - 1_000, false)], 'STRIP WORDS the feed').toEqual(['off', 'off', 'live', 'stale']);
    expect([stripAria(5), stripAria(30)], 'STRIP WORDS to a screen reader').toEqual([
      "Bitcoin's live price, the last 5 minutes. Press to show the last 30 minutes.",
      "Bitcoin's live price, the last 30 minutes. Press to show the last 5 minutes.",
    ]);
    // the chart's own dollars: whole on the viewer's home, to the cent on THIS MONTH and Daily — as its tooltip prints them
    expect([stripReadPrice(100_011.4, fmtUSD), stripReadPrice(100_011.4, fmtUSDCents)], 'STRIP WORDS the readout\'s price')
      .toEqual(['BTC : $100,011', 'BTC : $100,011.40']);
    expect([STRIP_WAITING, STRIP_NO_PRICES, stripEmpty(false), stripEmpty(true)], 'STRIP WORDS nothing to draw: it waits; its history failed: it says so')
      .toEqual(['Waiting for prices', 'No prices right now', 'Waiting for prices', 'No prices right now']);
    expect(STRIP_H, 'STRIP WORDS as tall as the chart it stands in for').toBe(120);
    expect(read(`${DIR}/PriceChart.module.css`), 'STRIP WORDS premise: the chart\'s height').toMatch(/\.chartArea \{[^}]*min-height: 120px;/);
    expect(CSS, 'STRIP WORDS its slot as tall').toMatch(/\.strip \{[^}]*height: 120px;/);
    // its plot's room: 30 over (the corner's words, the readout's box), 24 under (the times), 20 right of the pen (its glow)
    expect([STRIP_PAD_TOP, STRIP_PAD_BOTTOM, PEN_GUTTER], 'STRIP WORDS the plot\'s room').toEqual([30, 24, 20]);
  });

  it('⭐ TAPE CLOCK — the times along the tape, on the 12-hour clock as the readout\'s and the price bar\'s (BL68), the Engine\'s tape too; to the second on a short span', () => {
    const t = (h: number, m: number, sec: number): number => new Date(2026, 10, 23, h, m, sec).getTime();
    // Mutation: the prototypes' 24-hour clock ("13:05") → red; midnight as "0:00" → red
    expect([tapeClock(t(13, 5, 30), false), tapeClock(t(8, 9, 0), false), tapeClock(t(0, 0, 9), false), tapeClock(t(12, 30, 0), false), tapeClock(t(23, 59, 59), false)], 'TAPE CLOCK hours and minutes')
      .toEqual(['1:05', '8:09', '12:00', '12:30', '11:59']);
    expect([tapeClock(t(13, 5, 30), true), tapeClock(t(0, 0, 9), true)], 'TAPE CLOCK to the second').toEqual(['1:05:30', '12:00:09']);
    // …and the readout names the moment whole, with its half of the day
    expect(readoutTime(t(13, 5, 30)).replace(/\s/g, ' '), 'TAPE CLOCK premise: the readout\'s clock').toBe('1:05:30 PM');
  });

  it('⭐ STRIP FINITE — every state draws: no infinite or NaN number, nor a colour made of one, reaches the canvas, moving or still', () => {
    const STATES: [name: string, o: Partial<StripFrame>][] = [
      ['live, with its history', {}],
      ['live, no history yet', { closes: [] }],
      ['history only', { live: null }],
      ['nothing', { closes: [], live: null }],
      ['nothing, the history failed', { closes: [], live: null, failed: true }],
      ['a stale last price', { live: { t: NOW - 12 * 60_000, p: 100_500 }, isLive: false }],
      ['an old history only', { live: null, closes: CLOSES.map((q) => ({ t: q.t - 3 * 3_600_000, p: q.p })) }],
      ['one flat price', { closes: CLOSES.map((q) => ({ t: q.t, p: 100_000 })), live: { t: NOW - 1_000, p: 100_000 } }],
    ];
    let frames = 0;
    for (const [name, o] of STATES) {
      for (const reduce of [false, true]) {
        for (const width of [248, W, 1_100]) {
          const m = newStripMotion();
          const all: string[] = [];
          let calls = 0;
          let price = o.live?.p ?? 100_500;
          // a second and a half of frames, a price each half second walking $7 at a time, the window changed on the way,
          // the tape read under a mouse and then pinned
          for (let f = 0; f < 90; f++) {
            const at = NOW + f * 17;
            if (f === 30) m.read = { x: width / 2, at: null };
            if (f === 60) m.read = { x: 30, at: NOW - 2 * 60_000 };
            if (f % 30 === 29) price += f % 60 === 29 ? 7 : -3;
            const live = o.live === undefined ? { t: at - (f % 30) * 17, p: price } : o.live;
            const { log, faults } = shoot(m, at, { ...o, live, reduce, W: width, windowMin: f < 45 ? 5 : 30 });
            calls += log.length; frames++;
            all.push(...faults);
          }
          const how = `${name}${reduce ? ', reduced motion' : ''}, ${width} px`;
          expect(calls, `STRIP FINITE premise: ${how} draws`).toBeGreaterThan(90 * 10);   // the waiting words alone are 12 calls a frame (BL72: no box)
          expect(all.slice(0, 3), `STRIP FINITE ${how}`).toEqual([]);
        }
      }
    }
    expect(frames, 'STRIP FINITE premise: every state, both motions, three widths').toBe(8 * 2 * 3 * 90);
  });

  it('⭐ WAITING — with no live price and no close inside its window the strip says it waits, and draws no pen: never an old price as today\'s; its history failed, it says there are none', () => {
    const none = shoot(newStripMotion(), NOW, { closes: [], live: null });
    expect(texts(none.log), 'WAITING nothing at all').toEqual(['Last 5 min', STRIP_WAITING]);
    expect(arcs(none.log), 'WAITING no pen').toEqual([]);
    expect(none.out, 'WAITING what the canvas says').toEqual({ feed: 'off', read: '', empty: STRIP_WAITING });
    // BL23: a history that never answers ends as failed, and the chart says so — the strip too, with nothing to draw.
    // Mutation: waiting for good → red
    const failed = shoot(newStripMotion(), NOW, { closes: [], live: null, failed: true });
    expect(texts(failed.log), 'WAITING the history failed, nothing to draw').toEqual(['Last 5 min', STRIP_NO_PRICES]);
    expect(failed.out.empty, 'WAITING …said on the canvas').toBe(STRIP_NO_PRICES);
    // …but a live price draws whatever the history did
    const live = shoot(newStripMotion(), NOW, { closes: [], failed: true });
    expect([texts(live.log).includes(STRIP_NO_PRICES), live.out.empty, arcs(live.log).includes(3.4)], 'WAITING a failed history with a live price: the tape').toEqual([false, '', true]);
    // a history 20 minutes old (offline): outside the last 5 minutes — waiting; inside the last 30 — drawn, in the paint's
    // faint grey, its pen at that close. Mutation: the pen at the newest close whatever its age → red
    const old = CLOSES.map((q) => ({ t: q.t - 20 * 60_000, p: q.p }));
    const five = shoot(newStripMotion(), NOW, { closes: old, live: null });
    expect(texts(five.log), 'WAITING an old history, 5 minutes').toEqual(['Last 5 min', STRIP_WAITING]);
    expect(arcs(five.log), 'WAITING no pen at a 20-minute-old price').toEqual([]);
    const m = newStripMotion();
    const thirty = shoot(m, NOW, { closes: old, live: null, windowMin: 30 });
    expect(texts(thirty.log), 'WAITING premise: inside 30 minutes it draws').not.toContain(STRIP_WAITING);
    const pen = thirty.log.filter((c) => c.k === 'arc' && c.args[2] === 3.4);
    expect(pen.map((c) => [c.args[0], c.fill]), 'WAITING the pen, faint: no live price').toEqual([[X1, MAT.faint]]);
    expect(pen[0].args[1] as number, 'WAITING at the newest close').toBeCloseTo(yOf(m, 100_390), 9);
    // v1.1 (m2) — a LIVE price older than the window sets no pen either: the feed down ten minutes with the app open and
    // no history to fall back on. The corner says how old the last price is; the strip says it waits — or, its history
    // failed, that there are none. Mutation: the pen at any live price, whatever its age (v1.0) → red
    const tenAgo: TapePoint = { t: NOW - 10 * 60_000, p: 100_500 };
    const gone = shoot(newStripMotion(), NOW, { closes: [], live: tenAgo, isLive: false });
    expect(texts(gone.log), 'WAITING a live price 10 minutes old, 5 minutes shown').toEqual(['Last price 10 min ago', STRIP_WAITING]);
    expect(arcs(gone.log), 'WAITING no pen at it').toEqual([]);
    expect(gone.out, 'WAITING what the canvas says of it').toEqual({ feed: 'stale', read: '', empty: STRIP_WAITING });
    const goneFailed = shoot(newStripMotion(), NOW, { closes: [], live: tenAgo, isLive: false, failed: true });
    expect([texts(goneFailed.log), goneFailed.out.empty], 'WAITING …its history failed too: there are none')
      .toEqual([['Last price 10 min ago', STRIP_NO_PRICES], STRIP_NO_PRICES]);
    // the line is the closes' own: the window and 90 s more
    const emptyAt = (ago: number): string => shoot(newStripMotion(), NOW, { closes: [], live: { t: NOW - ago, p: 100_500 }, isLive: false }).out.empty;
    expect([emptyAt(5 * 60_000 + 90_000), emptyAt(5 * 60_000 + 90_001)], 'WAITING the edge: the window and 90 s').toEqual(['', STRIP_WAITING]);
    // an old history under it changes nothing; a close the window still holds is where the pen rests instead
    expect(shoot(newStripMotion(), NOW, { closes: old, live: tenAgo, isLive: false }).out.empty, 'WAITING an old history too: waiting').toBe(STRIP_WAITING);
    const mc = newStripMotion();
    const onClose = shoot(mc, NOW, { live: tenAgo, isLive: false });
    const penC = onClose.log.filter((c) => c.k === 'arc' && c.args[2] === 3.4);
    expect([onClose.out.empty, penC.length], 'WAITING premise: fresh closes draw').toEqual(['', 1]);
    expect(penC[0].args[1] as number, 'WAITING the pen at the newest close, not the old live price').toBeCloseTo(yOf(mc, 100_390), 9);
    // …and inside the last 30 minutes that price is drawn, its pen faint (the feed is stale)
    const held = shoot(newStripMotion(), NOW, { closes: [], live: tenAgo, isLive: false, windowMin: 30 });
    const penH = held.log.filter((c) => c.k === 'arc' && c.args[2] === 3.4);
    expect([held.out.empty, penH.map((c) => c.fill)], 'WAITING inside 30 minutes: drawn, faint').toEqual(['', [MAT.faint]]);
  });

  it('⭐ PEN — the pen rests at the live price, at the tape\'s right end, in the line\'s colour; the plot keeps the strip\'s own room', () => {
    const m = newStripMotion();
    const { log, out } = shoot(m, NOW);
    expect(out.feed, 'PEN premise: live').toBe('live');
    const pen = log.filter((c) => c.k === 'arc' && c.args[2] === 3.4);
    // Mutation: the pen at the canvas's edge (no room for its glow) → red; the line in another colour than the headline
    // change's (BL72: green here, the day up) → red
    expect(pen.map((c) => [c.args[0], c.fill]), 'PEN at the right end, a gutter in, in the line\'s colour').toEqual([[X1, TONES.green]]);
    // Mutation: the Engine's pads (32 over, 50 under — its liquidation foot) → red
    expect(pen[0].args[1] as number, 'PEN at the live price, by the strip\'s pads').toBeCloseTo(yOf(m, LIVE.p), 9);
    expect(m.llo < 100_340 && m.lhi > LIVE.p, 'PEN premise: the scale holds the window\'s prices').toBe(true);
    const line = linePoints(log, TONES.green);
    expect(line.length, 'PEN premise: the line, price to price, to the pen').toBeGreaterThan(6);
    expect(line[line.length - 1], 'PEN the line ends at the pen').toEqual([X1, pen[0].args[1]]);
    expect(Math.min(...line.map((q) => q[1])), 'PEN the line stays under the corner\'s words').toBeGreaterThanOrEqual(STRIP_PAD_TOP);
    expect(Math.max(...line.map((q) => q[1])), 'PEN …and over the pen\'s ring room').toBeLessThanOrEqual(STRIP_H - STRIP_PAD_BOTTOM);
    // the window's name, in the corner, in the strip's own type. Mutation: the Engine's title ("Last 5 min") → red
    const title = log.filter((c) => c.k === 'fillText' && c.args[0] === 'Live · last 5 min');
    expect(title.map((c) => [c.args[1], c.args[2], c.fill, c.font]), 'PEN the corner').toEqual([[8, 16, MAT.muted, '600 11px Test Sans']]);
    // drawn plain (BL72): no price levels named, no times — the chart's other ranges show neither
    const said = texts(log);
    expect(said.filter((s) => s.startsWith('$')), 'PEN no price levels').toEqual([]);
    expect(said.filter((s) => /^\d{1,2}:\d\d$/.test(s)), 'PEN no times').toEqual([]);
    expect(said, 'PEN premise: the corner\'s words alone').toEqual(['Live · last 5 min']);
  });

  it('⭐ PLAIN — the strip is drawn as the chart\'s other ranges are (BL72): the line and its fill, in the headline change\'s colour — no box, no levels, no times, no dashed level, so nothing crosses the pen', () => {
    // The owner's look of 2026-12-09: "the line seems to be covering the btc price marker … replicate how it looks for
    // strike's btc price chart … copy the theme of the other tickers … but keep the live animation and its pulse with its
    // +/- numbers". Mutations: the Engine's look on the strip (v1.1: the box, its border through the pen, the levels and
    // their prices, the times, the dashed level) → red; the line in the bitcoin orange → red; the fill the Engine's → red
    const m = newStripMotion();
    const { log, faults } = shoot(m, NOW);
    expect(faults, 'PLAIN premise: draws').toEqual([]);
    expect(log.filter((c) => c.k === 'setLineDash').length, 'PLAIN no dashed level').toBe(0);
    expect(log.filter((c) => (c.k === 'fill' && c.fill === wh(0.018)) || (c.k === 'stroke' && c.stroke === wh(0.08))).length, 'PLAIN no box: no fill, no border').toBe(0);
    expect(log.filter((c) => c.k === 'stroke' && (c.stroke === wh(0.05) || c.stroke === wh(0.035))).length, 'PLAIN no level lines, no time lines').toBe(0);
    expect(log.filter((c) => c.k === 'arcTo' || c.k === 'roundRect').length, 'PLAIN no rounded box drawn or clipped').toBe(0);
    // what is stroked: the price line, then the pen's breath — nothing else near the pen
    const strokes = log.filter((c) => c.k === 'stroke').map((c) => [c.stroke, c.width]);
    expect(strokes[0], 'PLAIN the price line first, 2 px, in its colour').toEqual([TONES.green, 2]);
    const penTone = al(TONES.green, 0).replace(/,0\)$/, ',');   // its colour at any alpha: "rgba(0,255,0,"
    expect(strokes.length > 1 && strokes.slice(1).every(([st]) => String(st).startsWith(penTone)), 'PLAIN after it, only the pen\'s own ring, in its colour').toBe(true);
    // the fill: the chart's own gradient, from 0.22 of its colour to none (PriceChart's `priceFill`)
    const stops = log.filter((c) => c.k === 'addColorStop').map((c) => c.args);
    expect(stops, 'PLAIN the fill, as the chart\'s other ranges').toEqual([[0, al(TONES.green, 0.22)], [1, al(TONES.green, 0)]]);
    expect(TAPE_FILL_TOP, 'PLAIN the two looks\' fills: the Engine\'s unchanged').toEqual({ engine: 0.16, plain: 0.22 });
    // its colour: the headline change's — green up, red down, the muted grey of an old history; the faint grey once no price
    // has come for five minutes, as before
    const colour = (o: Partial<StripFrame>): unknown => shoot(newStripMotion(), NOW, o).log.find((c) => c.k === 'stroke' && c.width === 2)?.stroke;
    expect([colour({ tone: 'up' }), colour({ tone: 'down' }), colour({ tone: 'old' })], 'PLAIN up, down, old').toEqual([TONES.green, TONES.red, TONES.muted]);
    expect(colour({ live: { t: NOW - 6 * 60_000, p: 100_500 }, isLive: false }), 'PLAIN no price for six minutes: the faint grey').toBe(MAT.faint);
    expect([stripTone(false, true), stripTone(false, false), stripTone(true, true), stripTone(true, false)], 'PLAIN the tone, from the headline\'s change').toEqual(['up', 'down', 'old', 'old']);
    // the pen keeps its glow, its dot and its breath; a price that moved still floats its move and throws sparks (TICK)
    expect(arcs(log).sort((a, b) => a - b).slice(0, 2), 'PLAIN the pen: its dot and its glow').toEqual([3.4, 7.5]);
    // the empty strip: its words alone, no box. Mutation: the box kept there → red
    const none = shoot(newStripMotion(), NOW, { closes: [], live: null });
    expect(none.log.filter((c) => c.k === 'fill' || c.k === 'stroke').length, 'PLAIN waiting: no box').toBe(0);
  });

  it('⭐ NEVER GREY — while prices come the strip keeps the headline\'s colour, live or not: Coinbase blocked (a phone behind a VPN), the app\'s own site brings one a minute, a minute or two old. It says "Last price …", and its pen doesn\'t breathe: only a live one does (Batch 1b)', () => {
    // mutations: grey wherever the price isn't live → red; "Live" in the corner, or the pen's breath, at the site's price → red
    const grey = (ago: number): boolean => stripGrey(NOW - ago, NOW);
    expect([stripGrey(null, NOW), grey(1_000), grey(150_000), grey(5 * 60_000), grey(5 * 60_000 + 1)], 'NEVER GREY the line: five minutes, the history\'s own').toEqual([true, false, false, false, true]);
    for (const [tone, colour] of [['up', TONES.green], ['down', TONES.red]] as const) {
      const site = shoot(newStripMotion(), NOW, { live: { t: NOW - 100_000, p: 100_500 }, isLive: false, tone });
      expect(site.out.feed, 'NEVER GREY premise: not live').toBe('stale');
      expect(site.log.find((c) => c.k === 'stroke' && c.width === 2)?.stroke, `NEVER GREY the line, ${tone}`).toBe(colour);
      expect(site.log.filter((c) => c.k === 'arc' && c.args[2] === 3.4).map((c) => c.fill), `NEVER GREY the pen, ${tone}`).toEqual([colour]);
      expect(texts(site.log), 'NEVER GREY its word: the time, never "Live"').toEqual(['Last price 2 min ago']);
      expect(arcs(site.log).sort((a, b) => a - b), 'NEVER GREY the pen, still').toEqual([3.4, 7.5]);
    }
    expect(arcs(shoot(newStripMotion(), NOW).log).length, 'NEVER GREY premise: a live pen breathes').toBe(3);
  });

  it('⭐ WINDOW — the tape spans the window it is given: a first frame at once — the last 30 minutes it opens on (BL71), or the last 5 — another window eased to, and back; at once under reduced motion', () => {
    // the frame is handed its window (the strip's state, opened on LIVE_OPENS_ON: STRIP WORDS, LIVE FIRST; in a browser,
    // e2e LIVE OPENS reads the tape's left end). A first frame spans it at once, whichever it is
    const first = newStripMotion();
    shoot(first, NOW, { windowMin: LIVE_OPENS_ON });
    expect([LIVE_OPENS_ON, first.chart?.span], 'WINDOW a first frame on the window it opens on: the last 30 minutes, at once').toEqual([30, 30 * 60_000]);
    const m = newStripMotion();
    shoot(m, NOW);   // this file's frames are on the last 5 minutes unless they say otherwise (`shoot`)
    expect(m.chart?.span, 'WINDOW a first frame on 5 minutes, at once').toBe(5 * 60_000);
    expect([m.chart?.x0, m.chart?.x1], 'WINDOW the chart, edge to pen').toEqual([0, X1]);
    // Mutation: the Engine's half hour whatever the window → red
    shoot(m, NOW + 16, { windowMin: 30 });
    const eased = m.chart!.span;
    expect(eased > 5 * 60_000 && eased < 30 * 60_000, `WINDOW a tap eases there (${eased})`).toBe(true);
    for (let f = 2; f < 200; f++) shoot(m, NOW + f * 16, { windowMin: 30 });
    expect(m.chart!.span, 'WINDOW …to the last 30 minutes').toBeCloseTo(30 * 60_000, -1);
    for (let f = 200; f < 400; f++) shoot(m, NOW + f * 16, { windowMin: 5 });
    expect(m.chart!.span, 'WINDOW and back').toBeCloseTo(5 * 60_000, -1);
    // reduced motion: no easing
    const r = newStripMotion();
    shoot(r, NOW, { reduce: true });
    shoot(r, NOW + 16, { reduce: true, windowMin: 30 });
    expect(r.chart!.span, 'WINDOW reduced motion: at once').toBe(30 * 60_000);
  });

  it('⭐ TICK — a price that moved: its move floats off the pen, sparks fly its way and a ring goes out; reduced motion keeps the line and drops all three', () => {
    const run = (reduce: boolean) => {
      const m = newStripMotion();
      shoot(m, NOW, { reduce, live: { t: NOW - 100, p: 100_500 } });                    // the first live price: no move yet
      const first = { deltas: m.deltas.length, sparks: m.sparks.length };
      const { log, faults } = shoot(m, NOW + 1_000, { reduce, live: { t: NOW + 950, p: 100_521 } });   // a second on: +$21
      return { m, log, faults, first };
    };
    const a = run(false);
    expect(a.first, 'TICK premise: the first price moves nothing').toEqual({ deltas: 0, sparks: 0 });
    expect(a.m.ticks.map((q) => q.p), 'TICK premise: both prices heard').toEqual([100_500, 100_521]);
    // Mutation: no move floated on the chart → red; no sparks → red
    expect(a.m.deltas.map((d) => [d.t, d.up]), 'TICK its move, the Engine\'s word').toEqual([['+$21', true]]);
    expect(a.m.sparks.length, 'TICK seven sparks').toBe(7);
    expect(a.m.sparks.every((s) => s.vy < 0 && s.col === MAT.sparkUp), 'TICK thrown up, in the paint\'s up colour').toBe(true);
    const delta = a.log.filter((c) => c.k === 'fillText' && c.args[0] === '+$21');
    expect(delta.map((c) => [c.fill, c.args[1]]), 'TICK the move, in green, left of the pen').toEqual([[al(TONES.green, 1), X1 - 9]]);
    expect(arcs(a.log).filter((r) => r !== 7.5 && r !== 3.4).length, 'TICK the ring a fresh price sends out').toBe(1);
    expect(a.log.some((c) => c.k === 'globalCompositeOperation =' && c.args[0] === 'lighter'), 'TICK the sparks, drawn').toBe(true);
    // a fall: thrown down, in the down colour, its move in red
    const d = newStripMotion();
    shoot(d, NOW, { live: { t: NOW - 100, p: 100_500 } });
    const down = shoot(d, NOW + 1_000, { live: { t: NOW + 950, p: 100_493 } });
    expect(d.sparks.every((s) => s.col === MAT.sparkDown), 'TICK a fall: the down colour').toBe(true);
    expect(down.log.filter((c) => c.k === 'fillText' && c.args[0] === '−$7').map((c) => c.fill), 'TICK a fall: in red').toEqual([al(TONES.red, 1)]);
    // reduced motion. Mutation: the ring, the floating move or the sparks kept → red
    const b = run(true);
    expect([b.m.deltas.length, b.m.sparks.length, b.m.pulse], 'TICK reduced motion: none of the three').toEqual([0, 0, 0]);
    expect(arcs(b.log).sort(), 'TICK reduced motion: the pen alone, no ring, no breath').toEqual([3.4, 7.5]);
    expect(texts(b.log), 'TICK reduced motion: no floating move').not.toContain('+$21');
    expect(linePoints(b.log, TONES.green).length, 'TICK reduced motion keeps the line').toBeGreaterThan(6);
    expect([...a.faults, ...b.faults, ...down.faults], 'TICK no infinite or NaN number').toEqual([]);
  });

  it('⭐ AWAY — a price that lands while the strip is scrolled away still joins the tape, unanswered; a tape that heard nothing for 90 s starts over from the minute closes', () => {
    // scrolled away: no frame is drawn, the feed is on its 5-second batch — three prices land between frames
    const m = newStripMotion();
    shoot(m, NOW, { live: { t: NOW - 100, p: 100_500 } });
    for (const [dt, p] of [[5_000, 100_530], [10_000, 100_560], [15_000, 100_590]] as const) hearStrip(m, { t: NOW + dt, p }, false);
    // Mutation: prices heard in frames alone (a straight line across the time away) → red
    expect(m.ticks.map((q) => q.p), 'AWAY they join the tape').toEqual([100_500, 100_530, 100_560, 100_590]);
    expect(m.newTick, 'AWAY nothing answers them').toBe(null);
    const back = shoot(m, NOW + 16_000, { live: { t: NOW + 15_000, p: 100_590 } });
    expect([m.deltas.length, m.sparks.length], 'AWAY back on screen: no move floated, no sparks for what it missed').toEqual([0, 0]);
    const line = linePoints(back.log, TONES.green);
    const ys = [100_530, 100_560].map((p) => yOf(m, p));
    expect(ys.every((y) => line.some((q) => Math.abs(q[1] - y) < 1e-9)), 'AWAY …and the line runs through them').toBe(true);
    // the app hidden (the feed sleeps): 3 minutes with no price. Mutation: the old prices kept (a straight line across
    // the gap, the minute closes inside it never drawn) → red
    expect(TAPE_GAP_MS, 'AWAY the gap').toBe(90_000);
    const g = newStripMotion();
    const t0 = NOW - 200_000;
    shoot(g, t0, { live: { t: t0 - 100, p: 100_100 } });
    shoot(g, t0 + 1_000, { live: { t: t0 + 950, p: 100_110 } });
    expect(g.ticks.length, 'AWAY premise: two prices heard, 200 s ago').toBe(2);
    g.deltas.length = 0; g.sparks.length = 0;   // what the second price threw has long faded
    const fresh = shoot(g, NOW, { live: { t: NOW - 100, p: 100_500 } });
    expect(g.ticks, 'AWAY after the gap: the tape starts over').toEqual([{ t: NOW - 100, p: 100_500 }]);
    expect([g.deltas.length, g.sparks.length], 'AWAY …with no move floated across it').toEqual([0, 0]);
    // the minute closes inside the gap (after the old prices, up to 20 s before the new one) are drawn, each a point of the line
    const inGap = CLOSES.filter((q) => q.t > t0 + 1_000 && q.t < NOW - 100 - 20_000);
    expect(inGap.length, 'AWAY premise: minute closes inside the gap').toBe(2);
    const drawn = linePoints(fresh.log, TONES.green);
    expect(inGap.every((q) => drawn.some((d) => Math.abs(d[1] - yOf(g, q.p)) < 1e-9)), 'AWAY the minute closes fill the gap').toBe(true);
    // under the gap, the tape goes on: a price 60 s after the last is the next point
    const k = newStripMotion();
    shoot(k, NOW, { live: { t: NOW - 100, p: 100_500 } });
    shoot(k, NOW + 60_000, { live: { t: NOW + 59_900, p: 100_520 } });
    expect(k.ticks.map((q) => q.p), 'AWAY a minute apart: no gap').toEqual([100_500, 100_520]);
  });

  it('⭐ STRIP READOUT — the tape reads out the nearest price in the chart\'s own dollars; a finger\'s stays on its moment; the canvas says what it reads', () => {
    const m = newStripMotion();
    for (let f = 0; f < 3; f++) shoot(m, NOW);
    expect(shoot(m, NOW).out, 'STRIP READOUT none until asked').toEqual({ feed: 'live', read: '', empty: '' });
    const c = m.chart!;
    const x = 100;
    m.read = { x, at: null };
    const want = c.t0 + (x - c.x0) / (c.x1 - c.x0) * c.span;
    const pts = [...CLOSES.filter((q) => q.t >= NOW - 5 * 60_000 - 90e3 && q.t < LIVE.t - 20e3), LIVE];
    const q = readPoint(pts, { t: NOW, p: LIVE.p }, want, c.t0)!;
    expect(q.p, 'STRIP READOUT premise: a minute\'s close, not the pen').toBeLessThan(100_400);
    const a = shoot(m, NOW);
    const l1 = readoutTime(q.t);
    const l2 = `BTC : ${fmtUSDCents(q.p)}`;
    // Mutation: the Engine's whole dollars on a chart that prints cents → red
    expect(a.log.filter((k) => k.k === 'fillText' && (k.args[0] === l1 || k.args[0] === l2)).map((k) => [k.args[0], k.fill]), 'STRIP READOUT the box: the moment, then the price in the line\'s colour')
      .toEqual([[l1, TONES.text], [l2, TONES.green]]);
    expect(a.log.filter((k) => k.k === 'fill' && k.fill === TONES.card).length, 'STRIP READOUT the box on the card\'s token').toBe(1);
    expect(a.out.read, 'STRIP READOUT what the canvas says').toBe(`${l1} · ${l2}`);
    const qx = c.x0 + (q.t - c.t0) / c.span * (c.x1 - c.x0);
    const line = a.log.filter((k) => k.k === 'moveTo' && k.stroke === wh(0.7)).map((k) => k.args[0] as number);
    expect(line.length, 'STRIP READOUT one line').toBe(1);
    expect(line[0], 'STRIP READOUT at the nearest price, not under the pointer').toBeCloseTo(qx, 9);
    // let go: pinned to its moment, it rides the tape — a minute on, a minute of tape further left, the same words
    m.read = { x, at: q.t };
    const b = shoot(m, NOW + 60_000, { live: { t: NOW + 59_000, p: LIVE.p } });
    expect(b.out.read, 'STRIP READOUT pinned: the same price').toBe(`${l1} · ${l2}`);
    const line2 = b.log.filter((k) => k.k === 'moveTo' && k.stroke === wh(0.7)).map((k) => k.args[0] as number);
    expect(line[0] - line2[0], 'STRIP READOUT pinned: it rides the tape').toBeCloseTo(60_000 / c.span * (c.x1 - c.x0), 6);
    // …until its moment leaves the tape
    const gone = shoot(m, q.t + 5 * 60_000 + 30_000, { live: { t: q.t + 5 * 60_000 + 29_000, p: LIVE.p } });
    expect([m.read, gone.out.read], 'STRIP READOUT past the tape\'s left edge: gone').toEqual([null, '']);
    expect([...a.faults, ...b.faults, ...gone.faults], 'STRIP READOUT no infinite or NaN number').toEqual([]);
  });
});

describe('⭐ the LIVE strip\'s wiring (BL65), read off the source', () => {
  it('⭐ ONE TAPE — the Engine\'s tape and the chart\'s strip are one drawing: both go through tapeDraw, and neither keeps a tape of its own', () => {
    const engine = read('src/components/Engine/engineDraw.ts');
    // Mutations: the strip with its own line drawing → red; the Engine's tape back in engineDraw → red
    expect(engine, 'ONE TAPE the Engine\'s tape').toContain('const tape = drawTape(ctx, m, {');
    expect(FRAME, 'ONE TAPE the chart\'s strip').toContain('const tape = drawTape(ctx, m, {');
    for (const [name, src] of [['engineDraw', engine], ['liveStripDraw', FRAME]] as const) {
      expect(src, `ONE TAPE ${name}: the pen, the tape's own`).toMatch(/\bdrawPen\(ctx, m, \{ x: [^}]*\}, t, dt, reduce, /);
      expect(src, `ONE TAPE ${name}: the tick, heard by the tape`).toMatch(/\bhearTick\(m, /);
      expect(src, `ONE TAPE ${name}: no tape of its own`).not.toMatch(/function (linTicks|readPoint|readBoxX|drawTape|drawPen|hearTick|sparkBurst|drawSparks)\(/);
    }
    expect(importsOf(FRAME).sort(), 'ONE TAPE the strip\'s frame reads the tape, the paint, the words — and a point\'s shape').toEqual(
      ['../Engine/enginePalette', '../Engine/engineScene', '../Engine/engineView', '../Engine/tapeDraw', './liveStripView'].sort());
    expect(FRAME, 'ONE TAPE the scene, as a type').toMatch(/^import type \{ TapePoint \} from '\.\.\/Engine\/engineScene';$/m);
    // the same words where the two say the same thing
    expect(FRAME, 'ONE TAPE the levels, the clock, the readout\'s moment, a tick\'s move: the Engine\'s words').toMatch(
      /^import \{ readoutTime, tapeClock, tapePriceText, tickDelta \} from '\.\.\/Engine\/engineView';$/m);
    expect(STRIP, 'ONE TAPE the same points: the minute closes and the live price').toContain(
      "tapeOf({ candles, feed: tick === null ? 'off' : 'live', livePrice: tick?.price ?? null, liveAt: tick?.at ?? null })");
    expect(STRIP, 'ONE TAPE the chart\'s own last hour').toContain("const { candles, loading, error } = useBtcHistory('1H');");
    // BL23 on the strip: its history failed with nothing to draw → it says so; a retry under way waits again
    expect(STRIP, 'ONE TAPE a failed history, told to the frame').toContain('const failed = error && !loading;');
  });

  it('⭐ MARKET ONLY — the strip reads no store and no plan: the market\'s price alone, the same for the owner and a viewer; it writes no colour and keeps nothing', () => {
    for (const [name, src] of [['LiveStrip.tsx', STRIP], ['liveStripDraw.ts', strip(FRAME)], ['liveStripView.ts', strip(WORDS)]] as const) {
      // Mutation: a loan figure on the strip (the Engine's liquidation foot) → red
      expect(src, `MARKET ONLY ${name}: no store, no plan, no loan`).not.toMatch(/\/store\/|useStore|safetyView|usePlanMonth|simulation\/|liq|Liquidation|Coinbase|Strike/);
      expect(src, `MARKET ONLY ${name}: nothing kept`).not.toMatch(/localStorage|sessionStorage|indexedDB/);
      expect(src, `MARKET ONLY ${name}: no colour`)
        .not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|(['"`])(?:gray|grey|white|black|red|green|blue|orange|yellow|purple|pink|silver|gold)\1/);
    }
    expect(FRAME, 'MARKET ONLY the Engine\'s foot is not handed in').not.toMatch(/\bunder:/);
    expect(CSS, 'MARKET ONLY the focus ring, a token').toMatch(/\.canvas:focus-visible \{[^}]*outline: 2px solid var\(--orange\);/);
    expect(CSS, 'MARKET ONLY no colour in its CSS').not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(STRIP, 'MARKET ONLY the tokens it reads').toMatch(/'--green'[\s\S]*'--red'[\s\S]*'--text-muted'[\s\S]*'--bg-card'[\s\S]*'--border'[\s\S]*'--text-primary'/);
    expect(STRIP, 'MARKET ONLY no bitcoin orange: the line is the headline change\'s colour (BL72)').not.toMatch(/'--btc'/);
    expect(STRIP, 'MARKET ONLY the app\'s type where it stands').toContain("font: cs.fontFamily || 'sans-serif',");
  });

  it('⭐ LIVE FIRST — the chart opens on LIVE, its pill before 1H · 1D · 1W, wherever the chart stands; the headline keeps the day\'s change; the window is not remembered', () => {
    // Mutations: opening on 1D → red; the pill last → red
    expect(CHART, 'LIVE FIRST the pills, LIVE before the ranges').toContain("const VIEWS: ChartView[] = [LIVE_PILL, '1H', '1D', '1W'];");
    expect(CHART, 'LIVE FIRST it opens on LIVE').toContain('const [view, setView] = useState<ChartView>(LIVE_PILL);');
    // Mutation: the headline's change on the strip's minutes → red
    expect(CHART, 'LIVE FIRST the headline on LIVE: the day\'s').toContain("const LIVE_HEADLINE_RANGE: ChartRange = '1D';");
    expect(CHART, 'LIVE FIRST the history behind the headline').toContain('const range: ChartRange = view === LIVE_PILL ? LIVE_HEADLINE_RANGE : view;');
    expect(CHART, 'LIVE FIRST the change, named by its range').toContain("`${up ? '+' : ''}${changePct.toFixed(2)}% (${range})`");
    // Batch 1b — an old history behind it never turns LIVE grey while prices come, live or a minute old from the app's site. Mutations: live ones alone → red; the history's age alone → red
    expect(CHART, 'LIVE FIRST prices come').toContain("const coming   = market.kind === 'live' || (market.kind === 'heard' && market.at !== null && Date.now() - market.at <= HISTORY_FRESH_MS);");
    expect(CHART, 'LIVE FIRST grey').toContain('const old      = asOf !== null && (view !== LIVE_PILL || !coming);');
    // BL72 — in the headline change's colour, as the chart's other ranges colour their line (green up, red down, an old
    // history muted). Mutation: the strip told no colour (the orange tape) → red
    expect(CHART, 'LIVE FIRST the strip where the chart was, in the chart\'s dollars and the headline\'s colour').toMatch(/\{view === LIVE_PILL \? \(\s*<LiveStrip money=\{money\} tone=\{stripTone\(old, up\)\} \/>\s*\) : hasData \? \(/);
    expect(CHART, 'LIVE FIRST the pill pressed, said').toContain('aria-pressed={v === view}');
    // one chart for every place: the Dashboard's (THIS MONTH and Daily) and the viewer's home — no prop turns LIVE off
    const users = sources('src').filter((p) => /<PriceChart\b/.test(strip(read(p)))).sort();
    expect(users, 'LIVE FIRST premise: where the chart stands').toEqual(['src/components/SimpleMode/SafetyDashboard.tsx', 'src/components/Viewer/ViewerHomeView.tsx']);
    expect(CHART, 'LIVE FIRST no way to turn it off').toMatch(/export function PriceChart\(\{ money = fmtUSD, hero = false \}: \{ money\?: \(n: number\) => string; hero\?: boolean \} = \{\}\) \{/);
    // four pills now: where the price, the day's change and the pills can't share a line (every phone, since the price
    // is the Engine's 32px there — BL71) the pills go under the price, at the right, or keep its line with the change
    // under it — never over it (the e2e NARROW measures it). Mutation: the head row unwrapped → red
    const css = strip(read(`${DIR}/PriceChart.module.css`));
    expect(css, 'LIVE FIRST the head row wraps').toMatch(/\.head \{[^}]*flex-wrap: wrap;/);
    expect(css, 'LIVE FIRST the price never narrower than itself').toMatch(/\.readout \{[^}]*flex: 1 1 0;[^}]*min-width: min-content;/);
    expect(css, 'LIVE FIRST the pills at the right, on either line').toMatch(/\.pills \{[^}]*flex-shrink: 0;[^}]*margin-left: auto;/);
    // Mutation: the window kept (a store field, a storage key) → red
    expect(STRIP, 'LIVE FIRST the window: the strip\'s own state, opened on LIVE_OPENS_ON (30, BL71: STRIP WORDS)').toContain('const [windowMin, setWindowMin] = useState<LiveWindow>(LIVE_OPENS_ON);');
    // …and the frame is drawn on that same state. Mutation: the frame on a window of its own (the words say 30, the tape draws 5) → red
    expect(STRIP, 'LIVE FIRST the frame drawn on the strip\'s window, in its colour, with the feed\'s word').toMatch(/const \{ points: p, isLive: on, windowMin: w, money: usd, width: W, failed: none, tone: tn \} = facts\.current;[\s\S]*live: p\.live, isLive: on, failed: none, windowMin: w,\s*money: usd, tone: tn,/);
    // Batch 1b — "live" is the feed's word. Mutation: any price heard called live → red
    expect(STRIP, 'LIVE FIRST the feed\'s own word').toContain('const isLive = tick !== null && tick.live;');
    expect(STRIP.match(/windowMin: /g)?.length, 'LIVE FIRST premise: the window handed on twice — the facts\' own, and the frame\'s').toBe(2);
    expect(CHART, 'LIVE FIRST the chart keeps nothing either').not.toMatch(/localStorage|sessionStorage|useStore/);
  });

  it('⭐ ON SCREEN — the per-second channel is held only while the strip is on screen; its frame loop runs only while visible, on screen and in motion', () => {
    // Mutation: the channel held while the chart is scrolled away, or by a chart on another range → red (the e2e PER SECOND too)
    expect(STRIP, 'ON SCREEN the channel, by the observer').toContain('const tick = useLivePrice({ perSecond: onScreen });');
    expect(STRIP, 'ON SCREEN off screen until the observer says otherwise').toContain("const [onScreen, setOnScreen] = useState(typeof IntersectionObserver === 'undefined');");
    // its NEWEST word: one callback can bring "on, then off" (v1.1, C1 — `lib/onScreen.ts`, its own test).
    // Mutation: any entry on (`es.some`) → red here, in NEWEST WORD and in the browser's PER SECOND
    expect(STRIP, 'ON SCREEN as the observer says, by its newest entry').toContain('setOnScreen(onScreenNow(es))');
    expect(STRIP, 'ON SCREEN no entry read in the strip').not.toContain('isIntersecting');
    const holders = sources('src').filter((p) => /useLivePrice\(\{ perSecond/.test(strip(read(p)))).sort();
    expect(holders, 'ON SCREEN the per-second channel\'s only holders: the Engine and the strip').toEqual([
      'src/components/Engine/useEngineFacts.ts', 'src/components/SimpleMode/LiveStrip.tsx']);
    // the loop. Mutation: a loop off screen → red
    expect(STRIP, 'ON SCREEN the loop\'s condition').toContain('const running = visible && !reducedMotion && onScreen && width > 0;');
    expect(STRIP, 'ON SCREEN a still frame otherwise').toMatch(/if \(!running\) \{[\s\S]*?still\(\);/);
    expect(STRIP, 'ON SCREEN cancelled on leaving').toContain('return () => cancelAnimationFrame(frame.current);');
    expect(STRIP, 'ON SCREEN the loop restarts with them').toContain('}, [visible, reducedMotion, onScreen, width, draw, still]);');
    expect(STRIP, 'ON SCREEN motion built once').toContain('const [firstMotion] = useState(newStripMotion);');
    // the headline counts to each new price frame by frame (the chart renders ~25 times a price): none of those is the
    // strip's. Mutation: the strip not memoized → red (the e2e FRAME counts it)
    expect(STRIP, 'ON SCREEN memoized: it renders once a price').toContain('export const LiveStrip = memo(LiveStripCanvas);');
    // reduced motion: a frame a price, and a slow clock so the tape keeps the time. Mutation: no clock (a tape frozen while no price comes) → red
    expect(STRIP, 'ON SCREEN reduced motion: each price drawn once — and each change of colour (BL72)').toMatch(/if \(!visible \|\| reducedMotion\) still\(\);\s*\}, \[points, windowMin, width, failed, tone, visible, reducedMotion, still\]\);/);
    expect(STRIP, 'ON SCREEN reduced motion: a frame a second').toMatch(/if \(!reducedMotion \|\| !visible \|\| !onScreen\) return;\s*const id = setInterval\(still, 1_000\);/);
    expect(STRIP, 'ON SCREEN the motion preference').toContain('const reducedMotion = useReducedMotion();');
    // scrolled away, no frame is drawn — a price that lands there is still heard (AWAY). Mutation: heard in frames alone → red
    expect(STRIP, 'ON SCREEN off screen, a price still joins the tape').toMatch(
      /useEffect\(\(\) => \{\s*if \(!onScreen\) hearStrip\(motion\.current, points\.live, false\);\s*\}, \[points, onScreen\]\);/);
    expect(FRAME, 'ON SCREEN in a frame, heard and answered').toContain('hearStrip(m, f.live, true);');
  });

  it('⭐ STRIP HAND — a tap changes the window; a finger that goes clearly sideways reads the tape, so an up-and-down stroke still scrolls; let go, it stays; the next touch only takes it away', () => {
    expect(CSS, 'STRIP HAND the page may take an up-and-down stroke').toMatch(/\.canvas \{[^}]*touch-action: pan-y;/);
    // Mutation: any move reads (no sideways rule) → red
    expect(STRIP, 'STRIP HAND clearly sideways: the Engine\'s rule').toContain('if (!pr.reading && dx > 8 && dx > dy * 1.2) pr.reading = true;');
    const up = STRIP.match(/const onUp = [\s\S]*?\n {2}\};/)?.[0] ?? '';
    expect(up, 'STRIP HAND let go: pinned to its moment').toContain('m.read = { x, at: c.t0 + (x - c.x0) / (c.x1 - c.x0) * c.span };');
    const cancel = STRIP.match(/const onCancel = [\s\S]*?\n {2}\};/)?.[0] ?? '';
    expect(cancel, 'STRIP HAND taken by the page: gone, and no tap').toContain('lastPress.current = { ...pr, moved: true };');
    expect(cancel, 'STRIP HAND taken by the page: the readout goes').toContain('if (pr.reading) { motion.current.read = null; redraw(); }');
    // Mutation: the touch that takes a readout away also changes the window → red; a readout's own click changes it → red
    expect(STRIP, 'STRIP HAND a new touch takes a finger\'s readout away').toContain('const tookRead = finger && m.read !== null;');
    expect(STRIP, 'STRIP HAND a readout, the touch that took one away, or a mouse\'s drag, is no tap')
      .toContain('if (lp !== null && (lp.reading || lp.tookRead || (!lp.finger && lp.moved))) return;');
    expect(STRIP, 'STRIP HAND a tap: the other window').toContain('const toggle = (): void => setWindowMin(otherWindow);');
    // a keyboard: Enter or Space, on a control that says what it is
    expect(STRIP, 'STRIP HAND a key').toMatch(/if \(e\.key !== 'Enter' && e\.key !== ' '\) return;\s*e\.preventDefault\(\);\s*toggle\(\);/);
    expect(STRIP, 'STRIP HAND a button, by name, in the tab order').toMatch(/role="button"\s*tabIndex=\{0\}\s*aria-label=\{stripAria\(windowMin\)\}/);
    expect(STRIP, 'STRIP HAND the whole stroke').toMatch(/onPointerDown=\{onDown\}[\s\S]*onPointerMove=\{onMove\}[\s\S]*onPointerUp=\{onUp\}[\s\S]*onPointerCancel=\{onCancel\}[\s\S]*onPointerLeave=\{onLeave\}[\s\S]*onClick=\{onClick\}[\s\S]*onKeyDown=\{onKey\}/);
    // a mouse: the readout follows it, and goes with it
    expect(STRIP, 'STRIP HAND a mouse reads as it moves').toMatch(/if \(e\.pointerType === 'mouse'\) \{[^}]*m\.read = \{ x: p\.x, at: null \};/);
    expect(STRIP, 'STRIP HAND …and its readout goes with it').toMatch(/const following = m\.read !== null && m\.read\.at === null && !\(press\.current\?\.reading \?\? false\);\s*if \(following\) \{ m\.read = null; redraw\(\); \}/);
  });
});
