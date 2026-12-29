import type { StoreState } from '../../store/useStore';
import { buildSettingsPayload } from '../../store/payloads';
import { todayLocalISO } from '../../utils/format';
import { CURRENT_STORE_VERSION } from '../storeVersion';
import { unitOf } from './restorePlan';
import { MAX_WORDS_CHARS } from './validatePlanBackup';
import type { PlanEvent } from '../planEvents/types';
import { DATED_FIGURES, neverDropped, wordsOf, wordsOwed } from '../../simulation/balances';
import { balanceShown } from '../../store/dailyRouting';
import { stampBalances } from '../../store/balanceWords';
import { downloadBlob } from './downloadFile';

/**
 * Plan Export / Backup Tool — EXPORT phase only (read-only; no import/restore, no store writes).
 * A local, in-hand copy of the owner's plan independent of the relay/sync path. PLAN-ONLY scope —
 * strips the sharing/transport config (the viewers roster + nextViewerIndex + nostrRelays), which is
 * re-establishable and relationship-specific, not irreplaceable. The nsec key-backup is a separate
 * artifact (Phase 1.5), not this tool.
 */
export interface PlanBackup {
  format: 'personal-bloc-plan-backup';
  schemaVersion: number;
  storeVersion: number;
  exportedAt: string;
  plan: {
    settings: Record<string, unknown>;
    records: {
      monthlyLog: unknown[];
      deletedMonths: Record<number, number>;
      dayLog: unknown[];
      deletedDayEvents: Record<string, number>;
    };
    /** Restore — times only (ms), for the figures with their own date (`x` + `xAsOf`): when this device's plan log last SAID
     *  each, and when this device was last in TOUCH with the others (the newest copy of the plan it sent or read; 0: never —
     *  ⚠ a send counts, though it reads nothing). A figure's date is the day it is FOR — a deletion sets a balance back to
     *  an older day, long after it — so a restore needs both to give the figure its place among other devices' words
     *  (Batch 3: `words`, below, does that now; these two stay for an app from before it, which reads a file by them.) A figure the log never said is left out. ⚠ An addition, not a new format: `schemaVersion` stays 1, an app from before it reads the file and passes it
     *  by, and a file without it is read by the day. */
    figureTimes?: { said: Record<string, number>; heard: number };
    /** Batch 3 — this device's last words on each dated figure (typed, undone, a note): a restore adds them to the log there, as a sync would. An addition, as figureTimes is. */
    words?: PlanEvent[];
  };
}

function figureTimes(s: StoreState, settings: object): { said: Record<string, number>; heard: number } {
  const said: Record<string, number> = {};
  for (const e of s.planEvents) {
    const figure = unitOf(e.field);   // a figure and its date are said together
    if (`${figure}AsOf` in settings) said[figure] = Math.max(said[figure] ?? 0, e.ts);
  }
  // Whole seconds, rounded down: to the end of that second, so that a word said in it counts as heard.
  return { said, heard: s.lastPlanEventsSyncAt === null ? 0 : (s.lastPlanEventsSyncAt + 1) * 1000 };
}

/** What this device last said of each dated figure: what was typed, with every word before it that could still come to stand; the marks of an Undo; and the last
 *  word of any kind, so that a device left with nothing that says the figure still shows it. Words from before Batch 3 are settled first, on a copy, as the
 *  journal's first action would. */
function datedWords(s: StoreState, now: number = Date.now()): PlanEvent[] {
  const log = stampBalances(s.planEvents, wordsOwed(s.dayLog, s.dayLog, s.planEvents, balanceShown(s), now)), { keep } = neverDropped(log, now);
  const out = DATED_FIGURES.flatMap((figure) => {
    const words = wordsOf(log, figure), said = words.filter((w) => w.by !== 'none').reverse(), last = said[0], typed = said.find((w) => w.by !== 'reading');
    return words.filter((w) => w === last || keep.has(w.events[0])).map((w) => ({ ...w, needed: w === last || w === typed }));
  });
  const events = () => out.flatMap((w) => w.events.map(({ file: _file, ...e }) => e));   // a backup's word it holds is this device's word, in its own backup
  // Never a file its own restore would refuse: over the room for them the oldest goes first, but no figure's last word, nor its last typed one.
  while (JSON.stringify(events()).length > MAX_WORDS_CHARS) out.splice(out.indexOf(out.filter((w) => !w.needed).reduce((a, b) => (b.ts < a.ts ? b : a))), 1);
  return events();
}

export function buildPlanBackup(s: StoreState): PlanBackup {
  const full = buildSettingsPayload(s);
  const { viewers: _vs, nextViewerIndex: _ni, removedViewers: _rv, nostrRelays: _r, ...planSettings } = full;
  return {
    format: 'personal-bloc-plan-backup',
    schemaVersion: 1,
    storeVersion: CURRENT_STORE_VERSION,   // single source (src/lib/storeVersion.ts) — mirrors the store's persist `version`
    exportedAt: new Date().toISOString(),   // machine timestamp — UTC ISO is correct (not a user-facing "today")
    plan: {
      settings: planSettings,
      records: {
        monthlyLog: s.monthlyLog,
        deletedMonths: s.deletedMonths,
        dayLog: s.dayLog,
        deletedDayEvents: s.deletedDayEvents,
      },
      figureTimes: figureTimes(s, planSettings),
      words: datedWords(s),
    },
  };
}

export function downloadPlanBackup(s: StoreState): void {
  const backup = buildPlanBackup(s);
  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  downloadBlob(blob, `personal-bloc-backup-${todayLocalISO()}.json`);   // the shared, iOS-verified save pattern
}
