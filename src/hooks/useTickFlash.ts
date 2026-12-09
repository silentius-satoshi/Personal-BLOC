import { useEffect, useRef, useState } from 'react';

/** How long a price shows the way it moved (BL67: the Engine's price bar). */
export const FLASH_MS = 650;

/** The way a price last moved, while it is shown: up, down, or neither. */
export type TickFlash = 'up' | 'down' | null;

/**
 * The way a price moved from the one before it — pure: up or down for a different price while `on`; neither for the same
 * price, from or to "no figure" (`null`), or while `on` is off.
 */
export function tickFlashOf(from: number | null, price: number | null, on: boolean): TickFlash {
  if (!on || from === null || price === null || from === price) return null;
  return price > from ? 'up' : 'down';
}

/**
 * A price shows the way it moved, a moment (BL67; BL71) — ONE rule for every price that ticks: the Engine's price bar,
 * and the price chart's headline on the Dashboard, the Journal and a viewer's home. Each new price that differs from the
 * one before it flashes up or down for `FLASH_MS`, while `on` — the price is the market's live one and motion is
 * allowed; the caller says so (`tickFlashOf`). No flash for the same price, none from or to "no figure" (`null`: the
 * chart whenever its figure is not the feed's price).
 *
 * A flash under way ends at once on any run that starts none — `on` stops, or the figure goes: the effect's cleanup has
 * already cleared the flash's timer, so the run must clear the flash itself or it would stay (the Engine's top, v1.1, for
 * `on`; the look's three v1.1 for the figure — v1.0 returned early there, and a range with no history yet, tapped
 * mid-flash, left the price green until the next one).
 */
export function useTickFlash(price: number | null, on: boolean): TickFlash {
  const before = useRef(price);
  const [flash, setFlash] = useState<TickFlash>(null);
  useEffect(() => {
    const way = tickFlashOf(before.current, price, on);
    before.current = price;
    setFlash(way);
    if (way === null) return;
    const id = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(id);
  }, [price, on]);
  return flash;
}
