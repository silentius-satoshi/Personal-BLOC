import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { usePlanMonth } from '../Almanac/usePlanMonth';
import { useBtcHistory } from '../../hooks/useBtcHistory';
import { withLivePoint } from '../../lib/liveFeed';
import { lineChangePct } from '../../lib/priceMove';
import { macroRunOf, type MacroBack, type MacroPath, type MacroRun } from './macroRun';
import type { MacroSteady } from './macroView';

/**
 * The Engine · Macro (BL61 step 2) — the run, gathered where THIS MONTH gathers its own. READS ONLY: it writes nothing.
 *
 * The facts are THIS MONTH's, the very object its run was built from (`usePlanMonth().run.facts`): the store's live
 * position, the saved plan, today's price, Strike's hold and the breaker. `macroRunOf` runs them on the chosen path to
 * the chosen horizon through the plan's own builder (`planPathRun`). So Macro's month 0 is THIS MONTH's month 0, and a
 * new price, a new entry or a changed plan re-runs both.
 */
export function useEngineMacro(path: MacroPath, years: number, picked: MacroBack | null): MacroRun {
  const pm = usePlanMonth();
  const facts = pm.run.facts;
  return useMemo(() => macroRunOf(facts, path, years, picked), [facts, path, years, picked]);
}

/**
 * The day's move, in percent — the price bar's own figure (`EnginePlate`: the Dashboard chart's 1D line with the live
 * price as its last point, `lineChangePct`), for the alignment board's Outside lamp. Null while that history is stale
 * (the Dashboard then prints its "as of") or too short to read.
 */
export function useDayChangePct(livePrice: number | null, liveAt: number | null): number | null {
  const { candles, asOf } = useBtcHistory('1D');
  return useMemo(() => {
    if (asOf !== null) return null;
    // withLivePoint reads a tick's price and time alone; the source is the type's, not read
    const tick = livePrice !== null && liveAt !== null ? { price: livePrice, at: liveAt, source: 'socket' as const } : null;
    return lineChangePct(withLivePoint(candles, tick, true));
  }, [candles, asOf, livePrice, liveAt]);
}

/** The sizer's parts, by the name each carries (`data-size`): what `useSteadyHeights` fills and reads. */
export const SIZE = { text: 'text', chip: 'chip', head: 'head', sub: 'sub', at: 'at', bar: 'bar', word: 'word', cellSub: 'cellsub', read: 'read' } as const;

/** What each text, each pair of the bar's words and each reading measured, under the layout they were measured in. */
interface Seen { layout: string; text: Map<string, number>; cell: Map<string, number>; read: Map<string, number> }
const unseen = (layout: string): Seen => ({ layout, text: new Map(), cell: new Map(), read: new Map() });
/** Two texts that differ in their digits alone wrap alike — the page's digits are all one width (`tabular-nums`) — so each
 *  shape is laid out once: a twenty-year run is a few dozen shapes, not 241 texts, and a live price's new digits are none. */
export const shapeOf = (text: string): string => text.replace(/\d/g, '0');
/** A part a month's text does not have, in its key (a chip or an at-support line that is not there is not an empty one). */
const NO_PART = '\u0000';

/**
 * The status keeps its height for the whole run, so the picture under it never moves while the plan plays.
 *
 * A month's words wrap as they will: "Today: …" fits one line where "Dec 2026: …" takes two; a figure gains a digit and
 * a paragraph a line; after a sale the at-support line is gone. So every month's words (`macroSteady`) are laid out
 * once, in a hidden twin of the status that has the status's own classes and width (the sizer), and the tallest text
 * and the tallest bar are handed back as the real ones' least heights. Measured when the list changes (a path, a
 * horizon, a new price) and when the layout does — never while a month is travelled. The layout is the twin's width
 * and the headline's size: the headline follows the window (`clamp(19px, 2.3vw, 26px)`), and on a computer the column's
 * width does not, so widening the window there changes how the words wrap with no new width to see.
 *
 * Only what has not been measured in this layout is laid out (`seen`): while the feed is live the facts are new every
 * second, but a second's price changes today's digits alone, and a text is known by its shape (`shapeOf`) — so it lays out
 * nothing (a twenty-year run made some 360 layouts a second). A new layout forgets them all. The twin is left empty.
 * It reads layout and writes nothing but its own hidden text.
 */
