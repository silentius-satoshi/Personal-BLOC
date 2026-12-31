import { useMemo, useState } from 'react';
import { AreaChart, Area, XAxis, YAxis, ResponsiveContainer, Tooltip } from 'recharts';
import { useBtcHistory, type ChartRange } from '../../hooks/useBtcHistory';
import { useCountTo } from '../../hooks/useCountTo';
import { useMarketPrice } from '../../hooks/useShownPrice';
import { MOTION_NOTE, useReducedMotion } from '../../hooks/useReducedMotion';
import { useTickFlash } from '../../hooks/useTickFlash';
import { HISTORY_FRESH_MS, asOfLabel } from '../../lib/btcCandlesCache';
import { priceWord } from '../../lib/shownPrice';
import { withLivePoint } from '../../lib/liveFeed';
import { lineChangePct } from '../../lib/priceMove';
import { fmtUSD } from '../../utils/format';
import { LiveStrip } from './LiveStrip';
import { LIVE_PILL, stripTone } from './liveStripView';
import styles from './PriceChart.module.css';

/** What the chart shows: the live strip (BL65), or a range of the history. */
type ChartView = typeof LIVE_PILL | ChartRange;
const VIEWS: ChartView[] = [LIVE_PILL, '1H', '1D', '1W'];
/** The headline's change on LIVE stays the day's: the strip shows minutes, the figure beside the price a day. */
const LIVE_HEADLINE_RANGE: ChartRange = '1D';

