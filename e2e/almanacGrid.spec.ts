import { test, expect, type Locator, type Page } from '@playwright/test';
import { seedLoanAndGoto, openAlmanacSimple, openAlmanacFace, mouseDragX, STORE_VERSION } from './helpers';

/**
 * The Almanac's grid (BL40, BL45 — the owner's pick B), on screen: the groups and their order, the gates, a tile
 * opening its face and the header's "Almanac" bringing the grid back with the face just left ringed, nothing between
 * the header and the page, the live-height badge at Bitcoin's heading, the edge swipe one level at a time, the plan's
 * link opening the Decision face with one tap or one swipe back to where it came from, full mode, and a narrow phone.
 * Every test that opens a plan face aborts live prices and stubs the price history; SWIPE and GATED's first page stay
 * on the grid and the Clocks, on the plain seed, as navigation.spec's tests do. Each assertion carries the tag
 * its planted bug turns red.
 */
const HISTORY = JSON.stringify({ values: [{ x: 1230940800, y: 0.1 }, { x: 1600000000, y: 10000 }, { x: 1780000000, y: 90000 }] });
async function hermetic(page: Page): Promise<void> {
  await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.abort());
  await page.route(/blockchain\.info/, (r) => r.fulfill({ contentType: 'application/json', body: HISTORY }));
}
const LOAN = `hasCbLoan: true, cbLoanBalance: 50000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, btcPriceMode: 'manual', btcPrice: 100000`;
/** A seed in simple or full mode, with the loan; `extra` adds fields. */
const seed = (simple: boolean, extra = ''): string => `
  window.__APP_BOOTED = true;
  localStorage.setItem('personal-bloc-store', JSON.stringify({
    state: { onboardingComplete: true, simpleMode: ${simple}, simpleView: 'daily', ${LOAN}${extra} },
    version: ${STORE_VERSION}
  }));
  localStorage.setItem('personal-bloc-onboarded', '1');
`;

const grid = (page: Page) => page.getByRole('navigation', { name: 'Faces' });
/** A group's or the grid's tiles — its face buttons, not the live-height badge at Bitcoin's heading (a button too). */
const tilesIn = (scope: Locator): Locator => scope.locator('button[class*="tile"]');
const tilesOf = (page: Page, group: string): Promise<string[]> => tilesIn(page.getByRole('region', { name: group })).allTextContents();
/** The way to the grid from a face: v2's "‹ Almanac" (BL67) — in full mode, the eyebrow's. Neither carries an aria-label;
 *  the owner's header's own "Almanac" does. */
const toGrid = (page: Page) => page.getByRole('button', { name: 'Almanac', exact: true }).and(page.locator('button:not([aria-label])'));
/** The live-height badge — named for what it switches. */
const badge = (page: Page) => page.getByRole('button', { name: /^Live block height/ });
/** An element's top, and the simple-mode header's bottom (the parent of its "←"). */
const topOf = (l: Locator): Promise<number> => l.evaluate((x) => x.getBoundingClientRect().top);
/** The owner's header's foot (BL67: OwnerHeader on the Almanac page, in place of the "←" row). */
const headerBottom = (page: Page): Promise<number> =>
  page.locator('[data-owner-header]').evaluate((x) => x.getBoundingClientRect().bottom);
const MOVE_TITLE = "The support policy's move this month";
/** THIS MONTH's link to the Decision face (planMonthView's PLAN_PATHS_LINK — Playwright can't import src/). */
const LINK = "Your plan on other price paths — the Almanac's Decision face →";
const BITCOIN = ['Clocks', 'Power Law', 'Mining', 'Sats'];   // the two Clocks, one face (BL63)
/** Each tile's box, in the grid's order: [left, top]. */
const boxes = (page: Page): Promise<number[][]> => tilesIn(grid(page)).evaluateAll((bs) => bs.map((b) => {
  const r = b.getBoundingClientRect();
  return [Math.round(r.left), Math.round(r.top)];
}));
/** The tiles ringed as the face just left. */
const ringed = (page: Page): Promise<(string | null)[]> => tilesIn(grid(page)).evaluateAll((bs) =>
  bs.filter((b) => /tileLast/.test(b.className)).map((b) => b.textContent));

