import { useCallback, useEffect, useLayoutEffect, useState, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
  horizontalListSortingStrategy,
  useSortable,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useStore } from '../../store/useStore';
import type { StoreState } from '../../store/types';
import { InputsPanel } from '../Inputs/InputsPanel';
import { LivingInputsPanel } from '../LivingOnBitcoin/LivingInputsPanel';
import { SmartBlocMain } from './SmartBlocMain';
import { LivingOnBitcoin } from '../LivingOnBitcoin/LivingOnBitcoin';
import { PowerLawFace }    from '../PowerLaw/PowerLawFace';
import { ConverterSidebar } from '../Converter/ConverterSidebar';
import { ConverterMain }    from '../Converter/ConverterMain';
import { MiningInputsPanel } from '../Mining/MiningInputsPanel';
import { MiningMain }        from '../Mining/MiningMain';
import { CoinbaseLoanSidebar } from '../CoinbaseLoan/CoinbaseLoanSidebar';
import { CoinbaseLoanMain }    from '../CoinbaseLoan/CoinbaseLoanMain';
import { AdvisorSidebar } from '../Advisor/AdvisorSidebar';
import { AdvisorMain }    from '../Advisor/AdvisorMain';
import { useLiveFeedHold }        from '../../hooks/useLivePrice';
import { useLocalDay }            from '../../hooks/useClock';
import { useStrikeData }          from '../../hooks/useStrikeData';
import { useNostrAutoRestore }    from '../../hooks/useNostrAutoRestore';
import { useNostrSync }           from '../../hooks/useNostrSync';
import { useSyncBlocked, TOO_LARGE_COPY } from '../../hooks/useSyncBlocked';
import { usePlanMissing, usePlanNotLoadedWhy, PLAN_NOT_LOADED_BODY } from '../../hooks/usePlanLoad';
import { usePlanLoading }         from '../../hooks/usePlanLoading';
import { markAppOnScreen }        from '../../lib/nostr/firstPull';
import { useViewerSync }          from '../../hooks/useViewerSync';
import { useVenueColors }         from '../../hooks/useVenueColors';
import { useMonthBucketReconcile } from '../../hooks/useMonthBucketReconcile';
import { NostrAuthGate }     from '../Auth/NostrAuthGate';
import { LocalUnlockGate }   from '../Auth/LocalUnlockGate';
import { ViewerUnlockGate }  from '../Auth/ViewerUnlockGate';
import { ViewerWaitingGate } from '../Auth/ViewerWaitingGate';
import { PrivateAppNotice }  from '../Auth/PrivateAppNotice';
import { PlanLoadingGate }   from '../Auth/PlanLoadingGate';
import { resetViewerSession } from '../../lib/nostr/viewerSync';
import { isOwnerPubkey }     from '../../lib/nostr/ownerGate';
import { BrandingDropdown }  from './BrandingDropdown';
import { SettingsMain }      from '../Settings/SettingsMain';
import { OnboardingModal }   from '../Onboarding/OnboardingModal';
import { SimpleModeView }    from '../SimpleMode/SimpleModeView';
import { DailyModeView }     from '../Daily/DailyModeView';
import { ViewerHomeView }    from '../Viewer/ViewerHomeView';
import { NoPlanNotice }      from '../Entry/NoPlanNotice';
import { BackupNagCard }     from '../Entry/BackupNagCard';
import { MonthsNotIn }       from '../Entry/MonthsNotIn';
import { ViewerPreview, PreviewLabel } from '../Viewer/ViewerPreview';
import { OwnerHeader }       from './OwnerHeader';
import { journalTab, type OwnerPage } from './ownerPages';
import { useSimpleHere } from './useSimpleHere';
import EnginePage           from '../Engine/EnginePage';
import { DemoBanner }        from './DemoBanner';
import { backPlace, almanacExit } from './backPlace';
import { almanacOpensFor, viewerTier, previewTier } from './viewerAccess';
import { EdgeBackGesture }   from '../ui/EdgeBackGesture';
import { CbDefenseTool }    from '../Tools/CbDefenseTool';
import AlmanacView, { type AlmanacFace } from '../Almanac/AlmanacView';
import { PreviewAsViewer } from '../Almanac/seenAsViewer';
import { reconnectNostr }   from '../../lib/nostr/disconnect';
import { toPageTop }        from '../../utils/pageTop';
import styles from './AppShell.module.css';

const ALL_TABS_META = [
  { key: 'living',    fullLabel: 'Living on Bitcoin', shortLabel: 'LO₿'      },
  { key: 'bloc',      fullLabel: 'Smart BLOC',        shortLabel: '₿LOC'     },
  { key: 'powerlaw',  fullLabel: 'Power Law',         shortLabel: 'Power Law' },
  { key: 'converter', fullLabel: 'Sats',              shortLabel: '丰'        },
  { key: 'mining',    fullLabel: 'Miners',            shortLabel: 'Miners'   },
  { key: 'coinbase',  fullLabel: 'CB Loan',           shortLabel: 'CB'       },
  { key: 'liqsim',   fullLabel: 'Emergency',         shortLabel: 'Emerg'    },   // the Emergency Console (D3, Run 4); key kept for saved layouts
  { key: 'almanac',  fullLabel: 'Almanac',            shortLabel: 'Almanac'  },
  { key: 'advisor',  fullLabel: 'Advisor',            shortLabel: 'Adv'      },
] as const;

