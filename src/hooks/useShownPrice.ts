import { useSyncExternalStore } from 'react';
import { useStore } from '../store/useStore';
import { appPrice } from '../lib/appPrice';
import { liveBtc } from '../lib/liveBtc';
import type { PriceKind, PriceState } from '../lib/shownPrice';
import { crashDayNow, justBackNow } from '../components/Tools/crashDayNow';

/** Read again at a price from the feed and at a change in the store; drawn again only where the answer differs. */
function useAnswer<T>(read: () => T): T {
  useStore(read);
  return useSyncExternalStore(liveBtc.subscribe, read, read);
}

/** The price the loans are drawn at, and what is said of it (`lib/shownPrice.ts`; Batch 1b). It re-renders only the component that reads it, once a
 *  price; in manual mode not at all. It asks for no channel of its own, and keeps no clock: the feed says when its last price is no longer live. */
export const usePriceState = (): PriceState => useAnswer(appPrice.get);
/** …as if none were typed: the big price above the figures. */
export const useMarketPrice = (): PriceState => useAnswer(appPrice.market);
/** The number alone. Null: none known, and nothing is drawn from it. */
export const useShownPrice = (): number | null => usePriceState().price;
/** What kind it is, alone: a word that says whether it is live is drawn again when that changes, never on a price. */
export const usePriceKind = (): PriceKind => useAnswer(() => appPrice.get().kind);
/** The levels' price on a tab that stands on the saved price (CB Loan, the Advisor): the lower of the two, so neither is safer than the price it shows, nor than the
 *  crash day over it. */
export const useTabLevelPrice = (): number => useAnswer(() => Math.min(appPrice.get().level ?? Infinity, useStore.getState().btcPrice));
/** A crash day (D13), by the price the levels are judged at: one answer for every screen. It re-renders its reader when the answer changes, never on a price. */
export const useCrashDay = (): boolean => useAnswer(crashDayNow);
/** …where BTC is just back above the trigger, and the day holds. */
export const useJustBack = (): boolean => useAnswer(justBackNow);
