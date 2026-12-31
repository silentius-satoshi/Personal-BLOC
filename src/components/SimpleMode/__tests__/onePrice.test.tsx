// Batch 1b (BL103) — one price on a screen, and its age: the screens drawn for real, from the store as it is and a feed that says what the test tells it.
// ⚠ SYNTHETIC figures throughout (the repo is public): $70,000 on 1 ₿ at Coinbase, so a 70% trigger stands at $100,000; and a
// credit line so large that Strike's half of the coins is what binds it, so the credit moves with the price too.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
const feed = vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
  return { tick: null as null | { price: number; at: number; source: 'socket' | 'poll' | 'host'; live: boolean; level: number } };
});
vi.mock('../../../lib/liveBtc', () => { const none = () => () => {}, get = () => feed.tick; return { liveBtc: { get, getSlow: get, subscribe: none, subscribeSlow: none, hold: none, holdPerSecond: none, channel: () => null, socketOpen: () => false } }; });
vi.mock('../../../lib/nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
// A static render reads a store's INITIAL state; these screens are to be drawn from the state as it is, and from the feed as it is.
vi.mock('../../../hooks/usePageVisibility', () => ({ usePageVisibility: () => true }));
vi.mock('react', async (actual) => ({ ...(await actual<object>()), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
vi.mock('zustand/react/shallow', () => ({ useShallow: (pick: unknown) => pick }));
vi.mock('../../../store/useStore', async (importActual) => {
  const { useStore: real } = await importActual<typeof import('../../../store/useStore')>();
  return { useStore: Object.assign((pick: (s: ReturnType<typeof real.getState>) => unknown) => pick(real.getState()), real) };
});
import { useStore } from '../../../store/useStore';
import { AdvisorMain } from '../../Advisor/AdvisorMain';
import { AdvisorSidebar } from '../../Advisor/AdvisorSidebar';
import { CoinbaseLoanMain } from '../../CoinbaseLoan/CoinbaseLoanMain';
import { CoinbaseLoanSidebar } from '../../CoinbaseLoan/CoinbaseLoanSidebar';
import { ConverterSidebar } from '../../Converter/ConverterSidebar';
import EngineFace from '../../Engine/EngineFace';
import { useEngineFacts } from '../../Engine/useEngineFacts';
import { InputsPanel } from '../../Inputs/InputsPanel';
import { LivingInputsPanel } from '../../LivingOnBitcoin/LivingInputsPanel';
import { EmergencyConsole } from '../../Tools/EmergencyConsole';
import { JUST_BACK_LINE, atTriggerLine } from '../../Tools/crashPlaybookView';
import YourPlanSection from '../../Settings/YourPlanSection';
import { SavedPriceAge } from '../../ui/SavedPriceAge';
import { ViewerHomeView } from '../../Viewer/ViewerHomeView';
import { SafetyDashboard } from '../SafetyDashboard';
import { usePlanCardInputs } from '../usePlanCardInputs';
import { resetCandlesCache, writeHistory } from '../../../lib/btcCandlesCache';
import type { SafeSnapshot } from '../../../simulation/safetyView';

const NOW = Date.UTC(2026, 10, 13, 18);
const START = { ...useStore.getState() };
/** The feed's last price, `ago` seconds old, and the price the levels are judged at. */
const heard = (price: number, level = price, ago = 1, live = true): void => { feed.tick = { price, level, at: Date.now() - ago * 1_000, source: 'socket', live }; };
/** The store's: the price as saved, `ago` seconds old. */
const saved = (btcPrice: number, ago = 20): void => { useStore.setState({ btcPrice, btcPriceUpdatedAt: Date.now() - ago * 1_000 }); };
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  feed.tick = null;
  useStore.setState({ ...START, hasCbLoan: true, cbLoanBalance: 70_000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, cbLtvTriggerPct: 70, advisorActualBlocBalance: 10_000, creditLine: 100_000, strikeCollateralBtc: 1, btcPriceMode: 'live' }, true);
  resetCandlesCache(null);
});
afterEach(() => { vi.useRealTimers(); });

/** What a screen says, tag by tag; and what it says of its price's age left out: "live", "as of …", its short form, the day's change. */
const text = (html: string): string => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/&#x27;/g, '\'');
const figures = (html: string): string => text(html).replace(/\|(?:live|typed|your price|as of [^|]*|\d{1,2}:\d\d [AP]M|[+-]?[\d.]+% \(1D\))(?=\|)/g, '');
const dashboard = () => renderToStaticMarkup(<ViewerHomeView onOpenSettings={() => {}} ownerNav={<i />} />);
const journal = () => renderToStaticMarkup(<SafetyDashboard />);
const engine = () => renderToStaticMarkup(<EngineFace />);
const console_ = () => renderToStaticMarkup(<EmergencyConsole />);
/** The big price over the figures, on the three live screens. */
const big = (html: string): string | undefined => html.match(/(?:data-price=""|tkPrice[^>]*)>([^<]+)</)?.[1];
/** A hook's answer, drawn from the store and the feed as they are. */
const read = <T,>(hook: () => T): T => { let got: T | undefined; const Probe = () => { got = hook(); return null; }; renderToStaticMarkup(<Probe />); return got as T; };

const cbLoan = () => renderToStaticMarkup(<CoinbaseLoanMain onOpenConsole={() => {}} onOpenPlanPaths={null} />);
const advisor = () => renderToStaticMarkup(<AdvisorMain onOpenLedger={() => {}} onOpenPlanPaths={null} />);
/** CB Loan's word under its LTV, whether its crash-day banner stands, and the Advisor's colour for the same LTV. */
const tabs = () => {
  const loan = cbLoan();
  return { word: loan.match(/>CURRENT LTV<[\s\S]*?>(SAFE|FAIR|POOR)</)?.[1], bar: loan.match(/ltvBarFill[^>]*background:var\(--(\w+)\)/)?.[1], banner: /emergencyBanner/.test(loan), advisor: advisor().match(/>Current LTV<[\s\S]*?color:var\(--(\w+)\)/)?.[1] };
};

describe('⭐ THE TABS\' WORD — CB Loan and the Advisor stand on the saved price, and judge at the lower of it and the levels\' own', () => {
  it('⭐ THE TABS\' WORD — BTC just back above the trigger: a crash day still, and neither tab says safe under its banner', () => {
    // mutations: judged at the saved price alone (the core) → red: "SAFE" in green under the banner; at the levels' price alone → red, the third: safer than the price the tab shows
    saved(100_500); heard(100_500, 99_900);
    expect(tabs(), 'THE TABS\' WORD held').toEqual({ word: 'FAIR', bar: 'amber', banner: true, advisor: 'amber' });
    saved(101_500); heard(101_500);
    expect(tabs(), 'THE TABS\' WORD clear of it').toEqual({ word: 'SAFE', bar: 'green', banner: false, advisor: 'green' });
    saved(99_900); heard(100_500);
    expect(tabs(), 'THE TABS\' WORD the tab\'s own price is the lower').toEqual({ word: 'FAIR', bar: 'amber', banner: false, advisor: 'amber' });
  });
});

describe('⭐ ONE PRICE — the big price and every loan figure under it, on each screen, in every state', () => {
  /** The three live screens' figures at a price that is the only one this device knows. */
  const alone = (price: number): string[] => { feed.tick = null; saved(price); return [dashboard, journal, engine].map((screen) => figures(screen()).replace(/^.*?(?=\|Micro\|)/, '')); };
  const now = (): string[] => [dashboard, journal, engine].map((screen) => figures(screen()).replace(/^.*?(?=\|Micro\|)/, ''));

  it('⭐ ONE PRICE — live, heard a while ago, or saved since: every figure is drawn at the big price, whatever the history and the saved price say', () => {
    const at = Date.now();   // (a day's history whose last close is another price altogether, and fresh)
    writeHistory('1D', Array.from({ length: 96 }, (_, i) => ({ t: at - (96 - i) * 900_000, price: 90_000 + i })), at, 900_000, at);
    const right = alone(140_000), wrong = alone(125_000);
    expect(right[0], 'ONE PRICE premise: the figures at $140,000').toMatch(/\|50%\|Coinbase LTV\|Safe\|/);
    expect([right[1], right[2]].map((s) => s.match(/50\.0%/)?.[0]), 'ONE PRICE premise, the Journal and the Engine').toEqual(['50.0%', '50.0%']);
    expect([right[1], wrong[1]].map((s) => s.match(/\$[\d,.]+ available/)?.[0]), 'ONE PRICE premise: the credit moves with it too').toEqual(['$60,000.00 available', '$52,500.00 available']);
    for (let i = 0; i < 3; i++) expect(wrong[i], 'ONE PRICE premise: they move with it').not.toBe(right[i]);
    // mutations: the big price from the history → red; any figure — a gauge, the coins' bars, the credit, the buffer — at the saved price → red; back to the saved price once it isn't live → red
    const states: Record<string, () => void> = {
      'live, the saved one behind': () => { saved(125_000); heard(140_000); },
      'no longer live, the saved one older': () => { saved(125_000, 300); heard(140_000, 140_000, 200, false); },
      'the saved one is the newer': () => { saved(140_000, 100); heard(125_000, 125_000, 200, false); },
      'from the app\'s own site': () => { saved(125_000, 300); feed.tick = { price: 140_000, level: 140_000, at: Date.now() - 90_000, source: 'host', live: false }; },
    };
    for (const [name, set] of Object.entries(states)) {
      set(); expect(now(), `ONE PRICE ${name}: the figures`).toEqual(right);
      expect([dashboard(), journal(), engine()].map(big), `ONE PRICE ${name}: the big price`).toEqual(['$140,000', '$140,000', '$140,000']);
    }
  });

  it('⭐ ONE PRICE, his own — with a typed price the loans use it and one line says so, with the way back; the big price stays the market\'s', () => {
    saved(140_000); heard(125_000); useStore.setState({ btcPriceMode: 'manual' });
    const strip = (s: string): string => s.replace(/\|Loan figures use your own price, [^|]*\|Use the live price/, ''), noBig = (s: string): string => s.replace(/\$1[24][05],000\|LIVE\|/, 'LIVE|');
    const typed = now(); expect(typed.slice(0, 2).map((s) => s.match(/Loan figures use your own price, ([^|]*?)\. ?\|Use the live price/)?.[1]), 'ONE PRICE typed: said').toEqual(['$140,000', '$140,000.00']);
    expect([big(dashboard()), big(journal()), big(engine())], 'ONE PRICE typed: the market\'s over the loans, his own on the Engine').toEqual(['$125,000', '$125,000', '$140,000']);
    expect(engine(), 'ONE PRICE typed: the Engine says so').toMatch(/Your price[\s\S]*Using the price you typed\./);
    // mutation: the loans at the market's price under that line → red
    useStore.setState({ btcPriceMode: 'live' }); expect(typed.map(strip).map(noBig), 'ONE PRICE typed: the figures').toEqual(alone(140_000).map(noBig));
  });

  it('⭐ ONE PRICE, the goal — Settings\' goal line is worked out at the price the Dashboard shows, and shows none itself: so it says a typed one, and an old one\'s time', () => {
    const goal = (): string[] | undefined => text(renderToStaticMarkup(<YourPlanSection styles={{}} />)).match(/\|(₿[^|]*)\|(net coins today[^|]*)\|/)?.slice(1);
    // two coins, and $80,000 owed; mutations: the typed price not said → red (a loan figure at a price nobody can see); the goal at the saved price → red
    saved(100_000); heard(125_000); expect(goal(), 'ONE PRICE the goal, live: nothing added').toEqual(['₿1.360', 'net coins today']);
    useStore.setState({ btcPriceMode: 'manual' }); expect(goal(), 'ONE PRICE the goal, typed').toEqual(['₿1.200', 'net coins today · price typed']);
    useStore.setState({ btcPriceMode: 'live' }); feed.tick = null; saved(100_000, 1_200);
    expect(goal(), 'ONE PRICE the goal, twenty minutes old').toEqual(['₿1.200', `net coins today · price as of ${new Date(Date.now() - 1_200_000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`]);
  });

  it('⭐ ONE PRICE, said — beside the status, under the big price and on the Engine: live, the time, the day too when it isn\'t today', () => {
    const words = (): unknown[] => { const d = dashboard(), j = journal(); return [d.match(/pillAge[^>]*>(?:<span aria-hidden="true">)?([^<]*)/)?.[1], d.match(/srOnly[^>]*>([^<]*)/)?.[1] ?? null, d.match(/data-price-word="">([^<]*)/)?.[1], j.match(/data-price-word="">([^<]*)/)?.[1], engine().match(/data-engine-note="">([^<]*)/)?.[1]]; };
    const clock = (ago: number, o: Intl.DateTimeFormatOptions = {}): string => new Date(Date.now() - ago).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...o }), day = new Date(Date.now() - 86_400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    // mutations: "live" over a price that isn't → red; the short form alone, with no full words for a screen reader → red; the Journal's card repeating it → red
    heard(100_000); expect(words(), 'ONE PRICE said: live').toEqual(['live', null, '', '', `Coinbase · ${clock(1_000, { second: '2-digit' })}`]);
    heard(100_000, 100_000, 90, false); expect(words(), 'ONE PRICE said: today').toEqual([clock(90_000), `as of ${clock(90_000)}`, `as of ${clock(90_000)}`, `as of ${clock(90_000)}`, `Coinbase · last price at ${clock(90_000, { second: '2-digit' })}`]);
    heard(100_000, 100_000, 86_400, false); expect(words(), 'ONE PRICE said: yesterday').toEqual([day, `as of ${day}, ${clock(0)}`, `as of ${day}, ${clock(0)}`, `as of ${day}, ${clock(0)}`, `Coinbase · last price on ${day}, ${clock(0)}`]);
    expect(text(journal()).split('as of').length - 1, 'ONE PRICE said once on the Journal').toBe(1);
    useStore.setState({ btcPriceMode: 'manual' }); expect(words().slice(0, 2), 'ONE PRICE said: typed').toEqual(['typed', 'your price']);
  });

  it('⭐ ONE PRICE, never grey — an old history behind it greys the chart\'s own ranges, and LIVE only once no price has come for five minutes: not over the app\'s site\'s, a minute or two old', () => {
    const t = Date.now() - 1_200_000;   // a day's history, landed twenty minutes ago
    writeHistory('1D', Array.from({ length: 96 }, (_, i) => ({ t: t - (96 - i) * 900_000, price: 90_000 + i })), t, 900_000, Date.now());
    const old = (): string[] => [dashboard(), journal()].map((h) => h.match(/data-old="(\w+)"/)![1]);
    const word = (): (string | undefined)[] => [dashboard(), journal()].map((h) => h.match(/data-price-word="">([^<]*)/)?.[1]), clock = (ago: number): string => `as of ${new Date(Date.now() - ago).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
    // mutations: grey wherever the price isn't live → red (the owner's phone behind a VPN); the history's time said under the price, for its own → red
    heard(100_000); expect(old(), 'ONE PRICE never grey: live').toEqual(['false', 'false']); expect(word(), 'ONE PRICE never grey: live, and no change off an old line').toEqual(['', '']);
    feed.tick = { price: 100_000, level: 100_000, at: Date.now() - 110_000, source: 'host', live: false }; expect(old(), 'ONE PRICE never grey: the site\'s').toEqual(['false', 'false']); expect(word(), 'ONE PRICE never grey: the price\'s own time, not its line\'s').toEqual([clock(110_000), clock(110_000)]);
    heard(100_000, 100_000, 301, false); expect(old(), 'ONE PRICE never grey: none for five minutes').toEqual(['true', 'true']);
  });

  it('⭐ THE PLAN DOESN\'T MOVE — prices from the feed move the loans\' figures; THIS MONTH\'s run and the Engine\'s month stay on the saved price until it is saved', () => {
    const plan = (): string[] => { const { pm } = read(usePlanCardInputs), { month, moveBringsCbWithin, safety } = read(useEngineFacts); return [JSON.stringify([pm.run.sim.rows, pm.run.placement]), JSON.stringify([month, moveBringsCbWithin, safety.btcPrice])]; };
    saved(125_000); const before = plan();
    // mutation: usePlanMonth on the shown price → red
    for (const p of [140_000, 126_000, 60_000]) { heard(p); expect([read(useEngineFacts).livePrice, plan()], `THE PLAN DOESN'T MOVE at a live $${p}`).toEqual([p, before]); }
    saved(130_000); const after = plan(); expect([after[0] === before[0], after[1] === before[1]], 'THE PLAN DOESN\'T MOVE premise: a saved price moves it').toEqual([false, false]);
  });
});

describe('⭐ NO PRICE, NO LEVEL — a device that never heard one draws nothing from its sample', () => {
  it('⭐ NO PRICE, NO LEVEL — the Dashboard and the Journal draw no figure, no level and no price, and say why; the Engine, Emergency and the tabs say theirs is an example', () => {
    useStore.setState({ btcPrice: 95_000, btcPriceUpdatedAt: null });
    // mutation: the sample taken for a price → red: "All positions safe", at a price nobody quoted
    const LEVEL = /Safe|Fair|Poor|LTV|%|Action|nothing to do|keeping an eye|\$|buffer/;
    expect(text(dashboard()), 'NO PRICE the Dashboard').toMatch(/^\|Good \w+\|BTC\|LIVE\|1H\|1D\|1W\|No Bitcoin price yet\. Your loan levels need one, and show as soon as it comes\.\|$/);
    expect(text(journal()), 'NO PRICE the Journal').toBe('|BTC|LIVE|1H|1D|1W|No Bitcoin price yet. Your loan levels need one, and show as soon as it comes.|');
    expect([dashboard(), journal()].map((h) => LEVEL.test(text(h))), 'NO PRICE no level, no figure').toEqual([false, false]);
    expect(text(engine()), 'NO PRICE the Engine').toMatch(/\|Not live\|\$95,000\|No price yet: this is an example\|/);
    expect(text(console_()), 'NO PRICE Emergency').toContain('|Price: none yet, this is an example|');
    expect([cbLoan(), console_()].map((h) => /emergencyBanner|just back/.test(h)), 'NO PRICE no crash day').toEqual([false, false]);
    heard(100_000); expect([dashboard(), journal()].map((h) => LEVEL.test(text(h))), 'NO PRICE premise: a first price brings them').toEqual([true, true]);
  });

  it('⭐ A VIEWER\'S OWN SAMPLE — a viewer\'s phone that knows no price: one who sees loan health gets the owner\'s last price, said so; one who sees balances waits for the phone\'s first', () => {
    const home = () => renderToStaticMarkup(<ViewerHomeView onOpenSettings={() => {}} />);
    const SNAP: SafeSnapshot = { hasCbLoan: true, btcPriceAtSnapshot: 90_000, thresholds: { strikeLiqLtv: 0.85, cbLtvTriggerPct: 70, cbLiqFrac: 0.86 },
      safety: { capacityUsed: 0.2, creditLevel: 'safe', strikeLtv: 0.1, strikeLevel: 'safe', crashLtv: 0.5, cbLtv: 0.6, cbLevel: 'safe', cbLiqFrac: 0.86, overall: 'safe' } };
    useStore.setState({ viewerMode: true, viewerSafeSnapshot: SNAP, btcPrice: 95_000, btcPriceUpdatedAt: null });
    // mutation: the phone's own sample → red ($95,000, "live" to nobody, and a gauge at it)
    expect([big(home()), home().match(/data-price-word="">([^<]*)/)?.[1], home().match(/Coinbase LTV [\d.]+%/)?.[0]], 'A VIEWER\'S OWN SAMPLE loan health').toEqual(['$90,000', 'as of the last update', 'Coinbase LTV 60%']);
    heard(100_000); expect([big(home()), home().match(/Coinbase LTV [\d.]+%/)?.[0]], 'A VIEWER\'S OWN SAMPLE his own phone\'s price').toEqual(['$100,000', 'Coinbase LTV 54%']);
    feed.tick = null; useStore.setState({ viewerSafeSnapshot: null });
    expect(text(home()).match(/\|Good \w+\|(.*)\|Home\|/)?.[1], 'A VIEWER\'S OWN SAMPLE balances: he waits').toBe('BTC|LIVE|1H|1D|1W|No Bitcoin price yet. Your loan levels need one, and show as soon as it comes.');
    heard(100_000); expect(home().match(/Coinbase LTV [\d.]+%/)?.[0], 'A VIEWER\'S OWN SAMPLE …for its first').toBe('Coinbase LTV 70%');
    // a price typed on this phone before it was a viewer's: said, with the way back, which no other page of loan health has. Mutation: no button for a viewer → red
    useStore.setState({ btcPriceMode: 'manual', btcPrice: 140_000 }); expect(text(home()), 'A VIEWER\'S OWN SAMPLE typed').toMatch(/\|Loan figures use your own price, \$140,000\. ?\|Use the live price\|/);
  });
});

describe('⭐ ONE CRASH DAY — THIS MONTH, the CB Loan tab and the Emergency Console, at one price', () => {
  it('⭐ ONE CRASH DAY — the three agree at the trigger, just back above it, and clear of it; the line that says BTC is just back is one sentence, on both screens that act', () => {
    const day = () => ({ month: read(usePlanCardInputs).crashLine !== null, loan: /emergencyBanner/.test(cbLoan()), steps: /<ol/.test(console_()) });
    const said = (line: string): number[] => [cbLoan(), console_()].map((h) => text(h).split(line).length - 1), AT = atTriggerLine(70, true);
    const NO = { month: false, loan: false, steps: false }, YES = { month: true, loan: true, steps: true };
    // mutations: the console on the saved price alone (the core's F10) → red: "your plan waits" under a crash-day banner; its line left out, or said at the trigger too → red
    saved(101_000); heard(101_000); expect([day(), said(JUST_BACK_LINE)], 'ONE CRASH DAY over the trigger').toEqual([NO, [0, 0]]);
    saved(99_900); heard(99_900); expect([day(), said(JUST_BACK_LINE), said(AT)[0]], 'ONE CRASH DAY at it').toEqual([YES, [0, 0], 1]);
    saved(100_500); heard(100_500, 99_900); expect([day(), said(JUST_BACK_LINE), said(AT)[0]], 'ONE CRASH DAY just back').toEqual([YES, [1, 1], 0]);
    saved(101_500); heard(101_500); expect([day(), said(JUST_BACK_LINE)], 'ONE CRASH DAY clear of it').toEqual([NO, [0, 0]]);
    // …with a target so near the trigger that nothing is left to do, no line says that steps stay. Mutation: said whatever the card holds → red
    saved(100_500); heard(100_500, 99_900); useStore.setState({ cbLtvTargetPct: 69.8 }); expect([day().steps, said(JUST_BACK_LINE)[1]], 'ONE CRASH DAY just back, and no step to stay').toEqual([false, 0]);
    useStore.setState({ cbLtvTargetPct: 65 });
    // …and the fall the saved price hasn't caught up with yet
    saved(101_000); heard(99_000); expect([day(), said(JUST_BACK_LINE)], 'ONE CRASH DAY the saved price a few seconds behind').toEqual([YES, [0, 0]]);
  });
});

describe('⭐ LIVE MEANS LIVE, on full mode\'s panels and beside the saved price', () => {
  const PANELS = { 'Smart BLOC': <InputsPanel />, 'Living on Bitcoin': <LivingInputsPanel />, 'CB Loan': <CoinbaseLoanSidebar />, Advisor: <AdvisorSidebar />, Converter: <ConverterSidebar /> };
  const states: Record<string, () => void> = {
    live: () => { saved(100_000); heard(100_000); }, 'not live': () => { saved(100_000, 1_200); heard(100_000, 100_000, 1_000, false); },
    typed: () => { saved(80_000); useStore.setState({ btcPriceMode: 'manual' }); heard(100_000); }, none: () => { useStore.setState({ btcPrice: 95_000, btcPriceUpdatedAt: null }); feed.tick = null; },
  };
  it('⭐ LIVE MEANS LIVE, the badges — one badge for the five: LIVE only while the price is live, and "just updated" only then', () => {
    const seen = Object.fromEntries(Object.entries(states).map(([name, set]) => {
      useStore.setState({ btcPriceMode: 'live' }); set();
      return [name, Object.entries(PANELS).map(([panel, node]) => { const h = renderToStaticMarkup(node); return [panel, h.match(/<button[^>]*data-price-badge=""[^>]*>([^<]*)</)?.[1], (h.match(/data-price-badge/g) ?? []).length, /just updated/.test(h), /<button[^>]*disabled=""[^>]*data-price-badge/.test(h)]; })];
    }));
    // mutations: LIVE whatever the feed says (A5-1) → red; "Live — just updated" over an old price (F7) → red
    const row = (word: string, fresh: boolean, off = false): unknown[] => Object.keys(PANELS).map((panel) => [panel, word, 1, fresh && ['Smart BLOC', 'Living on Bitcoin', 'CB Loan'].includes(panel), off]);
    expect(seen, 'LIVE MEANS LIVE the badges').toEqual({ live: row('LIVE', true), 'not live': row('Not live', false), typed: row('Manual', false), none: row('Not live', false, true) });
  });

  it('⭐ LIVE MEANS LIVE, the saved price\'s age — nothing beside it while it is new; its time once it is more than 15 minutes old; an example where none was ever heard', () => {
    const age = (): string => text(renderToStaticMarkup(<SavedPriceAge className="x" />));
    const clock = (ago: number): string => new Date(Date.now() - ago * 1_000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    saved(100_000, 900); expect(age(), 'the age at 15 minutes').toBe('');
    saved(100_000, 901); expect(age(), 'the age past them').toBe(`|as of ${clock(901)}|`);
    useStore.setState({ btcPriceMode: 'manual' }); expect(age(), 'the age, typed').toBe('');
    useStore.setState({ btcPriceMode: 'live', btcPriceUpdatedAt: null }); expect(age(), 'the age, never heard').toBe('|no price yet: an example|');
    // …it stands on the three screens that draw at the saved price. Mutation: left off one → red
    saved(100_000, 3_600); const there = [<CoinbaseLoanSidebar key="c" />, <AdvisorSidebar key="a" />, <AdvisorMain key="m" onOpenLedger={() => {}} onOpenPlanPaths={null} />].map((n) => (renderToStaticMarkup(n).match(/data-testid="saved-price-age">as of [^<]+</g) ?? []).length);
    expect(there, 'the age: CB Loan, the Advisor, THIS MONTH\'s card').toEqual([1, 1, 1]);
  });
});
