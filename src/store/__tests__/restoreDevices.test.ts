// Restore (BL74; spec `pbloc-spec-restore-v1`, v1.9) — WHOSE BALANCE STANDS once every device has synced, replayed:
//  1. A PHONE LOST — its last backup goes on a new phone, before that one's first sync or after it: the same end, but for an entry the lost phone had
//     deleted, which the phone that signs in first holds and keeps.
//  2. BACK WITH ITS BALANCES — where "Bring them back too" makes a deleted reading the journal's newest again, the balances it states are that reading's, or
//     ones typed after it: whether or not the phone had heard, by then, what the others said since, and whatever it restored or undid after it.
//  3. IN STEP WITH ITS READINGS — any of three devices restores, again or undone, while the others log, correct and delete what it has not heard of.
// Since batch 3 a balance is worked out from what was read and what was typed (`simulation/balances.ts`), so that is what each is judged by: `right`, which
// balanceWorld.ts keeps apart from the app. (Until then these replays judged whose WORD had won, by the record a restore left to follow the journal; it is
// gone, and so are the ends it could not reach: THE LIMIT, and a home whose typed balance was lost to an older reading.)
// The store's own actions on devices that each hold their own state, and one relay that holds the plan and the journal, read in the app's order: the plan,
// then the journal (`lib/nostr/sync.ts`). A device's journal goes out at once and a plan edit 2 s later, so one can close with its journal out and its plan
// not. Figures invented.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../lib/nostr/syncEngine', () => ({ publishPlanEventsNow: () => {}, schedulePlanPublish: () => {}, schedulePrefsPublish: () => {}, publishRecordsNow: () => {}, scheduleRecordsPublish: () => {} }));
import { useStore } from '../useStore';
import { FIGURES, SEC, MIN, HOUR, DAY, T0, both, shown, world, mulberry, type File, type Reading } from './balanceWorld';

const st = () => useStore.getState();
type W = ReturnType<typeof world>;
const chance = Math.random;   // a word's id ends in a random mark, which settles a tie of two at one time: each seed draws its own marks, so it plays the same every time
const marks = (seed: number) => { Math.random = mulberry(seed * 7_368_787 + 3); };
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); Math.random = chance; });

/** The journal's newest reading, by its day, then by when it was first logged — found here, not by the app. */
const newestOf = (list: readonly Reading[]): Reading | undefined => [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.at ?? a.ts) - (b.at ?? b.ts))).pop();
const journalOf = (w: W, d: string) => w.of(d).dayLog.map((e) => `${e.id}@${e.ts}`).sort().join();
/** Each of these devices shows what was read or typed last, of what it has heard; with nothing left that says a balance, a figure and no date. Gives what is right, figure by figure. */
function judge(w: W, who: readonly string[], tag: string): ([number, string] | null)[] {
  for (const d of who) for (const f of FIGURES) {
    const right = w.right(d, f), is = shown(w.of(d), f);
    if (right === null) expect(is[1], `${tag}: ${d}, ${f} — nothing says it, so no date`).toBeNull(); else expect(is, `${tag}: ${d}, ${f}`).toEqual(right);
  }
  return FIGURES.map((f) => w.right(who[0], f));
}
/** The Undo: and what a balance typed on the backup's phone says is gone with it, but where a device has it from that phone itself (D5). */
const undo = (w: W, d: string, knew: ReadonlySet<number>) => { const u = w.undo(d); for (const k of [...w.knows(d)]) if (!knew.has(k)) w.knows(d).delete(k); return u; };

