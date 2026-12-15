// The sync fixes' leftovers (spec `pbloc-spec-sync-leftovers-v1`; the queue's 5d): one plan publish at a time, one waiting at
// most, and only while something is unsent (m1); the plan's and the prefs' floor never stepping back (m2); a publish
// stamped ahead of the clock said in the log (m3); the owed fan-out's two lines (m4). The pull is held at the relays'
// query, as in removedViewer.test.ts; every publish is recorded in order, never sent, and can be held, refused or found
// too large. Times and figures invented.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const PLAN = 'personal-bloc:plan-events:v1';
const PREFS = 'personal-bloc:prefs:v1';
const RECORDS = 'personal-bloc:records:v1';

const relay = vi.hoisted(() => {
  const r = {
    planContent: '',
    createdAt: 0,
    gate: Promise.resolve() as Promise<void>,
    open: () => {},
    queries: 0,
    hold() { this.gate = new Promise<void>((res) => { this.open = res; }); },
  };
  return r;
});
const pub = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown>>,
  gate: Promise.resolve() as Promise<void>,
  open: () => {},
  fail: false,
  tooLarge: false,      // the plan is refused for its size (the guard's own error)
  hold() { this.gate = new Promise<void>((res) => { this.open = res; }); },
}));

vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync(_relays: string[], filter: Record<string, unknown>) {
      const want = (filter['#d'] as string[] | undefined) ?? [];
      if (want.includes('personal-bloc:plan-events:v1')) {
        relay.queries++;
        await relay.gate;
        if (!relay.planContent) return [];
        return [{ kind: 30078, pubkey: 'ownerpk', created_at: relay.createdAt, tags: [['d', 'personal-bloc:plan-events:v1']], content: relay.planContent, id: 'evA', sig: 'sig' }];
      }
      return [];
    }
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
    publishEncrypted: vi.fn(async (_s: unknown, _pk: string, dTag: string, payload: { events?: Array<{ field: string; value: unknown }> }, _relays: unknown, _timeout: unknown, floor = 0) => {
      const events = payload.events ?? [];
      const call = {
        what: dTag === 'personal-bloc:plan-events:v1' ? 'plan' : dTag === 'personal-bloc:prefs:v1' ? 'prefs' : 'other', dTag, floor,
        fields: events.map((e) => e.field),
        values: Object.fromEntries(events.map((e) => [e.field, e.value])),   // the newest value of each field in the log sent
        viewersSets: events.filter((e) => e.field === 'viewers').map((e) => (e.value as unknown[]).length),
      };
      pub.calls.push(call);
      await pub.gate;
      if (pub.tooLarge && call.what === 'plan') throw new (await import('../syncGuard')).PayloadTooLargeError(dTag, 99_999);
      if (pub.fail) throw new Error('the relays refused it');
      return Math.max(Math.floor(Date.now() / 1000), floor as number);
    }),
    publishViewerSnapshot: vi.fn(async (_s: unknown, viewerHex: string, payload: { revoked?: boolean }) => {
      pub.calls.push({ what: 'viewer', viewerHex, revoked: payload.revoked === true });
      return Math.floor(Date.now() / 1000);
    }),
  };
});

vi.mock('../session', async (orig) => ({
  ...(await orig<typeof import('../session')>()),
  restoreSigner: vi.fn(async () => null),
}));

import { useStore, type ViewerSlot } from '../../../store/useStore';
import { syncNow } from '../syncNow';
import { publishPlanEventsNow, publishViewerSnapshotNow, publishPrefsNow, publishRecordsNowImmediate } from '../syncEngine';
import { journalKnown } from '../journalState';
import { applyRemoteEvent } from '../sync';
import { getNostrLog, clearNostrLog } from '../log';

