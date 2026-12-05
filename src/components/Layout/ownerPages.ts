import type { StoreState } from '../../store/types';

/**
 * The owner's pages (BL67 item 2, BL68) — v2's header on every owner page: four pages, Dashboard · Engine · Journal ·
 * Almanac, and Settings at its right end. Pure: AppShell passes in the fields it reads.
 *
 * GROWTH INVARIANT: four pages and Settings, on every owner page. Every future tool becomes an Almanac face (the
 * face-registration pattern), never a fifth page — the Almanac is the app's hub.
 */

/** A computer: from 1024 px, the width the Almanac's dock and list already call a computer's. */
export const COMPUTER_MQ = '(min-width: 1024px)';

/** The page the header marks as the one open. */
export type OwnerPage = 'dashboard' | 'engine' | 'journal' | 'almanac' | 'settings';

/** The tab a header's Dashboard or Journal opens: the one simple mode was on — `previousTab` — unless it is one of the
 *  header's own places, which never draw the journal; then the app's first tab, 'living' (as `almanacExit`). */
export function journalTab(previousTab: StoreState['previousTab']): StoreState['previousTab'] {
  return previousTab === 'almanac' || previousTab === 'engine' ? 'living' : previousTab;
}

/** Simple mode as drawn — THE rule (BL67; one rule since v1.1, Claude Code's M1): the synced setting, or a screen under a
 *  computer's. Full mode is a computer's: a phone or a tablet upright always draws simple mode, whatever the synced setting
 *  says — read at the screen, never written. Every screen that asks which layout is drawn asks this (`useSimpleHere`), never
 *  the synced `simpleMode` alone: on a phone the synced setting is the computer's. */
export function simpleAsDrawn(s: { simpleMode: boolean; computer: boolean }): boolean {
  return s.simpleMode || !s.computer;
}
