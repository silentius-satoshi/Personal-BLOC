import type { NostrSigner } from '@nostrify/nostrify';
import { useStore } from '../../store/useStore';
import { publishRecordsNowImmediate, publishPlanEventsNow, sendAloneAgain } from './syncEngine';
import { FALLBACK_RELAYS, RECORDS_DTAG, PLAN_EVENTS_DTAG, PREFS_DTAG, ownLatestEventId, ownLatestAt } from './publish';
import { withTimeout, signerOpTimeout } from './timeout';
import { nostrLog } from './log';
import { mergeRecords, type RecordsState } from '../../simulation/mergeRecords';
import { unionPlanEvents, foldPlanEvents } from '../planEvents/fold';
import { compactPlanEvents } from '../planEvents/compact';
import type { PlanEvent } from '../planEvents/types';
import { isBackupGateSatisfied } from '../backupGate';
import { PLAIN_STEP_BYTES } from './payloadSize';
import {
  JOURNAL_MANIFEST_DTAG, JOURNAL_V2_PREFIX, pageDTag, buildJournal, pagesToFetch, pagesToPublish, relayListing,
  manifestOf, fingerprint, normRecords, parseV1Records, parseManifest, parsePage, isV1Stub, pageAsRecords,
  manifestAsRecords, unionParts, withoutOldNotes, pageItemCount, utf8Bytes, type JournalManifest, type JournalPage, type BuiltJournal,
} from './journalPages';
import { journalKnown, peekJournalKnown, inJournalLane, setJournalRead, monthOfPage, waits, answeredLook, setMonthsNotIn, seenOn, JOURNAL_LIST, type JournalKnown } from './journalState';
import { askRelays, type Asked } from './askRelays';
import { pullLanding, pullStarts, setLook, relaysHold, toldThis, tellAgain, answeredLast, type PlanLook, type PlanSeen } from './pullGate';
import { recordPlanPull, getPlanPull, errorName } from './planLoad';

// Structural subset of a nostr event — satisfied by querySync results, live-sub events, and test fixtures.
export interface RemoteEvent {
  content:    string;
  created_at: number;
  tags:       string[][];
  id?:        string;   // 5b — the live sub skips this device's own echo by id
}

const dTagOf = (event: RemoteEvent): string | undefined => event.tags.find(([t]) => t === 'd')?.[1];

/** The newest event per d-tag (NIP-01 replaceable: the higher created_at). */
function latestByDTag<E extends RemoteEvent>(events: E[]): Map<string, E> {
  const latest = new Map<string, E>();
  for (const event of events) {
    const dTag = dTagOf(event);
    if (!dTag) continue;
    const existing = latest.get(dTag);
    if (!existing || event.created_at > existing.created_at) latest.set(dTag, event);
  }
  return latest;
}

/** This session's copies of the plan already taken in, by whichever way they came: none is opened twice for a look (a remote signer is asked for each). */
const taken = new Set<string | undefined>();
const shut = new Set<string | undefined>();   // …and those that did not open, once
/** What a copy that doesn't open is taken for: the newest this device has seen, or sent, holds nothing it would write over. Nor may an older one stand
 *  in the way for good: a signer can refuse once, but one that was shut the time before too is no plan. */
const shutCopy = (copy: RemoteEvent): PlanSeen => {
  const known = useStore.getState().lastPlanEventsSyncAt;
  return known !== null && (copy.created_at === known || (copy.created_at < known && shut.has(copy.id))) ? 'none' : undefined;
};

/** The plan log as merged: the log first, then the scalars it gives (raw — no event, no dirty). */
function takeLog(merged: PlanEvent[], folded = foldPlanEvents(merged)): void {
  const before = useStore.getState().viewers ?? [];
  useStore.getState().setPlanEvents(merged);
  useStore.getState().applyPlanFold(folded);
  // A3-3 — a viewer here whose key, or number, has ended (another device removed them, or gave them a new key) is revoked from here too: a tombstone sent
  // again is harmless, and it replaces any snapshot this device fed that viewer before the removal reached it. (Not one whom a list saved without knowing
  // of them leaves out for a moment: the device that added them puts them back — sharingChange.)
  const { removedViewers, queueViewerRevocation } = useStore.getState();
  for (const v of before) if (removedViewers.includes(v.pubkeyHex) || removedViewers.includes(`${v.index}`)) queueViewerRevocation(v.pubkeyHex);
}

/**
 * THE single apply path for a remote PLAN-EVENTS or PREFS event — used by both the batch pull (fetchAndSync) and the
 * live subscription. Returns false ONLY on decrypt failure (signer-attributable); parse failures are data-level skips →
 * true. Phase 4e: settings:v1 is no longer read — a settings:v1 event that still arrives (a stale relay copy, an old
 * client) matches no branch and changes nothing. 5b: the journal (records:v1 and the v2 manifest + pages) is read as one
 * unit by pullJournal, never event by event — a records:v1 event that reaches here also matches no branch.
 * 5c (spec `pbloc-spec-plan-load-guard-v1`): a plan event's outcome is recorded (planLoad.recordPlanPull) — applied, or
 * unreadable and why — and an applied plan sets planLoaded. A failure is never swallowed silently again, but its log
 * carries the error's NAME and the payload's size only: a JSON.parse message can quote the payload. A plan past NIP-44's
 * padding step (a build before 5a and 5b sent it) is republished trimmed, so every signer and relay can take it.
 */
