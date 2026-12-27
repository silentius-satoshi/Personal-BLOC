import { SimplePool } from 'nostr-tools/pool';
import type { NostrSigner } from '@nostrify/nostrify';
import type { MonthlyLogEntry, DayEvent } from '../../simulation/types';
import type { ViewerSafeSafety } from '../../simulation/safetyView'; // type-only — no runtime cycle
import { withTimeout } from './timeout';
import { nostrLog, redactSensitive } from './log';
import { DEFAULT_RELAYS } from './relays';
import { guardPayload } from './syncGuard';

// Phase 4e: 'personal-bloc:settings:v1' is retired — nothing publishes or reads it (stale copies on relays are inert).
export const RECORDS_DTAG  = 'personal-bloc:records:v1';
// Phase 4c — the event-sourced plan channel + the tiny whole-object prefs channel. The lastCreatedAtByDtag
// monotonic clock (below) keys dynamically, so each new d-tag gets its own per-session counter for free.
export const PLAN_EVENTS_DTAG = 'personal-bloc:plan-events:v1';
export const PREFS_DTAG       = 'personal-bloc:prefs:v1';

// Phase 4a-inst — real byte length, NOT UTF-16 code units (String.length). eventBytes/plainBytes below
// exist to confirm the relay payload budget against NIP-44's 65,535-plaintext-BYTE ceiling, so undercounting
// non-ASCII text (viewer labels, month notes) via .length would defeat the point.
const byteLen = (s: string): number => new TextEncoder().encode(s).length;

export const FALLBACK_RELAYS = DEFAULT_RELAYS;   // unified single source (see relays.ts)

// Per-d-tag monotonic created_at clock. publishEncrypted stamps created_at at SECOND granularity, so two
// publishes of the same replaceable d-tag within one second would tie → NIP-01 tie-break (lowest id) can
// randomly keep the OLDER payload. Guaranteeing strict per-d-tag ordering makes ties impossible within a
// session (covers records/plan-events/prefs/viewer — each d-tag has its own counter, so they never interfere).
const lastCreatedAtByDtag: Record<string, number> = {};
// 5b — the id of the last event this device signed per d-tag, so the live sub can skip its own echo (a journal pull
// costs a relay query and a decrypt per page). A different device's event never has this id.
const lastEventIdByDtag: Record<string, string> = {};
export const ownLatestEventId = (dTag: string): string | undefined => lastEventIdByDtag[dTag];
/** …and the latest date it has given one, whether a relay took it or not. */
export const ownLatestAt = (dTag: string): number => lastCreatedAtByDtag[dTag] ?? 0;

export async function publishEncrypted(
  signer:  NostrSigner,
  pubkey:  string,
  dTag:    string,
  data:    unknown,
  relays:  string[] = FALLBACK_RELAYS,
  opTimeoutMs: number = 20000,
  minCreatedAt: number = 0,   // 5b — a floor: newer than every copy of this d-tag the caller has seen (a slow clock still lands)
  aheadS: number = 0,         // sharing (BL74, call 3) — dated so many seconds ahead of the clock: nothing another device is sending in that moment takes its place
): Promise<number> {
  const plaintext  = JSON.stringify(data);
  guardPayload(dTag, byteLen(plaintext));   // 5b — past NIP-44's 40,960 B step, refuse before any encrypt or sign
  if (!signer.nip44) throw new Error('signer missing NIP-44 support');
  // Dated as it begins, before the signer is asked, which can take a minute over it, or the phone be put away meanwhile (sharing, BL74): so it takes the place of
  // nothing sent since, here or elsewhere, in whatever order a signer in another app answers.
  const last       = lastCreatedAtByDtag[dTag] ?? 0;
  const createdAt  = Math.max(Math.floor(Date.now() / 1000) + aheadS, last + 1, minCreatedAt);   // per-d-tag monotonic — no same-second replaceable ties
  lastCreatedAtByDtag[dTag] = createdAt;
  const ciphertext = await withTimeout(signer.nip44.encrypt(pubkey, plaintext), opTimeoutMs, 'nip44 encrypt');

  const signed = await withTimeout(signer.signEvent({
    kind:       30078,
    created_at: createdAt,
    tags:       [['d', dTag]],
    content:    ciphertext,
  }), opTimeoutMs, 'signEvent');
  if (typeof signed.id === 'string') lastEventIdByDtag[dTag] = signed.id;

  try { return await publishSignedToRelays(signed, relays, createdAt, dTag, byteLen(plaintext)); } catch (e) {
    // Some relays take nothing from the future, or not so much of it: refused for any reason but a later one being there, it goes once more, dated half a
    // minute ahead, and then as any other. ⚠ Not where another has been begun for this address since: a tombstone, and this a copy that would go over it.
    if (!aheadS || relaysSaid(e) !== 'no' || lastCreatedAtByDtag[dTag] !== createdAt) throw e;
    lastCreatedAtByDtag[dTag] = last;
    return await publishEncrypted(signer, pubkey, dTag, data, relays, opTimeoutMs, minCreatedAt, aheadS > 30 ? 30 : 0).catch(() => { throw e; });
  }
}

