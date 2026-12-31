import type { ReactNode } from 'react';
import { useStore } from '../../store/useStore';
import { useShallow } from 'zustand/react/shallow';
import {
  selectSafetyViewInputs, computeViewerSafety, cbAtSupportLine,
  type SafetyLevel, type SafeSnapshot, type ViewerSafetyResult,
} from '../../simulation/safetyView';
import { supportToday } from '../../simulation/powerLaw';
import { fmtUSD, relativeAge, todayLocalISO } from '../../utils/format';
import { PriceChart } from '../SimpleMode/PriceChart';
import { RadialGauge } from './RadialGauge';
import { VenueBar } from './VenueBar';
import { UpdateCard } from '../ui/UpdateCard';
import { OwnershipBar } from './OwnershipBar';
import { GoalTile } from './GoalTile';
import { goalTileView } from './goalTileView';
import { planGoalOf } from '../../lib/planGoal';
import { netCoinsBtc } from '../../simulation/goal';
import { planCbCollateralOf } from '../Almanac/planRun';
import { RolePill, useGrantedRoles } from './RolePill';
import { useNow } from '../../hooks/useClock';
import { usePriceState, useShownPrice } from '../../hooks/useShownPrice';
import { priceWord, priceWordShort, type PriceState } from '../../lib/shownPrice';
import { PriceNote } from '../ui/PriceNote';
import styles from './ViewerHomeView.module.css';

/**
 * Viewer Experience Revamp — V1 + Viewer V2 (C-safe/C-trusted).
 *
 * The dedicated, calm, READ-ONLY viewer home: three radial status gauges (Strike BLOC credit,
 * Strike BLOC LTV, Coinbase LTV) + a warm greeting + one overall status pill. Gauges/pill/badges
 * render identically in either mode; only the SUB-LINES differ:
 *  - C-SAFE (default): the owner shared health ratios only → useViewerSafety scales them to the LIVE
 *    price (scaleSafetyView) and shows plain language + a live drop%. No absolutes exist to show.
 *  - C-TRUSTED (opt-in): the store is fully hydrated → live-derive via the shared deriveSafetyView and
 *    show real figures ($ used/available, liquidation prices) computed from the hydrated raw data.
 * Inherently read-only — no inputs. Recomputes on price tick.
 *
 * BL72 — the figures ride the live price, as the Engine's do (the owner's look of 2026-12-09): the price they are drawn
 * at is the app's one price state (`usePriceState`: the newest price known — Batch 1b). They are their
 * own component (`HomeFigures`: the pill, the gauges, the two bars and the goal tile), so a price re-renders them and the
 * chart alone — never the header, the greeting or the screen.
 */
export interface ViewerHomeViewProps {
  onOpenSettings: () => void;
  onOpenAlmanac?: () => void;              // BL48 — a TRUSTED viewer's way into the Almanac (AppShell passes it only then): the bottom bar's middle button. Absent → Home · Settings, as before
  previewSafeSnap?: SafeSnapshot | null;   // owner "Preview as viewer": inject the snap (safe) or null (force trusted live-derive); undefined = viewer device (store-driven)
  preview?: boolean;                       // owner preview → his ⚙ and bar's Settings drawn, inert (BL50); pill age 'live preview'
  ownerNav?: ReactNode;                    // owner IA — the owner's header (BL67: OwnerHeader, Dashboard marked). Present ⇒ owner-dashboard mount: replaces the whole bar (brand, ⚙), suppresses the bottom nav, pill reads 'live'. viewer/preview never pass it → unchanged.
  notice?: ReactNode;                      // R2b-2 — a slim owner-only card above the greeting (NoPlanNotice). Rendered ONLY when ownerNav is present, so it can never reach a viewer or pollute Preview-as-viewer fidelity.
}

const LEVEL_COLOR: Record<SafetyLevel, string> = {
  safe: 'var(--green)',
  watch: 'var(--amber)',
  act: 'var(--red)',
};

