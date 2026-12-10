import { useSyncExternalStore } from 'react';
import { liveBtc } from '../lib/liveBtc';
import type { LiveTick } from '../lib/liveFeed';
import { feedStateOf, shownPriceOf } from '../lib/shownPrice';
import { useStore } from '../store/useStore';
import { useNow } from './useClock';

const NONE = (): LiveTick | null => null;
const NO_FEED = (): (() => void) => () => {};
/** The longest a browser waits between two ticks of a clock (2^31 − 1 ms, about 25 days): in effect, none. */
const NEVER_MS = 2_147_483_647;

/**
 * The price the loans' figures are drawn at off the Engine — the Dashboard's, the Journal's Safety card, Daily's trio
 * figure and Settings' goal line (BL72): the Engine's rule
 * (`lib/shownPrice.ts`) — the live price while the feed is live, else the saved price.
 *
 * It asks for no channel of its own: each price the feed already brings — each second while a LIVE strip or the Engine is
 * on screen, every 5 s otherwise. It re-renders only the component that reads it, once a price; in manual mode it hears
 * no price at all (the owner's own price stands), so a tick re-renders nothing there. A clock once a minute — live mode
 * alone, as the Engine's — tells a live price gone stale (`STALE_MS`) without one coming; in manual mode no minute
 * clock runs, though the app's show still re-reads the time (`useNow`), one re-render that changes nothing.
 */
export function useShownPrice(): number {
  const saved = useStore((s) => s.btcPrice);
  const manual = useStore((s) => s.btcPriceMode === 'manual');
  const live = useSyncExternalStore(manual ? NO_FEED : liveBtc.subscribe, manual ? NONE : liveBtc.get, NONE);
  const now = useNow(manual ? NEVER_MS : 60_000);   // manual: no minute clock (the saved price stands)
  return shownPriceOf(feedStateOf(manual ? 'manual' : 'live', live, now), live?.price ?? null, saved);
}
