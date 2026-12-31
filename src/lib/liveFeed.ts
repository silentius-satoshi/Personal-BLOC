/**
 * The live price — ONE connection for the whole app (BL64). This file is the pure part: no store, no DOM, no clock of its
 * own; `liveBtc.ts` wires it to the browser and the store, and the tests drive it with fakes.
 *
 * - Coinbase Exchange's public market-data socket (no key, no account). While the app is on screen it listens to
 *   `ticker_batch` — a price every 5 s when it moved. While a per-second screen holds it (the Engine), the same socket
 *   switches to `ticker`, a message per burst of trades. Measured from the owner's Mac (BL64): about 12–13 a second, some
 *   18 MB an hour before compression, against about 0.3 MB for the batch.
 * - At most one price a second reaches the screen (the owner's prototype's rule); a burst keeps its latest.
 * - The socket sends only its subscribe and unsubscribe for BTC-USD — never an amount.
 * - When it has said nothing for QUIET_MS, the REST price is asked every POLL_MS, as every screen did before. A socket that
 *   has brought no price for DEAD_MS is closed, and opened again as one that dropped is (BL96).
 * - Two cadences come out: `get` for what you watch (each price let through), and `getSlow` for the screens that read the
 *   price as before — about every 10 s (`useBtcPrice`).
 * - Neither of Coinbase's two answers (a VPN it refuses, a network that blocks exchanges): the app's own host is asked, once a minute, for its
 *   newest close (Batch 1b). It is the market's price a minute or two old, so it is never called live.
 * - ONE wild print is held: more than WILD_MOVE from the last price, it waits for a second to agree (`admit`). Never shown, never saved.
 * - A price says itself whether it is live: LIVE_MS after the last one, with none since, `live` goes, once, for every screen. And it carries the
 *   price the LEVELS are judged at (`levelAfter`): down with it at once, up again only on a rise of CLEAR_RISE.
 * - The saved price (the store's `btcPrice`) keeps the rule it always had — a 0.1% move or a minute, live mode only —
 *   written here alone, once for the app, and weighed on the slow snapshot alone: at most once in about 10 s on either
 *   feed, as simple mode's one poll did (v1.1). Before, every screen that polled pushed it on its own clock.
 * - Hidden, the socket closes and nothing is asked; shown again, it starts over. The last holder gone, the socket closes
 *   a second later, and the last per-second holder gone, it goes back to the batch a second later — so a screen swap, or
 *   React mounting a screen twice, changes nothing.
 */

export const FEED_URL = 'wss://ws-feed.exchange.coinbase.com';
export const SPOT_URL = 'https://api.coinbase.com/v2/prices/BTC-USD/spot';
export const PRODUCT = 'BTC-USD';

export const SCREEN_MS       = 1_000;          // at most one price a second on screen
export const SLOW_MS         = 10_000;         // the old cadence, for `useBtcPrice`'s screens
export const QUIET_MS        = 12_000;         // the socket silent this long → ask the REST price
export const POLL_MS         = 10_000;         // the REST price's cadence (as before)
export const DEAD_MS         = 60_000;         // a socket with no price this long → closed, looked at in the poll's own turn (BL96)
export const PUSH_MS         = 60_000;         // the saved price: at least once a minute…
export const PUSH_MOVE       = 0.001;          // …or on a 0.1% move, at the next slow snapshot
export const RETRY_HEARD_MS  = 5_000;          // reconnect after a socket that spoke…
export const RETRY_SILENT_MS = 45_000;         // …or after one that never did
export const MAX_FAILS       = 3;              // silent sockets in a row before the REST price carries alone…
export const RETRY_LONG_MS   = 5 * 60_000;     // …and a socket is tried this often from then on
export const IDLE_MS         = 1_000;          // the last holder gone this long → close, or back to the batch (no churn on a remount)
export const LIVE_MS         = 60_000;         // with no price for this long, the last one is no longer live (the feed and its poll bring one every 5 to 22 s)
export const HOST_MS         = 60_000;         // the app's host, asked when Coinbase answers neither way
export const WILD_MOVE       = 0.10;           // a price this far from the last waits for a second one
export const CLEAR_RISE      = 0.015;          // the levels' price goes up again on a rise of this much: half a point of LTV at 35%

export type Channel = 'ticker' | 'ticker_batch';

export interface LiveTick {
  price: number;
  at: number;                      // when this device heard it (ms) — not the exchange's clock; the host's: its close's own time
  source: 'socket' | 'poll' | 'host';
  live: boolean;                   // Coinbase's own, and no more than LIVE_MS old
  level: number;                   // the price the levels are judged at (`levelAfter`): never above `price`
}

