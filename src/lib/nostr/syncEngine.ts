// SyncEngine (Phase 1b) — the publish/orchestration layer, extracted VERBATIM from useStore.ts. Owns the
// records/plan-events/prefs/relay-list/viewer publish fns + their debounce timers.
// The store reaches these via DYNAMIC import ONLY (schedulePlanPublish / publishRecordsNow) — this module
// imports useStore statically, so the edge is one-directional at load (the syncNow precedent) → no static cycle.
// Phase 4e: the settings:v1 bridge (publishSettingsNow + its debounce + its seed sentinel) is RETIRED — the plan
// publish is the only plan channel, and it now chains the viewer fan-out + the revocation retry itself.
import { useStore } from '../../store/useStore';
import { buildViewerSnapshotPayload } from '../../store/payloads';
import { publishRecords, publishRelayListNip65, publishViewerSnapshot, publishEncrypted, relaysSaid, PLAN_EVENTS_DTAG, PREFS_DTAG, RECORDS_DTAG, type ViewerSnapshot } from './publish';
import { lookFirst, lookAgain, planUnseen, planOnlyTo, relaysHold, relaysLog, toldSome, tookIt, toldThis } from './pullGate';
import { clockAheadLog } from './clockAhead';
import { importNip65RelayList, DEFAULT_RELAYS } from './relays';
import { foldPlanEvents } from '../planEvents/fold';
import { isBalanceField } from '../../simulation/balances';
import { compactPlanEvents } from '../planEvents/compact';
import type { PlanEvent } from '../planEvents/types';
import { PREFS_FIELDS } from '../../store/settingsFields';
import { nostrLog } from './log';
import { signerOpTimeout } from './timeout';
import { isBackupGateSatisfied } from '../backupGate';
import { PayloadTooLargeError, pruneBlocked, channelOf } from './syncGuard';
import { PLAIN_STEP_BYTES } from './payloadSize';
import {
  buildJournal, pagesToPublish, relayListing, manifestOf, fingerprint, normRecords, pageDTag, pageItemCount, utf8Bytes,
  v1Payload, v1BridgeTarget, V1_STUB, JOURNAL_MANIFEST_DTAG,
} from './journalPages';
import { journalKnown, inJournalLane, journalReadFirst, waits, JOURNAL_LIST, type JournalKnown } from './journalState';
import { planMissing } from './planLoad';
import type { NostrSigner } from '@nostrify/nostrify';
import type { RecordsState } from '../../simulation/mergeRecords';
import type { StoreState } from '../../store/types';

let recordsDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let planDebounceTimer: ReturnType<typeof setTimeout> | null = null;    // Phase 4c — plan-events channel debounce
let prefsDebounceTimer: ReturnType<typeof setTimeout> | null = null;   // Phase 4c — prefs channel debounce

// Phase 4c — plan-events / prefs debounce arms (2s). emitPlanSets/emitPrefs mark dirty synchronously then kick
// these via dynamic import; the gates live in the publish fns below.
export function schedulePlanPublish(): void {
  if (planDebounceTimer) clearTimeout(planDebounceTimer);
  planDebounceTimer = setTimeout(() => { void publishPlanEventsNow(); }, 2000);
}
export function schedulePrefsPublish(): void {
  if (prefsDebounceTimer) clearTimeout(prefsDebounceTimer);
  prefsDebounceTimer = setTimeout(() => { void publishPrefsNow(); }, 2000);
}

// Trailing debounce (~400ms) over the records publish. EventSheet saves a flow+reading as two back-to-back
// addDayEvent calls, each firing this; coalescing them into ONE publish prevents two publishes of the same
// replaceable records d-tag with an identical second-granularity created_at → NIP-01 tie-break randomly
// keeping the first (incomplete) payload. recordsDirty stays true until the debounced publish succeeds, so
// an app kill mid-debounce self-heals on the next pull (syncNow publishes-if-dirty). State is snapshotted at
// FIRE time (getState() lives inside publishRecordsNowImmediate). Callers ignore the return; syncNow, the
// sync-repair path, and the gate test call publishRecordsNowImmediate directly for the awaited boolean.
export function publishRecordsNow(): void {
  if (recordsDebounceTimer) clearTimeout(recordsDebounceTimer);
  recordsDebounceTimer = setTimeout(() => { void publishRecordsNowImmediate(); }, 400);
}

// 5b — why each channel's last publish returned false: 'size' — the guard refused a payload past NIP-44's 40,960 B step,
// and the same payload would be refused again, so Reconnect can't help (the app names what is too large instead) — or
// 'failed' (a gate, the signer, the relays). 5c adds 'held' — this device hasn't loaded the plan (planLoad.planMissing),
// so it publishes no plan, journal or viewer snapshot; not a signer problem either. Cleared at the start of every
// attempt; syncNow reads it.
type PublishChannel = 'records' | 'plan' | 'prefs';

// 5d (m3) — a publish whose floor runs well ahead of this device's clock is said in the log (clockAhead.ts); it goes out
// all the same: a relay that takes it keeps it, and Settings says what the trouble is.
function noteAhead(channel: 'plan' | 'prefs' | 'journal', floorS: number): void {
  const line = clockAheadLog(channel, floorS, Date.now());
  if (line) nostrLog('warn', line);
}
const lastRefusal: Partial<Record<PublishChannel, 'size' | 'failed' | 'held' | 'newer' | 'unread'>> = {};
/** May the plan, or a viewer's copy of it, go out from here at all? */
const mayPublish = (s: StoreState): boolean => s.isAuthenticated && !!s.nostrSigner && !!s.nostrPubkey && !s.viewerMode && isBackupGateSatisfied(s)
  && s.initialSettingsPullDone && !planMissing(s);