export function useSteadyHeights(steady: MacroSteady): { sizerRef: RefObject<HTMLDivElement>; textMin: number | null; barMin: number | null } {
  const sizerRef = useRef<HTMLDivElement>(null);
  const [min, setMin] = useState<{ text: number; bar: number } | null>(null);
  const seen = useRef<Seen>(unseen(''));
  useLayoutEffect(() => {
    const el = sizerRef.current;
    if (el === null) return;
    const part = (k: string): HTMLElement | null => el.querySelector<HTMLElement>(`[data-size="${k}"]`);
    const text = part(SIZE.text), chip = part(SIZE.chip), head = part(SIZE.head), sub = part(SIZE.sub), at = part(SIZE.at);
    const bar = part(SIZE.bar), word = part(SIZE.word), cellSub = part(SIZE.cellSub), read = part(SIZE.read);
    if (text === null || chip === null || head === null || sub === null || at === null || bar === null || word === null || cellSub === null || read === null) return;
    const heightOf = (n: HTMLElement): number => n.getBoundingClientRect().height;
    // what the words' wrapping depends on, besides the words: the twin's width, and the headline's size
    const layoutOf = (): string => `${Math.round(el.getBoundingClientRect().width * 10) / 10} ${getComputedStyle(head).fontSize}`;
    const measure = (layout: string): void => {
      const old = seen.current.layout === layout ? seen.current : unseen(layout);
      const now = unseen(layout);
      let textH = 0;
      let wroteText = false;
      for (const t of steady.texts) {
        const key = shapeOf([t.chip ?? NO_PART, t.head, t.sub, t.at ?? NO_PART].join('\n'));
        let h = now.text.get(key) ?? old.text.get(key);
        if (h === undefined) {
          wroteText = true;
          // a part a month does not have is taken out, as the status itself leaves it out (the headline is then first)
          if (t.chip === null) chip.remove(); else { if (chip.parentNode === null) text.prepend(chip); chip.textContent = t.chip; }
          head.textContent = t.head; sub.textContent = t.sub;
          if (t.at === null) at.remove(); else { if (at.parentNode === null) text.append(at); at.textContent = t.at; }
          h = heightOf(text);
        }
        now.text.set(key, h);
        textH = Math.max(textH, h);
      }
      if (wroteText) {
        if (chip.parentNode === null) text.prepend(chip);
        if (at.parentNode === null) text.append(at);
      }
      // the bar is as tall as its tallest part: the first cell with each pair of words, a lamp with each reading
      let barH = 0;
      let wroteCell = false;
      for (const c of steady.cells) {
        const key = shapeOf(`${c.word}\n${c.sub}`);
        let h = now.cell.get(key) ?? old.cell.get(key);
        if (h === undefined) { wroteCell = true; word.textContent = c.word; cellSub.textContent = c.sub; h = heightOf(bar); }
        now.cell.set(key, h);
        barH = Math.max(barH, h);
      }
      if (wroteCell) { word.textContent = ''; cellSub.textContent = ''; }
      let wroteRead = false;
      for (const r of steady.reads) {
        const key = shapeOf(r);
        let h = now.read.get(key) ?? old.read.get(key);
        if (h === undefined) { wroteRead = true; read.textContent = r; h = heightOf(bar); }
        now.read.set(key, h);
        barH = Math.max(barH, h);
      }
      if (wroteText || wroteRead) for (const n of [chip, head, sub, at, read]) n.textContent = '';
      seen.current = now;
      setMin((p) => (p !== null && Math.abs(p.text - textH) < 0.05 && Math.abs(p.bar - barH) < 0.05 ? p : { text: textH, bar: barH }));
    };
    let layout = layoutOf();
    measure(layout);
    // a new width, or a new size for the headline (the window's, on a computer), is a reason to measure again; the twin's
    // own height, as it is filled and emptied, is not
    const check = (): void => {
      const l = layoutOf();
      if (l === layout) return;
      layout = l;
      measure(l);
    };
    window.addEventListener('resize', check);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check);
    ro?.observe(el);
    return () => { window.removeEventListener('resize', check); ro?.disconnect(); };
  }, [steady]);
  return { sizerRef, textMin: min === null ? null : min.text, barMin: min === null ? null : min.bar };
}
