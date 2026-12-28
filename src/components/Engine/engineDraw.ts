import type { SafetyLevel } from '../../simulation/safetyView';
import { ENGINE_FONT as FONT, LIT, MAT, al, bk, tri, wh } from './enginePalette';
import {
  RING_IDS, TAPE_MS, bayOf, cylLabelX, motorSpeed, rotorDims, tagHeights, type Bay, type EngineScene, type MotorLamp, type Rect,
} from './engineScene';
import {
  FOOT_PX, FOOT_STACK_MAX_W, footLead, liqFooterFit, liqShift, readoutPrice, readoutTime, tapeClock, tapePriceText, tapeTitle,
  tickDelta, type EnginePart,
} from './engineView';
import {
  across, beadArt, conRodArt, dialAngle, eyeArt, floorReach, flowArt, gaugeBody, gaugeGlass, glassWall, hubArt, machineBack, machineFloor,
  machineFront, motorBody, motorRotor, pipe3d, pistonArt, pistonDims, plateArt, rodArt, rotorBody, slotArt, strutArt, union, wormBody, type Frame, type Tube,
} from './machineArt';
import { clamp, drawPen, drawSparks, drawTape, hearTick, rr, sparkBurst, type Spark, type TapeMotion } from './tapeDraw';

export { readBoxX, readPoint } from './tapeDraw';

/**
 * The Engine · Micro (BL61, step 1) — the drawing. It began as a port of the owner's prototypes' canvas, function by function:
 * `personal-bloc-engine-prototype-v2.html`'s Micro view, which draws with `family-fire-engine-v3.html`'s machine — the glass
 * tubes and their charge of particles, the embers and sparks, the flywheel with its teeth, the worm gear and the price motor,
 * the gauge, the live tape and its wire, the pipes, the tags. Their motion is theirs still: the piston eases to a new price
 * and idles while the price is live, the needle springs, the scale follows, each live price sparks down the wire into the
 * chamber and kicks the motor.
 *
 * How each part of the machine is made to look is `machineArt.ts`'s, since 2026-12-23 (the owner's ask that the engine itself
 * look better): this file says where a part stands, what it shows and how it moves. With it the machine became one that could
 * stand: a head and a bed with tie rods between them hold the tubes, each piston slides inside its glass on a rod that draws
 * out, the flywheel's rod and the motor's pump stand on the head. The beam that crossed the two tubes, and the two long rods
 * over the glass, are gone.
 *
 * What it draws, it takes from the scene (`engineScene`): every figure, word, place and level. What it keeps is only
 * motion — `EngineMotion`, one per canvas, never saved. Colours: the app's tokens (`Tones`) and the machine's own paint
 * (`enginePalette`); none is written here.
 *
 * Left out of the prototypes, on purpose: their five colour zones (the Dashboard's three levels colour the engine,
 * BL61), the valve marks on the gauge and the kids' line (the family's plan, step 3), Strike's margin-call line (the app
 * prices no such line), the red line's drag and its probe (its sums are new money math), and the desk's machine.
 *
 * Beyond them, on the owner's ask (2026-11-25): the tape reads out as the Dashboard's price chart does — a line, a dot
 * and a box with the moment and the price (`readPoint`, `readBoxX`) — to a finger as well as a mouse; theirs reads out
 * to a mouse alone, in a box at the tape's top.
 */

/** The app's theme colours, read from its tokens (`EngineCanvas`'s `readTones`) — the chart's readout box is the
 *  Dashboard chart's tooltip, on its card and border tokens. */
export interface Tones {
  green: string; amber: string; red: string; btc: string; text: string; text2: string; accent: string;
  coinbase: string; strike: string; card: string; border: string;
}

interface Particle { x: number; y: number; vx: number; vy: number; s: number }
interface Ember { x: number; y: number; vy: number; ph: number; life: number; k: number; r: number }
export interface Layer { cv: HTMLCanvasElement; key: string }

/** Everything that moves between scenes, one per canvas (the prototypes' `E.v`, `FX` and their kin). Never saved. The
 *  tape's own — its scale and span, the live prices it has seen, its readout, the chart as drawn — is `TapeMotion`'s
 *  (`tapeDraw.ts`: the drawing the Dashboard chart's LIVE strip shares — BL65). */
export interface EngineMotion extends TapeMotion {
  init: boolean;
  /** The piston's price; the coins in each tube; the needle and its speed; the red line; the scale (in logs). */
  P: number; cb: number; s: number; gauge: number; gaugeV: number; rl: number; lo: number; hi: number;
  clock: number; last: number; dtLast: number;
  /** `way`: how far the last price pushes the piston, and which way, in px (up is a rise); `pk` is what is left of the push. */
  spin: number; spinV: number; mot: number; pk: number; way: number; rp: number;
  burst: number; burstDir: number; kick: number; flash2: number; pulse: number;
  newTick: { dir: number; size: number; by: number } | null;
  deltas: { t: string; up: boolean; life: number }[];
  wire: { u: number; dir: number }[];
  sparks: Spark[];
  embers: { cb: Ember[]; s: Ember[] };
  parts: { cb: Particle[]; s: Particle[] };
  liqDelta: { by: number; life: number } | null;
  seenLive: number;
  seenPrice: number;
  seenPos: string;
  seenLiq: number;
  layers: Map<string, Layer>;
  sprites: Map<string, HTMLCanvasElement>;
  /** Where the two tags were drawn this frame (their rings follow them). */
  tagRects: { price: Rect | null; redtag: Rect | null };
  /** The region under a mouse (no finger hovers): its ring and its cursor. */
  hover: string | null;
  /** The piston is held: the price follows the hand at once, and the scale holds still. */
  held: boolean;
  /** The piston has been dragged: the "drag" hint has done its job. */
  hinted: boolean;
}

export function newMotion(): EngineMotion {
  return {
    init: false, P: 0, cb: 0, s: 0, gauge: 0, gaugeV: 0, rl: 0, lo: 0, hi: 0, llo: 0, lhi: 0, lspan: 0, lseen: false,
    clock: 0, last: 0, dtLast: 0, spin: 0, spinV: 0, mot: 0, pk: 0, way: 0, rp: 0, burst: 0, burstDir: 0, kick: 0, flash2: 0, pulse: 0,
    newTick: null, deltas: [], wire: [], sparks: [], embers: { cb: [], s: [] }, parts: { cb: [], s: [] }, liqDelta: null,
    ticks: [], seenLive: 0, seenPrice: 0, seenPos: '', seenLiq: 0, layers: new Map(), sprites: new Map(),
    tagRects: { price: null, redtag: null }, hover: null, read: null, chart: null, held: false, hinted: false,
  };
}

const TAU = 6.283;

const levelTone = (t: Tones, l: SafetyLevel): string => (l === 'safe' ? t.green : l === 'watch' ? t.amber : t.red);
const lampTone = (t: Tones, l: MotorLamp): string => (l === 'live' ? t.green : l === 'tried' ? t.accent : l === 'held' ? t.amber : MAT.muted);

/** Where the gauge's needle points on its dial, 0 to 1: its spring's place and, while the picture moves, a tremble past
 *  60% — read off where the needle rests (`needleOf`), never the level itself, so an infinite level (a debt with no coins
 *  behind it) or a price tried far under the line trembles as at 100%, at the dial's end (v1.5). */
export function needleAt(gf: EngineScene['gaugeFig'], gauge: number, clock: number, reduce: boolean): number {
  const jit = gf.needle > 0.6 && !reduce ? Math.sin(clock * 31) * (gf.needle - 0.6) * 0.012 : 0;
  return gauge + jit;
}

/** The gauge's figure in the Dashboard's bar colour: its level's whenever the loan is on, as SafetyDashboard's
 *  `LEVEL_COLOR[cbLevel]` — a debt with no coins behind it is Poor there, so its "∞" is red here (v1.5); grey with none. */
export function gaugeTone(t: Tones, gf: EngineScene['gaugeFig']): string {
  return !gf.loan ? MAT.muted : levelTone(t, gf.level);
}

