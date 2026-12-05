import { test, expect, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import { STORE_VERSION, subscribedChannels as subscribed } from './helpers';

/**
 * LIVE on the price chart (BL65): the Dashboard's chart opens on the live strip — the Engine's tape, the market's price
 * second by second — its pill before 1H · 1D · 1W, wherever the chart stands (THIS MONTH, Daily, a viewer's home). The
 * per-second channel is held only while the strip is on screen. A tap goes between the last 5 and the last 30 minutes; a
 * mouse, or a finger sliding sideways, reads the tape. The feed here is fake (page.routeWebSocket): playwright.config.ts
 * resolves Coinbase's hosts nowhere, so no test reaches the real one. Synthetic, round prices. Each assertion carries
 * its tag; a finger's stroke is a real touch (CDP, as `engine.spec.ts`), so the page takes an up-and-down one as a phone
 * does. What the strip reads out is the canvas's own `data-read` (the words it drew).
 */

const SUB = (channel: string): string => JSON.stringify({ type: 'subscribe', product_ids: ['BTC-USD'], channels: [channel] });
const HISTORY = JSON.stringify({ values: [{ x: 1230940800, y: 0.1 }, { x: 1600000000, y: 10000 }, { x: 1780000000, y: 90000 }] });

/** A simple-mode owner on Daily, his price typed (the strip shows the market's all the same). */
const OWNER = `onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: 'manual', btcPrice: 100000`;
const VIEWER = `onboardingComplete: true, viewerMode: true, simpleMode: true, btcPriceMode: 'manual', btcPrice: 100000`;
const seed = (state: string): string => `
  window.__APP_BOOTED = true;
  localStorage.setItem('personal-bloc-store', JSON.stringify({ state: { ${state} }, version: ${STORE_VERSION} }));
  localStorage.setItem('personal-bloc-onboarded', '1');
`;

/** Coinbase's candle rows, newest first ([time s, low, high, open, close, volume]): every close an invented $99,000. */
function candleRows(granularity: number): number[][] {
  const now = Math.floor(Date.now() / 1000);
  const newest = now - (now % granularity);
  return Array.from({ length: 100 }, (_, i) => [newest - i * granularity, 98_990, 99_010, 99_000, 99_000, 1]);
}

/** The fake feed: its sockets, what the app sent each (one list per socket, as `subscribedChannels` reads it), a price in. */
interface Feed { sockets: WebSocketRoute[]; sent: string[][]; tick: (price: string) => void }

/** Init script (PER SECOND): every IntersectionObserver the page makes is kept with its callback and what it watches, so
 *  a test can hand the strip's own observer a batch of entries, as one callback can bring after a fling through it. */
const KEEP_OBSERVERS = `
  (() => {
    const Real = window.IntersectionObserver;
    const made = [];
    window.__observers = made;
    window.IntersectionObserver = class extends Real {
      constructor(cb, opts) { super(cb, opts); made.push({ io: this, cb, targets: [] }); }
      observe(el) { made.find((o) => o.io === this).targets.push(el); super.observe(el); }
    };
  })();
`;

/** The history, a REST price of $100,000 and a fake feed; then the page (`state`'s), at its `landmark`. */
async function open(page: Page, o: { state?: string; landmark?: Locator; observers?: boolean } = {}): Promise<Feed> {
  const feed: Feed = { sockets: [], sent: [], tick: (price) => {
    feed.sockets[feed.sockets.length - 1].send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price }));
  } };
  await page.route(/\/api\/btc-candles/, (route) => {
    const g = Number(new URL(route.request().url()).searchParams.get('granularity')) || 900;
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(candleRows(g)) });
  });
  await page.route(/blockchain\.info/, (r) => r.fulfill({ contentType: 'application/json', body: HISTORY }));
  await page.route(/api\.coinbase\.com\/v2\/prices/, (r) =>
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: '100000.00', base: 'BTC', currency: 'USD' } }) }));
  await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (ws) => {
    const log: string[] = [];
    feed.sockets.push(ws);
    feed.sent.push(log);
    ws.onMessage((m) => { log.push(String(m)); });
  });
  if (o.observers) await page.addInitScript(KEEP_OBSERVERS);
  await page.addInitScript(seed(o.state ?? OWNER));
  await page.goto('/');
  await expect(o.landmark ?? page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
  return feed;
}

