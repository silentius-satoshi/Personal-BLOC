import type { PolicyState } from '../../simulation/supportPolicy';
import { ENGINE_FONT as FONT, MAT, al, bk, wh } from './enginePalette';
import { cachedLayer, type Layer, type Tones } from './engineDraw';
import { beadArt, flowArt, pipe3d, puffArt, rotorBody, slotArt, tankRim, union, valveBody, valveHandle } from './machineArt';
import { clamp, rr } from './tapeDraw';
import { fitFontLoop } from './engineView';
import { chartY, loanY, monthX, type MacroRegionId, type MacroScene, type ValveState } from './macroScene';
import type { MacroLabels } from './macroView';

/**
 * The Engine · Macro (BL61 step 2) — the drawing: the owner's prototype's Macro view, part by part
 * (`personal-bloc-engine-prototype-v2.html`'s `drawMacro`, its big plan chart, its loan panel, its pipes, valves and tanks),
 * on the machine's own flywheel (`rotorBody`), pipes and paint. It draws a scene (`macroScene`) with the words it is
 * handed (`macroLabels`): it computes no figure and prints no dollar of its own.
 *
 * What moves between two scenes is kept here and never saved: the playhead and the flywheel ease to the scene's month,
 * the tanks' levels to theirs, the valves' handles turn, a light runs once along the plan when the view opens. Under
 * reduced motion every one of them is still: the frame is the scene, at rest.
 */

interface Puff { x: number; y: number; r: number; life: number }
interface Bubble { x: number; y: number; r: number; v: number; ph: number }

export interface MacroMotion {
  init: boolean;
  clock: number;
  last: number;
  /** The playhead's month and the flywheel's angle, easing to the scene's. */
  t: number;
  angle: number;
  /** The light along the plan when the view opens: 0 to 1, once. */
  sweep: number;
  tank: [number, number];
  valve: [number, number];
  puffs: Puff[];
  bubbles: [Bubble[], Bubble[]];
  layers: Map<string, Layer>;
  /** The flywheel as last drawn: where it stood (its picture's key). */
  wheel: string;
  /** The part under a mouse: its ring and its cursor. */
  hover: MacroRegionId | null;
  /** The hand holds the playhead: it follows at once. */
  held: boolean;
}

export function newMacroMotion(): MacroMotion {
  return {
    init: false, clock: 0, last: 0, t: 0, angle: 0, sweep: 0, tank: [0, 0], valve: [Math.PI / 2, Math.PI / 2],
    puffs: [], bubbles: [[], []], layers: new Map(), wheel: '', hover: null, held: false,
  };
}

/** Whether something is on its way — the playhead, the tanks, the opening light — so every frame counts (`frameDue`). */
export function macroTravelling(s: MacroScene, m: MacroMotion): boolean {
  return m.held || !m.init || m.sweep < 1 || m.t !== s.t
    || Math.abs(m.tank[0] - s.bills.level) > 0.004 || Math.abs(m.tank[1] - s.cold.level) > 0.004;
}

export interface MacroFrameOpts { ts: number; dpr: number; reduce: boolean }

const TAU = 6.283;
/** The room the flywheel's words keep clear at the picture's right edge. */
const WHEEL_TEXT_PAD = 6;
/** The chart's key, in its corner: where its words start, and the clear room kept round them. */
const KEY_TEXT_X = 27;
const KEY_CLEAR = 4;
const zoneTone = (t: Tones, z: PolicyState): string => (
  z === 'accumulate' ? t.green : z === 'payDown' ? t.btc : z === 'paused' ? t.amber : z === 'broken' ? t.red : wh(0.22));
const valveTone = (t: Tones, v: ValveState): string => (v === 'open' ? t.green : v === 'part' ? t.amber : MAT.faint);

/** The angle nearest `from` that shows the same place on the wheel as `to` — the wheel never spins back a whole turn. */
export function nearAngle(from: number, to: number): number {
  const turns = Math.round((from - to) / (Math.PI * 2));
  return to + turns * Math.PI * 2;
}

/** A line through the points that are there: each unbroken stretch its own stroke. */
function strokeRuns(ctx: CanvasRenderingContext2D, pts: readonly ([number, number] | null)[]): void {
  let open = false;
  ctx.beginPath();
  for (const p of pts) {
    if (p === null) { open = false; continue; }
    if (open) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
    open = true;
  }
  ctx.stroke();
}