/** A round glow, drawn once per colour and kept. */
function glowSprite(m: EngineMotion, col: string): HTMLCanvasElement {
  const have = m.sprites.get(col);
  if (have !== undefined) return have;
  const c = document.createElement('canvas');
  c.width = 48; c.height = 48;
  const g = c.getContext('2d');
  if (g !== null) {
    const gr = g.createRadialGradient(24, 24, 0, 24, 24, 24);
    gr.addColorStop(0, al(col, 1)); gr.addColorStop(0.2, al(col, 0.95)); gr.addColorStop(0.42, al(col, 0.3)); gr.addColorStop(1, al(col, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
  }
  m.sprites.set(col, c);
  return c;
}

/** A part that is heavy to draw and hardly moves, drawn once into its own canvas and kept until its key changes. (Macro's
 *  flywheel, pipes and tanks are drawn through it too — `macroDraw.ts`.) */
export function cachedLayer(ctx: CanvasRenderingContext2D, m: { layers: Map<string, Layer> }, dpr: number, name: string, key: string,
  x: number, y: number, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): void {
  const px0 = Math.floor(x * dpr);
  const py0 = Math.floor(y * dpr);
  const pw = Math.ceil(w * dpr) + 2;
  const ph = Math.ceil(h * dpr) + 2;
  let c = m.layers.get(name);
  if (c === undefined) { c = { cv: document.createElement('canvas'), key: '' }; m.layers.set(name, c); }
  if (c.key !== key || c.cv.width !== pw || c.cv.height !== ph) {
    c.cv.width = pw; c.cv.height = ph;                                  // sizing a canvas also clears it
    const g = c.cv.getContext('2d');
    if (g === null) return;
    g.setTransform(dpr, 0, 0, dpr, -px0, -py0); g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
    draw(g);
    c.key = key;
  }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(c.cv, px0, py0); ctx.restore();
}

/** A part drawn once and then moved: its picture is kept until its key changes, its own 0,0 put wherever it now stands. */
function movedLayer(ctx: CanvasRenderingContext2D, m: { layers: Map<string, Layer> }, dpr: number, name: string, key: string,
  x: number, y: number, box: { l: number; t: number; w: number; h: number }, draw: (g: CanvasRenderingContext2D) => void): void {
  const pw = Math.ceil(box.w * dpr);
  const ph = Math.ceil(box.h * dpr);
  let c = m.layers.get(name);
  if (c === undefined) { c = { cv: document.createElement('canvas'), key: '' }; m.layers.set(name, c); }
  if (c.key !== key || c.cv.width !== pw || c.cv.height !== ph) {
    c.cv.width = pw; c.cv.height = ph;
    const g = c.cv.getContext('2d');
    if (g === null) return;
    g.setTransform(dpr, 0, 0, dpr, box.l * dpr, box.t * dpr); g.lineJoin = 'round';
    draw(g);
    c.key = key;
  }
  ctx.drawImage(c.cv, x - box.l, y - box.t, pw / dpr, ph / dpr);
}

/** The pictures a canvas kept, let go with it, and its own: WebKit caps what all of a page's canvases may hold together, and
 *  frees a dropped one only when it gets to it. Both of the Engine's canvases call it as they close. */
export function letGo(m: { layers: Map<string, Layer>; sprites?: Map<string, HTMLCanvasElement> }, cv: HTMLCanvasElement | null): void {
  const kept = [...[...m.layers.values()].map((l) => l.cv), ...(m.sprites?.values() ?? [])];
  for (const c of cv === null ? kept : [...kept, cv]) { c.width = 0; c.height = 0; }
  m.layers.clear(); m.sprites?.clear();
}

/** Embers rise off a hot floor, more and faster the harder the charge is squeezed. */
function drawEmbers(ctx: CanvasRenderingContext2D, m: EngineMotion, reduce: boolean, arr: Ember[], dt: number,
  x: number, w: number, yP: number, yF: number, col: string, heat: number): void {
  if (reduce) { arr.length = 0; return; }
  const hc = yF - yP;
  let want = hc > 12 ? (1.5 + 30 * heat * heat) * dt : 0;
  while (want > 0) {
    if (Math.random() < want && arr.length < 90) {
      arr.push({ x: x + 3 + Math.random() * Math.max(1, w - 6), y: yF - 1, vy: -(14 + 60 * heat) * (0.5 + Math.random()), ph: Math.random() * TAU, life: 1, k: 0.5 + Math.random() * 0.9, r: 0.8 + Math.random() * 1.3 });
    }
    want -= 1;
  }
  const espr = glowSprite(m, col);
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let i = arr.length - 1; i >= 0; i--) {
    const e = arr[i];
    e.life -= dt * e.k; e.y += e.vy * dt; e.ph += dt * 5; e.x += Math.sin(e.ph) * 10 * dt;
    if (e.life <= 0 || e.y < yP + 2) { arr.splice(i, 1); continue; }
    const es = e.r * 6.4;
    ctx.globalAlpha = Math.min(1, e.life * 1.6); ctx.drawImage(espr, e.x - es / 2, e.y - es / 2, es, es);
    ctx.fillStyle = MAT.emberCore; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * 0.5, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

/** The charge's particles: as many as the debt is worth, joining from the floor's far corner once the engine runs.
 *  Under reduced motion nothing would carry them from that corner, so there they are all placed at once, spread out. */
function syncParticles(arr: Particle[], target: number, init: boolean, reduce: boolean): void {
  const n = Math.max(0, Math.min(520, Math.round(target)));
  const diff = n - arr.length;
  const stepN = reduce ? Math.abs(diff) : Math.max(1, Math.ceil(Math.abs(diff) * 0.2));
  const pour = init && !reduce;
  if (diff > 0) {
    for (let i = 0; i < Math.min(stepN, diff); i++) {
      arr.push({ x: pour ? 0.86 + Math.random() * 0.14 : Math.random(), y: Math.random() * (pour ? 0.2 : 1), vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, s: 0.55 + Math.random() * 0.9 });
    }
  } else if (diff < 0) arr.splice(0, Math.min(stepN, -diff));
}

function stepParticles(arr: Particle[], dt: number, wPx: number, hPx: number, speed: number, reduce: boolean): void {
  if (reduce) return;
  const w = Math.max(24, wPx);
  const h = Math.max(10, hPx);
  for (const p of arr) {
    p.x += p.vx * p.s * speed * dt / w; p.y += p.vy * p.s * speed * dt / h;
    if (p.x < 0) { p.x = -p.x; p.vx = Math.abs(p.vx); } else if (p.x > 1) { p.x = 2 - p.x; p.vx = -Math.abs(p.vx); }
    if (p.y < 0) { p.y = -p.y; p.vy = Math.abs(p.vy); } else if (p.y > 1) { p.y = 2 - p.y; p.vy = -Math.abs(p.vy); }
    p.x = clamp(p.x, 0, 1); p.y = clamp(p.y, 0, 1);
  }
}

interface Geo extends Bay { yP: number; yF: number; floorIn: boolean; frame: Frame; wheel: { x: number; y: number; r: number; ro: number } | null }

/** The machine's frame round the tubes: the head over them, and the bed under them, whose ends the month's pipes leave by. */
const frameOf = (s: EngineScene, b: Bay): Frame => (
  { x0: b.cX - 9, x1: b.right + 9, headTop: s.top - 15, headBot: s.top - 1, bedTop: s.bot + 1, bedBot: s.bot + 14 });
/** How high over the head the two pumps' eyes stand. */
const EYE_UP = 9;

/** What a frame needs beyond the scene. */
export interface FrameOpts { ts: number; now: number; dpr: number; reduce: boolean; openPart: EnginePart | null }

/** The live ticks and the loans' moves since the last frame: what the engine answers to. */
function hear(s: EngineScene, m: EngineMotion): void {
  if (hearTick(m, s.tapePrices.live) && m.newTick !== null) m.burstDir = m.newTick.dir;   // a price that moved: the chamber fires its way
  if (m.seenPrice > 0 && m.seenPrice !== s.realPrice) m.pulse = 1;   // a fresh price just arrived
  m.seenPrice = s.realPrice;
  const pos = [s.cb.coins, Math.round(s.cb.debt), s.sk.coins, Math.round(s.sk.debt)].join('|');
  const liqNow = s.cb.owes ? s.cb.liq : 0;
  if (m.init && pos !== m.seenPos) {                                     // the loans moved: the engine answers
    m.kick = 1;
    if (m.seenLiq > 0 && liqNow > 0 && Math.abs(liqNow - m.seenLiq) >= 1) m.liqDelta = { by: liqNow - m.seenLiq, life: 1 };
  }
  m.seenPos = pos; m.seenLiq = liqNow;
}

/** The push a price gives the piston, in px: a rise lifts it, a fall drops it, further the bigger the move; the first price
 *  heard, no move yet, gives none. On the tube's own scale a $25 move is a tenth of a pixel: this is the same news through a
 *  lens, over in a third of a second. The prototypes' push was 2.4 px down whichever way the price went. */
export const PUSH = { min: 0.8, max: 7, perShare: 9000 };
export function pushOf(tick: { size: number; by: number }): number {
  return tick.by === 0 ? 0 : -Math.sign(tick.by) * clamp(tick.size * PUSH.perShare, PUSH.min, PUSH.max);
}

/** Whether something is on its way — the piston, the red line, the scale, the needle — so every frame counts. */
export function travelling(s: EngineScene, m: EngineMotion): boolean {
  if (m.held || !m.init) return true;
  const px = (s.bot - s.top) / Math.max(1e-6, m.hi - m.lo);              // px for one unit of log price
  const off = (a: number, b: number): number => Math.abs(Math.log(Math.max(a, 1e-9)) - Math.log(Math.max(b, 1e-9))) * px;
  return off(m.P, s.price) > 1 || (s.cb.liq > 0 && m.rl > 0 && off(m.rl, s.cb.liq) > 1)
    || Math.abs(m.lo - Math.log(s.scale.lo)) * px > 1 || Math.abs(m.hi - Math.log(s.scale.hi)) * px > 1 || Math.abs(m.gaugeV) > 0.05;
}

/** THE frame: everything moved by `dt`, then drawn. Returns the piston's height (its handle rides it). */
export function drawFrame(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, o: FrameOpts): number {
  const { reduce, dpr, now } = o;
  const dt = m.last > 0 ? clamp((o.ts - m.last) / 1000, 0, 0.05) : 0;
  m.last = o.ts; m.clock += dt; m.dtLast = dt;
  hear(s, m);
  const snap = reduce || !m.init;
  const k = snap ? 1 : 1 - Math.exp(-dt * 9);
  m.P = m.held || snap || !(m.P > 0) ? s.price : Math.exp(Math.log(m.P) + (Math.log(s.price) - Math.log(m.P)) * k);
  m.cb += (s.cb.coins - m.cb) * k; m.s += (s.sk.coins - m.s) * k;
  if (snap) { m.gauge = s.gaugeFig.needle; m.gaugeV = 0; } else {
    m.gaugeV += ((s.gaugeFig.needle - m.gauge) * 130 - m.gaugeV * 15) * dt;   // the needle is on a spring: it overshoots a touch, then settles
    m.gauge += m.gaugeV * dt;
  }
  m.rl = snap || !(s.cb.liq > 0) || !(m.rl > 0) ? s.cb.liq : Math.exp(Math.log(m.rl) + (Math.log(s.cb.liq) - Math.log(m.rl)) * k);

  // the price range in view: the scene's — the tube's held frame, so a price moves the piston and the loan the red line
  const tl = Math.log(s.scale.lo);
  const th = Math.log(s.scale.hi);
  if (snap || !m.lo) { m.lo = tl; m.hi = th; } else if (!m.held) {
    const kr = 1 - Math.exp(-dt * 5);
    m.lo += (tl - m.lo) * kr; m.hi += (th - m.hi) * kr;
  }
  const Y = (p: number): number => s.bot - (Math.log(Math.max(p, 1e-9)) - m.lo) / (m.hi - m.lo) * (s.bot - s.top);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, s.W, s.H);
  ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';

  // what just happened: a live price landed. The price motor runs on live prices and nothing else.
  const motOn = s.motorOn;
  if (m.newTick !== null) {
    const nt = m.newTick;
    m.newTick = null;
    if (!reduce) {
      if (motOn) m.spinV = Math.min(16, m.spinV + clamp(nt.size * 3200, 0.4, 4));
      m.way = pushOf(nt);
      for (let wi = 0; wi < 3; wi++) m.wire.push({ u: -wi * 0.13, dir: nt.dir });
      if (Math.abs(nt.by) >= 1 && m.deltas.length < 4) m.deltas.push({ t: tickDelta(nt.by), up: nt.by > 0, life: 1 });
    }
  }
  if (!reduce) {                                                         // live: it turns as fast as the half hour was rough, nudged by each price; else it runs down and stops
    m.spinV += ((motOn ? motorSpeed(s.roughPct) : 0) - m.spinV) * (1 - Math.exp(-dt * (motOn ? 0.9 : 1.8)));
    if (m.spinV < 0.02 && !motOn) m.spinV = 0;
    m.spin += m.spinV * dt;
  }
  if (m.mot > 0) m.mot *= Math.exp(-dt * 3.2);
  if (m.pk > 0) m.pk *= Math.exp(-dt * 10);
  if (m.rp > 0) { m.rp += dt / 0.26; if (m.rp >= 1) m.rp = 0; }      // the push that runs up the motor's rod when the chamber fires

  drawRoomLight(ctx, s, m, t, Y);
  const tape = drawLiveTape(ctx, s, m, t, now, dt, snap, reduce);
  const geo = drawMachine(ctx, s, m, t, Y, dt, reduce, dpr);
  m.burst = 0; m.kick = 0;

  // the wire: the tape's pen feeds the piston
  const pyy = geo.yP;
  const { penX, penY } = tape;
  const endX = geo.cX - 2;
  const penCol = tape.col;
  const c1x = penX + (endX - penX) * 0.55;
  ctx.strokeStyle = al(penCol, 0.85); ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(penX, penY); ctx.bezierCurveTo(c1x, penY, c1x, pyy, endX, pyy); ctx.stroke();
  ctx.fillStyle = bk(0.5); rr(ctx, endX - 2.2, pyy - 4, 5.4, 9.4, 1.2); ctx.fill();
  ctx.fillStyle = across(ctx, 0, pyy - 4.6, 0, pyy + 4.6, LIT.brass); rr(ctx, endX - 2.8, pyy - 4.6, 5.2, 9.2, 1.2); ctx.fill();
  // the pen: its glow, its pulse and the moves floating off it — the tape's own (tapeDraw: the LIVE strip's too)
  drawPen(ctx, m, { x: penX, y: penY, col: penCol, stale: tape.stale }, t, dt, reduce, FONT);
  // each price sends sparks down the wire and into the chamber
  for (let i = m.wire.length - 1; i >= 0; i--) {
    const ws = m.wire[i];
    ws.u += dt * 2.6;
    if (ws.u >= 1) { m.wire.splice(i, 1); m.burst = 1; if (motOn) { m.mot = 1; m.pk = 1; m.rp = 0.001; } continue; }
    if (ws.u < 0) continue;
    const uu = ws.u; const iu = 1 - uu;
    const wxp = iu * iu * iu * penX + 3 * iu * uu * c1x + uu * uu * uu * endX;
    const wyp = iu * iu * (iu + 3 * uu) * penY + uu * uu * (3 * iu + uu) * pyy;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(glowSprite(m, ws.dir < 0 ? MAT.sparkDown : MAT.sparkUp), wxp - 8, wyp - 8, 16, 16);
    ctx.restore();
  }
  drawPlumbing(ctx, s, m, t, geo, dpr, reduce);
  drawWheel(ctx, s, m, t, geo, dpr);
  drawMotor(ctx, s, m, t, geo, reduce, dpr);
  drawBanner(ctx, s, t, geo);
  drawGauge(ctx, s, m, t, reduce, dpr);
  drawFlowWords(ctx, s, t);
  drawCylLabels(ctx, s, t, geo);
  drawTags(ctx, s, m, t, geo, Y, reduce);
  drawRings(ctx, s, m, t, o.openPart);
  ctx.save(); ctx.beginPath(); ctx.rect(geo.cX, geo.frame.headBot, geo.cW, geo.frame.bedTop - geo.frame.headBot); ctx.clip();   // the chamber's sparks stay in its glass
  drawSparks(ctx, m, dt);
  ctx.restore();
  if (m.flash2 > 0) m.flash2 *= Math.exp(-dt * 7);
  m.pulse *= Math.exp(-dt * 2.6);
  m.init = true;
  return geo.yP;
}

/** The Engine's tape, in the Engine's words: its levels in whole dollars, its clock along the bottom, its readout as the
 *  Dashboard chart's tooltip. */
const TAPE_WORDS = { level: tapePriceText, clock: tapeClock, readTime: readoutTime, readPrice: readoutPrice, waiting: 'Waiting for prices' };
/** The tape's foot keeps this much of the box clear at each end: it is drawn from the right, and fitted to the left. */
const FOOT_PAD_RIGHT = 8;
const FOOT_PAD_LEFT = 4;
/** The foot's last line sits this far over the box's bottom, above the times; its red glow rises 46 px for one line. */
const FOOT_BASE = 26;
const FOOT_GLOW = 46;
/** The plot's room under its lowest price: the times and the foot's line — and, where the foot is three lines (a phone,
 *  with a Coinbase loan: BL72), room for its top line's capitals (8 px) and 2 px more, so the line never runs behind it. */
const TAPE_PAD_BOTTOM = 50;
export const tapePadBottom = (stackedFoot: boolean): number =>
  stackedFoot ? Math.max(TAPE_PAD_BOTTOM, FOOT_BASE + 2 * footLead(FOOT_PX) + 10) : TAPE_PAD_BOTTOM;

/** The live tape: the last half hour, price by price, sliding left as time passes, in its own scale — `tapeDraw`'s
 *  drawing (the Dashboard chart's LIVE strip draws the same — BL65), in the Engine's place, with the Engine's own two
 *  parts: the liquidation foot under the readout, and its title beside the gauge. */
function drawLiveTape(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, now: number, dt: number,
  snap: boolean, reduce: boolean): { penX: number; penY: number; col: string; stale: boolean } {
  const T = s.tape;
  const x0 = T.x;
  const x1 = T.x + T.w - (T.w > 300 ? 46 : 26);
  const stackedFoot = s.cb.owes && s.cb.liq > 0 && x1 - x0 <= FOOT_STACK_MAX_W;
  const tape = drawTape(ctx, m, {
    x0, x1, y: T.y, h: T.h, padTop: 32, padBottom: tapePadBottom(stackedFoot), windowMs: TAPE_MS, closes: s.tapePrices.closes, price: s.realPrice,
    stale: s.feed !== 'live', now, dt, snap, reduce, held: m.held, line: t.btc, card: t.card, border: t.border, text: t.text,
    font: FONT, words: TAPE_WORDS,
    // far below this window: the liquidation price
    under: ({ TW, lo }) => {
      if (s.cb.owes && s.cb.liq > 0 && s.cb.liq < lo) {
        // its lines — one, or on a phone three (BL72): "Liq price:", the price, "Buffer: …" — each 8 px from the box's right
        // end and never nearer than 4 px to its left, a step smaller where they must be (BL71 v1.1 — drawn inside the
        // box's clip, a wider one lost its first letters); the last over the times, the others above it
        const foot = liqFooterFit(TW, s.labels.liqText, s.labels.bufferText, TW - FOOT_PAD_RIGHT - FOOT_PAD_LEFT,
          (w, px) => { ctx.font = `600 ${px}px ${FONT}`; return ctx.measureText(w).width; });
        const lead = footLead(foot.px);
        const glow = FOOT_GLOW + (foot.lines.length - 1) * lead;
        const gr = ctx.createLinearGradient(0, T.y + T.h - glow, 0, T.y + T.h); gr.addColorStop(0, al(t.red, 0)); gr.addColorStop(1, al(t.red, 0.14));
        ctx.fillStyle = gr; ctx.fillRect(x0, T.y + T.h - glow, TW, glow);
        ctx.textAlign = 'right'; ctx.fillStyle = al(t.red, 0.95);
        ctx.font = `600 ${foot.px}px ${FONT}`;
        foot.lines.forEach((line, i) => {
          ctx.fillText(line, x1 - FOOT_PAD_RIGHT, T.y + T.h - FOOT_BASE - (foot.lines.length - 1 - i) * lead);
        });
      }
    },
  });
  const { TW, span } = tape;
  // its title; on a phone the gauge sits over the chart's top left corner
  const shown = Math.round(span / 60e3);
  const last = m.ticks.length > 0 ? m.ticks[m.ticks.length - 1].t : s.tapePrices.live?.t ?? now;
  const ttl = tapeTitle(s.feed, shown, Math.round((now - last) / 60e3), TW < 330);
  ctx.textAlign = 'left'; ctx.font = `600 12px ${FONT}`; ctx.fillStyle = MAT.muted;
  const ttlX = Math.max(x0 + 2, s.gauge.cx + s.gauge.r * 1.25 + 6);
  if (ctx.measureText(ttl).width < T.x + T.w - 8 - ttlX) ctx.fillText(ttl, ttlX, T.y - 10);
  return { penX: tape.penX, penY: tape.penY, col: tape.col, stale: tape.stale };
}

/** How far the charge's light reaches. */
const ROOM_REACH = 125;
/** The charge lights the room beside the machine and under it, in its level's colour, more the harder it is squeezed. Behind the
 *  tubes it couldn't be seen, so none is painted there: a soft light is the dearest thing a frame can paint. */
function drawRoomLight(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, Y: (p: number) => number): void {
  const lit = s.cb.owes ? levelTone(t, s.cb.level) : t.green;
  const heat = s.cb.owes ? clamp((s.cb.ltv - 0.15) / 0.7, 0, 1) : 0;
  const b = bayOf(s, m.cb, m.s);
  const x = b.cX + b.cW / 2;
  const y = Math.min(s.bot - 40, (clamp(Y(m.P), s.top, s.bot) + s.bot) / 2);
  const g = ctx.createRadialGradient(x, y, 8, x, y, ROOM_REACH);
  g.addColorStop(0, al(lit, 0.12 + 0.1 * heat)); g.addColorStop(0.6, al(lit, 0.035 + 0.03 * heat)); g.addColorStop(1, al(lit, 0));
  ctx.fillStyle = g;
  const y0 = y - ROOM_REACH; const y1 = y + ROOM_REACH; const l = x - ROOM_REACH; const r = x + ROOM_REACH;
  if (l < b.cX) ctx.fillRect(l, y0, b.cX - l, y1 - y0);
  if (r > b.right) ctx.fillRect(b.right, y0, r - b.right, y1 - y0);
  if (y1 > s.bot) ctx.fillRect(b.cX, s.bot, b.right - b.cX, y1 - s.bot);
  if (b.showS) ctx.fillRect(b.cX + b.cW, Math.max(y0, s.top), b.sX - b.cX - b.cW, s.bot - Math.max(y0, s.top));   // and between the two tubes
}

/** The machine: its frame, the two tubes with their charge, the plate at the liquidation price, the pistons on their rods. */
function drawMachine(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, Y: (p: number) => number,
  dt: number, reduce: boolean, dpr: number): Geo {
  const top = s.top;
  const bot = s.bot;
  const bay = bayOf(s, m.cb, m.s);
  const { cX, cW, sX, sW, showS } = bay;
  const F = frameOf(s, bay);
  let yP = clamp(Y(m.P), top + 2, bot - 2);
  // a running engine shakes a little: the piston rides the price, with a hair of idle stroke while it is live
  if (!reduce && !m.held) yP = clamp(yP + Math.sin(m.spin) * 1.3 * Math.min(1, m.spinV / 2.4) + m.way * (m.pk || 0), top + 2, bot - 2);
  const geo: Geo = { ...bay, yP, yF: bot, floorIn: false, frame: F, wheel: null };

  const tubes: Tube[] = [{ x: cX, w: cW, tint: t.coinbase }];
  if (showS) tubes.push({ x: sX, w: sW, tint: t.strike });
  const key = [s.W, dpr, cX.toFixed(1), cW.toFixed(1), showS ? sX.toFixed(1) : '', showS ? sW.toFixed(1) : '', t.coinbase, t.strike].join('|');
  // each part in a box no bigger than itself: a kept picture costs a frame its area
  const reach = floorReach(F);
  cachedLayer(ctx, m, dpr, 'floor', key, (F.x0 + F.x1) / 2 + 4 - reach, F.bedBot - 11, reach * 2, 24, (g) => machineFloor(g, F));
  cachedLayer(ctx, m, dpr, 'back', key, F.x0 - 1, F.headBot, F.x1 - F.x0 + 5, F.bedTop - F.headBot, (g) => machineBack(g, F, tubes));

  const cylinder = (x: number, w: number, debt: number, ltv: number, level: SafetyLevel, liqFrac: number, floorP: number,
    parts: Particle[], isCb: boolean, embers: Ember[]): { yF: number; floorIn: boolean } => {
    const floorIn = floorP > 0 && Y(floorP) < bot - 1;
    const yF = floorIn ? Math.max(top, Y(floorP)) : bot;
    const th = glassWall(w);
    const xi = x + th; const wi = Math.max(1, w - th * 2);              // the room inside the glass
    const cxm = x + w / 2;
    const { h: ph, ry } = pistonDims(wi);
    ctx.save(); ctx.beginPath(); ctx.rect(x, F.headBot, w, F.bedTop - F.headBot); ctx.clip();
    if (floorIn) {                                                      // under the floor: the part that would be sold
      const ug = ctx.createLinearGradient(0, yF, 0, bot); ug.addColorStop(0, al(t.red, 0.34)); ug.addColorStop(0.5, al(t.red, 0.14)); ug.addColorStop(1, al(t.red, 0.07));
      ctx.fillStyle = ug; ctx.fillRect(x, yF, w, bot - yF + 1);
    }
    const hc = Math.max(0, yF - yP);
    const col = debt > 0 ? levelTone(t, level) : t.green;
    const blown = debt > 0 && ltv >= liqFrac;
    const heat = debt > 0 ? clamp((ltv - 0.15) / 0.7, 0, 1) : 0;
    const flick = reduce ? 1 : 0.86 + 0.14 * Math.sin(m.clock * 9 + x * 0.3) * Math.sin(m.clock * 5.3);
    if (debt > 0 && hc > 1) {
      // the charge: a lit gas, brighter the harder it is squeezed — fuller down its middle, as a round tube shows it
      const cg = ctx.createLinearGradient(0, yP, 0, yF);
      cg.addColorStop(0, al(col, 0.07 + 0.13 * heat)); cg.addColorStop(0.55, al(col, 0.1 + 0.2 * heat)); cg.addColorStop(1, al(col, 0.2 + 0.38 * heat));
      ctx.fillStyle = cg; ctx.fillRect(x, yP, w, hc);
      ctx.globalCompositeOperation = 'lighter';
      const core = ctx.createLinearGradient(xi, 0, xi + wi, 0);
      core.addColorStop(0, al(col, 0)); core.addColorStop(0.42, al(col, 0.1 + 0.14 * heat)); core.addColorStop(1, al(col, 0));
      ctx.fillStyle = core; ctx.fillRect(xi, yP, wi, hc);
      // the glow of the hot floor
      const fr = Math.max(w * 0.95, 26);
      const fgl = ctx.createRadialGradient(cxm, yF, 1, cxm, yF, fr);
      fgl.addColorStop(0, al(col, (0.3 + 0.34 * heat) * flick)); fgl.addColorStop(0.45, al(col, (0.1 + 0.14 * heat) * flick)); fgl.addColorStop(1, al(col, 0));
      ctx.fillStyle = fgl; ctx.fillRect(xi, Math.max(yP, yF - fr), wi, Math.min(hc, fr)); ctx.globalCompositeOperation = 'source-over';
    }
    // the loan, as a charge of particles between the price and the floor
    syncParticles(parts, debt > 0 && s.chargeUsd > 0 ? debt / s.chargeUsd : 0, m.init, reduce);
    stepParticles(parts, dt, wi - 4, hc - 6, 26 + 230 * clamp(ltv, 0, 1.2), reduce);
    ctx.globalCompositeOperation = 'lighter';
    const rad = w < 44 ? 1.4 : 1.9;
    const jx = ltv > 0.6 && !reduce ? ((Number.isFinite(ltv) ? ltv : 1.2) - 0.6) * 5 : 0;   // infinite: as at 120% (v1.5)
    const hh = Math.max(0, hc - 6);
    const spr = glowSprite(m, col);
    for (const p of parts) {
      const px = xi + 2 + p.x * Math.max(1, wi - 4) + (jx ? (Math.random() - 0.5) * jx : 0);
      const pyy = yF - 3 - p.y * hh;
      const near = (p.s - 0.55) / 0.9;                                  // 0 at the back of the tube, 1 against the glass
      const sz = rad * (3 + 3.4 * near);
      ctx.globalAlpha = 0.34 + 0.66 * near; ctx.drawImage(spr, px - sz / 2, pyy - sz / 2, sz, sz);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (debt > 0) drawEmbers(ctx, m, reduce, embers, dt, xi, wi, yP, yF, col, heat); else embers.length = 0;
    if (blown) { ctx.fillStyle = al(t.red, 0.2 + 0.08 * Math.sin(m.clock * 8)); ctx.fillRect(xi, F.headBot, wi, F.bedTop - F.headBot); }
    // sparks under the piston when a price lands, and all through the charge when the loans move
    if (isCb && debt > 0 && hc > 6) {
      if (m.burst) m.flash2 = 1;
      if (m.flash2 > 0.02 && !reduce) {
        const f2 = ctx.createRadialGradient(cxm, yP + 4, 1, cxm, yP + 4, Math.max(18, w * 0.7));
        f2.addColorStop(0, tri(MAT.flash, Number((0.5 * m.flash2).toFixed(3)))); f2.addColorStop(1, tri(MAT.flash, 0));
        ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = f2; ctx.fillRect(xi, yP, wi, Math.min(hc, w)); ctx.globalCompositeOperation = 'source-over';
      }
      if (m.burst) sparkBurst(m, reduce, x + 6 + Math.random() * Math.max(1, w - 12), yP + 3, 7 + Math.round(8 * heat), m.burstDir < 0 ? MAT.sparkDown : MAT.sparkUp, 70 + 90 * heat, Math.PI / 2, 2.4);
      if (m.kick) for (let kb = 0; kb < 4; kb++) sparkBurst(m, reduce, x + 4 + Math.random() * Math.max(1, w - 8), yP + Math.random() * hc, 6, MAT.sparkKick, 90, 0, TAU);
    }
    // the plate at the liquidation price, across the tube
    if (floorIn && w > 14) plateArt(ctx, cxm, yF, wi / 2, ry, t.red);
    // the piston on its rod, inside the glass
    const crown = yP - ph;
    rodArt(ctx, cxm, F.headBot, Math.max(F.headBot, crown + 1), clamp(w / 59, 0.34, 1.25));
    ctx.fillStyle = bk(0.4); ctx.beginPath(); ctx.ellipse(cxm, yP + 2.5, wi / 2, ry, 0, 0, TAU); ctx.fill();   // its shade on the charge
    const glowA = debt > 0 ? 0.34 + 0.3 * heat : 0.12;
    movedLayer(ctx, m, dpr, isCb ? 'pistonC' : 'pistonS', [dpr, wi.toFixed(1), col, glowA.toFixed(2)].join('|'), cxm, yP,
      { l: wi / 2 + 1, t: ph + ry + 1, w: wi + 2, h: ph + ry * 2 + 2 }, (g) => pistonArt(g, wi, col, glowA));
    ctx.restore();
    return { yF, floorIn };
  };
  const cb = cylinder(cX, cW, s.cb.owes ? s.cb.debt : 0, s.cb.ltv, s.cb.level, s.cb.liqFrac, m.rl > 0 && s.cb.owes ? m.rl : 0, m.parts.cb, true, m.embers.cb);
  let sk: { yF: number; floorIn: boolean } | null = null;
  if (showS) sk = cylinder(sX, sW, s.sk.owes ? s.sk.debt : 0, s.sk.ltv, s.sk.level, s.sk.liqFrac, s.sk.owes ? s.sk.liq : 0, m.parts.s, false, m.embers.s);
  else { m.parts.s.length = 0; m.embers.s.length = 0; }
  geo.yF = cb.yF; geo.floorIn = cb.floorIn;

  cachedLayer(ctx, m, dpr, 'front', key, F.x0 - 3, F.headTop - 12, F.x1 - F.x0 + 6, F.bedBot - F.headTop + 15, (g) => machineFront(g, F, tubes, [bay.rodX, bay.attX]));
  if (!reduce && cW > 40) {                                              // now and then a sheen slides across the glass
    const shT = (m.clock % 7) / 1.6;
    if (shT < 1) {
      const shX = cX - 30 + shT * (cW + 60);
      const sh = ctx.createLinearGradient(shX - 16, 0, shX + 16, 0);
      sh.addColorStop(0, wh(0)); sh.addColorStop(0.5, wh(Number((0.08 * Math.sin(shT * Math.PI)).toFixed(3)))); sh.addColorStop(1, wh(0));
      ctx.save(); ctx.beginPath(); ctx.rect(cX, F.headBot + 4, cW, F.bedTop - F.headBot - 8); ctx.clip();
      ctx.transform(1, 0, -0.25, 1, (top + (bot - top) / 2) * 0.25, 0); ctx.fillStyle = sh; ctx.fillRect(shX - 16, top, 32, bot - top); ctx.restore();
    }
  }
  // the red line: where Coinbase sells, on the glass — it is read from here, so nothing stands over it
  const line = (x: number, w: number, yF: number, isCb: boolean): void => {
    const near = isCb && yF - yP < (bot - top) * 0.12;
    const a = near && !reduce ? 0.62 + 0.25 * Math.sin(m.clock * 6) : 0.42;
    const cxm = x + w / 2; const rx = w / 2 + 16;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.translate(cxm, yF); ctx.scale(1, 15 / rx);
    const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, rx); gl.addColorStop(0, al(t.red, a)); gl.addColorStop(0.45, al(t.red, a * 0.4)); gl.addColorStop(1, al(t.red, 0));
    ctx.fillStyle = gl; ctx.fillRect(-rx, -rx, rx * 2, rx * 2); ctx.restore();
    const th = isCb ? 2.4 : 1.6;
    ctx.fillStyle = t.red;
    if (isCb) { rr(ctx, x - 9, yF - th / 2, 9, th, 1); ctx.fill(); rr(ctx, x + w, yF - th / 2, 3.4, th, 1); ctx.fill(); }
    ctx.globalAlpha = w > 14 ? 0.85 : 1; ctx.fillRect(x, yF - th * 0.25, w, th * 0.5); ctx.globalAlpha = 1;
  };
  if (cb.floorIn) line(cX, cW, cb.yF, true);
  if (sk !== null && sk.floorIn) line(sX, sW, sk.yF, false);
  return geo;
}

/** An eye a rod turns on, one picture for each size. */
function drawEye(ctx: CanvasRenderingContext2D, m: EngineMotion, dpr: number, x: number, y: number, r: number): void {
  const b = r + 3;
  movedLayer(ctx, m, dpr, `eye${r}`, String(dpr), x, y, { l: b, t: b, w: b * 2, h: b * 2 }, (g) => eyeArt(g, 0, 0, r));
}

/** The flywheel: the 4-year cycle, its top a peak. It stays put when a tube narrows; only the crank follows the piston. */
function drawWheel(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, geo: Geo, dpr: number): void {
  const wy = s.wheel.y;
  const wr = s.wheel.r;
  const rodX = Math.max(geo.rodX, s.cylX + wr + 4);
  const cyc = s.cycle?.angle ?? 0;
  const { Ro, depth } = rotorDims(wr);
  // its crank's pin, on the third spoke from the bead: so the rod never lies along the cycle's own mark
  const pin = cyc + Math.PI * 2 / 3;
  const pinX = rodX + Math.sin(pin) * wr * 0.52;
  const pinY = wy - Math.cos(pin) * wr * 0.52;
  cachedLayer(ctx, m, dpr, 'rotor', [s.W, dpr, Math.round(cyc * 400), Math.round(rodX * 2), wy, s.cycle === null ? 0 : 1, t.red, t.green].join('|'),
    rodX - Ro - 8, wy - Ro - 8, Ro * 2 + depth + 24, Ro * 2 + depth * 1.7 + 26, (g) => rotorBody(g, t, rodX, wy, wr, cyc, s.cycle === null));
  // its connecting rod, from that pin down to the head, over Coinbase's rod
  conRodArt(ctx, geo.rodX, geo.frame.headTop - EYE_UP, pinX, pinY);
  drawEye(ctx, m, dpr, geo.rodX, geo.frame.headTop - EYE_UP, 5.2); drawEye(ctx, m, dpr, pinX, pinY, 6.4);
  if (s.cycle !== null) {                                               // where the 4-year cycle stands: a bright bead on the rim
    const bdx = rodX + Math.sin(cyc) * wr;
    const bdy = wy - Math.cos(cyc) * wr;
    beadArt(ctx, bdx, bdy);
  }
  ctx.font = `600 10.5px ${FONT}`; ctx.fillStyle = MAT.muted; ctx.textAlign = 'center';
  ctx.fillText(s.labels.wheelTop, rodX, wy - Ro - 6);
  geo.wheel = { x: rodX, y: wy, r: wr, ro: Ro };
}

/** The worm gear: the motor's shaft turns its screw, and the screw's thread winds down against the flywheel's teeth. */
function drawWorm(ctx: CanvasRenderingContext2D, m: EngineMotion, t: Tones, reduce: boolean, x: number, y: number, w: number, h: number,
  a: number, on: boolean): void {
  const x0 = x - w / 2;
  const y0 = y - h / 2 + 1;
  const hh = h - 2;
  // the thread winds down the screw as the motor turns
  const pitch = w < 11 ? 5 : 6;
  const ph = reduce ? 0 : (((a * 1.9) % pitch) + pitch) % pitch;
  ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, hh); ctx.clip(); ctx.lineCap = 'butt';
  for (let i = -1; i < hh / pitch + 2; i++) {
    const ty = y0 + i * pitch + ph;
    ctx.strokeStyle = MAT.thread; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0 - 1, ty + 2.2); ctx.lineTo(x0 + w + 1, ty - 2.2); ctx.stroke();
    ctx.strokeStyle = wh(0.42); ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(x0 - 1, ty + 3.8); ctx.lineTo(x0 + w + 1, ty - 0.6); ctx.stroke();
  }
  ctx.restore();
  if (on && m.mot > 0.05 && !reduce) {                                 // a price has just landed: the screw catches the light
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.5 * m.mot;
    const gz = h * 0.9; ctx.drawImage(glowSprite(m, t.btc), x - gz / 2, y - gz / 2, gz, gz); ctx.restore();
  }
}

