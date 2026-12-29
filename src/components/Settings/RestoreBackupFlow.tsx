import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../../store/useStore';
import { validatePlanBackup, type ImportSummary } from '../../lib/backup/validatePlanBackup';
import type { PlanBackup } from '../../lib/backup/exportPlan';
import { planRestore, type RestoreCounts } from '../../lib/backup/restorePlan';
import { isBackupGateSatisfied } from '../../lib/backupGate';
import { previewLines, previewWarnings, newPlanLine, undoPromise, doneLine, doneNote, balancesLine, refusedLine, bringBackLabel, failedLine } from './restoreView';
import { Toggle } from '../ui/Toggle';
import { RestoreUndoCard } from './RestoreUndoCard';
import styles from './RestoreBackupFlow.module.css';

// Plan Import/Restore — a self-contained ceremony-style overlay (owns the screen so no back-chain/edge-swipe escapes
// mid-restore). ⚠ Rendered through a PORTAL to document.body (v1.5): Settings sits inside EdgeBackGesture's `.page`,
// whose `will-change: transform` frames a `position: fixed` child and whose swipe zone lies above it — inline, the
// box lost its top 22 px at 320×568, and two left-edge swipes closed the restore without a word (Claude Code's run of
// v1.4, measured). The pattern of MonthlyLogOverlay, DraggableSheet and Snackbar. Owner-only by construction: mounted only from the SettingsMain Backup
// subpage, which is behind !viewerMode. pick → validate → preview+confirm → atomic apply → done (+ the Undo).
// Restore (BL74, call 1): the preview is `planRestore`'s counts on this device as it is when the file is read — what
// comes back, that nothing is removed, how many settings change — and the apply runs the same function at the tap; the
// last step shows what the apply returned. Every word about the counts is `restoreView.ts`'s; kept to a few plain lines
// on the owner's word (2026-12-15). One choice, only where the backup holds entries this journal has deleted: "Bring
// them back too" ("it", for one), off unless asked (BL75). A restore that would lose anything this device holds is refused, at the
// file's read and again at the tap.

type Step = 'pick' | 'validating' | 'summary' | 'applying' | 'done' | 'error';

