import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { readPlannerBackup } from '../../../lib/budget/readPlanner';
import { rowsOf } from '../../../lib/budget/rules';
import { plannerBackup } from '../../../lib/budget/__tests__/plannerBackup';
import { BudgetPage } from '../BudgetPage';
import { BUDGET_LEAD, BUDGET_NOT_SAVED, BUDGET_TABS, money, openingMonth, rowAmount, rowLine } from '../budgetView';

/** The Budget page (docs/claude/budget.md): the walls around it, read off the source, and its words. What it does on a
 *  screen: e2e/budget.spec.ts. Each ⭐ names the edit that turns it red. */
const ROOT = process.cwd();
const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const under = (dir: string): string[] => (readdirSync(join(ROOT, dir), { recursive: true }) as string[]).map((f) => `${dir}/${f.replaceAll('\\', '/')}`).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'));
const read = (f: string): string => code(readFileSync(join(ROOT, f), 'utf8'));
const importsOf = (src: string): string[] => [...src.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map((m) => m[1]);
const BUDGET = [...under('src/lib/budget'), ...under('src/components/Budget')];

describe('the budget’s walls', () => {
  it('⭐ APART — the budget reads nothing of the store, the sync, the backup or the plan, and nothing but Settings opens it (any `useStore`, or an import of it elsewhere)', () => {
    expect(BUDGET.length).toBe(5);
    const allowed = ['react', '../../utils/format', '../../lib/budget/types', '../../lib/budget/rules', '../../lib/budget/readPlanner', './types', './budgetView', './BudgetPage.module.css'];
    for (const f of BUDGET) for (const i of importsOf(read(f))) expect(allowed, `${f} imports ${i}`).toContain(i);
    const readers = under('src').filter((f) => !BUDGET.includes(f) && importsOf(read(f)).some((i) => /(^|\/)(budget|Budget)\//.test(i)));
    expect(readers).toEqual(['src/components/Settings/SettingsMain.tsx']);
  });

  it('⭐ NOTHING KEPT — no storage, no network, no log: what a backup held is gone with the page (a `localStorage.setItem` in it)', () => {
    for (const f of BUDGET) expect(read(f), f).not.toMatch(/localStorage|sessionStorage|indexedDB|\bcaches\b|document\.cookie|\bfetch\b|XMLHttpRequest|WebSocket|sendBeacon|postMessage|clipboard|console\.|nostrLog|\bwindow\b|globalThis/);
  });

  it('⭐ ONLY YOURS — its row shows to the owner in Developer mode alone, and its page never to a viewer (`devMode &&` or `!viewerMode &&` dropped)', () => {
    const s = read('src/components/Settings/SettingsMain.tsx');
    expect(s).toContain("{!viewerMode && devMode && <SettingsRow icon=\"🧾\" title={BUDGET_TITLE}");
    expect(s).toContain("{settingsPage === 'budget' && !viewerMode && <BudgetPage />}");
    expect(s.match(/<BudgetPage/g)).toHaveLength(1);
    expect(s.match(/setSettingsPage\('budget'\)/g)).toHaveLength(1);
  });
});

describe('the budget’s words', () => {
  const r = readPlannerBackup(plannerBackup());
  if (!r.ok) throw new Error(r.why);
  const b = r.budget;
  it('opens empty, says it keeps nothing, and has its five tabs', () => {
    const html = renderToStaticMarkup(<BudgetPage />);
    expect(html).toContain(`${BUDGET_LEAD} ${BUDGET_NOT_SAVED}`);
    for (const t of BUDGET_TABS) expect(html).toContain(`>${t.label}</button>`);
    expect(html).toMatch(/No bills in \w+ yet\./);
  });

  it('a line says whose it is and where it stands', () => {
    const line = (name: string, today: string, ym = '2027-01') => { const x = rowsOf(b, ym).find((i) => i.name === name)!; return `${rowLine(b, x, today)} | ${rowAmount(x)}`; };
    expect(line('Rent', '2027-01-20')).toBe('Home · Paid Jan 1 | $1,000.00');
    expect(line('Card payment', '2027-01-20')).toBe('You · Due Jan 31 · $30.00 paid so far | $100.00');
    expect(line('Card payment', '2027-02-01')).toBe('You · Overdue, was due Jan 31 · $30.00 paid so far | $100.00');
    expect(line('Phone', '2027-01-10')).toBe('Sam · Due Jan 10 · Kim pays | $40.00');
    expect(line('Pay', '2027-01-20')).toBe('Received Jan 15 | $2,000.00');
    expect(line('Water', '2027-02-01', '2027-02')).toBe('Home · No due date | No amount yet');
    expect(line('Rent', '2027-02-20', '2027-02'), 'not made yet: nothing of it is overdue').toBe('Home · Due Feb 1 | $1,000.00');
  });

  it('money is to the cent, a refund with its minus; the page opens on today’s month, never one before the start', () => {
    expect([money(0), money(5), money(-2005), money(123456789)]).toEqual(['$0.00', '$0.05', '−$20.05', '$1,234,567.89']);
    expect([openingMonth(b, '2026-12-27'), openingMonth(b, '2027-04-02')]).toEqual(['2027-01', '2027-04']);
  });
});
