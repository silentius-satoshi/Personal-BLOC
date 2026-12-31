import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { openAlmanacFace, STORE_VERSION, subscribedChannels as subscribed } from './helpers';

/**
 * The live price (BL64): one feed for the app — Coinbase's batch feed while the app is on screen, a price at most once a
 * second on screen, today's REST price when the feed is silent, and the saved price by the rule it always had. The feed
 * here is fake (page.routeWebSocket): playwright.config.ts resolves Coinbase's hosts nowhere, so no test reaches the real
 * one. Synthetic, round prices.
 *
 * BL65 — the Dashboard's chart opens on its LIVE strip, which holds the per-second channel while it is on screen
 * (`liveChart.spec.ts`, PER SECOND): on Daily the one socket carries that channel; on a screen with no strip and no
 * Engine, the batch feed.
 */

const HISTORY = JSON.stringify({ values: [{ x: 1230940800, y: 0.1 }, { x: 1600000000, y: 10000 }, { x: 1780000000, y: 90000 }] });

/** A simple-mode owner on Daily; `live` sets the saved price's mode. */
const seed = (mode: 'live' | 'manual'): string => `
  window.__APP_BOOTED = true;
  localStorage.setItem('personal-bloc-store', JSON.stringify({
    state: { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: '${mode}', btcPrice: 100000 },
    version: ${STORE_VERSION}
  }));
  localStorage.setItem('personal-bloc-onboarded', '1');
`;

/**
 * Counts each component's renders, by name, from React's devtools hook — the way React DevTools tells a render from a
 * bailout: a function component's fiber carries PerformedWork (1) when it ran, and a subtree React skipped is the very
 * same child as before, so the walk stops there.
 */
const RENDER_COUNTER = `
  window.__renders = {};
  (function () {
    function nameOf(f) {
      var t = f.type;
      if (!t) return null;
      if (typeof t === 'function') return t.displayName || t.name || null;
      if (t.type && typeof t.type === 'function') return t.type.displayName || t.type.name || null;
      if (t.render) return t.render.displayName || t.render.name || null;
      return null;
    }
    function visit(f) {
      if (f.tag === 0 || f.tag === 11 || f.tag === 14 || f.tag === 15) {
        var rendered = f.alternate === null || (f.flags & 1) === 1;
        var n = rendered ? nameOf(f) : null;
        if (n) window.__renders[n] = (window.__renders[n] || 0) + 1;
      }
      var c = f.child;
      if (f.alternate !== null && c === f.alternate.child) return;
      while (c) { visit(c); c = c.sibling; }
    }
    var hook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      renderers: new Map(), supportsFiber: true, isDisabled: false,
      inject: function (r) { var id = hook.renderers.size + 1; hook.renderers.set(id, r); return id; },
      onScheduleFiberRoot: function () {}, onCommitFiberUnmount: function () {}, onPostCommitFiberRoot: function () {},
      checkDCE: function () {},
      onCommitFiberRoot: function (id, root) { try { visit(root.current); } catch (e) { /* never break the app */ } },
    };
  })();
`;

/** Coinbase's candle rows, newest first ([time s, low, high, open, close, volume]), the newest bucket now, closing at `close`. */
function candleRows(granularity: number, close: number): number[][] {
  const now = Math.floor(Date.now() / 1000);
  const newest = now - (now % granularity);
  return Array.from({ length: 100 }, (_, i) => {
    const c = close - i * 3;
    return [newest - i * granularity, c - 10, c + 10, c, c, 1];
  });
}

/** `sent`: what the app sent each socket, one list per socket (as `subscribedChannels` reads it). */
interface Feed { sockets: WebSocketRoute[]; sent: string[][]; tick: (price: string) => void }

/** A price more than a tenth from the last: it waits for a second that agrees, a second on (Batch 1b, rule 5) — so it is sent twice, a second apart. */
async function leap(feed: Feed, price: string, aSecond: () => Promise<void>): Promise<void> {
  feed.tick(price);
  await aSecond();
  feed.tick(price);
}

