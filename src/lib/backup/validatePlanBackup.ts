// Plan Import/Restore — the PURE validator. Runs FULLY before any store read/write; node-testable. Imports only
// zero-import / type-only leaves (CURRENT_STORE_VERSION, VALIDATE_WHITELIST, the fold's two limits, and TYPE-only PlanBackup) so it never
// drags in useStore.
import { CURRENT_STORE_VERSION } from '../storeVersion';
import { VALIDATE_WHITELIST } from '../../store/settingsFields';
import { MAX_NOTE_NAMES, wholeMs } from '../planEvents/fold';
import type { PlanBackup } from './exportPlan';

// Mirrors DayEventKind (src/simulation/types.ts) — kept as a local runtime set (validation is a runtime concern).
const DAY_EVENT_KINDS = new Set([
  'draw', 'buy', 'paydown', 'minPayment', 'deposit', 'withdraw', 'balanceReading', 'cbCollateralReading',
]);

const MAX_EVENTS = 100_000;   // a corrupt/hostile file must not OOM the tab

export interface ImportSummary {
  exportedAt: string;
  months: number;
  dayEvents: number;
  deletions: number;   // deletedMonths + deletedDayEvents tombstones
  settingsPreview: {
    income?: number;
    expenses?: number;
    advisorActualBlocBalance?: number;
    advisorActualBlocBalanceAsOf?: string | null;
    cbLoanBalance?: number;
    cbLoanBalanceAsOf?: string | null;
  };
}

export type ImportRejection =
  | { code: 'not-a-backup'; message: string }
  | { code: 'version-mismatch'; message: string }
  | { code: 'bad-settings'; message: string }
  | { code: 'bad-records'; message: string }
  | { code: 'too-large'; message: string };

export type ValidateResult =
  | { ok: true; backup: PlanBackup; summary: ImportSummary }
  | { ok: false; reason: ImportRejection };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** A real calendar day, written as the app writes one: yyyy-mm-dd. */
export const realDay = (v: unknown): boolean => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d;
};

// Batch 3 (D1) — the backup's own words on its dated figures (`plan.words`) go into the plan log every device follows, so they are
// checked before anything is built on them: only the two balances, cold storage and their dates; each part of the right kind; a time
// the log can still go past. Anything else refuses the file, as a setting this app doesn't know does. ⚠ A word for another field would
// change the plan behind the settings' own check (measured: a viewer of a doctored file's own on the sharing list). The ids are never
// taken from the file: the restore makes its own (restorePlan's fileWords).
const WORD_FIELD = /^(advisorActualBlocBalance|cbLoanBalance|coldStorageBtc)(AsOf)?$/;
const WORD_KEYS = new Set(['id', 'ts', 'device', 'kind', 'field', 'value', 'by', 'of']);
/** The room a file's words may take, as JSON: half the plan log's budget (planEvents/compact), so that they never crowd out what this plan itself said. */
export const MAX_WORDS_CHARS = 16_384;
/** …and of one figure, so that its Undo can name them all in one mark; and the names in such a mark (restorePlan's undoMarks: those of the marks before it too,
 *  and what the restore noted itself). The app writes fewer of either. */
const MAX_WORDS = 100, MAX_MARK_NAMES = 128;
function validateWord(w: unknown): boolean {
  if (!isObject(w) || Object.keys(w).some((k) => !WORD_KEYS.has(k))) return false;
  const field = typeof w.field === 'string' ? WORD_FIELD.exec(w.field) : null;
  if (field === null || w.kind !== 'set' || typeof w.id !== 'string' || typeof w.device !== 'string' || !wholeMs(w.ts)) return false;
  if (w.by !== undefined && w.by !== 'hand' && w.by !== 'reading' && w.by !== 'none') return false;
  // `of` — the words an Undo takes back, or the one a note repeats, each by its time and its mark: the tail of an id (planEvents/fold's takenBack). No more than the
  // app writes: with no end to them, the plan's log would be too large to send, and the next backup made here would find no room for them.
  const { of } = w;
  if (of !== undefined && !((w.by === 'none' || w.by === 'reading') && Array.isArray(of) && of.length <= (w.by === 'none' ? MAX_MARK_NAMES : MAX_NOTE_NAMES)
    && of.every((name) => typeof name === 'string' && /^\d{1,16}(-\w{1,8})?$/.test(name)))) return false;
  if (field[2] === undefined) return typeof w.value === 'number' && Number.isFinite(w.value);
  return w.value === null || (field[1] === 'coldStorageBtc' ? wholeMs(w.value) : realDay(w.value));
}

