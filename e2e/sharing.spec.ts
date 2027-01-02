import { test, expect, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { finalizeEvent, getPublicKey, nip19, nip44 } from 'nostr-tools';
import { decrypt } from 'nostr-tools/nip49';
import { STORE_VERSION } from './helpers';

// Sharing (BL74, call 3; spec `pbloc-spec-sharing-v1`) — Settings › Sharing, end to end: one owner key, on one device or two,
// and one relay in this test's own process (no host is reached). A change reads the relay first, is made on the list as it is
// there, and goes out at once; where the relay can't be reached nothing is changed, and the page says so. The key is an
// invented one, made for this test and wrapped as the app does, with a PIN or with Face ID (the browser's own test authenticator,
// which knows the passkey's PRF); names are invented (the repo is public).
const SK = new Uint8Array(32).fill(7), PK = getPublicKey(SK), PIN = '4321';
const PLAN = 'personal-bloc:plan-events:v1', viewerTag = (key: string) => `personal-bloc:viewer:v2:${key}`;
type Ev = { id: string; kind: number; pubkey: string; created_at: number; tags: string[][]; content: string };
const dOf = (e: Ev) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '';

/** A relay that keeps the newest event of a kind. `reach.on` — is it in this device's reach? `reach.takes` — does it take what it is sent?
 *  `reach.answers` — does it answer what it is asked, or refuse the question (CLOSED), as a relay does that has had too many? `reach.hold` — what
 *  it holds of the plan it says only once this is over. */
type Reach = { on: boolean; takes?: boolean; answers?: boolean; hold?: Promise<void> | null; late?: number };   // (late: a refusal takes so many ms)
type Filters = Record<string, unknown>[];
const fits = (e: Ev, filters: Filters) => filters.some((f) => (!f.kinds || (f.kinds as number[]).includes(e.kind)) && (!f.authors || (f.authors as string[]).includes(e.pubkey)) && (!f['#d'] || (f['#d'] as string[]).includes(dOf(e))));
class Relay {
  events = new Map<string, Ev>();
  all: Ev[] = [];   // everything it took, in order
  held = 0;         // how many questions about the plan it has been made to wait with
  after: ((ev: Ev) => void) | null = null;   // what happens there right after it has taken something
  meets: ((ev: Ev) => void) | null = null;   // …or as something reaches it, taken or not
  live = false;     // does it bring what it takes to those who asked for it, as relays do? Off, a device hears at its own next sync
  mute = false;     // a line that listens hears nothing from it, not even what it holds as the line is opened; a question it answers as ever
  asked: { ws: WebSocketRoute; id: unknown; filters: Filters }[] = [];
  refused = 0;      // how often it refused to say what it holds of the plan
  lastAt = 0;       // when it last heard a word, or said one
  serve(reach: Reach) {
    return (ws: WebSocketRoute) => {
      if (!reach.on) { void ws.close(); return; }
      ws.onMessage((raw) => {
        const [what, a, ...filters] = JSON.parse(String(raw)) as [string, unknown, ...Filters]; this.lastAt = Date.now();
        if (!reach.on) return;
        if (what === 'EVENT') {
          this.meets?.(a as Ev); const ev = a as Ev, prev = this.events.get(dOf(ev));
          if (reach.takes === false) { setTimeout(() => ws.send(JSON.stringify(['OK', ev.id, false, 'blocked: full'])), reach.late ?? 0); return; }
          if (!prev || ev.created_at >= prev.created_at) this.events.set(dOf(ev), ev);
          this.all.push(ev); this.after?.(ev); ws.send(JSON.stringify(['OK', ev.id, true, '']));
          if (this.live) for (const q of this.asked) if (fits(ev, q.filters)) q.ws.send(JSON.stringify(['EVENT', q.id, ev]));
        } else if (what === 'CLOSE') this.asked = this.asked.filter((q) => q.ws !== ws || q.id !== a);
        else if (what === 'REQ' && reach.answers === false) {
          if (filters.some((f) => (f['#d'] as string[] | undefined)?.includes(PLAN) && !('since' in f))) this.refused++;
          ws.send(JSON.stringify(['CLOSED', a, 'rate-limited: slow down']));
        } else if (what === 'REQ') {
          if (this.live) this.asked.push({ ws, id: a, filters });
          const say = () => { for (const e of this.events.values()) if (fits(e, filters) && !(this.mute && filters.some((f) => 'since' in f))) ws.send(JSON.stringify(['EVENT', a, e])); ws.send(JSON.stringify(['EOSE', a])); this.lastAt = Date.now(); };
          if (reach.hold && filters.some((f) => (f['#d'] as string[] | undefined)?.includes(PLAN))) { this.held++; void reach.hold.then(say); } else say();
        }
      });
    };
  }
  /** What the owner's plan on the relay says the list is: the last one saved. */
  list(): { index: number; label: string; tier: string; pubkeyHex: string; keyVersion: number }[] { return this.said('viewers') as never; }
  /** The last value the plan on the relay has for a setting. */
  said(field: string): unknown { return this.saves(field).pop(); }
  /** …and each it was given that the plan still has, in order. */
  saves(field: string, plan = this.events.get(PLAN)!): unknown[] {
    const log = JSON.parse(nip44.decrypt(plan.content, nip44.getConversationKey(SK, PK))) as { events: { ts: number; field: string; value: unknown }[] };
    return log.events.filter((e) => e.field === field).sort((a, b) => a.ts - b.ts).map((e) => e.value);
  }
  /** What a viewer was sent, in order, from the `from`th event the relay took: tombstones, and copies of the plan. */
  to(key: string, from = 0): string[] {
    return this.all.slice(from).filter((e) => dOf(e) === viewerTag(key)).map((e) => ((JSON.parse(nip44.decrypt(e.content, nip44.getConversationKey(SK, key))) as { revoked?: boolean }).revoked ? 'tombstone' : 'plan'));
  }
  lastTo(key: string): string | undefined { return this.to(key).pop(); }
}

/** The owner's device, signed in with the invented key, on Settings › Sharing. Its key is behind a PIN, or behind Face ID. */
async function device(browser: Browser, relay: Relay, reach: Reach, lock: 'pin' | 'prf' = 'pin', clock = false): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })).newPage();
  if (lock === 'prf') {
    const cdp = await page.context().newCDPSession(page); await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true } });
  }
  if (clock) await page.clock.install();
  await page.routeWebSocket(/relay\.test/, relay.serve(reach));
  await page.addInitScript(({ pk, version }) => {
    (window as unknown as Record<string, unknown>).__APP_BOOTED = true;
    for (const [k, v] of [['pubkey', pk], ['method', 'local'], ['auth', 'true']]) localStorage.setItem(`personal-bloc-nostr-${k}`, v);
    localStorage.setItem('personal-bloc-onboarded', '1');
    localStorage.setItem('personal-bloc-store', JSON.stringify({ version, state: { onboardingComplete: true, simpleMode: true, simpleView: 'daily', nostrRelays: ['wss://relay.test'], planLoaded: true, monthBucketReconcileDone: true } }));
  }, { pk: PK, version: STORE_VERSION });
  await page.goto('/');
  await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(async ({ sk, pin, lock }) => {
    const [{ useStore }, { wrapSecretKey }, { restoreSigner }] = await Promise.all([import('/src/store/useStore.ts' as string), import('/src/lib/nostr/keyVault.ts' as string), import('/src/lib/nostr/session.ts' as string)]);
    const { ciphertext, meta } = await wrapSecretKey(new Uint8Array(sk), lock, pin);
    useStore.setState({ writerKeyWrapped: ciphertext, writerKeyWrapMeta: meta, isAuthenticated: true });
    if (!(await restoreSigner(null, pin))) throw new Error('no signer');
  }, { sk: [...SK], pin: PIN, lock });
  await page.getByLabel('Settings').first().click();
  await page.getByText('Sharing', { exact: true }).click();
  await expect(button(page, 'Add someone')).toBeVisible();
  return page;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const people = (page: Page) => page.getByRole('button', { name: /Sees (loan health|balances too)$/ });   // the list: a row each
