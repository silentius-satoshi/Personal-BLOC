import { test, expect, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { getPublicKey } from 'nostr-tools';
import { STORE_VERSION } from './helpers';

// Batch 7a (BL105; spec `pbloc-spec-batch-7a-v1`, rules 4 and 7) — an entry reaches the other device, on the screens a person has: a window left in front
// whose line to the relays is cut, and a new phone whose line leaves a month out. One owner key, and three relay addresses served by this test's own process
// (no host is reached). The key is invented, made for this test and wrapped with a PIN as the app does; so are the entries.
const SK = new Uint8Array(32).fill(7), PK = getPublicKey(SK), PIN = '4321', SEC = 1000, MIN = 60 * SEC;
type Ev = { id: string; kind: number; pubkey: string; created_at: number; tags: string[][]; content: string };
type Filters = { kinds?: number[]; authors?: string[]; '#d'?: string[]; since?: number }[];
const dOf = (e: Ev) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '', pageOf = (month: string) => `personal-bloc:records:v2:${month}`;
const fits = (e: Ev, filters: Filters) => filters.some((f) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f['#d'] || f['#d'].includes(dOf(e))) && e.created_at >= (f.since ?? 0));
/** One relay, at three addresses: it keeps the newest event of each kind, and passes what it takes on to whoever is listening. */
class Relay {
  events = new Map<string, Ev>();
  listening: { who: string; ws: WebSocketRoute; id: unknown; filters: Filters; dead?: boolean }[] = [];
  cut: string | null = null;   // a page that doesn't come through: whoever asks for it is told the rest, and never that this is all
  serve(who: string) {
    return (ws: WebSocketRoute) => {
      ws.onClose(() => { this.listening = this.listening.filter((l) => l.ws !== ws); });
      ws.onMessage((raw) => {
        const [what, a, ...filters] = JSON.parse(String(raw)) as [string, unknown, ...Filters];
        if (what === 'EVENT') {
          const ev = a as Ev, had = this.events.get(dOf(ev)), news = !had || ev.created_at > had.created_at;
          if (news) this.events.set(dOf(ev), ev);
          ws.send(JSON.stringify(['OK', ev.id, true, '']));
          if (news) for (const l of this.listening) if (!l.dead && fits(ev, l.filters)) l.ws.send(JSON.stringify(['EVENT', l.id, ev]));
        } else if (what === 'CLOSE') this.listening = this.listening.filter((l) => l.ws !== ws || l.id !== a);
        else if (what === 'REQ') {
          if (filters.some((f) => f.since !== undefined)) this.listening.push({ who, ws, id: a, filters });
          for (const e of this.events.values()) if (dOf(e) !== this.cut && fits(e, filters)) ws.send(JSON.stringify(['EVENT', a, e]));
          if (!filters.some((f) => this.cut && f['#d']?.includes(this.cut))) ws.send(JSON.stringify(['EOSE', a]));
        }
      });
    };
  }
  lineOf(who: string) { return this.listening.filter((l) => l.who === who && !l.dead); }
}

const iso = (daysFromNow: number): string => { const d = new Date(); d.setDate(d.getDate() + daysFromNow); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** One of the owner's own devices, signed in, on the Journal or the Dashboard. Its clock can be moved on. */
async function device(browser: Browser, relay: Relay, who: 'mac' | 'phone', simpleView: 'daily' | 'dashboard'): Promise<Page> {
  const page = await (await browser.newContext({ serviceWorkers: 'block', ...(who === 'phone' ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } }) })).newPage();
  await page.clock.install();
  await page.routeWebSocket(/relay\.test/, relay.serve(who));
  await page.addInitScript(({ pk, version, state }) => {
    (window as unknown as Record<string, unknown>).__APP_BOOTED = true;
    for (const [k, v] of [['pubkey', pk], ['method', 'local'], ['auth', 'true']]) localStorage.setItem(`personal-bloc-nostr-${k}`, v);
    localStorage.setItem('personal-bloc-onboarded', '1');
    localStorage.setItem('personal-bloc-store', JSON.stringify({ version, state }));
  }, { pk: PK, version: STORE_VERSION, state: { onboardingComplete: true, simpleMode: true, simpleView, btcPriceMode: 'manual', btcPrice: 100000, planLoaded: true, monthBucketReconcileDone: true, advisorStartDate: iso(-80), nostrRelays: ['one', 'two', 'three'].map((n) => `wss://${n}.relay.test`) } });
  await page.goto('/');
  await expect(page.getByLabel('Settings').first()).toBeVisible({ timeout: 20_000 });
  await page.evaluate(async ({ sk, pin }) => {
    const [{ useStore }, { wrapSecretKey }, { restoreSigner }] = await Promise.all([import('/src/store/useStore.ts' as string), import('/src/lib/nostr/keyVault.ts' as string), import('/src/lib/nostr/session.ts' as string)]);
    const { ciphertext, meta } = await wrapSecretKey(new Uint8Array(sk), 'pin', pin);
    useStore.setState({ writerKeyWrapped: ciphertext, writerKeyWrapMeta: meta, isAuthenticated: true });
    if (!(await restoreSigner(null, pin))) throw new Error('no signer');
  }, { sk: [...SK], pin: PIN });
  return page;
}
const syncs = (page: Page) => page.evaluate(async () => { const { syncNow } = await import('/src/lib/nostr/syncNow.ts' as string); await syncNow(null); });
/** A draw logged on that device, as its sheet logs it; and sent. */
async function logs(page: Page, relay: Relay, id: string, date: string, amount: number, memo = ''): Promise<void> {
  await page.evaluate(async (e) => { const { useStore } = await import('/src/store/useStore.ts' as string); useStore.getState().addDayEvent({ ...e, ts: Date.now(), kind: 'draw' }); }, { id, date, amount, memo });
  await expect.poll(() => page.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); return useStore.getState().recordsDirty as boolean; }), `premise: ${id} is sent`).toBe(false);
  expect(relay.events.has(pageOf(date.slice(0, 7))), `premise: the relay has ${id}'s page`).toBe(true);
}
const row = (page: Page, dollars: string) => page.getByText(dollars, { exact: false }).first();

