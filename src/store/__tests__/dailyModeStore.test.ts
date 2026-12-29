import { describe, it, expect, beforeEach } from 'vitest';
import { useStore, migrateState, partializeState } from '../useStore';
import { buildSettingsPayload } from '../payloads';
import { todayLocalISO, toLocalISO } from '../../utils/format';
import { rollupMonth, priorStocksForMonth, sameRollupFields } from '../../simulation/logUtils';
import { buildEventsFromSheet, readingCollateralPolicy, type SheetState } from '../../components/Daily/eventSheetModel';
import type { DayEvent, MonthlyLogEntry } from '../../simulation/types';

// Real store. advisorStartDate = today → events dated today bucket to strategy month 1 = the CURRENT month (so
// upsertLogEntry graduates pending, exercising the C1 collateral seam). isAuthenticated:false → publishRecordsNow /
// publish early-return (no async / timers).
// TODAY must match the store's advisorStartDate default (todayLocalISO()) — use the same helper, not a UTC-derived
// date, so the two stay the same calendar day regardless of the test runner's timezone/time-of-day.
const TODAY = todayLocalISO();
const FUTURE = toLocalISO(new Date(Date.now() + 45 * 86400000));   // ~month 2
const YESTERDAY = toLocalISO(new Date(new Date().setDate(new Date().getDate() - 1)));
const BASELINE = 0.5;

let seq = 0;
const id = () => `t${++seq}`;
const ts = () => ++seq;

const draw    = (amount: number, date = TODAY): DayEvent => ({ id: id(), date, ts: ts(), kind: 'draw', amount });
const buy     = (amount: number, usd: number | undefined, date = TODAY): DayEvent => ({ id: id(), date, ts: ts(), kind: 'buy', amount, usd });
const depo    = (amount: number, target: 'strike' | 'cb', date = TODAY): DayEvent => ({ id: id(), date, ts: ts(), kind: 'deposit', amount, target });
const reading = (r: { strikeBal: number; strikeLtv: number; strikeCollateral?: number; cbCollateral?: number }, date = TODAY): DayEvent => ({ id: id(), date, ts: ts(), kind: 'balanceReading', reading: r });
const cbColl  = (v: number, date = TODAY): DayEvent => ({ id: id(), date, ts: ts(), kind: 'cbCollateralReading', cbCollateral: v });

const month1 = () => useStore.getState().monthlyLog.find((e) => e.month === 1);
const cur = () => useStore.getState().getCurrentBtcHeld();

beforeEach(() => {
  useStore.setState({
    monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {},
    recordsDirty: false,
    advisorActualBtcHeld: BASELINE,
    advisorActualBlocBalance: 0,
    advisorStartDate: TODAY,
    hasCbLoan: false,
    cbCollateralBtc: 1.48,
    strikeCollateralBtc: BASELINE,     // reading-anchored cache seed (fallback when no strikeCollateral reading)
    cbLtvAction: 'paydown',
    isAuthenticated: false, nostrSigner: null, nostrPubkey: '',
  } as never);
});

describe('addDayEvent — Route 2 rollup', () => {
  it('⭐ draw + balanceReading → entry flows + read stocks, source:daily; a reading without strikeCollateral records NO btcHeld', () => {
    useStore.getState().addDayEvent(draw(1000));
    useStore.getState().addDayEvent(reading({ strikeBal: 5000, strikeLtv: 0.12 }));
    const e = month1()!;
    expect(e.expensesActual).toBe(1000);
    expect(e.strikeBal).toBe(5000);
    expect(e.strikeLtv).toBeCloseTo(0.12);
    expect(e.source).toBe('daily');
    expect(e.confirmed).toBe(false);
    // B1 — the reading didn't state collateral, so the month records none: ABSENT. Not the baseline (the old chain),
    // and not 0 (the new-month seed used to carry btcHeld: 0, which a recompute silently overwrote). Mutation: restore
    // `btcHeld: 0` in rerollMonth's seed → 0 → red.
    expect(e.btcHeld).toBeUndefined();
  });

  it('a reading that states strikeCollateral RECORDS it as the month\'s btcHeld', () => {
    useStore.getState().addDayEvent(reading({ strikeBal: 5000, strikeLtv: 0.12, strikeCollateral: 0.64 }));
    expect(month1()!.btcHeld).toBeCloseTo(0.64);
  });

  it('buy with usd → btcBought + income; a buy never records Strike collateral', () => {
    useStore.getState().addDayEvent(buy(0.02, 1500));
    const e = month1()!;
    expect(e.btcBought).toBeCloseTo(0.02);
    expect(e.income).toBe(1500);
    expect(e.btcHeld).toBeUndefined();   // acquired ≠ pledged — only a reading's strikeCollateral records it
  });
});