/** Two prices agree: the newer is within WILD_MOVE of the older. */
export const agree = (newer: number, older: number): boolean => Math.abs(newer / older - 1) <= WILD_MOVE;

/** The price the LEVELS are judged at (Safe, Fair, Poor; a crash day), after one more price. It follows a fall at once and a rise only once that is
 *  CLEAR_RISE above it: so a level is entered at its line and left half a point clear of it, and doesn't flip with every price at the line. One
 *  number for every screen: two can't say two things of one moment. It is never above the price: never safer than it. */
export function levelAfter(level: number, price: number): number {
  return price < level || price >= level * (1 + CLEAR_RISE) ? price : level;
}

/** The little of a WebSocket the feed uses. */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}

export interface LiveDeps {
  openSocket: ((url: string) => SocketLike) | null;   // null → the REST price alone
  fetchSpot: () => Promise<number | null>;
  fetchHost?: () => Promise<{ price: number; at: number } | null>;   // the app's own host's newest close, with its time
  savedPrice?: () => { price: number; at: number } | null;           // the market's price as last saved: what a session's first price is held against
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
  isVisible: () => boolean;
  onVisibility: (fn: () => void) => () => void;
  priceMode: () => 'live' | 'manual';
  savePrice: (price: number, at: number) => void;
}

export interface LiveFeed {
  /** Keeps the feed running (the app's frame), with nothing to render. Returns its release. */
  hold(): () => void;
  /** The per-second channel while held (the Engine). Returns its release. */
  holdPerSecond(): () => void;
  /** What you watch: each price let through (≤ 1 a second). Holds the feed while subscribed. */
  subscribe(fn: () => void): () => void;
  get(): LiveTick | null;
  /** The old cadence, about every 10 s. Holds the feed while subscribed. */
  subscribeSlow(fn: () => void): () => void;
  getSlow(): LiveTick | null;
  /** Inspection, for tests: the channel subscribed now, and whether a socket is open. */
  channel(): Channel | null;
  socketOpen(): boolean;
}

/** Coinbase's spot payload → a price, or null. */
export function parseSpot(json: unknown): number | null {
  const amount = (json as { data?: { amount?: unknown } } | null)?.data?.amount;
  const p = typeof amount === 'string' ? parseFloat(amount) : NaN;
  return Number.isFinite(p) && p > 0 ? p : null;
}

