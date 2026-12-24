// syncSlice (Phase 1c) — session/auth + sync flags + the plan/prefs emit layer + the two whitelist appliers +
// applyPlanBackup. The remotePlanFoundResolved latch lives here (its only consumer). Phase 4e retired the settings:v1
// bridge's half of this slice (its publisher, dirty flag, sync clock, fallback stamp and hydrateSettings' guard class).
import type { StoreState, StoreSet, StoreGet } from '../types';
import type { PlanEvent, PlanField } from '../../lib/planEvents/types';
import { deriveCbCollateral, deriveReadingAnchors, deriveStrikeCollateral } from '../../simulation/logUtils';
import { APPLY_FIELDS, PLAN_EVENT_FIELDS, PREFS_FIELDS, VIEWER_SETTINGS_FIELDS } from '../settingsFields';
import { nextPlanEventTs, makePlanEventId } from '../../lib/planEvents/genesis';
import { compactPlanEvents } from '../../lib/planEvents/compact';
import { getDeviceTag } from '../../lib/nostr/deviceTag';
import { refuseWithoutPlan } from '../../lib/nostr/planLoad';
import { pullLanding } from '../../lib/nostr/pullGate';
import { peekJournalKnown } from '../../lib/nostr/journalState';
import { unionPlanEvents } from '../../lib/planEvents/fold';
import { kickRecordsPublish } from '../bootstrap';
import { incomingSetting } from '../../lib/venueColors';
import { BY_HAND_MS, lastWord, latestReading, newerDate, planRestore, restsOnReading, sameSetting, saidAt, typedSince, unitOf, type RestorePlan } from '../../lib/backup/restorePlan';
import { monthOf } from '../dailyRouting';

// BL15 — a setting arriving from elsewhere (a prefs object, a trusted snapshot, a backup) lands by ONE rule,
// lib/venueColors' incomingSetting: the venue colours only as a plain object, as it is; every other field as it is.
const incoming = incomingSetting;

// Phase 4c — the highest ts in the plan log (0 when empty). emitPlanSets/applyPlanBackup stamp
// nextPlanEventTs(maxTs) so a single action's events share ONE ts (AsOf pairs never tear) + the log
// keeps a strict per-device monotonic order.
const maxPlanTs = (evs: PlanEvent[]) => evs.reduce((m, e) => (e.ts > m ? e.ts : m), 0);

// Said just past this log's last word on each — no later, so that a newer figure another device entered still wins.
const justPast = (units: readonly string[]): Record<string, number> => Object.fromEntries(units.map((unit) => [unit, 0]));

// The three figures a balance reading sets.
const BALANCES = ['advisorActualBlocBalance', 'cbLoanBalance', 'cbLiquidationPrice'] as const;

// One action's plan events. Each is this device's newest word, all at one ts — but for a DATED FIGURE a restore writes
// (v1.7): `said` names its unit and the time the figure goes out with (restorePlan's R4, across devices), and the pair is
// stamped with that — past this device's own last word on it, so this log folds to what is written. A newer figure
// another device entered, not pulled here yet, then still wins when it arrives. One mark ends every id of the action:
// two devices can stamp a pair the same (each just past the same last word), the fold breaks a tie by id, and a figure
// must not come from one device's restore with its date from the other's.
function stampedEvents(log: PlanEvent[], pairs: [PlanField, unknown][], said: Record<string, number> = {}): PlanEvent[] {
  const ts = nextPlanEventTs(maxPlanTs(log));
  const device = getDeviceTag(), mark = Math.random();
  return pairs.map(([field, value]) => {
    const unit = unitOf(field);
    const at = unit in said ? Math.max(said[unit], lastWord(log, unit) + 1) : ts;
    return { id: makePlanEventId(field, at, () => mark), ts: at, device, kind: 'set', field, value };
  });
}

