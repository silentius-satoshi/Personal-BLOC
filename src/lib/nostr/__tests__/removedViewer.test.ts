// Hardening 2 — A3-3: a viewer removed on one of the owner's devices is never fed again from another. The pull in
// flight is held at the relays' query (a slow relay, or a remote signer — the same window); every publish is recorded
// in order, never sent. Times and figures invented.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const relay = vi.hoisted(() => {
  const r = {
    planContent: '',
    createdAt: 0,
    gate: Promise.resolve() as Promise<void>,
    open: () => {},
    queries: 0,
    down: false,          // the held query fails when it is let go (the relays unreachable)
    hold() { this.gate = new Promise<void>((res) => { this.open = res; }); },
  };
  return r;
});
const pub = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>> }));

// The relays: one plan-events event (device A's log); the pull is held at the query (a slow relay, or a remote
// signer's decrypt — the same window). Everything else this key has is empty.
vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync(_relays: string[], filter: Record<string, unknown>) {
      const want = (filter['#d'] as string[] | undefined) ?? [];
      if (!want.includes('personal-bloc:plan-events:v1')) return [];
      relay.queries++;
      await relay.gate;
      if (relay.down) throw new Error('relays unreachable');
      return [{
        kind: 30078, pubkey: 'ownerpk', created_at: relay.createdAt,
        tags: [['d', 'personal-bloc:plan-events:v1']], content: relay.planContent, id: 'evA', sig: 'sig',
      }];
    }
    listConnectionStatus() { return new Map([['wss://relay.test', true]]); }
    close() {}
    publish() { return [Promise.resolve('ok')]; }
    subscribeMany() { return { close() {} }; }
  },
}));

// The publishes: recorded in order, never sent.
vi.mock('../publish', async (orig) => {
  const m = await orig<typeof import('../publish')>();
  return {
    ...m,
    publishEncrypted: vi.fn(async (_s: unknown, _pk: string, dTag: string, payload: { events?: Array<{ field: string; value: unknown }> }) => {
      pub.calls.push({ what: 'plan', dTag, viewersSets: (payload.events ?? []).filter((e) => e.field === 'viewers').map((e) => (e.value as unknown[]).length), pullHeld: relay.queries > 0 && !pullLanded.done });
      return Math.floor(Date.now() / 1000);
    }),
    publishViewerSnapshot: vi.fn(async (_s: unknown, viewerHex: string, payload: { revoked?: boolean }) => {
      pub.calls.push({ what: 'viewer', viewerHex, revoked: payload.revoked === true, pullHeld: relay.queries > 0 && !pullLanded.done });
      return Math.floor(Date.now() / 1000);
    }),
  };
});

const pullLanded = vi.hoisted(() => ({ done: false }));

// A remote signer's reconnect, held like the pull (F2): syncNow restores a NIP-46 signer before it pulls.
const restore = vi.hoisted(() => ({ gate: Promise.resolve() as Promise<void>, open: () => {}, calls: 0, fails: false }));
vi.mock('../session', async (orig) => ({
  ...(await orig<typeof import('../session')>()),
  restoreSigner: vi.fn(async () => {   // null: the signer in the store stays (or there is none to pull with)
    restore.calls++; await restore.gate;
    if (restore.fails) throw new Error('signer unreachable');
    return null;
  }),
}));

import { useStore, type ViewerSlot } from '../../../store/useStore';
import { syncNow } from '../syncNow';
import { pullLanding } from '../pullGate';

const signer = {
  nip44: { decrypt: async (_pk: string, c: string) => c, encrypt: async (_pk: string, p: string) => p },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => ({ ...e, pubkey: 'ownerpk', id: 'id' + Math.random().toString(16).slice(2), sig: 'sig' }),
};
const V: ViewerSlot = { index: 0, pubkeyHex: 'v'.repeat(64), npub: 'npub1vvvvvv', label: 'V', tier: 'trusted', keyVersion: 1 };
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0, 0);   // invented times

const ownerB = () => useStore.setState({
  isAuthenticated: true, nostrSigner: signer as never, nostrPubkey: 'ownerpk', nostrSigningMethod: 'local',
  nostrRelays: ['wss://relay.test'], viewerMode: false, keyProvenance: null, backupVerifiedAt: null,
  planLoaded: true, initialSettingsPullDone: true, viewers: [], nextViewerIndex: 0, removedViewers: [], planEvents: [],
  pendingViewerRevocations: [], planDirty: false, recordsDirty: false, prefsDirty: false,
} as never);

