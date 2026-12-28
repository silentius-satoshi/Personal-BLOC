import { FACE, LIT, MAT, al, bk, tri, wh, type Stops } from './enginePalette';
import { rotorDims } from './engineScene';
import { clamp, rr } from './tapeDraw';

/**
 * The Engine's machine, part by part: how each is made to look (2026-12-23, the owner's ask: "make the engine itself look
 * better"). Pure drawing: a part is handed its place, its size and the colours that mean something — a venue's, a level's —
 * and paints itself; it knows no loan, no price and no word. What moves, and when, is `engineDraw.ts`'s.
 *
 * One room, one light: it comes from the upper left, so a turned part carries its bright band a third of the way across, a
 * round face its bright wedge at the upper left with an echo opposite, and every part throws its shade down and to the right.
 * The metals are whole materials in the paint file (`LIT`); a colour here is always one of those, or one handed in.
 *
 * What stands still is drawn once into a layer of its own (`cachedLayer`), however much there is in it: a better picture
 * costs a frame nothing.
 */

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
/** Where the light comes from, as an angle: up and to the left. */
const LIGHT = Math.PI * 1.25;

const laid = (g: CanvasGradient, stops: Stops): CanvasGradient => { for (const [at, c] of stops) g.addColorStop(at, c); return g; };
/** A material across a straight part, from its lit side to its far one. */
export const across = (g: G, x0: number, y0: number, x1: number, y1: number, stops: Stops): CanvasGradient =>
  laid(g.createLinearGradient(x0, y0, x1, y1), stops);
/** A material round a turned face, its bright wedge towards the light; a browser without such a gradient gets it straight across. */
function around(g: G, x: number, y: number, r: number, stops: Stops): CanvasGradient {
  if (typeof g.createConicGradient === 'function') return laid(g.createConicGradient(LIGHT, x, y), stops);
  return across(g, x - r * 0.7, y - r * 0.7, x + r * 0.7, y + r * 0.7, stops);
}
/** From one shade to another, straight. */
function fade(g: G, x0: number, y0: number, x1: number, y1: number, a: string, b: string): CanvasGradient {
  const f = g.createLinearGradient(x0, y0, x1, y1); f.addColorStop(0, a); f.addColorStop(1, b); return f;
}
/** Flat steel that faces `at` (an angle): lit when it faces the light, dark when it faces away. */
function faced(at: number): string {
  const b = clamp(0.5 + 0.5 * Math.cos(at - LIGHT), 0, 1) ** 1.25;
  const [d, l] = FACE;
  return tri([Math.round(d[0] + (l[0] - d[0]) * b), Math.round(d[1] + (l[1] - d[1]) * b), Math.round(d[2] + (l[2] - d[2]) * b)], 1);
}
const disc = (g: G, x: number, y: number, r: number): void => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const ring = (g: G, x: number, y: number, r: number, w: number): void => { g.lineWidth = w; g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke(); };

/** A bolt's round head, seen face on: its socket dark. */
function bolt(g: G, x: number, y: number, r: number): void {
  g.fillStyle = bk(0.5); disc(g, x + 0.4, y + 0.7, r + 0.4);
  g.fillStyle = around(g, x, y, r, LIT.disc); disc(g, x, y, r);
  g.fillStyle = bk(0.62); disc(g, x, y, r * 0.42);
}
/** A nut on a stud, seen from the side: three flats and the stud's end. */
function nut(g: G, x: number, y: number, w: number, h: number): void {
  g.fillStyle = across(g, x - w * 0.2, 0, x + w * 0.2, 0, LIT.chrome); g.fillRect(x - w * 0.2, y - h - 1.4, w * 0.4, 2);
  g.fillStyle = across(g, x - w / 2, 0, x + w / 2, 0, LIT.brass); rr(g, x - w / 2, y - h, w, h, 0.8); g.fill();
  g.fillStyle = bk(0.28); g.fillRect(x - w * 0.19, y - h, 0.5, h); g.fillRect(x + w * 0.19, y - h, 0.5, h);
}

// ── the tubes ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** How thick a tube's glass is, from its width. */
export const glassWall = (w: number): number => (w > 30 ? 2.6 : w > 14 ? 1.8 : 1);

/** A tube's inside, behind everything in it: a dark room, the far wall's faint light, and the head's shade at the top. */
function tubeBack(g: G, x: number, w: number, top: number, bot: number): void {
  g.fillStyle = across(g, x, 0, x + w, 0, LIT.room); g.fillRect(x, top, w, bot - top);
  if (w > 20) {
    const f = g.createLinearGradient(x + w * 0.5, 0, x + w * 0.92, 0); f.addColorStop(0, wh(0)); f.addColorStop(0.6, wh(0.07)); f.addColorStop(1, wh(0));
    g.fillStyle = f; g.fillRect(x + w * 0.5, top, w * 0.42, bot - top);
  }
  g.fillStyle = fade(g, 0, top, 0, top + 40, bk(0.8), bk(0)); g.fillRect(x, top, w, 40);
}

/** A window's light down a round glass: a crisp edge to the left, soft to the right, narrowing as it goes down. */
function pane(g: G, x: number, w: number, y0: number, y1: number, a: number): void {
  const dx = 1 / w; const dy = 0.8 / (y1 - y0); const q = dx * dx + dy * dy;   // gone a pane's width across, and four fifths gone at its foot
  g.fillStyle = fade(g, x, y0, x + dx / q, y0 + dy / q, wh(a), wh(0)); rr(g, x, y0, w, y1 - y0, Math.min(w * 0.45, 3)); g.fill();
}

/** A tube's glass, in front of everything in it: the shade at its sides that makes it round, its thick walls, a window's
 *  light down it, and its venue's colour along its edges. */
