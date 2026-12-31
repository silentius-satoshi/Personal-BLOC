import { describe, it, expect } from 'vitest';
import {
  createLiveFeed, levelAfter, parseSpot, parseTicker, subscribeMessage, withLivePoint,
  HOST_MS, IDLE_MS, LIVE_MS, POLL_MS, PUSH_MS, QUIET_MS, RETRY_HEARD_MS, RETRY_LONG_MS, RETRY_SILENT_MS, SCREEN_MS,
  type LiveDeps, type SocketLike,
} from '../liveFeed';

/**
 * The live price (BL64) — lib/liveFeed.ts, driven by a fake socket, a fake clock and a fake REST price. Synthetic, round
 * prices. Each ⭐ names the edit that turns it red.
 */

class FakeSocket implements SocketLike {
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send(d: string): void { if (this.closed) throw new Error('closed'); this.sent.push(d); }
  close(): void { this.closed = true; }
  open(): void { this.onopen?.(); }
  tick(price: number | string, extra: Record<string, unknown> = {}): void {
    this.onmessage?.({ data: JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: String(price), ...extra }) });
  }
  drop(): void { this.closed = true; this.onclose?.(); }
}

const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

type Close = { price: number; at: number };
function harness(o: { mode?: 'live' | 'manual'; socket?: boolean; spot?: number | null; was?: Close } = {}) {
  let t = 1_000_000;
  let clock = 0;   // the device's clock, where someone set it: the timers don't follow it
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const sockets: FakeSocket[] = [];
  const saved: number[] = [];
  const savedAt: number[] = [];
  const savedOf: number[] = [];   // the time each saved price came with
  const fetches: number[] = [];
  const asks: number[] = [];      // the app's own site, asked
  let host: Close | null | 'fails' = null;
  let visible = true;
  let mode: 'live' | 'manual' = o.mode ?? 'live';
  let spot: number | null | Promise<number | null> = o.spot === undefined ? 100_000 : o.spot;
  let visFn: (() => void) | null = null;
  const deps: LiveDeps = {
    openSocket: o.socket === false ? null : () => { const s = new FakeSocket(); sockets.push(s); return s; },
    fetchSpot: () => { fetches.push(t); return Promise.resolve(spot); },
    fetchHost: () => { asks.push(t); return host === 'fails' ? Promise.reject(new Error('HTTP 500')) : Promise.resolve(host); },
    savedPrice: () => o.was ?? null,
    now: () => t + clock,
    setTimer: (fn, ms) => { const id = nextId++; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimer: (id) => { timers.delete(id as number); },
    isVisible: () => visible,
    onVisibility: (fn) => { visFn = fn; return () => { visFn = null; }; },
    priceMode: () => mode,
    savePrice: (p, at) => { saved.push(p); savedAt.push(t); savedOf.push(at); },
  };
  const feed = createLiveFeed(deps);
  async function advance(ms: number): Promise<void> {
    const end = t + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | null = null;
      for (const e of timers) if (e[1].at <= end && (next === null || e[1].at < next[1].at)) next = e;
      if (next === null) break;
      timers.delete(next[0]);
      t = next[1].at;
      next[1].fn();
      await flush();
    }
    t = end;
    await flush();
  }
  const last = (): FakeSocket => sockets[sockets.length - 1];
  return {
    feed, sockets, saved, savedAt, savedOf, fetches, asks, advance, last, flush,
    now: () => t,
    setVisible: (v: boolean) => { visible = v; visFn?.(); },
    setMode: (m: 'live' | 'manual') => { mode = m; },
    setSpot: (p: number | null | Promise<number | null>) => { spot = p; },
    setHost: (h: Close | null | 'fails') => { host = h; },
    setClock: (ms: number) => { clock += ms; },
  };
}

const SUB_BATCH = subscribeMessage('subscribe', 'ticker_batch');
const SUB_TICK = subscribeMessage('subscribe', 'ticker');
const UNSUB_BATCH = subscribeMessage('unsubscribe', 'ticker_batch');
const UNSUB_TICK = subscribeMessage('unsubscribe', 'ticker');

