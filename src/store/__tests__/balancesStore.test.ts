// Batch 3 — what each loan owes, through the store: the journal's actions, the typed setters, a pull, the app opening and the day turning. The rule itself is
// tested in simulation/__tests__/balances.test.ts; a restore and its Undo in balancesRestore.test.ts. ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
const sent = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../../lib/nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => { sent.calls.push(name); }])));
import { useStore } from '../useStore';
import { persistOptions } from '../persistConfig';
import type { StoreState } from '../types';
import type { DayEvent } from '../../simulation/types';
import type { PlanEvent } from '../../lib/planEvents/types';
import { foldPlanEvents, unionPlanEvents } from '../../lib/planEvents/fold';
import { START, T0, DAY, MIN, HOUR, both, shown, world, type F, type Reading } from './balanceWorld';
import { toLocalISO } from '../../utils/format';

const st = () => useStore.getState();
const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const day = (n: number): string => toLocalISO(new Date(T0 + n * DAY));
const rd = (id: string, n: number, ts: number, reading: Partial<Reading['reading']>): DayEvent => ({ id, date: day(n), ts, kind: 'balanceReading', reading: { strikeBal: 0, strikeLtv: 0, ...reading } });
const loans = (s: StoreState = st()) => [s.advisorActualBlocBalance, s.advisorActualBlocBalanceAsOf, s.cbLoanBalance, s.cbLoanBalanceAsOf];
const coins = (s: StoreState = st()) => [s.strikeCollateralBtc, s.cbCollateralBtc];
/** What a journal action or a send would have changed, but the figures themselves. */
const kept = (s: StoreState = st()) => JSON.stringify([s.dayLog, s.planEvents, s.monthlyLog, s.planDirty, s.recordsDirty]);