function tubeFront(g: G, x: number, w: number, top: number, bot: number, tint: string): void {
  const th = glassWall(w); const h = bot - top;
  const sd = g.createLinearGradient(x, 0, x + w, 0); sd.addColorStop(0, bk(0.5)); sd.addColorStop(0.2, bk(0)); sd.addColorStop(0.7, bk(0)); sd.addColorStop(1, bk(0.55));
  g.fillStyle = sd; g.fillRect(x, top, w, h);
  if (w > 14) {
    pane(g, x + th + w * 0.07, w * 0.17, top + 12, top + h * 0.46, 0.44); pane(g, x + th + w * 0.07, w * 0.17, top + h * 0.46 + 4, bot - 24, 0.29);
    pane(g, x + w - th - w * 0.105, Math.max(1.2, w * 0.035), top + 12, bot - 40, 0.42);
  }
  // its wall: the venue's colour at the cut edge, clear glass within, a bright line where it ends
  g.fillStyle = bk(0.45); g.fillRect(x, top, th, h); g.fillRect(x + w - th, top, th, h);
  g.fillStyle = fade(g, x - 0.6, 0, x + th, 0, al(tint, 0.88), al(tint, 0.12)); g.fillRect(x - 0.6, top, th + 0.6, h);
  g.fillStyle = fade(g, x + w + 0.6, 0, x + w - th, 0, al(tint, 0.74), al(tint, 0.1)); g.fillRect(x + w - th, top, th + 0.6, h);
  if (w > 14) { g.fillStyle = wh(0.36); g.fillRect(x + th - 0.3, top, 0.6, h); g.fillStyle = wh(0.22); g.fillRect(x + w - th - 0.3, top, 0.6, h); }
}

/** A tube's foot on the bed: a brass seat, and in it the black seal with a hair of its venue's colour — round, as seen from a
 *  little above. */
function foot(g: G, x: number, w: number, y: number, tint: string): void {
  const cx = x + w / 2; const r = w / 2 + 2.6; const ry = clamp(w * 0.075, 1.4, 4.4);
  const band = (yy: number, h: number, rx: number): void => {
    g.beginPath(); g.moveTo(cx - rx, yy - h); g.lineTo(cx - rx, yy); g.ellipse(cx, yy, rx, ry, 0, Math.PI, 0, true); g.lineTo(cx + rx, yy - h);
    g.ellipse(cx, yy - h, rx, ry, 0, 0, Math.PI, false); g.closePath();
  };
  g.fillStyle = bk(0.5); g.beginPath(); g.ellipse(cx + 1, y + 2, r + 2, ry + 1.4, 0, 0, TAU); g.fill();
  g.fillStyle = across(g, cx - r, 0, cx + r, 0, LIT.brass); band(y + 0.6, 3.2, r); g.fill();
  g.fillStyle = MAT.rubber; band(y - 2.4, 1.6, r - 1); g.fill();
  g.lineWidth = 0.9; g.strokeStyle = al(tint, 0.95); g.beginPath(); g.ellipse(cx, y - 3, r - 1, ry, 0, Math.PI, 0, true); g.stroke();
}

/** The place of the machine's frame: the head over the tubes and the bed under them, with the tie rods that hold the two. */
export interface Frame { x0: number; x1: number; headTop: number; headBot: number; bedTop: number; bedBot: number }
export interface Tube { x: number; w: number; tint: string }

/** The tie rods' places: outside each tube, and between two. */
function tieRods(f: Frame, tubes: readonly Tube[]): number[] {
  const at = [tubes[0].x - 5];
  for (let i = 1; i < tubes.length; i++) at.push((tubes[i - 1].x + tubes[i - 1].w + tubes[i].x) / 2);
  at.push(Math.min(f.x1 - 3, tubes[tubes.length - 1].x + tubes[tubes.length - 1].w + 4.5));
  return at;
}

/** The shade the machine stands in, on a floor; `r`, how far it reaches to each side of the bed's middle. */
export const floorReach = (f: Frame): number => (f.x1 - f.x0) * 0.66;
export function machineFloor(g: G, f: Frame): void {
  const w = f.x1 - f.x0;
  g.save(); g.translate((f.x0 + f.x1) / 2 + 4, f.bedBot + 1); g.scale(1, 0.1);
  const sh = g.createRadialGradient(0, 0, w * 0.1, 0, 0, floorReach(f)); sh.addColorStop(0, bk(0.75)); sh.addColorStop(0.6, bk(0.4)); sh.addColorStop(1, bk(0));
  g.fillStyle = sh; g.fillRect(-w, -w, w * 2, w * 2); g.restore();
}

/** Everything behind what moves in the tubes: the tubes' insides and the tie rods. */
export function machineBack(g: G, f: Frame, tubes: readonly Tube[]): void {
  for (const t of tubes) {
    g.fillStyle = bk(0.35); g.fillRect(t.x + 2.5, f.headBot, t.w + 1.5, f.bedTop - f.headBot);
    tubeBack(g, t.x, t.w, f.headBot, f.bedTop);
  }
  for (const x of tieRods(f, tubes)) {
    g.fillStyle = bk(0.4); g.fillRect(x + 0.6, f.headBot, 2, f.bedTop - f.headBot);
    g.fillStyle = across(g, x - 1.2, 0, x + 1.2, 0, LIT.chrome); g.fillRect(x - 1.2, f.headBot, 2.4, f.bedTop - f.headBot);
  }
}