export async function applyRemoteEvent(
  signer: NostrSigner,
  pubkey: string,
  event: RemoteEvent,
  opTimeoutMs: number,
): Promise<boolean> {
  const dTag = dTagOf(event);
  const isPlan = dTag === PLAN_EVENTS_DTAG;
  let plaintext: string;
  try {
    if (!signer.nip44) throw new Error('signer missing NIP-44 support');
    plaintext = await withTimeout(signer.nip44.decrypt(pubkey, event.content), opTimeoutMs, 'nip44 decrypt');
  } catch (e) {
    nostrLog('warn', 'decrypt failed — signer unreachable', e);
    if (isPlan) recordPlanPull({ status: 'unreadable', at: Date.now(), reason: 'decrypt' });
    return false;
  }
  const plainBytes = typeof plaintext === 'string' ? utf8Bytes(plaintext) : 0;   // an extension can hand back a non-string
  let data: any;   // foreign JSON — each branch below checks its shape
  try {
    data = JSON.parse(plaintext);
  } catch (e) {
    nostrLog('warn', `${isPlan ? 'plan' : dTag === PREFS_DTAG ? 'prefs' : 'payload'} unreadable — not JSON (skipped)`, { error: errorName(e), plainBytes });
    if (isPlan) recordPlanPull({ status: 'unreadable', at: Date.now(), reason: 'parse', plainBytes });
    return true;
  }
  const remoteTs = event.created_at;
  // ── PLAN EVENTS (v1) — the ONLY plan channel since 4e; the source of truth for the plan partition.
  // Union+fold is order-independent, so there is NO watermark gate: lastPlanEventsSyncAt never gates a pull — it is what
  // Settings shows, and the floor of this device's next plan publish (A3-6, syncEngine). ──
  if (isPlan) {
    if (!Array.isArray(data?.events)) {
      nostrLog('warn', 'plan unreadable — not a plan log (skipped)', { plainBytes });
      recordPlanPull({ status: 'unreadable', at: Date.now(), reason: 'shape', plainBytes });
      return true;
    }
    try {
      const s = useStore.getState();
      const remote = data.events as PlanEvent[];
      const merged = unionPlanEvents(s.planEvents, remote), folded = foldPlanEvents(merged);
      const idKey = (evs: PlanEvent[]) => JSON.stringify(evs.map((e) => e.id).sort());   // unionPlanEvents already (ts,id)-sorts; sort ids for a stable set-compare
      // …or where this device's sharing list isn't what its log gives: a build from before `removedViewers` had folded it (BL74, call 3)
      const listAside = (['viewers', 'removedViewers'] as const).some((f) => f in folded && JSON.stringify(folded[f]) !== JSON.stringify(s[f]));
      if (idKey(merged) !== idKey(s.planEvents) || listAside) takeLog(merged, folded);
      if (remoteTs > Math.max(s.lastPlanEventsSyncAt ?? 0, ownLatestAt(PLAN_EVENTS_DTAG))) tellAgain();   // another device's, later than all seen or sent: it took the place of what was sent there
      // The NEWEST copy seen — Settings' row, and the next plan publish's floor (A3-6). A max, as the journal's seenAt is
      // (5d, m2): an older copy is applied too (the live sub takes any event of the last minutes in arrival order, and a
      // pull takes what the relays that answered hold), and must not pull the floor back under a copy already seen.
      useStore.getState().setLastPlanEventsSyncAt(Math.max(remoteTs, useStore.getState().lastPlanEventsSyncAt ?? 0));
      useStore.getState().setPlanLoaded(true);                        // 5c — this device now holds the plan
      taken.add(event.id);
      relaysHold(remote, remoteTs);
      recordPlanPull({ status: 'applied', at: Date.now(), plainBytes });
      // Relay behind → repair (mirrors the records pattern). 5c: also when the relays' copy is past NIP-44's padding step —
      // only a build before 5a/5b sends one, and a signer that caps NIP-44 at 65,535 B, or a relay at 64 KiB, can't take
      // it. The publish compacts the log (5a) and 5b's guard checks the size it sends.
      const oversized = plainBytes > PLAIN_STEP_BYTES;
      if (oversized) nostrLog('info', `the relays' plan is ${plainBytes} B plain, past the ${PLAIN_STEP_BYTES} B step — republishing it trimmed`);
      if (idKey(merged) !== idKey(remote) || oversized) {
        useStore.getState().setPlanDirty(true);
        // A3-3 — inside syncNow's pull the repair is syncNow's own plan publish, right after the pull lands (planDirty is
        // set; it would wait on the pull here and then send the same log a second time). A live event's pull has no
        // syncNow behind it, so it repairs here.
        if (!pullLanding()) void publishPlanEventsNow();
      }
    } catch (e) {
      nostrLog('warn', 'plan unreadable — applying it failed (skipped)', { error: errorName(e), plainBytes });
      recordPlanPull({ status: 'unreadable', at: Date.now(), reason: 'apply', plainBytes });
    }
    return true;
  }
  // ── PREFS (v1) — tiny whole-object LWW (tabOrder/hiddenTabs/simpleMode/btcBuyingUnit/venueColors). hydratePrefs
  // whitelists to PREFS_FIELDS, so nothing but the 5 prefs keys of a prefs:v1 object can land — and a key the object
  // lacks is left as it is (an older build's object carries no colours; BL15). ──
  if (dTag === PREFS_DTAG && remoteTs > (useStore.getState().lastPrefsSyncAt ?? 0)) {
    try {
      useStore.getState().hydratePrefs(data);
      useStore.getState().setLastPrefsSyncAt(remoteTs);
      nostrLog('info', 'prefs hydrated');
    } catch (e) {
      nostrLog('warn', 'prefs unreadable (skipped)', { error: errorName(e), plainBytes });   // corrupt/foreign payload
    }
  }
  return true;
}

