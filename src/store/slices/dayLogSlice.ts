// dayLogSlice (Phase 1c) — dayLog mutators + emitBalanceReading. Helpers receive set/get; getState()→get() only.
import type { StoreState, StoreSet, StoreGet } from '../types';
import type { DayEvent } from '../../simulation/types';
import { deriveCbCollateral, deriveStrikeCollateral, orderTs, ownReadingAfterEdit } from '../../simulation/logUtils';
import { computeStrikeLtv } from '../../simulation/strikeCredit';
import { cbMetrics } from '../../simulation/cbMetrics';
import { saidNow } from '../../simulation/balances';
import { kickRecordsPublish } from '../bootstrap';
import { refreshCbCollateralCache, refreshStrikeCollateralCache, refreshBalances, settled, monthOf, rerollMonth, buyDollarsOnlyEdit, monthEntryCurrent } from '../dailyRouting';
import { refuseWithoutPlan } from '../../lib/nostr/planLoad';
import { nextJournalStamp } from '../../simulation/mergeRecords';

type DayLogSlice = Pick<StoreState,
  | 'dayLog' | 'cbLtvAction' | 'addDayEvent' | 'updateDayEvent' | 'deleteDayEvent' | 'undoDayEventDeletion'
  | 'setDayLog' | 'settleToday' | 'setCbLtvAction' | 'emitBalanceReading'
>;

/** The hunt's E2 — a move deleted takes itself out of the total saved with it, as one corrected to nothing; its Undo (`lifted`: the deletion it lifts) puts it
 *  back in. `own`: that reading as it should be stored (null: none moves). `ts`: ONE stamp, the deletion's and that reading's — by it the Undo knows what the
 *  delete took — past every copy they stand over (A3-6: a slow clock's delete, or Undo, still holds at the merge), and past a reading that stays as it is: on a
 *  slow clock the two could carry one stamp by chance, and the Undo would move a total typed there. */
function withoutMove(dayLog: DayEvent[], move: DayEvent, lifted?: number): { own: DayEvent | null; ts: number } {
  const none = { ...move, amount: 0 } as DayEvent, back = lifted !== undefined;
  const own = back && dayLog.some((e) => e.id === move.id) ? null   // (back already: a second tap)
    : ownReadingAfterEdit(dayLog, back ? none : move, back ? move : none, 0, lifted);
  const ts = nextJournalStamp(move.ts, lifted, ...dayLog.filter((e) => e.date === move.date && orderTs(e) === orderTs(move)).map((e) => e.ts));
  return { own: own && { ...own, ts }, ts };
}

