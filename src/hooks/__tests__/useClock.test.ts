import { describe, it, expect, vi } from 'vitest';

vi.mock('react', async (actual) => (await import('./reactByHand')).byHand(await actual()));

import { msToNextLocalDay, useLocalDay } from '../useClock';
import { mount } from './reactByHand';

/**
 * BL64 v1.1 — the frame's day clock wakes a second after the next local midnight: msToNextLocalDay, pure (the hooks
 * themselves are pinned in liveWiring's CLOCKS and driven in e2e/livePrice.spec.ts's DAY and CONSOLE CLOCK). Synthetic
 * dates, in the machine's own time zone.
 */
describe('useClock — msToNextLocalDay', () => {
  it('⭐ MIDNIGHT — from any moment of a day, it lands on the next local midnight', () => {
    // mutations: a fixed 24 h → red; today's midnight (already past) → red
    expect(msToNextLocalDay(new Date(2026, 9, 12, 23, 59, 30).getTime()), 'MIDNIGHT half a minute').toBe(30_000);
    expect(msToNextLocalDay(new Date(2026, 9, 12, 23, 59, 59, 999).getTime()), 'MIDNIGHT a millisecond').toBe(1);
    for (const at of [
      new Date(2026, 9, 12, 0, 0, 0), new Date(2026, 9, 12, 12, 34, 56, 789), new Date(2026, 0, 31, 18, 0), new Date(2026, 11, 31, 23, 0),
    ]) {
      const ms = msToNextLocalDay(at.getTime());
      const next = new Date(at.getTime() + ms);
      expect(ms, `MIDNIGHT ahead, from ${at.toString()}`).toBeGreaterThan(0);
      expect([next.getHours(), next.getMinutes(), next.getSeconds(), next.getMilliseconds()], `MIDNIGHT on the hour, from ${at.toString()}`)
        .toEqual([0, 0, 0, 0]);
      expect(next.getTime(), `MIDNIGHT the next day, from ${at.toString()}`)
        .toBe(new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1).getTime());
    }
  });
});

describe('useClock — the frame\'s day', () => {
  it('⭐ DAY AFTER SLEEP — BL96: a phone asleep over midnight: its timers stood still, and nothing says it was shown. The day is read within 20 s of waking; the same day, read all evening, draws nothing; and awake it still turns a second after midnight', async () => {
    // mutations: the day read by the midnight timer and the show signals alone → red: yesterday's "Today" for hours; a timestamp kept, not the day → red
    vi.useFakeTimers(); vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false })); vi.stubGlobal('window', new EventTarget());
    vi.setSystemTime(new Date(2026, 9, 12, 22, 0)); const day = mount(() => useLocalDay());
    await vi.advanceTimersByTimeAsync(3600_000); expect([day.now(), day.draws], 'DAY AFTER SLEEP the evening').toEqual(['2026-10-12', 1]);
    vi.setSystemTime(new Date(2026, 9, 13, 7, 0)); await vi.advanceTimersByTimeAsync(20_000);
    expect([day.now(), day.draws], 'DAY AFTER SLEEP').toEqual(['2026-10-13', 2]); day.unmount();
    vi.setSystemTime(new Date(2026, 9, 13, 23, 59, 50)); const awake = mount(() => useLocalDay()); await vi.advanceTimersByTimeAsync(11_000);
    expect(awake.now(), 'DAY AFTER SLEEP awake').toBe('2026-10-14'); awake.unmount(); expect(vi.getTimerCount(), 'DAY AFTER SLEEP nothing left running').toBe(0);
    vi.useRealTimers(); vi.unstubAllGlobals();
  });
});
