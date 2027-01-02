// Foreground-only live relay subscription — module singleton.
// Durable state, ephemeral connections: the sub is disposable (opened on visible, torn down on
// hidden; in between liveLine.ts keeps it up — Batch 7).
// It is a TRANSPORT only — a plan or prefs event goes through applyRemoteEvent, same as the batch pull; a journal event
// (5b: the manifest, or a pre-5b app's records:v1) schedules the journal pull, which reads the journal as one unit.

import { useStore } from '../../store/useStore';
import { applyRemoteEvent, planTaken, scheduleJournalPull, type RemoteEvent } from './sync';
import { signerOpTimeout } from './timeout';
import { RECORDS_DTAG, PLAN_EVENTS_DTAG, PREFS_DTAG, ownLatestEventId } from './publish';
import { JOURNAL_MANIFEST_DTAG } from './journalPages';
import { journalKnown } from './journalState';
import { keepLine, type LiveLine } from './liveLine';
import { nostrLog } from './log';
import { isBackupGateSatisfied } from '../backupGate';

let line: LiveLine | null = null;
const applied = new Set<string>();   // the plan's and the preferences' events taken in here: a line opened afresh is sent the last ones again

async function handleLiveEvent(event: RemoteEvent): Promise<void> {
  const s = useStore.getState();
  // Don't ring a dead phone: while the reconnect affordance is up, skip decrypt attempts —
  // the post-re-auth batch sync catches up.
  if (!s.nostrSigner?.nip44 || !s.nostrPubkey || s.nostrReconnectNeeded) return;
  const dTag = event.tags.find(([t]) => t === 'd')?.[1];
  if (dTag === RECORDS_DTAG || dTag === JOURNAL_MANIFEST_DTAG) {
    // 5b — the manifest is published after the pages, so its arrival means the pages are there. This device's own
    // echo (the id it just signed) changes nothing and is skipped — a pull costs a query and a decrypt per page.
    // Nor one already merged in here (Batch 7).
    if (!event.id || (event.id !== ownLatestEventId(dTag) && !journalKnown(s.nostrPubkey).taken.has(event.id))) scheduleJournalPull();
    return;
  }
  if (event.id && (applied.has(event.id) || planTaken(event.id))) return;
  const ok = await applyRemoteEvent(s.nostrSigner, s.nostrPubkey, event, signerOpTimeout(s.nostrSigningMethod));
  if (!ok) useStore.getState().setNostrReconnectNeeded(true);
  else if (event.id) applied.add(event.id);
}

export function openLiveSync(): void {
  if (line) { line.again(); return; }   // singleton, idempotent
  const { nostrPubkey, nostrRelays, keyProvenance, backupVerifiedAt } = useStore.getState();
  // Backup gate: a generated-but-unverified key opens no subscription (the engine is silent end to end).
  if (!nostrPubkey || !nostrRelays.length || !isBackupGateSatisfied({ keyProvenance, backupVerifiedAt })) return;
  // Self-echo no-ops naturally (plan-events echo unions to identity; prefs echo fails the watermark) or is skipped by
  // id (5b: the journal's manifest and records:v1).
  // EOSE ignored: the batch path owns history. The journal's pages are not subscribed: the manifest lists them, and the
  // pull fetches the ones that changed.
  line = keepLine(
    nostrRelays,
    { kinds: [30078], authors: [nostrPubkey], '#d': [RECORDS_DTAG, JOURNAL_MANIFEST_DTAG, PLAN_EVENTS_DTAG, PREFS_DTAG] },
    (event) => { void handleLiveEvent(event); },
    'live',
  );
  nostrLog('info', `live sub open (${nostrRelays.length} relays)`);
}

export function closeLiveSync(): void {
  if (!line) return;
  line.close();
  line = null;
  nostrLog('info', 'live sub closed');
}
