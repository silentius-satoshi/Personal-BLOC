import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE_FONT } from '../../Engine/enginePalette';
import { COUNT_MS } from '../../../hooks/useCountTo';
import { FLASH_MS, tickFlashOf } from '../../../hooks/useTickFlash';

/**
 * The price chart's headline (BL71, the owner's word at the Light batch's look: the BTC price on the Dashboard and the
 * Journal is to match the Engine's — its size, and the way it changes on each tick — "exactly"; his call: everything,
 * the typeface too; cents stay). The chart is one component (the Safety card's price slot on THIS MONTH and Daily, and a
 * viewer's home), so one rule serves them all. These tests hold the two prices together by their sources: the same
 * declarations, the same count, the same flash — so neither can move without the other. Round figures only.
 */
const read = (p: string): string => readFileSync(p, 'utf8');
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const CHART = strip(read('src/components/SimpleMode/PriceChart.tsx'));
const PLATE = strip(read('src/components/Engine/EnginePlate.tsx'));
const HOOK = strip(read('src/hooks/useTickFlash.ts'));
const CHART_CSS = strip(read('src/components/SimpleMode/PriceChart.module.css'));
const ENGINE_CSS = strip(read('src/components/Engine/EngineFace.module.css'));

/** One CSS rule's declarations, by property. The selector is matched whole, at the start of a line. */
function rule(css: string, selector: string): Record<string, string> {
  const at = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${at}\\s*\\{([^}]*)\\}`).exec(css);
  if (m === null) throw new Error(`no rule ${selector}`);
  return Object.fromEntries(m[1].split(';').map((d) => d.trim()).filter((d) => d !== '').map((d) => {
    const i = d.indexOf(':');
    return [d.slice(0, i).trim(), d.slice(i + 1).trim()];
  }));
}

/** A rule inside an `@media` block, by the block's query: every declaration of `selector` in every such block. */
function inMedia(css: string, query: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const head = `@media ${query} {`;
  for (let at = css.indexOf(head); at !== -1; at = css.indexOf(head, at + 1)) {
    let depth = 1;
    let end = at + head.length;
    while (depth > 0 && end < css.length) { depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0; end++; }
    const block = css.slice(at + head.length, end - 1);
    const m = new RegExp(`(?:^|\\n)[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(block);
    if (m === null) continue;
    for (const d of m[1].split(';').map((x) => x.trim()).filter((x) => x !== '')) {
      const i = d.indexOf(':');
      out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  return out;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === '__tests__' ? [] : sources(p);
    return /\.tsx?$/.test(n) ? [p] : [];
  });
}