export function refusedForSize(channel: PublishChannel): boolean { return lastRefusal[channel] === 'size'; }
export function heldWithoutPlan(channel: PublishChannel): boolean { return lastRefusal[channel] === 'held'; }
/** The hunt's G2 — did part of the journal stay here, its month not in yet? */
export function monthsUnread(): boolean { return lastRefusal.records === 'unread'; }
/** 5c — was the last plan refused because another device's came first? */
export function outrun(): boolean { return lastRefusal.plan === 'newer'; }

// 5b — the journal publishes in the journal lane (journalState.ts): never interleaved with a pull or another publish.
export function publishRecordsNowImmediate(): Promise<boolean> {
  if (recordsDebounceTimer) { clearTimeout(recordsDebounceTimer); recordsDebounceTimer = null; }   // an immediate publish supersedes any pending debounce — avoids a redundant signer op (NIP-46 round-trip)
  return inJournalLane(() => publishRecordsOnce());
}

async function publishRecordsOnce(looked = false): Promise<boolean> {
  delete lastRefusal.records;
  const state = useStore.getState();
  if (!state.isAuthenticated || !state.nostrSigner || !state.nostrPubkey || state.viewerMode || !isBackupGateSatisfied(state)) {   // publish didn't happen (incl. read-only viewer — relay-side backstop; and an unbacked-up generated key)
    lastRefusal.records = 'failed';
    return false;
  }
  // 5c — a device without the plan sends no journal: what it holds came from the relays, or was written against a seed
  // plan before 5c. recordsDirty stays set, so the publish after the plan loads sends it.
  if (planMissing(state)) {
    lastRefusal.records = 'held';
    nostrLog('info', 'journal publish held — this device hasn\'t loaded the plan');
    return false;
  }
  if (!looked && state.initialSettingsPullDone) {   // the hunt's B1 — the read, then the write (before the session's first pull records:v1 goes alone, below: over nothing)
    if (await journalReadFirst().catch(() => false)) return publishRecordsOnce(true);
    lastRefusal.records = 'failed';
    useStore.getState().setNostrReconnectNeeded(true);
    nostrLog('info', 'journal publish waits — the relays\' journal could not be seen');
    return false;
  }
  useStore.getState().setNostrSyncing(true);
  const signer = state.nostrSigner;
  const pubkey = state.nostrPubkey;
  const relays = state.nostrRelays.length ? state.nostrRelays : undefined;
  const timeout = signerOpTimeout(state.nostrSigningMethod);
  const journal: RecordsState = { entries: state.monthlyLog, deletions: state.deletedMonths, dayLog: state.dayLog, dayLogDeletions: state.deletedDayEvents };
  const known = journalKnown(pubkey);
  noteAhead('journal', known.seenAt + 1);
  try {
    if (!state.initialSettingsPullDone || !known.pulled) {
      // Before this session's journal pull: records:v1 only, as before 5b — a merging reader loses nothing from it. The
      // pages and the manifest wait for the pull (the manifest lists every page the relays hold, so it needs their
      // listing first), and recordsDirty STAYS SET so the publish after the pull writes them. A journal too large for
      // records:v1 waits for the pull too.
      if (known.unread.size) { lastRefusal.records = 'unread'; return false; }   // …and that pull's own repair, where a month is not in yet: records:v1 waits, as below (the publish after it sends the rest)
      const payload = v1Payload(journal);
      if (utf8Bytes(JSON.stringify(payload)) > PLAIN_STEP_BYTES) { lastRefusal.records = 'failed'; return false; }
      const createdAt = await publishRecords(signer, pubkey, payload, relays, timeout, known.seenAt + 1);
      known.seenAt = Math.max(known.seenAt, createdAt);
      useStore.getState().setLastRecordsSyncAt(createdAt);
      useStore.getState().setNostrReconnectNeeded(false);
      nostrLog('info', 'records published (records:v1 — before the journal pull)');
      known.v1 = await fingerprint(normRecords(journal));   // the bridge's content, as a pull would fingerprint it
      void publishViewerSnapshotNow();   // fire-and-forget (before the session's first pull it feeds no one; the publish after it does)
      void flushViewerRevocations();     // durable owner-side revocations share the normal retry path
      return true;
    }
    const r = await publishJournal(signer, pubkey, journal, relays, timeout, known);
    if (r.lastAt) useStore.getState().setLastRecordsSyncAt(r.lastAt);
    // Clear recordsDirty only if what was published is still the journal: a write made while the pages went out keeps
    // it set (the store replaces a collection on every write, so "unchanged" is a reference test). A size refusal clears
    // it too: the same page would be refused again — the next change, or the next pull's repair, tries again.
    const after = useStore.getState();
    if (!r.held && after.monthlyLog === journal.entries && after.deletedMonths === journal.deletions && after.dayLog === journal.dayLog
      && after.deletedDayEvents === journal.dayLogDeletions) useStore.getState().setRecordsDirty(false);
    useStore.getState().setNostrReconnectNeeded(false);
    void publishViewerSnapshotNow();   // fire-and-forget; never affects the owner's own sync result
    void flushViewerRevocations();     // durable owner-side revocations share the normal retry path
    if (r.refused.length) {
      lastRefusal.records = 'size';
      nostrLog('warn', `journal too large to sync: ${r.refused.join(', ')} (past ${PLAIN_STEP_BYTES} B plain) — the rest published`);
      return false;
    }
    if (r.held) {   // …it stays unsent: that month goes once its page is in
      lastRefusal.records = 'unread';
      nostrLog('info', 'journal published but for the months not in yet');
      return false;
    }
    known.sent = { h: await fingerprint(normRecords(journal)), at: Date.now() };
    nostrLog('info', `journal published (${r.pages} page${r.pages === 1 ? '' : 's'}${r.manifest ? ', manifest' : ''}${r.v1 ? `, records:v1 ${r.v1}` : ''})`);
    return true;
  } catch (e) {
    nostrLog('error', 'records publish failed', e);
    lastRefusal.records = 'failed';
    useStore.getState().setNostrReconnectNeeded(true);   // dirty stays true
    return false;
  } finally {
    useStore.getState().setNostrSyncing(false);
  }
}

