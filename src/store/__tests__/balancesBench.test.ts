// Batch 3 — THE BENCHES, SMALL: 400 invented histories of each kind the full benches ran by the ten thousand (their counts: docs/claude/test-suite.md). People log,
// correct, delete, bring back and type on several devices, now and then before one has heard of another, and a phone is put away mid-sync, with its journal out and its
// plan not. After each step, and once all have synced: does each balance, and cold storage's total, say what was read or typed last, of what that device has heard?
// `right` (balanceWorld.ts) keeps that apart from the app. Each bench counts what it did, so that one that stopped reaching a case goes red.
// ⚠ SYNTHETIC: every figure is invented.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const shim = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => { mem.clear(); } };
  Object.assign(globalThis, { localStorage: shim, sessionStorage: shim });
});
vi.mock('../../lib/nostr/syncEngine', () => ({ publishPlanEventsNow: () => {}, schedulePlanPublish: () => {}, schedulePrefsPublish: () => {}, publishRecordsNow: () => {}, scheduleRecordsPublish: () => {} }));
import { isFigure, undoPutsBack } from '../../lib/backup/restorePlan';
import { compactPlanEvents } from '../../lib/planEvents/compact';
import type { PlanEvent } from '../../lib/planEvents/types';
import { BALANCE_FIGURES, settleBalance } from '../../simulation/balances';
import { FIGURES, SEC, MIN, HOUR, DAY, both, shown, world, mulberry, type Reading } from './balanceWorld';

type W = ReturnType<typeof world>;
const HISTORIES = 400, chance = Math.random;
/** A word's id ends in a random mark: each history draws its own, so it plays the same every time. */
const marks = (seed: number) => { Math.random = mulberry(seed * 7_368_787 + 3); };
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.useRealTimers(); Math.random = chance; });

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** What is wrong on these devices, in words: a balance or its date, a date where nothing says the balance, cold storage's total, two that differ — or one that shows
 *  what a phone with nothing on its screen, given the same journal and the same log, would not. Nothing: []. */
function wrong(w: W, who: readonly string[]): string[] {
  const all = (d: string) => both(w.of(d)) + String(w.of(d).coldStorageBtc), out: string[] = [];
  for (const d of who) {
    if (all(d) !== all(who[0])) out.push(`${d} and ${who[0]} differ`);
    FIGURES.forEach((f, i) => {
      const right = w.right(d, f), is = shown(w.of(d), f), { dayLog, planEvents } = w.of(d), empty = settleBalance(dayLog, planEvents, BALANCE_FIGURES[i], { value: -1, asOf: null }, w.now());
      if (right === null ? is[1] !== null : !same(is, right)) out.push(`${d}, ${f}: ${JSON.stringify(is)}, not ${JSON.stringify(right)}`);
      if (empty.value !== -1 && !same(is, [empty.value, empty.asOf])) out.push(`${d}, ${f}: ${JSON.stringify(is)}, and an empty phone ${JSON.stringify(empty)}`);
    });
    const cold = w.rightCold(d); if (cold !== null && w.of(d).coldStorageBtc !== cold) out.push(`${d}, cold: ${w.of(d).coldStorageBtc}, not ${cold}`);
  }
  return out;
}
const KINDS = ['read', 'box', 'type', 'fix', 'drop', 'undrop', 'cold', 'other'] as const;
/** What a person does on a device, drawn by chance: the newest reading more often than another, today more often than another day. `ahead`: a day to come, too. */
function person(w: W, r: () => number, did: Record<string, number>, ahead = false) {
  let gone: Reading | null = null;
  return (d: string): void => {
    const list = w.readings(d), e = list.length > 0 ? list[r() < 0.7 ? list.length - 1 : Math.floor(r() * list.length)] : null, f = r() < 0.5 ? 'strike' : 'cb';
    const back = r() < 0.7 ? 0 : ahead && r() < 0.5 ? -(1 + Math.floor(r() * 5)) : 1 + Math.floor(r() * 4), drawn = KINDS[Math.floor(r() * (KINDS.length + 2))] ?? 'read';
    const what = (drawn === 'fix' || drawn === 'drop') && !e ? 'read' : drawn === 'undrop' && !gone ? 'read' : drawn;
    if (what === 'read') w.read(d, back, r() < 0.7); else if (what === 'box') w.box(d, f); else if (what === 'type') w.type(d, f); else if (what === 'cold') w.cold(d); else if (what === 'other') w.other(d);
    else if (what === 'fix') w.fix(d, e!, r() < 0.3 ? back : null); else if (what === 'drop') { gone = e; w.drop(d, e!); } else { w.undrop(d, gone!); gone = null; }
    did[what] = (did[what] ?? 0) + 1; if (back < 0 && what === 'read') did.ahead = (did.ahead ?? 0) + 1;
  };
}
/** A step on a device — the app opened first, for the day may have turned — is right at once. */
function step(w: W, d: string, what: string, does: () => unknown): void { w.open(d); does(); expect(wrong(w, [d]), `${what}, ${d}, at once`).toEqual([]); }
/** These sync, twice round, and are opened: midnight may pass between the one's last sync and the other's. */
const allSync = (w: W, ...who: string[]): void => { w.settle(...who); who.forEach(w.open); };
/** Minutes, or hours up to more than a day. */
const gap = (r: () => number): number => (r() < 0.6 ? Math.floor(1 + r() * 60) * MIN : Math.floor(1 + r() * 30) * HOUR);
/** Every case was reached, this often at least. */
function reached(what: string, did: Record<string, number>, least: Record<string, number>): void {
  if (process.env.TWO_LOG) console.log(what, JSON.stringify(did));
  for (const [k, n] of Object.entries(least)) expect(did[k] ?? 0, `${what} reached: ${k}, of ${JSON.stringify(did)}`).toBeGreaterThanOrEqual(n);
}