const MAX_FILE_BYTES = 10 * 1024 * 1024;   // 10 MB — reject before parse

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function RestoreBackupFlow({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>('pick');
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [preview, setPreview] = useState<RestoreCounts | null>(null);   // what the restore WOULD do, at the file's read
  const [applied, setApplied] = useState<RestoreCounts | null>(null);   // what it DID
  const [bringBack, setBringBack] = useState(false);                    // BL75 — the one choice; off unless asked
  const syncs = useStore((s) => s.isAuthenticated && isBackupGateSatisfied(s));   // a pull runs here, so another device's balance can come (`balancesLine`)
  const undoWaits = useStore((s) => s.restoreUndo !== null);
  const undone = applied?.undoable === true && !undoWaits;              // the balances are no longer the backup's to check
  const backupRef = useRef<PlanBackup | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const fail = (message: string) => { setError(message); setStep('error'); };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';   // reset so re-picking the same file re-fires onChange
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) { fail('That file is too large to be a plan backup.'); return; }
    setStep('validating');
    const reader = new FileReader();
    reader.onload = () => {
      let parsed: unknown;
      try { parsed = JSON.parse(String(reader.result)); }
      catch { fail('This file isn’t valid JSON — it may be corrupted.'); return; }
      const result = validatePlanBackup(parsed);
      if (!result.ok) { fail(result.reason.message); return; }
      let counts: RestoreCounts;
      // An error the checks did not foresee says so, in plain words — never a "Checking…" that never ends (as on main)
      try { counts = planRestore(useStore.getState(), result.backup).counts; }
      catch { fail('This backup can’t be read. Nothing was changed.'); return; }
      const refused = refusedLine(counts);
      if (refused) { fail(refused); return; }   // unreadable, or it would lose something this device holds: never offered
      backupRef.current = result.backup;
      setSummary(result.summary);
      setPreview(counts);
      setBringBack(false);
      setStep('summary');
    };
    reader.onerror = () => fail('Couldn’t read that file.');
    reader.readAsText(file);
  };

  const doApply = () => {
    const backup = backupRef.current;
    if (!backup) return;
    setStep('applying');
    // yield a frame so "Restoring…" paints before the synchronous atomic setState
    setTimeout(() => {
      let counts: RestoreCounts;
      // …nor a "Restoring…" that never ends: before the commit nothing was written, after it the restore only added
      try { counts = useStore.getState().applyPlanBackup(backup, { bringBack }); }
      catch { fail(failedLine); return; }
      const refused = refusedLine(counts);   // the journal changed since the preview, and the restore would now lose something
      if (refused) { fail(refused); return; }
      setApplied(counts);
      setStep('done');
    }, 30);
  };

  return createPortal(
    <div className={styles.overlay}>
      <div className={styles.modal} role="dialog" aria-modal="true">
        {step !== 'done' && <div className={styles.brandRing}>↺</div>}

        {step === 'pick' && (
          <>
            <h2 className={styles.title}>Restore from backup</h2>
            <p className={styles.body}>
              Load a plan backup file you exported from Personal ₿LOC. We’ll check it and show you what’s inside
              before anything changes.
            </p>
            <input
              ref={fileRef}
              className={styles.fileInput}
              type="file"
              accept="application/json,.json"
              onChange={onFileChange}
            />
            <button className={styles.primary} onClick={() => fileRef.current?.click()}>Choose backup file</button>
            <button className={styles.ghost} onClick={onClose}>Cancel</button>
          </>
        )}

        {step === 'validating' && (
          <>
            <h2 className={styles.title}>Checking backup…</h2>
            <span className={styles.spinner}>Validating the file</span>
          </>
        )}

        {step === 'summary' && summary && preview && (
          <>
            <h2 className={styles.title}>Restore this backup?</h2>
            <span className={styles.summaryDate}>Backup from {fmtDate(summary.exportedAt)}</span>
            {preview.inUse ? (
              <ul className={styles.lines}>
                {previewLines(preview, bringBack).map((line) => (
                  <li key={line.text} className={styles.line}>
                    <span className={styles.tick} aria-hidden="true">✓</span>
                    <span>
                      {line.text}
                      {line.sub && <span className={styles.lineSub}>{line.sub}</span>}
                      {line.offer && (
                        <span className={styles.offer}>
                          <Toggle value={bringBack} onChange={setBringBack} label={bringBackLabel(preview)} />
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.lead}>{newPlanLine(summary.dayEvents, summary.months)}</p>
            )}
            {previewWarnings(preview, (Date.now() - Date.parse(summary.exportedAt)) / 86_400_000).map((warning) => (
              <p key={warning} className={styles.warn}>{warning}</p>
            ))}
            {undoPromise(preview, bringBack) && <p className={styles.quiet}>{undoPromise(preview, bringBack)}</p>}
            <button className={styles.primary} onClick={doApply}>Restore this backup</button>
            <button className={styles.ghost} onClick={onClose}>Cancel</button>
          </>
        )}

        {step === 'applying' && (
          <>
            <h2 className={styles.title}>Restoring…</h2>
            <span className={styles.spinner}>Adding the backup to your plan</span>
          </>
        )}

        {step === 'done' && (
          <>
            <div className={styles.brandRing}>✓</div>
            <h2 className={styles.title}>Restored</h2>
            <p className={styles.lead} data-testid="restore-done">{applied ? doneLine(applied) : 'Your plan was restored.'}</p>
            {applied && summary && !undone && balancesLine(applied, summary.exportedAt, syncs) && (
              <p className={styles.warn} data-testid="restore-balances">{balancesLine(applied, summary.exportedAt, syncs)}</p>
            )}
            {applied && doneNote(applied) && <p className={styles.warn}>{doneNote(applied)}</p>}
            <RestoreUndoCard />
            <button className={styles.primary} onClick={onClose}>Done</button>
          </>
        )}

        {step === 'error' && (
          <>
            <h2 className={styles.title}>Can’t restore this file</h2>
            <p className={styles.error}>{error}</p>
            <button className={styles.primary} onClick={() => { setError(''); setStep('pick'); }}>Try another file</button>
            <button className={styles.ghost} onClick={onClose}>Cancel</button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
