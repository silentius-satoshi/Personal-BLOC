import { describe, it, expect, vi, afterEach } from 'vitest';
import { mergeRecords, nextJournalStamp, standsOver, NOTES_KEPT, type RecordsState } from '../mergeRecords';
import type { MonthlyLogEntry, DayEvent } from '../types';

const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;

function makeEntry(month: number, overrides: Partial<MonthlyLogEntry> = {}): MonthlyLogEntry {
  return {
    month,
    date:           `2026-0${month}-01`,
    btcBought:      0.01,
    income:         500,
    paydown:        0,
    strikeBal:      month * 1000,
    strikeLtv:      0.10,
    loggedAt:       NOW - 10 * DAY,
    btcHeld:        0,
    expensesActual: 3500,
    ...overrides,
  };
}

const state = (entries: MonthlyLogEntry[], deletions: Record<number, number> = {}): RecordsState =>
  ({ entries, deletions, dayLog: [], dayLogDeletions: {} });

// --- P3 dayLog fixtures ---
const ev = (id: string, ts: number, amount = 100): DayEvent => ({ id, ts, date: '2026-01-05', kind: 'draw', amount });
const dlState = (dayLog: DayEvent[], dayLogDeletions: Record<string, number> = {}): RecordsState =>
  ({ entries: [], deletions: {}, dayLog, dayLogDeletions });

describe('mergeRecords', () => {
  it('remote-only month unions in alongside local months', () => {
    const out = mergeRecords(state([makeEntry(1)]), state([makeEntry(2)]), { preferLocalOnTie: false });
    expect(out.entries.map((e) => e.month)).toEqual([1, 2]);
  });

  it('local-only month survives a remote payload that lacks it', () => {
    const out = mergeRecords(state([makeEntry(1), makeEntry(3)]), state([makeEntry(1)]), { preferLocalOnTie: false });
    expect(out.entries.map((e) => e.month)).toEqual([1, 3]);
  });

  it('newer updatedAt wins — remote newer', () => {
    const local  = makeEntry(1, { updatedAt: 1000, btcBought: 0.01 });
    const remote = makeEntry(1, { updatedAt: 2000, btcBought: 0.99 });
    const out = mergeRecords(state([local]), state([remote]), { preferLocalOnTie: true });
    expect(out.entries[0].btcBought).toBe(0.99);
  });

  it('newer updatedAt wins — local newer', () => {
    const local  = makeEntry(1, { updatedAt: 3000, btcBought: 0.01 });
    const remote = makeEntry(1, { updatedAt: 2000, btcBought: 0.99 });
    const out = mergeRecords(state([local]), state([remote]), { preferLocalOnTie: false });
    expect(out.entries[0].btcBought).toBe(0.01);
  });

  it('legacy fallback: entries without updatedAt compare by loggedAt', () => {
    const local  = makeEntry(1, { loggedAt: 1000, btcBought: 0.01 });   // makeEntry sets no updatedAt
    const remote = makeEntry(1, { loggedAt: 5000, btcBought: 0.99 });
    const out = mergeRecords(state([local]), state([remote]), { preferLocalOnTie: true });
    expect(out.entries[0].btcBought).toBe(0.99);
  });

  it('exact tie honors preferLocalOnTie both ways', () => {
    const local  = makeEntry(1, { updatedAt: 2000, btcBought: 0.01 });
    const remote = makeEntry(1, { updatedAt: 2000, btcBought: 0.99 });
    expect(mergeRecords(state([local]), state([remote]), { preferLocalOnTie: true }).entries[0].btcBought).toBe(0.01);
    expect(mergeRecords(state([local]), state([remote]), { preferLocalOnTie: false }).entries[0].btcBought).toBe(0.99);
  });

  it('tombstone newer than entry → month deleted, tombstone kept', () => {
    const entry = makeEntry(5, { updatedAt: NOW - 2 * DAY });
    const out = mergeRecords(state([entry]), state([], { 5: NOW - DAY }), { preferLocalOnTie: true });
    expect(out.entries).toHaveLength(0);
    expect(out.deletions[5]).toBe(NOW - DAY);
  });

  it('entry newer than tombstone → entry survives, tombstone dropped', () => {
    const entry = makeEntry(5, { updatedAt: NOW });
    const out = mergeRecords(state([entry]), state([], { 5: NOW - DAY }), { preferLocalOnTie: true });
    expect(out.entries.map((e) => e.month)).toEqual([5]);
    expect(out.deletions[5]).toBeUndefined();
  });

  it('a tombstone stays, however old: at 91 days (it went, until Batch 7a), and at 3 years', () => {
    const out = mergeRecords(state([], { 4: NOW - 91 * DAY }), state([], { 2: NOW - 1095 * DAY }), { preferLocalOnTie: true });
    expect(out.deletions).toEqual({ 2: NOW - 1095 * DAY, 4: NOW - 91 * DAY });
  });

  it('⭐ STAMP (A3-6) — nextJournalStamp is at least one past every stamp it supersedes, and never behind the clock', () => {
    const future = Date.now() + 3_600_000;   // the copy written on a device whose clock ran an hour fast
    expect(nextJournalStamp(future), 'past the copy it replaces').toBe(future + 1);
    expect(nextJournalStamp(future, future + 5), 'past every stamp it supersedes').toBe(future + 6);
    const t = nextJournalStamp(undefined, 0);
    expect(t, 'the clock when nothing is newer').toBeGreaterThanOrEqual(NOW);
    expect(t).toBeLessThanOrEqual(Date.now());
  });

  it('output entries sorted ascending by month', () => {
    const out = mergeRecords(state([makeEntry(7), makeEntry(2)]), state([makeEntry(5)]), { preferLocalOnTie: false });
    expect(out.entries.map((e) => e.month)).toEqual([2, 5, 7]);
  });

  it('string-keyed tombstone (as from JSON.parse) still deletes its month', () => {
    const remote: RecordsState = { entries: [], deletions: JSON.parse(`{"5": ${NOW - DAY}}`), dayLog: [], dayLogDeletions: {} };
    const local = state([makeEntry(5, { updatedAt: NOW - 2 * DAY })]);
    const out = mergeRecords(local, remote, { preferLocalOnTie: true });
    expect(out.entries).toHaveLength(0);
    expect(out.deletions[5]).toBe(NOW - DAY);
  });
});