test.describe('the Almanac grid (BL45)', () => {
  test('⭐ GRID — the Almanac opens on its grid: your plan\'s faces, then bitcoin\'s, three to a row, each its own icon; no face mounts', async ({ page }) => {
    await hermetic(page);
    await seedLoanAndGoto(page);
    await page.getByLabel('Almanac').click();
    await expect(grid(page), 'GRID').toBeVisible();
    expect(await grid(page).getByRole('heading').allTextContents(), 'GRID the groups').toEqual(['Your plan', 'Bitcoin']);
    expect(await tilesOf(page, 'Your plan'), 'GRID your plan — the Engine a page of the header since BL67').toEqual(['Decision', 'Strategy', 'Ownership', 'Cycling', 'Scenario', 'Emergency', 'FIRE']);
    expect(await tilesOf(page, 'Bitcoin'), 'GRID bitcoin').toEqual(BITCOIN);
    // Three to a row on a 390px phone: the first three share a top, the fourth starts the next row under the first.
    const b = await boxes(page);
    expect(new Set(b.slice(0, 3).map((x) => x[1])).size, 'GRID three to a row').toBe(1);
    expect([b[3][0], b[3][1] > b[0][1]], 'GRID the fourth starts a row').toEqual([b[0][0], true]);
    // ICONS — every tile draws its own: none blank, no two alike (the pills' ₿ and ⚖ were shared).
    const svgs = await tilesIn(grid(page)).evaluateAll((bs) => bs.map((x) => x.querySelector('svg')?.innerHTML ?? ''));
    expect(svgs.filter((s) => s === ''), 'ICONS none blank').toEqual([]);
    expect(new Set(svgs).size, 'ICONS no two alike').toBe(svgs.length);
    // Nothing mounts on the grid: no face, and no way back to itself.
    await expect(page.getByText('Next halving'), 'GRID no face').toHaveCount(0);
    await expect(page.getByText(MOVE_TITLE), 'GRID no face').toHaveCount(0);
    await expect(toGrid(page), 'GRID no way back to itself').toHaveCount(0);
  });

  test('⭐ TITLE — nothing between the header and the page; on any face the header\'s "Almanac" is the way to the grid; the live-height badge heads Bitcoin', async ({ page }) => {
    await hermetic(page);
    await seedLoanAndGoto(page);
    await page.getByLabel('Almanac').click();
    await expect(grid(page)).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // The grid: no way to itself; the first heading right under the owner's header (BL67).
    await expect(toGrid(page), 'TITLE no link on the grid').toHaveCount(0);
    const head = await headerBottom(page);
    const plan = await topOf(grid(page).getByRole('heading', { name: 'Your plan' }));
    // v2's bar keeps its 10 px foot on a phone; the grid its own 16 px — nothing between them (BL67)
    expect(plan - head, 'TOP the grid, 26px under the header').toBeCloseTo(26, 0);
    // BADGE — once, at the right of Bitcoin's heading, on its line.
    await expect(badge(page), 'BADGE once').toHaveCount(1);
    const bitcoin = page.getByRole('region', { name: 'Bitcoin' });
    await expect(bitcoin.getByRole('button', { name: /^Live block height/ }), 'BADGE heads Bitcoin').toHaveCount(1);
    const [hb, bb, rb] = [await bitcoin.getByRole('heading').boundingBox(), await badge(page).boundingBox(), await bitcoin.boundingBox()];
    expect(Math.abs((hb!.y + hb!.height / 2) - (bb!.y + bb!.height / 2)), 'BADGE on the heading\'s line').toBeLessThan(1);
    expect(Math.abs((bb!.x + bb!.width) - (rb!.x + rb!.width)), 'BADGE at its right').toBeLessThanOrEqual(3);
    // A face: the header the same height, v2's "‹ Almanac" under it, then the face — and no badge; the pill is the
    // way to the grid, the face just left ringed, still in the Almanac.
    await openAlmanacFace(page, 'Ownership');
    const title = page.getByText('Ownership', { exact: true }).first();
    await expect(title, 'TITLE the face').toBeVisible({ timeout: 8000 });
    await page.evaluate(() => document.fonts.ready);
    expect(await headerBottom(page), 'TOP the header keeps its height').toBe(head);
    const pill = await toGrid(page).boundingBox();
    expect(pill!.y, 'TOP ‹ Almanac under the header').toBeGreaterThanOrEqual(head);
    expect(await topOf(title), 'TOP the face under ‹ Almanac').toBeGreaterThan(pill!.y + pill!.height - 1);
    await expect(page.getByRole('button', { name: '← Almanac' }), 'TOP no row of its own').toHaveCount(0);
    await expect(badge(page), 'BADGE not on a face').toHaveCount(0);
    await toGrid(page).click();
    await expect(grid(page), 'TITLE the grid').toBeVisible();
    await expect(page.getByTestId('edge-back-zone'), 'TITLE still in the Almanac').toBeVisible();
    expect(await ringed(page), 'TITLE rings the face left').toEqual(['Ownership']);
    await expect(toGrid(page), 'TITLE no link on the grid again').toHaveCount(0);
  });

  test('⭐ GATED — no loan: its three faces are absent; a logged month brings the Ledger in, between Cycling and Scenario', async ({ page, browser, baseURL }) => {
    await openAlmanacSimple(page);   // the plain seed: no loan, nothing logged
    expect(await tilesOf(page, 'Your plan'), 'GATED no loan, no log').toEqual(['Decision', 'Ownership', 'Scenario', 'FIRE']);
    expect(await tilesOf(page, 'Bitcoin'), 'GATED bitcoin, always').toEqual(BITCOIN);
    const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    try {
      const p = await ctx.newPage();
      await hermetic(p);
      await p.addInitScript(seed(true, `, advisorStartDate: '2026-10-01', monthBucketReconcileDone: true,
        monthlyLog: [{ month: 1, date: '2026-10-05', btcBought: 0, income: 0, paydown: 0, strikeBal: 0, strikeLtv: 0,
          loggedAt: 1, updatedAt: 1, expensesActual: 500, source: 'daily', confirmed: false }]`));
      await p.goto('/');
      await expect(p.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
      await p.getByLabel('Almanac').click();
      expect(await tilesOf(p, 'Your plan'), 'GATED the loan and a log').toEqual(
        ['Decision', 'Strategy', 'Ownership', 'Cycling', 'Ledger', 'Scenario', 'Emergency', 'FIRE']);
    } finally {
      await ctx.close();
    }
  });

  test('⭐ OPEN — a tile opens its face in place of the grid; the header\'s Almanac brings the grid back, the face just left ringed', async ({ page }) => {
    await hermetic(page);
    await seedLoanAndGoto(page);
    await page.getByLabel('Almanac').click();
    await openAlmanacFace(page, 'Decision');
    await expect(page.getByText(MOVE_TITLE).first(), 'OPEN the face').toBeVisible({ timeout: 15_000 });
    await expect(grid(page), 'OPEN the grid gives way').toHaveCount(0);
    await toGrid(page).click();
    await expect(grid(page), 'BACK the grid').toBeVisible();
    await expect(page.getByText(MOVE_TITLE), 'BACK the face unmounts').toHaveCount(0);
    expect(await ringed(page), 'RING the face just left').toEqual(['Decision']);
    const border = (name: string) => grid(page).getByRole('button', { name, exact: true }).evaluate((x) => getComputedStyle(x).borderTopColor);
    expect(await border('Decision'), 'RING drawn — unlike its neighbour').not.toBe(await border('Strategy'));
    await openAlmanacFace(page, 'Clocks');
    await expect(page.getByText('Next halving').first(), 'OPEN another').toBeVisible();
    await toGrid(page).click();
    expect(await ringed(page), 'RING moves with the face left').toEqual(['Clocks']);
    await expect(page.getByText('Something crashed')).toHaveCount(0);
  });

  test('⭐ CLOCKS — the two Clocks are one face (BL63): one tile, a Halving · Cycle switch at its top, each clock as it was; the Cycle Clock\'s link turns the switch; the clock is kept for the session, and a reload opens on Halving', async ({ page }) => {
    // mutations: both tiles kept → red; the switch does nothing → red; the Cycle Clock's link dead → red; the clock stored → red
    await openAlmanacSimple(page);
    expect(await tilesOf(page, 'Bitcoin'), 'CLOCKS one tile for the two').toEqual(BITCOIN);
    // inside the Bitcoin group, as TITLE counts it — page-wide it would stay 1 with the badge under Your plan
    await expect(page.getByRole('region', { name: 'Bitcoin' }).getByRole('button', { name: /^Live block height/ }), 'CLOCKS the live-height badge still heads Bitcoin').toHaveCount(1);
    await openAlmanacFace(page, 'Clocks');
    const tabs = page.getByRole('tablist', { name: 'Clock' });
    const halving = tabs.getByRole('tab', { name: 'Halving', exact: true });
    const cycle = tabs.getByRole('tab', { name: 'Cycle', exact: true });
    await expect(tabs.getByRole('tab'), 'CLOCKS the switch').toHaveText(['Halving', 'Cycle']);
    await expect(halving, 'CLOCKS it opens on the Halving Clock').toHaveAttribute('aria-selected', 'true');
    // the Halving Clock as it was: its hero, its three figures, its pattern card
    const hero = page.getByText('Next halving', { exact: true });
    await expect(hero, 'CLOCKS the Halving Clock').toBeVisible();
    for (const w of ['Through epoch', 'Blocks to halving', 'Block height']) await expect(page.getByText(w, { exact: true }), `CLOCKS its figure: ${w}`).toBeVisible();
    await expect(page.getByText(/^Idealized 364 \/ 1,064-day cadence stepped from the 6 Oct 2025 high/), 'CLOCKS its pattern card').toBeVisible();
    await expect(page.getByText('Open Halving Clock'), 'CLOCKS one clock at a time').toHaveCount(0);
    expect((await tabs.boundingBox())!.y, 'CLOCKS the switch at the face\'s top, over the clock').toBeLessThan((await hero.boundingBox())!.y);
    // the Cycle Clock as it was: its hero, its tag, its note, its halving context
    await cycle.tap();
    await expect(cycle, 'CLOCKS the switch turned').toHaveAttribute('aria-selected', 'true');
    await expect(halving).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByText(/^Projected (peak|floor)$/), 'CLOCKS the Cycle Clock').toBeVisible();
    for (const w of ['idealized cadence', 'Why "idealized"', 'Halving context']) await expect(page.getByText(w, { exact: true }), `CLOCKS its words: ${w}`).toBeVisible();
    await expect(hero, 'CLOCKS one clock at a time').toHaveCount(0);
    // its own link turns the switch
    await page.getByText('Open Halving Clock →').tap();
    await expect(halving, 'CLOCKS the Cycle Clock\'s link turns the switch').toHaveAttribute('aria-selected', 'true');
    await expect(hero, 'CLOCKS …to the Halving Clock').toBeVisible();
    // kept for the session: the Cycle Clock, the grid, the face again
    await cycle.tap();
    await toGrid(page).click();
    expect(await ringed(page), 'CLOCKS the grid rings the one tile').toEqual(['Clocks']);
    // the header's "‹ Almanac" leaves a frame after the grid arrives: wait for it, or the helper below meets both
    await expect(toGrid(page), 'CLOCKS on the grid, no way back to itself').toHaveCount(0);
    await openAlmanacFace(page, 'Clocks');
    await expect(page.getByRole('tablist', { name: 'Clock' }).getByRole('tab', { name: 'Cycle', exact: true }), 'CLOCKS kept for the session').toHaveAttribute('aria-selected', 'true');
    // never stored: a reload opens on the Halving Clock
    expect(await page.evaluate(() => /lastClock|clocksFace|"clock"/i.test(JSON.stringify(localStorage) + JSON.stringify(sessionStorage))), 'CLOCKS nothing stored').toBe(false);
    await page.reload();
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await page.getByLabel('Almanac').click();
    await openAlmanacFace(page, 'Clocks');
    await expect(page.getByRole('tablist', { name: 'Clock' }).getByRole('tab', { name: 'Halving', exact: true }), 'CLOCKS a reload: Halving again').toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Something crashed')).toHaveCount(0);
  });

  test('⭐ SWIPE — from a face the edge swipe goes to the grid; from the grid, out to the journal', async ({ page }) => {
    await openAlmanacSimple(page);
    await openAlmanacFace(page, 'Clocks');
    await expect(page.getByText('Next halving').first()).toBeVisible();
    const h = page.viewportSize()!.height / 2;
    await mouseDragX(page, 8, h, 234);
    await expect(grid(page), 'SWIPE a face → the grid').toBeVisible();
    await expect(page.getByTestId('edge-back-zone'), 'SWIPE still in the Almanac').toBeVisible();
    await expect(page.getByLabel('Log an event'), 'SWIPE not out yet').toHaveCount(0);
    expect(await ringed(page), 'SWIPE rings the face left, as the header\'s Almanac does').toEqual(['Clocks']);
    await mouseDragX(page, 8, h, 234);
    await expect(page.getByLabel('Log an event'), 'SWIPE the grid → out').toBeVisible();
    await expect(grid(page), 'SWIPE the grid left').toHaveCount(0);
    await expect(page.getByTestId('edge-back-zone'), 'SWIPE its edge zone gone with it').toHaveCount(0);
  });

  test('⭐ LINK — the plan\'s link opens the Decision face; the header\'s Journal or one swipe returns to THIS MONTH; ‹ Almanac goes to the grid', async ({ page }) => {
    await hermetic(page);
    await seedLoanAndGoto(page);
    await page.getByRole('tab', { name: 'Monthly' }).click();
    const link = page.getByRole('button', { name: LINK });
    const h = page.viewportSize()!.height / 2;
    await link.click();
    await expect(page.getByText(MOVE_TITLE).first(), 'LINK the Decision face').toBeVisible({ timeout: 15_000 });
    await expect(grid(page), 'LINK straight to the face').toHaveCount(0);
    // The header's Journal (BL67, in place of "← Journal"): one tap back to THIS MONTH, the view it was on.
    await page.locator('[data-owner-header]').getByLabel('Journal', { exact: true }).click();
    await expect(link, 'LINK the header\'s Journal, one tap').toBeVisible();
    // One swipe too — a face the link opened swipes straight back out.
    await link.click();
    await expect(page.getByText(MOVE_TITLE).first()).toBeVisible({ timeout: 15_000 });
    await mouseDragX(page, 8, h, 234);
    await expect(link, 'LINK one swipe').toBeVisible();
    await expect(page.getByText(MOVE_TITLE), 'LINK one swipe: the face left').toHaveCount(0);
    // The header's Almanac goes to the grid; from there the swipe leaves.
    await link.click();
    await toGrid(page).click();
    await expect(grid(page), 'LINK the header\'s Almanac, the grid').toBeVisible();
    await mouseDragX(page, 8, h, 234);
    await expect(link, 'LINK the grid, then out').toBeVisible();
    await expect(grid(page), 'LINK the grid left').toHaveCount(0);
    await expect(page.getByTestId('edge-back-zone'), 'LINK its edge zone gone with it').toHaveCount(0);
  });

  test('⭐ INSIDE — from the link\'s face, a tap to another face moves inside the hub: the swipe then goes to the grid', async ({ page }) => {
    await hermetic(page);
    await seedLoanAndGoto(page);
    await page.getByRole('tab', { name: 'Monthly' }).click();
    await page.getByRole('button', { name: LINK }).click();
    await page.getByRole('button', { name: '♻ Cycling', exact: true }).click();
    await expect(page.getByText('Draw on Strike, refinance to Coinbase, never sell.', { exact: true }), 'INSIDE the Cycling face').toBeVisible({ timeout: 8000 });
    await mouseDragX(page, 8, page.viewportSize()!.height / 2, 234);
    await expect(grid(page), 'INSIDE the swipe goes to the grid').toBeVisible();
    expect(await ringed(page), 'INSIDE the face left').toEqual(['Cycling']);
  });

  // 1199 px: the widest window the grid serves — from 1200 a computer shows the faces as a list (BL46's A —
  // e2e/almanacList.spec.ts).
  test('⭐ FULL — full mode on a computer: Tools → Almanac opens the grid, five to a row; a tile opens its face, right under the eyebrow; the eyebrow\'s Almanac returns', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 1199, height: 900 }, serviceWorkers: 'block' });
    try {
      const page = await ctx.newPage();
      await hermetic(page);
      await page.addInitScript(seed(false));
      await page.goto('/');
      const tools = page.getByRole('button', { name: /^Tools/ });
      await expect(tools).toBeVisible({ timeout: 15_000 });
      await tools.click();
      await page.getByRole('button', { name: 'Almanac', exact: true }).click();
      await expect(grid(page), 'FULL the grid').toBeVisible();
      const b = await boxes(page);
      expect(new Set(b.slice(0, 5).map((x) => x[1])).size, 'FULL five to a row').toBe(1);
      expect(b[5][1], 'FULL the sixth starts a row').toBeGreaterThan(b[0][1]);
      // No header here: the eyebrow names the hub — no link on the grid — and the badge heads Bitcoin, as in simple
      // mode.
      await expect(toGrid(page), 'FULL no link on the grid').toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Bitcoin' }).getByRole('button', { name: /^Live block height/ }), 'FULL the badge').toHaveCount(1);
      const plan = await topOf(grid(page).getByRole('heading', { name: 'Your plan' }));
      await openAlmanacFace(page, 'Ownership');
      await expect(page.getByText('Held · owed · yours — never sell.', { exact: true }), 'FULL the face').toBeVisible({ timeout: 8000 });
      await page.evaluate(() => document.fonts.ready);
      expect(Math.abs(await topOf(page.getByText('Ownership', { exact: true }).first()) - plan), 'FULL the face starts where the grid does').toBeLessThanOrEqual(1);
      await expect(page.getByRole('button', { name: '← Almanac' }), 'FULL no row of its own').toHaveCount(0);
      await toGrid(page).click();
      await expect(grid(page), 'FULL back to the grid').toBeVisible();
      expect(await ringed(page), 'FULL the ring').toEqual(['Ownership']);
    } finally {
      await ctx.close();
    }
  });

  test('⭐ NARROW — two to a row on a 320px phone, three from 360; no name breaks inside a word, none runs out of its tile', async ({ browser, baseURL }) => {
    for (const [w, cols] of [[320, 2], [360, 3], [390, 3]] as const) {
      const ctx = await browser.newContext({ baseURL, viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      try {
        const page = await ctx.newPage();
        await hermetic(page);
        await page.addInitScript(seed(true));
        await page.goto('/');
        await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
        await page.getByLabel('Almanac').click();
        await expect(grid(page)).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const b = await boxes(page);
        expect(new Set(b.slice(0, 7).map((x) => x[0])).size, `NARROW ${w}: ${cols} to a row`).toBe(cols);
        const bad = await tilesIn(grid(page)).evaluateAll((bs) => bs.flatMap((x) => {
          const name = x.querySelector('span')!;
          const lines = Math.round(name.getBoundingClientRect().height / parseFloat(getComputedStyle(name).lineHeight));
          const words = (name.textContent ?? '').split(' ').length;
          return lines > words || name.scrollWidth > name.clientWidth + 0.5 ? [name.textContent] : [];
        }));
        expect(bad, `NARROW ${w}: every name whole, inside its tile`).toEqual([]);
      } finally {
        await ctx.close();
      }
    }
  });
});
