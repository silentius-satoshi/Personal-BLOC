/**
 * How sharply, and how often, the Engine's two canvases are drawn (Micro's and Macro's). Pure: no canvas, no clock.
 *
 * - **Sharp**: a phone's own three pixels a point, so the machine's words are as sharp as the page's (2.5 until now, which
 *   the screen then stretched).
 * - **Often enough**: every frame the screen gives while something travels — a hand, a price on its way, a new scale, the
 *   plan playing; thirty a second otherwise. The charge, the motor and the pipes need no more, and the battery feels it.
 * - **Smooth before sharp**: a device that falls behind is drawn at two pixels a point from then on, until the picture is
 *   opened again.
 */
export const DPR_MAX = 3;
export const DPR_SLOW = 2;
/** A frame this often while nothing travels; a few ms of slack, as a screen's frames land early or late. */
export const REST_FRAME_MS = 1000 / 30;
const REST_SLACK_MS = 4;
/** Falling behind: this many more late frames than timely ones, a late one this long after the last (ms) — a device that
 *  can't hold thirty a second, whether something travels or not. A phone in Low Power Mode gives every page just that
 *  (33 ms), and is not behind; a gap longer than `away` is a page that was elsewhere, and says nothing. */
export const LATE = { ms: 42, frames: 15, away: 400 };

/** When the last frame was drawn, and by how many the late ones lead (0 to `LATE.frames`, where it stays). */
export interface Pace { drawnAt: number; late: number }
export const newPace = (): Pace => ({ drawnAt: 0, late: 0 });

/** Whether a frame is due at `ts`; when it is, it is taken as drawn, and how late it came is remembered. */
export function frameDue(p: Pace, ts: number, travelling: boolean): boolean {
  const since = ts - p.drawnAt;
  if (!travelling && since < REST_FRAME_MS - REST_SLACK_MS) return false;
  if (p.late < LATE.frames && since < LATE.away) p.late = Math.max(0, p.late + (since > LATE.ms ? 1 : -1));
  p.drawnAt = ts;
  return true;
}

/** The canvas's pixels a point, on a screen of `device` of them. */
export function canvasDpr(p: Pace, device: number): number {
  return Math.min(p.late >= LATE.frames ? DPR_SLOW : DPR_MAX, device > 0 ? device : 1);
}
