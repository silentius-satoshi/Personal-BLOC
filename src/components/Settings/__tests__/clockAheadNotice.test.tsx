// The sync fixes' leftovers (5d, m3) — Settings › SYNC says so, in plain words, exactly while the newest sync stamp runs
// well ahead of this device's clock; and Settings mounts it beside the other two notices. Times invented.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';

// A server render reads the store's INITIAL state (useSyncExternalStore's server snapshot), so the three stamps are
// handed to the component's selectors here — the house pattern for a notice's render test (planNotLoadedNotice.test.tsx).
const held = vi.hoisted(() => ({ lastPlanEventsSyncAt: null as number | null, lastRecordsSyncAt: null as number | null, lastPrefsSyncAt: null as number | null }));
vi.mock('../../../store/useStore', () => ({ useStore: (sel: (s: typeof held) => unknown) => sel(held) }));

import { ClockAheadNotice } from '../ClockAheadNotice';

const NOW_MS = Date.UTC(2026, 0, 5, 9, 0, 0);
const NOW_S = NOW_MS / 1000;
const stamps = (plan: number | null, records: number | null, prefs: number | null) =>
  Object.assign(held, { lastPlanEventsSyncAt: plan, lastRecordsSyncAt: records, lastPrefsSyncAt: prefs });

describe('5d — Settings › SYNC: check your devices\' clocks', () => {
  afterEach(() => { vi.useRealTimers(); stamps(null, null, null); });

  it('⭐ SAYS SO — nothing while the stamps are level with the clock; the words once any of the three runs ten minutes ahead; gone when the clock passes it', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW_MS);
    stamps(null, null, null);
    expect(renderToStaticMarkup(<ClockAheadNotice />), 'never synced').toBe('');
    stamps(NOW_S - 60, NOW_S + 300, NOW_S - 3600);
    expect(renderToStaticMarkup(<ClockAheadNotice />), 'five minutes ahead: an ordinary clock').toBe('');
    for (const [plan, records, prefs] of [[NOW_S + 3 * 3600, NOW_S, NOW_S], [NOW_S, NOW_S + 3 * 3600, null], [null, NOW_S, NOW_S + 3 * 3600]] as const) {
      stamps(plan, records, prefs);
      const html = renderToStaticMarkup(<ClockAheadNotice />);
      expect(html, 'the title — an instruction: the stamps stay ahead a while after the clock that was wrong is right').toContain('⚠ Check your devices’ clocks');
      expect(html, 'never a claim about the clocks now').not.toContain('disagree');
      expect(html, 'how far').toContain('about 3 hours ahead of its clock');
      expect(html, 'a status, read out').toContain('role="status"');
      expect(html, 'not the signer\'s word').not.toContain('Re-authorize');
    }
    vi.setSystemTime(NOW_MS + 3 * 3600_000);   // the clock passes the stamp
    expect(renderToStaticMarkup(<ClockAheadNotice />), 'CLEARS by itself').toBe('');
  });

  it('⭐ MINUTE CLOCK — the notice keeps its own minute clock, so the words go when the clock passes the stamp with Settings open', () => {
    // No DOM harness here (as syncTick's CLOCK): the wiring is read off the source.
    const src = readFileSync('src/components/Settings/ClockAheadNotice.tsx', 'utf8');
    expect(src, 'the hook').toMatch(/import \{ useNow \} from '\.\.\/\.\.\/hooks\/useClock';/);
    expect(src, 'a minute clock').toMatch(/\n {2}const now = useNow\(60_000\);\n/);
    expect(src, 'and the words are worked out on it').toMatch(/clockAheadSeconds\(\[plan, records, prefs\], now\)/);
    expect(src, 'no time read as it renders').not.toMatch(/Date\.now\(|new Date\(/);
  });

  it('⭐ MOUNTED — Settings draws it in SYNC, after the other two notices and before "Sync now"', () => {
    const src = readFileSync('src/components/Settings/SettingsMain.tsx', 'utf8');
    const at = (needle: string) => { const i = src.indexOf(needle); expect(i, `${needle} is in SettingsMain`).toBeGreaterThan(-1); return i; };
    expect(src.split('<ClockAheadNotice />').length - 1, 'mounted once').toBe(1);
    expect(at('<PlanNotLoadedNotice />')).toBeLessThan(at('<ClockAheadNotice />'));
    expect(at('<ClockAheadNotice />')).toBeLessThan(at('↻ Sync now'));
  });
});
