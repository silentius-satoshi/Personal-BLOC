import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../../store/useStore';
import { selectSafetyViewInputs, type SafetyViewInputs } from '../../simulation/safetyView';
import { supportToday } from '../../simulation/powerLaw';
import { cycleLegAt } from '../../simulation/cycleModel';
import { cycleLegView } from '../Almanac/cycleClockView';
import { usePlanMonth } from '../Almanac/usePlanMonth';
import { planMoveBringsCbWithin } from '../Almanac/planMonthView';
import { breakerNext } from '../Almanac/supportPolicyInputs';
import { DEFAULT_BREAKER_REARM_MONTHS } from '../Almanac/supportPolicyView';
import { useBtcHistory } from '../../hooks/useBtcHistory';
import { useLivePrice } from '../../hooks/useLivePrice';
import { useNow } from '../../hooks/useClock';
import { useMarketPrice, usePriceState } from '../../hooks/useShownPrice';
import { todayLocalISO } from '../../utils/format';
import { buildMonthRollup } from '../Daily/calendarModel';
import { getCurrentStrategyMonth } from '../../simulation/runAdvisor';
import { planHaltOf, type EngineFacts } from './engineScene';
import type { FeedState } from './engineView';

/**
 * The Engine · Micro (BL61, step 1) — the facts, gathered where the Dashboard and THIS MONTH already gather them. READS
 * ONLY: it writes nothing of its own. (`usePlanMonth` keeps this device's breaker cache, as it does for THIS MONTH and
 * Daily; the app's one live feed keeps the store's price by its own rule — lib/liveBtc.ts, BL64.)
 *
 * - The Dashboard's inputs, exactly as `SafetyDashboard` builds them: `selectSafetyViewInputs` and today's support,
 *   keyed on the day.
 * - THIS MONTH's month: `usePlanMonth`'s run, its month 1 — Daily's `pr1`, the same expression; and whether this month's
 *   move brings Coinbase within its limit at support (`planMoveBringsCbWithin`, as SimpleModeView and Daily tell the
 *   Dashboard — v1.4). And whether the plan is at a halt (`planHaltOf`): THE MOVE's state, the breaker's fold — THIS
 *   MONTH's, fresh or this device's cache — and the month-end the fold reads next (`breakerNext`).
 * - The Cycle Clock's leg, re-read once a minute and when the app is shown again (`useNow`).
 * - The market's last hour (`useBtcHistory('1H')`, the Dashboard chart's 1H) and the live price each second
 *   (`useLivePrice({ perSecond: true })`: while the Engine is open the feed carries Coinbase's per-second channel — BL64).
 */
export function useEngineFacts(): EngineFacts {
  const todayISO = todayLocalISO();
  const support = useMemo(() => supportToday(todayISO), [todayISO]);
  const base = useStore(useShallow(selectSafetyViewInputs));
  const safety = useMemo<SafetyViewInputs>(() => ({ ...base, supportToday: support }), [base, support]);

  const pm = usePlanMonth();
  const month = pm.run.sim.rows[1] ?? pm.run.sim.last;
  const moveBringsCbWithin = planMoveBringsCbWithin(pm.run.placement);

  const seed = pm.breaker.kind === 'fresh' || pm.breaker.kind === 'cached' ? pm.breaker.seed : null;
  const halt = useMemo(
    () => planHaltOf(pm.run.placement, seed, breakerNext(seed, new Date(todayISO)), DEFAULT_BREAKER_REARM_MONTHS ?? null),
    [pm.run.placement, seed, todayISO],
  );

  const { candles } = useBtcHistory('1H');
  useLivePrice({ perSecond: true });   // (holds the per-second channel)
  const market = useMarketPrice();
  const priced = usePriceState();

  const now = useNow(60_000);
  const cycle = useMemo(() => {
    const leg = cycleLegAt(now);
    const view = cycleLegView(now);
    return leg !== null && view !== null ? { leg, view } : null;
  }, [now]);

  const livePrice = market.price;
  const liveAt = market.at;
  const feed: FeedState = priced.kind === 'typed' ? 'manual' : priced.kind === 'none' ? 'off' : priced.kind === 'heard' ? 'stale' : 'live';   // ONE state with the Dashboard's and the Journal's (Batch 1b)
  const level = priced.level;
  return useMemo(
    () => ({ safety, month, moveBringsCbWithin, halt, cycle, candles, feed, livePrice, liveAt, level }),
    [safety, month, moveBringsCbWithin, halt, cycle, candles, feed, livePrice, liveAt, level],
  );
}

/**
 * The month panel's one figure of the journal's (BL68 call 3): what is logged so far this month — THIS MONTH's "paid", the
 * Ledger's paydowns on both loans in the strategy month that holds today, gathered as THIS MONTH gathers them
 * (`PlanMonthCard`'s `buildMonthRollup(dayLog, advisorStartDate, currentMonth).streams`, its `planLedgerParts`' sum). And
 * that month, which the panel names as THIS MONTH's card does (v1.1, D9). READS ONLY.
 */
export function useEngineMonthLog(): { loggedUsd: number; month: number } {
  const dayLog = useStore((s) => s.dayLog);
  const advisorStartDate = useStore((s) => s.advisorStartDate);
  // read as THIS MONTH reads it, each draw: a new day re-draws the frame (BL64), and a new month re-reads the log
  const month = getCurrentStrategyMonth(advisorStartDate);
  return useMemo(() => {
    const streams = buildMonthRollup(dayLog, advisorStartDate, month).streams;
    return { loggedUsd: streams.paydown + streams.cbPaydown, month };
  }, [dayLog, advisorStartDate, month]);
}
