import { test, expect, type Page } from '@playwright/test';
import { STORE_VERSION, mouseDragX } from './helpers';

// Restore (BL74, call 1; spec `pbloc-spec-restore-v1`) — the screen, end to end, on a device in use: the preview says in
// a few plain lines what a backup would do, the restore adds the backup's journal and removes nothing, and the Undo puts
// the settings back — on the last step, or later from Settings › Backup, through a reload. Round synthetic figures; no relay
// is contacted (no signer, no relays in the seed). What is read back is the store as the app saved it.

// Three cold moves (journal-only: they roll into no month), each with a fixed stamp so the device's copy and the file's
// are the same copy: one logged after the backup, one both hold, one this device no longer has.
const SINCE = { id: 'rs-since', date: '2026-12-01', ts: 1_796_100_000_000, kind: 'deposit', amount: 0.01, target: 'cold' };
const BOTH  = { id: 'rs-both',  date: '2026-11-20', ts: 1_795_100_000_000, kind: 'deposit', amount: 0.02, target: 'cold' };
const LOST  = { id: 'rs-lost',  date: '2026-11-10', ts: 1_794_200_000_000, kind: 'deposit', amount: 0.03, target: 'cold' };

// A device that holds a plan: income 4,000 / expenses 3,000, and the two entries it still has.
// Seeded ONCE — a reload must find what the app saved, not the seed again.
const SEED = `
  window.__APP_BOOTED = true;
  (function () {
    if (localStorage.getItem('e2e-restore-seeded')) return;
    localStorage.setItem('e2e-restore-seeded', '1');
    localStorage.setItem('personal-bloc-store', JSON.stringify({
      state: {
        onboardingComplete: true, simpleMode: true, simpleView: 'daily', nostrRelays: [], planLoaded: PLAN_LOADED,
        monthBucketReconcileDone: true, income: 4000, expenses: 3000,
        dayLog: JOURNAL ? ${JSON.stringify([SINCE, BOTH])} : [],
        deletedDayEvents: DELETED, ...MORE
      },
      version: ${STORE_VERSION}
    }));
    localStorage.setItem('personal-bloc-onboarded', '1');
  })();
`;
const seed = (o: { planLoaded: boolean; journal: boolean; deleted?: Record<string, number>; more?: Record<string, unknown> }) =>
  SEED.replace('PLAN_LOADED', String(o.planLoaded)).replace('JOURNAL', String(o.journal)).replace('DELETED', JSON.stringify(o.deleted ?? {})).replace('MORE', JSON.stringify(o.more ?? {}));

/** The file: dated ten days before the run. It holds the entry both hold and the one this device lost, and its own
 *  settings — never SINCE, the entry this device logged after it (no assertion reads the file's date). */
function backupFile(more: Record<string, unknown> = {}, deletedDayEvents: Record<string, number> = {}): { name: string; mimeType: string; buffer: Buffer } {
  const backup = {
    format: 'personal-bloc-plan-backup', schemaVersion: 1, storeVersion: STORE_VERSION, exportedAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
    plan: {
      settings: { income: 5000, expenses: 2500, ...more },
      records: { monthlyLog: [], deletedMonths: {}, dayLog: [LOST, BOTH], deletedDayEvents },
    },
  };
  return { name: 'personal-bloc-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) };
}

const saved = (page: Page) => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state || {};
  return { income: s.income, expenses: s.expenses, ids: (s.dayLog || []).map((e: { id: string }) => e.id).sort(), undo: s.restoreUndo ? s.restoreUndo.units.length : 0 };
});
const savedNotes = (page: Page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state?.deletedDayEvents || {}));
const savedLayout = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state?.simpleMode);

async function openBackupPage(page: Page) {
  await page.goto('/');
  await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Settings').click();
  await page.getByRole('button', { name: /Backup/ }).first().click();
  await expect(page.getByRole('button', { name: 'Restore from backup' })).toBeVisible();
}
async function pickFile(page: Page, file = backupFile()) {
  await page.getByRole('button', { name: 'Restore from backup' }).click();
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByRole('heading', { name: 'Restore this backup?' })).toBeVisible();
}

