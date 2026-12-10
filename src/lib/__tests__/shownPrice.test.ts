import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { STALE_MS } from '../liveFeed';
import { feedStateOf, shownPriceOf } from '../shownPrice';

/**
 * The price a screen's loan figures are drawn at (BL72) — ONE rule, the Engine's since BL64: the live price while the feed
 * is live, else the saved price. The owner's look of 2026-12-09: "the dashboard and journal's LTV and usage % does not seem
 * to adjust in real-time like it does for the engine page's LTV/buffer %s". Round, invented figures.
 */
const read = (p: string): string => readFileSync(p, 'utf8');
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const HOOK = strip(read('src/hooks/useShownPrice.ts'));
const HOME = strip(read('src/components/Viewer/ViewerHomeView.tsx'));
const SAFETY = strip(read('src/components/SimpleMode/SafetyDashboard.tsx'));
const FACTS = strip(read('src/components/Engine/useEngineFacts.ts'));
const SCENE = strip(read('src/components/Engine/engineScene.ts'));
const DAILY = strip(read('src/components/Daily/DailyModeView.tsx'));

/** Every source file under `dir` — tests and specs left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = `${dir}/${n}`;
    if (statSync(p).isDirectory()) return n === '__tests__' ? [] : sources(p);
    return /\.(ts|tsx)$/.test(n) && !/\.(test|spec)\./.test(n) ? [p] : [];
  });
}

/** `function name(` through its body's closing brace — its parameters' parentheses and its body's braces matched (a
 *  parameter type may span lines). */
function fnBody(src: string, name: string): string {
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) return '';
  let k = src.indexOf('(', i);
  for (let depth = 0; k < src.length; k++) {
    if (src[k] === '(') depth++;
    else if (src[k] === ')' && --depth === 0) break;
  }
  let j = src.indexOf('{', k);
  for (let depth = 0; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) break;
  }
  return src.slice(i, j + 1);
}