const person = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}\\b`) });
const sees = (what: string) => new RegExp(`Sees ${what}$`);
const note = (page: Page) => page.getByTestId('sharing-note');
const token = (page: Page) => page.getByText(/ncryptsec1/);
const pin = (page: Page) => page.getByPlaceholder('PIN', { exact: true });
/** What a person's card holds: a tap opens it. */
async function open(page: Page, name: string) { if (await person(page, name).getAttribute('aria-expanded') !== 'true') await person(page, name).click(); }
async function flip(page: Page, name: string) { await open(page, name); await page.locator('label', { has: page.getByRole('checkbox') }).click(); }   // the switch's own input is hidden behind its track
async function remove(page: Page, name: string) { await open(page, name); await button(page, 'Remove').click(); await expect(button(page, 'Keep')).toBeVisible(); await button(page, 'Remove').click(); }
async function add(page: Page, name: string) { await button(page, 'Add someone').click(); await page.getByLabel('Name', { exact: true }).fill(name); await pin(page).fill(PIN); await button(page, 'Create token').click(); }
async function added(page: Page, name: string) { await add(page, name); await expect(token(page), `${name}'s token`).toBeVisible({ timeout: 20_000 }); await button(page, 'Done').click(); }
async function newToken(page: Page, name: string) { await open(page, name); await button(page, 'New token').click(); }
const keyOf = (page: Page, name: string) => page.evaluate(async (label) => {
  const { useStore } = await import('/src/store/useStore.ts' as string);
  return (useStore.getState().viewers as { label: string; pubkeyHex: string }[]).find((v) => v.label === label)!.pubkeyHex;
}, name);

/** The key a viewer's number gives, by the app's own derivation, from this test's invented owner key. */
const keyFrom = async (page: Page, index: number, version: number) => getPublicKey(new Uint8Array(await page.evaluate(async ({ sk, pk, index, version }) => {
  const { deriveViewerKeyFromNsec } = await import('/src/lib/nostr/viewerKey.ts' as string);
  return [...((await deriveViewerKeyFromNsec(new Uint8Array(sk), pk, version, index)) as Uint8Array)];
}, { sk: [...SK], pk: PK, index, version })));
/** The other device's plan, made on what the relay has: each person as `change` has them (`ts`: just now), and these keys ended. It comes to no one live. */
function otherDevice(relay: Relay, change: (v: ReturnType<Relay['list']>[number], ts: number) => object, ended: string[] = []) {
  const key = nip44.getConversationKey(SK, PK), was = relay.events.get(PLAN)!, { events } = JSON.parse(nip44.decrypt(was.content, key)) as { events: { ts: number }[] }, ts = Math.max(Date.now(), ...events.map((e) => e.ts)) + 1;
  const set = (field: string, value: unknown) => ({ id: `mac-${field}-${ts}`, ts, device: 'mac', kind: 'set', field, value }), content = JSON.stringify({ events: [...events, set('viewers', relay.list().map((v) => change(v, ts))), set('removedViewers', [...relay.saves('removedViewers').flat(), ...ended])] });
  relay.events.set(PLAN, finalizeEvent({ kind: was.kind, tags: was.tags, created_at: was.created_at + 1, content: nip44.encrypt(content, key) }, SK));
}
const NOT_SENT = 'Changed on this device, but not sent yet. It goes out with the next sync.';
const NOT_CHANGED = 'Your sharing list couldn’t be synced, so nothing was changed. Check your connection and try again.';
const syncs = (page: Page) => page.evaluate(async () => { const { syncNow } = await import('/src/lib/nostr/syncNow.ts' as string); await syncNow(null); });