test.describe('⭐ Restore — the preview, the add, the Undo', () => {
  test('⭐ PREVIEW AND UNDO — the counts before the confirm are what happens; nothing is removed; the Undo puts the settings back', async ({ page }) => {
    await page.addInitScript(seed({ planLoaded: true, journal: true }));
    await openBackupPage(page);
    await pickFile(page);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('listitem'), 'PREVIEW three lines: what comes back, nothing removed, what changes').toHaveText([
      /^✓Brings back 1 entryDated Nov 10, 2026$/, /^✓Keeps everything on this deviceNothing you logged is removed$/, /^✓Changes 2 settings to the backup’s$/,
    ]);
    await expect(dialog.getByText('doesn’t seem to be from this plan'), 'PREVIEW no warning: it is this plan\'s backup').toHaveCount(0);
    await expect(dialog, 'PREVIEW says the Undo is there').toContainText('You can undo the settings change afterwards.');
    expect(await saved(page), 'PREVIEW premise: nothing has changed yet').toMatchObject({ income: 4000, ids: ['rs-both', 'rs-since'], undo: 0 });

    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.getByTestId('restore-done'), 'DONE says what it did').toContainText('1 entry brought back. 2 settings changed.');
    expect(await saved(page), 'DONE the journal gained one and lost none; the settings are the backup\'s').toEqual(
      { income: 5000, expenses: 2500, ids: ['rs-both', 'rs-lost', 'rs-since'], undo: 2 });

    await expect(dialog.getByRole('button', { name: 'Undo settings change' }), 'DONE offers the Undo').toBeVisible();
    await dialog.getByRole('button', { name: 'Undo settings change' }).click();
    await expect(page.getByTestId('restore-undone'), 'UNDO says what went back').toHaveText('2 settings put back.');
    expect(await saved(page), 'UNDO the settings are back; the entry brought back stays').toEqual(
      { income: 4000, expenses: 3000, ids: ['rs-both', 'rs-lost', 'rs-since'], undo: 0 });
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('restore-undo'), 'UNDO used up: no card on the Backup page').toHaveCount(0);
  });

  test('⭐ UNDO LATER — the Backup page offers the Undo after the screen is closed, and after a reload', async ({ page }) => {
    await page.addInitScript(seed({ planLoaded: true, journal: true }));
    await openBackupPage(page);
    await pickFile(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Restore this backup' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('restore-undo'), 'UNDO LATER on the Backup page').toContainText('Undo puts 2 settings back as they were before this restore. Your journal isn’t touched.');

    await page.reload();
    await openBackupPage(page);
    const card = page.getByTestId('restore-undo');
    await expect(card, 'UNDO LATER after a reload').toContainText('Undo puts 2 settings back as they were before this restore');
    expect(await saved(page), 'UNDO LATER premise: the reload kept the restore').toMatchObject({ income: 5000, undo: 2 });
    await card.getByRole('button', { name: 'Undo settings change' }).click();
    await expect(page.getByTestId('restore-undone')).toHaveText('2 settings put back.');
    expect(await saved(page)).toEqual({ income: 4000, expenses: 3000, ids: ['rs-both', 'rs-lost', 'rs-since'], undo: 0 });
  });

  test('DISMISS — the card goes; nothing else changes', async ({ page }) => {
    await page.addInitScript(seed({ planLoaded: true, journal: true }));
    await openBackupPage(page);
    await pickFile(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Restore this backup' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    await page.getByTestId('restore-undo').getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByTestId('restore-undo')).toHaveCount(0);
    expect(await saved(page)).toEqual({ income: 5000, expenses: 2500, ids: ['rs-both', 'rs-lost', 'rs-since'], undo: 0 });
  });

  test('⭐ DELETED, OFFERED — an entry the backup holds and this journal deleted is named, with one choice: it stays deleted, or comes back when asked', async ({ page }) => {
    // BL75. This device deleted LOST after the backup was made (its "deleted" note is newer than the backup's copy).
    await page.addInitScript(seed({ planLoaded: true, journal: true, deleted: { 'rs-lost': LOST.ts + 86_400_000 } }));
    await openBackupPage(page);
    await pickFile(page);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('listitem'), 'DELETED, OFFERED the lines — and never "Nothing is missing"').toHaveText([
      /^✓Keeps everything on this deviceNothing you logged is removed$/, /^✓Changes 2 settings to the backup’s$/,
      /^✓1 entry in the backup is deleted in your journalDated Nov 10, 2026Bring it back too$/,
    ]);
    const choice = dialog.getByRole('checkbox', { name: 'Bring it back too' });
    await expect(choice, 'DELETED, OFFERED off unless asked').not.toBeChecked();
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.getByTestId('restore-done'), 'DELETED, OFFERED left as it was').toContainText('1 deleted entry stayed deleted. 2 settings changed.');
    expect(await saved(page), 'DELETED, OFFERED the entry is still deleted').toMatchObject({ income: 5000, ids: ['rs-both', 'rs-since'] });
    expect(await savedNotes(page), 'DELETED, OFFERED its note holds').toEqual(['rs-lost']);
    await dialog.getByRole('button', { name: 'Done' }).click();

    // The same file again: the same line (twice is once) — and this time the owner asks for it back.
    await pickFile(page);
    await expect(dialog.getByRole('listitem').last(), 'DELETED, OFFERED the same answer the second time').toHaveText(/1 entry in the backup is deleted in your journal/);
    await dialog.getByText('Bring it back too').click();
    await expect(choice, 'DELETED, OFFERED asked').toBeChecked();
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.getByTestId('restore-done'), 'DELETED, OFFERED brought back').toContainText('1 deleted entry brought back. No settings changed.');
    expect(await saved(page), 'DELETED, OFFERED the entry is in the journal').toMatchObject({ ids: ['rs-both', 'rs-lost', 'rs-since'] });
    expect(await savedNotes(page), 'DELETED, OFFERED its note is lifted').toEqual([]);
  });

  test('⭐ STAYS, SAID — an entry this device holds and the backup had deleted: it stays, and the preview and the last step say so, with its date (v1.10)', async ({ page }) => {
    // The lost phone had deleted it, offline; this one signed in first and holds it from the relays.
    await page.addInitScript(seed({ planLoaded: true, journal: true }));
    await openBackupPage(page);
    await pickFile(page, backupFile({}, { 'rs-since': SINCE.ts + 86_400_000 }));
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('listitem'), 'STAYS the lines').toHaveText([
      /^✓Brings back 1 entryDated Nov 10, 2026$/, /^✓Keeps everything on this deviceNothing you logged is removed$/,
      /^✓1 entry in your journal was deleted in the backupIt stays here. Dated Dec 1, 2026$/, /^✓Changes 2 settings to the backup’s$/,
    ]);
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.getByTestId('restore-done'), 'STAYS at the end').toContainText('1 entry brought back. 1 entry deleted in the backup is still in your journal. 2 settings changed.');
    expect(await saved(page), 'STAYS in the journal').toMatchObject({ income: 5000, ids: ['rs-both', 'rs-lost', 'rs-since'] });
  });

  test('⭐ UNREADABLE — a backup holding an entry the app can\'t read is refused at the read, in plain words; nothing changes', async ({ page }) => {
    // v1.3 (Claude Code's run of v1.2, Minor 6): the validator lets a balance reading with no reading through, and the
    // journal's own rule throws on it — here it was "Checking backup…" for good, or "Restoring…" after the commit.
    await page.addInitScript(seed({ planLoaded: true, journal: true }));
    await openBackupPage(page);
    const before = await saved(page);
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    const file = backupFile();
    const parsed = JSON.parse(file.buffer.toString());
    parsed.plan.records.dayLog.push({ id: 'rs-broken', date: '2026-11-15', ts: 1_794_500_000_000, kind: 'balanceReading' });
    await page.locator('input[type="file"]').setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(parsed)) });
    await expect(page.getByRole('dialog'), 'UNREADABLE said').toContainText('This backup has an entry the app can’t read, so it can’t be restored. Nothing was changed.');
    expect(await saved(page), 'UNREADABLE nothing changed').toEqual(before);
  });

  test('⭐ UNREADABLE SHAPES — a file with text, a blank or nothing where the journal does arithmetic is refused at the read, shape after shape; nothing changes (M-1)', async ({ page }) => {
    // v1.5 (Claude Code's run of v1.4, measured in a browser): each of these was offered and restored, and took the
    // Journal, the Almanac's faces or the Advisor down — with no way to take the entry out again, since a restore only adds.
    await page.addInitScript(seed({ planLoaded: true, journal: true }));
    await openBackupPage(page);
    const before = await saved(page);
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    const at = { id: 'rs-broken', date: '2026-11-15', ts: 1_794_500_000_000 };
    const shapes: Record<string, unknown>[] = [
      { ...at, kind: 'balanceReading', reading: { strikeBal: '5000', strikeLtv: '0.2', strikeCollateral: '1.5' } },   // the Journal crashed
      { ...at, kind: 'balanceReading', reading: { strikeBal: 5000, strikeLtv: 0.2, cbBal: null, cbCollateral: null } },
      { ...at, kind: 'buy', usd: 100 },                                                                               // the Advisor crashed
      { ...at, kind: 'paydown', amount: '120' },                                                                      // a month read "0120"
      { ...at, kind: 'cbCollateralReading', cbCollateral: '2' },
      { ...at, date: 'abc', kind: 'balanceReading', reading: { strikeBal: 5000, strikeLtv: 0.2 } },                 // the balances stuck to it for good
    ];
    const dialog = page.getByRole('dialog');
    for (const [i, shape] of shapes.entries()) {
      const file = backupFile();
      const parsed = JSON.parse(file.buffer.toString());
      parsed.plan.records.dayLog.push(shape);
      await page.locator('input[type="file"]').setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(parsed)) });
      await expect(dialog, `UNREADABLE SHAPES shape ${i} refused`).toContainText('This backup has an entry the app can’t read, so it can’t be restored. Nothing was changed.');
      await expect(dialog.getByRole('button', { name: 'Restore this backup' }), `UNREADABLE SHAPES shape ${i} never offered`).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Try another file' }).click();
    }
    expect(await saved(page), 'UNREADABLE SHAPES nothing changed').toEqual(before);
    // …and a reading as the app's own file holds one whose LTV is ∞ (it prints blank) is taken as ever
    const file = backupFile();
    const parsed = JSON.parse(file.buffer.toString());
    parsed.plan.records.dayLog.push({ ...at, id: 'rs-blank-ltv', kind: 'balanceReading', reading: { strikeBal: 5000, strikeLtv: null, price: null } });
    await page.locator('input[type="file"]').setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(parsed)) });
    await expect(dialog.getByRole('listitem').first(), 'UNREADABLE SHAPES a blank LTV is readable').toHaveText(/Brings back 2 entries/);
  });

  test('⭐ KEPT, SAID — a balance here that is newer than the backup\'s is kept, and the preview says so: never "your settings already match" (Minor 1)', async ({ page }) => {
    // 6,400 here as of Dec 10; the backup holds 6,000 as of Dec 1, and the same income and expenses.
    await page.addInitScript(seed({ planLoaded: true, journal: true, more: { advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-12-10' } }));
    await openBackupPage(page);
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    await page.locator('input[type="file"]').setInputFiles(backupFile({ income: 4000, expenses: 3000, advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-12-01' }));
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('listitem'), 'KEPT, SAID the lines').toHaveText([
      /^✓Brings back 1 entryDated Nov 10, 2026$/, /^✓Keeps everything on this deviceNothing you logged is removed$/,
      /^✓No settings will changeYour Strike balance here is kept, not the backup’s$/,
    ]);
    await expect(dialog, 'KEPT, SAID never the old claims').not.toContainText(/already match|up to date/);
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.getByTestId('restore-done'), 'KEPT, SAID the last step').toContainText('1 entry brought back. No settings changed.');
    const balance = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state; return [s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf]; });
    expect(balance, 'KEPT, SAID the balance here stands').toEqual([6400, '2026-12-10']);
  });

  test('⭐ THE SWITCH, SAID — with "Bring it back too" on, a deleted month no longer reads as sure to stay deleted (Minor 2)', async ({ page }) => {
    // The backup holds a month this journal has deleted, and an entry deleted here: bringing an entry back can restore its month.
    // …and this device's balance is newer than the backup's: said to be kept — but not with the switch on, when an entry
    // brought back is a journal action that may set a balance again.
    await page.addInitScript(seed({ planLoaded: true, journal: true, deleted: { 'rs-lost': LOST.ts + 86_400_000 },
      more: { deletedMonths: { 3: 1_796_000_000_000 }, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-12-10' } }));
    await openBackupPage(page);
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    const file = backupFile({ advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-12-01' });
    const parsed = JSON.parse(file.buffer.toString());
    parsed.plan.records.monthlyLog = [{ month: 3, date: '2026-03-01', btcBought: 0, income: 0, paydown: 0, strikeBal: 3000, strikeLtv: 0.2, loggedAt: 1_790_000_000_000, updatedAt: 1_790_000_000_000,
      expensesActual: 0, source: 'daily', confirmed: false }];
    await page.locator('input[type="file"]').setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(parsed)) });
    const dialog = page.getByRole('dialog');
    const monthLine = dialog.getByRole('listitem').last();
    const settingsLine = dialog.getByRole('listitem').filter({ hasText: 'settings to the backup’s' });
    await expect(monthLine, 'THE SWITCH, SAID off').toHaveText(/^✓1 deleted month stays deleted$/);
    await expect(settingsLine, 'THE SWITCH, SAID off: the balance is said to be kept').toHaveText(/^✓Changes 2 settings to the backup’sYour Strike balance here is kept, not the backup’s$/);
    await dialog.getByText('Bring it back too').click();
    await expect(monthLine, 'THE SWITCH, SAID on').toHaveText(/^✓1 deleted month stays deleted, unless an entry you bring back restores it$/);
    await expect(settingsLine, 'THE SWITCH, SAID on: no promise that a balance is kept').toHaveText(/^✓Changes 2 settings to the backup’s$/);
    await dialog.getByText('Bring it back too').click();
    await expect(monthLine, 'THE SWITCH, SAID off again').toHaveText(/^✓1 deleted month stays deleted$/);
    await expect(settingsLine, 'THE SWITCH, SAID off again').toHaveText(/is kept, not the backup’s$/);
  });

  test('⭐ NO BALANCE OF ITS OWN — a device that never had the balances takes the backup\'s, though their reading is deleted in its journal: not left at zero, and not called "kept" (v1.6)', async ({ page }) => {
    // This device holds its journal and the "deleted" note for the backup's only reading; its Strike and Coinbase
    // figures were never set. The backup carries them, with the Coinbase loan switched on. v1.5 wrote the switch and
    // left them at the app's starting 0, saying "Your balances here are more up to date". Batch 3 — a figure and its date are
    // one setting, so three change (the loan, the two balances), and a balance no reading says any more shows no date (before: the
    // deleted entry's). A liquidation price typed before comes from no backup: it is worked out.
    const READ = { id: 'rs-read', date: '2026-11-15', ts: 1_794_600_000_000, kind: 'balanceReading', reading: { strikeBal: 6400, strikeLtv: 0.3, cbBal: 300, cbLiqPrice: 41000 } };
    await page.addInitScript(seed({ planLoaded: true, journal: true, deleted: { 'rs-read': READ.ts + 86_400_000 } }));
    await openBackupPage(page);
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    const file = backupFile({ income: 4000, expenses: 3000, hasCbLoan: true, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-11-15',
      cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-11-15', cbLiquidationPrice: 41000, cbLiquidationPriceAsOf: '2026-11-15' });
    const parsed = JSON.parse(file.buffer.toString());
    parsed.plan.records.dayLog.push(READ);
    await page.locator('input[type="file"]').setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(parsed)) });
    const dialog = page.getByRole('dialog');
    const settingsLine = dialog.getByRole('listitem').filter({ hasText: /settings?/ });
    await expect(settingsLine, 'NO BALANCE OF ITS OWN the two balances and the switch change — to the backup\'s; none is "kept"').toHaveText(/^✓Changes 3 settings to the backup’s$/);
    await expect(dialog.getByRole('listitem').filter({ hasText: 'deleted in your journal' }), 'NO BALANCE OF ITS OWN premise: the reading is deleted here').toHaveText(/^✓1 entry in the backup is deleted in your journal/);
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.getByTestId('restore-done'), 'NO BALANCE OF ITS OWN the last step').toContainText('1 deleted entry stayed deleted. 3 settings changed.');
    const state = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state;
      return [s.hasCbLoan, s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf, s.cbLoanBalance, s.cbLoanBalanceAsOf, s.cbLiquidationPrice, s.cbLiquidationPriceAsOf, (s.dayLog || []).some((e: { id: string }) => e.id === 'rs-read')]; });
    expect(state, 'NO BALANCE OF ITS OWN the loan is on with its balance; the reading stays deleted').toEqual([true, 6400, null, 300, null, 0, null, false]);
  });

  test('⭐ YOUR BALANCES, SAID — a backup that turns the Coinbase loan off says so before the tap; one that sets a balance says to check it, with no word of a sync on a device that has none; and the Undo names the balance the journal keeps (Batch 3)', async ({ page }) => {
    // Mutations: the preview silent on the loan → red; the sentence not shown, or promising a sync → red; the Undo putting Strike back, or silent on it → red
    // This device: $6,000 at Strike typed Dec 1, and a Coinbase loan. The backup: a reading of $6,400 at Strike, of Dec 15, and no Coinbase loan.
    const READ = { id: 'rs-read', date: '2026-12-15', ts: 1_797_300_000_000, kind: 'balanceReading', reading: { strikeBal: 6400, strikeLtv: 0.3 } };
    await page.addInitScript(seed({ planLoaded: true, journal: true, more: { hasCbLoan: true, cbLoanBalance: 300, cbLoanBalanceAsOf: '2026-12-01', advisorActualBlocBalance: 6000, advisorActualBlocBalanceAsOf: '2026-12-01' } }));
    await openBackupPage(page);
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    const file = backupFile({ hasCbLoan: false, advisorActualBlocBalance: 6400, advisorActualBlocBalanceAsOf: '2026-12-15' });
    const parsed = JSON.parse(file.buffer.toString());
    parsed.plan.records.dayLog.push(READ);
    await page.locator('input[type="file"]').setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(parsed)) });
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('The Coinbase loan will be switched off.', { exact: true }), 'YOUR BALANCES, SAID the loan, before the tap').toBeVisible();
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    const made = new Date(parsed.exportedAt), day = made.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(made.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
    await expect(page.getByTestId('restore-balances'), 'YOUR BALANCES, SAID and no sync promised').toHaveText(`Check your balances: this backup is from ${day}.`);
    const now = () => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('personal-bloc-store') || '{}').state;
      return [s.hasCbLoan, s.income, s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf, s.cbLoanBalance, s.cbLoanBalanceAsOf]; });
    expect(await now(), 'YOUR BALANCES, SAID the reading sets Strike; Coinbase\'s own stands').toEqual([false, 5000, 6400, '2026-12-15', 300, '2026-12-01']);

    await expect(page.getByTestId('restore-undo'), 'YOUR BALANCES, SAID what would go back: the income, the expenses, the loan').toContainText('Undo puts 3 settings back');
    await dialog.getByRole('button', { name: 'Undo settings change' }).click();
    await expect(page.getByTestId('restore-undone'), 'YOUR BALANCES, SAID the one left alone').toHaveText('3 settings put back. Your Strike balance stays: your journal sets it.');
    await expect(page.getByTestId('restore-balances'), 'YOUR BALANCES, SAID and the backup\'s are no longer there to check').toHaveCount(0);
    expect(await now(), 'YOUR BALANCES, SAID the reading is still in the journal').toEqual([true, 4000, 6400, '2026-12-15', 300, '2026-12-01']);
  });

  test('⭐ AN ERROR, SAID — a restore that stops on an error nothing foresaw says so in plain words, at the read and at the tap: never a "Checking…" or a "Restoring…" that does not end', async ({ page }) => {
    // The two last-resort catches of the screen (no unit test reaches a component's catch). The store is the page's own
    // module (the dev build serves it): the errors are made there, where a real one would come from.
    await page.addInitScript(seed({ planLoaded: true, journal: true }));
    await openBackupPage(page);
    const before = await saved(page);
    const dialog = page.getByRole('dialog');
    // At the read: the device's own journal is not what the rules expect (its notes are missing), so the plan can't be drawn up.
    await page.evaluate(async () => { const { useStore } = await import(/* @vite-ignore */ `${location.origin}/src/store/useStore.ts`); useStore.setState({ deletedDayEvents: null }); });
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    await page.locator('input[type="file"]').setInputFiles(backupFile());
    await expect(dialog, 'AN ERROR, SAID at the read').toContainText('This backup can’t be read. Nothing was changed.');
    await expect(dialog.getByRole('heading', { name: 'Checking backup…' }), 'AN ERROR, SAID no "Checking…" left').toHaveCount(0);
    // At the tap: the apply itself throws.
    await page.evaluate(async () => {
      const { useStore } = await import(/* @vite-ignore */ `${location.origin}/src/store/useStore.ts`);
      useStore.setState({ deletedDayEvents: {}, applyPlanBackup: () => { throw new Error('synthetic'); } });
    });
    await dialog.getByRole('button', { name: 'Try another file' }).click();
    await page.locator('input[type="file"]').setInputFiles(backupFile());
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(dialog, 'AN ERROR, SAID at the tap').toContainText('The restore stopped on an error. Nothing you logged was removed.');
    await expect(dialog.getByRole('heading', { name: 'Restoring…' }), 'AN ERROR, SAID no "Restoring…" left').toHaveCount(0);
    expect(await saved(page), 'AN ERROR, SAID nothing the device held changed').toMatchObject({ income: before.income, ids: before.ids });
  });

  test('NO PLAN YET — a device with no plan and no journal: the backup becomes its plan, with no counts and no Undo', async ({ page }) => {
    await page.addInitScript(seed({ planLoaded: false, journal: false }));
    await openBackupPage(page);
    await pickFile(page);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Nothing is logged on this device yet, so the backup becomes its plan — 2 entries.');
    await expect(dialog.getByRole('listitem')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.getByTestId('restore-done')).toContainText('The backup is now this device’s plan.');
    await expect(page.getByTestId('restore-undo')).toHaveCount(0);
    expect(await saved(page)).toEqual({ income: 5000, expenses: 2500, ids: ['rs-both', 'rs-lost'], undo: 0 });
  });
});

