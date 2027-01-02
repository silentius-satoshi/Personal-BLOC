// Batch 3 — several devices of one plan, played in the one store one after another (a device is its whole state), and the relay between them: what the
// balance tests and the small benches run on. THE RIGHT ANSWER is kept apart from the app (`right`): what a person really read or typed, for which day,
// and when it was first said, of what that device has heard. Each test file mocks the sync engine itself (`vi.mock` is hoisted there) and fakes the clock.
// ⚠ SYNTHETIC: every figure is invented, and each balance is a new number, so a wrong one can't pass for another.
import { vi } from 'vitest';
import { useStore } from '../useStore';
import { buildPlanBackup, type PlanBackup } from '../../lib/backup/exportPlan';
import { foldPlanEvents, unionPlanEvents } from '../../lib/planEvents/fold';
import { compactPlanEvents } from '../../lib/planEvents/compact';
import type { PlanEvent } from '../../lib/planEvents/types';
import { mergeRecords, type RecordsState } from '../../simulation/mergeRecords';
import type { DayEvent } from '../../simulation/types';
import type { StoreState } from '../types';
import { toLocalISO } from '../../utils/format';

// Under Node the store has no storage, and zustand says so at every write: 100 MB of one line, in a whole run. That line is left out here; any other is said.
const warn = console.warn;
console.warn = (...said: unknown[]): void => { if (!String(said[0]).startsWith('[zustand persist middleware] Unable to update item')) warn(...said); };

export type Reading = Extract<DayEvent, { kind: 'balanceReading' }>;
export type F = 'strike' | 'cb';
export const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = new Date(2027, 0, 10, 12).getTime();
export const FIGURES: readonly F[] = ['strike', 'cb'];
const FIELD = { strike: 'advisorActualBlocBalance', cb: 'cbLoanBalance' } as const, READ = { strike: 'strikeBal', cb: 'cbBal' } as const;

const st = () => useStore.getState();
export const START = {
  ...st(), nostrPubkey: 'pk-one', nostrAuthEnabled: true, initialSettingsPullDone: true, planLoaded: true, hasCbLoan: true, cbAprPct: 0, btcPrice: 80_000,
  advisorStartDate: '2026-12-01', planEvents: [], dayLog: [], deletedDayEvents: {}, monthlyLog: [], deletedMonths: {},
} as unknown as StoreState;

/** A balance as a screen has it: the figure, and the day it is from. */
export const shown = (s: StoreState, f: F): [number, string | null] => [s[FIELD[f]], s[`${FIELD[f]}AsOf`]];
export const both = (s: StoreState): string => JSON.stringify(FIGURES.map((f) => shown(s, f)));
/** Repeatable chance. */
export const mulberry = (a: number) => (): number => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

type Typed = { f: F | 'cold'; v: number; day: string; at: number };
type Relay = { plan?: PlanEvent[]; journal?: RecordsState; at: number; knows: Set<number> };
export type File = { file: PlanBackup; knew: Set<number> };