beforeEach(() => { vi.useFakeTimers({ now: T0, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); useStore.setState({ ...START }, true); sent.calls.length = 0; });
afterEach(() => { vi.useRealTimers(); });

/** What a pull that brings nothing new does: the log folded, the journal set, both raw. */
const pulled = () => { st().applyPlanFold(foldPlanEvents(st().planEvents)); st().setDayLog(st().dayLog); st().setLastRecordsSyncAt(1); };
const words = (field: string, log: PlanEvent[] = st().planEvents) => log.filter((e) => e.field === field).map((e) => [e.value, e.by]);
/** The two events of a word on a balance: without `by`, one from before this piece. */
const old = (field: 'advisorActualBlocBalance' | 'cbLoanBalance', value: number, date: string | null, ts: number, by?: PlanEvent['by']): PlanEvent[] =>
  ([[field, value], [`${field}AsOf`, date]] as [PlanEvent['field'], unknown][]).map(([f, v]) => ({ id: `${f}-${ts}-0ld0`, ts, device: 'd', kind: 'set', field: f, value: v, ...(by ? { by } : {}) }));
/** Home and a phone as the version before left them: the words of their logs without `by`. */
const before = (w: ReturnType<typeof world>): void => { for (const d of ['home', 'phone']) w.on(d, () => useStore.setState({ planEvents: st().planEvents.map(({ by: _by, ...e }) => e) })); };

describe('⭐ SAID NOW IS NEVER BEHIND (D4)', () => {
  // Another device's reading, already here: its clock runs ten minutes ahead of this one's, or its day is a day on (another time zone).
  const theirs = (n: number, ts: number) => rd('theirs', n, ts, { strikeBal: 1000, strikeCollateral: 1, cbBal: 10_000, cbCollateral: 2 });
  for (const [what, n, ts] of [['in time: a clock ten minutes behind', 0, T0 + 10 * MIN], ['in day: a reading dated tomorrow', 1, T0 - HOUR]] as const) {
    it(`⭐ SAID NOW IS NEVER BEHIND, ${what} — a balance typed, a balance or coins read, Coinbase's coins: what is said now stands, here and on every device`, () => {
      // mutations: the typed setters back on todayLocalISO() → red; the time left out of saidNow → red; the reading, or Coinbase's coins, back on today and Date.now() → red
      const says: [string, () => void, () => unknown[]][] = [
        ['Strike typed', () => st().setAdvisorActualBlocBalance(777), () => shown(st(), 'strike')],
        ['Coinbase typed', () => st().setCbLoanBalance(777), () => shown(st(), 'cb')],
        ['Strike read', () => st().emitBalanceReading({ strikeBal: 777 }), () => shown(st(), 'strike')],
        ['Coinbase read', () => st().emitBalanceReading({ cbBal: 777 }), () => shown(st(), 'cb')],
        ['Strike\'s coins', () => st().emitBalanceReading({ strikeCollateral: 777 }), () => [st().getCurrentBtcHeld(), day(n)]],
        ['Coinbase\'s coins', () => st().setCbCollateralBtc(777), () => [st().cbCollateralBtc, day(n)]],
      ];
      for (const [who, act, is] of says) {
        useStore.setState({ ...START, dayLog: [theirs(n, ts)] }, true); pulled();
        act();
        expect(is(), `SAID NOW IS NEVER BEHIND ${who}`).toEqual([777, day(n)]);
        pulled();   // …and once worked out again
        expect(is(), `SAID NOW IS NEVER BEHIND ${who}, after a sync`).toEqual([777, day(n)]);
      }
    });
  }
  it('⭐ SAID NOW IS NEVER BEHIND, a balance typed elsewhere — on a clock ten minutes ahead, or for tomorrow: one read now stands over it', () => {
    // mutation: the typed words left out of what a reading answers → red
    for (const [n, ts] of [[0, T0 + 10 * MIN], [1, T0 - HOUR]] as const) {
      const log = [...old('advisorActualBlocBalance', 1000, day(n), ts, 'hand'), ...old('cbLoanBalance', 10_000, day(n), ts, 'hand')];
      for (const f of ['strike', 'cb'] as F[]) {
        useStore.setState({ ...START, planEvents: log }, true); pulled();
        st().emitBalanceReading(f === 'strike' ? { strikeBal: 777 } : { cbBal: 777 });
        expect(shown(st(), f), `SAID NOW IS NEVER BEHIND ${f}, one typed`).toEqual([777, day(n)]);
        pulled();
        expect(shown(st(), f), `SAID NOW IS NEVER BEHIND ${f}, one typed, after a sync`).toEqual([777, day(n)]);
      }
    }
  });
  it('⭐ SAID NOW IS NEVER BEHIND, coins — nor behind a deposit of that day logged on a clock that runs ahead: the total read now is the total', () => {
    // mutation: the moves left out of what a reading of the coins answers → red: 1.35
    useStore.setState({ ...START, dayLog: [theirs(0, T0 - HOUR), { id: 'm', date: day(0), ts: T0 + 10 * MIN, kind: 'deposit', target: 'strike', amount: 0.1 }] }, true); pulled();
    st().emitBalanceReading({ strikeCollateral: 1.25 });
    expect(st().getCurrentBtcHeld(), 'SAID NOW IS NEVER BEHIND a deposit').toBe(1.25);
  });
  it('⭐ SAID NOW IS NEVER BEHIND, and never past the figure\'s own words — a setting changed on a clock a month ahead: a balance typed now is said now, and one read since stands over it', () => {
    // mutations: a typed balance\'s time taken past the whole log → red: said a month on, it stands over every reading of its day; a journal action\'s note\'s → red, for the next one typed goes past the note
    const ahead: PlanEvent = { id: `income-${T0 + 30 * DAY}-0ld0`, ts: T0 + 30 * DAY, device: 'd', kind: 'set', field: 'income', value: 4000 };
    for (const [what, first] of [['the first thing said', () => {}], ['after an entry', () => st().addDayEvent(rd('a', -1, T0, { strikeBal: 1000, cbBal: 10_000 }))]] as const) {
      useStore.setState({ ...START, planEvents: [ahead] }, true); vi.setSystemTime(T0); first();
      vi.setSystemTime(T0 + HOUR); st().setAdvisorActualBlocBalance(777); st().setCbLoanBalance(888);
      expect(loans(), `SAID NOW IS NEVER BEHIND typed, ${what}`).toEqual([777, day(0), 888, day(0)]);
      vi.setSystemTime(T0 + 2 * HOUR); st().addDayEvent(rd('b', 0, T0 + 2 * HOUR, { strikeBal: 2000, cbBal: 20_000 }));
      expect(loans(), `SAID NOW IS NEVER BEHIND read since, ${what}`).toEqual([2000, day(0), 20_000, day(0)]);
    }
  });
  it('SAID NOW, and no further: one dated far ahead is not answered — the word stands from today, and that one from its day', () => {
    useStore.setState({ ...START, dayLog: [theirs(9, T0)] }, true); pulled();
    st().setAdvisorActualBlocBalance(777);
    expect(shown(st(), 'strike')).toEqual([777, day(0)]);
    vi.setSystemTime(T0 + 9 * DAY); st().settleToday();
    expect(shown(st(), 'strike')).toEqual([1000, day(9)]);
  });
});

describe('a sync', () => {
  it('⭐ A PULL SENDS NOTHING — two devices, each with what the other hasn\'t heard: both work out the same balances, and neither answers', () => {
    // mutations: a word written on the sync path (the balances' note in setDayLog or applyPlanFold) → red; the balances taken from the fold alone → red; the
    // journal set without them → red
    const w = world(['home', 'phone']);
    w.read('home', 2); w.settle();
    w.wait(HOUR); w.read('home', 0); w.wait(HOUR); w.type('phone', 'cb'); w.wait(HOUR); w.read('phone', 1);   // none of them heard of the others
    /** What a pull does to a device that owes nothing: whether it moved Strike's balance, or any; what is owed or sent after it; the words neither had said. */
    const pull = (d: string, brings = () => w.pull(d)) => {
      const had = new Set(['home', 'phone'].flatMap((x) => w.of(x).planEvents.map((e) => e.id))), was = w.of(d);
      w.on(d, () => useStore.setState({ planDirty: false, recordsDirty: false })); sent.calls.length = 0; brings();
      const is = w.of(d);
      return { strike: `${shown(is, 'strike')}` !== `${shown(was, 'strike')}`, moved: both(is) !== both(was), owes: [is.planDirty, is.recordsDirty, sent.calls.length], said: is.planEvents.filter((e) => !had.has(e.id)).length };
    };
    // The plan's words alone, as the live line brings them ahead of the journal: the phone's last is a note of yesterday's reading, which home's own of today is past.
    const back = w.fork(), words = () => w.on('home', () => { const log = unionPlanEvents(st().planEvents, w.of('phone').planEvents); st().setPlanEvents(log); st().applyPlanFold(foldPlanEvents(log)); });
    expect(pull('home', words), 'A PULL SENDS NOTHING the log\'s last word is no answer, and is not answered').toEqual({ strike: false, moved: true, owes: [false, false, 0], said: 0 }); back();
    w.sync('home');
    // …and the journal alone: the balances come as it is set, not at the pull's end.
    const then = w.fork();
    expect(pull('phone', () => w.on('phone', () => st().setDayLog(w.of('home').dayLog))), 'A PULL SENDS NOTHING the journal as it is set').toEqual({ strike: true, moved: true, owes: [false, false, 0], said: 0 }); then();
    expect(pull('phone'), 'A PULL SENDS NOTHING the phone hears of home\'s').toEqual({ strike: true, moved: true, owes: [false, false, 0], said: 0 });
    expect(pull('phone'), 'A PULL SENDS NOTHING …and once more').toEqual({ strike: false, moved: false, owes: [false, false, 0], said: 0 });
    w.sync('phone');
    expect(pull('home'), 'A PULL SENDS NOTHING home hears of the phone\'s').toEqual({ strike: false, moved: true, owes: [false, false, 0], said: 0 });
    w.settle();
    const right = [w.right('home', 'strike'), w.right('home', 'cb')];
    for (const d of ['home', 'phone']) {
      expect([shown(w.of(d), 'strike'), shown(w.of(d), 'cb')], `A PULL SENDS NOTHING ${d}`).toEqual(right);
      expect(pull(d), `A PULL SENDS NOTHING ${d}: nothing new`).toEqual({ strike: false, moved: false, owes: [false, false, 0], said: 0 });
    }
    expect(w.of('phone').planEvents.map((e) => e.id), 'A PULL SENDS NOTHING one log').toEqual(w.of('home').planEvents.map((e) => e.id));
  });

  it('⭐ THE JOURNAL ALONE — a new phone that got the journal and not the plan: it shows the newest reading, and when that one is corrected, moved or deleted on another device, what a phone that comes then shows', () => {
    // mutations: what the screen shows taken for a typed one, where a reading gave it → red: the figure since corrected stays, for as long as the plan is away; its
    // date kept where no reading is left → red
    const older = rd('a', -9, T0 - 9 * DAY, { strikeBal: 1000, cbBal: 10_000 }), read = rd('b', -5, T0 - 5 * DAY, { strikeBal: 1100, cbBal: 11_000 }), since = { ts: T0 + HOUR, at: read.ts };
    const brings = (dayLog: DayEvent[]) => { st().setDayLog(dayLog); st().setLastRecordsSyncAt(1); return loans(); };
    for (const [how, dayLog, right] of [
      ['corrected', [older, { ...rd('b', -5, 0, { strikeBal: 1200, cbBal: 12_000 }), ...since }], [1200, day(-5), 12_000, day(-5)]],
      ['moved to the day before', [older, { ...read, date: day(-6), ...since }], [1100, day(-6), 11_000, day(-6)]],
      ['deleted', [older], [1000, day(-9), 10_000, day(-9)]],
    ] as [string, DayEvent[], unknown[]][]) {
      for (const before of [true, false]) {
        useStore.setState({ ...START, planLoaded: false }, true); if (before) expect(brings([older, read]), 'THE JOURNAL ALONE its newest').toEqual([1100, day(-5), 11_000, day(-5)]);
        expect([brings(dayLog), st().planEvents], `THE JOURNAL ALONE ${how}, on a phone that ${before ? 'saw it before' : 'comes then'}`).toEqual([right, []]);
      }
    }
    useStore.setState({ ...START, planLoaded: false }, true); brings([older, read]);
    expect(brings([]), 'THE JOURNAL ALONE every reading deleted: the last figure, and no date').toEqual([1100, null, 11_000, null]);
  });
});

describe('the update: a plan kept until now', () => {
  it('⭐ OLD WORDS SETTLE ONCE — the last word without a mark is typed, or a reading\'s: the first journal action says which, on the journal as it was, and no later one says it again', () => {
    // mutations: settled on the journal as it IS → red (the deleted reading's figure would pass for a typed one); said at every action → red; not said → red;
    // the note for an app from before this piece worked out with that figure still taken for a typed one → red
    const read = rd('a', -5, T0 - 5 * DAY, { strikeBal: 1000, cbBal: 10_000 }), next = rd('b', -3, T0 - 3 * DAY, { strikeBal: 1100, cbBal: 11_000 });
    const log = [...old('advisorActualBlocBalance', 1000, day(-5), T0 - 5 * DAY + 1), ...old('cbLoanBalance', 10_000, day(-5), T0 - 5 * DAY + 1), ...old('cbLoanBalance', 11_000, day(-3), T0 - 3 * DAY + 1),
      ...old('advisorActualBlocBalance', 1100, day(-3), T0 - 3 * DAY + 1), ...old('advisorActualBlocBalance', 2222, day(-2), T0 - 2 * DAY)];
    // Strike's last word was typed two days ago; Coinbase's came of the reading of three days ago.
    useStore.setState({ ...START, dayLog: [read, next], planEvents: log }, true); pulled();
    expect(loans(), 'OLD WORDS SETTLE ONCE before').toEqual([2222, day(-2), 11_000, day(-3)]);
    st().deleteDayEvent('b');
    expect(loans(), 'OLD WORDS SETTLE ONCE after a delete').toEqual([2222, day(-2), 10_000, day(-5)]);
    expect([words('advisorActualBlocBalance').pop(), words('cbLoanBalance').pop(), words('cbLoanBalanceAsOf').pop()], 'OLD WORDS SETTLE ONCE the log\'s last word on each is what stands').toEqual([[2222, 'hand'], [10_000, 'reading'], [day(-5), 'reading']]);
    const hands = () => st().planEvents.filter((e) => e.by === 'hand').map((e) => [e.field, e.value, e.ts - T0]);
    const once = [['advisorActualBlocBalance', 2222, 1 - 2 * DAY], ['advisorActualBlocBalanceAsOf', day(-2), 1 - 2 * DAY]];
    expect(hands(), 'OLD WORDS SETTLE ONCE said again, a millisecond on').toEqual(once);
    vi.setSystemTime(T0 + HOUR); st().addDayEvent({ id: 'buy', date: day(0), ts: T0 + HOUR, kind: 'buy', amount: 0.001 });
    st().deleteDayEvent('a');
    expect(hands(), 'OLD WORDS SETTLE ONCE and not again').toEqual(once);
    expect(loans(), 'OLD WORDS SETTLE ONCE the readings gone').toEqual([2222, day(-2), 10_000, null]);
  });

  it('⭐ OLD WORDS SETTLE ONCE, one with no date — the sample a plan starts with, said in its log on the first day: nobody typed it, so when the one reading there was is deleted, its figure stays, and not $60,000', () => {
    // mutations: a word with no date taken for a typed one → red; said again as one → red; noted again where it is what the screen shows → red
    const sample = old('cbLoanBalance', 60_000, null, T0 - 9 * DAY), other: DayEvent = { id: 'b0', date: day(0), ts: T0, kind: 'buy', amount: 0.001 };
    useStore.setState({ ...START, planEvents: sample }, true); pulled(); st().addDayEvent(other);
    expect(words('cbLoanBalance'), 'OLD WORDS SETTLE ONCE no date: a new plan, and nothing to say').toEqual([[60_000, undefined]]);
    useStore.setState({ ...START, dayLog: [rd('a', -1, T0 - DAY, { strikeBal: 1000, cbBal: 10_000 })], planEvents: sample }, true); pulled();
    st().addDayEvent({ id: 'buy', date: day(0), ts: T0, kind: 'buy', amount: 0.001 });
    st().deleteDayEvent('a');
    expect([shown(st(), 'cb'), words('cbLoanBalance').filter(([, by]) => by === 'hand')], 'OLD WORDS SETTLE ONCE no date').toEqual([[10_000, null], []]);
  });

  it('⭐ OLD WORDS SETTLE ONCE, the other loan — a Coinbase balance typed says nothing of Strike\'s but what was typed here: one typed at home before the update and not heard of stands once it is; one typed on this phone before it stands too, whatever home logs next', () => {
    // mutations: what the journal gives of Strike noted with it → red: said now, that note goes over the balance typed at home; the one typed here left as it was → red: home\'s next note goes over it
    for (const where of ['home', 'phone'] as const) {
      const w = world(['home', 'phone']); w.read('home', 4); w.read('home', 3); w.settle(); const [first, second] = w.readings('home');
      // Typed at home: the log's last word on Strike is the older entry's again, as the version before could leave it. What the journal gives is news to it, so a note of it is said now.
      if (where === 'home') for (const d of ['home', 'phone']) w.on(d, () => useStore.setState({ planEvents: [...st().planEvents, ...old('advisorActualBlocBalance', first.reading.strikeBal, first.date, w.now())] }));
      w.wait(HOUR); w.type(where, 'strike'); before(w);
      w.wait(HOUR); w.type('phone', 'cb'); w.wait(HOUR); if (where === 'phone') w.drop('home', second);   // …and typed here: home deletes an entry, and its note is said now
      w.settle();
      for (const d of ['home', 'phone']) expect([shown(w.of(d), 'strike'), shown(w.of(d), 'cb')], `OLD WORDS SETTLE ONCE the other loan, typed on ${where}, seen on ${d}`).toEqual(w.typed.map((t) => [t.v, t.day]));
    }
  });

  it('⭐ OLD WORDS SETTLE ONCE, at their own time — a buy logged on the updated phone passes over no balance typed at home before the update and not sent yet; and a phone that holds the plan\'s log without the journal, and so takes a reading\'s word for a typed one, ends as home does', () => {
    // mutations: the note of what a reading gave said now, not a millisecond after its word → red: it goes over the balance typed at home; said under that word\'s own mark → red: one id, two contents, and the two never agree again
    for (const f of ['strike', 'cb'] as F[]) {
      const w = world(['home', 'phone']); w.read('home', 4); w.settle(); w.wait(HOUR); w.type('home', f); before(w);
      w.wait(HOUR); w.other('phone'); w.settle();
      for (const d of ['home', 'phone']) expect(shown(w.of(d), f), `OLD WORDS SETTLE ONCE at their own time, ${f}, seen on ${d}`).toEqual([w.typed[0].v, w.typed[0].day]);
    }
    const w = world(['home', 'phone']), id = w.read('home', 4); w.settle(); before(w);
    w.on('phone', () => useStore.setState({ dayLog: [] }));
    w.wait(HOUR); w.other('home'); w.other('phone'); w.settle();
    w.drop('home', w.readings('home').find((e) => e.id === id)!); w.settle();
    expect(both(w.of('phone')), 'OLD WORDS SETTLE ONCE at their own time, the journal not heard').toBe(both(w.of('home')));
  });

  it('⭐ FROM BEFORE THE LOG — a balance typed before the plan had a log, on a phone with no key: only the screen says it, and it stands as a typed one does, at opening and at an entry for an earlier day; the first one says it in the log', () => {
    // mutations: what the screen shows passed over where the log says nothing → red: the older reading takes its place, and it is lost for good; the day of the
    // update left out, or its time taken from the day's start → red: a balance typed that very day is
    const phone = { ...START, nostrPubkey: null, dayLog: [rd('a', -200, T0 - 200 * DAY, { strikeBal: 1000, cbBal: 10_000 })], advisorActualBlocBalance: 2222, advisorActualBlocBalanceAsOf: day(-190), cbLoanBalance: 10_000, cbLoanBalanceAsOf: day(-200) } as StoreState;
    const opened = { ...phone }; persistOptions.onRehydrateStorage!(opened)!(opened, undefined);
    expect([loans(opened), opened.planEvents], 'FROM BEFORE THE LOG at opening').toEqual([[2222, day(-190), 10_000, day(-200)], []]);
    useStore.setState(opened, true);
    st().addDayEvent(rd('b', -195, T0, { strikeBal: 1500, cbBal: 15_000 }));
    expect(loans(), 'FROM BEFORE THE LOG an entry for an earlier day: Strike\'s was typed after it; Coinbase\'s was a reading\'s').toEqual([2222, day(-190), 15_000, day(-195)]);
    const hands = () => st().planEvents.filter((e) => e.by === 'hand').map((e) => [e.field, e.value, toLocalISO(new Date(e.ts - 1))]);
    const once = [['advisorActualBlocBalance', 2222, day(-190)], ['advisorActualBlocBalanceAsOf', day(-190), day(-190)]];
    expect(hands(), 'FROM BEFORE THE LOG said in the log, on its day').toEqual(once);
    vi.setSystemTime(T0 + HOUR); st().deleteDayEvent('b'); st().deleteDayEvent('a');
    expect([loans(), hands()], 'FROM BEFORE THE LOG the readings gone: the typed one stands, once said; the other keeps its figure alone').toEqual([[2222, day(-190), 10_000, null], once]);
    st().addDayEvent(rd('c', 0, T0 + HOUR, { strikeBal: 3000, cbBal: 30_000 }));
    expect(loans(), 'FROM BEFORE THE LOG and a reading of today stands').toEqual([3000, day(0), 30_000, day(0)]);
    // …and where the first thing done is to delete the one reading there is: Coinbase's figure was that one's, so its date goes with it.
    useStore.setState({ ...phone }, true); st().deleteDayEvent('a');
    expect(loans(), 'FROM BEFORE THE LOG its only reading deleted first').toEqual([2222, day(-190), 10_000, null]);
    st().addDayEvent({ id: 'buy', date: day(0), ts: T0 + HOUR, kind: 'buy', amount: 0.001 });
    expect(loans(), 'FROM BEFORE THE LOG …and an entry later').toEqual([2222, day(-190), 10_000, null]);
    // …and typed the very day of the update, after that morning's reading: it stands, until one is read after it.
    const today = { ...phone, dayLog: [...phone.dayLog, rd('m', 0, T0 - 2 * HOUR, { strikeBal: 1700, cbBal: 17_000 })], advisorActualBlocBalanceAsOf: day(0), cbLoanBalance: 17_000, cbLoanBalanceAsOf: day(0) } as StoreState;
    persistOptions.onRehydrateStorage!(today)!(today, undefined);
    expect(loans(today), 'FROM BEFORE THE LOG typed that very day, at opening').toEqual([2222, day(0), 17_000, day(0)]);
    for (const other of [true, false]) {
      useStore.setState(today, true);
      if (other) { st().addDayEvent({ id: 'buy', date: day(0), ts: T0 + HOUR, kind: 'buy', amount: 0.001 }); expect(loans(), 'FROM BEFORE THE LOG typed that very day, and an entry').toEqual([2222, day(0), 17_000, day(0)]); }
      st().addDayEvent(rd('d', 0, T0 + HOUR, { strikeBal: 3500, cbBal: 35_000 }));
      expect(loans(), `FROM BEFORE THE LOG typed that very day, and one read since${other ? '' : ', the first entry'}`).toEqual([3500, day(0), 35_000, day(0)]);
    }
  });

  it('⭐ PUT AWAY — a liquidation price typed before goes with the first journal action, once: 0 and no date, for an older app works it out from there', () => {
    // mutations: left where it was → red; put away at every action → red; put away by a pull → red
    const typed = { cbLiquidationPrice: 51_000, cbLiquidationPriceAsOf: day(-9), planEvents: ([['cbLiquidationPrice', 51_000], ['cbLiquidationPriceAsOf', day(-9)]] as [PlanEvent['field'], unknown][]).map(([field, value]): PlanEvent => ({ id: `${field}-${T0 - 9 * DAY}-0ld0`, ts: T0 - 9 * DAY, device: 'd', kind: 'set', field, value })) };
    useStore.setState({ ...START, ...typed }, true); pulled();
    const price = () => [st().cbLiquidationPrice, st().cbLiquidationPriceAsOf, words('cbLiquidationPrice'), words('cbLiquidationPriceAsOf')];
    expect(price(), 'PUT AWAY not by a pull').toEqual([51_000, day(-9), [[51_000, undefined]], [[day(-9), undefined]]]);
    st().addDayEvent({ id: 'buy', date: day(0), ts: T0, kind: 'buy', amount: 0.001 });
    const away = [0, null, [[51_000, undefined], [0, undefined]], [[day(-9), undefined], [null, undefined]]];
    expect(price(), 'PUT AWAY').toEqual(away);
    vi.setSystemTime(T0 + HOUR); st().addDayEvent({ id: 'buy2', date: day(0), ts: T0 + HOUR, kind: 'buy', amount: 0.001 });
    expect(price(), 'PUT AWAY once').toEqual(away);
  });

  it('⭐ IN ORDER, NOTHING MOVES — a year of readings, both lenders each time: each entry sets what it says, and no sync, no opening, no day\'s turn and no update ever moves a balance or a date', () => {
    // mutations: a figure said a day off, or worked out from another entry → red; anything written on a sync → red
    const w = world(['home', 'phone']);
    const open = (d: string): string => { const state = { ...w.of(d) }; persistOptions.onRehydrateStorage!(state)!(state, undefined); return both(state); };
    for (let k = 0; k < 52; k++) {
      const by = k % 3 === 0 ? 'phone' : 'home', id = w.read(by), e = w.readings(by).find((x) => x.id === id)!, is = JSON.stringify([[e.reading.strikeBal, e.date], [e.reading.cbBal, e.date]]);
      const says = (when: string): void => { for (const d of ['home', 'phone']) expect(both(w.of(d)), `IN ORDER, NOTHING MOVES week ${k}, ${d}, ${when}`).toBe(is); };
      expect(both(w.of(by)), `IN ORDER, NOTHING MOVES week ${k}, logged`).toBe(is);
      w.settle(); says('synced');
      w.other(by); w.settle(); says('a buy after it');
      w.wait(3 * DAY); w.on('home', () => st().settleToday()); says('days later');
      expect([open('home'), open('phone')], `IN ORDER, NOTHING MOVES week ${k}, opened`).toEqual([is, is]);
      // The update: the same plan as `main` left it, its words without a mark.
      const before = w.of('home').planEvents.map(({ by: _by, ...old }) => old as PlanEvent);
      useStore.setState({ ...w.of('home'), planEvents: before }, true); vi.setSystemTime(w.now()); pulled();
      expect(both(st()), `IN ORDER, NOTHING MOVES week ${k}, updated`).toBe(is);
      st().addDayEvent({ id: `u${k}`, date: w.day(0), ts: w.now(), kind: 'buy', amount: 0.001 });
      expect(both(st()), `IN ORDER, NOTHING MOVES week ${k}, updated, and an entry`).toBe(is);
      w.wait(4 * DAY);
    }
    expect(w.of('home').planEvents.filter((e) => e.by === 'hand'), 'IN ORDER, NOTHING MOVES nobody typed').toEqual([]);
  });
});

describe('⭐ WHEN ITS DAY COMES, IT COUNTS (D7)', () => {
  // A phone with no key: nothing pulls, so nothing else works the balances out. Six days on, the reading dated five days ahead has come to its day.
  const log = [rd('was', -1, T0 - DAY, { strikeBal: 1000, strikeCollateral: 1, cbBal: 2000, cbCollateral: 2 }), rd('ahead', 5, T0, { strikeBal: 1500, strikeCollateral: 1.5, cbBal: 2500, cbCollateral: 2.5 })];
  const WAS = [1000, day(-1), 2000, day(-1)], COME = [1500, day(5), 2500, day(5)];
  const phone = { ...START, nostrPubkey: null, dayLog: log, advisorActualBlocBalance: 1000, advisorActualBlocBalanceAsOf: day(-1), cbLoanBalance: 2000, cbLoanBalanceAsOf: day(-1), strikeCollateralBtc: 1, cbCollateralBtc: 2 } as StoreState;
  const open = (s: StoreState): StoreState => { const state = { ...s }; persistOptions.onRehydrateStorage!(state)!(state, undefined); return state; };

  it('⭐ WHEN ITS DAY COMES, IT COUNTS, at opening — the balances and the coins are worked out from what the phone holds, and nothing is written for it', () => {
    expect(loans(open(phone)), 'WHEN ITS DAY COMES the day it was logged').toEqual(WAS);
    vi.setSystemTime(T0 + 6 * DAY);
    const opened = open(phone);
    expect([loans(opened), coins(opened)], 'WHEN ITS DAY COMES at opening').toEqual([COME, [1.5, 2.5]]);
    expect(kept(opened), 'WHEN ITS DAY COMES nothing written').toBe(kept(phone));
  });

  it('⭐ WHEN ITS DAY COMES, IT COUNTS, on the open screen — when the local day turns; nothing is written, nothing is owed, nothing is sent', () => {
    useStore.setState(phone, true);
    st().settleToday();
    expect([loans(), coins()], 'WHEN ITS DAY COMES not before').toEqual([WAS, [1, 2]]);
    vi.setSystemTime(T0 + 6 * DAY);
    st().settleToday();
    expect([loans(), coins()], 'WHEN ITS DAY COMES the day turned').toEqual([COME, [1.5, 2.5]]);
    expect(kept(), 'WHEN ITS DAY COMES nothing written').toBe(kept(phone));
    expect(sent.calls, 'WHEN ITS DAY COMES nothing sent').toEqual([]);
    useStore.setState(phone, true); st().setLastRecordsSyncAt(1);
    expect(loans(), 'WHEN ITS DAY COMES a pull that brought nothing new').toEqual(COME);
  });

  it('⭐ WHEN ITS DAY COMES, IT COUNTS, and a day that brings nothing leaves the store alone — a page open in another tab since the morning would save its older copy of the plan over this one\'s', () => {
    // mutation: the figures set whether they moved or not → red
    useStore.setState({ ...phone, dayLog: log.slice(0, 1) }, true); vi.setSystemTime(T0 + 6 * DAY);
    const before = st(); st().settleToday();
    expect(st() === before, 'WHEN ITS DAY COMES nothing moved, nothing set').toBe(true);
    useStore.setState(phone, true); const due = st(); st().settleToday();
    expect([st() === due, loans()], 'WHEN ITS DAY COMES premise: what comes to its day is set').toEqual([false, COME]);
  });

  it('⭐ DELETED TAKES ITS DATE, the figure on the screen — a reading whose day has come, with nothing written for it, then deleted with no other left: its figure stays, not an older one\'s', () => {
    // mutation: the last figure looked for in the log alone → red
    const w = world(['phone']), was = w.read('phone', 4), ahead = w.read('phone', -10), its = w.readings('phone').find((e) => e.id === ahead)!;
    w.wait(HOUR); w.drop('phone', w.readings('phone').find((e) => e.id === was)!); w.wait(10 * DAY); w.on('phone', () => st().settleToday());
    expect(shown(w.of('phone'), 'strike'), 'DELETED TAKES ITS DATE premise: its day has come').toEqual([its.reading.strikeBal, its.date]);
    w.drop('phone', its); expect(['strike', 'cb'].map((f) => shown(w.of('phone'), f as F)), 'DELETED TAKES ITS DATE the figure on the screen').toEqual([[its.reading.strikeBal, null], [its.reading.cbBal, null]]);
  });

  it('⭐ WHEN ITS DAY COMES, IT COUNTS, never on a viewer\'s app — it shows the owner\'s figures as they came', () => {
    vi.setSystemTime(T0 + 6 * DAY);
    const viewer = { ...phone, viewerMode: true } as StoreState;   // a phone that held a plan of its own, and is a viewer now
    useStore.setState(viewer, true);
    st().settleToday();
    expect([loans(), coins()], 'WHEN ITS DAY COMES a viewer, the day turned').toEqual([WAS, [1, 2]]);
    expect(loans(open(viewer)), 'WHEN ITS DAY COMES a viewer, at opening').toEqual(WAS);
  });

  it('⭐ WHEN ITS DAY COMES, IT COUNTS, who asks — the app\'s frame, on the day its own clock says', () => {
    const shell = stripComments(readFileSync('src/components/Layout/AppShell.tsx', 'utf8'));
    expect(shell, 'WHEN ITS DAY COMES the frame').toMatch(/const today = useLocalDay\(\);\s*useEffect\(\(\) => \{ useStore\.getState\(\)\.settleToday\(\); \}, \[today\]\);/);
  });
});