/** The result of one owner pull.
 *  `ok`        — true if no decrypt failure occurred (parse failures are data-level skips, not signer failures).
 *  `planFound` — R2b-2: did ANY owner plan event exist on the relays? Deliberately INDEPENDENT of `ok`.
 *  `plan`      — Sharing (BL74, call 3): what it made of the relays' plan, and to whom alone this device's may go (pullGate). */
export interface FetchAndSyncResult {
  ok: boolean;
  planFound: boolean;
  plan: PlanLook;
}

/** Sharing (BL74, call 3) — what a relay is given to answer when it is asked again, against the pool's own 4.4 s (3 s to connect). */
const LONGER_MS = 12_000;

/** What the relays said when asked (of the plan: `copies`, `silent`), and when. */
type Shown = Asked & { at: number };
/** Have enough of them answered to know that the newest plan they show is the last one sent? "Sent" is two relays' yes (publish.ts, the quorum), so
 *  of three any two hold it between them, and one alone may be the one that missed it. (Of more, two answers are likely to: all are not waited for.) */
const enough = (asked: Asked, relays: string[]): boolean => relays.length - asked.silent.length >= Math.min(2, relays.length - 1);
/** Is this device's plan owed to some of them still, sent to the others as it stands? Then those are worth the wait. */
const stillOwed = (): boolean => { const s = useStore.getState(); return s.planDirty && toldThis(s.planEvents); };
/** Sharing (BL74, call 3) — a question to the relays, the plan in it. No plan shown and some have not said that they hold none, or too few have
 *  answered: they are asked once more, and given longer (on a slow line the journal's list is in before the plan is; a phone that has just woken
 *  is slow to connect). All of them: what one said the first time is old by then. */
async function askForPlan(pubkey: string, relays: string[], dTags: string[], soon?: string[]): Promise<Shown> {
  const question = { kinds: [30078], authors: [pubkey], '#d': dTags };
  let asked = await askRelays(relays, question, PLAN_EVENTS_DTAG, undefined, soon);
  if (asked.reached && asked.silent.length && (!asked.copies.length || !enough(asked, relays) || stillOwed())) asked = await askRelays(relays, question, PLAN_EVENTS_DTAG, LONGER_MS);
  return { ...asked, at: Date.now() };
}

const isTaken = (copy: RemoteEvent): boolean => copy.id !== undefined && (taken.has(copy.id) || copy.id === ownLatestEventId(PLAN_EVENTS_DTAG));
/** For the live line (Batch 7), which is sent the last copies again whenever it is opened afresh: an older one, on a relay that lags, had the plan sent once more. */
export const planTaken = (id: string | undefined): boolean => taken.has(id);

/**
 * Sharing (BL74, call 3) — the relays' plan, every copy of it: the newest by the single apply path, then the others. A relay that did not
 * answer when the plan last went out was left as it was, and can hold what no other does, under an older date (a phone restored from
 * its backup beside it, say). What such a copy says that this device's log doesn't is taken in, and the log, ahead of them all now, is
 * sent. What the log's own tidy-up would drop again is no news: a relay that takes nothing any more keeps its old copy for good.
 * One that doesn't open is passed over only where it is the copy's fault: the signer has just opened another, and so it was the time before.
 * `again` — a look: a newest copy already taken in has nothing to add. → `ok`: false where a copy did not open; `saw`: pullGate.PlanSeen.
 */
async function takePlan(signer: NostrSigner, pubkey: string, [newest, ...older]: RemoteEvent[], opTimeoutMs: number, again: boolean): Promise<{ ok: boolean; saw: PlanSeen }> {
  let ok = true, saw: PlanSeen = 'read', opens = false;
  if (!(again && isTaken(newest))) {
    const unopened = shutCopy(newest);
    ok = opens = await applyRemoteEvent(signer, pubkey, newest, opTimeoutMs);
    if (!ok) shut.add(newest.id);
    if (!ok && !unopened) return { ok, saw: undefined };
    if (!ok || getPlanPull().status !== 'applied') {   // that one may be written over: it is no plan, or no newer than one seen here. The others not before they are read
      saw = 'none';
      if (!useStore.getState().planLoaded) return { ok, saw };   // (a device without its plan writes nothing)
    }
  }
  for (const copy of older) {
    if (isTaken(copy)) continue;
    const data = await decryptJson(signer, pubkey, copy, opTimeoutMs);
    if (data !== DECRYPT_FAILED) opens = true;
    else if (!opens || !shut.has(copy.id)) { if (opens) shut.add(copy.id); return { ok: false, saw: undefined }; }
    taken.add(copy.id);
    try {
      const log = useStore.getState().planEvents, had = new Set(log.map((e) => e.id)), theirs = (data as { events: PlanEvent[] }).events;
      relaysHold(theirs, copy.created_at);
      const news = compactPlanEvents(unionPlanEvents(log, theirs), Date.now()).filter((e) => !had.has(e.id));
      if (!news.length) continue;
      takeLog(unionPlanEvents(log, news));
      useStore.getState().setPlanDirty(true);
    } catch (e) { nostrLog('warn', 'an older copy of the plan is unreadable (skipped)', { error: errorName(e) }); }
  }
  return { ok, saw };
}

