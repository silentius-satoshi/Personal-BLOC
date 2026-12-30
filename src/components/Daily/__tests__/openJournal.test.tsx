// Batch 3b (BL101; spec `pbloc-spec-batch-3b-v1`, rules 7 and 8) — the Journal left open: a month's sign-off opens with that month's figures, not with those of the
// month the Journal opened on; and when the day turns, "today" is the new day. The real screen, drawn again as time passes and its buttons are tapped.
// ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

type Tap = { children?: unknown; 'aria-label'?: string; onClick?: () => void };
const h = vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
  return { kept: new Map<string, unknown>(), drawn: new Set<string>(), buttons: [] as unknown[], calendar: null as unknown, sheet: null as unknown };
});
// No DOM here: what each useState holds is kept from one drawing to the next, by the line it stands on. A component that isn't drawn loses its own, as one taken
// off the screen does; one that sets its state while it is drawn is drawn again by React itself.
vi.mock('react', async (actual) => {
  const react = await actual<typeof import('react')>();
  return { ...react, useState: (first?: unknown) => {
    const at = new Error().stack!.split('\n')[2];
    h.drawn.add(at); if (!h.kept.has(at)) h.kept.set(at, typeof first === 'function' ? (first as () => unknown)() : first);
    const [now, set] = react.useState(h.kept.get(at));
    return [now, (to: unknown) => { const next = typeof to === 'function' ? (to as (was: unknown) => unknown)(h.kept.get(at)) : to; h.kept.set(at, next); set(next); }];
  } };
});
vi.mock('react/jsx-dev-runtime', async (actual) => {   // …and each button drawn is kept, to be tapped
  const real = await actual<{ jsxDEV: (type: unknown, props: unknown, ...rest: unknown[]) => unknown }>();
  return { ...real, jsxDEV: (type: unknown, props: unknown, ...rest: unknown[]) => { if (type === 'button') h.buttons.push(props); return real.jsxDEV(type, props, ...rest); } };
});
vi.mock('../../../lib/nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
// A static render reads a store's INITIAL state; the Journal is to be drawn from the state as it is.
vi.mock('../../../store/useStore', async (importActual) => {
  const { useStore: real } = await importActual<typeof import('../../../store/useStore')>();
  return { useStore: Object.assign((pick: (s: ReturnType<typeof real.getState>) => unknown) => pick(real.getState()), real) };
});
vi.mock('../../SimpleMode/SafetyDashboard', () => ({ SafetyDashboard: () => null }));   // the card above the log asks the browser whether the page is on screen
vi.mock('../../ui/DraggableSheet', () => ({ DraggableSheet: (p: { children: unknown }) => p.children }));   // (a sheet is drawn over the page, in the browser's own body)
vi.mock('../Calendar', () => ({ Calendar: (p: unknown) => { h.calendar = p; return null; } }));   // its taps are the Journal's own handlers
vi.mock('../EventSheet', async (importActual) => ({ ...(await importActual<object>()), EventSheet: (p: unknown) => { h.sheet = p; return null; } }));

import { useStore } from '../../../store/useStore';
import { DailyModeView } from '../DailyModeView';
import type { DayEvent } from '../../../simulation/types';

const st = () => useStore.getState(), START = { ...st() };
const calendar = () => h.calendar as { selectedDay: string; onScopeChange: (to: 'week' | 'month') => void; onPrevMonth: () => void; onNextMonth: () => void; onSelectDay: (day: string) => void };
const entrySheet = () => h.sheet as { open: boolean; targetDate: string; onClose: () => void };
const words = (n: unknown): string => (Array.isArray(n) ? n.map(words).join('') : typeof n === 'string' || typeof n === 'number' ? String(n) : '');
/** The screen as it stands now. */
function draw(): string {
  h.drawn.clear(); h.buttons.length = 0;
  const html = renderToStaticMarkup(<DailyModeView header={null} simpleView="daily" setSimpleView={() => {}} />);
  for (const at of [...h.kept.keys()]) if (!h.drawn.has(at)) h.kept.delete(at);
  return html.replace(/&#x27;/g, "'");
}
/** Something is tapped, and the screen drawn again. */
const does = (act: () => void): string => { act(); return draw(); };
const tap = (button: string): string => does(() => { (h.buttons as Tap[]).find((b) => (b['aria-label'] ?? words(b.children)) === button)!.onClick!(); });
const log = (id: string, date: string, e: Partial<DayEvent>): void => st().addDayEvent({ id, date, ts: Date.now(), ...e } as DayEvent);

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); h.kept.clear(); });
afterEach(() => { vi.useRealTimers(); });