describe('⭐ the price, as the Engine shows it (BL71)', () => {
  it('⭐ ONE PRICE — the chart\'s headline is the Engine\'s price, figure for figure: its size, weight, spacing and typeface, its count and its flash', () => {
    const engine = rule(ENGINE_CSS, '.tkPrice');
    const chart = rule(CHART_CSS, '.price');
    // premise: the Engine's price is what it was (BL67) — 24px, bold, tight
    expect([engine['font-size'], engine['font-weight'], engine['letter-spacing'], engine['line-height']], 'ONE PRICE premise: the Engine\'s price').toEqual(['24px', '700', '-0.02em', '1.15']);
    // Mutation: the chart's price left at 15px, or in its mono face, or without the colour's ease → red
    for (const prop of ['font-size', 'font-weight', 'letter-spacing', 'line-height', 'color', 'transition']) {
      expect(chart[prop], `ONE PRICE ${prop}: the Engine's`).toBe(engine[prop]);
    }
    // the typeface: the Engine's page sets it for the whole page (`engineTheme.ts`: --sans is ENGINE_FONT); the chart
    // stands on other pages, so its rule names the same stack
    expect(chart['font-family'], 'ONE PRICE the typeface').toBe(ENGINE_FONT);
    expect(CHART_CSS, 'ONE PRICE no mono face left on the price').not.toMatch(/\.price\s*\{[^}]*Mono/);
    // …and the two things the Engine's page gives every figure on it: digits of one width (a count must not jitter) and its smoothing
    const page = rule(ENGINE_CSS, '.page');
    expect([chart['font-variant-numeric'], chart['-webkit-font-smoothing']], 'ONE PRICE the page\'s digits and smoothing')
      .toEqual([page['font-variant-numeric'], page['-webkit-font-smoothing']]);
    expect(page['font-variant-numeric'], 'ONE PRICE premise: tabular digits').toBe('tabular-nums');
    // the flash: the way it moved, at once, then eased back — the same two rules
    // Mutation: the chart's flash rules gone, or eased in → red
    for (const way of ['up', 'down']) {
      expect(rule(CHART_CSS, `.price.${way}`), `ONE PRICE the ${way} flash`).toEqual(rule(ENGINE_CSS, `.tkPrice.${way}`));
    }
    expect(rule(CHART_CSS, '.price.up'), 'ONE PRICE premise: a flash is the page\'s green, at once').toEqual({ color: 'var(--green)', transition: 'none' });
    expect(rule(CHART_CSS, '.price.down').color, 'ONE PRICE premise: or its red').toBe('var(--red)');
    // the Engine's price is bigger on a phone, and eases nothing under reduced motion: the chart's too
    // Mutation: the chart's price left at 24px on a phone (the browser test saw it: 24 against the Engine's 32) → red
    for (const query of ['(max-width: 720px)', '(prefers-reduced-motion: reduce)']) {
      expect(inMedia(CHART_CSS, query, '.price'), `ONE PRICE under ${query}`).toEqual(inMedia(ENGINE_CSS, query, '.tkPrice'));
    }
    expect([inMedia(ENGINE_CSS, '(max-width: 720px)', '.tkPrice'), inMedia(ENGINE_CSS, '(prefers-reduced-motion: reduce)', '.tkPrice')], 'ONE PRICE premise: the Engine\'s two')
      .toEqual([{ 'font-size': '32px' }, { transition: 'none' }]);
    // …and those are all the Engine says of its price: no rule of its own elsewhere
    expect(ENGINE_CSS.match(/\.tkPrice\b/g)?.length, 'ONE PRICE premise: five rules name the Engine\'s price').toBe(5);
    // BL72 — the Dashboard's price is bigger than the Engine's (the owner's look of 2026-12-09: "there is more space above
    // it", as Strike's): the Engine's type at 40px, on a phone and on a computer — two classes, so it outranks the phone
    // rule; nothing else of the price changes. The Journal's stays the Engine's, figure for figure.
    // Mutation: the Dashboard's at the Engine's size, or the Journal's bigger → red
    expect(rule(CHART_CSS, '.price.hero'), 'ONE PRICE the Dashboard\'s: the Engine\'s, bigger').toEqual({ 'font-size': '40px' });
    expect(inMedia(CHART_CSS, '(max-width: 720px)', '.price.hero'), 'ONE PRICE …on a phone too: no rule of its own there').toEqual({});
    expect(CHART, 'ONE PRICE the size by the caller').toContain('<span className={`${styles.price} ${hero ? styles.hero : \'\'} ${priceTone}`} data-price="">');
    const users = sources('src').filter((p) => /<PriceChart\b/.test(strip(read(p)))).sort();
    expect(users.map((p) => [p, /<PriceChart hero \/>/.test(strip(read(p)))]), 'ONE PRICE the Dashboard\'s alone is bigger')
      .toEqual([['src/components/SimpleMode/SafetyDashboard.tsx', false], ['src/components/Viewer/ViewerHomeView.tsx', true]]);
  });

  it('⭐ ONE PRICE — one count and one flash: both prices count through `useCountTo` and flash through `useTickFlash`, each saying when its price is the market\'s', () => {
    expect([COUNT_MS, FLASH_MS], 'ONE PRICE the count\'s and the flash\'s lengths').toEqual([400, 650]);
    // Batch 1b — the chart's figure is the market's price in the app's one state (`lib/shownPrice.ts`), whatever the history behind it holds; the
    // history's last close only where no price was ever heard. Mutation: the figure back on the line's last point → red (the big price over
    // figures drawn at another one)
    expect(CHART, 'ONE PRICE the app\'s one price').toContain('const market = useMarketPrice();');
    expect(CHART, 'ONE PRICE the chart\'s figure').toContain('const last     = market.price ?? (hasData ? series[series.length - 1].price : null);');
    expect(CHART, 'ONE PRICE the chart counts').toContain('const shown    = useCountTo(last);');
    expect(PLATE, 'ONE PRICE the Engine counts').toContain('const shown = useCountTo(price);');
    // It flashes from one live price to the next and for nothing else: any other figure — the last one heard, an old copy's close, none — is "no
    // figure" to the flash (v1.1). A range tapped, or the history handing over, no longer changes it at all.
    // Mutation: a flash whenever the figure changes (a price an hour old, the first of a session), or under reduced motion → red
    expect(CHART, 'ONE PRICE the chart\'s figure is a live price').toContain("const isTick   = market.kind === 'live';");
    expect(CHART, 'ONE PRICE the chart flashes from one live price to the next, while motion is allowed')
      .toContain('const flash    = useTickFlash(isTick ? last : null, !reducedMotion);');
    expect(CHART, 'ONE PRICE premise: the line, with that price after a fresh history')
      .toContain('const series = useMemo(() => withLivePoint(candles, market.price !== null && market.at !== null ? { price: market.price, at: market.at } : null, asOf === null), [candles, market, asOf]);');
    expect(PLATE, 'ONE PRICE the Engine flashes while its feed is live, and motion is allowed').toContain("const flash = useTickFlash(price, feed === 'live' && !reducedMotion);");
    expect(CHART, 'ONE PRICE the chart\'s tone, on its price').toMatch(/const priceTone = flash === 'up' \? styles\.up : flash === 'down' \? styles\.down : '';[\s\S]*<span className=\{`\$\{styles\.price\} \$\{hero \? styles\.hero : ''\} \$\{priceTone\}`\} data-price="">\{money\(shown \?\? last\)\}<\/span>/);
    // the chart prints through the caller's `money` — whole dollars wherever it stands since BL72 — the Engine whole
    expect(PLATE, 'ONE PRICE the Engine\'s, whole').toContain('{fmtUSD(shown ?? price)}');
    // the price moves each second: never a live region
    expect(CHART, 'ONE PRICE never a live region').not.toMatch(/aria-live|role="status"|role="alert"/);
    // a flash is made in one place. Mutation: a second flash written by hand in a component → red
    expect(sources('src').filter((p) => strip(read(p)).includes('setFlash(')), 'ONE PRICE the flash, made in the hook alone').toEqual(['src/hooks/useTickFlash.ts']);
  });

  it('⭐ NOTHING MOVES — the word under the price changes in its place: on a phone a line of its own, there whatever it says and never counted in the price\'s width; on a computer after the price, on its line (Batch 1b)', () => {
    // mutations: the word on the price's line on a phone → red ("as of Dec 29, 2:05 PM" wraps at 320 px, and the chart drops a line as "live" ends); no height kept for it → red
    expect(inMedia(CHART_CSS, '(max-width: 599px)', '.word'), 'NOTHING MOVES a phone').toEqual({ 'flex-shrink': '0', width: '0', 'min-width': '100%', 'min-height': '18px' });
    expect(inMedia(CHART_CSS, '(max-width: 720px)', '.word'), 'NOTHING MOVES where there is room, the price\'s own line (from 600 px: liveChart.spec NARROW)').toEqual({});
    expect([rule(CHART_CSS, '.word')['white-space'], rule(CHART_CSS, '.word')['line-height']], 'NOTHING MOVES one line, as tall as its place').toEqual(['nowrap', '18px']);
    expect(CHART, 'NOTHING MOVES always there').toMatch(/<span className=\{styles\.word\} style=\{\{ color: time === null \? color : undefined \}\} data-price-word="">\s*\{time \?\? /);
    expect(CHART.match(/data-price-word/g)?.length, 'NOTHING MOVES one word').toBe(1);
  });

  it('⭐ TICK FLASH — the rule: a new price that differs flashes the way it moved while on; none for the same price, none from or to no figure; one under way ends on any run that starts none', () => {
    // the way, pure. Mutation: a flash when not on; on the first figure; for the same price; the wrong way → red
    const table: [from: number | null, price: number | null, on: boolean, way: 'up' | 'down' | null][] = [
      [100, 101, true, 'up'], [101, 100, true, 'down'], [100, 100, true, null],
      [null, 100, true, null], [100, null, true, null], [null, null, true, null],
      [100, 101, false, null], [101, 100, false, null], [null, 100, false, null],
      [100, 100.01, true, 'up'], [100.01, 100, true, 'down'],
    ];
    expect(table.map(([from, price, on]) => tickFlashOf(from, price, on)), 'TICK FLASH the way it moved').toEqual(table.map((r) => r[3]));
    // the effect: the way set on EVERY run — so a run that starts no flash ends the one under way. Its cleanup has
    // already cleared that flash's timer, and a run that returned first would leave it standing.
    // Mutation: an early return before the flash is cleared — when on stops (the Engine's top v1.0), or when the figure
    // goes (the look's three v1.0: a range with no history yet, tapped mid-flash, left the price green) → red
    expect(HOOK, 'TICK FLASH the way set on every run, then the timer only for a flash').toMatch(
      /const way = tickFlashOf\(before\.current, price, on\);\s*before\.current = price;\s*setFlash\(way\);\s*if \(way === null\) return;\s*const id = setTimeout\(\(\) => setFlash\(null\), FLASH_MS\);\s*return \(\) => clearTimeout\(id\);\s*\}, \[price, on\]\);/);
    // …and nothing in the effect returns before that
    const effect = HOOK.slice(HOOK.indexOf('useEffect(() => {'), HOOK.indexOf('}, [price, on]);'));
    expect(effect.match(/\breturn\b/g)?.length, 'TICK FLASH premise: two returns — no flash to time, and the timer\'s cleanup').toBe(2);
    expect(effect.indexOf('setFlash(way);'), 'TICK FLASH the flash set before either return').toBeLessThan(effect.indexOf('return'));
    // the price before is kept in a ref and moved on every run, on or off: turning on never flashes an old move
    expect(HOOK, 'TICK FLASH the price before, kept from the first').toContain('const before = useRef(price);');
  });
});