/** What a pull, or a look, makes of it for the gate (pullGate.PlanLook). Every relay says it holds none: read, there is nothing there to write
 *  over. Some say nothing: this device's plan goes to those that answered, and never over what the silent ones may hold; the next pull finds it
 *  there. (A relay that never answers must not keep the plan off the others; one that never keeps the plan must not speak for them.) */
function lookOf(asked: Shown, relays: string[], shown: { saw: PlanSeen } | null): PlanLook {
  const saw = shown ? (enough(asked, relays) ? shown.saw : undefined) : asked.silent.length ? undefined : 'read';
  return { saw, to: asked.silent.length && (!shown || shown.saw) ? relays.filter((r) => !asked.silent.includes(r)) : undefined, of: relays, at: asked.at };
}

/** Sharing (BL74, call 3) — the look before a send (pullGate.lookFirst): the plan alone, and nothing opened where nothing is new. */
setLook(async () => {
  const landed = pullStarts();
  const { nostrSigner: signer, nostrPubkey: pubkey, nostrRelays, nostrSigningMethod, planEvents: before } = useStore.getState();
  try {
    if (!signer || !pubkey) return;
    const relays = nostrRelays.length ? nostrRelays : FALLBACK_RELAYS;
    const asked = await askForPlan(pubkey, relays, [PLAN_EVENTS_DTAG], stillOwed() ? undefined : answeredLast(relays));
    landed(lookOf(asked, relays, asked.copies.length ? await takePlan(signer, pubkey, asked.copies, signerOpTimeout(nostrSigningMethod), true) : null));
  } finally { landed(); }
  if (useStore.getState().planEvents !== before) scheduleJournalPull();   // another device has been at work, and the live connection did not say so: its journal too
});

export async function fetchAndSync(
  signer: NostrSigner,
  pubkey: string,
  relays: string[] = FALLBACK_RELAYS,
): Promise<FetchAndSyncResult> {
  const asked = await askForPlan(pubkey, relays, [RECORDS_DTAG, JOURNAL_MANIFEST_DTAG, PLAN_EVENTS_DTAG, PREFS_DTAG]);   // 5b: + the journal's manifest
  // 5c — did any relay answer? One that couldn't be reached, that refused the question or whose time ran out has said nothing.
  // Nothing back from such relays is 'unreachable', not 'none' — and even a 'none' only waits for the owner to say the key is
  // new: a relay can answer and still not hold (or show) the plan.
  const answered = relays.some((r) => !asked.silent.includes(r));

  const latest = latestByDTag(asked.events);
  const opTimeoutMs = signerOpTimeout(useStore.getState().nostrSigningMethod);

  let decryptFailed = false;
  let shown: { ok: boolean; saw: PlanSeen } | null = asked.copies.length ? { ok: false, saw: shutCopy(asked.copies[0]) } : null;
  let planAttempted = false;
  for (const [dTag, event] of latest) {
    if (dTag === RECORDS_DTAG || dTag === JOURNAL_MANIFEST_DTAG) continue;   // 5b — the journal is read below, as one unit
    let ok: boolean;
    if (dTag === PLAN_EVENTS_DTAG) {
      planAttempted = true;
      shown = await takePlan(signer, pubkey, asked.copies, opTimeoutMs, false);
      ok = shown.ok;
    } else ok = await applyRemoteEvent(signer, pubkey, event, opTimeoutMs);
    if (!ok) { decryptFailed = true; break; }   // rest would fail identically
  }
  const plan = lookOf(asked, relays, shown);
  // 5c — settle the plan's status for this pull (applyRemoteEvent recorded it when it reached the plan). No plan event:
  //  - no relay answered (none reached; or it refused the question, or was too slow) → unknown ('unreachable');
  //  - a journal came back without a plan (its plan lives elsewhere, or only on an old device) → 'absent': the journal is
  //    what a seed plan would damage, so this device keeps waiting;
  //  - nothing of this key's at all → 'none'. A new key looks like that, and so do relays that answer for a key that has a
  //    plan and are not the ones that hold it — so the device doesn't decide: its owner does ("Start a new plan",
  //    usePlanLoad.startNewPlanHere). Until then it keeps waiting.
  if (!shown) {
    if (!answered) {
      recordPlanPull({ status: 'unreachable', at: Date.now() });
    } else if (latest.has(RECORDS_DTAG) || latest.has(JOURNAL_MANIFEST_DTAG)) {
      recordPlanPull({ status: 'unreadable', at: Date.now(), reason: 'absent' });
      // A device that holds the plan puts it back (the relays dropped it, or never had it) — even an empty log, the plan
      // of a key whose owner never changed a setting — and syncNow's publish sends it after this pull, or the next. The plan log
      // unions, so a stale copy can't cost a newer device anything.
      const s = useStore.getState();
      if (s.planLoaded) s.setPlanDirty(true);
    } else {
      recordPlanPull({ status: 'none', at: Date.now() });
      const s = useStore.getState();
      if (plan.to && s.lastPlanEventsSyncAt === null && s.planLoaded) s.setPlanDirty(true);   // a new key's plan is sent, though nothing was set yet: else no pull would ever read one
    }
  } else if (!planAttempted) {
    recordPlanPull({ status: 'unreadable', at: Date.now(), reason: 'not-reached' });   // a decrypt failure stopped the loop first
  }
  if (!decryptFailed) {
    const journal = await pullJournal(signer, pubkey, relays, { v1: latest.get(RECORDS_DTAG), manifest: latest.get(JOURNAL_MANIFEST_DTAG), alone: onOneAlone(asked, relays, latest.get(JOURNAL_MANIFEST_DTAG)), some: asked.silent.length > 0, none: !asked.silent.length }, opTimeoutMs);
    if (!journal.ok) decryptFailed = true;
  }
  // reconnect-flag management lives in syncNow (sole caller).
  // planFound reads `latest`, built BEFORE any decrypt, whose keys can only be the four owner d-tags (the query
  // filters authors:[pubkey] + #d, and latestByDTag skips a missing d-tag). So it means "this key has published on
  // the relays" and stays TRUE even when a decrypt failure sets ok=false — an unreachable signer must never be reported
  // as "no plan found". 4e: a key whose relays hold ONLY a pre-4c settings:v1 now reads "no plan found" (the accepted
  // restore residual, CLAUDE.md § Phase 4).
  return {
    ok: !decryptFailed,
    planFound: latest.size > 0,
    plan,
  };
}

