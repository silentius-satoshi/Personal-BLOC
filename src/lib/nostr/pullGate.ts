import type { PlanEvent } from '../planEvents/types';
import { unionPlanEvents } from '../planEvents/fold';

/**
 * A3-3 — while this device's pull is in flight, what it would publish isn't the merged plan yet: its roster may still
 * hold a viewer another device removed, and its log may lack that removal. So the viewer fan-out and the plan publish
 * wait the pull out — the fan-out owed once after it, on the merged roster — and a pull that brings the end of a viewer's key
 * queues its revocation (`sync.ts`), so whichever device sees a removal sends the tombstone again. syncNow's pull marks itself
 * here, and the look below: the two that apply the plan, and the roster is the plan's. syncNow's marks itself before it restores its
 * signer, so nothing slips out while a remote signer reconnects.
 * Sharing (BL74, call 3) — a pull that fails lands too, and the gate keeps what the latest saw of the relays' plan. While it could
 * not see it, nothing of the plan goes out (syncEngine): not this device's own — as the newest replaceable event it would stand in for
 * that plan, and undo there what another device had changed — and no viewer's copy, on a roster that may still hold one removed. And
 * what it saw is good for seconds, no longer (lookFirst): a device left open, its live connection gone, had last looked in the morning.
 * A change to the list has a look of its own right before it is made, and one seconds after it is sent (sharingChange). Which is the latest is
 * counted, not timed: two can share a millisecond, and a clock can be set back.
 */
let landing: Promise<void> | null = null;
let begun = 0;   // this session's pulls and looks: how many have begun

/** What a pull saw: `read` — the relays' plan, merged in here, or the word of every one of them that they hold none · `none` — what they show is
 *  nothing this device could write over unseen (it is no plan, or the one last seen here, or an older one shut twice) · undefined — it could not see: no plan
 *  shown, and a relay that has not answered (askRelays); one shown, and too few have answered to know that it is the last (sync.ts, `enough`);
 *  a newer copy the signer could not open; or the pull broke off. */
export type PlanSeen = 'read' | 'none' | undefined;
/** `to` — the relays this device's plan may go to, where that is not all of them: those that answered. One that didn't may hold what no other
 *  has shown, and is written to once it has been read. `of` — the relays asked; `at` — when their answers were in. */
export interface PlanLook { saw: PlanSeen; to?: string[]; of?: string[]; at: number }
let latest: PlanLook & { n: number; old?: true } = { n: 0, saw: undefined, at: 0 };

/** syncNow, as its pull starts (and a look): returns the call that marks it landed (applied, or failed — never left open), with what it saw. */
export function pullStarts(): (look?: PlanLook) => void {
  const n = ++begun;
  let done: () => void = () => {};
  const mine = new Promise<void>((res) => { done = res; });
  landing = mine;
  return (look = { saw: undefined, at: Date.now() }) => {   // (called again on its way out: what it said as it landed stands)
    if (n > latest.n) latest = { ...look, n };
    if (landing === mine) landing = null;
    done();
  };
}

/** Could the latest one not see it? (Before the session's first, initialSettingsPullDone holds everything back.) */
export const planUnseen = (): boolean => latest.n > 0 && !latest.saw;
/** …and to whom alone may this device's plan go? */
export const planOnlyTo = (): string[] | undefined => latest.to;

/** The pull in flight, if any — a promise that settles when it lands. */
export const pullLanding = (): Promise<void> | null => landing;

const LOOK_GOOD_MS = 1_500;   // from the relays' answers to the send that rests on them: a sync's own publishes, and the copies after a plan
let look: (() => Promise<void>) | null = null;
/** sync.ts, as it loads: how to look at the relays' plan alone. (Here, so that syncEngine needn't import sync.ts, which imports it.) */
export const setLook = (f: () => Promise<void>): void => { look = f; };
let putIn: (() => void) | null = null;
/** sharingChange.ts, while a change to the list is under way: what it puts into a list that came meanwhile. Here, so that nothing goes out without it, by
 *  whichever way: the change's own debounce, an edit's or the retry's publish, a viewer's copy. */
