/**
 * The Engine (BL61) — the machine's own paint: the ONE file of the Engine that writes a colour.
 *
 * The owner's prototypes (`personal-bloc-engine-prototype-v2.html`, built on `family-fire-engine-v3.html`) draw the engine
 * in two kinds of colour. Theme colours — green, amber, red, the bitcoin orange, the two text tones, the accent, the venue
 * marks — the canvas reads from the app's tokens (`EngineCanvas`'s `readTones`), as the prototypes read theirs. Everything
 * else is the machine's own: steel, brass, glass, the dark wells, the sparks, two grey tones of its labels. Those are
 * written here once, so the drawing (`engineDraw.ts`, `machineArt.ts`) names a material, never a colour. The metals are
 * `LIT`'s since 2026-12-23 (the owner's ask that the engine itself look better); what is left of the prototypes' own paint
 * is `MAT`'s.
 *
 * Kept off this list on purpose: any colour the app has a token for (`engineWiring.test.ts` TOKENS pins it). The two
 * grey label tones are the prototypes' own (#8d919b, #7F8794): the app's `--text-faint` (#555555) is too dark for the
 * canvas's 10–11 px labels on its dark background.
 */

/** The prototypes' type: the system's sans — SF Pro on an iPhone. */
export const ENGINE_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/** White and black at an alpha: light on glass and steel, shadows under them. */
export const wh = (a: number): string => `rgba(255,255,255,${a})`;
export const bk = (a: number): string => `rgba(0,0,0,${a})`;

/** A colour at an alpha — a token's value or a material: `#rrggbb`, `#rgb` or `rgb(…)` in, `rgba(…)` out. */
export function al(c: string, a: number): string {
  const s = c.trim();
  let r = 128; let g = 128; let b = 128;
  if (s.startsWith('#')) {
    const h = s.length === 4 ? s.slice(1).split('').map((x) => x + x).join('') : s.slice(1, 7);
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
  } else {
    const m = s.match(/\d+(\.\d+)?/g);
    if (m !== null && m.length >= 3) { r = Number(m[0]); g = Number(m[1]); b = Number(m[2]); }
  }
  return `rgba(${r},${g},${b},${a})`;
}

/** The machine's single paints, by part (its metals are `LIT`, below). */
export const MAT = {
  // label tones the app has no token for (see above)
  muted: '#8d919b',
  faint: '#7F8794',
  // the liquidation price's figure, and its shift upward (a move made it worse)
  liqPink: '#ff8f8a',
  liqRose: '#F26B3A',
  // the seal a tube stands in; the plate at the liquidation price: the metal under its glow, and the ring round its white-hot
  // middle
  rubber: '#0b0d10',
  plateDark: '#4a0f16',
  hot: [255, 168, 140] as const,
  // the flywheel: its thickness stepping back into the dark, its hub's bolts, and the bead where the cycle stands
  wheelDepth: ['#0d1116', '#141920'],
  hubBolt: 'rgba(20,24,30,0.75)',
  bead: '#ffffff',
  // the price motor: the well its rotor turns in, the blades, their blur, and the hub's middle while no price is live
  well: ['#1c212a', '#06080b'],
  blade: [[238, 241, 246], [104, 113, 127]] as const,
  bladeBlur: [214, 221, 232] as const,
  hubRest: '#7d8693',
  // the worm gear's thread
  thread: 'rgba(8,10,14,0.62)',
  // the gauge: its face, the little disc its liquidation mark sits on, and the mark
  dial: ['#1d222b', '#0b0e12'],
  markDisc: '#0e1116',
  gaugeMark: '#ffffff',
  // a pipe, from its dark underside to its light
  pipe: ['#0f1318', '#3a434f', '#6b7583', '#b9c2ce'],
  // what a tick or a move throws: sparks up, down and all through; the glow under the piston; an ember's core
  sparkUp: '#bff5d6',
  sparkDown: '#ffb38a',
  sparkKick: '#ffe2b0',
  flash: [255, 236, 200] as const,
  emberCore: 'rgba(255,240,210,0.9)',
  // the backing under Macro's words on its chart
  labelBack: 'rgba(17,19,23,0.88)',
  // Macro (BL61 step 2): a tank's wall, the steam a shut valve gives off, the ink on the playhead's grip
  tank: ['#20242c', '#15181e'],
  steam: [232, 232, 232] as const,
  grip: '#0A0B0D',
} as const;

