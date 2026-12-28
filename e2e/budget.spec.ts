import { expect, test, type Page } from '@playwright/test';
import { plannerBackup } from '../src/lib/budget/__tests__/plannerBackup';
import { STORE_VERSION } from './helpers';

/**
 * The household budget's skeleton (docs/claude/budget.md) on a phone: its row shows in Developer mode alone; the page opens
 * empty, draws its five tabs from an invented planner backup, refuses a file that isn't one and keeps what is open, and
 * keeps nothing: not when you leave the page, not in the browser's storage, and nothing of it goes out. Every ⭐ has a tag.
 */
const seed = (devMode: boolean) => `
  window.__APP_BOOTED = true;
  localStorage.setItem('personal-bloc-store', JSON.stringify({
    state: { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: 'manual', btcPrice: 100000, devMode: ${devMode} },
    version: ${STORE_VERSION},
  }));
  localStorage.setItem('personal-bloc-onboarded', '1');`;

async function settings(page: Page, devMode: boolean): Promise<string[]> {
  const sent: string[] = [];
  page.on('request', (r) => { sent.push(`${r.url()} ${r.postData() ?? ''}`); });
  page.on('websocket', (ws) => { ws.on('framesent', (f) => { sent.push(String(f.payload)); }); });
  await page.clock.setFixedTime(new Date('2027-01-20T12:00:00'));
  await page.addInitScript(seed(devMode));
  await page.goto('/');
  await expect(page.getByLabel('Log an event'), 'on Daily').toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Settings').click();
  await expect(page.getByRole('button', { name: /About/ }), 'the Settings menu').toBeVisible();
  return sent;
}
const row = (page: Page) => page.getByRole('button', { name: /^🧾/ });
const pick = (page: Page, text: string) => page.locator('input[type="file"]').setInputFiles({ name: 'budget-backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Budget sections' }).getByRole('button', { name, exact: true });

test('⭐ OFF — without Developer mode Settings has no Budget row', async ({ page }) => {
  await settings(page, false);
  await expect(row(page), 'OFF no row').toHaveCount(0);
});

test('⭐ FIVE TABS, NOTHING KEPT — empty at first; a planner backup fills the five tabs; leaving the page drops it, and it was never stored or sent', async ({ page }) => {
  const sent = await settings(page, true);
  await row(page).click();
  await expect(page.getByText('No bills in January yet.'), 'FIVE TABS empty').toBeVisible();
  await pick(page, plannerBackup());
  await expect(page.getByText('From your planner’s backup of Jan 31.'), 'FIVE TABS opened').toBeVisible();
  await expect(page.getByText('Left to pay').locator('..'), 'FIVE TABS month').toContainText('$70.00');
  await expect(page.getByText('Bitcoin bought').locator('..').locator('..'), 'FIVE TABS loan plan').toContainText('$240.00');
  await expect(page.getByRole('button', { name: 'Previous month' }), 'FIVE TABS nothing before the first month').toBeDisabled();
  await tab(page, 'Calendar').click();
  await expect(page.getByRole('heading', { name: 'Jan 31' }), 'FIVE TABS calendar').toBeVisible();
  await tab(page, 'Spend').click();
  await expect(page.getByText('$10.05 over'), 'FIVE TABS spend').toBeVisible();
  await tab(page, 'Debts').click();
  await expect(page.getByText('Blue card').locator('..').locator('..'), 'FIVE TABS debts').toContainText('$585.05');
  await tab(page, 'Year').click();
  await page.getByRole('button', { name: /^February/ }).click();
  await expect(page.getByRole('heading', { name: 'February 2027' }), 'FIVE TABS a month from the year').toBeVisible();

  const held = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(held, 'NOTHING KEPT the store is there to be read').toContain('personal-bloc-store');
  for (const word of ['Blue card', 'Groceries', 'Yearly renewal']) {
    expect(held, `NOTHING KEPT stored: ${word}`).not.toContain(word);
    expect(sent.join('\n'), `NOTHING KEPT sent: ${word}`).not.toContain(word);
  }
  await page.getByRole('button', { name: '← Settings' }).click();
  await row(page).click();
  await expect(page.getByText('No bills in January yet.'), 'NOTHING KEPT gone with the page').toBeVisible();
});

test('⭐ REFUSED — a file that isn’t the planner’s is refused in words, and what is open stays open', async ({ page }) => {
  await settings(page, true);
  await row(page).click();
  await pick(page, '{"app":"Something else"}');
  await expect(page.getByRole('alert'), 'REFUSED in words').toHaveText('That is not a backup from your budget planner.');
  await pick(page, plannerBackup());
  await expect(page.getByRole('alert'), 'REFUSED the words go').toHaveCount(0);
  await pick(page, 'not json');
  await expect(page.getByRole('alert'), 'REFUSED again').toBeVisible();
  await expect(page.getByText('Rent'), 'REFUSED what is open stays').toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByText('No bills in January yet.'), 'REFUSED cleared').toBeVisible();
});