const signer = {
  nip44: {
    decrypt: async (_pk: string, c: string) => c,
    encrypt: async (_pk: string, p: string) => p,
  },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => ({ ...e, pubkey: 'ownerpk', id: 'id' + Math.random().toString(16).slice(2), sig: 'sig' }),
};
const V: ViewerSlot = { index: 0, pubkeyHex: 'v'.repeat(64), npub: 'npub1vvvvvv', label: 'V', tier: 'trusted', keyVersion: 1 };
const W: ViewerSlot = { index: 0, pubkeyHex: 'w'.repeat(64), npub: 'npub1wwwwww', label: 'W', tier: 'safe', keyVersion: 1 };
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0, 0);   // invented times

const owner = () => useStore.setState({
  isAuthenticated: true, nostrSigner: signer as never, nostrPubkey: 'ownerpk', nostrSigningMethod: 'local',
  nostrRelays: ['wss://relay.test'], viewerMode: false, keyProvenance: null, backupVerifiedAt: null,
  planLoaded: true, initialSettingsPullDone: true, viewers: [], nextViewerIndex: 0, planEvents: [],
  pendingViewerRevocations: [], planDirty: false, recordsDirty: false, prefsDirty: false, nostrReconnectNeeded: false,
  lastPlanEventsSyncAt: null, lastPrefsSyncAt: null, lastRecordsSyncAt: null, income: 4000, expenses: 3500,
} as never);

const plans = () => pub.calls.filter((c) => c.what === 'plan');
const fedTo = (v: ViewerSlot) => pub.calls.filter((c) => c.what === 'viewer' && c.viewerHex === v.pubkeyHex && c.revoked === false);
/** Let the store's dynamic import land and the 2 s debounce fire, with its publish's first turns. */
async function debounce() { await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(2000); await vi.advanceTimersByTimeAsync(0); }
/** One plan edit, with nothing of it left to publish (its own debounce cancelled). */
async function quietEdit(pairs: Array<[string, unknown]>) {
  useStore.getState().emitPlanSets(pairs as never);
  await vi.dynamicImportSettled();
  vi.clearAllTimers();
  useStore.setState({ planDirty: false } as never);
}

