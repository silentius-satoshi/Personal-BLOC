import { STALE_MS } from './liveFeed';

/**
 * The price a screen's loan figures are drawn at (BL72) — ONE rule, the Engine's since BL64, pure: no store, no clock of
 * its own.
 *
 * Live, that is the live price: the figures ride it, price by price, as the Engine's picture does. Manual (the owner's
 * own price), stale (the last live price more than 5 minutes old — `STALE_MS`, as everywhere) or off (none heard yet),
 * the saved price: the store's `btcPrice`, which keeps its own rule — a 0.1% move or a minute, written by the feed alone
 * (`lib/liveFeed.ts`). The plan's figures never read this: THIS MONTH, the Almanac's faces and the Engine's month stay on
 * the saved price.
 *
 * Read by the Engine (`useEngineFacts` → `engineScene`) and, since BL72 — the owner's look of 2026-12-09: "the
 * dashboard and journal's LTV and usage % does not seem to adjust in real-time like it does for the engine page" — by the
 * Dashboard's figures and the Journal's Safety card (`hooks/useShownPrice.ts`).
 */

/** The live feed's state, as the Engine's motor lamp and tape show it. */
export type PriceFeed = 'live' | 'stale' | 'manual' | 'off';

export function feedStateOf(mode: 'live' | 'manual', live: { price: number; at: number } | null, now: number): PriceFeed {
  return mode === 'manual' ? 'manual' : live === null ? 'off' : now - live.at > STALE_MS ? 'stale' : 'live';
}

export function shownPriceOf(feed: PriceFeed, livePrice: number | null, saved: number): number {
  return feed === 'live' && livePrice !== null && livePrice > 0 ? livePrice : saved;
}