/** The price motor: it turns while the price is live, kicks with each new price, and works the pump over Strike's tube. */
function drawMotor(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, geo: Geo, reduce: boolean, dpr: number): void {
  const w = geo.wheel;
  if (w === null) return;
  const mr = s.motor.r;
  const on = s.motorOn;
  const big = mr >= 24;
  const wormW = big ? 12 : 10;
  const wormH = big ? 34 : 26;
  const boxW = big ? 9 : 7;
  const shaft = big ? 5 : 3;
  const wormX = w.x + w.ro + 1 + wormW / 2;
  const my = w.y;
  const mx = clamp(Math.max(wormX + wormW / 2 + boxW + shaft + mr + 5, geo.attX + 4), mr + 12, s.W - mr - 12);
  const a = m.spin;
  const sp = clamp(m.spinV / 14, 0, 1);
  cachedLayer(ctx, m, dpr, 'motor', [s.W, dpr, wormX.toFixed(1), mx.toFixed(1), my].join('|'), wormX - wormW, my - mr - 14, mx - wormX + wormW + mr + 18, mr * 2 + 34,
    (g) => { wormBody(g, wormX, my, wormW, wormH, boxW, mx - mr - 4); motorBody(g, mx, my, mr); });
  drawWorm(ctx, m, t, reduce, wormX, my, wormW, wormH, a, on);
  // the live price glows in its core: steady while live, a flare each time a price lands
  ctx.save(); ctx.beginPath(); ctx.arc(mx, my, mr * 0.77 - 3, 0, TAU); ctx.clip();
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = on ? 0.55 + 0.45 * m.mot : 0.06;
  const gz = mr * (1.9 + 1.2 * m.mot); ctx.drawImage(glowSprite(m, t.btc), mx - gz / 2, my - gz / 2, gz, gz);
  ctx.restore();
  motorRotor(ctx, mx, my, mr, a, sp, t.btc, on);
  // the speed ring: how hard the motor is running
  const t0 = Math.PI * 0.75; const t1 = Math.PI * 2.25; const tr = mr + 9;
  ctx.lineCap = 'round'; ctx.lineWidth = 2.2; ctx.strokeStyle = wh(0.10); ctx.beginPath(); ctx.arc(mx, my, tr, t0, t1); ctx.stroke();
  if (sp > 0.012) { ctx.strokeStyle = on ? t.btc : MAT.faint; ctx.beginPath(); ctx.arc(mx, my, tr, t0, t0 + (t1 - t0) * sp); ctx.stroke(); }
  ctx.lineCap = 'butt';
  // its pump: a strut from the pin on the rotor down to the head, over Strike's rod
  const pinX = mx + Math.sin(a) * mr * 0.48; const pinY = my - Math.cos(a) * mr * 0.48;
  const ex = geo.attX; const ey = geo.frame.headTop - EYE_UP;
  strutArt(ctx, ex, ey, pinX, pinY, 0.8);
  drawEye(ctx, m, dpr, ex, ey, 4.5); drawEye(ctx, m, dpr, pinX, pinY, 4);
  if (m.rp > 0 && !reduce) {                                            // the chamber has just fired: the push runs up the pump and turns the crank
    const ru = m.rp; const rxp = ex + (pinX - ex) * ru; const ryp = ey + (pinY - ey) * ru;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(glowSprite(m, t.btc), rxp - 9, ryp - 9, 18, 18); ctx.restore();
  }
  // its name, and a lamp for its state: live, a price tried, a price held, or none
  ctx.font = `600 10.5px ${FONT}`; ctx.textAlign = 'center';
  const lab = s.labels.motorName;
  const lw = ctx.measureText(lab).width;
  const lx = clamp(mx + 5, lw / 2 + 12, s.W - lw / 2 - 4);
  ctx.fillStyle = MAT.muted; ctx.fillText(lab, lx, my - tr - 7);
  ctx.fillStyle = lampTone(t, s.lamp);
  ctx.beginPath(); ctx.arc(lx - lw / 2 - 6, my - tr - 10.5, 2.6 + (on && !reduce ? 0.6 * Math.sin(m.clock * 4) : 0), 0, TAU); ctx.fill();
}