// On a computer the two layouts are two shells, and Settings is mounted in each: a restore that wrote the backup's layout
// swapped the shell under the Restore screen — it vanished mid-restore, with no last step and no Undo in sight (measured
// on the code before this piece's v1.1). A device in use keeps its own layout (restorePlan's R3).
test.describe('⭐ Restore on a computer — a backup made in the other layout', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test('⭐ THE SCREEN STAYS — the last step shows, with the Undo; this device keeps its layout; the layout is not counted', async ({ page }) => {
    await page.addInitScript(seed({ planLoaded: true, journal: true }));
    await page.goto('/');
    await page.getByLabel('Settings').first().click();
    await page.getByRole('button', { name: /Backup/ }).first().click();
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    await page.locator('input[type="file"]').setInputFiles(backupFile({ simpleMode: false, btcBuyingUnit: 'sats' }));
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('listitem').last(), 'THE SCREEN STAYS the two prefs are not counted').toHaveText(/Changes 2 settings to the backup’s/);
    expect(await savedLayout(page), 'THE SCREEN STAYS premise: this device is in the simple layout').toBe(true);
    await dialog.getByRole('button', { name: 'Restore this backup' }).click();
    await expect(page.getByTestId('restore-done'), 'THE SCREEN STAYS the last step').toContainText('1 entry brought back. 2 settings changed.');
    await expect(dialog.getByRole('button', { name: 'Undo settings change' }), 'THE SCREEN STAYS the Undo').toBeVisible();
    expect(await savedLayout(page), 'THE SCREEN STAYS this device\'s layout').toBe(true);
    expect(await saved(page)).toMatchObject({ income: 5000, ids: ['rs-both', 'rs-lost', 'rs-since'], undo: 2 });
  });
});

