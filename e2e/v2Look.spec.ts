import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { STORE_VERSION, mouseDragX } from './helpers';

/**
 * The v2 look (BL67 item 2, BL68 and its amendments — spec `pbloc-spec-v2-look-v1`): v2's header on every owner page,
 * the Engine a page of it, full mode a computer's; the Engine page in v2's theme, its price line fitted to one line, and
 * v2's month panel on THIS MONTH's figures.
 */
const NOW = new Date('2026-11-23T12:00:00');
const seed = (extra = '') => `
  window.__APP_BOOTED = true;
  if (!sessionStorage.getItem('e2e-v2-seeded')) {
    sessionStorage.setItem('e2e-v2-seeded', '1');
    localStorage.setItem('personal-bloc-store', JSON.stringify({
      state: { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: 'manual', btcPrice: 100000,
        hasCbLoan: true, cbLoanBalance: 50000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, cbAprPct: 10,
        strikeCollateralBtc: 0.5, advisorActualBlocBalance: 10000, creditLine: 25000${extra} },
      version: ${STORE_VERSION}
    }));
    localStorage.setItem('personal-bloc-onboarded', '1');
  }
`;
async function open(page: Page, extra = ''): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.abort());
  await page.route(/\/api\/btc-candles|blockchain\.info|\/api\/btc-history/, (r) => r.abort());
  await page.addInitScript(seed(extra));
  await page.goto('/');
}
const header = (page: Page) => page.locator('[data-owner-header]');
const tab = (page: Page, name: string) => header(page).getByLabel(name, { exact: true });
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('personal-bloc-store') ?? '{}').state ?? {});

