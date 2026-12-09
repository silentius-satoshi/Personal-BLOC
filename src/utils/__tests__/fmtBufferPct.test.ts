import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fmtBufferPct } from '../format';
import { bufferPctText } from '../../components/Engine/engineView';

/**
 * The room to a liquidation price, in ONE word and ONE format (BL64, call 3 A): the Engine's "41.86% buffer" — two
 * decimals (BL71; one until then), rounded DOWN, never more room than there is — on the Safety card's Coinbase and
 * Strike lines too, where a whole percent rounded to the nearest said "42% drop away". Round, invented figures. Each ⭐ names the edit that turns
 * it red.
 */

const SAFETY = readFileSync(join(process.cwd(), 'src/components/SimpleMode/SafetyDashboard.tsx'), 'utf8');
/** A drop printed by hand: `(…DropPct * 100).toFixed(…)` — the pattern the Safety card used. */
const OPEN_CODED_DROP = '[Dd]rop[A-Za-z0-9_]*Pct[A-Za-z0-9_]* ?\\* ?100\\)\\.toFixed';

describe('fmtBufferPct — the room to a liquidation price', () => {
  it('⭐ BUFFER — two decimals, rounded down; at or under the line "0.00%"; a figure that isn\'t one, "—"', () => {
    // $50,000 on 1 ₿ at $100,000: liquidation at $58,139.53, 41.8604…% below — "41.86%" (BL71: two decimals, the owner's
    // word — "a more accurate reading"; one until then, BL64), never "41.87%", "41.9%" or "42%"
    // Mutation: rounded to the nearest (0.418699 → 41.87%) → red; one decimal (41.8%) → red; a whole percent → red
    expect(fmtBufferPct((100_000 - 50_000 / 0.86) / 100_000), 'BUFFER the round loan').toBe('41.86%');
    expect([0.418699, 0.4199999, 0.09999, 0.005, 0.995, 1].map(fmtBufferPct), 'BUFFER rounded down').toEqual(['41.86%', '41.99%', '9.99%', '0.50%', '99.50%', '100.00%']);
    // a drop that floating point leaves a hair under its hundredth stays on it: 1 − 0.9 is 0.09999999999999998
    // Mutation: the formatter's `+ 1e-9` gone → "9.99%" → red
    expect([1 - 0.9, 0.1, 0.07, 0.29, 0.57, 0.58].map(fmtBufferPct), 'BUFFER on its hundredth, not a hair under').toEqual(['10.00%', '10.00%', '7.00%', '29.00%', '57.00%', '58.00%']);
    expect([0, -0.2].map(fmtBufferPct), 'BUFFER at or under the line').toEqual(['0.00%', '0.00%']);
    // Mutation: a figure that isn't one printed as it comes ("Infinity%", "NaN%") → red
    expect([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN].map(fmtBufferPct), 'BUFFER not a figure').toEqual(['—', '—', '—']);
  });

  it('⭐ NEVER MORE ROOM — across every buffer from none to all, the figure printed is never above the true one, and never a hundredth below it', () => {
    let n = 0;
    for (let x = 0; x <= 1; x += 0.000137) {
      const shown = parseFloat(fmtBufferPct(x));
      expect(shown, `NEVER MORE ROOM at ${x}`).toBeLessThanOrEqual(x * 100 + 1e-9);
      // Mutation: one decimal again (up to a tenth under) → red
      expect(x * 100 - shown, `NEVER MORE ROOM within a hundredth at ${x}`).toBeLessThan(0.01 + 1e-9);
      n++;
    }
    expect(n, 'NEVER MORE ROOM premise: the sweep ran').toBeGreaterThan(7_000);
  });

  it('⭐ ONE FORMATTER — the Engine\'s buffer is this one; the Safety card prints its three lines through it, in the Engine\'s word; no component formats a drop by hand', () => {
    for (let x = -0.1; x <= 1.1; x += 0.0137) expect(bufferPctText(x), `ONE FORMATTER the Engine's at ${x}`).toBe(fmtBufferPct(x));
    expect(bufferPctText(Number.NaN), 'ONE FORMATTER the Engine\'s, not a figure').toBe('—');
    // Mutation: the Coinbase line back on "42% drop away" → red; Strike's left behind in the old words → red
    expect(SAFETY, 'ONE FORMATTER Coinbase\'s line').toContain('· {fmtBufferPct(liqDropPct)} buffer · {fmtUSDCents(accruedBalance)} balance</span>');
    expect(SAFETY, 'ONE FORMATTER Coinbase\'s headline, open').toContain('a <b>{fmtBufferPct(liqDropPct)} buffer</b> to the {fmtUSDCents(activeLiqPrice)} liquidation price');
    expect(SAFETY, 'ONE FORMATTER Strike\'s line, which mirrors Coinbase\'s').toContain('· {fmtBufferPct(strikeDropPct)} buffer · {fmtUSDCents(advisorActualBlocBalance)} balance</span>');
    expect(SAFETY, 'ONE FORMATTER the old words gone from the card').not.toMatch(/drop away|% drop<|drop to liquidation is/);
    // the card's own stale-price warning speaks of the same figure, so in the same word. Mutation: "BTC drop to liquidation is smaller" → red
    expect(SAFETY, 'ONE FORMATTER the stale-price warning, in the card\'s word').toContain('liq price may be low — the buffer is smaller than shown');
    const hits = execSync(`grep -rnE "${OPEN_CODED_DROP}" src/components/ || true`, { cwd: process.cwd(), encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    expect(hits, `ONE FORMATTER a drop formatted by hand:\n${hits.join('\n')}`).toEqual([]);
    // the guard's pattern catches what the card had, and not another percent
    const re = new RegExp(OPEN_CODED_DROP);
    expect(['(liqDropPct * 100).toFixed(0)', '(strikeDropPct*100).toFixed(1)', '(dropPct * 100).toFixed(0)'].map((l) => re.test(l)), 'ONE FORMATTER premise: the pattern').toEqual([true, true, true]);
    expect(re.test('(someTotal * 100).toFixed(0)'), 'ONE FORMATTER premise: not another percent').toBe(false);
  });
});