// The restore's dialog owns the screen: it is drawn on the page's body, not inside Settings. Inside, Settings' swipe-back
// layer framed it — at 320×568 the top of a long preview was cut off, and two swipes from the left edge closed the
// restore without a word, mid-way (Claude Code's run of v1.4, measured; a portal since v1.5).
test.describe('⭐ Restore on a small phone — the dialog is the screen\'s own', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('⭐ THE DIALOG HOLDS — the longest preview is whole at 320×568, and a swipe from the left edge neither moves nor closes it', async ({ page }) => {
    // A long preview: five lines — one with the switch, for the entry deleted here, and one for an entry deleted there — two warnings and the Undo's promise.
    const OTHER1 = { id: 'ox-1', date: '2026-06-10', ts: 1_781_000_000_000, kind: 'deposit', amount: 0.04, target: 'cold' };
    const OTHER2 = { id: 'ox-2', date: '2026-07-10', ts: 1_783_600_000_000, kind: 'deposit', amount: 0.05, target: 'cold' };
    await page.addInitScript(seed({ planLoaded: true, journal: true, deleted: { 'rs-lost': LOST.ts + 86_400_000, 'ox-1': OTHER1.ts + 86_400_000 }, more: { advisorStartDate: '2026-01-01' } }));
    await openBackupPage(page);
    await page.getByRole('button', { name: 'Restore from backup' }).click();
    const old = { format: 'personal-bloc-plan-backup', schemaVersion: 1, storeVersion: STORE_VERSION, exportedAt: new Date(Date.now() - 120 * 86_400_000).toISOString(),
      plan: { settings: { income: 5000, expenses: 2500, advisorStartDate: '2025-06-01' }, records: { monthlyLog: [], deletedMonths: {}, dayLog: [OTHER1, OTHER2], deletedDayEvents: { 'rs-since': SINCE.ts + 86_400_000 } } } };
    await page.locator('input[type="file"]').setInputFiles({ name: 'personal-bloc-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Restore this backup?' })).toBeVisible();
    await expect(dialog.getByText('Bring it back too'), 'THE DIALOG HOLDS premise: the long preview — the switch…').toBeVisible();
    await expect(dialog.getByRole('listitem'), '…five lines…').toHaveCount(5);
    await expect(dialog.locator('p').filter({ hasText: /start date will change|over 90 days old/ }), '…and two warnings').toHaveCount(2);

    const placed = await page.evaluate(() => {
      const modal = document.querySelector('[role="dialog"]')!;
      const overlay = modal.parentElement!;
      overlay.scrollTop = 0;
      const hit = document.elementFromPoint(4, window.innerHeight / 2);
      return { onBody: overlay.parentElement === document.body, top: Math.round(modal.getBoundingClientRect().top), edgeIsTheDialogs: !!hit && overlay.contains(hit) };
    });
    expect(placed.onBody, 'THE DIALOG HOLDS drawn on the body, outside Settings\' swipe layer').toBe(true);
    expect(placed.top, 'THE DIALOG HOLDS its top is on the screen (it was 22 px above it)').toBeGreaterThanOrEqual(0);
    expect(placed.edgeIsTheDialogs, 'THE DIALOG HOLDS a press on the left edge lands on the dialog, not on the swipe zone under it').toBe(true);

    // Two swipes from the left edge: inside Settings the first left the Backup page and the second left Settings — the dialog with it.
    const y = 568 / 2;
    for (let i = 0; i < 2; i++) { await mouseDragX(page, 8, y, 260); await page.waitForTimeout(500); }
    await expect(dialog.getByRole('heading', { name: 'Restore this backup?' }), 'THE DIALOG HOLDS still open after two edge swipes').toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Restore this backup' }), 'THE DIALOG HOLDS and still whole').toBeVisible();
    // …and Cancel still leaves by the way it came: the Backup page is under it, untouched.
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Restore from backup' }), 'THE DIALOG HOLDS the Backup page is where it was').toBeVisible();
  });
});