test.describe('the owner\'s header (BL67 item 2)', () => {
  test('⭐ EVERY PAGE — the header on the Dashboard, the Journal, the Engine, the Almanac and its faces, and Settings; its page marked; the backup dot on each (R2c-2)', async ({ page }) => {
    // mutations: the header off a page, the dot off a page, the wrong page marked → red
    // a key this device minted and never backed up (R2c-2): the identity's own keys, and the plan loaded (5c)
    await page.addInitScript(`
      localStorage.setItem('personal-bloc-nostr-pubkey', '${'ab'.repeat(32)}');
      localStorage.setItem('personal-bloc-nostr-auth', '1');
      localStorage.setItem('personal-bloc-nostr-method', 'nip07');
      localStorage.setItem('personal-bloc-provenance', 'generated');
    `);
    await open(page, ", keyProvenance: 'generated', backupVerifiedAt: null, nostrRelays: [], planLoaded: true");
    await expect(page.getByLabel('Log an event'), 'EVERY PAGE the journal').toBeVisible({ timeout: 15_000 });
    const check = async (name: string, current: string | null): Promise<void> => {
      await expect(header(page), `EVERY PAGE ${name}: the header`).toHaveCount(1);
      await expect(header(page), `EVERY PAGE ${name}: in sight at the page's top`).toBeInViewport();
      await expect(header(page).locator('[data-backup-dot]'), `EVERY PAGE ${name}: the backup dot`).toHaveCount(1);
      await expect(header(page).getByLabel('Settings — save your Recovery Key'), `EVERY PAGE ${name}: said`).toHaveCount(1);
      const marked = header(page).locator('[aria-current="page"]');
      if (current === null) await expect(marked, `EVERY PAGE ${name}: no page marked`).toHaveCount(0);
      else await expect(marked, `EVERY PAGE ${name}: its page marked`).toHaveAttribute('aria-label', current);
    };
    await check('Daily', 'Journal');
    await page.getByRole('tab', { name: 'Monthly' }).click();
    await check('Monthly', 'Journal');
    await tab(page, 'Dashboard').click();
    await check('the Dashboard', 'Dashboard');
    await tab(page, 'Engine').click();
    await check('the Engine', 'Engine');
    await tab(page, 'Almanac').click();
    await check('the Almanac', 'Almanac');
    await page.getByRole('navigation', { name: 'Faces' }).getByRole('button', { name: 'Power Law', exact: true }).click();
    await check('a face', 'Almanac');
    await header(page).getByLabel('Settings — save your Recovery Key').click();
    await check('Settings', 'Settings — save your Recovery Key');
    await expect(page.getByRole('button', { name: '← Almanac' }), 'EVERY PAGE Settings keeps its way back, named').toBeVisible();
  });

  test('⭐ FULL MODE — a computer\'s: a phone opens simple mode whatever the setting says, and writes nothing; from 1024 px the setting holds', async ({ page }) => {
    // mutations: full mode on a phone, the setting written back, the icon on a phone, the link on a phone → red
    await open(page, ', simpleMode: false');
    await expect(page.getByLabel('Log an event'), 'FULL MODE a phone opens the journal').toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel('Switch to simple view'), 'FULL MODE no full-mode shell').toHaveCount(0);
    await expect(header(page), 'FULL MODE the owner\'s header').toHaveCount(1);
    await expect(page.getByLabel('Switch to full app'), 'FULL MODE no Full mode icon on a phone').toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Full App →' }), 'FULL MODE no Full App link on a phone').toHaveCount(0);
    expect((await stored(page)).simpleMode, 'FULL MODE the setting, untouched').toBe(false);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.getByLabel('Switch to simple view'), 'FULL MODE a computer: the setting holds').toBeVisible();
    await page.getByLabel('Switch to simple view').click();
    await expect(tab(page, 'Dashboard'), 'FULL MODE simple mode on a computer: the header').toBeVisible();
    await expect(header(page).getByLabel('Switch to full app'), 'FULL MODE the icon, from 1024 px').toBeVisible();
    await page.setViewportSize({ width: 1023, height: 900 });
    await expect(header(page).getByLabel('Switch to full app'), 'FULL MODE under 1024 px, gone').toHaveCount(0);
  });

  test('⭐ ENGINE PAGE — the header\'s Engine opens it, no Almanac tile does; Settings from it says "← Engine" and goes back; the Journal leaves', async ({ page }) => {
    await open(page);
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await tab(page, 'Almanac').click();
    const faces = page.getByRole('navigation', { name: 'Faces' });
    await expect(faces, 'ENGINE PAGE the grid').toBeVisible();
    await expect(faces.getByRole('button', { name: 'Engine', exact: true }), 'ENGINE PAGE no tile').toHaveCount(0);
    await expect(faces.getByRole('button').first(), 'ENGINE PAGE Decision first in your plan again').toHaveText('Decision');
    await tab(page, 'Engine').click();
    await expect(page.getByRole('region', { name: 'Engine', exact: true }), 'ENGINE PAGE open').toBeVisible();
    await header(page).getByLabel('Settings').click();
    await page.getByRole('button', { name: '← Engine' }).click();
    await expect(page.getByRole('region', { name: 'Engine', exact: true }), 'ENGINE PAGE "← Engine" goes back').toBeVisible();
    await tab(page, 'Journal').click();
    await expect(page.getByLabel('Log an event'), 'ENGINE PAGE the Journal leaves').toBeVisible();
    await expect(page.getByRole('region', { name: 'Engine', exact: true })).toHaveCount(0);
  });

  test('⭐ ‹ ALMANAC — on a face, v2\'s "‹ Almanac" goes back to the grid, as the header\'s Almanac does there', async ({ page }) => {
    await open(page);
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await tab(page, 'Almanac').click();
    const faces = page.getByRole('navigation', { name: 'Faces' });
    await faces.getByRole('button', { name: 'Power Law', exact: true }).click();
    const back = page.getByRole('button', { name: 'Almanac', exact: true }).and(page.locator('button:not([aria-label])'));
    await expect(back, '‹ ALMANAC on a face').toBeVisible();
    await expect(page.getByRole('button', { name: /^← / }), '‹ ALMANAC no "←" row: the header\'s pages are the way out').toHaveCount(0);
    await back.click();
    await expect(faces, '‹ ALMANAC the grid').toBeVisible();
    await expect(back, '‹ ALMANAC none on the grid').toHaveCount(0);
    await faces.getByRole('button', { name: 'Power Law', exact: true }).click();
    await tab(page, 'Almanac').click();
    await expect(faces, '‹ ALMANAC the header\'s Almanac, on a face: the grid').toBeVisible();
  });
});

