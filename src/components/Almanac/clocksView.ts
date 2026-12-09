/**
 * The Clocks (BL63, option A — the owner's pick): the Halving Clock and the Cycle Clock are one face of the Almanac, with
 * a Halving · Cycle switch at its top. Pure: which clocks, in which order, and which one the face opens on. Each clock
 * is drawn as it was — its figures and words unchanged (BL63's kill criterion).
 */
export type ClockKey = 'halving' | 'cycle';

/** The switch, in order: the grid's old order — the Halving Clock first. */
export const CLOCKS: readonly { key: ClockKey; name: string }[] = [
  { key: 'halving', name: 'Halving' },
  { key: 'cycle', name: 'Cycle' },
];

/** The face opens on the Halving Clock — the countdown that can be checked, the hub's first clock before; then on the
 *  clock last shown in this session (`ClocksFace` keeps it in memory: no store, and a reload opens on Halving again). */
export const CLOCKS_OPEN_ON: ClockKey = 'halving';

/** The switch's name, for a screen reader. */
export const CLOCKS_SWITCH_LABEL = 'Clock';
