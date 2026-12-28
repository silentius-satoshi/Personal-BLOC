// Store type surface (Phase 1c) — the StoreState interface + ViewerSlot + local aliases, moved verbatim out of
// useStore.ts so slice files can type against it WITHOUT importing the store (the cycle rule). Type-only imports →
// no runtime edge. StoreSet/StoreGet are the zustand handles each slice creator receives.
import type { MiningDevice, MiningInputs, MiningCurrency, MiningStrategy, MonthlyLogEntry, DayEvent } from '../simulation/types';
import type { WrapMeta } from '../lib/nostr/keyVault';
import type { KeyProvenance } from '../lib/backupGate';
import type { SafeSnapshot } from '../simulation/safetyView';
import type { PinnedScenario } from '../simulation/scenarioDiff';
import type { StoredFireInputs } from '../lib/fireInputs';
import type { Venue, VenueColors } from '../lib/venueColors';
import type { NostrParam } from '../lib/nostr/session';
import type { PlanBackup } from '../lib/backup/exportPlan';
import type { RestoreCounts, RestoreUndo } from '../lib/backup/restorePlan';
import type { NostrSigner } from '@nostrify/nostrify';
import type { PlanEvent, PlanState } from '../lib/planEvents/types';
import type { PlanField, PrefsField } from './settingsFields';
import type { PlanPolicySettings } from '../lib/planPolicy';
import type { RearmableBreakerState } from '../simulation/supportPolicy';

// Multi-viewer roster (M1) — one provisioned viewer. `index` is the number their key was made with, theirs for good:
// random since 5c (sharingChange's newViewerNumber), counted from 0 before it. `pubkeyHex` is the derived viewer pubkey
// the snapshot encrypts to; `tier`/`keyVersion` are per-viewer (M2 rotation bumps a single slot). SYNCED in the owner's
// settings, STRIPPED from viewer payloads.
export interface ViewerSlot {
  index:      number;
  pubkeyHex:  string;
  npub:       string;
  label:      string;
  tier:       'safe' | 'trusted';
  keyVersion: number;
  tierAt?:    number;   // 5c — when their tier was last set, by the tap and not by the save (updateViewerSlot); of two devices' the later stands (lib/nostr/sharingChange)
}

type Tier = 'min' | 'rec' | 'ideal' | 'custom';
type Scenario = 'conservative' | 'moderate' | 'historical';
type ActiveTab = 'living' | 'bloc' | 'powerlaw' | 'converter' | 'mining' | 'coinbase' | 'advisor' | 'liqsim' | 'almanac' | 'engine' | 'settings';   // 'engine': the owner's Engine page (BL67) — activeTab is never persisted (partializeState drops it); the persisted previousTab can hold it, set afresh by every way into Settings, the Almanac or the Engine
type LtvType = 'target' | 'current' | 'high' | 'hyper';

export interface StoreState {
  // Shared inputs
  income: number;
  expenses: number;
  btcPrice: number;
  btcPriceMode: 'live' | 'manual';
  btcPriceUpdatedAt: number | null;   // ms of last setBtcPrice; per-device, NOT synced (DevPanel staleness diagnostic)
  blocApr: number;

  // Smart BLOC tab state
  activeTier: Tier;
  scenario: Scenario;
  scrubMonth: number;
  creditLine: number;

  // Tab navigation
  activeTab: ActiveTab;

  // Living on Bitcoin tab inputs
  btcHoldings: number;
  annualBtcGrowth: number;
  bearMarket: boolean;
  bearPeriodYears: number;
  annualDecline: number;
  inflationRate: number;
  ltvType: LtvType;
  timeHorizonYears: number;