const BADGE: Record<SafetyLevel, string> = { safe: 'Safe', watch: 'Fair', act: 'Poor' };

// Mirrors RadialGauge's own clamp + one-decimal (trailing-zero-stripped) formatting, so the a11y
// label always matches the visible gauge text.
function gaugePctLabel(pct: number): string {
  const clamped = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 100;
  return clamped % 1 === 0 ? clamped.toFixed(0) : clamped.toFixed(1);
}

const OVERALL_COPY: Record<SafetyLevel, string> = {
  safe: 'All positions safe',
  watch: 'Worth keeping an eye',
  act: 'Action needed',
};

function greetingTime(): string {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 18) return 'afternoon';
  return 'evening';
}

// relativeAge moved to utils/format.ts (V4) — shared with ViewerSettings' sync-status row.

const CREDIT_SUB: Record<SafetyLevel, string> = {
  safe: 'Plenty of room left',
  watch: 'Limited room left',
  act: 'Very little room left',
};

const CB_SUB: Record<SafetyLevel, string> = {
  safe: 'Cushion comfortable',
  watch: 'Cushion tightening',
  act: 'Cushion very tight',
};

function strikeSub(level: SafetyLevel): string {
  if (level === 'safe') return 'Healthy cushion — safe even through a major drop';
  if (level === 'watch') return 'Getting tighter — worth a look';
  return 'Action needed';
}

/** C-safe Strike sub-line — the plain V1 tone, with a LIVE drop-to-liquidation on the healthy case. */
function strikeSubSafe(level: SafetyLevel, dropPct: number): string {
  if (level === 'safe') return `Safe through a ~${Math.round(dropPct * 100)}% dip`;
  return strikeSub(level);
}

/**
 * The one seam that unifies C-safe (scaled from the shared snapshot) and C-trusted (live-derived from
 * the hydrated store) into a single render-ready shape. All store reads run UNCONDITIONALLY before the pick;
 * `injectedSafeSnap` (owner preview) wins over the store snap — a SafeSnapshot forces the safe path, `null`
 * forces the trusted live-derive, `undefined` (viewer device) falls back to the store. Pure core =
 * computeViewerSafety (safetyView.ts).
 */
export function useViewerSafety(injectedSafeSnap?: SafeSnapshot | null): ViewerSafetyResult {
  const storeSnap = useStore((s) => s.viewerSafeSnapshot);
  const { price, level } = usePriceState();                         // the newest this device knows, and the one its levels are judged at (Batch 1b)
  const inputs    = useStore(useShallow(selectSafetyViewInputs));   // trusted path (subscribed either way; harmless in safe mode)
  const safeSnap  = injectedSafeSnap !== undefined ? injectedSafeSnap : storeSnap;
  // D7 (Run 4) — the trusted path reads Coinbase at today's support; the clock read stays here, out of the pure core.
  // BL72 — and at the shown price, as the Engine's view is (`engineScene`): the trusted path reads its price from its
  // inputs, the safe one scales by the price handed in — both the shown one.
  return computeViewerSafety(safeSnap, price ?? 0, { ...inputs, btcPrice: price ?? 0, levelPrice: level ?? 0, supportToday: supportToday(todayLocalISO()) });   // (none known: `HomeFigures` draws nothing from it)
}

/**
 * BL33 — net coins TODAY, the ONE live reading of them: the Dashboard's goal tile and Settings → Your plan both read it
 * here, so the two screens can't disagree. Every coin — Strike's, Coinbase's as the plan counts them (`planCbCollateralOf`:
 * none with the loan switched off), cold storage's live total — minus both balances, at the live price. TRUSTED figures
 * only (G2-A): `null` on the safe path, where the snapshot carries no amounts, or when the price can't be read.
 * ⚠ Read through the DERIVES, never the raw caches (the venue bar's rule, below).
 */