/** The same, closed down to a base line and filled. */
function fillRuns(ctx: CanvasRenderingContext2D, pts: readonly ([number, number] | null)[], base: number): void {
  let run: [number, number][] = [];
  const flush = (): void => {
    if (run.length > 1) {
      ctx.beginPath(); ctx.moveTo(run[0][0], base);
      for (const p of run) ctx.lineTo(p[0], p[1]);
      ctx.lineTo(run[run.length - 1][0], base); ctx.closePath(); ctx.fill();
    }
    run = [];
  };
  for (const p of pts) { if (p === null) flush(); else run.push(p); }
  flush();
}

/** THE frame. */
export function drawMacroFrame(ctx: CanvasRenderingContext2D, s: MacroScene, l: MacroLabels, m: MacroMotion, t: Tones, o: MacroFrameOpts): void {
  const dt = m.last > 0 ? clamp((o.ts - m.last) / 1000, 0, 0.05) : 0;
  m.last = o.ts; m.clock += dt;
  const target = s.cycle?.angle ?? 0;
  if (!m.init || o.reduce) {
    m.t = s.t; m.angle = target; m.tank = [s.bills.level, s.cold.level];
    m.sweep = o.reduce ? 1 : m.init ? m.sweep : 0;
  } else {
    const k = m.held ? 1 : 1 - Math.exp(-dt * 16);
    m.t += (s.t - m.t) * k;
    if (Math.abs(s.t - m.t) < 0.004) m.t = s.t;
    const to = nearAngle(m.angle, target);
    m.angle += (to - m.angle) * k;
    if (Math.abs(to - m.angle) < 0.0008) m.angle = to;
    const kt = 1 - Math.exp(-dt * 5);
    m.tank[0] += (s.bills.level - m.tank[0]) * kt;
    m.tank[1] += (s.cold.level - m.tank[1]) * kt;
  }
  if (m.sweep < 1) m.sweep = o.reduce ? 1 : Math.min(1, m.sweep + dt / 0.9);

  ctx.setTransform(o.dpr, 0, 0, o.dpr, 0, 0);
  ctx.clearRect(0, 0, s.W, s.H);
  ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';

  drawFlywheel(ctx, s, l, m, t, o.dpr);
  drawPlan(ctx, s, l, m, t);
  drawLoans(ctx, s, l, m, t);
  drawTanks(ctx, s, l, m, t, dt, o.reduce, o.dpr);
  drawHover(ctx, s, m);
  m.init = true;
}

/** The flywheel: the machine's own rotor, large. One turn is one 4-year cycle; turned by hand, it travels. */
function drawFlywheel(ctx: CanvasRenderingContext2D, s: MacroScene, l: MacroLabels, m: MacroMotion, t: Tones, dpr: number): void {
  const F = s.fly;
  const depth = 7;
  const cyc = m.angle;
  // at rest it is one kept picture; on the move every frame is a new one, drawn straight on the canvas: painted aside and laid
  // on, it would cost a frame twice
  const key = [s.W, dpr, Math.round(cyc * 400), s.cycle === null ? 0 : 1, t.red, t.green].join('|');
  const paint = (g: CanvasRenderingContext2D): void => rotorBody(g, t, F.x, F.y, F.r, cyc, s.cycle === null);
  if (m.init && m.wheel !== key) { ctx.save(); paint(ctx); ctx.restore(); }
  else cachedLayer(ctx, m, dpr, 'fly', key, F.x - F.Ro - 8, F.y - F.Ro - 8, F.Ro * 2 + depth + 24, F.Ro * 2 + depth * 1.7 + 26, paint);
  m.wheel = key;
  if (s.cycle !== null) {                                               // where the cycle stands: a bright bead on the rim
    beadArt(ctx, F.x + Math.sin(cyc) * F.r, F.y - Math.cos(cyc) * F.r);
  }
  ctx.font = `600 10.5px ${FONT}`; ctx.fillStyle = MAT.muted; ctx.textAlign = 'center';
  ctx.fillText(l.wheelTop, F.x, F.y - F.Ro - 6);
  // what it reads: the year under the playhead, and which leg of the cycle that is — each line in the room beside the
  // wheel, its type shrinking just enough to fit (a narrow phone cut "descending · next floor 2030" at the picture's edge)
  const rx = F.x + F.Ro + 22;
  const room = s.W - rx - WHEEL_TEXT_PAD;
  ctx.textAlign = 'left';
  ctx.fillStyle = MAT.faint; fitted(ctx, l.wheelTitle, rx, F.y - 32, room, 600, 10);
  ctx.fillStyle = t.text; fitted(ctx, l.year, rx - 2, F.y + 6, room, 700, 36);
  if (l.leg !== null) {
    const leg = l.leg;
    const widthAt = (px: number): [number, number] => {
      ctx.font = `600 ${px}px ${FONT}`; const w = ctx.measureText(leg.word).width;
      ctx.font = `500 ${px}px ${FONT}`; return [w, ctx.measureText(leg.rest).width];
    };
    const px = fitFontLoop(12.5, (p) => { const [a, b] = widthAt(p); return a + b; }, room);
    const [w] = widthAt(px);
    ctx.font = `600 ${px}px ${FONT}`; ctx.fillStyle = s.cycle?.rising === true ? t.green : t.red; ctx.fillText(leg.word, rx, F.y + 26);
    ctx.font = `500 ${px}px ${FONT}`; ctx.fillStyle = MAT.muted; ctx.fillText(leg.rest, rx + w, F.y + 26);
  }
  ctx.fillStyle = MAT.faint; fitted(ctx, l.wheelFoot, rx, F.y + 43, room, 500, 11);
}

