// viewerSlice (Phase 1c) — the owner's viewer roster + viewer-side (read-client) fields + clearViewerData/resetPlanToSeeds.
import type { StoreState, StoreSet, StoreGet } from '../types';
import { todayLocalISO } from '../../utils/format';
import { CB_APR_SEED_PCT } from '../../simulation/runCoinbaseLoan';
import { PLAN_POLICY_SEED } from '../../lib/planPolicy';
import { joinKeys } from '../../lib/planEvents/fold';
import type { PlanField } from '../../lib/planEvents/types';

type ViewerSlice = Pick<StoreState,
  | 'viewers' | 'nextViewerIndex' | 'removedViewers' | 'pendingViewerRevocations' | 'viewerMode' | 'viewerWriterPubkey' | 'viewerSecretKey' | 'viewerDisplayName'
  | 'viewerKeyWrapped' | 'viewerKeyWrapMeta' | 'viewerUnlocked' | 'viewerDataLoaded' | 'viewerLastSyncAt' | 'viewerUnanswered' | 'setViewerUnanswered'
  | 'viewerSafeSnapshot' | 'viewerPreview' | 'storeUnlocked' | 'addViewerSlot' | 'updateViewerSlot' | 'removeViewerSlot' | 'setViewerSlots'
  | 'viewerStrikeDepositISO' | 'viewerColdMovedByMonth'
  | 'setViewerMode' | 'setViewerWriterPubkey' | 'setViewerSecretKey' | 'setViewerDisplayName' | 'setViewerKeyWrapped'
  | 'setViewerKeyWrapMeta' | 'setViewerUnlocked' | 'setViewerDataLoaded' | 'setViewerLastSyncAt' | 'setViewerSafeSnapshot'
  | 'queueViewerRevocation' | 'clearViewerRevocation' | 'viewerCopiesOwed' | 'setViewerCopiesOwed'
  | 'setViewerPreview' | 'setStoreUnlocked' | 'clearViewerData' | 'resetPlanToSeeds'
>;

/** 5c — what is never to be used again, beside the change that ends it: one emit, so the two can never fold apart. */
const never = (removed: string[], ...ended: string[]): [PlanField, unknown] => ['removedViewers', joinKeys(removed, ended)];

