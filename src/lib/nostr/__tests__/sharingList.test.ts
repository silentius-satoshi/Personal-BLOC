// Sharing (BL74, call 3; spec `pbloc-spec-sharing-v1`) — the sharing list THROUGH THE SYNC ITSELF: one owner key, two of its
// devices opened in turn (each time a fresh module graph on what the device had stored, as a reload is), and one relay that
// keeps the newest event of a kind. The real store actions, pull, merge and publishes; `changeSharing` as the page calls it.
//  1. A change reads the relays first, is made on the merged list, and goes out at once; else nothing is changed.
//  2. Where a stale list is saved last all the same, a removed viewer does not come back; and no two viewers get one number.
//  3. Before a pull has seen the relays' plan, or after one that could not, no viewer is fed and no plan is sent over it.
// No key is made here: a viewer is a plain object whose "key" is its number. Names and times invented (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import type { ViewerSlot } from '../../../store/types';
import { foldPlanEvents } from '../../planEvents/fold';

type Ev = { kind: number; created_at: number; tags: string[][]; content: string; id: string; sig: string; pubkey: string };
const tag = vi.hoisted(() => ({ is: 'mac' }));   // each device's own name in the plan log
const relay = vi.hoisted(() => ({
  events: new Map<string, unknown>(),
  reads: null as Map<string, unknown> | null,    // what a pull is answered with: an older copy (the relay that has the newest is out of reach)
  off: false, refuses: false, slow: false, silent: false,   // refuses: it can be read, and takes nothing; slow: its plan is not in before the time runs out, unless it is given longer; silent: it is there, takes what it is sent, and answers no question
  held: null as Promise<void> | null,            // a publish waits for this
  strict: false, future: true as boolean | number,   // strict: it says no to one older than what it holds, as most do; future: it takes one dated ahead of the clock (a number: so many seconds of it, and no more)
  meets: null as null | ((ev: unknown) => void), then: null as null | ((ev: unknown) => void),   // what happens there as an event of this device's reaches it, and right after it is taken: another device's comes first, or next
  pulls: 0, sent: [] as unknown[], asks: [] as (string[] | undefined)[],   // …and whom each question said it would wait for
  second: null as null | { takes: boolean; events: Map<string, unknown>; alone?: true; mute?: true; keeps?: true },   // two more in the list, alike, always in reach, that answer at once: do they take what they are sent? (`alone` — one more; `mute` — the third answers no question; `keeps` — …and the second takes nothing)
}));
const PLAN = 'personal-bloc:plan-events:v1', FIRST = 'wss://relay.test', SECOND = 'wss://second.test', THIRD = 'wss://third.test';
const dOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 'd')?.[1] ?? '';
vi.mock('nostr-tools/pool', () => ({
  SimplePool: class {
    async querySync(to: string[], filter: Record<string, unknown>, params?: { maxWait?: number }) {
      const want = (filter['#d'] as string[] | undefined) ?? [], of = (events: Map<string, unknown>) => ([...events.values()] as Ev[]).filter((e) => want.includes(dOf(e)));
      const second = to.includes(SECOND) || to.includes(THIRD) ? of(relay.second!.events) : [], with2nd = (first: Ev[]) => [...second, ...first.filter((e) => !second.some((x) => x.id === e.id))];
      if (!to.includes(FIRST)) return second;
      if (want.includes(PLAN)) { relay.pulls++; if (relay.slow && !params?.maxWait) return with2nd(of(relay.events).filter((e) => dOf(e) !== PLAN)); }
      return with2nd(relay.off || relay.silent ? [] : of(relay.reads ?? relay.events));
    }
    publish(relays: string[], ev: Ev) {
      return relays.map(async (url) => {
        if (url !== FIRST) { if (!relay.second!.takes || (relay.second!.keeps && url === SECOND)) throw new Error('blocked: not here'); if (!relay.second!.keeps) relay.second!.events.set(dOf(ev), ev); return 'ok'; }
        if (relay.held) await relay.held;
        if (relay.off || relay.refuses) throw new Error('not taken');
        relay.meets?.(ev);
        if (relay.future !== true && ev.created_at > Date.now() / 1000 + (relay.future || 5)) throw new Error('invalid: created_at too late');
        const prev = relay.events.get(dOf(ev)) as Ev | undefined;
        if (relay.strict && prev && prev.created_at > ev.created_at) throw new Error('replaced: have newer event');
        relay.sent.push(ev); if (!prev || ev.created_at >= prev.created_at) { relay.events.set(dOf(ev), ev); relay.then?.(ev); }
        return 'ok';
      });
    }
    listConnectionStatus() { return new Map([[FIRST, !relay.off]]); }
    close() {}
    subscribeMany() { return { close() {} }; }
  },
}));
// Did it say it was done? (What a relay says, and what the pool makes of it: askRelays.test.ts, on nostr-tools' own pool.)
vi.mock('../askRelays', async (importOriginal) => {
  const real = await importOriginal<typeof import('../askRelays')>();
  return { askRelays: async (...a: Parameters<typeof real.askRelays>) => { relay.asks.push(a[4]); const r = await real.askRelays(...a); const silent = a[0].filter((u) => (u === FIRST && (relay.silent || (relay.slow && !a[3]))) || (u === THIRD && relay.second?.mute)); return silent.length ? { ...r, silent, reached: true } : r; } };
});
vi.mock('../deviceTag', () => ({ getDeviceTag: () => tag.is, getDeviceLabel: () => tag.is }));

type StoreMod = typeof import('../../../store/useStore');
type S = ReturnType<StoreMod['useStore']['getState']>;
let useStore: StoreMod['useStore'], partializeState: StoreMod['partializeState'];
let syncNow: (typeof import('../syncNow'))['syncNow'], changeSharing: (typeof import('../sharingChange'))['changeSharing'];
let journalIdle: (typeof import('../journalState'))['journalIdle'], applyRemoteEvent: (typeof import('../sync'))['applyRemoteEvent'];
const st = () => useStore.getState();
const signer = {
  nip44: { decrypt: async (_pk: string, c: string) => c, encrypt: async (_pk: string, p: string) => p },
  getPublicKey: async () => 'ownerpk',
  signEvent: async (e: Record<string, unknown>) => ({ ...e, pubkey: 'ownerpk', id: 'id' + Math.random().toString(16).slice(2), sig: 'sig' }),
};
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, T = new Date(2026, 5, 10, 12).getTime();
let stored: Record<string, unknown> = {};   // what each device keeps: the store's own persisted blob
const realTimeout = globalThis.setTimeout;
const breath = () => new Promise<void>((done) => { realTimeout(done, 1); });
async function passes(ms: number) {
  for (let t = 0; t < ms; t += 400) { await vi.advanceTimersByTimeAsync(400); for (let i = 0; i < 3; i++) { await breath(); await journalIdle(); } }
}
/** The app is opened on a device at a time; it syncs first, unless `synced` is false — opened, and no pull yet this session. */
async function on(device: string, at: number, act: () => unknown = () => {}, { synced = true } = {}) {
  vi.setSystemTime(at); vi.resetModules(); tag.is = device;
  ({ useStore, partializeState } = await import('../../../store/useStore'));
  ({ syncNow } = await import('../syncNow')); ({ changeSharing } = await import('../sharingChange')); ({ journalIdle } = await import('../journalState')); ({ applyRemoteEvent } = await import('../sync'));
  useStore.setState({ planLoaded: true, ...(stored[device] as object ?? {}), isAuthenticated: true, nostrSigner: signer as never, nostrPubkey: 'ownerpk', nostrSigningMethod: 'local',
    nostrRelays: [FIRST, ...(relay.second ? [SECOND, ...(relay.second.alone ? [] : [THIRD])] : [])], nostrAuthEnabled: true, keyProvenance: null, backupVerifiedAt: null } as never);
  if (synced) { await syncNow({} as never); await passes(400); }
  await act();
  await passes(4000);
  stored[device] = JSON.parse(JSON.stringify(partializeState(st()))); vi.clearAllTimers();
}
/** `changeSharing`, with time passing while it waits. `told` — what is looked at in the very moment it says its word. */
async function change(make: Parameters<typeof changeSharing>[1], told: () => void = () => {}) {
  let made: string | undefined; void changeSharing({} as never, make).then((r) => { made = r; told(); });
  for (let i = 0; i < 60 && made === undefined; i++) await passes(400);
  return made;
}
const keyOf = (index: number) => index.toString(16).padStart(2, '0').repeat(32);   // the "key" a number gives
const NUMBER: Record<string, number> = { Ann: 0, Ben: 1, Cy: 2 };   // plain numbers here; the page draws one for each (A NUMBER EACH)
const add = (label: string) => st().addViewerSlot({ index: NUMBER[label], pubkeyHex: keyOf(NUMBER[label]), npub: `npub1${label}`, label, tier: 'safe', keyVersion: 1 });
const labels = (device: string) => (stored[device] as S).viewers.map((v: ViewerSlot) => v.label);
const labels_now = () => st().viewers.map((v) => v.label);
const planOnRelay = () => (JSON.parse((relay.events.get(PLAN) as Ev).content) as { events: S['planEvents'] }).events;
const sentTo = (key: string) => (relay.sent as Ev[]).filter((e) => dOf(e).endsWith(key)).map((e) => ((JSON.parse(e.content) as { revoked?: boolean }).revoked ? 'tombstone' : 'plan'));
const copy = () => new Map(relay.events);
/** An entry logged on the device in hand; its publish goes out. */
const entry = async (id: string) => { st().addDayEvent({ id, date: '2026-06-10', ts: Date.now(), kind: 'draw', amount: 100, memo: '' } as never); await passes(1200); };
const journalOut = () => (relay.sent as Ev[]).some((e) => dOf(e).startsWith('personal-bloc:records') || dOf(e).startsWith('personal-bloc:journal'));

/** Both devices hold Ann (0) and Ben (1). Then the Mac removes Ann and adds Cy (2); the phone has not synced since. */
async function apart() {
  await on('mac', T, () => { add('Ann'); add('Ben'); });
  await on('phone', T + HOUR);
  expect(labels('phone'), 'premise: the phone holds both').toEqual(['Ann', 'Ben']);
  const before = copy();
  await on('mac', T + 2 * HOUR, () => { st().removeViewerSlot(0); add('Cy'); });
  relay.sent = [];
  return before;
}