/** The plan as a chart: bitcoin's path, the support line, the price Coinbase would sell at, the cycle's turns, the
 *  months' zones, the years and the playhead. */
function drawPlan(ctx: CanvasRenderingContext2D, s: MacroScene, l: MacroLabels, m: MacroMotion, t: Tones): void {
  const N = s.nav;
  const M = s.months;
  const c = s.chart;
  const plotH = N.plotH;
  const mx = (mo: number): number => monthX(s, mo, M);
  const ny = (p: number): number => chartY(s, p, c.lo, c.hi);

  // the key to the months' colours — every zone the run has, always — and the title beside it: the whole title where
  // the key leaves it the room, else the short one, else none (the key says more than the title does)
  const gap = N.w > 420 ? 12 : 8;
  ctx.font = `500 11px ${FONT}`;
  let keyW = 0;
  for (const k of l.zoneKey) keyW += ctx.measureText(k.word).width + 5 + 8 + gap;
  ctx.textAlign = 'left'; ctx.font = `600 11.5px ${FONT}`; ctx.fillStyle = MAT.muted;
  const fits = (title: string): boolean => ctx.measureText(title).width + 10 + keyW <= N.w - 4;
  const title = fits(l.chartTitle) ? l.chartTitle : fits(l.chartTitleShort) ? l.chartTitleShort : null;
  if (title !== null) ctx.fillText(title, N.x + 2, N.y - 8);
  ctx.font = `500 11px ${FONT}`; ctx.textAlign = 'right';
  let lx = N.x + N.w - 2;
  for (let i = l.zoneKey.length - 1; i >= 0; i--) {
    const k = l.zoneKey[i];
    const w = ctx.measureText(k.word).width;
    ctx.fillStyle = MAT.faint; ctx.fillText(k.word, lx, N.y - 8); lx -= w + 5;
    ctx.fillStyle = zoneTone(t, k.zone); ctx.fillRect(lx - 8, N.y - 15, 8, 6); lx -= 8 + gap;
  }

  ctx.fillStyle = wh(0.016); ctx.strokeStyle = wh(0.09); ctx.lineWidth = 1;
  rr(ctx, N.x, N.y, N.w, plotH, 6); ctx.fill(); ctx.stroke();
  ctx.save(); rr(ctx, N.x, N.y, N.w, plotH, 6); ctx.clip();
  const xt = mx(m.t);

  // the price Coinbase would sell at, and under it the zone where it has
  const red = c.cliff.map((v, i): [number, number] | null => (v !== null ? [mx(i), ny(v)] : null));
  const anyRed = red.some((p) => p !== null);
  if (anyRed) {
    ctx.fillStyle = al(t.red, 0.13); fillRuns(ctx, red, N.y + plotH + 2);
    ctx.strokeStyle = al(t.red, 0.9); ctx.lineWidth = 1.2; strokeRuns(ctx, red);
  }
  // the support line runs under the path
  ctx.strokeStyle = wh(0.30); ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.beginPath();
  for (let i = 0; i <= M; i++) { if (i > 0) ctx.lineTo(mx(i), ny(c.support[i])); else ctx.moveTo(mx(0), ny(c.support[0])); }
  ctx.stroke(); ctx.setLineDash([]);
  // the price path: faint to the run's end, bright up to the playhead
  const pathTo = (end: number): void => {
    ctx.beginPath();
    const whole = Math.min(M, Math.floor(end));
    for (let i = 0; i <= whole; i++) { if (i > 0) ctx.lineTo(mx(i), ny(c.price[i])); else ctx.moveTo(mx(0), ny(c.price[0])); }
    if (end > whole && whole < M) {
      const f = end - whole;
      ctx.lineTo(mx(end), ny(c.price[whole]) + (ny(c.price[whole + 1]) - ny(c.price[whole])) * f);
    }
    ctx.stroke();
  };
  ctx.lineJoin = 'round';
  ctx.strokeStyle = al(t.btc, 0.42); ctx.lineWidth = 1.4; pathTo(M);
  if (m.t > 0) { ctx.strokeStyle = t.btc; ctx.lineWidth = 2; pathTo(m.t); }
  // the key's corner (drawn below): its two lines of words, measured, so no year is printed over them
  ctx.font = `500 10px ${FONT}`;
  const keyBox = {
    x: N.x + 4, y: N.y + 2,
    w: KEY_TEXT_X - 4 + Math.max(ctx.measureText(l.keySupport).width, anyRed ? ctx.measureText(l.keyCliff).width : 0) + KEY_CLEAR,
    h: (anyRed ? 28 : 15) + KEY_CLEAR,
  };
  // the cycle's turns marked on it: a peak amber, a floor red, each peak with its year
  for (const tn of c.turns) {
    if (!(tn.month > 1 && tn.month < M - 0.5)) continue;
    const i0 = Math.min(M - 1, Math.floor(tn.month));
    const y = ny(c.price[i0]) + (ny(c.price[i0 + 1]) - ny(c.price[i0])) * (tn.month - i0);
    const x = mx(tn.month);
    ctx.fillStyle = tn.kind === 'high' ? t.amber : t.red; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, TAU); ctx.fill();
    if (tn.kind === 'high' && y - 8 > N.y + 12) {
      ctx.font = `500 10px ${FONT}`; ctx.textAlign = 'center';
      const year = String(tn.year);
      const lx = clamp(x, N.x + 16, N.x + N.w - 16);
      const half = ctx.measureText(year).width / 2;
      // the year's own box: its words are 10 px tall, on a baseline 7 px over the mark
      const overKey = lx - half < keyBox.x + keyBox.w && lx + half > keyBox.x && y - 17 < keyBox.y + keyBox.h && y - 5 > keyBox.y;
      if (!overKey) { ctx.fillStyle = t.text2; ctx.fillText(year, lx, y - 7); }
    }
  }
  // the key, in the corner the lines leave free on most paths — on a plate, as the limits' names are, for the path that starts
  // under support: its lines pass behind the words
  ctx.fillStyle = MAT.labelBack; rr(ctx, keyBox.x, keyBox.y, keyBox.w - KEY_CLEAR + 5, keyBox.h - KEY_CLEAR + 3, 7); ctx.fill();
  ctx.font = `500 10px ${FONT}`; ctx.textAlign = 'left';
  ctx.strokeStyle = wh(0.45); ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(N.x + 8, N.y + 11); ctx.lineTo(N.x + 22, N.y + 11); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = MAT.muted; ctx.fillText(l.keySupport, N.x + KEY_TEXT_X, N.y + 14);
  if (anyRed) {
    ctx.strokeStyle = al(t.red, 0.9); ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(N.x + 8, N.y + 24); ctx.lineTo(N.x + 22, N.y + 24); ctx.stroke();
    ctx.fillStyle = t.red; ctx.fillText(l.keyCliff, N.x + KEY_TEXT_X, N.y + 27);
  }
  // on opening, a light runs once along the plan
  if (m.sweep < 1) {
    const sw = 1 - (1 - m.sweep) * (1 - m.sweep);
    const sxp = N.x + sw * N.w;
    const sg = ctx.createLinearGradient(sxp - 40, 0, sxp, 0); sg.addColorStop(0, wh(0)); sg.addColorStop(1, wh(0.16 * (1 - m.sweep)));
    ctx.fillStyle = sg; ctx.fillRect(sxp - 40, N.y, 40, plotH);
  }
  // where Coinbase sold coins on this path
  if (c.sold !== null) {
    const qx = mx(c.sold.month);
    const qy = ny(c.sold.price);
    ctx.strokeStyle = t.red; ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(qx - 4, qy - 4); ctx.lineTo(qx + 4, qy + 4); ctx.moveTo(qx + 4, qy - 4); ctx.lineTo(qx - 4, qy + 4); ctx.stroke();
    // …named, on the side with the room
    ctx.font = `600 10px ${FONT}`; ctx.fillStyle = t.red;
    const sw = ctx.measureText(l.sold).width;
    const right = qx + 9 + sw < N.x + N.w - 4;
    ctx.textAlign = right ? 'left' : 'right';
    ctx.fillText(l.sold, right ? qx + 9 : qx - 9, clamp(qy + 3.5, N.y + 36, N.y + plotH - 6));
  }
  ctx.restore();

  // the months' ribbon: each month in the colour of the plan's zone
  const ry = N.y + plotH + 4;
  let run: PolicyState | null = null;
  let start = 1;
  const flush = (end: number): void => {
    if (run === null) return;
    ctx.fillStyle = zoneTone(t, run);
    ctx.fillRect(mx(start - 0.5), ry, Math.max(1, mx(end - 0.5) - mx(start - 0.5)), 5);
  };
  for (let i = 1; i <= M; i++) {
    const z = c.zones[i];
    if (z !== run) { flush(i); run = z; start = i; }
  }
  flush(M + 0.5);

  // the years
  ctx.font = `500 11px ${FONT}`; ctx.textAlign = 'center';
  const per = c.years.length > 0 ? N.w / c.years.length : N.w;
  const step = per > 46 ? 1 : per > 24 ? 2 : 5;
  c.years.forEach((yr, i) => {
    const yx = mx(yr.month);
    ctx.fillStyle = wh(0.10); ctx.fillRect(Math.round(yx), N.y + plotH - 4, 1, 4);
    if (i % step === 0 && yx > N.x + 14 && yx < N.x + N.w - 14) { ctx.fillStyle = MAT.faint; ctx.fillText(String(yr.year), yx, N.y + plotH + 26); }
  });

  // the playhead, with its grip
  ctx.strokeStyle = t.text; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(xt, N.y - 1); ctx.lineTo(xt, ry + 8); ctx.stroke();
  ctx.fillStyle = s.now ? t.accent : t.text; rr(ctx, xt - 6, N.y - 4, 12, 10, 3); ctx.fill();    // under the title's line, never on its words
  ctx.fillStyle = MAT.grip; ctx.fillRect(xt - 2.5, N.y - 1.5, 1.2, 5); ctx.fillRect(xt + 1.3, N.y - 1.5, 1.2, 5);
}

