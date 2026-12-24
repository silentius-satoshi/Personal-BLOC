import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Restore v1.2 — THE PROMISE IS CHECKED. The screen says "Nothing you logged is removed"; `planRestore` counts what the
// result would no longer hold (`counts.lost`), and a restore that would lose anything is refused: the store writes
// nothing, and the screen's words say so (`refusedLine`). No journal tried makes the real merge lose an entry (the
// sweep's ⭐ SUPERSET; an id held twice is read at its newest copy — ⭐ HELD TWICE), so the merge is made to lose one
// here: the guard is for the loss nobody has thought of. Round synthetic figures only (the repo is public).
vi.hoisted(() => {
  const shim = () => {
    const mem = new Map<string, string>();
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, String(v)); },
      removeItem: (k: string) => { mem.delete(k); },
      clear: () => { mem.clear(); },
    };
  };
  (globalThis as unknown as { localStorage: unknown }).localStorage = shim();
  (globalThis as unknown as { sessionStorage: unknown }).sessionStorage = shim();
});

const lose = vi.hoisted(() => ({ id: null as string | null, month: null as number | null, older: false }));
vi.mock('../../simulation/mergeRecords', async (original) => {
  const real = await original<typeof import('../../simulation/mergeRecords')>();
  return {
    ...real,
    mergeRecords: (...args: Parameters<typeof real.mergeRecords>) => {
      const out = real.mergeRecords(...args);
      return {
        ...out,
        dayLog: out.dayLog.flatMap((e) => (e.id !== lose.id ? [e] : lose.older ? [{ ...e, ts: e.ts - 1 }] : [])),
        entries: out.entries.filter((e) => e.month !== lose.month),
      };
    },
  };
});

import { useStore } from '../useStore';
import { planRestore } from '../../lib/backup/restorePlan';
import { refusedLine } from '../../components/Settings/restoreView';
import { CURRENT_STORE_VERSION } from '../../lib/storeVersion';
import type { PlanBackup } from '../../lib/backup/exportPlan';
import type { DayEvent, MonthlyLogEntry } from '../../simulation/types';

const DAY = 86_400_000;
const NOW = Date.now();
const T = (daysAgo: number) => NOW - daysAgo * DAY;
const draw = (id: string, date: string, ts: number, amount: number): DayEvent => ({ id, date, ts, kind: 'draw', amount });
const month = (n: number, at: number): MonthlyLogEntry => ({ month: n, date: `2026-0${n}-01`, btcBought: 0, income: 0, paydown: 0, strikeBal: 1000 * n,
  strikeLtv: 0.2, loggedAt: at, updatedAt: at, expensesActual: 0, source: 'daily', confirmed: false } as MonthlyLogEntry);
const A = draw('a', '2026-02-03', T(28), 300), LATER = draw('later', '2026-03-02', T(4), 250);
const file = (): PlanBackup => ({
  format: 'personal-bloc-plan-backup', schemaVersion: 1, storeVersion: CURRENT_STORE_VERSION, exportedAt: new Date(T(27)).toISOString(),
  plan: { settings: { income: 5000 }, records: { monthlyLog: [], deletedMonths: {}, dayLog: [A], deletedDayEvents: {} } },
});
const st = () => useStore.getState();
const snapshot = () => JSON.stringify([st().income, st().dayLog, st().deletedDayEvents, st().monthlyLog, st().deletedMonths, st().planEvents,
  st().planDirty, st().recordsDirty, st().planLoaded, st().initialSettingsPullDone, st().restoreUndo]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  lose.id = null; lose.month = null; lose.older = false;
  useStore.setState({
    isAuthenticated: false, nostrSigner: null, nostrPubkey: 'pk-one', viewerMode: false, nostrAuthEnabled: false,
    planLoaded: true, initialSettingsPullDone: true, planEvents: [], planDirty: false, prefsDirty: false, recordsDirty: false, restoreUndo: null,
    income: 4000, monthlyLog: [month(3, T(4))], deletedMonths: {}, dayLog: [A, LATER], deletedDayEvents: {},
  } as never);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('⭐ Restore — the promise is checked: a restore that would lose anything is refused', () => {
  it('PREMISE — the real merge loses nothing here: no loss counted, and the restore applies', () => {
    expect(planRestore(st(), file()).counts.lost).toBe(0);
    expect(refusedLine(st().applyPlanBackup(file()))).toBeNull();
    expect(st().income, 'PREMISE applied').toBe(5000);
  });

  it('⭐ LOST IS COUNTED — an entry gone from the result, one left at an older copy, a month gone: each is a loss', () => {
    lose.id = 'later';
    expect(planRestore(st(), file()).counts.lost, 'LOST IS COUNTED an entry gone').toBe(1);
    lose.older = true;
    expect(planRestore(st(), file()).counts.lost, 'LOST IS COUNTED an older copy in its place').toBe(1);
    lose.id = null; lose.month = 3;
    expect(planRestore(st(), file()).counts.lost, 'LOST IS COUNTED a month gone').toBe(1);
    lose.id = 'a';
    expect(planRestore(st(), file()).counts.lost, 'LOST IS COUNTED both').toBe(2);
  });

  it('⭐ REFUSED — the store writes nothing: no setting, no entry, no event, no flag; and the screen is given the words', () => {
    lose.id = 'later';
    const before = snapshot();
    const counts = st().applyPlanBackup(file(), { bringBack: true });
    expect(counts.lost, 'REFUSED premise').toBe(1);
    expect(snapshot(), 'REFUSED nothing was written').toBe(before);
    expect(refusedLine(counts), 'REFUSED the words').toBe('This backup can’t be added without losing entries on this device. Nothing was changed.');
  });
});