// ── 5b — the journal pull ──

const DECRYPT_FAILED = Symbol('decrypt failed');
const heldHere = new Set<string>();   // the pages that this device's own have been the same as, since the app was opened: by fingerprint (for the month's line alone: `waits` doesn't ask)
const SENT_STANDS_MS = 10 * 60_000;

/** A question about no one event: a relay has answered it only when it says that it is done. (No event's text can hold this.) */
const NO_ONE_EVENT = '\n';
/** Have enough relays answered to know what the journal's last send put there? "Sent" is two relays' yes (publish.ts), so of three any two hold it between them. */
const saidEnough = (asked: Asked, relays: string[]): boolean => relays.length - asked.silent.length >= Math.max(1, Math.min(2, relays.length - 1));

/** Batch 7 — is this on one relay alone, where two said what they have? It is out, but not as "sent" means it (two relays' yes), and the one that has it may lose it. Undefined: fewer than two said. */
const onOneAlone = (asked: Asked, relays: string[], event?: RemoteEvent): boolean | undefined => {
  const two = Math.min(2, relays.length);
  return !event || relays.length - asked.silent.length < two ? undefined : asked.heldBy(event.id) < two;
};

/** Decrypt + parse one event: its JSON, undefined when it doesn't parse (a data-level skip), or DECRYPT_FAILED. */
async function decryptJson(signer: NostrSigner, pubkey: string, event: RemoteEvent, opTimeoutMs: number): Promise<unknown> {
  let plaintext: string;
  try {
    if (!signer.nip44) throw new Error('signer missing NIP-44 support');
    plaintext = await withTimeout(signer.nip44.decrypt(pubkey, event.content), opTimeoutMs, 'nip44 decrypt');
  } catch (e) { nostrLog('warn', 'decrypt failed — signer unreachable', e); return DECRYPT_FAILED; }
  try { return JSON.parse(plaintext); } catch { nostrLog('warn', 'payload parse failed (skipped)'); return undefined; }
}

/** Fetch pages by key — one query, and ONE retry for any the relays didn't return, given longer. Null on a decrypt failure. A page
 *  that doesn't parse, or whose key doesn't match its d-tag, counts as not returned. `all`: enough relays said they were done — what is
 *  missing then is not there. Without it (a weak line: the hunt's G2) it may be there, unread; and so may the page that the list names where an older
 *  one came in, from a relay that missed the last (Batch 7: `list`, and when it was sent; a page goes out before its list): merged like any, and missing still. */
async function fetchPages(
  signer: NostrSigner, pubkey: string, relays: string[], keys: string[], opTimeoutMs: number, list: { at: number; pages: JournalManifest['pages'] },
): Promise<{ pages: Map<string, { page: JournalPage; at: number; alone: boolean | undefined; older: boolean }>; missing: string[]; all: boolean } | null> {
  const pages = new Map<string, { page: JournalPage; at: number; alone: boolean | undefined; older: boolean }>();
  let all = true;
  const notIn = () => keys.filter((k) => !pages.has(k) || (!all && pages.get(k)!.older));
  for (let attempt = 0; attempt < 2; attempt++) {
    const want = notIn();
    if (!want.length) break;
    const asked = await askRelays(relays, { kinds: [30078], authors: [pubkey], '#d': want.map(pageDTag) }, NO_ONE_EVENT, attempt ? LONGER_MS : undefined);
    all = saidEnough(asked, relays);
    for (const [dTag, event] of latestByDTag(asked.events)) {
      const key = dTag.slice(JOURNAL_V2_PREFIX.length);
      if (!dTag.startsWith(JOURNAL_V2_PREFIX) || !want.includes(key)) continue;
      const data = await decryptJson(signer, pubkey, event, opTimeoutMs);
      if (data === DECRYPT_FAILED) return null;
      const page = parsePage(data, key), at = event.created_at;
      if (page) pages.set(key, { page, at, alone: onOneAlone(asked, relays, event), older: at < list.at && await fingerprint(page) !== list.pages[key].h });
    }
  }
  return { pages, missing: notIn(), all };
}

