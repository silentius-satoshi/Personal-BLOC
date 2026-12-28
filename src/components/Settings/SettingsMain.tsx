import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useRef, useState, useEffect } from 'react';
import { useStore } from '../../store/useStore';
import { importRelaysFromNip65, publishRelayListToNip65 } from '../../lib/nostr/syncEngine';
import { DevPanel } from './DevPanel';
import { UpdateCheck } from './UpdateCheck';
import { SharingPage } from './SharingPage';
import { ViewerSettings } from './ViewerSettings';
import { BudgetPage } from '../Budget/BudgetPage';
import { BUDGET_ROW, BUDGET_TITLE } from '../Budget/budgetView';
import { NostrAuthGate } from '../Auth/NostrAuthGate';
import { ViewerLoginFlow } from '../Auth/ViewerLoginFlow';
import { RevealRecoveryKey } from './RevealRecoveryKey';
import { RecoveryKeyCeremony } from './RecoveryKeyCeremony';
import { BackupGateInterstitial } from './BackupGateInterstitial';
import { BackupNagCard } from '../Entry/BackupNagCard';
import { isBackupGateSatisfied } from '../../lib/backupGate';
import { downloadPlanBackup } from '../../lib/backup/exportPlan';
import { RestoreBackupFlow } from './RestoreBackupFlow';
import { RestoreUndoCard } from './RestoreUndoCard';
import { useNostrSync } from '../../hooks/useNostrSync';
import { useNow } from '../../hooks/useClock';
import { SyncTooLargeNotice } from './SyncTooLargeNotice';
import { PlanNotLoadedNotice } from './PlanNotLoadedNotice';
import { ClockAheadNotice } from './ClockAheadNotice';
import { useNostr } from '@nostrify/react';
import { resetAndResync, resetAndResyncConfirmMessage } from '../../lib/store/escapeHatch';
import { migrateEncryptedToPlaintext, blobIsPlaintext } from '../../lib/store/storeMigration';
import { isStoreUnlocked } from '../../lib/store/storeCrypto';
import { useMorphoRate, MORPHO_WINDOW } from '../../hooks/useMorphoRate';
import { useRelayStatus } from '../../hooks/useRelayStatus';
import { Toggle } from '../ui/Toggle';
import { NumberInput } from '../ui/NumberInput';
import { CB_LLTV, CB_PLATFORM_FEE_PCT, cbNetApr } from '../../simulation/runCoinbaseLoan';
import { disconnectNostr, reconnectNostr, signOutLocal, signOut, signOutConfirmMessage, identityForgetConfirmMessage } from '../../lib/nostr/disconnect';
import { biometricLabel } from '../../lib/biometricLabel';
import { DEFAULT_RELAYS, addRelay } from '../../lib/nostr/relays';
import { nip19 } from 'nostr-tools';
import { STRIKE_MAX_DRAW_LTV } from '../../simulation/strikeCredit';
import { ALL_IN, ALL_IN_CAPS, fmtUSD, todayLocalISO, typedISODate } from '../../utils/format';
import { coldMovesSinceAnchor } from '../../simulation/logUtils';
import styles from './SettingsMain.module.css';
import YourPlanSection from './YourPlanSection';
import { VenueColorsGroup } from './VenueColorsGroup';
import { COLD_GROUP_LEAD, COLD_FIELD_LABEL, COLD_HOW, coldAsOfLine } from './coldStorageView';
import { useSimpleHere } from '../Layout/useSimpleHere';

// Stable empty-array identity so useRelayStatus opens NO probe sockets unless the Network subpage is actually visible
// (passing a fresh [] each render would re-key the effect; this keeps the join('') dep stable).
const EMPTY_RELAYS: string[] = [];

// Relative-time for the SYNC rows — mirrors ViewerHomeView's relativeAge m/h/d convention, but "never" when
// unsynced and no "updated" prefix (the row already reads "Plan synced · …").
// ts is unix SECONDS — matches event.created_at stored by sync.ts; store units must not change (the
// watermark gate in sync.ts compares in seconds too).
// Pure: `nowMs` is the screen's own minute clock (`useNow(60_000)` in SettingsMain, bound there as `relativeSync`), so
// the rows age while Settings stays open — a `Date.now()` read here kept the minute they first drew until some other
// re-render (syncTick.test.ts).
export function syncAge(ts: number | null, nowMs: number): string {
  if (!ts) return 'never';
  const mins = Math.floor((nowMs / 1000 - ts) / 60);
  if (mins <= 0) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

const ALL_TABS = [
  { key: 'living',    label: 'Living on Bitcoin' },
  { key: 'bloc',      label: 'Smart BLOC'         },
  { key: 'powerlaw',  label: 'Power Law'           },
  { key: 'converter', label: 'Sats'                },
  { key: 'mining',    label: 'Miners'              },
  { key: 'coinbase',  label: 'CB Loan'             },
  { key: 'liqsim',   label: 'Emergency'           },
  { key: 'advisor',   label: 'Advisor'             },
] as const;

const MOVEABLE_KEYS = ['powerlaw', 'converter', 'mining', 'liqsim'];

type TabEntry = typeof ALL_TABS[number];

interface SortableTabRowProps {
  tab:             TabEntry;
  isVisible:       boolean;
  isLastVisible:   boolean;
  isToolTab:       boolean;
  isMoveable:      boolean;
  onToggle:        () => void;
  onLocationToggle: () => void;
  styles:          Record<string, string>;
}

function SortableTabRow({ tab, isVisible, isLastVisible, isToolTab, isMoveable, onToggle, onLocationToggle, styles }: SortableTabRowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: tab.key });

  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`${styles.tabRow} ${isDragging ? styles.tabRowDragging : ''}`}
    >
      <span
        className={styles.dragHandle}
        {...attributes}
        {...listeners}
        title="Drag to reorder"
      >
        ⠿
      </span>
      <span className={`${styles.tabLabel} ${!isVisible ? styles.tabLabelHidden : ''}`}>
        {tab.label}
      </span>
      {isMoveable && (
        <button
          className={`${styles.locationToggle} ${isToolTab ? styles.locationTools : styles.locationMain}`}
          onClick={(e) => { e.stopPropagation(); onLocationToggle(); }}
          title={isToolTab ? 'Move to main bar' : 'Move to Tools dropdown'}
        >
          {isToolTab ? 'Tools' : 'Main'}
        </button>
      )}
      <Toggle value={isVisible} onChange={onToggle} disabled={isLastVisible} />
    </div>
  );
}

// Phase 1 navigation shell: the long scroll becomes a section menu (rows) that drills into subpages.
type SettingsPage = 'menu' | 'identity' | 'sharing' | 'strike' | 'plan' | 'cbloan' | 'customize' | 'network' | 'about' | 'backup' | 'budget';

/** Strike Strategy's non-draw payment field (v1.1, Claude Code's m7): its name and its line. */
export const NDP_FIELD = 'Last non-draw payment';
export const NDP_HINT = "Strike needs one payment a year that isn't a draw to keep your line active. Recording it at a month's sign-off stamps today; set the day you paid here.";

/** Customization's Monthly Mode on a phone (v1.1, Claude Code's m1): what it says in place of the switch's line. */
export const MONTHLY_MODE_ON_A_PHONE = 'A phone always shows Monthly Mode — full mode opens on a computer.';

const SUBPAGE_TITLES: Record<Exclude<SettingsPage, 'menu'>, string> = {
  identity: 'Identity & Security',
  sharing:  'Sharing',
  strike:   'Strike Strategy',
  plan:     'Your plan',
  cbloan:   'Coinbase Loan',
  customize: 'Customization',   // BL15 — was "Display" and "Tabs", two rows for one concern
  network:  'Network',
  about:    'About',
  backup:   'Backup',
  budget:   BUDGET_TITLE,
};