/** Coinbase would sell: a red banner over the bay, with what it would sell at most. */
function drawBanner(ctx: CanvasRenderingContext2D, s: EngineScene, t: Tones, geo: Geo): void {
  if (s.labels.bannerTitle === null) return;
  const { cX, cW } = geo;
  // centred on the Coinbase tube while it is wide; once it is narrow, on the whole bay so the tape stays clear
  const bw = Math.max(150, Math.min(cW - 12, 190));
  const bh = 44;
  const bay = s.area * 0.944 + 8;
  const mid = cW >= bw ? cX + cW / 2 : s.cylX + bay / 2;
  const bx = clamp(mid - bw / 2, 4, s.W - bw - 4);
  const by = s.top + (s.bot - s.top) * 0.3;
  const bcx = bx + bw / 2;
  ctx.fillStyle = bk(0.5); rr(ctx, bx + 1.5, by + 4, bw, bh, 8); ctx.fill();
  ctx.fillStyle = al(t.red, 0.97); rr(ctx, bx, by, bw, bh, 8); ctx.fill();
  const sh = ctx.createLinearGradient(0, by, 0, by + bh); sh.addColorStop(0, wh(0.16)); sh.addColorStop(0.5, wh(0)); sh.addColorStop(1, bk(0.16));   // an enamelled plate
  ctx.fillStyle = sh; rr(ctx, bx, by, bw, bh, 8); ctx.fill();
  ctx.strokeStyle = wh(0.35); ctx.lineWidth = 1; rr(ctx, bx + 1.5, by + 1.5, bw - 3, bh - 3, 6.5); ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = wh(1);
  ctx.font = `700 12px ${FONT}`; ctx.fillText(s.labels.bannerTitle, bcx, s.labels.bannerCoins === null ? by + 26 : by + 18);
  if (s.labels.bannerCoins !== null) { ctx.font = `700 14px ${FONT}`; ctx.fillText(s.labels.bannerCoins, bcx, by + 35); }
}

