import { useEffect, useCallback } from 'react';
import { useNostr } from '@nostrify/react';
import { syncNow } from '../lib/nostr/syncNow';
import { publishViewerSnapshotNow } from '../lib/nostr/syncEngine';
import { tellAgain } from '../lib/nostr/pullGate';
import { openLiveSync, closeLiveSync } from '../lib/nostr/liveSync';
import { useStore } from '../store/useStore';
import { isBackupGateSatisfied } from '../lib/backupGate';

// iOS standalone PWAs never fire window online/offline (navigator.onLine stays true through an
// airplane-mode cycle), so an offline publish leaves a dirty flag set with nothing retrying. This
// dirty-gated backoff re-invokes triggerSync until the flags clear (successful publish). Phase 4e: the flags
// are recordsDirty, planDirty and prefsDirty (plan and prefs edits set those since 4c — settingsDirty, which the
// retry watched until 4e, had not been set by any edit since 4c, so an offline plan edit had no retry).
export const RETRY_DELAYS_MS = [5000, 10000, 20000, 40000, 60000] as const; // cap 60s

/** The ladder itself (RETRY_DELAYS_MS, then every 60 s), shared with the viewer's hook (BL96). Visible ticks call onTick() and
 *  advance the backoff; hidden ticks skip the call and keep the chain alive at the current delay (iOS freezes timers when hidden
 *  anyway). Returns a cleanup that cancels the pending tick. */
export function retryLadder(deps: { isVisible: () => boolean; onTick: () => void }): () => void {
  let idx = 0;
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    timer = setTimeout(() => {
      if (deps.isVisible()) {
        deps.onTick();
        idx = Math.min(idx + 1, RETRY_DELAYS_MS.length - 1); // advance only after a real attempt
      }
      schedule();
    }, RETRY_DELAYS_MS[idx]);
  };
  schedule();
  return () => clearTimeout(timer);
}

/**
 * The owner's retry chain (retryLadder). Returns a cleanup that cancels the pending tick.
 * No-op (cleanup is a no-op) unless dirty && live && !viewerMode && backupGateOk && authenticated. Phase 4e: a
 * locked local-key device (LocalUnlockGate up, isAuthenticated false) runs no chain — a tick would reach
 * restoreSigner → Face ID with no tap, and since 4e a plan or prefs edit arms the chain too.
 */
export function scheduleDirtyRetry(
  args: { dirty: boolean; live: boolean; viewerMode: boolean; backupGateOk: boolean; authenticated: boolean },
  deps: { isVisible: () => boolean; onTick: () => void },
): () => void {
  if (!args.dirty || !args.live || args.viewerMode || !args.backupGateOk || !args.authenticated) return () => {};
  return retryLadder(deps);
}

/** Phase 4e — what arms the retry: any unpublished channel (records, plan, prefs) or a pending revocation. Pure, so the
 *  predicate the hook arms with is pinned by a test, not left to a dependency list. */
export function syncDirty(f: { recordsDirty: boolean; planDirty: boolean; prefsDirty: boolean; pendingRevocations: number }): boolean {
  return f.recordsDirty || f.planDirty || f.prefsDirty || f.pendingRevocations > 0;
}

/** What a tick sends: a whole sync, or — the viewers' copies owed alone (5c: their list could not be read) — a look at the list, and the copies. A
 *  sync would read the journal too, and send all of it where the one relay that answers is behind. */
export function owedNow(f: Parameters<typeof syncDirty>[0] & { copies: boolean }): 'a sync' | 'the copies' | null {
  return syncDirty(f) ? 'a sync' : f.copies ? 'the copies' : null;
}