export function useNetCoinsToday(safety: ViewerSafetyResult): number | null {
  const strikeBtc = useStore((st) => st.getCurrentBtcHeld());
  const cbBtc = useStore((st) => planCbCollateralOf(st));
  const coldBtc = useStore((st) => st.getCurrentColdBtc());
  const price = useShownPrice();   // the figures' price (BL72): the Dashboard's tile and Settings → Your plan alike
  const f = safety.figures;
  return safety.mode === 'trusted' && f && price !== null
    ? netCoinsBtc({ strikeBtc, cbBtc, coldBtc, strikeBalanceUsd: f.strike.balance, cbDebtUsd: f.cb.balance, price })
    : null;
}

export function ViewerHomeView({ onOpenSettings, onOpenAlmanac, previewSafeSnap, preview, ownerNav, notice }: ViewerHomeViewProps) {
  const lastSync = useStore((st) => st.viewerLastSyncAt);
  const displayName = useStore((st) => st.viewerDisplayName);   // V3 — device-local, never synced
  const grantedRoles = useGrantedRoles();                       // V5 — dormant (renders nothing today)

  return (
    <div className={styles.root}>
      <div className={styles.content}>
        {/* Header — the owner's Dashboard draws the owner's header (BL67: OwnerHeader, the brand its own) in place of this
            bar; a viewer's home and the owner's preview of it keep their bar, byte for byte. */}
        {ownerNav ? (
          ownerNav
        ) : (
          <header className={styles.appbar}>
            <div className={styles.brand}>
              <span className={styles.brandMark}>₿</span>
              <span className={styles.brandName}>Personal ₿LOC</span>
            </div>
            <RolePill roles={grantedRoles} />
            {/* BL50 — the preview draws his ⚙ as his home does, inert there. */}
            <button className={styles.iconBtn} onClick={onOpenSettings} disabled={preview} aria-label="Settings">
              ⚙
            </button>
          </header>
        )}

        {/* BL51 — "New version ready · Update", on every viewer's home and the owner's Dashboard; never in his preview of
            his viewer (the card is his device's, not his viewer's). */}
        {!preview && <UpdateCard />}

        {/* R2b-2 — owner-only notice slot. `ownerNav` is the owner-dashboard discriminator (the real viewer and
            ViewerPreview never pass it), so this can't leak into a viewer surface. */}
        {ownerNav && notice}

        {/* Greeting */}
        <div className={styles.greeting}>
          <h1 className={styles.greetTitle}>Good {greetingTime()}{displayName ? `, ${displayName}` : ''}</h1>
        </div>

        {/* Live price context — public candles, self-fetching, privacy-clean for the viewer by construction. Its price is
            drawn bigger than the Engine's here (BL72, as Strike's: "there is more space above it"). */}
        <div className={styles.chartSlot}>
          <PriceChart hero />
        </div>

        <HomeFigures previewSafeSnap={previewSafeSnap} preview={preview} owner={Boolean(ownerNav)} lastSync={lastSync} />
      </div>

      {/* Bottom nav — the viewer's, and the owner's preview of it (BL50: the bar as his device draws it — "Almanac"
          when the preview hands its way in, Settings inert); never on the owner dashboard (ownerNav supersedes it) */}
      {!ownerNav && (
        <nav className={styles.bottomNav}>
          <button className={`${styles.navBtn} ${styles.navActive}`} aria-current="page">
            Home
          </button>
          {onOpenAlmanac && (
            <button className={styles.navBtn} onClick={onOpenAlmanac}>
              Almanac
            </button>
          )}
          <button className={styles.navBtn} onClick={onOpenSettings} disabled={preview}>
            Settings
          </button>
        </nav>
      )}
    </div>
  );
}

/**
 * The home's figures (BL72): the overall pill, the three gauges, the venue and ownership bars and the goal tile — every
 * figure here moves with the price, so they read it here, as one component: a price re-renders them and the chart alone.
 */