describe('C1 — reading-anchored Strike collateral (v20 — reading states the total; post-anchor moves add once)', () => {
  it('reading anchors; a later deposit adds once; edit/delete re-derive from the anchor', () => {
    // The reading states the collateral total directly (the sheet emits it with the post-move amount).
    useStore.getState().addDayEvent(reading({ strikeBal: 1000, strikeLtv: 0.1, strikeCollateral: BASELINE + 0.1 }));
    expect(cur()).toBeCloseTo(BASELINE + 0.1);              // 0.60 (anchor)

    const dep = depo(0.05, 'strike');                       // ts strictly after the reading → +0.05
    useStore.getState().addDayEvent(dep);
    expect(cur()).toBeCloseTo(BASELINE + 0.15);             // 0.65 — summed once, not double

    useStore.getState().updateDayEvent({ ...(dep as any), amount: 0.15 });   // edit the post-anchor deposit
    expect(cur()).toBeCloseTo(BASELINE + 0.25);             // 0.75 (0.60 + 0.15) — still once

    useStore.getState().deleteDayEvent(dep.id);
    expect(cur()).toBeCloseTo(BASELINE + 0.1);              // 0.60 — back to the reading total
  });

  it('a bare deposit with NO strikeCollateral reading does not move current (semantic shift)', () => {
    useStore.getState().addDayEvent(depo(0.1, 'strike'));   // no anchor → fallback cache (BASELINE)
    expect(cur()).toBeCloseTo(BASELINE);
  });
});

describe('P3 — updateDayEvent bumps ts (the merge version clock)', () => {
  it('an edit advances ts so it strictly beats the stale remote copy (higher-ts-wins, tie→local)', () => {
    const ev = draw(100);                                   // seq-based ts (a small integer)
    useStore.getState().addDayEvent(ev);
    useStore.getState().updateDayEvent({ ...(ev as any), amount: 200 });   // preserves ev.ts on the way in; store overrides
    const stored = useStore.getState().dayLog.find((e) => e.id === ev.id)!;
    expect(stored.ts).toBeGreaterThan(ev.ts);               // bumped to Date.now() — no longer ties the stale copy
    expect((stored as Extract<DayEvent, { kind: 'draw' | 'paydown' }>).amount).toBe(200);
  });
});

describe('target:cb is journal-only; cbCollateral feeds the derived clock', () => {
  it('cb deposit does not change current BTC; a cbCollateral reading updates cbCollateralBtc', () => {
    useStore.getState().addDayEvent(depo(0.1, 'cb'));
    expect(cur()).toBeCloseTo(BASELINE);                    // unchanged — target:cb contributes 0

    useStore.getState().addDayEvent(cbColl(1.6));
    expect(useStore.getState().cbCollateralBtc).toBeCloseTo(1.6);
  });

  it('a target:cb deposit ALONE on a NEW month creates NO monthlyLog entry (no source:daily flip)', () => {
    useStore.getState().addDayEvent(depo(0.1, 'cb'));
    expect(useStore.getState().monthlyLog).toHaveLength(0);
  });

  it('a target:cb deposit into a previously source:manual month leaves it source:manual (Monthly editing stays allowed)', () => {
    useStore.getState().setMonthlyLog([{
      month: 1, date: TODAY, btcBought: 0, income: 0, paydown: 0, strikeBal: 200, strikeLtv: 0.1,
      loggedAt: 7, btcHeld: BASELINE, expensesActual: 50, source: 'manual', confirmed: true,
    } as any]);
    useStore.getState().addDayEvent(depo(0.1, 'cb'));
    expect(month1()!.source).toBe('manual');               // NOT flipped to daily
    // M2 guard still allows a Monthly (non-daily) upsert against it.
    useStore.getState().upsertLogEntry({ ...month1()!, expensesActual: 999, source: 'manual' });
    expect(month1()!.expensesActual).toBe(999);
  });

  it('a target:cb deposit in a month that also has a draw → month is daily (draw triggers), cb deposit unaffects current BTC', () => {
    useStore.getState().addDayEvent(draw(400));
    useStore.getState().addDayEvent(depo(0.1, 'cb'));
    const e = month1()!;
    expect(e.source).toBe('daily');                        // the draw made it daily
    expect(e.expensesActual).toBe(400);                    // rollup reflects the draw
    expect(cur()).toBeCloseTo(BASELINE);                   // cb deposit contributed no collateral
  });
});

