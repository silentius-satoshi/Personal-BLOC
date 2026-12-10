import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { syncAge } from '../SettingsMain';

/**
 * Settings › SYNC — "Plan synced · 4m ago" keeps time while Settings stays open. The rows read the store's sync stamps,
 * which change only on a sync, so an age read off `Date.now()` as the screen drew kept the minute it first showed until
 * something else re-rendered Settings. The age is now pure (`syncAge(ts, nowMs)`) and the screen holds its own minute
 * clock (`useNow(60_000)`, the Engine's and the Emergency Console's hook, `hooks/useClock.ts`, unchanged).
 * There is no DOM harness here (as liveWiring's CLOCKS), so the wiring is read off the source. Tags: AGES, CLOCK.
 * Stamps are synthetic: unix seconds, round.
 */
const read = (p: string): string => readFileSync(join(process.cwd(), p), 'utf8');
const code = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

const TS = 1_000_000;                       // a sync stamp, unix SECONDS
const at = (secondsLater: number): number => (TS + secondsLater) * 1000;

describe('Settings › SYNC — the "synced X ago" rows keep time', () => {
  it('⭐ AGES — the same stamp reads older as the clock moves, and the age is read off the clock passed in', () => {
    // mutations: the age read off Date.now() again (nowMs ignored) → red; minutes off by one at the boundary → red
    expect(syncAge(TS, at(0)), 'AGES at the stamp').toBe('just now');
    expect(syncAge(TS, at(59)), 'AGES under a minute').toBe('just now');
    expect(syncAge(TS, at(60)), 'AGES one minute').toBe('1m ago');
    expect(syncAge(TS, at(4 * 60 + 30)), 'AGES four and a half minutes').toBe('4m ago');
    expect(syncAge(TS, at(59 * 60 + 59)), 'AGES the last minute of the hour').toBe('59m ago');
    expect(syncAge(TS, at(60 * 60)), 'AGES an hour').toBe('1h ago');
    expect(syncAge(TS, at(23 * 3600 + 59 * 60)), 'AGES under a day').toBe('23h ago');
    expect(syncAge(TS, at(2 * 86_400)), 'AGES two days').toBe('2d ago');
    expect(syncAge(null, at(60)), 'AGES never synced').toBe('never');
    expect(syncAge(0, at(60)), 'AGES a zero stamp is never').toBe('never');
    expect(syncAge(TS, at(-30)), 'AGES a stamp a little ahead of this clock').toBe('just now');
  });

  it('⭐ CLOCK — Settings re-renders the rows on its own minute clock, and reads no time as the age is worked out', () => {
    // mutations: the clock dropped (the age bound to a Date.now() read once a render) → red; syncAge back on
    // Date.now() → red (and AGES); the clock below the viewer early return → red (and the lint's rules-of-hooks)
    const src = code(read('src/components/Settings/SettingsMain.tsx'));
    expect(src, 'CLOCK the hook').toMatch(/import \{ useNow \} from '\.\.\/\.\.\/hooks\/useClock';/);
    expect(src, 'CLOCK a minute clock').toMatch(/\n {2}const now = useNow\(60_000\);\n/);
    expect(src, 'CLOCK the rows age on it').toMatch(/const relativeSync = \(ts: number \| null\): string => syncAge\(ts, now\);/);
    const fn = src.slice(src.indexOf('export function syncAge('), src.indexOf('const ALL_TABS = ['));
    expect(fn.length, 'CLOCK premise: syncAge is read').toBeGreaterThan(50);
    expect(fn, 'CLOCK no time read as it draws').not.toMatch(/Date\.now\(\)/);
    const clock = src.indexOf('const now = useNow(60_000);');
    const viewerReturn = src.indexOf('if (viewerMode) {');
    expect(clock > 0 && viewerReturn > 0, 'CLOCK premise: both found').toBe(true);
    expect(clock, 'CLOCK above the viewer early return').toBeLessThan(viewerReturn);
    // both rows read the bound age, as the PLAN SYNCED pin (bridgeRetired.test.ts) reads the plan row
    expect(src, 'CLOCK plan row').toContain('{relativeSync(lastPlanEventsSyncAt)}');
    expect(src, 'CLOCK records row').toContain('{relativeSync(lastRecordsSyncAt)}');
  });
});