function HomeFigures({ previewSafeSnap, preview, owner, lastSync }: {
  previewSafeSnap?: SafeSnapshot | null; preview?: boolean; owner: boolean; lastSync: number | null;
}) {
  const s = useViewerSafety(previewSafeSnap);
  const f = s.figures;
  // Venue bar inputs. ⚠ Read through the DERIVES, never the raw caches — they are the single definition,
  // and the raw read would diverge the moment anything in the chain changes. (The viewer's dayLog is [], so
  // each derive returns the hydrated scalar C-P4 / BUG2 raw-set.) Both are primitives → plain useStore.
  // ⚠ Read-only: no setCbCollateralBtc / emitBalanceReading anywhere — those would inject a reading into the
  // viewer's OWN dayLog, which BUG3 exists to prevent.
  const venueStrikeBtc = useStore((st) => st.getCurrentBtcHeld());
  // BL51 (Hardening 1's A4-1) — Coinbase's coins as the plan counts them (planCbCollateralOf: none with the loan switched
  // off), as the goal tile below does: the store's figures with the loan off are the seed's 1.48 ₿ on a fresh install.
  const venueCbBtc = useStore((st) => planCbCollateralOf(st));
  // The LIVE cold total — the owner's anchor + cold journal moves after it. Never the raw anchor, which would
  // disagree with the journal. On a viewer the dayLog is [], so this returns the pre-derived scalar the owner's
  // snapshot raw-set. 0 hides the segment rather than showing a cell nobody filled in.
  const venueColdBtc = useStore((st) => st.getCurrentColdBtc());
  // The gauge sub-lines render pre-computed absolutes from computeViewerSafety, so there is no existing
  // resolved-price binding to reuse — this is the same source useViewerSafety reads internally (BL72: the shown price).
  const priced = usePriceState();
  const venuePrice = priced.price;
  useNow(60_000);   // "updated 3m ago" and the Coinbase debt move with the clock where no price does: a typed one (LP-LABELS)
  // BL14 (G1-C) — the goal tile's reads: the saved goal (through its one read rule; a trusted viewer's arrives with the
  // snapshot, G2-A), and net coins today through their ONE reading (BL33 — Settings → Your plan reads the same hook).
  const goal = useStore((st) => planGoalOf(st.planGoalNetBtc));
  const netToday = useNetCoinsToday(s);

  const creditSub = f ? `${fmtUSD(f.credit.used)} of ${fmtUSD(f.credit.total)}\n${fmtUSD(f.credit.avail)} available`
                      : CREDIT_SUB[s.creditLevel];
  const strikeSubLine = f ? `Liq at ~${fmtUSD(f.strike.liqPrice)}\n${fmtUSD(f.strike.balance)} balance`
                          : strikeSubSafe(s.strikeLevel, s.strikeDropPct);
  // D7 / D9 (Run 4) — Coinbase at support against the plan's limit, under the gauge: with the price on the trusted path,
  // without it on the safe one (the snapshot carries ratios only).
  const cbAtSupportSub = s.cbAtSupport ? `\n${cbAtSupportLine(s.cbAtSupport)}` : '';
  // BL14 — the goal tile: trusted mode only (useNetCoinsToday is null off it), and only with a goal set.
  const goalView = goalTileView(netToday, goal);
  const cbSub = (f ? `Liq at ~${fmtUSD(f.cb.liqPrice)}\n${fmtUSD(f.cb.balance)} balance`
                   : CB_SUB[s.cbLevel]) + cbAtSupportSub;

  if (venuePrice === null) return <PriceNote />;   // Batch 1b — no price known: no level is drawn from a sample
  return (
    <>
      {/* Overall pill */}
      <div className={styles.pill}>
        <span className={styles.pillDot} style={{ background: LEVEL_COLOR[s.overall] }} />
        <span className={styles.pillText} style={{ color: LEVEL_COLOR[s.overall] }}>
          {OVERALL_COPY[s.overall]}
        </span>
        <span className={styles.pillAge}>{preview ? 'live preview' : owner ? <PriceAge priced={priced} /> : relativeAge(lastSync)}</span>
      </div>
      <PriceNote />

      {/* Status cards */}
      <div className={styles.cards}>
        <StatusCard
          label="Strike BLOC credit"
          pct={s.creditUsed * 100}
          level={s.creditLevel}
          sub={creditSub}
        />
        <StatusCard
          label="Strike BLOC LTV"
          pct={s.strikeLtv * 100}
          level={s.strikeLevel}
          sub={strikeSubLine}
        />
        {s.hasCbLoan && (
          <StatusCard
            label="Coinbase LTV"
            pct={s.cbLtv * 100}
            level={s.cbLevel}
            sub={cbSub}
          />
        )}

        {/* Composition, not a gauge — see VenueBar. TRUSTED-ONLY: `mode` and `figures` are set together in
            computeViewerSafety so they cannot disagree, and the C-safe snapshot carries no absolutes to
            feed it. Coinbase's coins are the plan's (planCbCollateralOf — none with the loan switched off;
            BL51, A4-1), the goal tile's. The gate is the mode, never whether the values are non-zero: a
            trusted owner with genuinely zero CB collateral must stay distinguishable from a safe-mode viewer. */}
        {s.mode === 'trusted' && (
          <VenueBar strikeBtc={venueStrikeBtc} cbBtc={venueCbBtc} coldBtc={venueColdBtc} btcPrice={venuePrice} />
        )}

        {/* Ownership bar (S4) — what's yours vs owed. TRUSTED-only like VenueBar (the C-safe snapshot
            carries no absolutes to feed it — pinned by ownership.test.ts). ⚠ C4 wiring: btcHeld + price
            reuse the venue bar's existing derives (zero new store reads); debt is the ACCRUED CB balance
            (f.cb.balance, 0 when !hasCbLoan), NEVER raw cbLoanBalance — a raw read would render stale
            debt and disagree with the CB gauge directly above it. */}
        {s.mode === 'trusted' && f && (
          <OwnershipBar
            btcHeld={venueStrikeBtc + venueCbBtc}
            coldBtc={venueColdBtc}
            debt={f.credit.used + f.cb.balance}
            btcPrice={venuePrice}
          />
        )}

        {/* BL14 (G1-C, G2-A) — the goal tile: TRUSTED-only like the two bars above (a safe viewer's snapshot carries no
            amount and no goal), and only with a goal set. Net coins today — Strike's and the plan's Coinbase coins and
            cold, less Strike's balance and Coinbase's ACCRUED balance (0 with no loan) at the live price — one
            definition with the plan's (simulation/goal). It never names a plan move: that is THIS MONTH's to say. */}
        {goalView && <GoalTile view={goalView} />}
      </div>
    </>
  );
}

/** The price's word beside the owner's status, in its short form ("live", "2:05 PM", "Dec 29", "typed"): one line on the narrowest phone (Batch 1b). The full words
 *  stand under the big price, and here for a screen reader. */
function PriceAge({ priced }: { priced: PriceState }) {
  const now = Date.now(), full = priceWord(priced, now), short = priceWordShort(priced, now);
  return short === full ? full : <><span aria-hidden="true">{short}</span><span className={styles.srOnly}>{full}</span></>;
}

function StatusCard({
  label,
  pct,
  level,
  sub,
}: {
  label: string;
  pct: number;
  level: SafetyLevel;
  sub: string;
}) {
  return (
    <div className={styles.card}>
      <RadialGauge pct={pct} color={LEVEL_COLOR[level]} label={`${label} ${gaugePctLabel(pct)}%`} />
      <div className={styles.cardBody}>
        <div className={styles.cardLabel}>{label}</div>
        <span className={styles.badge} style={{ color: LEVEL_COLOR[level], borderColor: LEVEL_COLOR[level] }}>
          {BADGE[level]}
        </span>
        <p className={styles.cardSub}>{sub}</p>
      </div>
    </div>
  );
}