/**
 * Would this device's next journal publish write anything? The same test the publish applies, page by page: a page
 * whose copy on the relays differs, a manifest that differs, a records:v1 bridge that differs. With no manifest on the
 * relays (records:v1 only — a journal from before 5b), v2 is first written when records:v1 no longer carries the
 * whole journal: a lazy migration, so a pull alone never writes a dozen pages.
 */
async function journalBehind(merged: RecordsState, mergedBuilt: BuiltJournal, known: JournalKnown, manifest: JournalManifest | null, v1: RecordsState | null): Promise<boolean> {
  const at = Date.now(), less = (one: RecordsState, other: RecordsState) => withoutOldNotes(one, other, at);   // (an old deletion's note that one of the two lacks is no reason to send)
  if (!manifest) return !v1 || normRecords(less(v1, merged)) !== normRecords(less(merged, v1));
  if (pagesToPublish(mergedBuilt, known.pages).some((p) => !waits(known, p.page.key))) return true;
  // …and the records:v1 bridge isn't one either (Batch 7): it goes with the next send. Where one device's journal fits in it and another's doesn't, each put it right after the other for good.
  const theirs = manifestAsRecords(manifest);
  return await fingerprint(manifestOf(relayListing(mergedBuilt, known.pages, known.unreadable), less(merged, theirs))) !== await fingerprint(manifestOf(manifest.pages, less(theirs, merged)));
}

/** `some` — of the relays alone: another did not answer · `none` — nothing found, and that is the relays' word: there is none · `look` — a send follows it (journalReadFirst) · `alone` — the list is on one relay alone (Batch 7). */
type Found = { v1?: RemoteEvent; manifest?: RemoteEvent; alone?: boolean; some?: boolean; none?: boolean; look?: true };

/**
 * 5b — read the journal from the relays and merge it in: records:v1 (a pre-5b app writes only that) and the v2
 * manifest, then the pages the manifest lists whose fingerprint differs from this device's page of that key — or, on
 * the session's first pull, every listed page (a full check: it also finds a page a relay has dropped). The parts
 * become one state (unionParts) and merge through mergeRecords once, unchanged — as records:v1 did before 5b. Then the
 * known state is reset to what the relays hold, and if this device's next publish would write anything, recordsDirty
 * is set and the repair queued (behind this pull, in the lane).
 * Returns ok:false ONLY on a decrypt failure. With no journal on the relays, nothing is merged or repaired — as
 * before 5b; the first write publishes it.
 */
