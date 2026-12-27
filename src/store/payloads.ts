import type { StoreState } from './useStore';                 // type-only — no runtime edge
import type { ViewerSnapshot } from '../lib/nostr/publish';   // type-only
import { deriveSafetyView, selectSafetyViewInputs, buildSafeSafety } from '../simulation/safetyView';
import { supportToday } from '../simulation/powerLaw';
import { planCbLimitOf } from '../lib/planPolicy';
import { todayLocalISO } from '../utils/format';
import { deriveCbCollateral, deriveStrikeCollateral, deriveColdStorage, latestStrikeDepositISO } from '../simulation/logUtils';
import { coldMovedByMonth } from '../lib/ledgerCsv';

// THE settings payload — single source built from current state, consumed by the trusted viewer snapshot (below) and
// the plan backup (exportPlan) so the two can never drift. Phase 4e: no longer a relay payload of its own (settings:v1
// is retired). The owner's viewer roster (viewers/nextViewerIndex) IS carried
// here (syncs across the owner's devices) but is STRIPPED from the viewer snapshot below.
export function buildSettingsPayload(s: StoreState): Record<string, unknown> {
  return {
    income:                   s.income,
    expenses:                 s.expenses,
    blocApr:                  s.blocApr,
    creditLine:               s.creditLine,
    advisorStartDate:         s.advisorStartDate,
    advisorActualBlocBalance: s.advisorActualBlocBalance,
    advisorActualBlocBalanceAsOf: s.advisorActualBlocBalanceAsOf,   // §5b — freshness travels with the balance (like cbLoanBalanceAsOf)
    advisorMonthStartBalance: s.advisorMonthStartBalance,
    advisorActualBtcHeld:     s.advisorActualBtcHeld,
    cbLoanBalance:            s.cbLoanBalance,
    // cbCollateralBtc REMOVED from settings sync (Daily Mode P2a, Seam 2) — it's now a LOCAL derived cache
    // (deriveCbCollateral over dayLog). Cross-device sync is intentionally SUSPENDED P2a→P3 (re-established when
    // dayLog rides the records event in P3).
    cbAprPct:                 s.cbAprPct,
    hasCbLoan:                s.hasCbLoan,
    ndpLastPaidDate:          s.ndpLastPaidDate,
    tabOrder:                 s.tabOrder,
    hiddenTabs:               s.hiddenTabs,
    simpleMode:               s.simpleMode,
    btcBuyingUnit:            s.btcBuyingUnit,
    venueColors:              s.venueColors,   // BL15 — undefined (never set) drops out of the JSON: never exported or exposed
    cbLiquidationPrice:       s.cbLiquidationPrice,
    cbMonthlyPayment:         s.cbMonthlyPayment,
    cbPaymentStrategy:        s.cbPaymentStrategy,
    cbLtvTriggerPct:          s.cbLtvTriggerPct,
    cbLtvTargetPct:           s.cbLtvTargetPct,
    cbRotateBackPct:          s.cbRotateBackPct,
    cbEmergencyCeilingPct:    s.cbEmergencyCeilingPct,
    cbLoanBalanceAsOf:        s.cbLoanBalanceAsOf,
    cbLiquidationPriceAsOf:   s.cbLiquidationPriceAsOf,
    strikeLiquidationLtvPct:  s.strikeLiquidationLtvPct,
    coldStorageBtc:           s.coldStorageBtc,
    coldStorageBtcAsOf:       s.coldStorageBtcAsOf,   // the anchor's epoch-ms stamp — travels with the anchor
    blocMinPaymentSource:     s.blocMinPaymentSource,
    blocStatementMinimum:     s.blocStatementMinimum,
    blocMinPaymentDueDay:     s.blocMinPaymentDueDay,
    advisorSkipBlocDraw:      s.advisorSkipBlocDraw,
    advisorSkipCbPayment:     s.advisorSkipCbPayment,
    advisorSkipBtcBuying:     s.advisorSkipBtcBuying,
    // The plan of record (Run 1, D1) — the owner's saved support policy. In the backup; EXPOSED to a trusted viewer
    // (D9), so a viewer's faces start from the owner's plan.
    policyCbStopAtSupportPct:     s.policyCbStopAtSupportPct,
    policyStrikeStopAtSupportPct: s.policyStrikeStopAtSupportPct,
    policyAccumulateBelow:        s.policyAccumulateBelow,
    policyPayDownAbove:           s.policyPayDownAbove,
    policyBearBufferMonths:       s.policyBearBufferMonths,
    policyCashReserveMonths:      s.policyCashReserveMonths,
    // BL14 (Batch 1, build 2) — the goal in net coins (null = none). In the backup; EXPOSED to a trusted viewer (G2-A).
    planGoalNetBtc:               s.planGoalNetBtc,
    nostrRelays:              s.nostrRelays,   // C: relay list — syncs across the owner's devices as a plan event; stripped from the viewer snapshot
    // Backup gate (R2a-1) — the key-custody stamp. A one-way latch by construction (no path emits a null event);
    // STRIPPED from the trusted viewer snapshot below. keyProvenance is device-local → NOT here.
    backupVerifiedAt:         s.backupVerifiedAt,
    // Multi-viewer roster (M1) — synced as the OWNER's plan events only; STRIPPED from every viewer snapshot below.
    viewers:                  s.viewers,
    nextViewerIndex:          s.nextViewerIndex,
    removedViewers:           s.removedViewers,   // 5c
  };
}

