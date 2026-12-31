// Batch 1 (BL96; spec `pbloc-spec-batch-1-v1`, rule 13; A5-3) — Strike's outage is not "no Strike key on this deployment". The app's own three Strike
// proxies, asked by the owner (a NIP-98 request under an invented key) with Strike played by the test, and the hook that reads their answers.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import { getToken } from 'nostr-tools/nip98';

const h = vi.hoisted(() => ({ store: {} as Record<string, unknown> }));
vi.mock('react', async (actual) => (await import('./reactByHand')).byHand(await actual()));
vi.mock('../../store/useStore', () => ({ useStore: Object.assign((pick: (s: unknown) => unknown) => pick(h.store), { getState: () => h.store }) }));
vi.mock('../usePageVisibility', () => ({ usePageVisibility: () => true }));
vi.mock('../../lib/nostr/proxyAuth', () => ({ getProxyAuthHeader: async () => 'signed' }));

import 'react';   // (the one run by hand, made here once: the hook is loaded again below, and finds this one)
import { mount } from './reactByHand';

const OWNER = new Uint8Array(32).fill(21), SOMEONE = new Uint8Array(32).fill(22), ORIGIN = 'https://plan.test';
type Proxy = (req: object, res: object) => Promise<unknown>;
/** What the last of them said, and "no key", in the words the app looks for (Batch 1b, §4.10): a host that is down answers 503 too, in its own. */
let said: unknown = null;
const NO_KEY = { error: 'Strike API not configured' };
/** One of the app's own proxies, asked by the owner (or by whoever is named; by no one, unsigned): the status it answers with. (Loaded as it runs: plain .js, no types.) */
const ask = async (name: string, strike: () => Promise<unknown>, by: Uint8Array | null = OWNER) => {
  const { default: proxy } = await import(/* @vite-ignore */ new URL(`../../../api/${name}.js`, import.meta.url).href) as { default: Proxy };
  vi.stubGlobal('fetch', strike);
  const url = `/api/${name}`, authorization = by && await getToken(`${ORIGIN}${url}`, 'GET', (e) => finalizeEvent(e, by), true);
  let answered = 0; const res = { status: (n: number) => { answered = n; return res; }, json: (body: unknown) => { said = body; return res; }, setHeader: () => res };
  await proxy({ url, method: 'GET', headers: { authorization }, query: {} }, res);
  return answered;
};
const PROXIES = ['strike-balances', 'strike-rates', 'strike-invoices'];