// Restore (v1.9, v1.10) — RESTORED, THEN SYNCED. A restore works by the journal and the words THIS device holds. The rest
// comes with the next sync: a reading a balance was taken from may have been deleted or corrected elsewhere, or gone past;
// and a reading the restore added, or brought back, meets what the others had said without it — the balance its deletion had
// set, say, which comes later than the reading's own (a device sends its journal at once and its plan 2 s on, and may be
// closed in between) and would win. So once the journal has come in, each of the three balances is settled again by the
// restore's own two rules (restorePlan's R4 and R4b), where the word that stands was said no later than the restore
// (`restoreFollows.at`):
//  · WHOSE — the one the restore left here (`left`), where it still stands: whose word it is doesn't matter, for the relays
//    may hold the backup's device's own, with the very same time. Or where another has come in over it: the restore's again,
//    where it is for a later day, or of the same day and said later — if it is sure to have stood in the backup (`stands`),
//    and the reading it rested on is there. Else the one that came in.
//  · THEN THE JOURNAL'S OWN RULE (`deriveReadingAnchors`): the newest reading's, unless it was typed for that reading's day
//    after it, or is for a later one. One the restore left on a reading (`rested`) is asked afresh, whatever day it is for:
//    its own reading may be gone — and with none left to go back to, the others' last word stands over the backup's, as in R4b.
// So a new phone ends the same whether its backup goes on before the first sync or after it. Never one said since, by anyone;
// nor the balance an Undo has put back here, on purpose; nor another phone's ANSWER — one of the same day, stamped within a
// second of this one's: two whose journals can't meet (a page that one of them can't read) would answer each other at every
// sync, for good. These are the pairs the rules set now; none on a device nothing was restored on.
// ⚠ `logUtils.ts` says of the rule: never on the sync path. That stands for a plan nothing was restored on; this is a
// restore's own work, a part of which had to wait.
type Follows = NonNullable<StoreState['restoreFollows']>;
type Balance = (typeof BALANCES)[number];
const pairIn = (s: unknown, figure: string): [unknown, unknown] => { const read = s as Record<string, unknown>; return [read[figure], read[`${figure}AsOf`]]; };
const rests = (s: StoreState, figure: Balance): boolean => restsOnReading(s.dayLog, figure, ...pairIn(s, figure));
// What a restore leaves behind it. `s` — the store as it left it; `was` — an earlier restore's record, while it is this
// plan's; then the plan it was made by. Of each balance: when it was said (by the backup's device, where it is the backup's),
// and whether it rested on a reading — as the restore left it, in the backup, or as an earlier restore left it, where it is
// still the same: its reading may be gone by now, and no other had a figure to give.
const followsFrom = (s: StoreState, was: Follows | null, { there, heard }: Pick<RestorePlan, 'there' | 'heard'> = { there: {}, heard: 0 }): Follows => ({
  pubkey: s.nostrPubkey, at: nextPlanEventTs(maxPlanTs(s.planEvents)), heard: Math.max(heard, was?.heard ?? 0),
  left: Object.fromEntries(BALANCES.map((figure) => {
    const pair = pairIn(s, figure), earlier = sameSetting(was?.left[figure]?.pair, pair) ? was!.left[figure] : undefined;
    return [figure, { pair, said: Math.max(there[figure]?.said ?? 0, earlier?.said ?? 0, lastWord(s.planEvents, figure)),
      rested: rests(s, figure) || there[figure]?.rested === true || earlier?.rested === true,
      stands: there[figure]?.stands === true || earlier?.stands === true }];
  })),
});
// The record, while it is this plan's: void under another key, as the Undo's is. (One made before this device had a key stands.)
const followsOf = (s: StoreState): Follows | null => (s.restoreFollows !== null && [null, s.nostrPubkey].includes(s.restoreFollows.pubkey) ? s.restoreFollows : null);
function owedToJournal(s: StoreState): [PlanField, unknown][] {
  const follows = followsOf(s), owed: [PlanField, unknown][] = [];
  if (follows === null) return owed;
  const newest = latestReading(s.dayLog);
  for (const figure of BALANCES) {
    const word = unionPlanEvents(s.planEvents.filter((e) => e.field === figure), []).pop();   // the one that stands: the fold's own order
    if (word === undefined || word.ts >= follows.at) continue;
    const here = pairIn(s, figure), left = follows.left[figure], asLeft = sameSetting(left?.pair, here);
    if (!asLeft && word.device === getDeviceTag()) continue;   // the Undo's: it stays until the journal's next action, as the card says
    // R4 again, now the others' words are in.
    const later = left?.stands === true && (newerDate(left.pair[1], here[1]) || (left.pair[1] === here[1] && left.said > word.ts)) && (!left.rested || restsOnReading(s.dayLog, figure, ...left.pair));
    const [pair, said] = asLeft ? [left!.pair, Math.max(left!.said, word.ts)] : later ? [left.pair, left.said] : [here, word.ts];   // (the same balance may have been said again since)
    const afresh = asLeft && left!.rested;
    const answer = left !== undefined && pair === here && left.pair[1] === here[1] && said >= left.said && said <= left.said + BY_HAND_MS;
    let wanted = pair;
    if (afresh || !(answer || typedSince(newest, s.dayLog, figure, ...pair, said))) {
      try {
        const moves = deriveReadingAnchors(s.dayLog, { ...s, [figure]: pair[0], [`${figure}AsOf`]: afresh ? null : pair[1] });
        if (figure in moves) wanted = pairIn(moves, figure);
      } catch { return []; }   // a journal the rule can't read: it must not stop a sync
    }
    // The backup's own (`stands`), its reading gone and none left to go back to: the others' last word that its device had not heard
    // of stands, as in R4b. Not over a reading that IS left: that word may be of a deleted reading too, left showing there. And
    // not over one this device had itself, which the restore kept: it was said over what the others had.
    if (afresh && left!.stands && wanted === pair && !restsOnReading(s.dayLog, figure, ...pair)) {
      const others = unionPlanEvents(s.planEvents.filter((e) => unitOf(e.field) === figure && e.device !== getDeviceTag() && e.ts > follows.heard), []);
      const other = [figure, `${figure}AsOf`].map((field) => others.filter((e) => e.field === field).pop()?.value) as [unknown, unknown];
      if (typeof other[1] === 'string') wanted = other;
    }
    if (!sameSetting(wanted, here)) owed.push([figure, wanted[0]], [`${figure}AsOf` as PlanField, wanted[1]]);
  }
  return owed;
}
// ⚠ …and only once the JOURNAL has been read since the plan last came in: a sync applies the plan first, and the balance of a
// reading deleted again meanwhile would go out — for good, where no reading that is left has one to go back to.
let planCameAt = 0;   // when a plan word last came in, this session
const journalIsIn = () => (peekJournalKnown().check?.at ?? -1) >= planCameAt;
// Said just past the word it answers, and followed in turn: two devices with one journal say the same, so it ends.
function followJournal(set: StoreSet, get: StoreGet): void {
  const owed = journalIsIn() ? owedToJournal(get()) : [];
  if (owed.length === 0) return;
  const moved = [...new Set(owed.map(([field]) => unitOf(field)))] as Balance[];
  get().emitPlanSets(owed, justPast(moved));
  const now = get(), follows = now.restoreFollows!;
  const left = Object.fromEntries(moved.map((figure) => {
    return [figure, { pair: pairIn(now, figure), said: lastWord(now.planEvents, figure), rested: rests(now, figure), stands: follows.left[figure]?.stands === true }];
  }));
  set({ restoreFollows: { ...follows, at: Math.max(follows.at, ...moved.map((figure) => left[figure].said + 1)), left: { ...follows.left, ...left } } });   // the answer is said no later than it, too
}