const isStringNumberMap = (v: unknown): v is Record<string, number> =>
  isObject(v) && Object.values(v).every((n) => typeof n === 'number' && Number.isFinite(n));
// ⚠ keys NOT typeof-checked: JSON stringifies deletedMonths' numeric keys → string keys at runtime (mergeRecords
// coerces with Number(k)). Rejecting on key typeof would reject every real backup.

function validateDayEvent(e: unknown): boolean {
  if (!isObject(e)) return false;
  if (typeof e.id !== 'string' || typeof e.date !== 'string' || typeof e.ts !== 'number') return false;
  // Hotfix 1 — `at` (the ts an edited or restored event was first logged with — its place in its day) is optional; when
  // present it must be a finite number, or the journal's order rules would compare it as junk.
  if (e.at !== undefined && !(typeof e.at === 'number' && Number.isFinite(e.at))) return false;
  if (typeof e.kind !== 'string' || !DAY_EVENT_KINDS.has(e.kind)) return false;
  if (e.kind === 'draw' || e.kind === 'paydown') {
    // target is OPTIONAL (absent = Strike — every pre-CB backup); when present it must be a known venue.
    if (e.target !== undefined && e.target !== 'strike' && e.target !== 'cb') return false;
    if (e.fee !== undefined && !(typeof e.fee === 'number' && Number.isFinite(e.fee) && e.fee >= 0)) return false;
  }
  if (e.kind === 'deposit' || e.kind === 'withdraw') {
    // target is REQUIRED by the type, but validate it the same permissive way as draw/paydown: reject a
    // PRESENT-but-unknown venue (which every consumer silently drops as journal-only — isMonthlyMeaningful
    // wants 'strike', isColdMove wants 'cold', so a collateral move would vanish with no error), and never
    // reject a whole backup over an ABSENT one. 'cold' joined the union with the cold-storage ledger.
    if (e.target !== undefined && e.target !== 'strike' && e.target !== 'cb' && e.target !== 'cold') return false;
  }
  return true;
}

function validateMonthEntry(m: unknown): boolean {
  if (!isObject(m)) return false;
  if (typeof m.month !== 'number' || m.month < 1 || m.month > 12) return false;
  if (typeof m.date !== 'string') return false;
  if (typeof m.loggedAt !== 'number') return false;
  // required numerics on a real entry
  for (const k of ['btcBought', 'income', 'paydown', 'strikeBal', 'expensesActual']) {
    if (typeof (m as Record<string, unknown>)[k] !== 'number') return false;
  }
  // strikeLtv — required: a number, or null. JSON writes a non-finite number as null, and Strike debt with no Strike
  // collateral recorded is an LTV of ∞ (ltvOf), so the app's own export (and its own localStorage) carries null.
  // ⚠ Hotfix 1 (audit A2-2): requiring a number refused that whole backup — every month, event and setting.
  const strikeLtv = (m as Record<string, unknown>).strikeLtv;
  if (strikeLtv !== null && typeof strikeLtv !== 'number') return false;
  // btcHeld is OPTIONAL (recorded Strike collateral — absent when the month never stated it). ⚠ It must NOT be in the
  // required list above, or a backup exported by this build is rejected by its own restore. Present → a finite number.
  const btcHeld = (m as Record<string, unknown>).btcHeld;
  if (btcHeld !== undefined && !(typeof btcHeld === 'number' && Number.isFinite(btcHeld))) return false;
  return true;
}

