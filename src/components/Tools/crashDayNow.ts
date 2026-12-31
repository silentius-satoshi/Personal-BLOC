import { accruedCbBalance } from '../../simulation/cbMetrics';
import { useStore } from '../../store/useStore';
import { appPrice } from '../../lib/appPrice';
import { isCrashDay } from './crashPlaybookView';

const crashAt = (price: number): boolean => {
  const hasCbLoan = useStore.getState().hasCbLoan;
  return hasCbLoan && isCrashDay({
    hasCbLoan, cbDebt: accruedCbBalance(useStore.getState().cbLoanBalance, useStore.getState().cbAprPct, useStore.getState().cbLoanBalanceAsOf),
    cbCollateralBtc: useStore.getState().cbCollateralBtc, price, triggerPct: useStore.getState().cbLtvTriggerPct,
  });
};

/** `isCrashDay` as things stand (Batch 1b, F10): THIS MONTH, Daily, the CB Loan tab and the Emergency Console ask it here, by the price the Safety
 *  card's levels are judged at. With no price known there is no saying. */
export function crashDayNow(): boolean {
  const { level } = appPrice.get();
  return level !== null && crashAt(level);
}

/** …and BTC is back above the trigger, though not yet clear of it: by the newest price and by the saved one a tab shows, so the line that says so never stands
 *  beside an LTV past the trigger. */
export function justBackNow(): boolean {
  return crashDayNow() && !crashAt(Math.min(appPrice.get().price ?? 0, useStore.getState().btcPrice));
}