const chart = (page: Page) => page.locator('[data-old]');
const strip = (page: Page) => page.locator('canvas[data-live-strip]');
const pill = (page: Page, name: string) => chart(page).getByRole('button', { name, exact: true }).and(page.locator('button'));
/** The canvas as an image, to see whether it moved. */
const pixels = (page: Page) => strip(page).evaluate((c: HTMLCanvasElement) => c.toDataURL());
/** How many of the canvas's pixels are the bitcoin orange (`--btc`, #f7931a) — the line and the pen. */
const orange = (page: Page) => strip(page).evaluate((c: HTMLCanvasElement) => {
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 125 && d[i + 1] < 170 && d[i + 2] < 70 && d[i + 3] > 200) n++;
  return n;
});
/** The frames asked for in half a second — the strip's loop's own pace (nothing else on a resting Daily asks for frames). */
const frames = (page: Page) => page.evaluate(() => new Promise<number>((res) => {
  let n = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb: FrameRequestCallback) => { n++; return raf(cb); };
  setTimeout(() => { window.requestAnimationFrame = raf; res(n); }, 500);
}));
const scrolled = (page: Page): Promise<number> => page.evaluate(() => document.body.scrollTop + document.documentElement.scrollTop);
async function toTop(page: Page): Promise<void> {
  await page.evaluate(() => { document.body.scrollTop = 0; document.documentElement.scrollTop = 0; });
  await page.waitForTimeout(150);
}
/** The page scrolled until the strip is off the screen, whichever box scrolls it. */
async function away(page: Page): Promise<void> {
  await strip(page).evaluate((el) => {
    const by = el.getBoundingClientRect().bottom + 200;
    document.body.scrollTop = by; document.documentElement.scrollTop = by;
  });
}
/** One callback, two entries — "on, then off" — handed to the strip's own observer (`open(page, { observers: true })`),
 *  as a browser can after a fling through it. False if the page kept no observer watching the strip. */
const fling = (page: Page): Promise<boolean> => strip(page).evaluate((cv) => {
  interface Kept { io: IntersectionObserver; cb: IntersectionObserverCallback; targets: Element[] }
  const wrap = cv.parentElement!;
  const kept = ((window as unknown as { __observers?: Kept[] }).__observers ?? []).filter((o) => o.targets.includes(wrap)).pop();
  if (kept === undefined) return false;
  const now = performance.now();
  const entry = (isIntersecting: boolean, time: number): IntersectionObserverEntry =>
    ({ isIntersecting, intersectionRatio: isIntersecting ? 1 : 0, target: wrap, time }) as unknown as IntersectionObserverEntry;
  kept.cb([entry(true, now - 16), entry(false, now)], kept.io);
  return true;
});
/** The readout's words: a moment to the second, and a price to the cent (Daily's dollars). */
const READ = /^\d{1,2}:\d\d:\d\d [AP]M · BTC : \$\d{2,3},\d{3}\.\d\d$/;