export const createViewerSlice = (set: StoreSet, get: StoreGet): ViewerSlice => ({
  viewers:            [],   // Multi-viewer roster (M1) — empty on fresh install; the owner adds viewers via Sharing
  nextViewerIndex:    0,
  removedViewers:     [],   // 5c
  pendingViewerRevocations: [],
  viewerCopiesOwed: false,
  setViewerCopiesOwed: (v) => set({ viewerCopiesOwed: v }),
  viewerMode:          false,
  viewerWriterPubkey:  null,
  viewerSecretKey:     null,
  viewerDisplayName:   null,   // Viewer V3 — device-local persisted, never synced
  viewerKeyWrapped:    null,
  viewerKeyWrapMeta:   null,
  viewerUnlocked:      false,
  viewerDataLoaded:    false,
  viewerLastSyncAt:    null,
  viewerUnanswered:    false,
  viewerSafeSnapshot:  null,
  viewerStrikeDepositISO: null,   // Run 2 (D9) — raw-set by the trusted apply; never on an owner device
  viewerColdMovedByMonth: null,   // BL48 (V2 A) — raw-set by the trusted apply; never on an owner device
  viewerPreview:       false,
  storeUnlocked:       false,
  // Multi-viewer roster (M1) — a whole-array plan field (4c: op-events are the documented D2 multi-writer upgrade
  // path, NOT built). SYNCS via the plan-events log; stripped from the viewer snapshot. A new viewer comes with the number their
  // key was made with (sharingChange's newViewerNumber: random — nothing here counts any more). ⚠ The list is saved whole, and
  // the last save wins: Settings › Sharing changes it only through lib/nostr/sharingChange, which reads the relays first (5c).
  addViewerSlot: (slot) => get().emitPlanSets([['viewers', [...get().viewers, slot]]]),
  // 5c — a key that ends (removed, or replaced by a new one) joins `removedViewers`, a viewer removed with their number too, and
  // its tombstone is queued: the plan's publish sends it, after any copy already on its way to that viewer. Neither action does
  // anything for a viewer that is no longer in the list (removed on another device). Nor is anything put over what another device has done
  // to them since the tap (the phone can be put away before the change is made): an older key over a newer one, or a switch over one tapped later.
  updateViewerSlot: (index, patch) => {
    const { viewers, removedViewers } = get();
    const old = viewers.find((v) => v.index === index);
    if (!old || (patch.keyVersion ?? old.keyVersion) < old.keyVersion || (patch.tierAt ?? Infinity) <= (old.tierAt ?? 0)) return;
    const rotated = patch.pubkeyHex !== undefined && patch.pubkeyHex !== old.pubkeyHex;
    if (rotated) get().queueViewerRevocation(old.pubkeyHex);
    const set_ = patch.tier && { tierAt: patch.tierAt ?? Math.max(Date.now(), (old.tierAt ?? 0) + 1) };   // when it was tapped (now, if not said)
    get().emitPlanSets([
      ['viewers', viewers.map((v) => (v.index === index ? { ...v, ...patch, ...set_ } : v))],
      ...(rotated ? [never(removedViewers, old.pubkeyHex)] : []),
    ]);
  },
  // `unsent` — a new viewer whose list could not be sent, taken back. The list is not saved again for it: the phone may have been put away
  // while it was being sent, and saved hours later it would leave out whoever another device has added since. (The fold leaves them out: also
  // where another device's list, which had not heard of them, has just come, and one that had puts them back a moment later.)
  removeViewerSlot: (index, unsent = false) => {
    const { viewers, removedViewers } = get();
    const old = viewers.find((v) => v.index === index);
    if (!old && !unsent) return;
    if (old) get().queueViewerRevocation(old.pubkeyHex);
    const left = viewers.filter((v) => v !== old), gone = never(removedViewers, ...(old ? [old.pubkeyHex] : []), `${index}`);
    if (unsent) set({ viewers: left });
    get().emitPlanSets(unsent ? [gone] : [['viewers', left], gone]);
  },
  // The list as another device has just sent it, with what this one's own change made of it (sharingChange, which reads it back).
  setViewerSlots: (viewers) => get().emitPlanSets([['viewers', viewers]]),
  queueViewerRevocation: (pubkeyHex) => set((s) => ({
    pendingViewerRevocations: s.pendingViewerRevocations.includes(pubkeyHex)
      ? s.pendingViewerRevocations
      : [...s.pendingViewerRevocations, pubkeyHex],
  })),
  clearViewerRevocation: (pubkeyHex) => set((s) => ({
    pendingViewerRevocations: s.pendingViewerRevocations.filter((pk) => pk !== pubkeyHex),
  })),
  setViewerMode:         (v) => set({ viewerMode: v }),          // viewer-side, device-local — never syncs
  setViewerWriterPubkey: (v) => set({ viewerWriterPubkey: v }),
  setViewerSecretKey:    (v) => set({ viewerSecretKey: v }),
  setViewerDisplayName:  (v) => set({ viewerDisplayName: v }),   // device-local — no emit
  setViewerKeyWrapped:   (v) => set({ viewerKeyWrapped: v }),    // Phase 3 — device-local, never syncs
  setViewerKeyWrapMeta:  (v) => set({ viewerKeyWrapMeta: v }),
  setViewerUnlocked:     (v) => set({ viewerUnlocked: v }),      // transient (not persisted)
  setViewerDataLoaded:   (v) => set({ viewerDataLoaded: v }),    // transient (not persisted)
  setViewerLastSyncAt:   (v) => set({ viewerLastSyncAt: v }),    // transient (not persisted)
  setViewerUnanswered:   (v) => set({ viewerUnanswered: v }),    // transient (not persisted) — BL96
  setViewerSafeSnapshot: (v) => set({ viewerSafeSnapshot: v }),  // transient (not persisted) — Viewer V2
  setViewerPreview: (v) => set({ viewerPreview: v }),  // transient (not persisted) — owner preview toggle
  setStoreUnlocked:      (v) => set({ storeUnlocked: v }),       // transient (not persisted)
  // Data-remanence fix: reset every viewer-hydrated financial/records/strike field to its seed so decrypted data
  // never outlives the authorizing key. Layout prefs (tabOrder/hiddenTabs/simpleMode/btcBuyingUnit) intentionally LEFT
  // (not sensitive; since BL48 a viewer's pages don't follow them). The owner's venue colours leave with the figures
  // (BL48, V6 A): a safe snapshot never carries them, so a demoted or revoked viewer looks like any safe viewer. Since
  // BL48 a safe snapshot runs this too, before its safe block (viewerSync — a demotion leaves nothing of the owner's).
  // VIEWER paths ONLY — no emit.
  clearViewerData: () => set({
    income: 4000, expenses: 3500, blocApr: 13, creditLine: 10000,
    advisorStartDate: todayLocalISO(),
    advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, advisorMonthStartBalance: 0, advisorActualBtcHeld: 0,
    cbLoanBalance: 60000, cbCollateralBtc: 1.48, strikeCollateralBtc: 0, cbAprPct: CB_APR_SEED_PCT, hasCbLoan: false,
    ndpLastPaidDate: null, cbLiquidationPrice: 0, cbMonthlyPayment: 0, cbPaymentStrategy: 'monthly',
    cbLtvTriggerPct: 75, cbLtvTargetPct: 65, cbRotateBackPct: 55, cbEmergencyCeilingPct: 30,
    cbLoanBalanceAsOf: null, cbLiquidationPriceAsOf: null, strikeLiquidationLtvPct: 85,
    blocMinPaymentSource: 'roll', blocStatementMinimum: null, blocMinPaymentDueDay: 15,
    advisorSkipBlocDraw: false, advisorSkipCbPayment: false, advisorSkipBtcBuying: false,
    monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {},
    coldStorageBtc: 0, coldStorageBtcAsOf: null, pinnedScenario: null, planEvents: [], planDirty: false, prefsDirty: false,
    ...PLAN_POLICY_SEED,   // the plan of record's six settings (a trusted viewer received the owner's)
    planGoalNetBtc: null,  // BL14 — the goal leaves with them (a trusted viewer received the owner's)
    recordsDirty: false, lastRecordsSyncAt: null,
    lastPlanEventsSyncAt: null, lastPrefsSyncAt: null,
    nostrReconnectNeeded: false,
    strikeUsdBalance: null, strikeBtcAvailable: null, strikeRate: null,
    viewers: [], nextViewerIndex: 0, removedViewers: [],   // Multi-viewer roster (M1) — reset the owner-config roster to seed
    viewerDataLoaded: false,
    viewerLastSyncAt: null,
    viewerUnanswered: false,    // BL96 — whatever wipes is an answer, or a new start
    viewerSafeSnapshot: null,   // Viewer V2 — drop the C-safe snapshot too (data-remanence)
    viewerStrikeDepositISO: null,   // Run 2 (D9) — the owner's Strike deposit date leaves with the rest
    viewerColdMovedByMonth: null,   // BL48 (V2 A) — the owner's cold moves leave with the rest
    venueColors: undefined,         // BL48 (V6 A) — the owner's colours too: the default palette again
    initialSettingsPullDone: false,   // re-arm the seed-clobber guard after resetting to seed defaults
    // 5c — the plan and the journal are seeds again, in place: this store holds no owner plan (an owner who comes back on
    // this device waits for it), and holds no journal from before the bucketing fix (nothing to re-bucket).
    planLoaded: false, monthBucketReconcileDone: true,
    restoreUndo: null, restoreFollows: null,   // Restore (BL74) — an Undo record is the plan's it was made on: it goes with that plan; so do the balances that follow the journal
  }),

  // Owner-recovery reset, left as a store action — NO caller in the app: the escape hatch (resetAndResync) is
  // reload-based and never calls it. Mirrors clearViewerData's financial/records/strike seed-reset but for the OWNER.
  // Pure local set — NO emit / NO publish.
  // Deliberately PRESERVES: writerKeyWrapped/Meta (standalone — needed to re-auth), nostr identity/relays, device
  // prefs, and the viewers roster (re-hydrate from the pull).
  resetPlanToSeeds: () => set({
    income: 4000, expenses: 3500, blocApr: 13, creditLine: 10000,
    advisorStartDate: todayLocalISO(),
    advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null, advisorMonthStartBalance: 0, advisorActualBtcHeld: 0,
    cbLoanBalance: 60000, cbCollateralBtc: 1.48, strikeCollateralBtc: 0, cbAprPct: CB_APR_SEED_PCT, hasCbLoan: false,
    ndpLastPaidDate: null, cbLiquidationPrice: 0, cbMonthlyPayment: 0, cbPaymentStrategy: 'monthly',
    cbLtvTriggerPct: 75, cbLtvTargetPct: 65, cbRotateBackPct: 55, cbEmergencyCeilingPct: 30,
    cbLoanBalanceAsOf: null, cbLiquidationPriceAsOf: null, strikeLiquidationLtvPct: 85,
    blocMinPaymentSource: 'roll', blocStatementMinimum: null, blocMinPaymentDueDay: 15,
    advisorSkipBlocDraw: false, advisorSkipCbPayment: false, advisorSkipBtcBuying: false,
    monthlyLog: [], deletedMonths: {},
    coldStorageBtc: 0, coldStorageBtcAsOf: null,   // was omitted — the recovery reset used to leave the cold balance behind
    ...PLAN_POLICY_SEED,   // the plan of record's six settings — back to C1 with the rest of the plan
    planGoalNetBtc: null,  // BL14 — no goal, with the rest of the plan
    strikeUsdBalance: null, strikeBtcAvailable: null, strikeRate: null,
    planLoaded: false,   // 5c — the plan is seeds again: this store holds no owner plan until one loads
    restoreUndo: null, restoreFollows: null,   // Restore (BL74) — and no Undo record of the plan that was here, nor balances that follow its journal
  }),
});
