// Phase 4b — plan-events pure core: shared types. Design authority: phase-4a-plan-events-design-lock §4.
// Leaf module: type-only imports from the store; NO runtime store dependency.
import type { StoreState } from '../../store/types';
import type { PlanField } from '../../store/settingsFields';

/**
 * A single append-only plan event. Mirrors DayEvent's `{id, ts}` base + the (ts, id) total-order discipline
 * DELIBERATELY (one merge mental model, not two) — but carries NO `date` field; a plan edit has no calendar day.
 *
 * DESIGN CALLS (locked, §4):
 *  - Total order is (ts, id): ts ascending, id string-compare as the deterministic tie-break (the dayLog rule).
 *  - `viewers` / `nostrRelays` values are WHOLE ARRAYS on a `set` event, NOT op-events (rosterAdd/…). Under D2
 *    (single active writer) concurrent roster edits cannot occur; op-events are the documented multi-writer
 *    upgrade path — additive on this substrate, rejected now.
 *  - AsOf pairs (cbLoanBalance + cbLoanBalanceAsOf, …) stay 1:1 field events emitted with the SAME ts in one
 *    action (the paired-emit helper is 4c). Composite {value, asOf} fields are the multi-writer upgrade path.
 *  - `kind: 'set'` ONLY. There is NO delete/tombstone concept: a field ABSENT from the log = its seed default;
 *    a field SET TO EMPTY (viewers=[], blocStatementMinimum=null) = an EVENT. That distinction is the whole
 *    point (§6) — it is what lets a fresh/stale session publish nothing and therefore never clobber.
 */
export interface PlanEvent {
  id:     string;       // `${field}-${ts}-${rand4}`; genesis: `genesis-${field}-${ts}`
  ts:     number;       // ms · per-device monotonic guard: ts = max(Date.now(), lastTs + 1)
  device: string;       // getDeviceTag() — diagnostics only, NEVER a merge input
  kind:   'set';        // v1 taxonomy is 'set' only
  field:  PlanField;
  value:  unknown;      // JSON value incl. arrays (nostrRelays, viewers)
  // Batch 3 — on the three dated figures alone (the two loans' balances, cold storage, and their dates); absent on every other field.
  by?:    'hand' | 'reading' | 'none';   // a balance: typed, or a note of what the journal gave; any of the three: a restore's Undo ('none'). Absent on a balance: a word from before (simulation/balances.ts)
  file?:  true;         // a restored backup's word: its Undo can take it back, so the tidy-up keeps what was typed before it (balances.ts)
  of?:    string[];     // the words it is about, each by its time and its mark, the tail of an id: on an Undo's mark, those it takes back, and those the plan's marks before it did; on a note, the backup's word it repeats, with which it goes (fold.ts's takenBack)
}

// The slice of store state the plan-events channel owns (the 43 PLAN_EVENT_FIELDS). Type-only.
export type PlanState = Pick<StoreState, PlanField>;

// Re-exported so sibling planEvents modules import PlanField from './types' (one local surface).
export type { PlanField };