/** Daily, with a Coinbase loan: $50,000 on 1 ₿ — 50.0% at the $100,000 saved, its liquidation price $58,139.53 (BL72). */
const seedLoan = (mode: 'live' | 'manual'): string => `
  window.__APP_BOOTED = true;
  localStorage.setItem('personal-bloc-store', JSON.stringify({
    state: { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: '${mode}', btcPrice: 100000,
      hasCbLoan: true, cbLoanBalance: 50000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1,
      strikeCollateralBtc: 0.5, advisorActualBlocBalance: 10000, creditLine: 30000 },
    version: ${STORE_VERSION}
  }));
  localStorage.setItem('personal-bloc-onboarded', '1');
`;

/** Full mode on the Emergency tab with a Coinbase loan (50% LTV at the saved price); the saved price written at `atMs`. */
const seedConsole = (atMs: number): string => `
  window.__APP_BOOTED = true;
  localStorage.setItem('personal-bloc-store', JSON.stringify({
    state: { onboardingComplete: true, simpleMode: false, activeTab: 'liqsim', btcPriceMode: 'live', btcPrice: 100000,
      btcPriceUpdatedAt: ${atMs}, hasCbLoan: true, cbLoanBalance: 50000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1 },
    version: ${STORE_VERSION}
  }));
  localStorage.setItem('personal-bloc-onboarded', '1');
`;

/** The history (`site: false`: the app's own site refused too), the REST price (`spot`, or none) and a fake feed; then Daily (or `seed`'s page, at its `landmark`). */
async function open(page: Page, o: {
  mode?: 'live' | 'manual'; spot?: string | null; site?: false; feed?: boolean; counter?: boolean; seed?: string; landmark?: string;
} = {}): Promise<Feed> {
  const feed: Feed = { sockets: [], sent: [], tick: (price) => {
    const ws = feed.sockets[feed.sockets.length - 1];
    ws.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price }));
  } };
  await page.route(/\/api\/btc-candles/, (route) => {
    if (o.site === false) return route.abort();
    const g = Number(new URL(route.request().url()).searchParams.get('granularity')) || 900;
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(candleRows(g, 99_000)) });
  });
  await page.route(/blockchain\.info/, (r) => r.fulfill({ contentType: 'application/json', body: HISTORY }));
  const spot = o.spot === undefined ? '100000.00' : o.spot;
  await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => (spot === null ? r.abort()
    : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: spot, base: 'BTC', currency: 'USD' } }) })));
  if (o.feed !== false) {
    await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (ws) => {
      const log: string[] = [];
      feed.sockets.push(ws);
      feed.sent.push(log);
      ws.onMessage((m) => { log.push(String(m)); });
    });
  }
  if (o.counter) await page.addInitScript(RENDER_COUNTER);
  await page.addInitScript(o.seed ?? seed(o.mode ?? 'manual'));
  await page.goto('/');
  if (o.landmark !== undefined) await expect(page.getByText(o.landmark, { exact: true })).toBeVisible({ timeout: 15_000 });
  else await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
  return feed;
}

const chart = (page: Page) => page.locator('[data-old]');
const saved = (page: Page): Promise<number> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('personal-bloc-store') ?? '{}').state.btcPrice as number);