describe('BUG1 — cbCollateralReading never touches monthlyLog', () => {
  it('a cbCollateralReading on an event-less month creates/flips NO monthlyLog entry', () => {
    useStore.getState().addDayEvent(cbColl(1.7));
    expect(useStore.getState().monthlyLog).toHaveLength(0);
    expect(useStore.getState().cbCollateralBtc).toBeCloseTo(1.7);
  });
});

describe('Partial→Full bridge preserves existing month fields', () => {
  it('a daily draw onto an existing month keeps miningSats/ndpPaid/loggedAt', () => {
    useStore.getState().setMonthlyLog([{
      month: 1, date: TODAY, btcBought: 0, income: 0, paydown: 0, strikeBal: 100, strikeLtv: 0.1,
      loggedAt: 4242, btcHeld: BASELINE, expensesActual: 0, miningSats: 5000, ndpPaid: 250,
    } as any]);
    useStore.getState().addDayEvent(draw(800));
    const e = month1()!;
    expect(e.expensesActual).toBe(800);   // daily flow applied
    expect(e.miningSats).toBe(5000);      // preserved (not blanked)
    expect(e.ndpPaid).toBe(250);          // preserved
    expect(e.loggedAt).toBe(4242);        // preserved (rollup has no loggedAt)
    expect(e.source).toBe('daily');
  });
});

describe('C2 — Seam 2 (cbCollateralBtc is a derived cache, not synced)', () => {
  it('setCbCollateralBtc emits a cbCollateralReading (not a balanceReading) and updates the cache', () => {
    useStore.getState().setCbCollateralBtc(1.9);
    const events = useStore.getState().dayLog.filter((e) => e.kind === 'cbCollateralReading');
    expect(events).toHaveLength(1);
    expect((events[0] as any).cbCollateral).toBeCloseTo(1.9);
    expect(useStore.getState().monthlyLog).toHaveLength(0);   // clock-only — no monthly entry
    expect(useStore.getState().cbCollateralBtc).toBeCloseTo(1.9);
  });

  it('cbCollateralBtc is ABSENT from the settings payload (no longer synced)', () => {
    const payload = buildSettingsPayload(useStore.getState());
    expect('cbCollateralBtc' in payload).toBe(false);
  });

  it('v20 — strikeCollateralBtc + pendingCollateralAdjustment are ABSENT from the settings payload', () => {
    const payload = buildSettingsPayload(useStore.getState());
    expect('strikeCollateralBtc' in payload).toBe(false);        // derived cache — never rides settings LWW
    expect('pendingCollateralAdjustment' in payload).toBe(false); // retired
  });
});

describe('M2 — Monthly write guard', () => {
  it('a non-daily upsert against a daily-owned month is blocked', () => {
    useStore.getState().addDayEvent(draw(500));
    const before = month1()!;
    expect(before.source).toBe('daily');
    // Simulate a Monthly direct-edit path (source undefined) trying to overwrite.
    useStore.getState().upsertLogEntry({ ...before, expensesActual: 99999, source: undefined });
    expect(month1()!.expensesActual).toBe(500);   // unchanged — blocked
    expect(month1()!.source).toBe('daily');
  });
});

describe('confirmMonth + reopen-on-edit', () => {
  it('confirmMonth sets confirmed:true; a later daily edit reopens it to false', () => {
    useStore.getState().addDayEvent(draw(500));
    useStore.getState().confirmMonth(1);
    expect(month1()!.confirmed).toBe(true);
    useStore.getState().addDayEvent(draw(200));
    expect(month1()!.confirmed).toBe(false);   // reopened
    expect(month1()!.expensesActual).toBe(700);
  });
});

describe('date change across a month boundary re-rolls both months', () => {
  it('moving an event from month 1 to month 2 empties month 1 and populates month 2', () => {
    const ev = draw(900);   // month 1 (today)
    useStore.getState().addDayEvent(ev);
    expect(month1()!.expensesActual).toBe(900);

    useStore.getState().updateDayEvent({ ...(ev as any), date: FUTURE });   // → month 2
    expect(useStore.getState().monthlyLog.find((e) => e.month === 1)).toBeUndefined();   // emptied daily month removed
    expect(useStore.getState().monthlyLog.find((e) => e.month === 2)?.expensesActual).toBe(900);
  });
});

