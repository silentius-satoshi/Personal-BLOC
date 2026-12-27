import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getNostrLog, clearNostrLog } from '../log';
import { getPlanPull, resetPlanPull } from '../planLoad';
import { PLAIN_STEP_BYTES } from '../payloadSize';

// 5c (spec `pbloc-spec-plan-load-guard-v1`) — what a pull records about the relays' plan, and the trimmed republish of
// a plan past NIP-44's padding step. The store, the pool and the publish engine are mocked (the sync.test.ts pattern).

const { st, pool, publishPlan } = vi.hoisted(() => ({
  st: {} as Record<string, any>,
  pool: { querySync: vi.fn(), close: vi.fn(), listConnectionStatus: vi.fn() },
  publishPlan: vi.fn().mockResolvedValue(true),
}));
vi.mock('nostr-tools/pool', () => ({ SimplePool: vi.fn(function () { return pool; }) }));
vi.mock('../../../store/useStore', () => ({ useStore: { getState: () => st } }));
vi.mock('../syncEngine', () => ({ publishRecordsNowImmediate: vi.fn().mockResolvedValue(true), publishPlanEventsNow: publishPlan }));
/** What each relay does with the question: `no` — it never answers; `late` — only when it is given longer; `off` — it is not there. The rest answer. */
const way = vi.hoisted(() => ({ of: {} as Record<string, 'no' | 'late' | 'off'> }));
vi.mock('../askRelays', async (importOriginal) => {
  const real = await importOriginal<typeof import('../askRelays')>();
  return { askRelays: async (...a: Parameters<typeof real.askRelays>) => {
    const r = await real.askRelays(...a), silent = a[0].filter((u) => way.of[u] && !(way.of[u] === 'late' && a[3]));
    return Object.keys(way.of).length ? { ...r, silent, reached: a[0].some((u) => way.of[u] !== 'off') } : r;
  } };
});

import { applyRemoteEvent, fetchAndSync } from '../sync';

const PLAN = 'personal-bloc:plan-events:v1';
const PREFS = 'personal-bloc:prefs:v1';
const ev = (dTag: string, content: string, created_at = 100) => ({ kind: 30078, created_at, content, tags: [['d', dTag]], id: `id-${dTag}` });
const planEv = (id: string, value: unknown) => ({ id, ts: 1, device: 'd', kind: 'set', field: 'income', value });
/** A signer whose decrypt returns the content (or throws / returns garbage, per the test). */
const signer = (decrypt: (ct: string) => Promise<unknown> = async (ct) => ct) => ({ nip44: { encrypt: vi.fn(), decrypt: vi.fn((_pk: string, ct: string) => decrypt(ct)) } }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  clearNostrLog();
  resetPlanPull(); way.of = {};
  for (const k of Object.keys(st)) delete st[k];
  Object.assign(st, {
    planEvents: [], lastPrefsSyncAt: null, nostrSigningMethod: 'local',
    setPlanEvents: vi.fn(), applyPlanFold: vi.fn(), setPlanDirty: vi.fn(), setLastPlanEventsSyncAt: vi.fn(),
    setPlanLoaded: vi.fn(), hydratePrefs: vi.fn(), setLastPrefsSyncAt: vi.fn(),
    monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {},
    setMonthlyLog: vi.fn(), setDeletedMonths: vi.fn(), setDayLog: vi.fn(), setDeletedDayEvents: vi.fn(),   // the journal pull's applies
    setRecordsDirty: vi.fn(), setLastRecordsSyncAt: vi.fn(), setNostrReconnectNeeded: vi.fn(),
  });
  pool.listConnectionStatus.mockReturnValue(new Map([['wss://a', true]]));
});