describe('⭐ the sharing list, on two devices', () => {
  beforeEach(() => { stored = {}; Object.assign(relay, { events: new Map(), reads: null, off: false, refuses: false, slow: false, silent: false, held: null, strict: false, future: true, meets: null, then: null, pulls: 0, sent: [], asks: [], second: null }); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

  it('⭐ SYNC FIRST — a change on a phone that is behind is made on the list as the relays have it, and goes out at once: who the Mac removed stays out, who it added stays in', async () => {
    // Mutations: changeSharing without its read → red (Ann is back, Cy is gone); without its publish → red (the relays' list)
    await apart();
    await on('phone', T + 3 * HOUR, async () => {
      expect(st().viewers.map((v) => v.label), 'SYNC FIRST premise: the phone is behind').toEqual(['Ann', 'Ben']);
      expect(await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), 'SYNC FIRST').toBe('sent');
      const lists = planOnRelay().filter((e) => e.field === 'viewers'), last = lists[lists.length - 1].value as ViewerSlot[];
      expect(last.map((v) => [v.label, v.tier]), 'SYNC FIRST the relays have it at once').toEqual([['Ben', 'trusted'], ['Cy', 'safe']]);
    }, { synced: false });
    await on('mac', T + 4 * HOUR);
    expect([labels('phone'), labels('mac')], 'SYNC FIRST both devices').toEqual([['Ben', 'Cy'], ['Ben', 'Cy']]);
    expect(sentTo(keyOf(0)).filter((x) => x !== 'tombstone'), 'SYNC FIRST Ann is sent nothing').toEqual([]);
    expect(sentTo(keyOf(1)), 'SYNC FIRST Ben is sent his plan').toContain('plan');
  }, 60_000);

  it('⭐ NO CONNECTION — where the relays can\'t be read nothing is changed, here or there', async () => {
    // Mutation: a pull that found no relay counted as read → red
    await apart();
    await on('phone', T + 3 * HOUR, async () => {
      const log = st().planEvents, make = vi.fn(); relay.off = true;
      expect(await change(make), 'NO CONNECTION').toBe('not-synced');
      expect([make.mock.calls.length, st().planEvents === log, relay.sent.length], 'NO CONNECTION nothing made, nothing sent').toEqual([0, true, 0]);
    }, { synced: false });
  }, 60_000);

  it('⭐ ITS OWN READ — a sync already under way read the relays before the tap, two seconds ago or half a one: the change is made on what a look after it finds', async () => {
    // Mutations: the sync that was under way will do (no look right before the change) → red: the list from before the Mac's removal; one a moment old will do → red, the second
    const before = await apart(), now = copy(), phone = stored.phone;
    for (const ms of [800, 400]) {
      stored.phone = phone; relay.events = new Map(now);
      await on('phone', T + 3 * HOUR, async () => {
        let let_go = () => {}; relay.held = new Promise((r) => { let_go = r; });
        relay.reads = before; useStore.setState({ prefsDirty: true } as never);   // something to send, so the sync is held at its publish (and not the plan, which has a look of its own)
        const run = syncNow({} as never); await passes(ms);
        expect([relay.pulls > 0, st().viewers.map((v) => v.label)], 'ITS OWN READ premise: it read the older copy').toEqual([true, ['Ann', 'Ben']]);
        relay.reads = now; const pulls = relay.pulls, on_: string[][] = [];
        const made = change(() => { on_.push(labels_now()); st().updateViewerSlot(1, { tier: 'trusted' }); }); await passes(ms);
        relay.held = null; let_go(); await run;
        expect(await made, 'ITS OWN READ').toBe('sent');
        expect([on_, relay.pulls - pulls >= 2, labels_now()], `ITS OWN READ ${2 * ms} ms on: made on the list as it is there, and read back`).toEqual([[['Ben', 'Cy']], true, ['Ben', 'Cy']]);
      }, { synced: false });
    }
  }, 60_000);

  it('⭐ NOT ITS READ — a copy the live connection brings while the change\'s own sync finds no relay is no read of them; one begun by someone else as the shared sync ends is waited for', async () => {
    // Mutation: whatever settled the plan last counts → red: made on the older copy
    const before = await apart(), now = copy(), older = before.get(PLAN) as Ev;
    await on('phone', T + 3 * HOUR, async () => {
      let let_go = () => {}; relay.held = new Promise((r) => { let_go = r; });
      relay.off = true; useStore.setState({ prefsDirty: true } as never);   // something to send, so the sync is held at its publish, its pull over
      const make = vi.fn(), made = change(make); await passes(800);
      expect(await applyRemoteEvent(signer as never, 'ownerpk', older, 1000), 'NOT ITS READ premise: the live copy is taken in').toBe(true);
      relay.held = null; let_go();
      expect([await made, make.mock.calls.length], 'NOT ITS READ').toEqual(['not-synced', 0]);
    }, { synced: false });
    relay.off = false; relay.events = now;
    await on('phone', T + 4 * HOUR, async () => {
      let let_go = () => {}; relay.held = new Promise((r) => { let_go = r; }); st().emitPlanSets([['income', 5000]]);
      void syncNow({} as never).then(() => syncNow({} as never)); await passes(800);   // someone else, first in line for the end of the one under way
      const made = change(() => st().updateViewerSlot(1, { tier: 'trusted' })); await passes(800);
      relay.held = null; let_go();
      expect([await made, st().viewers.map((v) => [v.label, v.tier])], 'NOT ITS READ the one begun meanwhile is').toEqual(['sent', [['Ben', 'trusted'], ['Cy', 'safe']]]);
    }, { synced: false });
  }, 60_000);

  it('⭐ KEPT — the relays can be read but take nothing: the change is made here, said, and the next sync sends it', async () => {
    // Mutation: a publish that failed said as sent → red
    await on('mac', T, () => { add('Ann'); add('Ben'); });
    await on('phone', T + HOUR, async () => {
      relay.refuses = true;
      expect(await change(() => st().removeViewerSlot(0)), 'KEPT').toBe('kept');
      expect([st().viewers.map((v) => v.label), st().planDirty], 'KEPT made here, and still to send').toEqual([['Ben'], true]);
      relay.refuses = false;
    });
    await on('phone', T + 2 * HOUR); await on('mac', T + 3 * HOUR);
    expect(labels('mac'), 'KEPT sent by the next sync').toEqual(['Ben']);
  }, 60_000);

  it('⭐ KEPT, AND ONE MORE — a change kept here goes with the next one, though the relay turned it down once more just before: the list it is made on is this device\'s own, and not the last one the relays showed', async () => {
    // Mutation: the last list seen in a copy, however old, taken for another device's word on this change → red: Ben, switched on, is off again
    await on('mac', T, () => { add('Ann'); add('Ben'); });
    await on('mac', T + HOUR, async () => {
      relay.refuses = true; expect(await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), 'KEPT, AND ONE MORE premise').toBe('kept'); relay.refuses = false;
      let turned = 0; relay.meets = (ev) => { if (dOf(ev as Ev) === PLAN && turned++ < 2) throw new Error('rate-limited: slow down'); };   // (twice: it goes once more at once, as of now)
      expect([await change(() => st().updateViewerSlot(0, { tier: 'trusted' })), turned > 2], 'KEPT, AND ONE MORE').toEqual(['sent', true]); relay.meets = null;
      expect((planOnRelay().filter((e) => e.field === 'viewers').pop()!.value as ViewerSlot[]).map((v) => v.tier), 'KEPT, AND ONE MORE').toEqual(['trusted', 'trusted']);
    });
  }, 60_000);

  it('⭐ A NEW KEY — relays that say they hold nothing of this key\'s are read: the first viewer can be added; and where they have lost the plan a change puts it back, whole. One that does not answer has said nothing: nothing is changed', async () => {
    // Mutations: "I hold none" never taken for an answer → red (no first viewer); silence taken for one → red (made, and sent, over a plan unseen); nothing sent to the one that answers → red (the last lines: no first viewer, ever)
    await on('mac', T, async () => { expect(await change(() => { add('Ann'); }), 'A NEW KEY').toBe('sent'); }, { synced: false });
    expect(labels('mac'), 'A NEW KEY added').toEqual(['Ann']);
    await on('mac', T + HOUR, async () => {
      const make = vi.fn(); relay.silent = true; relay.sent = [];
      expect([await change(make), await change(make), make.mock.calls.length, relay.sent.length], 'A NEW KEY it does not answer, tried twice').toEqual(['not-synced', 'not-synced', 0, 0]);
      relay.silent = false; relay.events = new Map();
      expect(await change(() => { add('Ben'); }), 'A NEW KEY it lost everything, and says so').toBe('sent');
      expect((planOnRelay().filter((e) => e.field === 'viewers').pop()!.value as ViewerSlot[]).map((v) => v.label), 'A NEW KEY the whole plan is there again').toEqual(['Ann', 'Ben']);
    }, { synced: false });
    Object.assign(relay, { events: new Map(), silent: true, second: { takes: true, events: new Map() } });   // another new key, nothing set yet, with a relay in its list that never answers
    await on('other', T + 2 * HOUR, async () => { expect(await change(() => { add('Ann'); }), 'A NEW KEY one relay never answers: its plan goes to the other first, and is read there, in the one tap').toBe('sent'); }, { synced: false });
    expect(labels('other'), 'A NEW KEY added').toEqual(['Ann']);
  }, 60_000);

  it('⭐ NO PLAN HERE — a device that has not loaded the plan holds no list to change: nothing is changed, and nothing said to be', async () => {
    // Mutation: the plan's own check out → red: "kept", over a store that refused the change
    await on('mac', T, async () => {
      useStore.setState({ planLoaded: false }); const make = vi.fn();
      expect([await change(make), make.mock.calls.length], 'NO PLAN HERE').toEqual(['not-synced', 0]);
    }, { synced: false });
  }, 60_000);

  it('⭐ NEVER AGAIN — a stale list saved last (the relay with the newest was out of reach) does not bring a removed viewer back: gone on every device, and told so again', async () => {
    // Mutation: the fold without its filter → red: Ann is back on both, and is sent the plan for good
    const before = await apart();
    await on('phone', T + 3 * HOUR, async () => {
      relay.reads = before;
      expect(await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), 'NEVER AGAIN premise: made on the older copy').toBe('sent');
      expect(st().viewers.map((v) => v.label), 'NEVER AGAIN premise: Ann is in the list saved last').toEqual(['Ann', 'Ben']);
      relay.reads = null;
    }, { synced: false });
    await on('mac', T + 4 * HOUR); await on('phone', T + 5 * HOUR); await on('mac', T + 6 * HOUR);
    expect([labels('mac'), labels('phone')], 'NEVER AGAIN (Cy is not in the list saved last: a limit, the spec\'s §11)').toEqual([['Ben'], ['Ben']]);
    expect(sentTo(keyOf(0)).pop(), 'NEVER AGAIN the last thing sent to her').toBe('tombstone');
    relay.sent = []; await on('phone', T + 7 * HOUR, () => st().emitPlanSets([['income', 5100]]));
    expect([sentTo(keyOf(0)), sentTo(keyOf(1))], 'NEVER AGAIN an edit since feeds Ben, not her').toEqual([[], ['plan']]);
  }, 60_000);

  it('⭐ HER NEW KEY TOO — a viewer removed on the Mac, and given a new key on a phone that had not heard: she is out, though the phone\'s list is saved last; a removal ends the person, not one key of theirs', async () => {
    // Mutations: the removal without her number → red; the fold by the key alone → red: she is back with the new key, and fed for good
    const before = await apart(), NEW = 'e'.repeat(64);
    await on('phone', T + 3 * HOUR, async () => {
      relay.reads = before;
      expect(await change(() => st().updateViewerSlot(0, { pubkeyHex: NEW, npub: 'npub1e', keyVersion: 2 })), 'HER NEW KEY TOO premise: made on the older copy').toBe('sent');
      relay.reads = null;
    }, { synced: false });
    expect(sentTo(NEW), 'HER NEW KEY TOO premise: the phone feeds her at the new key').toEqual(['plan']);
    await on('mac', T + 4 * HOUR); await on('phone', T + 5 * HOUR); await on('mac', T + 6 * HOUR);
    expect([labels('mac'), labels('phone')], 'HER NEW KEY TOO').toEqual([['Ben'], ['Ben']]);
    expect([sentTo(NEW).pop(), sentTo(keyOf(0)).pop()], 'HER NEW KEY TOO the last thing sent to either').toEqual(['tombstone', 'tombstone']);
  }, 60_000);

  it('⭐ A NUMBER EACH — a new viewer\'s number is drawn, not counted up from the list this device happens to hold: no two devices give one number, and so one key, to two people', async () => {
    // Mutations: a count, or one of a few → red; 32 of its bits alone → red (the range); drawn by Math.random, which can be guessed → red
    const dice = vi.spyOn(Math, 'random').mockReturnValue(0.25), { newViewerNumber } = await import('../sharingChange'), drawn = Array.from({ length: 5000 }, newViewerNumber); dice.mockRestore();
    expect(new Set(drawn).size, 'A NUMBER EACH no two the same').toBe(5000);
    expect(drawn.every((n) => n >= 0 && n < 2 ** 52 && /^\d+$/.test(`${n}`) && Number(JSON.stringify(n)) === n), 'A NUMBER EACH whole, as the key reads it and the log keeps it').toBe(true);
    const upper = drawn.filter((n) => n >= 2 ** 51).length;
    expect(upper > 2200 && upper < 2800, `A NUMBER EACH over the whole range (${upper} of 5,000 in its upper half)`).toBe(true);
  });

  it('⭐ FOUR WORDS — what a new token is locked with is made up here: four words of the app\'s own list, read out as they stand, any of the 2,048 as likely as the next', async () => {
    // Mutations: three words → red; the first half of the list alone → red; drawn by Math.random, which can be guessed → red
    const { newPassphrase } = await import('../sharingChange'), { wordlist } = await import('@scure/bip39/wordlists/english.js'), dice = vi.spyOn(Math, 'random').mockReturnValue(0.25);
    const at = new Map(wordlist.map((w, i) => [w, i])), made = Array.from({ length: 5000 }, newPassphrase); dice.mockRestore(); const drawn = made.flatMap((p) => p.split(' ')).map((w) => at.get(w) ?? NaN);
    expect([made.every((p) => /^([a-z]+ ){3}[a-z]+$/.test(p)), drawn.some(Number.isNaN), new Set(made).size], 'FOUR WORDS of the list, none twice').toEqual([true, false, 5000]);
    const upper = drawn.filter((i) => i >= 1024).length;
    expect(upper > 9600 && upper < 10_400 && new Set(drawn).size > 2030, `FOUR WORDS over the whole list (${upper} of 20,000 in its second half, ${new Set(drawn).size} different)`).toBe(true);
  });

  it('⭐ UPDATED HERE — a device last run on a build that knew nothing of the removed keys holds the list as that build had it: its first sync sets it right, though the log brings nothing new', async () => {
    // Mutations: the list set only where the log has moved → red: Ann stays on this phone, and is sent the plan at every edit; the list alone, not who was removed → red
    await apart(); await on('phone', T + 3 * HOUR);
    const phone = stored.phone as S & Record<string, unknown>;   // the same log; the list as the last word alone would have it
    stored.phone = { ...phone, viewers: [{ ...phone.viewers[0], index: 0, pubkeyHex: keyOf(0), label: 'Ann' }, ...phone.viewers] };
    relay.sent = []; await on('phone', T + 4 * HOUR, () => st().emitPlanSets([['income', 5100]]));
    expect(labels('phone'), 'UPDATED HERE').toEqual(['Ben', 'Cy']);
    expect(sentTo(keyOf(0)).filter((x) => x !== 'tombstone'), 'UPDATED HERE nothing to her').toEqual([]);
    stored.phone = { ...stored.phone as S, removedViewers: [] }; await on('phone', T + 5 * HOUR);
    expect((stored.phone as S).removedViewers, 'UPDATED HERE and the keys never to be used again').toEqual((stored.mac as S).removedViewers);
  }, 60_000);

  it('⭐ NOT BEFORE THE FIRST PULL — an entry logged before this session has read the relays feeds no one; once they are read, those in the list', async () => {
    // Mutation: the fan-out without its wait → red: Ann, removed on the Mac, is sent the plan again
    await apart();
    await on('phone', T + 3 * HOUR, async () => {
      await entry('e1');
      expect(journalOut(), 'NOT BEFORE THE FIRST PULL premise: the entry went out').toBe(true);
      expect([sentTo(keyOf(0)), sentTo(keyOf(1))], 'NOT BEFORE THE FIRST PULL').toEqual([[], []]);
      await syncNow({} as never); await passes(1200);
      expect([sentTo(keyOf(0)).includes('plan'), sentTo(keyOf(1)).includes('plan')], 'NOT BEFORE THE FIRST PULL then Ben, not Ann').toEqual([false, true]);
    }, { synced: false });
  }, 60_000);

  it('⭐ READ NOTHING — a pull that found no relay, or one that does not answer, the session\'s first or a later one, is no read of the list: an entry logged after it feeds no one, and the app is left with something to send; the next that reads the relays sends Ben his copy, and Ann hers of nothing', async () => {
    // Mutations: the session's first pull is enough, whatever it read → red, both; any pull that read is → red, the later one; nothing left owed → red: Ben waits for the next change; the journal called unsent for it → red: all of it is sent again at every try
    const before = await apart(), now = copy(), phone = stored.phone;
    for (const [when, how] of [['the first', 'off'], ['a later one', 'off'], ['the first', 'silent'], ['a later one', 'silent']] as const) {
      stored.phone = phone; relay.events = new Map(now);
      await on('phone', T + 3 * HOUR, async () => {
        if (when === 'a later one') { relay.events = new Map(before); await syncNow({} as never); await passes(400); relay.events = new Map(now); }
        relay[how] = true; await syncNow({} as never); await syncNow({} as never); relay[how] = false; relay.sent = [];
        expect(st().viewers.map((v) => v.label), `READ NOTHING ${when}: premise: the phone has not heard`).toEqual(['Ann', 'Ben']);
        await entry('e1');
        expect(journalOut(), `READ NOTHING ${when}: premise: the entry went out`).toBe(true);
        expect([sentTo(keyOf(0)), sentTo(keyOf(1)), st().viewerCopiesOwed, st().planDirty, st().recordsDirty], `READ NOTHING ${when}: no one is fed, and that is owed; the plan and the journal are not`).toEqual([[], [], true, false, false]);
        const sent = relay.sent.length; relay[how] = true; for (let times = 0; times < 3; times++) { await syncNow({} as never); await passes(1200); } relay[how] = false;
        expect(relay.sent.length, `READ NOTHING ${when}: nothing goes while they can't be read`).toBe(sent);
        await syncNow({} as never); await passes(1200);
        expect([sentTo(keyOf(0)).filter((x) => x !== 'tombstone'), sentTo(keyOf(1)), st().viewerCopiesOwed], `READ NOTHING ${when}: then Ben, not Ann; nothing owed`).toEqual([[], ['plan'], false]);
      }, { synced: false });
    }
  }, 60_000);

  it('⭐ NOT OVER A PLAN UNSEEN — a phone that has not heard of the Mac\'s removal, and whose pulls found no relay, or one that answers no question, however often it is asked: nothing of its own goes over the plan there; once a pull has read it the merged plan goes, and Ann was sent nothing. One too slow to give the plan is given longer at once: one tap does. One that says it holds none is given it', async () => {
    // Mutations: the plan publish without its check → red, the first two; a relay's silence taken for "none" → red, the last two; not given longer → red, the slow one; its word not taken → red, the last line
    await apart(); const now = copy(), there = () => (relay.events.get(PLAN) as Ev | undefined)?.id, phone = stored.phone;
    for (const [why, how] of [['no relay', 'off'], ['one that does not answer', 'silent'], ['a slow one', 'slow']] as const) {
      stored.phone = phone; Object.assign(relay, { events: new Map(now), sent: [] });
      await on('phone', T + 3 * HOUR, async () => {
        relay[how] = true; st().emitPlanSets([['income', 5200]]);
        if (how === 'slow') expect(await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), `NOT OVER A PLAN UNSEEN ${why}: one tap`).toBe('sent');
        else {
          for (let times = 0; times < 4; times++) { await syncNow({} as never); await passes(times ? 1200 : 3000); }
          await entry('e0');
          expect([there(), st().planDirty, sentTo(keyOf(0)), sentTo(keyOf(1))], `NOT OVER A PLAN UNSEEN ${why}: it waits, though asked four times, and an entry logged`).toEqual([(now.get(PLAN) as Ev).id, true, [], []]);
          relay[how] = false; await syncNow({} as never); await passes(1200);
        }
        await entry('e1');
        expect([planOnRelay().some((e) => e.field === 'income' && e.value === 5200), planOnRelay().some((e) => e.field === 'removedViewers'), st().planDirty], `NOT OVER A PLAN UNSEEN ${why}: the merged plan`).toEqual([true, true, false]);
        expect([labels_now(), sentTo(keyOf(0)).filter((x) => x !== 'tombstone')], `NOT OVER A PLAN UNSEEN ${why}: the list, and Ann`).toEqual([['Ben', 'Cy'], []]);
        relay.slow = false; relay.events.delete(PLAN);
        await syncNow({} as never); expect(there(), `NOT OVER A PLAN UNSEEN ${why}: it says it holds none: put back`).toBeDefined();
      }, { synced: false });
    }
  }, 60_000);

  it('⭐ A RESTORED PHONE — a backup put on a new phone before its first sync, where the relay does not answer: its plan waits, and no one is added to a list it has not read; then it goes merged, as it does at once on a line that is only slow: the list as the relays had it, and the setting the backup brought', async () => {
    // Mutation: a relay's silence taken for "none" → red, both: the restored plan stands alone on the relay, and the list with it is gone from there
    await apart(); const now = copy();
    for (const how of ['silent', 'slow'] as const) {
      relay.events = new Map(now); relay.sent = []; delete stored.new;
      await on('new', T + 3 * HOUR, async () => {
        expect([st().viewers.length, st().lastPlanEventsSyncAt], `A RESTORED PHONE ${how}: premise: it has never seen the plan`).toEqual([0, null]);
        relay[how] = true; st().emitPlanSets([['income', 4100]]);        // what a restore writes; the backup carries no list
        if (how === 'silent') {
          const make = vi.fn(); await syncNow({} as never); await passes(2800);
          expect([(relay.events.get(PLAN) as Ev).id, st().planDirty], `A RESTORED PHONE ${how}: it waits`).toEqual([(now.get(PLAN) as Ev).id, true]);
          expect([await change(make), make.mock.calls.length], `A RESTORED PHONE ${how}: no one added`).toEqual(['not-synced', 0]); relay.silent = false;
        }
        await syncNow({} as never); await passes(1200); relay.slow = false;
        expect([labels_now(), planOnRelay().filter((e) => e.field === 'income').pop()!.value, st().planDirty], `A RESTORED PHONE ${how}: merged`).toEqual([['Ben', 'Cy'], 4100, false]);
      }, { synced: false });
    }
  }, 60_000);

  it('⭐ ONE SPEAKS FOR ITSELF — beside the relay that has the plan, and does not answer, another says it holds none: this device\'s older plan is not sent to the silent one, no one is fed, no change is made. One that keeps nothing is never taken for the rest; one that takes what it is sent has the plan from then on, and the next change goes', async () => {
    // Mutations: whoever answers speaks for all → red, both; the plan sent to every relay → red, both; to none → red, the one that takes it
    await apart(); const now = copy(), phone = stored.phone, there = () => (relay.events.get(PLAN) as Ev).id;
    for (const takes of [false, true]) {
      stored.phone = phone; const events = new Map<string, unknown>(); Object.assign(relay, { events: new Map(now), sent: [], silent: true, second: { takes, events } });
      await on('phone', T + 3 * HOUR, async () => {
        const make = vi.fn(() => st().updateViewerSlot(1, { tier: 'trusted' as const }));
        expect([await change(make), make.mock.calls.length], `ONE SPEAKS FOR ITSELF (takes: ${takes}) no change is made`).toEqual(['not-synced', 0]); await passes(1200);
        expect([events.size, st().planDirty], `ONE SPEAKS FOR ITSELF (takes: ${takes}) and an older plan is not put there unasked`).toEqual([0, false]);
        st().emitPlanSets([['income', 5200]]); await passes(3000); if (!takes) await entry('e1');
        expect([there(), sentTo(keyOf(0)), sentTo(keyOf(1)), [...events.keys()].filter((d) => d.includes(':viewer:'))], `ONE SPEAKS FOR ITSELF (takes: ${takes}) the silent one is left alone, and no one is fed`).toEqual([(now.get(PLAN) as Ev).id, [], [], []]);
        expect([events.has(PLAN), st().planDirty], `ONE SPEAKS FOR ITSELF (takes: ${takes}) the plan is where it is taken, and the copies wait; where it isn't, it is owed itself`).toEqual([takes, !takes]); expect(st().viewerCopiesOwed, `ONE SPEAKS FOR ITSELF (takes: ${takes}) the copies`).toBe(takes);
        if (takes) expect(await change(make), 'ONE SPEAKS FOR ITSELF then it is read there').toBe('sent');
        else {
          relay.silent = false; await syncNow({} as never); await passes(1200);
          expect([there() === (now.get(PLAN) as Ev).id, labels_now(), planOnRelay().some((e) => e.field === 'removedViewers'), sentTo(keyOf(0)).filter((x) => x !== 'tombstone')], 'ONE SPEAKS FOR ITSELF the other answers: it goes there, merged').toEqual([false, ['Ben', 'Cy'], true, []]);
        }
      }, { synced: false });
    }
  }, 60_000);

  it('⭐ ONE OF THREE — the Mac\'s change is on two relays, and the phone hears the third alone, which missed it: what that one shows is taken in, and is not the last word. Nothing is changed on it, and no one is fed; what is done on the phone goes there, and stays owed. Once a second answers, all of it goes, on the list as it is', async () => {
    // Mutations: one relay's word enough → red: the change is made on the older list (Cy is off it for good), and Ann is sent the plan
    const before = await apart(), now = copy(), events = new Map(before);
    Object.assign(relay, { events: new Map(now), sent: [], silent: true, second: { takes: true, events, mute: true } });
    await on('phone', T + 3 * HOUR, async () => {
      const make = vi.fn(() => st().updateViewerSlot(1, { tier: 'trusted' as const }));
      expect([await change(make), make.mock.calls.length], 'ONE OF THREE nothing is changed').toEqual(['not-synced', 0]);
      st().emitPlanSets([['income', 5200]]); await passes(3000); await entry('e1');
      const fed = [...events].filter(([d, e]) => d.includes(':viewer:') && e !== before.get(d));
      expect([fed, sentTo(keyOf(0)), (events.get(PLAN) as Ev).content.includes('5200'), st().planDirty, st().viewers.length], 'ONE OF THREE no one is fed; the edit is there, and still owed').toEqual([[], [], true, true, 2]);
      expect([[...events].some(([d, e]) => d.includes(':records:') && e !== before.get(d)), st().recordsDirty], 'ONE OF THREE the entry waits (Batch 3b): one of three is too few to know the last').toEqual([false, true]);
      relay.silent = false; await syncNow({} as never); await passes(1200);
      expect([labels_now(), st().planDirty, sentTo(keyOf(0)).filter((x) => x !== 'tombstone'), sentTo(keyOf(1)), planOnRelay().some((e) => e.value === 5200)], 'ONE OF THREE then all of it (Ben: a copy with the entry, one with the plan)').toEqual([['Ben', 'Cy'], false, [], ['plan', 'plan'], true]);
      expect(await change(make), 'ONE OF THREE and the change').toBe('sent');
    }, { synced: false });
  }, 60_000);

  it('⭐ BEFORE IT LEAVES — a phone put away after the look, while its signer still has the plan, or a copy, in hand: what goes out hours later is dated as it was begun, so it takes the place of nothing sent since: not the Mac\'s removal, nor Ann\'s tombstone. The next sync merges, and sends', async () => {
    // Mutation: dated once the signer has locked it → red: the Mac's removal is undone on the relay, and Ann holds the plan again
    const before = await apart(), now = copy(), phone = stored.phone, seal = vi.spyOn(signer.nip44, 'encrypt'), ANN = `personal-bloc:viewer:v2:${keyOf(0)}`;
    for (const what of ['the plan', 'a copy'] as const) {
      stored.phone = phone; relay.events = new Map(before);
      await on('phone', T + 90 * MIN, async () => {
        let let_go = () => {}; const held = new Promise<void>((r) => { let_go = r; });
        seal.mockImplementation(async (to, text) => { if (what === 'the plan' ? text.startsWith('{"events"') : to === keyOf(0)) await held; return text; });
        if (what === 'the plan') { st().emitPlanSets([['income', 5400]]); await passes(3000); } else await entry('e1');
        relay.events = new Map(now); vi.setSystemTime(T + 5 * HOUR); relay.sent = []; let_go(); await passes(1200);   // (its timers stood still)
        const there = (d: string) => (relay.events.get(d) as Ev).id;
        expect([(relay.sent as Ev[]).some((e) => dOf(e) === (what === 'the plan' ? PLAN : ANN)), there(PLAN) === (now.get(PLAN) as Ev).id, there(ANN) === (now.get(ANN) as Ev).id], `BEFORE IT LEAVES ${what}: it went, and took no one's place`).toEqual([true, true, true]);
        seal.mockImplementation(async (_to, text) => text);
        await syncNow({} as never); await passes(1200);
        expect([labels_now(), planOnRelay().some((e) => e.field === 'removedViewers'), planOnRelay().some((e) => e.value === 5400), st().planDirty], `BEFORE IT LEAVES ${what}: then merged`).toEqual([['Ben', 'Cy'], true, what === 'the plan', false]);
        expect((JSON.parse((relay.events.get(ANN) as Ev).content) as { revoked?: boolean }).revoked, `BEFORE IT LEAVES ${what}: Ann holds nothing`).toBe(true);
      });
    }
    seal.mockRestore();
  }, 60_000);

  it('⭐ WHILE THE KEY IS MADE — the phone put down while it makes a new person\'s key, and taken up hours later: right before the list is saved it is read again, so whoever the Mac has added since stays in it. Out of reach by then, nothing is changed', async () => {
    // Mutation: `still` that doesn't look → red, both: the phone's list, hours old and the last saved, is without Cy
    await on('mac', T, () => { add('Ben'); }); const before = copy(); await on('mac', T + 2 * HOUR, () => { add('Cy'); }); const now = copy();
    for (const how of ['there', 'off'] as const) {
      delete stored.phone; relay.events = new Map(before);
      await on('phone', T + HOUR, async () => {
        const make = vi.fn(async (still: () => Promise<boolean>) => {
          relay.events = new Map(now); vi.setSystemTime(T + 5 * HOUR); relay.off = how === 'off';   // (hours, while the key is made)
          if (await still()) add('Ann');
        });
        expect([await change(make), labels_now()], `WHILE THE KEY IS MADE ${how}`).toEqual(how === 'off' ? ['not-synced', ['Ben']] : ['sent', ['Ben', 'Cy', 'Ann']]); relay.off = false;
      });
      expect((planOnRelay().filter((e) => e.field === 'viewers').pop()!.value as ViewerSlot[]).map((v) => v.label), `WHILE THE KEY IS MADE ${how}: the relay's list`).toEqual(how === 'off' ? ['Ben', 'Cy'] : ['Ben', 'Cy', 'Ann']);
    }
  }, 60_000);

  it('⭐ TAKEN BACK — someone added on the phone, whose list could not be sent before it was put away, and taken back hours later: whoever the Mac has added since stays in the list; the one taken back is in none, whether the Mac has changed it or not. As she is where a list without her had come before she was taken back, and one with her comes after', async () => {
    // Mutations: the list saved again for it → red: the phone's, hours old and the last saved, is without Cy; nothing said of it → red: Ann is back at the next sync; nothing said of one who is not in the list just then → red, the last: she is in it for good, and her token was shown to no one
    for (const cy of [true, false]) {
      stored = {}; Object.assign(relay, { events: new Map(), sent: [] });
      await on('mac', T, () => { add('Ben'); }); await on('phone', T + HOUR);
      await on('phone', T + 2 * HOUR, async () => { relay.refuses = true; expect(await change(() => { add('Ann'); }), 'TAKEN BACK premise').toBe('kept'); });
      relay.refuses = false; if (cy) await on('mac', T + 3 * HOUR, () => { add('Cy'); });
      await on('phone', T + 4 * HOUR, async () => { st().removeViewerSlot(0, true); expect(labels_now(), 'TAKEN BACK at once, here').toEqual(['Ben']); await syncNow({} as never); await passes(1200); }, { synced: false });
      await on('mac', T + 5 * HOUR); await on('phone', T + 6 * HOUR);
      const list = cy ? ['Ben', 'Cy'] : ['Ben']; expect([labels('phone'), labels('mac'), sentTo(keyOf(0)).includes('plan')], `TAKEN BACK (the Mac added Cy: ${cy})`).toEqual([list, list, false]);
    }
    await on('phone', T + 7 * HOUR, async () => {
      const plan = relay.events.get(PLAN) as Ev, log = (JSON.parse(plan.content) as { events: S['planEvents'] }).events, list = foldPlanEvents(log).viewers!; st().removeViewerSlot(3, true); await passes(1200);
      relay.events.set(PLAN, { ...plan, id: 'mac', created_at: Math.floor(Date.now() / 1000) + 5, content: JSON.stringify({ events: [...log, { id: 'mac 1', ts: Date.now() + 1, device: 'mac', kind: 'set', field: 'viewers', value: [...list, { ...list[0], index: 3, pubkeyHex: keyOf(3), label: 'Dee' }] }] }) });
      await syncNow({} as never); await passes(1200); expect([labels_now(), listThere()], 'TAKEN BACK not in the list just then').toEqual([['Ben'], ['Ben']]);
    });
  }, 60_000);

  it('⭐ LEFT OPEN — a phone in front for hours, its live connection gone, while the Mac removes Ann: whatever is done on it next — a setting, an entry, a change to the list — the relays are looked at first. Her removal stands, she is sent nothing, what was done goes out merged, and the Mac\'s journal comes in too. Out of reach, it waits, and says so', async () => {
    // Mutations: the plan's publish without its look → red, the setting: the phone's older plan stands on the relay, and Ann is fed; the copies without theirs → red, the entry; a look good for the day → red, all; a clock set back taken for "just now" → red; the journal left behind → red; the wait not said → red
    const before = await apart(); await on('mac', T + 150 * MIN, () => entry('m1')); const now = copy(), phone = stored.phone;
    const does = {
      'a setting': async () => { st().emitPlanSets([['income', 5300]]); await passes(3000); },
      'a setting, the clock set back': async () => { vi.setSystemTime(T + 30 * MIN); st().emitPlanSets([['income', 5300]]); await passes(3000); },
      'an entry': () => entry('e1'),
      'a change': async () => { expect(await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), 'LEFT OPEN a change').toBe('sent'); await passes(800); },
      'a setting, out of reach': async () => {
        relay.off = true; st().emitPlanSets([['income', 5300]]); await passes(3000);
        expect([st().planDirty, st().nostrReconnectNeeded], 'LEFT OPEN out of reach: it waits, and says so').toEqual([true, true]); relay.off = false; await syncNow({} as never); await passes(400);
      },
    };
    for (const [what, act] of Object.entries(does)) {
      stored.phone = phone; relay.events = new Map(before);
      await on('phone', T + 90 * MIN, async () => {
        relay.events = new Map(now); vi.setSystemTime(T + 5 * HOUR); relay.sent = [];   // the Mac's removal is on the relay since; nothing here has said so
        expect(labels_now(), `LEFT OPEN ${what}: premise`).toEqual(['Ann', 'Ben']);
        await act();
        expect([labels_now(), planOnRelay().some((e) => e.field === 'removedViewers'), st().planDirty], `LEFT OPEN ${what}: her removal stands`).toEqual([['Ben', 'Cy'], true, false]);
        expect([sentTo(keyOf(0)).filter((x) => x !== 'tombstone'), sentTo(keyOf(1))], `LEFT OPEN ${what}: Ann is sent nothing, Ben his copy (a change syncs first, and the Mac's entry owes him one of its own: Batch 3b)`).toEqual([[], what === 'a change' ? ['plan', 'plan'] : ['plan']]);
        if (what.startsWith('a setting')) expect(planOnRelay().filter((e) => e.field === 'income').pop()!.value, `LEFT OPEN ${what}: it is there`).toBe(5300);
        await passes(2400); expect(st().dayLog.some((e) => e.id === 'm1'), `LEFT OPEN ${what}: and the Mac's entry is here`).toBe(true);
      });
    }
  }, 90_000);

  it('⭐ PUT AWAY MEANWHILE — a phone put away in the middle of a change to the list, its sync not over, and taken up hours later: the list is read again before the change is made on it, and who the Mac added since stays in', async () => {
    // Mutation: the sync that read the relays in the morning will do → red: the change is made on the morning's list
    const before = await apart(), now = copy(); relay.events = new Map(before);
    await on('phone', T + 90 * MIN, async () => {
      let let_go = () => {}; relay.held = new Promise((r) => { let_go = r; }); useStore.setState({ prefsDirty: true } as never);   // something to send: the sync is held there, its pull over
      let on_: string[] = []; const made = change(() => { on_ = labels_now(); st().updateViewerSlot(1, { tier: 'trusted' }); }); await passes(800);
      relay.events = new Map(now); vi.setSystemTime(T + 5 * HOUR); relay.held = null; let_go();
      expect([await made, on_, st().viewers.map((v) => [v.label, v.tier])], 'PUT AWAY MEANWHILE').toEqual(['sent', ['Ben', 'Cy'], [['Ben', 'trusted'], ['Cy', 'safe']]]);
    });
  }, 60_000);

  it('⭐ EVERY COPY — a phone restored from its backup beside an emptied relay, while the one that has the plan does not answer: its plan goes to the empty one alone. When the other answers its copy is the older by date, and holds what no one else does: it is taken in — the list, and who was removed — and the next word goes to both, merged', async () => {
    // Mutations: the newest copy alone read → red: the list is gone for good; what an older copy brings not sent on → red
    await apart(); const now = copy(), events = new Map<string, unknown>(); delete stored.new;
    Object.assign(relay, { silent: true, second: { takes: true, events }, sent: [] });
    await on('new', T + 3 * HOUR, async () => {
      st().emitPlanSets([['income', 4100]]); await syncNow({} as never); await passes(1200);
      const at = (e: unknown) => (e as Ev).created_at;
      expect([(relay.events.get(PLAN) as Ev).id, at(events.get(PLAN)) > at(now.get(PLAN)), labels_now()], 'EVERY COPY premise: its own is the newer by date, on the empty relay alone').toEqual([(now.get(PLAN) as Ev).id, true, []]);
      relay.silent = false; vi.setSystemTime(T + 4 * HOUR); await syncNow({} as never); await passes(1200);
      expect(labels_now(), 'EVERY COPY the list is back').toEqual(['Ben', 'Cy']);
      for (const [where, e] of [['the first', relay.events.get(PLAN)], ['the second', events.get(PLAN)]] as const) {
        const log = (JSON.parse((e as Ev).content) as { events: S['planEvents'] }).events, said = (f: string) => log.filter((x) => x.field === f).pop()?.value;
        expect([(said('viewers') as ViewerSlot[] | undefined)?.map((v) => v.label), said('income'), said('removedViewers') !== undefined], `EVERY COPY ${where} has all of it`).toEqual([['Ben', 'Cy'], 4100, true]);
      }
    }, { synced: false });
  }, 60_000);

  it('⭐ ONLY WHERE IT WAS READ — one relay shows an older copy, the one with the newest does not answer: an edit goes to the first, and the other keeps what it has; when it answers, nothing it had is lost, and Ann, removed there, is out', async () => {
    // Mutation: the plan sent to every relay once one has shown it → red: the Mac's removal is written over, unread
    const before = await apart(), now = copy(), events = new Map(before); Object.assign(relay, { silent: true, second: { takes: true, events } });
    await on('phone', T + 3 * HOUR, async () => {
      st().emitPlanSets([['income', 5400]]); await passes(3000);
      expect([(relay.events.get(PLAN) as Ev).id, (events.get(PLAN) as Ev).id !== (before.get(PLAN) as Ev).id, st().planDirty], 'ONLY WHERE IT WAS READ').toEqual([(now.get(PLAN) as Ev).id, true, false]);
      relay.silent = false; vi.setSystemTime(T + 4 * HOUR); await syncNow({} as never); await passes(1200);
      expect([labels_now(), planOnRelay().filter((e) => e.field === 'income').pop()!.value], 'ONLY WHERE IT WAS READ then both').toEqual([['Ben', 'Cy'], 5400]);
    });
  }, 60_000);

  it('⭐ ON ONE ALONE — two relays in the list, and one of them silent: what the other takes is not sent yet. It is said so, and stays owed until the silent one has it too', async () => {
    // Mutation: one relay's yes is enough, where the others are silent → red: "sent", and the Mac, which hears only the other, never knew
    await on('mac', T, () => { add('Ann'); add('Ben'); }); const events = copy(); Object.assign(relay, { silent: true, second: { takes: true, events, alone: true } });
    await on('phone', T + HOUR, async () => {
      expect(await change(() => st().removeViewerSlot(0)), 'ON ONE ALONE').toBe('kept');
      const there = () => (planOnRelay().filter((e) => e.field === 'viewers').pop()!.value as ViewerSlot[]).map((v) => v.label);
      expect([labels_now(), st().planDirty, there()], 'ON ONE ALONE still owed').toEqual([['Ben'], true, ['Ann', 'Ben']]);
      relay.silent = false; await syncNow({} as never); await passes(1200);
      expect([st().planDirty, there()], 'ON ONE ALONE then sent').toEqual([false, ['Ben']]);
    });
  }, 60_000);

  it('⭐ NOTHING NEW, NOTHING OPENED — a look that finds the copy this device sent, or has read, asks its signer for nothing; an old copy on a relay that takes nothing more is opened once, and starts no sending', async () => {
    // Mutations: every copy opened at every look → red, the count; what the log's tidy-up drops taken for news → red: a send at each sync, for good
    const open = vi.spyOn(signer.nip44, 'decrypt'), plans = () => (relay.sent as Ev[]).filter((e) => dOf(e) === PLAN).length;
    await on('mac', T, async () => { add('Ann'); await passes(3000); for (let i = 0; i < 4; i++) { st().emitPlanSets([['income', 5000 + i]]); vi.setSystemTime(Date.now() + 5000); } await passes(3000); });
    const old = copy(); await on('mac', T + HOUR, async () => { st().emitPlanSets([['income', 6000]]); await passes(3000); });
    await on('mac', T + 100 * 24 * HOUR, async () => {
      open.mockClear(); vi.setSystemTime(Date.now() + HOUR); relay.sent = []; await entry('e1'); vi.setSystemTime(Date.now() + HOUR); st().emitPlanSets([['income', 6100]]); await passes(3000); vi.setSystemTime(Date.now() + HOUR); await entry('e2');
      expect([open.mock.calls.length, sentTo(keyOf(0)), plans()], 'NOTHING NEW three looks').toEqual([0, ['plan', 'plan', 'plan'], 1]);
    });
    relay.second = { takes: false, events: old };   // a paid relay whose time ran out: it answers, keeps its old copy, and takes nothing
    await on('mac', T + 101 * 24 * HOUR, async () => {
      await syncNow({} as never); await passes(1200); open.mockClear(); relay.sent = [];
      for (let i = 0; i < 3; i++) { vi.setSystemTime(Date.now() + HOUR); await syncNow({} as never); await passes(1200); }
      const opened = open.mock.calls.filter(([, c]) => c === (old.get(PLAN) as Ev).content).length;
      expect([opened, plans(), st().planDirty], 'NOTHING NEW an old copy').toEqual([0, 0, false]);
    });
    open.mockRestore();
  }, 60_000);

  it('⭐ A COPY THAT DOESN\'T OPEN — beside the plan as this device sent it, another relay shows an older copy its signer can\'t open: nothing is sent; at the next sync, should it fail again right after the other has opened, it is the copy\'s fault, and what waited goes. A signer that is away opens neither: however long, no copy is passed over for that, and once it is back it is read', async () => {
    // Mutations: passed over at once → red: written over, unread, for a signer that was away a moment; never given up → red: this device's plan waits for good; passed over though the signer opens nothing → red, the last: what it says is gone for good
    await on('mac', T, () => { add('Ann'); }); const now = copy(), plan = now.get(PLAN) as Ev, bad = { ...plan, id: 'bad', content: '!shut', created_at: plan.created_at - 60 };
    const events = new Map<string, unknown>([[PLAN, bad]]), there = () => (events.get(PLAN) as Ev).id; relay.second = { takes: true, events };
    const open = vi.spyOn(signer.nip44, 'decrypt').mockImplementation(async (_pk, c) => { if (c === '!shut') throw new Error('no'); return c; });
    await on('mac', T + HOUR, async () => {
      st().emitPlanSets([['income', 5500]]); await syncNow({} as never); await passes(400);
      expect([there(), st().planDirty], 'A COPY THAT DOESN\'T OPEN the first time').toEqual(['bad', true]);
      await syncNow({} as never); await passes(400);
      expect([there() !== 'bad', st().planDirty, open.mock.calls.filter(([, c]) => c === '!shut').length], 'A COPY THAT DOESN\'T OPEN the second').toEqual([true, false, 2]);
    }, { synced: false });
    const news = { id: 'news', ts: T + 1, device: 'new', kind: 'set', field: 'expenses', value: 4200 };
    events.set(PLAN, { ...plan, id: 'unread', content: JSON.stringify({ events: [...(JSON.parse(plan.content) as { events: unknown[] }).events, news] }) }); open.mockImplementation(async () => { throw new Error('away'); });
    await on('mac', T + 2 * HOUR, async () => {
      st().emitPlanSets([['income', 5600]]); for (let i = 0; i < 4; i++) { await syncNow({} as never); await passes(3000); }
      expect([there(), st().planDirty], 'A COPY THAT DOESN\'T OPEN a signer that is away').toEqual(['unread', true]);
      open.mockImplementation(async (_pk, c) => c); await syncNow({} as never); await passes(400);
      expect([there() !== 'unread', planOnRelay().some((e) => e.id === 'news'), st().expenses], 'A COPY THAT DOESN\'T OPEN …and back').toEqual([true, true, 4200]);
    }, { synced: false });
    open.mockRestore();
  }, 60_000);

  /** What the phone sends when it removes Ann, or adds Cy, at T + 3 h — and how the relay stood before. */
  async function phoneDoes(what: 'removes Ann' | 'adds Cy') {
    await on('mac', T, () => { add('Ann'); add('Ben'); }); await on('phone', T + HOUR); const before = copy();
    await on('phone', T + 3 * HOUR, async () => { expect(await change(() => { if (what === 'adds Cy') add('Cy'); else st().removeViewerSlot(0); }), 'premise').toBe('sent'); });
    const news = copy(); relay.events = new Map(before); relay.sent = []; return { before, news, plan: news.get(PLAN) as Ev };
  }
  const there = () => foldPlanEvents(planOnRelay()).viewers!, listThere = () => there().map((v) => v.label), wasRemoved = () => planOnRelay().some((e) => e.field === 'removedViewers');

  it('⭐ IN THE SAME SECONDS — the phone removes Ann just as the Mac, which has looked and heard nothing yet, sends an edit, an entry\'s copies, a change to the list of its own, or a new key for her: her removal stands, on a relay that says no to an older plan as on one that keeps the newer and says nothing; what the Mac was sending goes out merged at once, no trouble is shown, and she can read nothing from then on', async () => {
    // Mutations: the plan with a removal dated by the clock → red: the Mac's stands in its place, and the removal is undone until the phone is opened again; the tombstone by the clock → red, the entry: Ann holds the plan again; a no from a relay that holds a newer one taken for trouble → red: Reconnect is shown, and the edit waits; her number not looked at as the change is read back → red: her new key is put back, left out, and put back
    const { before, news } = await phoneDoes('removes Ann'), mac = stored.mac, ANN = `personal-bloc:viewer:v2:${keyOf(0)}`;
    const does = {
      'an edit': async () => { st().emitPlanSets([['income', 5300]]); await passes(3000); },
      'an entry': () => entry('e1'),
      'a change': async () => { expect(await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), 'IN THE SAME SECONDS a change').toBe('sent'); },
      'a new key for her': async () => { expect(await change(() => st().updateViewerSlot(0, { pubkeyHex: keyOf(4), npub: 'npub1New', keyVersion: 2 })), 'IN THE SAME SECONDS a new key: said at once').toBe('sent'); },
    };
    for (const strict of [true, false]) for (const [what, act] of Object.entries(does)) {
      stored.mac = mac; Object.assign(relay, { events: new Map(before), strict, sent: [] });
      await on('mac', T + 3 * HOUR, async () => {
        expect(labels_now(), 'IN THE SAME SECONDS premise: the Mac has not heard').toEqual(['Ann', 'Ben']); let came = false;
        const trouble: boolean[] = []; const stop = useStore.subscribe((s) => { if (came) trouble.push(s.nostrReconnectNeeded); });
        relay.meets = (ev) => { const d = dOf(ev as Ev); if (came || (what === 'an entry' ? d !== ANN : d !== PLAN)) return; came = true; const at = (ev as Ev).created_at + 1, later = what === 'a new key for her' && { created_at: at }; for (const k of [PLAN, ANN]) relay.events.set(k, { ...(news.get(k) as Ev), ...later }); };   // the phone's reaches it first (a key that ends is dated as a removal is: there, the phone's a second later)
        await act(); expect(came, `IN THE SAME SECONDS ${what}: premise`).toBe(true);
        const said = `IN THE SAME SECONDS ${what}, ${strict ? 'a relay that says no' : 'one that says nothing'}`;
        expect([wasRemoved(), (JSON.parse((relay.events.get(ANN) as Ev).content) as { revoked?: boolean }).revoked], said).toEqual([true, true]);
        if (strict && what === 'an edit') expect([planOnRelay().some((e) => e.value === 5300), st().planDirty, labels_now(), trouble.includes(true)], `${said}: at once, merged, and no trouble`).toEqual([true, false, ['Ben'], false]);
        if (what === 'a change') expect([listThere(), st().viewers.map((v) => v.tier)], `${said}: both changes`).toEqual([['Ben'], ['trusted']]);
        if (what === 'a new key for her') expect([listThere(), labels_now(), sentTo(keyOf(4)).pop()], `${said}: out, with that one too`).toEqual([['Ben'], ['Ben'], 'tombstone']);
        stop(); relay.meets = null; await passes(40_000); vi.setSystemTime(Date.now() + HOUR); await entry('e2');
        expect([(JSON.parse((relay.events.get(ANN) as Ev).content) as { revoked?: boolean }).revoked, labels_now()], `${said}: an hour on`).toEqual([true, ['Ben']]);
      });
    }
  }, 120_000);

  it('⭐ BALANCES OFF — the phone switches Ben\'s balances off just as the Mac, which has heard nothing yet, sends him a copy with them: the phone\'s, without, is dated ahead as the change is, and stands. The copies after that go by the clock again', async () => {
    // Mutations: the copies that follow a change to the list dated by the clock → red: he reads the balances until the next copy goes out; every copy from then on dated ahead → red, the phone's own next; one with balances too → red, Ann's: it could take the place of one without
    const BEN = `personal-bloc:viewer:v2:${keyOf(1)}`, his = (key = BEN) => { const e = relay.events.get(key) as Ev; return [(JSON.parse(e.content) as { privacyMode: string }).privacyMode, e.created_at > Date.now() / 1000 + 1]; };
    await on('mac', T, () => { add('Ann'); add('Ben'); st().updateViewerSlot(1, { tier: 'trusted' }); }); await on('phone', T + HOUR); const before = copy(); let news = before;
    await on('phone', T + 3 * HOUR, async () => {
      expect(await change(() => st().updateViewerSlot(1, { tier: 'safe' })), 'BALANCES OFF premise').toBe('sent'); await passes(1200); news = copy(); expect(his(), 'BALANCES OFF the copy that follows it').toEqual(['safe', true]);
      await passes(MIN); await entry('e0'); expect(his(), 'BALANCES OFF the next').toEqual(['safe', false]);
      await passes(MIN); expect(await change(() => st().updateViewerSlot(0, { tier: 'trusted' })), 'BALANCES OFF premise: Ann\'s on').toBe('sent'); await passes(1200);
      expect([his(BEN.replace(keyOf(1), keyOf(0))), his()], 'BALANCES OFF a copy with them goes ahead of nothing').toEqual([['trusted', false], ['safe', true]]);
    });
    relay.events = new Map(before);
    await on('mac', T + 3 * HOUR + 3 * SEC, async () => {
      let came = false; relay.meets = (ev) => { if (came || dOf(ev as Ev) !== BEN) return; came = true; for (const k of [PLAN, BEN]) relay.events.set(k, news.get(k)); };
      await entry('e1'); expect([came, his()[0]], 'BALANCES OFF').toEqual([true, 'safe']);
    });
  }, 60_000);

  it('⭐ TWO LISTS AT ONCE — the phone adds Cy in the very moment the Mac changes the list: whichever reaches the relays first, and whether a relay says so or not, the Mac reads its change back, finds the other\'s, and makes its own again on that list: "sent" is said once both are in it', async () => {
    // Mutations: not read back → red, where the phone's comes next: the Mac says "sent" of a list that is gone; the merged log's last word alone → red: one of the two is off the list, for good; whoever a list leaves out told to go → red: her app is empty until the next change
    const { before, plan } = await phoneDoes('adds Cy'), mac = stored.mac;
    const does: Record<string, [() => void, [string, string][]]> = {
      'adds Dee': [() => st().addViewerSlot({ index: 3, pubkeyHex: keyOf(3), npub: 'npub1Dee', label: 'Dee', tier: 'safe', keyVersion: 1 }), [['Ann', 'safe'], ['Ben', 'safe'], ['Cy', 'safe'], ['Dee', 'safe']]],
      'removes Ann': [() => st().removeViewerSlot(0), [['Ben', 'safe'], ['Cy', 'safe']]],
      'switches Ben on': [() => st().updateViewerSlot(1, { tier: 'trusted' }), [['Ann', 'safe'], ['Cy', 'safe'], ['Ben', 'trusted']]],
    };
    for (const last of [false, true]) for (const strict of [true, false]) for (const when of ['meets', 'then'] as const) for (const [what, [make, want]] of Object.entries(does)) {
      stored.mac = mac; Object.assign(relay, { events: new Map(before), strict, sent: [] });
      await on('mac', T + 3 * HOUR, async () => {
        const said = `TWO LISTS AT ONCE the Mac ${what}, the phone's comes ${when === 'meets' ? 'first' : 'next'}, ${strict ? 'a relay that says no' : 'one that says nothing'}${last ? ', and was saved last' : ''}`; let came = false;
        relay[when] = (ev) => {
          if (came || dOf(ev as Ev) !== PLAN) return; came = true; const log = (JSON.parse(plan.content) as { events: S['planEvents'] }).events;
          relay.events.set(PLAN, { ...plan, created_at: (ev as Ev).created_at + (when === 'then' ? 1 : 2), content: JSON.stringify({ events: log.map((e) => (last && e.field === 'viewers' ? { ...e, ts: Date.now() + 1 } : e)) }) });
        };
        expect([await change(make), came], said).toEqual(['sent', true]); relay[when] = null;
        const sorted = (l: ViewerSlot[]) => l.map((v) => [v.label, v.tier]).sort();
        expect([sorted(there()), sorted(st().viewers), st().planDirty], said).toEqual([[...want].sort(), [...want].sort(), false]);
        await passes(6000); expect([st().pendingViewerRevocations, st().viewers.filter((v) => sentTo(v.pubkeyHex).includes('tombstone')).map((v) => v.label)], `${said}: and no one on it is told to go`).toEqual([[], []]);
      });
    }
  }, 120_000);

  it('⭐ HEARD ON THE WAY — the phone adds Cy while the Mac\'s own change to the list is still being sent, and the Mac\'s plan, made on the list from before, then takes the place of the phone\'s: the live connection had brought it, or one relay that took nothing from the Mac still shows it. The Mac puts Cy into its list, and "sent" is said once both are there', async () => {
    // Mutations: only the plan the relays hold in the end looked at → red, the first: Cy is off the list everywhere, though the phone said "sent"; an older copy's list not noted → red, the second
    const { before, plan } = await phoneDoes('adds Cy'), mac = stored.mac, log = (JSON.parse(plan.content) as { events: S['planEvents'] }).events;
    for (const by of ['the live connection', 'an older copy']) for (const since of [3 * SEC, 20 * SEC]) {   // (the log's tidy-up lets go of a save that another follows within ten seconds)
      stored.mac = mac; Object.assign(relay, { events: new Map(before), sent: [], second: by === 'an older copy' ? { takes: true, events: new Map(before) } : null });
      await on('mac', T + 3 * HOUR, async () => {
        const said = `HEARD ON THE WAY by ${by}, saved ${since / SEC} s before`, byTheirs = by === 'an older copy'; let let_go = () => {};
        /** The phone's plan reaches the relays, its list saved a little before the Mac's. */
        const comes = () => {
          const at = st().planEvents.filter((e) => e.field === 'viewers').pop()!.ts - since;
          const ev = { ...plan, id: said, created_at: Math.floor(Date.now() / 1000), content: JSON.stringify({ events: log.map((e) => (e.field === 'viewers' && e.ts > T + HOUR ? { ...e, ts: at } : e)) }) }; relay.events.set(PLAN, ev); return ev;
        };
        if (byTheirs) relay.meets = (ev) => { if (dOf(ev as Ev) !== PLAN) return; if ((relay.events.get(PLAN) as Ev).id !== said) comes(); throw new Error('rate-limited: slow down'); };   // (…and takes no plan from the Mac)
        else relay.held = new Promise((r) => { let_go = r; });
        const made = change(() => st().updateViewerSlot(1, { tier: 'trusted' }));
        if (!byTheirs) {
          await passes(1600); expect(st().viewers.map((v) => [v.label, v.tier]), `${said}: premise, the Mac's is made and on its way`).toEqual([['Ann', 'safe'], ['Ben', 'trusted']]);
          await applyRemoteEvent(signer as never, 'ownerpk', comes(), 1000); relay.held = null; let_go();
        }
        expect(await made, said).toBe('sent'); relay.meets = null;
        const on_ = (JSON.parse(((byTheirs ? relay.second!.events : relay.events).get(PLAN) as Ev).content) as { events: S['planEvents'] }).events;
        const sorted = (l: ViewerSlot[]) => l.map((v) => [v.label, v.tier]).sort(), want = [['Ann', 'safe'], ['Ben', 'trusted'], ['Cy', 'safe']];
        expect([sorted(foldPlanEvents(on_).viewers!), sorted(st().viewers), st().planDirty], said).toEqual([want, want, false]);
      });
    }
  }, 60_000);

  it('⭐ AND ONCE MORE — the phone adds Cy, and a moment later Dee, each reaching the relay right after the Mac\'s plan: the list the Mac put together the first time is no word of the phone\'s, though it was saved after both. All are on it in the end', async () => {
    // Mutation: a list put together here taken for the last that came → red: Dee is off it
    const { before, plan } = await phoneDoes('adds Cy'), log = (JSON.parse(plan.content) as { events: S['planEvents'] }).events; Object.assign(relay, { events: new Map(before), sent: [] });
    await on('mac', T + 3 * HOUR, async () => {
      const DEE: ViewerSlot = { index: 3, pubkeyHex: keyOf(3), npub: 'npub1Dee', label: 'Dee', tier: 'safe', keyVersion: 1 }, made = Date.now(); let n = 0;
      relay.then = (e) => {
        const ev = e as Ev; if (dOf(ev) !== PLAN || n >= 2) return; n++;
        relay.events.set(PLAN, { ...plan, id: `theirs ${n}`, created_at: ev.created_at + 1, content: JSON.stringify({ events: log.map((x) => (x.field === 'viewers' && x.ts > T + HOUR ? { ...x, id: `${x.id} ${n}`, ts: made - (n === 1 ? 5 : 2) * SEC, value: [...x.value as ViewerSlot[], ...(n === 2 ? [DEE] : [])] } : x)) }) });
      };
      expect([await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), n], 'AND ONCE MORE').toEqual(['sent', 2]); relay.then = null;
      expect([there().map((v) => [v.label, v.tier]).sort(), st().planDirty], 'AND ONCE MORE').toEqual([[['Ann', 'safe'], ['Ben', 'trusted'], ['Cy', 'safe'], ['Dee', 'safe']], false]);
    });
  }, 60_000);

  it('⭐ WHAT THE OTHER KNOWS — the plan another device sends in that moment was made on a list from before, though it is dated last: who was added since stays; and where it has already heard of the one just added, and changed what they see, that stands', async () => {
    // Mutations: whatever list came last is the list → red: Cy, added an hour ago, is gone; the new person put back as they were added → red: their balances, switched on elsewhere, are off again
    const { before, news } = await phoneDoes('adds Cy'), mac = stored.mac, plan = before.get(PLAN) as Ev, DEE: ViewerSlot = { index: 3, pubkeyHex: keyOf(3), npub: 'npub1Dee', label: 'Dee', tier: 'safe', keyVersion: 1 };
    for (const knows of [false, true]) {
      stored.mac = mac; Object.assign(relay, { events: new Map(news), sent: [] });
      await on('mac', T + 4 * HOUR, async () => {
        expect(labels_now(), 'WHAT THE OTHER KNOWS premise').toEqual(['Ann', 'Ben', 'Cy']); let came = false;
        relay.then = (e) => {
          const ev = e as Ev; if (came || dOf(ev) !== PLAN) return; came = true; const log = (JSON.parse(ev.content) as { events: S['planEvents'] }).events;
          const theirs = knows ? [...log, { id: 'viewers-their', ts: Date.now() + 1, device: 'phone', kind: 'set', field: 'viewers', value: st().viewers.map((v) => (v.label === 'Dee' ? { ...v, tier: 'trusted' } : v)) }] : (JSON.parse(plan.content) as { events: unknown[] }).events;
          relay.events.set(PLAN, { ...ev, id: `theirs ${knows}`, created_at: ev.created_at + 1, content: JSON.stringify({ events: theirs }) });
        };
        expect([await change(() => st().addViewerSlot(DEE)), came], `WHAT THE OTHER KNOWS (${knows})`).toEqual(['sent', true]); relay.then = null;
        expect(there().map((v) => [v.label, v.tier]), `WHAT THE OTHER KNOWS (${knows})`).toEqual([['Ann', 'safe'], ['Ben', 'safe'], ['Cy', 'safe'], ['Dee', knows ? 'trusted' : 'safe']]);
      });
    }
  }, 60_000);

  const sorted = (l: ViewerSlot[]) => l.map((v) => [v.label, v.tier]).sort();

  it('⭐ LANDS AFTER — the phone\'s plan, on its way over a slow line since before the Mac\'s change, takes its place on the relay two seconds after the Mac has read it back: the relays are read once more before "sent" is said, and what each did is on them', async () => {
    // Mutations: read back once, as it was → red: "sent", and the removal is undone, the switch gone, the new one off the list; twice, one right after the other → red; once more only after the first send → red, the last: what lands after the second is not seen; "sent" said while the merged plan is still to go → red, the removal; not put together as the relays are read back → red, where the phone's log holds the Mac's change, and its list doesn't: nothing is left to send, and "sent" is said
    const { before, plan } = await phoneDoes('adds Cy'), mac = stored.mac;
    const does: Record<string, [() => void, [string, string][]]> = {
      'removes Ann': [() => st().removeViewerSlot(0), [['Ben', 'safe'], ['Cy', 'safe']]],
      'switches Ben on': [() => st().updateViewerSlot(1, { tier: 'trusted' }), [['Ann', 'safe'], ['Ben', 'trusted'], ['Cy', 'safe']]],
      'adds Dee': [() => st().addViewerSlot({ index: 3, pubkeyHex: keyOf(3), npub: 'npub1Dee', label: 'Dee', tier: 'safe', keyVersion: 1 }), [['Ann', 'safe'], ['Ben', 'safe'], ['Cy', 'safe'], ['Dee', 'safe']]],
    };
    const log = (JSON.parse(plan.content) as { events: S['planEvents'] }).events;
    for (const how of ['first', 'last', 'read'] as const) for (const [what, [make, want]] of Object.entries(does)) {   // (its list saved before the Mac's, or after it; or after it, and the Mac's plan read before its own was sent)
      stored.mac = mac; Object.assign(relay, { events: new Map(before), sent: [] });
      await on('mac', T + 3 * HOUR, async () => {
        let came = false; relay.then = (ev) => { if (came || dOf(ev as Ev) !== PLAN) return; came = true; const at = (ev as Ev).created_at + 1, macs = (JSON.parse((ev as Ev).content) as { events: S['planEvents'] }).events, theirs = log.map((e) => (how !== 'first' && e.field === 'viewers' ? { ...e, ts: Date.now() + 1 } : e)), events = how === 'read' ? [...macs.filter((e) => !theirs.some((x) => x.id === e.id)), ...theirs] : theirs; setTimeout(() => { relay.events.set(PLAN, { ...plan, created_at: at, content: JSON.stringify({ events }) }); relay.held = new Promise((r) => { setTimeout(r, 2 * SEC); }); }, 2 * SEC); };   // (…and what is sent there once it has been seen takes a second)
        let then_: unknown; const made = await change(make, () => { then_ = [sorted(there()), wasRemoved(), st().planDirty]; }); expect([made, came, then_], `LANDS AFTER the Mac ${what}, the phone's list saved ${how}: as "sent" is said`).toEqual(['sent', true, [want, what === 'removes Ann', false]]);
        await passes(2400); Object.assign(relay, { then: null, held: null }); expect([sorted(there()), sorted(st().viewers), st().planDirty], `LANDS AFTER the Mac ${what}`).toEqual([want, want, false]);
      });
    }
    stored.mac = mac; Object.assign(relay, { events: new Map(before), sent: [] }); const cys = foldPlanEvents(log).viewers!, DEE: ViewerSlot = { index: 3, pubkeyHex: keyOf(3), npub: 'npub1Dee', label: 'Dee', tier: 'safe', keyVersion: 1 };
    await on('mac', T + 3 * HOUR, async () => {   // …and another after that, a third device's
      let n = 0; relay.then = (ev) => {
        if (dOf(ev as Ev) !== PLAN || n >= 2) return; const at = (ev as Ev).created_at + 1, value = n++ ? [...cys, DEE] : cys, id = `theirs ${n}`;
        setTimeout(() => { relay.events.set(PLAN, { ...plan, id, created_at: at, content: JSON.stringify({ events: [...log, { id, ts: Date.now(), device: 'tablet', kind: 'set', field: 'viewers', value }] }) }); }, 2 * SEC);
      };
      const made = await change(() => st().updateViewerSlot(1, { tier: 'trusted' })); await passes(2400); relay.then = null;
      expect([made, n, sorted(there()), st().planDirty], 'LANDS AFTER twice').toEqual(['sent', 2, [['Ann', 'safe'], ['Ben', 'trusted'], ['Cy', 'safe'], ['Dee', 'safe']], false]);
    });
  }, 60_000);

  it('⭐ A NEW KEY AND A SWITCH — in one moment one device gives Ben a new token, and the other switches his balances off: he has the new key, and it shows him none, whichever of the two puts it together', async () => {
    // Mutations: the switch left behind with the key that ended, as it was → red, the first: "sent", and he reads the balances for good; the one made on the other device left out where the key was made here → red, the second; the key that has ended the one that stays → red
    await on('mac', T, () => { add('Ann'); add('Ben'); st().updateViewerSlot(1, { tier: 'trusted' }); }); await on('phone', T + HOUR); const before = copy(), was = { mac: stored.mac, phone: stored.phone };
    const does = { token: () => st().updateViewerSlot(1, { pubkeyHex: keyOf(4), npub: 'npub1New', keyVersion: 2 }), off: () => st().updateViewerSlot(1, { tier: 'safe' }) };
    for (const [here, there_] of [['off', 'token'], ['token', 'off']] as const) {
      Object.assign(relay, { events: new Map(before) }); Object.assign(stored, was); await on('phone', T + 3 * HOUR, async () => { expect(await change(does[there_]), 'A NEW KEY AND A SWITCH premise').toBe('sent'); }); const plan = relay.events.get(PLAN) as Ev;
      Object.assign(relay, { events: new Map(before), sent: [] });
      await on('mac', T + 3 * HOUR, async () => {
        let came = false; relay.then = (ev) => { if (came || dOf(ev as Ev) !== PLAN) return; came = true; relay.events.set(PLAN, { ...plan, created_at: (ev as Ev).created_at + 1 }); };
        const said = `A NEW KEY AND A SWITCH the Mac: ${here}, the phone: ${there_}`; expect([await change(does[here]), came], said).toEqual(['sent', true]); relay.then = null; await passes(1200);
        const ben = (l: ViewerSlot[]) => l.filter((v) => v.label === 'Ben').map((v) => [v.pubkeyHex, v.tier, v.keyVersion]);
        expect([ben(there()), ben(st().viewers), listThere()], said).toEqual([[[keyOf(4), 'safe', 2]], [[keyOf(4), 'safe', 2]], ['Ann', 'Ben']]);
        expect((JSON.parse((relay.events.get(`personal-bloc:viewer:v2:${keyOf(4)}`) as Ev).content) as { privacyMode: string }).privacyMode, `${said}: what he reads`).toBe('safe');
      });
    }
  }, 60_000);

  it('⭐ BY WHICHEVER WAY — Ben\'s balances switched off on the phone, Cy\'s on the Mac, in one moment: the phone\'s plan comes to the Mac live while its change is still waiting to be read back, and what sends the plan then is not the change itself but the repair of a log that lacks something: it goes with both, and Ben is sent no copy with balances', async () => {
    // Mutation: put together only where the relays have just been looked at → red: the repair, its look a moment old, sends the Mac's list as it was, over the phone's
    await on('mac', T, () => { for (const l of ['Ann', 'Ben', 'Cy']) add(l); for (const n of [1, 2]) st().updateViewerSlot(n, { tier: 'trusted' }); }); await on('phone', T + HOUR); const before = copy(), mac = stored.mac;
    await on('phone', T + 3 * HOUR - MIN, () => { st().updateViewerSlot(1, { tier: 'safe' }); }); const phones = relay.events.get(PLAN) as Ev; stored.mac = mac; Object.assign(relay, { events: new Map(before), sent: [] });
    await on('mac', T + 3 * HOUR, async () => {
      relay.sent = []; let from = -1; relay.then = (ev) => {
        if (from >= 0 || dOf(ev as Ev) !== PLAN) return; from = 0; const theirs = { ...phones, created_at: (ev as Ev).created_at + 1 };
        setTimeout(() => { from = relay.sent.length; relay.events.set(PLAN, theirs); void applyRemoteEvent(signer as never, 'ownerpk', theirs as never, 10_000); }, 400);
      };
      expect([await change(() => st().updateViewerSlot(2, { tier: 'safe' })), from > 0], 'BY WHICHEVER WAY').toEqual(['sent', true]); relay.then = null; await passes(4000);
      const all = [['Ann', 'safe'], ['Ben', 'safe'], ['Cy', 'safe']], sent = (relay.sent as Ev[]).slice(from), lists = sent.filter((e) => dOf(e) === PLAN).map((e) => sorted(foldPlanEvents((JSON.parse(e.content) as { events: S['planEvents'] }).events).viewers!));
      expect(lists.length > 0 && lists.every((l) => JSON.stringify(l) === JSON.stringify(all)), `BY WHICHEVER WAY each plan that went out since: ${JSON.stringify(lists)}`).toBe(true);
      expect(sent.filter((e) => dOf(e).endsWith(keyOf(1))).map((e) => (JSON.parse(e.content) as { privacyMode: string }).privacyMode).filter((m) => m !== 'safe'), 'BY WHICHEVER WAY what Ben is sent').toEqual([]);
    });
  }, 60_000);

  it('⭐ ONE AT A TIME — the page left in the middle of a change and opened again, and another one tapped: it is begun once the first has had its word, and both stand; one that fails keeps no other waiting', async () => {
    // Mutations: begun at once → red; behind one that failed never → red
    await on('mac', T, () => { add('Ann'); add('Ben'); });
    await on('mac', T + HOUR, async () => {
      const seen: string[] = []; void changeSharing({} as never, () => { seen.push('Ann'); st().updateViewerSlot(0, { tier: 'trusted' }); }).then((r) => { seen.push(r); }); await passes(800); expect(seen, 'ONE AT A TIME premise: made, and no word yet').toEqual(['Ann']);
      void changeSharing({} as never, () => { throw new Error('no key'); }).catch((e: Error) => { seen.push(e.message); });
      const made = await change(() => { seen.push('Ben'); st().updateViewerSlot(1, { tier: 'trusted' }); });
      expect([seen, made, sorted(there())], 'ONE AT A TIME').toEqual([['Ann', 'sent', 'no key', 'Ben'], 'sent', [['Ann', 'trusted'], ['Ben', 'trusted']]]);
    });
  }, 60_000);

  it('⭐ SET LAST — Ben\'s balances are switched on the phone as the Mac is at the list too: what they see is as it was set last, on whichever device, however late the two are put together. The phone is put away before "sent" is said and taken up an hour later, or its signer takes that long: what was set on the Mac since stands, and what the Mac sent without a word of him takes nothing back', async () => {
    // Mutations: this change's own put on top of whatever came → red, the first two: Ben is shown the balances again, switched off on the Mac since; whatever came on top of this change's → red, the next three: he isn't shown them, though "sent" was said; the time a switch was set not kept, or lost as the lists are put together → red; by the clock alone, not later than the one it is set after → red, the last
    await on('mac', T, () => { add('Ann'); add('Ben'); }); await on('phone', T + HOUR); const before = copy(), phone = stored.phone;
    /** The Mac's plan, its list saved `at`, on the phone's (heard) or on the one from before. */
    const theirs = (ev: Ev, at: number, heard: boolean, make: (l: ViewerSlot[], at: number) => ViewerSlot[]) => {
      const known = (JSON.parse((heard ? ev : before.get(PLAN) as Ev).content) as { events: S['planEvents'] }).events;
      return { ...ev, id: `mac ${at}`, created_at: Math.max(ev.created_at, Math.floor(at / 1000)) + 1, content: JSON.stringify({ events: [...known, { id: `list ${at}`, ts: at, device: 'mac', kind: 'set', field: 'viewers', value: make(foldPlanEvents(known).viewers!, at) }] }) };
    };
    const CY: ViewerSlot = { index: 2, pubkeyHex: keyOf(2), npub: 'npub1Cy', label: 'Cy', tier: 'safe', keyVersion: 1 }, off = (l: ViewerSlot[], tierAt?: number) => l.map((v) => (v.label === 'Ben' ? { ...v, tier: 'safe' as const, ...(tierAt && { tierAt }) } : v)), cy = (l: ViewerSlot[]) => [...l, CY];
    const cases: [string, number, () => number, boolean, (l: ViewerSlot[], at: number) => ViewerSlot[], [string, string][]][] = [
      ['switched off, and Cy added, an hour later', HOUR, () => Date.now() - MIN, true, (l, at) => cy(off(l, at)), [['Ann', 'safe'], ['Ben', 'safe'], ['Cy', 'safe']]],
      ['set back on the Mac a second later', SEC, () => Date.now() - 1, true, off, [['Ann', 'safe'], ['Ben', 'safe']]],
      ['Cy added in the same moment, the phone taken up an hour later', HOUR, () => Date.now() - HOUR, false, cy, [['Ann', 'safe'], ['Ben', 'trusted'], ['Cy', 'safe']]],
      ['Cy added an hour later, nothing having been heard of the phone\'s', HOUR, () => Date.now() - 1, false, cy, [['Ann', 'safe'], ['Ben', 'trusted'], ['Cy', 'safe']]],
      ['Cy added in the same moment, by a clock a minute fast', 0, () => Date.now() + MIN, false, cy, [['Ann', 'safe'], ['Ben', 'trusted'], ['Cy', 'safe']]],
      ['switched off there a second later by a build that keeps no time', SEC, () => Date.now() - 1, true, (l) => cy(off(l)), [['Ann', 'safe'], ['Ben', 'safe'], ['Cy', 'safe']]],
    ];
    for (const [what, sleeps, date, heard, make, want] of cases) {
      stored.phone = phone; Object.assign(relay, { events: new Map(before), sent: [] });
      await on('phone', T + 3 * HOUR, async () => {
        let came = false; relay.then = (e) => { const ev = e as Ev; if (came || dOf(ev) !== PLAN) return; came = true; vi.setSystemTime(Date.now() + sleeps); relay.events.set(PLAN, theirs(ev, date(), heard, make)); };
        let tapped = 0; expect([await change(() => { st().updateViewerSlot(1, { tier: 'trusted' }); tapped = st().viewers[1].tierAt!; }), came], `SET LAST ${what}`).toEqual(['sent', true]); relay.then = null;
        expect([sorted(there()), sorted(st().viewers), tapped > 0 && there().find((v) => v.label === 'Ben')!.tierAt! >= tapped], `SET LAST ${what}`).toEqual([want, want, true]);
      });
    }
    stored.phone = phone; before.set(PLAN, theirs(before.get(PLAN) as Ev, T + 2 * HOUR, true, (l) => off(l, T + 3 * HOUR + MIN))); Object.assign(relay, { events: new Map(before), sent: [] });   // (switched off on the Mac an hour ago, by a clock an hour fast)
    await on('phone', T + 3 * HOUR, async () => {
      let came = false; relay.then = (e) => { const ev = e as Ev; if (came || dOf(ev) !== PLAN) return; came = true; relay.events.set(PLAN, theirs(ev, Date.now(), false, cy)); };
      expect([await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), came, sorted(there())], 'SET LAST after one by a fast clock').toEqual(['sent', true, [['Ann', 'safe'], ['Ben', 'trusted'], ['Cy', 'safe']]]); relay.then = null;
    });
  }, 60_000);

  it('⭐ SET SINCE THE TAP — a new token for Ann, or Ben\'s balances, tapped on the phone, which is put away before the change is made and taken up hours later: what the Mac has done to them since stands. Ann\'s newer key is not ended, Ben sees what he was last set to; and what is tapped after that is made', async () => {
    // Mutations: an older key put over a newer one → red: she is out, and the token the Mac gave her opens nothing; a switch made whatever has been set since it was tapped → red: the list on the phone has the balances on until the relays are read back; the time it is made kept for the time it was tapped → red: he is shown the balances again
    const key = (v: number) => keyOf(16 * v), rekey = (v: number) => st().updateViewerSlot(0, { pubkeyHex: key(v), npub: `npub1Ann${v}`, keyVersion: v }), tapped = T + HOUR + MIN;
    await on('mac', T, () => { add('Ann'); add('Ben'); }); await on('phone', T + HOUR);
    await on('mac', T + 2 * HOUR, async () => { rekey(2); rekey(3); st().updateViewerSlot(1, { tier: 'trusted' }); await passes(400); st().updateViewerSlot(1, { tier: 'safe' }); });
    await on('phone', T + 4 * HOUR, async () => {
      expect(await change(() => rekey(2)), 'SET SINCE THE TAP her older key').toBe('sent');
      expect([there()[0].pubkeyHex, st().viewers[0].keyVersion, st().removedViewers.includes(key(3)), sentTo(key(3)).includes('tombstone')], 'SET SINCE THE TAP the newer one stands').toEqual([key(3), 3, false, false]);
      let then = ''; await change(() => { st().updateViewerSlot(1, { tier: 'trusted', tierAt: tapped }); then = st().viewers[1].tier; }); expect([then, there()[1].tier, st().viewers[1].tier], 'SET SINCE THE TAP his balances, not even for a moment').toEqual(['safe', 'safe', 'safe']);
      const again = Date.now() - MIN; expect(await change(() => { rekey(4); st().updateViewerSlot(1, { tier: 'trusted', tierAt: again }); }), 'SET SINCE THE TAP tapped after that').toBe('sent');
      expect(there().map((v) => [v.keyVersion, v.tier, v.tierAt]), 'SET SINCE THE TAP …is made').toEqual([[4, 'safe', undefined], [1, 'trusted', again]]);
    }, { synced: false });
  }, 60_000);

  it('⭐ OVER WHEN IT IS OVER — someone added on the phone, "sent"; two hours later a device with an older build, which keeps no word of the removed, takes them off the list: they are off it, whatever is done on the phone next. What a change puts into a list that comes it puts in while it is under way, and no longer', async () => {
    // Mutation: the putting together never taken off → red: they are back at the next entry, on every device
    await on('mac', T, () => { add('Ann'); });
    await on('phone', T + HOUR, async () => {
      expect(await change(() => { add('Ben'); }), 'OVER WHEN IT IS OVER premise').toBe('sent'); vi.setSystemTime(T + 3 * HOUR); const plan = relay.events.get(PLAN) as Ev, { events } = JSON.parse(plan.content) as { events: S['planEvents'] };
      relay.events.set(PLAN, { ...plan, id: 'mac', created_at: Math.floor(Date.now() / 1000), content: JSON.stringify({ events: [...events, { id: 'without him', ts: Date.now() - MIN, device: 'mac', kind: 'set', field: 'viewers', value: there().filter((v) => v.label === 'Ann') }] }) });
      await syncNow({} as never); await passes(1200); await entry('e1'); await passes(4000); expect([labels_now(), there().map((v) => v.label)], 'OVER WHEN IT IS OVER').toEqual([['Ann'], ['Ann']]);
    });
  }, 60_000);

  it('⭐ NOT READ BACK — the relay takes the change, and answers no question after it: "sent" is what the relays show, so it is only kept. And where another device\'s list is in its place each time it is read back, that is the word too, after a few goes', async () => {
    // Mutations: the read-back's answer not looked at, as it was → red; "sent" once the goes are used up → red
    const CY: ViewerSlot = { index: 2, pubkeyHex: keyOf(2), npub: 'npub1Cy', label: 'Cy', tier: 'safe', keyVersion: 1 };
    await on('mac', T, () => { add('Ann'); add('Ben'); });
    await on('mac', T + HOUR, async () => {
      relay.then = (ev) => { if (dOf(ev as Ev) === PLAN) relay.silent = true; };
      expect([await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), there().map((v) => v.tier)], 'NOT READ BACK').toEqual(['kept', ['safe', 'trusted']]);
      Object.assign(relay, { then: null, silent: false }); await passes(60_000); await syncNow({} as never); await passes(1200); let n = 0; const was = there();
      relay.then = (e) => { const ev = e as Ev; if (dOf(ev) !== PLAN) return; n++; const log = (JSON.parse(ev.content) as { events: S['planEvents'] }).events; relay.events.set(PLAN, { ...ev, id: `theirs ${n}`, created_at: ev.created_at + 1, content: JSON.stringify({ events: [...log, { id: `list ${n}`, ts: Math.max(...log.map((x) => x.ts)) + 1, device: 'phone', kind: 'set', field: 'viewers', value: [...was, CY] }] }) }); };   // (it has not heard of the change)
      expect([await change(() => st().updateViewerSlot(1, { tier: 'safe' })), n > 3 && n < 12], `NOT READ BACK another's each time (${n})`).toEqual(['kept', true]); relay.then = null;
    });
  }, 60_000);

  it('⭐ THE LIST IT WAS MADE ON — while the phone makes a new person\'s key the Mac shows Ben the balances, and just as the phone\'s list goes out hides them again, and adds Cy: what the Mac did stands. And the new key it gives Ben in such a moment stays his, though the list of a third device, which has not heard of it, lands as the phone\'s goes out', async () => {
    // Mutations: a switch as the phone's list had it put on top of the one set later → red, the first; the change measured against the list as the key was ready, and not from its beginning → red, the second: Ben is off the list, with neither key
    await on('mac', T, () => { add('Ann'); add('Ben'); }); await on('phone', T + HOUR); const DEE: ViewerSlot = { index: 3, pubkeyHex: keyOf(3), npub: 'npub1Dee', label: 'Dee', tier: 'safe', keyVersion: 1 };
    const macs = (ev: Ev, tier: 'safe' | 'trusted', n: number) => { const log = (JSON.parse(ev.content) as { events: S['planEvents'] }).events; relay.events.set(PLAN, { ...ev, id: `mac ${n}`, created_at: ev.created_at + 1, content: JSON.stringify({ events: [...log, { id: `list ${n}`, ts: Date.now() + n, device: 'mac', kind: 'set', field: 'viewers', value: [...foldPlanEvents(log).viewers!.filter((v) => v.label !== 'Dee').map((v) => (v.label === 'Ben' ? { ...v, tier } : v)), ...(n > 1 ? [{ ...DEE, index: 2, pubkeyHex: keyOf(2), label: 'Cy' }] : [])] }] }) }); };
    await on('phone', T + 3 * HOUR, async () => {
      const made = change(async (still) => {
        await new Promise((r) => setTimeout(r, 2 * SEC)); macs(relay.events.get(PLAN) as Ev, 'trusted', 1); expect(await still(), 'THE LIST IT WAS MADE ON premise').toBe(true); expect(sorted(st().viewers), 'THE LIST IT WAS MADE ON premise: read').toEqual([['Ann', 'safe'], ['Ben', 'trusted']]);
        let came = false; relay.then = (e) => { if (came || dOf(e as Ev) !== PLAN) return; came = true; macs(e as Ev, 'safe', 2); }; st().addViewerSlot(DEE);
      });
      expect(await made, 'THE LIST IT WAS MADE ON').toBe('sent'); relay.then = null; expect(sorted(there()), 'THE LIST IT WAS MADE ON').toEqual([['Ann', 'safe'], ['Ben', 'safe'], ['Cy', 'safe'], ['Dee', 'safe']]);
    });
    await on('phone', T + 5 * HOUR, async () => {
      const old = relay.events.get(PLAN) as Ev, log = (JSON.parse(old.content) as { events: S['planEvents'] }).events, list = foldPlanEvents(log).viewers!, put = (ev: Ev, id: string, ...more: [string, unknown][]) => relay.events.set(PLAN, { ...ev, id, created_at: ev.created_at + 1, content: JSON.stringify({ events: [...log, ...more.map(([field, value], k) => ({ id: `${id} ${k}`, ts: Date.now() + 5 + k, device: id, kind: 'set', field, value }))] }) });
      const made = change(async (still) => {
        await new Promise((r) => setTimeout(r, 2 * SEC)); put(old, 'mac', ['viewers', list.map((v) => (v.label === 'Ben' ? { ...v, pubkeyHex: keyOf(4), keyVersion: 2 } : v))], ['removedViewers', [keyOf(1)]]); expect([await still(), st().viewers.map((v) => v.keyVersion)], 'THE LIST IT WAS MADE ON premise: his new key read').toEqual([true, [1, 2, 1, 1]]);
        let came = false; relay.then = (e) => { if (came || dOf(e as Ev) !== PLAN) return; came = true; setTimeout(() => put(e as Ev, 'tablet', ['viewers', [...list, { ...DEE, index: 6, pubkeyHex: keyOf(6), label: 'Fay' }]]), 100); }; st().addViewerSlot({ ...DEE, index: 5, pubkeyHex: keyOf(5), label: 'Eve' });
      });
      expect(await made, 'THE LIST IT WAS MADE ON').toBe('sent'); relay.then = null; expect([there().map((v) => v.label).sort(), there().find((v) => v.label === 'Ben')?.pubkeyHex], 'THE LIST IT WAS MADE ON his new key').toEqual([['Ann', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay'], keyOf(4)]);
    });
  }, 60_000);

  it('⭐ LEFT OUT, NOT ENDED — a list saved by a third device that had not heard of Cy yet leaves her out for a moment: she is not told to go, for whoever added her puts her back. One who has been removed is, from here as well', async () => {
    // Mutation: whoever drops off the list told to go, as it was → red: someone just added, who is on the list a second later, is shown nothing until the next entry
    await on('mac', T, () => { add('Ann'); add('Ben'); }); await on('phone', T + HOUR); await on('tablet', T + HOUR); const before = copy();
    await on('phone', T + 2 * HOUR, () => add('Cy')); const phones = relay.events.get(PLAN) as Ev; relay.events = new Map(before);
    await on('tablet', T + 2 * HOUR + SEC, () => st().updateViewerSlot(1, { tier: 'trusted' })); const tablets = relay.events.get(PLAN) as Ev; relay.events = new Map(before);
    await on('mac', T + 3 * HOUR, async () => {
      relay.sent = []; relay.events.set(PLAN, { ...phones, created_at: Math.floor(Date.now() / 1000) }); await syncNow({} as never); await passes(1200); expect(labels_now(), 'LEFT OUT, NOT ENDED premise: heard of').toEqual(['Ann', 'Ben', 'Cy']);
      relay.events.set(PLAN, { ...tablets, created_at: Math.floor(Date.now() / 1000) + 5 }); await syncNow({} as never); await passes(1200); expect(labels_now(), 'LEFT OUT, NOT ENDED premise: left out').toEqual(['Ann', 'Ben']);
      expect([sentTo(keyOf(2)).filter((x) => x === 'tombstone'), st().pendingViewerRevocations], 'LEFT OUT, NOT ENDED').toEqual([[], []]);
    });
    await on('phone', T + 4 * HOUR, () => st().removeViewerSlot(0)); relay.sent = [];
    await on('mac', T + 5 * HOUR); expect(sentTo(keyOf(0)), 'LEFT OUT, NOT ENDED one removed').toEqual(['tombstone']);
  }, 60_000);

  it('⭐ AHEAD OF THE CLOCK — a plan that takes someone out is dated half a minute ahead, one with any other change to the list ten seconds, an edit not at all; a tombstone ten minutes: nothing is ever sent to that key again, and another device\'s clock can be fast', async () => {
    // Mutations: a list change dated as an edit is → red; an edit dated ahead too → red; a tombstone half a minute ahead, as it was → red: a copy by a clock 45 seconds fast stands over it
    const ahead = new Map<string, number>(), near = (d: string, to: number) => (ahead.get(d) ?? -99) >= to - 1.5 && ahead.get(d)! <= to;
    await on('mac', T, () => { add('Ann'); add('Ben'); });
    await on('mac', T + HOUR, async () => {
      relay.then = (e) => { ahead.set(dOf(e as Ev), (e as Ev).created_at - Date.now() / 1000); };
      expect([await change(() => add('Cy')), near(PLAN, 10)], `AHEAD OF THE CLOCK an add (${ahead.get(PLAN)} s)`).toEqual(['sent', true]); await passes(60_000);
      st().emitPlanSets([['income', 5300]]); await passes(2800); expect(near(PLAN, 0), `AHEAD OF THE CLOCK an edit (${ahead.get(PLAN)} s)`).toBe(true); await passes(60_000);
      expect([await change(() => st().removeViewerSlot(0)), near(PLAN, 30), near(`personal-bloc:viewer:v2:${keyOf(0)}`, 600)], `AHEAD OF THE CLOCK a removal, and its tombstone (${ahead.get(PLAN)} s)`).toEqual(['sent', true, true]); relay.then = null;
    });
  }, 60_000);

  it('⭐ REFUSED ONCE — a change to the list that the relay turns down for a moment, being asked too often: said, sent with the next sync, and no word on the one after, which is dated ahead like any. A relay that takes nothing from the future has each at once all the same, dated as any other: a removal, its tombstone, and what the others are sent after it', async () => {
    // Mutations: one refusal, and nothing is dated ahead until the app is opened again, as it was → red, the next removal; not sent again as of now → red: that relay's removal is only kept — or its tombstone, or the others' copies, never go; from ten minutes ahead to none at once → red, the last; the second refusal's word taken for the first's → red: it goes round and round
    const ahead = () => (relay.events.get(PLAN) as Ev).created_at - Date.now() / 1000; let asked = 0;
    await on('mac', T, () => { add('Ann'); add('Ben'); add('Cy'); });
    await on('mac', T + HOUR, async () => {
      relay.meets = (ev) => { if (dOf(ev as Ev) === PLAN) throw new Error(asked++ % 2 ? 'replaced: have newer event' : 'rate-limited: slow down'); };   // (…and the second time that it has one: the first of them, on a relay that took it)
      expect([await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), asked], 'REFUSED ONCE it is said').toEqual(['kept', 2]); relay.meets = null;
      await passes(60_000); await syncNow({} as never); await passes(1200); expect([there().map((v) => v.tier), st().planDirty], 'REFUSED ONCE …and goes').toEqual([['safe', 'trusted', 'safe'], false]); await passes(60_000);
      let was = -99; relay.then = (e) => { if (dOf(e as Ev) === PLAN) was = ahead(); };
      expect([await change(() => st().removeViewerSlot(0)), was > 28], `REFUSED ONCE the next removal (${was} s)`).toEqual(['sent', true]); relay.then = null; await passes(60_000);
      relay.future = false; relay.sent = [];
      expect([await change(() => st().removeViewerSlot(1)), listThere(), sentTo(keyOf(1)), st().pendingViewerRevocations], 'REFUSED ONCE a relay that takes nothing from the future').toEqual(['sent', ['Cy'], ['tombstone'], []]);
      await passes(1200); expect(sentTo(keyOf(2)).length > 0, 'REFUSED ONCE …and what Cy is sent after it').toBe(true);
      await passes(60_000); relay.future = 60; let told = -99; relay.then = (e) => { if (dOf(e as Ev).endsWith(keyOf(2))) told = (e as Ev).created_at - Date.now() / 1000; };
      expect([await change(() => st().removeViewerSlot(2)), told > 28 && told <= 30], `REFUSED ONCE one that takes a minute of it: her tombstone half a minute ahead (${told} s)`).toEqual(['sent', true]); relay.then = null;
    });
    await on('mac', T + 2 * HOUR, async () => {   // a tombstone that has waited since another day, and nothing else to send
      useStore.setState({ pendingViewerRevocations: [keyOf(3)] } as never); relay.sent = []; await syncNow({} as never); await passes(1200);
      expect([sentTo(keyOf(3)), st().pendingViewerRevocations], 'REFUSED ONCE a tombstone alone').toEqual([['tombstone'], []]);
    }, { synced: false });
  }, 60_000);

  it('⭐ REFUSED, NOT UNANSWERED — what a relay refuses is sent again, dated nearer to now, and never under what the relays have; what no relay answered is not: it may be there', async () => {
    // Mutations: sent again whatever the word was → red, the first; what the relays have forgotten the next time → red, the second: it is dated under that
    await on('mac', T, async () => {
      const { publishEncrypted } = await import('../publish'), now = Math.floor(Date.now() / 1000), at: number[] = []; let says = 'connection failure: gone';
      relay.meets = (ev) => { at.push((ev as Ev).created_at - now); throw new Error(says); }; const send = async (d: string) => { at.length = 0; await publishEncrypted(signer as never, 'ownerpk', d, 1, [FIRST], undefined, now + 100, 600).catch(() => {}); return [...at]; };
      expect(await send('x'), 'REFUSED, NOT UNANSWERED no answer').toEqual([600]); says = 'blocked: not now'; expect(await send('y'), 'REFUSED, NOT UNANSWERED refused').toEqual([600, 100, 100]);
    });
  }, 60_000);

  it('⭐ THE ONE BEGUN LATER — an entry\'s copy for Ann is still with the signer when she is removed, and leaves it after her tombstone has gone: each is dated as it is begun, so the copy takes the place of nothing', async () => {
    // Mutations: dated once the signer has locked it → red: Ann holds the plan again, for good; its date kept in mind only then → red: two begun in one second have one date
    const encrypt = signer.nip44.encrypt; let let_go = () => {}, asked = 0; const held = new Promise<void>((r) => { let_go = r; });
    await on('mac', T, () => { add('Ann'); add('Ben'); });
    await on('mac', T + HOUR, async () => {
      signer.nip44.encrypt = async (pk, p) => { if (pk === keyOf(0) && !asked++) await held; return p; };
      try {
        await entry('e1'); expect(asked, 'THE ONE BEGUN LATER premise: her copy is with the signer').toBe(1);
        expect(await change(() => st().removeViewerSlot(0)), 'THE ONE BEGUN LATER').toBe('sent'); let_go(); await passes(1200);
      } finally { signer.nip44.encrypt = encrypt; }
      expect([sentTo(keyOf(0)).slice(-2), (JSON.parse((relay.events.get(`personal-bloc:viewer:v2:${keyOf(0)}`) as Ev).content) as { revoked?: boolean }).revoked], 'THE ONE BEGUN LATER').toEqual([['tombstone', 'plan'], true]);
      const { publishEncrypted } = await import('../publish'); let locked = () => {}; const slow = { ...signer, nip44: { ...signer.nip44, encrypt: (_pk: string, p: string) => new Promise<string>((r) => { locked = () => r(p); }) } };
      const first = publishEncrypted(slow as never, st().nostrPubkey!, 'x', 1, st().nostrRelays), second = await publishEncrypted(signer as never, st().nostrPubkey!, 'x', 2, st().nostrRelays); locked();
      expect(second - await first, 'THE ONE BEGUN LATER …in the same second: a second apart').toBe(1);
    });
  }, 60_000);

  it('⭐ NOT OVER HER TOMBSTONE — the copy that follows a change to the list is turned down, for a later one being there or for now, just as this device has begun to tell her to go: the copy is not sent again, and she can read nothing', async () => {
    // Mutations: a copy told that a later one is there sent over it → red; one refused for another reason sent once more, whatever has been begun for her since → red, the second
    const ANN = `personal-bloc:viewer:v2:${keyOf(0)}`; await on('mac', T, () => { add('Ann'); add('Ben'); }); const before = copy(), mac = stored.mac;
    for (const word of ['replaced: have newer event', 'rate-limited: slow down']) {
      stored.mac = mac; relay.events = new Map(before);
      await on('mac', T + HOUR, async () => {
        const { publishViewerRevocationNow } = await import('../syncEngine'); let came = false; relay.sent = [];
        relay.meets = (ev) => { if (came || dOf(ev as Ev) !== ANN) return; came = true; void publishViewerRevocationNow(keyOf(0)); throw new Error(word); };
        expect(await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), 'NOT OVER HER TOMBSTONE premise').toBe('sent'); await passes(1200); relay.meets = null;
        expect([came, (JSON.parse((relay.events.get(ANN) as Ev).content) as { revoked?: boolean }).revoked, sentTo(keyOf(0))], `NOT OVER HER TOMBSTONE told "${word}"`).toEqual([true, true, ['tombstone']]);
      });
    }
  }, 60_000);

  it('⭐ TOLD, THEN SENT — "sent" waits for the tombstone too: a removal whose plan went and whose tombstone was not taken is only kept, and the next sync tells her', async () => {
    // Mutation: the plan's yes is enough → red: "Removed", and her app shows the plan until who knows when
    await on('mac', T, () => { add('Ann'); add('Ben'); });
    await on('mac', T + HOUR, async () => {
      relay.meets = (ev) => { if (dOf(ev as Ev).includes(':viewer:')) throw new Error('blocked: not now'); };
      expect([await change(() => st().removeViewerSlot(0)), wasRemoved(), st().pendingViewerRevocations.length], 'TOLD, THEN SENT').toEqual(['kept', true, 1]);
      relay.meets = null; relay.sent = []; await syncNow({} as never); await passes(1200);
      expect([sentTo(keyOf(0)), st().pendingViewerRevocations.length], 'TOLD, THEN SENT the next sync').toEqual([['tombstone'], 0]);
    });
  }, 60_000);

  it('⭐ TOLD ALREADY — another device has heard of the removal, live, and its own word to Ann is there first, dated later: a relay that says so is no trouble. This one\'s goes over it, and the change is sent', async () => {
    // Mutation: left for the next sync → red: "not sent yet" said of what is there, and someone just added is taken back for it
    await on('mac', T, () => { add('Ann'); add('Ben'); });
    await on('mac', T + HOUR, async () => {
      const ANN = `personal-bloc:viewer:v2:${keyOf(0)}`; let came = 0; relay.strict = true;
      relay.meets = (e) => { const ev = e as Ev; if (dOf(ev) === ANN && !came++) relay.events.set(ANN, { ...ev, id: 'theirs', created_at: ev.created_at + 2 }); };
      expect([await change(() => st().removeViewerSlot(0)), st().pendingViewerRevocations, came], 'TOLD ALREADY').toEqual(['sent', [], 2]);
      const last = relay.events.get(ANN) as Ev; expect([last.id === 'theirs', (JSON.parse(last.content) as { revoked?: boolean }).revoked], 'TOLD ALREADY what she reads').toEqual([false, true]); relay.meets = null;
    });
  }, 60_000);

  it('⭐ TOLD BY AN OLDER COPY TOO — the Mac\'s removal is on a relay that the phone has not heard for a while, under an older date than the phone\'s own plan elsewhere: once it answers, Ann is out here, and is told so from here as well', async () => {
    // Mutation: an older copy\'s news taken in, and who it drops not told → red: her app keeps the last copy this phone sent her
    const before = await apart(), now = copy(), events = new Map(before); Object.assign(relay, { silent: true, second: { takes: true, events } });
    await on('phone', T + 3 * HOUR, async () => {
      st().emitPlanSets([['income', 5400]]); await passes(3000); relay.sent = [];
      expect([(events.get(PLAN) as Ev).created_at > (now.get(PLAN) as Ev).created_at, labels_now()], 'TOLD BY AN OLDER COPY TOO premise').toEqual([true, ['Ann', 'Ben']]);
      relay.silent = false; vi.setSystemTime(T + 4 * HOUR); await syncNow({} as never); await passes(1200);
      expect([labels_now(), sentTo(keyOf(0))], 'TOLD BY AN OLDER COPY TOO').toEqual([['Ben', 'Cy'], ['tombstone']]);
    });
  }, 60_000);

  it('⭐ THE COPIES ALONE — owed because the list could not be read, they are not the plan\'s business: at the next look that sees they go, and nothing else does; where nobody looks on, nothing is owed, nor looked at', async () => {
    // Mutations: the plan marked for them, as it was → red: it is sent again and again, and the journal with it; a look though there is no one to send to → red
    await on('mac', T, () => { add('Ben'); });
    await on('mac', T + HOUR, async () => {
      const { publishViewerSnapshotNow } = await import('../syncEngine'), kinds = () => [...new Set((relay.sent as Ev[]).map((e) => dOf(e).replace(/[0-9a-f]{64}$/, '')))];
      vi.setSystemTime(Date.now() + MIN); await entry('e1'); relay.silent = true; relay.sent = []; const pulls = relay.pulls;
      for (let i = 0; i < 3; i++) { vi.setSystemTime(Date.now() + MIN); void publishViewerSnapshotNow(); await passes(1200); }
      expect([kinds(), relay.pulls > pulls, st().viewerCopiesOwed, st().planDirty, st().recordsDirty], 'THE COPIES ALONE it looks, and waits').toEqual([[], true, true, false, false]);
      relay.silent = false; vi.setSystemTime(Date.now() + MIN); void publishViewerSnapshotNow(); await passes(1200);
      expect([kinds(), sentTo(keyOf(1)), st().viewerCopiesOwed], 'THE COPIES ALONE then they go').toEqual([['personal-bloc:viewer:v2:'], ['plan'], false]);
      useStore.setState({ viewerCopiesOwed: true }); st().removeViewerSlot(1); await passes(4000); vi.setSystemTime(Date.now() + MIN); const looked = relay.pulls; await entry('e2');
      expect([relay.pulls - looked, st().viewerCopiesOwed], 'THE COPIES ALONE no one to send to').toEqual([0, false]);
    });
  }, 60_000);

  it('⭐ NOT THE JOURNAL AGAIN — the two relays that took it answer no question since, the third shows a journal from before and takes nothing: what was sent and taken minutes ago is not called unsent again at each sync; ten minutes on it is, until one of the two answers. Where all of them answer, one that is behind is put right at once', async () => {
    // Mutations: unsent at every sync that finds it behind, as it was → red: a warning all day over an entry that is there; not even where all answer → red: an entry another device\'s older page wrote over stays away for minutes; any journal sent just now holds the next one back → red: the one with the phone's entry in it; sent over what one of three shows (Batch 3b) → red; a page the relays have held before never sent again, though every month is in (Batch 3b) → red, the last
    await on('mac', T, async () => { add('Ben'); await entry('e0'); }); const old = copy(); await on('phone', T + 30 * MIN, () => entry('e9')); const phones = copy();
    Object.assign(relay, { events: new Map(old), second: { takes: true, events: new Map(old), keeps: true } });
    const journals = () => (relay.sent as Ev[]).filter((e) => dOf(e) === 'personal-bloc:records:v2:manifest').length;
    await on('mac', T + HOUR, async () => {
      relay.sent = []; await entry('e1'); expect(journals(), 'NOT THE JOURNAL AGAIN premise: sent, and taken').toBe(1); relay.sent = []; relay.silent = true; relay.second!.mute = true;
      for (let i = 0; i < 4; i++) { await syncNow({} as never); await passes(1200); }
      expect([journals(), st().recordsDirty], 'NOT THE JOURNAL AGAIN').toEqual([0, false]);
      for (const [d, e] of phones) if (d.includes('records')) relay.second!.events.set(d, e);   // the phone's entry comes in by the one that answers: what this device holds now was never sent
      await syncNow({} as never); await passes(1200); expect([journals(), st().recordsDirty, st().dayLog.map((e) => e.id).sort()], 'NOT THE JOURNAL AGAIN with something new in it: unsent at once, and it waits for a second to answer').toEqual([0, true, ['e0', 'e1', 'e9']]);
      relay.silent = false; await syncNow({} as never); await passes(1200); expect([journals(), st().recordsDirty], 'NOT THE JOURNAL AGAIN one more answers: it goes').toEqual([1, false]); relay.sent = []; relay.silent = true;
      vi.setSystemTime(Date.now() + 11 * MIN); await syncNow({} as never); await passes(1200); expect([journals(), st().recordsDirty], 'NOT THE JOURNAL AGAIN ten minutes on').toEqual([0, true]);
      relay.silent = false; await syncNow({} as never); await passes(1200); expect([journals(), st().recordsDirty], 'NOT THE JOURNAL AGAIN …until it is seen there: nothing to send').toEqual([0, false]);
    });
    Object.assign(relay, { silent: false, second: null });
    await on('mac', T + 2 * HOUR, async () => {
      await entry('e2'); const older = old; for (const [d, e] of older) if (d.includes('records')) relay.events.set(d, { ...(e as Ev), id: `older-${d}`, created_at: Math.floor(Date.now() / 1000) + 5 });
      relay.sent = []; await syncNow({} as never); await passes(1200); expect(journals(), 'NOT THE JOURNAL AGAIN written over by an older one: at once').toBe(1);
    });
  }, 60_000);

  it('⭐ NOT EVERY MINUTE — one relay takes the plan and the others answer no question: it goes to that one, and stays owed; the same plan is not sent there again at each try. An edit is, and once another answers so is the whole; and it goes at the next try where another device\'s has taken its place', async () => {
    // Mutations: sent at each try, as it was → red: once a minute, for as long as the app is in front; another device's plan there, and nothing said of it → red: the edit is on no relay for ten minutes; any copy not seen before taken for another's → red: a relay that shows late what this device sent sets it off again
    await on('mac', T, () => { add('Ben'); }); const events = copy(); Object.assign(relay, { silent: true, second: { takes: true, events, mute: true } }); let at = events.get(PLAN);
    const plans = () => { const changed = events.get(PLAN) !== at; at = events.get(PLAN); return changed; };
    await on('mac', T + HOUR, async () => {
      st().emitPlanSets([['income', 5300]]); await passes(3000); expect([plans(), st().planDirty], 'NOT EVERY MINUTE once').toEqual([true, true]);
      for (let i = 0; i < 3; i++) { vi.setSystemTime(Date.now() + MIN); await syncNow({} as never); await passes(1200); }
      expect([plans(), st().planDirty], 'NOT EVERY MINUTE').toEqual([false, true]);
      st().emitPlanSets([['income', 5390]]); await passes(3000); expect(plans(), 'NOT EVERY MINUTE an edit goes').toBe(true); const before = at;
      st().emitPlanSets([['income', 5400]]); await passes(3000); plans(); const mine = at;
      events.set(PLAN, before); plans(); vi.setSystemTime(Date.now() + MIN); await syncNow({} as never); await passes(1200); expect(plans(), 'NOT EVERY MINUTE its own from before, shown late').toBe(false); at = mine; events.set(PLAN, mine);
      const other = { ...(at as Ev), id: 'other', content: (at as Ev).content.replace(/,?\{[^{}]*"value":5400[^{}]*\}/, '') }; other.created_at++; events.set(PLAN, other); plans();
      expect([other.content.includes('5400'), JSON.parse(other.content).events.length > 0], 'NOT EVERY MINUTE premise: a plan without the edit').toEqual([false, true]);
      vi.setSystemTime(Date.now() + MIN); await syncNow({} as never); await passes(1200); expect([plans(), (events.get(PLAN) as Ev).content.includes('5400')], 'NOT EVERY MINUTE another device\'s in its place').toEqual([true, true]);
      relay.silent = false; await syncNow({} as never); await passes(1200); expect([planOnRelay().some((e) => e.value === 5400), st().planDirty], 'NOT EVERY MINUTE another answers').toEqual([true, false]);
    });
  }, 60_000);

  it('⭐ A BAD MOMENT — one relay dead for good, and another that takes nothing just as an edit goes out: it has it at the next try, seconds later. One that never takes anything is tried again less and less; and a tap, or the app in front again, sends at once', async () => {
    // Mutations: a send that failed rests as long as one that was taken → red: the edit is on one relay alone for ten minutes (today's app: five seconds); as short each time → red: once a minute, for as long as the app is in front
    await on('mac', T, () => { add('Ben'); }); const events = copy(), second: NonNullable<typeof relay.second> = { takes: true, events, keeps: true }; Object.assign(relay, { silent: true, second });
    const signed = vi.spyOn(signer, 'signEvent'), plans = () => { const n = signed.mock.calls.filter(([e]) => dOf(e as unknown as Ev) === PLAN).length; signed.mockClear(); return n; };
    const there = () => (JSON.parse((events.get(PLAN) as Ev).content) as { events: S['planEvents'] }).events.some((e) => e.value === st().income);
    await on('mac', T + HOUR, async () => {
      const { tellAgain } = await import('../pullGate'); plans();
      st().emitPlanSets([['income', 5300]]); await passes(3000); expect([there(), st().planDirty], 'A BAD MOMENT premise: owed').toEqual([false, true]);
      delete second.keeps; await passes(2000); await syncNow({} as never); await passes(1200); expect([there(), st().planDirty], 'A BAD MOMENT').toEqual([true, false]);
      second.keeps = true; plans(); st().emitPlanSets([['income', 5400]]); await passes(3000);
      for (let i = 0; i < 30; i++) { vi.setSystemTime(Date.now() + MIN); await syncNow({} as never); await passes(1200); }
      const n = plans(); expect([st().planDirty, n > 4, n < 12], `A BAD MOMENT for good: half an hour of tries, ${n} sent`).toEqual([true, true, true]);
      delete second.keeps; vi.setSystemTime(Date.now() + 5000); await syncNow({} as never); await passes(1200); expect(there(), 'A BAD MOMENT premise: it rests').toBe(false);
      tellAgain(); await syncNow({} as never); await passes(1200); expect([there(), st().planDirty], 'A BAD MOMENT a tap').toEqual([true, false]);
    });
    signed.mockRestore();
  }, 60_000);

  it('⭐ WORTH THE WAIT — a relay that takes longer than the usual time to answer, beside two that do, one of which takes nothing: the plan is owed, and at the next try the slow one is given its time, and has it', async () => {
    // Mutation: given no longer → red: owed for as long as that lasts, though two relays would take it
    await on('mac', T, () => { add('Ben'); }); const events = copy(); Object.assign(relay, { slow: true, second: { takes: true, events, keeps: true } });
    await on('mac', T + HOUR, async () => {
      st().emitPlanSets([['income', 5300]]); await passes(3000); expect(st().planDirty, 'WORTH THE WAIT premise: owed').toBe(true);
      await syncNow({} as never); await passes(1200); expect([planOnRelay().some((e) => e.value === 5300), st().planDirty], 'WORTH THE WAIT').toEqual([true, false]);
    });
  }, 60_000);

  it('⭐ NOT KEPT WAITING — once a sync has found one relay silent, the looks that follow say whom they will wait for: those that answered. A minute on, or with nothing silent, all of them', async () => {
    // Mutation: the look asks as a sync does → red: seconds for one dead relay, three times over in a change to the list
    await on('mac', T, () => { add('Ben'); }); const events = copy(); Object.assign(relay, { silent: true, second: { takes: true, events } });
    await on('mac', T + HOUR, async () => {
      relay.asks = []; expect(await change(() => st().updateViewerSlot(1, { tier: 'trusted' })), 'NOT KEPT WAITING').toBe('sent');
      expect([relay.asks[0], relay.asks.length > 2, relay.asks.slice(1).every((a) => String(a) === String([SECOND, THIRD]))], 'NOT KEPT WAITING the sync all, the looks two').toEqual([undefined, true, true]);
      vi.setSystemTime(Date.now() + 2 * MIN); relay.asks = []; st().emitPlanSets([['income', 5300]]); await passes(3000); expect(relay.asks[0], 'NOT KEPT WAITING a minute on').toBeUndefined();
    });
  }, 60_000);

  it('⭐ ONE REFUSAL — this device\'s plan is the newest by date, on a relay that is down; the others show an older one it has not read, and its signer refuses, once: that one is not written over for it. Shut the time after too, it is no plan, and stands in nobody\'s way', async () => {
    // Mutations: older by date is enough → red, the first: what it says is gone, unread; never passed over → red, the last: the plan waits for good
    await on('mac', T, () => { add('Ann'); }); const plan = copy().get(PLAN) as Ev, news = { ts: T + 1, device: 'new', kind: 'set', field: 'expenses', value: 4200 };
    for (const heals of [true, false]) {
      const unread = { ...plan, id: `unread ${heals}`, created_at: plan.created_at - 60, content: JSON.stringify({ events: [...(JSON.parse(plan.content) as { events: unknown[] }).events, { ...news, id: `news ${heals}` }] }) };
      relay.events = new Map<string, unknown>([[PLAN, unread]]); let no = true; const open = vi.spyOn(signer.nip44, 'decrypt').mockImplementation(async (_pk, c) => { if (no && c === unread.content) throw new Error('no'); return c; });
      await on('mac', T + HOUR, async () => {
        st().emitPlanSets([['income', 5500]]); await syncNow({} as never); await passes(400);
        expect([(relay.events.get(PLAN) as Ev).id, st().planDirty], `ONE REFUSAL (${heals}) the first time`).toEqual([unread.id, true]);
        no = !heals; await syncNow({} as never); await passes(1200);
        expect([(relay.events.get(PLAN) as Ev).id !== unread.id, planOnRelay().some((e) => e.id === `news ${heals}`), st().planDirty], `ONE REFUSAL (${heals}) then`).toEqual([true, heals, false]);
      }, { synced: false });
      open.mockRestore();
    }
  }, 60_000);

  it('⭐ BROKEN OFF — a signer that can\'t be brought back, or a look that breaks off half-way: the change is not made, and the page is told, not left waiting', async () => {
    // Mutations: a sync that throws takes the change down with it → red; a look that broke off taken for one that read → red: the change is made on whatever is here
    await on('mac', T, () => { add('Ann'); });
    await on('mac', T + HOUR, async () => {
      const make = vi.fn(); useStore.setState({ nostrSigner: null, nostrSigningMethod: 'nip07' } as never);
      expect([await change(make), make.mock.calls.length], 'BROKEN OFF no signer').toEqual(['not-synced', 0]);
      const bring = vi.spyOn(await import('../session'), 'restoreSigner').mockRejectedValue(new Error('cancelled'));
      expect([await change(make), make.mock.calls.length, bring.mock.calls.length > 0], 'BROKEN OFF its return cancelled').toEqual(['not-synced', 0, true]); bring.mockRestore();
      useStore.setState({ nostrSigner: signer, nostrSigningMethod: 'local' } as never); expect(await change(() => {}), 'BROKEN OFF premise: there again').toBe('sent');
      const asks = await import('../askRelays'), ask = vi.spyOn(asks, 'askRelays').mockRejectedValue(new Error('broke off'));
      vi.setSystemTime(Date.now() + MIN); const gate = await import('../pullGate'); await gate.lookFirst(() => st().nostrRelays).catch(() => {}); ask.mockRestore();
      expect(gate.planUnseen(), 'BROKEN OFF a look half-way').toBe(true);
    });
  }, 60_000);

  it('⭐ THE KEYS PUT OUT — whatever becomes of a new token, the owner\'s key and the one just made are wiped from memory once it is over (the page\'s own code: nothing outside it can see them)', () => {
    // Mutation: either left out → red
    const page = readFileSync(new URL('../../../components/Settings/SharingPage.tsx', import.meta.url), 'utf8'), made = page.slice(page.indexOf('const doDerive ='), page.indexOf('const copyToken ='));
    const [over] = /\} finally \{[\s\S]*$/.exec(made) ?? [''];
    expect([over.includes('ownerSk?.fill(0)'), /derived[^;]*\?\.fill\(0\)/.test(over)], 'THE KEYS PUT OUT').toEqual([true, true]);
  });

  it('⭐ ANOTHER KEY FOR HER — a viewer given a new key: the old one is never fed again, though a stale list that still has it is saved last', async () => {
    // Mutation: a rotation that leaves the old key out of the removed → red
    await on('mac', T, () => { add('Ann'); add('Ben'); }); await on('phone', T + HOUR); const before = copy();
    await on('mac', T + 2 * HOUR, () => st().updateViewerSlot(0, { pubkeyHex: 'e'.repeat(64), npub: 'npub1e', keyVersion: 2 }));
    await on('phone', T + 3 * HOUR, async () => { relay.reads = before; await change(() => st().updateViewerSlot(1, { tier: 'trusted' })); relay.reads = null; }, { synced: false });
    await on('mac', T + 4 * HOUR); await on('phone', T + 5 * HOUR);
    relay.sent = []; await on('phone', T + 6 * HOUR, () => st().emitPlanSets([['income', 5100]]));
    expect([(stored.mac as S).viewers, (stored.phone as S).viewers].map((l) => l.some((v) => v.pubkeyHex === keyOf(0))), 'ANOTHER KEY FOR HER the old key is in neither list').toEqual([false, false]);
    expect(sentTo(keyOf(0)), 'ANOTHER KEY FOR HER nor fed').toEqual([]);
  }, 60_000);
});
