import { MAT, al, wh } from './enginePalette';
import type { TapePoint } from './engineScene';

/**
 * The live tape — ONE drawing for the Engine's tape and the Dashboard chart's LIVE strip (BL65). It is the Engine's own
 * tape (`engineDraw.ts`'s, the owner's prototypes' port), moved here call for call so the price chart can draw the same
 * strip: the box and its faint price levels and times, the line price to price with its fill, the pen resting at today's
 * price, the dashed level, the readout (a line, a dot and a box, as the Dashboard chart's tooltip — BL66), and, apart, the
 * pen's glow, pulse and the moves floating off it, and the sparks a price throws.
 *
 * What differs between the two is handed in (`TapeFrame`): where the box is and how much room its plot keeps, the window
 * it may span, its words (the levels, the clock along the bottom, the readout's two lines), its type, and what is drawn
 * under the readout (the Engine's liquidation foot — the chart draws none: it shows the market's price alone). It keeps
 * only motion (`TapeMotion`, a part of its canvas's own), never saved, and writes no colour: the line's is a token handed
 * in, the rest the machine's paint (`enginePalette`).
 *
 * Its look (BL72): the Engine's tape keeps the prototypes' — the box, its levels and times, the dashed level at today's
 * price. The chart's strip is drawn plain, as the chart's other ranges are (1H · 1D · 1W, and the owner's Strike): the
 * line and its fill alone, with the pen, its pulse, the moves and the sparks — no box, no levels, no times, no dashed
 * level, so nothing crosses the pen.
 */

const TAU = 6.283;
export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + q, y);
  ctx.arcTo(x + w, y, x + w, y + h, q);
  ctx.arcTo(x + w, y + h, x, y + h, q);
  ctx.arcTo(x, y + h, x, y, q);
  ctx.arcTo(x, y, x + w, y, q);
  ctx.closePath();
}

/** Three to five round dollar levels between lo and hi. */
export function linTicks(lo: number, hi: number): number[] {
  const span = hi - lo;
  const raw = span / 4;
  if (!(raw > 0)) return [];
  const mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
  const f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 2.25 ? 2 : f < 3.5 ? 2.5 : f < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil((lo + span * 0.06) / step) * step; v <= hi - span * 0.06; v += step) out.push(v);
  return out;
}

/** What the tape keeps between frames — a part of its canvas's motion. Never saved. */
export interface TapeMotion {
  /** The tape's scale (in dollars) and its span (ms). */
  llo: number; lhi: number; lspan: number; lseen: boolean;
  /** The live prices this canvas has seen, oldest first: the tape's newest stretch (and the Engine's motor's pace). */
  ticks: TapePoint[];
  /** The chart's readout, as on the Dashboard's chart: where a mouse points or a finger slides (`at` null: it follows
   *  them), or the moment a finger let go of (`at`: it stays on that price as the tape moves on). null: none. */
  read: { x: number; at: number | null } | null;
  /** The chart as the last frame drew it — its left and right edges and the moments they show — so the hand can name the
   *  moment under a finger. null before the first frame. */
  chart: { x0: number; x1: number; t0: number; span: number } | null;
}

/** A live price as the tape hears it: the newest it has seen, and what it did (`newTick` — consumed by the frame). */
export interface TickMotion {
  ticks: TapePoint[];
  seenLive: number;
  newTick: { dir: number; size: number; by: number } | null;
}

/** The pen's own motion: the ring a fresh price sends out, the clock its idle breath runs on, the moves floating off it. */
export interface PenMotion {
  pulse: number;
  clock: number;
  deltas: { t: string; up: boolean; life: number }[];
}