describe('⭐ STATUS — applyRemoteEvent records the plan\'s outcome', () => {
  it('applied: the log and fold land, planLoaded is set, the status carries the plain size', async () => {
    const content = JSON.stringify({ events: [planEv('a', 4000)] });
    expect(await applyRemoteEvent(signer(), 'pk', ev(PLAN, content), 1000)).toBe(true);
    expect(st.setPlanEvents).toHaveBeenCalledOnce();
    expect(st.setPlanLoaded).toHaveBeenCalledWith(true);
    expect(getPlanPull()).toMatchObject({ status: 'applied', plainBytes: content.length });
  });

  it('decrypt fails (Alby\'s "expected string result, got undefined"): unreadable · decrypt; false (a signer failure, as before)', async () => {
    const bad = signer(async () => { throw new Error('expected string result, got undefined'); });
    expect(await applyRemoteEvent(bad, 'pk', ev(PLAN, 'x'), 1000)).toBe(false);
    expect(getPlanPull()).toMatchObject({ status: 'unreadable', reason: 'decrypt' });
    expect(st.setPlanLoaded).not.toHaveBeenCalled();
  });

  it('decrypts to garbage: unreadable · parse — logged by error NAME and size, never the payload (privacy)', async () => {
    const secret = 'income 123456 not json';
    expect(await applyRemoteEvent(signer(async () => secret), 'pk', ev(PLAN, 'x'), 1000)).toBe(true);
    expect(getPlanPull()).toMatchObject({ status: 'unreadable', reason: 'parse', plainBytes: secret.length });
    const entry = getNostrLog().find((e) => e.msg.startsWith('plan unreadable'))!;
    expect(entry.data).toContain('SyntaxError');
    expect(entry.data).not.toContain('123456');
    expect(entry.data).not.toContain('income');
    expect(st.setPlanLoaded).not.toHaveBeenCalled();
  });

  it('JSON that is not a plan log: unreadable · shape (it used to change nothing, silently)', async () => {
    await applyRemoteEvent(signer(), 'pk', ev(PLAN, JSON.stringify({ income: 1 })), 1000);
    expect(getPlanPull()).toMatchObject({ status: 'unreadable', reason: 'shape' });
    expect(st.setPlanEvents).not.toHaveBeenCalled();
  });

  it('applying it throws: unreadable · apply, and planLoaded stays unset', async () => {
    st.applyPlanFold.mockImplementation(() => { throw new TypeError('boom'); });
    await applyRemoteEvent(signer(), 'pk', ev(PLAN, JSON.stringify({ events: [planEv('a', 1)] })), 1000);
    expect(getPlanPull()).toMatchObject({ status: 'unreadable', reason: 'apply' });
    expect(st.setPlanLoaded).not.toHaveBeenCalled();
  });

  it('prefs never touch the plan\'s status', async () => {
    await applyRemoteEvent(signer(), 'pk', ev(PREFS, JSON.stringify({ simpleMode: true })), 1000);
    expect(getPlanPull()).toEqual({ status: 'pending' });
    expect(st.hydratePrefs).toHaveBeenCalledOnce();
  });
});

describe('⭐ TRIM — a plan past the padding step is republished trimmed', () => {
  const big = (n: number) => JSON.stringify({ events: [planEv('a', 'x'.repeat(n))] });

  it('past 40,960 B plain: dirty + publish, even when this device already holds every event', async () => {
    const content = big(PLAIN_STEP_BYTES);
    expect(content.length).toBeGreaterThan(PLAIN_STEP_BYTES);
    st.planEvents = JSON.parse(content).events;                    // merged === remote: the old repair would not fire
    await applyRemoteEvent(signer(), 'pk', ev(PLAN, content), 1000);
    expect(st.setPlanDirty).toHaveBeenCalledWith(true);
    expect(publishPlan).toHaveBeenCalledOnce();
    expect(getNostrLog().some((e) => e.msg.includes('republishing it trimmed'))).toBe(true);
  });

  it('within the step and identical: no publish (non-vacuity)', async () => {
    const content = big(1000);
    st.planEvents = JSON.parse(content).events;
    await applyRemoteEvent(signer(), 'pk', ev(PLAN, content), 1000);
    expect(publishPlan).not.toHaveBeenCalled();
  });
});