describe('⭐ the shown price (BL72)', () => {
  it('⭐ SHOWN PRICE — live, the live price; manual, stale or off, the saved one', () => {
    const now = 1_000_000_000;
    const fresh = { price: 100_090, at: now - 1_000 };
    const stale = { price: 100_090, at: now - STALE_MS - 1 };
    // the feed's state, as the Engine's motor lamp shows it. Mutations: a stale price called live; manual mode on the feed → red
    expect([feedStateOf('live', fresh, now), feedStateOf('live', stale, now), feedStateOf('live', null, now), feedStateOf('manual', fresh, now)], 'SHOWN PRICE the feed')
      .toEqual(['live', 'stale', 'off', 'manual']);
    expect(feedStateOf('live', { price: 1, at: now - STALE_MS }, now), 'SHOWN PRICE stale only past 5 minutes').toBe('live');
    // the price. Mutations: the saved price while live (v1.1's Dashboard and Journal) → red; the live one when manual or stale → red
    expect([shownPriceOf('live', 100_090, 100_000), shownPriceOf('stale', 100_090, 100_000), shownPriceOf('manual', 100_090, 100_000), shownPriceOf('off', null, 100_000)], 'SHOWN PRICE the price')
      .toEqual([100_090, 100_000, 100_000, 100_000]);
    expect([shownPriceOf('live', 0, 100_000), shownPriceOf('live', null, 100_000)], 'SHOWN PRICE never no price while live').toEqual([100_000, 100_000]);
  });

  it('⭐ ONE RULE — the Engine, the Dashboard\'s figures and the Journal\'s Safety card draw at the one price', () => {
    // the Engine reads its feed and its price through the rule (a refactor: its picture unchanged)
    expect(FACTS, 'ONE RULE the Engine\'s feed').toMatch(/const feed: FeedState = feedStateOf\(priceMode, live, now\);/);
    expect(SCENE, 'ONE RULE the Engine\'s price').toMatch(/const realPrice = shownPriceOf\(facts\.feed, facts\.livePrice, saved\);/);
    // the hook: the same two, the saved price and the mode from the store, the feed's price — and a clock, live mode alone
    expect(HOOK, 'ONE RULE the hook').toMatch(/return shownPriceOf\(feedStateOf\(manual \? 'manual' : 'live', live, now\), live\?\.price \?\? null, saved\);/);
    // no channel of its own; in manual mode it hears no price at all, so a tick re-renders nothing there.
    // Mutations: the hook holding the per-second channel → red; subscribed in manual mode → red
    expect(HOOK, 'ONE RULE no channel of its own').not.toMatch(/holdPerSecond|hold\(\)/);
    expect(HOOK, 'ONE RULE manual: no feed heard').toMatch(/useSyncExternalStore\(manual \? NO_FEED : liveBtc\.subscribe, manual \? NONE : liveBtc\.get, NONE\);/);
    expect(HOOK, 'ONE RULE manual: no clock either').toMatch(/useNow\(manual \? NEVER_MS : 60_000\)/);
    // …and "manual" is the store's mode, read as it is. Mutation: the hook blind to manual mode → red (here and in the
    // browser's LIVE FIGURES — manual mode: the live price on the card at a typed price)
    expect(HOOK, 'ONE RULE manual: the store\'s mode').toMatch(/const manual = useStore\(\(s\) => s\.btcPriceMode === 'manual'\);/);
    // the Journal's Safety card: its price, and its view at that price
    expect(SAFETY, 'ONE RULE the Safety card').toMatch(/const btcPrice\s+= useShownPrice\(\);/);
    expect(SAFETY, 'ONE RULE …and no saved price of its own').not.toMatch(/useStore\(\(s\) => s\.btcPrice\)/);
    // the Dashboard: its safety reading, net coins, and the bars' price
    expect(fnBody(HOME, 'useViewerSafety'), 'ONE RULE the Dashboard\'s reading').toMatch(/const livePrice = useShownPrice\(\);/);
    // …on both paths: the safe one scales by the price handed in, the trusted one reads its inputs' — so the shown price
    // goes in as both, as the Engine's view does. Mutation: the trusted path on the inputs' saved price → red (the browser
    // saw it: "Coinbase LTV 50%" at a live $100,200)
    expect(fnBody(HOME, 'useViewerSafety'), 'ONE RULE …on the trusted path too').toMatch(/computeViewerSafety\(safeSnap, livePrice, \{ \.\.\.inputs, btcPrice: livePrice, /);
    expect(fnBody(HOME, 'useNetCoinsToday'), 'ONE RULE net coins today').toMatch(/const price = useShownPrice\(\);/);
    expect(fnBody(HOME, 'HomeFigures'), 'ONE RULE the bars').toMatch(/const venuePrice = useShownPrice\(\);/);
    expect(HOME, 'ONE RULE no saved price read on the Dashboard').not.toMatch(/st\.btcPrice|s\.btcPrice/);
    // Daily's trio: its available credit beside the card's "… · $X available", at the card's price — the two agree to
    // the cent (Claude Code's plan of v1.0, its lead 1: on the saved price they parted whenever the line was bound by its
    // collateral). Mutation: the trio on the saved price (v1.0) → red, here and in the browser's LIVE FIGURES
    expect(fnBody(DAILY, 'TrioAvailCredit'), 'ONE RULE Daily\'s trio, its available credit').toMatch(/const price = useShownPrice\(\);[\s\S]*strikeAvailableCredit\(creditLine, collateralBtc, price, drawn\)\.available/);
  });

  it('⭐ FIGURES APART — on the Dashboard a price re-renders its figures and the chart, never the screen: the figures read it in their own component', () => {
    // Mutation: the screen reading the price (its header, greeting and chart re-drawn each second) → red
    const screen = fnBody(HOME, 'ViewerHomeView');
    expect(screen, 'FIGURES APART premise: the screen').toMatch(/^function ViewerHomeView\(/);
    expect(screen, 'FIGURES APART the screen reads no price').not.toMatch(/useShownPrice\(|useViewerSafety\(|useNetCoinsToday\(|useLivePrice\(|btcPrice/);
    // the owner's mark as the screen reads it everywhere — the header's ternary, the notice, the bottom nav: truthiness
    // (Claude Code's plan of v1.0, its lead 6: a null check here alone would part from them on a falsy node)
    expect(screen, 'FIGURES APART …and hands its figures to their own component').toMatch(/<HomeFigures previewSafeSnap=\{previewSafeSnap\} preview=\{preview\} owner=\{Boolean\(ownerNav\)\} lastSync=\{lastSync\} \/>/);
    const figures = fnBody(HOME, 'HomeFigures');
    expect(figures, 'FIGURES APART the figures: the reading').toMatch(/const s = useViewerSafety\(previewSafeSnap\);/);
    for (const part of ['styles.pill', '<StatusCard', '<VenueBar', '<OwnershipBar', '<GoalTile']) expect(figures, `FIGURES APART ${part} with them`).toContain(part);
    // Daily the same: its trio's figure in its own component, Daily reading no shown price. Mutation: Daily reading the
    // price itself (the screen re-drawn each second) → red
    const daily = fnBody(DAILY, 'DailyModeView');
    expect(daily, 'FIGURES APART premise: Daily').toMatch(/^function DailyModeView\(/);
    expect(daily, 'FIGURES APART Daily reads no shown price, computes no available credit').not.toMatch(/useShownPrice\(|strikeAvailableCredit\(/);
    expect(daily, 'FIGURES APART …its trio\'s figure in its own component').toMatch(/<TrioAvailCredit creditLine=\{creditLine\} collateralBtc=\{currentBtcHeld\} drawn=\{advisorActualBlocBalance\} \/>/);
  });
  it('⭐ READERS — six files read the shown price, and no plan figure is among them', () => {
    // The look's four's m2 (its run, 2026-12-10): the plan's figures stay on the saved price on purpose (BL72's U1) —
    // THIS MONTH's crash gate (usePlanCardInputs), the Almanac, the Engine's month — and no test said who reads the shown
    // one. Mutation: useShownPrice read by usePlanCardInputs.ts → red.
    const readers = sources('src').filter((f) => /from '[^']*\b(?:useShownPrice|shownPrice)'/.test(read(f))).sort();
    expect(readers, 'READERS the six').toEqual([
      'src/components/Daily/DailyModeView.tsx',
      'src/components/Engine/engineScene.ts',
      'src/components/Engine/useEngineFacts.ts',
      'src/components/SimpleMode/SafetyDashboard.tsx',
      'src/components/Viewer/ViewerHomeView.tsx',
      'src/hooks/useShownPrice.ts',
    ]);
    expect(read('src/components/SimpleMode/usePlanCardInputs.ts'), 'READERS premise: THIS MONTH reads the saved price')
      .toMatch(/const btcPrice\s+= useStore\(\(s\) => s\.btcPrice\);/);
  });
});
