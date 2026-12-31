import { test, expect, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { STORE_VERSION } from './helpers';

/**
 * One price on a screen, and its age (Batch 1b, BL103; spec `pbloc-spec-batch-1b-v1`): the Dashboard, the Journal and a viewer's home where Coinbase
 * is refused and the app's own site answers, where neither does, with a typed price, and on a phone that never heard one. The network is the test's
 * own (`Net`), changed as it goes; no host is reached. ⚠ SYNTHETIC, round figures: $50,000 on 1 ₿ at Coinbase — 50% at $100,000, 62.5% at $80,000.
 */
const NOW = new Date('2026-10-12T14:05:30');
const HISTORY = JSON.stringify({ values: [{ x: 1230940800, y: 0.1 }, { x: 1600000000, y: 10000 }, { x: 1780000000, y: 90000 }] });
const LOAN = { hasCbLoan: true, cbLoanBalance: 50_000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, strikeCollateralBtc: 0.5, advisorActualBlocBalance: 10_000, creditLine: 30_000 };
const min = (n: number): number => NOW.getTime() - n * 60_000;

/** What answers, and with what: Coinbase's socket, its REST price, the app's own site (its last close). null: refused. */
interface Net { socket: boolean; spot: number | null; site: number | null }
interface World { net: Net; asked: { spot: number; site: number }; tick: (price: number) => void; pass: (seconds: number) => Promise<void>; state: (over: Record<string, unknown>) => Promise<void> }

async function open(page: Page, o: { net: Net; state?: Record<string, unknown>; at?: 'dashboard' | 'journal' | 'nothing' }): Promise<World> {
  const { net } = o, asked = { spot: 0, site: 0 };
  let ws: WebSocketRoute | null = null, waiting = 0;
  await page.clock.install({ time: NOW });
  await page.route(/\/api\/btc-candles/, async (route) => {
    const g = Number(new URL(route.request().url()).searchParams.get('granularity'));
    if (g === 60) asked.site++;
    if (net.site === null) return route.abort();
    waiting++;
    // the minute's own rows, newest first, the newest still open: the last close is `net.site`, those before it a dollar less each
    const last = net.site, newest = Math.floor(await page.evaluate(() => Date.now()) / 1000 / g) * g;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(Array.from({ length: 100 }, (_, i) => [newest - i * g, last - i - 5, last - i + 5, last - i, last - i, 1])) });
    waiting--;
  });
  await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => { asked.spot++; return net.spot === null ? r.abort() : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: String(net.spot) } }) }); });
  await page.route(/blockchain\.info/, (r) => r.fulfill({ contentType: 'application/json', body: HISTORY }));
  await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (s) => { if (!net.socket) { void s.close(); return; } ws = s; s.onMessage(() => {}); });
  await page.addInitScript(({ version, state }) => {
    (window as unknown as Record<string, unknown>).__APP_BOOTED = true;
    localStorage.setItem('personal-bloc-onboarded', '1');
    localStorage.setItem('personal-bloc-store', JSON.stringify({ version, state }));
  }, { version: STORE_VERSION, state: { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: 'live', btcPrice: 95_000, btcPriceUpdatedAt: min(40), ...LOAN, ...o.state } });
  await page.goto('/');
  if (o.at !== 'nothing') await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
  if (o.at === undefined || o.at === 'dashboard') await tab(page, 'Dashboard');
  return {
    net, asked, tick: (price) => ws!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: String(price) })),
    /** Time passes, a second at a step, and never past an answer still on its way: the app gives a question up by the same clock. */
    pass: async (seconds) => { for (let i = 0; i < seconds; i++) { await page.clock.fastForward(1_000); do await new Promise((r) => { setTimeout(r, 8); }); while (waiting > 0); } },
    state: (over) => page.evaluate(async (s) => { const { useStore } = await import('/src/store/useStore.ts' as string); useStore.setState(s); }, over),
  };
}
const tab = (page: Page, name: 'Dashboard' | 'Journal') => page.locator('[data-owner-header]').getByLabel(name, { exact: true }).click();
const big = (page: Page) => page.locator('[data-price]');
const word = (page: Page) => page.locator('[data-price-word]');
/** The word beside the Dashboard's status, as it is drawn; and in full, for a screen reader. */
const beside = (page: Page) => page.locator('[class*="pillAge"]');
const gauge = (page: Page, pct: string) => page.getByLabel(`Coinbase LTV ${pct}%`, { exact: true });
const note = (page: Page) => page.getByTestId('price-note');
const saved = (page: Page): Promise<{ btcPrice: number; btcPriceMode: string; btcPriceUpdatedAt: number | null }> => page.evaluate(() => (JSON.parse(localStorage.getItem('personal-bloc-store')!) as { state: never }).state);
/** The colour most of the strip's line is drawn in: the page's green or red — or its grey, over an old price. */
const lineIsGrey = (page: Page): Promise<boolean> => page.locator('canvas[data-live-strip]').evaluate((c: HTMLCanvasElement) => {
  const cs = getComputedStyle(c), k = document.createElement('canvas'); k.width = k.height = 1; const x = k.getContext('2d')!;
  const ink = (n: string): number[] => { x.fillStyle = cs.getPropertyValue(n).trim(); x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, seen = { grey: 0, up: 0 };
  const near = (i: number, t: number[]): boolean => t.every((v, j) => Math.abs(d[i + j] - v) < 14);
  const greys = [ink('--text-muted'), ink('--text-secondary')], tones = [ink('--green'), ink('--red')];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { if (tones.some((t) => near(i, t))) seen.up++; else if (greys.some((t) => near(i, t))) seen.grey++; }
  return seen.up === 0;
});

test.describe('one price on a screen, and its age (Batch 1b)', () => {
  test('⭐ THE HOST CARRIES IT — Coinbase refused, the app\'s site up: the big price and the loans under it at its newest close, with its time, never "live" and never grey; the next one a minute on, asked for once a minute; Coinbase back, "live"', async ({ page }) => {
    // Mutations: the site not asked → red; its close called live → red; the figures on the saved price → red; LIVE drawn grey over it → red
    const w = await open(page, { net: { socket: false, spot: null, site: 100_000 } });
    await expect(big(page), 'THE HOST CARRIES IT the big price').toHaveText('$100,000');
    await expect(word(page), 'THE HOST CARRIES IT its time, under it').toHaveText('as of 2:05 PM');
    await expect(beside(page).locator('[aria-hidden]'), 'THE HOST CARRIES IT …and beside the status').toHaveText('2:05 PM');
    await expect(gauge(page, '50'), 'THE HOST CARRIES IT the loan at it').toBeVisible();
    await expect(page.getByText('live', { exact: true }), 'THE HOST CARRIES IT never "live"').toHaveCount(0);
    await expect(page.locator('[data-old]'), 'THE HOST CARRIES IT never grey').toHaveAttribute('data-old', 'false');
    await expect(page.locator('canvas[data-live-strip]'), 'THE HOST CARRIES IT the strip has it').not.toHaveAttribute('data-empty', /./);
    expect(await lineIsGrey(page), 'THE HOST CARRIES IT nor its line').toBe(false);
    w.net.site = 98_000; await w.pass(61);
    await expect(big(page), 'THE HOST CARRIES IT the next close').toHaveText('$98,000');
    await expect(word(page)).toHaveText('as of 2:06 PM');
    await expect(gauge(page, '51.0'), 'THE HOST CARRIES IT and the loan').toBeVisible();
    await tab(page, 'Journal');
    await expect(big(page), 'THE HOST CARRIES IT the Journal').toHaveText('$98,000');
    await expect(page.getByText('51.0% LTV', { exact: true }), 'THE HOST CARRIES IT the card').toBeVisible();
    // on a range no LIVE strip asks for the last hour: what is asked of it now is the price's alone
    const asks = async (seconds: number): Promise<[number, number]> => { const at = () => page.evaluate(() => Date.now()), t = await at(), n = w.asked.site; await w.pass(seconds); return [w.asked.site - n, (await at() - t) / 60_000]; };
    await page.locator('[data-old]').getByRole('button', { name: '1W', exact: true }).click(); await w.pass(5);
    const [asked, minutes] = await asks(240);
    expect(asked, `THE HOST CARRIES IT asked once a minute, in ${minutes.toFixed(1)}`).toBeGreaterThanOrEqual(Math.floor(minutes) - 1); expect(asked, `THE HOST CARRIES IT …and no more, in ${minutes.toFixed(1)}`).toBeLessThanOrEqual(Math.ceil(minutes));
    w.net.spot = 98_500; await w.pass(16);
    await expect(big(page), 'THE HOST CARRIES IT Coinbase back').toHaveText('$98,500');
    await expect(word(page), 'THE HOST CARRIES IT the week\'s change again, for its time').toHaveText(/^[+-]?[\d.]+% \(1W\)$/);
    expect((await asks(150))[0], 'THE HOST CARRIES IT not asked while Coinbase answers').toBe(0);
    await tab(page, 'Dashboard'); await expect(beside(page), 'THE HOST CARRIES IT live').toHaveText('live');
  });

  test('⭐ NOTHING ANSWERS — Coinbase and the site both refused: the last price known stays, with its own time and, from another day, its day; the figures at it; the ranges say what can\'t be reached, and what it doesn\'t touch', async ({ page }) => {
    // Mutations: "live" over the saved price → red; its time left out → red; the old "price history unavailable" → red
    const w = await open(page, { net: { socket: false, spot: null, site: null }, state: { btcPrice: 80_000, btcPriceUpdatedAt: min(24 * 60) } });
    await expect(big(page), 'NOTHING ANSWERS the last price known').toHaveText('$80,000');
    await expect(word(page), 'NOTHING ANSWERS its day and time').toHaveText('as of Oct 11, 2:05 PM');
    await expect(beside(page).locator('[aria-hidden]'), 'NOTHING ANSWERS its day, beside the status').toHaveText('Oct 11');
    await expect(beside(page).locator('[class*="srOnly"]'), 'NOTHING ANSWERS in full for a screen reader').toHaveText('as of Oct 11, 2:05 PM');
    await expect(gauge(page, '62.5'), 'NOTHING ANSWERS the figures at it').toBeVisible();
    await page.locator('[data-old]').getByRole('button', { name: '1D', exact: true }).click();
    await expect(page.getByText("Can't reach the price history right now. Your loan figures don't use it.", { exact: true }), 'NOTHING ANSWERS a range').toBeVisible();
    await w.pass(120);
    await expect(big(page), 'NOTHING ANSWERS two minutes on').toHaveText('$80,000');
    await expect(word(page)).toHaveText('as of Oct 11, 2:05 PM');
  });

  test('⭐ TYPED, AND BACK — his own price stands under the market\'s, and one line says so; one tap and the loans follow the market again, from the last price heard and with its time: "live" where it is, else its time', async ({ page }) => {
    // Mutations: the loans at the market's price under that line → red; the tap leaving the typed price saved → red; dated at the tap → red
    const w = await open(page, { net: { socket: false, spot: 100_000, site: 100_000 }, state: { btcPriceMode: 'manual', btcPrice: 80_000, btcPriceUpdatedAt: min(1) } });
    await expect(big(page), 'TYPED the market\'s price').toHaveText('$100,000');
    await expect(beside(page).locator('[aria-hidden]'), 'TYPED beside the status').toHaveText('typed');
    await expect(note(page), 'TYPED one line').toHaveText('Loan figures use your own price, $80,000. Use the live price');
    await expect(gauge(page, '62.5'), 'TYPED the loans at his own').toBeVisible();
    await page.getByRole('button', { name: 'Use the live price', exact: true }).click();
    await expect(gauge(page, '50'), 'TYPED back: the loans at the market\'s').toBeVisible();
    await expect(note(page), 'TYPED back: nothing more to say').toHaveCount(0);
    await expect(beside(page), 'TYPED back: live').toHaveText('live');
    await expect.poll(async () => { const s = await saved(page); return [s.btcPriceMode, s.btcPrice]; }, 'TYPED back: saved').toEqual(['live', 100_000]);
    // …and where Coinbase is refused, back to the site's, at its own time and not the tap's
    w.net.spot = null; w.net.site = 98_000; await w.pass(125);
    await expect(big(page)).toHaveText('$98,000');
    await w.state({ btcPriceMode: 'manual', btcPrice: 80_000 });
    await expect(gauge(page, '62.5'), 'TYPED again').toBeVisible();
    await page.getByRole('button', { name: 'Use the live price', exact: true }).click();
    await expect(gauge(page, '51.0'), 'TYPED back to the site\'s').toBeVisible();
    await expect(beside(page).locator('[aria-hidden]'), 'TYPED back: its time').toHaveText(/^2:0\d PM$/);
    const s = await saved(page), now = await page.evaluate(() => Date.now());
    expect([s.btcPriceMode, s.btcPrice, now - s.btcPriceUpdatedAt! > 1_000 && now - s.btcPriceUpdatedAt! < 130_000], 'TYPED back: saved at the time it was the market\'s').toEqual(['live', 98_000, true]);
  });

  test('⭐ NO PRICE, NO LEVEL — a new phone, and nothing answers: no price, no gauge, and one sentence that says why, on both screens; the first price brings them all', async ({ page }) => {
    // Mutation: a new plan's sample taken for a price → red ("All positions safe", at a price nobody quoted)
    const w = await open(page, { net: { socket: false, spot: null, site: null }, state: { btcPrice: 95_000, btcPriceUpdatedAt: null } });
    for (const at of ['Dashboard', 'Journal'] as const) {
      await tab(page, at);
      await expect(note(page), `NO PRICE the ${at}`).toHaveText('No Bitcoin price yet. Your loan levels need one, and show as soon as it comes.');
      await expect(page.getByLabel(/^(Coinbase LTV|Strike BLOC) /).or(page.getByText(/% LTV$/)), `NO PRICE no level on the ${at}`).toHaveCount(0);
      await expect(big(page), `NO PRICE and none drawn on the ${at}`).toHaveCount(0);
    }
    w.net.site = 100_000; await w.pass(61);
    await expect(big(page), 'NO PRICE the first one').toHaveText('$100,000');
    await expect(page.getByText('50.0% LTV', { exact: true }), 'NO PRICE …brings the card').toBeVisible();
    await tab(page, 'Dashboard'); await expect(gauge(page, '50'), 'NO PRICE …and the gauges').toBeVisible();
    await expect(note(page), 'NO PRICE nothing more to say').toHaveCount(0);
  });

  test('⭐ NOTHING MOVES — as "live" turns to "as of", at 320, 390, 600 px and a computer\'s width: the word changes in its place, on one line, and nothing under it shifts, on the Dashboard and the Journal', async ({ page }) => {
    // Mutations: the word beside the status wrapping at 320 px (the full words there) → red; the line under the price there only when the price isn't live → red
    const w = await open(page, { net: { socket: false, spot: 100_000, site: 100_000 } });
    /** Where everything stands: the big price, the pills, the strip, the status, and the first gauge or the card's first bar. */
    const places = (): Promise<unknown> => page.evaluate(() => ['[data-price]', '[data-old] button', 'canvas[data-live-strip]', '[class*="pillDot"]', '[class*="pillText"]', '[class*="cards"]', '[class*="eyebrow"]', '[class*="barTrack"]']
      .map((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? [s, Math.round(r.x), Math.round(r.y), Math.round(r.height)] : [s]; }));
    const oneLine = async (): Promise<void> => { for (const l of [word(page), beside(page)]) if (await l.count() > 0) { const [h, line] = await l.evaluate((e) => [e.getBoundingClientRect().height, parseFloat(getComputedStyle(e).fontSize) * 2]); expect(h, 'NOTHING MOVES one line').toBeLessThan(line); } };
    for (const [width, at] of [[320, 'Dashboard'], [390, 'Dashboard'], [600, 'Dashboard'], [1280, 'Dashboard'], [320, 'Journal'], [390, 'Journal'], [600, 'Journal'], [1280, 'Journal']] as const) {
      await page.setViewportSize({ width, height: 844 }); await tab(page, at);
      w.net.spot = w.net.site = 100_000; await w.pass(62);
      await expect(word(page), `NOTHING MOVES premise: live at ${width} px`).toHaveText(/% \(1D\)$/);
      const live = await places(); await oneLine();
      w.net.spot = w.net.site = null; await w.pass(75);
      await expect(word(page), `NOTHING MOVES premise: no longer at ${width} px`).toHaveText(/^as of 2:\d\d PM$/);
      expect(await places(), `NOTHING MOVES at ${width} px, the ${at}`).toEqual(live); await oneLine();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `NOTHING MOVES nothing past the edge at ${width} px`).toBeLessThanOrEqual(width);
    }
  });

  test('⭐ THE CLOCK ALONE — with a typed price no price draws the page again: the Coinbase debt still gains its cents each minute', async ({ page }) => {
    // LP-LABELS. Mutation: the card's own clock dropped → red: the debt it opened with, for as long as the page is open
    const w = await open(page, { net: { socket: false, spot: null, site: null }, at: 'journal', state: { btcPriceMode: 'manual', btcPrice: 100_000, cbLoanBalance: 5_000_000, cbAprPct: 10, cbLoanBalanceAsOf: '2026-10-01', cbCollateralBtc: 100 } });
    const owed = async (): Promise<number> => Number((await page.getByText(/above liq ~\$/).innerText()).match(/\$([\d,]+\.\d\d) balance/)![1].replace(/,/g, ''));
    const first = await owed();   // $5,000,000 at 10% a year: about $0.95 a minute
    await w.pass(180);
    expect(await owed() - first, 'THE CLOCK ALONE three minutes of interest').toBeGreaterThan(2);
    expect(await owed() - first).toBeLessThan(5);
  });

  test('⭐ STANDS STILL — with motion reduced one quiet line says why the picture doesn\'t move, under the LIVE strip and both the Engine\'s views; with motion, none', async ({ page }) => {
    // Mutations: the line left out under any of the three → red; said with motion on → red
    const said = page.getByText('Motion is reduced on this device, so the picture stands still.', { exact: true });
    await open(page, { net: { socket: false, spot: 100_000, site: 100_000 } });
    await expect(said, 'STANDS STILL with motion: nothing').toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(said, 'STANDS STILL under the LIVE strip').toHaveCount(1);
    await page.locator('[data-old]').getByRole('button', { name: '1D', exact: true }).click();
    await expect(said, 'STANDS STILL not under a chart that never moves').toHaveCount(0);
    await page.locator('[data-owner-header]').getByLabel('Engine', { exact: true }).click();
    await expect(said, 'STANDS STILL under Micro').toHaveCount(1);
    await page.getByRole('group', { name: 'Engine view' }).getByRole('button', { name: /^Macro/ }).click();
    await expect(page.locator('canvas[data-engine-macro]')).toBeVisible();
    await expect(said, 'STANDS STILL under Macro').toHaveCount(1);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(said, 'STANDS STILL motion back: nothing').toHaveCount(0);
  });
});

