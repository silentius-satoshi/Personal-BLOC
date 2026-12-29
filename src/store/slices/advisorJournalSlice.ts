// advisorJournalSlice (Phase 1c) — advisor scalars + skip flags + monthlyLog actions. getState()→get() only.
import { saidNow } from '../../simulation/balances';
import type { StoreState, StoreSet, StoreGet } from '../types';
import { upsertEntry, deriveStrikeCollateral, deriveColdStorage, bucketEventToMonth, rollupMonth, priorStocksForMonth, strikeCollateralDelta, sameRollupFields, legacyBucketEventToMonth } from '../../simulation/logUtils';
import { todayLocalISO } from '../../utils/format';
import { nostrLog } from '../../lib/nostr/log';
import { refuseWithoutPlan } from '../../lib/nostr/planLoad';
import { kickRecordsPublish } from '../bootstrap';
import { isMonthlyMeaningful, rerollMonth } from '../dailyRouting';
import { entryTs, nextJournalStamp } from '../../simulation/mergeRecords';

type AdvisorJournalSlice = Pick<StoreState,
  | 'monthBucketReconcileDone' | 'advisorStartDate' | 'advisorActualBlocBalance' | 'advisorActualBlocBalanceAsOf'
  | 'advisorMonthStartBalance' | 'advisorActualBtcHeld' | 'getCurrentBtcHeld' | 'getCurrentColdBtc' | 'ndpLastPaidDate' | 'advisorSkipBlocDraw'
  | 'advisorSkipCbPayment' | 'advisorSkipBtcBuying' | 'monthlyLog' | 'showMiningInLog' | 'setAdvisorStartDate'
  | 'setAdvisorActualBlocBalance' | 'setAdvisorMonthStartBalance'
  | 'setAdvisorActualBtcHeld' | 'setNdpLastPaidDate' | 'setAdvisorSkipBlocDraw' | 'setAdvisorSkipCbPayment'
  | 'setAdvisorSkipBtcBuying' | 'setMonthlyLog' | 'upsertLogEntry' | 'deleteLogEntry' | 'setShowMiningInLog'
  | 'confirmMonth' | 'unconfirmMonth' | 'reconcileMonthBuckets'
>;

