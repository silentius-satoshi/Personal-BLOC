// Batch 3 — a backup restored, and its Undo: what becomes of the two balances and of cold storage, here and on every device once all have synced. The
// backup's words join the log as if its phone had synced one last time (R4 in lib/backup/restorePlan.ts); an Undo takes back those words, and those alone
// (R5, D5). ⚠ SYNTHETIC figures throughout (the repo is public).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../lib/nostr/syncEngine', () => Object.fromEntries(['publishPlanEventsNow', 'schedulePlanPublish', 'schedulePrefsPublish', 'publishRecordsNow', 'scheduleRecordsPublish'].map((name) => [name, () => {}])));
import { useStore } from '../useStore';
import { settled } from '../dailyRouting';
import { planRestore, undoPutsBack } from '../../lib/backup/restorePlan';
import { PLAN_LOG_BUDGET_BYTES } from '../../lib/planEvents/compact';
import { T0, DAY, HOUR, MIN, SEC, both, mulberry, shown, world, type F, type Reading } from './balanceWorld';
import type { PlanEvent } from '../../lib/planEvents/types';

const st = () => useStore.getState();
beforeEach(() => { vi.useFakeTimers({ now: T0, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); });

/** Both devices, in one line each: the two balances with their dates. */
const all = (w: ReturnType<typeof world>, names = ['home', 'phone']) => names.map((d) => both(w.of(d)));
/** A plan two devices share: a reading of both loans four days ago. */
const shared = () => { const w = world(['home', 'phone']); w.read('home', 4); w.settle(); w.wait(HOUR); return w; };

describe('a phone is lost, and its backup goes on a new one', () => {
  /** What the lost phone had, that nobody heard of but the backup: both balances typed, a reading corrected. And home, which typed one of them since. */
  const lost = () => {
    const w = shared(); w.read('phone', 2); w.wait(HOUR); w.sync('phone'); w.wait(MIN); w.sync('home');
    w.wait(DAY); w.type('phone', 'cb'); w.wait(MIN); w.type('phone', 'strike'); w.wait(HOUR); w.fix('phone', w.readings('phone')[1]); w.wait(HOUR);
    const b = w.export('phone');
    w.wait(HOUR); w.type('home', 'strike'); w.wait(MIN); w.sync('home'); w.wait(HOUR);   // and home went on
    w.fresh('phone');
    return { w, b };
  };
  it('⭐ RESTORE FIRST OR SIGN IN FIRST — the same two balances either way, on both devices, and the right ones', () => {
    // mutations: the backup's words left out → red (Coinbase's); said at the restore's own time, not their own → red (Strike's: home's was typed after it)
    const ends = (['restore first', 'sign in first'] as const).map((way) => {
      const { w, b } = lost();
      if (way === 'sign in first') { w.sync('phone'); w.wait(MIN); }
      w.restore('phone', b); w.settle();
      const right = JSON.stringify([w.right('home', 'strike'), w.right('home', 'cb')]);
      expect(all(w), `RESTORE FIRST OR SIGN IN FIRST: ${way}`).toEqual([right, right]);
      return right;
    });
    expect(ends[0], 'RESTORE FIRST OR SIGN IN FIRST one answer').toBe(ends[1]);
  });
  it('⭐ TWICE IS ONCE — the same file again changes nothing: no balance, no word in the log, nothing counted', () => {
    // mutation: a word already there brought again → red
    const { w, b } = lost(); w.restore('phone', b); w.wait(MIN);
    const was = w.of('phone'), again = w.restore('phone', b), is = w.of('phone');
    expect(both(is), 'TWICE IS ONCE the balances').toBe(both(was));
    const dated = (s = is) => s.planEvents.filter((e) => /Balance|coldStorage/.test(e.field) && e.field !== 'advisorMonthStartBalance').map((e) => e.id);
    expect(dated(), 'TWICE IS ONCE no word added').toEqual(dated(was));
    expect([again.settingsChanged, again.undoable], 'TWICE IS ONCE nothing counted').toEqual([0, false]);
  });
});

describe('⭐ WHAT COMES IN AFTER A RESTORE — the others\' words and their journal: each balance is worked out again on every device, and none answers', () => {
  // mutations: the note of a restored balance taken for a typed one → red; a typed one passed over → red; a balance kept for its restore's sake → red.
  // (Asked here since batch 3: until then a restore left a record of what it had set, and followed it through the next syncs — restoreMerge's v1.7 to v1.10.)
  type W = ReturnType<typeof world>;
  type Pair = [number, string | null];
  const entry = (w: W, d: string, id: string): Reading => w.readings(d).find((e) => e.id === id)!;
  const said = (w: W, d: string, id: string, f: F = 'strike'): Pair => { const e = entry(w, d, id); return [(f === 'strike' ? e.reading.strikeBal : e.reading.cbBal)!, e.date]; };
  const typed = (w: W, d: string): Pair => [w.type(d, 'strike'), w.day(0)];
  /** `r0`: a reading of four days ago, on both. The phone that is lost then logged `n` today. `lost()`: it is backed up, and gone. `restore()`: its backup goes on the other phone (at the end, if the story doesn't say when). */
  type Story = (w: W, n: string, lost: () => void, restore: () => void, anotherBack: boolean) => Pair;
  const play = (what: string, heard: 'home' | 'both, and deleted at home', story: Story, f: F = 'strike') => {
    for (const anotherBack of heard === 'home' ? [false, true] : [false]) {   // with the switch on, for an entry that says no balance, and has no say in it
      const w = shared(), tag = `${what}${anotherBack ? ', another entry brought back' : ''}`;
      if (anotherBack) { w.other('home'); w.settle(); }
      w.copy('old', 'home'); const n = w.read('old'); w.wait(MIN); w.sync('old'); w.wait(MIN); w.sync('home'); w.wait(MIN);
      if (heard !== 'home') { w.sync('phone'); w.wait(HOUR); }
      let b = w.export('old'), restored = false;
      const lost = () => { b = w.export('old'); w.wait(HOUR); if (heard !== 'home') { w.drop('home', entry(w, 'home', n)); w.wait(MIN); w.sync('home'); w.wait(MIN); w.sync('phone'); w.wait(HOUR); } };
      const restore = () => {
        w.wait(HOUR); restored = true; const buy = w.of('phone').dayLog.find((e) => e.kind === 'buy');
        if (anotherBack) { w.on('phone', () => st().deleteDayEvent(buy!.id)); w.wait(MIN); }
        const c = w.restore('phone', b, anotherBack || heard !== 'home'); expect(c.revived, `${tag}: premise, what came back`).toBe(anotherBack || heard !== 'home' ? 1 : 0); w.wait(MIN);
      };
      const want = story(w, n, lost, restore, anotherBack); if (!restored) restore();
      w.settle();
      expect(['home', 'phone'].map((d) => shown(w.of(d), f)), tag).toEqual([want, want]);
      expect(w.right('phone', f), `${tag}: what was read and typed says the same`).toEqual(want[1] === null ? null : want);
      for (const d of ['home', 'phone']) {
        const log = w.of(d).planEvents.length; w.on(d, () => useStore.setState({ planDirty: false })); w.pull(d);
        expect([w.of(d).planDirty, w.of(d).planEvents.length], `${tag}: nothing said for it, ${d}`).toEqual([false, log]);
      }
    }
  };

  const home: [string, Story][] = [
    ['untouched', (w, n, lost) => { lost(); return said(w, 'home', n); }],
    ['its reading deleted', (w, n, lost) => { lost(); w.drop('home', entry(w, 'home', n)); return said(w, 'home', 'r0'); }],
    ['…corrected', (w, n, lost) => { lost(); w.fix('home', entry(w, 'home', n)); return said(w, 'home', n); }],
    ['…moved to an earlier day', (w, n, lost) => { lost(); w.fix('home', entry(w, 'home', n), 2); return said(w, 'home', n); }],
    ['…gone past', (w, _n, lost) => { lost(); w.wait(DAY); return said(w, 'home', w.read('home')); }],
    // (With another entry brought back: that is a later action, here, where nobody has heard of the deletions. The figure it leaves is then the last one said.)
    ['every reading deleted: the last figure, and no date', (w, n, lost, _restore, back) => { lost(); const [its] = said(w, 'home', n), [last] = said(w, 'home', 'r0'); w.drop('home', entry(w, 'home', n)); w.wait(MIN); w.drop('home', entry(w, 'home', 'r0')); return [back ? its : last, null]; }],
    ['a reading for an earlier day logged', (w, n, lost) => { lost(); w.read('home', 2); return said(w, 'home', n); }],
    ['…after the restore', (w, n, lost, restore) => { lost(); restore(); w.wait(HOUR); w.read('home', 2); return said(w, 'home', n); }],
  ];
  for (const [what, story] of home) it(`⭐ WHAT COMES IN AFTER A RESTORE — its balance is a reading's; at home, not heard of here: ${what}`, () => play(`at home, ${what}`, 'home', story));
  it('⭐ WHAT COMES IN AFTER A RESTORE — its reading deleted at home, where the newest left says nothing of that loan: the older one that does', () =>
    play('a Strike-only reading left', 'home', (w, n, lost) => { lost(); w.read('home', 1, false); w.drop('home', entry(w, 'home', n)); return said(w, 'home', 'r0', 'cb'); }, 'cb'));

  const onTheLostPhone: [string, Story][] = [
    ['after that day\'s reading, which is deleted at home', (w, n, lost) => { const t = typed(w, 'old'); lost(); w.drop('home', entry(w, 'home', n)); return t; }],
    ['…which is corrected at home since: it was said later (the last of the spec\'s limits)', (w, n, lost) => { const t = typed(w, 'old'); lost(); w.fix('home', entry(w, 'home', n)); return t; }],
    ['…with one for an earlier day logged at home since', (w, _n, lost) => { const t = typed(w, 'old'); lost(); w.read('home', 2); return t; }],
    ['…after another typed at home that day', (w, _n, lost) => { typed(w, 'home'); w.wait(HOUR); const t = typed(w, 'old'); lost(); return t; }],
    ['…before another typed at home that day', (w, _n, lost) => { typed(w, 'old'); lost(); return typed(w, 'home'); }],
    ['…before one read at home that day', (w, _n, lost) => { typed(w, 'old'); lost(); return said(w, 'home', w.read('home')); }],
  ];
  for (const [what, story] of onTheLostPhone) it(`⭐ WHAT COMES IN AFTER A RESTORE — a balance typed on the lost phone ${what}`, () => play(`typed there ${what}`, 'home', story));

  const since: [string, Story][] = [
    ['typed at home, then read on the lost phone later that day: the reading\'s', (w, _n, lost) => { typed(w, 'home'); w.wait(HOUR); const m = w.read('old'), is = said(w, 'old', m); lost(); return is; }],
    ['read at home, then on the lost phone later that day: the later one\'s', (w, _n, lost) => { w.read('home'); w.wait(HOUR); const m = w.read('old'), is = said(w, 'old', m); lost(); return is; }],
    ['typed here since the restore, its reading deleted at home', (w, n, lost, restore) => { lost(); w.drop('home', entry(w, 'home', n)); restore(); return typed(w, 'phone'); }],
    ['typed at home since the restore', (w, _n, lost, restore) => { lost(); restore(); w.wait(HOUR); return typed(w, 'home'); }],
  ];
  for (const [what, story] of since) it(`⭐ WHAT COMES IN AFTER A RESTORE — ${what}`, () => play(what, 'home', story));

  const broughtBack: [string, Story][] = [
    ['what its deletion had set', (w, n, lost) => { lost(); return said(w, 'old', n); }],
    ['a reading for an earlier day, logged at home', (w, n, lost) => { lost(); w.read('home', 2); return said(w, 'old', n); }],
    ['a balance typed at home that day, after it', (w, _n, lost) => { lost(); return typed(w, 'home'); }],
    ['…a day later', (w, _n, lost) => { lost(); w.wait(DAY); return typed(w, 'home'); }],
    ['a newer reading at home', (w, _n, lost) => { lost(); w.wait(DAY); return said(w, 'home', w.read('home')); }],
    ['it is deleted again at home', (w, n, lost, restore) => { lost(); restore(); w.settle(); w.drop('home', entry(w, 'home', n)); return said(w, 'home', 'r0'); }],
    ['…and the older one with it: the last figure, and no date', (w, n, lost, restore) => { lost(); restore(); w.settle(); w.drop('home', entry(w, 'home', n)); w.wait(MIN); const [last] = said(w, 'home', 'r0'); w.drop('home', entry(w, 'home', 'r0')); return [last, null]; }],
  ];
  for (const [what, story] of broughtBack) it(`⭐ WHAT COMES IN AFTER A RESTORE — a reading deleted at home and brought back here; then ${what}`, () => play(`brought back; ${what}`, 'both, and deleted at home', story));

  it('⭐ WHAT COMES IN AFTER A RESTORE — a reading put back on the lost phone after its deletion: its copy there is the newer, so it comes back without the switch, and its balance with it', () => {
    const w = shared(); w.copy('old', 'home'); const n = w.read('old'), was = entry(w, 'old', n), its: Pair = [was.reading.strikeBal, was.date]; w.settle('old', 'home', 'phone'); w.wait(HOUR);
    w.drop('phone', was); w.settle('phone', 'home', 'old'); w.wait(HOUR); w.undrop('old', was); const b = w.export('old'); w.wait(HOUR);   // put back there, and nobody heard
    expect(shown(w.of('phone'), 'strike'), 'PUT BACK THERE premise: deleted everywhere else').toEqual(said(w, 'phone', 'r0'));
    const c = w.restore('phone', b); expect([c.revived, c.days.broughtBack, shown(w.of('phone'), 'strike')], 'PUT BACK THERE without the switch').toEqual([0, 1, its]);
    w.settle(); expect(['home', 'phone'].map((d) => shown(w.of(d), 'strike')), 'PUT BACK THERE on both').toEqual([its, its]);
  });
  it('⭐ WHAT COMES IN AFTER A RESTORE — two backups of two lost phones, a balance typed on each, restored on two devices: the one typed last, on both', () => {
    const w = shared(); w.copy('old', 'home'); w.copy('older', 'home'); w.wait(HOUR);
    w.type('older', 'strike'); const first = w.export('older'); w.wait(HOUR); const last = typed(w, 'old'), second = w.export('old'); w.wait(HOUR);
    w.restore('phone', second); w.wait(HOUR); w.restore('home', first); w.settle();   // …whichever is restored last
    expect(['home', 'phone'].map((d) => shown(w.of(d), 'strike'))).toEqual([last, last]);
  });
});

describe('the Undo', () => {
  it('⭐ UNDO TAKES BACK ONLY ITS OWN — a balance goes back where the journal lets it; one the journal sets stays, and is named; the entries stay', () => {
    // mutations: a balance the journal sets put back over it → red; the journal touched → red; one left alone not counted → red
    const w = shared();
    w.copy('old', 'home'); w.wait(HOUR); w.type('old', 'cb'); w.read('old', 1, false); w.wait(HOUR);   // another phone, offline: Coinbase typed, Strike read
    const b = w.export('old'), was = [shown(w.of('phone'), 'strike'), shown(w.of('phone'), 'cb')], typed = w.typed[0].v, read = w.readings('old')[1];
    const c = w.restore('phone', b);
    expect(shown(w.of('phone'), 'cb'), 'UNDO TAKES BACK ONLY ITS OWN premise: restored').toEqual([typed, w.day(0)]);
    expect([c.settingsChanged, c.undoable], 'UNDO TAKES BACK ONLY ITS OWN a figure and its date are one').toEqual([2, true]);
    const journal = w.of('phone').dayLog; w.wait(MIN);
    const u = w.undo('phone');
    expect(shown(w.of('phone'), 'cb'), 'UNDO TAKES BACK ONLY ITS OWN Coinbase is back').toEqual(was[1]);
    expect(shown(w.of('phone'), 'strike'), 'UNDO TAKES BACK ONLY ITS OWN Strike is the journal\'s').toEqual([read.reading.strikeBal, read.date]);
    expect(u, 'UNDO TAKES BACK ONLY ITS OWN the count').toEqual({ putBack: 1, left: 0, follows: 1, stays: ['advisorActualBlocBalance'], moves: [] });
    expect(w.of('phone').dayLog, 'UNDO TAKES BACK ONLY ITS OWN the journal').toBe(journal);
    w.settle();
    expect(all(w), 'UNDO TAKES BACK ONLY ITS OWN on both').toEqual(Array(2).fill(JSON.stringify([[read.reading.strikeBal, read.date], was[1]])));
  });

  it('⭐ NO UNDO TO PROMISE — where every balance the restore moved is one the journal would set again, none is promised and no record is left', () => {
    // mutation: promised wherever a balance moved → red
    const w = shared(); w.copy('old', 'home'); w.wait(HOUR); w.read('old', 1); const b = w.export('old');
    const c = w.restore('phone', b);
    expect([c.settingsChanged, c.undoable, w.of('phone').restoreUndo], 'NO UNDO TO PROMISE').toEqual([2, false, null]);
  });
  it('⭐ FROM BEFORE THE LOG — a phone with no key, its balance typed before the plan had a log and nothing said since: an older backup doesn\'t take it; a newer one does, and the Undo puts it back with its day', () => {
    // mutation: what the screen shows passed over where the log says nothing → red: the older backup's takes its place
    const w = world(['phone']), phone = () => useStore.setState({ nostrPubkey: null, nostrAuthEnabled: false, dayLog: [{ id: 'buy', date: w.day(200), ts: w.now() - 200 * DAY, kind: 'buy', amount: 0.001 }], planEvents: [], restoreUndo: null, advisorActualBlocBalance: 2222, advisorActualBlocBalanceAsOf: w.day(190), cbLoanBalanceAsOf: null } as never);
    const file = (back: number, value: number) => ({ knew: new Set<number>(), file: { ...w.export('phone').file, plan: { settings: { advisorActualBlocBalance: value, advisorActualBlocBalanceAsOf: w.day(back) }, records: { monthlyLog: [], deletedMonths: {}, dayLog: [], deletedDayEvents: {} } } } });
    w.on('phone', phone);
    const older = w.restore('phone', file(195, 900));
    expect([shown(w.of('phone'), 'strike'), older.keptDiffering], 'FROM BEFORE THE LOG an older backup').toEqual([[2222, w.day(190)], ['advisorActualBlocBalance']]);
    w.on('phone', phone);
    const newer = w.restore('phone', file(100, 3333));
    expect([shown(w.of('phone'), 'strike'), newer.undoable], 'FROM BEFORE THE LOG a newer one').toEqual([[3333, w.day(100)], true]);
    w.wait(MIN);
    expect([w.undo('phone').putBack, shown(w.of('phone'), 'strike')], 'FROM BEFORE THE LOG undone: the figure and its day').toEqual([1, [2222, w.day(190)]]);
  });
  it('⭐ THE SAME FIGURE, A LATER DAY — the backup brings a reading of the very balance shown here, and a typed one over it: the Undo is promised, and that balance is back, dated by the reading', () => {
    // mutation: promised only where the figure comes back with the date it had → red (found by HISTORIES in restoreMerge.test.ts, seed 1047)
    const w = shared(), [was] = shown(w.of('phone'), 'strike'); w.copy('old', 'home'); w.wait(HOUR);
    w.read('old', 2, false, was); w.wait(HOUR); w.type('old', 'strike');
    const c = w.restore('phone', w.export('old')); w.wait(MIN);
    expect([shown(w.of('phone'), 'strike')[0], c.undoable], 'THE SAME FIGURE, A LATER DAY promised').toEqual([w.typed[0].v, true]);
    expect([undoPutsBack(w.of('phone'), w.of('phone').restoreUndo!, w.now()), w.undo('phone').putBack, shown(w.of('phone'), 'strike')], 'THE SAME FIGURE, A LATER DAY offered, and back').toEqual([1, 1, [was, w.day(2)]]);
  });
});

describe('what the screens say of it (§4.5)', () => {
  const offered = (w: ReturnType<typeof world>) => undoPutsBack(w.of('phone'), w.of('phone').restoreUndo!, w.now());
  /** Another phone, offline: a plan setting changed, Coinbase's balance typed, Strike's read. */
  const other = () => { const w = shared(); w.copy('old', 'home'); w.wait(HOUR); w.on('old', () => { st().setIncome(5000); st().setExpenses(2500); }); w.type('old', 'cb'); w.read('old', 1, false); w.wait(HOUR); return w; };
  it('⭐ THE OFFER — the Undo card counts what would go back as things stand: a figure and its date once, a balance the journal sets not at all', () => {
    // mutations: every field that changed counted → red (a figure and its date are two); a balance the journal sets counted → red
    const w = other(); const c = w.restore('phone', w.export('old')); w.wait(MIN);
    expect(c.settingsChanged, 'THE OFFER premise: income, expenses and both balances changed').toBe(4);
    expect(offered(w), 'THE OFFER').toBe(3);
    const back = w.fork(); expect(w.undo('phone').putBack, 'THE OFFER is what the tap does').toBe(3); back();
    w.on('phone', () => st().setExpenses(2600));                                       // one changed since: the newer word, left as it is
    expect([offered(w), w.undo('phone').putBack], 'THE OFFER less one changed since').toEqual([2, 2]);
  });
  it('⭐ THE OFFER, NONE — a newer reading heard since sets the only balance it would have put back: nothing is offered', () => {
    const w = shared(); w.copy('old', 'home'); w.wait(HOUR); w.type('old', 'cb'); const b = w.export('old'); w.wait(HOUR);
    w.restore('phone', b); expect(offered(w), 'THE OFFER, NONE premise: one to put back').toBe(1);
    w.wait(HOUR); w.read('home'); w.settle();
    expect(offered(w), 'THE OFFER, NONE').toBe(0);
  });
  it('⭐ WHAT IT OWES A WORD — the loan switched off; a balance the restore set, never one of this device\'s own that stands', () => {
    // mutations: said whenever a backup is restored → red; never said → red
    const w = shared(); w.copy('old', 'home'); w.wait(HOUR); w.on('old', () => st().setHasCbLoan(false)); const b = w.export('old');
    const c = w.restore('phone', b); expect([c.cbLoanOff, c.balancesSet], 'WHAT IT OWES A WORD the loan alone').toEqual([true, false]);
    expect(w.of('phone').hasCbLoan, 'WHAT IT OWES A WORD premise: off').toBe(false);
    const again = w.restore('phone', b); expect([again.cbLoanOff, again.balancesSet], 'WHAT IT OWES A WORD once it is off').toEqual([false, false]);
    w.wait(HOUR); w.type('old', 'strike'); w.wait(MIN);
    expect(w.restore('phone', w.export('old')).balancesSet, 'WHAT IT OWES A WORD a balance set').toBe(true);
    w.fresh('new'); expect(w.restore('new', w.export('old')).balancesSet, 'WHAT IT OWES A WORD on a new phone').toBe(true);
  });
  it('⭐ WHAT IT OWES A WORD, an entry brought back — a reading put back with the switch sets the balance: the last step says to check it, and no Undo is promised that would then put nothing back', () => {
    // mutations: counted before the entries are back → red; the switch's part left out of the promise's count → red
    const had = (w: ReturnType<typeof world>, id: string) => w.readings('phone').find((e) => e.id === id)!;
    const a = shared(), read = a.read('home'); a.settle(); a.copy('old', 'phone'); a.wait(HOUR); a.drop('phone', had(a, read));
    const again = a.fork(); expect(a.restore('phone', a.export('old')).balancesSet, 'WHAT IT OWES A WORD the entry left out').toBe(false); again();
    const c = a.restore('phone', a.export('old'), true);
    expect([c.revived, c.revivedMoved, c.balancesSet], 'WHAT IT OWES A WORD the entry back, both balances its').toEqual([1, 2, true]);

    const w = shared(); w.type('home', 'strike'); w.wait(HOUR); const later = w.read('home'); w.copy('old', 'home'); w.sync('home');
    w.wait(MIN); w.pull('phone', false); w.drop('phone', had(w, later)); w.wait(HOUR);   // this phone heard of the reading, not of the balance typed before it
    const b = w.export('old'), back = w.fork(), plain = w.restore('phone', b); w.wait(MIN);
    expect([plain.undoable, plain.undoableAnyway, w.undo('phone').putBack], 'WHAT IT OWES A WORD the typed one set, and undone').toEqual([true, false, 1]);
    back(); w.restore('phone', b, true); w.wait(MIN);
    expect(w.undo('phone').putBack, 'WHAT IT OWES A WORD the reading brought back sets it now').toBe(0);
    w.on('old', () => st().setIncome(5000));
    expect(planRestore(w.of('phone'), w.export('old').file).counts.undoableAnyway, 'WHAT IT OWES A WORD a setting that is no balance').toBe(true);
  });
  it('⭐ THE SAME BACKUP ON TWO DEVICES — undone on one, the other\'s stands: the balance is the newest in the plan, and is never said to be the journal\'s', () => {
    // mutation: every balance left as restored put down to the journal → red
    const w = shared(); w.copy('old', 'home'); w.wait(HOUR); w.type('old', 'cb'); const b = w.export('old'); w.wait(HOUR);
    w.restore('phone', b); w.wait(MIN); w.restore('home', b); w.wait(MIN); w.settle();
    expect(w.undo('phone'), 'THE SAME BACKUP ON TWO DEVICES').toEqual({ putBack: 0, left: 0, follows: 1, stays: [], moves: ['cbLoanBalance'] });
    expect(shown(w.of('phone'), 'cb')).toEqual([w.typed[0].v, w.typed[0].day]);
  });
});

describe('⭐ THE BACKUP\'S WORD ALONE (D5)', () => {
  const typedOf = (w: ReturnType<typeof world>, k: number): [number, string] => [w.typed[k].v, w.typed[k].day];
  /** A backup whose phone typed Strike's balance `at` hours from now; the plan's other two know nothing of it. */
  const backup = () => { const w = shared(); w.copy('old', 'home'); return w; };
  /** What an app from before this piece put in the log in one action: no word on who said it, and one mark on it all. */
  const before = (mark: string, ts: number, pairs: readonly (readonly [string, unknown, number?])[]) => pairs.map(([field, value, at = ts]) => ({ id: `${field}-${at}-${mark}`, ts: at, device: 'd', kind: 'set', field, value }) as PlanEvent);
  /** What a restore on the version before leaves on the phone: every setting its file holds, said now, and the balance, when the backup said it — one mark on them all (this one sorts
   *  after any the app makes) — and an Undo with no names. `income`: the one setting it changes, by so much. */
  const older = (w: ReturnType<typeof world>, said = w.now(), income = 0): [number, string] => {
    const was = shown(w.of('phone'), 'strike'), had = w.of('phone').income, after: [number, string] = [5_000, w.day(0)], at = w.now(), figure = 'advisorActualBlocBalance' as const, date = 'advisorActualBlocBalanceAsOf' as const;
    w.on('phone', () => useStore.setState({
      planEvents: [...st().planEvents, ...before('zz0d', at, [['income', had + income], [figure, after[0], said], [date, after[1], said]])], planDirty: true, income: had + income, [figure]: after[0], [date]: after[1],
      restoreUndo: { at, exportedAt: new Date(said).toISOString(), pubkey: st().nostrPubkey, units: [...(income ? [[{ field: 'income', before: had, after: had + income }]] : []), [{ field: figure, before: was[0], after: after[0] }, { field: date, before: was[1], after: after[1] }]] },
    }));
    return after;
  };

  it('⭐ THE BACKUP\'S WORD ALONE — another device typed BEFORE it, and is heard only after the Undo: that balance stands', () => {
    // mutation: a mark that voids every word before it → red
    const w = backup();
    w.type('home', 'strike'); w.wait(HOUR); w.type('old', 'strike');                    // home's, unsent; then the backup's
    const b = w.export('old'); w.wait(HOUR);
    w.restore('phone', b); w.wait(MIN); const u = w.undo('phone');
    expect([shown(w.of('phone'), 'strike')[1], u.putBack], 'THE BACKUP\'S WORD ALONE premise: undone').toEqual([w.day(4), 1]);
    w.settle();
    for (const d of ['home', 'phone']) expect(shown(w.of(d), 'strike'), `THE BACKUP'S WORD ALONE typed before it, ${d}`).toEqual(typedOf(w, 0));
  });

  it('⭐ THE BACKUP\'S WORD ALONE — another device typed before it, on the version before, and is heard before the Undo: whoever then logs a buy, that balance stands once the backup\'s is undone', () => {
    // mutation: an old word judged by every word in the log alone → red: the last one is the backup\'s, so home\'s is not said again as typed, and the note of what the journal gives goes over it
    for (const logs of ['phone', 'home'] as const) {
      const w = backup(); w.type('home', 'strike'); w.on('home', () => useStore.setState({ planEvents: st().planEvents.map(({ by: _by, ...e }) => e) })); w.wait(HOUR);
      w.type('old', 'strike'); const b = w.export('old'); w.wait(HOUR);
      w.restore('phone', b); w.settle(); w.wait(HOUR); w.other(logs);
      expect(['home', 'phone'].map((d) => shown(w.of(d), 'strike')), `THE BACKUP'S WORD ALONE a buy at ${logs}, premise: the backup's, typed later`).toEqual([typedOf(w, 1), typedOf(w, 1)]);
      w.wait(MIN); w.undo('phone'); w.settle();
      for (const d of ['home', 'phone']) expect(shown(w.of(d), 'strike'), `THE BACKUP'S WORD ALONE a buy at ${logs}, ${d}`).toEqual(typedOf(w, 0));
    }
  });

  it('⭐ THE BACKUP\'S WORD ALONE — and one typed AFTER it, before the restore or between the restore and the Undo, unheard here', () => {
    // mutation: the balance of before said again at the Undo's time → red
    for (const when of ['before the restore', 'before the Undo'] as const) {
      const w = backup(); w.type('phone', 'strike'); w.wait(HOUR);                       // this phone's own typed balance: what the Undo goes back to
      w.type('old', 'strike'); const b = w.export('old'); w.wait(HOUR);
      if (when === 'before the restore') w.type('home', 'strike');
      w.wait(HOUR); w.restore('phone', b); w.wait(HOUR);
      if (when === 'before the Undo') w.type('home', 'strike');
      w.wait(HOUR); w.undo('phone');
      expect(shown(w.of('phone'), 'strike'), `THE BACKUP'S WORD ALONE ${when}: undone`).toEqual(typedOf(w, 0));
      w.settle();
      for (const d of ['home', 'phone']) expect(shown(w.of(d), 'strike'), `THE BACKUP'S WORD ALONE ${when}, ${d}`).toEqual(typedOf(w, 2));
    }
  });

  it('⭐ THE BACKUP\'S WORD ALONE — a balance that stands again is not said again: it keeps the time it was typed at', () => {
    // mutation: the old balance written as typed again, at the backup's time or the Undo's → red: it would go over one typed elsewhere in between
    const w = backup(); w.type('phone', 'strike'); const typedAt = w.now(); w.wait(HOUR); w.type('old', 'strike'); const b = w.export('old'); w.wait(HOUR);
    w.restore('phone', b); w.wait(MIN); w.undo('phone');
    const hands = w.of('phone').planEvents.filter((e) => e.field === 'advisorActualBlocBalance' && e.by === 'hand' && e.value === w.typed[0].v).map((e) => e.ts);
    expect(hands, 'THE BACKUP\'S WORD ALONE its time').toEqual([typedAt]);
  });

  it('⭐ THE BACKUP\'S WORD ALONE — the phone it came from is alive: what was typed there, at that same moment, stands', () => {
    // mutation: the words named by their time alone → red
    const w = backup(); w.type('old', 'strike'); const b = w.export('old'); w.wait(HOUR);
    w.restore('phone', b); w.wait(MIN); w.undo('phone'); w.settle('home', 'phone', 'old');
    for (const d of ['home', 'phone', 'old']) expect(shown(w.of(d), 'strike'), `THE BACKUP'S WORD ALONE its own phone, ${d}`).toEqual(typedOf(w, 0));
  });

  it('⭐ THE BACKUP\'S WORD ALONE — undone, then the same file again: it counts again, and can be undone again', () => {
    // mutation: a word an Undo took back read as one the log has already → red (where this phone had noted a reading since: the backup's word then stays in the log)
    for (const since of [false, true]) {
      const w = backup(); w.type('old', 'strike'); const b = w.export('old'); w.wait(HOUR); if (since) w.read('phone', 2); const was = shown(w.of('phone'), 'strike'); w.wait(HOUR);
      for (let k = 0; k < 2; k++) {
        w.restore('phone', b); expect(shown(w.of('phone'), 'strike'), `THE BACKUP'S WORD ALONE restored, ${k}, ${since}`).toEqual(typedOf(w, 0)); w.wait(MIN);
        w.undo('phone'); expect(shown(w.of('phone'), 'strike'), `THE BACKUP'S WORD ALONE undone, ${k}, ${since}`).toEqual(was); w.wait(MIN);
      }
    }
  });

  it('⭐ THE BACKUP\'S WORD ALONE — the backup held an Undo of its own, of a balance heard here: it takes that balance back here too; undone, the balance stands again', () => {
    // mutation: a mark that was taken back itself still takes back → red
    const w = backup(); w.type('old', 'strike'); const first = w.export('old'), was = shown(w.of('home'), 'strike'); w.wait(HOUR);
    w.restore('phone', first); w.settle(); expect(shown(w.of('home'), 'strike'), 'THE BACKUP\'S WORD ALONE premise: heard at home').toEqual(typedOf(w, 0)); w.wait(MIN);
    w.undo('phone'); const second = w.export('phone'); w.wait(HOUR); w.fresh('phone');   // its Undo is in its backup alone: the phone is lost
    w.restore('home', second); expect(shown(w.of('home'), 'strike'), 'THE BACKUP\'S WORD ALONE its own Undo, here too').toEqual(was); w.wait(MIN);
    w.undo('home'); w.wait(MIN); expect(shown(w.of('home'), 'strike'), 'THE BACKUP\'S WORD ALONE that Undo undone').toEqual(typedOf(w, 0));
    w.settle(); for (const d of ['home', 'phone']) expect(shown(w.of(d), 'strike'), `THE BACKUP'S WORD ALONE that Undo undone, ${d}`).toEqual(typedOf(w, 0));
  });

  it('⭐ THE BACKUP\'S WORD ALONE — cold storage too: the total typed elsewhere before the backup\'s stands once it is heard', () => {
    // mutation: cold storage's total said again at the Undo → red
    const w = backup(), cold = (d: string) => [w.of(d).coldStorageBtc, w.of(d).coldStorageBtcAsOf];
    w.on('home', () => st().setColdStorageBtc(0.25)); const at = w.now(); w.wait(HOUR); w.on('old', () => st().setColdStorageBtc(0.75)); const b = w.export('old'); w.wait(HOUR);
    w.restore('phone', b); expect(cold('phone')[0], 'THE BACKUP\'S WORD ALONE premise: cold storage restored').toBe(0.75); w.wait(MIN);
    w.undo('phone'); expect(cold('phone'), 'THE BACKUP\'S WORD ALONE cold storage undone').toEqual([0, null]);
    w.settle();
    for (const d of ['home', 'phone']) expect(cold(d), `THE BACKUP'S WORD ALONE cold storage, ${d}`).toEqual([0.25, at]);
  });

  it('⭐ THE BACKUP\'S WORD ALONE — an Undo left by the version before: its record names no words, and what it wrote is found by what it says', () => {
    // mutations: a record without names takes nothing back → red; a balance some reading gave taken for the restore\'s (the version before wrote it with Coinbase\'s price, under one mark) → red
    const w = backup(); w.type('phone', 'strike'); const was = shown(w.of('phone'), 'strike'); w.wait(HOUR);
    const at = w.now(), figure = 'advisorActualBlocBalance', date = `${figure}AsOf`;
    w.on('phone', () => useStore.setState({ planEvents: [...st().planEvents.map(({ by: _by, ...e }) => e), ...before('0a0a', at - 30 * MIN, [[figure, 5_000], [date, w.day(0)], ['cbLiquidationPrice', 60_000]]), ...before('0b0b', at - MIN, [[figure, was[0]], [date, was[1]]])] }));
    older(w); w.wait(MIN);
    expect([w.undo('phone').putBack, shown(w.of('phone'), 'strike')], 'THE BACKUP\'S WORD ALONE an older record').toEqual([1, was]);
    expect(w.of('phone').planEvents.find((e) => e.by === 'none' && e.field === 'advisorActualBlocBalance')?.of, 'THE BACKUP\'S WORD ALONE an older record, the restore\'s word alone, and what would settle it').toEqual([`${at}-zz0d`, `${at + 1}-zz0d`]);
    w.settle();
    expect(all(w), 'THE BACKUP\'S WORD ALONE an older record, on both').toEqual(Array(2).fill(both(w.of('phone'))));
    expect(shown(w.of('home'), 'strike')).toEqual(was);
  });

  it('⭐ THE BACKUP\'S WORD ALONE — …by the mark all that restore wrote ends in, its settings too: the same balance typed on another device stands; and what settles the word goes with it, here or there, heard of or not', () => {
    // mutations: found by what they say alone → red: home\'s goes with it; what settles it not named → red, and the word itself, once this phone has tidied it away → red, and a word settled
    // under a mark of its own → red: the balance is back when home has synced; the Undo\'s mark said no later than one it names → red: that one is read first, and stands
    type Step = (w: ReturnType<typeof world>) => unknown;
    const same: Step = (w) => w.on('home', () => st().setAdvisorActualBlocBalance(5_000)), here: Step = (w) => w.other('phone'), there: Step = (w) => w.other('home'), sync: Step = (w) => w.settle('home', 'phone'), pull: Step = (w) => w.pull('phone');
    const stories: [string, Step[], Step[]][] = [['typed at home before it', [same], [sync, here]], ['typed at home since', [], [same, sync]], ['settled here', [], [here]], ['settled here, held at home', [], [sync, here]],
      ['settled here, and heard again', [], [sync, here, pull]], ['settled at home, not heard here', [], [sync, there]], ['settled on both', [], [sync, there, here]]];
    for (const [story, before, since] of stories) {
      const w = backup(), was = shown(w.of('phone'), 'strike'), income = w.of('phone').income; for (const step of before) step(w);
      w.wait(MIN); const said = w.now(); w.wait(HOUR); const after = older(w, said, 500); w.wait(MIN); for (const step of since) step(w);
      expect(shown(w.of('phone'), 'strike'), `THE BACKUP'S WORD ALONE its own mark, ${story}, premise`).toEqual(after);
      w.wait(MIN); w.undo('phone'); w.settle();
      for (const d of ['home', 'phone']) expect([w.of(d).income, shown(w.of(d), 'strike')], `THE BACKUP'S WORD ALONE its own mark, ${story}, ${d}`).toEqual([income, [...before, ...since].includes(same) ? after : was]);
    }
  });

  it('⭐ THE BACKUP\'S WORD ALONE — …and that record takes back no other device\'s Undo, though its mark says the same balance', () => {
    // mutation: found by what they say alone, by a mark that takes over no names → red: that Undo is named with the rest, and the balance it took back counts again, on all
    const w = backup(), was = shown(w.of('phone'), 'strike'), after = older(w);
    w.settle('phone', 'home'); w.wait(HOUR); w.type('old', 'strike'); w.restore('home', w.export('old')); w.copy('away', 'home'); w.wait(MIN); w.undo('home'); w.settle('home', 'phone');
    expect(['home', 'phone'].map((d) => shown(w.of(d), 'strike')), 'THE BACKUP\'S WORD ALONE premise: undone at home, and what stands is what the phone restored').toEqual([after, after]);
    w.undo('phone'); w.settle('home', 'phone', 'away');   // (`away` heard of the restore at home, and not of its Undo)
    expect(['home', 'phone', 'away'].map((d) => shown(w.of(d), 'strike')), 'THE BACKUP\'S WORD ALONE no other\'s Undo').toEqual([was, was, was]);
  });

  it('⭐ THE BACKUP\'S WORD ALONE — …and an Undo says nothing of the loan it isn\'t of: a Coinbase balance typed at home before the update, and heard of after the Undo of Strike\'s, stands', () => {
    // mutation: what the journal gives of both loans noted at an Undo → red: said now, it goes over that one
    const w = backup(); w.read('home', 3); w.settle('home', 'phone'); const [first] = w.readings('home');
    // the log's last word on Coinbase is the older entry's again, as the version before could leave it: what the journal gives is news to it, so a note of it is said now
    for (const d of ['home', 'phone']) w.on(d, () => useStore.setState({ planEvents: [...st().planEvents.map(({ by: _by, ...e }) => e), ...before('0ld0', w.now(), [['cbLoanBalance', first.reading.cbBal], ['cbLoanBalanceAsOf', first.date]])] }));
    w.wait(MIN); w.type('home', 'cb'); w.on('home', () => useStore.setState({ planEvents: st().planEvents.map(({ by: _by, ...e }) => e) }));
    const was = shown(w.of('phone'), 'strike'); w.wait(HOUR); older(w); w.wait(MIN);
    expect([w.undo('phone').putBack, shown(w.of('phone'), 'strike')], 'THE BACKUP\'S WORD ALONE the other loan, premise: undone').toEqual([1, was]);
    w.settle();
    for (const d of ['home', 'phone']) expect([shown(w.of(d), 'strike'), shown(w.of(d), 'cb')], `THE BACKUP'S WORD ALONE the other loan, ${d}`).toEqual([was, typedOf(w, 0)]);
  });

  it('⭐ THE BACKUP\'S WORD ALONE — what another device noted of it goes with it, in whatever order they sync: with every reading deleted, the figure that stays is the one this plan last said', () => {
    // mutations: a note told by what it says, while the word it repeats is still in the log → red: the two devices end apart; what the journal gives not noted under the backup's word → red
    const w = shared(), [r0] = w.readings('home'); w.copy('old', 'home'); w.type('old', 'strike'); const b = w.export('old'); w.wait(HOUR);
    w.read('home', 3); w.wait(HOUR); w.restore('phone', b); w.sync('phone'); w.wait(MIN); w.sync('home'); w.wait(MIN);   // home, which had gone on, hears of the balance the backup brought
    for (const e of [...w.readings('home')].reverse()) { w.drop('home', e); w.wait(MIN); }                                       // …and deletes every reading: that balance still stands
    expect(shown(w.of('home'), 'strike'), 'THE BACKUP\'S WORD ALONE its note, premise').toEqual(typedOf(w, 0));
    w.undo('phone'); w.settle();
    for (let k = 0; k < 3; k++) { expect(['home', 'phone'].map((d) => shown(w.of(d), 'strike')), `THE BACKUP'S WORD ALONE its note, ${k}`).toEqual([[r0.reading.strikeBal, null], [r0.reading.strikeBal, null]]); w.wait(DAY); w.settle(); }
  });

  it('⭐ THE BACKUP\'S WORD ALONE — a reading it brought stays, and is the last one deleted: its figure stays too, with no date', () => {
    // mutation: the last figure looked for in the log alone → red: the backup's note of it went with the Undo
    const w = shared(); w.copy('old', 'home'); const n = w.read('old'), b = w.export('old'), its = w.readings('old').find((e) => e.id === n)!; w.wait(HOUR);
    w.on('phone', () => st().setIncome(4321)); w.wait(MIN); w.restore('phone', b); w.wait(MIN); w.undo('phone');   // (a setting put back: else there is no Undo here)
    expect(shown(w.of('phone'), 'strike'), 'THE BACKUP\'S WORD ALONE its reading, premise').toEqual([its.reading.strikeBal, its.date]);
    w.settle(); w.wait(HOUR);
    for (const id of ['r0', n]) { w.drop('home', w.readings('home').find((e) => e.id === id)!); w.wait(MIN); }
    w.settle(); expect(['home', 'phone'].map((d) => shown(w.of(d), 'strike')), 'THE BACKUP\'S WORD ALONE its reading').toEqual([[its.reading.strikeBal, null], [its.reading.strikeBal, null]]);
  });

  it('⭐ THE BACKUP\'S WORD ALONE, measured (D5) — once all have synced, each balance is what it would be had the backup\'s words never come; the entries it added stay', () => {
    // mutation: any word left that says something of its own → red. The same story twice: with the restore and its Undo; and with the backup's entries alone, its phone never heard.
    for (const f of ['strike', 'cb'] as F[]) for (const theirs of ['typed', 'read'] as const) {
      const play = (undone: boolean) => {
        const w = backup(); w.type('phone', f); w.wait(HOUR); w.type('home', f); w.wait(HOUR);
        if (theirs === 'read') w.read('old', 1); w.type('old', f === 'cb' ? 'strike' : 'cb'); w.wait(MIN); w.type('old', f); const b = w.export('old'); w.wait(HOUR);
        if (undone) { w.restore('phone', b); w.wait(MIN); w.undo('phone'); } else { w.on('phone', () => st().setDayLog([...st().dayLog, ...w.readings('old').filter((e) => !st().dayLog.some((x) => x.id === e.id))])); w.wait(MIN); }
        w.settle(); return all(w);   // the old phone never comes back
      };
      const [with_, without] = [play(true), play(false)];
      expect(with_, `THE BACKUP'S WORD ALONE, measured: ${f}, ${theirs}`).toEqual(without);
      expect(with_[0], `THE BACKUP'S WORD ALONE, measured: ${f}, ${theirs}, one answer`).toBe(with_[1]);
    }
  });

  it('⭐ THE BACKUP\'S WORD ALONE, measured on 400 stories — two devices log, correct, delete and type before the restore, after it and after the Undo, and at the end one deletes every reading: the same, to the last figure', () => {
    // mutations: the ones above. (The deletions at the end are all on one device: where each deletes what the other still has, either's figure may be the last one said.)
    const reached = { undone: 0, typed: 0, heard: 0, nothingLeft: 0 };
    for (let seed = 1; seed <= 400; seed++) {
      const play = (undone: boolean): string[] => {
        const rnd = mulberry(seed), w = world(['home', 'phone']), some = (): string => (rnd() < 0.5 ? 'home' : 'phone');
        const act = (d: string) => {
          const r = rnd(), list = w.readings(d), e = list[Math.floor(rnd() * list.length)], back = Math.floor(rnd() * 4), two = rnd() < 0.6, f: F = rnd() < 0.5 ? 'strike' : 'cb';
          if (r < 0.4 || !e) w.read(d, back, two); else if (r < 0.5) w.fix(d, e); else if (r < 0.75) w.drop(d, e); else if (r < 0.85 && seed % 2 === 0) w.type(d, f); else if (r < 0.9 || d === 'old') w.other(d); else w.sync(d);
          w.wait(rnd() < 0.2 ? DAY : rnd() < 0.5 ? HOUR : MIN);
        };
        w.read('home', 1); w.wait(HOUR); w.settle(); act(some()); act(some()); w.settle(); w.copy('old', 'phone');
        for (let k = 1 + Math.floor(rnd() * 4); k > 0; k--) act('old');   // the lost phone's own, which nobody hears of but by its backup
        const theirs = rnd() < 0.6; if (theirs) w.type('old', rnd() < 0.5 ? 'strike' : 'cb');
        w.wait(MIN); const b = w.export('old'); w.wait(HOUR);
        for (let k = Math.floor(rnd() * 3); k > 0; k--) act(some());
        if (undone) w.restore('phone', b);
        else w.on('phone', () => { const { records } = planRestore(st(), b.file); useStore.setState({ dayLog: records.dayLog, deletedDayEvents: records.dayLogDeletions, recordsDirty: true }); useStore.setState(settled(st())); });
        if (undone && w.of('phone').restoreUndo === null) return [];       // nothing would go back: no Undo
        w.wait(MIN); for (let k = Math.floor(rnd() * 6); k > 0; k--) act(some());
        const heard = rnd() < 0.7; if (heard) for (const d of ['phone', 'home']) { w.sync(d); w.wait(MIN); }
        for (let k = Math.floor(rnd() * 6); k > 0; k--) act(some());
        if (undone) { w.undo('phone'); reached.undone++; reached.typed += theirs ? 1 : 0; reached.heard += heard ? 1 : 0; }
        w.wait(MIN); for (let k = Math.floor(rnd() * 3); k > 0; k--) act(some());
        w.settle(); const out = all(w);
        if (rnd() < 0.7) { for (const e of w.readings('home').sort(() => rnd() - 0.5)) { w.drop('home', e); w.wait(rnd() < 0.5 ? MIN : SEC); } reached.nothingLeft += undone ? 1 : 0; }
        w.settle(); w.settle(); return [...out, ...all(w)];
      };
      const with_ = play(true); if (with_.length === 0) continue;
      expect(with_, `THE BACKUP'S WORD ALONE, measured on 400 stories: ${seed}`).toEqual(play(false));
      expect([with_[0] === with_[1], with_[2] === with_[3]], `THE BACKUP'S WORD ALONE, measured on 400 stories, both devices: ${seed}`).toEqual([true, true]);
    }
    expect([reached.undone > 100, reached.typed > 60, reached.heard > 60, reached.nothingLeft > 60], `THE BACKUP'S WORD ALONE, measured on 400 stories: it reached them ${JSON.stringify(reached)}`).toEqual([true, true, true, true]);
  }, 60_000);
});

describe('⭐ THE LOG STILL FITS (D5) — a plan restored again and again, and nothing typed on the device in between', () => {
  // The log goes out as one event (planEvents/compact). What an Undo leaves in it, and what a restore brings that could yet be undone, may not fill it up: past
  // 40,960 B nothing of the plan goes out any more, and no screen says so. Three devices: the phone restores, each time another backup of a lost one; `away` heard of
  // the fifth, and of nothing since.
  const bytes = (w: ReturnType<typeof world>, d: string): number => new TextEncoder().encode(JSON.stringify({ events: w.of(d).planEvents })).length;
  const figures = (w: ReturnType<typeof world>, d: string) => [...(['strike', 'cb'] as const).map((f) => shown(w.of(d), f)[0]), w.of(d).coldStorageBtc];
  const typeAll = (w: ReturnType<typeof world>, d: string) => [w.type(d, 'strike'), w.type(d, 'cb'), w.cold(d)];
  const played = (times: number, undone: boolean) => {
    const w = shared(), own = typeAll(w, 'phone'), theirs: number[][] = []; w.settle(); w.copy('old', 'home'); w.copy('away', 'home'); w.wait(HOUR);
    let most = 0;
    for (let k = 1; k <= times; k++) {
      theirs.push(typeAll(w, 'old')); const b = w.export('old'); w.wait(HOUR);
      w.restore('phone', b); w.sync('phone'); if (k === 5) w.sync('away'); w.wait(MIN);
      expect(figures(w, 'phone'), `THE LOG STILL FITS restored, ${k}`).toEqual(theirs[k - 1]);
      if (undone) { w.undo('phone'); expect(figures(w, 'phone'), `THE LOG STILL FITS undone, ${k}`).toEqual(own); }
      w.sync('phone'); w.wait(HOUR); most = Math.max(most, bytes(w, 'phone'));
    }
    return { w, own, theirs, most };
  };

  it('⭐ THE LOG STILL FITS — sixty restores, each undone: the plan can still be sent; and a device that heard of the fifth and not of its Undo ends as the others', () => {
    // mutations: an Undo's mark that takes over no names of the marks before it → red: the oldest are let go for want of room, and the fifth's words count again; none taken over and none let
    // go → red: past what can be sent from the 33rd on
    const { w, own, theirs, most } = played(60, true);
    expect(most, 'THE LOG STILL FITS undone: within the budget').toBeLessThanOrEqual(PLAN_LOG_BUDGET_BYTES);
    expect(figures(w, 'away'), 'THE LOG STILL FITS premise: it holds the fifth').toEqual(theirs[4]);
    w.settle('away', 'home', 'phone');
    for (const d of ['away', 'home', 'phone']) expect(figures(w, d), `THE LOG STILL FITS undone, ${d}`).toEqual(own);
  });

  it('⭐ THE LOG STILL FITS — a hundred and four, each undone: a mark names the newest hundred words, and its own restore\'s always', () => {
    // mutations: the oldest hundred kept → red: from the 101st on the Undo takes nothing back; no end to the names → red
    const { w, most } = played(104, true);
    expect(most, 'THE LOG STILL FITS a hundred and four: within the budget').toBeLessThanOrEqual(PLAN_LOG_BUDGET_BYTES);
    expect(Math.max(...w.of('phone').planEvents.map((e) => e.of?.length ?? 0)), 'THE LOG STILL FITS a hundred and four: the names').toBe(100);
  }, 30_000);

  it('⭐ THE LOG STILL FITS — however many words one file brings of a balance (only a doctored one could bring so many): its Undo takes back every one', () => {
    // mutation: its own names cut at a hundred too → red: the newest of the fifty left would stand
    const w = shared(), own = typeAll(w, 'phone'), b = w.export('phone'), from = w.now(), on = w.day(0); w.wait(200 * HOUR);
    const words = Array.from({ length: 150 }, (_, k) => (['cbLoanBalance', 'cbLoanBalanceAsOf'] as const).map((field, i) => ({ id: '', ts: from + (k + 1) * HOUR, device: '', kind: 'set' as const, field, value: i === 0 ? 50_001 + k : on, by: 'hand' as const }))).flat();
    w.restore('phone', { ...b, file: { ...b.file, plan: { ...b.file.plan, words } } });
    expect(figures(w, 'phone'), 'THE LOG STILL FITS premise: the last of the hundred and fifty').toEqual([own[0], 50_150, own[2]]);
    w.undo('phone'); expect(figures(w, 'phone'), 'THE LOG STILL FITS a hundred and fifty words, undone').toEqual(own);
  });

  it('⭐ THE LOG STILL FITS — sixty restores, none undone: the plan can still be sent; the last one undone leaves the one before it', () => {
    // mutation: every restored word kept that an Undo could uncover → red: past what can be sent from the 36th on
    const { w, theirs, most } = played(60, false);
    expect(most, 'THE LOG STILL FITS kept: within the budget').toBeLessThanOrEqual(PLAN_LOG_BUDGET_BYTES);
    w.undo('phone'); expect(figures(w, 'phone'), 'THE LOG STILL FITS kept: the last one undone').toEqual(theirs[58]);
    w.settle('home', 'phone'); expect(figures(w, 'home'), 'THE LOG STILL FITS kept: …and at home').toEqual(theirs[58]);
  });
});