/** Both devices' logs: B added V in the morning; A removed V three hours later (B hasn't pulled since). */
async function buildLogs() {
  ownerB();
  vi.setSystemTime(T0);
  useStore.getState().addViewerSlot(V);
  const logB = useStore.getState().planEvents;
  vi.setSystemTime(T0 + 3 * HOUR);
  useStore.getState().removeViewerSlot(V.index);
  const logA = useStore.getState().planEvents;
  await vi.dynamicImportSettled();
  vi.clearAllTimers();                                  // the two emits' own publishes are not this story
  useStore.setState({ viewers: [V], nextViewerIndex: 1, removedViewers: [], pendingViewerRevocations: [], planEvents: logB, planDirty: false } as never);   // (the removal, its tombstone with it, was A's)
  return { logA, logB };
}

describe('A3-3 — a removed viewer fed again from the owner\'s other device', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    pub.calls.length = 0; relay.queries = 0; relay.down = false; pullLanded.done = false; relay.hold();
    restore.calls = 0; restore.fails = false; restore.gate = Promise.resolve();
  });
  afterEach(() => { relay.open(); vi.useRealTimers(); });

  it('⭐ PLAN EDIT — the edit\'s publish waits out the pull: no plan goes out while it is in flight, V gets nothing but a tombstone', async () => {
    const { logA, logB } = await buildLogs();
    expect(logB.filter((e) => e.field === 'viewers').length, 'PREMISE B holds the add only').toBe(1);
    expect(logA.some((e) => e.field === 'viewers' && (e.value as unknown[]).length === 0), 'PREMISE A\'s log holds the removal').toBe(true);
    relay.planContent = JSON.stringify({ events: logA });
    relay.createdAt = Math.floor((T0 + 3 * HOUR) / 1000);

    // The laptop comes back to the front: its sync starts and its pull is held.
    vi.setSystemTime(T0 + 6 * HOUR);
    const run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(relay.queries, 'PREMISE the pull is in flight').toBe(1);

    // The owner changes a plan setting before the pull lands.
    useStore.getState().emitPlanSets([['income', 5000]]);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(2000);            // the 2 s debounce
    await vi.advanceTimersByTimeAsync(0);

    const beforeLand = pub.calls.map((c) => ({ ...c }));
    // Then the pull lands.
    relay.open();
    await vi.advanceTimersByTimeAsync(0);
    pullLanded.done = true;
    const ok = await run;
    await vi.advanceTimersByTimeAsync(2500);
    await vi.advanceTimersByTimeAsync(0);

    const toV = pub.calls.filter((c) => c.what === 'viewer' && c.viewerHex === V.pubkeyHex);
    expect(ok, 'PREMISE the sync ran').toBe(true);
    expect(beforeLand.some((c) => c.what === 'plan'), 'WAITED no plan published while the pull was in flight').toBe(false);
    expect(pub.calls.some((c) => c.what === 'plan'), 'the edit published once the pull landed (none before it, above)').toBe(true);
    expect(toV.some((c) => c.revoked === false), 'NOT FED no snapshot to V').toBe(false);
    expect(useStore.getState().viewers.some((v) => v.pubkeyHex === V.pubkeyHex), 'DROPPED the pull removed V from this device\'s roster').toBe(false);
    expect(toV.at(-1)?.revoked, 'RE-TOMBSTONED the last thing sent to V\'s tag is a tombstone').toBe(true);
    const plan = pub.calls.find((c) => c.what === 'plan')!;
    expect(plan.viewersSets, 'the plan published is the merged one: the removal in it').toContain(0);
  });

  it('⭐ JOURNAL — a day event logged while the pull is held: its publish goes out, its fan-out waits, and V is not fed', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });   // real setImmediate: the signer's and the digest's own awaits flow
    const { logA, logB } = await buildLogs();
    // The morning: B's first sync of the session pulls its plan and its journal (so the journal publishes as pages).
    relay.planContent = JSON.stringify({ events: logB });
    relay.createdAt = Math.floor(T0 / 1000);
    relay.open();
    vi.setSystemTime(T0 + 60_000);
    await syncNow({} as never);
    await vi.advanceTimersByTimeAsync(3000);
    pub.calls.length = 0; relay.queries = 0; relay.hold();
    expect(useStore.getState().viewers.length, 'JOURNAL PREMISE V on B\'s roster after the morning pull').toBe(1);
    relay.planContent = JSON.stringify({ events: logA });
    relay.createdAt = Math.floor((T0 + 3 * HOUR) / 1000);
    vi.setSystemTime(T0 + 6 * HOUR);
    const run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(relay.queries, 'JOURNAL PREMISE the pull is in flight').toBe(1);
    const log = await import('../log');
    log.clearNostrLog();
    useStore.getState().addDayEvent({ id: 'e-buy-1', kind: 'buy', date: '2026-01-05', ts: T0 + 6 * HOUR, amount: 0.001 } as never);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(500);             // the journal's 400 ms debounce
    // Let the journal's publish finish while the plan pull is still held (a signer round trip each way — the race's one side).
    const published = () => log.getNostrLog().some((e) => e.msg.startsWith('journal published'));
    for (let i = 0; i < 400 && !published(); i++) {
      await new Promise((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(5);
    }
    // A page's digest is real crypto, off this thread: on a busy machine it outlasts those turns. Wait for it by the real
    // clock, and take the premise HERE — read after the pull lands it is true either way, and the test passes with the
    // fan-out's wait taken out (measured: 5 of 5 under load).
    for (const t0 = performance.now(); !published() && performance.now() - t0 < 20_000;) await new Promise((r) => setImmediate(r));
    for (let i = 0; i < 20; i++) { await new Promise((r) => setImmediate(r)); await vi.advanceTimersByTimeAsync(5); }
    const publishedWhileHeld = published();
    const beforeLand = pub.calls.map((c) => ({ ...c }));
    relay.open();
    await vi.advanceTimersByTimeAsync(0);
    pullLanded.done = true;
    await run;
    await vi.advanceTimersByTimeAsync(2500);
    await vi.advanceTimersByTimeAsync(0);
    const toV = pub.calls.filter((c) => c.what === 'viewer' && c.viewerHex === V.pubkeyHex);
    expect(publishedWhileHeld, 'JOURNAL PREMISE the journal published while the pull was held').toBe(true);
    expect(beforeLand.some((c) => c.what === 'viewer' && c.viewerHex === V.pubkeyHex), 'JOURNAL nothing to V while the pull was in flight').toBe(false);
    expect(useStore.getState().viewers.length, 'JOURNAL the pull removed V').toBe(0);
    expect(toV.some((c) => c.revoked === false), 'JOURNAL NOT FED no snapshot to V').toBe(false);
    expect(toV.at(-1)?.revoked, 'JOURNAL RE-TOMBSTONED the last thing sent to V is a tombstone').toBe(true);
  }, 30_000);

  /** The same edit, after the pull has landed. */
  async function afterLanding() {
    const { logA } = await buildLogs();
    relay.planContent = JSON.stringify({ events: logA });
    relay.createdAt = Math.floor((T0 + 3 * HOUR) / 1000);
    vi.setSystemTime(T0 + 6 * HOUR);
    const run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    relay.open();
    pullLanded.done = true;
    await run;
    useStore.getState().emitPlanSets([['income', 5000]]);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(2500);
    await vi.advanceTimersByTimeAsync(0);
    return pub.calls.filter((c) => c.what === 'viewer' && c.viewerHex === V.pubkeyHex);
  }

  it('CONTROL — the same edit after the pull has landed feeds nobody removed', async () => {
    const toV = await afterLanding();
    expect(useStore.getState().viewers.length, 'CONTROL the roster is empty after the pull').toBe(0);
    expect(toV.some((c) => c.revoked === false), 'CONTROL no snapshot to V').toBe(false);
    expect(pub.calls.some((c) => c.what === 'plan'), 'CONTROL the edit was published').toBe(true);
  });

  it('⭐ RE-TOMBSTONE — the pull whose fold dropped V queues V\'s revocation, so this device sends the tombstone again', async () => {
    const toV = await afterLanding();
    expect(toV.length, 'a tombstone went to V').toBeGreaterThan(0);
    expect(toV.every((c) => c.revoked === true), 'nothing but tombstones').toBe(true);
    expect(useStore.getState().pendingViewerRevocations, 'none left owed').toEqual([]);
  });

  it('⭐ SIGNER — a remote signer still reconnecting: an edit made meanwhile waits for the pull too, and V is not fed', async () => {
    const { logA } = await buildLogs();
    relay.planContent = JSON.stringify({ events: logA });
    relay.createdAt = Math.floor((T0 + 3 * HOUR) / 1000);
    relay.open();                                         // the relays answer at once: the wait is the signer's
    useStore.setState({ nostrSigningMethod: 'nip46' } as never);
    restore.gate = new Promise<void>((res) => { restore.open = res; });
    vi.setSystemTime(T0 + 6 * HOUR);
    const run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(restore.calls, 'PREMISE the signer is being restored').toBe(1);
    expect(relay.queries, 'PREMISE the pull has not started').toBe(0);
    expect(pullLanding(), 'the pull is marked before the restore').not.toBeNull();

    useStore.getState().emitPlanSets([['income', 5000]]);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(0);
    const duringRestore = pub.calls.map((c) => ({ ...c }));

    restore.open();
    await vi.advanceTimersByTimeAsync(0);
    pullLanded.done = true;
    const ok = await run;
    await vi.advanceTimersByTimeAsync(2500);
    await vi.advanceTimersByTimeAsync(0);
    const toV = pub.calls.filter((c) => c.what === 'viewer' && c.viewerHex === V.pubkeyHex);
    expect(ok, 'PREMISE the sync ran').toBe(true);
    expect(duringRestore, 'WAITED nothing published while the signer reconnected').toEqual([]);
    expect(pub.calls.some((c) => c.what === 'plan'), 'the edit published after the pull').toBe(true);
    expect(toV.some((c) => c.revoked === false), 'NOT FED no snapshot to V').toBe(false);
    expect(pullLanding(), 'and the pull is landed').toBeNull();
  });

  it('⭐ LANDS — a pull that fails still lands: an edit that waited on it is not sent over the plan it could not see, and goes with the next that does, merged', async () => {
    // Mutations: a failed pull left marked → red; the edit sent on the older log → red
    const { logA } = await buildLogs();
    relay.down = true; relay.planContent = JSON.stringify({ events: logA }); relay.createdAt = Math.floor((T0 + 3 * HOUR) / 1000);
    vi.setSystemTime(T0 + 6 * HOUR);
    const run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(relay.queries, 'PREMISE the pull is in flight').toBe(1);
    useStore.getState().emitPlanSets([['income', 5000]]);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(0);
    expect(pub.calls.some((c) => c.what === 'plan'), 'PREMISE the edit waits while the pull is in flight').toBe(false);
    relay.open();                                         // …and the query fails
    const ok = await run;
    await vi.advanceTimersByTimeAsync(0);
    expect(ok, 'PREMISE the sync failed').toBe(false);
    expect(pullLanding(), 'LANDED the gate is open again').toBeNull();
    expect([pub.calls.filter((c) => c.what === 'plan').length, useStore.getState().planDirty], 'nothing over a plan unseen: the edit is still to send').toEqual([0, true]);
    relay.down = false;                                   // the relays are back: the retry's next sync
    expect(await syncNow({} as never), 'PREMISE the next sync ran').toBe(true);
    const sent = pub.calls.filter((c) => c.what === 'plan');
    expect([sent.length, useStore.getState().planDirty], 'the edit went out with it').toEqual([1, false]);
    expect(sent[0].viewersSets, 'on the merged log: the removal in it').toContain(0);
  });

  it('⭐ ONE REPAIR — the relays\' plan behind this device\'s: the sync publishes the merged plan once, not twice', async () => {
    const { logA, logB } = await buildLogs();
    useStore.setState({ viewers: [], nextViewerIndex: 1, planEvents: logA, planDirty: false } as never);   // this device holds the newer log
    relay.planContent = JSON.stringify({ events: logB });                                                  // the relays, the older
    relay.createdAt = Math.floor(T0 / 1000);
    relay.open();
    vi.setSystemTime(T0 + 6 * HOUR);
    const ok = await syncNow({} as never);
    await vi.advanceTimersByTimeAsync(2500);
    await vi.advanceTimersByTimeAsync(0);
    const plans = pub.calls.filter((c) => c.what === 'plan' && c.dTag === 'personal-bloc:plan-events:v1');
    expect(ok, 'PREMISE the sync ran').toBe(true);
    expect(useStore.getState().planDirty, 'PREMISE the repair went out').toBe(false);
    expect(plans.length, 'one publish of the merged plan').toBe(1);
    expect(plans[0].viewersSets, 'the newer log').toContain(0);
  });

  it('⭐ EVERY WAY OUT — no signer to pull with, or a restore that throws: the pull is landed, never left marked', async () => {
    await buildLogs();
    useStore.setState({ nostrSigner: null } as never);
    vi.setSystemTime(T0 + 6 * HOUR);
    expect(await syncNow({} as never), 'PREMISE no signer: the sync did not run').toBe(false);
    expect(restore.calls, 'PREMISE the restore was tried').toBe(1);
    expect(relay.queries, 'PREMISE no pull').toBe(0);
    expect(pullLanding(), 'no signer: landed').toBeNull();

    restore.fails = true;
    await expect(syncNow({} as never), 'PREMISE the restore throws, as before the gate').rejects.toThrow('signer unreachable');
    expect(pullLanding(), 'a restore that throws: landed').toBeNull();
  });
});
