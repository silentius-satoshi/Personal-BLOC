// 5d v1.4 — the plan publish lane's PINS: three behaviours of `publishPlanEventsNow` that planPublishLane.test.ts held
// only by the order its tests run in, or at a premise (Claude Code's run of v1.3; the three tests are its own, taken as
// written). ⚠ That file's tests share the lane's module state (`lastRefusal`, `planWaiting`) from one test to the next;
// here EVERY test takes fresh modules (vi.resetModules), so each is red by its own assertion, run alone or together.
// The harness is that file's, cut down: the relays' query can be held; every publish is recorded, never sent, and can
// be held or failed. Figures and times invented.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const relay = vi.hoisted(() => ({
  gate: Promise.resolve() as Promise<void>, open: () => {},
  hold() { this.gate = new Promise<void>((res) => { this.open = res; }); },
}));
const pub = vi.hoisted(() => ({
  calls: [] as Array<{ what: string; fields: string[] }>,
  gate: Promise.resolve() as Promise<void>, open: () => {}, fail: false,
  hold() { this.gate = new Promise<void>((res) => { this.open = res; }); },
}));

vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync() { await relay.gate; return []; }
    listConnectionStatus() { return new Map([['wss://relay.test', true]]); }
    close() {}
    publish() { return [Promise.resolve('ok')]; }
    subscribeMany() { return { close() {} }; }
  },
}));
vi.mock('../publish', async (orig) => {
  const m = await orig<typeof import('../publish')>();
  return {
    ...m,
    publishEncrypted: vi.fn(async (_s: unknown, _pk: string, dTag: string, payload: { events?: Array<{ field: string }> }) => {
      pub.calls.push({ what: dTag === m.PLAN_EVENTS_DTAG ? 'plan' : 'other', fields: (payload.events ?? []).map((e) => e.field) });
      await pub.gate;
      if (pub.fail) throw new Error('the signer did not answer');
      return Math.floor(Date.now() / 1000);
    }),
    publishViewerSnapshot: vi.fn(async () => Math.floor(Date.now() / 1000)),
  };
});
vi.mock('../session', async (orig) => ({
  ...(await orig<typeof import('../session')>()),
  restoreSigner: vi.fn(async () => null),
}));

const T0 = Date.UTC(2026, 0, 5, 9, 0, 0);   // invented
const signer = {
  nip44: { decrypt: async (_pk: string, c: string) => c, encrypt: async (_pk: string, p: string) => p },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => ({ ...e, pubkey: 'ownerpk', id: 'id' + Math.random().toString(16).slice(2), sig: 'sig' }),
};
const plans = () => pub.calls.filter((c) => c.what === 'plan');

/** Fresh app modules and an owner device; edit() makes one plan edit with its own debounce out of the way. */
async function fresh() {
  vi.resetModules();
  const { useStore } = await import('../../../store/useStore');
  const { syncNow } = await import('../syncNow');
  const { publishPlanEventsNow } = await import('../syncEngine');
  const { getNostrLog } = await import('../log');
  useStore.setState({
    isAuthenticated: true, nostrSigner: signer as never, nostrPubkey: 'ownerpk', nostrSigningMethod: 'local',
    nostrRelays: ['wss://relay.test'], viewerMode: false, keyProvenance: null, backupVerifiedAt: null,
    planLoaded: true, initialSettingsPullDone: true, viewers: [], nextViewerIndex: 0, planEvents: [],
    pendingViewerRevocations: [], planDirty: false, recordsDirty: false, prefsDirty: false, nostrReconnectNeeded: false,
    lastPlanEventsSyncAt: null, lastPrefsSyncAt: null, lastRecordsSyncAt: null, income: 4000, expenses: 3500,
  } as never);
  const edit = async (pairs: Array<[string, unknown]>) => {
    useStore.getState().emitPlanSets(pairs as never);
    await vi.dynamicImportSettled();
    vi.clearAllTimers();                     // its debounce: the calls in each pin stand for it
  };
  return { useStore, syncNow, publishPlanEventsNow, getNostrLog, edit };
}

