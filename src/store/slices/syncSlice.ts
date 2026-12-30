// syncSlice (Phase 1c) — session/auth + sync flags + the plan/prefs emit layer + the two whitelist appliers +
// applyPlanBackup. The remotePlanFoundResolved latch lives here (its only consumer). Phase 4e retired the settings:v1
// bridge's half of this slice (its publisher, dirty flag, sync clock, fallback stamp and hydrateSettings' guard class).
import type { StoreState, StoreSet, StoreGet } from '../types';
import type { PlanEvent, PlanField } from '../../lib/planEvents/types';
import { deriveCbCollateral, deriveStrikeCollateral } from '../../simulation/logUtils';
import { BALANCE_FIGURES, isBalanceField, newestReading, wordsOwed, type BalanceFigure } from '../../simulation/balances';
import { balanceShown, settled } from '../dailyRouting';
import { eventsOf, stampBalances } from '../balanceWords';
import { PLAN_EVENT_FIELDS, PREFS_FIELDS, VIEWER_SETTINGS_FIELDS } from '../settingsFields';
import { nextPlanEventTs, makePlanEventId } from '../../lib/planEvents/genesis';
import { compactPlanEvents } from '../../lib/planEvents/compact';
import { getDeviceTag } from '../../lib/nostr/deviceTag';
import { refuseWithoutPlan } from '../../lib/nostr/planLoad';
import { foldPlanEvents } from '../../lib/planEvents/fold';
import { kickRecordsPublish } from '../bootstrap';
import { incomingSetting } from '../../lib/venueColors';
import { isFigure, lastWord, planRestore, sameSetting, undoFields, undoMarks, unitOf } from '../../lib/backup/restorePlan';
import { monthOf } from '../dailyRouting';

// BL15 — a setting arriving from elsewhere (a prefs object, a trusted snapshot, a backup) lands by ONE rule,
// lib/venueColors' incomingSetting: the venue colours only as a plain object, as it is; every other field as it is.
const incoming = incomingSetting;

// Phase 4c — the highest ts in the plan log (0 when empty). emitPlanSets/applyPlanBackup stamp
// nextPlanEventTs(maxTs) so a single action's events share ONE ts (AsOf pairs never tear) + the log
// keeps a strict per-device monotonic order. (Batch 3: a balance's go by its own words alone, stampedEvents.)
const maxPlanTs = (evs: PlanEvent[]) => evs.reduce((m, e) => (e.ts > m ? e.ts : m), 0);