test.describe('Settings › Sharing — a change reads the relays first', () => {
  test('⭐ ADD, NEW TOKEN, REMOVE — a viewer added is on the relay when their token shows, under a number of their own that gives their key; one given a new key, or removed, is told so at the old one; and gone from the list there', async ({ browser }) => {
    // Mutations: the number a count → red; the number kept not the one the key was made with → red; the new key at the old version → red
    const relay = new Relay(), page = await device(browser, relay, { on: true });
    await add(page, 'Ann');
    await expect(token(page), 'ADD the token').toBeVisible({ timeout: 20_000 });
    expect(relay.list().map((v) => v.label), 'ADD the relay has her already').toEqual(['Ann']);
    await button(page, 'Done').click();
    const ann = await keyOf(page, 'Ann'), [her] = relay.list();
    expect(her.index, 'ADD a number drawn for her, not the first of a count').toBeGreaterThan(1000);
    expect(await keyFrom(page, her.index, 1), 'ADD her number gives her key').toBe(ann);
    await expect.poll(() => relay.lastTo(ann), 'ADD her own copy').toBe('plan');
    // A new key for her: the old one ends.
    await newToken(page, 'Ann'); await pin(page).fill(PIN); await button(page, 'Create token').click();
    await expect(token(page), 'NEW TOKEN shown').toBeVisible({ timeout: 20_000 });
    const [row] = relay.list();
    expect([row.label, row.keyVersion, row.pubkeyHex === ann, row.index], 'NEW TOKEN the relay has her new key, under the same number').toEqual(['Ann', 2, false, her.index]);
    expect(await keyFrom(page, her.index, 2), 'NEW TOKEN which her number gives').toBe(row.pubkeyHex);
    await button(page, 'Done').click();
    await expect.poll(() => [relay.lastTo(ann), relay.lastTo(row.pubkeyHex)], 'NEW TOKEN the old key told so, the new one sent her copy').toEqual(['tombstone', 'plan']);
    await remove(page, 'Ann');
    await expect(people(page), 'REMOVE her row').toHaveCount(0);
    await expect.poll(() => [relay.list().length, relay.lastTo(row.pubkeyHex)], 'REMOVE on the relay').toEqual([0, 'tombstone']);
    await expect(note(page), 'REMOVE nothing to say').toHaveCount(0);
  });

  test('⭐ FACE ID — a new key for a viewer, unlocked with Face ID, takes the old one\'s place: no one is added, and the old key is sent nothing more', async ({ browser }) => {
    // Mutation: the button on a person's card opens the form for a new person → red (a second viewer; hers keeps its old key, and is fed)
    const relay = new Relay(), page = await device(browser, relay, { on: true }, 'prf');
    await button(page, 'Add someone').click(); await expect(pin(page), 'FACE ID premise: no PIN is asked for').toHaveCount(0);
    await page.getByLabel('Name', { exact: true }).fill('Ann'); await button(page, 'Create token').click();
    await expect(token(page), 'FACE ID premise: added').toBeVisible({ timeout: 20_000 });
    await button(page, 'Done').click();
    const ann = await keyOf(page, 'Ann'), [was] = relay.list();
    await newToken(page, 'Ann'); await expect(page.getByRole('textbox'), 'FACE ID nothing to fill in').toHaveCount(0);
    await button(page, 'Create token').click();
    await expect(token(page), 'FACE ID the new token').toBeVisible({ timeout: 20_000 });
    const [her, ...others] = relay.list();
    expect([others, her.label, her.keyVersion, her.index === was.index, her.pubkeyHex === ann], 'FACE ID one viewer, hers, with a new key').toEqual([[], 'Ann', 2, true, false]);
    expect(await keyFrom(page, was.index, 2), 'FACE ID which her number gives').toBe(her.pubkeyHex);
    await button(page, 'Done').click();
    await expect.poll(() => [relay.lastTo(ann), relay.lastTo(her.pubkeyHex)], 'FACE ID the old key told so, the new one sent her copy').toEqual(['tombstone', 'plan']);
    // Asked for, and thought better of: the next form is a new person's, and empty.
    await button(page, 'Add someone').click(); await page.getByLabel('Name', { exact: true }).fill('Ben'); await button(page, 'Cancel').click();
    await newToken(page, 'Ann'); await button(page, 'Cancel').click(); await button(page, 'Add someone').click();
    await expect(page.getByRole('heading', { name: 'Add someone' }), 'FACE ID a new person\'s form').toBeVisible();
    await expect(page.getByLabel('Name', { exact: true }), 'FACE ID an empty one').toHaveValue('');
  });

  test('⭐ TRY AGAIN — a new key that failed, a mistyped PIN and then no connection, is tried again as what it was: the form is still hers, and no one is added', async ({ browser }) => {
    // Mutations: the page forgets who it was for once a try has failed → red: "Add someone", and the old key goes on being sent the plan; what a tap opened, or came to, left out of view → red
    const relay = new Relay(), reach = { on: true }, page = await device(browser, relay, reach);
    await added(page, 'Ann');
    const ann = await keyOf(page, 'Ann'), hers = page.getByRole('heading', { name: 'New token for Ann' });
    await page.setViewportSize({ width: 320, height: 260 });   // a short screen, for a long list
    await newToken(page, 'Ann');
    await expect(hers, 'TRY AGAIN whose it is, brought into view').toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 320, height: 568 });
    await pin(page).fill('9999'); await button(page, 'Create token').click();
    await expect(page.getByText('That PIN didn’t work. Try again.'), 'TRY AGAIN a mistyped PIN').toBeInViewport({ ratio: 1, timeout: 20_000 });
    reach.on = false; await pin(page).fill(PIN); await button(page, 'Create token').click();
    await expect(page.getByText(NOT_CHANGED), 'TRY AGAIN no connection').toBeInViewport({ ratio: 1, timeout: 30_000 });
    await expect(hers, 'TRY AGAIN still hers').toHaveCount(1);
    expect(await keyOf(page, 'Ann'), 'TRY AGAIN nothing changed so far').toBe(ann);
    reach.on = true; await button(page, 'Create token').click();
    await expect(token(page), 'TRY AGAIN the new token').toBeVisible({ timeout: 30_000 });
    expect(relay.list().map((v) => [v.label, v.keyVersion, v.pubkeyHex === ann]), 'TRY AGAIN one viewer, hers, with a new key').toEqual([['Ann', 2, false]]);
    await button(page, 'Done').click();
    await expect.poll(() => relay.lastTo(ann), 'TRY AGAIN the old key told so').toBe('tombstone');
  });

  test('⭐ ONE THING AT A TIME — the people, the form, the token: each on its own; a new person is asked for by name alone, and sees no dollar amounts; the token copied whole, and opened by the words beside it; gone by itself after 10 minutes', async ({ browser }) => {
    // Mutations: the token never hidden → red; other words shown than it is locked with → red; the button waits for nothing → red; dollar amounts from the start → red
    const relay = new Relay(), page = await device(browser, relay, { on: true }, 'pin', true);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await expect(page.getByRole('textbox'), 'ONE THING the page asks for nothing by itself').toHaveCount(0);
    await button(page, 'Add someone').click();
    await expect(button(page, 'Add someone'), 'ONE THING the form alone').toHaveCount(0);
    for (const fill of [() => page.getByLabel('Name', { exact: true }).fill('Ann'), () => pin(page).fill(PIN)]) {
      await expect(button(page, 'Create token'), 'ONE THING the button waits for both').toBeDisabled(); await fill();
    }
    await button(page, 'Create token').click();
    await expect(page.getByRole('heading', { name: 'Ann’s token is ready' }), 'ONE THING the token alone').toBeInViewport({ ratio: 1, timeout: 20_000 });
    await expect(page.getByRole('textbox'), 'ONE THING no form beside it').toHaveCount(0);
    await button(page, 'Copy token').click(); await expect(button(page, 'Copied ✓'), 'ONE THING said').toBeVisible();
    const copy = await page.evaluate(() => navigator.clipboard.readText()), shown = await page.locator('dd').last().innerText();
    expect(copy, 'ONE THING the whole token copied').toBe(await token(page).textContent());
    expect(shown, 'ONE THING four plain words').toMatch(/^([a-z]+ ){3}[a-z]+$/);
    expect(getPublicKey(decrypt(copy.split(':')[0], shown)), 'ONE THING her key in it, under those words').toBe(relay.list()[0].pubkeyHex);
    expect(relay.list()[0].tier, 'ONE THING no dollar amounts').toBe('safe');
    await page.clock.fastForward(9 * 60_000);
    await expect(token(page), 'ONE THING still there after a call').toBeVisible();
    await page.clock.fastForward(2 * 60_000);
    await expect(token(page), 'ONE THING hidden by itself').toHaveCount(0);
    await expect(people(page), 'ONE THING and the people again').toHaveCount(1);
    await expect(person(page, 'Ann'), 'ONE THING what she sees').toHaveAccessibleName(sees('loan health'));
  });

  test('⭐ THE OTHER PHONE — it connects as the token\'s page says: the token pasted, the four words typed; its screen shows no amount of the owner\'s until balances are shown; removed, it holds nothing of the plan', async ({ browser }) => {
    // Mutations: dollar amounts from the start → red; other words shown than the token is locked with → red
    const relay = new Relay(); relay.live = true; const owner = await device(browser, relay, { on: true });
    await add(owner, 'Ann'); await expect(token(owner), 'THE OTHER PHONE premise: added').toBeVisible({ timeout: 20_000 });
    const sent = (await token(owner).textContent())!, said = await owner.locator('dd').last().innerText(); await button(owner, 'Done').click();
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })).newPage();
    await phone.routeWebSocket(/relay\.test/, relay.serve({ on: true }));
    // (Batch 1b, rule 9: a copy that shows balances carries no price, so the phone needs one of its own: here Coinbase's, from the start)
    await phone.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: '100000.00' } }) }));
    await phone.addInitScript((version) => localStorage.setItem('personal-bloc-store', JSON.stringify({ version, state: { onboardingComplete: false, nostrRelays: ['wss://relay.test'] } })), STORE_VERSION);
    await phone.goto('/app');
    await phone.getByText('Connect to a shared plan').click();
    await phone.getByPlaceholder(/^nsec1/).fill(sent); await phone.getByPlaceholder('Passphrase').fill(said);
    await pin(phone).fill(PIN, { timeout: 20_000 }); await phone.getByPlaceholder('Confirm PIN').fill(PIN);
    await phone.getByRole('button', { name: /^Start viewing/ }).click(); await button(phone, 'Skip').click();
    await expect(phone.getByText('Plenty of room left'), 'THE OTHER PHONE how safe the loan is').toBeVisible({ timeout: 20_000 });
    await expect(phone.getByText(/\$[\d,]+ available/), 'THE OTHER PHONE and no amount').toHaveCount(0);
    await flip(owner, 'Ann');
    await expect(phone.getByText(/\$[\d,]+ available/), 'THE OTHER PHONE balances shown').toBeVisible({ timeout: 20_000 });
    await remove(owner, 'Ann');
    await expect.poll(() => phone.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); return [useStore.getState().viewerMode, useStore.getState().viewerDataLoaded]; }),
      { message: 'THE OTHER PHONE removed: nothing of the plan left on it', timeout: 20_000 }).toEqual([true, false]);   // (the built app then says it waits for the owner; the dev server, which runs here, has no gates)
  });

  test('⭐ NO SIGNAL — the other phone\'s relay goes out of reach, and the app is put away and taken up: its copy is still on the screen, and Refresh says why nothing newer came. In reach again it asks by itself: the copy is still there, and Refresh has nothing to say. Removed while out of reach, it holds nothing of the plan once it hears', async ({ browser }) => {
    // Mutation: a relay that can't be reached taken for one that holds nothing → red: the copy is gone, with nothing wrong but the signal
    test.setTimeout(90_000);   // the app asks again by itself: 5, 10, 20 s apart
    const relay = new Relay(), reach: Reach = { on: true }, owner = await device(browser, relay, { on: true });
    await add(owner, 'Ann'); await expect(token(owner), 'NO SIGNAL premise: added').toBeVisible({ timeout: 20_000 });
    const sent = (await token(owner).textContent())!, said = await owner.locator('dd').last().innerText(); await button(owner, 'Done').click();
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' })).newPage();
    let asked = 0; await phone.routeWebSocket(/relay\.test/, (ws) => { asked++; relay.serve(reach)(ws); });
    await phone.addInitScript((version) => localStorage.setItem('personal-bloc-store', JSON.stringify({ version, state: { onboardingComplete: false, nostrRelays: ['wss://relay.test'] } })), STORE_VERSION);
    await phone.goto('/app'); await phone.getByText('Connect to a shared plan').click();
    await phone.getByPlaceholder(/^nsec1/).fill(sent); await phone.getByPlaceholder('Passphrase').fill(said);
    await pin(phone).fill(PIN, { timeout: 20_000 }); await phone.getByPlaceholder('Confirm PIN').fill(PIN);
    await phone.getByRole('button', { name: /^Start viewing/ }).click(); await button(phone, 'Skip').click();
    const loaded = () => phone.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); return useStore.getState().viewerDataLoaded as boolean; });
    const hers = async (when: string) => {   // her copy, without amounts: once it is gone the dev server, which has no gates, draws a new store's, with them
      expect(await loaded(), when).toBe(true); await expect(phone.getByText('Plenty of room left'), when).toBeVisible(); await expect(phone.getByText(/\$[\d,]+ available/), when).toHaveCount(0);
    };
    const put = (where: 'hidden' | 'visible') => phone.evaluate((is) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => is }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => is === 'hidden' });
      document.dispatchEvent(new Event('visibilitychange')); if (is === 'visible') window.dispatchEvent(new Event('focus'));
    }, where);
    const awayAndBack = async (meanwhile = async () => {}) => { await put('hidden'); await meanwhile(); const before = asked; await put('visible'); await expect.poll(() => asked, 'NO SIGNAL premise: taken up, it asked').toBeGreaterThan(before + 1); await phone.waitForTimeout(1000); };
    const error = phone.getByText('Couldn\'t reach the relays'), refresh = async () => { await phone.getByText('Refresh now').click(); await expect(phone.getByText('Refreshing…')).toHaveCount(0, { timeout: 20_000 }); };
    await expect(phone.getByText('Plenty of room left'), 'NO SIGNAL premise: her copy').toBeVisible({ timeout: 20_000 }); await hers('NO SIGNAL premise: her copy');
    reach.on = false; await awayAndBack(); await hers('NO SIGNAL her copy is still there');
    await phone.getByLabel('Settings').first().click(); await refresh(); await expect(error, 'NO SIGNAL Refresh says why').toBeVisible();
    reach.on = true; await expect(error, 'NO SIGNAL in reach again, it asks by itself').toHaveCount(0, { timeout: 40_000 });
    await refresh(); await expect(error, 'NO SIGNAL Refresh has nothing to say').toHaveCount(0);
    await phone.getByRole('button', { name: /Home$/ }).first().click(); await hers('NO SIGNAL and her copy is still there');
    reach.on = false; await awayAndBack(async () => { await remove(owner, 'Ann'); await expect(people(owner), 'NO SIGNAL premise: removed').toHaveCount(0, { timeout: 20_000 }); }); await hers('NO SIGNAL removed, and it can\'t have heard');
    reach.on = true; await expect.poll(loaded, { message: 'NO SIGNAL removed: nothing of the plan once it hears', timeout: 40_000 }).toBe(false);
  });

  test('⭐ BY ITSELF — a phone that has not heard of a removal, and whose relay is out of reach, then there and refusing the question: what is logged on it feeds no one, what is changed on it goes over nothing; once the relay answers the app sends each by itself, merged, and the one still in the list has his copy', async ({ browser }) => {
    // Mutations: the first pull is enough, whatever it read → red: Ann is sent the plan; a refusal taken for "I hold none" → red: the same; nothing left owed → red: Ben waits for the next change
    test.setTimeout(90_000);   // two rounds of the app asking again by itself
    const relay = new Relay(), reach: Reach = { on: true }, mac = await device(browser, relay, { on: true });
    for (const name of ['Ann', 'Ben']) await added(mac, name);
    const ann = await keyOf(mac, 'Ann'), ben = await keyOf(mac, 'Ben'), phone = await device(browser, relay, reach, 'pin', true);   // its clock can be moved on: the app's own tries are 5, 10, 20 s apart
    // (the clock is moved on only once what was under way is over, however busy the machine: a question that took ten of its seconds is no answer)
    const later = async (until: () => boolean) => { for (let i = 0; i < 20 && !until(); i++) { await phone.clock.fastForward(5_000); do await phone.waitForTimeout(400); while (Date.now() - relay.lastAt < 400); } };
    const refused = async () => { const n = relay.refused; await later(() => relay.refused >= n + 6); await phone.waitForTimeout(1000); return relay.refused - n; };   // the app tries again by itself, and is refused each time: three tries, each of them asks twice
    const names = () => relay.list().map((v) => v.label);
    await syncs(phone); await expect(people(phone), 'BY ITSELF premise: the phone holds both').toHaveCount(2);
    reach.on = false;
    await remove(mac, 'Ann');
    await expect.poll(() => relay.lastTo(ann), 'BY ITSELF premise: removed on the other device').toBe('tombstone');
    await syncs(phone); await expect(people(phone), 'BY ITSELF premise: it has not heard').toHaveCount(2);
    reach.on = true; reach.answers = false; const from = relay.all.length;
    await phone.evaluate(async () => {
      const { useStore } = await import('/src/store/useStore.ts' as string), s = useStore.getState(), now = new Date();
      s.addDayEvent({ id: 'e2e-entry', date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, ts: now.getTime(), kind: 'draw', amount: 100 });
    });
    const asked = await refused();
    expect([relay.to(ann, from), relay.to(ben, from)], 'BY ITSELF an entry, and no answer: no one is fed').toEqual([[], []]);
    expect(asked, 'BY ITSELF it goes on asking').toBeGreaterThanOrEqual(6);
    reach.answers = true;
    await later(() => relay.to(ben, from).includes('plan'));
    expect(relay.to(ben, from), 'BY ITSELF Ben has his copy, no one having tapped anything').toContain('plan');
    expect(relay.to(ann, from).filter((x) => x === 'plan'), 'BY ITSELF Ann is sent none').toEqual([]);
    await expect(people(phone), 'BY ITSELF her row is gone here too').toHaveCount(1);
    expect(names(), 'BY ITSELF the relay\'s list').toEqual(['Ben']);
    // …and a change to the plan, on a phone that has not heard of someone added
    await added(mac, 'Cy'); expect(names(), 'BY ITSELF premise: added on the other device').toEqual(['Ben', 'Cy']);
    reach.answers = false;
    await phone.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); useStore.getState().setIncome(5100); });
    await refused();
    expect([names(), relay.said('income')], 'BY ITSELF a change, and no answer: nothing goes over the plan there').toEqual([['Ben', 'Cy'], undefined]);
    reach.answers = true;
    await later(() => relay.said('income') === 5100);
    expect([names(), relay.said('income')], 'BY ITSELF then it goes, merged').toEqual([['Ben', 'Cy'], 5100]);
  });

  test('⭐ GONE MEANWHILE — someone removed on the other device while the phone is making them a new token: no token is shown, and it says so', async ({ browser }) => {
    // Mutation: the list not looked at again → red: a token that opens nothing
    const relay = new Relay(); relay.live = true; const mac = await device(browser, relay, { on: true });
    for (const name of ['Ann', 'Ben']) await added(mac, name);
    const phone = await device(browser, relay, { on: true }); await syncs(phone);
    await expect(people(phone), 'GONE MEANWHILE premise: the phone holds both').toHaveCount(2);
    await phone.evaluate(async () => {   // hold the phone at the lock of the token: the half second it takes, made longer
      const { cryptoClient } = await import('/src/lib/crypto/cryptoClient.ts' as string), lock = cryptoClient.nip49Encrypt, w = window as unknown as { held?: boolean; go?: () => void };
      cryptoClient.nip49Encrypt = async (...a: unknown[]) => { w.held = true; await new Promise<void>((go) => { w.go = go; }); return lock(...a); };
    });
    await newToken(phone, 'Ann'); await pin(phone).fill(PIN); await button(phone, 'Create token').click();
    await phone.waitForFunction(() => (window as unknown as { held?: boolean }).held);
    await remove(mac, 'Ann');
    await expect.poll(() => phone.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); return (useStore.getState().viewers as { label: string }[]).map((v) => v.label); }),
      { message: 'GONE MEANWHILE premise: the phone has heard of it, live', timeout: 20_000 }).toEqual(['Ben']);
    await phone.evaluate(() => (window as unknown as { go: () => void }).go());
    await expect(note(phone), 'GONE MEANWHILE said').toHaveText('They were removed on another device.', { timeout: 20_000 });
    await expect(token(phone), 'GONE MEANWHILE no token').toHaveCount(0);
    await expect(people(phone), 'GONE MEANWHILE the list').toHaveCount(1);
    expect(relay.list().map((v) => v.label), 'GONE MEANWHILE the relay\'s list').toEqual(['Ben']);
  });

  test('⭐ GONE IN THAT MOMENT — the other device\'s removal lands just as the new token goes out: the phone reads its change back, shows no token, and says so', async ({ browser }) => {
    // Mutation: who is still on the list not looked at once the change has gone out → red: a token that opens nothing
    const relay = new Relay(), mac = await device(browser, relay, { on: true });
    for (const name of ['Ann', 'Ben']) await added(mac, name);
    const phone = await device(browser, relay, { on: true }); await syncs(phone);
    await expect(people(phone), 'GONE IN THAT MOMENT premise: the phone holds both').toHaveCount(2);
    const before = relay.events.get(PLAN)!; await remove(mac, 'Ann'); await expect(people(mac), 'GONE IN THAT MOMENT premise: removed on the other').toHaveCount(1, { timeout: 20_000 });
    const { kind, tags, content } = relay.events.get(PLAN)!; relay.events.set(PLAN, before);   // …which the relay has only once the phone's change is there
    relay.after = (ev) => { if (dOf(ev) === PLAN) { relay.after = null; relay.events.set(PLAN, finalizeEvent({ kind, tags, content, created_at: ev.created_at + 1 }, SK)); } };
    await newToken(phone, 'Ann'); await pin(phone).fill(PIN); await button(phone, 'Create token').click();
    await expect(note(phone), 'GONE IN THAT MOMENT said').toHaveText('They were removed on another device.', { timeout: 20_000 });
    await expect(token(phone), 'GONE IN THAT MOMENT no token').toHaveCount(0); await expect(people(phone), 'GONE IN THAT MOMENT the list').toHaveCount(1);
    // (The phone's own save, the later one, has her still, and may be there by now with the rest. She is out all the same: the app joins every save of the removed, and her number is in one.)
    const out = relay.saves('removedViewers').flat(); expect(relay.list().filter((v) => !out.includes(`${v.index}`)).map((v) => v.label), 'GONE IN THAT MOMENT the relay\'s list').toEqual(['Ben']);
  });

  test('⭐ ANOTHER TOKEN MEANWHILE — the other device has read the new key, and gives her a newer one before the phone has shown its token: the phone shows none, for it opens nothing any more, and says why; she stays on the list', async ({ browser }) => {
    // Mutation: one word for both → red: "They were removed", of someone who is there
    const relay = new Relay(), phone = await device(browser, relay, { on: true }); await added(phone, 'Ann');
    const { index } = relay.list()[0], [second, third] = [await keyFrom(phone, index, 2), await keyFrom(phone, index, 3)], key = nip44.getConversationKey(SK, PK);
    relay.after = (ev) => {   // the other device's plan, made on the phone's
      if (dOf(ev) !== PLAN) return; relay.after = null; const { events } = JSON.parse(nip44.decrypt(ev.content, key)) as { events: { ts: number }[] }, set = (field: string, value: unknown) => ({ id: `mac-${field}`, ts: Math.max(...events.map((e) => e.ts)) + 1, device: 'mac', kind: 'set', field, value });
      const content = nip44.encrypt(JSON.stringify({ events: [...events, set('viewers', relay.list().map((v) => ({ ...v, pubkeyHex: third, npub: nip19.npubEncode(third), keyVersion: 3 }))), set('removedViewers', [...relay.saves('removedViewers').flat(), second])] }), key);
      relay.events.set(PLAN, finalizeEvent({ kind: ev.kind, tags: ev.tags, content, created_at: ev.created_at + 1 }, SK));
    };
    await newToken(phone, 'Ann'); await pin(phone).fill(PIN); await button(phone, 'Create token').click();
    await expect(note(phone), 'ANOTHER TOKEN MEANWHILE said').toHaveText('They got a new token on another device.', { timeout: 20_000 });
    await expect(token(phone), 'ANOTHER TOKEN MEANWHILE no token').toHaveCount(0); await expect(people(phone), 'ANOTHER TOKEN MEANWHILE the list').toHaveCount(1);
    expect(await keyOf(phone, 'Ann'), 'ANOTHER TOKEN MEANWHILE her key').toBe(third);
  });

  test('⭐ TAKEN UP LATER — a phone that has not heard of two new tokens gives the one after them; and one put away while it makes a token, as the other device gives two more: the newer one stands, no token is shown, and it says so', async ({ browser }) => {
    // Mutations: the key made from the list as the page shows it, not as the relay has it → red, the first: an old key, and no token; an older key put over a newer one → red, the second: "They were removed on another device."
    const relay = new Relay(), phone = await device(browser, relay, { on: true }); await added(phone, 'Ann'); const { index } = relay.list()[0];
    const theirs = async (version: number) => { const [next, last] = [await keyFrom(phone, index, version), await keyFrom(phone, index, version - 1)]; otherDevice(relay, (v) => ({ ...v, pubkeyHex: next, npub: nip19.npubEncode(next), keyVersion: version }), [last]); };
    const anew = async () => { await newToken(phone, 'Ann'); await pin(phone).fill(PIN); await button(phone, 'Create token').click(); };
    await theirs(3); await anew(); await expect(token(phone), 'TAKEN UP LATER the one after them').toBeVisible({ timeout: 20_000 }); expect(relay.list()[0].keyVersion, 'TAKEN UP LATER the one after them').toBe(4); await button(phone, 'Done').click();
    await phone.evaluate(async () => {   // put away while the token is locked: the half second it takes, made longer
      const { cryptoClient } = await import('/src/lib/crypto/cryptoClient.ts' as string), lock = cryptoClient.nip49Encrypt, w = window as unknown as { held?: boolean; go?: () => void };
      cryptoClient.nip49Encrypt = async (...a: unknown[]) => { w.held = true; await new Promise<void>((go) => { w.go = go; }); return lock(...a); };
    });
    await anew(); await phone.waitForFunction(() => (window as unknown as { held?: boolean }).held); await theirs(6); await phone.evaluate(() => (window as unknown as { go: () => void }).go());
    await expect(note(phone), 'TAKEN UP LATER said').toHaveText('They got a new token on another device.', { timeout: 20_000 }); await expect(token(phone), 'TAKEN UP LATER no token').toHaveCount(0);
    expect([relay.list()[0].keyVersion, await keyOf(phone, 'Ann') === await keyFrom(phone, index, 6)], 'TAKEN UP LATER the newer one stands').toEqual([6, true]);
  });

  test('⭐ SET SINCE — a phone put away right after his balances are switched on, and they are switched off on the other device meanwhile: they stay off, and it says so. Tapped after that, the phone\'s stands, though the other\'s clock is an hour fast', async ({ browser }) => {
    // Mutations: the time the switch is made taken for the time it was tapped → red: he is shown the balances again; no word of it → red: the tap did nothing, and nobody says why; by the phone's clock alone → red, the last: nothing it taps for an hour is made
    const relay = new Relay(), reach: Reach = { on: true }, phone = await device(browser, relay, reach); await added(phone, 'Ben');
    let go = () => {}; reach.hold = new Promise((r) => { go = r; }); relay.held = 0; await flip(phone, 'Ben'); await expect.poll(() => relay.held, 'SET SINCE premise: tapped, and the list still being read').toBeGreaterThan(0);
    otherDevice(relay, (v, ts) => ({ ...v, tier: 'safe', tierAt: ts + 3600_000 })); reach.hold = null; go();
    await expect(note(phone), 'SET SINCE said').toHaveText('What they see was changed on another device.', { timeout: 20_000 }); await expect(person(phone, 'Ben'), 'SET SINCE they stay off').toHaveAccessibleName(sees('loan health')); expect(relay.list()[0].tier, 'SET SINCE …there too').toBe('safe');
    await flip(phone, 'Ben'); await expect(person(phone, 'Ben'), 'SET SINCE tapped after that').toHaveAccessibleName(sees('balances too'), { timeout: 20_000 });
    await expect(button(phone, 'Add someone')).toBeEnabled({ timeout: 20_000 }); await expect(note(phone), 'SET SINCE …nothing to say').toHaveCount(0); expect(relay.list()[0].tier, 'SET SINCE …there too').toBe('trusted');
  });

  test('⭐ TAKEN BACK ALL THE SAME — the relay turns a new person\'s list down just as the other device\'s, which has not heard of him, comes in live, so that he is not in the list as the page hears of it: it says that nothing was changed, shows no token, and his number is never used', async ({ browser }) => {
    // Mutation: taken back only where he is in the list just then, as it was → red: "They were removed on another device."
    const relay = new Relay(), reach: Reach = { on: true }; relay.live = true; const phone = await device(browser, relay, reach); await added(phone, 'Ann'); const ann = relay.list(), key = nip44.getConversationKey(SK, PK);
    let his = -1; relay.meets = (ev) => {
      if (dOf(ev) !== PLAN) return; relay.meets = null; his = (relay.saves('viewers', ev).pop() as { index: number }[])[1].index; Object.assign(reach, { takes: false, late: 1000 });
      const { events } = JSON.parse(nip44.decrypt(relay.events.get(PLAN)!.content, key)) as { events: unknown[] }, value = ann.map((v) => ({ ...v, tier: 'trusted', tierAt: Date.now() }));
      const theirs = finalizeEvent({ kind: ev.kind, tags: ev.tags, created_at: ev.created_at + 1, content: nip44.encrypt(JSON.stringify({ events: [...events, { id: 'mac-1', ts: Date.now() + 1, device: 'mac', kind: 'set', field: 'viewers', value }] }), key) }, SK) as Ev;
      relay.events.set(PLAN, theirs); for (const q of relay.asked) if (fits(theirs, q.filters)) q.ws.send(JSON.stringify(['EVENT', q.id, theirs]));
    };
    await add(phone, 'Ben'); await expect(phone.getByText(NOT_CHANGED), 'TAKEN BACK ALL THE SAME said').toBeVisible({ timeout: 30_000 }); await expect(token(phone), 'TAKEN BACK ALL THE SAME no token').toHaveCount(0);
    await button(phone, 'Cancel').click(); await expect(people(phone), 'TAKEN BACK ALL THE SAME the list is the other device\'s').toHaveCount(1); await expect(person(phone, 'Ann'), 'TAKEN BACK ALL THE SAME premise: it had come').toHaveAccessibleName(sees('balances too'));
    Object.assign(reach, { takes: true, late: 0 }); await syncs(phone); expect(his, 'TAKEN BACK ALL THE SAME premise: he was in what was turned down').toBeGreaterThan(0); expect(relay.saves('removedViewers').flat(), 'TAKEN BACK ALL THE SAME …for good').toContain(`${his}`);
  });

  test('⭐ LEFT IN THE MIDDLE — the page left while the list is being read, or while the new person\'s key is made: no one is added whose token could not be shown', async ({ browser }) => {
    // Mutation: the look at whether the page is still there out → red: someone is on the list, and nobody has their token
    const relay = new Relay(), reach: Reach = { on: true }, page = await device(browser, relay, reach); await added(page, 'Ann');
    const names = () => page.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); return (useStore.getState().viewers as { label: string }[]).map((v) => v.label); });
    const leave = async () => { await button(page, '← Settings').click(); await expect(people(page), 'LEFT IN THE MIDDLE premise: left').toHaveCount(0); };
    let go = () => {}; reach.hold = new Promise((r) => { go = r; }); await add(page, 'Ben');
    await expect.poll(() => relay.held, 'LEFT IN THE MIDDLE premise: it is being read').toBeGreaterThan(0);
    await leave(); reach.hold = null; go(); await page.waitForTimeout(2500);
    expect([await names(), relay.list().map((v) => v.label)], 'LEFT IN THE MIDDLE while the list is read').toEqual([['Ann'], ['Ann']]);
    await page.getByText('Sharing', { exact: true }).click(); await page.evaluate(async () => {
      const { cryptoClient } = await import('/src/lib/crypto/cryptoClient.ts' as string), lock = cryptoClient.nip49Encrypt, w = window as unknown as { held?: boolean; go?: () => void };
      cryptoClient.nip49Encrypt = async (...a: unknown[]) => { w.held = true; await new Promise<void>((done) => { w.go = done; }); return lock(...a); };
    });
    await add(page, 'Cy'); await page.waitForFunction(() => (window as unknown as { held?: boolean }).held);
    await leave(); await page.evaluate(() => (window as unknown as { go: () => void }).go()); await page.waitForTimeout(2500);
    expect([await names(), relay.list().map((v) => v.label)], 'LEFT IN THE MIDDLE while the key is made').toEqual([['Ann'], ['Ann']]);
  });

  test('⭐ ONE CHANGE AT A TIME — while one is under way no other can be tapped; "Remove …?" asked of one person is not asked of the next one opened; and a PIN typed is gone with its form, cancelled or done', async ({ browser }) => {
    // Mutations: the switch, or Remove, open while a change is under way → red; the question carried from one card to the next → red: one tap removes the wrong person; the PIN left in the form → red: whoever opens it next needs none
    const relay = new Relay(), reach: Reach = { on: true }, page = await device(browser, relay, reach); for (const name of ['Ann', 'Ben']) await added(page, name);
    await open(page, 'Ann'); await button(page, 'Remove').click(); await expect(page.getByText('Remove Ann?'), 'ONE CHANGE premise: asked').toBeVisible();
    await open(page, 'Ben'); await expect(button(page, 'New token'), 'ONE CHANGE Ben\'s card, as it opens').toBeVisible(); await expect(button(page, 'Keep'), 'ONE CHANGE not asked of Ben').toHaveCount(0);
    let go = () => {}; reach.hold = new Promise((r) => { go = r; }); await flip(page, 'Ben');
    await expect(note(page), 'ONE CHANGE premise: under way').toHaveText('Syncing your sharing list…');
    await expect(page.getByRole('checkbox'), 'ONE CHANGE the switch').toBeDisabled();
    for (const name of ['New token', 'Remove', 'Add someone']) await expect(button(page, name), `ONE CHANGE ${name}`).toBeDisabled();
    reach.hold = null; go(); await expect(person(page, 'Ben'), 'ONE CHANGE then it is made').toHaveAccessibleName(sees('balances too'), { timeout: 20_000 });
    await expect(button(page, 'Add someone'), 'ONE CHANGE and the next can be').toBeEnabled({ timeout: 20_000 });
    await button(page, 'Add someone').click(); await pin(page).fill(PIN); await button(page, 'Cancel').click();
    await button(page, 'Add someone').click(); await expect(pin(page), 'ONE CHANGE the PIN gone with the form').toHaveValue(''); await button(page, 'Cancel').click();
    await added(page, 'Cy'); await button(page, 'Add someone').click(); await expect(pin(page), 'ONE CHANGE and once a token is made').toHaveValue('');
  });

  test('⭐ A LONG NAME — on the smallest phone a name of 43 letters stays inside the page, asked about or not; and the form for a new token keeps its person\'s name, though they are removed on the other device meanwhile', async ({ browser }) => {
    // Mutations: the question\'s line not broken → red: it runs out of the page; the name looked up as the page is drawn → red: "New token for Viewer"
    const relay = new Relay(), LONG = 'A'.repeat(43); relay.live = true; const page = await device(browser, relay, { on: true }), mac = await device(browser, relay, { on: true });
    await page.setViewportSize({ width: 320, height: 640 }); await added(page, LONG); await open(page, LONG); await button(page, 'Remove').click();
    await expect(page.getByText(`Remove ${LONG}?`), 'A LONG NAME asked').toBeVisible();
    expect(await page.getByText(`Remove ${LONG}?`).evaluate((e) => [e.scrollWidth <= e.clientWidth + 1, e.getBoundingClientRect().right <= window.innerWidth, document.documentElement.scrollWidth <= window.innerWidth]), 'A LONG NAME inside the page').toEqual([true, true, true]);
    await button(page, 'Keep').click(); await button(page, 'New token').click(); await expect(page.getByRole('heading', { name: `New token for ${LONG}` }), 'A LONG NAME the form').toBeVisible();
    await syncs(mac); await remove(mac, LONG); await expect.poll(() => page.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); return useStore.getState().viewers.length; }), 'A LONG NAME premise: heard of here').toBe(0);
    await expect(page.getByRole('heading', { name: `New token for ${LONG}` }), 'A LONG NAME still theirs').toBeVisible();
  });

  test('⭐ PUT DOWN — a phone put down while it makes a new person\'s token, and taken up an hour later: whoever the other device has added since stays in the list', async ({ browser }) => {
    // Mutations (both, for either holds it alone; each is planted in the unit tests): the list saved as it was when the phone was put down, and not put together with the other device's before it goes → red: a list without Cy goes out
    const relay = new Relay(), mac = await device(browser, relay, { on: true }), names = () => relay.list().map((v) => v.label);   // it brings no one anything live
    await added(mac, 'Ann');
    const phone = await device(browser, relay, { on: true }, 'pin', true); await syncs(phone); await expect(people(phone), 'PUT DOWN premise').toHaveCount(1);
    await phone.evaluate(async () => {   // the token's lock takes half a second; here, until it is let go
      const { cryptoClient } = await import('/src/lib/crypto/cryptoClient.ts' as string), lock = cryptoClient.nip49Encrypt, w = window as unknown as { held?: boolean; go?: () => void };
      cryptoClient.nip49Encrypt = async (...a: unknown[]) => { w.held = true; await new Promise<void>((go) => { w.go = go; }); return lock(...a); };
    });
    await add(phone, 'Ben'); await phone.waitForFunction(() => (window as unknown as { held?: boolean }).held);
    await added(mac, 'Cy'); expect(names(), 'PUT DOWN premise: added on the other device').toEqual(['Ann', 'Cy']);
    const from = relay.all.length; await phone.clock.fastForward(3600_000); await phone.evaluate(() => (window as unknown as { go: () => void }).go());
    await expect(token(phone), 'PUT DOWN the token').toBeVisible({ timeout: 20_000 });
    expect(names(), 'PUT DOWN the list').toEqual(['Ann', 'Cy', 'Ben']);
    const sent = relay.all.slice(from).filter((e) => dOf(e) === PLAN).map((e) => (relay.saves('viewers', e).pop() as { label: string }[]).map((v) => v.label));
    expect(sent.length, 'PUT DOWN premise: sent').toBeGreaterThan(0); expect(sent.filter((list) => !list.includes('Cy')), 'PUT DOWN no list without them was ever sent').toEqual([]);
  });

  test('⭐ BEHIND — a phone that has not heard of a removal changes the list as the relay has it: the one removed on the other device stays out', async ({ browser }) => {
    // Mutation: the page's changes straight on the store → red (Ann is back on the relay)
    const relay = new Relay(), reach = { on: true }, mac = await device(browser, relay, { on: true });
    for (const name of ['Ann', 'Ben']) await added(mac, name);
    const phone = await device(browser, relay, reach);
    await syncs(phone);
    await expect(people(phone), 'BEHIND premise: the phone holds both').toHaveCount(2);
    reach.on = false;
    await remove(mac, 'Ann');
    await expect.poll(() => relay.list().map((v) => v.label), 'BEHIND premise: removed on the other device').toEqual(['Ben']);
    await expect(people(phone), 'BEHIND premise: the phone has not heard').toHaveCount(2);
    reach.on = true;
    await flip(phone, 'Ben');
    await expect(people(phone), 'BEHIND one row').toHaveCount(1, { timeout: 20_000 });
    await expect(person(phone, 'Ben'), 'BEHIND his change is made').toHaveAccessibleName(sees('balances too'));
    await expect.poll(() => relay.list().map((v) => [v.label, v.tier]), 'BEHIND the relay').toEqual([['Ben', 'trusted']]);
  });

  test('⭐ LEFT OPEN — a phone in front, its live connection gone, while people are removed on the other device: a setting changed on it goes out on top of that, and an entry feeds only who is left', async ({ browser }) => {
    // Mutations: the plan sent without a look first → red: the removal is undone on the relay, and Ann is sent the plan again; the copies without one → red, the entry: Ben is
    const relay = new Relay(); relay.mute = true; const mac = await device(browser, relay, { on: true });   // it brings no one anything live, a line opened afresh included: a phone in front hears nothing until it asks
    for (const name of ['Ann', 'Ben', 'Cy']) await added(mac, name);
    const [ann, ben, cy] = [await keyOf(mac, 'Ann'), await keyOf(mac, 'Ben'), await keyOf(mac, 'Cy')], names = () => relay.list().map((v) => v.label);
    const phone = await device(browser, relay, { on: true }, 'pin', true), an_hour = () => phone.clock.fastForward(3600_000);
    await syncs(phone); await expect(people(phone), 'LEFT OPEN premise: the phone holds all three').toHaveCount(3);
    await remove(mac, 'Ann'); await expect.poll(names, 'LEFT OPEN premise: removed on the other device').toEqual(['Ben', 'Cy']);
    await an_hour(); await expect(people(phone), 'LEFT OPEN premise: the phone has not heard').toHaveCount(3); let from = relay.all.length;
    await phone.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); useStore.getState().setIncome(5100); });
    await expect.poll(() => [relay.said('income'), names()], { message: 'LEFT OPEN a setting: it is there, and Ann is out', timeout: 20_000 }).toEqual([5100, ['Ben', 'Cy']]);
    await expect.poll(() => relay.to(cy, from), 'LEFT OPEN a setting: the others have their copies').toContain('plan');
    expect(relay.to(ann, from).filter((x) => x === 'plan'), 'LEFT OPEN a setting: Ann has none').toEqual([]);
    await expect(people(phone), 'LEFT OPEN her row is gone here too').toHaveCount(2);
    await remove(mac, 'Ben'); await expect.poll(names, 'LEFT OPEN premise: and another').toEqual(['Cy']);
    await an_hour(); from = relay.all.length;
    await phone.evaluate(async () => {
      const { useStore } = await import('/src/store/useStore.ts' as string), now = new Date();
      useStore.getState().addDayEvent({ id: 'e2e-entry', date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`, ts: now.getTime(), kind: 'draw', amount: 100 });
    });
    await expect.poll(() => relay.to(cy, from), { message: 'LEFT OPEN an entry: Cy has his copy', timeout: 20_000 }).toContain('plan');
    expect(relay.to(ben, from).filter((x) => x === 'plan'), 'LEFT OPEN an entry: Ben has none').toEqual([]);
    await expect(people(phone), 'LEFT OPEN and his row is gone').toHaveCount(1);
  });

  test('⭐ NOT CHANGED — with no connection the page says so, and the list stays as it was: a tier, a removal, a new viewer', async ({ browser }) => {
    const relay = new Relay(), reach = { on: true }, page = await device(browser, relay, reach);
    await added(page, 'Ann');
    reach.on = false; await page.setViewportSize({ width: 390, height: 260 });   // a short screen, for a long list: what it says is brought into view
    await flip(page, 'Ann');
    await expect(note(page), 'NOT CHANGED a tier').toHaveText(NOT_CHANGED, { timeout: 30_000 });
    await expect(note(page), 'NOT CHANGED said where it can be seen').toBeInViewport({ ratio: 1 }); await page.setViewportSize({ width: 390, height: 844 });
    await expect(person(page, 'Ann'), 'NOT CHANGED what she sees, as it was').toHaveAccessibleName(sees('loan health'));
    await expect(page.getByRole('checkbox'), 'NOT CHANGED and the switch').not.toBeChecked();
    await remove(page, 'Ann');
    await expect(note(page), 'NOT CHANGED a removal').toHaveText(NOT_CHANGED, { timeout: 30_000 });
    await add(page, 'Ben');
    await expect(page.getByText(NOT_CHANGED), 'NOT CHANGED a new viewer').toBeVisible({ timeout: 30_000 });
    await expect(token(page), 'NOT CHANGED no token').toHaveCount(0);
    await button(page, 'Cancel').click();
    await expect(people(page), 'NOT CHANGED the list').toHaveCount(1);
  });

  test('⭐ NOT TAKEN — a relay that answers and takes nothing: a new viewer is taken back, no token shown; a new key, or a removal, is kept, and said to be on its way', async ({ browser }) => {
    // Mutations: the token shown all the same → red; the new key or the removal said as done, or as not changed → red; the list saved again for the one taken back → red
    const relay = new Relay(), reach: Reach = { on: true }, page = await device(browser, relay, reach);
    await added(page, 'Ann');
    reach.takes = false;
    await add(page, 'Ben');
    await expect(page.getByText(NOT_CHANGED), 'NOT TAKEN a new viewer').toBeVisible({ timeout: 30_000 });
    await expect(token(page), 'NOT TAKEN no token').toHaveCount(0);
    await button(page, 'Cancel').click();
    await expect(people(page), 'NOT TAKEN the list as it was').toHaveCount(1);
    const saved = await page.evaluate(async () => { const { useStore } = await import('/src/store/useStore.ts' as string); return (useStore.getState().planEvents as { field: string; value: { label: string }[] }[]).filter((e) => e.field === 'viewers').pop()!.value.map((v) => v.label); });
    expect(saved, 'NOT TAKEN …and not saved again for it: by now another device may have added someone').toEqual(['Ann', 'Ben']);
    await newToken(page, 'Ann'); await pin(page).fill(PIN); await button(page, 'Create token').click();
    await expect(token(page), 'NOT TAKEN a new key, made here').toBeVisible({ timeout: 30_000 });
    await button(page, 'Done').click();
    await expect(note(page), 'NOT TAKEN a new key').toHaveText(NOT_SENT);
    await remove(page, 'Ann');
    await expect(note(page), 'NOT TAKEN a removal').toHaveText(NOT_SENT, { timeout: 30_000 });
    await expect(people(page), 'NOT TAKEN she is gone here').toHaveCount(0);
  });
});
