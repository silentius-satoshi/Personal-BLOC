import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const feed = vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
  return { tick: null as null | { price: number; at: number; source: 'socket' | 'poll' | 'host'; live: boolean; level: number } };
});
vi.mock('../liveBtc', () => ({ liveBtc: { get: () => feed.tick } }));
vi.mock('../nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
import { useStore } from '../../store/useStore';
import { crashDayNow, justBackNow } from '../../components/Tools/crashDayNow';
import { JUST_BACK_LINE, isCrashDay } from '../../components/Tools/crashPlaybookView';
import { appPrice, followLive } from '../appPrice';
import { CLEAR_RISE, levelAfter } from '../liveFeed';

/**
 * The app's one price state over the real store (Batch 1b, BL103), the feed saying what the test tells it. ⚠ SYNTHETIC figures (the
 * repo is public): $70,000 on 1 ₿ at Coinbase, so a 70% trigger stands at $100,000. Each ⭐ names the edit that turns it red.
 */
const NOW = new Date(2026, 9, 14, 14, 5).getTime();
const START = { ...useStore.getState() };
const heard = (price: number, ago = 1_000, level = price, live = true): void => { feed.tick = { price, level, at: Date.now() - ago, source: 'socket', live }; };
const store = () => { const { btcPrice, btcPriceUpdatedAt, btcPriceMode } = useStore.getState(); return { price: btcPrice, at: btcPriceUpdatedAt, mode: btcPriceMode }; };
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); feed.tick = null;
  useStore.setState({ ...START, hasCbLoan: true, cbLoanBalance: 70_000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, cbLtvTriggerPct: 70, btcPrice: 95_000, btcPriceUpdatedAt: null, btcPriceMode: 'live' }, true);
});
afterEach(() => { vi.useRealTimers(); });