describe('the plan publish lane — its pins (5d v1.4)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    pub.calls.length = 0; pub.fail = false; pub.gate = Promise.resolve(); relay.gate = Promise.resolve();
  });
  afterEach(() => { pub.open(); relay.open(); vi.clearAllTimers(); vi.useRealTimers(); });

  it('⭐ A MARK OF ITS OWN — after a plan publish failed, a sync waiting behind a later one that GOES is told it went', async () => {
    const { useStore, syncNow, publishPlanEventsNow, getNostrLog, edit } = await fresh();
    await edit([['income', 5000]]);
    pub.hold(); pub.fail = true;
    const first = publishPlanEventsNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE the first publish is out').toBe(1);
    pub.open();
    expect(await first, 'PREMISE it failed').toBe(false);
    expect(useStore.getState().nostrReconnectNeeded, 'PREMISE Reconnect is up').toBe(true);

    pub.fail = false; pub.hold();                                // the signer answers again, slowly
    const second = publishPlanEventsNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE a second publish is out, and will go').toBe(2);
    let ended: boolean | null = null;
    const sync = syncNow({} as never).then((ok) => { ended = ok; return ok; });
    await vi.advanceTimersByTimeAsync(0);
    expect(ended, 'PREMISE the sync waits behind it').toBe(null);
    expect(plans().length, 'PREMISE nothing more goes out meanwhile').toBe(2);
    pub.open();
    expect(await second, 'PREMISE the second went').toBe(true);
    expect(await sync, 'A MARK OF ITS OWN the sync behind a publish that went is told it went').toBe(true);
    expect(useStore.getState().nostrReconnectNeeded, 'and Reconnect is down').toBe(false);
    expect(getNostrLog().some((e) => e.msg.includes('plan FAILED')), 'and the log says no plan failed').toBe(false);
  });

  it('⭐ IN TURN AFTER A SKIP — once a call was told of a failure ahead, a call made during a later publish still waits behind it, and the run behind sends the edit made meanwhile', async () => {
    const { useStore, publishPlanEventsNow, edit } = await fresh();
    await edit([['income', 5000]]);
    pub.hold(); pub.fail = true;
    const first = publishPlanEventsNow();
    const told = publishPlanEventsNow();                         // waits behind the first
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE one publish is out').toBe(1);
    pub.open();
    expect(await first, 'PREMISE it failed').toBe(false);
    expect(await told, 'PREMISE the call behind it was told so').toBe(false);
    expect(plans().length, 'PREMISE with no attempt of its own').toBe(1);

    pub.fail = false; pub.hold();
    const second = publishPlanEventsNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE a second publish is out').toBe(2);
    await edit([['expenses', 3000]]);                            // made while it goes out
    let settled: boolean | null = null;
    const behind = publishPlanEventsNow().then((ok) => { settled = ok; return ok; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled, 'IN TURN the call made during the second publish waits behind it').toBe(null);
    pub.open();
    expect(await second, 'PREMISE the second went').toBe(true);
    expect(await behind, 'and is told the run behind it went').toBe(true);
    expect(plans().length, 'a third publish, behind the second').toBe(3);
    expect(plans()[2].fields, 'with the edit made meanwhile').toContain('expenses');
    expect(useStore.getState().planDirty, 'nothing left unsent').toBe(false);
  });

  it('⭐ NOT TOLD BEFORE IT WENT — a call made while a publish is going out, with an edit made after that publish read the log, is told it went only once that edit has gone out', async () => {
    const { useStore, publishPlanEventsNow, edit } = await fresh();
    await edit([['income', 5000]]);
    pub.hold();
    const first = publishPlanEventsNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE the first publish is out').toBe(1);
    await edit([['expenses', 3000]]);                            // made after the first read the log
    expect(plans()[0].fields, 'PREMISE the first does not carry it').not.toContain('expenses');
    let goneWhenTold: boolean | null = null;
    const call = publishPlanEventsNow().then((ok) => { goneWhenTold = plans().some((p) => p.fields.includes('expenses')); return ok; });
    pub.open();
    expect(await first, 'PREMISE the first went').toBe(true);
    expect(await call, 'the call is told it went').toBe(true);
    expect(goneWhenTold, 'NOT TOLD BEFORE IT WENT the edit made meanwhile had gone out when the call was told').toBe(true);
    expect(useStore.getState().planDirty, 'nothing left unsent').toBe(false);
  });
});
