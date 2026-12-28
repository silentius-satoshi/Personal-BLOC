// Same-origin proxy for the Morpho borrow rate of the confirmed cbBTC/USDC Base market.
// Hardcodes the on-chain-confirmed market (the user's loan position lives here): cbBTC collateral /
// USDC loan / 86% LLTV. Same-origin to dodge any CORS question; s-maxage to share across tabs and
// respect the API's no-SLA posture. Mirrors api/btc-candles.js.
// W0 (BL96) — Morpho closes the GraphQL address (this second's rate) on 2027-01-31. This is its REST one: AVERAGES
// over six windows, never the rate of now — no key; the app reads the 6-hour one (useMorphoRate's MORPHO_WINDOW).
const MARKET_ID = '0x9103c3b4e834476c9a62ea009ba2c884ee42e94e6e314a26f04d312434191836';
const CHAIN_ID  = 8453; // Base

export default async function handler(req, res) {
  try {
    const r = await fetch(`https://api.morpho.org/v0/blue/markets/${CHAIN_ID}:${MARKET_ID}/apy-averages`);
    if (!r.ok) {
      res.status(502).json({ error: `Upstream ${r.status}` });
      return;
    }
    const data = await r.json();
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate'); // 5-min cache; the rate drifts slowly
    res.json(data);   // { data: { borrow_apy_averages: { "6h", "24h", "7d", "30d", "90d", "1y" }, supply_apy_averages, … } } — verbatim
  } catch {
    res.status(500).json({ error: 'Proxy error' });
  }
}
