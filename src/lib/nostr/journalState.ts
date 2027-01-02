// 5b (spec `pbloc-spec-journal-pages-v1`) — the journal's sync state for this session, and the one lane its pulls and
// publishes run in. What this device knows the relays hold: each page's listing (item count + fingerprint), the
// manifest's fingerprint, the listed pages it could not read, and the records:v1 bridge. A publish writes only what
// differs from it; a pull resets it from what the relays returned. Module state — never persisted or synced: a reload
// (sign-out reloads) starts it empty, and it is keyed by pubkey besides. Store-free, so sync.ts and syncEngine.ts can
// both import it (sync.test mocks syncEngine, not this).
import type { ManifestPage } from './journalPages';

/** The last pull's relay check — what DevPanel's JOURNAL section shows. Page keys are months, never journal content. */
export interface JournalCheck {
  at:       number;                    // Date.now() when the pull finished
  full:     boolean;                   // every listed page was fetched (the session's first pull)
  listed:   number;                    // pages the manifest lists (0 with no manifest)
  fetched:  number;                    // pages fetched
  missing:  string[];                  // listed pages the relays did not return, after one retry
  manifest: boolean;                   // the relays hold a readable manifest
  v1:       'none' | 'full' | 'stub';  // what the relays hold on records:v1
}

/** Batch 7 — a page (or the list) that one relay alone holds: which one (its fingerprint), how often it was sent again from here, and when last. */
export interface OnOne { h: string; tries: number; at: number }
export const JOURNAL_LIST = 'list';

export interface JournalKnown {
  pages:         Map<string, ManifestPage>;   // page key → the listing (count + fingerprint) of the copy the relays hold
  manifestH:     string | null;               // the relays' manifest's fingerprint; null when there is none
  unreadable:    Map<string, ManifestPage>;   // listed pages this device could not read — carried in every manifest it publishes
  unread:        Set<string>;                 // the months of which a listed page did not come in, and too few relays said they were done (a weak line), or whose page an entry left for one of them: the whole month waits (`waits`)
  had:           Set<string>;                 // the pages the relays held before their last ones, read or sent here: their fingerprints
  taken:         Set<string>;                 // the manifests and records:v1 copies merged in here, by id: a look that finds no other opens none
  alone:         Map<string, OnOne>;          // what one relay alone was seen to hold, by page key (JOURNAL_LIST: the list): sent again, quietly (`sendAloneAgain`)
  v1:            string | null;               // the records:v1 bridge on the relays: its content's fingerprint, 'stub', or null (none)
  seenAt:        number;                      // the newest created_at among the journal events seen or published (a floor:
                                              // every journal publish goes out newer — a device whose clock is behind
                                              // still replaces what it read; without it a relay keeps the "newer" copy)
  sent:          { h: string; at: number } | null;   // the journal as this device last sent it and the relays took it: its fingerprint, and when (ms)
  heard:         { of: string; by: string[]; at: number } | null;   // the journal's last look (`journalReadFirst`): the relays asked, those that answered, and when (ms)
  pulled:        boolean;                     // a pull read the relays' journal this session (every decrypt succeeded)
  fullCheckDone: boolean;                     // the session's full page check ran
  check:         JournalCheck | null;
}

const fresh = (): JournalKnown => ({
  pages: new Map(), manifestH: null, unreadable: new Map(), unread: new Set(), had: new Set(), taken: new Set(), alone: new Map(), v1: null, seenAt: 0, sent: null, heard: null, pulled: false, fullCheckDone: false, check: null,
});

let owner = '';
let known: JournalKnown = fresh();

/** This session's journal state for the key — another key starts empty. */
export function journalKnown(pubkey: string): JournalKnown {
  if (pubkey !== owner) { owner = pubkey; known = fresh(); }
  return known;
}
/** The month a page is of: a busy one goes on ('2026-01', '2026-01.2'). */
export const monthOfPage = (key: string): string => key.split('.')[0];
/** The hunt's G2 — does this page wait? One of its month did not come in: each of them keeps its place in the list as it stood, and none of that month goes out from here.
 *  Nor, while any month waits, does a page (`h`) that the relays have held before: what another device has taken off it since may stand in the month not in, and the two would send it back and forth. */
export const waits = (known: JournalKnown, key: string, h?: string): boolean => known.unread.has(monthOfPage(key)) || (h !== undefined && known.unread.size > 0 && known.had.has(h));
/** A pull saw this page (or the list): on one relay alone, or on two; undefined — too few said what they have: what was known of it stands. */
export function seenOn(known: JournalKnown, key: string, h: string, one: boolean | undefined): void {
  if (one === undefined && known.alone.get(key)?.h === h) return;
  if (!one) known.alone.delete(key);
  else if (known.alone.get(key)?.h !== h) known.alone.set(key, { h, tries: 0, at: 0 });
}
/** Those of these relays that answered the journal's last look, less than a minute ago, where not all did (pullGate's `answeredLast`, for this look): one that hung isn't waited for again at the next entry. */
export const answeredLook = ({ heard }: JournalKnown, relays: string[]): string[] | undefined =>
  (heard && heard.by.length && heard.by.length < relays.length && Math.abs(Date.now() - heard.at) < 60_000 && heard.of === String(relays) ? heard.by : undefined);
let notIn: readonly string[] = [];
const told = new Set<() => void>();
/** Batch 7 — the months ('2026-10') of which the relays' list names entries that have not come in here: what the screens say of them (MonthsNotIn). */
export const monthsNotIn = (): readonly string[] => notIn;
export const onMonthsNotIn = (f: () => void): (() => void) => { told.add(f); return () => { told.delete(f); }; };
export function setMonthsNotIn(months: Iterable<string>): void {
  const next = [...new Set(months)].sort();
  if (String(next) === String(notIn)) return;
  notIn = next; told.forEach((f) => f());
}
/** The current state, for DevPanel (whatever key it belongs to). */
export function peekJournalKnown(): Readonly<JournalKnown> { return known; }

// One lane: a journal pull and a journal publish never interleave — each reads the journal and this state, and writes
// one or the other. A pull that finds the relays behind queues its repair publish behind itself; it never awaits it
// (that would wait on itself).
let lane: Promise<unknown> = Promise.resolve();
export function inJournalLane<T>(fn: () => Promise<T>): Promise<T> {
  const run = lane.then(fn);
  lane = run.catch(() => undefined);
  return run;
}
let readFirst: (() => Promise<boolean>) | null = null;
/** sync.ts, as it loads: how to read the relays' journal from inside the lane. (Here, as pullGate's `setLook`: syncEngine doesn't import sync.ts.) */
export const setJournalRead = (f: () => Promise<boolean>): void => { readFirst = f; };
/**
 * The hunt's B1 — right before the journal goes out: what the relays hold now is read, and merged in. The journal is a set of replaceable events: sent by
 * a device that had not heard the last entry (its live line down for hours; opened on a network that answered nothing), it stood in for the newer one, and
 * since Batch 3 the balance went with the entry. False: it could not be seen, and nothing goes out — it stays unsent, and the retry reads again.
 */
export const journalReadFirst = (): Promise<boolean> => (readFirst ? readFirst() : Promise.resolve(true));
/** Resolves once every queued journal pull and publish has finished, repairs included — tests. */
export async function journalIdle(): Promise<void> {
  let seen: Promise<unknown>;
  do { seen = lane; await seen; } while (seen !== lane);
}
/** Tests only. */
export function resetJournalState(): void { owner = ''; known = fresh(); setMonthsNotIn([]); }
