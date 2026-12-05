import type { ReactNode } from 'react';
import { useStore } from '../../store/useStore';
import { isBackupGateSatisfied } from '../../lib/backupGate';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { ENGINE_THEME } from '../Engine/engineTheme';
import { COMPUTER_MQ, type OwnerPage } from './ownerPages';
import styles from './OwnerHeader.module.css';

/**
 * The owner's header (BL67 item 2, BL68) — v2's app bar on every owner page, in v2's look (`ENGINE_THEME`, the Engine
 * page's theme: v2's font and colours on the bar alone; the page under it keeps its own). The brand, then the four pages —
 * Dashboard · Engine · Journal · Almanac — and at its right end Settings, v2's sliders, carrying the backup dot (R2c-2);
 * on a computer (from 1024 px) a Full mode icon beside it. On a phone the pages take their own row, each an icon over
 * its name, as v2's do.
 *
 * In the page's flow, as v2's bar is: never `position: fixed` (EdgeBackGesture's page moves with a transform, which traps
 * a fixed child — ui.md). Owner-only by construction: AppShell draws it on the owner's pages alone — never on a viewer's
 * page or in the owner's preview of one.
 *
 * GROWTH INVARIANT (ownerPages.ts): four pages and Settings. A new tool becomes an Almanac face, never a fifth page.
 */
export interface OwnerHeaderProps {
  page: OwnerPage;
  onDashboard: () => void;
  onEngine: () => void;
  onJournal: () => void;
  onAlmanac: () => void;
  onSettings: () => void;
  onFullMode: () => void;
}

const PAGES: readonly { key: Exclude<OwnerPage, 'settings'>; name: string; icon: ReactNode }[] = [
  { key: 'dashboard', name: 'Dashboard', icon: <><path d="M3.6 13.6a7 7 0 1 1 12.8 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><path d="M10 11l3.2-3.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><circle cx="10" cy="11.2" r="1.3" fill="currentColor" /></> },
  { key: 'engine', name: 'Engine', icon: <><circle cx="10" cy="10" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.6" /><circle cx="10" cy="10" r="1.7" fill="currentColor" /><path d="M10 1.6v2.2M10 16.2v2.2M1.6 10h2.2M16.2 10h2.2M4.1 4.1l1.5 1.5M14.4 14.4l1.5 1.5M4.1 15.9l1.5-1.5M14.4 5.6l1.5-1.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></> },
  { key: 'journal', name: 'Journal', icon: <><path d="M5 2.8h9.2a1 1 0 0 1 1 1v12.4a1 1 0 0 1-1 1H5a1.6 1.6 0 0 1-1.6-1.6V4.4A1.6 1.6 0 0 1 5 2.8Z" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M7.2 6.8h5M7.2 10h5M7.2 13.2h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></> },
  { key: 'almanac', name: 'Almanac', icon: <><rect x="2.8" y="2.8" width="6" height="6" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" /><rect x="11.2" y="2.8" width="6" height="6" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" /><rect x="2.8" y="11.2" width="6" height="6" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" /><rect x="11.2" y="11.2" width="6" height="6" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" /></> },
];

export function OwnerHeader({ page, onDashboard, onEngine, onJournal, onAlmanac, onSettings, onFullMode }: OwnerHeaderProps) {
  const computer = useMediaQuery(COMPUTER_MQ);
  // R2c-2 ladder rung 1 — an amber dot on Settings while the backup gate is unsatisfied, read here so one edit badges every
  // owner page. Clears reactively when the ceremony flips backupVerifiedAt.
  const keyProvenance    = useStore((s) => s.keyProvenance);
  const backupVerifiedAt = useStore((s) => s.backupVerifiedAt);
  const settingsAlert    = !isBackupGateSatisfied({ keyProvenance, backupVerifiedAt });
  const go: Record<Exclude<OwnerPage, 'settings'>, () => void> = {
    dashboard: onDashboard, engine: onEngine, journal: onJournal, almanac: onAlmanac,
  };
  return (
    <nav className={styles.appbar} style={ENGINE_THEME} aria-label="Personal ₿LOC" data-owner-header="">
      <div className={styles.brand}>
        <span className={styles.mark} aria-hidden="true">₿</span>
        <span className={styles.name}>Personal ₿LOC</span>
      </div>
      <div className={styles.tabs} role="group" aria-label="Pages">
        {PAGES.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`${styles.tab}${page === p.key ? ` ${styles.tabOn}` : ''}`}
            onClick={go[p.key]}
            aria-label={p.name}
            aria-current={page === p.key ? 'page' : undefined}
          >
            <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">{p.icon}</svg>
            <span>{p.name}</span>
          </button>
        ))}
      </div>
      <div className={styles.tools}>
        {computer && (
          <button type="button" className={styles.iconBtn} onClick={onFullMode} aria-label="Switch to full app" title="Full mode">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <rect x="1" y="1" width="6" height="6" rx="1" fill="currentColor" opacity="0.7" />
              <rect x="9" y="1" width="6" height="6" rx="1" fill="currentColor" opacity="0.7" />
              <rect x="1" y="9" width="6" height="6" rx="1" fill="currentColor" />
              <rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" />
            </svg>
          </button>
        )}
        <span className={styles.settingsWrap}>
          <button
            type="button"
            className={`${styles.iconBtn}${page === 'settings' ? ` ${styles.iconOn}` : ''}`}
            onClick={onSettings}
            aria-label={settingsAlert ? 'Settings — save your Recovery Key' : 'Settings'}
            aria-current={page === 'settings' ? 'page' : undefined}
            title="Settings"
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="M3 5h8M15 5h2M3 10h2M9 10h8M3 15h9M16 15h1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
              <circle cx="13" cy="5" r="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="7" cy="10" r="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <circle cx="14" cy="15" r="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </button>
          {settingsAlert && <span className={styles.badgeDot} aria-hidden="true" data-backup-dot="" />}
        </span>
      </div>
    </nav>
  );
}