// One action's plan events: this device's newest word on each field, all at one ts and under one mark, by which a figure finds its date (simulation/balances).
// Batch 3 — a balance set so was typed by hand; `past` is the least time it may be said at (a clock can run behind what it answers: balances' saidNow). It goes past
// what was said of this balance, never the whole log: one setting changed on a clock a month ahead would put it over every reading of its day, still to come.
function stampedEvents(log: PlanEvent[], pairs: [PlanField, unknown][], past = 0): PlanEvent[] {
  const now = Date.now(), next = nextPlanEventTs(maxPlanTs(log), now), device = getDeviceTag(), mark = Math.random();   // the clock is read ONCE: a tick between the two parted a balance from its date
  return pairs.map(([field, value]) => {
    const balance = isBalanceField(field), ts = Math.max(balance ? nextPlanEventTs(lastWord(log, unitOf(field)), now) : next, past);
    return { id: makePlanEventId(field, ts, () => mark), ts, device, kind: 'set', field, value, ...(balance ? { by: 'hand' as const } : {}) };
  });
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
  | 'restoreUndo' | 'undoRestore' | 'dismissRestoreUndo'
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
  // The last step of a journal pull. Batch 3 — the balances are looked at once more here: a reading dated ahead may have come to its day.
  setLastRecordsSyncAt: (ts) => set((s) => ({ lastRecordsSyncAt: ts, ...settled(s) })),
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
  // Batch 3 — `more.past`: a balance typed now is said just past what it answers. `more.marks`: a restore's Undo's alone — the words it takes back are named, and
  // the dated figures are then what the log and the journal make of the rest.
  emitPlanSets: (pairs, more = {}) => {
    // 5c — no plan edit before this device holds the plan (planLoad's RULE). An edit made over the seed plan is the newest
    // event for its field, so once the relays' plan loads it would win over it — and several editors save fields the
    // person never touched (a form prefilled from the seed, a whole roster or relay list built on the seed's). The one
    // exception is the key-custody stamp: it attests the key, not the plan, it is a one-way latch (any stamp reads the
    // same), and the backup gate it opens is what lets a generated key's device pull its plan at all.
    if ((more.marks || !pairs.every(([field]) => field === 'backupVerifiedAt')) && refuseWithoutPlan(get(), 'plan edit')) return;
    const cur = get(), typed = Object.fromEntries(pairs) as Partial<StoreState>, now = Date.now();
    const said = [...cur.planEvents, ...stampedEvents(cur.planEvents, pairs, more.past)];
    let planEvents = compactPlanEvents(more.marks ? [...said, ...eventsOf(said, more.marks)] : said, now);
    const cold = more.marks ? foldPlanEvents(planEvents.filter((e) => unitOf(e.field) === 'coldStorageBtc')) : {};
    let balances: Partial<StoreState> = {};
    if (more.marks || pairs.some(([field]) => isBalanceField(field))) {
      const next = { ...cur, ...typed, planEvents } as StoreState;
      balances = settled(next, now);
      // …and what was typed before this piece is said again as such. Of what the journal gives, no note: this is no journal action, and one on the loan nothing was said
      // of would pass over a balance another phone typed there before its own update, not heard of here yet.
      planEvents = stampBalances(planEvents, wordsOwed(cur.dayLog, cur.dayLog, planEvents, balanceShown({ ...next, ...balances }), now).filter((w) => w.by === 'hand'));
    }
    set({ ...typed, planEvents, ...cold, ...balances, planDirty: true });
    void import('../../lib/nostr/syncEngine').then((m) => m.schedulePlanPublish());
  },
  // Pull-side derived-scalar apply — raw set, NO event, NO dirty (the fold result lands in state).
  // Batch 3 — but for the two balances: they are worked out from the log and the journal, and nothing is said for it.
  applyPlanFold: (folded) => set((s) => ({ ...folded, ...settled({ ...s, ...folded } as StoreState) })),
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
  //  (a) 4c: the settings (the APPLY_FIELDS the file carries; a device in use keeps its prefs — R3) become plan-field scalar
  //      writes + appended plan EVENTS in the SAME commit (this mirrors emitPlanSets but stays FUSED for atomicity — a
  //      restore must not tear), all at ONE ts. The dated figures are none of them (R4, Batch 3): the backup's own words join
  //      the log at the time each was said, and the two balances are worked out with everything else in, by the rule every
  //      journal action and every pull follows. The prefs keys are scalar-only and flip prefsDirty. Transport fields
  //      + backupVerifiedAt are APPLY_FIELDS-excluded by construction; keyProvenance is never in the payload. ⚠ The
  //      stamp attests KEY custody, not plan data — a backup restores a plan onto whatever key the device holds;
  //      importing must NOT open the R2a-1 gate for an un-backed-up key.
  //  (b) the journal: the backup's ADDED to this device's (R1, R2) — nothing this device holds is removed. On a device
  //      with no journal that is the backup's, as a pull's merge would hold it (per-entry btcHeld is historical ledger,
  //      carried verbatim — current Strike collateral comes from (c)).
  //  (c) the cbCollateralBtc/strikeCollateralBtc derived caches folded from the MERGED dayLog in the SAME commit (the
  //      setDayLog discipline — dayLog ⇒ caches stays structural). No month is re-rolled (restorePlan's ⚠).
  //  (d) planDirty/recordsDirty (+ prefsDirty) + planLoaded (5c). Every plan field the restore writes is an event with
  //      a fresh ts, changed or not: the backup's settings win the fold, as before. ⚠ THE FIRST-PULL GATE IS NOT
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
  //      balances its readings set again. An error inside it does not undo the commit: `bringBackStopped` (v1.5).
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
    // Batch 3 — the dated figures come as the backup's own words (`plan.log`), each at the time it was said: as if its phone had synced one last time.
    const planEvents = [...plan.log, ...stampedEvents(plan.log, pairs)];
    const update: Partial<StoreState> = {
      monthlyLog: plan.records.entries,
      deletedMonths: plan.records.deletions,
      dayLog,
      deletedDayEvents: plan.records.dayLogDeletions,
      cbCollateralBtc: deriveCbCollateral(dayLog, cur.cbCollateralBtc),
      strikeCollateralBtc: deriveStrikeCollateral(dayLog, cur.strikeCollateralBtc),
      ...plan.settings, ...plan.figures,                                       // scalar writes (parity with the events)
      planDirty: true,
      ...(anyPref ? { prefsDirty: true } : {}),
      recordsDirty: true,
      initialSettingsPullDone: cur.initialSettingsPullDone && cur.planLoaded,   // (d) — never forced open
      planLoaded: true,   // 5c — a restored backup is this device's plan: it may write and publish (planMissing)
    };
    const own = new Set(plan.own.map((e) => e.id));
    update.planEvents = stampBalances(planEvents, wordsOwed(dayLog, dayLog, planEvents, balanceShown({ ...cur, ...update } as StoreState), Date.now(), true));
    update.restoreUndo = plan.counts.undoable
      ? { at: Date.now(), exportedAt: backup.exportedAt, pubkey: cur.nostrPubkey, units: plan.undo, words: update.planEvents.filter((e) => isFigure(e.field) && !own.has(e.id)).map((e) => e.id) }
      : null;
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
      const balances = (s: StoreState) => BALANCE_FIGURES.map((figure) => s[figure]);
      const were = balances(get());
      // An error here comes AFTER the commit: the restore stands, so the screen must not say it failed. What came back
      // is counted below, off the journal; the last step says the rest did not (`bringBackStopped`).
      try { for (const e of plan.deletedHere) get().undoDayEventDeletion(e); }
      catch { bringBackStopped = true; }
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
    return { ...plan.counts, months, revived, reopened, staleMonths, staleDeleted, revivedMoved, bringBackStopped, balancesSet: plan.counts.balancesSet || revivedMoved > 0 };
  },
  restoreUndo: null,
  // R5 — the Undo. FORWARD writes only: each setting goes back as a new plan event (ONE emitPlanSets) — never a rewind of
  // the log, so it syncs like any edit. A unit goes back only if EVERY field of it still reads what the restore wrote: a
  // setting changed since (here, or on another device and pulled) is the newer word and stays.
  // A DATED FIGURE (Batch 3, D5) is not said again: the backup's words are taken back, by name, and those alone
  // (restorePlan's undoMarks) — whether or not it is one of the units, for they would count again once an entry goes. Then it
  // is what the journal and every other word make of it: what it was (`putBack`); the restored figure still, where a reading
  // sets it (the owner's B: `stays`, for the screen to name); or another one, the newest that is left (`moves`: a newer reading, or the
  // same backup restored on another device too). `follows` counts the last two.
  // The record holds plan fields only (it is made on a device in use, which keeps its prefs — R3); anything else in it is
  // left. ⚠ Never the journal (restorePlan's R5). The record is another plan's under another key, and a signed-in device
  // that does not hold its plan makes no plan edit (5c): dropped unused.
  undoRestore: () => {
    const cur = get(), record = cur.restoreUndo;
    const out = { putBack: 0, left: 0, follows: 0, stays: [] as string[], moves: [] as string[] };
    if (!record) return out;
    if (record.pubkey !== cur.nostrPubkey || refuseWithoutPlan(cur, 'restore undo')) {
      set({ restoreUndo: null });
      return out;
    }
    const read = cur as unknown as Record<string, unknown>;
    const pairs: [PlanField, unknown][] = [], dated = record.units.filter((unit) => isFigure(unitOf(unit[0].field)));
    for (const unit of record.units) {
      if (dated.includes(unit)) continue;
      const back = undoFields(unit, read);
      if (back.length === 0) { out.left += 1; continue; }
      out.putBack += 1; pairs.push(...back.map((f): [PlanField, unknown] => [f.field as PlanField, f.before]));
    }
    const marks = undoMarks(cur, record, Date.now());
    set({ restoreUndo: null });
    if (pairs.length > 0 || marks.length > 0) get().emitPlanSets(pairs, marks.length > 0 ? { marks } : {});
    const after = get(), now = after as unknown as Record<string, unknown>;
    const setByReading = (figure: string) => isBalanceField(figure) && newestReading(after.dayLog, figure as BalanceFigure, Date.now())?.value === now[figure];
    for (const unit of dated) {
      const figure = unit[0].field, moved = unit.some((f) => !sameSetting(now[f.field], read[f.field]));
      if (sameSetting(now[figure], unit[0].before) && moved) out.putBack += 1;
      else if (!moved && !unit.every((f) => sameSetting(read[f.field], f.after))) out.left += 1;
      else (!moved && setByReading(figure) ? out.stays : out.moves).push(figure);
    }
    return { ...out, follows: out.stays.length + out.moves.length };
  },
  dismissRestoreUndo: () => set({ restoreUndo: null }),
});
