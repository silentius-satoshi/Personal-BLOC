import { useCallback, useEffect, useRef, useState } from 'react';
import { usePageVisibility } from './usePageVisibility';
import { CB_PLATFORM_FEE_PCT } from '../simulation/runCoinbaseLoan';

export interface MorphoRate {
  borrowApy: number | null;   // percent, MORPHO_WINDOW's average, e.g. 4.94 (null when unavailable)
}

/** W0 (BL96) — the one window the app reads, and its words: an average, so no screen calls this rate "live" or "right now". */
export const MORPHO_WINDOW = { key: '6h', words: '6-hour average', over: 'over the last 6 hours' } as const;

const REFRESH_MS = 300_000;   // slow refresh while visible — the proxy also caches 5 min; NOT a tight poll

/**
 * Pure mapping of the proxy's REST answer → the borrow APY in PERCENT: MORPHO_WINDOW's average, and no other.
 * Morpho returns a decimal fraction (e.g. 0.0494), so ×100 → 4.94. Anything but a finite number, 0 or more → null, never 0.
 */
export function parseMorphoRate(json: unknown): MorphoRate {
  const v: unknown = (json as any)?.data?.borrow_apy_averages?.[MORPHO_WINDOW.key];
  return { borrowApy: typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v * 100 : null };
}

/**
 * What this market has ACTUALLY charged, from Morpho's `historicalState` (monthly points, Oct 2024 → Sep
 * 2026). Static on purpose: these move ~0.2pt/yr, so re-fetching 24 points at runtime to recompute them
 * would be a request and a consent gate for a rounding error. Refresh by hand when it feels stale:
 * ⚠ this query stops working on 2027-01-31, when Morpho closes its GraphQL address (W0, BL96).
 *
 *   curl -s https://api.morpho.org/graphql -H 'Content-Type: application/json' \
 *     -d '{"query":"query { marketById(marketId: \"0x9103c3b4e834476c9a62ea009ba2c884ee42e94e6e314a26f04d312434191836\", chainId: 8453) { historicalState { borrowApy(options: {interval: MONTH}) { x y } } } }"}'
 *
 * ⚠ ONE CYCLE ONLY. The market opened Oct 2024, so this window covers a single crypto cycle under one
 * dollar-rate regime. It describes what HAS happened; it does not bound what can. The AdaptiveCurveIRM
 * permits up to 200% at target. Never present this as a range the rate cannot leave.
 * ⚠ `p10` excludes the first two months — market warm-up ran at 1.6–3.1% on thin utilization, which is a
 * property of a new market, not of this rate.
 */
export const MORPHO_REALIZED_APY = {
  p10: 4.1, median: 5.3, p90: 7.5, max: 9.9,
  months: 23, since: 'Oct 2024',
} as const;

/**
 * ⚠ THE SAME BAND AS THE OWNER ACTUALLY PAID IT. `MORPHO_REALIZED_APY` above is the MARKET rate off
 * Morpho's API; Coinbase adds `CB_PLATFORM_FEE_PCT` on top before billing, so the market band is NOT what
 * the loan cost. Faces must quote THIS one — quoting the raw band tells the owner their debt is 1.5
 * points cheaper than it has ever been. Derived, never hand-typed, so the two can't drift.
 */
export const CB_REALIZED_NET_APR = {
  p10:    MORPHO_REALIZED_APY.p10    + CB_PLATFORM_FEE_PCT,
  median: MORPHO_REALIZED_APY.median + CB_PLATFORM_FEE_PCT,
  p90:    MORPHO_REALIZED_APY.p90    + CB_PLATFORM_FEE_PCT,
  max:    MORPHO_REALIZED_APY.max    + CB_PLATFORM_FEE_PCT,
  months: MORPHO_REALIZED_APY.months,
  since:  MORPHO_REALIZED_APY.since,
} as const;

/**
 * ON-DEMAND twin of `useMorphoRate` — fetches ONLY when `fetchNow()` is called, never on mount and never
 * on a timer. 🔴 This is what the Almanac faces use: the Almanac's background network surface stays the
 * consented `useChainTip` alone, and this stays a thing the owner asks for. Same-origin, display-only,
 * never written to the store.
 */
export function useMorphoRateOnDemand(): {
  rate: MorphoRate; loading: boolean; error: boolean; fetched: boolean; fetchNow: () => void;
} {
  const [rate, setRate]       = useState<MorphoRate>({ borrowApy: null });
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState(false);
  const [fetched, setFetched] = useState(false);
  const inFlight = useRef(false);

  const fetchNow = useCallback(() => {
    if (inFlight.current) return;            // single-in-flight, like restoreSigner/useChainTip
    inFlight.current = true;
    setLoading(true);
    void (async () => {
      try {
        const res = await fetch('/api/morpho-rate');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const parsed = parseMorphoRate(await res.json());
        setRate(parsed);
        setError(parsed.borrowApy === null);
      } catch {
        setRate({ borrowApy: null });
        setError(true);
      } finally {
        setLoading(false);
        setFetched(true);
        inFlight.current = false;
      }
    })();
  }, []);

  return { rate, loading, error, fetched, fetchNow };
}

/**
 * Morpho's borrow APY (MORPHO_WINDOW's average) for the confirmed cbBTC/USDC Base market, via the same-origin `/api/morpho-rate`
 * proxy. Ephemeral/display-only — never written to the store (a labeled reference beside the manual CB APR).
 */
export function useMorphoRate(): { rate: MorphoRate; loading: boolean; error: boolean } {
  const isVisible = usePageVisibility();
  const [rate, setRate]       = useState<MorphoRate>({ borrowApy: null });
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState(false);

  useEffect(() => {
    if (!isVisible) return;
    let cancelled = false;

    async function fetchRate() {
      setLoading(true);
      try {
        const res = await fetch('/api/morpho-rate');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const parsed = parseMorphoRate(json);
        if (!cancelled) {
          setRate(parsed);
          setError(parsed.borrowApy === null);
        }
      } catch {
        if (!cancelled) {
          setRate({ borrowApy: null });
          setError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void fetchRate();
    const id = setInterval(() => void fetchRate(), REFRESH_MS);   // slow refresh, not a tight poll
    return () => { cancelled = true; clearInterval(id); };
  }, [isVisible]);

  return { rate, loading, error };
}