describe('mergeRecords — dayLog (P3)', () => {
  it('union by id — both local-only and remote-only events survive (sorted by ts)', () => {
    const out = mergeRecords(dlState([ev('a', 1000)]), dlState([ev('b', 2000)]), { preferLocalOnTie: false });
    expect(out.dayLog.map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('same id — higher ts wins (edit replaces in place)', () => {
    const out = mergeRecords(dlState([ev('a', 1000, 100)]), dlState([ev('a', 2000, 999)]), { preferLocalOnTie: true });
    expect(out.dayLog).toHaveLength(1);
    expect((out.dayLog[0] as Extract<DayEvent, { kind: 'draw' | 'paydown' }>).amount).toBe(999);
  });

  it('exact ts tie → local wins (independent of preferLocalOnTie)', () => {
    const out = mergeRecords(dlState([ev('a', 1000, 100)]), dlState([ev('a', 1000, 999)]), { preferLocalOnTie: false });
    expect((out.dayLog[0] as Extract<DayEvent, { kind: 'draw' | 'paydown' }>).amount).toBe(100);
  });

  it('tombstone strictly newer than the event → event suppressed, tombstone kept', () => {
    const out = mergeRecords(
      dlState([ev('a', NOW - 2 * DAY)]),
      dlState([], { a: NOW - DAY }),
      { preferLocalOnTie: true },
    );
    expect(out.dayLog).toHaveLength(0);
    expect(out.dayLogDeletions.a).toBe(NOW - DAY);
  });

  it('event at/after its tombstone (edit-after-delete) → survives, stale tombstone dropped', () => {
    const out = mergeRecords(
      dlState([ev('a', NOW)]),
      dlState([], { a: NOW - DAY }),
      { preferLocalOnTie: true },
    );
    expect(out.dayLog.map((e) => e.id)).toEqual(['a']);
    expect(out.dayLogDeletions.a).toBeUndefined();
  });

  it('a dayLog tombstone stays, however old: at 91 days (it went, until Batch 7a), and at 3 years', () => {
    const out = mergeRecords(dlState([], { a: NOW - 91 * DAY }), dlState([], { b: NOW - 1095 * DAY }), { preferLocalOnTie: true });
    expect(out.dayLogDeletions).toEqual({ a: NOW - 91 * DAY, b: NOW - 1095 * DAY });
  });

  it('idempotent — merge(merge(a,b),b) === merge(a,b) for dayLog + tombstones', () => {
    const a = dlState([ev('a', 1000), ev('c', 3000)], { x: NOW - DAY });
    const b = dlState([ev('b', 2000), ev('a', 2500, 555)], { c: NOW - 2 * DAY });
    const once  = mergeRecords(a, b, { preferLocalOnTie: false });
    const twice = mergeRecords(once, b, { preferLocalOnTie: false });
    expect(twice.dayLog).toEqual(once.dayLog);
    expect(twice.dayLogDeletions).toEqual(once.dayLogDeletions);
  });
});

// ── Batch 7a (BL105; spec `pbloc-spec-batch-7a-v1`, rules 1 and 2) ──

/** As the sync merges: by content, and whatever `recordsDirty` says, which no longer settles a tie. */
const sync = (a: RecordsState, b: RecordsState, preferLocalOnTie = false): RecordsState => mergeRecords(a, b, { preferLocalOnTie, byContent: true });

describe('⭐ ONE ANSWER (Batch 7a)', () => {
  it('⭐ ONE ANSWER — of two copies of an entry, or of a month, under one stamp the same one stands on every device, whichever came first and whatever is unsent there; a restore keeps the device\'s own', () => {
    // Mutations: the tie to this device's own, or to the other's → red: two devices, two versions, and each sends its own over the other's · by content in a restore too → red, the last
    const mac = { ...dlState([ev('a', 1000, 100)]), entries: [makeEntry(1, { updatedAt: 2000, income: 700 })] }, phone = { ...dlState([ev('a', 1000, 999)]), entries: [makeEntry(1, { updatedAt: 2000, income: 300 })] };
    const said = (r: RecordsState) => [(r.dayLog[0] as { amount: number }).amount, r.entries[0].income];
    for (const dirty of [true, false]) expect([said(sync(mac, phone, dirty)), said(sync(phone, mac, dirty))], `ONE ANSWER, unsent here: ${dirty}`).toEqual([[999, 700], [999, 700]]);
    expect([said(mergeRecords(mac, phone, { preferLocalOnTie: true })), said(mergeRecords(phone, mac, { preferLocalOnTie: true }))], 'ONE ANSWER a restore').toEqual([[100, 700], [999, 300]]);
    // The same words in another order are the same copy: neither stands over the other, or a device would take its own back for news at every pull.
    const [one, other] = [{ id: 'a', ts: 1, amount: 5 }, { amount: 5, ts: 1, id: 'a' }];
    expect([standsOver(one, other), standsOver(other, one), standsOver({ ...one, amount: 6 }, other), standsOver(other, { ...one, amount: 6 })], 'ONE ANSWER the same words').toEqual([false, false, true, false]);
  });

  it('⭐ ONE ANSWER — 4,000 invented sets of three journals, their stamps so few that ties are common: in any order, in either grouping, and merged once more, the three give one journal; entries, months and deletions', () => {
    // Mutations: a tie to either side → red · a deletion that wins at its entry's own stamp on one path only → red
    let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pick = (n: number) => Math.floor(rnd() * n), clock = () => NOW - pick(5) * 1000 - (rnd() < 0.2 ? 200 * DAY : 0);
    const some = <T,>(n: number, make: () => T): T[] => Array.from({ length: pick(n) }, make), notes = (of: () => string) => Object.fromEntries(some(3, () => [of(), clock()]));
    const journal = (): RecordsState => ({
      dayLog: [...new Map(some(4, () => ev(`e${pick(4)}`, clock(), pick(4))).map((e) => [e.id, e])).values()], dayLogDeletions: notes(() => `e${pick(4)}`),
      entries: [...new Map(some(3, () => makeEntry(1 + pick(3), { updatedAt: clock(), income: pick(4) })).map((e) => [e.month, e])).values()], deletions: notes(() => String(1 + pick(3))),
    });
    const seen = { ties: 0, tiedMonths: 0, deleted: 0, atOneStamp: 0 };
    for (let n = 0; n < 4000; n++) {
      const [a, b, c] = [journal(), journal(), journal()], all = sync(sync(a, b), c, rnd() < 0.5);
      const ways = { 'another order': sync(sync(c, a), b), 'the last first': sync(c, sync(b, a)), 'the other grouping': sync(a, sync(b, c)), 'merged once more': sync(all, b), 'and over': sync(b, all) };
      for (const [how, is] of Object.entries(ways)) expect(is, `ONE ANSWER #${n}, ${how}`).toEqual(all);
      const pair = a.dayLog.flatMap((x) => b.dayLog.filter((y) => y.id === x.id && y.ts === x.ts && JSON.stringify(x) !== JSON.stringify(y)));
      if (pair.length) seen.ties++; if (a.entries.some((x) => b.entries.some((y) => y.month === x.month && y.updatedAt === x.updatedAt && y.income !== x.income))) seen.tiedMonths++;
      if (Object.keys(all.dayLogDeletions).length + Object.keys(all.deletions).length) seen.deleted++; if (a.dayLog.some((x) => b.dayLogDeletions[x.id] === x.ts)) seen.atOneStamp++;
    }
    expect(Object.entries(seen).filter(([, n]) => n < 100), `ONE ANSWER non-vacuity: ${JSON.stringify(seen)}`).toEqual([]);
  });
});

describe('⭐ STAYS DELETED (Batch 7a)', () => {
  afterEach(() => { vi.useRealTimers(); });
  const read = { ...ev('read', NOW - 130 * DAY), kind: 'balanceReading', reading: { strikeBal: 80_000 } } as unknown as DayEvent;

  it('⭐ STAYS DELETED — an entry and a month deleted a hundred days ago, on every other device; a tablet put away since before that brings neither back, whoever merges, and however often they have merged since', () => {
    // Mutation: a note let go of at 90 days → red, all: the slip is back on every device, and the balance it states
    const tablet: RecordsState = { ...dlState([read, ev('stays', NOW - 129 * DAY)]), entries: [makeEntry(2, { updatedAt: NOW - 130 * DAY })] };
    let mac: RecordsState = { ...dlState([ev('stays', NOW - 129 * DAY)], { read: NOW - 100 * DAY }), deletions: { 2: NOW - 100 * DAY } };
    for (let n = 0; n < 5; n++) mac = sync(mac, n % 2 ? mac : dlState([]));
    for (const [who, is] of [['the tablet', sync(tablet, mac)], ['the Mac', sync(mac, tablet)], ['a phone new to it', sync(sync(dlState([]), tablet), mac)], ['and the other way round', sync(sync(dlState([]), mac), tablet)]] as const) {
      expect([is.dayLog.map((e) => e.id), is.entries, is.dayLogDeletions, is.deletions], `STAYS DELETED ${who}`).toEqual([['stays'], [], { read: NOW - 100 * DAY }, { 2: NOW - 100 * DAY }]);
    }
  });

  it('⭐ STAYS DELETED, THE 401ST NOTE — the newest four hundred of a kind stay, however old, and beside them any under 90 days; of a kind: a month\'s takes no entry\'s place. By count, so every device keeps the same ones, whatever order they came in', () => {
    // Mutations: 399 or 401 kept → red · the oldest kept → red · the young ones past the count let go of → red · by the order they came in → red
    const old = (n: number): [string, number][] => Array.from({ length: n }, (_, i) => [`d${String(i).padStart(3, '0')}`, NOW - 100 * DAY - i * DAY]);   // d000 the newest
    const kept = (all: [string, number][]) => Object.keys(sync(dlState([], Object.fromEntries(all)), dlState([])).dayLogDeletions).sort(), names = (all: [string, number][]) => all.map(([id]) => id).sort();
    expect(NOTES_KEPT).toBe(400);
    expect([kept(old(400)), kept(old(401))], 'THE 401ST NOTE').toEqual([names(old(400)), names(old(400))]);
    expect(kept([...old(401)].reverse()), 'THE 401ST NOTE in another order').toEqual(names(old(400)));
    const young: [string, number][] = Array.from({ length: 410 }, (_, i) => [`y${i}`, NOW - i * 1000]);
    expect(kept([...old(5), ...young]), 'THE 401ST NOTE any under 90 days').toEqual(names(young));
    const both = sync({ ...dlState([], Object.fromEntries(old(400))), deletions: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, NOW - (500 + i) * DAY])) }, dlState([]));
    expect([Object.keys(both.dayLogDeletions).length, Object.keys(both.deletions).length], 'THE 401ST NOTE each kind apart').toEqual([400, 30]);
    // Two devices that heard of them one at a time, each in its own order, and met: the same four hundred.
    const heard = (order: [string, number][]) => order.reduce((has, [id, at]) => sync(has, dlState([], { [id]: at })), dlState([]));
    const all = old(405), mac = heard(all), phone = heard([...all].reverse());
    expect([mac.dayLogDeletions, sync(mac, phone).dayLogDeletions], 'THE 401ST NOTE on two devices').toEqual([phone.dayLogDeletions, phone.dayLogDeletions]);
  });

  it('⭐ STAYS DELETED, ONE CLOCK WRONG — a device whose clock is a year ahead, or a year behind, lets go of none and brings nothing back', () => {
    // Mutation: a note let go of by this device's clock → red, the first: a year ahead, every one is old
    const tablet = dlState([read]), mac = dlState([], { read: NOW - 3 * DAY });
    for (const days of [365, -365]) {
      vi.useFakeTimers({ now: NOW + days * DAY, toFake: ['Date'] });
      const there = sync(mac, dlState([])); expect([there.dayLogDeletions, sync(tablet, there).dayLog, sync(there, tablet).dayLog], `ONE CLOCK WRONG by ${days} days`).toEqual([{ read: NOW - 3 * DAY }, [], []]);
    }
  });
});
