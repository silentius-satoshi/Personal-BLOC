import { useMemo, useSyncExternalStore } from 'react';
import { liveBtc } from '../lib/liveBtc';

interface BtcPriceState {
  livePrice:   number | null;
  lastUpdated: Date   | null;
}

/**
 * The live price at its old cadence — about every 10 s — for the Mining tab, which reads it as before (full mode's badges say
 * the app's one price state since Batch 1b: `ui/PriceBadge.tsx`). It comes from the app's one live feed (lib/liveBtc.ts, BL64)
 * instead of a poll per screen, and it no longer writes the store: the saved price is written there, by the rule it always had.
 */
export function useBtcPrice(): BtcPriceState & { isStale: boolean } {
  const tick = useSyncExternalStore(liveBtc.subscribeSlow, liveBtc.getSlow, () => null);

  const lastUpdated = useMemo(() => (tick === null ? null : new Date(tick.at)), [tick]);
  const isStale = tick === null || !tick.live;   // Batch 1b (A5-1) — the feed says when its last price is no longer live; none heard is none live

  return { livePrice: tick?.price ?? null, lastUpdated, isStale };
}
