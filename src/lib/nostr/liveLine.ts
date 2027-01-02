import { SimplePool } from 'nostr-tools/pool';
import { nostrLog } from './log';

type Pool = InstanceType<typeof SimplePool>;
type Filter = Parameters<Pool['subscribeMany']>[1];
type OnEvent = NonNullable<Parameters<Pool['subscribeMany']>[2]['onevent']>;

const OVERLAP_S = 60;                                      // the first line asks from this long before its opening: the sync beside it reads the rest
const BEHIND_S = 20 * 60;                                  // …and one opened in its place from this long before: what is sent bears its sender's clock, and one that runs behind put an entry before both lines. (Four events a relay at most; one that was read here isn't opened again)
const RENEW_MS = 5 * 60_000;                               // however well it seems, the line is opened afresh this often
const AGAIN_MS = [5_000, 15_000, 30_000, 60_000] as const; // the last relay has hung up: tried again, less and less often
const STOOD_MS = 60_000;                                   // a line that stood this long starts that count over, and may be renewed before its time

/** A line to the relays that is up for as long as the app is in front (Batch 7: the owner's and a viewer's alike). `again` — the network is back, or the window in front: it is
 *  opened afresh now, whether it waits to be tried again or seems to stand (unless it was opened within the minute). */
export interface LiveLine { close: () => void; again: () => void }

/**
 * Until Batch 7 a line was opened once, when the app came to the front, and one that dropped was never opened again: on a window left in front, another device's entry came
 * only with the next sync. Two rules, and no keepalive: when every relay has hung up it is opened again; and every five minutes it is opened afresh, whatever it says — a socket that died
 * without a word (a network change) says nothing, nor does one relay of three. The old one goes once the new one's question has ended and a relay is there: two for a few seconds, never more. A
 * line asks from before the opening of the last one that reached its relays (two of three): one that reached nobody leaves its question to the next, or what the dead one before it missed was
 * never asked for. Where none has yet, the sync beside the first found nobody either: it asks for all there is.
 */
export function keepLine(relays: string[], filter: Filter, onevent: OnEvent, name: string, waitMs?: number): LiveLine {
  type Line = { pool: Pool; sockets: WebSocket[]; at: number; sub?: ReturnType<Pool['subscribeMany']> };
  let line: Line | null = null, old: Line | null = null;   // the one opened last; and the one that stood before it, until this one stands
  let timer: ReturnType<typeof setTimeout> | null = null, tries = 0, first = true, from = 0, over = false;

  // (the pool closes a socket that is open, not one still being reached: that would open yet, and stay open for good)
  const hangUp = (l: Line | null): void => { if (l) { void l.sub?.close(); l.pool.close(relays); l.sockets.forEach((s) => s.close()); } };
  const later = (ms: number): void => { if (timer) clearTimeout(timer); timer = setTimeout(open, ms); };
  function open(): void {
    if (over) return;
    const was = line, at = Date.now(), sockets: WebSocket[] = [];
    class Own extends WebSocket { constructor(...as: ConstructorParameters<typeof WebSocket>) { super(...as); sockets.push(this); } }
    const pool = new SimplePool({ websocketImplementation: Own } as ConstructorParameters<typeof SimplePool>[0]);   // (a run-time option of 2.23.5's, as askRelays takes it)
    if (waitMs !== undefined) pool.maxWaitForConnection = waitMs;
    const mine: Line = { pool, sockets, at };
    line = mine;
    if (old) hangUp(was); else old = was;   // (never three)
    const since = first ? Math.floor(at / 1000) - OVERLAP_S : Math.max(0, Math.floor(from / 1000) - BEHIND_S); first = false;
    mine.sub = pool.subscribeMany(relays, { ...filter, since }, {
      onevent,
      oneose: () => {   // every relay has answered, or been given up on
        const up = [...pool.listConnectionStatus().values()].filter(Boolean).length;
        if (over || line !== mine || !up) return;
        if (up >= Math.min(2, relays.length - 1)) from = at;   // (what is sent is on two of them: of three, any two have it between them. One alone may be the one that hasn't)
        hangUp(old); old = null;
      },
      onclose: () => {
        if (over || line !== mine) return;   // (put away, or a newer one has been opened)
        line = old; old = null; hangUp(mine);   // (it reached nobody: the one before it stays)
        if (Date.now() - at >= STOOD_MS) tries = 0;
        if (!tries) nostrLog('info', `${name} line dropped`);   // (once an outage: the log keeps fifty lines)
        later(AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)]);
      },
    });
    later(RENEW_MS);
  }
  open();
  return {
    close: () => { over = true; if (timer) clearTimeout(timer); hangUp(line); hangUp(old); line = old = null; },
    again: () => { if (!over && (!line || Date.now() - line.at > STOOD_MS)) { tries = 0; open(); } },
  };
}
