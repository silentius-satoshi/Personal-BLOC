import { HISTORY_FRESH_MS } from '../../lib/btcCandlesCache';
import { lastPriceAgo } from '../../lib/shownPrice';

/**
 * The price chart's LIVE strip (BL65) — its words and its few numbers, pure: no store, no DOM, no clock of its own. The
 * drawing is the Engine's tape (`Engine/tapeDraw.ts`); what is the chart's own is said here.
 *
 * It shows the market's price and nothing else: no loan figure, no plan figure — so it reads the same for the owner and
 * for a viewer.
 */

/** The pill that opens it, before 1H · 1D · 1W. */
export const LIVE_PILL = 'LIVE';

/** How much of the tape the strip shows, in minutes: a tap on the chart goes from one to the other. */
export type LiveWindow = 5 | 30;
/** It opens on the last 30 minutes, every time — as much as the Engine's tape holds (BL71; 5 until then, BL65): the window is
 *  not remembered. */
export const LIVE_OPENS_ON: LiveWindow = 30;
export const otherWindow = (w: LiveWindow): LiveWindow => (w === 5 ? 30 : 5);

/** The strip is as tall as the chart it stands in for. */
export const STRIP_H = 120;
/** Room right of the pen, for its glow and the ring a fresh price sends out. */
export const PEN_GUTTER = 20;
/** The plot's room: above the highest price (the window's name, the readout's box, the moves floating off the pen) and
 *  under the lowest (the ring a fresh price sends out from the pen, 19 px at its widest). */
export const STRIP_PAD_TOP = 30;
export const STRIP_PAD_BOTTOM = 24;

/** The headline's change, which colours the strip's line as the chart's other ranges colour theirs (BL72): up, down, or
 *  muted, over an old history while no price comes (Batch 1b). */
export type StripTone = 'up' | 'down' | 'old';
export function stripTone(old: boolean, up: boolean): StripTone {
  return old ? 'old' : up ? 'up' : 'down';
}

/** The feed, as the strip tells it: live, a last price that isn't (the feed's own word — `LiveTick.live`; never the host's), or none. */
export type StripFeed = 'live' | 'stale' | 'off';
export function stripFeed(liveAt: number | null, isLive: boolean): StripFeed {
  return liveAt === null ? 'off' : isLive ? 'live' : 'stale';
}

/** Its line is grey once no price has come for five minutes — what makes the chart's other ranges grey — and never while they come, live or not:
 *  where Coinbase is blocked the app's own site brings one a minute, a minute or two old (Batch 1b). */
export const stripGrey = (heardAt: number | null, now: number): boolean => heardAt === null || now - heardAt > HISTORY_FRESH_MS;

/** The window, named in the strip's corner. */
export function stripTitle(feed: StripFeed, window: LiveWindow, agoMin: number): string {
  if (feed === 'stale') return lastPriceAgo(agoMin);
  return feed === 'live' ? `Live · last ${window} min` : `Last ${window} min`;
}

/** The strip, to a screen reader: what it shows and what a press does. */
export function stripAria(window: LiveWindow): string {
  return `Bitcoin's live price, the last ${window} minutes. Press to show the last ${otherWindow(window)} minutes.`;
}

/** The readout's price, named as the chart's tooltip names it ("BTC : $100,011.00"), in the chart's own dollars. */
export function stripReadPrice(price: number, money: (n: number) => string): string {
  return `BTC : ${money(price)}`;
}

/** The strip with nothing to draw — no live price, and no close inside its window: while its history is still asked for
 *  it waits; once that has failed it says so (BL23: a request that never answers ends as failed, and the chart says so). */
export const STRIP_WAITING = 'Waiting for prices';
export const STRIP_NO_PRICES = 'No prices right now';
export function stripEmpty(failed: boolean): string {
  return failed ? STRIP_NO_PRICES : STRIP_WAITING;
}