/** One frame of the tape: where it is, what it shows, how it says it. */
export interface TapeFrame {
  /** The box: its left edge, the pen's x (its right edge), its top and height. */
  x0: number; x1: number; y: number; h: number;
  /** The room the plot keeps clear inside the box: above the highest price and under the lowest (the times' row and, on
   *  the Engine, the liquidation foot). */
  padTop: number; padBottom: number;
  /** The most the tape spans (ms): what it has heard up to this. */
  windowMs: number;
  /** The minute closes behind the live prices, oldest first. */
  closes: readonly TapePoint[];
  /** Today's price: where the pen rests. */
  price: number;
  /** The feed is not live: the line in the paint's faint grey, as the prototypes draw a held price. */
  stale: boolean;
  now: number; dt: number;
  /** The first frame, or reduced motion: the scale lands at once. */
  snap: boolean; reduce: boolean;
  /** A hand holds something else (the Engine's piston): no readout meanwhile. */
  held: boolean;
  /** The line's colour while live (the bitcoin orange token); the readout box's card, border and text tokens. */
  line: string; card: string; border: string; text: string;
  font: string;
  words: {
    /** A price level along the left. */
    level: (price: number) => string;
    /** A moment along the bottom — to the second on a short span. */
    clock: (ms: number, secs: boolean) => string;
    /** The readout's two lines: its moment, and its price. */
    readTime: (ms: number) => string;
    readPrice: (price: number) => string;
    waiting: string;
  };
  /** Drawn inside the box over the line and under the readout: the Engine's liquidation foot. */
  under?: (g: { x0: number; x1: number; TW: number; lo: number; hi: number }) => void;
  /** The look (BL72): the Engine's (`'engine'`, the default — the box, its levels and times, the dashed level) or the
   *  chart's plain one (`'plain'` — the line and its fill alone, filled as the chart's other ranges are). */
  look?: TapeLook;
}

/** The tape's two looks (BL72): the Engine's, and the chart's plain one. */
export type TapeLook = 'engine' | 'plain';
/** The line's fill at its top, by look: the Engine's tape as the prototypes fill it; the plain one as the chart's other
 *  ranges fill theirs (`PriceChart`'s gradient, 0.22 to nothing). */
export const TAPE_FILL_TOP: Record<TapeLook, number> = { engine: 0.16, plain: 0.22 };

export interface TapeDrawn { penX: number; penY: number; col: string; stale: boolean; TW: number; span: number }

/** A tape that heard no price for this long starts over from the minute closes: the app was hidden (the feed sleeps there),
 *  and a straight line across the gap would hide what the price did meanwhile. One rule for both tapes — it was the chart's
 *  strip's alone (BL65), and the Engine's drew a flat line over the minutes a phone slept. */
export const TAPE_GAP_MS = 90_000;

/**
 * A live price heard: kept as the tape's newest (one within 0.9 s of the last replaces it — the feed's ≤1 a second), its
 * move noted in `newTick` for the frame to answer. True when the price moved (the Engine's chamber fires that way). After a
 * gap (`TAPE_GAP_MS`) the tape starts over with it.
 */
export function hearTick(m: TickMotion, lv: TapePoint | null): boolean {
  if (lv === null || lv.t === m.seenLive) return false;
  m.seenLive = lv.t;
  const a = m.ticks;
  if (a.length > 0 && lv.t - a[a.length - 1].t > TAPE_GAP_MS) a.length = 0;
  const last = a.length > 0 ? a[a.length - 1] : null;
  if (last !== null && lv.t - last.t < 900) { last.p = lv.p; return false; }
  if (last !== null && !(lv.t > last.t)) return false;
  let moved = false;
  if (last !== null && lv.p !== last.p) {
    m.newTick = { dir: lv.p > last.p ? 1 : -1, size: Math.abs(lv.p / last.p - 1), by: lv.p - last.p };
    moved = true;
  }
  a.push({ t: lv.t, p: lv.p });
  if (a.length === 1) m.newTick = { dir: 1, size: 0.0022, by: 0 };   // the first live price: the engine catches and revs up
  if (a.length > 4000) a.splice(0, a.length - 3600);
  return moved;
}

/** A spark: thrown from a point, falling, fading. */
export interface Spark { x: number; y: number; vx: number; vy: number; life: number; k: number; col: string; r: number }