// Per-relay publish instrumentation (the last 30 attempts) — DevPanel "PUBLISH ACKS". Metadata only
// (relay URLs, latencies, statuses, d-tag/kind label) — never amounts, safe for Copy Diagnostics.
export interface PublishReport {
  label:       string;            // dTag or 'kind:10002'
  createdAt:   number;            // unix seconds
  startedAt:   number;            // Date.now() ms
  perRelay:    { url: string; status: 'ack' | 'reject' | 'pending'; ms?: number; err?: string }[];
  outcome:     'ok' | 'fail';
  eventBytes?: number;            // real byte length of the signed event's JSON — wire size (Phase 4a-inst)
  plainBytes?: number;            // real byte length of the pre-encryption JSON, when applicable (Phase 4a-inst)
}
const publishReports: PublishReport[] = [];
// 5b: 30, not 10 — one journal publish can write several pages, a manifest and the v1 bridge, and would otherwise push
// the plan's and prefs' newest reports out of DevPanel's view.
const PUBLISH_REPORTS_KEPT = 30;
function pushReport(r: PublishReport): void { publishReports.push(r); if (publishReports.length > PUBLISH_REPORTS_KEPT) publishReports.shift(); }
export function getPublishReports(): readonly PublishReport[] { return publishReports; }

// nostr-tools 2.23.5 footgun: SimplePool.publish RESOLVES a connection failure as the string
// "connection failure: …" (pool.js catch → return String("connection failure: " + err)) instead of
// rejecting, so an offline publish would count as N fake acks. Normalize these to rejections before the
// quorum (see publishSignedToRelays) — an ack must mean a real relay OK frame.
export const isConnectionFailure = (reason: unknown): boolean =>
  typeof reason === 'string' && reason.startsWith('connection failure:');

/**
 * Await an ACK QUORUM over the per-relay publish promises. Resolves once `acks >= quorum`; rejects the
 * MOMENT the quorum becomes unreachable (`pubs.length - rejections < quorum`, AggregateError of the
 * rejection reasons) or on timeout. `onOutcome` fires for EVERY settle regardless of the resolve/reject
 * state (so instrumentation keeps filling after quorum is met). Pure — the caller passes plain promises,
 * so it's node-testable without a pool.
 */
export async function awaitAckQuorum(
  pubs:      Promise<unknown>[],
  quorum:    number,
  timeoutMs: number,
  onOutcome?: (i: number, ok: boolean, err?: unknown) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (pubs.length === 0) { reject(new Error('no relays')); return; }
    let acks = 0, rejections = 0, done = false;
    const errs: unknown[] = [];
    const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('publish timeout — quorum not reached')); } }, timeoutMs);
    const finish = (fn: () => void) => { if (!done) { done = true; clearTimeout(timer); fn(); } };
    pubs.forEach((p, i) => {
      p.then(() => {
        acks++;
        onOutcome?.(i, true);
        if (acks >= quorum) finish(resolve);
      }).catch((err) => {
        rejections++;
        errs.push(err);
        onOutcome?.(i, false, err);
        if (pubs.length - rejections < quorum) finish(() => reject(new AggregateError(errs, 'quorum unreachable')));
      });
    });
  });
}

/** What the relays said of a send that failed: `newer` — one holds a copy dated later; `no` — one refused it for another reason; null — none
 *  said a thing (out of reach, or too slow). */
export function relaysSaid(e: unknown): 'newer' | 'no' | null {
  const said = e instanceof AggregateError ? e.errors.map(String).filter((x) => !/connection|timed out/i.test(x)) : [];
  return said.some((x) => /replaced|newer/i.test(x)) ? 'newer' : said.length ? 'no' : null;
}