describe('migration v18→19', () => {
  it('backfills source/confirmed, seeds a cbCollateralReading for hasCbLoan, defaults cbLtvAction, reproduces cbCollateralBtc', () => {
    const out: any = migrateState({
      monthlyLog: [{ month: 1, btcBought: 0.1, income: 0, paydown: 0, strikeBal: 1000, strikeLtv: 0.1, loggedAt: 1, btcHeld: 0.6, expensesActual: 100 }],
      hasCbLoan: true,
      cbCollateralBtc: 1.48,
      advisorActualBtcHeld: 0.5,
      expenses: 3500,
    });

    expect(out.monthlyLog[0].source).toBe('manual');
    expect(out.monthlyLog[0].confirmed).toBe(true);
    expect(out.cbLtvAction).toBe('paydown');
    expect(out.dayLog.some((e: any) => e.kind === 'cbCollateralReading' && e.cbCollateral === 1.48)).toBe(true);
    expect(out.cbCollateralBtc).toBeCloseTo(1.48);   // reproduced from the seeded reading
  });

  it('no cbCollateralReading seed when !hasCbLoan', () => {
    const out: any = migrateState({ monthlyLog: [], hasCbLoan: false, cbCollateralBtc: 1.48 });
    expect(out.dayLog).toHaveLength(0);
  });
});

describe('migration v19→20 (Collateral-Truth — reading-anchored Strike collateral)', () => {
  it('seeds strikeCollateralBtc from the old-math current position, strips pending, getCurrentBtcHeld unchanged', () => {
    // Old getCurrentBtcHeld = (last entry btcHeld) + pending = 1.038488 + (−0.206442) = 0.832046.
    const out: any = migrateState({
      monthlyLog: [
        { month: 1, btcBought: 0.15, income: 0, paydown: 0, strikeBal: 2927, strikeLtv: 0.06, loggedAt: 1, btcHeld: 0.150221, expensesActual: 100 },
        { month: 2, btcBought: 0.06, income: 0, paydown: 0, strikeBal: 4592, strikeLtv: 0.09, loggedAt: 2, btcHeld: 1.038488, expensesActual: 100 },
      ],
      advisorActualBtcHeld: 0.150221,
      pendingCollateralAdjustment: -0.206442,
      hasCbLoan: false,
    });
    expect(out.strikeCollateralBtc).toBeCloseTo(0.832046, 6);   // seed = last.btcHeld + pending
    expect('pendingCollateralAdjustment' in out).toBe(false);   // stripped from the migrated shape
    // No legacy reading carries strikeCollateral → derive returns the seed → getCurrentBtcHeld identical.
    useStore.setState({ dayLog: out.dayLog ?? [], strikeCollateralBtc: out.strikeCollateralBtc } as never);
    expect(useStore.getState().getCurrentBtcHeld()).toBeCloseTo(0.832046, 6);
  });

  it('empty log → seed = advisorActualBtcHeld + pending', () => {
    const out: any = migrateState({ monthlyLog: [], advisorActualBtcHeld: 0.7, pendingCollateralAdjustment: 0.05, hasCbLoan: false });
    expect(out.strikeCollateralBtc).toBeCloseTo(0.75);
  });
});

describe('persistence', () => {
  it('partialize output includes dayLog + cbLtvAction', () => {
    useStore.getState().addDayEvent(draw(100));
    const out: any = partializeState(useStore.getState());
    expect('dayLog' in out).toBe(true);
    expect('cbLtvAction' in out).toBe(true);
  });

  it('partialize output includes deletedDayEvents (persists via rest like deletedMonths)', () => {
    const out: any = partializeState(useStore.getState());
    expect('deletedDayEvents' in out).toBe(true);
  });

  it('v20 — strikeCollateralBtc persists (rides ...rest); pendingCollateralAdjustment is gone', () => {
    const out: any = partializeState(useStore.getState());
    expect('strikeCollateralBtc' in out).toBe(true);              // derived cache persisted (not synced)
    expect('pendingCollateralAdjustment' in out).toBe(false);     // retired field
  });
});