/** Everything in front of it: the glass, the head with its glands and nuts, and the bed the tubes stand on. */
export function machineFront(g: G, f: Frame, tubes: readonly Tube[], glands: readonly number[]): void {
  const w = f.x1 - f.x0;
  // the bed: its top, seen from a little above, and its cast face
  const deck = f.bedTop - 5;
  g.fillStyle = across(g, f.x0, 0, f.x1, 0, LIT.top); g.beginPath();
  g.moveTo(f.x0 + 4, deck); g.lineTo(f.x1 - 4, deck); g.lineTo(f.x1 + 1.2, f.bedTop + 2.6); g.lineTo(f.x0 - 1.2, f.bedTop + 2.6); g.closePath(); g.fill();
  g.fillStyle = fade(g, 0, deck, 0, f.bedTop + 2.6, bk(0.55), bk(0.12)); g.fill();
  for (const t of tubes) {
    tubeFront(g, t.x, t.w, f.headBot, f.bedTop - 2, t.tint);
    foot(g, t.x, t.w, f.bedTop - 1.4, t.tint);
  }
  for (const x of tieRods(f, tubes)) nut(g, x, f.bedTop + 0.6, 5.2, 3.4);
  slab(g, f.x0 - 1.5, f.bedTop + 2.2, w + 3, f.bedBot - f.bedTop - 2.2);
  const by = (f.bedTop + 2.2 + f.bedBot) / 2;
  bolt(g, f.x0 + 9, by, 1.8); bolt(g, f.x1 - 9, by, 1.8);
  // the head: the shade it throws on the glass, its top, its cast face
  g.fillStyle = fade(g, 0, f.headBot, 0, f.headBot + 16, bk(0.7), bk(0)); g.fillRect(f.x0 + 2, f.headBot, w - 4, 16);
  g.fillStyle = across(g, f.x0, 0, f.x1, 0, LIT.top); g.beginPath();
  g.moveTo(f.x0 + 5, f.headTop - 5); g.lineTo(f.x1 - 5, f.headTop - 5); g.lineTo(f.x1 - 0.4, f.headTop + 0.8); g.lineTo(f.x0 + 0.4, f.headTop + 0.8); g.closePath(); g.fill();
  for (const x of glands) {                                               // where a rod goes in: a brass gland in a steel collar
    g.fillStyle = bk(0.4); g.beginPath(); g.ellipse(x + 1, f.headTop - 1.6, 8.6, 2.4, 0, 0, TAU); g.fill();
    g.fillStyle = across(g, x - 7, 0, x + 7, 0, LIT.steel); rr(g, x - 7, f.headTop - 6, 14, 4.4, 1); g.fill();
    g.fillStyle = across(g, x - 4.8, 0, x + 4.8, 0, LIT.brass); rr(g, x - 4.8, f.headTop - 9, 9.6, 3.6, 1); g.fill();
  }
  for (const x of tieRods(f, tubes)) nut(g, x, f.headTop - 1.6, 5.4, 3.8);
  slab(g, f.x0, f.headTop, w, f.headBot - f.headTop);
  for (const t of tubes) { g.fillStyle = al(t.tint, 0.95); g.fillRect(t.x - 0.6, f.headBot, t.w + 1.2, 1.2); }   // each tube's colour, where it meets the head
  bolt(g, f.x0 + 5.5, (f.headTop + f.headBot) / 2, 1.9); bolt(g, f.x1 - 5.5, (f.headTop + f.headBot) / 2, 1.9);
}

/** A slab of cast metal: lit along its top edge, a groove milled down its length, dark at its foot. */
function slab(g: G, x: number, y: number, w: number, h: number): void {
  g.fillStyle = across(g, 0, y, 0, y + h, LIT.cast); rr(g, x, y, w, h, 2.4); g.fill();
  g.fillStyle = fade(g, x, 0, x + w, 0, wh(0.1), bk(0.22)); rr(g, x, y, w, h, 2.4); g.fill();
  g.fillStyle = wh(0.5); g.fillRect(x + 2, y + 0.2, w - 4, 0.8);
  g.fillStyle = bk(0.5); rr(g, x + 16, y + h * 0.5 - 0.9, w - 32, 1.5, 0.7); g.fill();
  g.fillStyle = wh(0.13); g.fillRect(x + 16.5, y + h * 0.5 + 0.8, w - 33, 0.6);
  g.fillStyle = bk(0.55); g.fillRect(x + 2, y + h - 0.9, w - 4, 0.9);
}

// ── what moves in them ────────────────────────────────────────────────────────────────────────────────────────────────

/** The piston's measures, from the room it slides in. */
export function pistonDims(w: number): { h: number; ry: number } { return { h: w > 24 ? 18 : w > 12 ? 14 : 10, ry: clamp(w * 0.085, 1, 5) }; }

/** The piston, its foot's middle at 0,0: turned steel, two grooves, a brass ring, a milled crown — and the charge's own light
 *  on its lower edge. */
export function pistonArt(g: G, w: number, glow: string, glowA: number): void {
  const { h, ry } = pistonDims(w); const r = w / 2; const fine = w > 24;
  const front = (y: number): void => { g.beginPath(); g.ellipse(0, y, r, ry, 0, Math.PI, 0, true); };
  g.beginPath(); g.moveTo(-r, -h); g.lineTo(-r, 0); g.ellipse(0, 0, r, ry, 0, Math.PI, 0, true); g.lineTo(r, -h); g.closePath();
  g.fillStyle = across(g, -r, 0, r, 0, LIT.steel); g.fill();
  g.save(); g.clip();
  g.fillStyle = fade(g, 0, -h, 0, ry, wh(0.1), bk(0.42)); g.fillRect(-r, -h, w, h + ry);
  for (const y of fine ? [-4.6, -8.2] : [-h * 0.4]) {                     // the grooves its rings sit in
    g.lineWidth = fine ? 1.5 : 1.1; g.strokeStyle = bk(0.62); front(y); g.stroke();
    g.lineWidth = 0.6; g.strokeStyle = wh(0.34); front(y + (fine ? 1.1 : 0.9)); g.stroke();
  }
  if (fine) {
    g.lineWidth = 2.3; g.strokeStyle = across(g, -r, 0, r, 0, LIT.brass); front(-12.4); g.stroke();
    g.lineWidth = 0.6; g.strokeStyle = bk(0.45); front(-11.1); g.stroke(); front(-13.7); g.stroke();
  }
  g.fillStyle = fade(g, 0, ry, 0, -9, bk(0.55), bk(0)); g.fillRect(-r, -9, w, 9 + ry);
  g.fillStyle = fade(g, 0, ry, 0, -10, al(glow, glowA), al(glow, 0)); g.fillRect(-r, -10, w, 10 + ry);
  g.restore();
  // the crown, seen from a little above: a turned face, a recess, the boss its rod stands in
  g.save(); g.translate(0, -h); g.scale(1, ry / r);
  g.fillStyle = around(g, 0, 0, r, LIT.disc); disc(g, 0, 0, r);
  if (fine) {
    g.strokeStyle = bk(0.4); ring(g, 0, 0, r * 0.66, 2.4); g.strokeStyle = wh(0.4); ring(g, 0, 0.8, r * 0.62, 1);
    g.fillStyle = around(g, 0, 0, r * 0.4, LIT.darkDisc); disc(g, 0, 0, r * 0.38);
  }
  g.restore();
  g.lineWidth = 0.7; g.strokeStyle = wh(0.75); front(-h); g.stroke();
}

