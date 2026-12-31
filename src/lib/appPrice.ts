import { useStore } from '../store/useStore';
import { liveBtc } from './liveBtc';
import { priceStateOf, type PriceState } from './shownPrice';

/** The app's one price state (Batch 1b): the live feed and the store, by the one rule. The same object until something in it changes, so a screen
 *  that reads it re-renders once a price, and not at all in manual mode. `market` — as if none were typed: the big price above the figures.
 *  The store is read by name (the hub's wall, WAYS IN), and heard through its hook (`hooks/useShownPrice.ts`). */
const same = (a: PriceState, b: PriceState): boolean => a.kind === b.kind && a.price === b.price && a.level === b.level && a.at === b.at;

function state(market: boolean): PriceState {
  const typed = useStore.getState().btcPriceMode === 'manual';
  const owners = useStore.getState().viewerMode ? useStore.getState().viewerSafeSnapshot?.btcPriceAtSnapshot ?? null : null;
  // (typed, the store holds no price of the market's: the feed's last alone)
  return priceStateOf(typed && !market ? 'manual' : 'live', liveBtc.get(), { price: useStore.getState().btcPrice, at: typed ? null : useStore.getState().btcPriceUpdatedAt }, owners);
}

function keep(market: boolean): () => PriceState {
  let last: PriceState | null = null;
  return () => { const next = state(market); return last !== null && same(last, next) ? last : (last = next); };
}

export const appPrice = { get: keep(false), market: keep(true) };

/** The owner's tap on LIVE, wherever it is (Batch 1b): the plan and the loans follow the market again, from the last price heard, with that price's own time. */
export function followLive(): void {
  const m = appPrice.market();
  useStore.getState().setBtcPriceMode('live');
  if (m.price !== null && m.at !== null) useStore.getState().setBtcPrice(m.price, m.at);
}
