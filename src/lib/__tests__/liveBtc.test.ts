import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim, WebSocket: undefined });   // (no socket: Coinbase's price is asked for, and never truly)
});
vi.mock('../nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
import { POLL_MS, SCREEN_MS, SPOT_URL } from '../liveFeed';

/**
 * The live feed as the app wires it (`liveBtc.ts`; Batch 1b, BL103): the real feed over the real store, its two questions answered by the test. What
 * `liveFeed.test.ts` proves of the feed holds in the app only where these wires do. ⚠ SYNTHETIC figures. Each ⭐ names the edit that turns it red.
 */
const NOW = Date.UTC(2026, 9, 14, 18, 0, 5);
type Spot = number | 'refused' | 'hangs';
let spot: Spot = 'refused', site: { price: number; ago: number } | null = null, asks: string[] = [];
/** A session of its own: the module, its store and this device's copies afresh, the price as saved (`at` null: none was). */
const open = async (btcPrice: number, at: number | null, btcPriceMode: 'live' | 'manual' = 'live') => {
  vi.resetModules(); localStorage.clear();
  const { useStore } = await import('../../store/useStore'), { liveBtc } = await import('../liveBtc');
  useStore.setState({ btcPrice, btcPriceUpdatedAt: at, btcPriceMode }); liveBtc.hold(); await vi.advanceTimersByTimeAsync(0);
  return { feed: liveBtc, saved: () => { const s = useStore.getState(); return [s.btcPrice, s.btcPriceUpdatedAt, s.btcPriceMode]; } };
};
beforeEach(() => {
  vi.useFakeTimers({ now: NOW }); asks = [];
  vi.stubGlobal('fetch', async (url: string, o: { signal: AbortSignal }) => {
    asks.push(url === SPOT_URL ? 'Coinbase' : 'the site');
    if (url !== SPOT_URL) { const s = site!, last = (Date.now() - s.ago) / 1_000 - 60; return { ok: true, json: async () => [0, 1, 2].map((k) => [last - 60 * k, 1, 1, 1, s.price, 1]) }; }
    if (spot === 'hangs') return new Promise((_, no) => { o.signal?.addEventListener('abort', () => no(new Error('given up'))); });
    return { ok: spot !== 'refused', json: async () => ({ data: { amount: String(spot) } }) };
  });
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the live price, wired (Batch 1b)', () => {
  it('⭐ THE HOST CARRIES IT, wired — Coinbase refused, or leaving the question to hang: at once, or five seconds on, the app\'s own site is asked, and its close is saved at its own time', async () => {
    // mutations: the site not handed over → red; no limit on the question → red: a VPN that lets it hang leaves the price where it was; saved as of its landing → red
    site = { price: 99_000, ago: 90_000 };
    spot = 'refused'; const a = await open(98_000, NOW - 600_000);
    expect([a.feed.get()?.source, a.saved(), asks], 'THE HOST CARRIES IT, wired: refused').toEqual(['host', [99_000, NOW - 90_000, 'live'], ['Coinbase', 'the site']]);
    spot = 'hangs'; asks = []; const b = await open(98_000, NOW - 600_000);
    await vi.advanceTimersByTimeAsync(4_900); expect([b.saved()[0], asks], 'THE HOST CARRIES IT, wired: it hangs').toEqual([98_000, ['Coinbase']]);
    await vi.advanceTimersByTimeAsync(200); expect([b.saved()[0], asks], 'THE HOST CARRIES IT, wired: given up after five seconds').toEqual([99_000, ['Coinbase', 'the site']]);
  });

  it('⭐ A WILD PRICE WAITS, wired — a session\'s first price is held against the one saved; never against his own typed one, which the feed neither reads nor writes over', async () => {
    // mutations: the saved price not handed over → red; the typed one handed over → red: the market's own price waits, since his is a tenth away
    spot = 1_000_000; const a = await open(100_000, NOW - 60_000);
    expect([a.feed.get(), a.saved()[0]], 'A WILD PRICE WAITS, wired: held').toEqual([null, 100_000]);
    spot = 100_050; await vi.advanceTimersByTimeAsync(SCREEN_MS); expect([a.feed.get()?.price, a.saved()], 'A WILD PRICE WAITS, wired: the next').toEqual([100_050, [100_050, NOW + SCREEN_MS, 'live']]);
    vi.setSystemTime(NOW); spot = 100_000; const b = await open(40_000, NOW - 60_000, 'manual');
    expect([b.feed.get()?.price, b.feed.get()?.live], 'A WILD PRICE WAITS, wired: not against a typed one').toEqual([100_000, true]);
    await vi.advanceTimersByTimeAsync(10 * POLL_MS); expect(b.saved(), 'A WILD PRICE WAITS, wired: his own stays').toEqual([40_000, NOW - 60_000, 'manual']);
  });
});