  // CB Loan tab inputs
  cbLoanBalance:        number;
  cbCollateralBtc:      number;   // derived cache (deriveCbCollateral over dayLog); NOT synced
  /** REAL self-custodied BTC, pledged to nobody. A plain owner-entered scalar — NOT the Almanac's
   *  projected cold-storage sweep, which is a simulation and never touches the store. */
  coldStorageBtc:       number;
  /** Epoch MS the cold anchor (coldStorageBtc) was entered. null = never dated (legacy) → every cold journal move
   *  counts on top of it. Epoch ms — NOT an ISO date like the other …AsOf fields — because cold's only "reading" is the
   *  owner's own entry, so a same-day move needs a clock to order against it (see deriveColdStorage). */
  coldStorageBtcAsOf:   number | null;
  strikeCollateralBtc:  number;   // Collateral-Truth v20 — derived cache (deriveStrikeCollateral over dayLog); reading-anchored; NOT synced (rides ...rest)
  cbAprPct:             number;
  cbMonthlyPayment:     number;
  cbLiquidationPrice:   number;
  cbPaymentStrategy:    'monthly' | 'ltvTriggered';
  cbLtvTriggerPct:      number;
  cbLtvTargetPct:       number;
  cbRotateBackPct:      number;
  cbEmergencyCeilingPct: number;           // retained for sync compatibility — no UI consumer since the crash playbook (Run 2); clamped 20–50 in the setter
  cbLoanBalanceAsOf:      string | null;   // ISO date — when cbLoanBalance was last re-anchored (interest accrues daily from here)
  cbLiquidationPriceAsOf: string | null;   // ISO date — when cbLiquidationPrice was last re-entered (drifts up as interest accrues)
  strikeLiquidationLtvPct: number;         // Strike partial-liquidation LTV (published terms: 85%)
  blocMinPaymentSource:  'income' | 'roll';  // how the monthly BLOC minimum (interest) is paid: 'roll' (capitalize, default) or 'income'
  blocStatementMinimum:  number | null;      // this month's Strike statement minimum (user-entered); null → fall back to the computed estimate
  blocMinPaymentDueDay:  number;             // day-of-month the Strike minimum is due (default 15, bounds 1–28)
  setBlocMinPaymentSource: (v: 'income' | 'roll') => void;
  setBlocStatementMinimum: (v: number | null) => void;
  setBlocMinPaymentDueDay: (v: number) => void;

  // App mode
  simpleMode:            boolean;
  onboardingComplete:    boolean;
  btcBuyingUnit:         'btc' | 'sats';
  /** BL15 (Customization) — the venue colours the owner chose: a PREFS field on prefs:v1. undefined = never set on this
   *  device (never published — it can't reset another device); {} = the defaults, chosen. Read through
   *  lib/venueColors (`venuePaletteOf`, `applyVenueColors`) — never raw. */
  venueColors:           VenueColors | undefined;
  devMode:               boolean;   // persisted, DEVICE-LOCAL — never synced (not in SETTINGS_FIELDS/payload)
  almanacLiveEnabled:    boolean;   // persisted, DEVICE-LOCAL — never synced (Almanac live block height opt-in; mirrors devMode)
  almanacLiveConsented:  boolean;   // persisted, DEVICE-LOCAL — never synced (one-time consent for the explorer fetch)
  expenseReanchorDismissedAt: number;   // avg dismissed against (0 = not dismissed); persisted, DEVICE-LOCAL, NEVER synced (mirrors devMode)
  setExpenseReanchorDismissedAt: (v: number) => void;
  /** Run 2 (D8) — the plan of record's one-time note, dismissed on THIS device. Persisted, DEVICE-LOCAL, NEVER synced. */
  planNoteDismissed: boolean;
  setPlanNoteDismissed: (v: boolean) => void;
  /** Run 2 (§4.3, invariant 10) — the breaker as last folded from month-end prices on THIS device, so THIS MONTH reads it
   *  offline ("breaker as of …"). Public price data only. Persisted, DEVICE-LOCAL, NEVER synced. */
  planBreakerCache: { state: RearmableBreakerState; lastMonthEndISO: string } | null;
  setPlanBreakerCache: (v: { state: RearmableBreakerState; lastMonthEndISO: string } | null) => void;
  /** Run 2 (D9) — a TRUSTED viewer's copy of the owner's latest Strike deposit date (the viewer has no journal), so its
   *  month 1 reads the same 60-day hold. Raw-set by the trusted apply; null on an owner device; reset by clearViewerData. */
  viewerStrikeDepositISO: string | null;
  /** BL48 (V2 A) — a TRUSTED viewer's copy of the owner's month-by-month cold moves (the viewer has no journal), so the
   *  Ledger's "→ Cold" column reads his (`coldMovedOf`). Raw-set by the trusted apply; null on an owner device, and with
   *  no snapshot field; reset by clearViewerData. */
  viewerColdMovedByMonth: Record<number, number> | null;
  monthBucketReconcileDone: boolean;   // one-shot calendar-bucket reconcile ran; persisted, DEVICE-LOCAL, NEVER synced (mirrors devMode)
  setSimpleMode:         (v: boolean) => void;
  setOnboardingComplete: (v: boolean) => void;
  setBtcBuyingUnit:      (v: 'btc' | 'sats') => void;
  /** Sets one venue's colour through THE rule (lib/venueColors `checkVenueColor`): false, and nothing written, for a
   *  colour it refuses. The venue's own default drops its key. */
  setVenueColor:         (venue: Venue, color: string) => boolean;
  /** "Back to the default colours" — writes {} (published, so every device resets). */
  resetVenueColors:      () => void;
  setDevMode:            (v: boolean) => void;
  setAlmanacLiveEnabled:   (v: boolean) => void;
  setAlmanacLiveConsented: (v: boolean) => void;

