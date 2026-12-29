import { test, expect, type Browser, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import { getPublicKey } from 'nostr-tools';
import { STORE_VERSION, sheet, waitForSheetAtRest } from './helpers';

// Batch 3 (BL96, BL97; spec `pbloc-spec-batch-3-v1`) — what each loan owes, on the screens a person has. Two devices with one key and one relay in this
// test's own process (no host is reached): each works the balance out from the journal and what was typed, so both show the same, and neither sends the
// other an answer. Then the boxes: no liquidation price to type, a date in the future said and waiting for its day, and a restore that says to check
// the balances. The key is invented, made for this test and wrapped with a PIN as the app does; round synthetic figures at a manual $100,000.
const SK = new Uint8Array(32).fill(7), PK = getPublicKey(SK), PIN = '4321';
type Ev = { id: string; kind: number; pubkey: string; created_at: number; tags: string[][]; content: string };
type Filters = { kinds?: number[]; authors?: string[]; '#d'?: string[] }[];
const dOf = (e: Ev) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '';
/** A relay that keeps the newest event of each kind. A device out of its `reach` hears nothing, and is not heard; none is told of an event as it comes. */
class Relay {
  events = new Map<string, Ev>();
  took = 0;   // how many it was ever sent
  serve(reach: { on: boolean }) {
    return (ws: WebSocketRoute) => {
      if (!reach.on) { void ws.close(); return; }
      ws.onMessage((raw) => {
        if (!reach.on) return;
        const [what, a, ...filters] = JSON.parse(String(raw)) as [string, unknown, ...Filters];
        if (what === 'EVENT') {
          const ev = a as Ev, had = this.events.get(dOf(ev)); this.took++;
          if (!had || ev.created_at >= had.created_at) this.events.set(dOf(ev), ev);
          ws.send(JSON.stringify(['OK', ev.id, true, '']));
        } else if (what === 'REQ') {
          const fits = (e: Ev) => filters.some((f) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f['#d'] || f['#d'].includes(dOf(e))));
          for (const e of this.events.values()) if (fits(e)) ws.send(JSON.stringify(['EVENT', a, e]));
          ws.send(JSON.stringify(['EOSE', a]));
        }
      });
    };
  }
}

const iso = (daysFromNow: number): string => { const d = new Date(); d.setDate(d.getDate() + daysFromNow); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const PLAN = { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: 'manual', btcPrice: 100000, monthBucketReconcileDone: true, hasCbLoan: true, cbCollateralBtc: 1, creditLine: 20000 };
async function seeded(page: Page, state: Record<string, unknown>, keys: Record<string, string> = {}): Promise<void> {
  await page.addInitScript(({ state, keys, version }) => {
    (window as unknown as Record<string, unknown>).__APP_BOOTED = true;
    if (localStorage.getItem('e2e-seeded')) return;   // once: a reload finds what the app saved
    for (const [k, v] of Object.entries({ ...keys, 'e2e-seeded': '1', 'personal-bloc-onboarded': '1', 'personal-bloc-store': JSON.stringify({ version, state }) })) localStorage.setItem(k, v);
  }, { state, keys, version: STORE_VERSION });
  await page.goto('/');
}
/** One of the owner's own devices, signed in, on the Journal: a phone or a computer. The strategy began ten days ago, so the month's calendar holds yesterday. */
async function device(browser: Browser, relay: Relay, reach: { on: boolean }, phone: boolean, state: Record<string, unknown> = {}): Promise<Page> {
  const page = await (await browser.newContext({ serviceWorkers: 'block', ...(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } }) })).newPage();
  await page.routeWebSocket(/relay\.test/, relay.serve(reach));
  await seeded(page, { ...PLAN, advisorStartDate: iso(-10), nostrRelays: ['wss://relay.test'], planLoaded: true, ...state },
    { 'personal-bloc-nostr-pubkey': PK, 'personal-bloc-nostr-method': 'local', 'personal-bloc-nostr-auth': 'true' });
  await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(async ({ sk, pin }) => {
    const [{ useStore }, { wrapSecretKey }, { restoreSigner }] = await Promise.all([import('/src/store/useStore.ts' as string), import('/src/lib/nostr/keyVault.ts' as string), import('/src/lib/nostr/session.ts' as string)]);
    const { ciphertext, meta } = await wrapSecretKey(new Uint8Array(sk), 'pin', pin);
    useStore.setState({ writerKeyWrapped: ciphertext, writerKeyWrapMeta: meta, isAuthenticated: true });
    if (!(await restoreSigner(null, pin))) throw new Error('no signer');
  }, { sk: [...SK], pin: PIN });
  return page;
}
const syncs = (page: Page) => page.evaluate(async () => { const { syncNow } = await import('/src/lib/nostr/syncNow.ts' as string); await syncNow(null); });
type Saved = { id: string; kind: string; date: string; reading?: Record<string, unknown> };
/** The two balances as the app saved them, each with its date. */
const balances = (page: Page) => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state;
  return { strike: [s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf ?? null], coinbase: [s.cbLoanBalance, s.cbLoanBalanceAsOf ?? null] }; });