/** A rod that reaches from the head to a piston: three tubes, one in the other, drawn out as far as the piston has gone. */
export function rodArt(g: G, x: number, y0: number, y1: number, k: number): void {
  const L = y1 - y0;
  if (L < 1) return;
  const parts: [number, number, Stops][] = [[1, 5.2, LIT.chrome], [0.66, 7.4, LIT.steel], [0.34, 9.6, LIT.steel]];
  for (const [share, w0, m] of parts) {
    const w = w0 * k; const y = y0 + L * share;
    g.fillStyle = across(g, x - w / 2, 0, x + w / 2, 0, m); g.fillRect(x - w / 2, y0, w, y - y0);
    if (share < 1) {                                                      // the lip where the next one comes out
      const lw = w + 1.8 * k; const lh = Math.min(3.2 * k, L * 0.2);
      g.fillStyle = bk(0.45); g.fillRect(x - w0 * k * 0.36, y, w0 * k * 0.72, 2.4 * k);
      g.fillStyle = across(g, x - lw / 2, 0, x + lw / 2, 0, LIT.brass); g.fillRect(x - lw / 2, y - lh, lw, lh);
    }
  }
}

/** The plate at the liquidation price, across a tube: red-hot in the middle, a bright rim, its front edge a hair thick. */
export function plateArt(g: G, x: number, y: number, r: number, ry: number, red: string): void {
  g.fillStyle = al(red, 0.5); g.beginPath(); g.ellipse(x, y + 1.8, r, ry, 0, 0, TAU); g.fill();
  g.save(); g.translate(x, y); g.scale(1, ry / r);
  g.fillStyle = MAT.plateDark; disc(g, 0, 0, r);
  const h = g.createRadialGradient(0, 0, 0, 0, 0, r); h.addColorStop(0, tri(MAT.flash, 1)); h.addColorStop(0.3, tri(MAT.hot, 1)); h.addColorStop(0.62, al(red, 0.95)); h.addColorStop(0.9, al(red, 0.6)); h.addColorStop(1, al(red, 1));
  g.fillStyle = h; disc(g, 0, 0, r); g.restore();
}

// ── the rods and gears over the head ──────────────────────────────────────────────────────────────────────────────────

/** An eye a rod turns on: a steel ring, its brass bush, the pin. */
export function eyeArt(g: G, x: number, y: number, r: number): void {
  g.fillStyle = bk(0.45); disc(g, x + 0.8, y + 1.6, r + 0.4);
  g.fillStyle = around(g, x, y, r, LIT.disc); disc(g, x, y, r);
  g.strokeStyle = bk(0.5); ring(g, x, y, r - 0.4, 0.7);
  g.fillStyle = around(g, x, y, r * 0.66, LIT.brassDisc); disc(g, x, y, r * 0.66);
  g.fillStyle = around(g, x, y, r * 0.36, LIT.darkDisc); disc(g, x, y, r * 0.36);
  g.fillStyle = wh(0.85); disc(g, x - r * 0.13, y - r * 0.13, r * 0.1);
}

/** A pump's strut between two eyes (`eyeArt`, the caller's): a sleeve from the near one, a chrome rod out of it to the far one —
 *  so it is as long as it has to be, whichever way the crank stands. */
export function strutArt(g: G, x0: number, y0: number, x1: number, y1: number, k: number): void {
  const L = Math.hypot(x1 - x0, y1 - y0);
  if (L < 2) return;
  const sw = 7.4 * k; const cw = 3.8 * k; const sl = Math.min(L * 0.56, 30 * k);
  const a = Math.atan2(y1 - y0, x1 - x0);
  g.save(); g.translate(x0 + 1.4, y0 + 2.4); g.rotate(a); g.fillStyle = bk(0.42); rr(g, 0, -sw / 2, L, sw, sw / 2); g.fill(); g.restore();
  g.save(); g.translate(x0, y0); g.rotate(a);
  g.fillStyle = across(g, 0, -cw / 2, 0, cw / 2, LIT.chrome); g.fillRect(sl - 1, -cw / 2, L - sl, cw);
  g.fillStyle = across(g, 0, -sw / 2, 0, sw / 2, LIT.steel); rr(g, 0, -sw / 2, sl, sw, 1.4 * k); g.fill();
  g.fillStyle = across(g, 0, -sw / 2 - 0.7, 0, sw / 2 + 0.7, LIT.brass); g.fillRect(sl - 3.4 * k, -sw / 2 - 0.7, 3 * k, sw + 1.4);
  g.restore();
}

/** The flywheel's connecting rod: a forged beam between two eyes (the caller's), a flute milled down each face. */
export function conRodArt(g: G, x0: number, y0: number, x1: number, y1: number): void {
  const L = Math.hypot(x1 - x0, y1 - y0);
  if (L < 2) return;
  const a = Math.atan2(y1 - y0, x1 - x0); const w0 = 5.4; const w1 = 7.4;
  const beam = (k: number, c: string | CanvasGradient): void => {
    g.fillStyle = c; g.beginPath(); g.moveTo(0, (-w0 / 2) * k); g.lineTo(L, (-w1 / 2) * k); g.lineTo(L, (w1 / 2) * k); g.lineTo(0, (w0 / 2) * k); g.closePath(); g.fill();
  };
  g.save(); g.translate(x0 + 1.4, y0 + 2.6); g.rotate(a); beam(1, bk(0.42)); g.restore();
  g.save(); g.translate(x0, y0); g.rotate(a);
  beam(1, across(g, 0, -w1 / 2, 0, w1 / 2, LIT.steel)); beam(0.42, bk(0.42));
  g.fillStyle = wh(0.35); g.fillRect(4, w0 * 0.2, Math.max(0, L - 8), 0.6);
  g.restore();
}

/** A gear's corners round its own middle, one after another: `n` teeth between two radii, from an angle. Worked out once for all
 *  the times a wheel draws its outline. */
function gearCorners(r0: number, r1: number, n: number, a: number): Float64Array {
  const p = TAU / n; const q = new Float64Array(n * 8);
  for (let i = 0; i < n; i++) {
    const c = a + i * p;
    [[r0, c - p * 0.29], [r1, c - p * 0.16], [r1, c + p * 0.16], [r0, c + p * 0.29]].forEach(([r, b], k) => { q[i * 8 + k * 2] = Math.cos(b) * r; q[i * 8 + k * 2 + 1] = Math.sin(b) * r; });
  }
  return q;
}
/** That outline, its middle at x, y — with a hole in it when `hole` is given (filled 'evenodd'). */
function gearPath(g: G, q: Float64Array, x: number, y: number, hole = 0): void {
  g.beginPath(); g.moveTo(x + q[0], y + q[1]);
  for (let i = 2; i < q.length; i += 2) g.lineTo(x + q[i], y + q[i + 1]);
  g.closePath();
  if (hole > 0) { g.moveTo(x + hole, y); g.arc(x, y, hole, 0, TAU, true); g.closePath(); }
}

