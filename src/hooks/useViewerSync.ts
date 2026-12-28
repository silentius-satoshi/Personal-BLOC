import { useEffect } from 'react';
import { openViewerSync, closeViewerSync, fetchViewerSnapshot } from '../lib/nostr/viewerSync';
import { useStore } from '../store/useStore';
import { retryLadder } from './useNostrSync';

const isVisible = () => document.visibilityState === 'visible';
/** Ask for the owner's copy and hold the live line open — with the app in front only: hidden, nothing asks. */
const look = () => { if (isVisible()) { openViewerSync(); void fetchViewerSnapshot(); } };

/**
 * Viewer-side read-only sync mount — the MIRROR of useNostrSync's live wiring, but it pulls + subscribes to
 * the OWNER's snapshot. No-op unless viewerMode. Foreground-only (open on visible, close on hidden), with a
 * batch fetchViewerSnapshot on each foreground so the dashboards populate immediately. NEVER publishes.
 */
export function useViewerSync(): void {
  const viewerMode         = useStore((s) => s.viewerMode);
  const viewerWriterPubkey = useStore((s) => s.viewerWriterPubkey);   // re-provisioning re-subs
  const unanswered         = useStore((s) => s.viewerUnanswered);     // set by whichever ask ended last: this hook's, the unlock screen's, Refresh's

  useEffect(() => {
    if (!viewerMode) return;
    const handler = () => { if (isVisible()) look(); else closeViewerSync(); };
    look();
    document.addEventListener('visibilitychange', handler);
    window.addEventListener('focus', look);
    window.addEventListener('online', look);
    return () => {
      document.removeEventListener('visibilitychange', handler);
      window.removeEventListener('focus', look);
      window.removeEventListener('online', look);
      closeViewerSync();
    };
  }, [viewerMode, viewerWriterPubkey]);

  // BL96 — nobody answered: it is asked again by itself, on the owner's own ladder (5 s to 60 s), until an answer of either kind. An installed
  // iPhone app never hears `online` (useNostrSync), so the listener above alone would leave it waiting.
  useEffect(() => {
    if (!viewerMode || !unanswered) return;
    return retryLadder({ isVisible, onTick: look });
  }, [viewerMode, viewerWriterPubkey, unanswered]);
}
