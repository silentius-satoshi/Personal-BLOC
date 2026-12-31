import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { levelAfter, type LiveTick } from '../liveFeed';
import { EXAMPLE_PRICE, NO_PRICE, OLD_PRICE_MS, oldPriceWord, priceStateOf, priceWord, priceWordShort, type PriceState } from '../shownPrice';
import { cbMetrics } from '../../simulation/cbMetrics';
import { computeViewerSafety, deriveSafetyView, type SafeSnapshot, type SafetyViewInputs } from '../../simulation/safetyView';
import { isCrashDay } from '../../components/Tools/crashPlaybookView';

/**
 * The price a screen's loan figures are drawn at (BL72), and what is said of it (Batch 1b, BL103) — ONE state for every screen:
 * live, heard at a time, typed, or none. The owner's looks of 2026-12-09 ("the dashboard and journal's LTV and usage % does
 * not seem to adjust in real-time like it does for the engine page's") and 2026-12-13 (behind a VPN). Round, invented figures.
 */
const read = (p: string): string => readFileSync(p, 'utf8');
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const HOOK = strip(read('src/hooks/useShownPrice.ts'));
const HOME = strip(read('src/components/Viewer/ViewerHomeView.tsx'));
const SAFETY = strip(read('src/components/SimpleMode/SafetyDashboard.tsx'));
const FACTS = strip(read('src/components/Engine/useEngineFacts.ts'));
const SCENE = strip(read('src/components/Engine/engineScene.ts'));
const DAILY = strip(read('src/components/Daily/DailyModeView.tsx'));
const CHART = strip(read('src/components/SimpleMode/PriceChart.tsx'));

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

const BASE: SafetyViewInputs = {
  advisorActualBlocBalance: 20_000, creditLine: 50_000, currentBtcHeld: 1, btcPrice: 100_000, strikeLiquidationLtvPct: 85, hasCbLoan: true,
  cbLoanBalance: 50_000, cbAprPct: 0, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, cbLtvTriggerPct: 70,
};
/** An owner's copy for a viewer who sees loan health alone: sealed at $90,000. */
const SNAP: SafeSnapshot = {
  hasCbLoan: true, btcPriceAtSnapshot: 90_000, thresholds: { strikeLiqLtv: 0.85, cbLtvTriggerPct: 70, cbLiqFrac: 0.86 },
  safety: { capacityUsed: 0.4, creditLevel: 'safe', strikeLtv: 0.2, strikeLevel: 'safe', crashLtv: 1, cbLtv: 0.5, cbLevel: 'safe', cbLiqFrac: 0.86, overall: 'safe' },
};