/** Sparks thrown from a point — `n` of them, about `ang`, as fast as `speed`. None under reduced motion. */
export function sparkBurst(m: { sparks: Spark[] }, reduce: boolean, x: number, y: number, n: number, col: string, speed: number, ang: number, spread: number): void {
  if (reduce) return;
  for (let i = 0; i < n && m.sparks.length < 460; i++) {
    const a = ang + (Math.random() - 0.5) * spread;
    const sp = speed * (0.3 + Math.random());
    m.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, k: 1.3 + Math.random() * 2, col, r: 0.7 + Math.random() * 1.1 });
  }
}

export function drawSparks(ctx: CanvasRenderingContext2D, m: { sparks: Spark[] }, dt: number): void {
  const a = m.sparks;
  if (a.length === 0) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (let i = a.length - 1; i >= 0; i--) {
    const s = a[i];
    s.life -= dt * s.k;
    if (s.life <= 0) { a.splice(i, 1); continue; }
    s.vy += 90 * dt; s.vx *= 1 - dt * 0.8;
    const ox = s.x; const oy = s.y;
    s.x += s.vx * dt; s.y += s.vy * dt;
    ctx.strokeStyle = al(s.col, Math.min(1, s.life * 1.4)); ctx.lineWidth = s.r * (0.6 + s.life);
    ctx.beginPath(); ctx.moveTo(ox - s.vx * 0.02, oy - s.vy * 0.02); ctx.lineTo(s.x, s.y); ctx.stroke();
  }
  ctx.restore();
}

/** The chart's readout's point (the Dashboard chart's snap): of the tape's prices from its left edge's moment on, and the
 *  pen — today's price, now — the one nearest the moment asked for; null for a moment left of the tape's edge (a pinned
 *  one the tape has moved past) or a tape that shows none. `pts` oldest first. */
export function readPoint(pts: readonly TapePoint[], pen: TapePoint, at: number, from: number): TapePoint | null {
  let lo = 0;
  let hi = pts.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].t < at) lo = mid + 1; else hi = mid; }   // the first at or after
  let best: TapePoint | null = null;
  for (const q of [pts[lo - 1], pts[lo], pen]) {
    if (q === undefined || !(q.t >= from) || !Number.isFinite(q.p)) continue;
    if (best === null || Math.abs(q.t - at) < Math.abs(best.t - at)) best = q;
  }
  return best !== null && at >= from - 1 ? best : null;
}

/** The readout's box, beside its line as the Dashboard's tooltip sits: 10 px to the right, or to the left where the
 *  chart ends, inside the chart either way. */
export function readBoxX(qx: number, bw: number, x0: number, x1: number): number {
  const right = qx + 10;
  return clamp(right + bw > x1 - 4 ? qx - 10 - bw : right, x0 + 4, Math.max(x0 + 4, x1 - bw - 4));
}

