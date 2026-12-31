// Batch 3 (rule 9; §4.1, §4.2) — Coinbase's liquidation price is worked out on every screen: what is owed today, interest in, ÷ (coins × 86%). The figure
// that used to be typed is read by nothing. ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../../lib/nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
// A static render reads a store's INITIAL state; these screens are to be drawn from the state as it is.
vi.mock('../../../store/useStore', async (importActual) => {
  const { useStore: real } = await importActual<typeof import('../../../store/useStore')>();
  return { useStore: Object.assign((pick: (s: ReturnType<typeof real.getState>) => unknown) => pick(real.getState()), real) };
});
// The Safety card, drawn alone: no chart, no host asked. Its price is the app's own state (Batch 1b), here the saved one, heard as the test begins.
vi.mock('zustand/react/shallow', () => ({ useShallow: (pick: unknown) => pick }));
vi.mock('../../SimpleMode/PriceChart', () => ({ PriceChart: () => null }));
vi.mock('../../../hooks/useMorphoRate', async (importActual) => ({ ...(await importActual<object>()), useMorphoRate: () => ({ rate: { borrowApy: null }, loading: false }) }));
import { useStore } from '../../../store/useStore';
import { SafetyDashboard } from '../../SimpleMode/SafetyDashboard';
import { CoinbaseLoanMain } from '../CoinbaseLoanMain';
import { CoinbaseLoanSidebar } from '../CoinbaseLoanSidebar';
import { cbBalanceAsOfLine, cbFieldStart, cbLiqPriceLine } from '../cbLoanCards';
import { deriveSafetyView, selectSafetyViewInputs } from '../../../simulation/safetyView';

