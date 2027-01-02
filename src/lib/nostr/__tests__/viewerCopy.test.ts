// Batch 1 (BL96; spec `pbloc-spec-batch-1-v1`, group 2 and §7) — a viewer's copy when a relay doesn't answer: what wipes it and what doesn't, what
// may come back, and how an ask says it ended. The real store and the real sync; nostr-tools' own pool on sockets in this process (no host is
// reached); real NIP-44 under invented keys. "On the screen" is what a viewer's pages go by: loaded, and the owner's income (invented, round).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
});

import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import { useWebSocketImplementation } from 'nostr-tools/pool';
import * as nip44 from 'nostr-tools/nip44';
import { useStore, partializeState } from '../../../store/useStore';
import { SETTINGS_FIELDS, VIEWER_SETTINGS_FIELDS, PREFS_FIELDS, PLAN_EVENT_FIELDS, APPLY_FIELDS } from '../../../store/settingsFields';
import { viewerDTag } from '../publish';
import { fetchViewerSnapshot, openViewerSync, closeViewerSync, setUnwrappedViewerKey, resetViewerSession } from '../viewerSync';

const key = (n: number) => new Uint8Array(32).fill(n);
const OWNER = key(11), VIEWER = key(12), SOMEONE = key(13), OWNER_2 = key(14), T = 1_780_000_000;
type Sent = ReturnType<typeof finalizeEvent>;
/** What the owner sends this viewer, in the clock's `second`: sealed to their key, at their address. */
const sent = (what: unknown, second: number, to = VIEWER, by = OWNER, at = VIEWER): Sent => finalizeEvent({
  kind: 30078, created_at: T + second, tags: [['d', viewerDTag(getPublicKey(at))]],
  content: nip44.encrypt(typeof what === 'string' ? what : JSON.stringify(what), nip44.getConversationKey(by, getPublicKey(to))),
}, by);
const plan = (income: number) => ({
  snapshotVersion: 2, privacyMode: 'trusted', records: { entries: [], deletions: {} }, strike: null,
  settings: { income, expenses: 3000, creditLine: 10_000, blocApr: 13, advisorStartDate: '2026-01-01', hasCbLoan: false },
});
const removal = (second: number) => sent({ snapshotVersion: 2, revoked: true }, second);
const A = sent(plan(5000), 0), B = sent(plan(6000), 60);   // the owner's copy, and a newer one

type Say = (message: unknown[], after?: number) => void;
/** What a relay does with a question (the live line's has a `since`), and how long it takes to be reached; one that isn't here can't be. */
type Way = ((say: Say, id: string, filter: { since?: number }) => void) & { opens?: number };
let relays: Record<string, Way> = {}, asked = 0, sockets: Socket[] = [];
class Socket extends EventTarget {
  static OPEN = 1; readyState = 0; url: string;
  onopen: (() => void) | null = null; onmessage: ((m: { data: string }) => void) | null = null; onclose: ((e: object) => void) | null = null; onerror: (() => void) | null = null;
  constructor(url: string) {
    super(); this.url = url; asked++; sockets.push(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      if (!relays[this.name()]) { this.readyState = 3; this.onerror?.(); return; }
      this.readyState = 1; this.dispatchEvent(new Event('open')); this.onopen?.();
    }, relays[this.name()]?.opens ?? 10);
  }
  name() { return new URL(this.url).hostname.split('.')[0]; }
  send(raw: string) {
    const [what, id, filter] = JSON.parse(raw) as [string, string, { since?: number }];
    const say: Say = (m, after = 10) => { setTimeout(() => { if (this.readyState !== 1) return; const data = JSON.stringify(m); this.dispatchEvent(new MessageEvent('message', { data })); this.onmessage?.({ data }); }, after); };
    if (what === 'REQ') relays[this.name()]?.(say, id, filter);
  }
  close() { this.readyState = 3; setTimeout(() => this.onclose?.({}), 1); }
}
const NONE: Way = (say, id) => say(['EOSE', id]);
const SILENT: Way = () => {};
const REFUSES: Way = (say, id) => say(['CLOSED', id, 'rate-limited: slow down']);
const holds = (e: Sent, after = 10): Way => (say, id) => { say(['EVENT', id, e], after); say(['EOSE', id], after + 1); };
const NONE_LATER: Way = (say, id) => say(['EOSE', id], 3000);