export function pullJournal(
  signer: NostrSigner,
  pubkey: string,
  relays: string[],
  found: Found,
  opTimeoutMs: number,
): Promise<{ ok: boolean }> {
  const read = async (): Promise<{ ok: boolean }> => {
    const known = journalKnown(pubkey);
    const full = !known.fullCheckDone;
    let v1Data: unknown;
    let manifest: JournalManifest | null = null;
    if (found.v1) {
      v1Data = await decryptJson(signer, pubkey, found.v1, opTimeoutMs);
      if (v1Data === DECRYPT_FAILED) return { ok: false };
    }
    if (found.manifest) {
      const data = await decryptJson(signer, pubkey, found.manifest, opTimeoutMs);
      if (data === DECRYPT_FAILED) return { ok: false };
      manifest = parseManifest(data);
    }
    const v1 = v1Data !== undefined ? parseV1Records(v1Data) : null;
    const v1Kind = v1Data === undefined ? 'none' : isV1Stub(v1Data) ? 'stub' : 'full';
    if (!v1 && !manifest) {
      if (!found.none && !found.v1 && !found.manifest) return { ok: true };   // the hunt's B1 — no relay answered, or not all: that is no word that there is none
      known.pages.clear(); known.unreadable.clear(); known.unread.clear(); setMonthsNotIn([]); known.manifestH = null; known.v1 = null;
      known.seenAt = Math.max(known.seenAt, found.v1?.created_at ?? 0, found.manifest?.created_at ?? 0);   // an unreadable copy is still one to replace
      known.pulled = true; known.fullCheckDone = true;
      known.check = { at: Date.now(), full, listed: 0, fetched: 0, missing: [], manifest: false, v1: 'none' };
      return { ok: true };
    }

    const s = useStore.getState();
    const local: RecordsState = { entries: s.monthlyLog, deletions: s.deletedMonths, dayLog: s.dayLog, dayLogDeletions: s.deletedDayEvents };
    const localBuilt = await buildJournal(local);   // decides what to fetch: a page whose fingerprint matches is the relays' copy
    const keys = pagesToFetch(localBuilt, manifest, full);
    const fetched = new Map<string, JournalPage>(), alone = new Map<string, boolean | undefined>();
    let seenAt = Math.max(found.v1?.created_at ?? 0, found.manifest?.created_at ?? 0), all = true, missing: string[] = [];
    if (keys.length) {
      const got = await fetchPages(signer, pubkey, relays, keys, opTimeoutMs, { at: found.manifest!.created_at, pages: manifest!.pages });
      if (!got) return { ok: false };
      for (const [key, { page, at, alone: one }] of got.pages) { fetched.set(key, page); seenAt = Math.max(seenAt, at); alone.set(key, one); }
      ({ all, missing } = got);
    }
    const unread = new Set(all ? [] : missing.map(monthOfPage));

    // The relays' journal: records:v1, the manifest's tombstones, and every listed page — fetched, or this device's own
    // where the fingerprints match (the same content, so not fetched).
    const parts: RecordsState[] = v1 ? [v1] : [], there: JournalPage[] = [];
    if (manifest) {
      parts.push(manifestAsRecords(manifest));
      const mine = new Map(localBuilt.pages.map((p) => [p.page.key, p]));
      for (const [key, listing] of Object.entries(manifest.pages)) {
        const page = fetched.get(key) ?? (!missing.includes(key) && mine.get(key)?.h === listing.h ? mine.get(key)!.page : undefined);
        if (page) { parts.push(pageAsRecords(page)); there.push(page); }
      }
    }
    // Merge into the journal as it is NOW, not as it was before the fetch: the user may have written while this pull
    // waited on the relays, and a merge of the earlier copy would overwrite that write. No await from here to the apply.
    const cur = useStore.getState();
    const now: RecordsState = { entries: cur.monthlyLog, deletions: cur.deletedMonths, dayLog: cur.dayLog, dayLogDeletions: cur.deletedDayEvents };
    const merged = mergeRecords(now, unionParts(parts), { preferLocalOnTie: cur.recordsDirty, byContent: true }), news = normRecords(merged) !== normRecords(now);
    if (news) {
      useStore.getState().setMonthlyLog(merged.entries);   // verbatim — btcHeld is RECORDED per entry, never recomputed
      useStore.getState().setDeletedMonths(merged.deletions);
      useStore.getState().setDayLog(merged.dayLog);                       // folds the Seam-2 cbCollateralBtc derive (no setState / no deriveCbCollateral import here)
      useStore.getState().setDeletedDayEvents(merged.dayLogDeletions);
      if (cur.viewers?.length) cur.setViewerCopiesOwed(true);   // the hunt's D3 — a copy sent from here while it was unheard told them an older balance
      nostrLog('info', `records merged (${merged.entries.length} entries, ${merged.dayLog.length} day events)`);
    }

    // What the relays hold now: a fetched page at its own fingerprint, an unfetched one at its listing; a listed page
    // the relays didn't return is either republished from this device's copy or, if this device has none, carried. Of a
    // month that waits (`waits`) every page is carried, those that came in too: as the list has them.
    const mergedBuilt = await buildJournal(merged), sentHere = known.sent !== null && known.sent.h === await fingerprint(normRecords(merged));   // (sent from here, this very journal, and two took it: their word stands over what one shows)
    const mergedKeys = new Set(mergedBuilt.pages.map((p) => p.page.key));
    // An entry given a day in a month that waits: the page it was on came in, and waits with it. Sent without it, it left the entry on no relay; and
    // a device that still had it there put it back, this one took it off, and so on until that month was in.
    const itemsOn = (p: JournalPage) => [...p.dayLog.map((e) => e.id), ...p.entries.map((e) => e.month)];
    for (let was = 0; was < unread.size;) {
      was = unread.size;
      const waiting = new Set(mergedBuilt.pages.flatMap(({ page }) => (unread.has(monthOfPage(page.key)) ? itemsOn(page) : [])));
      for (const p of there) if (itemsOn(p).some((item) => waiting.has(item))) unread.add(monthOfPage(p.key));
    }
    for (const { h } of known.pages.values()) known.had.add(h);
    known.pages = new Map();
    known.unreadable = new Map();
    known.unread = unread;
    for (const e of [found.v1, found.manifest]) if (e?.id) known.taken.add(e.id);
    for (const [key, listing] of Object.entries(manifest?.pages ?? {})) {
      const page = fetched.get(key);
      if (waits(known, key)) known.unreadable.set(key, listing);
      else if (page) { const h = await fingerprint(page); known.pages.set(key, { n: pageItemCount(page), h }); seenOn(known, key, h, sentHere ? false : alone.get(key)); }
      else if (!missing.includes(key)) known.pages.set(key, listing);
      else if (!mergedKeys.has(key)) known.unreadable.set(key, listing);
    }
    known.manifestH = manifest ? await fingerprint(manifest) : null;
    if (known.manifestH) seenOn(known, JOURNAL_LIST, known.manifestH, sentHere ? false : found.alone);
    known.v1 = v1Kind === 'none' ? null : v1Kind === 'stub' ? 'stub' : await fingerprint(normRecords(v1!));
    known.seenAt = Math.max(known.seenAt, seenAt);   // the floor for this device's next journal publish
    known.pulled = true;
    if (full) known.fullCheckDone = true;
    known.check = {
      at: Date.now(), full, listed: manifest ? Object.keys(manifest.pages).length : 0, fetched: fetched.size, missing,
      manifest: !!manifest, v1: v1Kind,
    };
    if (missing.length) nostrLog('warn', `journal: ${missing.length} listed page(s) ${unread.size ? 'not in yet' : 'not on the relays'}: ${missing.join(', ')}`);
    // Said on the screen (Batch 7) once it is not asked for again at once, below; and only of a page that this device hasn't held as the list has it since it was opened, nor read, nor sent: one
    // that it has lacks nothing (what differs by now is its own entry, unsent).
    for (const p of localBuilt.pages) if (p.h === manifest?.pages[p.page.key]?.h) heldHere.add(p.h);
    if (!unread.size || !news) setMonthsNotIn(all ? [] : missing.filter((k) => !known.had.has(manifest!.pages[k].h) && !heldHere.has(manifest!.pages[k].h)).map(monthOfPage));
    if (unread.size) scheduleJournalPull(news ? 0 : NOT_IN_AGAIN_MS);   // the hunt's G1 — a weak line brought some: the rest are asked for at once. (Nothing new in it: in a while — the screen says they are awaited.)

    // …but not the very journal that was sent minutes ago and taken, where a relay did not answer: the one that does may keep an old one for good.
    const justSent = found.some && sentHere && Math.abs(Date.now() - known.sent!.at) < SENT_STANDS_MS;
    if (!found.look && !justSent && await journalBehind(merged, mergedBuilt, known, manifest, v1)) {
      useStore.getState().setRecordsDirty(true);   // the relays lack something this device holds → publish needed
      void publishRecordsNowImmediate();           // repair NOW, queued behind this pull (a success clears recordsDirty; the next pull finds nothing behind, so no loop)
    }
    if (!found.look && known.alone.size) void sendAloneAgain();   // (behind that, in the lane)
    useStore.getState().setLastRecordsSyncAt(Math.max(found.v1?.created_at ?? 0, found.manifest?.created_at ?? 0));   // when, for Settings and DevPanel; and the balances are looked at once more, for what was dated ahead (Batch 3)
    return { ok: true };
  };
  return found.look ? read() : inJournalLane(read);
}

