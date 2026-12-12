import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { onScreenNow } from '../onScreen';

/**
 * ⚠ What an IntersectionObserver's callback says now (BL65 v1.1, C1): its NEWEST entry's word. Both canvases that stop
 * their frame loop off screen — the Engine's and the price chart's LIVE strip, which also gives the per-second channel
 * back there — read it through this one rule. Each ⭐ names the edit that turns it red.
 */

const on = { isIntersecting: true };
const off = { isIntersecting: false };
const code = (p: string): string =>
  readFileSync(join(process.cwd(), p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
/** Every source file under `dir` that is not a test. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(process.cwd(), dir))) {
    const p = `${dir}/${name}`;
    if (statSync(join(process.cwd(), p)).isDirectory()) { if (name !== '__tests__') out.push(...sources(p)); }
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe('⭐ on screen, as the observer says (BL65 v1.1)', () => {
  it('⭐ NEWEST WORD — a callback\'s batch is read by its last entry: "on, then off" is off', () => {
    // mutations: any entry on (`entries.some`) → red on [on, off]; the first entry → red on both two-entry batches;
    // every entry on (`entries.every`) → red on [off, on]
    expect(onScreenNow([on]), 'NEWEST one entry, on').toBe(true);
    expect(onScreenNow([off]), 'NEWEST one entry, off').toBe(false);
    expect(onScreenNow([on, off]), 'NEWEST on, then off: off — a fling through it').toBe(false);
    expect(onScreenNow([off, on]), 'NEWEST off, then on: on').toBe(true);
    expect(onScreenNow([off, on, off]), 'NEWEST three: the last').toBe(false);
    expect(onScreenNow([on, off, on]), 'NEWEST three: the last').toBe(true);
    expect(onScreenNow([]), 'NEWEST nothing said: not on').toBe(false);
  });

  it('⭐ ONE RULE FOR ALL — the Engine\'s two canvases and the LIVE strip hand their observer\'s batch to it, and none reads the entries itself', () => {
    // mutation: any of the three back on `es.some((e) => e.isIntersecting)` → red. Macro's canvas is the third (BL61 step 2):
    // it was written before the rule, on the old line, and this test — then FOR BOTH — turned red when Macro met LIVE's tree
    for (const file of ['src/components/Engine/EngineCanvas.tsx', 'src/components/Engine/MacroCanvas.tsx', 'src/components/SimpleMode/LiveStrip.tsx']) {
      const src = code(file);
      expect(src, `ONE RULE ${file}: through the rule`).toContain('setOnScreen(onScreenNow(es))');
      expect(src, `ONE RULE ${file}: its import`).toContain("import { onScreenNow } from '../../lib/onScreen';");
      expect(src, `ONE RULE ${file}: no entry read there`).not.toContain('isIntersecting');
      expect(src.match(/new IntersectionObserver\(/g)?.length ?? 0, `ONE RULE ${file}: one observer`).toBe(1);
    }
    // …and they are the only three that watch the screen; the entries are read in the rule alone — a fourth watcher must
    // come through it. Mutation: an observer elsewhere reading its own entries → red
    const all = sources('src');
    expect(all.filter((p) => code(p).includes('new IntersectionObserver(')).sort(), 'ONE RULE the only three observers')
      .toEqual(['src/components/Engine/EngineCanvas.tsx', 'src/components/Engine/MacroCanvas.tsx', 'src/components/SimpleMode/LiveStrip.tsx']);
    expect(all.filter((p) => code(p).includes('isIntersecting')), 'ONE RULE the entries, read in one place').toEqual(['src/lib/onScreen.ts']);
    expect(code('src/lib/onScreen.ts'), 'ONE RULE the rule itself').toContain('entries[entries.length - 1].isIntersecting');
  });
});