  // Advisor tab inputs
  advisorStartDate:         string;
  advisorActualBlocBalance: number;   // LIVE drawn BLOC balance right now (CURRENT box, Advisor, SafetyDashboard, NDP)
  advisorActualBlocBalanceAsOf: string | null;   // §5b — ISO date the Strike balance was last set (manual=today, reading=reading.date); the deriveReadingAnchors freshness guard
  advisorMonthStartBalance: number;   // BLOC balance at the START of the current month — was the Advisor projection's base (deriveAdvisorStart, gone at 5e); inert since the plan of record's Run 3, the key stays
  advisorActualBtcHeld:     number;   // DEPRECATED — feeds no computation (monthly btcHeld is recorded, not chained). Kept for sync compatibility (Fix D's seed sentinel, its other reader, retired with the bridge at 4e). LEAVE IT ALONE — never zero or "tidy" it
  sandboxCollateralBtc:     number | null;   // Smart BLOC what-if collateral — in-memory ONLY (not persisted/synced); null = tracks current
  setSandboxCollateralBtc:  (v: number | null) => void;
  // Phase 3a — Scenario Diff/Pin: the pinned safety posture (null = nothing pinned). DEVICE-LOCAL PERSISTED
  // (rides partializeState's ...rest — a pin must survive reload), NEVER synced (absent from
  // buildSettingsPayload/SETTINGS_FIELDS). Only ever written by setPinnedScenario (READ-ONLY feature).
  pinnedScenario:           PinnedScenario | null;
  setPinnedScenario:        (v: PinnedScenario | null) => void;
  // Batch 1 build 4 (D3 A) — the FIRE face's own inputs: only what was typed on THIS device (null = every default).
  // DEVICE-LOCAL PERSISTED (rides partializeState's ...rest), NEVER synced, never in a backup or a viewer snapshot (in no
  // field list). Every reader takes it through lib/fireInputs' fireInputsOf, memoised on this object.
  fireInputs:               StoredFireInputs | null;
  setFireInputs:            (patch: StoredFireInputs | null) => void;   // plain set: merges a patch; null resets to the defaults
  getCurrentBtcHeld:        () => number;   // deriveStrikeCollateral(dayLog, strikeCollateralBtc) — reading-anchored current Strike collateral
  getCurrentColdBtc:        () => number;   // deriveColdStorage(dayLog, coldStorageBtc, coldStorageBtcAsOf) — the LIVE cold total
  ndpLastPaidDate:          string | null;
  setNdpLastPaidDate:       (date: string | null) => void;
  // Monthly log
  monthlyLog:         MonthlyLogEntry[];
  showMiningInLog:    boolean;
  setMonthlyLog:      (entries: MonthlyLogEntry[]) => void;
  upsertLogEntry:     (entry: MonthlyLogEntry) => void;
  deleteLogEntry:     (month: number) => void;
  confirmMonth:       (month: number, extras?: { expensesActual?: number; ndpPaid?: number; strikeMinPaid?: number; strikeMinSource?: 'income' | 'roll' }) => void;   // §2 — sign-off absorbs the confirm (atomic)
  unconfirmMonth:     (month: number) => void;   // §4 — flip confirmed→false, entry + rollup preserved (daily un-sign-off)
  reconcileMonthBuckets: () => void;   // one-shot: re-roll entries stored under the pre-fix bucketing (diff-guarded)
  setShowMiningInLog: (v: boolean) => void;

  // Daily Mode P2a — granular daily journal (LOCAL-only this phase; records sync is P3) + the CB-LTV action pref
  dayLog:        DayEvent[];
  cbLtvAction:   'paydown' | 'addCollateral';
  addDayEvent:    (event: DayEvent) => void;
  updateDayEvent: (event: DayEvent) => void;
  deleteDayEvent: (id: string) => void;
  undoDayEventDeletion: (event: DayEvent) => void;   // P2 — restore a just-deleted event (Snackbar undo)
  setDayLog:      (events: DayEvent[]) => void;   // P3 — raw write-back from records merge; folds the Seam-2 cbCollateralBtc derive
  setCbLtvAction: (v: 'paydown' | 'addCollateral') => void;

  // Simple Mode plan-card status bars — device-local display prefs (NOT synced, like devMode)
  showPlanIncomeBar:    boolean;
  showPlanStrikeBar:    boolean;
  showPlanCbBar:        boolean;
  setShowPlanIncomeBar: (v: boolean) => void;
  setShowPlanStrikeBar: (v: boolean) => void;
  setShowPlanCbBar:     (v: boolean) => void;

  // Consumer-shell view (Dashboard / Daily journal / Monthly Playbook) — device-local UI pref (NOT synced, like devMode)
  simpleView:    'dashboard' | 'monthly' | 'daily';
  setSimpleView: (v: 'dashboard' | 'monthly' | 'daily') => void;

