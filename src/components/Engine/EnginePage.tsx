import type { ReactNode } from 'react';
import { ENGINE_THEME } from './engineTheme';
import EngineFace from './EngineFace';
import styles from './EngineFace.module.css';

/**
 * The Engine page (BL67 item 2, BL68) — a page of the owner's header, in v2's look: the Engine page's theme
 * (`ENGINE_THEME` — v2's palette and system font, in place of the app's) is put on this root, so the header the page
 * holds, the Engine's CSS and its canvas, which reads the tokens where it is drawn, are all painted in v2's shades — and
 * nothing outside the page is. The machine is `EngineFace`.
 */
export default function EnginePage({ header }: { header: ReactNode }) {
  return (
    <div className={styles.page} style={ENGINE_THEME} data-engine-page="">
      <div className={styles.pageCol}>
        {header}
        <EngineFace />
      </div>
    </div>
  );
}