describe('⭐ OUTAGE IS NOT "NO KEY"', () => {
  beforeEach(() => { vi.stubEnv('STRIKE_API_KEY', 'a-test-key'); vi.stubEnv('PUBLIC_ORIGIN', ORIGIN); vi.stubEnv('OWNER_PUBKEY', getPublicKey(OWNER)); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('⭐ OUTAGE IS NOT "NO KEY" — from all three proxies: with no key on the deployment 503, and from nothing else; whatever status Strike gives, 502; never reached at all, 500 as before; a request that isn\'t the owner\'s, refused as before', async () => {
    // Mutations: Strike's own status passed on, from any one of them, or its 502 and 504 made a 503 → red: read as "no key here", and the app never asks again; a refused signature answered with a 503 → red, the same
    const up = async () => ({ ok: true, status: 200, json: async () => [] });
    for (const name of PROXIES) {
      const got: number[] = []; for (const status of [503, 500, 502, 504, 429, 401, 404]) got.push(await ask(name, async () => ({ ok: false, status, json: async () => ({}) })));
      expect(got, `OUTAGE IS NOT "NO KEY" ${name}`).toEqual(Array(7).fill(502));
      const never = [new TypeError('fetch failed'), new DOMException('timed out', 'TimeoutError')]; const out: number[] = []; for (const e of never) out.push(await ask(name, async () => { throw e; }));
      expect([await ask(name, up), ...out, await ask(name, up, SOMEONE), await ask(name, up, null)], `OUTAGE IS NOT "NO KEY" ${name}, up, unreachable, refused`).toEqual([200, 500, 500, 403, 401]);
      vi.stubEnv('STRIKE_API_KEY', ''); expect([await ask(name, up), said], `OUTAGE IS NOT "NO KEY" ${name}, no key, in the words the app looks for`).toEqual([503, NO_KEY]); vi.stubEnv('STRIKE_API_KEY', 'a-test-key');
    }
  });

  // Batch 1b (§4.10) moved one row on purpose: a 503 was "no key" whoever answered it. Now only our own proxy's words are; the host's own 503 is an outage, asked again.
  it('⭐ OUTAGE IS NOT "NO KEY", the app — a failure of either question, of any kind, the host\'s own 503 too: not connected, and asked again the next minute; no key, from either: not connected either, and not asked again', async () => {
    // Mutations: "Connected" kept on a 503, on a failure of the rates alone, or when nobody answers → red: green with nothing behind it; asked on after "no key", or "no key" read off the balances alone → red, a signed request a minute for nothing; another failure (a 500, a 401, a 503 of the host's own) taken for "no key" → red: never asked again
    vi.useFakeTimers(); vi.stubGlobal('window', { location: { origin: ORIGIN } });
    type Way = number | 'nobody' | 'no key' | 'down' | 'down, in JSON'; let balances: Way = 200, rates: Way = 200, asked = 0;
    /** A 503 from our own proxy, from the host before our code ran (a page of its own, or its own JSON), or any other status. */
    const body = async (way: Way) => { if (way === 'down') throw new SyntaxError('Unexpected token'); return way === 'no key' ? NO_KEY : way === 'down, in JSON' ? { error: { code: '503', message: 'Service unavailable' } } : way === 503 ? null : []; };
    vi.stubGlobal('fetch', async (url: string) => {
      asked++; const way = url.endsWith('balances') ? balances : rates;
      if (way === 'nobody') throw new TypeError('fetch failed');
      return { ok: way === 200, status: typeof way === 'number' ? way : 503, json: () => body(way) };
    });
    /** The app opened (the hook loaded again: what it knows of the deployment, it knows until a reload), connected; then a minute of each: both, or the balances' and the rates' own. */
    const minutes = async (...ways: (Way | [Way, Way])[]) => {
      vi.resetModules(); [balances, rates] = [200, 200];
      h.store = { nostrSigner: {}, connected: null, setStrikeUsdBalance: () => {}, setStrikeBtcAvailable: () => {}, setStrikeRate: () => {}, setStrikeLastFetched: () => {}, setStrikeApiConnected: (v: boolean) => { h.store.connected = v; } };
      const { useStrikeData } = await import('../useStrikeData'), app = mount(() => useStrikeData(true)), seen: unknown[] = [];
      await vi.advanceTimersByTimeAsync(0); expect(h.store.connected, 'OUTAGE IS NOT "NO KEY" premise').toBe(true);
      for (const way of ways) { [balances, rates] = Array.isArray(way) ? way : [way, way]; asked = 0; await vi.advanceTimersByTimeAsync(60_000); seen.push([h.store.connected, asked]); }
      app.unmount(); return seen;
    };
    for (const way of [502, 500, 504, 401, 403, 'nobody', [502, 200], [200, 502], 503, 'down', 'down, in JSON', ['down', 200], [200, 'down']] as (Way | [Way, Way])[]) expect(await minutes(way, 200), `OUTAGE IS NOT "NO KEY" the app, ${way}`).toEqual([[false, 2], [true, 2]]);
    for (const way of ['no key', ['no key', 200], [200, 'no key'], ['down', 'no key'], ['no key', 'down']] as (Way | [Way, Way])[]) expect(await minutes(way, 200), `OUTAGE IS NOT "NO KEY" the app, no key: ${way}`).toEqual([[false, 2], [false, 0]]);
  });
});
