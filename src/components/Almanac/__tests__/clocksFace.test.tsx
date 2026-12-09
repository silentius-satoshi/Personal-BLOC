// The Clocks (BL63, option A — the owner's pick): the Halving Clock and the Cycle Clock are one face of the Almanac, a
// Halving · Cycle switch at its top. Kill criteria: any clock figure or word moves; a store change; the live-height
// badge leaves the Bitcoin group. The face is rendered here as the clocks' own tests render them (static markup); what
// a tap does is read off the source and pinned in e2e/almanacGrid.spec.ts (CLOCKS). ⚠ Synthetic height.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import ClocksFace from '../ClocksFace';
import HalvingClock from '../HalvingClock';
import { CLOCKS, CLOCKS_OPEN_ON, CLOCKS_SWITCH_LABEL } from '../clocksView';
import { FACE_TILES } from '../almanacGrid';
import css from '../ClocksFace.module.css';

const ROOT = process.cwd();
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const FACE = strip(read('src/components/Almanac/ClocksFace.tsx'));

const AFTER_LOW = Date.UTC(2026, 10, 22, 12);   // 48½ days after the 5 Oct 2026 low
const H = 925_000;                              // a height inside epoch 5 (synthetic)

afterEach(() => { vi.useRealTimers(); });

describe('⭐ the Clocks — one face for the two clocks (BL63)', () => {
  it('⭐ ONE TILE — the two clock tiles are one, "Clocks", first of bitcoin\'s four', () => {
    // Mutation: both tiles kept → red
    const bitcoin = FACE_TILES.filter((t) => t.group === 'bitcoin');
    expect(bitcoin.map((t) => [t.key, t.name]), 'ONE TILE bitcoin\'s four').toEqual([
      ['clocks', 'Clocks'], ['powerlaw', 'Power Law'], ['mining', 'Mining'], ['sats', 'Sats']]);
    expect(bitcoin.some((t) => t.gate !== undefined || t.ownerOnly), 'ONE TILE ungated, a viewer\'s too — as the two were').toBe(false);
  });

  it('⭐ SWITCH — Halving · Cycle at the face\'s top, opened on Halving, said to a screen reader', () => {
    expect(CLOCKS, 'SWITCH the two, the grid\'s old order').toEqual([{ key: 'halving', name: 'Halving' }, { key: 'cycle', name: 'Cycle' }]);
    // Mutation: opened on the Cycle Clock → red
    expect(CLOCKS_OPEN_ON, 'SWITCH it opens on the Halving Clock').toBe('halving');
    vi.useFakeTimers(); vi.setSystemTime(AFTER_LOW);
    const html = renderToStaticMarkup(<ClocksFace height={H} mode="estimated" />);
    const tab = (name: string, on: boolean): string =>
      `<button type="button" role="tab" aria-selected="${on}" class="${on ? `${css.tab} ${css.tabOn}` : css.tab}">${name}</button>`;
    const sw = `<div class="${css.switch}" role="tablist" aria-label="${CLOCKS_SWITCH_LABEL}">${tab('Halving', true)}${tab('Cycle', false)}</div>`;
    expect(CLOCKS_SWITCH_LABEL, 'SWITCH its name').toBe('Clock');
    // Mutation: the switch under the clock → red
    expect(html.startsWith(sw), 'SWITCH first on the face, Halving chosen').toBe(true);
    // ⭐ UNCHANGED — under the switch, the Halving Clock exactly as its own face drew it: not a figure, not a word, not a
    // class moves (BL63's kill criterion). Mutation: a title added, a word changed, a wrapper round the clock → red
    expect(html, 'UNCHANGED the Halving Clock, byte for byte').toBe(sw + renderToStaticMarkup(<HalvingClock height={H} mode="estimated" />));
    expect(html, 'UNCHANGED premise: the clock is there').toContain('Next halving');
    expect(html, 'UNCHANGED one clock at a time: no Cycle Clock under it').not.toContain('Open Halving Clock');
  });

  it('⭐ CYCLE — the other side is the Cycle Clock as it was, its "Open Halving Clock →" turning the switch; the clock is kept for the session in memory, never stored', () => {
    // Mutation: the Cycle Clock's link opening nothing → red
    expect(FACE, 'CYCLE one clock or the other, each its own component, the same height and mode').toMatch(
      /\{clock === 'halving'\s*\? <HalvingClock height=\{height\} mode=\{mode\} \/>\s*: <CycleClock height=\{height\} mode=\{mode\} onSwitchToHalving=\{\(\) => setClock\('halving'\)\} \/>\}/);
    expect(FACE, 'CYCLE a tap on a tab').toContain('onClick={() => setClock(c.key)}');
    // kept in a module variable, as the hub keeps its last open face (one for the page; the hub's is one a lens) — no
    // store, no storage. Mutation: stored → red
    expect(FACE, 'CYCLE the clock last shown, in memory').toContain('let lastClock: ClockKey = CLOCKS_OPEN_ON;');
    expect(FACE, 'CYCLE the face reopens on it').toContain('const [clock, setClockState] = useState<ClockKey>(lastClock);');
    expect(FACE, 'CYCLE set together').toContain('const setClock = (c: ClockKey): void => { lastClock = c; setClockState(c); };');
    expect(FACE + strip(read('src/components/Almanac/clocksView.ts')), 'CYCLE no store, no storage').not.toMatch(/useStore|\/store\/|localStorage|sessionStorage/);
    // the two clocks' own files are not this piece's: their words are pinned by cycleClocks.test.tsx (CLOCK LEG, CARD LEG)
    const css_ = strip(read('src/components/Almanac/ClocksFace.module.css'));
    expect(css_, 'CYCLE the switch\'s colours are tokens').not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
});