  // Setters — shared
  setIncome: (v: number) => void;
  setExpenses: (v: number) => void;
  setBtcPrice: (v: number) => void;
  setBtcPriceMode: (v: 'live' | 'manual') => void;
  setBlocApr: (v: number) => void;

  // Setters — Smart BLOC tab
  setActiveTier: (v: Tier) => void;
  setScenario: (v: Scenario) => void;
  setScrubMonth: (v: number) => void;
  setCreditLine: (v: number) => void;

  // Setters — tab + Living tab
  setActiveTab: (v: ActiveTab) => void;
  setBtcHoldings: (v: number) => void;
  setAnnualBtcGrowth: (v: number) => void;
  setBearMarket: (v: boolean) => void;
  setBearPeriodYears: (v: number) => void;
  setAnnualDecline: (v: number) => void;
  setInflationRate: (v: number) => void;
  setLtvType: (v: LtvType) => void;
  setTimeHorizonYears: (v: number) => void;

  // CB Loan toggle
  hasCbLoan:    boolean;
  setHasCbLoan: (v: boolean) => void;

  // Setters — CB Loan tab
  setCbLoanBalance:       (v: number) => void;
  setCbCollateralBtc:     (v: number) => void;
  setCbAprPct:            (v: number) => void;
  setColdStorageBtc:      (v: number) => void;
  setColdStorageBtcAsOf:  (v: number | null) => void;
  setCbMonthlyPayment:    (v: number) => void;
  setCbLiquidationPrice:  (v: number) => void;
  setCbPaymentStrategy:   (v: 'monthly' | 'ltvTriggered') => void;
  setCbLtvTriggerPct:     (v: number) => void;
  setCbLtvTargetPct:      (v: number) => void;
  setCbRotateBackPct:     (v: number) => void;
  setCbEmergencyCeilingPct: (v: number) => void;
  setCbLoanBalanceAsOf:      (v: string | null) => void;
  setCbLiquidationPriceAsOf: (v: string | null) => void;
  setStrikeLiquidationLtvPct: (v: number) => void;

  // Setters — Advisor tab
  setAdvisorStartDate:         (date: string) => void;
  setAdvisorActualBlocBalance: (v: number)    => void;
  setAdvisorActualBlocBalanceAsOf: (v: string | null) => void;
  setAdvisorMonthStartBalance: (v: number)    => void;
  setAdvisorActualBtcHeld:     (v: number)    => void;
  emitBalanceReading: (overrides: { strikeBal?: number; strikeCollateral?: number; cbBal?: number; cbLiqPrice?: number }) => void;   // §5b — SafetyDashboard/position-modal emit a full reading (un-edited half synthesized) → the seam re-anchors. v20: strikeCollateral override → collateral anchor (LTV from the NEW collateral)

  advisorSkipBlocDraw:  boolean;
  advisorSkipCbPayment: boolean;
  advisorSkipBtcBuying: boolean;
  setAdvisorSkipBlocDraw:  (v: boolean) => void;
  setAdvisorSkipCbPayment: (v: boolean) => void;
  setAdvisorSkipBtcBuying: (v: boolean) => void;

  // The plan of record (Run 1, D1) — the owner's SAVED support policy: six synced plan fields (lib/planPolicy; C1
  // defaults; absent from the log = the default). Edited ONLY in Settings' "Your plan" (D2) — every face's controls stay
  // a what-if over it. No off switch (policy-off is a face what-if).
  policyCbStopAtSupportPct:     number;
  policyStrikeStopAtSupportPct: number;
  policyAccumulateBelow:        number;
  policyPayDownAbove:           number;
  policyBearBufferMonths:       number;
  policyCashReserveMonths:      number;
  /** Clamped into the sliders' ranges; one plan event per changed field; an unchanged value (or `enabled`) emits nothing. */
  setPlanPolicy:   (patch: Partial<PlanPolicySettings>) => void;
  /** "Back to the defaults (C1)" — all six as explicit events, one ts (an explicit default is an event, so a reset beats an
   *  older edit from another device; an absence beats nothing). */
  resetPlanPolicy: () => void;
  /** BL14 — the plan's goal in net coins (₿), or null for no goal (lib/planGoal). A synced plan field like the six, edited
   *  only in Settings' "Your plan"; absent from the log = null. Readers take it through `planGoalOf`. */
  planGoalNetBtc: number | null;
  /** Through `planGoalOf` (null, junk, zero → no goal; to the satoshi); one plan event, and none when it doesn't change. */
  setPlanGoalNetBtc: (v: number | null) => void;