interface SettingsRowProps {
  icon:      string;
  title:     string;
  subtitle?: string;
  onClick:   () => void;
  styles:    Record<string, string>;
  /** Amber highlight on the whole row (the backup breadcrumb). Additive: default false → every other row is
   *  byte-identical. R2c-5b REPLACED the R2c-5 icon dot with this: an 8px dot is an ambient idiom (right on the
   *  nav ⚙, where there's no room for more) but reads as a mystery pixel on a row. Two signals for one state
   *  would be noise, so the row highlight stands alone. Purely visual — `alert` is not a behavior flag. */
  alert?:    boolean;
}

function SettingsRow({ icon, title, subtitle, onClick, styles, alert = false }: SettingsRowProps) {
  return (
    <div
      className={`${styles.settingsRow}${alert ? ` ${styles.settingsRowAlert}` : ''}`}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}
    >
      <span className={styles.settingsRowIcon}>{icon}</span>
      <div className={styles.settingsRowBody}>
        <span className={styles.settingsRowTitle}>{title}</span>
        {subtitle && <span className={styles.settingsRowSubtitle}>{subtitle}</span>}
      </div>
      <span className={styles.settingsRowChevron}>›</span>
    </div>
  );
}

interface SettingsMainProps {
  hideHeader?: boolean;
  /**
   * P3.1 nested back-chain: SettingsMain reports a one-level-back handler to its host so an edge-swipe-back can
   * mirror the header's visible "←". Called with `() => setSettingsPage('menu')` while a subpage is open, `null` on
   * the main list (and on cleanup). The host (AppShell Branch H) chains: subpage-back first, else exit Settings.
   */
  registerBack?: (fn: (() => void) | null) => void;
}

