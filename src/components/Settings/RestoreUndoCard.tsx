import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { undoPutsBack } from '../../lib/backup/restorePlan';
import { undoOffer, undoneLine } from './restoreView';
import styles from './RestoreUndoCard.module.css';

// Restore (BL74, call 1) — the Undo, wherever a restore can be seen: the Restore screen's last step and Settings ›
// Backup (`dated` — it says when, and can be dismissed). Shown while the store holds a record (`restoreUndo`); after the
// tap it says what went back. The Undo is the SETTINGS' (lib/backup/restorePlan's R5): the offer says the entries stay.

function fmtWhen(ms: number): string {
  return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function RestoreUndoCard({ dated = false }: { dated?: boolean }) {
  // A record made under another key is another plan's: never offered (the store's undoRestore drops it unused).
  const record = useStore((s) => (s.restoreUndo && s.restoreUndo.pubkey === s.nostrPubkey ? s.restoreUndo : null));
  // What would go back as things stand (Batch 3): the journal can have come to set a balance since. Nothing would: nothing is offered.
  const back = useStore((s) => (record ? undoPutsBack(s, record) : 0));
  const [undone, setUndone] = useState<string | null>(null);

  if (undone) return <p className={styles.done} data-testid="restore-undone">{undone}</p>;
  if (!record || back === 0) return null;
  return (
    <div className={styles.card} data-testid="restore-undo">
      <p className={styles.text}>{undoOffer(back, dated ? fmtWhen(record.at) : undefined)}</p>
      <div className={styles.actions}>
        <button className={styles.undo} onClick={() => setUndone(undoneLine(useStore.getState().undoRestore()))}>Undo settings change</button>
        {dated && <button className={styles.dismiss} onClick={() => useStore.getState().dismissRestoreUndo()}>Dismiss</button>}
      </div>
    </div>
  );
}