/** The gauge: Coinbase's loan against its coins, in the Dashboard's bands, with a needle on a spring. */
function drawGauge(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, reduce: boolean, dpr: number): void {
  const { cx, cy, r } = s.gauge;
  const gf = s.gaugeFig;
  const bands: [number, number, string][] = gf.loan
    ? [[0, gf.warnAt, t.green], [gf.warnAt, gf.actAt, t.amber], [gf.actAt, gf.liqAt, t.red], [gf.liqAt, 1, al(t.red, 0.5)]]
    : [[0, 1, al(MAT.muted, 0.35)]];
  const box = r * 1.5;
  cachedLayer(ctx, m, dpr, 'gauge', [dpr, bands.map((b) => b.join(',')).join(';')].join('|'), cx - box, cy - box, box * 2, box * 2 + 4,
    (g) => gaugeBody(g, cx, cy, r, bands));
  const aL = dialAngle(gf.liqAt);
  if (gf.loan) {                                                        // where Coinbase sells
    ctx.strokeStyle = MAT.gaugeMark; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(aL) * r * 0.86, cy + Math.sin(aL) * r * 0.86); ctx.lineTo(cx + Math.cos(aL) * r * 1.07, cy + Math.sin(aL) * r * 1.07); ctx.stroke();
  }
  ctx.font = `700 ${Math.round(r * 0.36)}px ${FONT}`; ctx.textAlign = 'center';
  ctx.fillStyle = gaugeTone(t, gf);
  ctx.fillText(s.labels.gaugeText, cx, cy + r * 0.66);
  // the needle: a blade that tapers to its tip, a counterweight behind the hub, its shade on the dial
  const na = dialAngle(needleAt(gf, m.gauge, m.clock, reduce));
  const nc = Math.cos(na); const ns = Math.sin(na);
  const blade = (dx: number, dy: number): void => {
    ctx.beginPath(); ctx.moveTo(cx - nc * r * 0.24 - ns * 2.3 + dx, cy - ns * r * 0.24 + nc * 2.3 + dy); ctx.lineTo(cx + nc * r * 0.84 + dx, cy + ns * r * 0.84 + dy);
    ctx.lineTo(cx - nc * r * 0.24 + ns * 2.3 + dx, cy - ns * r * 0.24 - nc * 2.3 + dy); ctx.closePath();
  };
  ctx.fillStyle = bk(0.5); blade(1.6, 2.8); ctx.fill();
  ctx.fillStyle = t.text; blade(0, 0); ctx.fill();
  if (gf.loan) {                                                        // its number, over the needle: it reads when the loan is there
    const lx = cx + Math.cos(aL) * r * 0.63; const ly = cy + Math.sin(aL) * r * 0.63;
    ctx.fillStyle = MAT.markDisc; ctx.beginPath(); ctx.arc(lx, ly, 7.5, 0, TAU); ctx.fill();
    ctx.font = `700 10.5px ${FONT}`; ctx.fillStyle = t.red; ctx.textAlign = 'center'; ctx.fillText(s.labels.gaugeLiqMark, lx, ly + 3.6);
  }
  movedLayer(ctx, m, dpr, 'gaugeHub', String(dpr), cx, cy, { l: 8, t: 8, w: 16, h: 16 }, (g) => hubArt(g, r * 0.13));
  cachedLayer(ctx, m, dpr, 'gaugeGlass', String(dpr), cx - r * 1.1, cy - r * 1.1, r * 2.2, r * 2.2, (g) => gaugeGlass(g, cx, cy, r));
}