type TabKey = typeof ALL_TABS_META[number]['key'];
type ActiveTab = TabKey | 'settings';

const TOOL_KEYS = ['powerlaw', 'converter', 'mining', 'liqsim', 'almanac'] as const;

interface SortableTabProps {
  tab: { key: string; fullLabel: string; shortLabel: string };
  isActive: boolean;
  onClick: () => void;
  styles: Record<string, string>;
}

function SortableTab({ tab, isActive, onClick, styles }: SortableTabProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: tab.key });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    cursor:  isDragging ? 'grabbing' : 'pointer',
    zIndex:  isDragging ? 10 : undefined,
  };

  return (
    <button
      ref={setNodeRef}
      style={style}
      className={`${styles.tab} ${isActive ? styles.tabActive : ''}`}
      onClick={onClick}
      {...attributes}
      {...listeners}
    >
      <span className={styles.tabLabelFull}>{tab.fullLabel}</span>
      <span className={styles.tabLabelShort}>{tab.shortLabel}</span>
    </button>
  );
}

interface ToolsDropdownProps {
  tabs:      { key: string; fullLabel: string; shortLabel: string }[];
  activeTab: string;
  onSelect:  (key: string) => void;
  styles:    Record<string, string>;
}

function ToolsDropdown({ tabs, activeTab, onSelect, styles }: ToolsDropdownProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos]   = useState({ top: 0, left: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const isActive = tabs.some((t) => t.key === activeTab);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [open]);

  if (tabs.length === 0) return null;

  const openDropdown = () => {
    const rect = ref.current?.getBoundingClientRect();
    if (rect) setPos({ top: rect.bottom + 4, left: rect.left });
    setOpen((o) => !o);
  };

  return (
    <div ref={ref} className={styles.toolsWrapper}>
      <button
        className={`${styles.toolsBtn} ${isActive ? styles.toolsBtnActive : ''}`}
        onClick={openDropdown}
        aria-expanded={open}
      >
        Tools ▾
      </button>
      {open && createPortal(
        <div className={styles.toolsDropdown} style={{ top: pos.top, left: pos.left }} onMouseDown={(e) => e.stopPropagation()}>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              className={`${styles.toolsItem} ${activeTab === tab.key ? styles.toolsItemActive : ''}`}
              onClick={() => { onSelect(tab.key); setOpen(false); }}
            >
              {tab.fullLabel}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

export function AppShell() {
  useVenueColors();   // BL15 — the owner's venue colours on :root, before paint (every role, every gate)
  const activeTab    = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const hiddenTabs   = useStore((s) => s.hiddenTabs);
  const tabOrder     = useStore((s) => s.tabOrder);
  const setTabOrder  = useStore((s) => s.setTabOrder);
  const toolTabs     = useStore((s) => s.toolTabs);
  const hasCbLoan    = useStore((s) => s.hasCbLoan);

  const simpleView            = useStore((s) => s.simpleView);        // Monthly Playbook vs Daily journal (device-local)
  const setSimpleView         = useStore((s) => s.setSimpleView);
  const onboardingComplete    = useStore((s) => s.onboardingComplete);
  const setSimpleMode         = useStore((s) => s.setSimpleMode);
  const setOnboardingComplete = useStore((s) => s.setOnboardingComplete);
  const previousTab           = useStore((s) => s.previousTab);
  const setPreviousTab        = useStore((s) => s.setPreviousTab);

  const nostrAuthEnabled  = useStore((s) => s.nostrAuthEnabled);
  const isAuthenticated   = useStore((s) => s.isAuthenticated);
  const nostrSigningMethod = useStore((s) => s.nostrSigningMethod);
  const nostrPubkey       = useStore((s) => s.nostrPubkey);
  const nostrSigner       = useStore((s) => s.nostrSigner);
  const nostrSyncing      = useStore((s) => s.nostrSyncing);
  const nostrReconnectNeeded = useStore((s) => s.nostrReconnectNeeded);
  const syncBlocked          = useSyncBlocked();   // 5b — channels the size guard refused (never a signer problem)
  const planMissingHere      = usePlanMissing();   // 5c — this device hasn't loaded the plan: its writes and publishes wait
  const planWhy              = usePlanNotLoadedWhy();   // null until a pull has settled why (or the key waits on its backup)
  const setIsAuthenticated = useStore((s) => s.setIsAuthenticated);
  const [unlockEscape, setUnlockEscape] = useState(false);

  const isOwner = isOwnerPubkey(nostrPubkey, import.meta.env.VITE_OWNER_PUBKEY as string | undefined);
  const viewerMode    = useStore((s) => s.viewerMode);
  const viewerPreview = useStore((s) => s.viewerPreview);   // owner "Preview as viewer" (transient)
  const viewerKeyWrapped = useStore((s) => s.viewerKeyWrapped);   // Phase 3 — wrapped-at-rest viewer key
  const viewerUnlocked   = useStore((s) => s.viewerUnlocked);     // in-memory holder populated?
  const viewerSecretKey  = useStore((s) => s.viewerSecretKey);    // v17 migrant plaintext (pre-wrap)
  const viewerDataLoaded = useStore((s) => s.viewerDataLoaded);   // true only after a VALID snapshot decrypt
  const viewerSafeSnapshot = useStore((s) => s.viewerSafeSnapshot);   // set by a safe snapshot, cleared by a trusted one
  // BL48 — the Almanac is the owner's and a trusted viewer's (viewerAccess.ts): a viewer gets in by his home's
  // "Almanac" button, a safe viewer — or one whose snapshot hasn't come — never.
  const viewerTrusted = viewerTier({ viewerMode, viewerDataLoaded, viewerSafeSnapshot }) === 'trusted';
  const almanacOpen   = almanacOpensFor({ viewerMode, viewerDataLoaded, viewerSafeSnapshot });
  // BL50 — the owner's "Preview as viewer": the roster's first viewer's tier, or the preview's own Safe/Trusted
  // choice — kept here, not in the preview, so it outlives a visit to the Almanac, and dropped when the preview ends. A
  // trusted preview's bar opens the Almanac as that viewer reads it (`PreviewAsViewer`); a safe one's has no way in.
  const previewActualTrusted = useStore((s) => s.viewers[0]?.tier === 'trusted');   // M1: slot 0
  const [previewOverride, setPreviewOverride] = useState<boolean | null>(null);
  const previewTrusted = previewOverride ?? previewActualTrusted;
  // BL67 — full mode is a computer's: a phone or a tablet upright opens simple mode whatever the synced setting says — read
  // at the screen (from 1024 px, the Almanac's computer), never written. `simpleHere` is the owner's layout as drawn: THE
  // rule (`simpleAsDrawn`, v1.1), which Settings asks too (`useSimpleHere`).
  const { simpleHere } = useSimpleHere();
  const previewing = previewTier({ viewerMode, viewerPreview, simpleMode: simpleHere, previewTrusted });
  const planLoading      = usePlanLoading();   // 5e (F1) — "Loading your plan…": the session's first pull, on a device without its plan

  // 5e (F1) — the signed-in owner's app. Once it has been on screen, a first pull that starts later (an unlock path that
  // doesn't sync, Reconnect, the backup ceremony's wake) never raises the loading screen over it (lib/nostr/firstPull).
  const signedInApp = onboardingComplete && !viewerMode && nostrAuthEnabled && isAuthenticated && isOwner;
  useEffect(() => { if (signedInApp && !planLoading.up) markAppOnScreen(); }, [signedInApp, planLoading.up]);

  // Reset viewing key (gate escape / recovery) — delegates to the SINGLE shared teardown
  // (resetViewerSession, viewerSync.ts — Viewer V4) so the gate escapes and the Settings Sign-out
  // can't drift. Lossless: the owner's snapshot stays on relay.
  const resetViewer = () => resetViewerSession();

  useLiveFeedHold(); // the live price — and store btcPrice's rule — for the whole session; a tick never re-renders the frame (BL64)
  const today = useLocalDay();     // the frame re-draws the open screen when the local day turns, and only then — its screens read their day as they draw (BL64 v1.1)
  useEffect(() => { useStore.getState().settleToday(); }, [today]);   // Batch 3 (D7) — and what was dated ahead counts from its day, sync or no sync
  useStrikeData(isAuthenticated && isOwner && !viewerMode);   // Strike fetch is owner-only — viewer gets Strike from the snapshot
  useNostrAutoRestore();
  useViewerSync();   // read-only viewer pull/sub — no-op unless viewerMode
  useMonthBucketReconcile();   // one-shot: re-roll entries stored under the pre-fix bucketing (owner-only, once)

  const { triggerSync } = useNostrSync({ live: !viewerMode });   // writer sync OFF in viewerMode (by construction)

  // Two-stage reconnect affordance: retry sync first; escalate to full re-auth only if the retry fails.
  const [retryFailed, setRetryFailed] = useState(false);
  useEffect(() => { if (!nostrReconnectNeeded) setRetryFailed(false); }, [nostrReconnectNeeded]);

  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 640);
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth <= 640);
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);

  const allKeys: string[] = ALL_TABS_META.map((t) => t.key);
  const orderedKeys = [
    ...tabOrder.filter((k) => allKeys.includes(k)),
    ...allKeys.filter((k) => !tabOrder.includes(k)),
  ];

  const visibleTabs = orderedKeys
    .map((key) => ALL_TABS_META.find((t) => t.key === key))
    .filter((t): t is typeof ALL_TABS_META[number] =>
      t !== undefined && !hiddenTabs.includes(t.key) && (t.key !== 'coinbase' || hasCbLoan) && (t.key !== 'liqsim' || hasCbLoan)
    );

  const effectiveToolKeys: readonly string[] = isMobile ? TOOL_KEYS : toolTabs;

  const mainTabs = visibleTabs.filter((t) => !effectiveToolKeys.includes(t.key));

  const toolTabsList = orderedKeys
    .filter((k) => effectiveToolKeys.includes(k) && !hiddenTabs.includes(k) && (k !== 'coinbase' || hasCbLoan) && (k !== 'liqsim' || hasCbLoan))
    .map((k) => ALL_TABS_META.find((t) => t.key === k))
    .filter((t): t is typeof ALL_TABS_META[number] => t !== undefined);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } })
  );

  const handleTabDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedKeys.indexOf(String(active.id));
    const newIndex = orderedKeys.indexOf(String(over.id));
    if (oldIndex === -1 || newIndex === -1) return;
    setTabOrder(arrayMove(orderedKeys, oldIndex, newIndex));
  };

  useEffect(() => {
    if (simpleHere || viewerMode || activeTab === 'settings') return;
    // A tab the bar doesn't show can't stay open: one the owner hid, or — with the Coinbase loan switched off — the CB
    // Loan tab and the Emergency Console's (the plan of record's Run 4: the console's gate is the loan, so without one
    // its tab would open on an empty page). Full mode's rule — only full mode has a tab bar (BL47). In simple mode
    // every tab but Settings and the Almanac opens the journal, so nothing there is redirected: with the five journal
    // tabs hidden and no loan, a redirect opened simple mode on the Almanac with no way out — no nav, its "←" going
    // nowhere — and the header's "←" would have named a journal it couldn't reach (Claude Code's F1, measured on
    // 3618327). Never a viewer's (BL48): his pages are simple mode's whatever the owner's synced layout, and the owner's
    // hidden tabs would bounce a trusted viewer's Almanac to his home.
    // …and the Engine, a simple-mode page (BL67): full mode has no tab for it.
    const shut = (k: string): boolean => k === 'engine' || hiddenTabs.includes(k) || (!hasCbLoan && (k === 'coinbase' || k === 'liqsim'));
    if (shut(activeTab)) {
      const first = ALL_TABS_META.find((t) => !shut(t.key));
      if (first) setActiveTab(first.key);
    }
  }, [hiddenTabs, activeTab, hasCbLoan, simpleHere, viewerMode]);

  // BL48 — a viewer the Almanac doesn't open for (safe, demoted while it was open, or waiting for its first snapshot)
  // is taken off it, and off a way back that names it: Settings' "← Almanac" would open his home. The viewer's branch
  // (G) draws the home in the same render; this puts the tabs where it is.
  useEffect(() => {
    if (almanacOpen) return;
    if (activeTab === 'almanac') setActiveTab('living');
    if (previousTab === 'almanac') setPreviousTab('living');
  }, [almanacOpen, activeTab, previousTab, setActiveTab, setPreviousTab]);

  // BL50 — the preview's choice lasts as long as the preview; and a preview that turns safe with its Almanac open (the
  // roster's tier, synced from another device) leaves the Almanac for the preview, as a demoted viewer leaves his — and
  // a way back that names it: Settings opened inside the hub would say "← Almanac" and open the preview.
  useEffect(() => { if (!viewerPreview) setPreviewOverride(null); }, [viewerPreview]);
  useEffect(() => {
    if (previewing !== 'safe') return;
    if (activeTab === 'almanac') setActiveTab(almanacExit(previousTab));
    if (previousTab === 'almanac') setPreviousTab('living');
  }, [previewing, activeTab, previousTab, setActiveTab, setPreviousTab]);

  // The page a way out returns to — never Settings itself (`previousTab` can't hold it): a header's Almanac pressed on
  // Settings keeps the page Settings was opened from.
  const fromHere = () => { if (activeTab !== 'settings') setPreviousTab(activeTab as Exclude<ActiveTab, 'settings'>); };
  const goSettings = () => { fromHere(); setActiveTab('settings'); };
  // The face the Almanac opens on (Run 3): the Decision face from the plan's link — the Outlook's place — and the grid
  // (BL45) every other way in. Session-only. goAlmanac sets no face and takes no argument: the nav passes it as onClick,
  // so a click event must never become a face.
  const [almanacFace, setAlmanacFace] = useState<AlmanacFace | undefined>(undefined);
  const goAlmanac  = () => { fromHere(); setActiveTab('almanac'); };
  const goPlanPaths = () => { setAlmanacFace('decision'); setPreviousTab(activeTab as Exclude<ActiveTab, 'settings'>); setActiveTab('almanac'); };
  // Leaving the Almanac forgets the face asked for — the one mechanism, so the nav's button, full mode's Tools menu and
  // a tab (which open the hub directly) all open the grid.
  useEffect(() => { if (activeTab !== 'almanac') setAlmanacFace(undefined); }, [activeTab]);
  // Sweep 3 (3.4) — a page opens at its top. The app scrolls <body>, and a page change kept the last page's offset: full
  // mode's "Switch to simple view" opened the Dashboard part-way down. ONE reset, keyed on the page drawn — the mode, the
  // tab, the journal's view, the preview — in place of "Preview as viewer"'s and "✕ Exit preview"'s own calls, an edge
  // swipe's page change included; a layout effect, so the old offset never paints.
  const pageDrawn = `${simpleHere || viewerMode ? 'simple' : 'full'}|${activeTab}|${simpleView}|${viewerPreview}`;
  useLayoutEffect(() => { toPageTop(); }, [pageDrawn]);
  // Full mode: the link shows only while the Almanac tab can open (a hidden tab bounces to the first visible one).
  const planPathsInFullMode = hiddenTabs.includes('almanac') ? null : goPlanPaths;
  // …and the CB Loan tab's console link only while the Emergency tab can open — Settings can hide it, and a hidden tab
  // bounces to the first one (the plan of record's Run 4). The Almanac's defense face still opens the console.
  const consoleInFullMode = hiddenTabs.includes('liqsim') ? null : () => setActiveTab('liqsim');

  // P3.1 nested settings back-chain: SettingsMain reports its one-level-back handler here (null on the list).
  // The Branch-H edge gesture chains subpage→list first, else exits Settings — mirroring the header's "←".
  const settingsBackRef = useRef<(() => void) | null>(null);
  const settingsEdgeBack = () => { const b = settingsBackRef.current; if (b) b(); else setActiveTab(previousTab); };
  // The Almanac's grid (BL45) chains the same way: a face opened inside the hub — a tile, another face's link — reports
  // its way back to the grid (null on the grid, and for a face the plan's link opened), so Branch I's edge gesture goes
  // face → grid → out. The header's "←" always leaves the Almanac; on a face, the header's "Almanac" is the way to
  // the grid (the owner's ask, 2026-10-31 — no row of its own under the header).
  // BL47 — the header's "←" names the page it opens (`backPlace`): Settings' goes to previousTab; the Almanac's, and its
  // swipe from the grid, to `almanacExit(previousTab)` — never the Almanac itself.
  const backState  = { viewerMode, viewerPreview, simpleView };
  const almanacOut = almanacExit(previousTab);
  const almanacBackRef = useRef<(() => void) | null>(null);
  const almanacEdgeBack = () => { const b = almanacBackRef.current; if (b) b(); else setActiveTab(almanacOut); };
  // …which the hub hands the header on any face, the link's too (null on the grid): state, not a ref, since the title
  // redraws as the link; the setter stable, so the hub's effect runs on a move only.
  const [almanacTitleLink, setAlmanacTitleLink] = useState<(() => void) | null>(null);
  const registerAlmanacTitleLink = useCallback((fn: (() => void) | null) => setAlmanacTitleLink(() => fn), []);

  // BL67 item 2 — the owner's header on every owner page (OwnerHeader): the brand, the four pages, Settings, and on a
  // computer Full mode. Its Dashboard and Journal leave a page drawn over simple mode (Settings, the Almanac, the Engine)
  // for the tab simple mode was on (`journalTab`): the Dashboard on its view; the Journal on the view it was last on —
  // THIS MONTH stays one tap away from the Decision face its link opened — or Daily, from the Dashboard. The Engine is a
  // tab of its own; the Almanac's, pressed on a face, goes to the grid, and Settings', pressed on a subpage, to its list
  // (v1.1 — the owner's call D5: its one-level back, `settingsBackRef`); else a page's own button does nothing.
  const leaveOver = () => {
    if (activeTab === 'settings' || activeTab === 'almanac' || activeTab === 'engine') setActiveTab(journalTab(previousTab));
  };
  const toJournal = (view: 'dashboard' | 'daily') => {
    if (view === 'dashboard' || simpleView === 'dashboard') setSimpleView(view);
    leaveOver();
  };
  const ownerHeader = (page: OwnerPage): ReactNode => (
    <OwnerHeader
      page={page}
      onDashboard={() => toJournal('dashboard')}
      onJournal={() => toJournal('daily')}
      onEngine={() => { if (activeTab !== 'engine') { fromHere(); setActiveTab('engine'); } }}
      onAlmanac={() => { if (activeTab !== 'almanac') goAlmanac(); else if (almanacTitleLink) almanacTitleLink(); }}
      onSettings={() => { if (activeTab !== 'settings') goSettings(); else settingsBackRef.current?.(); }}
      onFullMode={() => setSimpleMode(false)}
    />
  );
  // The owner's own pages draw it; a viewer's, and the owner's preview of one, never (BL48, BL50).
  const ownerHeaderHere = !viewerMode && !previewing;

  // Branch J's owner journal fork (dashboard/daily/monthly) — shared by Branch J AND the edge-back
  // under-layer (renderSimpleUnder), so the parallax backdrop is EXACTLY the surface back-nav reveals.
  const renderOwnerJournal = () =>
    simpleView === 'dashboard' ? (
      <ViewerHomeView
        previewSafeSnap={null}   // owner Dashboard — trusted LIVE derive (no snap, no banner, no Safe/Trusted toggle)
        onOpenSettings={goSettings}
        // The ONLY `notice` call site; both notices self-gate + are owner-only (gates D/E/F already passed).
        // MUTUALLY EXCLUSIVE by construction: NoPlanNotice gates keyProvenance !== 'generated' (R2b-2); the
        // backup nag gates keyProvenance === 'generated' && !gate — so at most one ever renders. (R2c-5b: the
        // nag no longer waits for logged data; an unverified generated key is the danger by itself.)
        // The nag's Dismiss is session-transient → it returns next launch while unsatisfied (the ladder).
        notice={<><NoPlanNotice /><BackupNagCard /><MonthsNotIn /></>}
        ownerNav={ownerHeader('dashboard')}
      />
    ) : simpleView === 'daily' ? (
      <DailyModeView header={ownerHeader('journal')} simpleView={simpleView} setSimpleView={setSimpleView} />
    ) : (
      <SimpleModeView header={ownerHeader('journal')} onOpenPlanPaths={goPlanPaths} simpleView={simpleView} setSimpleView={setSimpleView} />
    );

  // BL50 — the owner's preview (Branch J), with his bar: a trusted preview's "Almanac" opens the hub as he reads it.
  const renderPreview = () => (
    <ViewerPreview trusted={previewActualTrusted} override={previewOverride} setOverride={setPreviewOverride}
      onOpenAlmanac={goAlmanac} />
  );

  // The surface an edge-back reveals: owner → the journal (Branch J), or his preview while it lasts (BL50); viewer →
  // the read-only home (Branch G), its bar as Branch G draws it (BL48 — a trusted viewer's "Almanac" button), so the
  // swipe ends on the page it showed. BL67 — the owner's way back to the Engine reveals the Engine page; his way back to
  // the Almanac (Settings opened there — one tap since the header) reveals plain app-bg, as a subpage's does: the swipe
  // lands on the grid, never on the journal it would have shown (v1.1, Claude Code's m2). A viewer's and the preview's,
  // as before.
  const renderEnginePage = () => <div className={styles.simpleModeRoot}><EnginePage header={ownerHeader('engine')} /></div>;
  const renderSimpleUnder = (to: StoreState['previousTab']) =>
    ownerHeaderHere && to === 'almanac' ? null
      : viewerMode
        ? <ViewerHomeView onOpenSettings={goSettings} onOpenAlmanac={viewerTrusted ? goAlmanac : undefined} />
        : previewing ? renderPreview() : to === 'engine' ? renderEnginePage() : renderOwnerJournal();

  return (
    <>
      {import.meta.env.VITE_DEMO === '1' && <DemoBanner />}
      {!onboardingComplete && (
        <OnboardingModal
          onComplete={(enableSimple) => {
            setOnboardingComplete(true);
            if (enableSimple) setSimpleMode(true);
          }}
        />
      )}

      {onboardingComplete && viewerMode && viewerKeyWrapped && !viewerUnlocked && !import.meta.env.DEV ? (
        <ViewerUnlockGate onReset={resetViewer} />   // wrapped viewer — must unlock (Face ID / PIN) before render
      ) : onboardingComplete && viewerMode && !viewerKeyWrapped && viewerSecretKey && !import.meta.env.DEV ? (
        <ViewerUnlockGate onReset={resetViewer} />   // v17 migrant — one-time wrap-setup screen, then falls through
      ) : onboardingComplete && viewerMode && !viewerDataLoaded && !import.meta.env.DEV ? (
        <ViewerWaitingGate onReset={resetViewer} />   // unlocked viewer, no VALID decrypt yet — never show stale store data
      ) : onboardingComplete && !viewerMode && nostrAuthEnabled && nostrSigningMethod === 'local' && nostrPubkey && !isAuthenticated && !unlockEscape && !import.meta.env.DEV ? (
        // Bug 3: hold until isAuthenticated (NOT !nostrSigner) — restoreSigner sets nostrSigner mid-unlock(), across
        // unlock()'s await boundaries; the old !nostrSigner term unmounted the gate then → NostrAuthGate/seed flash.
        <LocalUnlockGate onReauth={() => setUnlockEscape(true)} />
      ) : onboardingComplete && !viewerMode && nostrAuthEnabled && !nostrSigner && !isAuthenticated && !import.meta.env.DEV ? (
        // Bug 3: !nostrSigner guard — a present signer never shows the re-auth screen (every NostrAuthGate handler
        // sets signer→isAuthenticated synchronously/batched, so this can't drop the gate mid-auth for nip07/46).
        <NostrAuthGate onSuccess={() => setIsAuthenticated(true)} onBack={() => setUnlockEscape(false)} backLabel="← Back to Face ID unlock" />
      ) : onboardingComplete && !viewerMode && nostrAuthEnabled && isAuthenticated && !isOwner && !import.meta.env.DEV ? (
        <PrivateAppNotice />
      ) : signedInApp && planLoading.up && !import.meta.env.DEV ? (
        // 5e (F1) — the one whole-app branch by design (identity.md's gate-ternary rule names it): "Loading your plan…" in
        // place of the red flash while the session's first pull brings the plan and then the journal; it goes when the pull
        // lands, offers "Open the app" after 15 s, and holds no write — 5c refuses them until the plan loads.
        <PlanLoadingGate slow={planLoading.slow} />
      ) : viewerMode && viewerDataLoaded && activeTab !== 'settings' && !(activeTab === 'almanac' && almanacOpen) ? (
        // Viewer Experience Revamp V1 — the dedicated read-only viewer home REPLACES Daily/Monthly for
        // the viewer. Settings and — for a trusted viewer — the Almanac fall through to simple mode's pages below,
        // whatever the owner's layout (BL48): a viewer never sees the full-mode shell. A trusted viewer's home bar
        // carries "Almanac"; a safe viewer has none, and on the Almanac tab he gets this home.
        <ViewerHomeView
          onOpenSettings={() => { setPreviousTab(activeTab as Exclude<ActiveTab, 'settings'>); setActiveTab('settings'); }}
          onOpenAlmanac={viewerTrusted ? goAlmanac : undefined}
        />
      ) : (simpleHere || viewerMode) && activeTab === 'settings' ? (
        // Branch H — edge-swipe-back chains one level (subpage → list) then exits Settings. renderUnder reveals
        // the journal parallax ONLY from the list; from a subpage it goes plain app-bg (nav depth = parallax depth).
        // A viewer's Settings is this page in either layout (BL48) — the owner's synced `simpleMode` no longer opens
        // the full-mode shell on a viewer's device.
        <EdgeBackGesture
          onBack={settingsEdgeBack}
          renderUnder={() => (settingsBackRef.current ? null : renderSimpleUnder(previousTab))}
        >
          <div className={styles.simpleModeSettings}>
            {ownerHeaderHere && <div className={styles.ownerBar}>{ownerHeader('settings')}</div>}
            <div className={styles.simpleModeSettingsHeader}>
              <button
                className={styles.simpleModeBackBtn}
                onClick={() => setActiveTab(previousTab)}
              >
                {`← ${backPlace(previousTab, backState)}`}
              </button>
              <span className={styles.simpleModeSettingsTitle}>Settings</span>
            </div>
            <SettingsMain hideHeader registerBack={(fn) => { settingsBackRef.current = fn; }} />
          </div>
        </EdgeBackGesture>
      ) : (simpleHere || viewerMode) && activeTab === 'almanac' && almanacOpen && previewing !== 'safe' ? (
        // Branch I — same edge-swipe-back wrapper, and the same one-level chain as Branch H: from a face it reveals plain
        // app-bg (it goes to the grid), from the grid the journal parallax. On a face the title is the link to the
        // grid. For the owner, and for a trusted viewer in either layout (BL48) — from the grid his swipe reveals his
        // home. BL50 — and for the owner's trusted preview: the hub as his viewer reads it, under the preview's label,
        // "← Preview" back; never a safe preview's (its viewer has no Almanac).
        <EdgeBackGesture onBack={almanacEdgeBack} renderUnder={() => (almanacBackRef.current ? null : renderSimpleUnder(almanacOut))}>
          <div className={styles.simpleModeSettings}>
            {previewing === 'trusted' && <PreviewLabel trusted />}
            {ownerHeaderHere ? (
              // BL67 — the owner's header in place of the "←" row: its pages are the way out, and on a face v2's
              // "‹ Almanac" goes back to the grid (as the header's own Almanac does there).
              <div className={styles.ownerBar}>
                {ownerHeader('almanac')}
                {almanacTitleLink && (
                  <button type="button" className={styles.almanacBack} onClick={almanacTitleLink}>
                    <span aria-hidden="true">‹</span> Almanac
                  </button>
                )}
              </div>
            ) : (
              <div className={styles.simpleModeSettingsHeader}>
                <button className={styles.simpleModeBackBtn} onClick={() => setActiveTab(almanacOut)}>
                  {`← ${backPlace(almanacOut, backState)}`}
                </button>
                {almanacTitleLink
                  ? <button type="button" className={styles.simpleModeTitleLink} onClick={almanacTitleLink}>Almanac</button>
                  : <span className={styles.simpleModeSettingsTitle}>Almanac</span>}
              </div>
            )}
            <PreviewAsViewer.Provider value={previewing === 'trusted'}>
              <AlmanacView initialFace={almanacFace} registerBack={(fn) => { almanacBackRef.current = fn; }}
                registerTitleLink={registerAlmanacTitleLink} />
            </PreviewAsViewer.Provider>
          </div>
        </EdgeBackGesture>
      ) : simpleHere && ownerHeaderHere && activeTab === 'engine' ? (
        // BL67 — the Engine, a header page of its own (it left the Almanac's grid), in v2's look (EnginePage).
        renderEnginePage()
      ) : simpleHere && activeTab !== 'settings' ? (
        <div className={styles.simpleModeRoot}>
          {previewing ? renderPreview() : renderOwnerJournal()}
        </div>
      ) : (
        <div className={styles.shell} data-active-tab={activeTab}>
          <div className={styles.tabBar}>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleTabDragEnd}>
              <SortableContext items={mainTabs.map((t) => t.key)} strategy={horizontalListSortingStrategy}>
                {mainTabs.map((tab) => (
                  <SortableTab
                    key={tab.key}
                    tab={tab}
                    isActive={activeTab === tab.key}
                    onClick={() => setActiveTab(tab.key as ActiveTab)}
                    styles={styles}
                  />
                ))}
              </SortableContext>
            </DndContext>

            <ToolsDropdown
              tabs={toolTabsList}
              activeTab={activeTab}
              onSelect={(key) => setActiveTab(key as ActiveTab)}
              styles={styles}
            />

            <button
              className={styles.simpleModeBtn}
              onClick={() => setSimpleMode(true)}
              aria-label="Switch to simple view"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <rect x="1" y="3" width="14" height="10" rx="1.5" fill="currentColor"/>
              </svg>
            </button>
            <BrandingDropdown />
          </div>

          <aside className={styles.sidebar}>
            <div className={styles.sidebarInner}>
              {activeTab === 'settings'   ? null                   :
               activeTab === 'liqsim'     ? null                   :
               activeTab === 'almanac'    ? null                   :
               activeTab === 'coinbase'   ? <CoinbaseLoanSidebar /> :
               activeTab === 'advisor'    ? <AdvisorSidebar />      :
               activeTab === 'living'     ? <LivingInputsPanel />   :
               activeTab === 'powerlaw'   ? null                   :
               activeTab === 'converter'  ? <ConverterSidebar />    :
               activeTab === 'mining'     ? <MiningInputsPanel />   :
                                            <InputsPanel />}
            </div>
          </aside>

          <main className={styles.main}>
            {activeTab === 'settings'   ? <SettingsMain />      :
             activeTab === 'coinbase'   ? <CoinbaseLoanMain onOpenConsole={consoleInFullMode} onOpenPlanPaths={planPathsInFullMode} /> :
             activeTab === 'advisor'    ? <AdvisorMain onOpenLedger={() => { setSimpleMode(true); setSimpleView('daily'); }} onOpenPlanPaths={planPathsInFullMode} /> :
             activeTab === 'living'     ? <LivingOnBitcoin />   :
             activeTab === 'powerlaw'   ? <PowerLawFace />      :
             activeTab === 'converter'  ? <ConverterMain />     :
             activeTab === 'mining'     ? <MiningMain />        :
             activeTab === 'liqsim'     ? <CbDefenseTool />     :
             activeTab === 'almanac'    ? <AlmanacView initialFace={almanacFace} /> :
                                          <SmartBlocMain />}
          </main>
        </div>
      )}

      {nostrAuthEnabled && nostrSyncing && !nostrReconnectNeeded && (
        <div className={styles.nostrSyncing}>
          <span className={styles.nostrSyncingDot} />
          Syncing…
        </div>
      )}

      {/* 5b — a payload too large to sync: not a signer problem, so not "Reconnect". Opens Settings, which says what
          and what it means. Hidden while Reconnect or the syncing dot holds the corner. */}
      {nostrAuthEnabled && syncBlocked.length > 0 && !nostrReconnectNeeded && !nostrSyncing && (
        <button
          className={styles.nostrReconnect}
          title={syncBlocked.map((c) => TOO_LARGE_COPY[c]).join(' ')}
          onClick={() => { if (activeTab !== 'settings') goSettings(); }}
        >
          ⚠ Too large to sync
        </button>
      )}

      {/* 5c — the plan hasn't loaded on this device: its journal and plan writes wait (the store refuses them). Not a
          signer problem, so not "Reconnect" — it opens Settings, which says why. Hidden while another notice holds the
          corner, and until a pull has settled why. */}
      {nostrAuthEnabled && planMissingHere && planWhy && syncBlocked.length === 0 && !nostrReconnectNeeded && !nostrSyncing && (
        <button
          className={styles.nostrReconnect}
          title={`${planWhy} ${PLAN_NOT_LOADED_BODY}`}
          onClick={() => { if (activeTab !== 'settings') goSettings(); }}
        >
          ⚠ Plan not loaded
        </button>
      )}

      {nostrAuthEnabled && nostrReconnectNeeded && (
        retryFailed ? (
          <button className={styles.nostrReconnect} onClick={() => reconnectNostr()}>
            ⚠ Re-authorize
          </button>
        ) : (
          <button
            className={styles.nostrReconnect}
            onClick={async () => {
              await triggerSync();
              if (useStore.getState().nostrReconnectNeeded) setRetryFailed(true);
            }}
          >
            ⚠ Reconnect
          </button>
        )
      )}

    </>
  );
}