/** A socket message → a BTC-USD price, or null (another product, another type, garbage). */
export function parseTicker(data: unknown): number | null {
  let m: unknown;
  try { m = JSON.parse(String(data)); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  const o = m as { type?: unknown; product_id?: unknown; price?: unknown };
  if (o.type !== 'ticker' || o.product_id !== PRODUCT) return null;
  const p = Number(o.price);
  return Number.isFinite(p) && p > 0 ? p : null;
}

/** The only messages the socket ever sends. */
export function subscribeMessage(type: 'subscribe' | 'unsubscribe', channel: Channel): string {
  return JSON.stringify({ type, product_ids: [PRODUCT], channels: [channel] });
}

/** The chart's series with the live price as its last point: only after the history's last candle, and only while the
 *  history is fresh (an old one is drawn muted with its time, and a live point would hide the gap). Never mutates. */
export function withLivePoint<C extends { t: number; price: number }>(
  candles: C[], tick: Pick<LiveTick, 'price' | 'at'> | null, historyFresh: boolean,
): (C | { t: number; price: number })[] {
  if (!historyFresh || tick === null || candles.length < 2) return candles;
  if (!(tick.at > candles[candles.length - 1].t)) return candles;
  return [...candles, { t: tick.at, price: tick.price }];
}

export function createLiveFeed(deps: LiveDeps): LiveFeed {
  let holders = 0;
  let perSecond = 0;
  let awake = false;
  let unwatch: (() => void) | null = null;

  let ws: SocketLike | null = null;
  let wsChannel: Channel | null = null;   // subscribed on the open socket; null until it opens
  let heard = false;
  let fails = 0;
  let lastSocketAt = -Infinity;
  let aliveAt = -Infinity;                // this socket's opening, or its last price

  let retryT: unknown = null;
  let pollT: unknown = null;
  let flushT: unknown = null;
  let idleT: unknown = null;
  let backT: unknown = null;
  let quietT: unknown = null;
  let lastHostAt = -Infinity;

  type Heard = Pick<LiveTick, 'price' | 'at' | 'source'>;
  let doubt: Heard | null = null;         // a price too far from the last, waiting for a second

  let pending: Heard | null = null;
  let lastScreenAt = -Infinity;
  let tick: LiveTick | null = null;
  let slow: LiveTick | null = null;
  let lastPush: number | null = null;
  let lastPushAt = -Infinity;

  const fastFns = new Set<() => void>();
  const slowFns = new Set<() => void>();

  const want = (): Channel => (perSecond > 0 ? 'ticker' : 'ticker_batch');
  const clear = (id: unknown): null => { if (id !== null) deps.clearTimer(id); return null; };
  /** Every gap the feed reads, by the device's own clock. One that reads negative — the clock was set back — counts as a long one: it costs an
   *  early price and perhaps the socket, once (closed as a silent one, opened again), never a price that stands still (BL96). */
  const gap = (from: number, to = deps.now()): number => (to < from ? Infinity : to - from);

  /** Is this one to be believed? One far from the last (or, first of a session, from the one saved) waits for another that agrees: from the other source, or a second on. */
  function admit(t: Heard): boolean {
    const last = tick?.price ?? deps.savedPrice?.()?.price ?? null;
    if (last === null || agree(t.price, last)) { doubt = null; return true; }
    if (doubt !== null && agree(t.price, doubt.price)) {
      if (t.source === doubt.source && gap(doubt.at, t.at) < SCREEN_MS) return false;
      doubt = null;
      return true;
    }
    doubt = t;
    return false;
  }

  /** No price of Coinbase's for LIVE_MS, or the site's in its place: the last one stays, and is no longer live. Said once, to every screen; the clock for it runs from the
   *  price itself, across a hide and a show. Looked at once a second, and at every sign of being shown: a phone's sleep stops a timer, never the device's clock. */
  function watchLive(): void {
    quietT = clear(quietT);
    const left = tick?.live ? LIVE_MS - gap(tick.at) : 0;
    if (left > 0) quietT = deps.setTimer(watchLive, Math.min(left, SCREEN_MS));
    else quiet();
  }
  function quiet(): void {
    if (tick?.live) { tick = { ...tick, live: false }; fastFns.forEach((f) => f()); }
    if (slow?.live) { slow = { ...slow, live: false }; slowFns.forEach((f) => f()); }
  }

  function save(price: number, at: number): void {
    if (deps.priceMode() !== 'live') return;
    const moved = lastPush === null || Math.abs(price - lastPush) / lastPush >= PUSH_MOVE;
    if (moved || gap(lastPushAt) >= PUSH_MS) {
      deps.savePrice(price, at);
      lastPush = price;
      lastPushAt = deps.now();
    }
  }

  function accept(h: Heard): void {
    lastScreenAt = deps.now();
    const t: LiveTick = { ...h, live: h.source !== 'host', level: tick === null ? h.price : levelAfter(tick.level, h.price) };
    tick = t;
    watchLive();
    fastFns.forEach((f) => f());
    if (slow === null || gap(slow.at, t.at) >= SLOW_MS - 1_000) {   // a second's slack: a poll lands a little early or late
      slow = tick;   // (as `watchLive` left it: one kept back over a sleep isn't live)
      slowFns.forEach((f) => f());
      save(t.price, t.at);   // weighed here alone: a tick a second never saves more often than the old 10 s poll (v1.1)
    }
  }

  function flush(): void {
    if (pending === null) return;
    const wait = SCREEN_MS - gap(lastScreenAt);
    if (wait <= 0) {
      flushT = clear(flushT);
      const t = pending;
      pending = null;
      accept(t);
    } else if (flushT === null) {
      flushT = deps.setTimer(() => { flushT = null; flush(); }, wait);
    }
  }

  function send(type: 'subscribe' | 'unsubscribe', ch: Channel): void {
    try { ws?.send(subscribeMessage(type, ch)); } catch { /* closed already */ }
  }

  function switchChannel(): void {
    if (ws === null || wsChannel === null || wsChannel === want()) return;   // not open yet: onopen asks for want()
    send('unsubscribe', wsChannel);
    wsChannel = want();
    send('subscribe', wsChannel);
  }

  function connect(): void {
    if (ws !== null || !awake || deps.openSocket === null || fails >= MAX_FAILS) return;
    let s: SocketLike;
    try { s = deps.openSocket(FEED_URL); } catch { fails++; return; }
    ws = s;
    wsChannel = null;
    heard = false;
    aliveAt = deps.now();
    s.onopen = () => {
      if (ws !== s) return;
      aliveAt = deps.now();
      wsChannel = want();
      send('subscribe', wsChannel);
    };
    s.onmessage = (ev) => {
      if (ws !== s) return;
      const price = parseTicker(ev.data);
      if (price === null) return;
      heard = true;
      fails = 0;
      lastSocketAt = aliveAt = deps.now();
      const t: Heard = { price, at: lastSocketAt, source: 'socket' };
      if (!admit(t)) return;
      pending = t;
      flush();
    };
    const gone = (): void => {
      if (ws !== s) return;
      ws = null;
      wsChannel = null;
      if (!heard) fails++;
      if (!awake) return;
      retryT = fails < MAX_FAILS
        ? deps.setTimer(() => { retryT = null; connect(); }, heard ? RETRY_HEARD_MS : RETRY_SILENT_MS)
        : deps.setTimer(() => { retryT = null; fails = MAX_FAILS - 1; connect(); }, RETRY_LONG_MS);   // (six quiet minutes left the poll alone until the app was put away and shown)
    };
    s.onclose = gone;
    s.onerror = () => { try { s.close(); } catch { /* ignore */ } gone(); };
  }

  function pollNow(): void {
    const asked = deps.now();
    deps.fetchSpot().then((price) => {
      if (price === null) { askHost(); return; }
      if (!awake || gap(asked) > QUIET_MS) return;   // (an answer from before a phone's sleep isn't a price of now)
      if (gap(lastSocketAt) <= QUIET_MS) return;   // the socket spoke meanwhile
      const t: Heard = { price, at: deps.now(), source: 'poll' };
      if (admit(t)) accept(t);
      else { pollT = clear(pollT); schedulePoll(SCREEN_MS); }   // held: a second one is asked for in a second, not at the next poll
    }, askHost);   // (the next poll tries again)
  }

  /** Coinbase answered neither way: the app's own host, once in HOST_MS. Only a close newer than the last price heard counts. */
  function askHost(): void {
    if (!awake || deps.fetchHost === undefined || gap(lastSocketAt) <= QUIET_MS || gap(lastHostAt) < HOST_MS - 1_000) return;
    lastHostAt = deps.now();
    deps.fetchHost().then((h) => {
      if (!awake || h === null || gap(lastSocketAt) <= QUIET_MS || h.at <= Math.max(tick?.at ?? 0, deps.savedPrice?.()?.at ?? 0)) return;   // (never back to an older one)
      doubt = null;
      accept({ ...h, source: 'host' });   // (its own last two closes agree: `hostClose`)
    }, () => { /* in a minute again */ });
  }

  function schedulePoll(ms = POLL_MS): void {
    pollT = deps.setTimer(() => {
      pollT = null;
      if (!awake) return;
      if (gap(aliveAt) >= DEAD_MS) ws?.onerror?.();   // it says nothing and isn't closed either (a phone's sleep, a network change): closed here, and its retry is a dropped one's
      if (gap(lastSocketAt) > QUIET_MS) pollNow();
      schedulePoll();
    }, ms);
  }

  function wake(): void {
    watchLive();        // (put away longer than LIVE_MS: the last price isn't live while the first is asked for)
    if (awake) return;
    awake = true;
    fails = 0;
    lastSocketAt = -Infinity;   // (not the site's: once in HOST_MS, however often the app is put away and shown)
    pollNow();          // a price at once, as before
    connect();
    schedulePoll();
  }

  function sleep(): void {
    if (!awake) return;
    awake = false;
    retryT = clear(retryT);
    pollT = clear(pollT);
    flushT = clear(flushT);
    backT = clear(backT);
    quietT = clear(quietT);
    pending = doubt = null;
    const s = ws;
    ws = null;
    wsChannel = null;
    if (s !== null) { try { s.close(); } catch { /* ignore */ } }
  }

  function onVisibility(): void {
    if (holders > 0 && deps.isVisible()) wake(); else sleep();
  }

  function retain(): void {
    holders++;
    idleT = clear(idleT);
    if (unwatch === null) {
      unwatch = deps.onVisibility(onVisibility);
      if (deps.isVisible()) wake();
    }
  }

  function release(): void {
    holders = Math.max(0, holders - 1);
    if (holders > 0 || idleT !== null) return;
    idleT = deps.setTimer(() => {
      idleT = null;
      if (holders > 0) return;
      unwatch?.();
      unwatch = null;
      sleep();
    }, IDLE_MS);
  }

  function once(fn: () => void): () => void {
    let done = false;
    return () => { if (done) return; done = true; fn(); };
  }

  return {
    hold() {
      retain();
      return once(release);
    },
    holdPerSecond() {
      perSecond++;
      backT = clear(backT);
      retain();
      switchChannel();
      return once(() => {
        perSecond = Math.max(0, perSecond - 1);
        if (perSecond === 0 && backT === null) backT = deps.setTimer(() => { backT = null; switchChannel(); }, IDLE_MS);
        release();
      });
    },
    subscribe(fn) {
      fastFns.add(fn);
      retain();
      return once(() => { fastFns.delete(fn); release(); });
    },
    get: () => tick,
    subscribeSlow(fn) {
      slowFns.add(fn);
      retain();
      return once(() => { slowFns.delete(fn); release(); });
    },
    getSlow: () => slow,
    channel: () => wsChannel,
    socketOpen: () => ws !== null,
  };
}