/** The loans as the plan reads them — at support — month by month, against the two limits that stop new debt. */
function drawLoans(ctx: CanvasRenderingContext2D, s: MacroScene, l: MacroLabels, m: MacroMotion, t: Tones): void {
  const Ln = s.loan;
  const M = s.months;
  const lo = s.loans;
  const base = Ln.y + Ln.h;
  const lx = (mo: number): number => monthX(s, mo, M);
  const ly = (v: number): number => loanY(s, v, lo.top);
  const xt = lx(m.t);
  const pts = (series: readonly (number | null)[]): ([number, number] | null)[] => series.map((v, i) => (v !== null && Number.isFinite(v) ? [lx(i), ly(v)] : null));
  const cb = pts(lo.cb);
  const sk = pts(lo.sk);

  ctx.textAlign = 'left'; ctx.font = `600 11.5px ${FONT}`; ctx.fillStyle = MAT.muted; ctx.fillText(l.loansTitle, Ln.x + 2, Ln.y - 8);
  ctx.textAlign = 'right'; ctx.font = `700 11.5px ${FONT}`;
  ctx.fillStyle = s.soldMonth !== null ? t.red : lo.cbOver || lo.skOver ? t.amber : t.text2;
  ctx.fillText(l.loansNow, Ln.x + Ln.w - 2, Ln.y - 8);

  ctx.fillStyle = wh(0.016); ctx.strokeStyle = wh(0.09); ctx.lineWidth = 1; rr(ctx, Ln.x, Ln.y, Ln.w, Ln.h, 8); ctx.fill(); ctx.stroke();
  ctx.save(); rr(ctx, Ln.x, Ln.y, Ln.w, Ln.h, 8); ctx.clip();
  const yc = ly(lo.cbStop);
  const ys = ly(lo.skStop);
  ctx.fillStyle = al(t.coinbase, 0.055); ctx.fillRect(Ln.x, Ln.y, Ln.w, Math.max(0, yc - Ln.y));   // over Coinbase's limit: no new debt
  // both loans, faint to the run's end
  ctx.fillStyle = al(t.coinbase, 0.09); fillRuns(ctx, cb, base);
  ctx.strokeStyle = al(t.coinbase, 0.4); ctx.lineWidth = 1.1; strokeRuns(ctx, cb);
  ctx.strokeStyle = al(t.strike, 0.4); strokeRuns(ctx, sk);
  // …and bright up to the playhead, as the path above is
  ctx.save(); ctx.beginPath(); ctx.rect(Ln.x, Ln.y, Math.max(0, xt - Ln.x), Ln.h); ctx.clip();
  const g = ctx.createLinearGradient(0, Ln.y, 0, base); g.addColorStop(0, al(t.coinbase, 0.36)); g.addColorStop(1, al(t.coinbase, 0.07));
  ctx.fillStyle = g; fillRuns(ctx, cb, base);
  ctx.strokeStyle = t.coinbase; ctx.lineWidth = 1.6; strokeRuns(ctx, cb);
  ctx.strokeStyle = t.strike; strokeRuns(ctx, sk);
  ctx.restore();
  // the two limits, each named on the side the playhead is not on
  ctx.lineWidth = 1; ctx.setLineDash([5, 4]); ctx.strokeStyle = al(t.coinbase, 0.9); ctx.beginPath(); ctx.moveTo(Ln.x, yc); ctx.lineTo(Ln.x + Ln.w, yc); ctx.stroke();
  ctx.setLineDash([2, 4]); ctx.strokeStyle = al(t.strike, 0.85); ctx.beginPath(); ctx.moveTo(Ln.x, ys); ctx.lineTo(Ln.x + Ln.w, ys); ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = `600 10px ${FONT}`;
  const left = xt > Ln.x + Ln.w * 0.5;
  ctx.textAlign = left ? 'left' : 'right';
  const tag = (text: string, yb: number, col: string): void => {
    const w = ctx.measureText(text).width;
    const x = left ? Ln.x + 12 : Ln.x + Ln.w - 12;
    ctx.fillStyle = MAT.labelBack; rr(ctx, (left ? x : x - w) - 5, yb - 10.5, w + 10, 14, 7); ctx.fill();
    ctx.fillStyle = col; ctx.fillText(text, x, yb);
  };
  // the upper limit's name above its line, the lower's below it — or both above, where the panel's foot is too near; set
  // alike, the two lines are one and carry one name
  const upper = ys <= yc ? { y: ys, text: l.skTag, col: t.strike } : { y: yc, text: l.cbTag, col: t.coinbase };
  const lower = ys <= yc ? { y: yc, text: l.cbTag, col: t.coinbase } : { y: ys, text: l.skTag, col: t.strike };
  if (l.limitsTag !== null) tag(l.limitsTag, Math.max(Ln.y + 13, upper.y - 6), t.text2);
  else {
    tag(upper.text, Math.max(Ln.y + 13, upper.y - 6), upper.col);
    tag(lower.text, base - lower.y >= 21 ? lower.y + 14.5 : lower.y - 6, lower.col);
  }
  ctx.restore();

  // the playhead, and each loan's reading under it
  ctx.strokeStyle = t.text; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(xt, Ln.y - 2); ctx.lineTo(xt, base + 2); ctx.stroke();
  const dot = (v: number | null, col: string): void => {
    if (v === null || !Number.isFinite(v)) return;
    ctx.fillStyle = MAT.grip; ctx.beginPath(); ctx.arc(xt, ly(v), 4.8, 0, TAU); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(xt, ly(v), 3.3, 0, TAU); ctx.fill();
  };
  dot(lo.skNow, t.strike);
  dot(lo.cbNow, t.coinbase);
}

