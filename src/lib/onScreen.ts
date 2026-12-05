/**
 * What an IntersectionObserver's callback says NOW — ONE rule for the Engine's canvas and the price chart's LIVE strip
 * (BL65 v1.1, C1). Pure: no DOM, no clock.
 *
 * One callback can bring several entries for the one target watched — on, then off, after a fling through it or a
 * layout shift on a busy start — oldest first. Its word is the NEWEST entry's. "Any entry on" would leave the target
 * marked on screen while it is off, and nothing corrects that until it really crosses an edge again: the strip would
 * hold the per-second channel, and both would redraw every frame, with nothing to see.
 */
export function onScreenNow(entries: readonly { isIntersecting: boolean }[]): boolean {
  return entries.length > 0 && entries[entries.length - 1].isIntersecting;
}