/** The tape: what it has heard of the window, price by price, sliding left as time passes, in its own scale. */
export function drawTape(ctx: CanvasRenderingContext2D, m: TapeMotion, f: TapeFrame): TapeDrawn {
  const { x0, x1, now, dt } = f;
  const TW = x1 - x0;
  const top = f.y;
  const H = f.h;
  // the points: the minute closes up to the first live price this canvas heard, then every live price
  const t0w = now - f.windowMs - 90e3;
  const firstT = m.ticks.length > 0 ? m.ticks[0].t : Infinity;
  const pts: TapePoint[] = [];
  for (const q of f.closes) if (q.t >= t0w && q.t < firstT - 20e3) pts.push(q);
  for (const q of m.ticks) if (q.t >= t0w) pts.push(q);
  const n = pts.length;
  const stale = f.stale;
  // the chart spans what it has: 20 seconds at first, the whole window once it has heard that much
  const wantSpan = clamp((now - (n > 0 ? pts[0].t : now)) * 1.06, 20e3, f.windowMs);
  if (!m.lseen || f.reduce) m.lspan = wantSpan; else m.lspan += (wantSpan - m.lspan) * 0.08;
  const span = m.lspan || wantSpan;
  const t0 = now - span;
  let lmin = f.price;
  let lmax = f.price;
  for (const q of pts) { if (q.p < lmin) lmin = q.p; if (q.p > lmax) lmax = q.p; }
  const lmid = (lmin + lmax) / 2;
  const lhalf = Math.max((lmax - lmin) / 2 * 1.3, lmid * 0.0012);
  if (f.snap || !m.llo) { m.llo = lmid - lhalf; m.lhi = lmid + lhalf; } else {
    const kl = 1 - Math.exp(-dt * 4);
    m.llo += (lmid - lhalf - m.llo) * kl; m.lhi += (lmid + lhalf - m.lhi) * kl;
  }
  m.lseen = true;
  const lo = m.llo;
  const hi = m.lhi;
  const tx = (ms: number): number => x0 + (ms - t0) / span * TW;
  const Yt = (p: number): number => top + H - f.padBottom - (p - lo) / (hi - lo) * (H - f.padTop - f.padBottom);
  m.chart = { x0, x1, t0, span };
  const look: TapeLook = f.look ?? 'engine';
  const boxed = look === 'engine';

  if (boxed) { ctx.fillStyle = wh(0.018); rr(ctx, x0, top, TW, H, 12); ctx.fill(); }
  ctx.save();
  if (boxed) rr(ctx, x0, top, TW, H, 12); else { ctx.beginPath(); ctx.rect(x0, top, TW, H); }
  ctx.clip();
  if (boxed) {
    // price levels
    ctx.font = `500 11px ${f.font}`; ctx.textAlign = 'left';
    const lt = linTicks(lo, hi);
    lt.forEach((v, ix) => {
      const y = Yt(v);
      ctx.strokeStyle = wh(0.05); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      if (TW >= 260 && (ix === 0 || ix === lt.length - 1)) { ctx.fillStyle = MAT.faint; ctx.fillText(f.words.level(v), x0 + 8, y - 4); }
    });
    // minutes along the bottom; on a narrow chart two times would run together, so the second waits
    const mins = span / 60e3;
    const per = TW > 420 ? 6 : 3;
    const secs = span <= 150e3;
    const stepMs = secs ? (span <= 45e3 ? 10e3 : span <= 90e3 ? 20e3 : 30e3) * (TW > 420 ? 1 : 2)
      : (mins / per <= 1 ? 1 : mins / per <= 2 ? 2 : mins / per <= 5 ? 5 : 10) * 60e3;
    ctx.textAlign = 'center'; ctx.fillStyle = MAT.faint;
    let lastLab = -1e9;
    for (let tm = Math.ceil(t0 / stepMs) * stepMs; tm < now - stepMs * 0.2; tm += stepMs) {
      const gx = tx(tm);
      if (gx < x0 + 22 || gx > x1 - 30) continue;
      ctx.strokeStyle = wh(0.035); ctx.beginPath(); ctx.moveTo(gx, top); ctx.lineTo(gx, top + H - 22); ctx.stroke();
      const lab = f.words.clock(tm, secs);
      if (gx - lastLab < ctx.measureText(lab).width + 12) continue;
      ctx.fillText(lab, gx, top + H - 8); lastLab = gx;
    }
  }
  // the line, price to price, the pen resting at today's price until the next one lands
  const col = stale ? MAT.faint : f.line;
  const px = x1;
  const py = Yt(f.price);
  if (n > 0) {
    ctx.beginPath();
    if (n < 2) ctx.moveTo(x0, Yt(pts[0].p)); else ctx.moveTo(tx(pts[0].t), Yt(pts[0].p));
    for (let i = 1; i < n; i++) ctx.lineTo(tx(pts[i].t), Yt(pts[i].p));
    ctx.lineTo(px, Yt(pts[n - 1].p)); ctx.lineTo(px, py);
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.lineTo(px, top + H); ctx.lineTo(n < 2 ? x0 : tx(pts[0].t), top + H); ctx.closePath();
    const g = ctx.createLinearGradient(0, top, 0, top + H); g.addColorStop(0, al(col, TAPE_FILL_TOP[look])); g.addColorStop(1, al(col, 0));
    ctx.fillStyle = g; ctx.fill();
  } else {
    ctx.textAlign = 'center'; ctx.font = `500 11px ${f.font}`; ctx.fillStyle = MAT.faint;
    ctx.fillText(f.words.waiting, x0 + TW / 2, top + H / 2 - 14);
  }
  // today's price level, as a faint guide (the Engine's look alone)
  if (boxed) { ctx.strokeStyle = wh(0.16); ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(x0, py); ctx.lineTo(x1, py); ctx.stroke(); ctx.setLineDash([]); }
  f.under?.({ x0, x1, TW, lo, hi });
  // the readout, as on the Dashboard's chart (the owner's ask, 2026-11-25): under a mouse, or a finger sliding along the
  // tape, the nearest price the tape holds — a line down the chart, a dot on the price line and, beside it, a box with
  // its moment and its price. A finger's stays on its moment once it lets go, riding the tape until the next touch.
  const rd = m.read;
  if (rd !== null && !f.held && n > 0) {
    const want = rd.at ?? t0 + (clamp(rd.x, x0, x1) - x0) / TW * span;
    const q = readPoint(pts, { t: now, p: f.price }, want, t0);
    if (q === null) { if (rd.at !== null) m.read = null; } else {   // a moment the tape has moved past: gone
      const qx = Math.min(x1, tx(q.t));
      const qy = Yt(q.p);
      ctx.strokeStyle = wh(0.7); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(qx, top); ctx.lineTo(qx, top + H); ctx.stroke();
      ctx.fillStyle = col; ctx.strokeStyle = wh(1); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(qx, qy, 4, 0, TAU); ctx.fill(); ctx.stroke();
      const l1 = f.words.readTime(q.t);
      const l2 = f.words.readPrice(q.p);
      ctx.font = `500 11px ${f.font}`;
      const bw = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width) + 20;
      const bx = readBoxX(qx, bw, x0, x1);
      const by = top + 8;
      ctx.fillStyle = f.card; ctx.strokeStyle = f.border; ctx.lineWidth = 1;
      rr(ctx, bx, by, bw, 44, 8); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillStyle = f.text; ctx.fillText(l1, bx + 10, by + 18);
      ctx.fillStyle = col; ctx.fillText(l2, bx + 10, by + 34);
    }
  }
  ctx.restore();
  if (boxed) { ctx.strokeStyle = wh(0.08); ctx.lineWidth = 1; rr(ctx, x0, top, TW, H, 12); ctx.stroke(); }
  return { penX: px, penY: py, col, stale, TW, span };
}