/** A line of words in the room it has: its type shrinks just enough to fit (the plate's own rule, `fitFontLoop`), so a
 *  narrow phone never cuts a word off at the tank's wall. */
function fitted(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, room: number, weight: number, basePx: number): void {
  const px = fitFontLoop(basePx, (p) => { ctx.font = `${weight} ${p}px ${FONT}`; return ctx.measureText(text).width; }, room);
  ctx.font = `${weight} ${px}px ${FONT}`;
  ctx.fillText(text, x, y);
}

/** The loans pay out: the machine's pipes and valves, to two tanks — the bills the line has paid, the coins in cold. */
function drawTanks(ctx: CanvasRenderingContext2D, s: MacroScene, l: MacroLabels, m: MacroMotion, t: Tones, dt: number, reduce: boolean, dpr: number): void {
  const boxes = s.tanks;
  const info = [
    { state: s.bills.state, col: t.accent, lab: l.bills, alert: l.bills.alert, why: l.bills.why },
    { state: s.cold.state, col: t.btc, lab: l.cold, alert: null as string | null, why: null as string | null },
  ];
  const flowing = [!s.now && s.bills.state !== 'closed', !s.now && s.cold.state === 'open'];
  const off = reduce ? 0 : -m.clock * 46;
  const sx = s.stemX;
  const py = s.pipeY;
  const [v0, v1] = s.valves;
  // one trunk from the loans to the far tank, a branch off it to the near one: the steel drawn once…
  const trunk: [number, number][] = [[sx, s.bot + 4], [sx, py], [v1.x, py], [v1.x, boxes[1].y]];
  cachedLayer(ctx, m, dpr, 'pipes', [s.W, dpr].join('|'), 0, s.bot - 6, s.W, boxes[0].y - s.bot + 14, (g) => {
    pipe3d(g, [[v0.x, py], [v0.x, boxes[0].y]], 'butt'); pipe3d(g, trunk, 'butt'); union(g, v0.x, py, true); union(g, sx, s.bot + 3, false);
    for (const v of s.valves) { union(g, v.x, boxes[0].y - 2.4, false); valveBody(g, v.x, v.y); }
  });
  // …and what flows in it, glowing: each tank's own colour, turn about where the two share the trunk
  if (flowing[0] || flowing[1]) {
    const runs: [[number, number][], string, number][] = [[[[sx, s.bot + 5], [sx, py - 7]], t.text2, 0]];
    s.valves.forEach((v, i) => { if (flowing[i]) runs.push([[[sx + 7, py], [v.x, py], [v.x, boxes[i].y - 6]], info[i].col, i * 7]); });
    for (const [run] of runs) slotArt(ctx, run);
    for (const [run, col, by] of runs) flowArt(ctx, run, col, 10.4, off + by);
    for (const v of s.valves) valveBody(ctx, v.x, v.y);                 // the drops run behind the valves
  }
  if (l.pipeNote !== '') {                                              // between the two valves, where it clears their steam — or not at all
    ctx.textAlign = 'center'; ctx.font = `500 10.5px ${FONT}`; ctx.fillStyle = MAT.faint;
    if (ctx.measureText(l.pipeNote).width < s.valves[1].x - s.valves[0].x - 28) ctx.fillText(l.pipeNote, (s.valves[0].x + s.valves[1].x) / 2, py - 9);
  }
  for (let i = 0; i < 2; i++) {                                         // the valves: the handle along the pipe when it flows
    const { x, y } = s.valves[i];
    const state = s.now ? 'closed' : info[i].state;
    const col = valveTone(t, state);
    const want = flowing[i] ? 0 : Math.PI / 2;
    m.valve[i] = reduce || !m.init ? want : m.valve[i] + (want - m.valve[i]) * (1 - Math.exp(-dt * 9));
    valveHandle(ctx, x, y, Math.PI / 2 + m.valve[i], col);
  }
  for (let i = 0; i < 2; i++) {
    const bx = boxes[i];
    const inf = info[i];
    ctx.fillStyle = bk(0.35); rr(ctx, bx.x + 1, bx.y + 4, bx.w, bx.h, 14); ctx.fill();
    const tgd = ctx.createLinearGradient(0, bx.y, 0, bx.y + bx.h); tgd.addColorStop(0, MAT.tank[0]); tgd.addColorStop(1, MAT.tank[1]);
    ctx.fillStyle = tgd; rr(ctx, bx.x, bx.y, bx.w, bx.h, 14); ctx.fill();
    const lvl = m.tank[i];                                              // the tank's level
    if (lvl > 0.004) {
      ctx.save(); rr(ctx, bx.x + 1, bx.y + 1, bx.w - 2, bx.h - 2, 13); ctx.clip();
      const surf = bx.y + bx.h - 2 - lvl * (bx.h - 4);
      const wv = reduce ? 0 : flowing[i] ? 2.2 : 0.9;
      ctx.beginPath(); ctx.moveTo(bx.x, bx.y + bx.h);
      for (let wx = 0; wx <= bx.w + 6; wx += 6) ctx.lineTo(bx.x + wx, surf + Math.sin(wx * 0.07 + m.clock * 2.4 + i * 2) * wv);
      ctx.lineTo(bx.x + bx.w, bx.y + bx.h); ctx.closePath();
      const lq = ctx.createLinearGradient(0, surf, 0, bx.y + bx.h); lq.addColorStop(0, al(inf.col, 0.26)); lq.addColorStop(1, al(inf.col, 0.09));
      ctx.fillStyle = lq; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = al(inf.col, 0.15); ctx.beginPath();   // its surface catches the light
      for (let wx = 0; wx <= bx.w + 6; wx += 6) ctx.lineTo(bx.x + wx, surf + Math.sin(wx * 0.07 + m.clock * 2.4 + i * 2) * wv);
      ctx.stroke();
      drawBubbles(ctx, m.bubbles[i], dt, bx.x, bx.w, surf, bx.y + bx.h, inf.col, flowing[i], bx.x + bx.w * 0.84, reduce);
      ctx.restore();
    } else m.bubbles[i].length = 0;
    cachedLayer(ctx, m, dpr, `tank${i}`, [s.W, dpr].join('|'), bx.x - 4, bx.y - 4, bx.w + 8, bx.h + 8, (g) => tankRim(g, bx.x, bx.y, bx.w, bx.h));
    if (flowing[i]) { ctx.strokeStyle = al(inf.col, 0.75); ctx.lineWidth = 1.1; rr(ctx, bx.x + 2.4, bx.y + 2.4, bx.w - 4.8, bx.h - 4.8, 11.6); ctx.stroke(); }
    // the tank's words, each in the room the tank has: on a narrow phone their type shrinks just enough, never cut
    const room = bx.w - 24;
    ctx.textAlign = 'left'; ctx.font = `600 11.5px ${FONT}`; ctx.fillStyle = inf.col; ctx.fillText(inf.lab.name, bx.x + 12, bx.y + 19);
    const nameW = ctx.measureText(inf.lab.name).width;
    ctx.textAlign = 'right';
    ctx.fillStyle = inf.alert !== null ? t.red : s.now ? MAT.muted : valveTone(t, inf.state);
    fitted(ctx, inf.lab.state, bx.x + bx.w - 12, bx.y + 19, room - nameW - 8, 700, 11.5);
    ctx.textAlign = 'left'; ctx.fillStyle = t.text; fitted(ctx, inf.lab.line1, bx.x + 12, bx.y + 42, room, 700, 16);
    ctx.fillStyle = MAT.muted; fitted(ctx, inf.lab.line2, bx.x + 12, bx.y + 60, room, 500, 12);
    if (inf.why !== null) fitted(ctx, inf.why, bx.x + 12, bx.y + 76, room, 500, 12);
    if (inf.alert !== null) { ctx.fillStyle = t.red; fitted(ctx, inf.alert, bx.x + 12, bx.y + 92, room, 500, 12); }
  }
  // a shut valve on a month the plan holds gives off a little steam
  for (let i = 0; i < 2; i++) {
    if (!s.now && info[i].state === 'closed' && !reduce && Math.random() < dt * 5) {
      m.puffs.push({ x: s.valves[i].x + (Math.random() - 0.5) * 6, y: s.valves[i].y - 10, r: 2 + Math.random() * 2, life: 1 });
    }
  }
  for (let q = m.puffs.length - 1; q >= 0; q--) {
    const pf = m.puffs[q];
    pf.life -= dt * 0.9; pf.y -= dt * 18; pf.r += dt * 5;
    if (pf.life <= 0 || reduce) { m.puffs.splice(q, 1); continue; }
    puffArt(ctx, pf.x, pf.y, pf.r * 1.9, pf.life * 0.36);
  }
}