/** The hunt's B1 — right before the journal goes out (`journalReadFirst`, in the lane): its list alone, and nothing opened where nothing is new. */
setJournalRead(async () => {
  const { nostrSigner: signer, nostrPubkey: pubkey, nostrRelays, nostrSigningMethod } = useStore.getState();
  if (!signer || !pubkey) return false;
  const relays = nostrRelays.length ? nostrRelays : FALLBACK_RELAYS, question = { kinds: [30078], authors: [pubkey], '#d': [RECORDS_DTAG, JOURNAL_MANIFEST_DTAG] };
  const known = journalKnown(pubkey);
  let asked = await askRelays(relays, question, JOURNAL_MANIFEST_DTAG, undefined, answeredLook(known, relays) ?? answeredLast(relays));   // one that hung isn't waited for again so soon…
  if (asked.reached && !saidEnough(asked, relays)) asked = await askRelays(relays, question, JOURNAL_MANIFEST_DTAG, LONGER_MS);   // …but here: every one of them is given the time
  known.heard = { of: String(relays), by: relays.filter((r) => !asked.silent.includes(r)), at: Date.now() };
  if (!saidEnough(asked, relays)) return false;
  const latest = latestByDTag(asked.events), v1 = latest.get(RECORDS_DTAG), manifest = latest.get(JOURNAL_MANIFEST_DTAG);
  const had = (e?: RemoteEvent) => !e || (e.id !== undefined && (known.taken.has(e.id) || e.id === ownLatestEventId(dTagOf(e)!)));
  if (known.pulled && !known.unread.size && had(v1) && had(manifest)) return true;
  return (await pullJournal(signer, pubkey, relays, { v1, manifest, alone: onOneAlone(asked, relays, manifest), none: true, look: true }, signerOpTimeout(nostrSigningMethod))).ok;
});

/** 5b — the live sub's journal pull: what the relays hold now, read as one unit. False on a decrypt failure (the caller's
 *  Reconnect); a no-op while Reconnect is up, for a viewer, or for an unverified generated key. */
export async function pullJournalNow(): Promise<boolean> {
  const s = useStore.getState();
  if (!s.nostrSigner?.nip44 || !s.nostrPubkey || s.nostrReconnectNeeded || s.viewerMode || !isBackupGateSatisfied(s)) return false;
  const relays = s.nostrRelays.length ? s.nostrRelays : FALLBACK_RELAYS;
  const asked = await askRelays(relays, { kinds: [30078], authors: [s.nostrPubkey], '#d': [RECORDS_DTAG, JOURNAL_MANIFEST_DTAG] }, JOURNAL_MANIFEST_DTAG);
  const latest = latestByDTag(asked.events), manifest = latest.get(JOURNAL_MANIFEST_DTAG);
  const r = await pullJournal(s.nostrSigner, s.nostrPubkey, relays, { v1: latest.get(RECORDS_DTAG), manifest, alone: onOneAlone(asked, relays, manifest), some: asked.silent.length > 0 }, signerOpTimeout(s.nostrSigningMethod));
  if (!r.ok) useStore.getState().setNostrReconnectNeeded(true);
  return r.ok;
}

/** Batch 7 — a month that is not in yet is asked for again this often, while the app is in front (its return there syncs anyway). */
const NOT_IN_AGAIN_MS = 2 * 60_000;
const away = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
let journalPullTimer: ReturnType<typeof setTimeout> | null = null;
/** 5b — debounce the live sub's journal pulls: one device's publish arrives as a manifest and a records:v1 event, and
 *  a burst of edits as several — one pull reads them all. */
export function scheduleJournalPull(delayMs = 1500): void {
  if (journalPullTimer) clearTimeout(journalPullTimer);
  journalPullTimer = setTimeout(() => {
    journalPullTimer = null;
    const awaited = peekJournalKnown().unread.size > 0;
    if (awaited) scheduleJournalPull(NOT_IN_AGAIN_MS);   // the next question is set before this one is asked: one that no relay answers isn't the last
    if (delayMs < NOT_IN_AGAIN_MS || (awaited && !away())) void pullJournalNow();
  }, delayMs);
}