  // Converter tab state
  converterActiveField: 'sats' | 'btc' | 'usd';
  converterRawValue:    string;
  setConverterActiveField: (v: 'sats' | 'btc' | 'usd') => void;
  setConverterRawValue:    (v: string) => void;

  // Settings
  hiddenTabs:           string[];
  tabOrder:             string[];
  toolTabs:             string[];
  previousTab:          Exclude<ActiveTab, 'settings'>;
  toggleTabVisibility:  (tab: string) => void;
  setHiddenTabs:        (v: string[]) => void;
  setTabOrder:          (order: string[]) => void;
  setToolTabs:          (tabs: string[]) => void;
  setPreviousTab:       (tab: Exclude<ActiveTab, 'settings'>) => void;

  // Mining tab state
  miningInputs: MiningInputs;
  setMiningInputs: (patch: Partial<MiningInputs>) => void;
  setMiningDevice: (index: number, patch: Partial<MiningDevice>) => void;
  setMiningCurrency: (currency: MiningCurrency) => void;
  setMiningStrategy: (strategy: MiningStrategy) => void;
  addMiningDevice: () => void;
  removeMiningDevice: (index: number) => void;

  // Strike API display fields (excluded from persist — always re-fetched)
  strikeUsdBalance:   number | null;
  strikeBtcAvailable: number | null;
  strikeRate:         number | null;
  strikeApiConnected: boolean;
  strikeLastFetched:  number | null;
  setStrikeUsdBalance:   (v: number | null) => void;
  setStrikeBtcAvailable: (v: number | null) => void;
  setStrikeRate:         (v: number | null) => void;
  setStrikeApiConnected: (v: boolean) => void;
  setStrikeLastFetched:  (v: number | null) => void;

