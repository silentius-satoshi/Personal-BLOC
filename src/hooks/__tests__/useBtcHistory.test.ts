import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ visible: true }));
vi.mock('react', async (actual) => (await import('./reactByHand')).byHand(await actual()));
vi.mock('../usePageVisibility', () => ({ usePageVisibility: () => h.visible }));

import { hostClose, parseCandles, RANGE_CFG, useBtcHistory, type ChartRange } from '../useBtcHistory';
import { resetCandlesCache, writeHistory } from '../../lib/btcCandlesCache';
import { createLiveFeed } from '../../lib/liveFeed';
import { mount } from './reactByHand';

// Coinbase candles: [time(s), low, high, open, close, volume], returned NEWEST-FIRST.
const rows: number[][] = [
  [1700000180, 60, 70, 62, 68, 1.2],   // newest
  [1700000120, 59, 69, 61, 66, 1.0],
  [1700000060, 58, 68, 60, 64, 0.9],
  [1700000000, 57, 67, 59, 62, 0.8],   // oldest
];

describe('parseCandles', () => {
  it('sorts ascending by time, maps close (index 4), converts s → ms', () => {
    const out = parseCandles(rows, 10);
    expect(out.map((c) => c.t)).toEqual([
      1700000000000, 1700000060000, 1700000120000, 1700000180000,
    ]);
    expect(out.map((c) => c.price)).toEqual([62, 64, 66, 68]);   // close, ascending
    expect(out[0].t).toBe(rows[3][0] * 1000);
  });

  it('keeps only the newest `count` (after ascending sort)', () => {
    const out = parseCandles(rows, 2);
    expect(out).toHaveLength(2);
    expect(out.map((c) => c.price)).toEqual([66, 68]);   // the two most-recent closes
  });

  it('returns [] for empty/non-array input', () => {
    expect(parseCandles([], 10)).toEqual([]);
    expect(parseCandles(undefined as unknown as number[][], 10)).toEqual([]);
  });

  it('returns all rows when fewer than count, and filters malformed rows', () => {
    const out = parseCandles([[1700000000, 1, 2, 3, 50], [1, 2] as number[]], 10);
    expect(out).toHaveLength(1);
    expect(out[0].price).toBe(50);
  });
});

describe('RANGE_CFG', () => {
  it('maps each range to a ≤300 granularity/count window', () => {
    expect(RANGE_CFG['1H']).toEqual({ granularity: 60,   count: 60  });
    expect(RANGE_CFG['1D']).toEqual({ granularity: 900,  count: 96  });
    expect(RANGE_CFG['1W']).toEqual({ granularity: 3600, count: 168 });
    for (const k of ['1H', '1D', '1W'] as const) {
      expect(RANGE_CFG[k].count).toBeLessThanOrEqual(300);
    }
  });
});

