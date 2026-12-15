/**
 * 5d (m3) — the sync's stamps against this device's own clock. Every publish is stamped past the newest copy this device
 * has seen (A3-6), so when one of the owner's devices publishes with its clock set ahead, every device's stamps run
 * ahead with it until the clocks pass that time — and a relay that refuses events from the future refuses them; where
 * enough of them do, the quorum fails and Reconnect is up with nothing wrong with the signer. A clock that is behind
 * HERE gives the same reading (its floored stamps sit at the true time, so that alone refuses nothing); this device
 * cannot tell which, and says what is true of each. The device whose own clock is ahead reads level — its stamps are
 * its clock — so while it is ahead it may get Reconnect, and gets no words: these are for the others. Pure: no store,
 * no clock of its own. Seconds are unix seconds,
 * as an event's created_at and the store's last-sync stamps are. No amounts — a duration only.
 */

/** Under this the stamps are level with the clock, near enough: relays that check take minutes, never seconds. */
export const CLOCK_AHEAD_S = 600;

/** How far the newest stamp runs ahead of the clock, in seconds; 0 when none does. */
export function clockAheadSeconds(stamps: ReadonlyArray<number | null | undefined>, nowMs: number): number {
  let newest = 0;
  for (const s of stamps) if (typeof s === 'number' && Number.isFinite(s) && s > newest) newest = s;
  return Math.max(0, newest - Math.floor(nowMs / 1000));
}

/** "about 25 minutes", "about 3 hours", "about 2 days" — rounded down, never "0". */
export function aheadFor(seconds: number): string {
  const mins = Math.max(1, Math.floor(seconds / 60));
  if (mins < 60) return `about ${mins} minute${mins === 1 ? '' : 's'}`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `about ${hrs} hour${hrs === 1 ? '' : 's'}`;
  return `about ${Math.floor(hrs / 24)} days`;
}

/** An instruction, not a claim: the stamps stay ahead for a while after the clock that was wrong is right, and "your
 *  devices' clocks disagree" was untrue then (v1.3). */
export const CLOCK_AHEAD_TITLE = '⚠ Check your devices’ clocks';

/** Settings › SYNC's words, or null while the stamps are level with the clock. */
export function clockAheadWords(aheadS: number): string | null {
  if (aheadS < CLOCK_AHEAD_S) return null;
  // v1.1 — each cause with what is true of it: only a clock set AHEAD puts stamps in the future (relays may refuse them,
  // and it ends when the real time passes the stamp); a clock BEHIND here refuses nothing, and ends when it is set right.
  // v1.2 — "may ask" (two relays that take the event keep the quorum); "is, or was" (a clock since set right).
  // v1.3 — true or vacuous in all six mixes of Claude Code's run, another device ahead AND this one behind among them:
  // a clock behind refuses nothing BY ITSELF, and the notice goes only once EVERY clock is right and the real time has
  // passed the stamp — one sentence for both causes, last.
  return `The newest change this device has seen is stamped ${aheadFor(aheadS)} ahead of its clock. Check that the date and time are set automatically on each of your devices. If one of them is, or was, set ahead: some relays may refuse changes, and the app may then ask you to reconnect, until that clock is right and the real time has passed that stamp. If this device’s clock is behind, that alone refuses nothing. This clears by itself once every clock is right and the real time has passed that stamp.`;
}

/** The log's line for a publish stamped ahead (diagnostics: a duration, no amounts), or null. */
export function clockAheadLog(channel: 'plan' | 'prefs' | 'journal', floorS: number, nowMs: number): string | null {
  const ahead = clockAheadSeconds([floorS], nowMs);
  return ahead < CLOCK_AHEAD_S ? null : `${channel} publish stamped ${aheadFor(ahead)} ahead of this device's clock — a device's clock is, or was, ahead, or this one's is behind`;
}