/** The copy the owner's own device seals for a viewer, by the app's own builder: dollar amounts and all (`trusted`), or how safe the loans are (`safe`). */
async function sealed(browser: Browser, tier: 'safe' | 'trusted'): Promise<string> {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), page = await ctx.newPage();
  await open(page, { net: { socket: false, spot: null, site: null }, state: { btcPrice: 80_000, btcPriceUpdatedAt: min(5) } });
  const copy = await page.evaluate(async (t) => {
    const [{ useStore }, { buildViewerSnapshotPayload }] = await Promise.all([import('/src/store/useStore.ts' as string), import('/src/store/payloads.ts' as string)]);
    return JSON.stringify(buildViewerSnapshotPayload(useStore.getState(), t));
  }, tier);
  await ctx.close();
  return copy;
}
const give = (page: Page, copy: string) => page.evaluate(async (json) => { const { applyViewerSnapshot } = await import('/src/lib/nostr/viewerSync.ts' as string); applyViewerSnapshot(JSON.parse(json)); }, copy);
const VIEWER = { viewerMode: true, btcPrice: 95_000, btcPriceUpdatedAt: null, hasCbLoan: false, cbLoanBalance: 0, cbCollateralBtc: 0, strikeCollateralBtc: 0, advisorActualBlocBalance: 0 };