describe('⭐ the shown price (BL72, Batch 1b)', () => {
  const NOW = new Date(2026, 9, 14, 14, 5).getTime();   // (local: the words are the device's own time)
  const tick = (price: number, o: Partial<LiveTick> = {}): LiveTick => ({ price, level: price, at: NOW - 1_000, source: 'socket', live: true, ...o });
  const NEVER = { price: 95_000, at: null };   // a store no price ever reached: a new plan's sample

  it('⭐ SHOWN PRICE — one state: live; heard, at its own time; typed; none. A price that is no longer live is still the newest', () => {
    const saved = { price: 100_000, at: NOW - 30_000 };
    // Mutation: the feed's word not taken (its last price live for good, or never) → red
    expect(priceStateOf('live', tick(100_090), saved), 'SHOWN PRICE live').toEqual({ kind: 'live', price: 100_090, level: 100_090, at: NOW - 1_000 });
    // …no longer live, it is still the newest this device knows: the figures stay on it. Mutation: back to the saved price (BL72's rule) → red
    expect(priceStateOf('live', tick(100_090, { live: false }), saved), 'SHOWN PRICE no longer live: still the newest').toEqual({ kind: 'heard', price: 100_090, level: 100_090, at: NOW - 1_000 });
    expect(priceStateOf('live', null, saved), 'SHOWN PRICE none heard yet: the one saved, at its own time').toEqual({ kind: 'heard', price: 100_000, level: 100_000, at: NOW - 30_000 });
    // his own typed price stands over both, and has no time. Mutation: a typed price given the saved one's time → red
    expect(priceStateOf('manual', tick(100_090), { price: 80_000, at: NOW }), 'SHOWN PRICE typed').toEqual({ kind: 'typed', price: 80_000, level: 80_000, at: null });
    expect(priceStateOf('live', null, NEVER), 'SHOWN PRICE none').toEqual(NO_PRICE);
    expect(NO_PRICE, 'SHOWN PRICE …with nothing to draw from').toEqual({ kind: 'none', price: null, level: null, at: null });
  });

  it('⭐ NEVER STEPS BACK — of the one heard and the one saved, the newer: a figure never goes back to an older price', () => {
    const at = (kind: string, price: number, t: number) => ({ kind, price, at: t });
    const pick = (heardAt: number, savedAt: number | null, live = false): object => {
      const { kind, price, at: t } = priceStateOf('live', tick(90_000, { at: heardAt, live }), { price: 100_000, at: savedAt });
      return { kind, price, at: t };
    };
    // Mutations: the saved one first; the heard one whatever its age → red
    expect(pick(NOW - 5_000, NOW - 60_000), 'NEVER STEPS BACK the one heard is newer').toEqual(at('heard', 90_000, NOW - 5_000));
    expect(pick(NOW - 60_000, NOW - 5_000), 'NEVER STEPS BACK the one saved is newer').toEqual(at('heard', 100_000, NOW - 5_000));
    expect(pick(NOW - 5_000, NOW - 5_000, true), 'NEVER STEPS BACK of one moment: the one heard, live').toEqual(at('live', 90_000, NOW - 5_000));
    expect(pick(NOW - 5_000, null), 'NEVER STEPS BACK none saved').toEqual(at('heard', 90_000, NOW - 5_000));
    // every pair of times: what is shown is never the older of the two
    for (let h = 0; h < 12; h++) for (let v = 0; v < 12; v++) {
      const s = priceStateOf('live', tick(90_000, { at: NOW - h * 7_000, live: h < 3 }), { price: 100_000, at: NOW - v * 7_000 });
      expect(s.at, `NEVER STEPS BACK heard ${h}, saved ${v}`).toBe(NOW - Math.min(h, v) * 7_000);
    }
  });

  it('⭐ NEVER SAFER THAN ITS PRICE — the levels\' price is never above the price, on any walk; and at an exact line the card and the crash day say one thing', () => {
    // a walk of ups and downs around a line, by steps of 0.2% to 4%: the feed's rule, then the state. Mutations: the level left at an
    // older, higher price; a rise followed at once → red
    let level = 100_000, held = 0;
    for (let i = 0; i < 4_000; i++) {
      const price = 100_000 * (1 + 0.04 * Math.sin(i / 7) + 0.002 * ((i * 7) % 11 - 5));
      const was = level;
      level = levelAfter(level, price);
      if (level > price) throw new Error(`NEVER SAFER THAN ITS PRICE step ${i}: a level of ${level} over ${price}`);
      if (level === was && price > was) held++;
      for (const savedAt of [NOW - 60_000, NOW]) {   // the one heard, and a newer one saved
        const s = priceStateOf('live', tick(price, { level, at: NOW - 5_000, live: false }), { price: 101_000 - (i % 5) * 500, at: savedAt });
        if (!(s.level! <= s.price!)) throw new Error(`NEVER SAFER THAN ITS PRICE step ${i}: ${JSON.stringify(s)}`);
      }
    }
    expect(held, 'NEVER SAFER THAN ITS PRICE premise: a rise was held below its price, many times').toBeGreaterThan(500);
    // the tie: a round debt on a round price stands exactly at its trigger, where the two divisions (debt ÷ (coins × price), and the
    // price's ratio) can part by a rounding. The card's level and `isCrashDay` answer as one there. Mutation: the levels scaled by
    // price ÷ level (the core's) → red: "Safe" on a crash day
    let ties = 0;
    for (let price = 40_000; price <= 160_000; price += 2_500) for (const coins of [0.5, 1, 1.5, 2, 3]) for (let trig = 50; trig <= 80; trig++) {
      const cbDebt = coins * price * trig / 100;
      for (const up of [1, 1.004, 1.009, 1.0149]) {   // the price itself, a little over the line
        const view = deriveSafetyView({ ...BASE, btcPrice: price * up, levelPrice: price, cbLoanBalance: cbDebt, cbCollateralBtc: coins, cbLtvTriggerPct: trig });
        const crash = isCrashDay({ hasCbLoan: true, cbDebt, cbCollateralBtc: coins, price, triggerPct: trig });
        if (crash) ties++;
        if (crash && view.cbLevel === 'safe') throw new Error(`NEVER SAFER THAN ITS PRICE the tie: $${cbDebt} on ${coins} at $${price}, trigger ${trig}%: a crash day, and "safe"`);
      }
    }
    expect(ties, 'NEVER SAFER THAN ITS PRICE premise: ties on the line').toBeGreaterThan(10_000);
    // …while the figures use the price itself. Mutation: the figures at the levels' price → red
    const v = deriveSafetyView({ ...BASE, btcPrice: 101_000, levelPrice: 99_900, cbLoanBalance: 70_000, cbCollateralBtc: 1, cbLtvTriggerPct: 70 });
    expect([v.cbLtv, v.cbLevel], 'NEVER SAFER THAN ITS PRICE the number at the price, the level at its own').toEqual([cbMetrics(70_000, 1, 101_000, 70).ltv, 'watch']);
  });

  it('⭐ A VIEWER\'S OWN SAMPLE — a phone that knows no price of its own draws nothing from its sample: the owner\'s last price, where the copy carries it, else none', () => {
    // Mutation: the store's sample taken for a price → red
    expect(priceStateOf('live', null, NEVER, 90_000), 'A VIEWER\'S OWN SAMPLE the owner\'s last price, no time of its own').toEqual({ kind: 'heard', price: 90_000, level: 90_000, at: null });
    expect([null, 0].map((owners) => priceStateOf('live', null, NEVER, owners).kind), 'A VIEWER\'S OWN SAMPLE a copy with none (one that shows balances)').toEqual(['none', 'none']);
    // …until his own phone has heard one. Mutation: the owner's kept over his own → red
    expect(priceStateOf('live', tick(101_000), NEVER, 90_000).price, 'A VIEWER\'S OWN SAMPLE his own phone\'s price').toBe(101_000);
    expect(priceStateOf('live', null, { price: 101_000, at: NOW - 60_000 }, 90_000).price, 'A VIEWER\'S OWN SAMPLE …or the one it saved').toBe(101_000);
    expect(priceWord(priceStateOf('live', null, NEVER, 90_000), NOW), 'A VIEWER\'S OWN SAMPLE its words').toBe('as of the last update');
    // his gauges at the owner's price are the owner's own ratios, as sealed
    const seen = computeViewerSafety(SNAP, 90_000, { ...BASE, btcPrice: 90_000, levelPrice: 90_000 });
    expect([seen.strikeLtv, seen.cbLtv, seen.cbLevel], 'A VIEWER\'S OWN SAMPLE the owner\'s ratios').toEqual([0.2, 0.5, 'safe']);
  });

  it('⭐ PRICE WORDS — "live", the time, "typed" or none, in full and in short; an old one says its time after 15 minutes', () => {
    const at = (ago: number): PriceState => ({ kind: 'heard', price: 100_000, level: 100_000, at: NOW - ago });
    const LIVE = priceStateOf('live', tick(1), NEVER), TYPED = priceStateOf('manual', null, NEVER);
    const day = 86_400_000;
    const words = (s: PriceState): string[] => [priceWord(s, NOW), priceWordShort(s, NOW)];
    // Mutations: the day left out when it isn't today; the clock kept in the short form → red
    expect(words(LIVE), 'PRICE WORDS live').toEqual(['live', 'live']);
    expect(words(at(60_000)), 'PRICE WORDS today').toEqual(['as of 2:04 PM', '2:04 PM']);
    expect(words(at(day)), 'PRICE WORDS yesterday').toEqual(['as of Oct 13, 2:05 PM', 'Oct 13']);
    expect(words(at(14 * 3_600_000 + 6 * 60_000)), 'PRICE WORDS a minute before midnight: yesterday').toEqual(['as of Oct 13, 11:59 PM', 'Oct 13']);
    expect(words(TYPED), 'PRICE WORDS typed').toEqual(['your price', 'typed']);
    expect(words(NO_PRICE), 'PRICE WORDS none').toEqual(['no price', 'no price']);
    // beside the saved price on the screens that stand on it: quiet until it is more than 15 minutes old
    expect(OLD_PRICE_MS, 'PRICE WORDS 15 minutes').toBe(15 * 60_000);
    expect([oldPriceWord(NOW - OLD_PRICE_MS, NOW), oldPriceWord(NOW - OLD_PRICE_MS - 1, NOW), oldPriceWord(null, NOW)], 'PRICE WORDS an old one').toEqual([null, 'as of 1:49 PM', null]);
    expect(EXAMPLE_PRICE, 'PRICE WORDS a sample says so').toBe('no price yet: an example');
  });

  it('⭐ ONE RULE — the Engine, the Dashboard\'s figures and the Journal\'s Safety card draw at the one state, and so does the big price above them', () => {
    // the Engine: its feed's word, its price, its time and its levels' price are the state's
    expect(FACTS, 'ONE RULE the Engine reads the state').toMatch(/const market = useMarketPrice\(\);\s*const priced = usePriceState\(\);/);
    expect(FACTS, 'ONE RULE the Engine\'s feed').toMatch(/const feed: FeedState = priced\.kind === 'typed' \? 'manual' : priced\.kind === 'none' \? 'off' : priced\.kind === 'heard' \? 'stale' : 'live';/);
    expect(FACTS, 'ONE RULE the Engine\'s price, its time, its levels').toMatch(/const livePrice = market\.price;\s*const liveAt = market\.at;[\s\S]*const level = priced\.level;/);
    expect(SCENE, 'ONE RULE the Engine\'s price drawn').toMatch(/const realPrice = \(facts\.feed === 'live' \|\| facts\.feed === 'stale'\) && facts\.livePrice !== null \? facts\.livePrice : saved;/);
    // the hook: the state's answer, from the feed and the store alike; no channel and no clock of its own.
    // Mutations: the hook holding the per-second channel; a clock of its own → red
    expect(HOOK, 'ONE RULE the hook').toMatch(/useStore\(read\);\s*return useSyncExternalStore\(liveBtc\.subscribe, read, read\);/);
    expect(HOOK, 'ONE RULE …the state, and the market\'s').toMatch(/usePriceState = \(\): PriceState => useAnswer\(appPrice\.get\);[\s\S]*useMarketPrice = \(\): PriceState => useAnswer\(appPrice\.market\);[\s\S]*useShownPrice = \(\): number \| null => usePriceState\(\)\.price;/);
    expect(HOOK, 'ONE RULE no channel, no clock').not.toMatch(/holdPerSecond|hold\(\)|useNow|setInterval|setTimeout|Date\.now/);
    // the big price: the state's, as if none were typed, whatever the history holds. Mutation: the history's last close → red
    expect(CHART, 'ONE RULE the big price').toMatch(/const market = useMarketPrice\(\);[\s\S]*const last\s+= market\.price \?\? \(hasData \? series\[series\.length - 1\]\.price : null\);/);
    // the Journal's Safety card: its price, and its view at that price and at its levels' price
    expect(SAFETY, 'ONE RULE the Safety card').toMatch(/const priced\s+= usePriceState\(\);\s*const btcPrice\s+= priced\.price \?\? 0;/);
    expect(SAFETY, 'ONE RULE …its levels').toMatch(/deriveSafetyView\(\{ \.\.\.useStore\(useShallow\(selectSafetyViewInputs\)\), btcPrice, levelPrice: priced\.level \?\? 0, supportToday: support \}\);/);
    expect(SAFETY, 'ONE RULE …and no saved price of its own').not.toMatch(/useStore\(\(s\) => s\.btcPrice\)/);
    // the Dashboard: its safety reading, net coins, and the bars' price
    expect(fnBody(HOME, 'useViewerSafety'), 'ONE RULE the Dashboard\'s reading').toMatch(/const \{ price, level \} = usePriceState\(\);/);
    // …on both paths: the safe one scales by the price handed in, the trusted one reads its inputs' — so the shown price
    // goes in as both, as the Engine's view does. Mutation: the trusted path on the inputs' saved price → red (the browser
    // saw it: "Coinbase LTV 50%" at a live $100,200)
    expect(fnBody(HOME, 'useViewerSafety'), 'ONE RULE …on the trusted path too').toMatch(/computeViewerSafety\(safeSnap, price \?\? 0, \{ \.\.\.inputs, btcPrice: price \?\? 0, levelPrice: level \?\? 0, /);
    expect(fnBody(HOME, 'useNetCoinsToday'), 'ONE RULE net coins today').toMatch(/const price = useShownPrice\(\);/);
    expect(fnBody(HOME, 'HomeFigures'), 'ONE RULE the bars').toMatch(/const priced = usePriceState\(\);\s*const venuePrice = priced\.price;/);
    expect(HOME, 'ONE RULE no saved price read on the Dashboard').not.toMatch(/st\.btcPrice|s\.btcPrice/);
    // Daily's trio: its available credit beside the card's "… · $X available", at the card's price — the two agree to
    // the cent (Claude Code's plan of v1.0, its lead 1: on the saved price they parted whenever the line was bound by its
    // collateral). Mutation: the trio on the saved price (v1.0) → red, here and in the browser's LIVE FIGURES
    expect(fnBody(DAILY, 'TrioAvailCredit'), 'ONE RULE Daily\'s trio, its available credit').toMatch(/const price = useShownPrice\(\);[\s\S]*price === null \? '—' : fmtUSDCents\(strikeAvailableCredit\(creditLine, collateralBtc, price, drawn\)\.available\)/);
  });

  it('⭐ FIGURES APART — on the Dashboard a price re-renders its figures and the chart, never the screen: the figures read it in their own component', () => {
    // Mutation: the screen reading the price (its header, greeting and chart re-drawn each second) → red
    const screen = fnBody(HOME, 'ViewerHomeView');
    expect(screen, 'FIGURES APART premise: the screen').toMatch(/^function ViewerHomeView\(/);
    expect(screen, 'FIGURES APART the screen reads no price').not.toMatch(/useShownPrice\(|usePriceState\(|useMarketPrice\(|useViewerSafety\(|useNetCoinsToday\(|useLivePrice\(|btcPrice/);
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
    expect(daily, 'FIGURES APART Daily reads no shown price, computes no available credit').not.toMatch(/useShownPrice\(|usePriceState\(|useMarketPrice\(|strikeAvailableCredit\(/);
    expect(daily, 'FIGURES APART …its trio\'s figure in its own component').toMatch(/<TrioAvailCredit creditLine=\{creditLine\} collateralBtc=\{currentBtcHeld\} drawn=\{advisorActualBlocBalance\} \/>/);
  });
  it('⭐ READERS — which file reads the price, and which only a word or an answer: no plan figure reads it', () => {
    // The look's four's m2 (its run, 2026-12-10): the plan's figures stay on the saved price on purpose (BL72's U1) — the Almanac,
    // the Engine's month, THIS MONTH's run. Since Batch 1b more screens ask the state for a word ("LIVE", "as of …") or for a crash day,
    // which are no price: so each reader is listed with the names it takes. Mutation: usePriceState or useShownPrice read by
    // usePlanCardInputs.ts, or by a face → red.
    const PRICE = ['useMarketPrice', 'usePriceState', 'useShownPrice'];
    const taken = new Map<string, string[]>();
    for (const f of sources('src')) {
      const names = [...strip(read(f)).matchAll(/import (?:type )?\{([^}]*)\} from '[^']*\/(?:useShownPrice|shownPrice|appPrice)'/g)]
        .flatMap((m) => m[1].split(',').map((n) => n.replace(/\btype\b/, '').trim())).filter((n) => /^(?:use|appPrice)/.test(n));
      if (names.length > 0) taken.set(f, names.sort());
    }
    const of = (pick: (n: string) => boolean): Record<string, string[]> =>
      Object.fromEntries([...taken].map(([f, ns]) => [f.replace('src/', ''), ns.filter(pick)] as const).filter(([, ns]) => ns.length > 0).sort(([a], [b]) => (a < b ? -1 : 1)));
    expect(of((n) => PRICE.includes(n)), 'READERS the price').toEqual({
      'components/Daily/DailyModeView.tsx': ['useShownPrice'],          // (its trio's figure: ONE RULE)
      'components/Engine/useEngineFacts.ts': ['useMarketPrice', 'usePriceState'],
      'components/PowerLaw/PowerLawChart.tsx': ['useMarketPrice'],      // (today's dot, the market's)
      'components/PowerLaw/PowerLawFace.tsx': ['useMarketPrice'],       // (today's tile)
      'components/Settings/YourPlanSection.tsx': ['usePriceState'],     // (the goal line's time: its net coins are the Dashboard's)
      'components/SimpleMode/PriceChart.tsx': ['useMarketPrice'],
      'components/SimpleMode/SafetyDashboard.tsx': ['usePriceState'],
      'components/Viewer/ViewerHomeView.tsx': ['usePriceState', 'useShownPrice'],
      'components/ui/PriceNote.tsx': ['usePriceState'],
    });
    expect(of((n) => !PRICE.includes(n)), 'READERS an answer or a word: a crash day, a level, live or not').toEqual({
      'components/Advisor/AdvisorMain.tsx': ['useTabLevelPrice'],
      'components/CoinbaseLoan/CoinbaseLoanMain.tsx': ['useCrashDay', 'useJustBack', 'useTabLevelPrice'],
      'components/CoinbaseLoan/CoinbaseLoanSidebar.tsx': ['usePriceKind'],
      'components/Daily/DailyModeView.tsx': ['useCrashDay'],
      'components/Inputs/InputsPanel.tsx': ['usePriceKind'],
      'components/LivingOnBitcoin/LivingInputsPanel.tsx': ['usePriceKind'],
      'components/SimpleMode/usePlanCardInputs.ts': ['useCrashDay'],
      'components/Tools/EmergencyConsole.tsx': ['useCrashDay', 'useJustBack'],
      'components/Tools/crashDayNow.ts': ['appPrice'],
      'components/ui/PriceBadge.tsx': ['usePriceKind'],
      'hooks/useShownPrice.ts': ['appPrice'],
    });
    expect(read('src/components/SimpleMode/usePlanCardInputs.ts'), 'READERS premise: THIS MONTH reads the saved price')
      .toMatch(/const btcPrice\s+= useStore\(\(s\) => s\.btcPrice\);/);
  });
});