describe('the sync fixes\' leftovers — the plan publish\'s lane, its floor, the owed fan-out and the clocks', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    pub.calls.length = 0; pub.fail = false; pub.tooLarge = false; pub.gate = Promise.resolve();
    relay.queries = 0; relay.planContent = ''; relay.createdAt = 0; relay.gate = Promise.resolve();
    clearNostrLog();
    owner();
  });
  afterEach(() => { relay.open(); pub.open(); vi.clearAllTimers(); vi.useRealTimers(); });

  it('⭐ ONE AT A TIME — an edit made while a sync\'s pull is held goes out once, in the merged log; the sync\'s own publish finds nothing unsent', async () => {
    // device B added V in the morning; device A removed V three hours later (B hasn't pulled since)
    useStore.getState().addViewerSlot(V);
    const logB = useStore.getState().planEvents;
    vi.setSystemTime(T0 + 3 * HOUR);
    useStore.getState().removeViewerSlot(V.index);
    const logA = useStore.getState().planEvents;
    await vi.dynamicImportSettled(); vi.clearAllTimers();
    useStore.setState({ viewers: [V], nextViewerIndex: 1, planEvents: logB, planDirty: false } as never);
    relay.planContent = JSON.stringify({ events: logA }); relay.createdAt = Math.floor((T0 + 3 * HOUR) / 1000);
    relay.hold();

    vi.setSystemTime(T0 + 6 * HOUR);
    const run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(relay.queries, 'PREMISE the pull is in flight').toBe(1);
    useStore.getState().emitPlanSets([['income', 5000]]);
    await vi.dynamicImportSettled();
    const armed = vi.getTimerCount();
    await debounce();
    expect(vi.getTimerCount(), 'PREMISE the edit\'s debounce fired (its timer is spent)').toBeLessThan(armed);
    expect(plans().length, 'PREMISE and nothing has gone out while the pull is held').toBe(0);

    relay.open();
    const ok = await run;
    await vi.advanceTimersByTimeAsync(2500); await vi.advanceTimersByTimeAsync(0);
    expect(ok, 'PREMISE the sync ran, and says so').toBe(true);
    expect(plans().length, 'ONE AT A TIME one plan publish, not two').toBe(1);
    expect(plans()[0].fields, 'the edit is in it').toContain('income');
    expect(plans()[0].viewersSets, 'MERGED LOG read after the wait: the other device\'s removal is in it').toContain(0);
    expect(useStore.getState().planDirty, 'and nothing is left unsent').toBe(false);
  });

  it('⭐ MID-PUBLISH EDIT — an edit made while a plan publish is in flight stays unsent, and goes out in the next one', async () => {
    useStore.getState().emitPlanSets([['income', 5000]]);
    pub.hold();
    await debounce();
    expect(plans().length, 'PREMISE the first publish is in flight').toBe(1);
    expect(plans()[0].fields, 'PREMISE it carries the first edit only').toEqual(['income']);

    useStore.getState().emitPlanSets([['expenses', 3000]]);   // while the event is going out
    await vi.dynamicImportSettled();
    pub.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(getNostrLog().filter((e) => e.msg === 'plan events published').length, 'PREMISE the first publish finished').toBe(1);
    expect(useStore.getState().planDirty, 'STILL UNSENT the first publish does not clear what it did not send').toBe(true);

    await vi.advanceTimersByTimeAsync(2500); await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'the second edit\'s own publish').toBe(2);
    expect(plans()[1].fields, 'the second edit goes out').toContain('expenses');
    expect(useStore.getState().planDirty, 'and then nothing is unsent').toBe(false);
  });

  it('⭐ ONE WAITING — every call made while a plan publish is going out shares ONE run behind it; a call made during THAT run waits behind it in turn', async () => {
    useStore.getState().emitPlanSets([['income', 5000]]);
    pub.hold();
    await debounce();
    expect(plans().length, 'PREMISE the first publish is in flight').toBe(1);
    const done: string[] = [];
    const call = (name: string) => publishPlanEventsNow().then((ok) => { done.push(name); return ok; });
    const abc = [call('a'), call('b'), call('c')];
    useStore.getState().emitPlanSets([['expenses', 3000]]);   // made AFTER the three calls, while the first is still going out
    await vi.dynamicImportSettled(); vi.clearAllTimers();     // (its own debounce out of the way: the calls above stand for it)
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE nothing more goes out while the first is held').toBe(1);

    const openFirst = pub.open; pub.hold(); openFirst();      // the first goes; the run behind it is held in its turn
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE the run behind it is going out').toBe(2);
    expect(plans()[1].fields, 'ONE WAITING it reads the log when IT starts: the edit made after it was asked for is in it').toContain('expenses');
    expect(done, 'PREMISE that run is still going out').toEqual([]);

    useStore.getState().emitPlanSets([['income', 6000]]);     // made during the second run, which has already read the log
    await vi.dynamicImportSettled(); vi.clearAllTimers();
    const d = call('d');
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE the call made during the second run waits behind it').toBe(2);
    pub.open();
    expect(await Promise.all([...abc, d]), 'all four are told it went').toEqual([true, true, true, true]);
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'IN TURN a third run, for the call made during the second').toBe(3);
    expect((plans()[1].values as Record<string, unknown>).income, 'PREMISE the second run had not read that edit').toBe(5000);
    expect((plans()[2].values as Record<string, unknown>).income, 'and the third carries it').toBe(6000);
    expect(useStore.getState().planDirty, 'nothing left unsent').toBe(false);
  });

  it('⭐ ONE ATTEMPT — while a publish fails, the calls made meanwhile cost no further attempt: each is told it failed, the edit stays unsent, and the next call sends it', async () => {
    useStore.getState().emitPlanSets([['income', 5000]]);
    pub.hold(); pub.fail = true;
    await debounce();
    expect(plans().length, 'PREMISE the first attempt is in flight').toBe(1);
    const calls = [publishPlanEventsNow(), publishPlanEventsNow(), publishPlanEventsNow()];
    pub.open();
    expect(await Promise.all(calls), 'each is told it failed').toEqual([false, false, false]);
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'ONE ATTEMPT none behind the one that failed (one waiting would make two, a run per call four)').toBe(1);
    expect(useStore.getState().planDirty, 'and the edit is still unsent').toBe(true);
    expect(useStore.getState().nostrReconnectNeeded, 'Reconnect is up: the publish failed').toBe(true);

    pub.fail = false;                                         // the signer answers again
    expect(await publishPlanEventsNow(), 'THE LANE IS FREE the next call publishes').toBe(true);
    expect(plans().length, 'a second attempt, now').toBe(2);
    expect(useStore.getState().planDirty, 'nothing left unsent').toBe(false);
    expect(useStore.getState().nostrReconnectNeeded, 'and Reconnect comes down').toBe(false);
  });

  it('⭐ FAILED AHEAD — a sync waiting behind a plan publish that fails is told so at once, with no attempt of its own; a tap that joined it too; a sync begun after it sends', async () => {
    await quietEdit([['income', 5000]]);
    relay.planContent = JSON.stringify({ events: useStore.getState().planEvents }); relay.createdAt = Math.floor(T0 / 1000);
    relay.hold();
    let ended: boolean | null = null;
    const run = syncNow({} as never).then((ok) => { ended = ok; return ok; });
    await vi.advanceTimersByTimeAsync(0);
    expect(relay.queries, 'PREMISE the pull is in flight').toBe(1);
    useStore.getState().emitPlanSets([['expenses', 3000]]);
    await vi.dynamicImportSettled(); vi.clearAllTimers();     // (its own debounce out of the way: the call below stands for it)
    const ahead = publishPlanEventsNow();                     // the run ahead, by this test's own call: in the lane whatever a debounce does
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE it waits the pull out').toBe(0);
    pub.hold(); pub.fail = true;                              // the signer stops answering
    relay.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE that publish is out, and will fail').toBe(1);
    expect(ended, 'PREMISE the sync waits behind it').toBe(null);
    const tap = syncNow({} as never);                        // a tap on Reconnect now joins the sync under way

    const openFirst = pub.open; pub.hold(); openFirst();      // the first fails; anything sent after it would hang as it did
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'FAILED AHEAD no second attempt behind the one that failed').toBe(1);
    expect(await ahead, 'PREMISE the one ahead failed').toBe(false);
    expect(await run, 'the sync is told so at once — it does not wait out a second timeout').toBe(false);
    expect(await tap, 'and so is the tap that joined it').toBe(false);
    expect(useStore.getState().nostrReconnectNeeded, 'Reconnect is up: the publish failed').toBe(true);
    expect(useStore.getState().planDirty, 'the edit is still unsent').toBe(true);
    expect(getNostrLog().some((e) => e.msg.includes('plan FAILED')), 'the log says which').toBe(true);

    pub.fail = false; pub.open();                             // the signer answers again
    expect(await syncNow({} as never), 'THE NEXT SYNC sends it').toBe(true);
    expect(plans().length, 'one more publish').toBe(2);
    expect(plans()[1].fields, 'with the edit').toContain('expenses');
    expect(useStore.getState().planDirty, 'nothing left unsent').toBe(false);
    expect(useStore.getState().nostrReconnectNeeded, 'and Reconnect comes down').toBe(false);
  });

  it('⭐ NOTHING TO SEND — a plan publish with nothing unsent sends nothing and says all is well; with something unsent it sends', async () => {
    await quietEdit([['income', 5000]]);
    expect(await publishPlanEventsNow(), 'nothing unsent: true').toBe(true);
    expect(plans().length, 'NOTHING TO SEND no event').toBe(0);
    useStore.setState({ planDirty: true } as never);
    expect(await publishPlanEventsNow(), 'PREMISE the same call, with something unsent').toBe(true);
    expect(plans().length, 'PREMISE it publishes').toBe(1);
  });

  it('⭐ ONE FAN-OUT OWED — every fan-out asked for while a pull is held is one fan-out after it; ⭐ OWED AGAIN — and the next held pull is owed its own', async () => {
    useStore.getState().addViewerSlot(W);
    await vi.dynamicImportSettled(); vi.clearAllTimers();
    useStore.setState({ planDirty: false } as never);
    relay.planContent = JSON.stringify({ events: useStore.getState().planEvents }); relay.createdAt = Math.floor(T0 / 1000);
    relay.hold();
    vi.setSystemTime(T0 + HOUR);
    let run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(relay.queries, 'PREMISE the pull is in flight').toBe(1);
    void publishViewerSnapshotNow(); void publishViewerSnapshotNow(); void publishViewerSnapshotNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(fedTo(W).length, 'PREMISE nothing to W while the pull is held').toBe(0);
    relay.open();
    expect(await run, 'PREMISE the sync ran').toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fedTo(W).length, 'ONE FAN-OUT OWED three asks, one fan-out').toBe(1);

    relay.hold();
    vi.setSystemTime(T0 + 2 * HOUR);
    run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(relay.queries, 'PREMISE the second pull is in flight').toBe(2);
    void publishViewerSnapshotNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(fedTo(W).length, 'PREMISE still one while the second pull is held').toBe(1);
    relay.open();
    expect(await run, 'PREMISE the second sync ran').toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fedTo(W).length, 'OWED AGAIN the second pull\'s fan-out went too').toBe(2);
  });

  it('⭐ FLOOR HOLDS — an older copy applied after a newer one leaves the plan\'s floor at the newest seen, and the next publish is stamped past it', async () => {
    await quietEdit([['income', 5000]]);
    const content = JSON.stringify({ events: useStore.getState().planEvents });   // the relays' copy: this device's own log, so nothing to repair
    const newest = Math.floor((T0 + 5 * HOUR) / 1000);
    const older = Math.floor((T0 + 2 * HOUR) / 1000);
    const ev = (created_at: number) => ({ content, created_at, tags: [['d', PLAN]] });
    expect(await applyRemoteEvent(signer as never, 'ownerpk', ev(newest), 1000), 'PREMISE the newer copy applied').toBe(true);
    expect(useStore.getState().lastPlanEventsSyncAt, 'PREMISE the floor is the newer copy\'s').toBe(newest);
    expect(await applyRemoteEvent(signer as never, 'ownerpk', ev(older), 1000), 'PREMISE the older copy applied (a live event, a lagging relay)').toBe(true);
    expect(useStore.getState().lastPlanEventsSyncAt, 'FLOOR HOLDS the newest copy seen, not the last applied').toBe(newest);
    expect(plans().length, 'PREMISE neither copy asked for a repair').toBe(0);

    useStore.getState().emitPlanSets([['expenses', 3000]]);
    await debounce();
    expect(plans().length, 'PREMISE the edit published').toBe(1);
    expect(plans()[0].floor, 'stamped past the newest copy seen').toBe(newest + 1);
  });

  it('PREFS FLOOR (a guard) — an older preferences copy is not applied and leaves its floor alone', async () => {
    const newest = Math.floor((T0 + 5 * HOUR) / 1000);
    const older = Math.floor((T0 + 2 * HOUR) / 1000);
    const ev = (created_at: number, simpleMode: boolean) => ({ content: JSON.stringify({ simpleMode }), created_at, tags: [['d', PREFS]] });
    await applyRemoteEvent(signer as never, 'ownerpk', ev(newest, true), 1000);
    expect(useStore.getState().simpleMode, 'PREMISE the newer copy applied').toBe(true);
    await applyRemoteEvent(signer as never, 'ownerpk', ev(older, false), 1000);
    expect(useStore.getState().lastPrefsSyncAt, 'the floor stays at the newest').toBe(newest);
    expect(useStore.getState().simpleMode, 'and the older copy changed nothing').toBe(true);
  });

  it('RECONNECT (a guard) — a plan publish that fails raises Reconnect and the next that succeeds takes it down, as before 5d', async () => {
    pub.fail = true;
    useStore.getState().emitPlanSets([['income', 5000]]);
    await debounce();
    expect(useStore.getState().nostrReconnectNeeded, 'PREMISE a failed publish raises it').toBe(true);
    expect(useStore.getState().planDirty, 'PREMISE the edit is still unsent').toBe(true);
    pub.fail = false;
    useStore.getState().emitPlanSets([['expenses', 3000]]);
    await debounce();
    expect(plans().length, 'PREMISE two attempts').toBe(2);
    expect(useStore.getState().nostrReconnectNeeded, 'CONTROL the publish that succeeds takes it down').toBe(false);
  });

  it('⭐ AHEAD — a plan publish whose floor runs a day ahead of this device\'s clock is said in the log, with no amount in it; a level one says nothing', async () => {
    useStore.getState().emitPlanSets([['income', 5000]]);
    await debounce();
    const said = () => getNostrLog().filter((e) => e.msg.includes('ahead of this device'));
    expect(plans().length, 'PREMISE a level publish').toBe(1);
    expect(said().length, 'level with the clock: nothing said').toBe(0);

    useStore.setState({ lastPlanEventsSyncAt: Math.floor((Date.now() + 24 * HOUR + 30 * 60_000) / 1000) } as never);   // a peer published with its clock a day fast (and half an hour: the debounce's 2 s pass before the publish)
    useStore.getState().emitPlanSets([['expenses', 3000]]);
    await debounce();
    expect(plans().length, 'PREMISE it still goes out').toBe(2);
    expect(said().map((e) => e.msg), 'AHEAD said once, as a duration').toEqual(['plan publish stamped about 24 hours ahead of this device\'s clock — a device\'s clock is, or was, ahead, or this one\'s is behind']);
    expect(said()[0].msg, 'no amount').not.toMatch(/5000|3000|\$/);

    // the prefs' and the journal's publishes say it of their own floors
    clearNostrLog();
    useStore.setState({ lastPrefsSyncAt: Math.floor((Date.now() + 3 * HOUR + 30 * 60_000) / 1000), prefsDirty: true } as never);
    expect(await publishPrefsNow(), 'PREMISE the prefs published').toBe(true);
    expect(said().map((e) => e.msg), 'AHEAD the prefs').toEqual(['prefs publish stamped about 3 hours ahead of this device\'s clock — a device\'s clock is, or was, ahead, or this one\'s is behind']);
    clearNostrLog();
    const known = journalKnown('ownerpk');
    const seenBefore = known.seenAt;
    known.seenAt = Math.floor((Date.now() + 2 * HOUR + 30 * 60_000) / 1000);
    useStore.setState({ recordsDirty: true } as never);
    await publishRecordsNowImmediate();
    known.seenAt = seenBefore;
    expect(said().map((e) => e.msg), 'AHEAD the journal').toEqual(['journal publish stamped about 2 hours ahead of this device\'s clock — a device\'s clock is, or was, ahead, or this one\'s is behind']);
  });

  it('⭐ OWN STAMP — a newer plan copy applied while this device\'s own event is going out keeps the floor: the publish\'s own stamp never sets it back', async () => {
    useStore.getState().emitPlanSets([['income', 5000]]);
    pub.hold();
    await debounce();
    expect(plans().length, 'PREMISE the publish is in flight').toBe(1);
    const newer = Math.floor((T0 + 5 * HOUR) / 1000);   // another device's copy, stamped ahead of this one's clock
    const content = JSON.stringify({ events: useStore.getState().planEvents });   // the same log: nothing to merge, nothing to repair
    expect(await applyRemoteEvent(signer as never, 'ownerpk', { content, created_at: newer, tags: [['d', PLAN]] }, 1000), 'PREMISE the newer copy applied mid-flight').toBe(true);
    expect(useStore.getState().lastPlanEventsSyncAt, 'PREMISE the floor is the newer copy\'s').toBe(newer);
    pub.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(useStore.getState().planDirty, 'PREMISE the publish finished').toBe(false);
    expect(useStore.getState().lastPlanEventsSyncAt, 'OWN STAMP the floor is still the newest copy seen').toBe(newer);
    useStore.getState().emitPlanSets([['expenses', 3000]]);
    await debounce();
    expect(plans().length, 'PREMISE the next edit published').toBe(2);
    expect(plans()[1].floor, 'and is stamped past it').toBe(newer + 1);
  });

  it('⭐ OWN STAMP, PREFS — the same for preferences; and an older copy arriving afterwards is still not applied', async () => {
    const prefsEv = (created_at: number, simpleMode: boolean) => ({ content: JSON.stringify({ simpleMode }), created_at, tags: [['d', PREFS]] });
    useStore.setState({ prefsDirty: true, simpleMode: false } as never);
    pub.hold();
    const sent = publishPrefsNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(pub.calls.filter((c) => c.what === 'prefs').length, 'PREMISE the prefs publish is in flight').toBe(1);
    const newer = Math.floor((T0 + 5 * HOUR) / 1000);
    const middle = Math.floor((T0 + 2 * HOUR) / 1000);
    await applyRemoteEvent(signer as never, 'ownerpk', prefsEv(newer, true), 1000);
    expect(useStore.getState().simpleMode, 'PREMISE the newer copy applied mid-flight').toBe(true);
    pub.open();
    expect(await sent, 'PREMISE the publish finished').toBe(true);
    expect(useStore.getState().lastPrefsSyncAt, 'OWN STAMP the floor is still the newest copy seen').toBe(newer);
    await applyRemoteEvent(signer as never, 'ownerpk', prefsEv(middle, false), 1000);   // older than the one applied, newer than this device's own stamp
    expect(useStore.getState().simpleMode, 'OLDER COPY not applied over the newer').toBe(true);
  });

  it('⭐ REFUSED AHEAD — the publish ahead in the lane was refused for its size: the sync behind it says so, not "sync ok"', async () => {
    await quietEdit([['income', 5000]]);
    relay.planContent = JSON.stringify({ events: useStore.getState().planEvents }); relay.createdAt = Math.floor(T0 / 1000);
    relay.hold();
    pub.tooLarge = true;
    const run = syncNow({} as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(relay.queries, 'PREMISE the pull is in flight').toBe(1);
    useStore.getState().emitPlanSets([['expenses', 3000]]);
    await debounce();
    expect(plans().length, 'PREMISE the edit\'s publish waits the pull out').toBe(0);
    relay.open();
    const ok = await run;
    await vi.advanceTimersByTimeAsync(0);
    expect(plans().length, 'PREMISE one attempt, refused').toBe(1);
    expect(ok, 'REFUSED AHEAD the sync did not send the plan, and says so').toBe(false);
    const said = getNostrLog().map((e) => e.msg);
    expect(said.some((m) => m.includes('plan TOO LARGE')), 'in the log').toBe(true);
    expect(said.includes('sync ok'), 'never "sync ok"').toBe(false);
    expect(useStore.getState().nostrReconnectNeeded, 'and it is not a signer problem').toBe(false);
  });

  it('RECORDS tag (a guard for the harness) — the names this file mocks are the app\'s', async () => {
    const m = await import('../publish');
    expect([m.PLAN_EVENTS_DTAG, m.PREFS_DTAG, m.RECORDS_DTAG]).toEqual([PLAN, PREFS, RECORDS]);
  });
});