// R2b-2 — the remotePlanFound SESSION LATCH. Module-scoped (resets on every boot). Its only consumer is
// recordRemotePlanFound below. See the interface doc for why a latch (a dismissed notice must not re-open).
let remotePlanFoundResolved = false;

type SyncSlice = Pick<StoreState,
  | 'isAuthenticated' | 'setIsAuthenticated' | 'nostrSigner' | 'setNostrSigner' | 'nostrSyncing'
  | 'setNostrSyncing' | 'initialSettingsPullDone' | 'setInitialSettingsPullDone' | 'remotePlanFound' | 'setRemotePlanFound'
  | 'recordRemotePlanFound' | 'backupNagDismissed' | 'dismissBackupNag' | 'nostrReconnectNeeded' | 'setNostrReconnectNeeded'
  | 'lastRecordsSyncAt' | 'setLastRecordsSyncAt' | 'recordsDirty'
  | 'setRecordsDirty' | 'deletedMonths' | 'setDeletedMonths' | 'deletedDayEvents'
  | 'setDeletedDayEvents' | 'hydratePrefs' | 'applyViewerSettings' | 'applyPlanBackup'
  | 'restoreUndo' | 'undoRestore' | 'dismissRestoreUndo' | 'restoreFollows'
  | 'planEvents' | 'setPlanEvents' | 'planDirty' | 'setPlanDirty' | 'lastPlanEventsSyncAt' | 'setLastPlanEventsSyncAt'
  | 'planLoaded' | 'setPlanLoaded' | 'prefsDirty' | 'setPrefsDirty' | 'lastPrefsSyncAt' | 'setLastPrefsSyncAt' | 'emitPlanSets' | 'applyPlanFold' | 'emitPrefs'
