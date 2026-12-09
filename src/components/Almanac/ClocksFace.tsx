import { useState } from 'react';
import HalvingClock from './HalvingClock';
import CycleClock from './CycleClock';
import { CLOCKS, CLOCKS_OPEN_ON, CLOCKS_SWITCH_LABEL, type ClockKey } from './clocksView';
import styles from './ClocksFace.module.css';

/**
 * Almanac — the Clocks (BL63, option A): one face for the two clocks, a Halving · Cycle switch at its top. Under it the
 * clock chosen, drawn by its own component exactly as before — no figure or word of either moves. The Cycle Clock's
 * "Open Halving Clock →" turns the switch, as it opened the other face before. The face opens on the Halving Clock
 * (`clocksView`), then on the clock last shown in this session — in memory only, as the hub's last open face is
 * (`AlmanacView`'s `lastOpenFace`), but ONE for the page where the hub's is one a lens: nothing persisted, nothing
 * synced, a reload forgets it.
 *
 * Only the clock shown mounts, so the Cycle Clock's one-second ticker runs only while it is on screen — as when it was
 * a face of its own.
 */
export interface ClocksFaceProps {
  height: number;
  mode: 'live' | 'estimated';
}

/** The clock last shown in this session: the face reopens on it. In memory only. */
let lastClock: ClockKey = CLOCKS_OPEN_ON;

export default function ClocksFace({ height, mode }: ClocksFaceProps) {
  const [clock, setClockState] = useState<ClockKey>(lastClock);
  const setClock = (c: ClockKey): void => { lastClock = c; setClockState(c); };
  return (
    <>
      <div className={styles.switch} role="tablist" aria-label={CLOCKS_SWITCH_LABEL}>
        {CLOCKS.map((c) => (
          <button
            key={c.key}
            type="button"
            role="tab"
            aria-selected={clock === c.key}
            className={clock === c.key ? `${styles.tab} ${styles.tabOn}` : styles.tab}
            onClick={() => setClock(c.key)}
          >
            {c.name}
          </button>
        ))}
      </div>
      {clock === 'halving'
        ? <HalvingClock height={height} mode={mode} />
        : <CycleClock height={height} mode={mode} onSwitchToHalving={() => setClock('halving')} />}
    </>
  );
}