describe('the Journal left open', () => {
  it('⭐ THE SIGN-OFF\'S BOXES — last month signed off on the 1st: its boxes hold that month\'s figures, the ones above them, and Confirm signs those; another month opened after it has its own', () => {
    // Mutation: the sheet made with the Journal, and only shown later → red: $0 in the box under "Drawn $4,000.00", and $0 signed
    vi.setSystemTime(new Date(2026, 10, 1, 9));
    useStore.setState({ ...START, advisorStartDate: '2026-09-01', hasCbLoan: false, blocMinPaymentSource: 'income', blocStatementMinimum: 90 }, true);
    log('sep', '2026-09-10', { kind: 'draw', amount: 2500 }); log('r9', '2026-09-30', { kind: 'balanceReading', reading: { strikeBal: 2500, strikeLtv: 0.1, strikeCollateral: 1 } });
    log('oct', '2026-10-10', { kind: 'draw', amount: 4000 }); log('min', '2026-10-20', { kind: 'minPayment', amount: 60 }); log('r10', '2026-10-31', { kind: 'balanceReading', reading: { strikeBal: 6500, strikeLtv: 0.1, strikeCollateral: 1 } });
    const boxes = (html: string) => [...html.slice(html.indexOf('SIGN-OFF DETAILS')).matchAll(/<input type="number"[^>]* value="([^"]*)"/g)].map((m) => Number(m[1])), drawn = (html: string) => /Drawn \(expenses\)<\/span><span[^>]*>([^<]*)</.exec(html)?.[1];
    draw(); does(() => calendar().onScopeChange('month')); does(() => calendar().onPrevMonth());
    const october = tap('Review');
    expect([october.includes('Review Month 2'), drawn(october), boxes(october)], 'THE SIGN-OFF\'S BOXES').toEqual([true, '$4,000.00', [4000, 60]]);
    tap('Confirm');
    expect(st().monthlyLog.find((m) => m.month === 2), 'THE SIGN-OFF\'S BOXES what is signed').toMatchObject({ confirmed: true, expensesActual: 4000, strikeMinPaid: 60 });
    does(() => calendar().onPrevMonth()); const september = tap('Review');
    expect([september.includes('Review Month 1'), drawn(september), boxes(september)[0]], 'THE SIGN-OFF\'S BOXES the month before').toEqual([true, '$2,500.00', 2500]);
  });

  it('⭐ THE DAY TURNS — open over midnight, the Journal goes on to the new day: its log, its heading, and what "+" logs to. A day you picked stays; so does the day of a sheet that is open, until it is closed', () => {
    // Mutations: today's day left where the Journal opened → red: "+" logs to yesterday, and a balance read today loses to yesterday evening's; a picked day moved on too → red; an open sheet's day moved under it → red
    const open = (): void => {
      vi.setSystemTime(new Date(2026, 10, 13, 23)); h.kept.clear(); useStore.setState({ ...START, advisorStartDate: '2026-11-01' }, true);
      log('eve', '2026-11-13', { kind: 'draw', amount: 1300 }); draw();
    };
    const midnight = (): string => { vi.setSystemTime(new Date(2026, 10, 14, 7)); return draw(); };
    const on = (html: string) => [calendar().selectedDay, entrySheet().targetDate, /[^>]*log(?=<\/span>)/.exec(html.slice(html.indexOf('logTitle')))?.[0], (html.match(/data-testid="log-row"/g) ?? []).length];

    open(); expect(on(draw()), 'THE DAY TURNS premise').toEqual(['2026-11-13', '2026-11-13', "Today's log", 1]);
    expect(on(midnight()), 'THE DAY TURNS').toEqual(['2026-11-14', '2026-11-14', "Today's log", 0]);
    expect([tap('Log an event') !== '', entrySheet().open, entrySheet().targetDate], 'THE DAY TURNS what "+" logs to').toEqual([true, true, '2026-11-14']);

    open(); does(() => calendar().onSelectDay('2026-11-10')); expect(on(midnight()).slice(0, 3), 'THE DAY TURNS a day you picked').toEqual(['2026-11-10', '2026-11-10', 'Nov 10 log']);

    open(); tap('Log an event'); midnight(); expect([entrySheet().open, entrySheet().targetDate], 'THE DAY TURNS under an open sheet').toEqual([true, '2026-11-13']);
    does(() => entrySheet().onClose()); expect([entrySheet().open, entrySheet().targetDate], 'THE DAY TURNS once it is closed').toEqual([false, '2026-11-14']);
  });
});