>;

export const createSyncSlice = (set: StoreSet, get: StoreGet): SyncSlice => ({
  isAuthenticated:    false,
  setIsAuthenticated: (v) => set({ isAuthenticated: v }),

  nostrSigner:    null,
  setNostrSigner: (v) => set({ nostrSigner: v }),

  nostrSyncing:    false,
  setNostrSyncing: (v) => set({ nostrSyncing: v }),
  initialSettingsPullDone:    false,   // session-transient — reset each boot (never persisted/synced)
  setInitialSettingsPullDone: (v) => set({ initialSettingsPullDone: v }),
  // R2b-2 — see the interface doc + the remotePlanFoundResolved latch above.
  remotePlanFound:    null,   // session-transient — not yet determined
  setRemotePlanFound: (v) => set({ remotePlanFound: v }),   // Dismiss (→ null); deliberately does NOT unlatch
  recordRemotePlanFound: (v) => {
    if (remotePlanFoundResolved) return;   // exactly once per session — a dismissed notice can't be re-opened
    remotePlanFoundResolved = true;
    set({ remotePlanFound: v });
  },
  // R2c-2 — session-transient nag dismissal (no latch needed — single writer; see the interface doc).
  backupNagDismissed: false,
  dismissBackupNag:   () => set({ backupNagDismissed: true }),
  nostrReconnectNeeded:    false,
  setNostrReconnectNeeded: (v) => set({ nostrReconnectNeeded: v }),

  lastRecordsSyncAt: null,
  // The last step of a journal pull — so the balances a restore left on a reading follow it here (followJournal). Of a
  // journal publish too, and one can end while a sync stands between the plan and the journal — hence journalIsIn.
  setLastRecordsSyncAt: (ts) => { set({ lastRecordsSyncAt: ts }); followJournal(set, get); },
  restoreFollows: null,
  recordsDirty: false,
  setRecordsDirty: (v) => set({ recordsDirty: v }),
  deletedMonths: {},
  setDeletedMonths: (v) => set({ deletedMonths: v }),
  deletedDayEvents: {},
  setDeletedDayEvents: (v) => set({ deletedDayEvents: v }),   // P3 — raw, non-emitting (mirrors setDeletedMonths)

  // Phase 4c — plan-events channel state + emit layer. All device-local persisted (ride ...rest).
  planEvents: [],
  setPlanEvents: (v) => set({ planEvents: v }),
  planDirty: false,
  setPlanDirty: (v) => set({ planDirty: v }),
  lastPlanEventsSyncAt: null,
  setLastPlanEventsSyncAt: (ts) => set({ lastPlanEventsSyncAt: ts }),
  planLoaded: false,   // 5c — a fresh store holds no plan yet (see StoreState.planLoaded)
  setPlanLoaded: (v) => set({ planLoaded: v }),
  prefsDirty: false,
  setPrefsDirty: (v) => set({ prefsDirty: v }),
  lastPrefsSyncAt: null,
  setLastPrefsSyncAt: (ts) => set({ lastPrefsSyncAt: ts }),

  // THE emit action — the sole writer of plan fields. ONE atomic set: the scalar field writes (parity with
  // the fold) + the appended events (all sharing ONE ts, so an AsOf pair can never tear) + planDirty. Then a
  // dynamic-import kick of the 2s debounce. Auth-UNGATED: a pre-auth
  // edit is legitimate local intent that just accumulates events; publishing is fully gated in the engine
  // (publishPlanEventsNow requires auth + backup gate + initialSettingsPullDone), so §6's structural
  // no-seed-clobber holds without an auth guard here. 5c: a signed-in device whose plan didn't load is the exception
  // — its first pull completed without the plan — so the plan-load guard below refuses its edits.
  // 5a — the log is compacted as it grows, so a slider drag leaves one event per field (the burst rule) and the
  // history stays inside the budget on every device, even one that never publishes. The new events are the latest
  // for their fields, so compaction keeps them; it never moves the max ts, so the next emit's ts still advances.
  // v1.7 — `said` is the restore's Undo's alone (stampedEvents): an edit is said now.
  emitPlanSets: (pairs, said) => {
    // 5c — no plan edit before this device holds the plan (planLoad's RULE). An edit made over the seed plan is the newest
    // event for its field, so once the relays' plan loads it would win over it — and several editors save fields the
    // person never touched (a form prefilled from the seed, a whole roster or relay list built on the seed's). The one
    // exception is the key-custody stamp: it attests the key, not the plan, it is a one-way latch (any stamp reads the
    // same), and the backup gate it opens is what lets a generated key's device pull its plan at all.
    if (!pairs.every(([field]) => field === 'backupVerifiedAt') && refuseWithoutPlan(get(), 'plan edit')) return;
    const cur = get();
    set({ ...Object.fromEntries(pairs), planEvents: compactPlanEvents([...cur.planEvents, ...stampedEvents(cur.planEvents, pairs, said)], Date.now()), planDirty: true });
    void import('../../lib/nostr/syncEngine').then((m) => m.schedulePlanPublish());
  },
  // Pull-side derived-scalar apply — raw set, NO event, NO dirty (the fold result lands in state).
  applyPlanFold: (folded) => {
    planCameAt = Date.now();
    set(folded);
    // Restore (v1.9) — a word that came alone (live: no sync behind it to read the journal next) on a balance that follows the
    // journal: the journal is read, and the pull's end answers (followJournal). In a sync it is read next anyway.
    if (!pullLanding() && owedToJournal(get()).length > 0) void import('../../lib/nostr/sync').then((m) => m.scheduleJournalPull());
  },
  // Prefs channel (whole-object LWW, device-taste) — set + prefsDirty + kick the prefs debounce.
  emitPrefs: (patch) => {
    set({ ...patch, prefsDirty: true });
    void import('../../lib/nostr/syncEngine').then((m) => m.schedulePrefsPublish());
  },

  // Phase 4e — the retired hydrateSettings (SETTINGS_FIELDS whitelist + the whole-object-LWW skip-guards for relays,
  // the roster and the backupVerifiedAt latch) splits into two narrower appliers. The guards retire with the channel
  // they defended: on the plan channel absent-vs-empty-vs-set is first-class in the fold, the teardown clear of
  // backupVerifiedAt is RAW (no null event exists), and a seed device publishes nothing before its first pull.
  //
  // hydratePrefs — the prefs:v1 apply. PREFS_FIELDS only: a foreign key in a prefs object can never land a plan scalar
  // without its event (which would read as parity DIVERGED).
  hydratePrefs: (data) => {
    const update: Record<string, unknown> = {};
    for (const field of PREFS_FIELDS) {
      const v = field in data ? incoming(field, data[field]) : undefined;
      if (v !== undefined) update[field] = v;
    }
    set(update as Partial<StoreState>);
  },
  // applyViewerSettings — a TRUSTED viewer snapshot's settings. VIEWER_SETTINGS_FIELDS only (SETTINGS_FIELDS minus the
  // five the owner strips), so a snapshot can never write the viewer's own relays, roster or gate stamp.
  applyViewerSettings: (data) => {
    const update: Record<string, unknown> = {};
    for (const field of VIEWER_SETTINGS_FIELDS) {
      const v = field in data ? incoming(field, data[field]) : undefined;
      if (v !== undefined) update[field] = v;
    }
    set(update as Partial<StoreState>);
  },

  // Restore (BL74, call 1; spec `pbloc-spec-restore-v1`) — a validated backup applied in ONE atomic set(). What it does
  // is worked out by lib/backup/restorePlan's planRestore (PURE — its header has the rules R1–R5; the Restore screen's
  // preview reads the same function), on the state as it is at this call:
  //  (a) 4c: the settings (the APPLY_FIELDS the file carries; a dated figure this device's where its date is the newer —
  //      R4; a device in use keeps its prefs — R3) become plan-field scalar writes + appended plan EVENTS in the SAME commit
  //      (this mirrors emitPlanSets but stays FUSED for atomicity — a restore must not tear). The events share ONE ts,
  //      but for the dated figures: each pair goes out with a time of its own (stampedEvents, v1.7; restorePlan's R4), one
  //      ts for the figure and its date. The prefs keys are scalar-only and flip prefsDirty. Transport fields
  //      + backupVerifiedAt are APPLY_FIELDS-excluded by construction; keyProvenance is never in the payload. ⚠ The
  //      stamp attests KEY custody, not plan data — a backup restores a plan onto whatever key the device holds;
  //      importing must NOT open the R2a-1 gate for an un-backed-up key.
  //  (b) the journal: the backup's ADDED to this device's (R1, R2) — nothing this device holds is removed. On a device
  //      with no journal that is the backup's, as a pull's merge would hold it (per-entry btcHeld is historical ledger,
  //      carried verbatim — current Strike collateral comes from (c)).
  //  (c) the cbCollateralBtc/strikeCollateralBtc derived caches folded from the MERGED dayLog in the SAME commit (the
  //      setDayLog discipline — dayLog ⇒ caches stays structural). No month is re-rolled (restorePlan's ⚠).
  //  (d) planDirty/recordsDirty (+ prefsDirty) + planLoaded (5c). Every plan field the restore writes is an event with
  //      a fresh ts, changed or not: the backup's settings win the fold, as before — a dated figure wins only over an
  //      older one (v1.7). ⚠ THE FIRST-PULL GATE IS NOT
  //      FORCED OPEN (BL75; it was, until v1.2, "to let the publishes proceed at once"): it stays open only where this
  //      session's pull is done AND the device had loaded its plan — else it is re-armed, so the restore's publishes
  //      wait for a pull that reads the relays first (the next sync — useNostrSync's dirty retry, whose first try is
  //      5 s on while the app is open; this slice cannot start one: syncNow needs the hook's `nostr`). Forced
  //      open, a device that had not read the relays' plan replaced it with a log that holds no sharing roster (a
  //      backup never carries one): the viewers, the relay list and the next viewer slot were gone from the relays,
  //      and the next viewer added got slot 0's key again (measured by Claude Code in four starts and here in one).
  //  (e) the Undo record (R5): the units of settings this restore changed — only on a device in use (else there is
  //      nothing to go back to) that is not a signed-in device without its plan, and replacing any earlier record.
  //  (f) REFUSED, nothing written, where planRestore counts anything this device holds as lost (`counts.lost` — 0 for
  //      every journal the app can write): the promise "nothing is removed" is checked, not assumed. And where the
  //      backup holds an entry the journal can't read (`counts.unreadable` — a figure it does arithmetic on is not a
  //      number): it would throw in the journal's own rule, or break the Journal's own screen with no way to take it out.
  //  (g) `bringBack` (BL75, the owner's call): AFTER the commit, each entry that stays deleted (`deletedHere`) is put
  //      back by the journal's own undo of a delete — stamped past its note, so every device keeps it; its month
  //      re-rolled and reopened as that action always does. Off unless the owner asks. The counts then say what it
  //      did: `revived`, the entries back in the journal; `reopened`, the signed-off months it opened again;
  //      `staleMonths` (and `staleDeleted`) less the months it rolled — their totals count every entry again; the
  //      months still deleted (`months.stayDeleted`, recounted: a month it rolled is back); and `revivedMoved`, the
  //      balances its readings set again. An error inside it does not undo the commit: `bringBackStopped` (v1.5). ⚠ The
  //      journal stamps the balances a reading sets as said now; here they are a restore's, so they are stamped again
  //      before anything is sent, with when they were true (v1.7).
  //  (h) the three balances are settled again once the rest of the words and the journal have come in (v1.9, v1.10; followJournal).
  applyPlanBackup: (backup, opts) => {
    const cur = get();
    const plan = planRestore(cur, backup);
    if (plan.counts.lost > 0 || plan.counts.unreadable > 0) return plan.counts;   // (f)
    const { dayLog } = plan.records;
    const pairs: [PlanField, unknown][] = [];
    let anyPref = false;
    for (const [k, v] of Object.entries(plan.settings)) {
      if ((PLAN_EVENT_FIELDS as readonly string[]).includes(k)) pairs.push([k as PlanField, v]);
      else anyPref = true;                                                     // one of the 5 PREFS_FIELDS
    }
    const newEvents = stampedEvents(cur.planEvents, pairs, plan.said);
    const update: Partial<StoreState> = {
      monthlyLog: plan.records.entries,
      deletedMonths: plan.records.deletions,
      dayLog,
      deletedDayEvents: plan.records.dayLogDeletions,
      cbCollateralBtc: deriveCbCollateral(dayLog, cur.cbCollateralBtc),
      strikeCollateralBtc: deriveStrikeCollateral(dayLog, cur.strikeCollateralBtc),
      ...plan.settings,                                                        // scalar writes (parity with the events)
      planEvents: [...cur.planEvents, ...newEvents],
      planDirty: true,
      ...(anyPref ? { prefsDirty: true } : {}),
      recordsDirty: true,
      initialSettingsPullDone: cur.initialSettingsPullDone && cur.planLoaded,   // (d) — never forced open
      planLoaded: true,   // 5c — a restored backup is this device's plan: it may write and publish (planMissing)
      // The Undo's record, where planRestore says one is left (`undoable`: a device in use, never a signed-in one that
      // had not loaded its plan) — the word the screen's promise of an Undo was made on.
      restoreUndo: plan.counts.undoable
        ? { at: Date.now(), exportedAt: backup.exportedAt, pubkey: cur.nostrPubkey, units: plan.undo }
        : null,
    };
    update.restoreFollows = followsFrom({ ...cur, ...update }, followsOf(cur), plan);   // (h) — what an earlier restore left is followed on
    set(update);   // ONE atomic commit — no intermediate render between the old and new plan
    let revived = 0;
    let reopened: number[] = [];
    let staleMonths = plan.counts.staleMonths;
    let staleDeleted = plan.counts.staleDeleted;
    let months = plan.counts.months;
    let revivedMoved = 0;
    let bringBackStopped = false;
    if (opts?.bringBack && plan.deletedHere.length > 0) {   // (g)
      const signed = new Set(get().monthlyLog.filter((m) => m.confirmed).map((m) => m.month));
      const balances = (s: StoreState) => BALANCES.map((figure) => s[figure]);
      const were = balances(get());
      // The log as the commit left it. This device's last word on a balance is read HERE: the journal's own undo writes
      // over it and compacts the log, which drops an outdated word past 90 days or the log's budget — while another device
      // may still hold it (v1.8).
      const held = get().planEvents, committed = new Set(held.map((e) => e.id));
      // An error here comes AFTER the commit: the restore stands, so the screen must not say it failed. What came back
      // is counted below, off the journal; the last step says the rest did not (`bringBackStopped`).
      try { for (const e of plan.deletedHere) get().undoDayEventDeletion(e); }
      catch { bringBackStopped = true; }
      const s = get();
      const since = s.planEvents.filter((e) => !committed.has(e.id));
      const again = BALANCES.filter((figure) => since.some((e) => unitOf(e.field) === figure));
      if (again.length > 0) {
        const log = [...held, ...since.filter((e) => !(again as readonly string[]).includes(unitOf(e.field)))];
        const sets = again.flatMap((figure): [PlanField, unknown][] => [[figure, s[figure]], [`${figure}AsOf`, s[`${figure}AsOf`]]]);
        const said = Object.fromEntries(again.map((figure) => [figure, Math.min(saidAt(s[`${figure}AsOf`]), Date.now())]));
        set({ planEvents: compactPlanEvents([...log, ...stampedEvents(log, sets, said)], Date.now()) });
      }
      set({ restoreFollows: followsFrom(get(), followsOf(get())) });   // (h)
      const after = get();
      const inJournal = new Set(after.dayLog.map((d) => d.id));
      const back = plan.deletedHere.filter((e) => inJournal.has(e.id));
      revived = back.length;
      const stillSigned = new Set(after.monthlyLog.filter((m) => m.confirmed).map((m) => m.month));
      reopened = [...signed].filter((m) => !stillSigned.has(m)).sort((a, b) => a - b);
      // Where it stopped, the last entry back may be in the journal with its month NOT rolled (the journal's undo sets
      // the entry first, then re-anchors and re-rolls): that one is not counted as rolled, and its month is named as
      // one whose totals may lag — a word too many where it had been rolled, never a word too few.
      const unsure = bringBackStopped ? back[back.length - 1] : undefined;
      const rolled = new Set(back.filter((e) => e !== unsure).map((e) => monthOf(get, e)).filter((m): m is number => m !== null));
      staleMonths = staleMonths.filter((m) => !rolled.has(m));
      staleDeleted = staleDeleted.filter((m) => !rolled.has(m));
      // A month the bring-back rolled again is no longer deleted (its note is lifted): the count says what is true now.
      const stillDeleted = (m: number): boolean => m in after.deletedMonths && !after.monthlyLog.some((x) => x.month === m);
      months = { ...months, stayDeleted: plan.deletedMonthsHere.filter(stillDeleted).length };
      const lagging = unsure ? monthOf(get, unsure) : null;
      if (lagging !== null) {
        if (!staleMonths.includes(lagging)) staleMonths = [...staleMonths, lagging].sort((a, b) => a - b);
        if (stillDeleted(lagging) && !staleDeleted.includes(lagging)) staleDeleted = [...staleDeleted, lagging].sort((a, b) => a - b);
      }
      // A reading brought back is a journal action: it sets the balances again, as any reading does. Said, not hidden.
      revivedMoved = balances(after).filter((v, i) => !Object.is(v, were[i])).length;
    }
    // Normal sync resumes: publish the imported plan promptly (the plan publish chains the viewer fan-out). Both
    // guarded → no-op for a gated/unauth/viewer key, and while the first-pull gate is armed (d).
    void import('../../lib/nostr/syncEngine').then((m) => m.publishPlanEventsNow());
    kickRecordsPublish();
    return { ...plan.counts, months, revived, reopened, staleMonths, staleDeleted, revivedMoved, bringBackStopped };
  },
  restoreUndo: null,
  // R5 — the Undo. FORWARD writes only: each setting goes back as a new plan event (ONE emitPlanSets; a
  // figure and its date at one ts) — never a rewind of the log, so it syncs like any edit. A dated figure goes back just
  // past the restore's own word on it, not as said now: it is an older figure still, and a newer one another device
  // entered must win (v1.7). A unit goes back only if EVERY field of it still reads what the restore wrote: a setting
  // changed since (here, or on another device and pulled) is the newer word and stays. The record holds plan fields only (it is made on a device in use, which keeps
  // its prefs — R3); anything else in it is left. ⚠ Never the journal (restorePlan's R5). The record is another plan's
  // under another key, and a signed-in device that does not hold its plan makes no plan edit (5c): dropped unused.
  undoRestore: () => {
    const cur = get();
    const record = cur.restoreUndo;
    if (!record) return { putBack: 0, left: 0, follows: 0 };
    if (record.pubkey !== cur.nostrPubkey || refuseWithoutPlan(cur, 'restore undo')) {
      set({ restoreUndo: null });
      return { putBack: 0, left: 0, follows: 0 };
    }
    const read = cur as unknown as Record<string, unknown>;
    const pairs: [PlanField, unknown][] = [];
    let putBack = 0, left = 0;
    for (const unit of record.units) {
      const changed = unit.filter((f) => !sameSetting(f.before, f.after));
      const untouched = unit.every((f) => sameSetting(read[f.field], f.after));
      const canGo = (f: { field: string; before?: unknown }) => f.before !== undefined && (PLAN_EVENT_FIELDS as readonly string[]).includes(f.field);
      const back = untouched ? changed.filter(canGo) : [];
      putBack += back.length;
      left += changed.length - back.length;
      // A figure and its date go back together, also where only one of them changed (v1.8): written alone, the other's
      // word stays at the restore's stamp — which another device's own restore may share, and the pair be torn.
      if (back.length > 0) for (const f of unit) if (canGo(f)) pairs.push([f.field as PlanField, f.before]);
    }
    set({ restoreUndo: null });
    const dated = pairs.map(([field]) => unitOf(field)).filter((unit) => APPLY_FIELDS.has(`${unit}AsOf`));
    if (pairs.length > 0) get().emitPlanSets(pairs, justPast(dated));
    // What the restore had left is not said again over a balance that comes in, where the Undo has put another back (followJournal).
    if (cur.restoreFollows) set({ restoreFollows: { ...cur.restoreFollows, left: Object.fromEntries(Object.entries(cur.restoreFollows.left).filter(([figure]) => !dated.includes(figure))) } });
    // R5's limit, said (v1.5): the Undo is the settings' and the journal keeps what the restore brought back — so a
    // balance put back to a day BEFORE a reading the journal now holds is set from that reading again at the next
    // journal action. Counted here, off the journal's own rule, for the card's words; nothing more is written.
    const s = get();
    const moves = deriveReadingAnchors(s.dayLog, s) as Record<string, unknown>;
    const follows = BALANCES
      // …where the FIGURE would move: a reading with the same figure and another date re-dates it, and the balance a
      // person sees does not change — no word is owed for that
      .filter((figure) => figure in moves && !Object.is(moves[figure], s[figure]) && pairs.some(([field]) => field === figure || field === `${figure}AsOf`)).length;
    return { putBack, left, follows };
  },
  dismissRestoreUndo: () => set({ restoreUndo: null }),
});