describe('P3 — dayLog rides records sync', () => {
  it('deleteDayEvent removes the event AND writes a deletedDayEvents[id] tombstone', () => {
    const ev = draw(300);
    useStore.getState().addDayEvent(ev);
    expect(useStore.getState().dayLog.some((e) => e.id === ev.id)).toBe(true);

    useStore.getState().deleteDayEvent(ev.id);
    expect(useStore.getState().dayLog.some((e) => e.id === ev.id)).toBe(false);
    expect(typeof useStore.getState().deletedDayEvents[ev.id]).toBe('number');
  });

  it('a journal-only addDayEvent (cbCollateralReading) marks recordsDirty (publish trigger) and creates NO monthly entry', () => {
    useStore.getState().addDayEvent(cbColl(1.55));
    expect(useStore.getState().recordsDirty).toBe(true);   // monthOf===null would skip reroll → explicit publish path is what propagates it
    expect(useStore.getState().monthlyLog).toHaveLength(0);
  });

  it('raw setDayLog replaces the journal AND folds the cbCollateralBtc derive once (newest reading), no monthly reroll', () => {
    // Seed an existing manual month — setDayLog must NOT touch it (it is not a rollup path).
    useStore.getState().setMonthlyLog([{
      month: 1, date: TODAY, btcBought: 0, income: 0, paydown: 0, strikeBal: 100, strikeLtv: 0.1,
      loggedAt: 9, btcHeld: BASELINE, expensesActual: 10, source: 'manual', confirmed: true,
    } as never]);

    const e1 = cbColl(1.1);      // ts smaller (created first)
    const e2 = cbColl(2.2);      // ts larger → newest cbCollateral
    useStore.getState().setDayLog([e1, e2]);

    expect(useStore.getState().dayLog.map((e) => e.id)).toEqual([e1.id, e2.id]);
    expect(useStore.getState().cbCollateralBtc).toBeCloseTo(2.2);    // derived once from the merged array
    expect(month1()!.expensesActual).toBe(10);                       // manual month untouched (no reroll)
  });

  it('setDeletedDayEvents raw-sets the tombstone map', () => {
    useStore.getState().setDeletedDayEvents({ z: 12345 });
    expect(useStore.getState().deletedDayEvents.z).toBe(12345);
  });
});

// §5b, as batch 3 has it — every change of the journal works the two balances out again: a reading logged, put right or
// deleted here, and the merged journal a sync brings (setDayLog) alike. No device sends another its answer.
describe('§5b — the journal sets the balances', () => {
  const cbReading = (strikeBal: number, cbBal: number, cbLiqPrice?: number, date = TODAY): DayEvent =>
    ({ id: id(), date, ts: ts(), kind: 'balanceReading', reading: { strikeBal, strikeLtv: 0.12, cbBal, cbLtv: 0.5, cbCollateral: 1.4, ...(cbLiqPrice !== undefined ? { cbLiqPrice } : {}) } });

  beforeEach(() => {
    useStore.setState({
      hasCbLoan: true, planEvents: [],
      advisorActualBlocBalance: 0, advisorActualBlocBalanceAsOf: null,
      cbLoanBalance: 0, cbLoanBalanceAsOf: null,
      cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null,
    } as never);
  });

  it('addDayEvent(balanceReading) sets advisorActualBlocBalance / cbLoanBalance, dated its day — never a liquidation price an older entry holds', () => {
    useStore.getState().addDayEvent(cbReading(5000, 40000, 61000));
    const s = useStore.getState();
    expect(s.advisorActualBlocBalance).toBe(5000);
    expect(s.cbLoanBalance).toBe(40000);
    expect(s.advisorActualBlocBalanceAsOf).toBe(TODAY);
    expect(s.cbLoanBalanceAsOf).toBe(TODAY);
    expect([s.cbLiquidationPrice, s.cbLiquidationPriceAsOf]).toEqual([0, null]);   // worked out by every screen (batch 3)
  });

  it('a liquidation price typed before batch 3 is put away with the first entry (0, no date); the balance is set as ever', () => {
    useStore.setState({ cbLiquidationPrice: 55000, cbLiquidationPriceAsOf: '2025-01-01' } as never);
    useStore.getState().addDayEvent(cbReading(5000, 40000 /* no liq */));
    const s = useStore.getState();
    expect(s.cbLoanBalance).toBe(40000);
    expect([s.cbLiquidationPrice, s.cbLiquidationPriceAsOf]).toEqual([0, null]);   // before batch 3: 55,000 of 2025 stayed, and the screens showed it
  });

  it('setDayLog (merge) folds cbCollateralBtc AND the balances: a reading that comes by a sync sets them here too', () => {
    // Before batch 3 it did not: this device went on showing its own 9,000 until the other device's balance came as a plan edit.
    useStore.setState({ advisorActualBlocBalance: 9000, advisorActualBlocBalanceAsOf: TODAY, cbCollateralBtc: 1.48 } as never);
    useStore.getState().setDayLog([{ ...cbReading(1234, 5678, 61000), ts: Date.now() }]);   // read since: the 9,000 is a balance typed before the plan had a log
    const s = useStore.getState();
    expect(s.cbCollateralBtc).toBeCloseTo(1.4);   // derived from the merged reading's cbCollateral (the fold)
    expect([s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf]).toEqual([1234, TODAY]);
    expect([s.cbLoanBalance, s.cbLoanBalanceAsOf]).toEqual([5678, TODAY]);
    expect([s.planEvents, s.cbLiquidationPrice]).toEqual([[], 0]);   // a merge writes nothing
  });

  it('deleting the anchor-source reading falls back to the date-latest survivor', () => {
    const older = cbReading(3000, 30000, 60000, YESTERDAY);
    useStore.getState().addDayEvent(older);
    const newer = cbReading(5000, 40000, 61000, TODAY);   // later date → becomes the source
    useStore.getState().addDayEvent(newer);
    expect(useStore.getState().advisorActualBlocBalance).toBe(5000);
    useStore.getState().deleteDayEvent(newer.id);
    // Falls back to the older (only surviving) reading, not the deleted value.
    expect(useStore.getState().advisorActualBlocBalance).toBe(3000);
    expect(useStore.getState().cbLoanBalance).toBe(30000);
    expect(useStore.getState().cbLoanBalanceAsOf).toBe(YESTERDAY);
  });
});