/** The pipes: the gauge's, from the head round behind the flywheel; and the month's two flows — what drips into the loans and
 *  what the plan pays out — leaving the bed by its ends. Their steel is drawn once; what flows shows through a slot in it. */
function drawPlumbing(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, geo: Geo, dpr: number, reduce: boolean): void {
  const y = s.flowY;
  const xl = 12;
  const xr = s.W - 12;
  const F = geo.frame;
  const bedL = F.x0 - 1.5;
  const bedR = F.x1 + 1.5;
  const by = (F.bedTop + F.bedBot) / 2 + 0.8;
  const lx = cylLabelX(geo);
  // the names stand under the bed, so the two pipes pass outside them
  const gl = Math.max(xl + 16, Math.min(bedL, lx.c - 42) - 10);
  const gr = Math.min(xr - 16, Math.max(bedR, geo.showS ? lx.s + 30 : lx.c + 42) + 10);
  const inn: [number, number][] = [[xl, y], [gl, y], [gl, by], [bedL - 0.5, by]];
  const out: [number, number][] = [[bedR + 0.5, by], [gr, by], [gr, y], [xr, y]];
  const wx = Math.max(geo.rodX, s.cylX + s.wheel.r + 4) - s.wheel.r * 0.86;   // behind the flywheel's left side
  const { cx, cy, r } = s.gauge;
  const key = [s.W, dpr, gl.toFixed(1), gr.toFixed(1), bedL.toFixed(1), bedR.toFixed(1), wx.toFixed(1)].join('|');
  cachedLayer(ctx, m, dpr, 'pipeTop', key, cx + r, cy - 8, wx - cx - r + 14, F.headTop - cy + 12, (g) => {
    pipe3d(g, [[cx + r * 1.2, cy], [wx, cy], [wx, F.headTop - 3]], 'butt'); union(g, cx + r * 1.22 + 5, cy, true); union(g, wx, F.headTop - 4.5, false);
  });
  cachedLayer(ctx, m, dpr, 'pipeIn', key, 0, by - 8, bedL + 3, y - by + 20, (g) => { pipe3d(g, inn, 'butt'); union(g, bedL - 1.6, by, true); });
  cachedLayer(ctx, m, dpr, 'pipeOut', key, bedR - 3, by - 8, s.W - bedR + 3, y - by + 20, (g) => { pipe3d(g, out, 'butt'); union(g, bedR + 1.6, by, true); });
  const flow = (points: [number, number][], color: string, share: number): void => {
    if (!(share > 0)) return;
    slotArt(ctx, points); flowArt(ctx, points, color, 6.4 + (1 - share) * 14, reduce ? 0 : -m.clock * 46 * (0.5 + share * 0.5));
  };
  flow([[xl + 2, y], [gl, y], [gl, by], [bedL - 5, by]], t.amber, s.flowShares.in);
  flow([[bedR + 5, by], [gr, by], [gr, y], [xr - 2, y]], t.green, s.flowShares.out);
}

