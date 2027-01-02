// Batch 7a (BL105; spec `pbloc-spec-batch-7a-v1`, rule 7) — the line that says a month of the journal isn't all here yet: its words, who sees it, and
// where. Which months it names is `journalReadFirst.test.ts`'s (IS SAID, ONLY WHERE SOMETHING IS LACKING); on screen, `e2e/journalArrives.spec.ts`. The
// store is mocked, a selector over a plain object, as beside it (no DOM harness).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

const mock = vi.hoisted(() => ({ state: { viewerMode: false } }));
vi.mock('../../../store/useStore', () => ({ useStore: (sel: (s: typeof mock.state) => unknown) => sel(mock.state) }));

import { MonthsNotIn, monthsNotInWords } from '../MonthsNotIn';
import { PreviewAsViewer } from '../../Almanac/seenAsViewer';
import { monthsNotIn, onMonthsNotIn, setMonthsNotIn } from '../../../lib/nostr/journalState';
import { UNDATED_KEY } from '../../../lib/nostr/journalPages';

afterEach(() => { mock.state.viewerMode = false; setMonthsNotIn([]); });
const ONE = "October 2026 isn't all here yet. Totals and balances may be off until it comes in.";

describe('⭐ A MONTH NOT IN IS SAID', () => {
  it('⭐ A MONTH NOT IN IS SAID: THE WORDS — one month named, two named, more counted; nothing when all are in', () => {
    // Mutations: the third month named or the second counted · "it comes" of two · the page of the entries with no date read as a month ("Invalid Date").
    expect(monthsNotInWords([]), 'THE WORDS: all in').toBeNull();
    expect(monthsNotInWords(['2026-10']), 'THE WORDS: one').toBe(ONE);
    expect(monthsNotInWords(['2026-01', '2026-12']), 'THE WORDS: two').toBe("January 2026 and December 2026 aren't all here yet. Totals and balances may be off until they come in.");
    expect(monthsNotInWords(['2026-01', '2026-02', '2026-03']), 'THE WORDS: more').toBe("3 months aren't all here yet. Totals and balances may be off until they come in.");
    expect(monthsNotInWords([UNDATED_KEY]), 'THE WORDS: the entries with no date').toBe("Part of the journal isn't all here yet. Totals and balances may be off until it comes in.");
    expect(monthsNotInWords(['2026-10', UNDATED_KEY]), 'THE WORDS: a month, and those').toBe("October 2026 and part of the journal aren't all here yet. Totals and balances may be off until they come in.");
  });

  it('⭐ A MONTH NOT IN IS SAID: ONE QUIET LINE — while a month is missing and no longer; small text, no box, no button', () => {
    // Mutations: drawn with none missing · a box round it, or a button in it · the screens not told as it changes.
    const line = () => renderToStaticMarkup(<MonthsNotIn />);
    expect(line(), 'ONE QUIET LINE: none missing').toBe('');
    let told = 0; const off = onMonthsNotIn(() => { told++; });
    setMonthsNotIn(['2026-10', '2026-10']);
    expect(line().replace(/ class="[^"]*"/, '').replace(/&#x27;/g, "'"), 'ONE QUIET LINE').toBe(`<p role="status">${ONE}</p>`);
    setMonthsNotIn(['2026-10']); expect([told, monthsNotIn()], 'ONE QUIET LINE: told once').toEqual([1, ['2026-10']]);
    setMonthsNotIn([]); expect([line(), told], 'ONE QUIET LINE: gone once it is in').toEqual(['', 2]); off();
    const css = readFileSync(join(process.cwd(), 'src/components/Entry/MonthsNotIn.module.css'), 'utf8');
    expect([css.includes('font-size: 12px'), /border|background|shadow/.test(css)], 'ONE QUIET LINE: small, no box').toEqual([true, false]);
  });

  it('⭐ A MONTH NOT IN IS SAID: THE OWNER\'S — never on a viewer\'s device, nor in "Preview as viewer"; on the Dashboard, both Journal pages and the Ledger, once each', () => {
    // Mutations: the lens not read, or `viewerMode` alone · a mount gone, or one more.
    setMonthsNotIn(['2026-10']);
    const seen = (viewerMode: boolean, preview: boolean) => { mock.state.viewerMode = viewerMode; return renderToStaticMarkup(<PreviewAsViewer.Provider value={preview}><MonthsNotIn /></PreviewAsViewer.Provider>) !== ''; };
    expect([seen(false, false), seen(true, false), seen(false, true)], "THE OWNER'S: his own screens, a viewer's device, his preview").toEqual([true, false, false]);
    const dir = join(process.cwd(), 'src/components');
    const mounts = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.tsx') && !f.includes('__tests__'))
      .flatMap((f) => (readFileSync(join(dir, f), 'utf8').match(/<MonthsNotIn \/>/g) ?? []).map(() => f)).sort();
    expect(mounts, "THE OWNER'S: where").toEqual(['Almanac/LedgerFace.tsx', 'Daily/DailyModeView.tsx', 'Layout/AppShell.tsx', 'SimpleMode/SimpleModeView.tsx']);
    expect(readFileSync(join(dir, 'Layout/AppShell.tsx'), 'utf8'), "THE OWNER'S: the Dashboard's notices").toContain('notice={<><NoPlanNotice /><BackupNagCard /><MonthsNotIn /></>}');
  });
});