// §5b — the Strike-balance freshness stamp is a synced setting.
describe('§5b — advisorActualBlocBalanceAsOf synced setting', () => {
  it('default null; in the settings payload; setAdvisorActualBlocBalance stamps asOf=today', () => {
    useStore.setState({ advisorActualBlocBalanceAsOf: null } as never);
    expect('advisorActualBlocBalanceAsOf' in buildSettingsPayload(useStore.getState())).toBe(true);
    useStore.getState().setAdvisorActualBlocBalance(7777);
    expect(useStore.getState().advisorActualBlocBalance).toBe(7777);
    expect(useStore.getState().advisorActualBlocBalanceAsOf).toBe(TODAY);
  });
});

// C-P3 — emitBalanceReading with a strikeCollateral override becomes a COLLATERAL anchor.
describe('emitBalanceReading — strikeCollateral override (v20)', () => {
  const latestReading = () => {
    const rs = useStore.getState().dayLog.filter((e) => e.kind === 'balanceReading');
    return (rs[rs.length - 1] as Extract<DayEvent, { kind: 'balanceReading' }>).reading;
  };

  it('with the override → getCurrentBtcHeld anchors to the value; strikeLtv from the new collateral', () => {
    useStore.setState({ advisorActualBlocBalance: 30000, btcPrice: 100000, hasCbLoan: false } as never);
    useStore.getState().emitBalanceReading({ strikeCollateral: 0.8 });
    expect(useStore.getState().getCurrentBtcHeld()).toBeCloseTo(0.8);   // reading anchors current
    const r = latestReading();
    expect(r.strikeCollateral).toBeCloseTo(0.8);
    expect(r.strikeLtv).toBeCloseTo(30000 / (0.8 * 100000));            // LTV from the NEW collateral (0.375)
  });

  it('without the override → the emitted reading carries NO strikeCollateral; current unchanged', () => {
    useStore.setState({ strikeCollateralBtc: BASELINE, dayLog: [], advisorActualBlocBalance: 30000, btcPrice: 100000 } as never);
    const before = useStore.getState().getCurrentBtcHeld();
    useStore.getState().emitBalanceReading({ strikeBal: 25000 });       // debt-only re-anchor
    expect(latestReading().strikeCollateral).toBeUndefined();
    expect(useStore.getState().getCurrentBtcHeld()).toBeCloseTo(before);
  });
});