export const createDayLogSlice = (set: StoreSet, get: StoreGet): DayLogSlice => ({
  dayLog:      [],
  cbLtvAction: 'paydown',
  // Daily Mode P2a/P3 — dayLog mutators. Each mutates dayLog, refreshes the cbCollateralBtc clock, then re-rolls any
  // affected strategy month(s). cbCollateralReading is clock-only (Route 1) — it never re-rolls / touches monthlyLog.
  // P3 — EVERY mutator marks recordsDirty + publishes explicitly: journal-only events (cbCollateralReading, target:'cb')
  // have monthOf===null → no rerollMonth → no publish, and rerollMonth's delete-to-empty branch returns without one.
  // recordsDirty is set BEFORE publishing so a failed immediate publish is retried by syncNow (mirrors upsertLogEntry).
  // Monthly-meaningful events publish twice (here + via rerollMonth→upsertLogEntry) — harmless (replaceable + idempotent merge).
  addDayEvent: (event) => {
    if (refuseWithoutPlan(get(), 'day event write')) return;   // 5c — every dayLog mutator: no journal write before the plan
    const was = get().dayLog;
    set((s) => ({ dayLog: [...s.dayLog, event], recordsDirty: true }));
    refreshCbCollateralCache(set, get);
    refreshStrikeCollateralCache(set, get);   // Collateral-Truth v20 — reading-anchored Strike collateral cache
    refreshBalances(set, get, was);
    const m = monthOf(get, event);
    if (m !== null) rerollMonth(get, m);
    kickRecordsPublish();
  },
  updateDayEvent: (event) => {
    if (refuseWithoutPlan(get(), 'day event write')) return;   // 5c
    // ts is the MERGE VERSION CLOCK — every edit must bump it or the edit ties with (and loses to) the
    // stale copy on other devices; date carries occurrence. Hotfix 1 — `at` keeps the event's place in its day
    // (orderTs), read off the STORED copy: the sheet rebuilds the event from scratch, and its ts may be an earlier edit's.
    const before = get().dayLog.find((e) => e.id === event.id);
    // A3-6 — past the copy it replaces, and past the move's own reading below (the same version clock), so a device
    // whose clock runs behind still writes the newest copy (nextJournalStamp).
    const ownBefore = before ? ownReadingAfterEdit(get().dayLog, before, event, 0) : null;
    const ts = nextJournalStamp(before?.ts, ownBefore ? get().dayLog.find((e) => e.id === ownBefore.id)?.ts : undefined);
    const bumped = (before ? { ...event, ts, at: orderTs(before) } : { ...event, ts }) as DayEvent;
    // Hotfix 1 (A2-3) — a corrected Strike or Coinbase move carries its own reading (the one its Save wrote), so the total
    // that reading states moves with it; same version clock, one write.
    const own = before ? ownReadingAfterEdit(get().dayLog, before, bumped, ts) : null;
    // 5d — decided BEFORE the write: a dollars-only buy edit (buyDollarsOnlyEdit) on a month whose stored entry is current
    // (monthEntryCurrent) gets Income → BTC alone; any other edit, the full re-roll.
    const mBefore = monthOf(get, before);
    const dollarsRule = buyDollarsOnlyEdit(before, bumped);
    const dollarsOnly = dollarsRule && mBefore !== null && monthEntryCurrent(get, mBefore);
    const was = get().dayLog;
    set((s) => ({ dayLog: s.dayLog.map((e) => (e.id === event.id ? bumped : own !== null && e.id === own.id ? own : e)), recordsDirty: true }));
    refreshCbCollateralCache(set, get);
    refreshStrikeCollateralCache(set, get);   // Collateral-Truth v20 — reading-anchored Strike collateral cache
    // §5b — editing a reading sets the balances again, by the one rule (simulation/balances). 5d: never on a dollars-only
    // buy edit, its month's entry current or not — a buy says no balance, so there is nothing to work out, and nothing for
    // the plan's log: typing a buy's dollars moves no safety figure (BL13's kill criterion).
    if (!dollarsRule) refreshBalances(set, get, was);
    const months = new Set<number>();
    const mb = monthOf(get, before); if (mb !== null) months.add(mb);   // re-roll the OLD month (date may have crossed a boundary)
    const ma = monthOf(get, bumped); if (ma !== null) months.add(ma);   // and the NEW month
    for (const m of months) rerollMonth(get, m, { dollarsOnly });   // 5d
    kickRecordsPublish();
  },
  deleteDayEvent: (id) => {
    if (refuseWithoutPlan(get(), 'day event write')) return;   // 5c
    const before = get().dayLog.find((e) => e.id === id);
    if (!before) return;
    const was = get().dayLog, { own, ts } = withoutMove(was, before);
    set((s) => ({ dayLog: s.dayLog.filter((e) => e.id !== id).map((e) => (own !== null && e.id === own.id ? own : e)), deletedDayEvents: { ...s.deletedDayEvents, [id]: ts }, recordsDirty: true }));
    refreshCbCollateralCache(set, get);
    refreshStrikeCollateralCache(set, get);   // Collateral-Truth v20 — reading-anchored Strike collateral cache
    refreshBalances(set, get, was);
    const m = monthOf(get, before);
    if (m !== null) rerollMonth(get, m);
    kickRecordsPublish();
  },
  // P2 undo (Snackbar) — restore a just-deleted event. The store discarded the object on delete, so the CALLER
  // passes the retained DayEvent. Re-add with a FRESH ts (nextJournalStamp) + strip the tombstone — the canonical
  // edit-after-delete revive (mergeRecords: an event survives iff tombstone.ts is NOT strictly > event.ts, so a
  // bumped-ts restore beats any tombstone already published within the 5s window on every device). Mirrors the
  // add/delete mutators' cache/reroll/publish tail. Hotfix 1 (A2-3) — `at` keeps its place in its day, so every figure is
  // as before the delete (a Strike move restored after its own reading isn't counted twice); a month it reopened stays open (LD4).
  undoDayEventDeletion: (event) => {
    if (refuseWithoutPlan(get(), 'day event write')) return;   // 5c
    const was = get().dayLog, { own, ts } = withoutMove(was, event, get().deletedDayEvents[event.id] ?? 0);
    const restored = { ...event, ts, at: orderTs(event) } as DayEvent;
    set((s) => {
      const rest = { ...s.deletedDayEvents };
      delete rest[event.id];
      return {
        dayLog: [...s.dayLog.filter((e) => e.id !== event.id).map((e) => (own !== null && e.id === own.id ? own : e)), restored],   // filter guards a double-undo
        deletedDayEvents: rest,
        recordsDirty: true,
      };
    });
    refreshCbCollateralCache(set, get);
    refreshStrikeCollateralCache(set, get);
    refreshBalances(set, get, was);
    const m = monthOf(get, restored);
    if (m !== null) rerollMonth(get, m);
    kickRecordsPublish();
  },
  // P3 — raw write-back from the records merge (sync.ts). FOLDS the Seam-2 derive: set dayLog AND recompute
  // cbCollateralBtc ONCE from the merged array. NO rollup / per-event derive — keeps the sync apply path actions-only.
  setDayLog: (events) => set((s) => ({ dayLog: events, cbCollateralBtc: deriveCbCollateral(events, s.cbCollateralBtc), strikeCollateralBtc: deriveStrikeCollateral(events, s.strikeCollateralBtc), ...settled({ ...s, dayLog: events }, Date.now(), s.dayLog) })),
  // Batch 3 (D7) — the day has turned: what was dated ahead may have come to its day. The same journal, worked out again as a pull does (persistConfig does it at
  // opening): no entry, no word in the log, nothing sent. A viewer's app shows the owner's figures as they came. ⚠ Set only where something moved: a set saves the
  // whole plan to the disk, and a page left open in another tab holds an older one.
  settleToday: () => {
    const s = get(), is: Partial<StoreState> = { cbCollateralBtc: deriveCbCollateral(s.dayLog, s.cbCollateralBtc), strikeCollateralBtc: deriveStrikeCollateral(s.dayLog, s.strikeCollateralBtc), ...settled(s) };
    if (!s.viewerMode && (Object.keys(is) as (keyof StoreState)[]).some((k) => !Object.is(is[k], s[k]))) set(is);
  },
  setCbLtvAction: (v) => set({ cbLtvAction: v }),

  // §5b — the emit-conversion for the SafetyDashboard inline editors + the Quick-Setup position modal: a manual
  // re-anchor becomes a journaled balanceReading (one write path). Synthesizes the UN-edited half from current
  // derived state, and names it as carried (Batch 3) — the Strike LTV by computeStrikeLtv, LTVs as fractions. addDayEvent →
  // the one rule sets the balances from it. Said now (saidNow): today, or never behind the newest reading it answers.
  emitBalanceReading: (overrides, shownAt) => {
    const states = (['strikeBal', 'strikeCollateral', 'cbBal'] as const).filter((figure) => overrides[figure] !== undefined);
    if (states.length === 0) return;   // Batch 3 (D2) — nothing read, nothing logged: a box saved for its other figures
    const s = get();
    const price = shownAt ?? s.btcPrice;   // Batch 1b (F5) — the price the card he read it beside was drawn at
    const btcHeld = s.getCurrentBtcHeld();
    // v20 — a strikeCollateral override makes this a COLLATERAL anchor: the reading carries it and the LTV is
    // computed against the NEW collateral (not getCurrentBtcHeld). Absent → byte-identical to today (debt re-anchor).
    const collateral = overrides.strikeCollateral ?? btcHeld;
    const strikeBal = overrides.strikeBal ?? s.advisorActualBlocBalance;
    const reading: Extract<DayEvent, { kind: 'balanceReading' }>['reading'] = {
      strikeBal,
      strikeLtv: computeStrikeLtv(strikeBal, collateral, price),   // fraction — from the NEW collateral when overridden
      price,
      ...(overrides.strikeCollateral !== undefined ? { strikeCollateral: overrides.strikeCollateral } : {}),
    };
    // CB half only when a CB field is genuinely asserted (CB box) — a Strike-only re-anchor (Strike box /
    // Quick Setup) emits a Strike-only reading so it never re-bases the CB balance or fake-freshens the CB
    // freshness label. The FAB "Set balance" path is separate (buildEventsFromSheet) and requires both.
    if (s.hasCbLoan && overrides.cbBal !== undefined) {
      reading.cbBal = overrides.cbBal;
      reading.cbLtv = cbMetrics(overrides.cbBal, s.cbCollateralBtc, price, s.cbLtvTriggerPct).ltv;   // fraction
      reading.cbCollateral = s.cbCollateralBtc;
    }
    // Batch 3 — what nobody touched is carried, not read: it sets nothing and dates nothing.
    const carried = [...(overrides.strikeBal === undefined ? ['strikeBal' as const] : []), ...(reading.cbCollateral !== undefined ? ['cbCollateral' as const] : [])];
    if (carried.length > 0) reading.carried = carried;
    const id = globalThis.crypto?.randomUUID?.() ?? `read-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    get().addDayEvent({ id, ...saidNow(s.dayLog, s.planEvents, states, Date.now()), kind: 'balanceReading', reading });
  },
});