describe('the live price (BL64) — one feed for the app', () => {
  it('⭐ ONE CONNECTION — any number of holders share one socket; the last one gone (after a moment) closes it', async () => {
    // mutations: a socket per holder → red; release closing at once (a screen swap drops the feed) → red
    const h = harness();
    const a = h.feed.hold();
    const b = h.feed.subscribe(() => {});
    const c = h.feed.subscribeSlow(() => {});
    expect(h.sockets.length, 'ONE CONNECTION three holders').toBe(1);
    a(); b();
    await h.advance(IDLE_MS * 3);
    expect(h.feed.socketOpen(), 'ONE CONNECTION one holder left').toBe(true);
    c();
    const d = h.feed.hold();             // a screen swap: the next holder arrives within the moment
    await h.advance(IDLE_MS * 3);
    expect(h.sockets.length, 'ONE CONNECTION a swap keeps the socket').toBe(1);
    d();
    await h.advance(IDLE_MS - 1);
    expect(h.last().closed, 'ONE CONNECTION not yet').toBe(false);
    await h.advance(1);
    expect(h.last().closed, 'ONE CONNECTION closed once no one holds it').toBe(true);
    expect(h.feed.socketOpen()).toBe(false);
    h.feed.hold();
    expect(h.sockets.length, 'ONE CONNECTION a new holder opens a new one').toBe(2);
  });

  it('⭐ CHANNELS — the batch feed by default; the per-second feed on the same socket while a per-second screen holds it', async () => {
    // mutations: the per-second feed by default → red; a second socket for it → red; no switch back → red; back at once
    // (a remount churning the channel) → red
    const h = harness();
    const stop = h.feed.hold();
    h.last().open();
    expect(h.last().sent, 'CHANNELS the batch on open').toEqual([SUB_BATCH]);
    const engine = h.feed.holdPerSecond();
    expect(h.last().sent.slice(1), 'CHANNELS switched').toEqual([UNSUB_BATCH, SUB_TICK]);
    expect(h.feed.channel()).toBe('ticker');
    const second = h.feed.holdPerSecond();
    engine();
    expect(h.feed.channel(), 'CHANNELS one per-second holder left').toBe('ticker');
    second();
    const again = h.feed.holdPerSecond();                // a remount (React mounts a screen twice in development)
    await h.advance(IDLE_MS * 3);
    expect(h.last().sent.length, 'CHANNELS a remount changes nothing').toBe(3);
    again();
    await h.advance(IDLE_MS - 1);
    expect(h.feed.channel(), 'CHANNELS not yet').toBe('ticker');
    await h.advance(1);
    expect(h.last().sent.slice(3), 'CHANNELS back to the batch, a second on').toEqual([UNSUB_TICK, SUB_BATCH]);
    expect(h.sockets.length, 'CHANNELS one socket throughout').toBe(1);
    stop();
    // held before the socket opens: it asks for the per-second feed at once, nothing to undo
    const h2 = harness();
    h2.feed.hold();
    h2.feed.holdPerSecond();
    h2.last().open();
    expect(h2.last().sent, 'CHANNELS held before open').toEqual([SUB_TICK]);
  });

  it('⭐ AMOUNT-FREE — the socket only ever sends its subscribe and unsubscribe for BTC-USD', async () => {
    // mutation: any other message (an amount, a balance) → red
    const h = harness();
    h.feed.hold();
    h.last().open();
    const off = h.feed.holdPerSecond();
    off();
    h.last().tick(100_000);
    await h.advance(PUSH_MS * 2);
    const allowed = new Set([SUB_BATCH, SUB_TICK, UNSUB_BATCH, UNSUB_TICK]);
    expect(h.sockets.flatMap((s) => s.sent).every((m) => allowed.has(m)), 'AMOUNT-FREE').toBe(true);
    expect(JSON.parse(SUB_BATCH), 'AMOUNT-FREE the message').toEqual({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['ticker_batch'] });
  });

  it('⭐ ONE A SECOND — a burst reaches the screen as one price a second, its latest', async () => {
    // mutation: every message to the screen → red; the burst's first kept, not its latest → red
    const h = harness({ spot: null });
    const seen: number[] = [];
    h.feed.subscribe(() => seen.push(h.feed.get()!.price));
    h.last().open();
    h.last().tick(100_000);
    expect(seen, 'ONE A SECOND the first at once').toEqual([100_000]);
    await h.advance(100); h.last().tick(100_010);
    await h.advance(200); h.last().tick(100_020);
    await h.advance(600); h.last().tick(100_030);
    expect(seen, 'ONE A SECOND held').toEqual([100_000]);
    await h.advance(SCREEN_MS - 900);
    expect(seen, 'ONE A SECOND its latest, a second on').toEqual([100_000, 100_030]);
    await h.advance(5_000);
    expect(seen.length, 'ONE A SECOND nothing more').toBe(2);
    expect(h.feed.get()!.source).toBe('socket');
  });

  it('⭐ SLOW — the screens that read the price as before still get it about every 10 s', async () => {
    // mutation: useBtcPrice's cadence as fast as the screen's → red (the Mining tab would re-run every second)
    const h = harness({ spot: null });
    let fast = 0;
    let slow = 0;
    h.feed.subscribe(() => fast++);
    h.feed.subscribeSlow(() => slow++);
    h.last().open();
    for (let i = 0; i < 25; i++) { h.last().tick(100_000 + i); await h.advance(1_000); }
    expect(fast, 'SLOW the screen, every second').toBe(25);
    expect(slow, 'SLOW about every 10 s').toBe(3);                // at 0, 9 and 18 s: a second's slack for a late poll
    expect(h.feed.getSlow()!.price, 'SLOW its latest').toBe(100_018);
  });

  it('⭐ PUSH RULE — the saved price moves on a 0.1% move or once a minute, weighed on the slow snapshot alone, in live mode alone, written once for the app', async () => {
    // mutations: a save on every tick → red; a save between slow snapshots (v1.0's rule) → red; no save after a minute →
    // red; a save in manual mode → red
    const h = harness({ spot: null });
    h.feed.subscribe(() => {});
    h.feed.subscribe(() => {});        // more screens never mean more saves
    h.feed.subscribeSlow(() => {});
    h.last().open();
    h.last().tick(100_000);
    expect(h.saved, 'PUSH RULE the first').toEqual([100_000]);
    for (let i = 1; i <= 58; i++) { await h.advance(1_000); h.last().tick(100_000 + i); }   // under 0.1%, 58 s (snapshots at 9, 18 … 54 s)
    expect(h.saved, 'PUSH RULE no save under 0.1%, within the minute').toEqual([100_000]);
    await h.advance(1_000); h.last().tick(100_200);                                          // 59 s: +0.2%, the snapshot not due
    expect(h.saved, 'PUSH RULE a 0.1% move waits for the slow snapshot').toEqual([100_000]);
    for (let i = 60; i <= 63; i++) { await h.advance(1_000); h.last().tick(100_200); }       // 63 s: the snapshot
    expect(h.saved, 'PUSH RULE a 0.1% move, at the snapshot').toEqual([100_000, 100_200]);
    for (let i = 64; i <= 126; i++) { await h.advance(1_000); h.last().tick(100_200 + (i % 3)); }   // under 0.1% of 100,200
    expect(h.saved, 'PUSH RULE a minute on, at the first snapshot after it').toEqual([100_000, 100_200, 100_200]);
    expect(h.savedAt[2] - h.savedAt[1], 'PUSH RULE that minute').toBe(63_000);
    h.setMode('manual');
    await h.advance(1_000); h.last().tick(120_000);
    await h.advance(PUSH_MS * 2); h.last().tick(130_000);
    expect(h.saved.length, 'PUSH RULE never in manual mode').toBe(3);
    expect(h.feed.get()!.price, 'PUSH RULE the screen still moves').toBe(130_000);
  });

  it('⭐ FAST MARKET — a 0.1% move every second, on the per-second feed: the saved price moves at most once in ~10 s, as simple mode\'s one poll did (v1.1)', async () => {
    // mutation: the save outside the slow snapshot (v1.0) → red (30 saves, a second apart)
    const h = harness({ spot: null });
    const off = h.feed.holdPerSecond();
    h.feed.subscribe(() => {});
    h.last().open();
    let p = 100_000;
    let last = 0;
    for (let i = 0; i < 30; i++) { h.last().tick(p); last = p; p = Math.round(p * 1.002); await h.advance(1_000); }
    const gaps = h.savedAt.slice(1).map((t, i) => t - h.savedAt[i]);
    expect(h.saved.length, 'FAST MARKET a few saves, not thirty').toBe(4);       // at 0, 9, 18 and 27 s
    expect(Math.min(...gaps), 'FAST MARKET never closer than the slow snapshot').toBeGreaterThanOrEqual(9_000);
    expect(h.feed.get()!.price, 'FAST MARKET the screen still has each second\'s').toBe(last);
    off();
  });

  it('⭐ QUIET — a silent socket hands over to the REST price, every 10 s as before; a speaking one stops it', async () => {
    // mutations: no REST price when the socket is silent → red; the REST price asked while the socket speaks → red
    const h = harness({ spot: 90_000 });
    h.feed.subscribe(() => {});
    await h.flush();
    expect(h.fetches.length, 'QUIET a price at once').toBe(1);
    expect(h.feed.get(), 'QUIET the REST price on screen').toMatchObject({ price: 90_000, source: 'poll' });
    h.last().open();
    await h.advance(POLL_MS * 3);
    expect(h.fetches.length, 'QUIET the socket silent: every 10 s').toBe(4);
    h.last().tick(91_000);
    const asked = h.fetches.length;
    for (let i = 0; i < 6; i++) { await h.advance(5_000); h.last().tick(91_000 + i); }        // a batch every 5 s
    expect(h.fetches.length, 'QUIET the socket speaks: no REST price').toBe(asked);
    await h.advance(QUIET_MS + POLL_MS);
    expect(h.fetches.length, 'QUIET silent again: the REST price again').toBeGreaterThan(asked);
  });

  it('⭐ RECONNECT — after a socket that spoke, 5 s; after a silent one, 45 s; three silent in a row, the REST price alone for five minutes', async () => {
    // mutations: no reconnect → red; reconnecting a silent socket every 5 s (hammering) → red; a silent one tried every 45 s for good → red
    const h = harness();
    h.feed.hold();
    h.last().open();
    h.last().tick(100_000);
    h.last().drop();
    await h.advance(RETRY_HEARD_MS - 1);
    expect(h.sockets.length, 'RECONNECT not yet').toBe(1);
    await h.advance(1);
    expect(h.sockets.length, 'RECONNECT 5 s after one that spoke').toBe(2);
    h.last().drop();                                   // silent: 1
    await h.advance(RETRY_HEARD_MS);
    expect(h.sockets.length, 'RECONNECT a silent one waits longer').toBe(2);
    await h.advance(RETRY_SILENT_MS - RETRY_HEARD_MS);
    expect(h.sockets.length, 'RECONNECT 45 s after a silent one').toBe(3);
    h.last().drop();                                   // silent: 2
    await h.advance(RETRY_SILENT_MS);
    h.last().onerror?.();                              // silent: 3
    await h.advance(RETRY_LONG_MS - 1);
    expect(h.sockets.length, 'RECONNECT three silent: none for five minutes').toBe(4);   // (then one: THE SOCKET IS TRIED AGAIN)
    h.setVisible(false);
    h.setVisible(true);
    expect(h.sockets.length, 'RECONNECT shown again: a fresh start').toBe(5);
  });

  it('⭐ SILENT SOCKET — BL96: a socket with no price for a minute, from its opening or its last one, is closed, and opened again as a dropped one is: 5 s later if it had spoken, 45 s if it never did, and after three that never did the REST price alone, but for one try every five minutes. One that speaks once a minute, or has been open for less than one, is left alone; one that says anything but a price is not', async () => {
    // mutations: never looked at → red: a socket dead since a phone's sleep holds its place, and the per-second price with it, until the app is hidden and shown; counted from the last price of the one before → red, the
    // second: closed ten seconds after it opened, or while it opens; counted from the asking and not the opening → red; kept by any word it says → red; closed without its retry → red; one that spoke counted as a failure → red
    const h = harness();
    h.feed.hold(); h.last().open(); h.last().tick(100_000);
    const state = (): unknown[] => [h.sockets.length, h.last().closed];
    await h.advance(59_000); const before = state(); await h.advance(1_000); const dead = state();
    await h.advance(4_000); const waits = state(); await h.advance(1_000);
    expect([before, dead, waits, state()], 'SILENT SOCKET it had spoken').toEqual([[1, false], [1, true], [1, true], [2, false]]);
    h.last().open(); await h.advance(55_000); const young = state(); await h.advance(10_000); const silent = state(); await h.advance(44_000); const longer = state(); await h.advance(1_000);
    expect([young, silent, longer, state()], 'SILENT SOCKET it never spoke').toEqual([[2, false], [2, true], [2, true], [3, false]]);
    await h.advance(450_000); expect(state(), 'SILENT SOCKET one more, never open: then none for five minutes').toEqual([4, true]);
    await h.advance(90_000); expect(state(), 'SILENT SOCKET …and one more').toEqual([5, true]);
    const asked = h.fetches.length; await h.advance(30_000); expect(h.fetches.length - asked, 'SILENT SOCKET the REST price alone').toBe(3);
    const ok = harness(); ok.feed.hold(); ok.last().open();
    for (let i = 0; i < 12; i++) { await ok.advance(50_000); ok.last().tick(100_000 + i); }
    expect([ok.sockets.length, ok.last().closed], 'SILENT SOCKET one that speaks').toEqual([1, false]);
    const slow = harness(); slow.feed.hold(); await slow.advance(55_000); slow.last().open(); await slow.advance(50_000);
    expect([slow.sockets.length, slow.last().closed], 'SILENT SOCKET 55 s in opening: its minute starts there').toEqual([1, false]);
    const next = harness(); next.feed.hold(); next.last().open(); next.last().tick(100_000); await next.advance(85_000); next.last().open(); next.last().tick(100_001); await next.advance(30_000);
    expect([next.sockets.length, next.last().closed], 'SILENT SOCKET the one after it, 20 s in opening').toEqual([2, false]);
    const words = harness(); words.feed.hold(); words.last().open(); for (let i = 0; i < 6; i++) { words.last().onmessage?.({ data: JSON.stringify({ type: 'error', message: 'rate limited' }) }); await words.advance(10_000); }
    expect(words.sockets[0].closed, 'SILENT SOCKET words, and no price').toBe(true);
  });

  it('⭐ CLOCK SET BACK — BL96: the device\'s clock goes back an hour: the next price is on the screen within the second, the slow one within its ten, the saved one within its minute, and a silent socket is still made up for by the REST price and replaced. By half a minute, or by seconds: the same', async () => {
    // mutations: any one of the feed's gaps read as it comes, negative → red: that price stands still for an hour; only a clock set far back seen to → red; a gap's size taken, either way → red: the slow price stands still for as long as it takes to catch up
    const setBack = async (by = 3600_000): Promise<ReturnType<typeof harness>> => { const h = harness({ spot: 90_000 }); h.feed.holdPerSecond(); h.last().open(); h.last().tick(100_000); await h.advance(3_000); h.setClock(-by); return h; };
    const speaking = async (h: ReturnType<typeof harness>, seconds: number): Promise<void> => { for (let i = 0; i < seconds; i++) { h.last().tick(100_000 + (i % 2)); await h.advance(1_000); } };
    const a = await setBack(); a.last().tick(100_050); await a.advance(1_000); expect(a.feed.get()?.price, 'CLOCK SET BACK on the screen').toBe(100_050);
    const b = await setBack(); await speaking(b, 12); expect(b.now() - 3600_000 - (b.feed.getSlow()?.at ?? 0), 'CLOCK SET BACK the slow one').toBeLessThanOrEqual(12_000);
    const c = await setBack(); const saved = c.saved.length; await speaking(c, 75); expect(c.saved.length, 'CLOCK SET BACK the saved one').toBeGreaterThan(saved);
    const d = await setBack(); await d.advance(20_000); expect([d.feed.get()?.price, d.feed.get()?.source], 'CLOCK SET BACK the REST price').toEqual([90_000, 'poll']);
    const e = await setBack(); await e.advance(15_000); expect(e.sockets.length, 'CLOCK SET BACK the silent one replaced').toBe(2);
    const f = await setBack(30_000); f.last().tick(100_050); await f.advance(1_000); expect(f.feed.get()?.price, 'CLOCK SET BACK by half a minute').toBe(100_050);
    const g = await setBack(8_000), from = g.now(); let at = Infinity; g.feed.subscribeSlow(() => { at = Math.min(at, g.now()); }); await speaking(g, 20); expect(at - from, 'CLOCK SET BACK by eight seconds: the slow one').toBeLessThanOrEqual(10_000);
  });

  it('⭐ HIDDEN — hidden, the socket closes and nothing is asked; shown, it starts over', async () => {
    // mutations: the socket left open while hidden → red; REST asked while hidden → red; no restart → red
    const h = harness();
    h.feed.hold();
    h.last().open();
    await h.flush();
    const asked = h.fetches.length;
    h.setVisible(false);
    expect(h.last().closed, 'HIDDEN closed').toBe(true);
    expect(h.feed.socketOpen()).toBe(false);
    await h.advance(PUSH_MS * 5);
    expect(h.fetches.length, 'HIDDEN nothing asked').toBe(asked);
    expect(h.sockets.length, 'HIDDEN nothing opened').toBe(1);
    h.setVisible(true);
    await h.flush();
    expect(h.sockets.length, 'HIDDEN shown: a new socket').toBe(2);
    expect(h.fetches.length, 'HIDDEN shown: a price at once').toBe(asked + 1);
  });

  it('⭐ NO SOCKET — with no WebSocket, the REST price carries alone, every 10 s', async () => {
    const h = harness({ socket: false, spot: 80_000 });
    h.feed.subscribe(() => {});
    await h.advance(POLL_MS * 3);
    expect(h.fetches.length, 'NO SOCKET at once, then every 10 s').toBe(4);
    expect(h.feed.get()?.price).toBe(80_000);
  });

  it('⭐ LIVE MEANS LIVE — Coinbase\'s own price, up to a minute old: live at 59 s, not at 61, and the feed says so once, to every screen. A minute hidden counts', async () => {
    // mutations: no end to it → red; ended for the per-second screens and not for the old ones → red; the minute started again by a hide and a show → red
    const end = async (hideAt: number | null, showAt = 0): Promise<unknown[]> => {
      const h = harness({ spot: null }); const said: string[] = []; h.feed.subscribe(() => said.push(`fast ${h.feed.get()!.live}`)); h.feed.subscribeSlow(() => said.push(`slow ${h.feed.getSlow()!.live}`));
      h.last().open(); h.last().tick(100_000); const from = h.now(), at = async (s: number): Promise<void> => h.advance(from + s * 1_000 - h.now());
      if (hideAt !== null) { await at(hideAt); h.setVisible(false); await at(showAt); h.setVisible(true); }
      await at(Math.max(59, showAt)); const then = [h.feed.get()!.live, h.feed.getSlow()!.live];
      await at(Math.max(61, showAt)); return [then, [h.feed.get()!.live, h.feed.getSlow()!.live], h.feed.get()!.price, said.slice(2)];
    };
    const once = ['fast false', 'slow false'];
    expect(await end(null), 'LIVE MEANS LIVE 59 s and 61').toEqual([[true, true], [false, false], 100_000, once]);
    expect(await end(10, 40), 'LIVE MEANS LIVE hidden for half of it').toEqual([[true, true], [false, false], 100_000, once]);
    expect(await end(10, 3_600), 'LIVE MEANS LIVE shown an hour on: not live as it opens').toEqual([[false, false], [false, false], 100_000, once]);
    expect(LIVE_MS).toBe(60_000);
  });

  it('⭐ LIVE MEANS LIVE, for every screen — the site\'s price takes a live one\'s place within ten seconds of the old screens\' own: that one is no longer live either', async () => {
    // mutation: the clock called off with the old screens\' price still live (the core) → red: "live" over it for good
    const h = harness({ spot: null }); h.feed.subscribeSlow(() => {}); h.last().open();
    for (let i = 0; i < 16; i++) { h.last().tick(100_000 + i); await h.advance(5_000); }   // one every five seconds, the last at 75 s: the site was asked at 0, and is again after a minute
    h.setHost({ price: 100_020, at: h.feed.get()!.at + 3_000 }); await h.advance(25_000);
    expect([h.feed.get()!.source, h.feed.get()!.live, h.feed.getSlow()!.source, h.feed.getSlow()!.live], 'LIVE MEANS LIVE for every screen').toEqual(['host', false, 'socket', false]);
  });

  it('⭐ LIVE MEANS LIVE, after a night — the phone slept, and the feed\'s timers with it: at the first sign that the app is shown, or within a second where there is none, the last price is not live, whatever answers', async () => {
    // mutations: looked at only as it wakes from a hide that was said (the core) → red: "live" over last night's price until a timer has run its minute; one timer for that minute → red, the second; the slow
    // snapshot given the price as it came → red, the third
    for (const [how, sign] of Object.entries({ 'shown (an iPhone\'s installed app may never say it was hidden)': async (h: ReturnType<typeof harness>) => h.setVisible(true), 'no sign at all: a second': async (h: ReturnType<typeof harness>) => h.advance(SCREEN_MS) })) {
      const h = harness({ spot: null }); h.feed.hold(); h.last().open(); h.last().tick(100_000); await h.advance(5_000);
      h.setClock(8 * 3600_000); await sign(h); expect(h.feed.get()!.live, `LIVE MEANS LIVE after a night, ${how}`).toBe(false);
    }
    const h = harness({ spot: null }); h.feed.hold(); h.last().open(); h.last().tick(100_000); await h.advance(8_900); h.last().tick(100_100); await h.advance(200); h.last().tick(100_200);   // (kept back for its second as the phone falls asleep)
    h.setClock(8 * 3600_000); await h.advance(SCREEN_MS);
    expect([h.feed.get(), h.feed.getSlow()].map((x) => [x!.price, x!.live]), 'LIVE MEANS LIVE after a night, the price it was keeping back').toEqual([[100_200, false], [100_200, false]]);
  });

  it('⭐ LIVE MEANS LIVE, last night\'s answer — a price asked for before the phone slept, and answered as it wakes, is not this morning\'s: it is dropped, and the next one asked for counts', async () => {
    // mutation: an answer taken as heard now, however long it took (the core) → red: last night's price, "live"
    const h = harness({ spot: null, socket: false }); let answer: (p: number) => void = () => {}; h.setSpot(new Promise((ok) => { answer = ok; }));
    h.feed.hold(); await h.advance(1_000); h.setVisible(false); h.setClock(8 * 3600_000); h.setSpot(null); h.setVisible(true); answer(90_000); await h.flush();
    expect(h.feed.get(), 'LIVE MEANS LIVE last night\'s answer').toBeNull();
    h.setSpot(100_000); await h.advance(POLL_MS); expect(h.feed.get(), 'LIVE MEANS LIVE this morning\'s').toMatchObject({ price: 100_000, live: true });
  });

  it('⭐ THE HOST CARRIES IT, once a minute — Coinbase and the site both failing, the app shown and hidden over and over: the site is asked once a minute, and no more', async () => {
    // mutation: asked afresh at every show (the core) → red: twelve times in 48 seconds
    const h = harness({ spot: null, socket: false }); h.setHost('fails'); h.feed.hold(); await h.flush();
    for (let i = 0; i < 45; i++) { await h.advance(2_000); h.setVisible(false); await h.advance(2_000); h.setVisible(true); await h.flush(); }   // three minutes
    expect(h.asks.length, 'THE HOST CARRIES IT once a minute').toBeLessThanOrEqual(4);
    expect(Math.min(...h.asks.slice(1).map((t, i) => t - h.asks[i])), 'THE HOST CARRIES IT a minute apart').toBeGreaterThanOrEqual(HOST_MS - 1_000);
  });

  it('⭐ THE SOCKET IS TRIED AGAIN — after three silent ones, once every five minutes, for as long as the app is open; one that speaks is a socket as before', async () => {
    // mutations: given up until the app is put away and shown (the rule before) → red; tried every 45 s from then on → red; one that speaks after them still counted as failing → red
    const h = harness({ spot: 100_000 }); h.feed.hold(); await h.flush();
    for (let i = 0; i < 3; i++) { h.last().drop(); if (i < 2) await h.advance(RETRY_SILENT_MS); }
    const opened: number[] = []; let from = h.now();
    for (let i = 0; i < 3; i++) { const n = h.sockets.length; while (h.sockets.length === n && h.now() - from < 3_600_000) await h.advance(1_000); opened.push(h.now() - from); from = h.now(); h.last().drop(); }
    expect([h.sockets.length, opened], 'THE SOCKET IS TRIED AGAIN every five minutes').toEqual([6, [RETRY_LONG_MS, RETRY_LONG_MS, RETRY_LONG_MS]]);
    expect([h.feed.get()?.price, h.feed.get()?.live, h.fetches.length > 90], 'THE SOCKET IS TRIED AGAIN the REST price carried meanwhile, live').toEqual([100_000, true, true]);
    await h.advance(RETRY_LONG_MS); h.last().open(); h.last().tick(100_100); await h.advance(1_000);
    expect(h.feed.get(), 'THE SOCKET IS TRIED AGAIN one that speaks').toMatchObject({ price: 100_100, source: 'socket', live: true });
    h.last().drop(); await h.advance(RETRY_HEARD_MS); expect(h.sockets.length, 'THE SOCKET IS TRIED AGAIN …and its retry is a speaking one\'s').toBe(8);
    h.last().drop(); await h.advance(RETRY_SILENT_MS); expect(h.sockets.length, 'THE SOCKET IS TRIED AGAIN …and a silent one after it is the first of three').toBe(9);
  });

  it('⭐ THE HOST CARRIES IT — Coinbase answers neither way: the app\'s own site is asked, once a minute; its close is shown and saved at its own time, and never called live. While Coinbase answers it isn\'t asked at all, and Coinbase back takes its place', async () => {
    // mutations: never asked → red (the loans frozen at the last price: a VPN); called live → red; dated by its landing → red; asked while Coinbase answers, by either way → red; Coinbase's price held off by it → red
    const h = harness({ spot: null, socket: false }); const close = (price: number, ago: number): Close => ({ price, at: h.now() - ago });
    h.setHost(close(99_000, 20_000)); const first = h.now() - 20_000; h.feed.hold(); await h.flush();   // (twenty seconds old: a price of Coinbase's would be live)
    expect(h.feed.get(), 'THE HOST CARRIES IT its close').toEqual({ price: 99_000, at: first, source: 'host', live: false, level: 99_000 });
    expect([h.saved, h.savedOf], 'THE HOST CARRIES IT saved, at its own time').toEqual([[99_000], [first]]);
    for (let i = 0; i < 5; i++) { h.setHost(close(99_100 + i * 100, 10_000)); await h.advance(60_000); }
    expect([h.asks.length, h.feed.get()?.price, h.feed.get()?.live], 'THE HOST CARRIES IT once a minute').toEqual([6, 99_500, false]);
    h.setSpot(99_600); await h.advance(POLL_MS); const asked = h.asks.length;
    expect(h.feed.get(), 'THE HOST CARRIES IT Coinbase is back').toMatchObject({ price: 99_600, source: 'poll', live: true });
    await h.advance(600_000); expect(h.asks.length - asked, 'THE HOST CARRIES IT not asked while Coinbase answers a question').toBe(0);
    const s = harness({ spot: null }); s.setHost(close(1, 0)); s.feed.hold(); s.last().open(); s.last().tick(100_000); await s.flush(); const once = s.asks.length;
    for (let i = 0; i < 60; i++) { await s.advance(5_000); s.last().tick(100_000 + i); }
    expect([s.asks.length - once, s.feed.get()?.source], 'THE HOST CARRIES IT nor while its socket speaks').toEqual([0, 'socket']);
  });

  it('⭐ NEVER BACK TO AN OLDER CLOSE — the site\'s close counts only where it is newer than the last price heard, and than the one saved', async () => {
    // mutations: taken whatever its time (an edge's copy, a quiet minute) → red; held against the last heard alone → red, the third: a reload behind a VPN goes back past the price it opened on
    const h = harness({ socket: false }); h.feed.hold(); await h.flush(); const heard = h.now(); h.setSpot(null);
    h.setHost({ price: 98_000, at: heard - 30_000 }); await h.advance(120_000);
    expect(h.feed.get(), 'NEVER BACK TO AN OLDER CLOSE an older one').toMatchObject({ price: 100_000, at: heard, source: 'poll', live: false });
    h.setHost({ price: 98_000, at: heard }); await h.advance(60_000); expect(h.feed.get()?.price, 'NEVER BACK TO AN OLDER CLOSE one of the same moment').toBe(100_000);
    h.setHost({ price: 98_000, at: heard + 60_000 }); await h.advance(60_000); expect(h.feed.get(), 'NEVER BACK TO AN OLDER CLOSE a newer one').toMatchObject({ price: 98_000, at: heard + 60_000, source: 'host' });
    const was = { price: 100_000, at: 1_000_000 - 40_000 }, r = harness({ spot: null, socket: false, was }); r.setHost({ price: 98_000, at: was.at - 1 }); r.feed.hold(); await r.advance(30_000);
    expect([r.feed.get(), r.saved], 'NEVER BACK TO AN OLDER CLOSE than the one saved').toEqual([null, []]);
  });

  it('⭐ A WILD PRICE WAITS — more than 10% from the last, from the socket, the REST price or first of a session: never shown and never saved until a second one agrees, from the other source at once, or a second on', async () => {
    // mutations: believed at once → red; every price held for a second → red; the same second's second message believed → red; believed as soon as any second one comes, whether it agrees or not → red; the session's first believed whatever the saved one says → red
    const h = harness({ spot: null }); const seen: number[] = []; h.feed.subscribe(() => seen.push(h.feed.get()!.price)); h.last().open(); const say = async (p: number, ms = 1_000): Promise<void> => { h.last().tick(p); await h.advance(ms); };
    await say(100_000); await say(109_900); expect(seen, 'A WILD PRICE WAITS a move inside a tenth is a price').toEqual([100_000, 109_900]);
    await say(11_000, 10_000); await say(1_099_000, 10_000); await say(110_100); expect(seen, 'A WILD PRICE WAITS a wild message is never shown, nor a second that doesn\'t agree with it').toEqual([100_000, 109_900, 110_100]);
    await say(93_000, 400); await say(93_010, 600); expect(seen.length, 'A WILD PRICE WAITS a real fall: not within the second').toBe(3);
    await say(93_020); expect(seen.slice(3), 'A WILD PRICE WAITS …a second on, it is').toEqual([93_020]);
    expect(h.saved.filter((p) => p < 90_000 || p === 93_000), 'A WILD PRICE WAITS never saved').toEqual([]);
    const q = harness({ socket: false }); q.feed.hold(); await q.flush(); q.setSpot(1_000_000); await q.advance(POLL_MS); const n = q.fetches.length;
    q.setSpot(100_050); await q.advance(SCREEN_MS); expect([q.fetches.length - n, q.feed.get()?.price, q.saved], 'A WILD PRICE WAITS the REST price, ten times too high: asked again in a second').toEqual([1, 100_050, [100_000]]);
    q.setSpot(80_000); await q.advance(POLL_MS + SCREEN_MS); expect(q.feed.get()?.price, 'A WILD PRICE WAITS a real one, a second later').toBe(80_000);
    const two = harness({ spot: 100_000 }); two.feed.hold(); two.last().open(); await two.flush(); await two.advance(POLL_MS - 100); two.last().tick(80_000); expect(two.feed.get()?.price).toBe(100_000);
    two.last().drop(); two.setSpot(80_100); await two.advance(21_000); expect(two.feed.get(), 'A WILD PRICE WAITS the other source agrees').toMatchObject({ price: 80_100, source: 'poll' });
    const first = harness({ spot: 60_000, socket: false, was: { price: 100_000, at: 900_000 } }); first.feed.hold(); await first.flush(); expect([first.feed.get(), first.saved], 'A WILD PRICE WAITS a session\'s first, against the one saved').toEqual([null, []]);
    await first.advance(SCREEN_MS); expect(first.feed.get(), 'A WILD PRICE WAITS …after weeks away, a second').toMatchObject({ price: 60_000, live: true });
  });

  it('⭐ A LEVEL HOLDS — the levels\' price goes down with the price at once, and up again only once that is 1.5% above it: a price at a line is one answer, not a flicker, and never for good', async () => {
    // mutations: the price itself → red (a flip with every price); a rise never followed → red, the last; a fall waited out → red
    const walk = [100_000, 99_900, 100_500, 101_398, 99_950, 101_399, 102_900, 101_500], levels: number[] = []; let level = walk[0];
    for (const p of walk) { level = levelAfter(level, p); levels.push(level); }
    expect(levels, 'A LEVEL HOLDS').toEqual([100_000, 99_900, 99_900, 99_900, 99_900, 101_399, 101_399, 101_399]);
    const h = harness({ spot: null }); const said: number[] = []; h.feed.subscribe(() => said.push(h.feed.get()!.level)); h.last().open();
    for (let i = 0; i < 120; i++) { h.last().tick(100_000 + (i % 2 ? 40 : -40)); await h.advance(1_000); }   // two minutes at a line of $100,000
    const under = said.map((l) => l < 100_000), flips = under.filter((u, i) => i > 0 && u !== under[i - 1]).length;
    expect([said.length, flips, h.feed.get()!.level], 'A LEVEL HOLDS two minutes at the line: one answer').toEqual([120, 0, 99_960]);
    for (const p of [100_900, 101_459, 101_460]) { h.last().tick(p); await h.advance(1_000); } expect(said.slice(-3), 'A LEVEL HOLDS clear of it, it lets go').toEqual([99_960, 99_960, 101_460]);
  });

  it('⭐ GARBAGE — another product, another message, a bad price: never a price', () => {
    // mutation: any of these read as a price → red
    expect(parseTicker(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100000.5' }))).toBe(100_000.5);
    for (const bad of [
      JSON.stringify({ type: 'ticker', product_id: 'ETH-USD', price: '3000' }),
      JSON.stringify({ type: 'subscriptions', channels: [] }),
      JSON.stringify({ type: 'heartbeat', product_id: 'BTC-USD' }),
      JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: 'abc' }),
      JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '0' }),
      JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '-5' }),
      '{not json', 'null', '42',
    ]) expect(parseTicker(bad), bad).toBeNull();
    expect(parseSpot({ data: { amount: '123.4' } })).toBe(123.4);
    for (const bad of [null, {}, { data: {} }, { data: { amount: '0' } }, { data: { amount: 5 } }]) expect(parseSpot(bad)).toBeNull();
  });

  it('⭐ LIVE POINT — the chart\'s last point is the live price, after the last candle, on a fresh history only', () => {
    // mutations: a live point on an old history → red; one dated before the last candle → red; the input mutated → red
    const candles = [{ t: 1_000, price: 100 }, { t: 2_000, price: 110 }];
    const tick = { price: 120, at: 2_500 };
    expect(withLivePoint(candles, tick, true), 'LIVE POINT appended').toEqual([...candles, { t: 2_500, price: 120 }]);
    expect(candles.length, 'LIVE POINT never mutates').toBe(2);
    expect(withLivePoint(candles, tick, false), 'LIVE POINT not on an old history').toBe(candles);
    expect(withLivePoint(candles, { ...tick, at: 2_000 }, true), 'LIVE POINT not before the last candle').toBe(candles);
    expect(withLivePoint(candles, null, true), 'LIVE POINT none yet').toBe(candles);
    expect(withLivePoint([candles[0]], tick, true), 'LIVE POINT not on one candle').toEqual([candles[0]]);
  });
});