  // Nostr identity (persisted)
  nostrAuthEnabled:   boolean;
  nostrPubkey:        string | null;
  nostrSigningMethod: 'nip07' | 'nip46' | 'local' | null;
  nostrBunkerUri:     string | null;
  nostrRelays:        string[];
  nostrLogin:         string | null;
  // Writer local-key (iOS Face-ID signer) — device-local, NEVER synced (excluded from any relay payload).
  writerKeyWrapped:   string | null;      // AES-GCM ciphertext (base64) of the writer nsec
  writerKeyWrapMeta:  WrapMeta | null;    // { iv, scheme, credentialId?, salt }
  // Backup gate (R2a-1) — see src/lib/backupGate.ts + CLAUDE.md § Backup Gate.
  // keyProvenance: how this device's identity was established. DEVICE-LOCAL PERSISTED, NEVER synced
  //   (rides partializeState's ...rest; absent from buildSettingsPayload → and thus from both snapshot
  //   branches + the plan backup, all of which derive from that allowlist). WRITE-ONCE (a null write is
  //   the explicit identity-teardown clear). null = LEGACY (pre-R2 plan) = gate satisfied, structurally.
  // backupVerifiedAt: ms timestamp the user proved they saved the recovery key. PERSISTED **and** SYNCED
  //   (an authed stamp is a plan event on plan-events:v1; also in buildSettingsPayload, so every plan backup
  //   carries it) so the attestation travels with the plan and an imported/external peer device sees it. ⚠ It does NOT "un-gate" a gated peer: a gated device runs no
  //   sync at all (not even a pull), so it can never RECEIVE this field — and it needn't, because only the
  //   sole GENERATING device is ever gated, and no other device can hold 'generated' for the same key.
  //   STRIPPED from the trusted viewer snapshot. A ONE-WAY LATCH, structurally: no path emits a null
  //   backupVerifiedAt event (the teardown clear is RAW), so a peer can never be un-verified (Phase 4e).
  keyProvenance:      KeyProvenance | null;
  backupVerifiedAt:   number | null;
  // Multi-viewer roster (M1) — REPLACES the old single-viewer scalars (viewerNpub/viewerPubkey/viewerLabel/
  // viewerPrivacyTrusted/viewerKeyVersion). Each ViewerSlot is one provisioned viewer: derived pubkey (the
  // NIP-44 encrypt target), display npub, owner nickname, per-viewer tier + keyVersion. SYNCED as plan events on
  // the OWNER's plan-events:v1 (roster + removals propagate across the owner's devices) but STRIPPED from every viewer
  // snapshot (a viewer must NEVER learn who else the owner shares with, their tiers, or key versions).
  // nextViewerIndex — the count new viewers were numbered by before 5c. No action uses it any more; it stays in the plan for
  // a device not updated yet. removedViewers (5c) — the keys of viewers removed, or replaced by a rotation, and the
  // numbers of those removed: never in the list again, whatever an out-of-date device saves later. Synced and stripped as
  // the roster is.
  viewers:            ViewerSlot[];
  nextViewerIndex:    number;
  removedViewers:     string[];
  // Device-local durable queue for viewer revocation tombstones.
  pendingViewerRevocations: string[];
  /** 5c — the viewers' copies are owed: the list could not be read when they were due (syncEngine). Device-local persisted, as the one above. */
  viewerCopiesOwed: boolean;
  setViewerCopiesOwed: (v: boolean) => void;
  // Viewer access (Phase 2, viewer-side / READ-ONLY) — device-local, NEVER synced. This install is a read-only
  // viewer of the writer at viewerWriterPubkey, decrypting the viewer:v1 snapshot with viewerSecretKey.
  // ⚠ Phase 2 stores viewerSecretKey as PLAINTEXT hex — Phase 3 will passkey/keyVault-wrap it.
  viewerMode:          boolean;
  viewerWriterPubkey:  string | null;     // hex — the OWNER/writer whose snapshot this viewer follows
  viewerSecretKey:     string | null;     // hex — this viewer's own nsec. PLAINTEXT only as a v17-migrant holder
                                          // (Phase 2); Phase 3 wraps it at rest (viewerKeyWrapped) and clears this.
  // Viewer access (Phase 3) — the viewer key WRAPPED at rest (keyVault AES-GCM, Face-ID-PRF / PIN). Device-local,
  // NEVER synced. The unwrapped bytes live ONLY in viewerSync's in-memory holder — never in serializable state.
  viewerKeyWrapped:    string | null;     // AES-GCM ciphertext (base64) of the viewer nsec
  viewerKeyWrapMeta:   WrapMeta | null;   // { iv, scheme, credentialId?, salt }
  // Viewer V3 — the viewer's own display name ("Good morning, Sam"). DEVICE-LOCAL PERSISTED, NEVER synced
  // (the almanacLiveEnabled pattern: rides partializeState's ...rest, absent from SETTINGS_FIELDS /
  // buildSettingsPayload / both snapshot branches). null = nameless greeting. Cleared on sign-out.
  viewerDisplayName:   string | null;
  setNostrAuthEnabled:   (v: boolean) => void;
  setNostrPubkey:        (v: string | null) => void;
  setNostrSigningMethod: (v: 'nip07' | 'nip46' | 'local' | null) => void;
  setNostrBunkerUri:     (v: string | null) => void;
  setNostrRelays:        (v: string[]) => void;
  setNostrRelaysAndSync: (v: string[]) => void;   // user-edit path: set + mark dirty + publish
  setNostrLogin:         (v: string | null) => void;
  setWriterKeyWrapped:   (v: string | null) => void;
  setWriterKeyWrapMeta:  (v: WrapMeta | null) => void;
  setKeyProvenance:      (v: KeyProvenance | null) => void;
  setBackupVerifiedAt:   (v: number | null, nostr?: NostrParam) => void;
  addViewerSlot:         (slot: ViewerSlot) => void;
  updateViewerSlot:      (index: number, patch: Partial<ViewerSlot>) => void;
  removeViewerSlot:      (index: number, unsent?: boolean) => void;
  setViewerSlots:        (viewers: ViewerSlot[]) => void;
  queueViewerRevocation: (pubkeyHex: string) => void;
  clearViewerRevocation: (pubkeyHex: string) => void;
  setViewerMode:         (v: boolean) => void;
  setViewerWriterPubkey: (v: string | null) => void;
  setViewerSecretKey:    (v: string | null) => void;
  setViewerKeyWrapped:   (v: string | null) => void;
  setViewerKeyWrapMeta:  (v: WrapMeta | null) => void;
  setViewerDisplayName:  (v: string | null) => void;
  // Transient (NOT persisted) — true once viewerSync's in-memory key holder is populated (post-unlock /
  // post-provision). AppShell gates the unlock screen on this (it can't read viewerSync's module var).
  viewerUnlocked:        boolean;
  setViewerUnlocked:     (v: boolean) => void;
  // Transient (NOT persisted) — true only after a VALID viewer snapshot decrypt+hydrate. AppShell gates the
  // viewer render on this so stale persisted data never shows for a key that can't decrypt the snapshot.
  viewerDataLoaded:      boolean;
  setViewerDataLoaded:   (v: boolean) => void;
  // Transient (NOT persisted) — ms of the last VALID viewer snapshot hydrate, or (BL96) of the last ask that found the one on the
  // screen to be the newest there. Drives the viewer home's "updated Nm ago" freshness pill. Viewer Revamp V1.
  viewerLastSyncAt:      number | null;
  setViewerLastSyncAt:   (v: number | null) => void;
  // Transient (NOT persisted, never synced) — BL96. The last ask for the owner's copy was not answered (viewerSync's 'unanswered'):
  // useViewerSync asks again while it is true, and the waiting page says why. Any answer clears it, and so does clearViewerData.
  viewerUnanswered:      boolean;
  setViewerUnanswered:   (v: boolean) => void;
  // Transient (NOT persisted) — Viewer V2. The last C-safe snapshot (ratios/config/at-snapshot price) the
  // viewer received; null in C-trusted mode (the store is fully hydrated instead). ViewerHomeView scales it
  // to the live price. Set in applyViewerEvent on a safe-mode decrypt; cleared on trusted/revoke.
  viewerSafeSnapshot:    SafeSnapshot | null;
  setViewerSafeSnapshot: (v: SafeSnapshot | null) => void;
  viewerPreview:         boolean;   // owner-only "Preview as viewer" — transient, NEVER persisted (must not boot into preview)
  setViewerPreview:      (v: boolean) => void;
  // Transient (NOT persisted) — true once the in-memory store-encryption key holder (storeCrypto) is populated.
  // Nothing sets or reads it now — the two unrendered at-rest gates that did were deleted (BL52); kept for Option-3a.
  storeUnlocked:         boolean;
  setStoreUnlocked:      (v: boolean) => void;
  // Wipe every viewer-hydrated financial field back to its seed (data-remanence fix). VIEWER paths ONLY —
  // never the owner's Remove or any owner edit (it would destroy the owner's real data). Pure local set (no sync).
  clearViewerData:       () => void;
  // Reset the OWNER's plan/records/strike fields to seeds (pure local set, NO publish). No caller in the app: the
  // escape hatch (resetAndResync, escapeHatch.ts) is reload-based and never calls it — it stays a store action.
  resetPlanToSeeds:      () => void;