/** Batch 7 — a page, or the list, that one relay alone holds is sent again: at once, then after 1, 2, 5, 15 and 30 minutes, and every 30 while the app is in front. Quietly: it is out,
 *  and the other devices read it there; nothing is called unsent, and where the others refuse it for good nobody is told to reconnect. One a turn in the lane; and an entry not yet sent
 *  goes first: it waits for the one answer the signer is giving, if any, and for no relay's. */
const AGAIN_MIN = [0, 1, 2, 5, 15, 30], ASIDE_MS = 10_000;
let aloneTimer: ReturnType<typeof setTimeout> | null = null;
const dueAt = (a: { tries: number; at: number }): number => a.at + AGAIN_MIN[Math.min(a.tries, AGAIN_MIN.length - 1)] * 60_000;
const sendAloneIn = (ms: number): void => { if (aloneTimer) clearTimeout(aloneTimer); aloneTimer = setTimeout(() => { void sendAloneAgain(); }, ms); };
/** An entry goes first, and the session's first pull. */
const notYet = (): boolean => { const s = useStore.getState(); return s.recordsDirty || !mayPublish(s); };
export function sendAloneAgain(): Promise<void> {
  if (aloneTimer) { clearTimeout(aloneTimer); aloneTimer = null; }
  return inJournalLane(async () => {
    const { nostrPubkey: pubkey } = useStore.getState();
    if (!pubkey || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;   // (in front again, a sync comes this way)
    const known = journalKnown(pubkey), due = () => [...known.alone].filter(([, a]) => dueAt(a) <= Date.now()), tried = (a: { tries: number; at: number }) => { a.tries++; a.at = Date.now(); };
    const next = () => { const at = Math.min(...[...known.alone.values()].map(dueAt)); if (Number.isFinite(at)) sendAloneIn(Math.max(0, at - Date.now())); };
    if (!due().length) return next();
    const seen = !notYet() && await journalReadFirst().catch(() => false);
    if (notYet()) return sendAloneIn(ASIDE_MS);
    if (!seen) { for (const [, a] of due()) tried(a); return next(); }   // (the relays can't be seen: the next wait)
    const s = useStore.getState(), journal: RecordsState = { entries: s.monthlyLog, deletions: s.deletedMonths, dayLog: s.dayLog, dayLogDeletions: s.deletedDayEvents };
    const built = await buildJournal(journal), list = manifestOf(relayListing(built, known.pages, known.unreadable), journal), mine = new Map(built.pages.map((p) => [p.page.key, p]));
    for (const [key, a] of due().sort(([x], [y]) => Number(x === JOURNAL_LIST) - Number(y === JOURNAL_LIST))) {   // (the list last, as ever: an old deletion's note that the relays' lacks goes along)
      const page = mine.get(key), what = key === JOURNAL_LIST ? list : page?.page;
      if (!what || (page && page.h !== a.h)) { known.alone.delete(key); continue; }   // (it says something else here by now: the journal's own send carries that)
      if (page && waits(known, key, a.h)) { tried(a); continue; }   // (held back beside a month that isn't in: a try like any other)
      const was = { ...a }, signer = s.nostrSigner!; tried(a);
      return new Promise<void>((over) => {
        const quiet: NostrSigner = { getPublicKey: () => signer.getPublicKey(), nip44: signer.nip44, signEvent: async (e) => {
          if (notYet()) { Object.assign(a, was); throw new Error('an entry goes first'); }   // (logged while this one was being sealed)
          const signed = await signer.signEvent(e);
          known.seenAt = Math.max(known.seenAt, e.created_at); over();
          return signed;
        } };
        void publishEncrypted(quiet, pubkey, key === JOURNAL_LIST ? JOURNAL_MANIFEST_DTAG : pageDTag(key), what, s.nostrRelays.length ? s.nostrRelays : undefined, signerOpTimeout(s.nostrSigningMethod), known.seenAt + 1)
          .then(() => { a.at = Infinity; }, (e) => {   // (two took it: their word stands, whatever they show)
            if (relaysSaid(e) === 'newer') { known.alone.delete(key); known.fullCheckDone = false; }   // (another device has sent it again since, by a clock ahead of this one's: no more from here, and the next pull looks at every page afresh)
            else if (a.tries !== was.tries) nostrLog('info', `journal: ${key} is on one relay alone still`);
          })
          .finally(() => { over(); next(); });
      });
    }
    next();
  });
}

interface JournalPublishResult { held: boolean; pages: number; manifest: boolean; v1: 'full' | 'stub' | null; refused: string[]; lastAt: number }

/**
 * 5b — publish the journal as v2: the pages that differ from the copies the relays hold, ONE AT A TIME, then — only if
 * every page attempt ended (published, or refused for its size) — the manifest, if it changed; then the records:v1
 * bridge, best-effort. A relay or signer failure throws out of the loop before the manifest, so the manifest (the
 * commit marker) never lists a page the relays don't hold. The manifest lists the relays' copies, not this device's:
 * a refused page keeps the copy the relays already have, and a listed page this device couldn't read stays listed.
 * Every event goes out newer than every journal event this device has seen (known.seenAt): a relay keeps the newer of
 * two copies by created_at, so a device whose clock is behind would otherwise publish into the void.
 */
async function publishJournal(
  signer: NostrSigner, pubkey: string, journal: RecordsState, relays: string[] | undefined, timeout: number, known: JournalKnown,
): Promise<JournalPublishResult> {
  const built = await buildJournal(journal);
  const live = new Set([...built.pages.map((p) => pageDTag(p.page.key)), JOURNAL_MANIFEST_DTAG, RECORDS_DTAG]);
  pruneBlocked((dTag) => channelOf(dTag) !== 'journal' || live.has(dTag));   // a refused page whose month emptied stops warning
  const refused: string[] = [];
  let pages = 0;
  let lastAt = 0;
  const held = pagesToPublish(built, known.pages).filter((p) => waits(known, p.page.key, p.h));   // the hunt's G2 — a page of that month is not in yet: its own copy would wipe entries there
  for (const p of pagesToPublish(built, known.pages)) {
    if (held.includes(p)) continue;
    try {
      lastAt = await publishEncrypted(signer, pubkey, pageDTag(p.page.key), p.page, relays, timeout, known.seenAt + 1);
      known.seenAt = Math.max(known.seenAt, lastAt);
      known.pages.set(p.page.key, { n: pageItemCount(p.page), h: p.h });
      known.unreadable.delete(p.page.key);
      pages++;
    } catch (e) {
      if (!(e instanceof PayloadTooLargeError)) throw e;
      refused.push(p.page.key);
    }
  }
  const manifest = manifestOf(relayListing(built, known.pages, known.unreadable), journal);
  const manifestH = await fingerprint(manifest);
  let manifestOut = false;
  if (manifestH !== known.manifestH) {
    try {
      lastAt = await publishEncrypted(signer, pubkey, JOURNAL_MANIFEST_DTAG, manifest, relays, timeout, known.seenAt + 1);   // newer than its pages
      known.seenAt = Math.max(known.seenAt, lastAt);
      known.manifestH = manifestH;
      manifestOut = true;
    } catch (e) {
      if (!(e instanceof PayloadTooLargeError)) throw e;
      refused.push('manifest');
    }
  }
  // The records:v1 bridge — a pre-5b app reads only records:v1. The whole journal while it fits under the step; past
  // it, the stub. Best-effort: its failure never fails the journal's publish — the next one sends it. It goes only with
  // a page or the list (Batch 7): beside an app from before that puts its own copy back, one that went out alone, for a page too large to send, was answered for good.
  // While any month waits, so does it, whether this device holds something of that month or not: it would go without it.
  let v1: JournalPublishResult['v1'] = null;
  try {
    const target = known.unread.size ? known.v1 : await v1BridgeTarget(journal, PLAIN_STEP_BYTES);
    if (target !== known.v1 && (pages > 0 || manifestOut)) {
      const at = target === 'stub'
        ? await publishEncrypted(signer, pubkey, RECORDS_DTAG, V1_STUB, relays, timeout, known.seenAt + 1)
        : await publishRecords(signer, pubkey, v1Payload(journal), relays, timeout, known.seenAt + 1);
      known.seenAt = Math.max(known.seenAt, at);
      lastAt = Math.max(lastAt, at);
      known.v1 = target;
      v1 = target === 'stub' ? 'stub' : 'full';
    }
  } catch (e) {
    nostrLog('warn', 'records:v1 bridge publish failed (best-effort)', e);
  }
  return { held: held.length > 0, pages, manifest: manifestOut, v1, refused, lastAt };
}

// Phase 4c — publish the append-only plan-events log (compacted) to plan-events:v1. Gate mirrors
// publishRecordsNowImmediate (+ viewerMode backstop) + Fix A (initialSettingsPullDone — the seed-clobber
// discipline outlives the retired guard class). planDirty stays true on failure → retried by syncNow.
// Phase 4e: success chains the viewer fan-out + the revocation retry DIRECTLY (both rode the retired
// settings:v1 bridge until 4e). Fire-and-forget — neither affects the plan result.
// 5d (m1) — ONE plan publish at a time, and only while something is unsent. An edit made during a sync used to go out
// twice: its own debounce's publish (which waits the pull out, A3-3) and syncNow's, the same merged log each time, each
// with its fan-out. In the lane the second finds planDirty cleared and sends nothing.
// v1.1 — and at most ONE waits behind the one in flight: every call made meanwhile shares that one run, which reads the
// store when it starts and so sends whatever all of them wanted sent; a call made during THAT run waits behind it in
// turn (planWaiting is freed as the run starts). A queue of one run per call would hold a sync behind every edit made
// while the signer was slow, each for its full timeout.
// v1.3 — and NO attempt behind one that FAILED (its publish threw: a signer that did not answer, relays out of reach).
// The run behind would take the signer the store holds when it starts: the one that just failed, unless a sync rebuilt
// it meanwhile (a remote signer, at most once in 20 s). Where that did not answer either, a sync waiting on it could
// not end for a second full timeout, and a tap on Reconnect that joined it was told to re-authorize a signer that had
// come back (Claude Code's M3). Those waiting are told it failed and planDirty stays set: the edit goes out with the
// first publish that has NO failing one ahead of it and a signer that answers — a later sync's (the dirty retry's
// ticks, the next 0–60 s on: a failure does not restart its backoff; or a tap's) or the next edit's own. A caller
// behind a failure waits out the rest of that attempt only.
// v1.4, v1.5 — ⚠ the rule's own cost (the owner's call, 2026-12-14): ANY sync that waits behind a failing publish is
// told it failed — one that began after an earlier failure, too, and one whose own signer works (rebuilt after that
// publish began). A retry's tick then leaves the edit to a later tick; a tap is offered "Re-authorize" with its
// rebuilt signer never tried, and the offer goes with the next send that succeeds. No rule in the lane is right both
// ways (to attempt behind a failure is M3): the fix is the tap's — the Reconnect piece, backlog.
// Behind a publish that went, or was refused or held, the run still follows: a caller there waits out the rest of that
// publish and, if an edit came meanwhile, one attempt of its own (on `main`, each call made only its own).
// Never two at once. (A call made in the very tick a run ends can start its own run ahead of the one waiting, which
// then runs after it: three in a row. Nothing in the app calls then — the callers are the debounce's timer, syncNow,
// the pull's repair and applyPlanBackup (through import().then): none is chained on a run's own resolution.)
let planInFlight: Promise<boolean> | null = null;
let planWaiting: Promise<boolean> | null = null;
export function publishPlanEventsNow(): Promise<boolean> {
  if (!planInFlight) {
    const run: Promise<boolean> = publishPlanOnce().finally(() => { if (planInFlight === run) planInFlight = null; });
    planInFlight = run;
    return run;
  }
  if (!planWaiting) {
    planWaiting = planInFlight.catch(() => false).then(() => {
      planWaiting = null;
      if (lastRefusal.plan === 'failed') return false;   // v1.3 — the run ahead failed: no second attempt behind it
      return publishPlanEventsNow();
    });
  }
  return planWaiting;
}

// Sharing (BL74, call 3) — what two devices send in the same seconds, neither having read the other's: of two plans a relay keeps the one dated
// later. So a plan that takes someone out of the list is dated half a minute ahead of the clock, and one with any other change to the list ten
// seconds: no plan sent without having read it takes its place. Nor does a copy that of a copy without balances which follows a change to the list,
// ahead as the change is: another device can be sending one with them, theirs until that moment. A tombstone goes ten minutes ahead: nothing is ever
// to be sent to that key again, and one device's clock can be minutes fast.
const AHEAD_S = { removedViewers: 30, viewers: 10 }, TOLD_AHEAD_S = 600;
let listChanged = false;   // …since the viewers' copies last went out
/** The change to the list that this log holds and the relays' doesn't, if any. */
const listNews = (log: PlanEvent[]): keyof typeof AHEAD_S | undefined => {
  const had = new Set(relaysLog().map((e) => e.id)), news = new Set(log.filter((e) => !had.has(e.id)).map((e) => e.field));
  return (['removedViewers', 'viewers'] as const).find((f) => news.has(f));
};

async function publishPlanOnce(again = 2): Promise<boolean> {
  const refusedAhead = lastRefusal.plan === 'size';   // v1.1 — the attempt before this one, read before it is cleared
  delete lastRefusal.plan;
  // A3-3 — a pull in flight first: its log may hold a removal this device's lacks, and the newest replaceable event
  // would stand in for the merged plan meanwhile. (syncNow's own plan publish runs after its pull has landed; the pull's
  // repair is that publish — sync.ts.) The state is read AFTER the wait: the merged log.
  // Sharing (BL74, call 3) — and a look at the relays right before it, unless they were read seconds ago: a device left open can have lost
  // its live connection hours since, and its plan, sent as it stands, undoes there what another device changed meanwhile.
  await lookFirst(() => { const s = useStore.getState(); return s.planDirty && mayPublish(s) ? s.nostrRelays : null; });
  const state = useStore.getState();
  if (!state.isAuthenticated || !state.nostrSigner || !state.nostrPubkey || state.viewerMode || !isBackupGateSatisfied(state)) return false;
  if (!state.initialSettingsPullDone) return false;   // never publish before the baseline pull (mirrors Fix A)
  // 5c — a device that hasn't loaded the plan never publishes one: its log isn't the owner's plan, and as the newest
  // replaceable event it would stand in for the relays' plan. planDirty stays set; what it holds goes out, unioned with
  // the relays' plan, once that loads.
  if (planMissing(state)) {
    lastRefusal.plan = 'held';
    nostrLog('info', 'plan publish held — this device hasn\'t loaded the plan');
    return false;
  }
  if (!state.planDirty) {
    // 5d (m1) — nothing unsent: the publish ahead of this one in the lane sent it. Or was refused for its size, which
    // clears planDirty too (v1.1): then this one says so — syncNow, queued behind it, must not log "sync ok".
    if (refusedAhead) { lastRefusal.plan = 'size'; return false; }
    return true;
  }
  // Sharing (BL74, call 3) — never over a plan the latest pull could not see (no relay answered, or the signer could not open a newer
  // copy): the relays would hold this device's older one, and what another device had changed — a viewer removed — would be undone
  // there until that device is opened again. planDirty stays set: the retry syncs again, and sends the merged plan. Where none showed the
  // plan and some say they hold none, it goes to those alone: what the silent ones hold is not known.
  const only = planOnlyTo();
  if (only ? !only.length : planUnseen()) {
    lastRefusal.plan = 'failed';
    useStore.getState().setNostrReconnectNeeded(true);
    nostrLog('info', 'plan publish waits — the relays\' plan could not be seen');
    return false;
  }
  if (planDebounceTimer) { clearTimeout(planDebounceTimer); planDebounceTimer = null; }
  useStore.getState().setNostrSyncing(true);
  let list: ReturnType<typeof listNews>;
  try {
    noteAhead('plan', (state.lastPlanEventsSyncAt ?? 0) + 1);
    const compacted = compactPlanEvents(state.planEvents, Date.now());
    useStore.getState().setPlanEvents(compacted);   // persist the GC'd log
    // …and the same plan, sent to those same relays just now, isn't sent there again until one more answers, or it changes (or a while has passed).
    if (only && toldThis(compacted, only)) {
      lastRefusal.plan = 'failed';
      useStore.getState().setNostrReconnectNeeded(true);
      return false;
    }
    list = listNews(compacted);
    if (only) toldSome(compacted, only);
    const createdAt = await publishEncrypted(
      state.nostrSigner,
      state.nostrPubkey,
      PLAN_EVENTS_DTAG,
      { events: compacted },
      only ?? (state.nostrRelays.length ? state.nostrRelays : undefined),   // ⚠ .length ? … : undefined — a bare [] would publish to zero relays
      signerOpTimeout(state.nostrSigningMethod),
      (state.lastPlanEventsSyncAt ?? 0) + 1,   // A3-6 — newer than the copy last seen (the journal's floor): a relay keeps the newer, so a slow clock's edit still lands
      list && AHEAD_S[list],
    );
    // v1.1 — a max, as the apply's: a newer copy applied while this event was going out stays the floor (the own stamp
    // set it back under that copy, and the next edit could be stamped below it — lost at the relays until the next pull).
    useStore.getState().setLastPlanEventsSyncAt(Math.max(createdAt, useStore.getState().lastPlanEventsSyncAt ?? 0));
    // Two of the relays have it, or the only one there is: that is what "sent" means (publish.ts, the quorum). On one alone, the rest
    // silent, it stays owed: another device may hear from one of those.
    if (only && only.length < Math.min(2, state.nostrRelays.length)) { tookIt(); throw new Error('one relay alone has it; the others do not answer'); }
    relaysHold(compacted, createdAt);
    if (list) listChanged = true;
    // 5d (m1) — cleared only if the log is still the one sent (the store replaces the array on every edit and on every
    // merge that adds to it, so "unchanged" is a reference test — the journal's rule): an edit made while this event
    // went out stays unsent, and its own debounce, or the next sync, sends it.
    if (useStore.getState().planEvents === compacted) useStore.getState().setPlanDirty(false);
    useStore.getState().setNostrReconnectNeeded(false);
    nostrLog('info', 'plan events published');
    void publishViewerSnapshotNow();   // fire-and-forget; never affects the owner's own sync result
    void flushViewerRevocations();     // durable owner-side revocations share the normal retry path
    checkPlanParity();
    return true;
  } catch (e) {
    const said = relaysSaid(e);
    if (said === 'newer') {   // another device was quicker: what it sent is read and merged in, and this goes again
      nostrLog('info', 'plan publish: the relays hold a newer one');
      lookAgain();
      if (!list && again) return await publishPlanOnce(again - 1);
      lastRefusal.plan = 'newer';   // (a change to the list is made again on what came: sharingChange — or goes with the next sync, planDirty being set)
      return false;
    }
    nostrLog('error', 'plan events publish failed', e);
    if (e instanceof PayloadTooLargeError) {   // 5b — not a signer problem: no Reconnect, no retry of the same payload
      lastRefusal.plan = 'size';
      useStore.getState().setPlanDirty(false);   // the next plan change, or the next pull's repair, tries again
      return false;
    }
    lastRefusal.plan = 'failed';
    useStore.getState().setNostrReconnectNeeded(true);   // planDirty stays true → retried by syncNow
    return false;
  } finally {
    useStore.getState().setNostrSyncing(false);
  }
}

// Phase 4c — the tiny whole-object prefs channel (tabOrder/hiddenTabs/simpleMode/btcBuyingUnit; BL15's venueColors —
// undefined until a device chooses, so JSON drops it and a device that never chose sends none). Whole-object
// LWW: a seed-default publish before the first pull would clobber the real prefs → gate on initialSettingsPullDone
// (Fix A). NIP-44 self-encrypted.
export async function publishPrefsNow(): Promise<boolean> {
  delete lastRefusal.prefs;
  const state = useStore.getState();
  if (!state.isAuthenticated || !state.nostrSigner || !state.nostrPubkey || state.viewerMode || !isBackupGateSatisfied(state)) return false;
  if (!state.initialSettingsPullDone) return false;
  if (prefsDebounceTimer) { clearTimeout(prefsDebounceTimer); prefsDebounceTimer = null; }
  useStore.getState().setNostrSyncing(true);
  try {
    const s = useStore.getState();
    const prefs = Object.fromEntries(PREFS_FIELDS.map((f) => [f, (s as unknown as Record<string, unknown>)[f]]));
    noteAhead('prefs', (s.lastPrefsSyncAt ?? 0) + 1);
    const createdAt = await publishEncrypted(
      state.nostrSigner,
      state.nostrPubkey,
      PREFS_DTAG,
      prefs,
      s.nostrRelays.length ? s.nostrRelays : undefined,
      signerOpTimeout(s.nostrSigningMethod),
      (s.lastPrefsSyncAt ?? 0) + 1,   // A3-6 — as the plan's: newer than the copy last seen
    );
    // v1.1 — a max, as the plan's: set back under a newer copy applied meanwhile, the floor let an OLDER copy arriving
    // later be applied over it (the apply takes any copy past the floor).
    useStore.getState().setLastPrefsSyncAt(Math.max(createdAt, useStore.getState().lastPrefsSyncAt ?? 0));
    useStore.getState().setPrefsDirty(false);
    useStore.getState().setNostrReconnectNeeded(false);
    nostrLog('info', 'prefs published');
    return true;
  } catch (e) {
    nostrLog('error', 'prefs publish failed', e);
    if (e instanceof PayloadTooLargeError) {   // 5b — as the plan's
      lastRefusal.prefs = 'size';
      useStore.getState().setPrefsDirty(false);
      return false;
    }
    lastRefusal.prefs = 'failed';
    useStore.getState().setNostrReconnectNeeded(true);
    return false;
  } finally {
    useStore.getState().setNostrSyncing(false);
  }
}

// Phase 4c — parity telemetry, KEPT at 4e as the emit layer's runtime tripwire (fold vs live scalars). Compares
// FOLD-PRESENT KEYS ONLY: keys absent from the fold are asserted-by-omission (seed/local default — §6) and are
// NOT divergence. Names only, never values (Copy-Diagnostics safe).
export interface PlanParity { ok: boolean; diverged: string[]; }
let lastPlanParity: PlanParity | null = null;
export function getPlanParity(): PlanParity | null { return lastPlanParity; }
export function checkPlanParity(): PlanParity {
  const s = useStore.getState() as unknown as Record<string, unknown>;
  const folded = foldPlanEvents(useStore.getState().planEvents);
  const diverged: string[] = [];
  for (const [k, v] of Object.entries(folded)) {
    if (isBalanceField(k)) continue;   // Batch 3 — worked out from the journal too, never the log's last word alone (simulation/balances.ts)
    if (JSON.stringify(v) !== JSON.stringify(s[k])) diverged.push(k);
  }
  lastPlanParity = { ok: diverged.length === 0, diverged };
  if (diverged.length) nostrLog('warn', `plan parity DIVERGED: ${diverged.join(', ')}`);
  return lastPlanParity;
}

// Network subpage P2 — NIP-65 relay-list sync. Import READS the user's kind-10002 and replaces the local relay list
// ONLY when a real list is found (the discriminated {found} result keeps an absent/empty list from clobbering the
// current one). Publish WRITES the local list as a PLAIN kind-10002 (never encrypted). Both are out-of-band one-offs:
// they don't touch the dirty flags or nostrReconnectNeeded — only nostrSyncing for the loading dot.
export async function importRelaysFromNip65(): Promise<{ found: boolean; count: number; empty: boolean }> {
  const state = useStore.getState();
  if (!state.nostrPubkey) return { found: false, count: 0, empty: false };
  try {
    const res = await importNip65RelayList(state.nostrPubkey);
    if (res.found && res.relays.length) {
      useStore.getState().setNostrRelaysAndSync(res.relays);   // deliberate user import → a plan event (4e: no receiver guard — a folded list always applies)
      return { found: true, count: res.relays.length, empty: false };
    }
    if (res.found) return { found: true, count: 0, empty: true };   // empty → do NOT touch relays
    return { found: false, count: 0, empty: false };                // not-found → do NOT touch relays
  } catch (e) {
    nostrLog('error', 'relay import failed', e);
    return { found: false, count: 0, empty: false };
  }
}

export async function publishRelayListToNip65(): Promise<boolean> {
  const state = useStore.getState();
  if (state.viewerMode || !state.isAuthenticated || !state.nostrSigner || !state.nostrPubkey || !isBackupGateSatisfied(state)) return false;
  // 5c — this device's relay list isn't the plan's until the plan loads (a seed default, or an edit kept here to find it);
  // published as the key's public list, it would send every new device to the wrong relays.
  if (planMissing(state)) { nostrLog('info', 'relay list publish held — this device hasn\'t loaded the plan'); return false; }
  useStore.getState().setNostrSyncing(true);
  try {
    await publishRelayListNip65(
      state.nostrSigner,
      state.nostrPubkey,
      state.nostrRelays,
      [...new Set([...state.nostrRelays, ...DEFAULT_RELAYS])],   // reach well-known relays too
      signerOpTimeout(state.nostrSigningMethod),
    );
    nostrLog('info', 'relay list published (nip-65)');
    return true;
  } catch (e) {
    nostrLog('error', 'relay list publish failed', e);
    return false;
  } finally {
    useStore.getState().setNostrSyncing(false);
  }
}

// Fire-and-forget viewer snapshot — M2 FAN-OUT: one NIP-44 publish per roster slot, each sealed to that
// viewer's pubkey on its own d-tag (viewerDTag). Gated on the roster being non-empty; log-only on failure.
// MUST NOT touch the dirty flags/nostrReconnectNeeded/nostrSyncing — the owner's own sync result
// is independent. The payload is built ONCE PER DISTINCT TIER (at most 2 builds), encrypted N times.
let fanOutOwed = false;
export async function publishViewerSnapshotNow(): Promise<void> {
  // A3-3 — a pull in flight first, and once after it for every call made meanwhile: the roster read below is then the
  // merged one, so a viewer another device removed is never fed from this device's stale roster.
  // Sharing (BL74, call 3) — and a look at the relays, unless they were read seconds ago: an entry on a device left open goes out here
  // with no pull before it, and the list may have changed on another since.
  if (fanOutOwed) return;
  fanOutOwed = true;
  try { await lookFirst(() => { const s = useStore.getState(); return s.viewers.length > 0 && mayPublish(s) ? s.nostrRelays : null; }); } finally { fanOutOwed = false; }
  const s = useStore.getState();
  // (Before the session's first pull: the journal is still unsent then, and its publish after the pull calls here again. 5c — and never
  // a snapshot of the seed plan: a roster added here, before the plan loaded.)
  if (!s.viewers.length && s.viewerCopiesOwed) s.setViewerCopiesOwed(false);
  if (!s.viewers.length || !s.nostrSigner || !mayPublish(s)) return;
  // Sharing (BL74, call 3) — nor on a list the relays could not show: it is as this device last knew it, and may hold a viewer another
  // device has removed since. Their copies are owed, and nothing else is: the retry (useNostrSync) looks again, and no more than that.
  const owed = planUnseen();
  if (owed !== s.viewerCopiesOwed) s.setViewerCopiesOwed(owed);
  if (owed) {
    nostrLog('info', 'viewers\' copies wait — the sharing list could not be seen');
    return;
  }
  const signer = s.nostrSigner;
  const relays = s.nostrRelays.length ? s.nostrRelays : undefined;
  const timeout = signerOpTimeout(s.nostrSigningMethod), safeAhead = listChanged ? AHEAD_S.viewers : 0;
  listChanged = false;
  try {
    const byTier = new Map<'safe' | 'trusted', ViewerSnapshot>();
    const payloadFor = (tier: 'safe' | 'trusted') => {
      if (!byTier.has(tier)) byTier.set(tier, buildViewerSnapshotPayload(s, tier));   // build once per tier
      return byTier.get(tier)!;
    };
    // FAILURE ISOLATION — allSettled so one slot's relay failure never aborts the rest. Each publish records
    // its OWN PublishReport (labeled by viewerDTag(pubkeyHex)) via the shared publish tail.
    const results = await Promise.allSettled(
      s.viewers.map((slot) => publishViewerSnapshot(signer, slot.pubkeyHex, payloadFor(slot.tier), relays, timeout, slot.tier === 'safe' ? safeAhead : 0)),   // ⚠ one told that a later one is there is left at that: it can be a tombstone
    );
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    nostrLog('info', `viewer fan-out: ${ok} ok / ${results.length - ok} failed (${results.length} viewers)`);
  } catch (e) {
    nostrLog('warn', 'viewer fan-out failed', e);
  }
}

/** Retry durable revocation tombstones after any successful owner sync. */
let flushing: Promise<boolean> | null = null;   // one at a time: a call made meanwhile shares it, and hears what became of all that are owed
export function flushViewerRevocations(): Promise<boolean> {
  return (flushing ??= sendRevocations().finally(() => { flushing = null; }));
}
async function sendRevocations(): Promise<boolean> {
  const tried = new Set<string>();
  let ok = true;
  for (;;) {
    const { pendingViewerRevocations: owed, viewerMode } = useStore.getState();
    const next = owed.find((k) => !tried.has(k));
    if (next === undefined) return ok;
    if (viewerMode) return false;
    tried.add(next);
    if (!(await publishViewerRevocationNow(next))) ok = false;
  }
}

// Real-time revocation (M2 — PER-SLOT): seal a TOMBSTONE (empty payload + revoked:true) to ONE viewer's d-tag
// so their next live event / reconnect wipes the hydrated data and drops them to ViewerWaitingGate. The caller
// passes the target pubkey (captured BEFORE removeViewerSlot). Fire-and-forget, log-only.
export async function publishViewerRevocationNow(viewerPubkeyHex: string): Promise<boolean> {
  const s = useStore.getState();
  if (!viewerPubkeyHex) return false;
  if (s.viewerMode || !s.isAuthenticated || !s.nostrSigner || !s.nostrPubkey || !isBackupGateSatisfied(s)) {
    if (!s.viewerMode) s.queueViewerRevocation(viewerPubkeyHex);
    return false;
  }
  const signer = s.nostrSigner, send = (aheadS: number) => publishViewerSnapshot(
    signer,
    viewerPubkeyHex,
    { settings: {}, records: { entries: [], deletions: {} }, strike: { usd: null, btcAvail: null, rate: null }, revoked: true },
    s.nostrRelays.length ? s.nostrRelays : undefined,
    signerOpTimeout(s.nostrSigningMethod),
    aheadS,   // no copy another device is just sending them takes its place
  );
  try {
    try { await send(TOLD_AHEAD_S); } catch (e) {   // a later one is there: another device's own word to them, as a rule, or a last copy. This one's goes over it, and is sent
      if (relaysSaid(e) !== 'newer') throw e;
      await send(TOLD_AHEAD_S + 60);
    }
    useStore.getState().clearViewerRevocation(viewerPubkeyHex);
    nostrLog('info', 'viewer revocation published');
    return true;
  } catch (e) {
    useStore.getState().queueViewerRevocation(viewerPubkeyHex);
    nostrLog('warn', 'viewer revocation failed', e);
    return false;
  }
}