test.describe('LIVE on the price chart (BL65)', () => {
  test('⭐ LIVE OPENS — the chart opens on LIVE, its pill before 1H · 1D · 1W: the strip where the chart was, as tall, drawn in the bitcoin orange; the headline keeps the day\'s change; a range brings the chart back', async ({ page }) => {
    // mutations: opening on 1D → red; the strip never drawn → red; the headline's change on the strip's minutes → red
    await open(page);
    expect(await chart(page).locator('button').allTextContents(), 'LIVE OPENS the pills').toEqual(['LIVE', '1H', '1D', '1W']);
    await expect(pill(page, 'LIVE'), 'LIVE OPENS on LIVE').toHaveAttribute('aria-pressed', 'true');
    await expect(pill(page, '1D'), 'LIVE OPENS not on 1D').toHaveAttribute('aria-pressed', 'false');
    await expect(strip(page), 'LIVE OPENS the strip').toBeVisible();
    await expect(strip(page), 'LIVE OPENS the feed, live').toHaveAttribute('data-feed', 'live');
    await expect(strip(page), 'LIVE OPENS the last 5 minutes').toHaveAttribute('data-window', '5');
    await expect(strip(page), 'LIVE OPENS what it says').toHaveAttribute('aria-label', "Bitcoin's live price, the last 5 minutes. Press to show the last 30 minutes.");
    const [s, c] = [(await strip(page).boundingBox())!, (await chart(page).boundingBox())!];
    expect([Math.round(s.height), Math.round(s.width)], 'LIVE OPENS as tall as the chart, as wide').toEqual([120, Math.round(c.width)]);
    await expect.poll(() => orange(page), { message: 'LIVE OPENS drawn: the line and the pen' }).toBeGreaterThan(200);
    await expect(chart(page).locator('.recharts-wrapper'), 'LIVE OPENS the strip in the chart\'s place').toHaveCount(0);
    // the headline: the live price to the cent, and the day's change — $99,000 at the day's start, $100,000 now
    await expect(chart(page).getByText('$100,000.00', { exact: true }), 'LIVE OPENS the headline').toBeVisible();
    await expect(chart(page).getByText('+1.01% (1D)', { exact: true }), 'LIVE OPENS the day\'s change').toBeVisible();
    // a range: the chart as before; LIVE again: the strip
    await pill(page, '1D').click();
    await expect(strip(page), 'LIVE OPENS a range: the strip gone').toHaveCount(0);
    await expect(chart(page).locator('.recharts-wrapper'), 'LIVE OPENS a range: the chart').toBeVisible();
    await expect(pill(page, '1D'), 'LIVE OPENS a range: its pill pressed').toHaveAttribute('aria-pressed', 'true');
    await pill(page, '1H').click();
    await expect(chart(page).getByText(/\(1H\)$/), 'LIVE OPENS a range names its own change').toBeVisible();
    await pill(page, 'LIVE').click();
    await expect(strip(page), 'LIVE OPENS LIVE again').toBeVisible();
    await expect(chart(page).getByText(/\(1D\)$/), 'LIVE OPENS …the day\'s change again').toBeVisible();
  });

  test('⭐ SOCKET LOG — the channel helper holds a socket to the feed\'s own sequence: a second subscribe, the other channel\'s before the first is given back, an unsubscribe of a channel that is off, or any other message comes back "unexpected"; a new socket starts with nothing on', () => {
    // v1.1 (M1). Mutation: the messages folded into a set (v1.0) → red on the second subscribe, on both channels at once
    // and on the stray unsubscribe — the three sequences ONE FEED and LIVE FEED had stopped catching
    const UNSUB = (channel: string): string => JSON.stringify({ type: 'unsubscribe', product_ids: ['BTC-USD'], channels: [channel] });
    const no = (raw: string): string[] => [`unexpected: ${raw}`];
    // the feed's own sequences: nothing yet; either order on open; a switch and back
    expect(subscribed([]), 'SOCKET LOG no socket yet').toEqual([]);
    expect(subscribed([[]]), 'SOCKET LOG a socket, nothing sent').toEqual([]);
    expect(subscribed([[SUB('ticker')]]), 'SOCKET LOG open on the per-second channel').toEqual(['ticker']);
    expect(subscribed([[SUB('ticker_batch'), UNSUB('ticker_batch'), SUB('ticker')]]), 'SOCKET LOG open on the batch, then switch').toEqual(['ticker']);
    expect(subscribed([[SUB('ticker'), UNSUB('ticker'), SUB('ticker_batch')]]), 'SOCKET LOG …and back').toEqual(['ticker_batch']);
    expect(subscribed([[SUB('ticker'), UNSUB('ticker')]]), 'SOCKET LOG between the two: none').toEqual([]);
    // what a set let through
    expect(subscribed([[SUB('ticker'), SUB('ticker')]]), 'SOCKET LOG a second subscribe').toEqual(no(SUB('ticker')));
    expect(subscribed([[SUB('ticker_batch'), SUB('ticker')]]), 'SOCKET LOG the other channel before the first is given back').toEqual(no(SUB('ticker')));
    expect(subscribed([[SUB('ticker_batch'), UNSUB('ticker')]]), 'SOCKET LOG an unsubscribe of a channel that is off').toEqual(no(UNSUB('ticker')));
    expect(subscribed([[UNSUB('ticker_batch')]]), 'SOCKET LOG an unsubscribe before any subscribe').toEqual(no(UNSUB('ticker_batch')));
    // anything but those four messages, to the letter
    const others = [
      JSON.stringify({ type: 'subscribe', product_ids: ['ETH-USD'], channels: ['ticker'] }),
      JSON.stringify({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['level2'] }),
      JSON.stringify({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['ticker', 'ticker_batch'] }),
      JSON.stringify({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['ticker'], amount: 1 }),
      JSON.stringify({ type: 'ping' }),
    ];
    for (const raw of others) expect(subscribed([[raw]]), `SOCKET LOG not the feed's: ${raw}`).toEqual(no(raw));
    // a new socket starts with nothing on: a reconnect's first subscribe is not a second one
    expect(subscribed([[SUB('ticker')], [SUB('ticker')]]), 'SOCKET LOG a reconnect').toEqual(['ticker']);
    expect(subscribed([[SUB('ticker')], []]), 'SOCKET LOG a new socket, nothing sent yet').toEqual([]);
    expect(subscribed([[SUB('ticker'), SUB('ticker')], [SUB('ticker')]]), 'SOCKET LOG an earlier socket\'s fault is kept').toEqual(no(SUB('ticker')));
  });

  test('⭐ PER SECOND — the per-second channel is held only while the strip is on screen: gone with a range, gone scrolled away — and kept away when one observer callback says "on, then off" — back with the strip; one socket throughout', async ({ page }) => {
    // mutations: the channel held by a chart on 1D → red; held while scrolled away → red; never asked for → red; the
    // observer read by any entry, not its newest (v1.0) → red
    const feed = await open(page, { observers: true });
    await expect.poll(() => feed.sockets.length, { message: 'PER SECOND one socket' }).toBe(1);
    await expect.poll(() => subscribed(feed.sent), { message: 'PER SECOND the strip on screen: the per-second channel alone' }).toEqual(['ticker']);
    await pill(page, '1D').click();
    await expect.poll(() => subscribed(feed.sent), { message: 'PER SECOND a range: back to the batch' }).toEqual(['ticker_batch']);
    await pill(page, 'LIVE').click();
    await expect.poll(() => subscribed(feed.sent), { message: 'PER SECOND LIVE again' }).toEqual(['ticker']);
    // scrolled away: the page needs room to scroll the chart off the screen
    await page.evaluate(() => { const room = document.createElement('div'); room.style.height = '1200px'; document.body.appendChild(room); });
    await away(page);
    await expect(strip(page), 'PER SECOND premise: the strip is off the screen').not.toBeInViewport();
    await expect.poll(() => subscribed(feed.sent), { message: 'PER SECOND scrolled away: back to the batch' }).toEqual(['ticker_batch']);
    // v1.1 (C1) — a fling through the strip: one observer callback brings "on, then off". Its newest word is off, so the
    // batch feed stays and no frame is drawn. Mutation: any entry on (`es.some`, v1.0) → red: the per-second channel and
    // the frame loop come back with the strip out of sight, and stay
    expect(await fling(page), 'PER SECOND premise: the strip\'s own observer took the batch').toBe(true);
    await page.waitForTimeout(700);
    expect(subscribed(feed.sent), 'PER SECOND on, then off in one callback: the batch feed still').toEqual(['ticker_batch']);
    await expect.poll(() => frames(page), { message: 'PER SECOND …and no frame loop' }).toBe(0);
    await expect(strip(page), 'PER SECOND premise: still off the screen').not.toBeInViewport();
    await toTop(page);
    await expect(strip(page), 'PER SECOND premise: back on screen').toBeInViewport();
    await expect.poll(() => subscribed(feed.sent), { message: 'PER SECOND back on screen' }).toEqual(['ticker']);
    expect(feed.sockets.length, 'PER SECOND one socket throughout').toBe(1);
    expect(feed.sent.flat().filter((m) => m === SUB('ticker')).length, 'PER SECOND premise: asked for three times, never twice at once').toBe(3);
  });

  test('⭐ AWAY — prices that land while the strip is scrolled away are on the tape when it comes back', async ({ page }) => {
    // mutation: prices heard in frames alone (a straight line across the time away) → red
    const feed = await open(page);
    await expect.poll(() => subscribed(feed.sent), { message: 'AWAY premise: on screen, the per-second channel' }).toEqual(['ticker']);
    await expect(strip(page), 'AWAY premise: the feed, live').toHaveAttribute('data-feed', 'live');
    await page.evaluate(() => { const room = document.createElement('div'); room.style.height = '1200px'; document.body.appendChild(room); });
    await away(page);
    await expect(strip(page), 'AWAY premise: off the screen').not.toBeInViewport();
    await expect.poll(() => subscribed(feed.sent), { message: 'AWAY premise: on the batch feed there' }).toEqual(['ticker_batch']);
    // three prices land while it is away — a second apart, as the feed lets them through
    for (const price of ['100777.00', '100888.00', '100999.00']) {
      await page.waitForTimeout(1_100);
      feed.tick(price);
    }
    await page.waitForTimeout(300);
    await toTop(page);
    await expect(strip(page), 'AWAY premise: back on screen').toBeInViewport();
    // the pen rests at the last; the two before it are on the tape: a mouse drawn back from the pen reads each in turn
    const s = (await strip(page).boundingBox())!;
    const read = new Set<string>();
    for (let x = s.width - 20; x >= s.width - 60 && read.size < 3; x -= 0.5) {
      await page.mouse.move(s.x + x, s.y + 60);
      await page.waitForTimeout(40);
      const r = /BTC : (\$[\d,]+\.\d\d)$/.exec((await strip(page).getAttribute('data-read')) ?? '');
      if (r !== null && r[1] !== '$100,000.00') read.add(r[1]);
    }
    expect([...read].sort(), 'AWAY all three are on the tape').toEqual(['$100,777.00', '$100,888.00', '$100,999.00']);
  });

  test('⭐ TICKS — the strip follows the feed second by second: the pen\'s price is the last one heard, the headline with it', async ({ page }) => {
    // mutation: the strip on its history alone → red
    const feed = await open(page);
    await expect.poll(() => subscribed(feed.sent), { message: 'TICKS premise: the per-second channel' }).toEqual(['ticker']);
    await expect(strip(page), 'TICKS premise: the feed, live').toHaveAttribute('data-feed', 'live');
    const s = (await strip(page).boundingBox())!;
    for (const price of ['100040.00', '100090.00', '100250.00']) {
      await page.waitForTimeout(1_100);
      feed.tick(price);
      await expect(chart(page).getByText(`$${Number(price).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, { exact: true }), `TICKS the headline at ${price}`).toBeVisible();
    }
    // a mouse at the pen reads the newest price the tape holds
    await page.mouse.move(s.x + s.width - 22, s.y + 60);
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'TICKS the pen\'s price' }).toMatch(/ · BTC : \$100,250\.00$/);
    // …and one at the left end, a minute's close from the history
    await page.mouse.move(s.x + 12, s.y + 60);
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'TICKS the history behind it' }).toMatch(/ · BTC : \$99,000\.00$/);
  });

  test('⭐ WINDOW — a tap goes between the last 5 and the last 30 minutes, a key too; the window is not remembered', async ({ page }) => {
    // mutations: a tap does nothing → red; the window kept across a reload or a range → red
    await open(page);
    await expect(strip(page), 'WINDOW premise: it opens on 5').toHaveAttribute('data-window', '5');
    await strip(page).tap({ position: { x: 150, y: 60 } });
    await expect(strip(page), 'WINDOW a tap: 30 minutes').toHaveAttribute('data-window', '30');
    await expect(strip(page), 'WINDOW it says so').toHaveAttribute('aria-label', "Bitcoin's live price, the last 30 minutes. Press to show the last 5 minutes.");
    expect(await strip(page).getAttribute('data-read'), 'WINDOW a tap reads nothing').toBe('');
    await strip(page).tap({ position: { x: 150, y: 60 } });
    await expect(strip(page), 'WINDOW a tap again: 5').toHaveAttribute('data-window', '5');
    // a keyboard: it is in the tab order, a button by name; Enter and Space press it
    await strip(page).focus();
    await expect(page.getByRole('button', { name: /^Bitcoin's live price, the last 5 minutes\./ }), 'WINDOW a button by name').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(strip(page), 'WINDOW Enter').toHaveAttribute('data-window', '30');
    await page.keyboard.press('Space');
    await expect(strip(page), 'WINDOW Space').toHaveAttribute('data-window', '5');
    expect(await scrolled(page), 'WINDOW Space scrolls nothing').toBe(0);
    // not remembered: a range and back, or a reload, opens on 5 again
    await page.keyboard.press('Enter');
    await expect(strip(page), 'WINDOW premise: on 30 before the range').toHaveAttribute('data-window', '30');
    await pill(page, '1W').click();
    await pill(page, 'LIVE').click();
    await expect(strip(page), 'WINDOW a range and back: 5 again').toHaveAttribute('data-window', '5');
    await strip(page).tap({ position: { x: 150, y: 60 } });
    await expect(strip(page), 'WINDOW premise: on 30 before the reload').toHaveAttribute('data-window', '30');
    await page.reload();
    await expect(strip(page), 'WINDOW a reload: 5 again, on LIVE again').toHaveAttribute('data-window', '5');
    expect(await page.evaluate(() => JSON.stringify(localStorage).includes('window')), 'WINDOW nothing kept').toBe(false);
  });

  test('⭐ READ — the strip reads out as the chart\'s tooltip: a finger sliding along it, kept where it lets go until the next touch — which only takes it away; an up-and-down stroke still scrolls; a mouse\'s goes with it', async ({ page }) => {
    // mutations: a finger reads nothing → red; its readout gone on letting go → red; the touch that takes it away
    // changes the window → red; a short slide's release taken for a tap → red
    await page.emulateMedia({ reducedMotion: 'reduce' });   // still frames: what changes is the readout alone
    await open(page);
    await expect(strip(page), 'READ premise: the feed, live').toHaveAttribute('data-feed', 'live');
    expect(await strip(page).getAttribute('data-read'), 'READ premise: none until asked').toBe('');
    const c = (await strip(page).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent',
      { type, touchPoints: x === undefined ? [] : [{ x: c.x + x, y: c.y + y! }] });
    await touch('touchStart', 40, 60);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', 40 + i * 10, 60 + (i % 2)); await page.waitForTimeout(16); }
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'READ a finger sliding along it reads it' }).toMatch(READ);
    await touch('touchEnd');
    await page.waitForTimeout(300);
    const kept = await strip(page).getAttribute('data-read');
    expect(kept, 'READ it stays where the finger let go').toMatch(READ);
    await expect(strip(page), 'READ a readout is no tap: the window stays').toHaveAttribute('data-window', '5');
    // pinned to its moment: a second on, the same words
    await page.waitForTimeout(1_200);
    expect(await strip(page).getAttribute('data-read'), 'READ pinned to its moment').toBe(kept);
    // the next touch only takes it away
    await page.touchscreen.tap(c.x + 250, c.y + 60);
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'READ the next touch takes it away' }).toBe('');
    await expect(strip(page), 'READ …and changes nothing else').toHaveAttribute('data-window', '5');
    // and the one after is a tap again
    await page.touchscreen.tap(c.x + 250, c.y + 60);
    await expect(strip(page), 'READ premise: a tap, once the readout is gone').toHaveAttribute('data-window', '30');
    await page.touchscreen.tap(c.x + 250, c.y + 60);
    await expect(strip(page), 'READ premise: back on 5').toHaveAttribute('data-window', '5');
    // a short slide — 12 px, which a browser still ends with a click — reads too, and letting go is no tap
    await touch('touchStart', 60, 60);
    await touch('touchMove', 66, 60);
    await touch('touchMove', 72, 60);
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'READ a short slide reads' }).toMatch(READ);
    await touch('touchEnd');
    await page.waitForTimeout(400);
    await expect(strip(page), 'READ a short slide\'s release is no tap').toHaveAttribute('data-window', '5');
    expect(await strip(page).getAttribute('data-read'), 'READ …and its readout stays').toMatch(READ);
    await page.touchscreen.tap(c.x + 250, c.y + 60);
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'READ taken away again' }).toBe('');
    // an up-and-down stroke from the strip scrolls the page: no readout, no tap
    await page.evaluate(() => { const room = document.createElement('div'); room.style.height = '600px'; document.body.appendChild(room); });
    await toTop(page);
    const c2 = (await strip(page).boundingBox())!;
    const touch2 = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent',
      { type, touchPoints: x === undefined ? [] : [{ x: c2.x + x, y: c2.y + y! }] });
    await touch2('touchStart', 120, 100);
    for (let i = 1; i <= 10; i++) { await touch2('touchMove', 120 + (i % 2), 100 - i * 18); await page.waitForTimeout(16); }
    await touch2('touchEnd');
    await expect.poll(() => scrolled(page), { message: 'READ an up-and-down stroke scrolls the page' }).toBeGreaterThan(40);
    expect(await strip(page).getAttribute('data-read'), 'READ …and reads nothing').toBe('');
    await expect(strip(page), 'READ …and is no tap').toHaveAttribute('data-window', '5');
    await toTop(page);
    // a mouse: over the strip it reads; off it, gone; a click changes the window and the readout goes on
    const c3 = (await strip(page).boundingBox())!;
    await page.mouse.move(c3.x + 100, c3.y + 60);
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'READ a mouse over it reads it' }).toMatch(READ);
    await page.mouse.click(c3.x + 100, c3.y + 60);
    await expect(strip(page), 'READ a mouse\'s click: the window').toHaveAttribute('data-window', '30');
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'READ …its readout goes on' }).toMatch(READ);
    await page.mouse.move(c3.x + 100, c3.y + 260);
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'READ off it, gone' }).toBe('');
  });

  test('⭐ STILL — the frame loop runs only on screen and in motion: none scrolled away, none under reduced motion — where each price is still drawn, and the tape keeps the time', async ({ page }) => {
    // mutations: a loop off screen → red; a loop under reduced motion → red; a reduced-motion strip frozen → red
    const feed = await open(page);
    await expect.poll(() => subscribed(feed.sent), { message: 'STILL premise: the per-second channel' }).toEqual(['ticker']);
    await expect(strip(page), 'STILL premise: the feed, live').toHaveAttribute('data-feed', 'live');
    await page.waitForTimeout(700);   // the headline's count has finished: only the strip asks for frames
    expect(await frames(page), 'STILL premise: on screen, in motion, the loop runs').toBeGreaterThan(10);
    await page.evaluate(() => { const room = document.createElement('div'); room.style.height = '1200px'; document.body.appendChild(room); });
    await away(page);
    await expect(strip(page), 'STILL premise: off the screen').not.toBeInViewport();
    await expect.poll(() => frames(page), { message: 'STILL scrolled away: no loop' }).toBe(0);
    await toTop(page);
    await expect.poll(() => frames(page), { message: 'STILL back on screen: the loop again' }).toBeGreaterThan(10);
    // reduced motion: no loop, yet a price is drawn when it lands, and the tape moves on with the clock
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => frames(page), { message: 'STILL reduced motion: no loop' }).toBe(0);
    expect(await orange(page), 'STILL reduced motion keeps the line').toBeGreaterThan(200);
    const before = await pixels(page);
    await page.waitForTimeout(1_100);
    feed.tick('100600.00');
    await expect.poll(() => pixels(page), { message: 'STILL reduced motion: a price is drawn' }).not.toBe(before);
    await page.mouse.move(200, 400);
    await page.waitForTimeout(1_300);   // the headline's count over
    const rest = await pixels(page);
    await expect.poll(() => pixels(page), { message: 'STILL reduced motion: the tape keeps the time with no price', timeout: 8_000 }).not.toBe(rest);
  });

  test('⭐ NARROW — four pills never cover the price: on a 280 px phone they go under it, at the right; the strip follows its slot narrower and wider; nothing runs past the screen', async ({ page }) => {
    // mutation: the head row unwrapped (the LIVE pill over a six-figure price to the cent) → red
    await open(page);
    const price = chart(page).getByText('$100,000.00', { exact: true });
    await expect(price, 'NARROW premise: the headline').toBeVisible();
    const box = (l: Locator) => l.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
    const past = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const stripFits = async (): Promise<boolean> => {
      const [s, w] = [await box(strip(page)), await box(chart(page))];
      const px = await strip(page).evaluate((c: HTMLCanvasElement) => c.width / (window.devicePixelRatio || 1));
      return Math.round(s.left) === Math.round(w.left) && Math.round(s.right) === Math.round(w.right) && Math.abs(px - (w.right - w.left)) <= 1;
    };
    // at 390 they share the price's line
    expect((await box(pill(page, 'LIVE'))).top, 'NARROW at 390: one line').toBeLessThan((await box(price)).bottom);
    expect((await box(pill(page, 'LIVE'))).left, 'NARROW at 390: clear of the price').toBeGreaterThan((await box(price)).right);
    await expect.poll(stripFits, { message: 'NARROW at 390: the strip, the chart\'s width, drawn at it' }).toBe(true);
    // narrower: the pills under the price, the strip with its slot
    await page.setViewportSize({ width: 280, height: 700 });
    await expect.poll(async () => (await box(pill(page, 'LIVE'))).top >= (await box(price)).bottom, { message: 'NARROW at 280: the pills under the price' }).toBe(true);
    const [last, live, wrap] = [await box(pill(page, '1W')), await box(pill(page, 'LIVE')), await box(chart(page))];
    expect(Math.round(wrap.right - wrap.left), 'NARROW premise: the chart narrowed with the phone').toBe(248);
    expect(Math.round(last.right), 'NARROW at the right').toBe(Math.round(wrap.right));
    expect(live.left, 'NARROW inside the chart').toBeGreaterThanOrEqual(wrap.left);
    await expect.poll(stripFits, { message: 'NARROW at 280: the strip narrowed with its slot' }).toBe(true);
    expect(await past(), 'NARROW nothing past the screen').toBe(0);
    // and wider again
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await box(pill(page, 'LIVE'))).top < (await box(price)).bottom, { message: 'NARROW back at 390: one line' }).toBe(true);
    await expect.poll(stripFits, { message: 'NARROW back at 390: the strip widened' }).toBe(true);
    expect(await past(), 'NARROW back at 390: nothing past the screen').toBe(0);
  });

  test('⭐ VIEWER — a viewer\'s home opens on LIVE too, the market\'s price in whole dollars; the per-second channel is held there as well', async ({ page }) => {
    // mutation: LIVE for the owner alone → red
    const feed = await open(page, { state: VIEWER, landmark: page.getByText(/^Good (morning|afternoon|evening)/) });
    await expect(pill(page, 'LIVE'), 'VIEWER on LIVE').toHaveAttribute('aria-pressed', 'true');
    await expect(strip(page), 'VIEWER the strip').toBeVisible();
    await expect(strip(page), 'VIEWER premise: the feed, live').toHaveAttribute('data-feed', 'live');
    await expect.poll(() => subscribed(feed.sent), { message: 'VIEWER the per-second channel' }).toEqual(['ticker']);
    await expect(chart(page).getByText('$100,000', { exact: true }), 'VIEWER the headline, whole dollars').toBeVisible();
    const s = (await strip(page).boundingBox())!;
    await page.mouse.move(s.x + s.width - 22, s.y + 60);
    await expect.poll(() => strip(page).getAttribute('data-read'), { message: 'VIEWER the readout, whole dollars' }).toMatch(/^\d{1,2}:\d\d:\d\d [AP]M · BTC : \$100,000$/);
  });
});