// Viewer snapshot — MODE-SHAPED (Viewer V2). Default C-SAFE: a tiny payload of health ratios + config
// ratios + public price. NO absolute exists in it BY CONSTRUCTION (the privacy audit is Object.keys — no
// settings/records/strike/cbCollateralBtc keys). C-TRUSTED (opt-in): today's full payload. See safetyView.ts.
export function buildViewerSnapshotPayload(s: StoreState, tier: 'safe' | 'trusted'): ViewerSnapshot {
  const asOf = Date.now();
  if (tier !== 'trusted') {   // M2: tier is an explicit param (the slot-0 read moved into the fan-out loop) — built once per tier.
    // C-SAFE — the owner runs the dashboard's EXACT inputs (deriveSafetyView ∘ selectSafetyViewInputs), then
    // ships only the ratio/level block (buildSafeSafety drops the two $ absolutes) + config ratios + price.
    // D9 (the plan of record's Run 4): + Coinbase's LTV at today's support and the plan's limit — two ratios (and the
    // verdict the owner's screen reached on them), never the support price's partner absolutes.
    const view = deriveSafetyView({ ...selectSafetyViewInputs(s), supportToday: supportToday(todayLocalISO()) });
    return {
      snapshotVersion: 2,
      privacyMode: 'safe',
      asOf,
      hasCbLoan: s.hasCbLoan,
      btcPriceAtSnapshot: s.btcPrice,   // public market data
      thresholds: {
        strikeLiqLtv:    s.strikeLiquidationLtvPct / 100,
        cbLtvTriggerPct: s.cbLtvTriggerPct,
        cbLiqFrac:       view.cbLiqFrac,
        cbLimitAtSupport: planCbLimitOf(s),
      },
      safety: buildSafeSafety(view, s.hasCbLoan),
    };
  }
  // C-TRUSTED (Option B): today's full payload. STRIP the owner's sharing/transport config (the viewers roster
  // + nextViewerIndex + removedViewers + nostrRelays) — the viewer must never see who else the owner shares with (or did), their tiers/key
  // versions, nor the owner's relay set — AND backupVerifiedAt (R2a-1: the owner's key-custody state is none of
  // the viewer's business; it also gates nothing viewer-side).
  return {
    snapshotVersion: 2,
    privacyMode: 'trusted',
    asOf,
    // + coldStorageBtcAsOf: a conscious STRIP — the viewer receives cold PRE-DERIVED (below), so the anchor's stamp
    // means nothing on a device with no journal.
    settings: (() => { const { viewers: _vs, nextViewerIndex: _ni, removedViewers: _rv, nostrRelays: _r, backupVerifiedAt: _bv, coldStorageBtcAsOf: _ca, ...rest } = buildSettingsPayload(s); return rest; })(),
    records:  { entries: s.monthlyLog, deletions: s.deletedMonths },   // the viewer gets the rolled-up months, NOT the raw dayLog journal
    strike:   { usd: s.strikeUsdBalance, btcAvail: s.strikeBtcAvailable, rate: s.strikeRate },
    cbCollateralBtc: deriveCbCollateral(s.dayLog, s.cbCollateralBtc),   // P3 (BUG2) — the derived scalar; the viewer raw-sets it (applyViewerEvent), never via setCbCollateralBtc
    strikeCollateralBtc: deriveStrikeCollateral(s.dayLog, s.strikeCollateralBtc),   // C-P4 — the reading-anchored Strike scalar; viewer raw-sets it (dayLog stays []). SAFE branch must NOT carry it
    // The LIVE cold total (anchor + cold journal moves). The viewer's dayLog is [], so a viewer-side derive would return
    // the bare anchor and disagree with the journal — it must arrive pre-derived. Viewer raw-sets it. SAFE must NOT carry it.
    coldStorageBtc: deriveColdStorage(s.dayLog, s.coldStorageBtc, s.coldStorageBtcAsOf),
    // Run 2 (D9) — Strike's 60-day hold reads ONE fact, the latest logged Strike deposit's date; the viewer has no journal,
    // so it arrives pre-derived (the viewer raw-sets it and reads the hold through the same rule). SAFE must NOT carry it.
    strikeLastDepositISO: latestStrikeDepositISO(s.dayLog),
    // BL48 (V2 A) — the Ledger's "→ Cold" column reads the journal, which a viewer never gets: the owner's net ₿ into cold
    // per strategy month arrives pre-derived, as the cold total does (the viewer raw-sets it; `coldMovedOf` reads it).
    // SAFE must NOT carry it — a month's cold move is an amount.
    coldMovedByMonth: coldMovedByMonth(s.dayLog, s.advisorStartDate),
  };
}