export function world(names: readonly string[]) {
  let dev: Record<string, StoreState> = Object.fromEntries(names.map((d) => [d, START]));
  let relay: Relay = { at: 0, knows: new Set() }, knows: Record<string, Set<number>> = Object.fromEntries(names.map((d) => [d, new Set<number>()]));
  let clock = T0, money = 1000, n = 0;
  const said = new Map<string, Set<F>>();   // a reading's id → the figures really read into it
  const typed: Typed[] = [], gone = new Set<number>();
  const value = (): number => money++, iso = (ms: number): string => toLocalISO(new Date(ms)), soon = (): string => iso(clock + 2 * DAY);
  const on = <R,>(d: string, act: () => R): R => { vi.setSystemTime(clock); useStore.setState(dev[d], true); const out = act(); dev = { ...dev, [d]: { ...st() } }; return out; };
  const journal = (): RecordsState => ({ entries: [], deletions: {}, dayLog: st().dayLog, dayLogDeletions: st().deletedDayEvents });
  const readings = (d: string): Reading[] => dev[d].dayLog.filter((e): e is Reading => e.kind === 'balanceReading');
  const states = (id: string, f: F): boolean => said.get(id)!.has(f);
  // As sync.ts and planEvents apply what a pull brings: the plan's log joined and folded, then the journal merged; and as a publish sends them.
  const hear = (d: string, planToo = true): void => {
    if (relay.plan && planToo) { const log = unionPlanEvents(st().planEvents, relay.plan); st().setPlanEvents(log); st().applyPlanFold(foldPlanEvents(log)); st().setLastPlanEventsSyncAt(relay.at); st().setPlanLoaded(true); }
    if (relay.journal) { const m = mergeRecords(journal(), relay.journal, { preferLocalOnTie: st().recordsDirty, byContent: true }); st().setDayLog(m.dayLog); st().setDeletedDayEvents(m.dayLogDeletions); st().setLastRecordsSyncAt(relay.at); }
    if (planToo) for (const k of relay.knows) knows[d].add(k);
  };
  const tell = (d: string, planToo: boolean): void => {
    relay = { ...relay, journal: journal() }; st().setRecordsDirty(false);
    if (!planToo) return;
    const log = compactPlanEvents(st().planEvents, Date.now());
    st().setPlanEvents(log); st().setPlanDirty(false); relay = { ...relay, plan: log, at: Math.floor(Date.now() / 1000), knows: new Set(knows[d]) };
  };
  return {
    of: (d: string) => dev[d], on, readings, typed, gone, knows: (d: string) => knows[d], now: () => clock, wait: (ms: number) => { clock += ms; }, day: (back: number) => iso(clock - back * DAY),
    /** A new phone: nothing in it, its plan not loaded. */
    fresh: (d: string) => { dev = { ...dev, [d]: { ...START, planLoaded: false } as StoreState }; knows = { ...knows, [d]: new Set() }; },
    copy: (d: string, of: string) => { dev = { ...dev, [d]: dev[of] }; knows = { ...knows, [d]: new Set(knows[of]) }; },
    /** A reading logged in the sheet for `back` days ago: Strike's balance (`strike`: a figure given), and Coinbase's where `two`. */
    read: (d: string, back = 0, two = true, strike = value()): string => {
      const id = `r${n++}`; said.set(id, new Set(two ? FIGURES : ['strike']));
      on(d, () => st().addDayEvent({ id, date: iso(clock - back * DAY), ts: clock, kind: 'balanceReading', reading: { strikeBal: strike, strikeLtv: 0.2, ...(two ? { cbBal: value(), cbLtv: 0.3, cbCollateral: 1 } : {}) } }));
      return id;
    },
    /** The Safety card's two boxes: one balance typed, the rest as it came. */
    box: (d: string, f: F) => { const v = value(); on(d, () => { const had = new Set(st().dayLog.map((e) => e.id)); st().emitBalanceReading(f === 'strike' ? { strikeBal: v } : { cbBal: v }); for (const e of st().dayLog) if (!had.has(e.id)) said.set(e.id, new Set([f])); }); },
    /** Settings' two fields: said now — for today, or for the day of a reading already dated a day or two ahead (another time zone's). */
    type: (d: string, f: F): number => {
      const v = value(), day = readings(d).reduce((to, e) => (states(e.id, f) && e.date > to && e.date <= soon() ? e.date : to), iso(clock));
      on(d, () => (f === 'strike' ? st().setAdvisorActualBlocBalance(v) : st().setCbLoanBalance(v)));
      typed.push({ f, v, day, at: clock }); knows[d].add(typed.length - 1); return v;
    },
    /** Cold storage's total, typed now. */
    cold: (d: string): number => { const v = value(); on(d, () => st().setColdStorageBtc(v)); typed.push({ f: 'cold', v, day: iso(clock), at: clock }); knows[d].add(typed.length - 1); return v; },
    fix: (d: string, e: Reading, back: number | null = null) => on(d, () => st().updateDayEvent({ ...e, ...(back !== null ? { date: iso(clock - back * DAY) } : {}), reading: { ...e.reading, ...(states(e.id, 'strike') ? { strikeBal: value() } : {}), ...(states(e.id, 'cb') ? { cbBal: value() } : {}) } })),
    drop: (d: string, e: Reading) => on(d, () => st().deleteDayEvent(e.id)),
    undrop: (d: string, e: Reading) => on(d, () => st().undoDayEventDeletion(e)),
    other: (d: string) => on(d, () => st().addDayEvent({ id: `b${n++}`, date: iso(clock), ts: clock, kind: 'buy', amount: 0.001 })),
    /** `planToo` false: the journal comes, and not the plan's log (the relay that has it doesn't answer, or its copy can't be read yet). */
    pull: (d: string, planToo = true) => on(d, () => hear(d, planToo)), sync: (d: string) => on(d, () => { hear(d); tell(d, true); }),
    /** Put away mid-sync: its journal went out, its plan's log didn't. */
    closed: (d: string) => on(d, () => { hear(d); tell(d, false); }),
    /** These devices sync, twice round. */
    settle: (...who: string[]) => { for (let k = 0; k < 2; k++) for (const d of who.length > 0 ? who : names) { clock += MIN; on(d, () => { hear(d); tell(d, true); }); } },
    /** The app is opened on it, or its open screen sees the day turn: a reading dated ahead may have come to its day since the last sync (D7). */
    open: (d: string) => on(d, () => st().settleToday()),
    export: (d: string): File => ({ file: on(d, () => JSON.parse(JSON.stringify(buildPlanBackup(st()))) as PlanBackup), knew: new Set(knows[d]) }),
    restore: (d: string, b: File, bringBack = false) => { const c = on(d, () => st().applyPlanBackup(b.file, { bringBack })); for (const k of b.knew) knows[d].add(k); return c; },
    undo: (d: string) => on(d, () => st().undoRestore()),
    /** Where the story stands: call what it gives, and it is there again. */
    fork: () => { const was = { dev, relay, clock, knows: Object.entries(knows).map(([d, k]) => [d, [...k]] as const) }; return () => { ({ dev, relay, clock } = was); knows = Object.fromEntries(was.knows.map(([d, k]) => [d, new Set(k)])); }; },
    /** What a person would say it is, of what this device has heard: the latest still there, by its day, then by when it was first said. null: nothing says it. */
    right: (d: string, f: F): [number, string] | null => {
      const all = [...typed.filter((t, i) => t.f === f && knows[d].has(i) && !gone.has(i)).slice(-1),
        ...readings(d).filter((e) => states(e.id, f) && e.date <= soon()).map((e) => ({ f, v: e.reading[READ[f]] as number, day: e.date, at: e.at ?? e.ts }))];
      const last = all.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.at - b.at)).pop();
      return last ? [last.v, last.day] : null;
    },
    /** …and cold storage's: the total typed last. */
    rightCold: (d: string): number | null => typed.filter((t, i) => t.f === 'cold' && knows[d].has(i) && !gone.has(i)).pop()?.v ?? null,
  };
}
