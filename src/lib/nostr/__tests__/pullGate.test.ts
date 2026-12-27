// Sharing (BL74, call 3; spec `pbloc-spec-sharing-v1`) — the gate on its own: what the latest look at the relays' plan saw, and how long it is good for. No
// store, no relay. What the app makes of it, on two devices: sharingList.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Gate = typeof import('../pullGate');
let gate: Gate, look: ReturnType<typeof vi.fn>;
const T = new Date(2026, 5, 10, 12).getTime();
const seen = () => [gate.planUnseen(), gate.planOnlyTo()];

describe('⭐ pullGate — what the latest look saw, for seconds', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); vi.setSystemTime(T); vi.resetModules(); gate = await import('../pullGate');
    look = vi.fn(async () => { const landed = gate.pullStarts(); await new Promise((r) => { setTimeout(r, 300); }); landed({ saw: 'read', at: Date.now() }); }); gate.setLook(look as never);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('⭐ THE LATEST WORD — of two that overlap the one that began last counts, whichever lands last; and what one said as it landed, its own way out doesn\'t unsay', () => {
    // Mutations: the last to land counts → red; a second landing heard → red
    const first = gate.pullStarts(), second = gate.pullStarts();
    second({ saw: 'read', to: ['wss://a'], at: T }); expect([seen(), gate.pullLanding()], 'THE LATEST WORD').toEqual([[false, ['wss://a']], null]);
    first(); expect(seen(), 'THE LATEST WORD the older one, broken off, lands after it').toEqual([false, ['wss://a']]);
    second(); expect(seen(), 'THE LATEST WORD its finally').toEqual([false, ['wss://a']]);
    gate.pullStarts()(); expect(seen(), 'THE LATEST WORD a later one that broke off').toEqual([true, undefined]);
  });

  it('⭐ LOOK FIRST — none before the session has pulled, nor within seconds of a pull or a look; then one, for all who ask at once; a clock set back is no "seconds ago", and a relay just added has not been looked at; a pull under way is waited for, and will do; and none where there is nothing to send', async () => {
    // Mutations: a look for each who asks → red; the pull under way not waited for → red; asked before the wait → red; the list of relays not looked at → red
    const A = ['wss://a'];
    const first = async (to: () => string[] | null = () => A) => { let done = false; void gate.lookFirst(to).then(() => { done = true; }); await vi.advanceTimersByTimeAsync(400); return [look.mock.calls.length, done]; };
    expect(await first(), 'LOOK FIRST no pull yet').toEqual([0, true]);
    gate.pullStarts()({ saw: 'read', of: A, at: Date.now() }); expect(await first(() => ['wss://a']), 'LOOK FIRST just pulled').toEqual([0, true]);
    vi.setSystemTime(T + 6000); expect(await first(() => null), 'LOOK FIRST nothing to send').toEqual([0, true]);
    const all = [first(), first(), first()]; await vi.advanceTimersByTimeAsync(2000); expect((await Promise.all(all)).pop(), 'LOOK FIRST one for all').toEqual([1, true]);
    vi.setSystemTime(T - 3600_000); expect(await first(), 'LOOK FIRST a clock set back').toEqual([2, true]);
    vi.setSystemTime(T + 3600_000); const landed = gate.pullStarts(), to = vi.fn(() => A);
    expect([await first(to), to.mock.calls.length], 'LOOK FIRST a pull under way').toEqual([[2, false], 0]);
    landed({ saw: 'read', of: A, at: Date.now() }); await vi.advanceTimersByTimeAsync(400); expect([look.mock.calls.length, seen()], 'LOOK FIRST …is enough').toEqual([2, [false, undefined]]);
    expect(await first(() => [...A, 'wss://b']), 'LOOK FIRST a relay just added').toEqual([3, true]);
  });

  it('⭐ LOOKED AGAIN — a look that took its time over what it found (a slow signer, a phone put away) is no longer good, nor is one that brought a new relay: once more, and three times at most. One that could not see is not repeated: whoever sends waits', async () => {
    // Mutations: one look, however long it took → red; the relay it brought not looked at → red; no end to it → red; a pull begun meanwhile waited for all the same → red; repeated where it could not see → red: a signer that is away is asked again and again, and a sync waits for it
    const A = ['wss://a']; let how: () => { saw: 'read' | undefined; at: number } = () => ({ saw: 'read', at: Date.now() });
    look.mockImplementation(async () => { const landed = gate.pullStarts(); await new Promise((r) => { setTimeout(r, 100); }); landed({ of: to(), ...how() }); });
    let to = () => A; const looks = async (relays = to) => { vi.setSystemTime(Date.now() + 3600_000); look.mockClear(); let done = false; void gate.lookFirst(relays).then(() => { done = true; }); await vi.advanceTimersByTimeAsync(2000); return [look.mock.calls.length, done]; };
    gate.pullStarts()({ saw: 'read', of: A, at: Date.now() });
    expect(await looks(), 'LOOKED AGAIN premise: one is enough').toEqual([1, true]);
    how = () => ({ saw: 'read', at: Date.now() - (look.mock.calls.length === 1 ? 40_000 : 0) }); expect(await looks(), 'LOOKED AGAIN it took 40 s over it').toEqual([2, true]);
    how = () => ({ saw: 'read', at: Date.now() - 40_000 }); expect(await looks(), 'LOOKED AGAIN always').toEqual([3, true]);
    how = () => ({ saw: undefined, at: Date.now() - 40_000 }); expect(await looks(), 'LOOKED AGAIN it could not see').toEqual([1, true]);
    how = () => ({ saw: 'read', at: Date.now() }); to = () => (look.mock.calls.length > 1 ? [...A, 'wss://b'] : A);   // the first is of A alone, and what it brought names b too
    expect(await looks(() => (look.mock.calls.length ? [...A, 'wss://b'] : A)), 'LOOKED AGAIN it brought a relay').toEqual([2, true]);
    to = () => A; let retry = () => {}; look.mockImplementation(async () => { const landed = gate.pullStarts(); retry = gate.pullStarts(); await new Promise((r) => { setTimeout(r, 100); }); landed({ of: A, ...how() }); });
    expect(await looks(), 'LOOKED AGAIN a pull begun meanwhile is not waited for where the look was good').toEqual([1, true]); retry();
    how = () => ({ saw: 'read', at: Date.now() - 40_000 }); expect(await looks(), 'LOOKED AGAIN …and is where it was not').toEqual([1, false]); retry();
  });

  it('⭐ GOOD FOR A MOMENT — a look is good for a second and a half: what goes out two seconds after it has one of its own; and once a relay has said that it holds a later plan, or a change to the list is about to be made, there is one whatever its age', async () => {
    // Mutations: good for five seconds, as it was → red: a removal sent from another device in between is written over; `lookAgain` that does nothing → red
    const A = ['wss://a'], first = async () => { let done = false; void gate.lookFirst(() => A).then(() => { done = true; }); await vi.advanceTimersByTimeAsync(400); return [look.mock.calls.length, done]; };
    gate.pullStarts()({ saw: 'read', of: A, at: T }); vi.setSystemTime(T + 1400); expect(await first(), 'GOOD FOR A MOMENT').toEqual([0, true]);
    vi.setSystemTime(T + 2000); expect(await first(), 'GOOD FOR A MOMENT two seconds on').toEqual([1, true]);
    expect(await first(), 'GOOD FOR A MOMENT …and that one is good').toEqual([1, true]);
    gate.lookAgain(); expect(await first(), 'GOOD FOR A MOMENT asked for').toEqual([2, true]);
  });

  it('⭐ WHO ANSWERED LAST — where one of these very relays was silent, less than a minute ago: those that were not. No one, where all answered, or none did, or the list of relays is another now', () => {
    // Mutation: whatever the list was → red: a relay just added is hung up on, though it was never asked
    const [A, B] = ['wss://a', 'wss://b'], saw = (to?: string[]) => { gate.pullStarts()({ saw: 'read', to, of: [A, B], at: Date.now() }); return gate.answeredLast([A, B]); };
    expect([gate.answeredLast([A, B]), saw(), saw([]), saw([A])], 'WHO ANSWERED LAST').toEqual([undefined, undefined, undefined, [A]]);
    expect(gate.answeredLast([A, 'wss://c']), 'WHO ANSWERED LAST another list').toBeUndefined();
    vi.setSystemTime(Date.now() + 61_000); expect(gate.answeredLast([A, B]), 'WHO ANSWERED LAST a minute on').toBeUndefined();
  });

  it('⭐ WHAT THE RELAYS HOLD — the newest plan taken in, or sent: an older copy that comes in later (a relay that was behind) is not what they hold', () => {
    // Mutation: the last to come → red: a list from before stands in for the one another device has just sent
    const [older, newer] = [[{ id: 'a' }], [{ id: 'a' }, { id: 'b' }]] as unknown as Parameters<Gate['relaysHold']>[0][];
    expect(gate.relaysLog(), 'WHAT THE RELAYS HOLD nothing known').toEqual([]);
    gate.relaysHold(newer, 200); gate.relaysHold(older, 100); expect(gate.relaysLog(), 'WHAT THE RELAYS HOLD').toBe(newer);
    gate.relaysHold(older, 200); expect(gate.relaysLog(), 'WHAT THE RELAYS HOLD of one second the last').toBe(older);
  });

  it('⭐ NOT AGAIN TO THE SAME — a plan sent to some of the relays alone: that very one, to those very ones, rests for a while. Ten minutes where they took it; where one did not, seconds, and twice as long each time', () => {
    // Mutations: any plan → red; whoever they are → red; for good → red; ten minutes at once, though it failed → red (a relay's bad moment of three seconds); seconds each time → red, or longer though it goes to others now; taken, and seconds all the same → red
    const plan = (...ids: string[]) => ids.map((id) => ({ id })) as unknown as Parameters<Gate['toldThis']>[0], A = ['wss://a'];
    const rests = (to = A) => { let s = 0; while (gate.toldThis(plan('a', 'b'), to) && s < 5000) { s++; vi.setSystemTime(Date.now() + 1000); } return s; }, both = [...A, 'wss://b'];
    expect([gate.toldThis([]), gate.toldThis(plan('a', 'b'))], 'NOT AGAIN TO THE SAME premise').toEqual([false, false]);
    gate.toldSome(plan('a', 'b'), A);
    expect([gate.toldThis(plan('a', 'b')), gate.toldThis(plan('a', 'b'), A), gate.toldThis(plan('a', 'c'), A), gate.toldThis(plan('a', 'b'), both)], 'NOT AGAIN TO THE SAME').toEqual([true, true, false, false]);
    const each = [rests()]; for (let i = 0; i < 9; i++) { gate.toldSome(plan('a', 'b'), A); each.push(rests()); }
    expect(each, 'NOT AGAIN TO THE SAME not taken').toEqual([2, 4, 8, 16, 32, 64, 128, 256, 512, 600]);
    expect([gate.toldThis(plan('a', 'b')), gate.toldThis(plan('a', 'b'), A)], 'NOT AGAIN TO THE SAME rested').toEqual([true, false]);
    gate.toldSome(plan('c'), A); gate.toldSome(plan('a', 'b'), A); expect(rests(), 'NOT AGAIN TO THE SAME changed: from the start').toBe(2);
    gate.toldSome(plan('a', 'b'), A); gate.toldSome(plan('a', 'b'), both); expect(rests(both), 'NOT AGAIN TO THE SAME one relay more: from the start').toBe(2);
    gate.toldSome(plan('a', 'b'), A); gate.tookIt(); expect(rests(), 'NOT AGAIN TO THE SAME taken').toBe(600);
  });

  it('⭐ AT ONCE — what rests goes at once where a relay says it holds a later one, or the list is being changed, and at a tap', () => {
    // Mutation: either left out → red
    const log = [{ id: 'a' }] as unknown as Parameters<Gate['toldThis']>[0], A = ['wss://a'];
    for (const [why, then] of [['a later one', () => gate.lookAgain()], ['a tap', () => gate.tellAgain()]] as const) {
      gate.toldSome(log, A); gate.tookIt(); expect(gate.toldThis(log, A), `AT ONCE premise, ${why}`).toBe(true);
      then(); expect(gate.toldThis(log, A), `AT ONCE ${why}`).toBe(false);
    }
  });
});