describe('useBtcHistory — when it asks (BL96)', () => {
  const T = 1_780_000_000_000; let asked: number[] = [], from = 0;
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(T); h.visible = true; resetCandlesCache(null);
    vi.stubGlobal('fetch', async () => { asked.push((Date.now() - from) / 1000); const s = Math.floor(Date.now() / 60_000) * 60; return { ok: true, json: async () => [[s, 1, 1, 1, 50_100, 1], [s - 60, 1, 1, 1, 50_000, 1]] }; });
  });
  afterEach(() => { resetCandlesCache(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  /** This device's copy of a range (the last hour, unless said): landed `ago` ms ago, its last candle closing `closes` ms after that. */
  const copy = (ago: number, closes = 30_000, range: ChartRange = '1H') => { const each = RANGE_CFG[range].granularity * 1000, at = Date.now() - ago, t = at + closes - each; return writeHistory(range, [{ t: t - each, price: 50_000 }, { t, price: 50_100 }], at, each, at); };
  const open = (range: ChartRange = '1H') => { asked = []; from = Date.now(); return mount(() => useBtcHistory(range)); };
  const asks = async (held: () => unknown, range?: ChartRange) => { resetCandlesCache(null); held(); const chart = open(range); await vi.advanceTimersByTimeAsync(130_000); chart.unmount(); return asked; };

  it('⭐ NO ASK WHILE FRESH — a copy of this range under a minute old is not asked for as the chart comes up: the first ask falls as it turns a minute old, then one a minute; its age is its last candle\'s if that closed before it landed. So for each range. An older one, none, one that can\'t be drawn, or another range\'s: at once', async () => {
    // mutations: asked for as it comes up → red: every screen swap, every range tapped, asks again for what it has; never asked for at the minute → red; its age by its landing alone → red; a copy that can't be drawn waited out → red; the last hour's alone waited for, or every range's age by a one-minute candle → red
    for (const range of ['1H', '1D', '1W'] as const) expect(await asks(() => copy(20_000, 30_000, range), range), `NO ASK WHILE FRESH ${range}`).toEqual([40, 100]);
    expect(await asks(() => copy(0, -50_000)), 'NO ASK WHILE FRESH its last candle').toEqual([10, 70, 130]);
    for (const [how, held] of Object.entries({ 'a minute old': () => copy(60_000), 'an old one': () => copy(600_000), 'none': () => {}, 'from the future': () => copy(-600_000) })) expect(await asks(held), `NO ASK WHILE FRESH ${how}`).toEqual([0, 60, 120]);
    expect(await asks(() => copy(20_000), '1D'), 'NO ASK WHILE FRESH another range\'s').toEqual([0, 60, 120]);
  });

  it('⭐ NO ASK WHILE FRESH, meanwhile — the copy is drawn, with nothing loading; gone before its first ask, the chart asks nothing', async () => {
    // mutation: the wait not called off → red: a chart no longer there asks
    copy(20_000); const chart = open(); await vi.advanceTimersByTimeAsync(1_000);
    expect([chart.now().candles.length, chart.now().loading, chart.now().error, asked.length], 'NO ASK WHILE FRESH drawn').toEqual([2, false, false, 0]);
    chart.unmount(); await vi.advanceTimersByTimeAsync(130_000); expect(asked, 'NO ASK WHILE FRESH gone').toEqual([]);
  });

  it('⭐ NO ASK WHILE FRESH, another range tapped — with no copy of that one it is asked for at once, and the chart says it is loading; the first one tapped again before the answer is there: drawn, and nothing loading, though its own ask is still to come', async () => {
    // mutations: a range tapped on a chart that is up never asked for → red; the request given up leaves the chart loading → red: until the next ask, a minute off, though it is all there
    copy(20_000); let range: ChartRange = '1H'; asked = []; from = Date.now(); const chart = mount(() => useBtcHistory(range)), state = () => [chart.now().candles.length, chart.now().loading, chart.now().error];
    vi.stubGlobal('fetch', () => { asked.push((Date.now() - from) / 1000); return new Promise(() => {}); });   // (a line that is slow)
    const tap = async (r: ChartRange) => { range = r; chart.draw(); await vi.advanceTimersByTimeAsync(1_000); return state(); };
    await vi.advanceTimersByTimeAsync(5_000); const day = await tap('1D'), hour = await tap('1H'); chart.unmount();
    expect([day, hour, asked], 'NO ASK WHILE FRESH another range tapped').toEqual([[0, true, false], [2, false, false], [5]]);
  });
});

describe('hostClose — the app\'s own site, asked for a price (Batch 1b)', () => {
  const T = 1_780_000_025_000, MIN = 60_000;   // five seconds into a minute
  let asks = 0;
  /** The site, as it answers at any moment: the last minutes' closes, `of(0)` the minute under way, `of(1)` the one before it. */
  const site = (of: (back: number) => number, count = 60): void => {
    vi.stubGlobal('fetch', async () => { asks++; const s = Math.floor(Date.now() / MIN) * 60; return { ok: true, json: async () => Array.from({ length: count }, (_, k) => [s - 60 * k, 1, 1, 1, of(k), 1]) }; });
  };
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T); resetCandlesCache(null); asks = 0; });
  afterEach(() => { resetCandlesCache(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('⭐ THE SITE\'S WILD CLOSE, which one counts — the last, where the one before it agrees (within 10%). Where they don\'t: the one of the two that agrees with the close before them, the newer if both do. Neither, or no third close: none', async () => {
    // mutations: the earlier of the two taken unasked (the core) → red: a minute on, the wild one IS the earlier; the older where both agree → red; one with no third close to ask → red; the other's time on it → red
    const newest = async (closes: number[]): Promise<unknown> => { resetCandlesCache(null); site((k) => closes[closes.length - 1 - k], closes.length); const h = await hostClose(); return h && [h.price, (h.at - Math.floor(T / MIN) * MIN) / 1000]; };   // (seconds from the minute under way)
    expect(await newest([100_000, 100_010, 100_020]), 'THE SITE\'S WILD CLOSE none: the last, landed just now').toEqual([100_020, 5]);
    expect(await newest([100_000, 100_010, 1_000_000]), 'THE SITE\'S WILD CLOSE the last is wild: the one before it, as its minute closed').toEqual([100_010, 0]);
    expect(await newest([100_000, 1_000_000, 100_020]), 'THE SITE\'S WILD CLOSE a minute on').toEqual([100_020, 5]);
    expect(await newest([1_000_000, 100_020, 100_030]), 'THE SITE\'S WILD CLOSE two on').toEqual([100_030, 5]);
    expect(await newest([100_000, 100_000, 10_000]), 'THE SITE\'S WILD CLOSE a tenth').toEqual([100_000, 0]);
    expect(await newest([100_000, 100_000, 85_000]), 'THE SITE\'S WILD CLOSE a real fall of 15% waits a minute').toEqual([100_000, 0]);
    expect(await newest([100_000, 85_000, 84_900]), 'THE SITE\'S WILD CLOSE …and is believed').toEqual([84_900, 5]);
    expect(await newest([100_000, 92_000, 108_000]), 'THE SITE\'S WILD CLOSE both agree with the third: the newer').toEqual([108_000, 5]);
    expect(await newest([100_000, 10_000, 1_000_000]), 'THE SITE\'S WILD CLOSE neither does').toBeNull();
    expect(await newest([1_000_000, 100_020]), 'THE SITE\'S WILD CLOSE no third close').toBeNull();
    expect(await newest([100_000, 100_020]), 'THE SITE\'S WILD CLOSE two that agree need none').toEqual([100_020, 5]);
  });

  it('⭐ THE SITE\'S WILD CLOSE, on the screen — one close ten times too high, Coinbase answering neither way: never shown, never saved, the minute it comes and the next; the price goes on', async () => {
    // mutation: the earlier of the two taken unasked (the core) → red: 1,000,000 on the screen, and saved, for the minute after
    const wild = Math.floor(T / MIN) + 3;   // the minute that closes at ten times the market's price
    site((k) => (Math.floor(Date.now() / MIN) - k === wild ? 1_000_000 : 100_000));
    const saved: number[] = [], shown: number[] = [];
    const feed = createLiveFeed({
      openSocket: null, fetchSpot: async () => null, fetchHost: hostClose, now: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (id) => clearTimeout(id as number),
      isVisible: () => true, onVisibility: () => () => {}, priceMode: () => 'live', savePrice: (p) => { saved.push(p); },
    });
    const stop = feed.subscribe(() => { shown.push(feed.get()!.price); });
    await vi.advanceTimersByTimeAsync(8 * MIN); stop();
    expect([[...new Set(shown)], [...new Set(saved)]], 'THE SITE\'S WILD CLOSE never shown, never saved').toEqual([[100_000], [100_000]]);
    expect(Date.now() - feed.get()!.at, 'THE SITE\'S WILD CLOSE the price goes on').toBeLessThan(2 * MIN);
    expect(asks, 'THE SITE\'S WILD CLOSE the site asked once a minute').toBeLessThanOrEqual(9);
  });
});