export const whileChanging = (f: (() => void) | null): void => { putIn = f; };

/**
 * Right before anything goes out that rests on the relays' plan — this device's own over it, a copy to each viewer in its list: a pull in
 * flight is waited out, and unless the relays have been looked at within the last seconds, they are looked at again, and what they hold is
 * merged in. The read, then the write: what lies between is seconds, and no longer as long as the app has been open. By the clock on the
 * wall, which a device's sleep doesn't stop. `relays` — asked once the wait is over: where to, or null, there being nothing (more) to send. A
 * relay just added to the list has not been looked at, though the look itself brought it. And a look that took its time over what it found (a
 * signer in another app; a phone put away) is no longer good: one more. Not where it could not see: whoever sends waits, and asks no signer twice.
 */
export async function lookFirst(relays: () => string[] | null): Promise<void> {
  const good = () => { const to = relays(), age = Date.now() - latest.at; return !latest.n || !to || (!latest.old && age >= 0 && age < LOOK_GOOD_MS && String(latest.of ?? to) === String(to)); };
  while (landing) await landing;
  putIn?.();
  for (let looks = 0; look && !good() && looks < 3 && (!looks || latest.saw); looks++) {
    await look();
    if (!good()) while (landing) await landing;   // (a pull begun meanwhile, the retry's, isn't waited for where the look was good: it asks what was just asked)
    putIn?.();
  }
}
/** A relay has said that it holds a later one than was sent, or the list is being changed: what was seen is old, whatever its age. */
export const lookAgain = (): void => { latest = { ...latest, old: true }; tellAgain(); };
/** Those of these relays that answered the last time, less than a minute ago, where not all did: one that didn't isn't waited for again so soon. */
export const answeredLast = (relays: string[]): string[] | undefined => (latest.to?.length && Math.abs(Date.now() - latest.at) < 60_000 && String(latest.of) === String(relays) ? latest.to : undefined);

let there: { log: PlanEvent[]; at: number } = { log: [], at: 0 }, lists: PlanEvent[] = [];
/** A copy of the plan taken in, by whichever way it came, or sent (`at`: the event's date). */
export const relaysHold = (log: PlanEvent[], at: number): void => {
  lists = unionPlanEvents(lists, log.filter((e) => e.field === 'viewers'));
  if (at >= there.at) there = { log, at };
};
/** The plan's log as the relays now hold it, as far as this device knows: the newest of those copies. */
export const relaysLog = (): PlanEvent[] => there.log;
/** Every save of the sharing list that was in one of them, the last one last. (A log's own tidy-up lets go of one that another follows within
 *  seconds; and a copy heard while this device's own was on its way is not there any more.) */
export const listsSeen = (): PlanEvent[] => lists;

// The plan last sent to some of the relays alone, the others not having answered (`planOnlyTo`): to whom, when, and how long the retry then leaves them
// be. Where they took it, ten minutes; where one didn't, seconds, and twice as long each time: what fails for a moment goes again at once, and what
// fails for good doesn't go round and round, as it wouldn't have where the silent ones were sent it too.
const REST_MS = 10 * 60_000, FIRST_REST_MS = 2_000, UNTOLD = { plan: null as string | null, to: '', at: 0, rest: 0 };
let told = UNTOLD;
const idsOf = (log: PlanEvent[]): string => log.map((e) => e.id).join();
/** Was it this very plan? And to these same relays, just now? */
export const toldThis = (log: PlanEvent[], to?: string[]): boolean => told.plan === idsOf(log) && (!to || (told.to === String(to) && Math.abs(Date.now() - told.at) < told.rest));
export const toldSome = (log: PlanEvent[], to: string[]): void => {
  told = { plan: idsOf(log), to: String(to), at: Date.now(), rest: toldThis(log) && told.to === String(to) ? Math.min(REST_MS, 2 * told.rest) : FIRST_REST_MS };
};
export const tookIt = (): void => { told = { ...told, rest: REST_MS }; };
/** One of them holds another now, or the owner is at it (a tap, the app in front again): nothing is left to rest. */
export const tellAgain = (): void => { told = UNTOLD; };