/** The pen: its dot and glow at today's price, the ring a fresh price sends out — or, idle and live, its slow breath —
 *  and how much the last prices moved, floating off it. */
export function drawPen(ctx: CanvasRenderingContext2D, m: PenMotion, pen: { x: number; y: number; col: string; stale: boolean },
  tones: { green: string; red: string }, dt: number, reduce: boolean, font: string): void {
  const { x: penX, y: penY, col: penCol } = pen;
  ctx.fillStyle = al(penCol, 0.22); ctx.beginPath(); ctx.arc(penX, penY, 7.5, 0, TAU); ctx.fill();
  ctx.fillStyle = penCol; ctx.beginPath(); ctx.arc(penX, penY, 3.4, 0, TAU); ctx.fill();
  if (m.pulse > 0.02) { ctx.strokeStyle = al(penCol, m.pulse * 0.7); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(penX, penY, 3 + (1 - m.pulse) * 16, 0, TAU); ctx.stroke(); }
  else if (!pen.stale && !reduce) {
    const br = 0.5 + 0.5 * Math.sin(m.clock * 3);
    ctx.strokeStyle = al(penCol, 0.35 * (1 - br)); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(penX, penY, 4 + br * 9, 0, TAU); ctx.stroke();
  }
  // how much the last price moved, floating off the pen
  ctx.font = `600 11.5px ${font}`; ctx.textAlign = 'right';
  for (let i = m.deltas.length - 1; i >= 0; i--) {
    const dl = m.deltas[i];
    dl.life -= dt * 0.85;
    if (dl.life <= 0) { m.deltas.splice(i, 1); continue; }
    ctx.fillStyle = al(dl.up ? tones.green : tones.red, Math.min(1, dl.life * 1.6)); ctx.fillText(dl.t, penX - 9, penY - 9 - (1 - dl.life) * 24);
  }
}
