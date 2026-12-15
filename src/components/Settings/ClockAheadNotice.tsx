// 5d (m3; spec `pbloc-spec-sync-leftovers-v1`) — Settings › SYNC: the newest change this device has seen is stamped well
// ahead of its own clock (`lib/nostr/clockAhead.ts`), in plain words — whose clock it may be, what it does, how it ends.
// Renders nothing while the stamps are level with the clock. Its own minute clock, so the words go when the clock passes
// the stamp, with Settings still open.
import { useStore } from '../../store/useStore';
import { useNow } from '../../hooks/useClock';
import { clockAheadSeconds, clockAheadWords, CLOCK_AHEAD_TITLE } from '../../lib/nostr/clockAhead';
import styles from './SettingsMain.module.css';

export function ClockAheadNotice() {
  const plan = useStore((s) => s.lastPlanEventsSyncAt);
  const records = useStore((s) => s.lastRecordsSyncAt);
  const prefs = useStore((s) => s.lastPrefsSyncAt);
  const now = useNow(60_000);
  const words = clockAheadWords(clockAheadSeconds([plan, records, prefs], now));
  if (!words) return null;
  return (
    <div className={styles.syncWarn} role="status">
      <span className={styles.syncWarnTitle}>{CLOCK_AHEAD_TITLE}</span>
      <span className={styles.syncWarnBody}>{words}</span>
    </div>
  );
}