describe('⭐ Restore v1.9 — once every device has synced', () => {
  it('⭐ A PHONE LOST — offline, it deletes, corrects, types, logs late, restores and undoes; it is backed up and lost, and its backup goes on a new phone, before the first sync or after it. Right after, the new phone shows what the lost one did; once all have synced each balance is the last one read or typed — and in either order the end is the same', () => {
    const reached = { figures: 0, readWon: 0, typedWon: 0, onlyInTheFile: 0, unheard: 0, none: 0, undone: 0, itselfRestored: 0, longAgo: 0, eitherOrder: 0, entryStays: 0, notMet: 0 };
    for (let seed = 1; seed <= 500; seed++) {
      marks(seed); const r = mulberry(seed * 104_729 + 7), w = world(['home', 'phone']), files: File[] = [], tag = `A PHONE LOST seed ${seed}`;
      const wait = (quick: number) => w.wait(r() < quick ? Math.floor(1500 + r() * 8000) : r() < 0.7 ? Math.floor(1 + r() * 60) * MIN : Math.floor(1 + r() * 60) * HOUR);
      const act = (d: string) => {
        const list = w.readings(d), roll = r(), e = r() < 0.8 ? newestOf(list)! : list[Math.floor(r() * list.length)];
        if (roll < 0.34 || !list.length) w.read(d, r() < 0.6 ? 0 : 1 + Math.floor(r() * 4), r() < 0.7);
        else if (roll < 0.48) w.type(d, roll < 0.42 ? 'strike' : 'cb');
        else if (roll < 0.85) w.drop(d, e);
        else w.fix(d, e, r() < 0.4 ? Math.floor(r() * 5) : null);
      };
      const online = (d: string, others: string[]) => { act(d); w.wait(5 * SEC); w.sync(d); for (const o of others) { w.wait(MIN); w.sync(o); } };
      for (let k = 1 + Math.floor(r() * 4); k > 0; k--) { wait(0.1); if (r() < 0.4) files.push(w.export('phone')); const d = r() < 0.5 ? 'home' : 'phone'; online(d, [d === 'home' ? 'phone' : 'home']); }
      if (r() < 0.25) { w.wait(100 * DAY); reached.longAgo++; }   // the plan's log lets go of what was said this long ago
      if (r() < 0.5) { wait(0); online('home', r() < 0.5 ? ['phone'] : []); }   // …the last of it perhaps not heard on the phone
      if (r() < 0.3) { act('phone'); w.wait(2500); w.sync('phone'); w.wait(Math.floor(500 + r() * 3000)); const top = newestOf(w.readings('phone')); if (top) w.drop('phone', top); }   // sent, and gone over within seconds
      if (r() < 0.2) {   // the backup of a spare phone, a balance typed there today, restored and sent — and undone once offline
        w.copy('spare', 'phone'); w.wait(MIN); w.type('spare', 'strike'); const other = w.export('spare'); w.wait(MIN);
        const knew = new Set(w.knows('phone')); w.restore('phone', other); w.wait(3 * SEC); w.sync('phone'); if (r() < 0.5) { w.wait(MIN); w.sync('home'); }
        wait(0.2); if (undo(w, 'phone', knew).putBack > 0) reached.undone++;
        w.gone.add(w.typed.length - 1); for (const d of ['home', 'phone']) w.knows(d).delete(w.typed.length - 1);   // …taken back for whoever had heard of it
      }
      // Offline from here on.
      let phone = 'phone';
      for (let k = 1 + Math.floor(r() * 4); k > 0; k--) {
        wait(0.3); const roll = r();
        if (roll < 0.12 && files.length) w.restore(phone, files[Math.floor(r() * files.length)], r() < 0.5);
        else if (roll < 0.22) { const file = w.export(phone), next = `${phone}+`; w.wait(HOUR); w.fresh(next); phone = next; w.restore(phone, file); reached.itselfRestored++; }
        else act(phone);
      }
      wait(0.3); const file = w.export(phone), lost = both(w.of(phone)), ofTheFile = FIGURES.map((f) => w.right(phone, f));
      for (let k = Math.floor(r() * 3); k > 0; k--) { wait(0.1); online('home', []); }
      wait(0);
      const restore = () => { const c = w.restore('next', file); if (c.lost || c.unreadable) throw new Error('premise: not refused'); return c.stays.days; };
      const end = () => { for (const d of ['next', 'home', 'next']) { w.wait(MIN); w.sync(d); } return judge(w, ['home', 'next'], tag); };
      // The new phone signs in first, as one that is online does: it holds what the relays hold, and the restore adds to that.
      const back = w.fork(); w.fresh('next'); w.sync('next'); w.wait(MIN);
      const stays = restore(), signedIn = end(), theirs = [both(w.of('home')), both(w.of('next'))], theJournal = journalOf(w, 'home'), first = journalOf(w, 'next') !== theJournal;
      if (!first) expect(theirs[1], `${tag}, signed in first: the devices agree`).toBe(theirs[0]);
      // …or it is restored before it has heard anything.
      back(); w.wait(MIN); w.fresh('next'); restore();
      expect(both(w.of('next')), `${tag}: right after, the lost phone's own`).toBe(lost);
      const restoredFirst = end(), apart = journalOf(w, 'next') !== journalOf(w, 'home');
      if (!apart) expect(both(w.of('next')), `${tag}, restored first: the devices agree`).toBe(both(w.of('home')));
      // (An entry deleted over 90 days ago, its note gone from one device and not yet from the other, is back on one of the two for now: BL74's call 2.)
      if (first || apart) { expect(w.now() - T0, `${tag}: the journals have met`).toBeGreaterThan(90 * DAY); reached.notMet++; }
      else if (stays > 0) reached.entryStays++;
      else { expect([theJournal, signedIn], `${tag}: in either order`).toEqual([journalOf(w, 'home'), restoredFirst]); reached.eitherOrder++; }
      restoredFirst.forEach((right, i) => {
        reached.figures++; if (right === null) { reached.none++; return; }
        if (w.typed.some((t) => t.v === right[0])) reached.typedWon++; else reached.readWon++;
        if (JSON.stringify(right) !== JSON.stringify(ofTheFile[i])) reached.unheard++;   // one the lost phone never heard of
        else if (JSON.stringify(theirs[0]) !== lost && !w.typed.some((t, k) => t.v === right[0] && w.knows('home').has(k) && !file.knew.has(k))) reached.onlyInTheFile++;
      });
    }
    if (process.env.TWO_LOG) console.log('LOST', JSON.stringify(reached));
    expect(reached.figures, 'A PHONE LOST figures').toBe(1000);
    const least = { readWon: 500, typedWon: 120, onlyInTheFile: 300, unheard: 200, none: 90, undone: 60, itselfRestored: 100, longAgo: 90, eitherOrder: 200, entryStays: 120 } as const;
    for (const [what, n] of Object.entries(least)) expect(reached[what as keyof typeof least], `A PHONE LOST reached: ${what}, ${JSON.stringify(reached)}`).toBeGreaterThan(n);
  }, 90_000);

  it('⭐ BACK WITH ITS BALANCES — a deleted reading brought back, the journal\'s newest again: once every device has synced each balance is its own, or one said after it — also where the phone that brought it back had not heard, by then, what the others said since, and whatever it restored or undid after', () => {
    const reached = { back: 0, itsOwn: 0, saidAfter: 0, thenRestored: 0, thenUndone: 0 };
    for (let seed = 1; seed <= 400; seed++) {
      marks(seed); const r = mulberry(seed * 15_485_863 + 11), D = ['home', 'phone', 'third'], w = world(D);
      const act = (d: string, what = r()) => {
        const held = w.readings(d), e = r() < 0.7 ? newestOf(held)! : held[Math.floor(r() * held.length)];
        if (what < 0.36 || !held.length) w.read(d, 1 + Math.floor(r() * 9), r() < 0.8);
        else if (what < 0.48) { w.wait(DAY); w.type(d, r() < 0.6 ? 'strike' : 'cb'); w.wait(DAY); }
        else if (what < 0.8) { w.drop(d, e); if (r() < 0.2) { w.wait(3 * SEC); w.undrop(d, e); } }
        else w.fix(d, e);
      };
      const wait = () => w.wait(r() < 0.3 ? Math.floor(1500 + r() * 9000) : r() < 0.7 ? Math.floor(1 + r() * 60) * MIN : Math.floor(1 + r() * 30) * HOUR);
      const after = (d: string) => { const roll = r(); if (roll < 0.5) { w.wait(3 * SEC); w.sync(d); } else if (roll < 0.85) { w.wait(SEC / 2); w.closed(d); } };
      for (let k = 2 + Math.floor(r() * 3); k > 0; k--) { act('home'); w.wait(3 * SEC); w.sync('home'); w.wait(Math.floor(1 + r() * 30) * HOUR); }
      for (const d of ['phone', 'third']) { w.wait(MIN); w.sync(d); }
      const file = w.export(D[Math.floor(r() * 3)]), who = r() < 0.7 ? 'home' : 'third';
      wait(); act(who, 0.7); after(who); w.wait(SEC); w.pull('phone');   // one is deleted elsewhere; the phone hears of it — perhaps not of what it set
      for (let k = Math.floor(r() * 4); k > 0; k--) { wait(); act(who); after(who); if (r() < 0.3) { w.wait(SEC); w.pull('phone'); } }
      wait(); const then = r(), other = w.export(D[Math.floor(r() * 3)]), back = w.fork();
      for (const how of ['before a sync', 'after one'] as const) {
        back(); if (how === 'after one') for (const d of [...D, ...D]) { w.wait(SEC); w.sync(d); }
        w.wait(10 * MIN); const notes = w.of('phone').deletedDayEvents, knew = new Set(w.knows('phone'));
        if (then < 0.4) w.on('phone', () => st().setIncome(4321));   // …so that there is something to undo
        w.restore('phone', file, true);
        if (then < 0.4) { w.wait(MIN); if (then < 0.15) w.restore('phone', file); else if (then < 0.25) w.restore('phone', other); else undo(w, 'phone', knew); }
        for (let k = 0; k < 3; k++) for (const d of D) { w.wait(MIN); w.sync(d); }
        const tag = `BACK WITH ITS BALANCES seed ${seed}, ${how}`, right = judge(w, D, tag);
        for (const d of D) expect(both(w.of(d)), `${tag}: the devices agree`).toBe(both(w.of('home')));
        const newest = newestOf(w.readings('home')); if (!newest || !(newest.id in notes)) continue;
        reached.back++; if (then < 0.25) reached.thenRestored++; else if (then < 0.4) reached.thenUndone++;
        const own = right.filter((is, i) => is !== null && is[0] === [newest.reading.strikeBal, newest.reading.cbBal][i]).length;
        if (own > 0) reached.itsOwn++; if (own < right.length) reached.saidAfter++;
      }
    }
    if (process.env.TWO_LOG) console.log('BACK', JSON.stringify(reached));
    const least = { back: 200, itsOwn: 200, saidAfter: 80, thenRestored: 50, thenUndone: 30 } as const;
    for (const [what, n] of Object.entries(least)) expect(reached[what as keyof typeof least], `BACK WITH ITS BALANCES reached: ${what}, ${JSON.stringify(reached)}`).toBeGreaterThan(n);
  }, 90_000);

  it('⭐ IN STEP WITH ITS READINGS — any of three devices restores, with the switch or without, again, or undone, while the others log, correct and delete what it has not heard of: once every device has synced, all show the same, and no balance is one of a reading since deleted or corrected', () => {
    const reached = { restored: 0, moved: 0, gone: 0, undone: 0, broughtBack: 0 };
    for (let seed = 1; seed <= 300; seed++) {
      marks(seed); const r = mulberry(seed * 32_452_843 + 17), D = ['home', 'phone', 'third'], w = world(D), files: File[] = [], pick = () => D[Math.floor(r() * 3)];
      const wait = (quick: number) => w.wait(r() < quick ? Math.floor(1500 + r() * 9000) : r() < 0.7 ? Math.floor(1 + r() * 60) * MIN : Math.floor(1 + r() * 30) * HOUR);
      const one = (d: string) => { const list = w.readings(d); return r() < 0.8 ? newestOf(list) : list[Math.floor(r() * list.length)]; };
      const logs = (d: string) => w.read(d, r() < 0.45 ? 0 : 1 + Math.floor(r() * 6), r() < 0.85);
      const drops = (d: string) => { const e = one(d); if (!e) logs(d); else if (r() < 0.6) w.drop(d, e); else w.fix(d, e); };
      const after = (d: string) => { const roll = r(); if (roll < 0.3) { w.wait(3 * SEC); w.sync(d); } else if (roll < 0.7) { w.wait(SEC / 2); w.closed(d); } };   // …or offline: nothing went out
      for (let k = 2 + Math.floor(r() * 2); k > 0; k--) { logs('home'); w.wait(3 * SEC); w.sync('home'); wait(0); }
      for (const d of ['phone', 'third']) { w.wait(MIN); w.sync(d); }
      files.push(w.export(pick()));
      for (let k = 1 + Math.floor(r() * 3); k > 0; k--) {   // one logs, the others hear of it or of its journal alone, one of them deletes or corrects it, and another restores
        wait(0); const a = pick(); logs(a); after(a);
        for (const d of D) if (d !== a && r() < 0.6) { w.wait(MIN); w.pull(d); }
        wait(0.2); const b = pick(); drops(b); after(b); if (r() < 0.3) files.push(w.export(pick()));
      }
      wait(0.3); const c = pick(), file = files[Math.floor(r() * files.length)], bringBack = r() < 0.6, then = r(), was = both(w.of(c)), knew = new Set(w.knows(c));
      if (then >= 0.2 && then < 0.35) w.on(c, () => st().setIncome(4321));   // …so that there is something to undo
      const counts = w.restore(c, file, bringBack); reached.restored++; if (counts.revived > 0) reached.broughtBack++;
      const shows = both(w.of(c)); if (shows !== was) reached.moved++;
      if (then < 0.2) { w.wait(MIN); w.restore(c, file, !bringBack); } else if (then < 0.35) { w.wait(MIN); if (w.of(c).restoreUndo) reached.undone++; undo(w, c, knew); }
      for (let k = 0; k < 3; k++) for (const d of D) { w.wait(MIN); w.sync(d); }
      judge(w, D, `IN STEP seed ${seed}`);
      for (const d of D) expect(both(w.of(d)), `IN STEP seed ${seed}: the devices agree`).toBe(both(w.of('home')));
      if (shows !== both(w.of('home'))) reached.gone++;   // what the restore showed was gone past, corrected or deleted elsewhere
    }
    if (process.env.TWO_LOG) console.log('IN STEP', JSON.stringify(reached));
    const least = { moved: 30, gone: 100, undone: 30, broughtBack: 35 } as const;
    for (const [what, n] of Object.entries(least)) expect(reached[what as keyof typeof least], `IN STEP reached: ${what}, ${JSON.stringify(reached)}`).toBeGreaterThan(n);
  }, 90_000);
});
