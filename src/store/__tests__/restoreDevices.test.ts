// Restore (BL74; spec `pbloc-spec-restore-v1`, v1.9) — WHOSE BALANCE STANDS once every device has synced, replayed:
//  1. A PHONE LOST — its last backup goes on a new phone, before that one's first sync or after it: the same end, but for an
//     entry the lost phone had deleted, which the phone that signs in first holds and keeps. What the lost one had put behind
//     it stays behind; what it never heard of wins where it is for a later day; and where nothing was said that it never
//     heard of, the backup's own stand.
//  2. BACK WITH ITS BALANCES — where "Bring them back too" makes a deleted reading the journal's newest again, the three
//     balances are that reading's, or ones for a later day: whether or not the phone had heard, by then, what the others
//     said since, and whatever it restored or undid after it.
//  3. IN STEP WITH ITS READINGS — a balance a restore took from a reading is never left as that reading's once the reading is
//     deleted or corrected, wherever that was done and whenever it is heard of; and none said before the restore is left for an
//     earlier day than the journal's newest reading.
// The store's own actions on devices that each hold their own state, and one relay that holds the plan and the journal, read
// in the app's order: the plan, then the journal (`lib/nostr/sync.ts`). A device's journal goes out at once and a plan edit
// 2 s later, so one can close with its journal out and its plan not. Each promise is judged by what every device ever HELD,
// not by its log: the log drops an outdated word (over 90 days old, or gone over within 10 s). Figures invented.
import { describe, it, expect, vi, afterEach } from 'vitest';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../lib/nostr/syncEngine', () => ({ publishPlanEventsNow: () => {}, schedulePlanPublish: () => {}, schedulePrefsPublish: () => {}, publishRecordsNow: () => {}, scheduleRecordsPublish: () => {} }));
const tag = vi.hoisted(() => ({ is: 'home' }));
vi.mock('../../lib/nostr/deviceTag', () => ({ getDeviceTag: () => tag.is, getDeviceLabel: () => tag.is }));
import { useStore } from '../useStore';
import { buildPlanBackup, type PlanBackup } from '../../lib/backup/exportPlan';
import { latestReading } from '../../lib/backup/restorePlan';
import { foldPlanEvents, unionPlanEvents } from '../../lib/planEvents/fold';
import { compactPlanEvents } from '../../lib/planEvents/compact';
import type { PlanEvent } from '../../lib/planEvents/types';
import { mergeRecords, type RecordsState } from '../../simulation/mergeRecords';
import { journalKnown, type JournalCheck } from '../../lib/nostr/journalState';
import type { DayEvent } from '../../simulation/types';
import { toLocalISO } from '../../utils/format';

type S = ReturnType<typeof useStore.getState>;
type Reading = Extract<DayEvent, { kind: 'balanceReading' }>;
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = new Date(2026, 5, 10, 12).getTime();
const st = () => useStore.getState();
const PAIRS = [['advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf'], ['cbLoanBalance', 'cbLoanBalanceAsOf'], ['cbLiquidationPrice', 'cbLiquidationPriceAsOf']] as const;
const FIELD: Record<string, 'strikeBal' | 'cbBal' | 'cbLiqPrice'> = { advisorActualBlocBalance: 'strikeBal', cbLoanBalance: 'cbBal', cbLiquidationPrice: 'cbLiqPrice' };
const balancesOf = (s: S) => PAIRS.map(([figure, asOf]) => [s[figure], s[asOf]]);
const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

