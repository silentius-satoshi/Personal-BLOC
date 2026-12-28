import { describe, it, expect } from 'vitest';
import { DPR_MAX, DPR_SLOW, LATE, REST_FRAME_MS, canvasDpr, frameDue, newPace, type Pace } from '../canvasPace';

/**
 * ⚠ How often and how sharply the Engine's canvases are drawn. A phone draws these for as long as the page is open, so the
 * rest rate is pinned as well as the full one; and the sharper picture is only allowed because a device that can't keep up
 * gives it up (BEHIND). What "travelling" means is each canvas's own (`engineDraw`, `macroDraw`). Each ⭐ names its bug.
 */

/** A screen giving a frame every `gap` ms for `ms`: how many are drawn. */
const run = (p: Pace, gap: number, ms: number, travelling: boolean, from = 1_000): number => {
  let drawn = 0;
  for (let i = 0; i < Math.round(ms / gap); i++) if (frameDue(p, from + i * gap, travelling)) drawn++;
  return drawn;
};

describe('⭐ the canvases\' pace', () => {
  it('⭐ DUE — every frame the screen gives while something travels; thirty a second at rest, on any screen', () => {
    // Mutation: the rest rate for both (a drag at 30 frames) → red; every frame always (the battery) → red
    expect(run(newPace(), 1000 / 60, 1_000, true), 'DUE a drag on a 60 Hz screen: all of them').toBe(60);
    expect(run(newPace(), 1000 / 120, 1_000, true), 'DUE a drag on a 120 Hz screen: all of them').toBe(120);
    for (const hz of [60, 90, 120]) {
      const n = run(newPace(), 1000 / hz, 2_000, false) / 2;
      expect(n, `DUE at rest on a ${hz} Hz screen`).toBeGreaterThanOrEqual(29);
      expect(n, `DUE at rest on a ${hz} Hz screen`).toBeLessThanOrEqual(31);
    }
    // a screen's frames land a little early or late: none is skipped for it. Mutation: no slack → red (15 a second)
    const p = newPace();
    let drawn = 0;
    for (let i = 0, t = 1_000; i < 60; i++) { t += 1000 / 60 + (i % 2 === 0 ? 0.6 : -0.6); if (frameDue(p, t, false)) drawn++; }
    expect(drawn, 'DUE a jittery 60 Hz screen: still every other frame').toBe(30);
    // from rest to a hand on the piston: the very next frame
    const q = newPace();
    frameDue(q, 1_000, false);
    expect([frameDue(q, 1_008, false), frameDue(q, 1_009, true)], 'DUE a hand is answered on the next frame').toEqual([false, true]);
    expect(REST_FRAME_MS, 'DUE thirty a second').toBeCloseTo(33.33, 2);
  });

  it('⭐ SHARP — a phone\'s own three pixels a point, and no more than the screen has', () => {
    // Mutation: the old 2.5 (the screen stretched it, and the machine's words were softer than the page's) → red
    expect([1, 2, 3, 4].map((d) => canvasDpr(newPace(), d)), 'SHARP').toEqual([1, 2, DPR_MAX, DPR_MAX]);
    expect([canvasDpr(newPace(), 0), canvasDpr(newPace(), NaN)], 'SHARP a screen that says nothing: one').toEqual([1, 1]);
    expect(DPR_MAX, 'SHARP three').toBe(3);
  });

  it('⭐ BEHIND — a device that falls behind, travelling or at rest, gives up sharpness, not smoothness; one that keeps up never does', () => {
    const slow = newPace();
    run(slow, 60, 60 * (LATE.frames - 1), true);
    expect(canvasDpr(slow, 3), 'BEHIND not at the first late frames').toBe(DPR_MAX);
    run(slow, 60, 60 * 4, true, 1_000 + 60 * (LATE.frames - 1));
    expect(canvasDpr(slow, 3), 'BEHIND then two pixels a point').toBe(DPR_SLOW);
    expect(canvasDpr(slow, 1), 'BEHIND never more than the screen has').toBe(1);
    run(slow, 1000 / 60, 3_000, true, 20_000);   // faster now, for the fewer pixels: it doesn't go back and forth
    expect(canvasDpr(slow, 3), 'BEHIND until the picture is opened again').toBe(DPR_SLOW);
    // Mutation: any late frame counted for good → red
    const hiccups = newPace();
    let t = 1_000;
    for (let i = 0; i < 400; i++) { t += i % 10 === 0 ? 90 : 17; frameDue(hiccups, t, true); }
    expect(canvasDpr(hiccups, 3), 'BEHIND a hiccup now and then says nothing').toBe(DPR_MAX);
    // at rest frames come 33 ms apart to begin with: not behind
    const rest = newPace();
    run(rest, 1000 / 60, 5_000, false);
    expect(canvasDpr(rest, 3), 'BEHIND not a screen at rest').toBe(DPR_MAX);
    // …but a device that takes 75 ms over each is, though nothing travels: it would hold up every tap. Mutation: rest frames
    // never counted → red
    const heavy = newPace();
    run(heavy, 75, 75 * (LATE.frames + 1), false);
    expect(canvasDpr(heavy, 3), 'BEHIND at rest too').toBe(DPR_SLOW);
    // …and one that is late more often than not, though never fifteen times running. Mutation: a run of them asked for → red
    const edge = newPace();
    t = 1_000;
    for (let i = 0; i < 120; i++) { t += i % 3 === 0 ? 38 : 46; frameDue(edge, t, false); }
    expect(canvasDpr(edge, 3), 'BEHIND late two times in three').toBe(DPR_SLOW);
    // a phone in Low Power Mode gives 30 frames a second to every page: it is not behind
    const saving = newPace();
    run(saving, 1000 / 30, 5_000, true);
    expect(canvasDpr(saving, 3), 'BEHIND not Low Power Mode').toBe(DPR_MAX);
    // the page was elsewhere: a long gap is not a late frame
    const away = newPace();
    run(away, LATE.away + 1, (LATE.away + 1) * 40, true);
    expect(canvasDpr(away, 3), 'BEHIND not a page that was away').toBe(DPR_MAX);
  });
});