export function SettingsMain({ hideHeader = false, registerBack }: SettingsMainProps) {
  const hiddenTabs          = useStore((s) => s.hiddenTabs);
  const toggleTabVisibility = useStore((s) => s.toggleTabVisibility);
  const previousTab         = useStore((s) => s.previousTab);
  const setActiveTab        = useStore((s) => s.setActiveTab);
  const tabOrder            = useStore((s) => s.tabOrder);
  const setTabOrder         = useStore((s) => s.setTabOrder);
  const toolTabs            = useStore((s) => s.toolTabs);
  const setToolTabs         = useStore((s) => s.setToolTabs);
  // Monthly Mode as drawn on this screen (v1.1, Claude Code's m1): on a phone it is always on — full mode is a computer's —
  // so the switch shows it on and takes no tap there; the synced setting is the computer's to change.
  const { simpleHere, computer } = useSimpleHere();
  const setSimpleMode       = useStore((s) => s.setSimpleMode);
  const devMode             = useStore((s) => s.devMode);
  const viewerMode          = useStore((s) => s.viewerMode);   // hide owner-only sections for a read-only viewer
  const setDevMode          = useStore((s) => s.setDevMode);

  // Phase 1: which settings subpage is showing (local — not threaded through the store/activeTab).
  const [settingsPage, setSettingsPage] = useState<SettingsPage>('menu');
  // Access Layer Redesign Phase 1 — the persistent front-door flows (each renders its own overlay).
  const [accessFlow, setAccessFlow] = useState<null | 'login' | 'viewer'>(null);
  // R2c-1 — the backup ceremony (own overlay; NOT a subpage — a guided reveal+quiz must own the screen).
  const [ceremonyOpen, setCeremonyOpen] = useState(false);
  // Plan Import/Restore — the restore overlay (own screen mid-restore; mirrors ceremonyOpen).
  const [restoreOpen, setRestoreOpen] = useState(false);
  const backupVerifiedAt = useStore((s) => s.backupVerifiedAt);   // for the "Backed up ✓" chip on the entry row
  // R2c-2 ladder rung 3 — Sharing/Network are the hard-gate pages (a generated-unverified key can't publish).
  const keyProvenance = useStore((s) => s.keyProvenance);
  const backupGated   = !isBackupGateSatisfied({ keyProvenance, backupVerifiedAt });

  // Network subpage (P1) — local relay list management.
  const nostrRelays    = useStore((s) => s.nostrRelays);
  const setNostrRelaysAndSync = useStore((s) => s.setNostrRelaysAndSync);   // user-edit path: set + mark dirty → publishes on its own
  const [relayDraft, setRelayDraft] = useState('');
  const [relayError, setRelayError] = useState<string | null>(null);
  const handleAddRelay = () => {
    const result = addRelay(nostrRelays, relayDraft);
    setRelayError(result.error);
    if (!result.error) { setNostrRelaysAndSync(result.list); setRelayDraft(''); }
  };
  const handleRestoreRelays = () => {
    if (!window.confirm('Reset your relay list to the app defaults?')) return;
    setNostrRelaysAndSync([...DEFAULT_RELAYS]);
    setRelayError(null);
  };
  // Network subpage (P2) — NIP-65 import/publish.
  const [relaySyncBusy, setRelaySyncBusy] = useState<'idle' | 'import' | 'publish'>('idle');
  const [relaySyncMsg, setRelaySyncMsg] = useState<string | null>(null);
  const handleImportRelays = async () => {
    if (!window.confirm('Replace your local relay list with the one from your Nostr (NIP-65) profile?')) return;
    setRelaySyncBusy('import'); setRelaySyncMsg(null); setRelayError(null);
    try {
      const r = await importRelaysFromNip65();
      if (r.found && !r.empty) setRelaySyncMsg(`Imported ${r.count} relay${r.count === 1 ? '' : 's'} from your Nostr list.`);
      else if (r.found) setRelaySyncMsg('Your Nostr relay list is empty — keeping your current relays.');
      else setRelaySyncMsg('No relay list found on your Nostr profile — keeping your current relays.');
    } finally { setRelaySyncBusy('idle'); }
  };
  const handlePublishRelays = async () => {
    setRelaySyncBusy('publish'); setRelaySyncMsg(null);
    try {
      const ok = await publishRelayListToNip65();
      setRelaySyncMsg(ok ? 'Published your relay list to Nostr.' : 'Publish failed — try again.');
    } finally { setRelaySyncBusy('idle'); }
  };
  // P3: live per-relay status dots. Unconditional call (rules of hooks), but probe sockets open ONLY while the
  // Network subpage is visible (EMPTY_RELAYS otherwise → no sockets). See useRelayStatus for the owned-probe model.
  const relayStatus = useRelayStatus(settingsPage === 'network' && !backupGated ? nostrRelays : EMPTY_RELAYS);   // no probe sockets behind the interstitial

  // Hidden dev-mode activation: 5 taps on the Build row (reset after 2.5s of inactivity).
  const tapCount  = useRef(0);
  const lastTapAt = useRef(0);
  const handleBuildTap = () => {
    const now = Date.now();
    if (now - lastTapAt.current > 2500) tapCount.current = 0;
    lastTapAt.current = now;
    tapCount.current += 1;
    if (tapCount.current >= 5) {
      tapCount.current = 0;
      setDevMode(!devMode);
    }
  };
  const hasCbLoan           = useStore((s) => s.hasCbLoan);
  const setHasCbLoan        = useStore((s) => s.setHasCbLoan);

  // Don't strand the user on the Coinbase Loan subpage if the loan is turned off (via the menu-row toggle) while there.
  useEffect(() => {
    if (settingsPage === 'cbloan' && !hasCbLoan) setSettingsPage('menu');
  }, [settingsPage, hasCbLoan]);

  // P3.1 nested back-chain — report a one-level-back handler while a subpage is open (null on the list). Placed
  // BEFORE the viewerMode early-return so it runs on both paths (viewer stays 'menu' → always null; ViewerSettings
  // is flat). Host edge-back mirrors the visible ← Settings.
  useEffect(() => {
    registerBack?.(settingsPage === 'menu' ? null : () => setSettingsPage('menu'));
    return () => registerBack?.(null);
  }, [settingsPage, registerBack]);

  const nostrPubkey         = useStore((s) => s.nostrPubkey);
  const nostrSyncing        = useStore((s) => s.nostrSyncing);
  const { triggerSync }     = useNostrSync();
  const { nostr }           = useNostr();   // for the escape-hatch reset & re-sync
  const { rate: morphoRate, loading: morphoLoading } = useMorphoRate();   // Morpho's average (MORPHO_WINDOW), cbBTC/USDC on Base — reference only
  const nostrSigningMethod  = useStore((s) => s.nostrSigningMethod);
  const wrapScheme          = useStore((s) => s.writerKeyWrapMeta?.scheme);   // 'prf' | 'pin' — how the user unlocks
  // R2c-6a: scheme-honest local-key label — a PIN key is never promised a biometric.
  const localMethodLabel    = wrapScheme === 'pin' ? 'PIN · local key' : `${biometricLabel()} · local key`;
  const isAuthenticated     = useStore((s) => s.isAuthenticated);
  const nostrReconnectNeeded = useStore((s) => s.nostrReconnectNeeded);
  const lastPlanEventsSyncAt = useStore((s) => s.lastPlanEventsSyncAt);   // Phase 4e — the plan's channel (was settings:v1)
  const lastRecordsSyncAt   = useStore((s) => s.lastRecordsSyncAt);
  // The SYNC rows' clock: a re-render each minute and when the app is shown again, so "Nm ago" keeps time while
  // Settings stays open (the store's sync stamps change only on a sync).
  const now = useNow(60_000);
  const relativeSync = (ts: number | null): string => syncAge(ts, now);
  // Viewer/sharing config now lives in <SharingPage/> (extracted). Only npubCopied stays here (the
  // Identity page's tap-to-copy also uses it).

  const income      = useStore((s) => s.income);       const setIncome      = useStore((s) => s.setIncome);
  const expenses    = useStore((s) => s.expenses);     const setExpenses    = useStore((s) => s.setExpenses);
  const creditLine  = useStore((s) => s.creditLine);   const setCreditLine  = useStore((s) => s.setCreditLine);
  const blocApr     = useStore((s) => s.blocApr);      const setBlocApr     = useStore((s) => s.setBlocApr);
  const blocMinPaymentSource    = useStore((s) => s.blocMinPaymentSource);
  const setBlocMinPaymentSource = useStore((s) => s.setBlocMinPaymentSource);
  const ndpLastPaidDate         = useStore((s) => s.ndpLastPaidDate);      // v1.1 (m7) — the sidebar's field, here too
  const setNdpLastPaidDate      = useStore((s) => s.setNdpLastPaidDate);
  const blocStatementMinimum    = useStore((s) => s.blocStatementMinimum);
  const setBlocStatementMinimum = useStore((s) => s.setBlocStatementMinimum);
  const blocMinPaymentDueDay    = useStore((s) => s.blocMinPaymentDueDay);
  const setBlocMinPaymentDueDay = useStore((s) => s.setBlocMinPaymentDueDay);

  const advisorActualBlocBalance    = useStore((s) => s.advisorActualBlocBalance);
  const setAdvisorActualBlocBalance = useStore((s) => s.setAdvisorActualBlocBalance);
  const currentBtcHeld              = useStore((s) => s.getCurrentBtcHeld());
  // ⚠ The cold field shows the LIVE total (anchor + journal moves), never the raw anchor. A saved total re-anchors it — the
  // reconciliation — so the field must show what the owner holds: bound to the anchor, re-entering the figure it showed would
  // drop every cold move since. It saves only on its Save or Enter, never as it is typed or on a mere click (BL34–BL35).
  const coldStorageLive             = useStore((s) => s.getCurrentColdBtc());
  const coldStorageBtcAsOf          = useStore((s) => s.coldStorageBtcAsOf);
  const coldMovesSince              = useStore((s) => coldMovesSinceAnchor(s.dayLog, s.coldStorageBtcAsOf));
  const setColdStorageBtc           = useStore((s) => s.setColdStorageBtc);
  const emitBalanceReading          = useStore((s) => s.emitBalanceReading);
  const strikeBtcAvailable          = useStore((s) => s.strikeBtcAvailable);
  const strikeApiConnected          = useStore((s) => s.strikeApiConnected);
  const [npubCopied, setNpubCopied]     = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryMsg, setRecoveryMsg]   = useState<string | null>(null);

  const handleResetAndResync = () => {
    // R2c-6-final: for a generated-unverified key (backupGated) the relay is empty — the confirm warns of permanent loss.
    if (!window.confirm(resetAndResyncConfirmMessage(backupGated))) return;
    setRecoveryBusy(true);
    setRecoveryMsg(null);
    resetAndResync(nostr);   // reload-based: clears encryption state + reloads; the normal boot unlock → syncNow repopulates from the relay
  };

  // 3a.5: user-facing decrypt-back opt-out (turn OFF at-rest encryption). Safe order — decrypt + VERIFY-before-
  // overwrite FIRST (plaintext written to disk), THEN clear the flag, THEN reload. A failed decrypt short-circuits
  // before the flag is touched → encryption stays on, blob untouched, nothing lost.
  const [decryptBusy, setDecryptBusy] = useState(false);
  const [decryptMsg, setDecryptMsg]   = useState<string | null>(null);
  // Show ONLY when there's an encrypted blob AND the key is in memory (post-unlock) — a plaintext or locked user
  // never sees it (a locked user has no key to decrypt with anyway).
  const showDecryptBack = !blobIsPlaintext() && isStoreUnlocked() &&
    (() => { try { return localStorage.getItem('personal-bloc-store') != null; } catch { return false; } })();
  const handleDecryptBack = async () => {
    setDecryptBusy(true);
    setDecryptMsg(null);
    try {
      const ok = await migrateEncryptedToPlaintext();
      if (!ok) {
        setDecryptMsg('Could not decrypt — encryption left on, your data is unchanged. Try again after unlocking.');
        setDecryptBusy(false);
        return;
      }
      try { localStorage.removeItem('personal-bloc-store-enc-enabled'); } catch { /* noop */ }
      setDecryptMsg('Encryption turned off. Reloading…');
      setTimeout(() => window.location.reload(), 600);
    } catch {
      setDecryptMsg('Could not decrypt — encryption left on, your data is unchanged.');
      setDecryptBusy(false);
    }
  };
  const advisorStartDate            = useStore((s) => s.advisorStartDate);
  const setAdvisorStartDate         = useStore((s) => s.setAdvisorStartDate);
  const showMiningInLog             = useStore((s) => s.showMiningInLog);
  const setShowMiningInLog          = useStore((s) => s.setShowMiningInLog);
  const almanacLiveEnabled          = useStore((s) => s.almanacLiveEnabled);
  const setAlmanacLiveEnabled       = useStore((s) => s.setAlmanacLiveEnabled);
  const setAlmanacLiveConsented     = useStore((s) => s.setAlmanacLiveConsented);

  const cbLoanBalance         = useStore((s) => s.cbLoanBalance);         const setCbLoanBalance         = useStore((s) => s.setCbLoanBalance);
  const cbCollateralBtc       = useStore((s) => s.cbCollateralBtc);       const setCbCollateralBtc       = useStore((s) => s.setCbCollateralBtc);
  const cbAprPct              = useStore((s) => s.cbAprPct);              const setCbAprPct              = useStore((s) => s.setCbAprPct);
  const cbLiquidationPrice    = useStore((s) => s.cbLiquidationPrice);    const setCbLiquidationPrice    = useStore((s) => s.setCbLiquidationPrice);
  const cbLtvTriggerPct       = useStore((s) => s.cbLtvTriggerPct);       const setCbLtvTriggerPct       = useStore((s) => s.setCbLtvTriggerPct);
  const cbLtvTargetPct        = useStore((s) => s.cbLtvTargetPct);        const setCbLtvTargetPct        = useStore((s) => s.setCbLtvTargetPct);
  const cbLtvAction           = useStore((s) => s.cbLtvAction);           const setCbLtvAction           = useStore((s) => s.setCbLtvAction);

  const visibleCount = ALL_TABS.filter((t) => !hiddenTabs.includes(t.key)).length;

  const toggleToolLocation = (key: string) => {
    if (toolTabs.includes(key)) {
      setToolTabs(toolTabs.filter((k) => k !== key));
    } else {
      setToolTabs([...toolTabs, key]);
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = tabOrder.indexOf(String(active.id));
    const newIndex = tabOrder.indexOf(String(over.id));
    if (oldIndex === -1 || newIndex === -1) return;
    setTabOrder(arrayMove(tabOrder, oldIndex, newIndex));
  };

  const orderedTabs: TabEntry[] = [
    ...tabOrder
      .map((key) => ALL_TABS.find((t) => t.key === key))
      .filter((t): t is TabEntry => t !== undefined),
    ...ALL_TABS.filter((t) => !tabOrder.includes(t.key)),
  ];

  // Viewer V4 — a viewer gets the purpose-built FLAT settings screen, NOT the owner menu/subpages
  // (a viewer never reaches accessFlow — those rows are !viewerMode). AppShell mounts this as
  // <SettingsMain hideHeader/> inside .simpleModeSettings, which supplies the header and its "←".
  if (viewerMode) {
    return (
      <div className={styles.main}>
        {!hideHeader && (
          <div className={styles.header}>
            <button className={styles.backBtn} onClick={() => setActiveTab(previousTab)}>← Back</button>
            <h2 className={styles.title}>Settings</h2>
          </div>
        )}
        <ViewerSettings />
      </div>
    );
  }

  return (
    <div className={styles.main}>
      {settingsPage === 'menu' && (
        <>
          {!hideHeader && (
            <div className={styles.header}>
              <button className={styles.backBtn} onClick={() => setActiveTab(previousTab)}>
                ← Back
              </button>
              <h2 className={styles.title}>Settings</h2>
            </div>
          )}

          {viewerMode && (
            <p className={styles.sectionDescription}>
              You're viewing a shared plan, read-only. Manage your viewing key from the banner.
            </p>
          )}

          {/* R2c-5b — the nag also greets a user who opens Settings. Menu-only (never a subpage), and OUTSIDE
              .settingsMenu so its own margins don't fight that container's flex gap. Owner-only structurally
              (the viewerMode early-return to <ViewerSettings/> precedes this) AND by its own self-gate.
              ⚠ It owns a SECOND, independent ceremonyOpen overlay alongside SettingsMain's own (for the RECOVERY
              button). Harmless: separate local state, and a single tap can only open one. */}
          <BackupNagCard />

          <div className={styles.settingsMenu}>
            {/* Access Layer Redesign Phase 1 — persistent front-door doors (the lockout fix). Top of menu,
                no drill-down, so they're found the moment Settings opens. Owner-only (a viewer's exit is V4). */}
            {!viewerMode && <div className={styles.settingsGroupLabel}>ACCESS</div>}
            {/* Phase 2: hide the "sign in" door once authed — Identity & Security is the connected-identity home
                (a duplicate sign-in row over-promises). Serves pre-1.5 local-owner-not-authed + post-key-removal. */}
            {!viewerMode && !isAuthenticated && <SettingsRow icon="🔑" title="Connect Nostr identity" subtitle="Sign in to sync this plan across devices" onClick={() => setAccessFlow('login')} styles={styles} />}
            {!viewerMode && <SettingsRow icon="👁" title="Connect to a shared plan" subtitle="Switch this device to viewing someone's plan" onClick={() => { if (window.confirm('This switches this device to viewing someone else’s plan and clears your current plan. Continue?')) setAccessFlow('viewer'); }} styles={styles} />}
            {/* Breadcrumb rung 2 — reuses the `backupGated` already computed above (never recomputed).
                ⚠⚠ THIS ROW STAYS NAVIGATION. Do NOT "helpfully" wire it to open the ceremony when backupGated.
                The row opens the identity subpage, where reveal-key / backup-plan / reset-&-re-sync /
                decrypt-back all live — a gated user still needs every one of them. Auto-triggering on transient
                gate state would silently change what the row DOES once the user verifies. The highlight says
                "the thing you want is in here"; the button inside is the trigger. The ceremony has exactly two
                triggers: the nag's "Save it now" and RECOVERY's "Save your Recovery Key".
                ⚠ The `nostrSigningMethod === 'local'` term keeps the breadcrumb from pointing at a page with no
                ceremony: the "Save your Recovery Key" button + RevealRecoveryKey render ONLY for a local signer,
                so on a NIP-07/NIP-46 signer the Identity page has nothing to reach. Today this is a NO-OP —
                a 'generated' key is always minted locally by OwnerKeySetup (which sets method 'local'), and
                disconnectNostr clears provenance, so backupGated ⇒ local. It is DEFENSIVE, not a live fix:
                it makes the "generated key on an external signer" state (which shouldn't exist) render
                correctly rather than misleadingly. Don't delete it as dead code. */}
            {!viewerMode && <SettingsRow icon="🔑" title="Identity & Security" subtitle="Nostr login, sync, recovery" onClick={() => setSettingsPage('identity')} styles={styles} alert={backupGated && nostrSigningMethod === 'local'} />}
            {!viewerMode && <SettingsRow icon="💾" title="Backup" subtitle="Download a copy of your plan" onClick={() => setSettingsPage('backup')} styles={styles} />}
            {!viewerMode && <SettingsRow icon="👥" title="Sharing" subtitle="Let someone you trust follow your plan" onClick={() => setSettingsPage('sharing')} styles={styles} />}
            {!viewerMode && <SettingsRow icon="⚡" title="Strike Strategy" subtitle="Budget, BLOC, collateral, start date, cold storage" onClick={() => setSettingsPage('strike')} styles={styles} />}
            {!viewerMode && <SettingsRow icon="🧭" title="Your plan" subtitle="Your goal, and the support policy's limits and zones" onClick={() => setSettingsPage('plan')} styles={styles} />}
            {!viewerMode && (
              <div
                className={`${styles.settingsRow} ${!hasCbLoan ? styles.settingsRowDisabled : ''}`}
                role={hasCbLoan ? 'button' : undefined}
                tabIndex={hasCbLoan ? 0 : undefined}
                onClick={hasCbLoan ? () => setSettingsPage('cbloan') : undefined}
                onKeyDown={hasCbLoan ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSettingsPage('cbloan'); } } : undefined}
              >
                <span className={styles.settingsRowIcon}>🏦</span>
                <div className={styles.settingsRowBody}>
                  <span className={styles.settingsRowTitle}>Coinbase Loan</span>
                  <span className={styles.settingsRowSubtitle}>{hasCbLoan ? 'Balance, collateral, APR, crash-day trigger' : 'Turn on if you have a Coinbase/Morpho loan'}</span>
                </div>
                {/* the toggle is the only interactive element when the loan is off; stopPropagation so toggling never navigates */}
                <span className={styles.settingsRowToggle} onClick={(e) => e.stopPropagation()}>
                  <Toggle value={hasCbLoan} onChange={setHasCbLoan} />
                </span>
                {hasCbLoan && <span className={styles.settingsRowChevron}>›</span>}
              </div>
            )}
            {/* BL15 — one page for how the app looks: Monthly Mode, the display groups, the venue colours, the tabs. The
                owner's alone, as this whole menu is: a viewer gets <ViewerSettings/> above and never reaches it (a trusted
                viewer wears the owner's colours all the same — its snapshot carries them). */}
            <SettingsRow icon="🎨" title="Customization" subtitle="Display, venue colors, tabs" onClick={() => setSettingsPage('customize')} styles={styles} />
            {!viewerMode && <SettingsRow icon="🌐" title="Network" subtitle="Relays & connections" onClick={() => setSettingsPage('network')} styles={styles} />}
            <SettingsRow icon="ℹ️" title="About" subtitle="Build info" onClick={() => setSettingsPage('about')} styles={styles} />
            {/* The household budget's skeleton (docs/claude/budget.md): the owner's, behind Developer mode until it can keep what is typed. */}
            {!viewerMode && devMode && <SettingsRow icon="🧾" title={BUDGET_TITLE} subtitle={BUDGET_ROW} onClick={() => setSettingsPage('budget')} styles={styles} />}
          </div>

          {/* Sign out — LAST item, the conventional place people scroll to. Deliberately OUTSIDE .settingsMenu so
              its margins don't fight that container's flex gap (same rationale as BackupNagCard above it).
              Owner-only STRUCTURALLY: the viewerMode early-return to <ViewerSettings/> precedes this whole block.
              Method-aware — see signOut()'s header for why nip07 must not use reconnectNostr. */}
          {nostrPubkey && nostrSigningMethod && (
            <button
              className={styles.signOutBottom}
              onClick={() => {
                if (!window.confirm(signOutConfirmMessage(nostrSigningMethod, wrapScheme))) return;
                signOut(nostrSigningMethod);
              }}
            >
              Sign out
            </button>
          )}
        </>
      )}

      {settingsPage !== 'menu' && (
        <div className={styles.subHeader}>
          <button className={styles.subBackBtn} onClick={() => setSettingsPage('menu')}>← Settings</button>
          <h2 className={styles.subTitle}>{SUBPAGE_TITLES[settingsPage]}</h2>
        </div>
      )}

      {settingsPage === 'customize' && (
        <div className={styles.simpleModeToggle}>
          <div className={styles.simpleModeLabel}>
            <span className={styles.simpleModeTitle}>Monthly Mode</span>
            <span className={styles.simpleModeDesc}>
              {computer ? 'Shows only your monthly plan — hides all charts and details' : MONTHLY_MODE_ON_A_PHONE}
            </span>
          </div>
          <Toggle value={simpleHere} onChange={setSimpleMode} disabled={!computer} />
        </div>
      )}

      {settingsPage === 'identity' && !viewerMode && (
      <div className={styles.section}>
        <div className={styles.sectionTitle}>NOSTR IDENTITY</div>

        {nostrPubkey ? (
          <>
          {/* IDENTITY CARD (hero) — npub · method chip · connection status */}
          <div className={styles.identityCard}>
            <div className={styles.identityRing}>₿</div>
            <div className={styles.identityCardBody}>
              <button
                className={styles.identityNpub}
                onClick={() => {
                  try {
                    const npub = nip19.npubEncode(nostrPubkey);
                    navigator.clipboard?.writeText(npub);
                    setNpubCopied(true);
                    setTimeout(() => setNpubCopied(false), 1500);
                  } catch { /* nostrPubkey not valid hex — no-op */ }
                }}
              >
                <span className={styles.identityNpubText}>
                  {(() => { try { const n = nip19.npubEncode(nostrPubkey); return `${n.slice(0, 14)}…${n.slice(-6)}`; } catch { return `${nostrPubkey.slice(0, 8)}…${nostrPubkey.slice(-8)}`; } })()}
                </span>
                <span className={styles.identityCopyHint}>{npubCopied ? 'Copied ✓' : 'tap to copy'}</span>
              </button>
              <div className={styles.identityMeta}>
                <span className={styles.identityChip}>
                  {nostrSigningMethod === 'local' ? localMethodLabel : nostrSigningMethod === 'nip07' ? 'Extension (NIP-07)' : 'Remote signer (NIP-46)'}
                </span>
                <span className={styles.identityStatus}>
                  <span className={nostrReconnectNeeded ? styles.identityDotWarn : styles.identityDotOn} />
                  {nostrReconnectNeeded ? 'Reconnect needed' : 'Connected'}
                </span>
              </div>
            </div>
          </div>

          {/* SYNC */}
          <div className={styles.settingsGroupLabel}>SYNC</div>
          <div className={styles.syncRow}><span className={styles.syncRowLabel}>Plan synced</span><span className={styles.syncRowValue}>{relativeSync(lastPlanEventsSyncAt)}</span></div>
          <div className={styles.syncRow}><span className={styles.syncRowLabel}>Records synced</span><span className={styles.syncRowValue}>{relativeSync(lastRecordsSyncAt)}</span></div>
          <SyncTooLargeNotice />
          <PlanNotLoadedNotice />
          <ClockAheadNotice />
          <button onClick={triggerSync} disabled={nostrSyncing} className={styles.syncButton}>
            {nostrSyncing ? 'Syncing…' : '↻ Sync now'}
          </button>

          {/* THIS DEVICE — one exit row per method (local: Remove local key · nip07/46: Disconnect) */}
          <div className={styles.settingsGroupLabel}>THIS DEVICE</div>
          <div className={styles.syncRow}>
            <span className={styles.syncRowLabel}>Signing method</span>
            <span className={styles.syncRowValue}>{nostrSigningMethod === 'local' ? localMethodLabel : nostrSigningMethod === 'nip07' ? 'Extension (NIP-07)' : 'Remote signer (NIP-46)'}</span>
          </div>
          {nostrSigningMethod !== 'local' && nostrReconnectNeeded && (
            <button className={styles.nostrReconnectBtn} onClick={() => reconnectNostr()}>Reconnect</button>
          )}
          {nostrSigningMethod === 'local' ? (
            <>
            {/* Sign out sits ABOVE Remove local key: it's the common action, and the two must read as different
                weights — neutral/reversible vs red/destructive. Conflating them costs the user their only key. */}
            <button
              className={styles.signOutBtn}
              onClick={() => {
                const unlockWith = wrapScheme === 'pin' ? 'your PIN' : biometricLabel();
                if (!window.confirm(`Sign out of this device? Your key stays saved here — unlock with ${unlockWith} to sign back in.`)) return;
                signOutLocal();
              }}
            >
              Sign out
            </button>
            <button
              className={styles.nostrDisconnectBtn}
              onClick={() => {
                if (!window.confirm(identityForgetConfirmMessage('remove-key', backupGated))) return;
                const s = useStore.getState();
                // The two local-key-specific clears disconnectNostr lacks. Everything else it owns: the identity,
                // keyProvenance/backupVerifiedAt, the plan wipe (enc flag + {ct,iv} blob + key + the rest), reload.
                s.setWriterKeyWrapped(null);
                s.setWriterKeyWrapMeta(null);
                disconnectNostr();
              }}
            >
              Remove local key
            </button>
            </>
          ) : (
            <button
              className={styles.nostrDisconnectBtn}
              onClick={() => { if (window.confirm(identityForgetConfirmMessage('disconnect', backupGated))) disconnectNostr(); }}
            >
              Disconnect
            </button>
          )}

          {/* RECOVERY — save (ceremony) · reveal key (local) · backup plan · reset & re-sync · decrypt-back (when enc on) */}
          <div className={styles.settingsGroupLabel}>RECOVERY</div>
          {/* R2c-1 — the guided backup ceremony (the primary CTA); RevealRecoveryKey below is the quiet view-only utility.
              Breadcrumb rung 3 — THE TERMINUS. This button and the nag's "Save it now" are the ONLY two ceremony
              triggers (see the Identity row's comment for why the row is not a third).
              R2c-5b: the gated state is now a full amber highlight + a "· Not backed up" chip mirroring the green
              "· Backed up ✓" one, rather than a bare dot. The two chips are MUTUALLY EXCLUSIVE by construction:
              backupGated ⇒ backupVerifiedAt == null, and the chip renders only when backupVerifiedAt != null.
              ⚠ The nav ⚙ dot, the row highlight, this button and the nag all subscribe keyProvenance +
              backupVerifiedAt, so the ceremony's stamp clears every one reactively. No imperative cleanup. */}
          {nostrSigningMethod === 'local' && (
            <button
              className={`${styles.nostrReconnectBtn}${backupGated ? ` ${styles.recoveryCtaAlert}` : ''}`}
              onClick={() => setCeremonyOpen(true)}
            >
              Save your Recovery Key
              {backupGated && <span className={styles.notBackedUpChip}> · Not backed up</span>}
              {backupVerifiedAt != null && <span className={styles.backedUpChip}> · Backed up ✓ {new Date(backupVerifiedAt).toLocaleDateString()}</span>}
            </button>
          )}
          {nostrSigningMethod === 'local' && <RevealRecoveryKey />}
          <button className={styles.nostrReconnectBtn} onClick={() => setSettingsPage('backup')}>Backup plan</button>
          <button onClick={handleResetAndResync} disabled={recoveryBusy} className={styles.nostrReconnectBtn}>
            {recoveryBusy ? 'Resetting…' : 'Reset local data & re-sync from relays'}
          </button>
          {recoveryMsg && <p className={styles.nostrWarning}>{recoveryMsg}</p>}
          {showDecryptBack && (
            <>
              <button onClick={handleDecryptBack} disabled={decryptBusy} className={styles.nostrReconnectBtn}>
                {decryptBusy ? 'Decrypting…' : 'Turn off at-rest encryption (decrypt local data)'}
              </button>
              {decryptMsg && <p className={styles.nostrWarning}>{decryptMsg}</p>}
            </>
          )}

          <span className={styles.fieldHint}>Your key is encrypted at rest and never stored in plain text.</span>
          </>
        ) : (
          <span className={styles.fieldHint}>
            No identity connected on this device. Use “Connect Nostr identity” from the Settings menu to sign in.
          </span>
        )}
      </div>
      )}

      {settingsPage === 'sharing' && !viewerMode && (backupGated
        ? <div className={styles.section}><BackupGateInterstitial onBack={() => setSettingsPage('menu')} /></div>
        : <SharingPage />)}

      {/* The plan of record (Run 1, D2) — the one place the owner edits the saved plan; owner-only, like every plan edit here. */}
      {settingsPage === 'plan' && !viewerMode && <YourPlanSection styles={styles} />}

      {settingsPage === 'budget' && !viewerMode && <BudgetPage />}

      {settingsPage === 'strike' && !viewerMode && (
      <div className={styles.section}>
        <div className={styles.setupGroup}>
          <div className={styles.setupGroupLabel}>BUDGET</div>
          <NumberInput label="Monthly income"   value={income}   onChange={setIncome}   prefix="$" min={0} step={100} save="leave" />
          <NumberInput label="Monthly expenses" value={expenses} onChange={setExpenses} prefix="$" min={0} step={100} save="leave" />
        </div>

        <div className={styles.setupGroup}>
          <div className={styles.setupGroupLabel}>STRIKE BLOC</div>
          <div className={styles.strikeStatusRow}>
            <span className={strikeApiConnected ? styles.strikeStatusDotOn : styles.strikeStatusDotOff} />
            <span className={styles.strikeStatusLabel}>
              Strike API · {strikeApiConnected ? 'Connected' : 'Not connected'}
            </span>
          </div>
          <div className={styles.setupFieldGroup}>
            <NumberInput label="Initial credit line" value={creditLine} onChange={setCreditLine} prefix="$" min={0} step={500} save="leave" />
            <span className={styles.fieldHint}>
              Your approved max draw — available credit adjusts with BTC price below{' '}
              {currentBtcHeld > 0 ? fmtUSD(creditLine / (currentBtcHeld * STRIKE_MAX_DRAW_LTV)) : '—'}
            </span>
          </div>
          {/* Reality edit — BL35: its Save (a 'button' field) emits ONE journaled balanceReading carrying strikeCollateral,
              which re-anchors getCurrentBtcHeld (v20). A click, or typing, emits nothing (numberCommit). */}
          <div className={styles.setupFieldGroup}>
            <NumberInput
              label="Current BTC collateral"
              value={currentBtcHeld}
              onChange={(v) => emitBalanceReading({ strikeCollateral: v })}
              prefix="₿"
              min={0}
              step={0.001}
              save="button"
            />
            <span className={styles.fieldHint}>Your current BTC in Strike. Saving it logs a balance reading that re-anchors your collateral — your plan, the Safety card and the Emergency Console read it.</span>
          </div>
          {strikeApiConnected && strikeBtcAvailable !== null && (
            <div className={styles.setupFieldGroup}>
              <NumberInput
                label="Spendable BTC (dry powder)"
                value={strikeBtcAvailable}
                onChange={() => {}}            // no-op; read-only, live-fetched from Strike
                prefix="₿"
                decimals={8}                   // sat precision, matches the collateral fields
                readOnly
                valueColor="var(--text-muted)" // muted/neutral — NOT collateral, NOT the orange baseline, NOT green delta
                save="live"
              />
              <span className={styles.fieldHint}>
                Spendable BTC held in Strike — NOT pledged as collateral, does not affect your LTV. Live from the Strike API.
              </span>
            </div>
          )}
          <NumberInput label="BLOC APR"        value={blocApr}          onChange={setBlocApr}          min={0} step={0.1} save="leave" />

          {/* §2b — MINIMUM PAYMENT group (source policy + this month's statement figure + due day) */}
          <div className={styles.setupFieldGroup}>
            <span className={styles.setupFieldLabel}>MINIMUM PAYMENT</span>
            <div className={styles.strategyPills}>
              <button
                className={`${styles.strategyPill} ${blocMinPaymentSource === 'income' ? styles.strategyPillActive : ''}`}
                onClick={() => setBlocMinPaymentSource('income')}
              >Pay from income</button>
              <button
                className={`${styles.strategyPill} ${blocMinPaymentSource === 'roll' ? styles.strategyPillActive : ''}`}
                onClick={() => setBlocMinPaymentSource('roll')}
              >Roll into line</button>
            </div>
            <span className={styles.fieldHint}>
              {blocMinPaymentSource === 'roll'
                ? 'Roll: the payment is drawn from the line and accrues interest; requires an annual non-draw payment.'
                : 'Income: paid from your paycheck — keeps the balance from compounding.'}
            </span>
            <NumberInput
              label="This month's amount"
              value={blocStatementMinimum ?? 0}
              onChange={(v) => setBlocStatementMinimum(v > 0 ? v : null)}
              prefix="$"
              min={0}
              step={1}
              save="leave"
            />
            <span className={styles.fieldHint}>
              From your Strike monthly statement (billed the 1st){blocStatementMinimum == null ? ' — blank uses the computed estimate.' : '.'}
            </span>
            <NumberInput label="Due day" value={blocMinPaymentDueDay} onChange={setBlocMinPaymentDueDay} min={1} max={28} step={1} save="leave" />
            <span className={styles.fieldHint}>Strike's default is the 15th.</span>
          </div>
          {/* v1.1 (Claude Code's m7) — the annual non-draw payment's day: the Advisor sidebar's own field, and its home on a
              phone, which has no sidebar (full mode is a computer's, BL67). Only while minimums roll into the line, as
              there. A day picked is saved at once, as the strategy start's is; a cleared field writes nothing (Sweep 3) —
              Clear clears. A month's sign-off that records it still stamps today. */}
          {blocMinPaymentSource === 'roll' && (
            <div className={styles.setupFieldGroup}>
              <span className={styles.setupFieldLabel}>{NDP_FIELD}</span>
              <div className={styles.ndpRow}>
                <input
                  type="date"
                  className={styles.setupDateInput}
                  aria-label={NDP_FIELD}
                  value={ndpLastPaidDate ?? ''}
                  max={todayLocalISO()}
                  onChange={(e) => {
                    const paid = typedISODate(e.target.value);
                    if (paid !== null) setNdpLastPaidDate(paid);
                  }}
                />
                {ndpLastPaidDate !== null && (
                  <button type="button" className={styles.signOutBtn} onClick={() => setNdpLastPaidDate(null)}>Clear</button>
                )}
              </div>
              <span className={styles.fieldHint}>{NDP_HINT}</span>
            </div>
          )}
          <div className={styles.setupFieldGroup}>
            <NumberInput label="Amount Drawn" value={advisorActualBlocBalance} onChange={setAdvisorActualBlocBalance} prefix="$" min={0} step={100} save="button" />
            <span className={styles.fieldHint}>Current outstanding BLOC draw balance.</span>
          </div>
          <div className={styles.setupFieldGroup}>
            <span className={styles.setupFieldLabel}>Strategy start date</span>
            <input
              type="date"
              className={styles.setupDateInput}
              value={advisorStartDate}
              max={todayLocalISO()}
              onChange={(e) => {
                const start = typedISODate(e.target.value);   // Sweep 3 — a cleared field writes nothing
                if (start !== null) setAdvisorStartDate(start);
              }}
            />
          </div>
        </div>

        {/* BL33 — COLD STORAGE, its own group after the Strike BLOC's: a HOLDINGS fact, neither a Strike setting nor a
            Coinbase-loan one. Deliberately NOT gated on hasCbLoan: self-custodied coins exist whether or not you have a
            loan. ⚠ The field is bound to the LIVE total (coldStorageLive, above), never the anchor. */}
        <div className={styles.setupGroup}>
          <div className={styles.setupGroupLabel}>COLD STORAGE</div>
          <p className={styles.fieldHint}>{COLD_GROUP_LEAD}</p>
          <div className={styles.setupFieldGroup}>
            <NumberInput
              label={COLD_FIELD_LABEL}
              ariaLabel={COLD_FIELD_LABEL}
              value={coldStorageLive}
              onChange={setColdStorageBtc}
              prefix="₿"
              min={0}
              step={0.001}
              decimals={8}                   // sat precision — the live total is a sum, so never show float noise
              save="button"
            />
            <span className={styles.fieldHint}>{coldAsOfLine(coldStorageBtcAsOf, coldMovesSince)}</span>
            <span className={styles.fieldHint}>{COLD_HOW}</span>
          </div>
        </div>
      </div>
      )}

      {settingsPage === 'customize' && !viewerMode && (
      <div className={styles.section}>
        {!hiddenTabs.includes('mining') && (
          <div className={styles.setupGroup}>
            <div className={styles.setupGroupLabel}>MONTHLY LOG</div>
            <div className={styles.cbLoanToggleRow}>
              <div className={styles.cbLoanToggleLabel}>
                <span className={styles.cbLoanToggleTitle}>Include mining sats in monthly log</span>
              </div>
              <Toggle value={showMiningInLog} onChange={setShowMiningInLog} />
            </div>
          </div>
        )}

        {/* The plan of record (Run 2): the Monthly Playbook card has no Strike or Coinbase bar, so their two toggles left
            with them. The store keeps showPlan*Bar, inert (device-local display prefs; never synced). */}
        <div className={styles.setupGroup}>
          <div className={styles.setupGroupLabel}>ALMANAC</div>
          <div className={styles.cbLoanToggleRow}>
            <div className={styles.cbLoanToggleLabel}>
              <span className={styles.cbLoanToggleTitle}>Live block height</span>
              <span className={styles.cbLoanToggleDesc}>
                Fetches the current block from mempool.space, blockstream.info, blockchain.info, or
                blockchair — block height only, no identity. Off = local estimate.
              </span>
            </div>
            <Toggle
              value={almanacLiveEnabled}
              onChange={(v) => {
                if (v) {
                  setAlmanacLiveConsented(true);   // the host list above satisfies the disclosure
                  setAlmanacLiveEnabled(true);
                } else {
                  setAlmanacLiveEnabled(false);
                }
              }}
            />
          </div>
        </div>

        <VenueColorsGroup styles={styles} />
      </div>
      )}

      {settingsPage === 'cbloan' && !viewerMode && (
      <div className={styles.section}>
        <div className={styles.setupGroup}>
          <div className={styles.setupGroupLabel}>COINBASE LOAN</div>
          {hasCbLoan && (
            <>
              {/* Run 4 (D3) — no payment strategy: the plan of record repays Coinbase (the support policy), and the
                  crash-day thresholds below — the Emergency Console's — apply to every Coinbase loan. */}
              <NumberInput label="Loan balance"   value={cbLoanBalance}   onChange={setCbLoanBalance}   prefix="$" min={0} step={1000} save="button" />
              <div className={styles.setupFieldGroup}>
                <NumberInput label="BTC collateral" value={cbCollateralBtc} onChange={setCbCollateralBtc} prefix="₿" min={0} step={0.001} save="button" />
                <span className={styles.fieldHint}>BTC pledged to your Coinbase/Morpho loan.</span>
              </div>
              <div className={styles.setupFieldGroup}>
                <NumberInput label="APR"             value={cbAprPct}           onChange={setCbAprPct}           min={0} step={0.01} save="leave" />
                {morphoRate.borrowApy !== null ? (
                  <>
                    <span className={styles.fieldHint}>
                      Morpho cbBTC/USDC (Base), {MORPHO_WINDOW.words}: {morphoRate.borrowApy.toFixed(2)}% ·
                      {' '}{ALL_IN} {cbNetApr(morphoRate.borrowApy)!.toFixed(2)}% with Coinbase's
                      {' '}{CB_PLATFORM_FEE_PCT}% platform fee. Enter the {ALL_IN_CAPS} figure here.
                    </span>
                    {/* Same fix as SafetyDashboard: compare to the all-in rate, or this fires forever. */}
                    {Math.abs(cbNetApr(morphoRate.borrowApy)! - cbAprPct) > 1 && (
                      <span className={styles.fieldHint}>Your APR differs from Morpho's {MORPHO_WINDOW.words}, {ALL_IN}.</span>
                    )}
                  </>
                ) : (
                  <span className={styles.fieldHint}>
                    {morphoLoading ? 'checking Morpho rate…' : 'Morpho market rate unavailable'}
                  </span>
                )}
              </div>
              {/* The crash day (D3 keeps the trigger and the target for it): the console's waiting card and restore target,
                  the price alert, the suggested line and Safety's marker. */}
              <div className={styles.setupFieldGroup}>
                <span className={styles.setupFieldLabel}>ACTION AT TRIGGER</span>
                <div className={styles.strategyPills}>
                  <button
                    className={`${styles.strategyPill} ${cbLtvAction === 'paydown' ? styles.strategyPillActive : ''}`}
                    onClick={() => setCbLtvAction('paydown')}
                  >Paydown</button>
                  <button
                    className={`${styles.strategyPill} ${cbLtvAction === 'addCollateral' ? styles.strategyPillActive : ''}`}
                    onClick={() => setCbLtvAction('addCollateral')}
                  >Add collateral</button>
                </div>
                {cbLtvAction === 'addCollateral' && (
                  <span className={styles.fieldHint}>Add-collateral shapes logging and guidance only for now.</span>
                )}
              </div>
              <NumberInput label="Draw trigger LTV" value={cbLtvTriggerPct} onChange={setCbLtvTriggerPct} min={0} max={85} step={1} save="leave" />
              <NumberInput
                label={cbLtvAction === 'addCollateral' ? 'Reduce to LTV' : 'Pay down to LTV'}
                value={cbLtvTargetPct}
                onChange={setCbLtvTargetPct}
                min={0}
                max={85}
                step={1}
                save="leave"
              />
              {/* Run 3 — the rotate-back level left with its last reader (the Advisor's refill, off every screen). */}
              {!(cbLtvTargetPct < cbLtvTriggerPct && cbLtvTriggerPct < 86) && (
                <span className={styles.fieldHint} style={{ color: 'var(--amber)' }}>
                  Thresholds must satisfy target &lt; trigger &lt; 86% (Morpho liquidation).
                </span>
              )}
              <div className={styles.setupFieldGroup}>
                <NumberInput label="Liquidation price" value={cbLiquidationPrice} onChange={setCbLiquidationPrice} prefix="$" min={0} step={100} save="button" />
                <span className={styles.fieldHint}>Enter the exact figure Coinbase shows in your Loan Center.</span>
                {(() => {
                  const implied = cbCollateralBtc > 0 ? cbLoanBalance / (cbCollateralBtc * CB_LLTV) : 0;
                  const deviation = cbLiquidationPrice > 0 && implied > 0
                    ? Math.abs(cbLiquidationPrice - implied) / implied : 0;
                  return implied > 0 ? (
                    <span className={styles.fieldHint} style={{ color: deviation > 0.02 ? 'var(--amber)' : undefined }}>
                      Implied from balance ÷ (collateral × 86%): {fmtUSD(implied)}
                    </span>
                  ) : null;
                })()}
              </div>
            </>
          )}
        </div>
      </div>
      )}

      {settingsPage === 'customize' && !viewerMode && (
      <div className={styles.section}>
        <div className={styles.sectionTitle}>TAB VISIBILITY & ORDER</div>
        <div className={styles.sectionDescription}>
          Drag ⠿ to reorder. Toggle visibility. Use Main/Tools to move between bar and dropdown.
        </div>

        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={tabOrder} strategy={verticalListSortingStrategy}>
            <div className={styles.tabList}>
              {orderedTabs.map((tab) => {
                const isVisible      = !hiddenTabs.includes(tab.key);
                const isLastVisible  = isVisible && visibleCount === 1;
                const isToolTab      = toolTabs.includes(tab.key);
                const isMoveable     = MOVEABLE_KEYS.includes(tab.key);

                return (
                  <SortableTabRow
                    key={tab.key}
                    tab={tab}
                    isVisible={isVisible}
                    isLastVisible={isLastVisible}
                    isToolTab={isToolTab}
                    isMoveable={isMoveable}
                    onToggle={() => { if (!isLastVisible) toggleTabVisibility(tab.key); }}
                    onLocationToggle={() => toggleToolLocation(tab.key)}
                    styles={styles}
                  />
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      </div>
      )}

      {settingsPage === 'network' && !viewerMode && backupGated && (
      <div className={styles.section}>
        <BackupGateInterstitial onBack={() => setSettingsPage('menu')} />
      </div>
      )}

      {settingsPage === 'network' && !viewerMode && !backupGated && (
      <div className={styles.section}>
        <div className={styles.setupGroup}>
          <div className={styles.setupGroupLabel}>YOUR RELAYS</div>
          {nostrRelays.length === 0 && <span className={styles.fieldHint}>No relays configured.</span>}
          {nostrRelays.map((url) => (
            <div key={url} className={styles.relayRow}>
              {/* P3: live connection dot (green/amber/red) driven by the relay's real WebSocket state */}
              <span className={
                relayStatus[url] === 'connected' ? styles.relayDotOn
                : relayStatus[url] === 'offline' ? styles.relayDotOff
                : styles.relayDotConnecting
              } />
              <span className={styles.relayUrl}>{url}</span>
              <button
                className={styles.relayRemove}
                onClick={() => setNostrRelaysAndSync(nostrRelays.filter((r) => r !== url))}
                aria-label={`Remove ${url}`}
                title="Remove relay"
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        <div className={styles.setupGroup}>
          <div className={styles.setupGroupLabel}>ADD RELAY</div>
          <div className={styles.relayAddRow}>
            <input
              className={styles.setupDateInput}
              style={{ flex: 1, minWidth: 0 }}
              type="text"
              placeholder="wss://relay.example.com"
              value={relayDraft}
              onChange={(e) => { setRelayDraft(e.target.value); setRelayError(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') handleAddRelay(); }}
            />
            <button className={styles.nostrReconnectBtn} onClick={handleAddRelay} disabled={!relayDraft.trim()}>
              Add
            </button>
          </div>
          {relayError && <span className={styles.fieldHint} style={{ color: 'var(--amber)' }}>{relayError}</span>}
        </div>

        <div className={styles.setupGroup}>
          <div className={styles.setupGroupLabel}>SYNC</div>
          <button className={styles.nostrReconnectBtn} onClick={handleImportRelays} disabled={relaySyncBusy !== 'idle'}>
            {relaySyncBusy === 'import' ? 'Importing…' : 'Import from Nostr'}
          </button>
          <button className={styles.nostrReconnectBtn} onClick={handlePublishRelays} disabled={relaySyncBusy !== 'idle'}>
            {relaySyncBusy === 'publish' ? 'Publishing…' : 'Publish to Nostr'}
          </button>
          {relaySyncMsg && <span className={styles.fieldHint}>{relaySyncMsg}</span>}
          <button className={styles.nostrDisconnectBtn} onClick={handleRestoreRelays}>Restore defaults</button>
        </div>
      </div>
      )}

      {settingsPage === 'about' && (
        <div className={styles.section}>
          <p className={styles.buildInfo} onClick={handleBuildTap}>
            Build {__BUILD_SHA__} · {new Date(__BUILD_TIME__).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
          </p>
          <UpdateCheck />
          {devMode && <DevPanel />}
        </div>
      )}

      {/* Plan Export / Backup Tool — EXPORT phase only (read-only; import/restore is a later build).
          Plan-only: downloadPlanBackup strips the sharing/transport config (the viewers roster +
          nextViewerIndex + nostrRelays) and includes the full records set (incl. raw dayLog). Owner-only. */}
      {settingsPage === 'backup' && !viewerMode && (
        <div className={styles.section}>
          <p className={styles.cbLoanToggleDesc}>
            Downloads your full plan — settings and all records — as a JSON file you can keep as a backup.
            It stays on your device; nothing is uploaded. Keep it somewhere safe so you can restore your
            plan if you ever need to.
          </p>
          <button className={styles.syncButton} onClick={() => downloadPlanBackup(useStore.getState())}>
            Export plan
          </button>
          <p className={styles.cbLoanToggleDesc}>
            Restore loads a backup file. It brings back anything missing from your journal and switches your
            settings to the backup’s. Nothing you logged is removed. You see what will change first, and can
            choose to bring back entries you deleted.
          </p>
          <button className={styles.syncButton} onClick={() => setRestoreOpen(true)}>
            Restore from backup
          </button>
          {!restoreOpen && <RestoreUndoCard dated />}
        </div>
      )}

      {/* Access Layer Redesign Phase 1 — front-door flows (each owns its full-screen overlay). The gate
          sets auth itself → owner gates take over; ViewerLoginFlow sets viewerMode → viewer gates take over. */}
      {accessFlow === 'login' && (
        <NostrAuthGate onSuccess={() => setAccessFlow(null)} onBack={() => setAccessFlow(null)} />
      )}
      {accessFlow === 'viewer' && (
        <ViewerLoginFlow onDone={() => { setSimpleMode(true); setAccessFlow(null); }} onBack={() => setAccessFlow(null)} />
      )}
      {/* R2c-1 — the backup ceremony overlay (own screen; stamps backupVerifiedAt on verified success). */}
      {ceremonyOpen && <RecoveryKeyCeremony onClose={() => setCeremonyOpen(false)} />}
      {/* Plan Import/Restore — the restore overlay (own screen; owner-only, mounted inside the !viewerMode tree). */}
      {restoreOpen && <RestoreBackupFlow onClose={() => setRestoreOpen(false)} />}
    </div>
  );
}