export function validatePlanBackup(raw: unknown): ValidateResult {
  const reject = (code: ImportRejection['code'], message: string): ValidateResult => ({ ok: false, reason: { code, message } });

  // 1 — shape + format
  if (!isObject(raw) || raw.format !== 'personal-bloc-plan-backup') {
    return reject('not-a-backup', 'This isn’t a Personal ₿LOC backup file.');
  }
  // 2 — version gate (lean-reject on mismatch)
  if (raw.schemaVersion !== 1 || raw.storeVersion !== CURRENT_STORE_VERSION) {
    const n = typeof raw.storeVersion === 'number' ? raw.storeVersion : '?';
    return reject('version-mismatch',
      `This backup is from a different app version (backup v${n}, app v${CURRENT_STORE_VERSION}). Restore isn’t supported across versions yet.`);
  }
  if (typeof raw.exportedAt !== 'string' || Number.isNaN(Date.parse(raw.exportedAt))) {
    return reject('not-a-backup', 'This backup is missing its export date.');
  }
  const plan = raw.plan;
  if (!isObject(plan)) return reject('not-a-backup', 'This backup is missing its plan data.');

  // 3 — settings: object; every present key ∈ VALIDATE_WHITELIST (unknown/transport key → tamper tripwire)
  const settings = plan.settings;
  if (!isObject(settings)) return reject('bad-settings', 'This backup’s settings are unreadable.');
  for (const key of Object.keys(settings)) {
    if (!VALIDATE_WHITELIST.has(key)) {
      return reject('bad-settings', `This backup contains an unexpected field ("${key}") and may be tampered with or from another app.`);
    }
  }

  // 3b — the backup's words on its dated figures, where it has them (a file from before Batch 3 has none)
  const { words } = plan;
  if (words !== undefined) {
    const odd = 'This backup’s balances can’t be read. It may be tampered with or from another app.';
    if (!Array.isArray(words)) return reject('bad-records', odd);
    if (JSON.stringify(words).length > MAX_WORDS_CHARS) return reject('too-large', 'This backup is too large to restore safely.');
    if (!words.every(validateWord)) return reject('bad-records', odd);
    if (words.some((w) => words.filter((x) => x.field === w.field).length > MAX_WORDS)) return reject('too-large', 'This backup is too large to restore safely.');
  }

  // 4 — records: four collections present + shape-checked; counts capped
  const records = plan.records;
  if (!isObject(records)) return reject('bad-records', 'This backup’s records are unreadable.');
  const { monthlyLog, deletedMonths, dayLog, deletedDayEvents } = records;
  if (!Array.isArray(monthlyLog) || !Array.isArray(dayLog)) {
    return reject('bad-records', 'This backup’s records are unreadable.');
  }
  if (!isStringNumberMap(deletedMonths) || !isStringNumberMap(deletedDayEvents)) {
    return reject('bad-records', 'This backup’s deletion records are unreadable.');
  }
  if (dayLog.length > MAX_EVENTS || monthlyLog.length > MAX_EVENTS) {
    return reject('too-large', 'This backup is too large to restore safely.');
  }
  if (!dayLog.every(validateDayEvent)) return reject('bad-records', 'This backup contains a malformed day event.');
  if (!monthlyLog.every(validateMonthEntry)) return reject('bad-records', 'This backup contains a malformed month entry.');

  // 5 — summary
  const s = settings as Record<string, unknown>;
  const num = (k: string) => (typeof s[k] === 'number' ? (s[k] as number) : undefined);
  const str = (k: string) => (typeof s[k] === 'string' || s[k] === null ? (s[k] as string | null) : undefined);
  const summary: ImportSummary = {
    exportedAt: raw.exportedAt,
    months: monthlyLog.length,
    dayEvents: dayLog.length,
    deletions: Object.keys(deletedMonths).length + Object.keys(deletedDayEvents).length,
    settingsPreview: {
      income: num('income'),
      expenses: num('expenses'),
      advisorActualBlocBalance: num('advisorActualBlocBalance'),
      advisorActualBlocBalanceAsOf: str('advisorActualBlocBalanceAsOf'),
      cbLoanBalance: num('cbLoanBalance'),
      cbLoanBalanceAsOf: str('cbLoanBalanceAsOf'),
    },
  };

  return { ok: true, backup: raw as unknown as PlanBackup, summary };
}