// Calendar-bucket reconcile — re-roll stored entries under the corrected bucketing. START 2026-06-01 so a
// 2026-07-01 event moves M1 (legacy 30.4375) → M2 (calendar).
describe('reconcileMonthBuckets', () => {
  const START = '2026-06-01';
  const dOn = (date: string): DayEvent => ({ id: id(), date, ts: ts(), kind: 'draw', amount: 1000 });
  const rOn = (strikeBal: number, date: string): DayEvent => ({ id: id(), date, ts: ts(), kind: 'balanceReading', reading: { strikeBal, strikeLtv: 0.1 } });
  const depOn = (amount: number, date: string): DayEvent => ({ id: id(), date, ts: ts(), kind: 'deposit', amount, target: 'strike' });
  const seedEntry = (over: Partial<MonthlyLogEntry>): MonthlyLogEntry => ({
    month: 1, date: START, btcBought: 0, income: 0, paydown: 0, strikeBal: 0, strikeLtv: 0,
    loggedAt: 1, updatedAt: 1, btcHeld: BASELINE, expensesActual: 0, source: 'daily', confirmed: false, ...over,
  });

  it('moves a boundary event M1→M2: empties the stale M1 daily entry, creates M2; second run + flag', () => {
    const dayLog = [dOn('2026-07-01'), rOn(5000, '2026-07-01')];   // both bucket to M2 under the fix
    useStore.setState({
      advisorStartDate: START, dayLog,
      monthlyLog: [seedEntry({ month: 1, expensesActual: 1000, strikeBal: 5000, strikeLtv: 0.1 })],   // stale: rolled into M1 under 30.4375
      deletedMonths: {}, isAuthenticated: false, nostrSigner: null, nostrPubkey: '', monthBucketReconcileDone: false,
    } as never);

    useStore.getState().reconcileMonthBuckets();
    expect(useStore.getState().monthlyLog.find((e) => e.month === 1)).toBeUndefined();   // emptied
    const m2 = useStore.getState().monthlyLog.find((e) => e.month === 2)!;
    expect(m2.expensesActual).toBe(1000);
    expect(m2.strikeBal).toBe(5000);
    expect(useStore.getState().monthBucketReconcileDone).toBe(true);

    const snapshot = JSON.stringify(useStore.getState().monthlyLog);
    useStore.getState().reconcileMonthBuckets();   // idempotent
    expect(JSON.stringify(useStore.getState().monthlyLog)).toBe(snapshot);
  });

  it('Correction 1: a boundary STRIKE deposit re-rolls BOTH neighbor months even when sameRollupFields matches', () => {
    // Draws/readings in Jun & Jul stay put (stable rollup fields); only the Jul-1 deposit moves M1→M2.
    const dayLog = [dOn('2026-06-15'), rOn(3000, '2026-06-15'), dOn('2026-07-20'), rOn(8000, '2026-07-20'), depOn(0.1, '2026-07-01')];
    // Seed BOTH entries to EXACTLY the fresh rollup → sameRollupFields is TRUE, so only the collateral-delta check can fire.
    const fresh1 = rollupMonth(dayLog, 1, START, priorStocksForMonth(dayLog, START, 1)).entry;
    const fresh2 = rollupMonth(dayLog, 2, START, priorStocksForMonth(dayLog, START, 2)).entry;
    const seeded1 = seedEntry({ month: 1, date: START, ...fresh1 });
    const seeded2 = seedEntry({ month: 2, date: '2026-07-01', ...fresh2 });
    // F1 — pin the premise. The seeds spread `fresh`, so they also carry provisional:false; the assertion is what KEEPS
    // this true if the seed builder or the rollup's keys ever diverge (else the test re-routes through the field-diff
    // branch and passes for the wrong reason).
    expect(sameRollupFields(seeded1, fresh1)).toBe(true);   // the premise: only the collateral-delta branch can re-roll
    expect(sameRollupFields(seeded2, fresh2)).toBe(true);
    useStore.setState({
      advisorStartDate: START, dayLog,
      monthlyLog: [seeded1, seeded2],
      deletedMonths: {}, isAuthenticated: false, nostrSigner: null, nostrPubkey: '', monthBucketReconcileDone: false,
    } as never);

    useStore.getState().reconcileMonthBuckets();
    const m1 = useStore.getState().monthlyLog.find((e) => e.month === 1)!;
    const m2 = useStore.getState().monthlyLog.find((e) => e.month === 2)!;
    expect(m1.updatedAt).not.toBe(1);   // re-rolled despite identical rollup fields — the collateral-delta comparison caught it
    expect(m2.updatedAt).not.toBe(1);
  });

  // ── provisional-clears-on-reading-spec-v1 ─────────────────────────────────────────────────────────────────────
  const month = (m: number) => useStore.getState().monthlyLog.find((e) => e.month === m);
  const fresh = () => useStore.setState({
    advisorStartDate: START, dayLog: [], monthlyLog: [], deletedMonths: {}, deletedDayEvents: {},
    isAuthenticated: false, nostrSigner: null, nostrPubkey: '', recordsDirty: false,
  } as never);
  // A signed month-1 entry seeded from its own fresh rollup, with `provisional` controlled by the caller.
  const seedSigned = (provisional: boolean | undefined) => {
    const dayLog = [dOn('2026-06-15'), rOn(3000, '2026-06-15')];
    const { provisional: _drop, ...legacy } = rollupMonth(dayLog, 1, START).entry;   // a legacy entry has no key
    void _drop;
    const seeded = seedEntry({ month: 1, ...legacy, confirmed: true, ...(provisional !== undefined ? { provisional } : {}) });
    useStore.setState({
      advisorStartDate: START, dayLog, monthlyLog: [seeded], deletedMonths: {}, deletedDayEvents: {},
      isAuthenticated: false, nostrSigner: null, nostrPubkey: '', monthBucketReconcileDone: false, recordsDirty: false,
    } as never);
  };

  it('⭐ the ReviewSheet promise: adding a reading clears provisional', () => {
    fresh();
    useStore.getState().addDayEvent(rOn(3000, '2026-06-15'));
    useStore.getState().addDayEvent(dOn('2026-07-20'));
    expect(month(2)!.provisional).toBe(true);   // carried from month 1
    useStore.getState().addDayEvent(rOn(4000, '2026-07-21'));
    expect(month(2)!.provisional).toBe(false);
  });

  it('⭐ a legacy entry (no provisional key) is inert to the reconcile — stays signed, no publish', () => {
    seedSigned(undefined);
    useStore.getState().reconcileMonthBuckets();
    expect(month(1)!.confirmed).toBe(true);
    expect(useStore.getState().recordsDirty).toBe(false);
  });

  it('⭐ a stale provisional:true is inert to the reconcile — waits for the next edit', () => {
    seedSigned(true);
    useStore.getState().reconcileMonthBuckets();
    expect(month(1)!.confirmed).toBe(true);
    expect(month(1)!.provisional).toBe(true);
    expect(useStore.getState().recordsDirty).toBe(false);
  });

  it('self-heal, and its cost: the next edit clears the stale flag AND un-signs the month', () => {
    seedSigned(true);
    useStore.getState().reconcileMonthBuckets();
    useStore.getState().addDayEvent(dOn('2026-06-20'));
    expect(month(1)!.provisional).toBe(false);
    // LD4 reopen-on-edit — the owner sees the month un-sign as the flag corrects; see the spec's *Costs*.
    expect(month(1)!.confirmed).toBe(false);
  });

  it('the false→true direction: deleting a month\'s reading brings the carry-forward (and the flag) back', () => {
    fresh();
    useStore.getState().addDayEvent(rOn(3000, '2026-06-15'));
    useStore.getState().addDayEvent(dOn('2026-07-20'));
    const r2 = rOn(4000, '2026-07-21');
    useStore.getState().addDayEvent(r2);
    expect(month(2)!.provisional).toBe(false);
    useStore.getState().deleteDayEvent(r2.id);
    expect(month(2)!.provisional).toBe(true);
    expect(month(2)!.strikeBal).toBe(3000);   // carried from month 1
  });

  it('monthBucketReconcileDone: default false, rides partialize, NOT in the settings payload', () => {
    useStore.setState({ monthBucketReconcileDone: false } as never);
    expect('monthBucketReconcileDone' in partializeState(useStore.getState())).toBe(true);
    expect('monthBucketReconcileDone' in buildSettingsPayload(useStore.getState())).toBe(false);
  });
});