/** The flywheel's body: drawn once and kept until its angle moves. One wheel, drawn wherever it is wanted: the machine's
 *  rotor on Micro, and Macro's big flywheel (`macroDraw.ts`). Its rim carries the cycle's two legs in enamel. */
export function rotorBody(g: G, t: { red: string; green: string }, x: number, y: number, r: number, angle: number, dim: boolean): void {
  const { big, band, Ro, depth } = rotorDims(r);
  const teeth = big ? 48 : 38; const a0 = -Math.PI / 2 + angle;
  const rootR = r + band / 2; const inR = r - band / 2; const hubR = big ? 12 : 9;
  g.lineCap = 'butt'; g.lineJoin = 'round';
  // its shade on the wall, and its thickness: the same gear, stepping back into the dark
  const sh = g.createRadialGradient(x + depth + 2, y + depth * 1.7 + 2, Ro * 0.6, x + depth + 2, y + depth * 1.7 + 2, Ro + 8); sh.addColorStop(0, bk(0.6)); sh.addColorStop(0.6, bk(0.38)); sh.addColorStop(1, bk(0));
  g.fillStyle = sh; disc(g, x + depth + 2, y + depth * 1.7 + 2, Ro + 8);
  const corners = gearCorners(rootR, Ro, teeth, a0);
  for (let i = Math.round(depth); i >= 1; i--) {                           // (all but the nearest with a hole: what is behind it is never seen)
    gearPath(g, corners, x + i * 0.62, y + i * 1.1, i > 1 ? inR - 9 : 0); g.fillStyle = i % 2 === 1 ? MAT.wheelDepth[0] : MAT.wheelDepth[1]; g.fill('evenodd');
  }
  // the rim, turned: the teeth cut in it, a bevel at each edge
  gearPath(g, corners, x, y, inR);
  g.fillStyle = around(g, x, y, Ro, LIT.disc); g.fill('evenodd');
  g.fillStyle = fade(g, x - Ro, y - Ro, x + Ro, y + Ro, wh(0.05), bk(0.45)); g.fill('evenodd');
  g.strokeStyle = bk(0.55); ring(g, x, y, rootR - 0.3, 0.8); g.strokeStyle = wh(0.3); g.lineWidth = 0.7; g.beginPath(); g.arc(x, y, rootR - 1.1, LIGHT - 1.3, LIGHT + 1.3); g.stroke();
  // the cycle's two legs, in enamel let into the rim
  const ew = big ? 4.4 : 3.6;
  g.strokeStyle = bk(0.72); ring(g, x, y, r, ew + 1.6);
  for (const [from, to, c] of [[-Math.PI / 2, Math.PI / 2, t.red], [Math.PI / 2, Math.PI * 1.5, t.green]] as const) {
    g.lineWidth = ew; g.strokeStyle = al(c, dim ? 0.32 : 0.92); g.beginPath(); g.arc(x, y, r, from + 0.06, to - 0.06); g.stroke();
    g.lineWidth = 0.9; g.strokeStyle = wh(dim ? 0.08 : 0.32); g.beginPath(); g.arc(x, y, r + ew / 2 - 0.9, Math.max(from + 0.07, LIGHT - TAU - 1.2), Math.min(to - 0.07, from < 0 ? to : LIGHT + 1.2)); g.stroke();
  }
  // the well inside the rim: dark, with the rim's shade in it
  const wg = g.createRadialGradient(x, y, inR * 0.2, x, y, inR); wg.addColorStop(0, bk(0.35)); wg.addColorStop(0.7, bk(0.5)); wg.addColorStop(1, bk(0.82));
  g.fillStyle = wg; disc(g, x, y, inR);
  g.lineWidth = 1; g.strokeStyle = wh(0.26); g.beginPath(); g.arc(x, y, inR - 0.4, LIGHT + Math.PI - 1.2, LIGHT + Math.PI + 1.2); g.stroke();
  // six spokes, each a ridge: one flank to the light, one away
  const h0 = big ? 4.6 : 3.6; const h1 = big ? 2.9 : 2.3;
  for (let i = 0; i < 6; i++) {
    const a = a0 + i * TAU / 6; const c = Math.cos(a); const s = Math.sin(a); const nx = -s; const ny = c;
    const s0 = hubR * 0.7; const s1 = inR + 0.6;
    g.fillStyle = bk(0.5); g.beginPath(); g.moveTo(x + c * s0 + nx * h0 + 1.2, y + s * s0 + ny * h0 + 2); g.lineTo(x + c * s1 + nx * h1 + 1.2, y + s * s1 + ny * h1 + 2); g.lineTo(x + c * s1 - nx * h1 + 1.2, y + s * s1 - ny * h1 + 2); g.lineTo(x + c * s0 - nx * h0 + 1.2, y + s * s0 - ny * h0 + 2); g.closePath(); g.fill();
    for (const side of [1, -1]) {
      g.fillStyle = faced(a + side * Math.PI / 2); g.beginPath(); g.moveTo(x + c * s0, y + s * s0); g.lineTo(x + c * s1, y + s * s1);
      g.lineTo(x + c * s1 + nx * h1 * side, y + s * s1 + ny * h1 * side); g.lineTo(x + c * s0 + nx * h0 * side, y + s * s0 + ny * h0 * side); g.closePath(); g.fill();
    }
    g.lineWidth = 0.6; g.strokeStyle = wh(0.35); g.beginPath(); g.moveTo(x + c * s0, y + s * s0); g.lineTo(x + c * s1, y + s * s1); g.stroke();
  }
  // the hub: a turned flange with six bolts, and a brass cap
  g.fillStyle = bk(0.5); disc(g, x + 1.2, y + 2, hubR + 0.8);
  g.fillStyle = around(g, x, y, hubR, LIT.disc); disc(g, x, y, hubR);
  g.strokeStyle = bk(0.45); ring(g, x, y, hubR - 0.4, 0.7);
  for (let i = 0; i < 6; i++) { const a = a0 + TAU / 12 + i * TAU / 6; g.fillStyle = MAT.hubBolt; disc(g, x + Math.cos(a) * hubR * 0.74, y + Math.sin(a) * hubR * 0.74, big ? 1.25 : 0.95); }
  g.fillStyle = around(g, x, y, hubR * 0.48, LIT.brassDisc); disc(g, x, y, hubR * 0.48);
  g.fillStyle = wh(0.8); disc(g, x - hubR * 0.14, y - hubR * 0.16, hubR * 0.09);
}