describe('⭐ PULL — fetchAndSync settles the plan\'s status', () => {
  it('nothing of this key\'s on the relays, a relay answered: none — and the device still waits (its owner decides)', async () => {
    pool.querySync.mockResolvedValue([ev(PREFS, JSON.stringify({ simpleMode: true }))]);   // prefs alone don't count
    await fetchAndSync(signer(), 'pk', ['wss://a']);
    expect(getPlanPull()).toMatchObject({ status: 'none' });
    expect(st.setPlanLoaded).not.toHaveBeenCalled();   // relays that never held the plan look the same as a new key
  });

  it('a journal but no plan event: unreadable · absent — the journal is what a seed plan would damage, so it waits', async () => {
    pool.querySync.mockResolvedValue([ev('personal-bloc:records:v1', JSON.stringify({ entries: [], deletions: {} }))]);
    await fetchAndSync(signer(), 'pk', ['wss://a']);
    expect(getPlanPull()).toMatchObject({ status: 'unreadable', reason: 'absent' });
    expect(st.setPlanLoaded).not.toHaveBeenCalled();
    expect(st.setPlanDirty).not.toHaveBeenCalled();   // this device has no plan to put back
  });

  it('⭐ PUT BACK — the relays hold the journal but lost the plan: a device that holds the plan marks it to re-send', async () => {
    Object.assign(st, { planLoaded: true, planEvents: [planEv('a', 4000)] });
    pool.querySync.mockResolvedValue([ev('personal-bloc:records:v1', JSON.stringify({ entries: [], deletions: {} }))]);
    await fetchAndSync(signer(), 'pk', ['wss://a']);
    expect(st.setPlanDirty).toHaveBeenCalledWith(true);
  });

  it('PUT BACK empty — a plan nobody ever changed (an empty log) is put back too, or every other device waits forever', async () => {
    Object.assign(st, { planLoaded: true, planEvents: [] });
    pool.querySync.mockResolvedValue([ev('personal-bloc:records:v1', JSON.stringify({ entries: [], deletions: {} }))]);
    await fetchAndSync(signer(), 'pk', ['wss://a']);
    expect(st.setPlanDirty).toHaveBeenCalledWith(true);
  });

  it('no plan event, no relay answered: unreachable — planLoaded is NOT set (an offline fresh device keeps waiting)', async () => {
    pool.querySync.mockResolvedValue([]);
    pool.listConnectionStatus.mockReturnValue(new Map());
    await fetchAndSync(signer(), 'pk', ['wss://a']);
    expect(getPlanPull()).toMatchObject({ status: 'unreachable' });
    expect(st.setPlanLoaded).not.toHaveBeenCalled();
  });

  it('a decrypt failure on prefs stops the loop before the plan: unreadable · not-reached', async () => {
    pool.querySync.mockResolvedValue([ev(PREFS, 'p', 100), ev(PLAN, 'q', 90)]);   // prefs first in the map
    const bad = signer(async () => { throw new Error('locked'); });
    const r = await fetchAndSync(bad, 'pk', ['wss://a']);
    expect(r.ok).toBe(false);
    expect(getPlanPull()).toMatchObject({ status: 'unreadable', reason: 'not-reached' });
  });

  it('⭐ SEEN — what a pull makes of the relays\' plan (pullGate): read, none there to write over, or not seen; they hold none where ALL of them say so, and of three two must have answered; else all are asked once more, and given longer; one that never answers is not written to', async () => {
    // Mutations: any one row of the table taken for its neighbour → red
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const plan = (content: string, at = 100) => [ev(PLAN, content, at)], good = JSON.stringify({ events: [planEv('a', 4000)] }), locked = signer(async () => { throw new Error('locked'); });
    const journal = [ev('personal-bloc:records:v1', JSON.stringify({ entries: [], deletions: {} }))], A = 'wss://a', B = 'wss://b', C = 'wss://c';
    /** One pull, after one that read the plan: [what it saw, the plan's status, who was asked, and for how long; to whom alone this device's plan may go]. `shows` — what the first asking brings, and the second. */
    const pull = async (shows: unknown[][], of: typeof way.of = {}, { known = 50 as number | null, by = signer(), relays = [A, B] } = {}) => {
      st.lastPlanEventsSyncAt = known; way.of = {}; pool.listConnectionStatus.mockReturnValue(new Map([[A, true]]));
      pool.querySync.mockResolvedValueOnce(plan(good)); await fetchAndSync(signer(), 'pk', [A]);
      way.of = of; pool.querySync.mockReset(); for (const e of shows) pool.querySync.mockResolvedValueOnce(e); pool.querySync.mockResolvedValue([]);
      const { plan: { saw, to } } = await fetchAndSync(by, 'pk', relays);
      const asked = pool.querySync.mock.calls.filter((c) => (c[1] as { '#d': string[] })['#d'].includes(PLAN)).map((c) => [...(c[0] as string[]).map((u) => u.slice(-1)), (c[2] as { maxWait?: number } | undefined)?.maxWait]);
      return [saw, getPlanPull().status, asked, ...(to ? [to] : [])];
    };
    const ONCE = [['a', 'b', undefined]], TWICE = [...ONCE, ['a', 'b', 12_000]], saw = async (...a: Parameters<typeof pull>) => (await pull(...a))[0];
    expect(await pull([plan(good)]), 'SEEN merged in').toEqual(['read', 'applied', ONCE]);
    expect([await saw([plan('not json')]), await saw([plan('{}')])], 'SEEN nothing a plan could be written over').toEqual(['none', 'none']);
    for (const loaded of [true, false]) {
      st.planLoaded = loaded; st.setPlanEvents.mockClear(); const beside = { ...plan(JSON.stringify({ events: [planEv('b', 5000)] }), 90)[0], id: `beside-${loaded}` };
      expect([await saw([[...plan('not json'), beside]]), st.setPlanEvents.mock.calls.flat(2).some((e: { id: string }) => e.id === 'b')], `SEEN …and an older copy beside it: read before it is written over, on a device that holds the plan (${loaded})`).toEqual(['none', loaded]);
    }
    expect([await saw([plan(good)], {}, { by: locked }), await saw([plan(good, 50)], {}, { by: locked })], 'SEEN it doesn\'t open: a newer copy, and one this device had seen').toEqual([undefined, 'none']);
    expect([await saw([[ev(PREFS, 'p', 100), ...plan(good, 90)]], {}, { by: locked }), await saw([[ev(PREFS, 'p', 100), ...plan(good, 50)]], {}, { by: locked })], 'SEEN not reached: the same').toEqual([undefined, 'none']);
    expect([await pull([[]]), await pull([[]], {}, { known: null }), await pull([journal])], 'SEEN both say they hold none: one that had a plan, a new key, a journal alone').toEqual([['read', 'none', ONCE], ['read', 'none', ONCE], ['read', 'unreadable', ONCE]]);
    expect(await pull([[]], { [A]: 'off', [B]: 'off' }), 'SEEN no relay is there: not asked again').toEqual([undefined, 'unreachable', ONCE, []]);
    for (const known of [50, null]) for (const first of [[], journal]) expect(await pull([first], { [A]: 'no', [B]: 'no' }, { known }), 'SEEN neither answers, asked twice').toEqual([undefined, 'unreachable', TWICE, []]);
    for (const b of ['no', 'off'] as const) for (const loaded of [true, false]) for (const known of [50, null]) for (const [first, status] of [[journal, 'unreadable'], [[] as unknown[], 'none']] as const) {
      st.planLoaded = loaded; const owed = vi.fn(); st.setPlanDirty = owed;
      expect([await pull([[], first], { [B]: b }, { known }), owed.mock.calls], `SEEN one never does: both are asked again; the other says it holds none, and may be given this device's: sent unasked beside a journal, or where none was ever seen or sent (${b}, ${status}, loaded ${loaded}, known ${known})`)
        .toEqual([[undefined, status, TWICE, [A]], loaded && (status === 'unreadable' || known === null) ? [[true]] : []]);
    }
    expect(await pull([[], plan(good)], { [B]: 'late' }), 'SEEN one is late, and shows it').toEqual(['read', 'applied', TWICE]);
    expect(await pull([plan(good)], { [B]: 'no' }), 'SEEN one shows it: the other is not waited for, nor written to').toEqual(['read', 'applied', ONCE, [A]]);
    expect([await pull([plan(good)], { [B]: 'no' }, { by: locked }), await pull([plan(good, 50)], { [B]: 'no' }, { by: locked })], 'SEEN it doesn\'t open, and the other is silent: to no one; or as if it had').toEqual([[undefined, 'unreadable', ONCE], ['none', 'unreadable', ONCE, [A]]]);
    const relays = [A, B, C], ALL = [['a', 'b', 'c', undefined]], AGAIN = [...ALL, ['a', 'b', 'c', 12_000]];   // "sent" is two relays' yes: of three, one alone may be the one that missed it
    expect(await pull([plan(good)], { [C]: 'no' }, { relays }), 'SEEN of three, two answer and one shows it').toEqual(['read', 'applied', ALL, [A, B]]);
    expect(await pull([plan(good), plan(good)], { [B]: 'no', [C]: 'off' }, { relays }), 'SEEN of three, one alone shows it: taken in, and not the last word; it may be given this device\'s').toEqual([undefined, 'applied', AGAIN, [A]]);
    expect(await pull([plan(good, 90), plan(good)], { [B]: 'no', [C]: 'late' }, { relays }), 'SEEN of three, a second is late').toEqual(['read', 'applied', AGAIN, [A, C]]);
  });

  it('the plan applies in the pull: applied (the end-of-pull settle leaves it)', async () => {
    pool.querySync.mockResolvedValue([ev(PLAN, JSON.stringify({ events: [planEv('a', 4000)] }))]);
    await fetchAndSync(signer(), 'pk', ['wss://a']);
    expect(getPlanPull()).toMatchObject({ status: 'applied' });
    expect(st.setPlanLoaded).toHaveBeenCalledWith(true);
  });
});