// provisional-clears-on-reading-spec-v1, change 3b — the Review sheet's reading now lands on a PAST date, so the sheet
// must not stamp TODAY's Strike collateral onto it. Through the real store + the real builder.
describe('a past-dated reading never states Strike collateral', () => {
  const START = '2026-06-01';
  const sheet: SheetState = {
    type: 'setBalance', amount: null, collateralDir: 'deposit', collateralTarget: 'strike', debtTarget: 'strike',
    strikeBal: 3000, strikeLtv: 10, strikeCollateral: null, pledgeToStrike: false,
    cbBal: null, cbLtv: null, cbCollateral: null, buyUsd: null,
  };

  it('⭐ current collateral is untouched and the past month records no btcHeld', () => {
    useStore.setState({ advisorStartDate: START, dayLog: [], monthlyLog: [], deletedMonths: {}, deletedDayEvents: {}, strikeCollateralBtc: 0 } as never);
    useStore.getState().addDayEvent({ id: id(), date: '2026-06-15', ts: ts(), kind: 'balanceReading', reading: { strikeBal: 2000, strikeLtv: 0.1, strikeCollateral: 0.5 } });
    useStore.getState().addDayEvent({ id: id(), date: '2026-08-10', ts: ts(), kind: 'deposit', amount: 0.1, target: 'strike' });
    expect(cur()).toBeCloseTo(0.6);   // June anchor 0.5 + the August deposit after it

    const policy = readingCollateralPolicy(true, cur());   // the Review sheet's reading, backfilled into July
    buildEventsFromSheet(sheet, false, 100000, '2026-07-20', Date.now(), id, policy.fallback, 0)
      .forEach((e) => useStore.getState().addDayEvent(e));

    // Mutation: fall back to today's figure on a past add → the July reading states 0.6, becomes the latest-dated
    // anchor, and the August deposit counts AGAIN → 0.7. That is the double count this policy exists to prevent.
    expect(cur()).toBeCloseTo(0.6);
    const july = useStore.getState().monthlyLog.find((e) => e.month === 2)!;
    expect(july.strikeBal).toBe(3000);
    expect(july.provisional).toBe(false);
    expect(july.btcHeld).toBeUndefined();   // absent = never recorded — not today's figure
  });
});