export function useNostrSync(opts?: { live?: boolean }) {
  const { nostr } = useNostr();
  const viewerMode = useStore((s) => s.viewerMode);   // viewer installs run NO writer sync (read-only)
  const live = (opts?.live ?? false) && !viewerMode;
  const nostrPubkey = useStore((s) => s.nostrPubkey);   // login/disconnect cycles the live sub
  const recordsDirty = useStore((s) => s.recordsDirty);
  const planDirty = useStore((s) => s.planDirty);
  const prefsDirty = useStore((s) => s.prefsDirty);
  const pendingViewerRevocations = useStore((s) => s.pendingViewerRevocations);
  const viewerCopiesOwed = useStore((s) => s.viewerCopiesOwed);
  const isAuthenticated = useStore((s) => s.isAuthenticated);   // 4e: the retry waits for the unlock (see scheduleDirtyRetry)
  // Backup gate — subscribed (not read via getState) so a verification flip RE-RUNS both effects below,
  // attaching the listeners + opening the live sub. Without the subscription the engine would stay asleep.
  const keyProvenance = useStore((s) => s.keyProvenance);
  const backupVerifiedAt = useStore((s) => s.backupVerifiedAt);
  const backupGateOk = isBackupGateSatisfied({ keyProvenance, backupVerifiedAt });

  // In viewerMode the writer sync path is OFF by construction: triggerSync no-ops (no syncNow/publish).
  // Same for a generated-but-unverified key (read live via getState, mirroring viewerMode).
  const triggerSync = useCallback(
    () => (useStore.getState().viewerMode || !isBackupGateSatisfied(useStore.getState())
      ? Promise.resolve(false)
      : syncNow(nostr)),
    [nostr],
  );
  // A tap, the app in front again, the network back: what the retry is letting rest (pullGate, toldSome) goes at once.
  const syncAtOnce = useCallback(() => { tellAgain(); return triggerSync(); }, [triggerSync]);

  useEffect(() => {
    if (viewerMode || !backupGateOk) return;   // no visibility/focus listeners → no openLiveSync, no auto syncNow
    const openLine = () => { if (live && document.visibilityState === 'visible') openLiveSync(); };   // Batch 7 — in front only: the network can come back while the app is put away, and a line keeps itself up
    const handler = () => {
      if (document.visibilityState === 'visible') {
        openLine();
        syncAtOnce();
      } else if (live) {
        closeLiveSync();
      }
    };
    // A visible desktop tab never fires visibilitychange — focus covers app/window switches.
    const onFocus = () => {
      syncAtOnce();
      openLine();   // idempotent — covers missed opens
    };
    // An OS-level network reconnect (e.g. iOS airplane-mode toggle while foregrounded) fires neither
    // visibilitychange nor focus — the tab never hides/shows and the window never loses/regains focus.
    const onOnline = () => {
      syncAtOnce();
      openLine();   // idempotent — mirrors onFocus's "covers missed opens"
    };
    openLine();
    document.addEventListener('visibilitychange', handler);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', handler);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      if (live) closeLiveSync();
    };
  }, [syncAtOnce, live, nostrPubkey, viewerMode, backupGateOk]);

  // Dirty-gated backoff retry (a self-heal for a stranded offline publish — see CLAUDE.md Sync Triggers).
  // live-only so only the app-level instance runs it (a bare SettingsMain mount must not double-publish);
  // viewerMode-off by construction. A flag transition re-runs the effect (fresh dirty → restart at 5s;
  // successful sync clears the flags → the early guard tears the chain down via the prior cleanup).
  const owed = owedNow({ recordsDirty, planDirty, prefsDirty, pendingRevocations: pendingViewerRevocations.length, copies: viewerCopiesOwed });
  useEffect(
    () =>
      scheduleDirtyRetry(
        { dirty: owed !== null, live, viewerMode, backupGateOk, authenticated: isAuthenticated },
        { isVisible: () => document.visibilityState === 'visible', onTick: () => { void (owed === 'the copies' ? publishViewerSnapshotNow() : triggerSync()); } },
      ),
    [recordsDirty, planDirty, prefsDirty, pendingViewerRevocations.length, owed, live, viewerMode, backupGateOk, isAuthenticated, triggerSync],
  );

  return { triggerSync: syncAtOnce };
}