const journal = (page: Page): Promise<Saved[]> => page.evaluate(() => JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state.dayLog);

/** A field by its visible label (a span, not a <label>). */
const fieldOf = (page: Page, label: string): Locator => page.locator(`xpath=//span[normalize-space()="${label}"]/following-sibling::div//input`);
const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true });
/** What a card of the Safety card says under its gauge, from its name to its next heading. */
const strikeCard = (page: Page): Locator => page.locator('[class*="barRow"]', { has: page.getByText('STRIKE BLOC', { exact: true }) });
const cbCard = (page: Page): Locator => page.locator('[class*="barRow"]', { has: page.getByText('COINBASE LOAN', { exact: true }) });
/** Both balances read off the lenders, logged in the entry sheet for the day the calendar is on. */
async function log(page: Page, figures: Record<string, string>): Promise<void> {
  await page.getByLabel('Log an event').click();
  const s = sheet(page);
  await expect(s).toBeVisible();
  await waitForSheetAtRest(s);
  await button(page, 'Set balance').click();
  await expect(fieldOf(page, 'Liquidation price'), 'no price to type in the sheet').toHaveCount(0);
  for (const [label, figure] of Object.entries(figures)) await fieldOf(page, label).fill(figure);
  await button(page, 'Save').click();
  await expect(s).toHaveCount(0);
}
/** The Settings row for the Coinbase loan, opened from the Journal. */
async function openCoinbaseLoan(page: Page): Promise<void> {
  await page.getByLabel('Settings').first().click();
  await page.getByRole('button', { name: /Coinbase Loan/ }).click();
  await expect(page.getByText('COINBASE LOAN', { exact: true })).toBeVisible();
}