/** Where the 4-year cycle stands: a bright bead on the wheel's rim, ringed dark so it reads on the enamel. */
export function beadArt(g: G, x: number, y: number): void {
  g.fillStyle = wh(0.2); disc(g, x, y, 6.8);
  g.fillStyle = bk(0.75); disc(g, x, y, 4.5);
  g.fillStyle = MAT.bead; disc(g, x, y, 3.2);
}

/** The price motor's body, still: cooling fins round a turned housing, a brass ring, and in its well the copper coils. */
export function motorBody(g: G, x: number, y: number, r: number): void {
  const sh = g.createRadialGradient(x + 3, y + 5, r * 0.6, x + 3, y + 5, r + 9); sh.addColorStop(0, bk(0.6)); sh.addColorStop(1, bk(0));
  g.fillStyle = sh; disc(g, x + 3, y + 5, r + 9);
  const n = 28;
  for (let i = 0; i < n; i++) {
    const a = i * TAU / n; const w = TAU / n * 0.27; g.fillStyle = faced(a);
    g.beginPath(); g.moveTo(x + Math.cos(a - w) * (r - 1), y + Math.sin(a - w) * (r - 1)); g.lineTo(x + Math.cos(a - w * 0.8) * (r + 4.6), y + Math.sin(a - w * 0.8) * (r + 4.6));
    g.lineTo(x + Math.cos(a + w * 0.8) * (r + 4.6), y + Math.sin(a + w * 0.8) * (r + 4.6)); g.lineTo(x + Math.cos(a + w) * (r - 1), y + Math.sin(a + w) * (r - 1)); g.closePath(); g.fill();
  }
  g.strokeStyle = around(g, x, y, r, LIT.darkDisc); ring(g, x, y, r + 1.2, 1.6);
  g.fillStyle = around(g, x, y, r, LIT.disc); disc(g, x, y, r);
  g.strokeStyle = bk(0.5); ring(g, x, y, r - 0.4, 0.8);
  g.strokeStyle = around(g, x, y, r, LIT.brassDisc); ring(g, x, y, r * 0.83, 1.7);
  const wr = r * 0.77; const wg = g.createRadialGradient(x, y, 1, x, y, wr); wg.addColorStop(0, MAT.well[0]); wg.addColorStop(1, MAT.well[1]);
  g.fillStyle = wg; disc(g, x, y, wr);
  for (let i = 0; i < 9; i++) {                                           // the coils, wound close to the wall
    const a = i * TAU / 9; g.lineWidth = 2.5; g.strokeStyle = across(g, x - wr, y - wr, x + wr, y + wr, LIT.copper);
    g.beginPath(); g.arc(x, y, wr - 1.7, a + 0.1, a + TAU / 9 - 0.1); g.stroke();
  }
  g.strokeStyle = bk(0.6); ring(g, x, y, wr, 1);
}

/** What turns in it: five swept blades and a hub that glows with the live price; a blur as it speeds up. */
export function motorRotor(g: G, x: number, y: number, r: number, turn: number, speed: number, core: string, on: boolean): void {
  const R = r * 0.77 - 3.4;
  g.save(); g.translate(x, y); g.rotate(turn);
  g.fillStyle = fade(g, 0, -R, R * 0.5, 0, tri(MAT.blade[0], 1 - 0.5 * speed), tri(MAT.blade[1], 1 - 0.5 * speed));
  g.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = i * TAU / 5; const c = Math.cos(a); const s = Math.sin(a); const at = (u: number, v: number): [number, number] => [(u * c - v * s) * R, (u * s + v * c) * R];
    g.moveTo(...at(0.1, -0.2)); g.quadraticCurveTo(...at(0.02, -0.78), ...at(0.36, -0.93)); g.quadraticCurveTo(...at(0.5, -0.46), ...at(0.24, -0.08)); g.closePath();
  }
  g.fill(); g.restore();
  if (speed > 0.2) { g.strokeStyle = tri(MAT.bladeBlur, Number((0.16 * speed).toFixed(3))); ring(g, x, y, R * 0.6, R * 0.56); }
  g.fillStyle = around(g, x, y, r * 0.24, LIT.disc); disc(g, x, y, r * 0.24);
  g.fillStyle = on ? core : MAT.hubRest; disc(g, x, y, r * 0.13);
  g.fillStyle = wh(on ? 0.9 : 0.4); disc(g, x - r * 0.03, y - r * 0.03, r * 0.06);
  // light on the glass over it
  g.fillStyle = fade(g, 0, y - r * 0.76, 0, y, wh(0.2), wh(0)); g.beginPath(); g.arc(x, y, r * 0.75, Math.PI * 1.08, Math.PI * 1.92); g.closePath(); g.fill();
}