describe('the app\'s one price (Batch 1b)', () => {
  it('⭐ KEEPS ITS TIME — a price saved carries the time it was the market\'s, and a tap on LIVE takes the last one heard with its own; typed, it is dated as it is typed', () => {
    // mutations: every price dated as it lands → red (a close two minutes old "as of" now; last night's after a tap on LIVE this morning)
    useStore.getState().setBtcPrice(99_000, NOW - 120_000);
    expect(store(), 'KEEPS ITS TIME a close two minutes old').toEqual({ price: 99_000, at: NOW - 120_000, mode: 'live' });
    expect(appPrice.get(), 'KEEPS ITS TIME …said so').toEqual({ kind: 'heard', price: 99_000, level: 99_000, at: NOW - 120_000 });
    heard(101_000, 40_000, 100_500, false); followLive();
    expect(store(), 'KEEPS ITS TIME a tap on LIVE').toEqual({ price: 101_000, at: NOW - 40_000, mode: 'live' });
    expect(appPrice.get(), 'KEEPS ITS TIME …its level too').toEqual({ kind: 'heard', price: 101_000, level: 100_500, at: NOW - 40_000 });
    useStore.getState().setBtcPrice(102_000); expect(store().at, 'KEEPS ITS TIME one given none').toBe(NOW);
  });

  it('⭐ TYPED IS NOT HEARD — his own price stands till his own tap, is never said to be the market\'s, and back on live it has no time: the last one heard takes its place, or none', () => {
    const type = (price: number): void => { useStore.getState().setBtcPrice(price); useStore.getState().setBtcPriceMode('manual'); };   // (as a panel's field does)
    heard(100_000); type(80_000);
    expect(appPrice.get(), 'TYPED IS NOT HEARD the loans\'').toEqual({ kind: 'typed', price: 80_000, level: 80_000, at: null });
    expect(appPrice.market(), 'TYPED IS NOT HEARD the big price stays the market\'s').toMatchObject({ kind: 'live', price: 100_000 });
    for (const p of [101_000, 60_000, 140_000]) { heard(p); expect(appPrice.get().price, 'TYPED IS NOT HEARD no price takes it away').toBe(80_000); }
    // nothing heard since: the big price has none to show, never the typed one. Mutation: the store's price taken for the market's while typed → red
    feed.tick = null; expect(appPrice.market().kind, 'TYPED IS NOT HEARD never the market\'s').toBe('none');
    // back on live with none heard: it was never the market's, so there is none. Mutation: its typing's time kept → red: "as of 2:05 PM" over a price nobody quoted
    followLive(); expect([store(), appPrice.get().kind], 'TYPED IS NOT HEARD taken back, none heard').toEqual([{ price: 80_000, at: null, mode: 'live' }, 'none']);
    useStore.getState().setBtcPriceMode('live'); type(80_000); heard(100_000, 5_000, 100_000, false); followLive();
    expect([store(), appPrice.get().kind], 'TYPED IS NOT HEARD taken back, one heard').toEqual([{ price: 100_000, at: NOW - 5_000, mode: 'live' }, 'heard']);
    // a price already the market's keeps its time when LIVE is set again. Mutation: the time cleared whatever the mode was → red
    useStore.getState().setBtcPriceMode('live'); expect(store().at, 'TYPED IS NOT HEARD live already').toBe(NOW - 5_000);
  });

  it('⭐ ONE CRASH DAY — asked in one place, by the price the levels are judged at: it holds until BTC is 1.5% clear of its low, and says so where BTC is just back above the trigger', () => {
    let level = 101_000; const at = (price: number, savedAt = price): unknown[] => { level = levelAfter(level, price); heard(price, 1_000, level); useStore.setState({ btcPrice: savedAt, btcPriceUpdatedAt: NOW - 20_000 }); return [crashDayNow(), justBackNow()]; };
    // mutations: judged at the price itself → red (a banner that flickers at the line); the line said while BTC is under the trigger, or beside a tab that still shows it there → red
    expect([at(100_100), at(100_000), at(99_800), at(100_900), at(101_296), at(101_297)], 'ONE CRASH DAY').toEqual([[false, false], [true, false], [true, false], [true, true], [true, true], [false, false]]);
    level = 101_000; at(99_800); expect(at(100_900, 99_900), 'ONE CRASH DAY just back, and the saved price not yet: the tab shows an LTV past the trigger, so no such line').toEqual([true, false]);
    // …its words are the rule's own figure. Mutation: CLEAR_RISE moved without the sentence → red
    expect(JUST_BACK_LINE, 'ONE CRASH DAY its line').toBe(`BTC is just back above your trigger. The Emergency steps stay until it has risen ${CLEAR_RISE * 100}% from its low.`);
    // …his own price is its own level; with no loan, or no price known, there is none
    useStore.setState({ btcPrice: 99_000, btcPriceMode: 'manual' }); expect([crashDayNow(), justBackNow()], 'ONE CRASH DAY typed').toEqual([true, false]);
    useStore.setState({ hasCbLoan: false }); expect(crashDayNow(), 'ONE CRASH DAY no loan').toBe(false);
    useStore.setState({ hasCbLoan: true, btcPriceMode: 'live', btcPrice: 60_000, btcPriceUpdatedAt: null }); feed.tick = null;
    expect([crashDayNow(), isCrashDay({ hasCbLoan: true, cbDebt: 70_000, cbCollateralBtc: 1, price: 60_000, triggerPct: 70 })], 'ONE CRASH DAY never from a sample').toEqual([false, true]);
  });

  it('⭐ ONE OBJECT — the state is the same object until something in it changes, so a screen that reads it is drawn once a price, and never by a store change that is not its own', () => {
    // mutation: a new object at every read → red (React would draw without end)
    heard(100_000); const a = appPrice.get(); useStore.setState({ cbAprPct: 9 }); feed.tick = { ...feed.tick! };
    expect([appPrice.get() === a, appPrice.market() === appPrice.market()], 'ONE OBJECT').toEqual([true, true]);
    heard(100_001); expect(appPrice.get() === a, 'ONE OBJECT a new price').toBe(false);
  });
});