// Shared publish-and-await-ack tail: resolve once an ACK QUORUM of min(2, pubs.length) confirms (was
// first-ack — a single lying/dying relay could clear the dirty flags; device-confirmed Jul 2026). Rejects
// on quorum-unreachable or 12s timeout; closes the pool after all settle. Records a PublishReport per
// attempt (perRelay filled via onOutcome). Consumed by publishEncrypted (kind-30078) AND
// publishRelayListNip65 (plain kind-10002) — both inherit the quorum. The pubs are normalized so a
// nostr-tools "connection failure: …" STRING RESOLUTION (offline; see isConnectionFailure) becomes a
// rejection before the quorum — an ack counts only a genuine relay OK frame.
function publishSignedToRelays(
  signed:      Parameters<SimplePool['publish']>[1],
  relays:      string[],
  createdAt:   number,
  label:       string,
  plainBytes?: number,
): Promise<number> {
  const pool = new SimplePool();
  const startedAt = Date.now();
  const pubs = pool.publish(relays, signed).map((p) =>       // Promise[] (one per relay)
    p.then((reason) => {
      if (isConnectionFailure(reason)) throw new Error(String(reason));   // an ack must be a real OK frame, not an offline connection-failure string
      return reason;
    }));
  Promise.allSettled(pubs).finally(() => pool.close(relays)); // close after all settle; do NOT block the return
  const quorum = Math.min(2, pubs.length);                    // pubs.length === relays.length normally; using pubs guards the URL-dedup case (quorum can never exceed the actual publish attempts)
  const perRelay: PublishReport['perRelay'] = relays.map((url) => ({ url, status: 'pending' }));
  const eventBytes = byteLen(JSON.stringify(signed));
  const report: PublishReport = { label, createdAt, startedAt, perRelay, outcome: 'fail', eventBytes, ...(plainBytes !== undefined ? { plainBytes } : {}) };
  pushReport(report);   // add to ring now; mutate in place as outcomes arrive
  const onOutcome = (i: number, ok: boolean, err?: unknown) => {
    perRelay[i] = {
      url: relays[i], status: ok ? 'ack' : 'reject', ms: Date.now() - startedAt,
       ...(err !== undefined ? { err: redactSensitive(err instanceof Error ? err.message : String(err)) } : {}),
    };
  };
  return awaitAckQuorum(pubs, quorum, 12000, onOutcome).then(() => {
    report.outcome = 'ok';
    const rejected = perRelay.filter((r) => r.status === 'reject');
    if (rejected.length) nostrLog('warn', `publish ${label}: quorum met but ${rejected.length} relay(s) rejected: ${rejected.map((r) => r.url).join(', ')}`);
    return createdAt;
  }).catch((err) => { report.outcome = 'fail'; throw err; });
}

/**
 * Publish a PLAIN (unencrypted) NIP-65 relay list — kind 10002, flat `r` tags (no read/write markers, both implied).
 * MUST NOT route through publishEncrypted / signer.nip44 — kind 10002 is public and must stay readable by other
 * clients. `_pubkey` is kept for signature parity (signer.signEvent needs no pubkey). `publishTo` lets the caller
 * also hit well-known relays for reach even after the user removes everything; defaults to `relays`.
 */
export async function publishRelayListNip65(
  signer:      NostrSigner,
  _pubkey:     string,
  relays:      string[],
  publishTo:   string[] = relays,
  opTimeoutMs: number = 20000,
): Promise<number> {
  const createdAt = Math.floor(Date.now() / 1000);
  const signed = await withTimeout(signer.signEvent({
    kind:       10002,
    created_at: createdAt,
    content:    '',
    tags:       relays.map((url) => ['r', url]),   // flat — no read/write markers
  }), opTimeoutMs, 'signEvent');
  return publishSignedToRelays(signed, publishTo, createdAt, 'kind:10002');
}

// Records payload schema v2 — same d-tag; the replaceable event's next publish supersedes old payloads.
// Readers must also accept the legacy v1 bare MonthlyLogEntry[] array.
// P3: the daily journal (dayLog) + its deletion tombstones ride the SAME records event (required —
// publishRecordsNow always sends them; pre-P3 readers default them to []/{}).
export type RecordsPayload = {
  entries:         MonthlyLogEntry[];
  deletions:       Record<number, number>;
  dayLog:          DayEvent[];
  dayLogDeletions: Record<string, number>;
};