test.describe('one price on a viewer\'s home (Batch 1b)', () => {
  for (const tier of ['safe', 'trusted'] as const) {
    test(`⭐ A VIEWER'S OWN SAMPLE, ${tier === 'safe' ? 'loan health' : 'balances too'} — his phone heard none and nothing answers: ${tier === 'safe' ? 'the owner\'s last price, said so' : 'he waits, and is told why'}; then the site's, with its time; Coinbase's, live; neither again, that one's time; and a typed one, said, and back to live`, async ({ page, browser }) => {
      // Mutations: his phone's own sample ($95,000) under the owner's loans → red; the balances' copy given a price it doesn't carry → red
      const copy = await sealed(browser, tier);
      const w = await open(page, { net: { socket: false, spot: null, site: null }, state: VIEWER, at: 'nothing' });
      await give(page, copy);
      await expect(page.getByText(/^Good (morning|afternoon|evening)/)).toBeVisible({ timeout: 15_000 });
      if (tier === 'safe') {
        await expect(big(page), 'A VIEWER the owner\'s last price').toHaveText('$80,000');
        await expect(word(page), 'A VIEWER …said so').toHaveText('as of the last update');
        await expect(gauge(page, '62.5'), 'A VIEWER his level at it').toBeVisible();
      } else {
        await expect(note(page), 'A VIEWER he waits').toHaveText('No Bitcoin price yet. Your loan levels need one, and show as soon as it comes.');
        await expect(page.getByLabel(/^Coinbase LTV /), 'A VIEWER no figure from an example').toHaveCount(0);
        await expect(big(page)).toHaveCount(0);
      }
      w.net.site = 100_000; await w.pass(61);
      await expect(big(page), 'A VIEWER the site\'s').toHaveText('$100,000');
      await expect(word(page), 'A VIEWER …its time').toHaveText(/^as of 2:0\d PM$/);
      await expect(gauge(page, '50'), 'A VIEWER the level at it').toBeVisible();
      w.net.spot = 98_000; await w.pass(16);
      await expect(big(page), 'A VIEWER Coinbase\'s').toHaveText('$98,000');
      await expect(word(page), 'A VIEWER …live: the day\'s change').toHaveText(/% \(1D\)$/);
      await expect(gauge(page, '51.0')).toBeVisible();
      w.net.spot = null; w.net.site = null; await w.pass(75);
      await expect(word(page), 'A VIEWER nothing answers again: its time').toHaveText(/^as of 2:0\d PM$/);
      await expect(big(page), 'A VIEWER …and the last one heard, still').toHaveText('$98,000');
      await expect(gauge(page, '51.0')).toBeVisible();
      await w.state({ btcPriceMode: 'manual', btcPrice: 80_000 });
      await expect(note(page), 'A VIEWER typed').toHaveText('Loan figures use your own price, $80,000. Use the live price');
      await expect(gauge(page, '62.5')).toBeVisible();
      // …and with no price to draw the page again, how old his copy is still counts up (LP-LABELS). Mutation: the figures' own clock dropped → red
      await w.state({ viewerLastSyncAt: await page.evaluate(() => Date.now()) });
      await expect(beside(page), 'A VIEWER his copy, just come').toHaveText('updated just now');
      await w.pass(240);   // (drawn again once a minute: a minute behind at most)
      await expect(beside(page), 'A VIEWER his copy, four minutes on').toHaveText(/^updated [34]m ago$/);
      // Mutation: the button kept from a viewer → red (one who sees loan health has no other page to take it back on)
      w.net.spot = 98_000; w.net.site = 98_000; await w.pass(61);
      await page.getByRole('button', { name: 'Use the live price' }).click();
      await expect(note(page), 'A VIEWER back to live: the line goes').toHaveCount(0);
      await expect(gauge(page, '51.0'), 'A VIEWER …and the levels follow the market').toBeVisible();
      await expect(big(page)).toHaveText('$98,000');
      await expect(word(page), 'A VIEWER …live').toHaveText(/% \(1D\)$/);
    });
  }
});
