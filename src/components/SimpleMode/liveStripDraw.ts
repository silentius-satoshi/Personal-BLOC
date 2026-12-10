import { MAT } from '../Engine/enginePalette';
import type { TapePoint } from '../Engine/engineScene';
import { readoutTime, tapeClock, tapePriceText, tickDelta } from '../Engine/engineView';
import {
  clamp, drawPen, drawSparks, drawTape, hearTick, sparkBurst, type PenMotion, type Spark, type TapeMotion, type TickMotion,
} from '../Engine/tapeDraw';
import {
  PEN_GUTTER, STRIP_GAP_MS, STRIP_PAD_BOTTOM, STRIP_PAD_TOP, STRIP_WAITING, stripEmpty, stripFeed, stripReadPrice, stripTitle,
  type LiveWindow, type StripFeed, type StripTone,
} from './liveStripView';

/**
 * The price chart's LIVE strip (BL65) — THE frame, pure: a canvas context, its motion and one frame's facts in; the
 * picture out. It is the Engine's tape (`Engine/tapeDraw.ts`: the same line, pen and readout, call for call), in the
 * chart's place and words: no liquidation foot, no wire — the market's price alone.
 *
 * Drawn plain (BL72, the owner's look of 2026-12-09): as the chart's other ranges are — the line and its fill, in the
 * colour of the headline's change, green or red — with the tape's pen, its pulse, the moves floating off it and the
 * sparks. No box, no price levels, no times, no dashed level: nothing crosses the pen.
 *
 * Reduced motion keeps the line and drops what moves for its own sake: the pen's ring and breath, the moves floating off
 * it and the sparks. The window's change lands at once there.
 */

/** What the strip keeps between frames. Never saved. */
export interface StripMotion extends TapeMotion, TickMotion, PenMotion {
  sparks: Spark[];
  init: boolean;
  last: number;
  seenPrice: number;
}

export function newStripMotion(): StripMotion {
  return {
    llo: 0, lhi: 0, lspan: 0, lseen: false, ticks: [], read: null, chart: null, seenLive: 0, newTick: null,
    pulse: 0, clock: 0, deltas: [], sparks: [], init: false, last: 0, seenPrice: 0,
  };
}

/** The strip's colours and type, read from the app's tokens where it stands. */
export interface StripTones {
  green: string; red: string; muted: string; card: string; border: string; text: string; font: string;
}

export interface StripFrame {
  ts: number; now: number; dpr: number; reduce: boolean;
  /** The canvas, in CSS pixels. */
  W: number; H: number;
  /** The minute closes behind the live prices, oldest first, and the live price (`tapeOf`). */
  closes: readonly TapePoint[];
  live: TapePoint | null;
  /** The history's last load failed and brought nothing: with no price to draw, the strip says so instead of waiting. */
  failed: boolean;
  /** The window shown, in minutes. */
  windowMin: LiveWindow;
  /** The chart's dollars (the readout's price). */
  money: (n: number) => string;
  /** The headline's change, as the chart's other ranges colour their line by it (BL72): up, down, or an old history. */
  tone: StripTone;
}

/** The line's colour: the headline change's, as on 1H · 1D · 1W (green up, red down, the muted grey of an old history). */
export function stripLineColour(t: StripTones, tone: StripTone): string {
  return tone === 'up' ? t.green : tone === 'down' ? t.red : t.muted;
}

/** What a frame drew, for the canvas's attributes: the feed, the readout's words ('' with none), and — with nothing to
 *  draw — what the strip says instead ('' once the tape is drawn). */
export interface StripDrawn { feed: StripFeed; read: string; empty: string }

/**
 * A live price, heard — in a frame, or between frames (`drawing` false: the strip scrolled away, where no frame is
 * drawn and the feed is back on its 5-second batch). It joins the tape either way, so coming back shows what the price
 * did; between frames nothing answers it — no move floated, no sparks. A tape that heard nothing for `STRIP_GAP_MS`
 * (the app hidden: the feed sleeps) starts over, so the minute closes fill the gap instead of a straight line.
 */