const code = (file: string): string => readFileSync(`src/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const SOURCE = (readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/__tests__/.test(f)).sort();
const hits = (re: RegExp): string[] => SOURCE.flatMap((f) => (code(f).match(re) ?? []).map((m) => `${f}: ${m}`));

// $43,000 read ten days ago at 7.3% a year (0.02% a day) on 1 coin: $43,086.08 today, and $50,100 to liquidation. What is stored of the price is nonsense.
const NOW = Date.UTC(2026, 10, 13);
const START = { ...useStore.getState() };
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  useStore.setState({ ...START, hasCbLoan: true, btcPrice: 100_000, btcPriceUpdatedAt: NOW, cbLoanBalance: 43_000, cbLoanBalanceAsOf: '2026-11-03', cbAprPct: 7.3, cbCollateralBtc: 1, cbLiquidationPrice: 12_345, cbLiquidationPriceAsOf: '2026-11-03' }, true);
});
afterEach(() => { vi.useRealTimers(); });

describe('⭐ WORKED OUT', () => {
  it('⭐ WORKED OUT, the wall — no component reads the stored price: outside the store the name is the formula\'s, and an entry\'s typed price is read by nothing', () => {
    // mutations: safetyView back on the stored price when there is one → red; a screen that picks it from the store → red; the sheet's field back → red
    const outside = SOURCE.filter((f) => !f.startsWith('store/') && f !== 'lib/backup/restorePlan.ts');   // a restore leaves the pair out of what it writes
    const named = outside.flatMap((f) => {
      const rest = code(f).replace(/import\s*\{[^}]*\}\s*from\s*'[^']*runCoinbaseLoan'/g, '').replace(/\bcbLiquidationPrice\(/g, '');   // the formula's import, definition and calls
      return (rest.match(/.*cbLiquidationPrice.*/gi) ?? []).map((line) => `${f}: ${line.trim()}`);
    });
    expect(named, 'WORKED OUT the stored price').toEqual([]);
    expect(hits(/\.\s*cbLiquidationPrice(?:AsOf)?\b(?!\()/g), 'WORKED OUT in the store: what it sends, the clean-up, an old blob').toEqual([
      'store/dailyRouting.ts: .cbLiquidationPrice', 'store/dailyRouting.ts: .cbLiquidationPriceAsOf',
      'store/payloads.ts: .cbLiquidationPrice', 'store/payloads.ts: .cbLiquidationPriceAsOf', 'store/persistConfig.ts: .cbLiquidationPriceAsOf',
    ]);
    expect(hits(/setCbLiquidationPrice\w*|cbLiqPriceReading|accruedCbLiquidationPrice/g), 'WORKED OUT its setter, its field, its interest').toEqual([]);
    expect(hits(/reading\??\.cbLiqPrice\b/g), 'WORKED OUT an entry from before').toEqual([]);
  });

  it('⭐ WORKED OUT, on the screens — a stored price changes nothing anywhere', () => {
    // mutation: safetyView back on the stored price when there is one → red
    const drawn = () => [renderToStaticMarkup(<CoinbaseLoanMain onOpenConsole={null} onOpenPlanPaths={null} />), renderToStaticMarkup(<CoinbaseLoanSidebar />), JSON.stringify(deriveSafetyView(selectSafetyViewInputs(useStore.getState())))];
    const withIt = drawn();
    useStore.setState({ cbLiquidationPrice: 0, cbLiquidationPriceAsOf: null });
    expect(withIt, 'WORKED OUT the same without it').toEqual(drawn());
    expect(deriveSafetyView(selectSafetyViewInputs(useStore.getState())).cbLiqPrice, 'WORKED OUT the figure').toBeCloseTo(50_100.09, 2);
  });
});

describe('CB-FIELDS — the CB Loan tab and Settings start from what is owed today', () => {
  it('⭐ CB-FIELDS, the CB Loan tab — the balance with its interest in, the day it was read, and the price in one line; no field for it', () => {
    const html = renderToStaticMarkup(<CoinbaseLoanSidebar />);
    expect(html, 'CB-FIELDS the figure owed today').toContain('value="43086.08"');
    expect(html, 'CB-FIELDS its day').toContain('>As of Nov 3, with interest since.</p>');
    expect(html, 'CB-FIELDS the price').toContain('>Liquidation price ~$50,100, worked out from your balance and coins.</p>');
    expect(html.match(/<input/g), 'CB-FIELDS the price of bitcoin, the balance, the coins, the rate').toHaveLength(4);
    expect(html).not.toMatch(/LIQUIDATION PRICE|Loan Center|Implied/);
  });
  it('⭐ CB-FIELDS, the liquidation maths — one debt, today\'s, at the price worked out from it: 86% there exactly (N7)', () => {
    // mutation: the balance as entered handed to it → red
    const html = renderToStaticMarkup(<CoinbaseLoanMain onOpenConsole={null} onOpenPlanPaths={null} />);
    expect(html).toContain('At your liquidation price of ~$50,100 — a 49.9% drop from current');
    expect(html, 'CB-FIELDS all of it repaid: 1 − 0.86 × the penalty\'s factor, whatever is owed').toContain('0.10230 ₿');
    expect(html).toContain('Liquidation price worked out from your balance and coins');
    expect(html, 'CB-FIELDS "estimated" is gone').not.toMatch(/estimated|supplied by Coinbase|Enter your/i);
    useStore.setState({ cbCollateralBtc: 0 });
    expect(renderToStaticMarkup(<CoinbaseLoanMain onOpenConsole={null} onOpenPlanPaths={null} />)).toContain('Enter your loan balance and BTC collateral in the sidebar to see scenarios.');
  });
  it('⭐ CB-FIELDS, Settings — the same start and the same two lines, no price field (read off the source: no harness draws that page)', () => {
    const page = code('components/Settings/SettingsMain.tsx');
    const at = page.indexOf("{settingsPage === 'cbloan' && !viewerMode && ("), loan = page.slice(at, page.indexOf('{settingsPage ===', at + 1));
    expect(page).toContain('const cbOwedToday = accruedCbBalance(cbLoanBalance, cbAprPct, cbLoanBalanceAsOf);');
    expect(page).toContain('const cbAsOfLine  = cbBalanceAsOfLine(cbLoanBalanceAsOf);');
    expect(page).toContain('const cbLiqLine   = cbLiqPriceLine(cbOwedToday, cbCollateralBtc);');
    expect(loan).toMatch(/label="Loan balance"\s+value=\{cbFieldStart\(cbLoanBalance, cbAprPct, cbLoanBalanceAsOf\)\}\s+onChange=\{setCbLoanBalance\}[^>]*save="button" \/>\s*\{cbAsOfLine && <span className=\{styles\.fieldHint\}>\{cbAsOfLine\}<\/span>\}/);
    expect(loan).toContain('{cbLiqLine && <span className={styles.fieldHint}>{cbLiqLine}</span>}');
    expect([...loan.matchAll(/label="([^"]+)"/g)].map((m) => m[1]), 'CB-FIELDS its fields').toEqual(['Loan balance', 'BTC collateral', 'APR', 'Draw trigger LTV']);
  });
  it('⭐ CB-FIELDS, the Safety card — its editor starts from what is owed today, says the day under the field, and has no price field', () => {
    const card = code('components/SimpleMode/SafetyDashboard.tsx');
    expect(card).toContain('if (!editing) setDraftBal(cbFieldStart(cbLoanBalance, cbAprPct, cbLoanBalanceAsOf));');
    expect(card).toMatch(/label="CB loan balance" value=\{draftBal\}[^>]*\/>\s*\{asOfLine !== null && \(\s*<span className=\{isStale\(cbLoanBalanceAsOf\) \? styles\.freshStale : styles\.fresh\}>\{asOfLine\}<\/span>/);
    expect([...card.matchAll(/<NumberInput label="([^"]+)"/g)].map((m) => m[1])).toEqual(['BLOC balance', 'Credit line', 'Liquidation LTV', 'CB loan balance']);
  });
  it('⭐ CB-FIELDS, the Safety card\'s nudge — it asks for the balance while that has no date, then for the coins while the journal says none: they would be a new plan\'s sample', () => {
    // mutation: silent on the coins → red (the price is worked out from them: a cushion from a coin and a half nobody typed)
    const nudge = () => renderToStaticMarkup(<SafetyDashboard />).match(/<p[^>]*>([^<]*for an accurate cushion\.)<\/p>/)?.[1] ?? null;
    useStore.setState({ dayLog: [], cbLoanBalanceAsOf: null });
    expect(nudge()).toBe('Tap to anchor your Coinbase balance for an accurate cushion.');
    useStore.setState({ cbLoanBalanceAsOf: '2026-11-03' });
    expect(nudge()).toBe('Set your Coinbase collateral in Settings for an accurate cushion.');
    useStore.getState().setCbCollateralBtc(1);
    expect(nudge(), 'both are said').toBeNull();
    useStore.setState({ dayLog: [], viewerMode: true });
    expect(nudge(), 'a viewer has no journal, and nothing to set').toBeNull();
  });
  it('⭐ CB-FIELDS, typed today — the field shows it as it was put in: it doesn\'t change under your eyes, and saving it again that day adds nothing', () => {
    // mutation: the interest counted from the start of the day it was typed → red ($43,007.05 for the $43,000 just typed; each Save as much again)
    const now = new Date(2026, 10, 12, 19, 30);
    vi.setSystemTime(now);
    let typed = 43_000;
    for (let i = 0; i < 5; i++) typed = cbFieldStart(typed, 7.3, '2026-11-12', now);   // opened and saved, five times over
    expect(typed).toBe(43_000);
    expect(cbFieldStart(43_000, 7.3, '2026-11-13', now), 'dated by a device a time zone on').toBe(43_000);
    expect(cbFieldStart(43_000, 7.3, '2026-11-11', now), 'the day before: with its interest').toBeGreaterThan(43_008);
    expect([cbFieldStart(43_000, 7.3, null, now), cbFieldStart(43_000.128, 7.3, null, now)], 'no date: none is counted').toEqual([43_000, 43_000.13]);
    useStore.setState({ cbLoanBalanceAsOf: '2026-11-12' });
    expect(renderToStaticMarkup(<CoinbaseLoanSidebar />), 'CB-FIELDS on the tab').toContain('value="43000"');
  });
  it('the two lines — the year when it isn\'t this one; none without a date, a debt or coins', () => {
    const now = new Date(2026, 11, 28);
    expect(cbBalanceAsOfLine('2026-12-03', now)).toBe('As of Dec 3, with interest since.');
    expect(cbBalanceAsOfLine('2025-12-30', now)).toBe('As of Dec 30, 2025, with interest since.');
    expect(cbBalanceAsOfLine(null, now), 'nothing left says one: no interest is counted').toBeNull();
    expect(cbLiqPriceLine(50_000.4, 1)).toBe('Liquidation price ~$58,140, worked out from your balance and coins.');
    expect([cbLiqPriceLine(0, 1), cbLiqPriceLine(0.4, 1), cbLiqPriceLine(50_000, 0), cbLiqPriceLine(0.6, 2)], 'nothing to seize, or a price under fifty cents').toEqual([null, null, null, null]);
  });
});