/** The worm gear's body, still: the drive shaft, the little gearbox that turns it, the two bearings and the bare screw. */
export function wormBody(g: G, x: number, y: number, w: number, h: number, boxW: number, motorEdge: number): void {
  const x0 = x - w / 2; const y0 = y - h / 2; const bx = x + w / 2 - 1;
  g.fillStyle = bk(0.45); g.fillRect(bx + boxW, y - 1, motorEdge - bx - boxW + 2, 5);
  g.fillStyle = across(g, 0, y - 2.6, 0, y + 2.6, LIT.chrome); g.fillRect(bx + boxW, y - 2.6, motorEdge - bx - boxW + 2, 5.2);
  g.fillStyle = bk(0.5); rr(g, bx + 1.5, y - 7.5, boxW + 1, 19, 2); g.fill();
  g.fillStyle = across(g, 0, y - 9.5, 0, y + 9.5, LIT.cast); rr(g, bx, y - 9.5, boxW + 1, 19, 2); g.fill();
  g.fillStyle = wh(0.45); g.fillRect(bx + 1, y - 9.3, boxW - 1, 0.8);
  bolt(g, bx + boxW / 2 + 0.5, y - 6, 1.1); bolt(g, bx + boxW / 2 + 0.5, y + 6, 1.1);
  g.fillStyle = bk(0.5); rr(g, x0 + 1.8, y0 + 2.4, w, h, 2.5); g.fill();
  g.fillStyle = across(g, x0, 0, x0 + w, 0, LIT.steel); rr(g, x0, y0, w, h, 2); g.fill();
  for (const yy of [y0 - 5, y0 + h - 1]) {
    g.fillStyle = across(g, x0 - 2, 0, x0 + w + 2, 0, LIT.brass); rr(g, x0 - 2, yy, w + 4, 6, 1.4); g.fill();
    g.fillStyle = bk(0.35); g.fillRect(x0 - 2, yy + 2.8, w + 4, 0.7);
  }
}

// ── the gauge ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The dial's sweep: from its lower left, over the top, to its lower right. */
export const dialAngle = (p: number): number => Math.PI * 0.75 + Math.PI * 1.5 * clamp(p, 0, 1);

/** The gauge's body, still: a turned bezel with a brass ring in it, a dark face with a tick every twentieth, and its bands
 *  let into the face. */
export function gaugeBody(g: G, x: number, y: number, r: number, bands: readonly (readonly [number, number, string])[]): void {
  const sh = g.createRadialGradient(x + 3, y + 5, r * 0.9, x + 3, y + 5, r * 1.42); sh.addColorStop(0, bk(0.6)); sh.addColorStop(1, bk(0));
  g.fillStyle = sh; disc(g, x + 3, y + 5, r * 1.42);
  g.fillStyle = around(g, x, y, r * 1.22, LIT.disc); disc(g, x, y, r * 1.22);
  g.strokeStyle = bk(0.6); ring(g, x, y, r * 1.215, 0.8);
  g.fillStyle = around(g, x, y, r * 1.14, LIT.darkDisc); disc(g, x, y, r * 1.145);
  g.strokeStyle = around(g, x, y, r * 1.11, LIT.brassDisc); ring(g, x, y, r * 1.105, 1.3);
  const f = g.createRadialGradient(x - r * 0.35, y - r * 0.5, r * 0.1, x, y, r * 1.1); f.addColorStop(0, MAT.dial[0]); f.addColorStop(1, MAT.dial[1]);
  g.fillStyle = f; disc(g, x, y, r * 1.085);
  const w = r * 0.13;
  g.lineWidth = w + 2; g.strokeStyle = bk(0.6); g.beginPath(); g.arc(x, y, r * 0.965, dialAngle(0) - 0.02, dialAngle(1) + 0.02); g.stroke();
  for (const [b0, b1, c] of bands) {
    if (!(b1 > b0)) continue;
    g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.arc(x, y, r * 0.965, dialAngle(b0) + 0.014, dialAngle(b1) - 0.014); g.stroke();
    g.lineWidth = 0.8; g.strokeStyle = wh(0.3); g.beginPath(); g.arc(x, y, r * 0.965 + w / 2 - 0.7, dialAngle(b0) + 0.02, dialAngle(b1) - 0.02); g.stroke();
  }
  for (let i = 0; i <= 20; i++) {                                         // its ticks: a long one each quarter
    const a = dialAngle(i / 20); const long = i % 5 === 0; const r0 = r * (long ? 0.72 : 0.79);
    g.lineWidth = long ? 1.3 : 0.8; g.strokeStyle = wh(long ? 0.62 : 0.28);
    g.beginPath(); g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); g.lineTo(x + Math.cos(a) * r * 0.865, y + Math.sin(a) * r * 0.865); g.stroke();
  }
  const well = g.createRadialGradient(x, y, r * 0.8, x, y, r * 1.085); well.addColorStop(0, bk(0)); well.addColorStop(0.8, bk(0)); well.addColorStop(1, bk(0.55));
  g.fillStyle = well; disc(g, x, y, r * 1.085);
}

/** The gauge's hub, its middle at 0,0: a turned cap in a dark collar. */
export function hubArt(g: G, r: number): void {
  g.fillStyle = bk(0.5); disc(g, 0.6, 1.2, r + 0.8);
  g.fillStyle = around(g, 0, 0, r + 0.6, LIT.darkDisc); disc(g, 0, 0, r + 0.6);
  g.fillStyle = around(g, 0, 0, r * 0.72, LIT.brassDisc); disc(g, 0, 0, r * 0.72);
  g.fillStyle = wh(0.8); disc(g, -r * 0.2, -r * 0.22, r * 0.16);
}

/** The light on the gauge's glass: a wide soft arch at the top left. */
export function gaugeGlass(g: G, x: number, y: number, r: number): void {
  g.save(); g.beginPath(); g.arc(x, y, r * 1.07, 0, TAU); g.clip();
  g.fillStyle = fade(g, x - r * 0.6, y - r, x + r * 0.2, y + r * 0.3, wh(0.2), wh(0));
  g.beginPath(); g.ellipse(x - r * 0.2, y - r * 0.62, r * 1.05, r * 0.66, -0.35, 0, TAU); g.fill(); g.restore();
}

// ── the pipes ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A pipe's line, its corners bent round. */
function pipePath(g: G, points: readonly (readonly [number, number])[], dx = 0, dy = 0, bend = 7): void {
  g.beginPath();
  points.forEach((p, i) => {
    if (i === 0) { g.moveTo(p[0] + dx, p[1] + dy); return; }
    const next = points[i + 1];
    if (next === undefined) { g.lineTo(p[0] + dx, p[1] + dy); return; }
    const a = points[i - 1];
    const room = Math.min(Math.hypot(p[0] - a[0], p[1] - a[1]), Math.hypot(next[0] - p[0], next[1] - p[1])) / 2;
    g.arcTo(p[0] + dx, p[1] + dy, next[0] + dx, next[1] + dy, Math.min(bend, room));
  });
}

/** A steel pipe: its shade, its body, the light along it — and a brass union each side of every bend. Its ends are round, or
 *  cut flat where they go into something. */
