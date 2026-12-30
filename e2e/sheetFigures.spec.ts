import { test, expect, type Locator, type Page } from '@playwright/test';
import { STORE_VERSION, sheet, waitForSheetAtRest } from './helpers';

// Batch 3b (BL101; spec `pbloc-spec-batch-3b-v1`) — the figures the Journal's sheets open with, on the screens a person has. An entry sheet opens with what the
// app shows now, and states only what is typed in it: a figure changed in Settings is not put back by the next entry. A month's sign-off opens with that month's
// own figures. Round synthetic figures at a manual $100,000; no key and no sync.
const PLAN = { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: 'manual', btcPrice: 100000, monthBucketReconcileDone: true, creditLine: 20000, blocMinPaymentSource: 'income' };
async function open(page: Page, now: string, state: Record<string, unknown>): Promise<void> {
  await page.clock.setFixedTime(new Date(now));
  await page.route(/api\.coinbase\.com|blockchain\.info/, (r) => r.abort());
  await page.addInitScript(({ state, version }) => {
    (window as unknown as Record<string, unknown>).__APP_BOOTED = true;
    localStorage.setItem('personal-bloc-onboarded', '1'); localStorage.setItem('personal-bloc-store', JSON.stringify({ version, state }));
  }, { state: { ...PLAN, ...state }, version: STORE_VERSION });
  await page.goto('/');
  await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
}
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state);
/** A field by its visible label (a span, not a <label>). */
const fieldOf = (page: Page, label: string): Locator => page.locator(`xpath=//span[normalize-space()="${label}"]/following-sibling::div//input`);
const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true });

test.describe('Batch 3b — what a sheet opens with', () => {
  test('⭐ SETTINGS, THEN A BUY — Coinbase\'s balance and its coins changed in Settings, then a buy logged with nothing else touched: the sheet opens with the new figures, and the Safety card keeps them', async ({ page }) => {
    // Mutation: the boxes opened with the last entry's figures, and stated → red: $9,000 on 1 ₿ are back
    await open(page, '2026-10-12T12:00:00', { advisorStartDate: '2026-10-01', hasCbLoan: true, cbAprPct: 0, dayLog: [{ id: 'e-last', date: '2026-10-08', ts: Date.parse('2026-10-08T12:00:00'), kind: 'balanceReading',
      reading: { strikeBal: 6000, strikeLtv: 0.1, strikeCollateral: 0.6, cbBal: 9000, cbLtv: 0.09, cbCollateral: 1 } }] });
    const card = page.locator('[class*="barRow"]', { has: page.getByText('COINBASE LOAN', { exact: true }) });
    await expect(card, 'premise: the last entry\'s').toContainText(/9\.0% LTV.*above liq ~\$10,465\.12 .* · \$9,000\.00 balance/);
    await page.getByLabel('Settings').first().click();
    await page.getByRole('button', { name: /Coinbase Loan/ }).click();
    for (const [label, figure] of [['Loan balance', '20000'], ['BTC collateral', '0.5']]) {
      await fieldOf(page, label).fill(figure);
      await button(page, 'Save — dated today').click();
      await expect(button(page, 'Save — dated today')).toHaveCount(0);
    }
    await button(page, '← Settings').click(); await button(page, '← Journal').click();
    const now = /40\.0% LTV.*above liq ~\$46,511\.63 .* · \$20,000\.00 balance/;
    await expect(card, 'premise: what was typed in Settings').toContainText(now);

    await page.getByLabel('Log an event').click();
    const s = sheet(page);
    await waitForSheetAtRest(s);
    await button(page, 'Buy ₿').click();
    await expect(fieldOf(page, 'Coinbase loan balance'), 'the sheet opens with what is owed now').toHaveValue(/^20000(\.00)?$/);
    await expect(fieldOf(page, 'Coinbase collateral (BTC)'), 'and with the coins there now').toHaveValue('0.50000000');
    await s.locator('input').first().fill('0.01');
    await button(page, 'Save').click();
    await expect(s).toHaveCount(0);
    await expect(page.getByTestId('log-row').filter({ hasText: 'Bought Bitcoin' }), 'the buy is logged').toHaveCount(1);
    await expect(card, 'and the card keeps your figures').toContainText(now);
    const { dayLog, cbLoanBalanceAsOf } = await stored(page) as { dayLog: { kind: string; date: string; reading?: { carried?: string[] } }[]; cbLoanBalanceAsOf: string };
    expect([dayLog.filter((e) => e.kind === 'balanceReading' && e.date === '2026-10-12').pop()!.reading!.carried, cbLoanBalanceAsOf], 'nothing was typed in those boxes, and the entry says so; the balance keeps the day it was typed for')
      .toEqual([['strikeBal', 'strikeCollateral', 'cbBal', 'cbCollateral'], '2026-10-12']);
  });

  test('⭐ LAST MONTH, SIGNED OFF ON THE 1ST — the Journal opens on the new month; the month before is reviewed: its boxes hold that month\'s figures, and Confirm signs those', async ({ page }) => {
    // Mutation: the sheet made with the Journal, and shown later → red: $0 in the box under "Drawn $4,000.00", and $0 signed
    await open(page, '2026-11-01T09:00:00', { advisorStartDate: '2026-10-01', hasCbLoan: false, dayLog: [
      { id: 'e-draw', date: '2026-10-10', ts: Date.parse('2026-10-10T12:00:00'), kind: 'draw', amount: 4000 }, { id: 'e-min', date: '2026-10-20', ts: Date.parse('2026-10-20T12:00:00'), kind: 'minPayment', amount: 60 },
      { id: 'e-read', date: '2026-10-31', ts: Date.parse('2026-10-31T12:00:00'), kind: 'balanceReading', reading: { strikeBal: 4000, strikeLtv: 0.1, strikeCollateral: 0.4 } }],
      monthlyLog: [{ month: 1, date: '2026-10-31', btcBought: 0, income: 0, paydown: 0, strikeBal: 4000, strikeLtv: 0.1, btcHeld: 0.4, loggedAt: Date.parse('2026-10-31T12:00:00'), source: 'daily', confirmed: false, provisional: false }] });
    await page.getByRole('tab', { name: 'Month', exact: true }).click();
    await page.getByLabel('Previous month').click();
    await expect(page.getByText('Month 1 — confirm your log', { exact: true }), 'premise: last month waits to be signed off').toBeVisible();
    await button(page, 'Review').click();
    const s = sheet(page);
    await waitForSheetAtRest(s);
    await expect(s.getByText('Review Month 1', { exact: true })).toBeVisible();
    await expect(s.locator('[class*="sumRow"]').first(), 'the figures above the boxes').toHaveText('Drawn (expenses)$4,000.00');
    expect(await s.locator('input[type="number"]').evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value)), 'expenses, and Strike\'s minimum: that month\'s').toEqual(['4000', '60']);
    await button(page, 'Confirm').click();
    await expect(s).toHaveCount(0);
    expect(((await stored(page)).monthlyLog as { month: number }[]).find((m) => m.month === 1), 'and that is what is signed').toMatchObject({ confirmed: true, expensesActual: 4000, strikeMinPaid: 60 });
  });
});