/** Bubbles rise through a tank that is filling; faint behind its words. */
function drawBubbles(ctx: CanvasRenderingContext2D, arr: Bubble[], dt: number, x: number, w: number, ySurf: number, yBot: number,
  col: string, on: boolean, quietX: number, reduce: boolean): void {
  if (reduce) { arr.length = 0; return; }
  if (on && yBot - ySurf > 8 && Math.random() < dt * 7 && arr.length < 24) {
    arr.push({ x: x + 6 + Math.random() * Math.max(1, w - 12), y: yBot - 2, r: 1 + Math.random() * 2.2, v: 12 + Math.random() * 20, ph: Math.random() * TAU });
  }
  ctx.strokeStyle = al(col, 0.6); ctx.lineWidth = 1;
  for (let i = arr.length - 1; i >= 0; i--) {
    const b = arr[i];
    b.y -= b.v * dt; b.ph += dt * 4; b.x += Math.sin(b.ph) * 6 * dt;
    if (b.y < ySurf + 1) { arr.splice(i, 1); continue; }
    ctx.globalAlpha = b.x < quietX ? 0.2 : 1;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** A mouse over the flywheel or the chart: a fine ring round it. */
function drawHover(ctx: CanvasRenderingContext2D, s: MacroScene, m: MacroMotion): void {
  if (m.hover === null || m.held) return;
  const r = s.regions.find((q) => q.id === m.hover);
  if (r === undefined || r.travel === undefined) return;
  ctx.strokeStyle = wh(0.28); ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
  rr(ctx, r.x - 3, r.y - 3, r.w + 6, r.h + 6, 8); ctx.stroke(); ctx.setLineDash([]);
}