function fmtTime(t: number, range: ChartRange): string {
  const d = new Date(t);
  return range === '1W'
    ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** `money` prints the price — the counting one too — and its tooltip: whole dollars, everywhere the chart stands (BL72,
 *  the owner's look of 2026-12-09: the Journal's to the cent no more — "to conform to the other btc price ticker"; the
 *  Safety card on THIS MONTH and Daily passed `fmtUSDCents` from Run 2.1, BL19, until then). The prop stays for a caller
 *  that ever needs another.
 *
 *  `hero` (BL72): the Dashboard's price — every viewer's home and the owner's preview of it, one component — is drawn
 *  bigger than the Engine's, as Strike's is ("there is more space above it"); the Journal's stays the Engine's, figure for
 *  figure (BL71).
 *
 *  5e (F12): the history is drawn at once from this device's copy. Once it is more than 5 minutes old (`asOf`), it is
 *  drawn muted on its ranges, with its own time on it ("chart as of 1:40 PM"), until a fresh one lands.
 *
 *  Batch 1b — the headline is the app's one price (`useMarketPrice`), and under it stands the day's change while that is live, else
 *  its time ("as of 2:05 PM"): on a phone a line of its own, kept whatever it says, so nothing on the page moves as "live" ends.
 *
 *  The live price (BL64): its last point, and the headline, follow the app's live feed — a price every 5 s — drawn after
 *  the history's last candle while the history is fresh. Only this chart re-renders on a tick.
 *
 *  LIVE (BL65): the chart opens on the live strip (`LiveStrip` — the Engine's tape, the market's price second by second),
 *  its pill before 1H · 1D · 1W, wherever the chart stands. The headline is unchanged there: the price, and the day's
 *  change "(1D)". */
export function PriceChart({ money = fmtUSD, hero = false }: { money?: (n: number) => string; hero?: boolean } = {}) {
  const [view, setView] = useState<ChartView>(LIVE_PILL);
  const range: ChartRange = view === LIVE_PILL ? LIVE_HEADLINE_RANGE : view;
  const { candles, loading, error, asOf } = useBtcHistory(range);
  // Batch 1b — ONE PRICE: the big one is the price the figures under it are drawn at (the market's, where the owner typed his own), whatever
  // the history holds, and says when it isn't live. The history is the line behind it, and says its own time where it is old.
  const market = useMarketPrice();
  const series = useMemo(() => withLivePoint(candles, market.price !== null && market.at !== null ? { price: market.price, at: market.at } : null, asOf === null), [candles, market, asOf]);

  const hasData  = series.length >= 2;
  const last     = market.price ?? (hasData ? series[series.length - 1].price : null);
  const shown    = useCountTo(last);
  // BL71 — the headline is the Engine's price, figure for figure: it flashes the way it moved, a moment, from one live
  // price to the next — the Engine's own rule (`useTickFlash`) — while the figure shown is the feed's price (the line's
  // last point after a fresh history, `withLivePoint`) and motion is allowed. A figure that changes any other way — this
  // device's old copy handing over to the live history, a range tapped, a close newer than the last price — counts
  // there, as it always did, and never flashes: it is "no figure" to the flash (v1.1).
  const reducedMotion = useReducedMotion();
  const isTick   = market.kind === 'live';
  const flash    = useTickFlash(isTick ? last : null, !reducedMotion);
  const priceTone = flash === 'up' ? styles.up : flash === 'down' ? styles.down : '';
  // Prices come: live ones, or where Coinbase is blocked one a minute from the app's own site. LIVE is never drawn grey then for the history behind
  // it (the owner's phone behind a VPN, 2026-12-13), nor is the big price.
  const coming   = market.kind === 'live' || (market.kind === 'heard' && market.at !== null && Date.now() - market.at <= HISTORY_FRESH_MS);
  // the Engine's price bar reads the same expression for its 24-hour pill (BL67)
  const changePct = lineChangePct(asOf === null || !coming ? series : withLivePoint(candles, { price: last ?? 0, at: market.at ?? 0 }, true)) ?? 0;
  const up       = changePct >= 0;
  const old      = asOf !== null && (view !== LIVE_PILL || !coming);
  const color    = old ? 'var(--text-muted)' : up ? 'var(--green)' : 'var(--red)';

  // under the price: its time, where it isn't live (with none ever heard it is the history's last close, and its time) — else the day's change
  const time = market.kind === 'heard' ? priceWord(market, Date.now()) : market.kind === 'none' && asOf !== null ? asOfLabel(asOf, Date.now()) : null;

  return (
    <div className={`${styles.wrap} ${old && !coming ? styles.old : ''}`} data-old={old ? 'true' : 'false'}>
      <div className={styles.head}>
        <div className={styles.readout}>
          {last !== null ? (
            <span className={`${styles.price} ${hero ? styles.hero : ''} ${priceTone}`} data-price="">{money(shown ?? last)}</span>
          ) : (
            <span className={`${styles.price} ${hero ? styles.hero : ''}`}>BTC</span>
          )}
          <span className={styles.word} style={{ color: time === null ? color : undefined }} data-price-word="">
            {time ?? (hasData && asOf === null && `${up ? '+' : ''}${changePct.toFixed(2)}% (${range})`)}
          </span>
        </div>
        <div className={styles.pills}>
          {VIEWS.map((v) => (
            <button
              key={v}
              className={`${styles.pill} ${v === view ? styles.pillActive : ''}`}
              aria-pressed={v === view}
              onClick={() => setView(v)}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.chartArea}>
        {view !== LIVE_PILL && hasData && asOf !== null && <span className={styles.chartAsOf}>chart {asOfLabel(asOf, Date.now())}</span>}
        {view === LIVE_PILL ? (
          <LiveStrip money={money} tone={stripTone(old, up)} />
        ) : hasData ? (
          <ResponsiveContainer width="100%" height={120}>
            <AreaChart data={series} margin={{ top: asOf === null ? 4 : 20, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%"   stopColor={color} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="t" hide />
              <YAxis hide domain={[(min: number) => min * 0.999, (max: number) => max * 1.001]} />
              <Tooltip
                contentStyle={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  fontSize: '11px',
                }}
                labelFormatter={(t: number) => fmtTime(t, range)}
                formatter={(value: number) => [money(value), 'BTC']}
              />
              <Area
                type="monotone"
                dataKey="price"
                stroke={color}
                strokeWidth={2}
                fill="url(#priceFill)"
                dot={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className={styles.placeholder}>
            {error ? "Can't reach the price history right now. Your loan figures don't use it." : loading ? 'loading…' : '—'}
          </div>
        )}
      </div>
      {view === LIVE_PILL && reducedMotion && <p className={styles.motion} data-motion-note="">{MOTION_NOTE}</p>}
    </div>
  );
}
