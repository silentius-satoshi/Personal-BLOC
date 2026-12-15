// The sync fixes' leftovers (5d, m3) — the sync's stamps against this device's clock: pure, and amount-free.
import { describe, it, expect } from 'vitest';
import { clockAheadSeconds, clockAheadWords, clockAheadLog, aheadFor, CLOCK_AHEAD_S } from '../clockAhead';

const NOW_MS = Date.UTC(2026, 0, 5, 9, 0, 0);   // invented
const NOW_S = NOW_MS / 1000;

describe('5d — the sync\'s stamps ahead of this device\'s clock', () => {
  it('AHEAD BY — the newest stamp against the clock, in seconds; never negative; null and junk stamps are none', () => {
    expect(clockAheadSeconds([], NOW_MS)).toBe(0);
    expect(clockAheadSeconds([null, undefined, Number.NaN], NOW_MS)).toBe(0);
    expect(clockAheadSeconds([NOW_S - 3600, NOW_S - 5], NOW_MS), 'behind the clock: 0').toBe(0);
    expect(clockAheadSeconds([NOW_S - 3600, NOW_S + 900, null, NOW_S + 120], NOW_MS), 'the newest of them').toBe(900);
    expect(clockAheadSeconds([NOW_S + 900], NOW_MS + 999), 'the clock in whole seconds').toBe(900);
  });

  it('⭐ THE LINE — under ten minutes nothing is said (a clock a few minutes off is ordinary); from ten minutes the words name both causes and how it ends', () => {
    expect(CLOCK_AHEAD_S).toBe(600);
    expect(clockAheadWords(0)).toBeNull();
    expect(clockAheadWords(599), 'one second under').toBeNull();
    const words = clockAheadWords(600)!;
    expect(words, 'at the line').toContain('about 10 minutes ahead of its clock');
    // each cause with what is true of it (v1.1): a clock set ahead — refusals, and it clears by itself; a clock behind
    // here — nothing refused, and it goes when the clock is right
    const at = (needle: string) => { const i = words.indexOf(needle); expect(i, `"${needle}" is in the words`).toBeGreaterThan(-1); return i; };
    const ahead = at('If one of them is, or was, set ahead:');
    const refuse = at('some relays may refuse changes, and the app may then ask you to reconnect');
    const until = at('until that clock is right and the real time has passed that stamp.');
    const behind = at('If this device’s clock is behind, that alone refuses nothing.');
    const clears = at('This clears by itself once every clock is right and the real time has passed that stamp.');
    const order = [ahead, refuse, until, behind, clears];
    expect(order, 'TWO CAUSES in that order: the refusals belong to the clock set ahead; one clearing sentence for both, last').toEqual(order.slice().sort((a, b) => a - b));
    expect(words.endsWith('This clears by itself once every clock is right and the real time has passed that stamp.'), 'EVERY CLOCK the last word on when it goes').toBe(true);
    expect(words, 'no clearing promised on the ahead clock alone (another device ahead AND this one behind)').not.toContain('then this clears by itself');
    expect(words, 'and a clock behind refuses nothing BY ITSELF — never "nothing is refused"').not.toContain('nothing is refused');
    expect(words, 'what to do, for both').toContain('Check that the date and time are set automatically on each of your devices');
    expect(words, 'MAY, not will: two relays that take the event keep the quorum').not.toContain('then asks you to reconnect');
    expect(words, 'no amount, no figure of the plan').not.toMatch(/\$|₿|BTC/);
  });

  it('HOW LONG — minutes, hours and days, rounded down, never "0"', () => {
    expect(aheadFor(1)).toBe('about 1 minute');
    expect(aheadFor(119)).toBe('about 1 minute');
    expect(aheadFor(59 * 60 + 59)).toBe('about 59 minutes');
    expect(aheadFor(3600)).toBe('about 1 hour');
    expect(aheadFor(47 * 3600 + 3599)).toBe('about 47 hours');
    expect(aheadFor(48 * 3600)).toBe('about 2 days');
  });

  it('THE LOG\'S LINE — a floor past the line is said with its channel; a level one is null', () => {
    expect(clockAheadLog('plan', NOW_S + 1, NOW_MS)).toBeNull();
    expect(clockAheadLog('journal', NOW_S + 599, NOW_MS)).toBeNull();
    expect(clockAheadLog('prefs', NOW_S + 7200, NOW_MS)).toBe('prefs publish stamped about 2 hours ahead of this device\'s clock — a device\'s clock is, or was, ahead, or this one\'s is behind');
  });
});