export const createAdvisorJournalSlice = (set: StoreSet, get: StoreGet): AdvisorJournalSlice => ({
  monthBucketReconcileDone: false,   // rides ...rest (persisted, not synced); settled at hydration (5c: hydrateDeviceFlags — true unless a journal was stored here)
  advisorStartDate:         todayLocalISO(),
  advisorActualBlocBalance: 0,
  advisorActualBlocBalanceAsOf: null,   // §5b — never anchored yet (null → the reading guard always applies first time)
  advisorMonthStartBalance: 0,
  advisorActualBtcHeld:     0,
  getCurrentBtcHeld: (): number => {
    const s: StoreState = get();
    return deriveStrikeCollateral(s.dayLog, s.strikeCollateralBtc);   // Collateral-Truth v20 — reading-anchored
  },
  // The LIVE cold total — the owner's anchor + cold journal moves after it. Every live reader uses this, never the raw
  // anchor. On a viewer the dayLog is [] and coldStorageBtcAsOf stays null, so it returns the pre-derived scalar the
  // owner's snapshot raw-set (viewerSync).
  getCurrentColdBtc: (): number => {
    const s: StoreState = get();
    return deriveColdStorage(s.dayLog, s.coldStorageBtc, s.coldStorageBtcAsOf);
  },
  ndpLastPaidDate:          null,
  advisorSkipBlocDraw:  false,
  advisorSkipCbPayment: false,
  advisorSkipBtcBuying: false,
  monthlyLog:      [],
  showMiningInLog: false,
  setAdvisorStartDate:         (v) => get().emitPlanSets([['advisorStartDate', v]]),   // 4c: emit a plan event (was syncSettingsToNostr)
  // A typed balance and its date ride one emitPlanSets → one shared ts (they can never tear). Batch 3 — typed now: never
  // behind a reading of it, in day or in time (saidNow).
  setAdvisorActualBlocBalance: (v) => {
    const { date, ts } = saidNow(get().dayLog, get().planEvents, ['strikeBal'], Date.now(), { typed: true });
    get().emitPlanSets([['advisorActualBlocBalance', v], ['advisorActualBlocBalanceAsOf', date]], { past: ts });
  },
  setAdvisorMonthStartBalance: (v) => get().emitPlanSets([['advisorMonthStartBalance', v]]),
  setAdvisorActualBtcHeld:     (v) => get().emitPlanSets([['advisorActualBtcHeld', v]]),
  setNdpLastPaidDate:          (v) => get().emitPlanSets([['ndpLastPaidDate', v]]),

  setAdvisorSkipBlocDraw:  (v) => get().emitPlanSets([['advisorSkipBlocDraw', v]]),
  setAdvisorSkipCbPayment: (v) => get().emitPlanSets([['advisorSkipCbPayment', v]]),
  setAdvisorSkipBtcBuying: (v) => get().emitPlanSets([['advisorSkipBtcBuying', v]]),
  setMonthlyLog:  (entries) => set({ monthlyLog: entries }),
  upsertLogEntry: (entry) => {
    // 5c — no monthly-log write before this device holds the plan: the month numbers come from the plan's start date.
    // Every monthly write funnels here or through deleteLogEntry (confirmMonth, unconfirmMonth, rerollMonth, manual logs,
    // the collateral correction); the journal pull's raw setters don't, so a pull still lands.
    if (refuseWithoutPlan(get(), 'monthly log write')) return;
    // M2 guard (centralized — all Monthly UI write paths funnel here): a daily-owned month must not be clobbered by a
    // non-daily (manual/monthly) write. The daily routing stamps source:'daily' (passes); confirmMonth preserves it
    // (passes); legacy/manual months (source undefined) are unaffected.
    const existingForGuard = get().monthlyLog.find((e) => e.month === entry.month);
    if (existingForGuard?.source === 'daily' && entry.source !== 'daily') {
      nostrLog('warn', 'monthly write blocked — month is daily-owned');
      return;
    }
    set((state) => {
      // Collateral-Truth v20 — graduation retired. collateralAdjustment is NEVER written again; existing
      // stored values stay (historical ledger — never "fix" the data). btcHeld obeys the same rule: it is RECORDED
      // per entry (rollupMonth stamps it from the month's reading) and never recomputed — there is no chain. Current
      // Strike collateral is reading-anchored (deriveStrikeCollateral over dayLog), independent of this entry.
      const existing = state.monthlyLog.find((e) => e.month === entry.month);
      const existingAdj = existing?.collateralAdjustment ?? 0;
      // A3-6 — past the entry it replaces and any tombstone it lifts (nextJournalStamp): a sign-off on a slow clock holds.
      const updatedAt = nextJournalStamp(existing ? entryTs(existing) : undefined, state.deletedMonths[entry.month]);
      const stamped = { ...entry, updatedAt, collateralAdjustment: existingAdj };
      const { [entry.month]: _gone, ...restDel } = state.deletedMonths;   // re-log clears the tombstone
      return {
        monthlyLog: upsertEntry(state.monthlyLog, stamped),
        deletedMonths: restDel,
        recordsDirty: true,
      };
    });
    kickRecordsPublish();
  },
  deleteLogEntry: (month) => {
    if (refuseWithoutPlan(get(), 'monthly log write')) return;   // 5c
    set((state) => {
      // Collateral-Truth v20 — restore-on-delete retired (no pending). Surviving entries keep their RECORDED btcHeld
      // (there is no chain to re-derive); current Strike collateral is reading-anchored, unaffected.
      const existing = state.monthlyLog.find((e) => e.month === month);
      return {
        monthlyLog: state.monthlyLog.filter((e) => e.month !== month),
        deletedMonths: { ...state.deletedMonths, [month]: nextJournalStamp(existing ? entryTs(existing) : undefined) },   // A3-6
        recordsDirty: true,
      };
    });
    kickRecordsPublish();
  },
  setShowMiningInLog: (v) => set({ showMiningInLog: v }),

  // Logging Consolidation §2 — the Sign-off absorbs the confirm in ONE atomic write. extras (from the
  // ReviewSheet's SIGN-OFF DETAILS group) land together with confirmed:true → single publish, no
  // half-signed window. The spread keeps source:'daily' so the M2 guard passes. Zero-arg callers unchanged.
  confirmMonth: (month, extras) => {
    const e = get().monthlyLog.find((m) => m.month === month);
    if (e) get().upsertLogEntry({ ...e, ...extras, confirmed: true });
  },

  // §4 — the honest "signed off too early" flow for a daily-owned month: flip confirmed→false, entry +
  // rollup preserved (spread keeps source:'daily' → M2 guard passes). Replaces the delete-based Undo/Unlog
  // for daily months (DELETE tombstones the month; un-confirm keeps it so the Ledger's events keep rolling).
  unconfirmMonth: (month) => {
    const e = get().monthlyLog.find((m) => m.month === month);
    if (e) get().upsertLogEntry({ ...e, confirmed: false });
  },

  // One-shot reconcile after the calendar-anniversary bucketing fix — re-roll stored monthlyLog entries that were
  // rolled under the OLD 30.4375 buckets. Diff-guarded: a month re-rolls ONLY when its fresh rollup fields differ
  // OR a boundary strike-collateral move changed its attribution (the entry's collateralAdjustment can't be
  // equality-tested — collateralDelta is separate + folds graduated pending — so compare the delta under the new
  // vs. the legacy bucket). Ascending so month m−1 (priorStocks source) reconciles first. Idempotent (a re-run
  // finds no diffs). Only CHANGED months publish (via rerollMonth→upsertLogEntry); rerollMonth's reopen-on-edit
  // correctly reopens a changed confirmed month.
  reconcileMonthBuckets: () => {
    // 5c — never against the seed plan (its start date is today): the incident's exact path. Returns WITHOUT setting the
    // flag, so the hook runs it once the plan has loaded.
    if (refuseWithoutPlan(get(), 'month-bucket reconcile')) return;
    const start = get().advisorStartDate;
    for (let m = 1; m <= 12; m++) {
      const s = get();
      const events   = s.dayLog.filter((e) => isMonthlyMeaningful(e) && bucketEventToMonth(e.date, start) === m);
      const existing = s.monthlyLog.find((e) => e.month === m);
      const { entry: fresh } = rollupMonth(s.dayLog, m, start, priorStocksForMonth(s.dayLog, start, m));
      const emptiedDaily    = events.length === 0 && existing?.source === 'daily';
      const collateralMoved = strikeCollateralDelta(s.dayLog, start, m, bucketEventToMonth)
                            !== strikeCollateralDelta(s.dayLog, start, m, legacyBucketEventToMonth);
      if (emptiedDaily || collateralMoved || (events.length > 0 && !sameRollupFields(existing, fresh))) rerollMonth(get, m);
    }
    set({ monthBucketReconcileDone: true });
  },
});