export function hearStrip(m: StripMotion, live: TapePoint | null, drawing: boolean): void {
  const last = m.ticks.length > 0 ? m.ticks[m.ticks.length - 1].t : null;
  if (live !== null && last !== null && live.t - last > STRIP_GAP_MS) m.ticks.length = 0;
  hearTick(m, live);
  if (!drawing) m.newTick = null;
}

export function drawStrip(ctx: CanvasRenderingContext2D, m: StripMotion, t: StripTones, f: StripFrame): StripDrawn {
  const { now, reduce, W, H } = f;
  const dt = m.last > 0 ? clamp((f.ts - m.last) / 1000, 0, 0.05) : 0;
  m.last = f.ts; m.clock += dt;
  const windowMs = f.windowMin * 60_000;
  const x0 = 0;
  const x1 = Math.max(x0 + 40, W - PEN_GUTTER);
  const feed = stripFeed(f.live?.t ?? null, now);

  // what just happened: a live price landed
  hearStrip(m, f.live, true);
  const nt = m.newTick;
  m.newTick = null;
  // where the pen rests: the live price, while the window still holds it; else the newest close it still holds. A live
  // price older than the window sets no pen (v1.1, m2 — the feed down with the app open): the corner says how old it
  // is, and the strip says what it waits for — never a pen beside "Waiting for prices"
  const oldest = now - windowMs - 90e3;
  const held = f.live !== null && f.live.t >= oldest ? f.live : null;
  let price = held !== null ? held.p : 0;
  if (held === null) for (const q of f.closes) if (q.t >= oldest) price = q.p;
  if (m.seenPrice > 0 && price > 0 && m.seenPrice !== price) m.pulse = 1;   // a fresh price just arrived
  m.seenPrice = price;
  if (reduce) { m.pulse = 0; m.deltas.length = 0; m.sparks.length = 0; }

  ctx.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';

  // the window, named in the corner — under the picture, so the readout's box covers it where they meet
  const last = m.ticks.length > 0 ? m.ticks[m.ticks.length - 1].t : f.live?.t ?? now;
  ctx.textAlign = 'left'; ctx.font = `600 11px ${t.font}`; ctx.fillStyle = MAT.muted;
  ctx.fillText(stripTitle(feed, f.windowMin, Math.round((now - last) / 60e3)), x0 + 8, 16);

  if (!(price > 0)) {   // nothing to draw: that it waits — or, its history failed, that there is none
    const empty = stripEmpty(f.failed);
    ctx.textAlign = 'center'; ctx.font = `500 11px ${t.font}`; ctx.fillStyle = MAT.faint;
    ctx.fillText(empty, x0 + (x1 - x0) / 2, H / 2 + 4);
    m.init = true;
    return { feed, read: '', empty };
  }

  let read = '';
  const tape = drawTape(ctx, m, {
    x0, x1, y: 0, h: H, padTop: STRIP_PAD_TOP, padBottom: STRIP_PAD_BOTTOM, windowMs, closes: f.closes, price,
    stale: feed !== 'live', now, dt, snap: reduce || !m.init, reduce, held: false, look: 'plain',
    line: stripLineColour(t, f.tone), card: t.card, border: t.border, text: t.text, font: t.font,
    words: {
      level: tapePriceText, clock: tapeClock, waiting: STRIP_WAITING,
      readTime: (ms) => { const s = readoutTime(ms); read = s; return s; },
      readPrice: (p) => { const s = stripReadPrice(p, f.money); read = `${read} · ${s}`; return s; },
    },
  });

  // each price that moved: how much, floating off the pen, and sparks thrown its way
  if (nt !== null && !reduce && nt.by !== 0) {
    if (Math.abs(nt.by) >= 1 && m.deltas.length < 4) m.deltas.push({ t: tickDelta(nt.by), up: nt.by > 0, life: 1 });
    sparkBurst(m, reduce, tape.penX, tape.penY, 7, nt.dir < 0 ? MAT.sparkDown : MAT.sparkUp, 55, nt.dir < 0 ? Math.PI / 2 : -Math.PI / 2, 2.4);
  }
  drawPen(ctx, m, { x: tape.penX, y: tape.penY, col: tape.col, stale: tape.stale }, t, dt, reduce, t.font);
  drawSparks(ctx, m, dt);
  m.pulse *= Math.exp(-dt * 2.6);
  m.init = true;
  return { feed, read, empty: '' };
}