describe('⭐ THE BENCHES, SMALL — once all have synced, each balance is the one read or typed last, on every device', () => {
  for (const D of [['home', 'phone'], ['home', 'phone', 'third']]) {
    it(`⭐ ${HISTORIES} histories on ${D.length} devices — a fourth of them with readings dated ahead, a fifth with months between entries`, () => {
      const did: Record<string, number> = {};
      for (let seed = 1; seed <= HISTORIES; seed++) {
        marks(seed); const r = mulberry(seed * 7919 + D.length), w = world(D), act = person(w, r, did, seed % 4 === 0);
        w.read('home', 3); w.cold('home'); w.settle();
        for (let k = 4 + Math.floor(r() * 9); k > 0; k--) {
          const tag = `history ${seed}, ${D.length} devices`; w.wait(gap(r)); const d = D[Math.floor(r() * D.length)]; step(w, d, tag, () => act(d));
          if (seed % 5 === 0 && r() < 0.15) { w.wait(Math.floor(20 + r() * 100) * DAY); did.months = (did.months ?? 0) + 1; }
          if (r() < 0.65) {
            w.wait(r() < 0.5 ? 3 * SEC : SEC / 2);
            if (r() < 0.75) step(w, d, tag, () => w.sync(d)); else { step(w, d, tag, () => w.closed(d)); did.closed = (did.closed ?? 0) + 1; }
            for (const o of D) if (o !== d && r() < 0.5) { w.wait(MIN); step(w, o, tag, r() < 0.8 ? () => w.sync(o) : () => w.pull(o)); }
          } else did.offline = (did.offline ?? 0) + 1;
        }
        allSync(w, ...D);
        expect(wrong(w, D), `history ${seed}, ${D.length} devices`).toEqual([]);
        for (const f of FIGURES) if (w.right('home', f) === null) did['nothing says it'] = (did['nothing says it'] ?? 0) + 1;
      }
      reached(`${D.length} DEVICES`, did, { read: 800, box: 250, type: 250, fix: 250, drop: 250, undrop: 50, cold: 250, other: 250, ahead: 40, months: 40, closed: 300, offline: 800, 'nothing says it': 5 });
    }, 60_000);
  }

  it(`⭐ ${HISTORIES} new phones that get the journal and not the plan, for a while — at each pull the newest reading, whatever it showed before; once the plan comes, the one read or typed last`, () => {
    const did: Record<string, number> = {}, D = ['home', 'phone', 'new'];
    for (let seed = 1; seed <= HISTORIES; seed++) {
      marks(seed); const r = mulberry(seed * 7919 + 11), w = world(D), act = person(w, r, did, seed % 4 === 0), tag = `new phone ${seed}`;
      w.read('home', 3); w.cold('home'); w.settle('home', 'phone'); w.fresh('new');
      for (let k = 3 + Math.floor(r() * 7); k > 0; k--) {
        w.wait(gap(r)); const d = r() < 0.6 ? 'home' : 'phone'; step(w, d, tag, () => act(d)); w.wait(4 * SEC); if (r() < 0.8) w.sync(d); if (r() < 0.5) { w.wait(MIN); w.sync(d === 'home' ? 'phone' : 'home'); }
        if (r() < 0.6) { w.wait(MIN); step(w, 'new', tag, () => w.pull('new', false)); did['the journal alone'] = (did['the journal alone'] ?? 0) + 1; for (const f of FIGURES) if (w.right('new', f) === null) did['nothing says it'] = (did['nothing says it'] ?? 0) + 1; }
      }
      allSync(w, ...D);
      expect(wrong(w, D), `${tag}, the plan come`).toEqual([]);
    }
    reached('THE JOURNAL ALONE', did, { 'the journal alone': 1000, 'nothing says it': 60, fix: 200, drop: 200, type: 200 });
  }, 60_000);

  it(`⭐ ${HISTORIES} phones lost — the last backup on a new phone: restored before its first sync or after it, twice, or with the switch; and where the phone wasn't lost after all, one last sync says the same`, () => {
    const did: Record<string, number> = {};
    for (let seed = 1; seed <= HISTORIES; seed++) {
      marks(seed); const r = mulberry(seed * 7919 + 5), w = world(['home', 'phone']), act = person(w, r, did);
      w.read('home', 3); w.cold('home'); w.settle();
      for (let k = 2 + Math.floor(r() * 4); k > 0; k--) { w.wait(gap(r)); const d = r() < 0.5 ? 'home' : 'phone'; act(d); w.wait(4 * SEC); if (r() < 0.8) w.sync(d); if (r() < 0.5) { w.wait(MIN); w.sync(d === 'home' ? 'phone' : 'home'); } }
      if (r() < 0.15) { w.wait(100 * DAY); did['a hundred days on'] = (did['a hundred days on'] ?? 0) + 1; }
      const offline = Math.floor(r() * 4); for (let k = 0; k < offline; k++) { w.wait(gap(r)); act('phone'); }   // nobody hears of these but the backup
      if (offline > 0) did['in the backup alone'] = (did['in the backup alone'] ?? 0) + 1;
      w.wait(gap(r)); const file = w.export('phone');
      for (let k = Math.floor(r() * 3); k > 0; k--) { w.wait(gap(r)); act('home'); w.wait(4 * SEC); w.sync('home'); did['at home since'] = (did['at home since'] ?? 0) + 1; }
      w.wait(gap(r)); const back = w.fork();
      for (const way of ['one last sync', 'restored first', 'signed in first', 'restored twice', 'with the switch'] as const) {
        back();
        if (way === 'one last sync') w.sync('phone');
        else {
          w.fresh('phone'); if (way !== 'restored first') { w.sync('phone'); w.wait(MIN); }
          const c = w.restore('phone', file, way === 'with the switch'); expect([c.lost, c.unreadable], `phone ${seed}, premise: not refused`).toEqual([0, 0]);
          expect(wrong(w, ['phone']), `phone ${seed}, ${way}, before it syncs`).toEqual([]);
          if (c.revived > 0) did['brought back'] = (did['brought back'] ?? 0) + 1;
          if (way === 'restored twice') {
            const { planEvents } = w.of('phone'), was = both(w.of('phone')); w.wait(MIN);
            // (A word of the file's that is over 90 days old goes in again where the log has let go of it: the next tidy-up lets go of it again.)
            const kept = (log: PlanEvent[]) => compactPlanEvents(log, w.now()).filter((e) => isFigure(e.field)).map((e) => e.id);
            expect([w.restore('phone', file).settingsChanged, both(w.of('phone')), kept(w.of('phone').planEvents)], `phone ${seed}: twice is once`).toEqual([0, was, kept(planEvents)]);
          }
        }
        allSync(w, 'phone', 'home');
        expect(wrong(w, ['home', 'phone']), `phone ${seed}, ${way}`).toEqual([]);
        did[way] = (did[way] ?? 0) + 1;
      }
    }
    reached('PHONES LOST', did, { read: 600, box: 120, type: 120, fix: 120, drop: 120, undrop: 30, cold: 120, other: 120, 'a hundred days on': 40, 'in the backup alone': 200, 'at home since': 250, 'brought back': 15, 'restored first': HISTORIES, 'signed in first': HISTORIES });
  }, 60_000);

  it(`⭐ ${HISTORIES} restores undone — another phone's backup on one in use, then the Undo: what the card offers is what goes back; each balance is what it would be had the backup's words never come, and the entries it added stay — also where home typed before those words, and is heard only after the Undo`, () => {
    const did: Record<string, number> = {}, count = (k: string, by = 1) => { did[k] = (did[k] ?? 0) + by; };
    for (let seed = 1; seed <= HISTORIES; seed++) {
      marks(seed); const r = mulberry(seed * 7919 + 7), w = world(['home', 'phone']), act = person(w, r, did), tag = `undone ${seed}`;
      w.read('home', 3); w.cold('home'); w.settle(); w.fresh('old'); w.copy('old', 'phone');
      const away = r() < 0.4; if (away) { w.wait(gap(r)); if (r() < 0.6) w.type('home', r() < 0.5 ? 'strike' : 'cb'); else act('home'); count('home typed before, unheard'); }
      for (let k = 1 + Math.floor(r() * 3); k > 0; k--) { w.wait(gap(r)); act('old'); }   // a third phone, offline: its backup is the file
      w.wait(gap(r)); const file = w.export('old');
      for (let k = Math.floor(r() * 4); k > 0; k--) { w.wait(gap(r)); const d = away || r() < 0.5 ? 'phone' : 'home'; act(d); w.wait(4 * SEC); if (!away) { w.sync(d); if (r() < 0.5) { w.wait(MIN); w.sync(d === 'home' ? 'phone' : 'home'); } } }
      w.wait(gap(r)); const knew = new Set(w.knows('phone')), before = both(w.of('phone')), c = w.restore('phone', file), record = w.of('phone').restoreUndo;
      expect(record !== null, `${tag}: a record is kept where an Undo is promised, and nowhere else`).toBe(c.undoable);
      if (both(w.of('phone')) !== before) count('the restore moved a balance');
      if (!record) { count('none promised'); allSync(w, 'phone', 'home'); expect(wrong(w, ['home', 'phone']), `${tag}, none promised`).toEqual([]); continue; }
      if (r() < 0.5) { w.wait(MIN); w.sync('phone'); if (r() < 0.5) { w.wait(MIN); w.sync('home'); count('heard at home first'); } }
      w.wait(MIN); const offer = undoPutsBack(w.of('phone'), record, w.now()), u = w.undo('phone');
      expect(offer, `${tag}: the card's offer`).toBe(u.putBack); count('undone'); if (u.putBack > 0) count('put back'); if (u.stays.length > 0) count('left to the journal');
      w.typed.forEach((_, k) => { if (file.knew.has(k) && !knew.has(k)) w.gone.add(k); });   // …typed on that third phone, which never syncs: said by nobody else
      expect(wrong(w, ['phone']), `${tag}, at once`).toEqual([]);
      allSync(w, 'phone', 'home');
      expect(wrong(w, ['home', 'phone']), `${tag}, once synced`).toEqual([]);
      for (let k = 1 + Math.floor(r() * 3); k > 0; k--) { w.wait(gap(r)); const d = r() < 0.5 ? 'home' : 'phone'; act(d); w.wait(4 * SEC); w.sync(d); }
      allSync(w, 'phone', 'home');
      expect(wrong(w, ['home', 'phone']), `${tag}, a few entries later`).toEqual([]);
    }
    reached('UNDONE', did, { undone: 60, 'put back': 50, 'left to the journal': 10, 'home typed before, unheard': 120, 'heard at home first': 10, 'the restore moved a balance': 150, 'none promised': 100, type: 150, cold: 150 });
  }, 60_000);
});
