/**
 * A3-3 — while this device's pull is in flight, what it would publish isn't the merged plan yet: its roster may still
 * hold a viewer another device removed, and its log may lack that removal. So the viewer fan-out and the plan publish
 * wait the pull out — the fan-out owed once after it, on the merged roster — and a pull whose fold drops a viewer queues
 * its revocation (`sync.ts`), so whichever device sees a removal sends the tombstone again. Only syncNow's pull marks
 * itself here: it is the one that applies the plan, and the roster is the plan's. It marks itself before it restores its
 * signer, so nothing slips out while a remote signer reconnects.
 * What the gate does not know is whether the pull merged anything: one that fails (the relays unreachable, a copy this
 * device can't read) lands too, and what waited on it goes out on this device's own roster, as it did before the gate.
 */
let landing: Promise<void> | null = null;

/** syncNow, as its pull starts: returns the call that marks it landed (applied, or failed — never left open). */
export function pullStarts(): () => void {
  let done: () => void = () => {};
  const mine = new Promise<void>((res) => { done = res; });
  landing = mine;
  return () => { if (landing === mine) landing = null; done(); };
}

/** The pull in flight, if any — a promise that settles when it lands. */
export const pullLanding = (): Promise<void> | null => landing;
