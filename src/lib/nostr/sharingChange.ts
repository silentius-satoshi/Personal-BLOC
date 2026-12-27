// 5c (BL74, call 3) — a change to the sharing list. The list is ONE field of the plan, saved whole, and the last save
// wins: made on an out-of-date copy, a change would bring back a viewer another device had removed, or drop one it had
// added. So a change reads the relays first, is made on the merged list, and goes out at once. Where the relays can't be
// read, nothing is changed. (What still holds if a stale list wins all the same — a relay that was out of reach, two
// devices in the same seconds: a removed key stays out of the list, planEvents/fold; no two viewers have one number, below.)
import { wordlist } from '@scure/bip39/wordlists/english.js';   // ⚠ the `.js` is REQUIRED — no extensionless subpath
import type { NostrParam } from './session';
import { syncNow } from './syncNow';
import { publishPlanEventsNow, flushViewerRevocations, outrun } from './syncEngine';
import { lookAgain, lookFirst, planUnseen, listsSeen, whileChanging } from './pullGate';
import { planMissing } from './planLoad';
import { useStore } from '../../store/useStore';
import type { ViewerSlot } from '../../store/types';

/** The number a new viewer's key is made with (viewerKey's `index`): random, one of 2^52. Counted up, as before, two devices that
 *  had not heard of each other gave one number, and so one key, to two people (the owner's call, 2026-12-24). */
export function newViewerNumber(): number {
  const [high, low] = crypto.getRandomValues(new Uint32Array(2));
  return (high >>> 12) * 2 ** 32 + low;   // 20 bits and 32: a whole number JSON and a double hold exactly
}

/** What a new token is locked with: four words of the app's own list, drawn at random (2^44 of them). The owner reads them out and the viewer
 *  types them once, so they are made up here: what a person makes up is easier to guess, and one thing more to ask for. */
export function newPassphrase(): string {
  return Array.from(crypto.getRandomValues(new Uint16Array(4)), (n) => wordlist[n % wordlist.length]).join(' ');   // 2,048 words: each as likely
}

/** `sent` — made, and on the relays. `kept` — made here and not sent yet: the next sync sends it. `not-synced` — the
 *  relays couldn't be read, so nothing was changed. */
export type SharingChange = 'sent' | 'kept' | 'not-synced';

/** The relays are looked at now, however short a time ago they were read: the rest of a sync can take its time, and so can a key in the making; a
 *  phone can be put away in the middle of either, and another device be at the list this very moment. */
async function justRead(): Promise<boolean> {
  lookAgain();
  await lookFirst(() => useStore.getState().nostrRelays);
  return !planUnseen();
}
/** A sync first: it brings the signer back, and on a device that hasn't loaded the plan, the plan. Then the look, whatever that sync read, and when. */
async function readFirst(nostr: NostrParam): Promise<boolean> {
  await syncNow(nostr).catch(() => false);
  return (await justRead()) && !planMissing(useStore.getState());
}

const holds = (viewers: ViewerSlot[], v: ViewerSlot) => viewers.some((x) => JSON.stringify(x) === JSON.stringify(v));
const alike = (a: ViewerSlot[], b: ViewerSlot[]) => a.length === b.length && a.every((v) => holds(b, v));
const saves = () => useStore.getState().planEvents.filter((e) => e.field === 'viewers');
/** The list as this device has it, and when it was last saved, here or elsewhere. */
const listNow = () => ({ viewers: useStore.getState().viewers, at: Math.max(0, ...saves().map((e) => e.ts)) });

const LANDS_MS = 3_000;   // what another device had under way as this one's was sent has landed by then: it had looked before, on a line that can be slow

/** Make `change` on the list as the relays have it, and send it. `change` runs once, or not at all. One that does something else first (makes a
 *  key) asks `still` right before it touches the list, and leaves it alone on a no: then nothing was changed.
 *  Then, a few seconds later, the relays are read back. Another device's list, sent in the same moment, can have come before it or taken its place, or
 *  been heard while this one was on its way, and the last save alone would win: so whom this change added or altered is put into the list that came (a
 *  removal holds anyway) before anything else goes out, by whichever way, and it goes again. `sent` is what the relays show by then, and not what they were told. */
export function changeSharing(nostr: NostrParam, change: Change): Promise<SharingChange> {
  const run = before.then(() => changeOne(nostr, change));
  before = run.catch(() => {});
  return run;
}
type Change = (still: () => Promise<boolean>) => void | Promise<void>;
let before: Promise<unknown> = Promise.resolve();   // one at a time: the page has it so, but it can be left in the middle of one, and opened again
async function changeOne(nostr: NostrParam, change: Change): Promise<SharingChange> {
  let read = await readFirst(nostr); const from = listNow();
  if (read) await change(async () => (read = await justRead()));
  if (!read) return 'not-synced';
  const mine = listNow().viewers.filter((v) => !holds(from.viewers, v)), of = (list: ViewerSlot[], v: ViewerSlot) => list.find((x) => x.index === v.index);   // (with what another device did while the key was being made)
  const own = new Set<string>(), mark = () => { for (const e of saves()) if (!listsSeen().some((x) => x.id === e.id)) own.add(e.id); };   // this change's own saves: in the log, and in no copy yet
  mark();
  whileChanging(() => {
    const { viewers, removedViewers, setViewerSlots } = useStore.getState(), came = listsSeen().filter((e) => e.ts > from.at && !own.has(e.id)).pop();   // (one saved before this change was begun says nothing of it)
    const list = came ? came.value as ViewerSlot[] : from.viewers, ended = (v: ViewerSlot) => removedViewers.includes(v.pubkeyHex) || removedViewers.includes(`${v.index}`);
    // Someone changed here and there: their key is the one that has not ended, and what they see is as it was set last (`tierAt`). By the time of
    // the tap, not of the save: the phone can have been put away in the middle of this, and taken up an hour later.
    const both = [...list.map((there) => {
      const here = of(mine, there); if (!here) return there;
      const { tier, tierAt } = (here.tierAt ?? 0) > (there.tierAt ?? 0) ? here : there;
      return { ...(ended(there) ? here : there), tier, tierAt };
    }), ...mine.filter((v) => !of(list, v))].filter((v) => !ended(v));
    if (!alike(both, viewers)) { setViewerSlots(both); mark(); }
  });
  try {
    for (let goes = 0; goes < 4; goes++) {
      // The plan, then the tombstone of a key that ended: what another device was just sending them it replaces. (Each viewer's own copy follows.)
      const went = (await publishPlanEventsNow()) && (await flushViewerRevocations());
      if (!went && !outrun()) return 'kept';
      if (went) await new Promise((r) => setTimeout(r, LANDS_MS));
      if (!(await justRead())) return 'kept';
      if (went && !useStore.getState().planDirty) return 'sent';   // (whatever came has been put together with this by now, and goes: else)
    }
    return 'kept';
  } finally { whileChanging(null); }
}