type Word = { id: string; figure: string; ts: number; value: unknown; day: unknown; by: string; as: string; rested: boolean };   // `as`: what was being done; `rested`: on a reading of the journal there and then
/** One history: devices, a relay, a clock — and `fork()`, which takes it back to where it stood. */
function history(names: string[]) {
  let dev: Record<string, S> = Object.fromEntries(names.map((d) => [d, { ...START, planLoaded: true } as S]));
  let relay: { plan?: PlanEvent[]; at: number; journal?: RecordsState } = { at: 0 };
  let clock = T0, value = 1000, n = 0;
  // Every word ever said of a balance, and which of them each device has ever held.
  const words = new Map<string, Word>(), held: Record<string, Set<string>> = Object.fromEntries(names.map((d) => [d, new Set<string>()]));
  const note = (d: string, log: PlanEvent[], as: string) => {
    for (const [figure, asOf] of PAIRS) for (const e of log) {
      if (e.field !== figure) continue;
      if (!words.has(e.id)) {
        const day = log.find((x) => x.field === asOf && x.ts === e.ts)?.value ?? null;
        words.set(e.id, { id: e.id, figure, ts: e.ts, value: e.value, day, by: d, as, rested: st().dayLog.some((x) => x.kind === 'balanceReading' && x.date === day && x.reading[FIELD[figure]] === e.value) });
      }
      held[d].add(e.id);
    }
  };
  const on = (d: string, act: () => void, as = 'act') => { tag.is = d; vi.setSystemTime(clock); useStore.setState(dev[d], true); act(); dev[d] = { ...st() }; note(d, st().planEvents, as); };
  const journal = (): RecordsState => ({ entries: [], deletions: {}, dayLog: st().dayLog, dayLogDeletions: st().deletedDayEvents });
  const pull = () => {
    if (relay.plan) {
      const log = unionPlanEvents(st().planEvents, relay.plan); note(tag.is, log, 'pull');
      st().setPlanEvents(log); st().applyPlanFold(foldPlanEvents(log)); st().setLastPlanEventsSyncAt(Math.max(relay.at, st().lastPlanEventsSyncAt ?? 0)); st().setPlanLoaded(true);
    }
    if (relay.journal) {
      const m = mergeRecords(journal(), relay.journal, { preferLocalOnTie: st().recordsDirty });
      st().setDayLog(m.dayLog); st().setDeletedDayEvents(m.dayLogDeletions);
      journalKnown('pk').check = { at: Date.now() } as JournalCheck; st().setLastRecordsSyncAt(relay.at);   // …as a journal pull ends
    }
  };
  const push = (planToo: boolean) => {
    relay = { ...relay, journal: journal() }; st().setRecordsDirty(false);
    if (!planToo) return;
    const at = Math.max(Math.floor(Date.now() / 1000), (st().lastPlanEventsSyncAt ?? 0) + 1), log = compactPlanEvents(st().planEvents, Date.now());
    st().setPlanEvents(log); st().setLastPlanEventsSyncAt(at); st().setPlanDirty(false); relay = { ...relay, plan: log, at };
  };
  return {
    of: (d: string) => dev[d], on, wait: (ms: number) => { clock += ms; }, now: () => clock, value: () => value++,
    /** A new phone in the lost one's place: it holds nothing — and what it restores speaks for all the lost one had held. */
    replaces: (d: string, lost: string) => { dev = { ...dev, [d]: { ...START, planLoaded: false } as S }; held[d] = new Set(held[lost]); },
    words: (figure: string) => [...words.values()].filter((w) => w.figure === figure), held: (d: string) => held[d],
    readings: (d: string) => dev[d].dayLog.filter((e): e is Reading => e.kind === 'balanceReading'),
    day: (back: number) => toLocalISO(new Date(clock - back * DAY)),
    read: (d: string, date: string, all = true) => on(d, () => st().addDayEvent({ id: `r${n++}`, date, ts: Date.now(), kind: 'balanceReading', reading: { strikeBal: value++, strikeLtv: 0.2, ...(all ? { cbBal: value++, cbLiqPrice: value++ } : {}) } } as DayEvent)),
    sync: (d: string) => on(d, () => { pull(); push(true); }, 'answer'),
    pull: (d: string) => on(d, pull, 'answer'),
    closed: (d: string) => on(d, () => { pull(); push(false); }, 'answer'),   // closed at once: its journal is out, its plan is not
    export: (d: string) => { let file = {} as PlanBackup; on(d, () => { file = JSON.parse(JSON.stringify(buildPlanBackup(st()))); }); return file; },
    fork: () => { const was = { dev: { ...dev }, relay, clock }; return () => { dev = { ...was.dev }; relay = was.relay; clock = was.clock; }; },
  };
}
const START = { ...st(), nostrPubkey: 'pk', nostrAuthEnabled: true, initialSettingsPullDone: true, hasCbLoan: true, advisorStartDate: '2026-05-01', planEvents: [], dayLog: [], deletedDayEvents: {}, monthlyLog: [], deletedMonths: {} } as unknown as S;
const chance = Math.random;   // a word's id ends in a random mark, which settles a tie of two at one time: each seed draws its own marks, so it plays the same every time
const marks = (seed: number) => { Math.random = mulberry(seed * 7_368_787 + 3); };
afterEach(() => { vi.useRealTimers(); Math.random = chance; });
const fake = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });

describe('⭐ Restore v1.9 — once every device has synced', () => {
  it('⭐ A PHONE LOST — offline, it deletes, corrects, types, logs late, restores and undoes; it is backed up and lost, and its backup goes on a new phone, before the first sync or after it. Once all have synced: nothing it had put behind it is back, one it never heard of for a later day wins, and with none it never heard of the backup\'s own stand — and in either order the balances end the same', () => {
    fake();
    const reached = { figures: 0, followed: 0, putBehind: 0, tidied: 0, unheard: 0, none: 0, undone: 0, itselfRestored: 0, longAgo: 0, laterDay: 0, eitherOrder: 0, theirsFirst: 0, entryStays: 0, betterSignedIn: 0, theirsAgain: 0, notMet: 0, typedThere: 0 };
    for (let seed = 1; seed <= 500; seed++) {
      marks(seed); const r = mulberry(seed * 104_729 + 7), h = history(['home', 'phone']), files: PlanBackup[] = [];
      const wait = (quick: number) => h.wait(r() < quick ? Math.floor(1500 + r() * 8000) : r() < 0.7 ? Math.floor(1 + r() * 60) * MIN : Math.floor(1 + r() * 60) * HOUR);
      const act = (d: string) => {
        const list = h.readings(d), roll = r(), e = r() < 0.8 ? latestReading(list)! : list[Math.floor(r() * list.length)];
        if (roll < 0.34 || !list.length) h.read(d, h.day(r() < 0.6 ? 0 : 1 + Math.floor(r() * 4)), r() < 0.7);
        else if (roll < 0.48) h.on(d, () => (roll < 0.42 ? st().setAdvisorActualBlocBalance(h.value()) : st().setCbLoanBalance(h.value())));
        else if (roll < 0.85) h.on(d, () => st().deleteDayEvent(e.id));
        else h.on(d, () => st().updateDayEvent({ ...e, ...(r() < 0.4 ? { date: h.day(Math.floor(r() * 5)) } : {}), reading: { ...e.reading, strikeBal: h.value() } }));
      };
      const online = (d: string, others: string[]) => { act(d); h.wait(5 * SEC); h.sync(d); for (const o of others) { h.wait(MIN); h.sync(o); } };
      for (let k = 1 + Math.floor(r() * 4); k > 0; k--) { wait(0.1); if (r() < 0.4) files.push(h.export('phone')); const d = r() < 0.5 ? 'home' : 'phone'; online(d, [d === 'home' ? 'phone' : 'home']); }
      if (r() < 0.25) { h.wait(100 * DAY); reached.longAgo++; }   // the plan's log lets go of what was said this long ago
      if (r() < 0.5) { wait(0); online('home', r() < 0.5 ? ['phone'] : []); }   // …the last of it perhaps not heard on the phone
      if (r() < 0.3) { act('phone'); h.wait(2500); h.sync('phone'); h.wait(Math.floor(500 + r() * 3000)); h.on('phone', () => { const top = latestReading(h.readings('phone')); if (top) st().deleteDayEvent(top.id); }); }   // sent, and gone over within seconds
      if (r() < 0.2) {   // a backup with a balance of today restored and sent — and undone once offline
        const other = h.export('phone'); Object.assign(other.plan.settings, { advisorActualBlocBalance: h.value(), advisorActualBlocBalanceAsOf: h.day(0) }); if (r() < 0.5) delete other.plan.figureTimes;
        h.on('phone', () => { st().applyPlanBackup(other); }); h.wait(3 * SEC); h.sync('phone'); if (r() < 0.5) { h.wait(MIN); h.sync('home'); }
        wait(0.2); h.on('phone', () => { reached.undone += st().undoRestore().putBack > 0 ? 1 : 0; });
      }
      // Offline from here on.
      let phone = 'phone';
      for (let k = 1 + Math.floor(r() * 4); k > 0; k--) {
        wait(0.3); const roll = r();
        if (roll < 0.12 && files.length) h.on(phone, () => { st().applyPlanBackup(files[Math.floor(r() * files.length)], { bringBack: r() < 0.5 }); }, 'restore');
        else if (roll < 0.22) { const file = h.export(phone), next = `${phone}+`; h.wait(HOUR); h.replaces(next, phone); phone = next; h.on(phone, () => { st().applyPlanBackup(file); }, 'restore'); reached.itselfRestored++; }
        else act(phone);
      }
      wait(0.3); const file = h.export(phone), lost = h.of(phone), knew = new Set(h.held(phone));
      for (let k = Math.floor(r() * 3); k > 0; k--) { wait(0.1); online('home', []); }
      wait(0);
      // The new phone signs in first, as one that is online does: it holds what the relays hold, and the restore adds to that.
      const fork = h.fork(); h.replaces('next', phone); h.sync('next'); h.wait(MIN);
      const met = balancesOf(h.of('next')); let stays = 0; h.on('next', () => { const c = st().applyPlanBackup(file); if (c.lost || c.unreadable) throw new Error('premise: not refused'); stays = c.stays.days; }, 'restore');
      const atOnce = balancesOf(h.of('next')); for (const d of ['next', 'home', 'next']) { h.wait(MIN); h.sync(d); }
      const journalOf = (d: string) => h.of(d).dayLog.map((e) => `${e.id}@${e.ts}`).sort(), apart = () => JSON.stringify(journalOf('next')) !== JSON.stringify(journalOf('home'));
      const signedIn = balancesOf(h.of('home')), theJournal = journalOf('home'), first = apart();
      expect(signedIn, `A PHONE LOST seed ${seed}, signed in first: the devices agree`).toEqual(balancesOf(h.of('next')));
      // …or it is restored before it has heard anything.
      fork(); h.wait(MIN); h.replaces('next', phone); h.on('next', () => { const c = st().applyPlanBackup(file); if (c.lost || c.unreadable) throw new Error('premise: not refused'); }, 'restore');
      const shown = balancesOf(h.of('next')), relayHeld = h.held('home');
      for (const d of ['next', 'home', 'next']) { h.wait(MIN); h.sync(d); }
      const typed = (balance: unknown[], figure: string) => h.words(figure).some((w) => w.value === balance[0] && w.day === balance[1] && w.as === 'act' && !w.rested);
      const inStep = (balance: unknown[], figure: string) => {   // with the journal's newest reading: its own, or one typed for its day or a later one — never a later day's whose reading is gone
        const days = h.readings('home'), top = latestReading(days), its = top?.reading[FIELD[figure]]; if (!top || its === undefined || balance[1] === null || (balance[0] === its && balance[1] === top.date)) return true;
        return String(balance[1]) >= top.date && (days.some((e) => e.date === balance[1] && e.reading[FIELD[figure]] === balance[0]) || typed(balance, figure));
      };
      // (An entry deleted over 90 days ago, its note gone from one device and not yet from the other, is back on one of the two for now: BL74's call 2.)
      if (first || apart()) { expect(h.now() - T0, `A PHONE LOST seed ${seed}: the journals have met`).toBeGreaterThan(90 * DAY); reached.notMet++; }
      else if (stays > 0) reached.entryStays++; else {
        expect(theJournal, `A PHONE LOST seed ${seed}: the journal, in either order`).toEqual(journalOf('home'));
        PAIRS.forEach(([figure], i) => {
          const end = balancesOf(h.of('home'))[i], same = JSON.stringify(signedIn[i]) === JSON.stringify(end);
          // (One way they part: home's own balance is of a reading it deleted, with none to go back to. Signed in first, the restore sees that, and it gives way.)
          const good = (balance: unknown[]) => inStep(balance, figure) && (typed(balance, figure) || h.readings('home').some((e) => e.date === balance[1] && e.reading[FIELD[figure]] === balance[0]));
          // (Another: home typed a balance for a later day, and deleted the reading the backup's came from: restored first, the phone goes by the newest reading left. THE LIMIT of `restoreRows`' TYPED THERE.)
          const top = latestReading(h.readings('home'));
          if (!same && typed(signedIn[i], figure) && top && String(signedIn[i][1]) > top.date && JSON.stringify(end) === JSON.stringify([top.reading[FIELD[figure]], top.date])) { reached.typedThere++; return; }
          if (!same) { expect([good(signedIn[i]), good(end)], `A PHONE LOST seed ${seed}: ${figure}, signed in first ${JSON.stringify(signedIn[i])}, else ${JSON.stringify(end)}`).toEqual([true, false]); reached.betterSignedIn++; return; }
          reached.eitherOrder++; if (JSON.stringify(met[i]) !== JSON.stringify(end) && JSON.stringify(atOnce[i]) === JSON.stringify(end)) reached.theirsFirst++;
        });
      }
      const last = (list: Word[]) => [...list].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1)).pop();
      PAIRS.forEach(([figure, asOf], i) => {
        const all = h.words(figure), own = last(all.filter((w) => lost.planEvents.some((e) => e.id === w.id))); if (!own) return;
        const tagged = `A PHONE LOST seed ${seed}: ${figure}`, end = balancesOf(h.of('home'))[i], mine = [lost[figure], lost[asOf]];
        expect(end, `${tagged}: the devices agree`).toEqual(balancesOf(h.of('next'))[i]);
        expect(shown[i], `${tagged}: right after, the backup's own`).toEqual(mine);
        const same = (w: Word) => w.value === mine[0] && w.day === mine[1];
        const behind = all.filter((w) => knew.has(w.id) && w.id !== own.id && !same(w)), unheard = last(all.filter((w) => w.by === 'home' && !knew.has(w.id)));
        const winner = last(all.filter((w) => h.of('home').planEvents.some((e) => e.id === w.id)))!, answered = winner.as === 'answer' && winner.by === 'next';   // (not one of the lost phone's, from a restore of its own)
        if (answered && same(winner) && unheard && (String(unheard.day) < String(mine[1]) || (unheard.day === mine[1] && unheard.ts < own.ts))) {   // R4 again: the lost phone's own, for a later day than one it never heard of, or said after it
          reached.laterDay++; reached.figures++; return;
        }
        if (answered) {   // its reading was deleted, corrected or gone past at home; or home's own, for an earlier day, met a reading only the backup held
          const top = latestReading(h.readings('home')), gives = (days: readonly DayEvent[]) => days.some((e) => e.kind === 'balanceReading' && e.date === mine[1] && e.reading[FIELD[figure]] === mine[0]); reached.figures++;
          if (unheard && JSON.stringify(end) === JSON.stringify([unheard.value, unheard.day]) && !(top && top.reading[FIELD[figure]] !== undefined)) {   // …with none to go back to: the balance it never heard of
            expect([gives(lost.dayLog), gives(h.of('home').dayLog)], `${tagged}: ${JSON.stringify(end)} again, over ${JSON.stringify(mine)}`).toEqual([true, false]); reached.theirsAgain++; return;
          }
          if (!top) throw new Error(`${tagged}: ${JSON.stringify(end)} is said again, and no reading is left to follow`);
          const newest = top; reached.followed++;
          if (newest.reading[FIELD[figure]] === undefined) { expect(h.readings('home').some((e) => e.date === end[1] && e.reading[FIELD[figure]] === end[0]), `${tagged}: the newest reading has none, and ${JSON.stringify(end)} is of a reading that is there`).toBe(true); return; }
          expect(end, `${tagged}: in step with the journal`).toEqual([newest.reading[FIELD[figure]], newest.date]); return;
        }
        expect(behind.map((w) => w.id), `${tagged}: ${JSON.stringify(end)} — a balance the lost phone had put behind it is back`).not.toContain(winner.id);
        if (!unheard) { expect(end, `${tagged}: nothing it never heard of, and the backup's own does not stand`).toEqual(mine); reached.none++; }
        else if (String(unheard.day) > String(mine[1])) { expect(end, `${tagged}: one it never heard of, for a later day, and lost to ${JSON.stringify(mine)}`).toEqual([unheard.value, unheard.day]); reached.unheard++; }
        const out = behind.filter((w) => relayHeld.has(w.id) && typeof mine[1] === 'string' && toLocalISO(new Date(w.ts)) > mine[1]);   // …which another device held, and the balance's day alone would let back
        if (out.length) { reached.putBehind++; if (!lost.planEvents.some((e) => e.id === last(out)!.id)) reached.tidied++; }   // …and which its own log had let go of
        reached.figures++;
      });
    }
    if (process.env.TWO_LOG) console.log('LOST', JSON.stringify(reached));
    expect([reached.putBehind > 150, reached.tidied > 60, reached.unheard > 120, reached.none > 500, reached.undone > 50, reached.itselfRestored > 80, reached.longAgo > 80], `A PHONE LOST reached: ${JSON.stringify(reached)}`).toEqual([true, true, true, true, true, true, true]);
    expect([reached.eitherOrder > 700, reached.theirsFirst > 100, reached.entryStays > 120, reached.laterDay > 5, reached.betterSignedIn + reached.typedThere < 12], `A PHONE LOST, in either order: ${JSON.stringify(reached)}`).toEqual([true, true, true, true, true]);
  }, 90_000);

  it('⭐ BACK WITH ITS BALANCES — a deleted reading brought back, the journal\'s newest again: once every device has synced the three balances are its own, or ones for a later day — also where the phone that brought it back had not heard, by then, what the others said since', () => {
    fake();
    const reached = { back: 0, laterDay: 0, leftUnanswered: 0, thenRestored: 0, thenUndone: 0 };
    for (let seed = 1; seed <= 400; seed++) {
      marks(seed); const r = mulberry(seed * 15_485_863 + 11), D = ['home', 'phone', 'third'], h = history(D);
      // A typed balance has a day of its own here: no reading is logged for it. (One of the same day gives way to the reading
      // at the journal's next action, as ever.) And each reading carries all three figures: one with Strike's alone sets
      // Strike's alone (`restoreMerge.test.ts`, UNDER A STRIKE-ONLY READING).
      const act = (d: string, what = r()) => {
        const held = h.readings(d), e = r() < 0.7 ? latestReading(held)! : held[Math.floor(r() * held.length)];
        if (what < 0.36 || !held.length) h.read(d, h.day(1 + Math.floor(r() * 9)));
        else if (what < 0.48) { h.wait(DAY); h.on(d, () => (r() < 0.6 ? st().setAdvisorActualBlocBalance(h.value()) : st().setCbLoanBalance(h.value()))); h.wait(DAY); }
        else if (what < 0.8) { h.on(d, () => st().deleteDayEvent(e.id)); if (r() < 0.2) { h.wait(3 * SEC); h.on(d, () => st().undoDayEventDeletion(e)); } }
        else h.on(d, () => st().updateDayEvent({ ...e, reading: { ...e.reading, strikeBal: h.value() } }));
      };
      const wait = () => h.wait(r() < 0.3 ? Math.floor(1500 + r() * 9000) : r() < 0.7 ? Math.floor(1 + r() * 60) * MIN : Math.floor(1 + r() * 30) * HOUR);
      const after = (d: string) => { const roll = r(); if (roll < 0.5) { h.wait(3 * SEC); h.sync(d); } else if (roll < 0.85) { h.wait(SEC / 2); h.closed(d); } };
      for (let k = 2 + Math.floor(r() * 3); k > 0; k--) { act('home'); h.wait(3 * SEC); h.sync('home'); h.wait(Math.floor(1 + r() * 30) * HOUR); }
      for (const d of ['phone', 'third']) { h.wait(MIN); h.sync(d); }
      const file = h.export(D[Math.floor(r() * 3)]), who = r() < 0.7 ? 'home' : 'third';
      wait(); act(who, 0.7); after(who); h.wait(SEC); h.pull('phone');   // one is deleted elsewhere; the phone hears of it — perhaps not of what it set
      for (let k = Math.floor(r() * 4); k > 0; k--) { wait(); act(who); after(who); if (r() < 0.3) { h.wait(SEC); h.pull('phone'); } }
      wait(); const then = r(), other = h.export(D[Math.floor(r() * 3)]), fork = h.fork();
      const end = (how: 'before a sync' | 'after one' | 'unanswered') => {
        fork(); if (how === 'after one') for (const d of [...D, ...D]) { h.wait(SEC); h.sync(d); }
        h.wait(10 * MIN); const notes = h.of('phone').deletedDayEvents;
        let follows = 0;
        h.on('phone', () => {
          if (then < 0.4) st().setIncome(4321);   // …so that there is something to undo
          st().applyPlanBackup(file, { bringBack: true }); if (how === 'unanswered') useStore.setState({ restoreFollows: null });
          if (then < 0.4) { h.wait(MIN); vi.setSystemTime(h.now()); if (then < 0.15) st().applyPlanBackup(file); else if (then < 0.25) st().applyPlanBackup(other); else follows = st().undoRestore().follows; }
        });
        if (follows > 0) return null;   // the Undo put an older balance back, and says so: it stays until the next entry
        for (let k = 0; k < 3; k++) for (const d of D) { h.wait(MIN); h.sync(d); }
        for (const d of D) expect(balancesOf(h.of(d)), `BACK WITH ITS BALANCES seed ${seed}: the devices agree`).toEqual(balancesOf(h.of('home')));
        const newest = latestReading(h.readings('home')); if (!newest || !(newest.id in notes)) return null;
        const own = [newest.reading.strikeBal, newest.reading.cbBal, newest.reading.cbLiqPrice];
        return balancesOf(h.of('home')).map(([value, day], i) => (String(day) > newest.date ? 'a later day\'s' : value === own[i] && day === newest.date ? 'its own' : `${value} of ${day}, not its ${own[i]} of ${newest.date}`));
      };
      for (const how of ['before a sync', 'after one'] as const) {
        const are = end(how); if (!are) continue;
        for (const is of are) expect(['its own', 'a later day\'s'], `BACK WITH ITS BALANCES seed ${seed}, ${how}`).toContain(is);
        reached.back++; if (are.includes('a later day\'s')) reached.laterDay++; if (then < 0.25) reached.thenRestored++; else if (then < 0.4) reached.thenUndone++;
      }
      const left = end('unanswered'); if (left?.some((is) => is.includes('not its'))) reached.leftUnanswered++;   // …and without the answer once the journal is in
    }
    if (process.env.TWO_LOG) console.log('BACK', JSON.stringify(reached));
    expect([reached.back > 200, reached.laterDay > 40, reached.leftUnanswered > 25, reached.thenRestored > 40, reached.thenUndone > 25], `BACK WITH ITS BALANCES reached: ${JSON.stringify(reached)}`).toEqual([true, true, true, true, true]);
  }, 90_000);

  it('⭐ IN STEP WITH ITS READINGS — any of three devices restores, with the switch or without, again, or undone, while the others log, correct and delete what it has not heard of: once every device has synced, no balance a restore took from a reading is left as that of one since deleted or corrected, and none said before it for an earlier day than the newest reading, where that has one', () => {
    fake();
    const reached = { taken: 0, followed: 0, leftUnfollowed: 0 };
    for (let seed = 1; seed <= 300; seed++) {
      marks(seed); const r = mulberry(seed * 32_452_843 + 17), D = ['home', 'phone', 'third'], h = history(D), files: PlanBackup[] = [], pick = () => D[Math.floor(r() * 3)];
      const wait = (quick: number) => h.wait(r() < quick ? Math.floor(1500 + r() * 9000) : r() < 0.7 ? Math.floor(1 + r() * 60) * MIN : Math.floor(1 + r() * 30) * HOUR);
      const one = (d: string) => { const list = h.readings(d); return r() < 0.8 ? latestReading(list) : list[Math.floor(r() * list.length)] ?? null; };
      const logs = (d: string) => h.read(d, h.day(r() < 0.45 ? 0 : 1 + Math.floor(r() * 6)), r() < 0.85);
      const drops = (d: string) => { const e = one(d); if (!e) logs(d); else if (r() < 0.6) h.on(d, () => st().deleteDayEvent(e.id)); else h.on(d, () => st().updateDayEvent({ ...e, reading: { ...e.reading, strikeBal: h.value() } })); };
      const after = (d: string) => { const roll = r(); if (roll < 0.3) { h.wait(3 * SEC); h.sync(d); } else if (roll < 0.7) { h.wait(SEC / 2); h.closed(d); } };   // …or offline: nothing went out
      for (let k = 2 + Math.floor(r() * 2); k > 0; k--) { logs('home'); h.wait(3 * SEC); h.sync('home'); wait(0); }
      for (const d of ['phone', 'third']) { h.wait(MIN); h.sync(d); }
      files.push(h.export(pick()));
      for (let k = 1 + Math.floor(r() * 3); k > 0; k--) {   // one logs, the others hear of it or of its journal alone, one of them deletes or corrects it, and another restores
        wait(0); const a = pick(); logs(a); after(a);
        for (const d of D) if (d !== a && r() < 0.6) { h.wait(MIN); h.pull(d); }
        wait(0.2); const b = pick(); drops(b); after(b); if (r() < 0.3) files.push(h.export(pick()));
      }
      wait(0.3); const c = pick(), file = files[Math.floor(r() * files.length)], bringBack = r() < 0.6, then = r(), fork = h.fork();
      for (const follows of [true, false]) {
        fork(); const restore = (switchOn: boolean) => h.on(c, () => { st().applyPlanBackup(file, { bringBack: switchOn }); if (!follows) useStore.setState({ restoreFollows: null }); }, 'restore');
        restore(bringBack); if (then < 0.2) { h.wait(MIN); restore(!bringBack); } else if (then < 0.35) { h.wait(MIN); h.on(c, () => st().undoRestore()); }
        for (let k = 0; k < 3; k++) for (const d of D) { h.wait(MIN); h.sync(d); }
        const home = h.of('home'), newest = latestReading(h.readings('home'));
        for (const [figure, asOf] of PAIRS) {
          for (const d of D) expect([h.of(d)[figure], h.of(d)[asOf]], `IN STEP seed ${seed}: the devices agree`).toEqual([home[figure], home[asOf]]);
          const word = unionPlanEvents(home.planEvents.filter((e) => e.field === figure), []).pop(), said = word && h.words(figure).find((w) => w.id === word.id);
          // Nothing was said after the restore here, so nothing another device said is left for an earlier day than the newest reading.
          if (follows && said && said.by !== c && newest?.reading[FIELD[figure]] !== undefined) expect(String(said.day) >= newest!.date, `IN STEP seed ${seed}: ${figure} is ${JSON.stringify([said.value, said.day])}, an older day's than ${JSON.stringify(newest)}`).toBe(true);
          const left = said !== undefined && h.readings('home').some((e) => e.date === said.day && e.reading[FIELD[figure]] === said.value);
          // Nothing is typed here either: what is said after the restore, once the journal is in, is a balance of a reading that is there
          // — or the backup's own, which no reading of ITS journal gave: out of step already, it is restored so, and stands as a typed one would (a limit, named).
          const itsOwn = said !== undefined && said.value === file.plan.settings[figure] && said.day === file.plan.settings[asOf] && !(file.plan.records.dayLog as DayEvent[]).some((e) => e.kind === 'balanceReading' && e.date === said.day && e.reading[FIELD[figure]] === said.value);
          if (follows && said?.as === 'answer' && newest?.reading[FIELD[figure]] !== undefined && !itsOwn) expect(left, `IN STEP seed ${seed}: ${figure} is said again as ${JSON.stringify([said.value, said.day])}, which no reading gives; the newest is ${JSON.stringify(newest)}`).toBe(true);
          if (!said || said.as === 'act' || !said.rested) continue;   // the journal's own, a typed one, or one the file had with no reading to it
          const out = !left && newest !== null && newest.reading[FIELD[figure]] !== undefined;
          if (!follows) { if (out) reached.leftUnfollowed++; continue; }
          reached.taken++; if (said.as === 'answer') reached.followed++;
          expect(out, `IN STEP seed ${seed}: ${figure} is ${JSON.stringify([said.value, said.day])}, of a reading that is gone; the newest is ${JSON.stringify(newest)}`).toBe(false);
        }
      }
    }
    if (process.env.TWO_LOG) console.log('IN STEP', JSON.stringify(reached));
    expect([reached.taken > 100, reached.followed > 40, reached.leftUnfollowed > 10], `IN STEP reached: ${JSON.stringify(reached)}`).toEqual([true, true, true]);
  }, 90_000);
});
