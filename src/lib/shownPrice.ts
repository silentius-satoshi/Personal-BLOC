import { asOfLabel } from './btcCandlesCache';
import type { LiveTick } from './liveFeed';

/**
 * THE PRICE THE LOANS ARE DRAWN AT, AND WHAT IS SAID OF IT (BL72; Batch 1b) — one rule, pure: no store, no clock.
 *
 * The newest price this device knows, with its own time: the last one the feed heard, or the one saved. So the figures never step back to an older
 * one, and a price is only ever called live by the feed that brings it (`LiveTick.live`). The owner's own typed price stands over both. A
 * device that never heard one has none: its store's `btcPrice` is a new plan's sample, and no level is drawn from it.
 *
 * Every screen that draws a loan reads this one state (`lib/appPrice.ts`): the big price above the figures, the figures, their levels, a
 * crash day and the words. The plan's own run never does: THIS MONTH, the faces and the Engine's month stay on the saved price.
 */
export type PriceKind = 'live' | 'heard' | 'typed' | 'none';

export interface PriceState {
  kind: PriceKind;
  price: number | null;   // null: none
  level: number | null;   // the price the levels are judged at (`levelAfter`): never above `price`
  at: number | null;      // when it was the market's (ms). Null: typed or none — or a viewer's, the owner's own at his last update
}

/** What is said of it, beside the figures and under the big price. */
export function priceWord(s: PriceState, now: number): string {
  if (s.kind !== 'heard') return s.kind === 'live' ? 'live' : s.kind === 'typed' ? 'your price' : 'no price';
  return s.at === null ? 'as of the last update' : asOfLabel(s.at, now);
}

/** …its short form, for the one line it has beside the Dashboard's status: the time, or the day when it isn't today. The full words are a screen reader's there. */
export function priceWordShort(s: PriceState, now: number): string {
  return s.kind === 'typed' ? 'typed' : priceWord(s, now).replace(/^as of /, '').replace(/, .*$/, '');
}

/** A price this old says its time where nothing else does: on the screens that stand on the saved one (Emergency's own rule), and beside Settings' goal. */
export const OLD_PRICE_MS = 15 * 60_000;
export const oldPriceWord = (at: number | null, now: number): string | null => (at !== null && now - at > OLD_PRICE_MS ? asOfLabel(at, now) : null);
/** …and where none was ever heard, what the saved one is. */
export const EXAMPLE_PRICE = 'no price yet: an example';
/** Over a tape whose last price isn't live, the Engine's and the LIVE strip's: how long ago, in minutes, then hours, then days (the Engine opens on last night's). */
export function lastPriceAgo(min: number): string {
  const n = min < 60 ? Math.max(1, min) : Math.floor(min / (min < 1_440 ? 60 : 1_440));
  return `Last price ${n} ${min < 60 ? 'min' : `${min < 1_440 ? 'hour' : 'day'}${n === 1 ? '' : 's'}`} ago`;
}

export const NO_PRICE: PriceState = { kind: 'none', price: null, level: null, at: null };

/** `saved` — the store's price and when it was the market's (null: never). `owners` — a viewer's alone: the price the owner's figures were
 *  sealed at, when this device knows none of its own (F2: never its own sample). */
export function priceStateOf(
  mode: 'live' | 'manual', heard: LiveTick | null, saved: { price: number; at: number | null }, owners: number | null = null,
): PriceState {
  if (mode === 'manual') return { kind: 'typed', price: saved.price, level: saved.price, at: null };
  if (heard !== null && (saved.at === null || heard.at >= saved.at)) return { kind: heard.live ? 'live' : 'heard', price: heard.price, level: heard.level, at: heard.at };
  if (saved.at !== null) return { kind: 'heard', price: saved.price, level: heard === null ? saved.price : Math.min(heard.level, saved.price), at: saved.at };
  if (owners !== null && owners > 0) return { kind: 'heard', price: owners, level: owners, at: null };
  return NO_PRICE;
}
