import { accruedCbBalance, cbSeizurePrice } from '../../simulation/cbMetrics';
import { fmtUSD, shownUsd, toCents, toLocalISO } from '../../utils/format';

/**
 * Batch 3 (CB-FIELDS) — under a Coinbase balance field, which starts from what is owed today: the day its figure was read or
 * typed ("As of Dec 3, with interest since."; the year too when it isn't this one). Null with no date: none is counted then.
 */
export function cbBalanceAsOfLine(asOf: string | null, now: Date = new Date()): string | null {
  if (!asOf) return null;
  const [y, m, d] = asOf.split('-').map(Number);
  const year = y === now.getFullYear() ? {} : { year: 'numeric' as const };
  return `As of ${new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...year })}, with interest since.`;
}

/**
 * Batch 3 (CB-FIELDS) — the figure a Coinbase balance field starts from, to the cent: what is owed today, its interest in. One read
 * or typed today is that figure as it was put in — the screens count its first day from the start (`accruedCbBalance`), so a field
 * that did too would change what was just typed, and a second Save that day would add the same interest again.
 */
export function cbFieldStart(balance: number, aprPct: number, asOf: string | null, now: Date = new Date()): number {
  return toCents(asOf !== null && asOf >= toLocalISO(now) ? balance : accruedCbBalance(balance, aprPct, asOf));
}

/** Batch 3 — where Coinbase's own figure was typed in until now (Settings, the CB Loan tab): the price the app works out, by the
 *  one per-row rule (`cbSeizurePrice`). `debtUsd` is what is owed today, interest in. Null with nothing to seize. */
export function cbLiqPriceLine(debtUsd: number, collateralBtc: number): string | null {
  const price = cbSeizurePrice({ cbDebt: debtUsd, cbCollateralBtc: collateralBtc, postLiquidation: false });
  return price === null ? null : `Liquidation price ~${fmtUSD(price)}, worked out from your balance and coins.`;
}

/** A stat card's value, its line under it and the value's colour. */
export interface CbStatCard { value: string; sub: string; color: string }

/**
 * Sweep 2b, W2 — the CB Loan tab's AUTO-LIQ PRICE and DROP TO LIQ cards, PURE (the tab renders them as they come). With
 * nothing to seize at a price, both read "—" and say why, muted — they read "$0" and "100.0%" in green before:
 *  - nothing owed — a debt under the dust floor (`shownUsd`) is not a loan, `cbSeizurePrice`'s own rule;
 *  - no collateral — a debt with nothing pledged has no seizure price (`liqPriceOf` gives 0, and 0 is not a price).
 * With a loan and coins: the seizure price through `fmtUSD`, and the price decline to it to the tenth, red under 25%,
 * orange under 40%, else green — as before.
 */
export function cbLiqCards(
  debtUsd: number, collateralBtc: number, liqPrice: number, price: number,
): { liq: CbStatCard; drop: CbStatCard } {
  if (!shownUsd(debtUsd) || !(collateralBtc > 0)) {
    const none: CbStatCard = { value: '—', sub: shownUsd(debtUsd) ? 'no collateral' : 'nothing owed', color: 'var(--text-muted)' };
    return { liq: none, drop: none };
  }
  const drop = Math.max(0, (1 - liqPrice / price) * 100);
  return {
    liq: { value: fmtUSD(liqPrice), sub: 'at 86% LLTV', color: 'var(--text-primary)' },
    drop: {
      value: `${drop.toFixed(1)}%`, sub: 'price decline needed',
      color: drop < 25 ? 'var(--red)' : drop < 40 ? 'var(--orange)' : 'var(--green)',
    },
  };
}
