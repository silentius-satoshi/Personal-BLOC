import { describe, it, expect, beforeEach } from 'vitest';
import { useStore } from '../useStore';
import type { DayEvent } from '../../simulation/types';

/**
 * Hardening 2 — dayLogSlice.ts's GAP from Hardening 1's mutation hunt (Claude outputs/hardening-1/survivors-HY.json).
 * The real store, signed out (no publish), as dailyModeStore.test.ts drives it. Round synthetic figures.
 */
beforeEach(() => {
  useStore.setState({
    monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {}, recordsDirty: false,
    isAuthenticated: false, nostrSigner: null, nostrPubkey: '',
    hasCbLoan: true, cbLoanBalance: 10_000, cbLoanBalanceAsOf: null, cbAprPct: 0, cbCollateralBtc: 1, btcPrice: 100_000,
    cbLtvTriggerPct: 75,
  } as never);
});
const lastReading = () => {
  const log = useStore.getState().dayLog;
  return (log[log.length - 1] as Extract<DayEvent, { kind: 'balanceReading' }>).reading;
};

describe('Hardening 2 — dayLogSlice', () => {
  it('HY-16 · general.md "`cbLiquidationPrice`" — a Coinbase balance saved from the Safety card carries no liquidation price, whatever price is stored', () => {
    // Before batch 3 a stored price rode the reading, and the calendar and the backup kept it.
    for (const stored of [0, 60_000]) {
      useStore.setState({ cbLiquidationPrice: stored } as never);
      useStore.getState().emitBalanceReading({ cbBal: 10_000 });
      expect(lastReading().cbBal, `HY-16 premise: the reading states the balance (${stored})`).toBe(10_000);
      expect('cbLiqPrice' in lastReading(), `HY-16 no price rides it (${stored})`).toBe(false);
    }
  });
});