const st = () => useStore.getState();
const screen = () => (st().viewerDataLoaded ? st().income : null);
const CONNECTED = { viewerMode: true, viewerWriterPubkey: getPublicKey(OWNER), nostrRelays: ['wss://a.test', 'wss://b.test', 'wss://c.test'] };
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** The clock's second now: the live line takes only what is at most a minute old. */
const now = () => Math.floor(Date.now() / 1000) - T;
/** The live line, opened, and this said on it half a second later by each relay. */
const onTheLine = async (e: Sent) => { relays = everyone((say, id) => { say(['EOSE', id]); say(['EVENT', id, e], 500); }); openViewerSync(); await wait(1000); closeViewerSync(); };
/** One ask, to its end: how it says it ended, what is on the screen, and whether the hook is to ask again. */
const ask = async (there: typeof relays) => { relays = there; const ended = fetchViewerSnapshot(); await wait(25_000); return [await ended, screen(), st().viewerUnanswered]; };
const everyone = (way: Way) => ({ a: way, b: way, c: way });
/** The removals this device was told of, as it keeps them: whose, hashed, and the date of each. */
const REMOVALS = 'bloc-viewer-removals';
/** Another phone, just connected: unlocked, nothing applied yet, and never told of a removal. */
const newPhone = () => { localStorage.removeItem(REMOVALS); setUnwrappedViewerKey(VIEWER); };
/** The app closed and opened again: what it keeps, through JSON, and the key unlocked. */
const openedAgain = () => { useStore.setState({ ...useStore.getInitialState(), ...JSON.parse(JSON.stringify(partializeState(st()))) }, true); setUnwrappedViewerKey(VIEWER); };

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime((T + 100) * 1000);
  vi.stubGlobal('WebSocket', Socket); useWebSocketImplementation(Socket);
  useStore.setState({ ...useStore.getInitialState(), ...CONNECTED }, true);
  newPhone();   // unlocked, and nothing applied yet: an app just started
});
afterEach(() => { closeViewerSync(); setUnwrappedViewerKey(null); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('⭐ the viewer\'s copy — nobody answered is not nothing there', () => {
  it('⭐ NO SIGNAL KEEPS — with no relay to be had, none that says a word, or all that refuse, the copy on the screen stays, and it is asked again; with one relay on the list as with three; so does one the app was started with, on the device\'s own storage, behind the waiting page', async () => {
    // Mutations: silence taken for "none" → red: a viewer who opens the app with no signal loses what they see; only when there are others to compare with → red
    expect(await ask(everyone(holds(A))), 'NO SIGNAL KEEPS premise').toEqual(['shown', 5000, false]);
    for (const [how, there] of Object.entries({ 'none to be had': {}, 'none says a word': everyone(SILENT), 'all refuse': everyone(REFUSES) })) expect(await ask(there), `NO SIGNAL KEEPS ${how}`).toEqual(['unanswered', 5000, true]);
    useStore.setState({ nostrRelays: ['wss://a.test'] }); expect([await ask({}), await ask({ a: SILENT })], 'NO SIGNAL KEEPS one relay').toEqual(Array(2).fill(['unanswered', 5000, true]));
    useStore.setState({ viewerDataLoaded: false, viewerUnanswered: false }); setUnwrappedViewerKey(VIEWER);   // the app started again
    expect([await ask({}), st().income], 'NO SIGNAL KEEPS on the device').toEqual([['unanswered', null, true], 5000]);
  });

  it('⭐ ONE SILENT KEEPS — two relays hold none and the third says nothing, refuses, or isn\'t there: the one that may hold it is the one not heard', async () => {
    // Mutation: all of them silent, and only then → red
    await ask(everyone(holds(A)));
    for (const c of [SILENT, REFUSES, undefined]) expect(await ask({ a: NONE, b: NONE, ...(c && { c }) }), 'ONE SILENT KEEPS').toEqual(['unanswered', 5000, true]);
  });

  it('⭐ ALL SAID NONE WIPES — every relay says it is done and holds none: what is on the screen goes, and so does what the app was started with', async () => {
    // Mutation: nothing wiped but by an event → red: with the copy gone from the relays its figures would stay for good
    await ask(everyone(holds(A)));
    expect([await ask(everyone(NONE)), st().income === 5000], 'ALL SAID NONE WIPES').toEqual([['none', null, false], false]);
    useStore.setState({ income: 5000 }); setUnwrappedViewerKey(VIEWER);
    expect([await ask(everyone(NONE)), st().income === 5000], 'ALL SAID NONE WIPES on the device').toEqual([['none', null, false], false]);
  });

  it('⭐ NO RELAY TO ASK — a list with none in it: the pool would never end that question. Nobody answered, and nothing goes', async () => {
    // Mutation: asked all the same → red: the ask never ends, and Refresh spins for ever
    await ask(everyone(holds(A))); useStore.setState({ nostrRelays: [] });
    let ended: unknown = 'not yet'; void fetchViewerSnapshot().then((how) => { ended = how; }); await wait(10_000);
    expect([ended, screen(), st().viewerUnanswered], 'NO RELAY TO ASK').toEqual(['unanswered', 5000, true]);
  });
});

describe('⭐ the viewer\'s copy — what wipes it still does', () => {
  it('⭐ REMOVED WIPES — the owner\'s removal, from one relay with the others silent, from all, or on the live line: gone at once, an answer; and the copy from before it stays out, whoever still shows it. It is an answer from then on, silence or not: nobody is told to check their connection, and nothing goes on asking', async () => {
    // Mutations: a removal only when every relay has answered → red; the last one applied forgotten with the wipe → red, the copy back from a relay that lags; a removal taken for a copy shown → red; silence after it taken for "unanswered" → red: "this opens by itself", to someone it won't open for
    const gone = removal(60);
    for (const there of [{ a: holds(gone), b: SILENT }, everyone(holds(gone)), { a: holds(gone), b: holds(A), c: holds(A) }]) {
      newPhone(); expect(await ask(everyone(holds(A))), 'REMOVED WIPES premise').toEqual(['shown', 5000, false]);
      expect([await ask(there), st().income === 5000], 'REMOVED WIPES').toEqual([['none', null, false], false]);
      expect([await ask(everyone(holds(A))), await ask({ a: holds(A) }), await ask({})], 'REMOVED WIPES from then on').toEqual(Array(3).fill(['none', null, false]));
    }
    newPhone(); await ask(everyone(holds(A))); await ask({});
    const live = removal(now()); relays = everyone((say, id) => { say(['EOSE', id]); say(['EVENT', id, live], 500); }); openViewerSync();
    const before = [screen(), st().viewerUnanswered]; await wait(1000);
    expect([before, [screen(), st().viewerUnanswered]], 'REMOVED WIPES on the live line').toEqual([[5000, true], [null, false]]);
  });

  it('⭐ AT ONE RELAY\'S WORD — the first relay shows the removal and another says nothing for seconds: the figures go then and there, not when the ask ends. A copy waits for that end: one from a relay that lags is never on the screen before the removal another shows', async () => {
    // Mutations: the removal left to the ask's end → red: figures kept through a silence stay up to 7 s more, where they used to be gone; a copy taken at one relay's word → red: a removed viewer's app, just started, shows the old one meanwhile; not compared with whose it is → red: the copy of the owner they follow now is wiped
    const during = async (there: typeof relays, then = () => {}) => { relays = there; let over = false; const ended = fetchViewerSnapshot().then((how) => { over = true; return how; }); await wait(100); const early = [screen(), over]; then(); await wait(25_000); return [early, await ended, screen(), st().viewerUnanswered]; };
    await ask(everyone(holds(A))); await ask({});
    expect(await during({ a: holds(removal(60)), b: SILENT, c: holds(A) }), 'AT ONE RELAY\'S WORD').toEqual([[null, false], 'none', null, false]);
    newPhone();
    expect(await during({ a: holds(A), b: holds(removal(60), 3000), c: NONE }), 'AT ONE RELAY\'S WORD a copy waits').toEqual([[null, false], 'none', null, false]);
    newPhone(); await ask(everyone(holds(A)));
    expect(await during({ a: holds(removal(60), 3000), b: SILENT }, () => useStore.setState({ viewerWriterPubkey: getPublicKey(OWNER_2), income: 9000 })), 'AT ONE RELAY\'S WORD another owner by then').toEqual([[5000, false], null, 9000, false]);
  });

  it('⭐ CAN\'T OPEN WIPES — a newer copy sealed to another key, or that is no snapshot once opened (no object, no plan, no JSON): gone, an answer; and the copy it wiped stays out', async () => {
    // Mutations: kept on a copy that can't be opened → red, a viewer whose key was replaced; on one that is no JSON → red; the copy it wiped let back in as "the same one" → red
    for (const [how, bad] of Object.entries({ 'another key': sent(plan(6000), 60, SOMEONE), 'no object': sent(42, 60), 'no plan': sent({ privacyMode: 'trusted' }, 60), 'no JSON': sent('not a snapshot', 60) })) {
      setUnwrappedViewerKey(VIEWER); await ask(everyone(holds(A)));
      expect([await ask({ a: holds(bad), b: SILENT }), st().income === 5000], `CAN'T OPEN WIPES ${how}`).toEqual([['none', null, false], false]);
      expect(await ask({ a: holds(A), b: holds(A), c: NONE }), `CAN'T OPEN WIPES ${how}, the copy it wiped`).toEqual(['none', null, false]);
    }
  });

  it('⭐ REMOVED, THEN PUT AWAY (A1) — one relay shows the removal, the phone is put away before the other answers, and taken up hours later: gone, though nobody has answered; it asks again. A newer copy heard that way is shown, whatever else was heard, an older one not, and with nothing heard what is there stays', async () => {
    // Mutations: what a sleeping phone heard dropped → red: a removed viewer sees the figures on waking, as they do not today; taken for an answer → red: no one asks again, and the figures may be hours old
    const sleptThrough = async (there: typeof relays) => {
      newPhone(); await ask(everyone(holds(B)));
      relays = there; const ended = fetchViewerSnapshot(); await wait(1000); vi.setSystemTime(Date.now() + 6 * 3600_000); await wait(10_000);   // the timers stand still, the clock on the wall doesn't
      return [await ended, screen(), st().viewerUnanswered];
    };
    expect(await sleptThrough({ a: holds(removal(120)), b: SILENT }), 'REMOVED, THEN PUT AWAY').toEqual(['unanswered', null, true]);
    expect(await sleptThrough({ a: holds(sent(plan(7000), 120)), b: SILENT }), 'REMOVED, THEN PUT AWAY a newer copy').toEqual(['unanswered', 7000, true]);
    expect(await sleptThrough({ a: holds(A), b: holds(sent(plan(7000), 120), 400), c: SILENT }), 'REMOVED, THEN PUT AWAY an older copy first').toEqual(['unanswered', 7000, true]);
    expect(await sleptThrough({ a: holds(A), b: SILENT }), 'REMOVED, THEN PUT AWAY an older copy').toEqual(['unanswered', 6000, true]);
    expect(await sleptThrough({ a: NONE, b: NONE, c: NONE_LATER }), 'REMOVED, THEN PUT AWAY nothing heard').toEqual(['unanswered', 6000, true]);
  });

  it('⭐ REMOVED, THEN OPENED AGAIN — told of the removal, by an ask or on the live line, the app is closed and opened again, and only relays that lag are there: the copy from before isn\'t shown. The removal itself is an answer still, and a newer copy a copy, the last one applied from then on', async () => {
    // Mutations: never noted, noted from an ask alone, or not kept with the app → red: the old figures are back, and no silence wipes them any more; a newer copy held back too → red; before a copy newer than it → red, an older one over it
    const gone = removal(60); await ask(everyone(holds(A))); await ask({ a: holds(gone) }); await ask(everyone(NONE)); openedAgain();
    expect([await ask({ a: holds(A) }), await ask(everyone(holds(A)))], 'REMOVED, THEN OPENED AGAIN').toEqual(Array(2).fill(['none', null, false]));
    openedAgain(); expect(await ask({ a: holds(gone), b: SILENT, c: holds(A) }), 'REMOVED, THEN OPENED AGAIN the removal').toEqual(['none', null, false]);
    openedAgain(); expect(await ask(everyone(holds(sent(plan(7000), 120)))), 'REMOVED, THEN OPENED AGAIN a newer copy').toEqual(['shown', 7000, false]);
    expect(await ask(everyone(holds(sent(plan(6000), 90)))), 'REMOVED, THEN OPENED AGAIN an older one than that').toEqual(['shown', 7000, false]);
    newPhone(); await ask(everyone(holds(A))); await onTheLine(removal(now())); openedAgain();
    expect(await ask({ a: holds(A) }), 'REMOVED, THEN OPENED AGAIN told on the live line').toEqual(['none', null, false]);
  });

  it('⭐ TOLD ELSEWHERE — the removal was heard before the person signed out, and the same token is pasted again; or in another page of the app, while this one shows the figures still: a relay that lags brings nothing back, and this page wipes as it asks, silence or not', async () => {
    // Mutations: forgotten with a sign-out → red; not looked at as the ask begins → red: the figures stay while a relay keeps it waiting; nor as it ends → red: "none", with the figures on the screen
    await ask(everyone(holds(A))); await ask(everyone(holds(removal(60)))); const told = localStorage.getItem(REMOVALS)!;
    resetViewerSession(); useStore.setState(CONNECTED); setUnwrappedViewerKey(VIEWER);
    expect([await ask({ a: holds(A) }), await ask({})], 'TOLD ELSEWHERE signed out and in again').toEqual(Array(2).fill(['none', null, false]));
    newPhone(); await ask(everyone(holds(A))); localStorage.setItem(REMOVALS, told);
    relays = everyone(SILENT); const ended = fetchViewerSnapshot(); await wait(100); const early = screen(); await wait(10_000);
    expect([early, await ended, screen(), st().income === 5000], 'TOLD ELSEWHERE in another page').toEqual([null, 'none', null, false]);
    newPhone(); await ask(everyone(holds(A))); const during = fetchViewerSnapshot(); await wait(10); localStorage.setItem(REMOVALS, told); await wait(10_000);
    expect([await during, screen()], 'TOLD ELSEWHERE meanwhile').toEqual(['none', null]);
  });

  it('⭐ ONE KEY\'S REMOVAL — kept with whose copy it ended, neither key in the clear: a new key from the same owner, and another owner\'s, are shown their copy, older than it or not; and a removal from each is kept beside the other', async () => {
    // Mutations: not compared with whose it is → red: someone given a new key is left waiting; the keys themselves kept → red; the last removal alone kept → red
    await ask(everyone(holds(removal(60)))); const kept = localStorage.getItem(REMOVALS)!;
    expect([Object.values(JSON.parse(kept) as object), [OWNER, VIEWER].filter((k) => kept.includes(getPublicKey(k)))], 'ONE KEY\'S REMOVAL premise').toEqual([[T + 60], []]);
    setUnwrappedViewerKey(SOMEONE); expect(await ask(everyone(holds(sent(plan(7000), 0, SOMEONE, OWNER, SOMEONE)))), 'ONE KEY\'S REMOVAL a new key').toEqual(['shown', 7000, false]);
    useStore.setState({ viewerWriterPubkey: getPublicKey(OWNER_2), viewerDataLoaded: false }); setUnwrappedViewerKey(VIEWER);
    expect(await ask(everyone(holds(sent(plan(8000), 0, VIEWER, OWNER_2)))), 'ONE KEY\'S REMOVAL another owner').toEqual(['shown', 8000, false]);
    await ask(everyone(holds(sent({ snapshotVersion: 2, revoked: true }, 90, VIEWER, OWNER_2)))); useStore.setState(CONNECTED); setUnwrappedViewerKey(VIEWER);
    expect([await ask({ a: holds(A) }), Object.values(JSON.parse(localStorage.getItem(REMOVALS)!) as object)], 'ONE KEY\'S REMOVAL both kept').toEqual([['none', null, false], [T + 60, T + 90]]);
  });
});

describe('⭐ the viewer\'s copy — what may come back, and what may not', () => {
  it('⭐ BACK AFTER A WIPE — every relay said none, and then one shows the very copy that was there: it is shown again; while it is on the screen it isn\'t applied twice; another copy of the same second is not that one', async () => {
    // Mutations: the same copy never again → red: the waiting page until the owner sends a newer one; again at any time → red; matched by its date and not its id → red
    await ask(everyone(holds(A))); expect(await ask(everyone(NONE)), 'BACK AFTER A WIPE premise').toEqual(['none', null, false]);
    expect(await ask({ a: holds(A), b: NONE, c: NONE }), 'BACK AFTER A WIPE').toEqual(['shown', 5000, false]);
    useStore.setState({ income: 1 }); expect(await ask(everyone(holds(A))), 'BACK AFTER A WIPE not twice').toEqual(['shown', 1, false]);
    const gone = removal(0); setUnwrappedViewerKey(VIEWER); await ask(everyone(holds(gone)));   // the removal, of the copy's own second
    expect(await ask(everyone(holds(A))), 'BACK AFTER A WIPE another of that second').toEqual(['none', null, false]);
  });

  it('⭐ NEVER OLDER — the newer copy is on the screen and the relays show an older one: not applied, and with every relay heard the one on the screen is the newest there; nor after a wipe, nor on the live line', async () => {
    // Mutations: whatever comes is applied → red; an older one, once nothing is loaded → red
    await ask(everyone(holds(B)));
    expect(await ask(everyone(holds(A))), 'NEVER OLDER').toEqual(['shown', 6000, false]);
    await ask(everyone(NONE)); expect(await ask(everyone(holds(A))), 'NEVER OLDER after a wipe').toEqual(['none', null, false]);
    const live = async (income: number, second: number) => { const e = sent(plan(income), second); relays = everyone(holds(e)); openViewerSync(); await wait(1000); closeViewerSync(); return screen(); };
    const at = now(); expect([await live(7000, at), await live(8000, at - 20), await live(9000, at + 1)], 'NEVER OLDER on the live line').toEqual([7000, 7000, 9000]);
  });

  it('⭐ OLDER ONE ALONE (A3) — one relay shows a copy older than the last one applied and another says nothing: the newer may be with that one. Not "shown", not "none": it asks again, with nothing on the screen or with the newer there; once the other is heard, its copy is', async () => {
    // Mutations: an old copy taken for an answer → red: left on the waiting page while the relay that has the copy is out of reach; for the newest there → red
    await ask(everyone(holds(B))); expect(await ask({ a: holds(A), b: SILENT, c: NONE }), 'OLDER ONE ALONE with the newer on the screen').toEqual(['unanswered', 6000, true]);
    await ask(everyone(NONE)); expect(await ask({ a: holds(A), b: SILENT, c: NONE }), 'OLDER ONE ALONE').toEqual(['unanswered', null, true]);
    expect(await ask({ a: holds(A), b: holds(B), c: NONE }), 'OLDER ONE ALONE the other is heard').toEqual(['shown', 6000, false]);
  });
});

describe('⭐ the viewer\'s copy — how an ask says it ended', () => {
  it('⭐ REFRESH IS TRUE — nothing newer than what is on the screen is "shown", and its time is now; "unanswered" is silence alone, and leaves the time as it was; "none" is an answer. A copy on the live line ends the silence', async () => {
    // Mutations: "shown" for a newer copy alone → red: "Couldn't reach the relays" with all of them answering; the time not stamped → red; stamped on silence too → red; the live line's copy not taken for an answer → red: the error stays over it, and it is asked for on and on
    await ask(everyone(holds(A))); const first = st().viewerLastSyncAt!;
    expect([await ask({ a: holds(A), b: NONE, c: SILENT }), st().viewerLastSyncAt! - first >= 10_000], 'REFRESH IS TRUE nothing newer').toEqual([['shown', 5000, false], true]);
    const last = st().viewerLastSyncAt; expect([await ask({}), st().viewerLastSyncAt === last], 'REFRESH IS TRUE silence').toEqual([['unanswered', 5000, true], true]);
    await onTheLine(sent(plan(7000), now())); expect([screen(), st().viewerUnanswered], 'REFRESH IS TRUE on the live line').toEqual([7000, false]);
    expect([await ask(everyone(NONE)), st().viewerLastSyncAt], 'REFRESH IS TRUE none').toEqual([['none', null, false], null]);
  });

  it('⭐ LATE NONE (A2) — an ask begun before the copy was sent ends after a later ask, or the live line, has shown it: its "none" wipes nothing, its silence sets nothing asking, and it says how things stand; so do the first two of three that overlap, in whatever order they end. What it has itself still counts: a removal', async () => {
    // Mutations: the late "none" counted → red: the copy just shown is wiped; the late silence → red; the live line's copy left out → red; every late ask thrown away → red, the last: a removal with it; the last to end taken for the latest → red: of three, the second wipes what the third has seen to be the newest
    const late = async (mine: Way, meanwhile: () => unknown) => {
      closeViewerSync(); newPhone(); useStore.setState({ viewerDataLoaded: false, viewerUnanswered: false });
      relays = everyone(mine); const ended = fetchViewerSnapshot(); await wait(1000); const later = await meanwhile(); await wait(10_000);
      return [await ended, later, screen(), st().viewerUnanswered];
    };
    const askedAgain = async () => { relays = everyone(holds(A)); const ended = fetchViewerSnapshot(); await wait(100); return ended; };
    const liveLine = async () => { const e = sent(plan(5000), now()); relays = everyone(holds(e)); openViewerSync(); await wait(100); return screen(); };
    expect(await late(NONE_LATER, askedAgain), 'LATE NONE').toEqual(['shown', 'shown', 5000, false]);
    expect(await late(SILENT, askedAgain), 'LATE NONE silence').toEqual(['shown', 'shown', 5000, false]);
    expect(await late(NONE_LATER, liveLine), 'LATE NONE the live line').toEqual(['shown', 5000, 5000, false]);
    expect(await late(SILENT, async () => { relays = everyone(NONE); const ended = fetchViewerSnapshot(); await wait(100); return ended; }), 'LATE NONE silence after "none"').toEqual(['none', 'none', null, false]);
    expect(await late(holds(removal(60), 3000), askedAgain), 'LATE NONE a removal').toEqual(['none', 'shown', null, false]);
    newPhone(); await ask(everyone(holds(A)));   // (on the screen already: the third applies nothing, it only sees that this is the newest there)
    const begun = async (way: Way) => { relays = everyone(way); const ended = fetchViewerSnapshot(); await wait(50); return { ended }; };
    const three = [await begun(NONE_LATER), await begun((say, id) => say(['EOSE', id], 4000)), await begun(holds(A))]; await wait(10_000);
    expect([await Promise.all(three.map((a) => a.ended)), screen()], 'LATE NONE three at once').toEqual([['shown', 'shown', 'shown'], 5000]);
  });

  it('⭐ ONLY WHOSE COPY IT IS — an ask that couldn\'t be made (the key still locked) asks nothing and sets no mark; and with the person signed out, or another owner\'s viewer by the time it ends, nothing it brings is applied, wiped or marked', async () => {
    // Mutations: a locked key marked as nobody answering → red: the unlock page's app asks for ever; what comes for the one before applied, wiped or marked → red
    setUnwrappedViewerKey(null); asked = 0;
    expect([await ask(everyone(holds(A))), asked], 'ONLY WHOSE COPY IT IS locked').toEqual([[null, null, false], 0]);
    for (const mine of [holds(A, 3000), NONE_LATER, SILENT, holds(removal(60), 3000)]) {
      const during = async (then: () => void) => { useStore.setState(CONNECTED); newPhone(); relays = everyone(mine); const ended = fetchViewerSnapshot(); await wait(1000); then(); await wait(10_000); return [await ended, screen(), st().viewerUnanswered]; };
      expect(await during(resetViewerSession), 'ONLY WHOSE COPY IT IS signed out').toEqual([null, null, false]);
      expect(await during(() => { useStore.setState({ viewerWriterPubkey: getPublicKey(OWNER_2), viewerDataLoaded: true, income: 9000 }); setUnwrappedViewerKey(SOMEONE); }), 'ONLY WHOSE COPY IT IS another').toEqual([null, 9000, false]);
      useStore.setState({ viewerDataLoaded: false });
    }
  });

  it('⭐ NEVER SAVED — the mark is this session\'s: not in what the app keeps, nor in any list of what is synced, sent, backed up or applied', () => {
    // Mutation: left out of partializeState's list → red
    st().setViewerUnanswered(true);
    expect(Object.keys(JSON.parse(JSON.stringify(partializeState(st())))).filter((k) => /unanswered/i.test(k)), 'NEVER SAVED kept').toEqual([]);
    expect([SETTINGS_FIELDS, VIEWER_SETTINGS_FIELDS, PREFS_FIELDS, PLAN_EVENT_FIELDS, APPLY_FIELDS].map((list) => ([...list] as string[]).filter((k) => /unanswered/i.test(k))), 'NEVER SAVED listed').toEqual([[], [], [], [], []]);
  });

  it('⭐ NEVER REJECTS — the device\'s storage is full, so that each write throws once it is made: the ask still ends, and the removal still wipes and keeps the copy from before it out', async () => {
    // Mutations: let through → red: Refresh spins for good; the removal noted after the wipe → red: a relay that lags brings the figures back
    await ask(everyone(holds(A))); const throws = () => { throw new Error('the storage is full'); };
    const full = [useStore.subscribe(throws), (() => { const was = localStorage.setItem; localStorage.setItem = throws; return () => { localStorage.setItem = was; }; })()];
    relays = everyone(holds(removal(60))); const ended = fetchViewerSnapshot().then((how) => [how], () => ['it rejected']); await wait(25_000);
    expect([...await ended, screen()], 'NEVER REJECTS').toEqual([null, null]);
    for (const room of full) room();
    expect(await ask({ a: holds(A) }), 'NEVER REJECTS the copy from before').toEqual(['none', null, false]);
  });
});

describe('⭐ the viewer\'s copy — after a silence', () => {
  /** A relay that has the copy, and says this on the live line 12 s after that is opened. */
  let lines = 0;
  const thenSays = (e: () => Sent, opens = 10): Way => Object.assign(((say, id, filter) => { if (filter.since === undefined) holds(A)(say, id, filter); else { lines++; say(['EVENT', id, e()], 12_000); } }) as Way, { opens });

  it('⭐ A NEW LINE AFTER A SILENCE — a live line opened with no relay to be had is open to nobody, and keeps its place: once an ask is answered it is opened anew, and a removal sent then, with the app still in front, is heard; the same where the ask that met the silence ends after the one that was answered. None is opened where none was', async () => {
    // Mutations: the dead line left → red: a removed viewer keeps the figures for as long as they look; only by an ask that itself was answered → red; opened whether or not one was → red: one with the app put away
    relays = {}; openViewerSync(); await ask({}); relays = everyone(thenSays(() => removal(600)));
    const ended = fetchViewerSnapshot(); await wait(1000); const before = [await ended, screen()]; await wait(15_000);
    expect([before, screen()], 'A NEW LINE AFTER A SILENCE').toEqual([['shown', 5000], null]);
    closeViewerSync(); useStore.setState({ viewerDataLoaded: false }); newPhone(); relays = everyone(Object.assign((() => {}) as Way, { opens: 1e9 }));   // (nobody is reached, and nobody says so)
    openViewerSync(); const silent = fetchViewerSnapshot(); await wait(1000); relays = everyone(thenSays(() => removal(600))); const heard = fetchViewerSnapshot(); await wait(1000);
    const then = [await heard, screen()]; await wait(20_000);
    expect([then, await silent, screen()], 'A NEW LINE AFTER A SILENCE that ends last').toEqual([['shown', 5000], 'shown', null]);
    closeViewerSync(); newPhone(); await ask({}); lines = 0; await ask(everyone(thenSays(() => removal(600))));
    expect([lines, screen()], 'A NEW LINE AFTER A SILENCE none was open').toEqual([0, 5000]);
  });

  it('⭐ GIVEN LONGER — a slow line, on which reaching a relay takes longer than the pool waits: the first ask ends "unanswered", the next is given longer and shows the copy; and so is the live line, on which the removal is heard then', async () => {
    // Mutations: every ask given the pool's own time → red: on such a line the waiting page stands for good; the live line given it → red: a removed viewer isn't told
    const slow = everyone(thenSays(() => removal(600), 3500));
    expect([await ask(slow), await ask(slow)], 'GIVEN LONGER').toEqual([['unanswered', null, true], ['shown', 5000, false]]);
    openViewerSync(); await wait(20_000); expect(screen(), 'GIVEN LONGER the live line').toBeNull();
  });

  it('⭐ THE LINE COMES BACK, A VIEWER\'S (Batch 7) — left in front, nobody touching it and nothing asked: its line hung up on, the owner\'s removal sent meanwhile shows 5 s on; dead without a word, within five minutes. Closed, it opens no more', async () => {
    // Mutations: a line opened once and no more → red, both: a removed viewer keeps the figures on a screen left on; kept up after it is closed → red
    const keeps = (e: Sent): Way => (say, id, { since = 0 }) => { if (e.created_at >= since) say(['EVENT', id, e]); say(['EOSE', id], 11); };
    for (const [how, soon, then] of [['hung up on', 4000, 2000], ['dead without a word', 200_000, 50_000]] as const) {
      newPhone(); await ask(everyone(holds(A))); relays = everyone(NONE); sockets = []; openViewerSync(); await wait(60_000);
      relays = everyone(keeps(removal(now()))); if (how === 'hung up on') for (const s of sockets) { s.readyState = 3; s.onclose?.({}); }
      await wait(soon); const before = screen(); await wait(then); expect([before, screen()], `THE LINE COMES BACK, A VIEWER'S ${how}`).toEqual([5000, null]);
      closeViewerSync(); asked = 0; await wait(3_600_000); expect(asked, `THE LINE COMES BACK, A VIEWER'S ${how}, closed`).toBe(0);
    }
  });
});
