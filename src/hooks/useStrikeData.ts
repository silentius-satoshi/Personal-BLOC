import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { usePageVisibility } from './usePageVisibility';
import { getProxyAuthHeader } from '../lib/nostr/proxyAuth';

const POLL_INTERVAL_MS = 60_000;

// "No Strike key configured" is a property of the DEPLOYMENT, not the user — so this lives at module scope,
// not in the Zustand store. Once a 503 confirms it, every subsequent poll in this session is a wasted signing
// + fetch round-trip; skip them. A reload re-probes once (the deployment could change).
let strikeProxyUnconfigured = false;

/** …in our own proxy's words (`api/strike-*.js`). A 503 without them is the host's own outage, asked again the next minute (Batch 1b, §4.10). */
const noKey = async (res: Response): Promise<boolean> =>
  res.status === 503 && ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error === 'Strike API not configured';

/** `enabled` gates the fetch on the authenticated OWNER (AppShell passes `isAuthenticated && isOwner`) —
 *  an un-authenticated visitor or a non-owner key never triggers the Strike proxy. */
export function useStrikeData(enabled: boolean): void {
  const setStrikeUsdBalance   = useStore((s) => s.setStrikeUsdBalance);
  const setStrikeBtcAvailable = useStore((s) => s.setStrikeBtcAvailable);
  const setStrikeRate         = useStore((s) => s.setStrikeRate);
  const setStrikeApiConnected = useStore((s) => s.setStrikeApiConnected);
  const setStrikeLastFetched  = useStore((s) => s.setStrikeLastFetched);
  const isVisible = usePageVisibility();

  // Sweep 3 (A5-8) — the guard is a GETTER, read after every await: passed as a boolean it was copied at the call, so an
  // effect torn down mid-request (the page hidden, the owner turned viewer) never reached it, and a late answer still
  // wrote the Strike fields.
  const fetchAll = async (isActive: () => boolean = () => true) => {
      if (strikeProxyUnconfigured) return;
      // NIP-98: each request is signed with the owner's Nostr key (Authorization: Nostr <base64>) — no bundle
      // secret. The owner-gate (enabled) means the signer is normally present; bail safely if it isn't.
      const signer = useStore.getState().nostrSigner;
      if (!signer) return;
      const balancesUrl = `${window.location.origin}/api/strike-balances`;
      const ratesUrl    = `${window.location.origin}/api/strike-rates`;
      try {
        const [balanceAuth, rateAuth] = await Promise.all([
          getProxyAuthHeader(balancesUrl, 'GET', signer),
          getProxyAuthHeader(ratesUrl,    'GET', signer),
        ]);
        const [balanceRes, rateRes] = await Promise.all([
          fetch(balancesUrl, { headers: { Authorization: balanceAuth } }),
          fetch(ratesUrl,    { headers: { Authorization: rateAuth } }),
        ]);

        // No key on this deployment (Strike's own failure is a 502 — BL96). Silent, no error state; and not connected
        if (await noKey(balanceRes) || await noKey(rateRes)) {
          if (!isActive()) return;
          strikeProxyUnconfigured = true;
          setStrikeApiConnected(false);
          return;
        }

        if (!isActive()) return;
        if (!balanceRes.ok || !rateRes.ok) {
          setStrikeApiConnected(false);
          return;
        }

        const balanceData: any[] = await balanceRes.json();
        const rateData: any[]    = await rateRes.json();

        const usdEntry   = balanceData.find((b: any) => b.currency === 'USD');
        const usdBalance = usdEntry
          ? parseFloat(usdEntry.current?.amount ?? usdEntry.current ?? '0')
          : null;

        // dry powder — spendable (NOT collateral; Strike's API exposes no pledged field)
        const btcEntry     = balanceData.find((b: any) => b.currency === 'BTC');
        const btcAvailable = btcEntry
          ? parseFloat(btcEntry.available?.amount ?? btcEntry.available ?? '0')
          : null;

        // rates/ticker returns an array — find the BTC→USD pair
        const rateEntry  = Array.isArray(rateData)
          ? rateData.find((r: any) => r.sourceCurrency === 'BTC' && r.targetCurrency === 'USD')
          : rateData;
        const strikeRate = rateEntry?.amount ? parseFloat(rateEntry.amount) : null;

        if (!isActive()) return;
        setStrikeUsdBalance(usdBalance);
        setStrikeBtcAvailable(btcAvailable);
        setStrikeRate(strikeRate);
        setStrikeApiConnected(true);
        setStrikeLastFetched(Date.now());
      } catch {
        if (!isActive()) return;
        setStrikeApiConnected(false);
      }
  };

  useEffect(() => {
    if (!isVisible || !enabled) return;   // owner-only — no fetch/poll for non-owner or un-authenticated
    let active = true;
    const guardedFetch = async () => {
      await fetchAll(() => active);   // the effect's own flag, read live — the cleanup below sets it false
    };
    guardedFetch();
    const interval = setInterval(guardedFetch, POLL_INTERVAL_MS);
    return () => { active = false; clearInterval(interval); };
  }, [isVisible, enabled]);
}