/** The two flows' names and figures, under their pipes. */
function drawFlowWords(ctx: CanvasRenderingContext2D, s: EngineScene, t: Tones): void {
  const y = s.flowY;
  const xl = 12;
  const xr = s.W - 12;
  ctx.textAlign = 'left'; ctx.font = `600 10px ${FONT}`; ctx.fillStyle = t.amber; ctx.fillText(s.labels.inTitle, xl, y + 17);
  ctx.font = `600 12.5px ${FONT}`; ctx.fillStyle = t.text; ctx.fillText(s.labels.inText, xl, y + 32);
  ctx.textAlign = 'right'; ctx.font = `600 10px ${FONT}`; ctx.fillStyle = t.green; ctx.fillText(s.labels.outTitle, xr, y + 17);
  ctx.font = `600 12.5px ${FONT}`; ctx.fillStyle = t.text; ctx.fillText(s.labels.outText, xr, y + 32);
}

/** The names and sizes under the tubes: the two pipes pass outside them. */
function drawCylLabels(ctx: CanvasRenderingContext2D, s: EngineScene, t: Tones, geo: Geo): void {
  const showS = geo.showS;
  const lx = cylLabelX(geo);
  const cLab = lx.c;
  const sLab = lx.s;
  const third = s.cb.owes || !showS;
  ctx.textAlign = 'center';
  ctx.font = `600 11.5px ${FONT}`; ctx.fillStyle = al(t.coinbase, 0.95); ctx.fillText(s.labels.cbName, cLab, s.under);
  ctx.font = `500 12px ${FONT}`; ctx.fillStyle = t.text2; ctx.fillText(s.labels.cbCoins, cLab, s.under + 14);
  if (third) { ctx.fillStyle = MAT.muted; ctx.fillText(s.labels.cbOwe, cLab, s.under + 28); }
  if (showS) {
    ctx.font = `600 11.5px ${FONT}`; ctx.fillStyle = t.strike; ctx.fillText(s.labels.skName, sLab, s.under);
    ctx.font = `500 12px ${FONT}`; ctx.fillStyle = t.text2; ctx.fillText(s.labels.skCoins, sLab, s.under + 14);
    if (sLab - cLab >= 86 || !s.sk.owes) { ctx.fillStyle = MAT.muted; ctx.fillText(s.labels.skOwe, sLab, s.under + 28); }
  }
}

