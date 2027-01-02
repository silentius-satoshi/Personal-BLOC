// Sharing (BL74, call 3) — one question to a key's relays: what they showed, and which of them have not answered. The pool gives one answer —
// nothing — for a relay that holds nothing, one that refuses the question (CLOSED: rate-limited) and one whose answer is not in when the
// time runs out. Taken alike, a phone on a slow line sent its own older plan over the newer one there. So each relay's socket is listened
// to: one that has neither SAID it is done (EOSE) nor shown the event asked about — its one copy: a replaceable event — has not answered.
import { SimplePool } from 'nostr-tools/pool';
import { verifyEvent } from 'nostr-tools/pure';
import { matchFilter } from 'nostr-tools/filter';
import { normalizeURL } from 'nostr-tools/utils';

type Pool = InstanceType<typeof SimplePool>;
type Events = Awaited<ReturnType<Pool['querySync']>>;
export interface Asked {
  events: Events;
  copies: Events;     // of the event asked about: the one each relay holds, the newest first
  heldBy: (id: string | undefined) => number;   // how many of them showed this event (Batch 7)
  silent: string[];   // about that event: they refused the question, ran out of time, hung up — or were not there
  reached: boolean;   // was any of them there at all?
  heard?: Events;     // the phone slept through the asking, and only then (BL96): what had been shown by then. No answer, as the three above say: it is as old as that. A viewer's removal in it still wipes (viewerSync)
}
/** A replaceable event's order, NIP-01's: the later, and of two in one second the lower id. */
const byAge = (a: Events[number], b: Events[number]) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1);

const A_MOMENT_MS = 300, BEAT_MS = 1_000, LATE_MS = 3_000;
/** `about` — the d-tag of the event that `copies` and `silent` speak of. (A question stays open at each relay until all are done, or the time is
 *  up: what one is sent meanwhile is in the answer. So an answer is as old as the asking's end, not as its first word.) `soon` — some of the
 *  relays: once these are done the rest have a moment more, and are hung up on. `shown` (BL96) — told each event the moment a relay has shown it,
 *  signed and asked for as it should be, while the others are still being asked: a viewer's removal doesn't wait for them (viewerSync). */
export async function askRelays(relays: string[], filter: Parameters<Pool['querySync']>[1], about: string, maxWait?: number, soon?: string[], shown?: (event: Events[number]) => void): Promise<Asked> {
  const done = new Set<string>(), showed = new Map<string, Set<string | undefined>>(), all = new Map<string, Set<string | undefined>>(), from = Date.now();   // …and which copies of it each showed, and which events at all
  const first = soon?.map(normalizeURL), sockets = new Map<string, WebSocket>();
  const hangUp = () => { for (const [url, socket] of sockets) if (!done.has(url)) { pool.close([url]); socket.close(); } };   // (the pool closes one that is open; one still being reached is the socket's own to give up)
  let made = false, reached = false;
  class Heard extends WebSocket {
    constructor(...as: ConstructorParameters<typeof WebSocket>) {   // called as the pool calls the browser's own: its URL alone
      super(...as);
      made = true;
      sockets.set(String(as[0]), this);
      this.addEventListener('open', () => { reached = true; });
      this.addEventListener('message', (m) => {
        const said = String(m.data);
        if (/^\s*\[\s*"EOSE"/.test(said)) { done.add(String(as[0])); if (first?.every((url) => done.has(url))) setTimeout(hangUp, A_MOMENT_MS); }
        else if (/^\s*\[\s*"EVENT"/.test(said)) {
          const id = /"id"\s*:\s*"(\w+)"/.exec(said)?.[1];
          all.set(String(as[0]), new Set(all.get(String(as[0]))).add(id));
          if (said.includes(`"${about}"`)) showed.set(String(as[0]), new Set(showed.get(String(as[0]))).add(id));
        }
      });
    }
  }
  // The pool takes a socket class at run time, and the check of a signature (nostr-tools 2.23.5, pinned); its type leaves both options out.
  const checked = shown && { verifyEvent: (e: Events[number]) => { const good = verifyEvent(e); if (good && matchFilter(filter, e)) shown(e); return good; } };
  const pool = new SimplePool({ enableReconnect: false, websocketImplementation: Heard, ...checked } as ConstructorParameters<typeof SimplePool>[0]);
  let beat = from, slept = false;
  const beats = () => { if (Math.abs(Date.now() - beat) > LATE_MS) slept = true; beat = Date.now(); };
  const heart = setInterval(beats, BEAT_MS);
  const events = await pool.querySync(relays, filter, maxWait === undefined ? undefined : { maxWait }).finally(() => { clearInterval(heart); beats(); });
  const up = [...pool.listConnectionStatus().values()].some(Boolean);
  pool.close(relays); hangUp();   // (BL96: and one the pool gave up on while it was being reached: it would open yet, and stay open for good)
  // A beat came late: the phone was put away in the middle of it, for hours or seconds, or the lid shut. What it had heard by then is as old as that.
  const heldBy = (id: string | undefined) => (made ? [...all.values()].filter((ids) => ids.has(id)).length : relays.length);
  if (slept) return { events: [], copies: [], heldBy, silent: relays, reached: true, heard: events };
  if (!made) return { events, copies: events.filter((e) => e.tags.some((t) => t[1] === about)).sort(byAge), heldBy, silent: up ? [] : relays, reached: up };   // a pool of a test's own, which makes no socket: up, it has answered
  const holds = (url: string) => events.filter((e) => showed.get(url)?.has(e.id)).sort(byAge)[0];   // (one the pool took: signed as it should be)
  const at = relays.map(normalizeURL);   // (the pool opens a relay at that same spelling)
  return { events, copies: [...new Set(at.map(holds).filter((e) => e !== undefined))].sort(byAge), heldBy, silent: relays.filter((_, i) => !done.has(at[i]) && !holds(at[i])), reached };
}
