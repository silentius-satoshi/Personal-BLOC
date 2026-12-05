import type { CSSProperties } from 'react';
import { ENGINE_FONT } from './enginePalette';

/**
 * The Engine page's theme (BL68, amended 2026-11-26) — the owner's v2 prototype's own palette and type
 * (`personal-bloc-engine-prototype-v2.html`'s `:root`), in place of the app's, on the Engine page and the owner's header
 * alone. The SECOND of the Engine's two files that write a colour: the machine's paint (`enginePalette.ts`) is the
 * machine's materials; this is the page's theme.
 *
 * It sets the app's own token names to v2's values on the element it is put on (`style={ENGINE_THEME}`), so everything
 * under it — the Engine's CSS, and the canvas, which reads the tokens where it is drawn (`EngineCanvas`'s `readTones`) —
 * is painted in v2's shades, and nothing outside it changes. Two places put it on, and no other may
 * (`engineWiring.test.ts` THEME): the Engine page's root (`EnginePage`) and the owner's header (`OwnerHeader`).
 *
 * Left out on purpose:
 * - the venue marks (`--venue-coinbase`, `--venue-strike`): the owner's call (2026-11-26) — Coinbase keeps the app's
 *   colour, and the venue palette is Settings → Customization's on every page;
 * - what v2 and the app already share: the bitcoin orange (`--btc`) and the accent (`--orange`, v2's `--accent`) — the
 *   same values, inherited;
 * - v2's lime and "hot" orange: its fixed zones, which the app doesn't draw (the Dashboard's three levels decide the
 *   colour — BL68 call 1 — painted in v2's green, amber and red).
 */
export const ENGINE_THEME = {
  '--bg-app': '#0A0B0D',          // v2 --bg
  '--bg-card': '#111317',         // v2 --surface: the card the machine is drawn on
  '--surface': '#111317',
  '--surface-2': '#1A1D23',
  '--surface-3': '#242830',
  '--bg-hover': '#242830',        // v2's hover is its third surface
  '--line': 'rgba(255,255,255,0.08)',
  '--line-2': 'rgba(255,255,255,0.05)',
  '--line-3': 'rgba(255,255,255,0.14)',
  '--border': 'rgba(255,255,255,0.14)',        // v2's strongest line: the readout box's edge
  '--border-focus': 'rgba(255,255,255,0.14)',  // and a card's
  '--text-primary': '#F7F8FA',    // v2 --text
  '--text-secondary': '#D5D9E0',  // v2 --text-2
  '--text-muted': '#9AA1AD',      // v2 --muted
  '--text-faint': '#7F8794',      // v2 --faint
  '--green': '#2FCB85',
  '--amber': '#F2A93B',
  '--red': '#F0616D',
  '--mono': 'ui-monospace, "SF Mono", Menlo, "Courier New", monospace',
  '--shade-1': 'rgba(0,0,0,0.35)',      // the open tab's lift
  '--shade-2': 'rgba(0,0,0,0.4)',       // the machine card's shadow
  '--on-btc': '#1a1205',                // the ink on the bitcoin-orange mark
  '--sans': ENGINE_FONT,
  fontFamily: ENGINE_FONT,
} as CSSProperties;