/** The tags: the price rides the piston; the liquidation price sits under its line; the buffer between them, measured. */
function drawTags(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, geo: Geo, Y: (p: number) => number, reduce: boolean): void {
  const x = s.tagX + 10;
  const yP = geo.yP;
  const hasFloor = s.cb.owes && geo.floorIn;
  const yF = geo.yF;
  const { py, ry, my } = tagHeights(yP, hasFloor ? yF : null, s.top, s.bot);
  ctx.textAlign = 'left';
  ctx.strokeStyle = wh(0.3); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(geo.right + 3, yP - 5); ctx.lineTo(x - 4, py - 3); ctx.stroke();
  ctx.font = `600 11px ${FONT}`; ctx.fillStyle = s.tried ? t.accent : MAT.muted; ctx.fillText(s.labels.priceTitle, x, py - 8);
  ctx.font = `700 14px ${FONT}`; ctx.fillStyle = t.text; ctx.fillText(s.labels.priceText, x, py + 6);
  m.tagRects.price = { x: x - 4, y: py - 20, w: s.tagW - 6, h: 30 };
  if (s.tried) {                                                        // the prototype's words; on a phone they would run off its edge, so they keep inside it
    ctx.font = `600 11px ${FONT}`; ctx.fillStyle = t.accent;
    ctx.fillText(s.labels.backHint, Math.min(x, s.W - 2 - ctx.measureText(s.labels.backHint).width), py - 26);
  } else if (!m.hinted && !reduce) {
    ctx.font = `600 11px ${FONT}`; ctx.fillStyle = al(t.accent, 0.55 + 0.4 * Math.sin(m.clock * 3.2)); ctx.fillText(s.labels.dragHint, x, py - 26);
  }
  m.tagRects.redtag = null;
  if (!hasFloor || ry === null) return;
  // a change of the loans just moved the line: the shift takes the tag's first line for a moment
  let ld = m.liqDelta;
  if (ld !== null) { ld.life -= (m.dtLast || 0.016) * 0.45; if (ld.life <= 0) { m.liqDelta = null; ld = null; } }
  if (ld !== null) {
    ctx.font = `700 11.5px ${FONT}`; ctx.fillStyle = al(ld.by < 0 ? t.green : MAT.liqRose, reduce ? 1 : Math.min(1, ld.life * 2)); ctx.fillText(liqShift(ld.by), x, ry);
  } else { ctx.font = `600 11px ${FONT}`; ctx.fillStyle = t.red; ctx.fillText(s.labels.liqTitle, x, ry); }
  ctx.font = `700 13px ${FONT}`; ctx.fillStyle = MAT.liqPink; ctx.fillText(s.labels.liqText, x, ry + 14);
  m.tagRects.redtag = { x: x - 4, y: ry - 11, w: s.tagW - 6, h: 28 };
  const tone = levelTone(t, s.cb.level);
  if (yF - yP > 8) {                                                    // the room between the two, as a measured gap — a rail: each stretch in the level the loan would be at there
    const bx = geo.right + 9.5;
    const a = yP + 2;
    const b = yF - 2;
    const yAct = s.rail !== null ? clamp(Y(s.rail.act), a, b) : b;
    const yWatch = s.rail !== null ? clamp(Y(s.rail.watch), a, yAct) : b;
    ctx.lineWidth = 2;
    for (const [y0, y1, col] of [[a, yWatch, t.green], [yWatch, yAct, t.amber], [yAct, b, t.red]] as const) {
      if (y1 - y0 < 0.5) continue;
      ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(bx, y0); ctx.lineTo(bx, y1); ctx.stroke();
    }
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = tone; ctx.beginPath(); ctx.moveTo(bx - 3, a); ctx.lineTo(bx + 3, a); ctx.stroke();
    ctx.strokeStyle = t.red; ctx.beginPath(); ctx.moveTo(bx - 3, b); ctx.lineTo(bx + 3, b); ctx.stroke();
  }
  if (my !== null) {
    ctx.font = `700 14px ${FONT}`; ctx.fillStyle = tone; ctx.fillText(s.labels.bufferText, x, my);
    const bwid = ctx.measureText(s.labels.bufferText).width;
    ctx.font = `500 11px ${FONT}`; ctx.fillStyle = MAT.muted;
    if (x + bwid + 5 + ctx.measureText(s.labels.bufferWord).width < s.W - 2) ctx.fillText(s.labels.bufferWord, x + bwid + 5, my);
    else if (ry - py > 62) ctx.fillText(s.labels.bufferWord, x, my + 13);
  }
}

/** A ring round the part whose card is open, and a dashed one round the part under a mouse. */
function drawRings(ctx: CanvasRenderingContext2D, s: EngineScene, m: EngineMotion, t: Tones, openPart: EnginePart | null): void {
  const rung = new Set<string>();
  for (let i = s.regions.length - 1; i >= 0; i--) {
    const hr = s.regions[i];
    if (!RING_IDS.has(hr.id) || rung.has(hr.id)) continue;
    const open = openPart !== null && hr.part === openPart;
    const hov = m.hover === hr.id && !m.held;
    if (!open && !hov) continue;
    rung.add(hr.id);
    const at = hr.id === 'price' ? m.tagRects.price ?? hr : hr.id === 'redtag' ? m.tagRects.redtag ?? hr : hr;
    ctx.strokeStyle = open ? al(t.accent, 0.9) : wh(0.28); ctx.lineWidth = open ? 1.4 : 1; ctx.setLineDash(open ? [] : [3, 3]);
    rr(ctx, at.x - 3, at.y - 3, at.w + 6, at.h + 6, 8); ctx.stroke(); ctx.setLineDash([]);
  }
}