export async function publishRecords(
  signer:  NostrSigner,
  pubkey:  string,
  payload: RecordsPayload,
  relays?: string[],
  opTimeoutMs?: number,
  minCreatedAt?: number,   // 5b — see publishEncrypted
): Promise<number> {
  return publishEncrypted(signer, pubkey, RECORDS_DTAG, payload, relays, opTimeoutMs, minCreatedAt);
}

// Viewer access — ONE combined snapshot sealed to a configured viewer's pubkey (Option B: includes live
// Strike balances). The owner's device NIP-44-encrypts to the viewer's pubkey; only that viewer can decrypt.
// Fire-and-forget at the publish layer — the caller (publishViewerSnapshotNow) owns gating + log-only failure.
//
// Multi-viewer M2: addressing is PER-VIEWER (kind-30078 is one live event per author+d-tag, so N viewers on
// one d-tag would overwrite each other). Each viewer gets `personal-bloc:viewer:v2:<pubkeyHex>`. CLEAN-CUT —
// the v1 d-tag is deleted (no transitional read); after deploy the owner rotates + re-provisions the viewer.
export const viewerDTag = (pubkeyHex: string) => `personal-bloc:viewer:v2:${pubkeyHex}`;

// V2 — MODE-SHAPED. Every field optional so a SAFE payload (health only) and a TRUSTED payload (today's
// full data) are the same type, and old (pre-V2) events without privacyMode still typecheck + read as
// trusted. A SAFE payload carries ONLY the common + safe keys — no settings/records/strike/cbCollateralBtc/
// strikeCollateralBtc exist in it by construction (the privacy audit is Object.keys). A TRUSTED payload adds today's block.
export interface ViewerSnapshot {
  // common (v2)
  snapshotVersion?: number;              // 2
  privacyMode?: 'safe' | 'trusted';      // ABSENT → treat as trusted (old events / compat)
  asOf?: number;                         // owner publish time (ms)
  revoked?: boolean;                     // tombstone — checked FIRST, mode-agnostic; the viewer wipes + exits
  // SAFE branch (nothing absolute — ratios/config/public price)
  hasCbLoan?: boolean;
  btcPriceAtSnapshot?: number;           // public market data
  thresholds?: { strikeLiqLtv: number; cbLtvTriggerPct: number; cbLiqFrac: number; cbLimitAtSupport?: number };   // + the plan's Coinbase limit at support (Run 4, D9)
  safety?: ViewerSafeSafety;
  // TRUSTED branch (today's payload — now optional)
  settings?: Record<string, unknown>;
  records?:  { entries: unknown[]; deletions: Record<number, number> };
  strike?:   { usd: number | null; btcAvail: number | null; rate: number | null };
  cbCollateralBtc?: number;   // P3 (BUG2) — the derived CB-collateral scalar; the viewer raw-sets it (never gets the dayLog journal)
  strikeCollateralBtc?: number;   // C-P4 (BUG2 mirror) — the derived reading-anchored Strike-collateral scalar; the viewer raw-sets it (never gets the dayLog journal)
  coldStorageBtc?: number;        // the derived LIVE cold total (anchor + cold journal moves); the viewer raw-sets it — its dayLog is []
  strikeLastDepositISO?: string | null;   // Run 2 (D9) — the latest logged Strike deposit's date; the viewer reads the 60-day hold from it
  coldMovedByMonth?: Record<string, number>;   // BL48 (V2 A) — the owner's net ₿ into cold per strategy month (JSON's string keys); the viewer raw-sets it as viewerColdMovedByMonth — its dayLog is []
}

export async function publishViewerSnapshot(
  writerSigner: NostrSigner,
  viewerPubkey: string,
  payload:      ViewerSnapshot,
  relays?:      string[],
  opTimeoutMs?: number,
  aheadS?: number,         // see publishEncrypted
): Promise<number> {
  // M2 — per-viewer d-tag (a pure function of the target pubkey); covers both snapshots + revocation tombstones.
  return publishEncrypted(writerSigner, viewerPubkey, viewerDTag(viewerPubkey), payload, relays, opTimeoutMs, undefined, aheadS);
}