  // Nostr session (excluded from persist — always re-auth on load)
  isAuthenticated:    boolean;
  setIsAuthenticated: (v: boolean) => void;

  // Nostr signer + sync state (excluded from persist — in-memory only)
  nostrSigner:         NostrSigner | null;
  setNostrSigner:      (v: NostrSigner | null) => void;
  nostrSyncing:        boolean;
  setNostrSyncing:     (v: boolean) => void;
  // Transient (NOT persisted/synced) — true once this session's FIRST owner pull query has resolved. Gates the
  // first plan and prefs publish, so a seed-default store can never clobber real relay data on fresh-install→login
  // (the seed-clobber discipline outlives the guard class retired at Phase 4e; the name is historical).
  initialSettingsPullDone:    boolean;
  setInitialSettingsPullDone: (v: boolean) => void;
  // R2b-2 — did this session's FIRST owner pull find a plan on the relays? Transient (NOT persisted/synced;
  // in partializeState's omit list). null = not yet determined, OR the notice was dismissed. Signing in with a
  // key that has no plan must SAY SO rather than silently rendering a seed-default dashboard.
  //   recordRemotePlanFound — syncNow's write. Latched: exactly once per session (see the module-level flag).
  //   setRemotePlanFound    — the notice's Dismiss (→ null). Does NOT unlatch, so the next foreground sync
  //                           cannot re-open a dismissed notice.
  remotePlanFound:       boolean | null;
  setRemotePlanFound:    (v: boolean | null) => void;
  recordRemotePlanFound: (v: boolean) => void;
  // R2c-2 — has the owner dismissed the dashboard backup-nag THIS session? Session-transient (NOT persisted/
  // synced; in partializeState's omit list, absent from buildSettingsPayload/SETTINGS_FIELDS). Simpler than
  // remotePlanFound — NO module latch: a single writer (the Dismiss button) sets it, nothing re-writes it
  // mid-session, so it stays dismissed until the next boot resets it. That per-session reappearance IS the
  // escalation ladder (the nag returns each launch while the gate is unsatisfied and the plan has data).
  backupNagDismissed:    boolean;
  dismissBackupNag:      () => void;
  nostrReconnectNeeded:    boolean;
  setNostrReconnectNeeded: (v: boolean) => void;