/** The machine's metals and glass, each as ONE light falls across it — stops from the lit side to the far one. A turned part
 *  (a rod, a pipe, a piston) takes one across its width, a round face (`disc`) round its middle: the light comes from the
 *  upper left everywhere, so every part of the machine stands in the same room. */
export type Stops = readonly (readonly [at: number, colour: string])[];
export const LIT = {
  // turned steel, and the darker cast metal the machine stands on
  steel: [[0, '#12161c'], [0.07, '#4a5462'], [0.2, '#c3cbd7'], [0.29, '#f5f7fa'], [0.4, '#a5aebc'], [0.62, '#4c5563'], [0.86, '#1a1f26'], [0.95, '#333c47'], [1, '#59636f']],
  cast: [[0, '#8792a1'], [0.1, '#5d6775'], [0.45, '#3a434f'], [0.85, '#1f252d'], [1, '#12161c']],
  // polished chrome: the horizon runs dark along it
  chrome: [[0, '#39424e'], [0.12, '#a9b2bf'], [0.27, '#ffffff'], [0.42, '#d3dae4'], [0.5, '#4d5663'], [0.57, '#20262e'], [0.72, '#717b89'], [0.9, '#cbd2dc'], [1, '#48515d']],
  // brass, for what is turned to fit: glands, nuts, the gauge's ring, the hub's cap
  brass: [[0, '#4a3114'], [0.09, '#94682f'], [0.27, '#f3d59c'], [0.35, '#fff3d6'], [0.48, '#cf9d52'], [0.78, '#6e4a1f'], [1, '#a1763b']],
  copper: [[0, '#4b2310'], [0.3, '#e59a66'], [0.42, '#ffd0a8'], [0.6, '#a85a2c'], [1, '#54280f']],
  // a round face, turned: bright where it meets the light, its echo opposite, dark between
  disc: [[0, '#f0f3f7'], [0.07, '#b3bcc8'], [0.17, '#47505d'], [0.27, '#20262e'], [0.38, '#58626f'], [0.5, '#a0a9b6'], [0.6, '#4f5865'], [0.72, '#1c2129'], [0.84, '#4d5663'], [0.94, '#c1c9d4'], [1, '#f0f3f7']],
  brassDisc: [[0, '#fff0cd'], [0.1, '#d9aa62'], [0.24, '#6b471d'], [0.38, '#a97a3b'], [0.5, '#ecc684'], [0.62, '#96682e'], [0.77, '#573a17'], [0.9, '#cf9d52'], [1, '#fff0cd']],
  darkDisc: [[0, '#8f99a7'], [0.12, '#4b5562'], [0.27, '#171b21'], [0.42, '#2f3741'], [0.5, '#5b6572'], [0.6, '#2c333d'], [0.76, '#12161b'], [0.9, '#464f5c'], [1, '#8f99a7']],
  // the top of a casting, seen from a little above
  top: [[0, '#5d6775'], [0.16, '#c8d0db'], [0.34, '#8f99a7'], [0.7, '#4f5966'], [1, '#343d48']],
  // the room inside a tube of glass, wall to wall
  room: [[0, '#05070a'], [0.2, '#0d1116'], [0.5, '#12171d'], [0.8, '#0a0d11'], [1, '#040507']],
} as const satisfies Record<string, Stops>;
/** Flat steel, by how squarely it meets the light: the dark end and the lit one. */
export const FACE: readonly [readonly [number, number, number], readonly [number, number, number]] = [[34, 40, 49], [206, 213, 223]];

/** One of the material triples at an alpha. */
export const tri = (c: readonly [number, number, number], a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