test.describe('Batch 7a — an entry reaches every device', () => {
  test('⭐ THE LINE COMES BACK — a window left in front on the Journal: its line is hung up on, then dies without a word; each time the next entry from the phone shows there, with nobody touching it', async ({ browser }) => {
    // Mutation: a line opened once and no more → red, both: the entry never shows until the window is touched
    test.setTimeout(120_000);
    const relay = new Relay(), mac = await device(browser, relay, 'mac', 'daily'), phone = await device(browser, relay, 'phone', 'daily');
    await syncs(mac); await syncs(phone); await expect.poll(() => relay.lineOf('mac').length, 'premise: the window listens').toBe(3);
    await logs(phone, relay, 'first', iso(0), 1100); await expect(row(mac, '$1,100'), 'premise: an entry comes by the line').toBeVisible({ timeout: 15_000 });

    for (const l of relay.lineOf('mac')) await l.ws.close();
    expect(relay.lineOf('mac').length, 'HUNG UP premise: nobody listens').toBe(0);
    await logs(phone, relay, 'second', iso(0), 1200); await mac.clock.runFor(10 * SEC);
    await expect(row(mac, '$1,200'), 'HUNG UP the entry shows').toBeVisible({ timeout: 15_000 });

    for (const l of relay.lineOf('mac')) l.dead = true;
    await logs(phone, relay, 'third', iso(0), 1300); await mac.clock.runFor(10 * SEC);
    await expect(row(mac, '$1,300'), 'DEAD WITHOUT A WORD premise: it has not heard').toHaveCount(0);
    await mac.clock.fastForward(5 * MIN);
    await expect(row(mac, '$1,300'), 'DEAD WITHOUT A WORD the entry shows').toBeVisible({ timeout: 15_000 });
  });

  test('⭐ A MONTH NOT IN IS SAID — a new phone, on a line that leaves one month out: one quiet line names it, on the Dashboard and in the Journal; the app asks again by itself, and once the month is in the line is gone', async ({ browser }) => {
    // Mutations: never said → red; left standing → red; not asked for again by itself → red, the last: the entry never comes
    test.setTimeout(120_000);
    const relay = new Relay(), mac = await device(browser, relay, 'mac', 'daily'), then = iso(-35), [y, m] = then.split('-').map(Number), long = 'a long note, made up. '.repeat(1000);   // (past what the one event of old, records:v1, can carry: there every month is still whole)
    await syncs(mac); for (const [id, date, amount] of [['old', iso(-70), 1100], ['cut', then, 1200], ['new', iso(0), 1300]] as const) await logs(mac, relay, id, date, amount, id === 'new' ? '' : long);
    relay.cut = pageOf(then.slice(0, 7));
    const phone = await device(browser, relay, 'phone', 'dashboard'), line = phone.getByRole('status').filter({ hasText: 'here yet' }), ids = () => phone.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); return (useStore.getState().dayLog as { id: string }[]).map((e) => e.id).sort(); });
    const synced = syncs(phone);
    await expect.poll(async () => { await phone.clock.runFor(2 * SEC); return line.count(); }, { message: 'NOT IN it is said', timeout: 40_000 }).toBe(1); await synced;
    await expect(line, 'NOT IN on the Dashboard').toHaveText(`${new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} isn't all here yet. Totals and balances may be off until it comes in.`);
    expect(await ids(), 'NOT IN premise: the others came in').toEqual(['new', 'old']);
    await phone.getByRole('button', { name: 'Journal', exact: true }).first().click();
    await expect(phone.getByLabel('Log an event'), 'NOT IN premise: on the Journal').toBeVisible(); await expect(line, 'NOT IN in the Journal').toBeVisible();
    relay.cut = null; await phone.clock.fastForward(2 * MIN);
    await expect(line, 'NOT IN gone once it is in').toHaveCount(0, { timeout: 15_000 });
    expect(await ids(), 'NOT IN all of it is here').toEqual(['cut', 'new', 'old']);
  });
});