test.describe('the Engine page in v2\'s look (BL68)', () => {
  // v1.1 (Claude Code's C1) — the clock is fixed: the line's width is the time's, and a two-digit hour after noon is the
  // widest (12:00:00 PM cut the line on the owner's Mac while 11:59 AM fitted). The day's candles end at the same time.
  const FIT_NOW = new Date('2026-11-23T12:00:00');
  async function live(page: Page, at: Date = FIT_NOW): Promise<() => WebSocketRoute> {
    let feed: WebSocketRoute | null = null;
    await page.clock.setFixedTime(at);
    await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (ws) => { feed = ws; ws.onMessage(() => {}); });
    await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: '100000.00' } }) }));
    // a day of 15-minute closes ending at the fixed time, from $80.0K to $90.0K: invented, round, and the widest the
    // range prints ("$xx.xK" each end — v1.1, Claude Code's m4)
    await page.route(/\/api\/btc-candles/, (r) => {
      const end = Math.floor(at.getTime() / 1000);
      const body = Array.from({ length: 96 }, (_, i) => {
        const p = i === 0 ? 90_000 : i === 95 ? 80_000 : 85_000 + Math.round(4_000 * Math.sin(i / 7));
        return [end - i * 900, p - 1, p + 1, p, p, 1];
      });
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.route(/blockchain\.info|\/api\/btc-history/, (r) => r.abort());
    await page.addInitScript(seed().replace("btcPriceMode: 'manual'", "btcPriceMode: 'live'"));
    await page.goto('/');
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    return () => feed!;
  }

  // the widest times: a two-digit hour after noon — noon itself, and one with the widest digits (a test each: the day's
  // candles are read once, at the page's own time)
  for (const [at, shown] of [[FIT_NOW, '12:00:00 PM'], [new Date('2026-11-23T22:58:58'), '10:58:58 PM']] as const) {
    test(`⭐ FIT — the price line on one line, never cut, at every phone's width, at ${shown}: its type shrinks just enough (amended 2026-11-26; v1.1)`, async ({ page }) => {
      // mutations: the ellipsis back, the line allowed to wrap, the fit's measure gone → red. The fit cut to one step is red
      // on Apple's font (the owner's Mac: 1–5 px over at 280–320 px) — Linux's fonts scale evenly, so there FIT LOOP's unit
      // test is the red one
      const feed = await live(page, at);
      await tab(page, 'Engine').click();
      await page.waitForTimeout(1_100);
      feed().send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '85000.00' }));
      const note = page.locator('[data-engine-note]');
      await expect(note, `FIT premise: the whole line, live, at ${shown}`).toHaveText(`Coinbase · ${shown} · 24h range $80.0K to $90.0K`);
      let shrunk = 0;
      for (const width of [280, 300, 320, 360, 375, 390, 414, 430]) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(150);
        const m = await note.evaluate((e) => {
          const r = document.createRange();
          r.selectNodeContents(e);
          return { sw: e.scrollWidth, cw: e.clientWidth, lines: r.getClientRects().length, fs: parseFloat(getComputedStyle(e).fontSize), right: e.getBoundingClientRect().right };
        });
        expect(m.sw, `FIT ${width}: nothing cut`).toBeLessThanOrEqual(m.cw);
        expect(m.lines, `FIT ${width}: one line`).toBe(1);
        expect(m.right, `FIT ${width}: on the screen`).toBeLessThanOrEqual(width);
        expect(m.fs, `FIT ${width}: never bigger than its own size`).toBeLessThanOrEqual(12);
        if (m.fs < 12) shrunk++;
      }
      expect(shrunk, 'FIT non-vacuous: the narrow phones shrink it').toBeGreaterThan(1);
    });
  }

  test('⭐ THEME — v2\'s font and shades on the Engine page and the header alone; the Dashboard\'s levels decide; Coinbase keeps the app\'s colour (2026-11-26)', async ({ page }) => {
    // mutations: the app's mono on the page, v2's theme on the journal, the pill off the Dashboard's level, Coinbase's blue
    // swapped → red
    await open(page);
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    const font = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).fontFamily);
    expect(await font('[data-owner-header]'), 'THEME the header: v2\'s system font').toMatch(/^-apple-system/);
    expect(await font('[data-owner-header] + *'), 'THEME under it, the journal keeps the app\'s').toMatch(/IBM Plex Mono/);
    await tab(page, 'Engine').click();
    expect(await font('[data-engine-page]'), 'THEME the Engine page: v2\'s system font').toMatch(/^-apple-system/);
    const pill = page.locator('[data-engine-status] span').first();
    await expect(pill, 'THEME the Dashboard\'s level word').toHaveText('Safe');
    expect(await pill.evaluate((e) => getComputedStyle(e).color), 'THEME in v2\'s green').toBe('rgb(47, 203, 133)');
    const tok = (n: string) => page.locator('canvas[role="img"]').evaluate((e, k) => getComputedStyle(e).getPropertyValue(k).trim(), n);
    expect(await tok('--green'), 'THEME the canvas reads v2\'s green').toBe('#2FCB85');
    expect(await tok('--venue-coinbase'), 'THEME Coinbase keeps the app\'s colour').toBe('#0052FF');
    expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--green').trim()), 'THEME the app\'s own, outside').toBe('#4ECB82');
  });

  test('⭐ MONTH — v2\'s "One month, one stroke": the pipes\' figures, and what is logged so far as THIS MONTH\'s "paid", in the month THIS MONTH names (v1.1, D9)', async ({ page }) => {
    // a plan started on the 15th: today (the 23rd) is in its month 3, which began on the 15th — the calendar's November
    // holds a payment of month 2 (the 5th) that the month's figures leave out. Mutations: the calendar's month named, or
    // its payments counted → red
    await open(page, ", advisorStartDate: '2026-09-15', dayLog: ["
      + "{ id: 'e2e-v2-pay-2', date: '2026-11-05', ts: 1793000000000, kind: 'paydown', amount: 100, target: 'cb' },"
      + "{ id: 'e2e-v2-pay-3', date: '2026-11-20', ts: 1793500000000, kind: 'paydown', amount: 200, target: 'cb' }]");
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await tab(page, 'Engine').click();
    const panel = page.getByRole('region', { name: 'One month, one stroke' });
    await expect(panel, 'MONTH the panel, named for the plan\'s month').toContainText('One month, one strokeMonth 3 of 12');
    await expect(panel, 'MONTH logged so far: the plan month\'s alone').toContainText('$200 logged so far');
    // the pipes' own figures: the "This month" card's In and Out
    const parts = page.getByRole('group', { name: "The engine's parts" });
    await parts.getByRole('button', { name: 'This month' }).focus();
    await page.keyboard.press('Enter');
    const card = page.getByRole('dialog', { name: 'This month' });
    const inn = (await card.innerText()).match(/In: .* — (\$[\d,]+)\./)![1];
    const out = (await card.innerText()).match(/Out: .* — (\$[\d,]+)\./)?.[1] ?? '$0';
    await expect(panel.getByText(`+${inn}`, { exact: true }), 'MONTH in, the pipe\'s').toBeVisible();
    await expect(panel.getByText(out === '$0' ? '$0' : `−${out}`, { exact: true }), 'MONTH out, the pipe\'s').toBeVisible();
    // THIS MONTH's "paid" and its month, the same
    await page.keyboard.press('Escape');
    await tab(page, 'Journal').click();
    await page.getByRole('tab', { name: 'Monthly' }).click();
    await expect(page.getByText(/\$200\.00 paid/), 'MONTH THIS MONTH says the same').toBeVisible();
    await expect(page.getByText(/Month 3 of 12/).first(), 'MONTH THIS MONTH names the same month').toBeVisible();
  });

  test('⭐ STATUS WHOLE — at 320 px with a price tried, the status says all it says: no line limit (v1.1, Claude Code\'s m3)', async ({ page }) => {
    // mutation: the 4-line limit back → red (its fifth line, the tried price's, cut)
    await page.setViewportSize({ width: 320, height: 844 });
    await open(page);
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await tab(page, 'Engine').click();
    const row = page.getByRole('group', { name: 'Try a price' });
    await row.getByRole('button', { name: '−10%' }).focus();
    await page.keyboard.press('Enter');
    const sub = page.locator('[data-engine-under]');   // under the picture on a phone
    await expect(sub, 'STATUS WHOLE premise: a price tried, said').toContainText("This is a price you're trying, not the live one.");
    const m = await sub.evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight, lh: parseFloat(getComputedStyle(e).lineHeight) }));
    expect(m.sh, 'STATUS WHOLE nothing cut').toBeLessThanOrEqual(m.ch + 1);
    expect(m.ch / m.lh, 'STATUS WHOLE premise: more than four lines at 320 px').toBeGreaterThan(4);
  });
});