test.describe('the live price (BL64)', () => {
  test('⭐ ONE FEED — one socket for the app, asking only for BTC-USD\'s feed: the batch feed wherever no LIVE strip and no Engine is on screen, kept across screens', async ({ page }) => {
    // mutations: a socket per screen → red; the per-second feed by default (kept off Daily) → red
    const feed = await open(page);
    await expect.poll(() => feed.sockets.length, { message: 'ONE FEED opened' }).toBe(1);
    // Daily's chart opens on its LIVE strip (BL65): one channel, the per-second one — never both
    await expect.poll(() => subscribed(feed.sent), { message: 'ONE FEED on Daily: the strip\'s per-second channel alone' }).toEqual(['ticker']);
    await page.getByLabel('Almanac').click();
    await openAlmanacFace(page, 'Power Law');
    await expect(page.getByText('The model', { exact: true })).toBeVisible();
    await expect.poll(() => subscribed(feed.sent), { message: 'ONE FEED no strip, no Engine: the batch feed alone' }).toEqual(['ticker_batch']);
    await page.getByRole('button', { name: 'Almanac', exact: true }).and(page.locator('button:not([aria-label])')).click();   // ‹ Almanac (BL67)
    await page.waitForTimeout(1_500);
    expect(feed.sockets.length, 'ONE FEED across screens').toBe(1);
    expect(subscribed(feed.sent), 'ONE FEED the batch feed still, and nothing else sent').toEqual(['ticker_batch']);
  });

  test('⭐ CHART — the Dashboard\'s price chart follows the feed: its headline and last point', async ({ page }) => {
    // mutation: the chart on its history alone → red
    const feed = await open(page);
    await expect(chart(page).getByText('$100,000', { exact: true }), 'CHART the REST price at once').toBeVisible();
    await expect.poll(() => feed.sockets.length).toBe(1);
    feed.tick('101234.56');
    await expect(chart(page).getByText('$101,235', { exact: true }), 'CHART a tick, in whole dollars (BL72)').toBeVisible();
    await page.waitForTimeout(1_100);
    feed.tick('101250.00');
    await expect(chart(page).getByText('$101,250', { exact: true }), 'CHART the next').toBeVisible();
  });

  test('⭐ FRAME — a tick re-renders the chart, never the app\'s frame or the screen under it', async ({ page }) => {
    // mutation: AppShell reading the live price → red (it re-renders on every tick). Manual mode here: the Safety card's
    // figures stand at the typed price, so a tick re-renders it no more than before (BL72's live figures: FIGURES FRAME)
    // BL65 — the chart is on its LIVE strip here: the strip (`LiveStripCanvas`, memoized) renders on each tick too, and
    // the card the chart sits in never does.
    const feed = await open(page, { counter: true });
    await expect(chart(page).getByText('$100,000', { exact: true })).toBeVisible();
    await expect.poll(() => feed.sockets.length).toBe(1);
    await page.waitForTimeout(1_500);
    // The counter sees them (it isn't vacuous): each rendered at the start.
    const atStart = await page.evaluate(() => (window as unknown as { __renders: Record<string, number> }).__renders);
    for (const n of ['AppShell', 'DailyModeView', 'SafetyDashboard', 'PriceChart', 'LiveStripCanvas']) expect(atStart[n] ?? 0, `FRAME the counter sees ${n}`).toBeGreaterThan(0);
    await page.evaluate(() => { (window as unknown as { __renders: Record<string, number> }).__renders = {}; });
    for (let i = 1; i <= 5; i++) {
      feed.tick(String(100_000 + i * 10));
      await page.waitForTimeout(1_200);
    }
    await expect(chart(page).getByText('$100,050', { exact: true })).toBeVisible();
    const renders = await page.evaluate(() => (window as unknown as { __renders: Record<string, number> }).__renders);
    expect(renders.PriceChart ?? 0, 'FRAME the chart, on each tick').toBeGreaterThanOrEqual(5);
    expect(renders.LiveStripCanvas ?? 0, 'FRAME its strip with it').toBeGreaterThanOrEqual(5);
    // …once a price, never once a frame of the headline's count (measured: the chart 125 renders over these five ticks,
    // the strip 5). Mutation: the strip not memoized → red
    expect(renders.LiveStripCanvas ?? 0, 'FRAME the strip, once a price').toBeLessThanOrEqual(10);
    expect(renders.AppShell ?? 0, 'FRAME never the frame').toBe(0);
    expect(renders.DailyModeView ?? 0, 'FRAME never the screen').toBe(0);
    expect(renders.SafetyDashboard ?? 0, 'FRAME never the card the chart sits in').toBe(0);
  });

  test('⭐ SAVED PRICE — live mode: the saved price moves on a 0.1% move, weighed on the slow snapshot, never on every tick', async ({ page }) => {
    // mutations: every tick saved (v1.0's rule) → red; a 0.1% move never saved → red
    await page.clock.install();                                       // at today's time: the live point follows the candles
    const feed = await open(page, { mode: 'live' });
    await expect.poll(() => saved(page), { message: 'SAVED PRICE the REST price' }).toBe(100_000);
    await expect.poll(() => feed.sockets.length).toBe(1);
    // The installed clock moves only when told: a second past the REST price, each tick shows at once; runFor lets the
    // headline's count finish (its frames ride the same clock).
    await page.clock.fastForward(1_100);
    feed.tick('100050.00');                                           // +0.05%
    await page.clock.runFor(600);
    await expect(chart(page).getByText('$100,050', { exact: true })).toBeVisible();
    expect(await saved(page), 'SAVED PRICE under 0.1%: unchanged').toBe(100_000);
    await page.clock.fastForward(1_100);
    feed.tick('100200.00');                                           // +0.2%, the slow snapshot not yet due
    await page.clock.runFor(600);
    await expect(chart(page).getByText('$100,200', { exact: true }), 'SAVED PRICE on screen at once').toBeVisible();
    expect(await saved(page), 'SAVED PRICE not on the tick').toBe(100_000);
    await page.clock.fastForward(9_000);
    feed.tick('100200.00');                                           // the next slow snapshot
    await expect.poll(() => saved(page), { message: 'SAVED PRICE a 0.1% move, at the snapshot' }).toBe(100_200);
  });

  test('⭐ LIVE FIGURES — live mode: the Journal\'s Safety card and the Dashboard\'s gauges ride the live price, as the Engine\'s figures do, before the saved price moves (BL72)', async ({ page }) => {
    // The owner's look of 2026-12-09: "the dashboard and journal's LTV and usage % does not seem to adjust in real-time like
    // it does for the engine page's LTV/buffer %s". Invented round figures: $50,000 owed on 1 ₿ at Coinbase — 50.0% at
    // $100,000, its liquidation price $50,000 ÷ 0.86 = $58,139.53, a 41.86% buffer; at $100,200, 49.9% and 41.97% (floored).
    // And Strike's line bound by its collateral: 0.5 ₿ at a $30,000 line, $10,000 drawn — its limit 0.5 × price × 50%, so
    // $15,000.00 available at $100,000, $15,050.00 at $100,200, on the card and on Daily's trio alike.
    // Mutations: the card's or the gauges' figures on the saved price (v1.1) → red; the Dashboard's trusted path on its
    // inputs' saved price (this piece's first cut) → red; Daily's trio on the saved price (v1.0 — Claude Code's lead 1) → red
    await page.clock.install();                                       // the slow snapshot only when told: the saved price stays
    const feed = await open(page, { seed: seedLoan('live') });
    await expect(page.getByText('50.0% LTV', { exact: true }), 'LIVE FIGURES premise: the card at the REST price').toBeVisible();
    await expect(page.getByText(/41\.86% buffer/).first(), 'LIVE FIGURES premise: its buffer').toBeVisible();
    await expect(page.getByText(/· \$15,000\.00 available$/), 'LIVE FIGURES premise: the card\'s Strike line').toBeVisible();
    await expect(page.getByText('$15,000.00', { exact: true }), 'LIVE FIGURES premise: Daily\'s trio, the same').toBeVisible();
    await expect.poll(() => feed.sockets.length).toBe(1);
    await page.clock.fastForward(1_100);
    feed.tick('100200.00');                                           // +0.2%: saved only at the next slow snapshot
    await page.clock.runFor(600);
    await expect(page.getByText('49.9% LTV', { exact: true }), 'LIVE FIGURES the card\'s level, at the live price').toBeVisible();
    await expect(page.getByText(/41\.97% buffer/).first(), 'LIVE FIGURES the card\'s buffer, at the live price').toBeVisible();
    await expect(page.getByText(/· \$15,050\.00 available$/), 'LIVE FIGURES the card\'s Strike line, at the live price').toBeVisible();
    await expect(page.getByText('$15,050.00', { exact: true }), 'LIVE FIGURES Daily\'s trio, at the same price: the two agree').toBeVisible();
    expect(await saved(page), 'LIVE FIGURES premise: the saved price has not moved').toBe(100_000);
    // the Dashboard's gauge: the same price
    await page.locator('[data-owner-header]').getByLabel('Dashboard', { exact: true }).click();
    await expect(page.getByLabel('Coinbase LTV 49.9%', { exact: true }), 'LIVE FIGURES the Dashboard\'s gauge, at the live price').toBeVisible();
    await page.clock.fastForward(1_100);
    feed.tick('100000.00');
    await page.clock.runFor(600);
    await expect(page.getByLabel('Coinbase LTV 50%', { exact: true }), 'LIVE FIGURES …and back with it').toBeVisible();
    expect(await saved(page), 'LIVE FIGURES premise: still the saved price').toBe(100_000);
  });

  test('⭐ LIVE FIGURES — manual mode: a typed price stands on the card and the gauges, whatever the feed says (BL72)', async ({ page }) => {
    // Mutation: the hook blind to manual mode (it hears the feed and calls its price live) → red. The rule's own manual
    // branch dropped is NOT red here: the hook hears no price in manual mode, so the rule never sees one (shownPrice.test
    // SHOWN PRICE holds that branch)
    const feed = await open(page, { seed: seedLoan('manual') });
    await expect(page.getByText('50.0% LTV', { exact: true }), 'LIVE FIGURES manual premise: the card at the typed price').toBeVisible();
    await expect.poll(() => feed.sockets.length).toBe(1);
    await page.waitForTimeout(1_100);
    feed.tick('100200.00');
    await expect(chart(page).getByText('$100,200', { exact: true }), 'LIVE FIGURES manual premise: the chart heard it').toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.getByText('50.0% LTV', { exact: true }), 'LIVE FIGURES manual: the card stands').toBeVisible();
    await expect(page.getByText('$15,000.00', { exact: true }), 'LIVE FIGURES manual: Daily\'s trio stands').toBeVisible();
    await page.locator('[data-owner-header]').getByLabel('Dashboard', { exact: true }).click();
    await expect(page.getByLabel('Coinbase LTV 50%', { exact: true }), 'LIVE FIGURES manual: the gauge stands').toBeVisible();
  });

  test('⭐ CREDIT USED — live mode: the card\'s "% used" and the Dashboard\'s credit gauge ride the live price, as the "$X of $Y" beside them does (BL73)', async ({ page }) => {
    // The owner, 2026-12-10: "% used" counts against what Strike lets you borrow now. The seed's Strike line is bound by its
    // collateral: $10,000 drawn on a $30,000 line, 0.5 ₿ — Strike lends 0.5 × price × 50%: $25,000 at $100,000 (40% used),
    // $20,000 at $80,000 (50%). Mutations: the figure kept on the line's share (33%, as before BL73) → red; the Dashboard's
    // gauge on its own figure → red
    await page.clock.install();                                       // the slow snapshot only when told: the saved price stays
    const feed = await open(page, { seed: seedLoan('live') });
    await expect(page.getByText('40% used', { exact: true }), 'CREDIT USED the card at $100,000: $10,000 of $25,000').toBeVisible();
    await expect(page.getByText(/^\$10,000\.00 of \$25,000\.00 · \$15,000\.00 available$/), 'CREDIT USED premise: the line beside it').toBeVisible();
    await expect.poll(() => feed.sockets.length).toBe(1);
    await page.clock.fastForward(1_100);
    await leap(feed, '80000.00', () => page.clock.fastForward(1_100));
    await page.clock.runFor(600);
    await expect(page.getByText('50% used', { exact: true }), 'CREDIT USED the card, at the live price').toBeVisible();
    await expect(page.getByText(/^\$10,000\.00 of \$20,000\.00 · \$10,000\.00 available$/), 'CREDIT USED …with the line beside it').toBeVisible();
    expect(await saved(page), 'CREDIT USED premise: the saved price has not moved').toBe(100_000);
    await page.locator('[data-owner-header]').getByLabel('Dashboard', { exact: true }).click();
    await expect(page.getByLabel('Strike BLOC credit 50%', { exact: true }), 'CREDIT USED the Dashboard\'s gauge, at the live price').toBeVisible();
    await page.clock.fastForward(1_100);
    await leap(feed, '100000.00', () => page.clock.fastForward(1_100));
    await page.clock.runFor(600);
    await expect(page.getByLabel('Strike BLOC credit 40%', { exact: true }), 'CREDIT USED …and back with it').toBeVisible();
  });

  test('⭐ CREDIT USED — manual mode: a typed price holds "% used" and the credit gauge, whatever the feed says (BL73)', async ({ page }) => {
    const feed = await open(page, { seed: seedLoan('manual') });
    await expect(page.getByText('40% used', { exact: true }), 'CREDIT USED manual premise: the card at the typed price').toBeVisible();
    await expect.poll(() => feed.sockets.length).toBe(1);
    await page.waitForTimeout(1_100);
    await leap(feed, '80000.00', () => page.waitForTimeout(1_100));
    await expect(chart(page).getByText('$80,000', { exact: true }), 'CREDIT USED manual premise: the chart heard it').toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.getByText('40% used', { exact: true }), 'CREDIT USED manual: the card stands').toBeVisible();
    await page.locator('[data-owner-header]').getByLabel('Dashboard', { exact: true }).click();
    await expect(page.getByLabel('Strike BLOC credit 40%', { exact: true }), 'CREDIT USED manual: the gauge stands').toBeVisible();
  });

  test('⭐ LEVER FLOOR — Scenario\'s price lever: a "0" still being typed reads the $1,000 floor, not only once the field is left (BL73 R4; its run\'s Minor 1)', async ({ page }) => {
    // mutation: the lever's change written as typed (v1.1 — the floor bound only on leaving the field) → red: "0" read
    // `ltvOf`'s zero-price guard, "Credit used" back to the line's share, 33.3% in green, and "No dimension worsens"
    await open(page, { seed: seedLoan('manual') });
    await page.getByLabel('Almanac').click();
    await openAlmanacFace(page, 'Scenario');
    const field = page.getByText('BTC price', { exact: true }).locator('xpath=..').locator('input[type="number"]');
    const row = page.getByText('Credit used', { exact: true }).locator('xpath=..');
    await expect(row, 'LEVER FLOOR premise: no what-if yet — $10,000 of $25,000 at $100,000').toContainText('40.0%→40.0%');
    await field.fill('0');
    await expect(field, 'LEVER FLOOR premise: the field still holds what is typed').toBeFocused();
    await expect(field).toHaveValue('0');
    await expect(row, 'LEVER FLOOR "0" reads $1,000: $10,000 over $250, half of 0.5 ₿ at $1,000').toContainText('40.0%→4000.0%');
    await expect(page.getByText('No dimension worsens', { exact: true }), 'LEVER FLOOR …and it worsens').toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(field, 'LEVER FLOOR leaving the field sets the floor, as before').toHaveValue('1000');
    await expect(row).toContainText('40.0%→4000.0%');
  });

  test('⭐ FIGURES FRAME — live mode: a price re-renders the figures that read it and the chart — the Safety card once a price, the Dashboard\'s figures once a price — never the screen, the header or the frame (BL72)', async ({ page }) => {
    // mutations: the Dashboard's screen reading the price (its header, greeting and chart re-drawn each second) → red; the
    // card re-rendered by more than its price (the headline's count) → red; Daily reading the price for its trio → red
    const feed = await open(page, { seed: seedLoan('live'), counter: true });
    await expect(chart(page).getByText('$100,000', { exact: true })).toBeVisible();
    await expect.poll(() => feed.sockets.length).toBe(1);
    await page.waitForTimeout(1_500);
    const count = async (): Promise<Record<string, number>> => page.evaluate(() => (window as unknown as { __renders: Record<string, number> }).__renders);
    const reset = (): Promise<void> => page.evaluate(() => { (window as unknown as { __renders: Record<string, number> }).__renders = {}; });
    const five = async (from: number): Promise<void> => {
      for (let i = 1; i <= 5; i++) { feed.tick(String(from + i * 150)); await page.waitForTimeout(1_200); }
    };
    // the Journal
    for (const n of ['AppShell', 'DailyModeView', 'SafetyDashboard', 'TrioAvailCredit', 'PriceChart']) expect((await count())[n] ?? 0, `FIGURES FRAME the counter sees ${n}`).toBeGreaterThan(0);
    await reset();
    await five(100_000);
    let r = await count();
    expect(r.SafetyDashboard ?? 0, 'FIGURES FRAME the card, on each price').toBeGreaterThanOrEqual(5);
    expect(r.SafetyDashboard ?? 0, 'FIGURES FRAME the card, once a price — never once a frame of the count').toBeLessThanOrEqual(7);
    expect(r.TrioAvailCredit ?? 0, 'FIGURES FRAME Daily\'s trio figure, once a price').toBeGreaterThanOrEqual(5);
    expect(r.TrioAvailCredit ?? 0, 'FIGURES FRAME …once a price').toBeLessThanOrEqual(7);
    expect([r.AppShell ?? 0, r.DailyModeView ?? 0], 'FIGURES FRAME never the frame, never the screen').toEqual([0, 0]);
    // the Dashboard
    await page.locator('[data-owner-header]').getByLabel('Dashboard', { exact: true }).click();
    await expect(page.getByLabel(/^Coinbase LTV /)).toBeVisible();
    await page.waitForTimeout(1_500);
    for (const n of ['ViewerHomeView', 'HomeFigures', 'OwnerHeader']) expect((await count())[n] ?? 0, `FIGURES FRAME the counter sees ${n}`).toBeGreaterThan(0);
    await reset();
    await five(100_750);
    r = await count();
    expect(r.HomeFigures ?? 0, 'FIGURES FRAME the Dashboard\'s figures, on each price').toBeGreaterThanOrEqual(5);
    expect(r.HomeFigures ?? 0, 'FIGURES FRAME …once a price').toBeLessThanOrEqual(7);
    expect([r.ViewerHomeView ?? 0, r.OwnerHeader ?? 0, r.AppShell ?? 0], 'FIGURES FRAME never the screen, its header or the frame').toEqual([0, 0, 0]);
  });

  test('⭐ CONSOLE CLOCK — the Emergency Console ages the saved price on its own clock: with no price coming, its stale banner comes (v1.1)', async ({ page }) => {
    // mutations: the console reading Date.now() as it draws, with no clock (v1.0) → red; its clock never ticking → red
    const t0 = new Date('2026-10-12T12:00:00');
    await page.clock.install({ time: t0 });
    await page.setViewportSize({ width: 1280, height: 900 });   // the console's full-mode tab: full mode is a computer's (BL67)
    await open(page, { spot: null, site: false, seed: seedConsole(t0.getTime()), landmark: '50.0% CB LTV' });   // (with the app's site up its price comes each minute, and the page is rightly fresh: Batch 1b)
    const banner = page.getByText('⚠ Figures may be stale — verify before acting.', { exact: true });
    await expect(banner, 'CONSOLE CLOCK fresh at first').toHaveCount(0);
    await page.clock.fastForward('16:00');                            // no price for 16 minutes; nothing else moves
    await expect(banner, 'CONSOLE CLOCK stale, on its own').toBeVisible();
  });

  test('⭐ DAY — the open screen turns with the local day, though no price and no tap comes (v1.1): Daily goes on to the new day (Batch 3b)', async ({ page }) => {
    // mutations: the frame's day clock dropped (v1.0) → red: Daily still calls yesterday "Today"; the day it opened on kept (before Batch 3b) → red: yesterday's log
    await page.clock.install({ time: new Date('2026-10-12T23:59:00') });
    await open(page, { mode: 'manual', spot: null });
    const day = page.locator('[class*="actHead"]'), log = page.getByText("Today's log", { exact: true });
    await expect(day, 'DAY today').toHaveText('TodayOct 12');
    await expect(log, 'DAY today\'s log').toBeVisible();
    await page.clock.fastForward('02:00');                            // 00:01 the next day
    await expect(day, 'DAY the new day').toHaveText('TodayOct 13');
    await expect(log, 'DAY and its log').toBeVisible();
  });

  test('⭐ POWER LAW — the face\'s price and the chart\'s live dot follow the feed', async ({ page }) => {
    // mutations: the tiles on the old cadence → red; no live dot → red
    const feed = await open(page);
    await page.getByLabel('Almanac').click();
    await openAlmanacFace(page, 'Power Law');
    await expect(page.getByText('$100,000', { exact: true }), 'POWER LAW the REST price').toBeVisible();
    await expect(page.getByTestId('powerlaw-live-dot'), 'POWER LAW the dot').toHaveCount(1);
    const before = await page.getByTestId('powerlaw-live-dot').getAttribute('cy');
    await leap(feed, '150000.00', () => page.waitForTimeout(1_100));
    await expect(page.getByText('$150,000', { exact: true }), 'POWER LAW a tick').toBeVisible();
    await expect.poll(() => page.getByTestId('powerlaw-live-dot').getAttribute('cy'), { message: 'POWER LAW the dot moves' })
      .not.toBe(before);
  });

  test('⭐ NO REAL FEED — with no feed routed, nothing reaches Coinbase and the REST price still comes', async ({ page }) => {
    // mutation: the host rule dropped from playwright.config.ts → red on a networked machine (a frame from the real feed)
    let frames = 0;
    page.on('websocket', (ws) => { if (/coinbase/.test(ws.url())) ws.on('framereceived', () => { frames++; }); });
    await open(page, { feed: false, spot: '95000.00' });
    await expect(chart(page).getByText('$95,000', { exact: true }), 'NO REAL FEED the REST price').toBeVisible();
    await page.waitForTimeout(3_000);
    expect(frames, 'NO REAL FEED no frame from Coinbase').toBe(0);
  });
});