  // Nostr cross-device sync (persisted)
  lastRecordsSyncAt:     number | null;
  setLastRecordsSyncAt:  (ts: number) => void;
  recordsDirty:          boolean;
  setRecordsDirty:       (v: boolean) => void;
  deletedMonths:         Record<number, number>;   // month → deletedAt (Unix ms); tombstones for synced deletes
  setDeletedMonths:      (v: Record<number, number>) => void;
  deletedDayEvents:      Record<string, number>;   // P3 — event id → deletedAt (Unix ms); tombstones for synced dayLog deletes (persisted-not-synced, like deletedMonths; 90-day GC in merge)
  setDeletedDayEvents:   (v: Record<string, number>) => void;
  // Phase 4e — the two whitelist appliers that replace the retired hydrateSettings. RAW sets — no event, no dirty.
  hydratePrefs:         (data: Record<string, unknown>) => void;   // prefs:v1 — PREFS_FIELDS only
  applyViewerSettings:  (data: Record<string, unknown>) => void;   // a trusted viewer snapshot — VIEWER_SETTINGS_FIELDS only
  // Restore (BL74; lib/backup/restorePlan — its header has the rules): the backup's settings replace this device's and its
  // journal is ADDED to this device's, in one commit. Returns what it did, in counts.
  applyPlanBackup:      (backup: PlanBackup, opts?: { bringBack?: boolean }) => RestoreCounts;
  // The last restore's Undo record: the settings it changed, each with its value before and after. DEVICE-LOCAL
  // PERSISTED (rides ...rest, like fireInputs): in no sync, backup or viewer field list. null when there is nothing to
  // undo — no restore yet, one that changed no setting, one on a device that held no plan (there was nothing to go back
  // to), after an Undo or a Dismiss, and after an in-place reset of the plan (clearViewerData, resetPlanToSeeds). A record
  // made under another key is never offered and is dropped unused.
  restoreUndo:          RestoreUndo | null;
  // Puts back each unit of settings the restore changed that is still as the restore left it; a unit changed since stays.
  // Never touches the journal. Returns how many settings went back and how many were left.
  undoRestore:          () => { putBack: number; left: number; follows: number };   // follows — balances put back that the journal's newest reading sets again at the next entry
  dismissRestoreUndo:   () => void;
  // Restore (v1.9, v1.10) — a restore was made here, and the balances said no later than it are settled again as the others'
  // words and the rest of the journal come in, until someone says a newer one (syncSlice's followJournal). `at` — when: the
  // stamp this device's next plan event would have had; `heard` — when the backup's device had last heard from the others
  // (ms; exportPlan hands it on until this device has); `left` — each of the three balances as the restore left it: the
  // figure with its date, when it was said, whether it rested on a reading, and whether it stands over one for an earlier
  // day (it surely stood in the backup); `pubkey` — the key it was made under: void under another. DEVICE-LOCAL PERSISTED,
  // like restoreUndo. A later restore writes it anew, and follows on what the earlier one left; an Undo leaves it, but for
  // the balances it puts back. null: nothing was restored here, or the plan was reset in place.
  restoreFollows:       { pubkey: string | null; at: number; heard: number; left: Partial<Record<string, { pair: [unknown, unknown]; said: number; rested: boolean; stands: boolean }>> } | null;

  // Phase 4c — plan-events channel (device-local persisted, NOT in SETTINGS_FIELDS/payload; ride ...rest).
  // The append-only PlanEvent log is the source of truth for the plan partition; emitPlanSets is the sole
  // writer, applyPlanFold the pull-side derived-scalar apply. prefsDirty/lastPrefsSyncAt drive the tiny
  // whole-object prefs:v1 channel (tabOrder/hiddenTabs/simpleMode/btcBuyingUnit/venueColors).
  planEvents:              PlanEvent[];
  setPlanEvents:           (v: PlanEvent[]) => void;
  planDirty:               boolean;
  setPlanDirty:            (v: boolean) => void;
  lastPlanEventsSyncAt:    number | null;
  setLastPlanEventsSyncAt: (ts: number) => void;
  // 5c — does this device hold the owner's plan? DEVICE-LOCAL PERSISTED (rides ...rest), NEVER synced. Set once this
  // device applied the relays' plan, a backup was restored here, it minted the key (setKeyProvenance('generated')), or
  // its owner chose "Start a new plan" after a pull found nothing (usePlanLoad.startNewPlanHere) — never inferred from
  // an empty pull. Cleared by a fresh store (Disconnect, the escape hatch), clearViewerData / resetPlanToSeeds, and a
  // rolled-back key stamp. A blob from before 5c derives it at hydration (hydrateDeviceFlags). While a signed-in owner
  // device lacks it, planMissing (lib/nostr/planLoad) refuses every plan-dependent write and publish, plan edits included.
  planLoaded:              boolean;
  setPlanLoaded:           (v: boolean) => void;
  prefsDirty:              boolean;
  setPrefsDirty:           (v: boolean) => void;
  lastPrefsSyncAt:         number | null;
  setLastPrefsSyncAt:      (ts: number) => void;
  emitPlanSets:            (pairs: [PlanField, unknown][], said?: Record<string, number>) => void;   // `said`: a restore's Undo's dated figures (v1.7)
  applyPlanFold:           (folded: Partial<PlanState>) => void;
  emitPrefs:               (patch: Partial<Pick<StoreState, PrefsField>>) => void;
}

// zustand's own set/get handles, passed to every slice creator (so slices never import the store).
export type StoreSet = (partial: Partial<StoreState> | ((s: StoreState) => Partial<StoreState>)) => void;
export type StoreGet = () => StoreState;