test.describe('the review\'s fixes on a phone and a computer (v1.1)', () => {
  test('⭐ SETTINGS LIST — on a Settings subpage the header\'s Settings goes to the list; on the list it does nothing (v1.1, the owner\'s call D5)', async ({ page }) => {
    // mutation: nothing on a subpage → red
    await open(page);
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await header(page).getByLabel('Settings').click();
    const strikeRow = page.getByRole('button', { name: /Strike Strategy/ });
    await strikeRow.click();
    await expect(page.getByRole('button', { name: '← Settings' }), 'SETTINGS LIST premise: a subpage').toBeVisible();
    await header(page).getByLabel('Settings').click();
    await expect(page.getByRole('button', { name: '← Settings' }), 'SETTINGS LIST the subpage left').toHaveCount(0);
    await expect(strikeRow, 'SETTINGS LIST the list').toBeVisible();
    await header(page).getByLabel('Settings').click();
    await expect(strikeRow, 'SETTINGS LIST on the list, it stays').toBeVisible();
    await expect(page.getByRole('button', { name: '← Journal' }), 'SETTINGS LIST Settings\' own way out, kept').toBeVisible();
  });

  test('⭐ SWIPE TO THE ALMANAC — Settings opened on the Almanac: the swipe shows plain ground, never the journal, and lands on the grid (v1.1, Claude Code\'s m2)', async ({ page }) => {
    // mutation: the journal under the swipe → red. Premise: from the journal, the same swipe does show the journal.
    await open(page);
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    const { width, height } = page.viewportSize()!;
    const held = Math.round(width * 0.6);
    const journalUnder = page.locator('div[aria-hidden="true"] [aria-label="Log an event"]');
    await header(page).getByLabel('Settings').click();
    await mouseDragX(page, 8, height / 2, held - 8, { release: false });
    await expect(journalUnder, 'SWIPE premise: from the journal, the journal shows under the swipe').toHaveCount(1);
    await page.mouse.move(width - 10, height / 2);
    await page.mouse.up();
    await expect(page.getByLabel('Log an event'), 'SWIPE premise: it lands on the journal').toBeVisible();
    await expect(header(page), 'SWIPE premise: the swipe over, one page').toHaveCount(1);
    await tab(page, 'Almanac').click();
    const faces = page.getByRole('navigation', { name: 'Faces' });
    await expect(faces).toBeVisible();
    await header(page).getByLabel('Settings').click();
    await expect(page.getByRole('button', { name: '← Almanac' }), 'SWIPE Settings, opened on the Almanac').toBeVisible();
    await mouseDragX(page, 8, height / 2, held - 8, { release: false });
    await expect(page.getByTestId('edge-back-zone'), 'SWIPE premise: mid-swipe, still on Settings').toBeVisible();
    await expect(journalUnder, 'SWIPE no journal under it').toHaveCount(0);
    await page.mouse.move(width - 10, height / 2);
    await page.mouse.up();
    await expect(faces, 'SWIPE lands on the grid').toBeVisible();
    await expect(page.getByLabel('Log an event'), 'SWIPE not on the journal').toHaveCount(0);
  });

  test('⭐ ONE WIDTH — on a computer the header is one bar on every page: v2\'s 1240 px, centred, its tabs never moving (v1.1, the owner\'s call D7)', async ({ page }) => {
    // mutation: the bar on each page's column again → red (600 on the journal, 760 on the Engine, the full width elsewhere)
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    const at = async (name: string) => {
      await expect(header(page), `ONE WIDTH ${name}: the header`).toHaveCount(1);
      const bar = (await header(page).boundingBox())!;
      const engine = (await tab(page, 'Engine').boundingBox())!;
      return { name, x: Math.round(bar.x), w: Math.round(bar.width), tab: Math.round(engine.x) };
    };
    const seen = [await at('Daily')];
    await tab(page, 'Dashboard').click(); seen.push(await at('the Dashboard'));
    await tab(page, 'Engine').click(); seen.push(await at('the Engine'));
    await tab(page, 'Almanac').click(); seen.push(await at('the Almanac'));
    await header(page).getByLabel('Settings').click(); seen.push(await at('Settings'));
    for (const v of seen) {
      expect(v.w, `ONE WIDTH ${v.name}: v2's 1240 px`).toBe(1240);
      expect(v.x, `ONE WIDTH ${v.name}: centred`).toBe(100);
      expect(v.tab, `ONE WIDTH ${v.name}: the tabs where they were`).toBe(seen[0].tab);
    }
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.waitForTimeout(100);
    const narrow = (await header(page).boundingBox())!;
    expect([Math.round(narrow.x), Math.round(narrow.width)], 'ONE WIDTH under 1288 px: 24 px clear of each edge').toEqual([24, 1052]);
    // the bar reaches past each page's column: no page scrolls sideways at a computer's narrowest
    await page.setViewportSize({ width: 1024, height: 900 });
    for (const name of ['Almanac', 'Engine', 'Journal', 'Dashboard'] as const) {
      await tab(page, name).click();
      await expect(header(page).locator('[aria-current="page"]'), `ONE WIDTH 1024 px, ${name}: open`).toHaveAttribute('aria-label', name);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `ONE WIDTH 1024 px, ${name}: no sideways scroll`).toBeLessThanOrEqual(1024);
    }
  });

  test('⭐ ON A PHONE, SETTINGS SAYS WHAT THE PHONE DRAWS — Monthly Mode on and fixed; Sharing\'s preview there, with full mode set on the computer (v1.1, Claude Code\'s M1, m1)', async ({ page }) => {
    // mutations: Settings back on the synced setting → red (the switch off and live; no preview button)
    await page.addInitScript(`
      localStorage.setItem('personal-bloc-nostr-pubkey', '${'ab'.repeat(32)}');
      localStorage.setItem('personal-bloc-nostr-auth', '1');
      localStorage.setItem('personal-bloc-nostr-method', 'nip07');
    `);
    await open(page, ", simpleMode: false, nostrRelays: [], planLoaded: true");
    await expect(page.getByLabel('Log an event'), 'PHONE premise: simple mode drawn, full mode set').toBeVisible({ timeout: 15_000 });
    expect((await stored(page)).simpleMode, 'PHONE premise: the computer\'s setting is full mode').toBe(false);
    await header(page).getByLabel('Settings').click();
    await page.getByRole('button', { name: /Customization/ }).click();
    const sw = page.getByText('Monthly Mode', { exact: true }).locator('xpath=ancestor::div[2]//input[@type="checkbox"]');
    await expect(sw, 'PHONE Monthly Mode on, as drawn').toBeChecked();
    await expect(sw, 'PHONE no tap: the setting is the computer\'s').toBeDisabled();
    await expect(page.getByText('A phone always shows Monthly Mode — full mode opens on a computer.'), 'PHONE it says why').toBeVisible();
    await page.getByRole('button', { name: '← Settings' }).click();
    await page.getByRole('button', { name: /Sharing/ }).click();
    await expect(page.getByRole('button', { name: 'See what they see', exact: true }), 'PHONE the preview, as drawn here').toBeVisible();
    await expect(page.getByText('turn on Monthly Mode in Settings'), 'PHONE no line sending him to the computer\'s switch').toHaveCount(0);
    expect((await stored(page)).simpleMode, 'PHONE nothing written').toBe(false);
  });

  test('⭐ NDP — on a phone, Strike Strategy sets the non-draw payment\'s day and clears it, as the sidebar does (v1.1, Claude Code\'s m7)', async ({ page }) => {
    // mutation: the field gone → red
    await open(page, ", blocMinPaymentSource: 'roll', ndpLastPaidDate: null");
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await header(page).getByLabel('Settings').click();
    await page.getByRole('button', { name: /Strike Strategy/ }).click();
    const field = page.getByLabel('Last non-draw payment');
    await expect(field, 'NDP the field, while minimums roll').toBeVisible();
    await field.fill('2026-10-01');
    await expect.poll(async () => (await stored(page)).ndpLastPaidDate, 'NDP the day, saved').toBe('2026-10-01');
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect.poll(async () => (await stored(page)).ndpLastPaidDate, 'NDP cleared').toBeNull();
    await page.getByRole('button', { name: 'Pay from income' }).click();
    await expect(field, 'NDP not in income mode, as the sidebar').toHaveCount(0);
  });
});