export function pipe3d(g: G, points: readonly (readonly [number, number])[], cap: 'round' | 'butt' = 'round'): void {
  g.lineJoin = 'round'; g.lineCap = cap; g.setLineDash([]);
  const run = (c: string, w: number, d: number): void => { g.strokeStyle = c; g.lineWidth = w; pipePath(g, points, d, d); g.stroke(); };
  g.strokeStyle = bk(0.45); g.lineWidth = 8.4; pipePath(g, points, 1.4, 3); g.stroke();
  run(MAT.pipe[0], 7.6, 0); run(MAT.pipe[1], 6, -0.3); run(MAT.pipe[2], 3.8, -0.9); run(MAT.pipe[3], 1.7, -1.5); run(wh(0.55), 0.7, -1.8);
  g.lineCap = 'butt';
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    for (const q of [points[i - 1], points[i + 1]]) {
      const L = Math.hypot(q[0] - px, q[1] - py);
      if (L < 26) continue;                                                // no room for a union on so short a piece
      const ux = (q[0] - px) / L; const uy = (q[1] - py) / L; const flat = Math.abs(ux) > Math.abs(uy);
      union(g, px + ux * 11, py + uy * 11, flat);
    }
  }
}

/** A brass union on a pipe: round a level one or an upright one. */
export function union(g: G, x: number, y: number, flat: boolean): void {
  const w = flat ? 4.4 : 10.4; const h = flat ? 10.4 : 4.4;
  g.fillStyle = bk(0.4); rr(g, x - w / 2 + 0.8, y - h / 2 + 1.6, w, h, 1.2); g.fill();
  g.fillStyle = flat ? across(g, 0, y - h / 2, 0, y + h / 2, LIT.brass) : across(g, x - w / 2, 0, x + w / 2, 0, LIT.brass);
  rr(g, x - w / 2, y - h / 2, w, h, 1.2); g.fill();
  g.fillStyle = bk(0.3);
  if (flat) { g.fillRect(x - 0.35, y - h / 2, 0.7, h); } else g.fillRect(x - w / 2, y - 0.35, w, 0.7);
}

/** What flows through a pipe, seen in a slot along it: drops in a colour, their glow round them. `off` is how far they have
 *  run, `gap` the room between two. */
export function flowArt(g: G, points: readonly (readonly [number, number])[], colour: string, gap: number, off: number): void {
  g.save(); g.lineJoin = 'round'; g.lineCap = 'round'; g.setLineDash([3.6, gap]); g.lineDashOffset = off;
  pipePath(g, points);
  g.strokeStyle = al(colour, 0.3); g.lineWidth = 5.6; g.stroke();
  g.strokeStyle = colour; g.lineWidth = 2.4; g.stroke();
  g.restore();
}
/** The slot itself. */
export function slotArt(g: G, points: readonly (readonly [number, number])[]): void {
  g.lineJoin = 'round'; g.lineCap = 'round'; g.setLineDash([]); g.strokeStyle = bk(0.62); g.lineWidth = 3.6; pipePath(g, points); g.stroke(); g.lineCap = 'butt';
}

/** A tank's frame, over what stands in it: a cast rim lit from above, the glass's inner edge, and a faint light across it. */
export function tankRim(g: G, x: number, y: number, w: number, h: number): void {
  g.save(); rr(g, x, y, w, h, 14); g.clip();                               // the light a window lays across the glass
  g.fillStyle = fade(g, x + w * 0.62, 0, x + w * 0.96, 0, wh(0.055), wh(0.012));
  g.beginPath(); g.moveTo(x + w * 0.74, y); g.lineTo(x + w * 0.93, y); g.lineTo(x + w * 0.76, y + h); g.lineTo(x + w * 0.57, y + h); g.closePath(); g.fill(); g.restore();
  g.lineWidth = 3.4; g.strokeStyle = across(g, 0, y - 1, 0, y + h + 1, LIT.cast); rr(g, x, y, w, h, 14); g.stroke();
  g.lineWidth = 0.8; g.strokeStyle = fade(g, 0, y - 1, 0, y + h * 0.45, wh(0.62), wh(0)); rr(g, x - 1, y - 1, w + 2, h + 2, 15); g.stroke();
  g.strokeStyle = bk(0.6); rr(g, x + 1.9, y + 1.9, w - 3.8, h - 3.8, 12.2); g.stroke();
}

/** A valve's body, its middle at x, y: a brass housing on the pipe, a dark face for its handle. */
export function valveBody(g: G, x: number, y: number): void {
  g.fillStyle = bk(0.5); disc(g, x + 1.2, y + 2.6, 11);
  g.fillStyle = around(g, x, y, 10.6, LIT.brassDisc); disc(g, x, y, 10.6);
  g.strokeStyle = bk(0.45); ring(g, x, y, 10.3, 0.7);
  g.fillStyle = around(g, x, y, 8.6, LIT.darkDisc); disc(g, x, y, 8.4);
}
/** Its handle, in its state's colour: along the pipe while it flows, across it when shut. */
export function valveHandle(g: G, x: number, y: number, at: number, colour: string): void {
  const c = Math.cos(at); const s = Math.sin(at);
  g.strokeStyle = colour; ring(g, x, y, 8.6, 1.5);
  g.lineCap = 'round'; g.strokeStyle = bk(0.5); g.lineWidth = 4.6; g.beginPath(); g.moveTo(x - c * 5 + 0.8, y - s * 5 + 1.4); g.lineTo(x + c * 5 + 0.8, y + s * 5 + 1.4); g.stroke();
  g.strokeStyle = colour; g.lineWidth = 3.4; g.beginPath(); g.moveTo(x - c * 5, y - s * 5); g.lineTo(x + c * 5, y + s * 5); g.stroke();
  g.lineCap = 'butt';
  g.fillStyle = around(g, x, y, 2.3, LIT.disc); disc(g, x, y, 2.3);
}
/** A puff of steam: soft all round. */
export function puffArt(g: G, x: number, y: number, r: number, a: number): void {
  const f = g.createRadialGradient(x, y, 0, x, y, r); f.addColorStop(0, tri(MAT.steam, a)); f.addColorStop(0.45, tri(MAT.steam, a * 0.5)); f.addColorStop(1, tri(MAT.steam, 0));
  g.fillStyle = f; disc(g, x, y, r);
}
