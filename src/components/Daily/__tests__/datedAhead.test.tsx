// Batch 3 (§4.4, AHEAD-ENTRY) — an entry dated past today can be reached: the Journal lists it apart, with its edit and its Delete. Until then no day, week or
// month of the calendar showed it, and it could be neither corrected nor taken out. The sheet's own sentence is in sheetBalances.test.ts.
// ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../../lib/nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
// A static render reads a store's INITIAL state; the Journal is to be drawn from the state as it is.
vi.mock('../../../store/useStore', async (importActual) => {
  const { useStore: real } = await importActual<typeof import('../../../store/useStore')>();
  return { useStore: Object.assign((pick: (s: ReturnType<typeof real.getState>) => unknown) => pick(real.getState()), real) };
});
vi.mock('../../SimpleMode/SafetyDashboard', () => ({ SafetyDashboard: () => null }));   // the card above the log asks the browser whether the page is on screen
import { useStore } from '../../../store/useStore';
import { DailyModeView } from '../DailyModeView';
import { datedAhead } from '../dailyView';
import type { DayEvent } from '../../../simulation/types';

const NOW = new Date(2026, 10, 13, 12).getTime(), START = { ...useStore.getState() };
const draw = (id: string, date: string, ts = 1): DayEvent => ({ id, date, ts, kind: 'draw', amount: 1000 });
const read = (id: string, date: string): DayEvent => ({ id, date, ts: 1, kind: 'balanceReading', reading: { strikeBal: 5000, strikeLtv: 0.1 } });
const coins = (id: string, date: string): DayEvent => ({ id, date, ts: 1, kind: 'cbCollateralReading', cbCollateral: 1 });

/** The group as drawn: null when there is none, else its heading and each row's text, its edit and its Delete. */
function group(): { head: string; rows: { text: string; opens: boolean; deletes: boolean }[] } | null {
  const html = renderToStaticMarkup(<DailyModeView header={null} simpleView="daily" setSimpleView={() => {}} />);
  const at = html.indexOf('data-testid="dated-ahead"');
  if (at < 0) return null;
  const from = html.slice(html.lastIndexOf('<div', at));
  let depth = 0, end = 0;   // the group's own element, to its closing tag
  for (const m of from.matchAll(/<(\/?)div\b[^>]*>/g)) { depth += m[1] ? -1 : 1; if (depth === 0) { end = m.index; break; } }
  const own = from.slice(0, end), words = (s: string) => s.replace(/<[^>]*>/g, '|').split('|').filter(Boolean).join(' ');
  const [head, ...rows] = own.split(/(?=<div class="[^"]*logRow)/);
  return { head: words(head), rows: rows.map((r) => ({ text: words(r.replace(/<button.*$/s, '')), opens: r.includes('data-testid="log-row"'), deletes: />Delete<\/button>/.test(r) })) };
}

beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); useStore.setState({ ...START, advisorStartDate: '2026-11-01' }, true); });
afterEach(() => { vi.useRealTimers(); });

describe('⭐ AHEAD-ENTRY', () => {
  it('⭐ AHEAD-ENTRY, which — the entries dated past today, the soonest first; one day\'s in the order they were logged', () => {
    // mutation: today's own entries among them → red
    const log = [draw('far', '2027-02-01'), draw('today', '2026-11-13'), draw('b', '2026-11-20', 9), draw('a', '2026-11-20', 2), draw('past', '2026-11-12'), draw('next', '2026-11-14')];
    expect(datedAhead(log, '2026-11-13').map((e) => e.id)).toEqual(['next', 'a', 'b', 'far']);
    expect(log.map((e) => e.id)[0], 'the journal itself is left in its order').toBe('far');
  });
  it('⭐ AHEAD-ENTRY, drawn — each with its edit and its Delete; Delete alone for Coinbase\'s coins, which have no editor; no group when there is none', () => {
    // mutations: the group left out → red; no Delete → red; drawn with nothing in it → red
    useStore.setState({ dayLog: [draw('past', '2026-11-12'), draw('today', '2026-11-13')] });
    expect(group(), 'AHEAD-ENTRY nothing dated ahead').toBeNull();
    useStore.setState({ dayLog: [draw('today', '2026-11-13'), read('r', '2027-02-01'), coins('c', '2026-11-25'), draw('d', '2026-11-20')] });
    expect(group()).toEqual({
      head: 'Dated ahead 3 events',
      rows: [
        { text: 'Nov 20 Credit-line draw $1,000.00', opens: true, deletes: true },
        { text: 'Nov 25 CB collateral reading ₿ 1', opens: false, deletes: true },
        { text: 'Feb 1, 2027 Balance reading Strike $5,000.00 (10.0% LTV)', opens: true, deletes: true },
      ],
    });
    useStore.setState({ dayLog: [draw('d', '2026-11-20')] });
    expect(group()?.head).toBe('Dated ahead 1 event');
  });
  it('AHEAD-ENTRY, whose — a viewer sees them and changes nothing; a device waiting for its plan (5c) opens none for deletion', () => {
    useStore.setState({ dayLog: [draw('d', '2026-11-20')], viewerMode: true });
    expect(group()?.rows).toEqual([{ text: 'Nov 20 Credit-line draw $1,000.00', opens: false, deletes: false }]);
    useStore.setState({ viewerMode: false, nostrAuthEnabled: true, planLoaded: false });
    expect(group()?.rows.map((r) => r.deletes)).toEqual([false]);
  });
  it('⭐ AHEAD-ENTRY, wired — a Delete takes the entry out with the same undo as a swipe\'s, and doesn\'t open it; a second one gets an undo of its own', () => {
    // mutations: the tap left to reach the row under it → red; one toast for both, gone when the first one's five seconds are → red
    const src = readFileSync('src/components/Daily/DailyModeView.tsx', 'utf8');
    expect(src).toContain('onDelete={viewerMode || writesPaused ? undefined : () => { deleteDayEvent(ev.id); setUndoEvent(ev); }}');
    expect(src).toContain('onClick={(e) => { e.stopPropagation(); onDelete(); }}>Delete</button>');
    expect(src).toMatch(/<Snackbar\s+key=\{undoEvent\?\.id/);
    useStore.setState({ dayLog: [draw('d', '2026-11-20'), coins('c', '2027-01-05')] });
    expect([...renderToStaticMarkup(<DailyModeView header={null} simpleView="daily" setSimpleView={() => {}} />).matchAll(/aria-label="(Delete [^"]*)"/g)].map((m) => m[1]), 'read aloud, each says which')
      .toEqual(['Delete Credit-line draw, Nov 20', 'Delete CB collateral reading, Jan 5, 2027']);
    expect(src, 'a key pressed on the Delete is the Delete\'s').toContain("if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onEdit(); }");
  });
});