test.describe('Batch 3 — what each loan owes', () => {
  test('⭐ TWO DEVICES, ONE BALANCE — a reading logged on the phone; on the computer, which has not heard, Coinbase typed and yesterday\'s reading logged late: once both have synced both show the same, and nothing more is sent', async ({ browser }) => {
    // Mutations: the last balance sent wins, as before → red (Strike $6,100 as of yesterday); a pull that sends its answer → red (sent)
    test.setTimeout(90_000);
    const relay = new Relay(), reach = { on: true };
    const phone = await device(browser, relay, { on: true }, true), computer = await device(browser, relay, reach, false);
    await syncs(phone); await syncs(computer);
    reach.on = false;
    await log(phone, { 'Strike BLOC balance': '6400', 'Strike LTV': '10', 'Strike collateral (BTC)': '0.64', 'Coinbase loan balance': '8800', 'Coinbase LTV': '8.8', 'Coinbase collateral (BTC)': '1' });
    await syncs(phone);

    await openCoinbaseLoan(computer);
    await fieldOf(computer, 'Loan balance').fill('9000');
    await button(computer, 'Save — dated today').click();
    await computer.getByRole('button', { name: '← Settings' }).click();
    await computer.getByRole('button', { name: '← Journal' }).click();
    await computer.getByRole('tab', { name: 'Month', exact: true }).click();
    await computer.locator(`[data-testid="day-cell"][data-date="${iso(-1)}"]`).click();
    await log(computer, { 'Strike BLOC balance': '6100', 'Strike LTV': '10', 'Coinbase loan balance': '8700', 'Coinbase LTV': '8.7', 'Coinbase collateral (BTC)': '1' });
    expect(await balances(computer), 'premise: the computer alone').toEqual({ strike: [6100, iso(-1)], coinbase: [9000, iso(0)] });
    expect(await balances(phone), 'premise: the phone alone').toEqual({ strike: [6400, iso(0)], coinbase: [8800, iso(0)] });

    reach.on = true;
    await syncs(computer); await syncs(phone); await syncs(computer);
    const same = { strike: [6400, iso(0)], coinbase: [9000, iso(0)] };   // the newest reading; and the one typed that day, later on
    for (const [name, page] of [['the phone', phone], ['the computer', computer]] as const) {
      await expect.poll(() => balances(page), { message: `${name}: the newest that says it` }).toEqual(same);
      expect((await journal(page)).map((e) => e.date).sort(), `${name}: both entries are in the journal`).toEqual([iso(-1), iso(0)]);
      await expect(strikeCard(page), `${name}: Strike on the screen`).toContainText('$6,400.00 of ');
      await expect(cbCard(page), `${name}: Coinbase on the screen`).toContainText(/· \$9,00\d\.\d\d balance/);   // (the card counts the day's own interest)
    }
    const sent = relay.took;
    for (const page of [phone, computer, phone, computer]) await syncs(page);
    expect(relay.took - sent, 'nothing is sent for a balance').toBe(0);
    expect(await balances(phone), 'and nothing moves').toEqual(same);
    expect(await balances(computer), 'on either').toEqual(same);
  });

  test('⭐ THE SAFETY CARD — Coinbase\'s editor has no price to type: it opens with what is owed today, and Save says that balance alone; Strike\'s box, saved for its credit line, leaves the balance and its date alone', async ({ page }) => {
    // Mutations: the price's field back in the editor → red; the box opened with the figure typed → red; Strike's box stating what it only showed → red
    await page.clock.setFixedTime(new Date('2026-10-12T12:00:00'));
    await page.route(/api\.coinbase\.com|blockchain\.info/, (r) => r.abort());
    await seeded(page, { ...PLAN, advisorStartDate: '2026-10-01', cbLoanBalance: 50000, cbLoanBalanceAsOf: '2026-08-13', cbAprPct: 6.27, cbLiquidationPrice: 70000, cbLiquidationPriceAsOf: '2026-08-13',
      advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-08-13', strikeCollateralBtc: 0.6 });
    const cb = cbCard(page), strike = strikeCard(page);
    await expect(cb, 'premise: 60 days of interest, and the price worked out from it').toContainText(/above liq ~\$58,7\d\d\.\d\d · .* · \$50,5\d\d\.\d\d balance/, { timeout: 15_000 });

    await strike.getByRole('button', { name: 'edit', exact: true }).click();
    await fieldOf(page, 'Credit line').fill('25000');
    await strike.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(strike, 'the credit line').toContainText('$6,000.00 of $25,000.00');
    expect(await journal(page), 'nothing was read off Strike: nothing is logged').toEqual([]);
    expect((await balances(page)).strike, 'and its balance keeps its date').toEqual([6000, '2026-08-13']);

    await cb.getByText('COINBASE LOAN', { exact: true }).click();
    const box = fieldOf(page, 'CB loan balance');
    await expect(box, 'what is owed today, with its interest').toHaveValue(/^505\d\d(\.\d\d?)?$/);
    await expect(cb.getByText('As of Aug 13, with interest since.', { exact: true }), 'said beside it').toBeVisible();
    await expect(cb.locator('input'), 'the balance is all there is to type').toHaveCount(1);
    await expect(page.getByText(/70,000/), 'the price typed before is shown nowhere').toHaveCount(0);
    await box.fill('48000');
    await cb.getByRole('button', { name: 'Save — anchors to today' }).click();
    await expect(cb, 'the price follows the balance: $48,000 ÷ (1 × 86%)').toContainText(/above liq ~\$55,8\d\d\.\d\d · .* · \$48,00\d\.\d\d balance/);
    const [logged, ...more] = await journal(page);
    expect(more, 'one entry').toEqual([]);
    expect(logged, 'which says Coinbase\'s balance, and only copies the rest').toMatchObject({ kind: 'balanceReading', date: '2026-10-12', reading: { cbBal: 48000, strikeBal: 6000, carried: ['strikeBal', 'cbCollateral'] } });
    expect(await balances(page), 'Strike keeps its date').toEqual({ strike: [6000, '2026-08-13'], coinbase: [48000, '2026-10-12'] });
  });

  test('⭐ A WITHDRAWAL FROM COINBASE — logged with no other figure touched, it lowers the coins there, and the Safety card\'s cushion with them; the sheet names the day it writes to', async ({ page }) => {
    // Mutations: the coins left as the last reading said → red (~$50,000, a 50% buffer still); "adds to" today for a save that lands on tomorrow → red
    await page.clock.setFixedTime(new Date('2026-10-12T12:00:00'));
    await page.route(/api\.coinbase\.com|blockchain\.info/, (r) => r.abort());
    // The last reading is dated tomorrow: logged on a device a time zone on. What answers it is dated with it.
    await seeded(page, { ...PLAN, advisorStartDate: '2026-10-01', cbAprPct: 0, dayLog: [{ id: 'e-far', date: '2026-10-13', ts: Date.parse('2026-10-12T11:00:00'), kind: 'balanceReading',
      reading: { strikeBal: 6000, strikeLtv: 0.1, strikeCollateral: 0.6, cbBal: 43000, cbLtv: 0.43, cbCollateral: 1 } }] });
    const cb = cbCard(page);
    await expect(cb, 'premise: $43,000 on 1 ₿').toContainText(/43\.0% LTV.*above liq ~\$50,000\.00 · 50\.00% buffer/, { timeout: 15_000 });
    await page.getByLabel('Log an event').click();
    const s = sheet(page);
    await waitForSheetAtRest(s);
    await button(page, 'Collateral').click();
    await s.getByRole('tab', { name: 'Withdraw', exact: true }).click();
    await s.getByRole('tab', { name: 'Coinbase', exact: true }).click();
    await fieldOf(page, 'Collateral removed (BTC)').fill('0.45');
    await expect(fieldOf(page, 'Coinbase collateral (BTC)'), 'the coins left there').toHaveValue('0.55000000');
    await expect(s.getByText('adds to Oct 13 · Month 1', { exact: true }), 'the day it writes to').toBeVisible();
    await button(page, 'Save').click();
    await expect(s).toHaveCount(0);
    await expect(cb, 'the same debt on 0.55 ₿').toContainText(/78\.2% LTV.*above liq ~\$90,909\.09 · 9\.09% buffer/);
    expect((await journal(page)).map((e) => [e.kind, e.date]), 'the withdrawal and its reading, together').toEqual([['balanceReading', '2026-10-13'], ['withdraw', '2026-10-13'], ['balanceReading', '2026-10-13']]);
  });

  test('⭐ DATED AHEAD — entries dated past today have a group of their own, open, and go with a tap; a balance dated ahead waits, and counts when its day comes', async ({ page }) => {
    // Mutations: one Undo for two Deletes, gone with the first's five seconds → red; no group → red; the figure back beside the Delete on a phone → red (at 320 px it pushes it over the row's edge); no note on the sheet → red; a balance counted at once → red; the day's turn not heard → red
    await page.clock.install({ time: new Date('2026-10-12T12:00:00') });
    await page.route(/api\.coinbase\.com|blockchain\.info/, (r) => r.abort());
    const at = Date.parse('2026-10-11T12:00:00'), reading = (strikeBal: number, cbBal: number) => ({ strikeBal, strikeLtv: 0.1, strikeCollateral: 0.6, cbBal, cbLtv: 0.09, cbCollateral: 1 });
    await seeded(page, { ...PLAN, advisorStartDate: '2026-10-01', strikeCollateralBtc: 0.6, dayLog: [
      { id: 'e-now', date: '2026-10-11', ts: at, kind: 'balanceReading', reading: reading(6000, 9000) }, { id: 'e-ahead', date: '2026-10-22', ts: at + 1, kind: 'balanceReading', reading: reading(7000, 9500) },
      { id: 'e-coins', date: '2026-10-23', ts: at + 2, kind: 'deposit', amount: 0.1, target: 'strike' }, { id: 'e-cb', date: '2027-01-05', ts: at + 3, kind: 'cbCollateralReading', cbCollateral: 1.5 }] });
    const ahead = page.getByTestId('dated-ahead'), rows = ahead.locator('[class*="logRow"]');
    await expect(ahead, 'a group of its own').toContainText('Dated ahead', { timeout: 15_000 });
    await expect(rows, 'by day, the year said where it is another').toHaveText([/^Oct 22.*Delete$/, /^Oct 23.*Delete$/, /^Jan 5, 2027.*Delete$/]);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const row of await rows.all()) {
        const [r, d] = [(await row.boundingBox())!, (await row.getByRole('button', { name: 'Delete' }).boundingBox())!];
        expect([r.x >= 0 && r.x + r.width <= width, r.x + r.width - d.x - d.width >= 12], `${width} px: the row on the screen, its Delete inside the row`).toEqual([true, true]);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), 'and the page no wider for it').toBeLessThanOrEqual(width);
    }
    await expect(strikeCard(page), 'the balance in force').toContainText('$6,000.00 of ');
    await expect(cbCard(page), 'on both loans').toContainText(/· \$9,00\d\.\d\d balance/);

    // Each opens as in the log, and says that it waits; the Coinbase collateral entry has no editor, and is no button.
    await expect(ahead.getByTestId('log-row'), 'two of the three open').toHaveCount(2);
    for (const [i, note] of ['This date is in the future. The balance counts from that day.', 'This date is in the future. The coins count from that day.'].entries()) {
      await ahead.getByTestId('log-row').nth(i).click();
      await expect(page.getByTestId('ahead-note'), 'said on the sheet').toHaveText(note);
      await waitForSheetAtRest(sheet(page));
      await button(page, 'Cancel').click();
      await expect(sheet(page)).toHaveCount(0);
    }
    // Delete, and the same undo as a swipe's.
    await rows.nth(2).getByRole('button', { name: 'Delete' }).click();
    await expect(rows, 'gone').toHaveCount(2);
    await expect(sheet(page), 'and nothing opened').toHaveCount(0);
    await expect(page.getByText('Event deleted', { exact: true })).toBeVisible();
    await button(page, 'Undo').click();
    await expect(rows, 'back').toHaveCount(3);

    // Ten days on, no key and no sync: the day turns with the screen open, and the balance counts.
    await page.clock.fastForward(10 * 86_400_000);
    await expect(strikeCard(page), 'its day has come').toContainText('$7,000.00 of ');
    await expect(cbCard(page), 'on both loans').toContainText(/· \$9,50\d\.\d\d balance/);
    expect(await balances(page), 'with its day').toEqual({ strike: [7000, '2026-10-22'], coinbase: [9500, '2026-10-22'] });
    await expect(rows, 'and it is no longer ahead').toHaveText([/^Oct 23/, /^Jan 5, 2027/]);

    // Two Deletes four seconds apart: the second has its own five seconds to be undone in.
    await rows.nth(1).getByRole('button', { name: 'Delete' }).click();
    await page.clock.fastForward(4000);
    await rows.nth(0).getByRole('button', { name: 'Delete' }).click();
    await page.clock.fastForward(4000);
    await expect(button(page, 'Undo'), 'the second can still be undone').toBeVisible();
    await button(page, 'Undo').click();
    await expect(rows, 'the second is back').toHaveText([/^Oct 23/]);
  });

  test('⭐ CHECK YOUR BALANCES — a new phone, out of reach of the relays, restores a backup of ten days ago: it says to check the balances, and that a newer one comes with the next sync; and it does', async ({ browser }) => {
    // Mutations: the sentence without its second half on a signed-in device → red; the backup's own balance said as of now, or sent over the newer one → red
    test.setTimeout(90_000);
    const relay = new Relay(), reach = { on: false }, home = await device(browser, relay, { on: true }, false);
    await syncs(home);
    await log(home, { 'Strike BLOC balance': '6400', 'Strike LTV': '10', 'Strike collateral (BTC)': '0.64', 'Coinbase loan balance': '8800', 'Coinbase LTV': '8.8', 'Coinbase collateral (BTC)': '1' });
    await syncs(home);
    const phone = await device(browser, relay, reach, true), made = new Date(Date.now() - 10 * 86_400_000);
    const settings = { hasCbLoan: true, advisorStartDate: iso(-10), advisorActualBlocBalance: 5000, advisorActualBlocBalanceAsOf: iso(-11), cbLoanBalance: 9900, cbLoanBalanceAsOf: iso(-11) };
    const file = { format: 'personal-bloc-plan-backup', schemaVersion: 1, storeVersion: STORE_VERSION, exportedAt: made.toISOString(), plan: { settings, records: { monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {} } } };
    await phone.getByLabel('Settings').first().click();
    await phone.getByRole('button', { name: /Backup/ }).first().click();
    await button(phone, 'Restore from backup').click();
    await phone.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await button(phone, 'Restore this backup').click();
    const day = made.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(made.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
    await expect(phone.getByTestId('restore-balances'), 'said on the last step').toHaveText(`Check your balances: this backup is from ${day}, and a newer one from another device comes with the next sync.`);
    expect(await balances(phone), 'the backup\'s, as of when they were said').toEqual({ strike: [5000, iso(-11)], coinbase: [9900, iso(-11)] });
    await button(phone, 'Done').click();

    reach.on = true;
    const same = { strike: [6400, iso(0)], coinbase: [8800, iso(0)] };
    await syncs(phone); await syncs(home);
    await expect.poll(() => balances(phone), { message: 'the newer one has come' }).toEqual(same);
    expect(await balances(home), 'and home\'s was never moved').toEqual(same);
  });
});
