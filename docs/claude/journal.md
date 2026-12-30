# The journal's money — reference

<!-- Moved word for word from CLAUDE.md (BL21). This is the only copy: edit it here. -->

## Coinbase borrow & paydown events (journal-only; store unchanged, NO bump)

The daily journal can now record a **Coinbase borrow** (the hinge of the flywheel: Strike draw → Coinbase borrow → Strike
paydown) and a **Coinbase paydown** (the `ltvTriggered` policy action — since the plan of record's Run 4, the Emergency Console's
for any Coinbase loan).
- **Shape:** `draw`/`paydown` gain `target?: 'strike' | 'cb'` and `fee?: number`. `fee` is the origination fee from
  `cbBorrowFee`; it is USD, capitalised, and only present on a CB draw.
- **Journal-only:** a CB flow is recorded, dated, fee-bearing and visible in the journal, but it **never enters a monthly
  figure**. CB debt stays reading-anchored, so there is no `deriveCbDebt`.
- **No migration.** `ROLLUP_NUM_KEYS` and the entry shape are unchanged, and there is no new `DayEventKind`.

🔴 **`flowVenue(ev)` (logUtils) is the ONE venue definition, and a MISSING target reads as `'strike'`.** That default IS
the migration: every stored draw/paydown predates the field. Any other default would:
- pull every historical draw out of the rollup;
- collapse `expensesActual` across all 12 months;
- make `reconcileMonthBuckets` delete the emptied daily-owned entries.

Any non-`'strike'` value reads as `'cb'`, so an unknown value can never inflate a monthly figure.

🔴 **Journal-only must hold at EVERY reader of the dayLog, not one filter.** Each reader goes through `flowVenue`:

| Reader | What it does with a CB flow |
|---|---|
| `rollupMonth` | skip at the top of the `draw`/`paydown` cases, **before** `hasFlow` is set |
| `isMonthlyMeaningful` | returns false |
| `aggregateEvents` | `draw`/`paydown` are Strike-only; CB goes to `cbDraw`/`cbFee`/`cbPaydown` |
| EventSheet edit rebuild | `rebuildEditedFlow` keeps the venue |
| `describeDayEvent` | labels the row "Coinbase borrow" / "Coinbase paydown" |

- ⚠ **Two guards, two jobs — keep both.** `rerollMonth` and `reconcileMonthBuckets` hand `rollupMonth` the **full**
  dayLog. `isMonthlyMeaningful` only decides whether a month re-rolls.
  - The **rollup skip** prevents corruption: without it, a CB borrow lands in `expensesActual` in any month that also
    holds a Strike event.
  - The **`isMonthlyMeaningful` line** prevents create/flip/reopen (BUG1): without it, a CB-only month is created
    with zeros and flipped to daily.
- ⚠ **`aggregateEvents` is a write path in disguise.** `streams.draw` prefills the ReviewSheet's "Expenses actually
  paid", which `confirmMonth` writes to `expensesActual`. Counting a CB draw there bypasses both guards at sign-off.
- ⚠ **The edit rebuild once dropped `target`.** EventSheet's inline `{id,date,ts,kind,amount}` turned an edited CB
  borrow into a Strike draw. It is now the pure `rebuildEditedFlow`: the stored fee is kept when the amount is
  unchanged and recomputed when it changes. The `monthOf(before) ∪ monthOf(after)` union in `updateDayEvent` is what
  re-rolls the old month when a flow leaves Strike; it is pinned by a test.

**EventSheet:**
- The Strike | Coinbase toggle for draw/paydown is ADD-only and renders only with `hasCbLoan`. Without a loan the
  venue collapses to Strike — the **opposite** of cold, which never depends on the loan.
- A CB flow is written **alone** (`DEBT_TARGET_RULES.cb.needsReading` is false): a reading written with it would have
  re-stated the stale pre-filled CB balance (until Batch 3b; it would only carry it now).
- A CB borrow shows its fee before save. The fee basis is `accruedCbBalance`; a past-dated borrow is priced at
  log-time balance.
- The Strike-minimum readout is hidden for a CB paydown.
- `buildEventsFromSheet` takes an 8th parameter, `currentCbBalance`.

**ReviewSheet (S3 — refinance legs documented, not modeled).** The Strike half of a refinance stays a Strike event:
- a Strike paydown funded by a CB borrow counts as `paydown`;
- a Strike draw that funds a CB paydown counts as `expensesActual`.

When the month has any CB flow, a note under "Expenses actually paid" prompts the back-out. That is tolerable because
the 2% fee makes refinancing a batched, few-times-a-year action. The follow-on, a `transfer` flag on the Strike legs,
needs its own spec.

**Backup validator:** a draw/paydown `target` must be absent, `'strike'` or `'cb'`; `fee` must be absent or finite ≥ 0.
A pre-change backup still validates.

⚠ **TWO PRE-EXISTING DEFECTS — the first is mended (Batch 3b); the second is characterised, NOT fixed (a test pins current behaviour):**
1. **The stale Coinbase prefill erased accrued interest.**
   - A today-dated EventSheet pre-filled the reading's CB balance from the last reading and required it. Saved unedited, it was
     the newest reading that states the balance: the old balance, under today's date. `accruedCbBalance` then restarted its
     clock and the interest since the prior reading vanished. It needed no borrow.
   - Since Batch 3b a box nobody typed in is only carried, so a borrow, a buy or a deposit saved beside it moves no balance and
     no date. "Set balance" saved with nothing typed says that all of it stands, and its Coinbase box opens with what is owed
     today, the interest in (`cbFieldStart`, as every Coinbase field does): the clock restarts from there, and none is lost.
   - `unreconciledCbFlows(dayLog)` is the app's signal that a balance is old: CB flows after the latest reading that STATES a CB
     balance, ordered by (date, then `orderTs`), the anchor's rule, copied. A borrow or a paydown there is journal-only and moves
     no balance.
   - The EventSheet shows it pre-save (`staleCbBalanceNote`) as a hint with a suggested balance that excludes
     interest. It never prefills and never anchors, and it stays until a balance is typed.
2. **A re-roll never clears a flow field the month no longer has.**
   - `rerollMonth` writes `{ ...existing, ...rollupEntry }`, and `rollupMonth` only emits keys for the flows present.
   - So deleting a month's last Strike draw while other events keep the month alive leaves `expensesActual` stale.
     The same applies to `paydown`/`btcBought`/`income`/`strikeMinPaid`.
   - It predates CB flows. It is also why the venue-flip test uses a draw-only month.

## Paydown badge — says what actually happened (reporting only; store unchanged, NO bump)

The Playbook badge used to read "LTV 12.8% — paydown triggered". Three defects stacked:
1. **The flag was routine plan mechanics.** Drawing expenses and paying income back to the 15% ceiling fires every
   month by design (12/12 on a steady fixture), and orange plus "triggered" made that read as a breach.
2. **The LTV beside it was the post-paydown, post-buy figure.** It always understated what the paydown answered, and
   often sat below 15%, contradicting the flag.
3. **On a logged month, the halves came from different sources:** the ledger's LTV paired with the plan's projected
   paydown.

**No paydown, draw, buy, interest or balance math changed** — the advisor golden snapshots still pass byte-identical.

**Engines report two new fields:**
- `AdvisorMonthRow.blocPaydown` — the real ceiling defense, which used to be a function-local.
- `blocLtvPeak` / `MonthData.ltvPeak` — the in-month HIGH: after interest and the expenses draw, before the paydown
  and the buy.
- ⚠ The peak is captured on the line right after `blocTarget`, from the same `blocBalance`/`btcHeld`. Capturing it
  later reproduces the defect.
- ⚠ At zero collateral the peak is **∞, never 0**, matching `computeStrikeLtv`.
- `MonthData.ltvPeak` is **required**, because `runBLOC` is its only builder. `runSTS` etc. use their own types.

**`deriveForMonth` reads `row.blocPaydown`.** It used to reconstruct an income residual, which agreed in every reachable
configuration but would invent a paydown if a CB-paying row met `hasCbLoan:false`. (Deleted in the plan of record's
Run 3 — no screen had called it since its Run 2.)

🔴 **FIVE states** (`classifyPaydownState(peak, paydown, settled, ceiling)`, simpleModePlan — `noCollateral` added by
paydown-badge-followup spec v2):

| State | Meaning | Badge |
|---|---|---|
| **quiet** | no paydown, never crossed | `LTV 12.8%` |
| **defended** | paid down to at or below the ceiling | `LTV 14.7% · peaked 18.9% → paid down $3,900` — **muted**, the plan working |
| **partial** | paid, but income ran out and it SETTLED ABOVE the ceiling | `LTV 18.0% · paid down $500, still above the 15% ceiling` — **amber** |
| **undefended** | above the ceiling with NO paydown (no income budget) | `LTV 19.2% · above the 15% ceiling — no income to pay it down` — **amber** |
| **noCollateral** | the draw landed with NO collateral behind it (peak ∞). ⚠ Checked FIRST — a paydown can fire there, and the settled LTV is a pre-existing 0 | projected: `LTV ∞ · drawn with no collateral behind it`; in progress: the LEDGER figure + ` now · plan: drawn with no collateral behind it` — **amber** |

- ⚠ **Partial must stay distinct from defended.** Both have a paydown, and in a stressed sweep partial months
  outnumber defended ones about 3:1. Collapsed, a losing month looks identical to a healthy one.
- ⚠ **"peak > ceiling ⟺ paydown" is FALSE:** with no income budget, the LTV sits above the ceiling unpaid — that is
  the undefended state.
- `stillAbove` has a 1e-9 tolerance, because a paydown sized exactly to the gap lands on the ceiling as a float.
- **Amber is reserved for partial and undefended.** Orange is gone from the badge, the plan bar, the paydown dot, the
  Simple scrubber's paydown share and the full-mode ProgressBar segment.

🔴 **`paydownReadout(plan, logged, isCurrent, ceiling)` — the header's LTV and paydown from ONE source:**

| Month | Reports |
|---|---|
| closed logged | the **ledger** — even a logged $0 beats a projected paydown; this was the reported bug |
| **current with an entry** | **in progress:** the ledger LTV so far, but the **planned** paydown stays the instruction, with a `($X left)` paren from the ledger's progress |
| unlogged | the plan |

⚠ The in-progress case is load-bearing. The owner journals in Simple mode daily, so the current month has an entry
from its first event; letting the ledger win there would hide the plan all month.

The ledger paydown is Strike-only, and it inherits the pre-existing stale-field defect (see the Coinbase section).

**Copy lives in `src/components/Playbook/playbookView.ts`** (pure and testable):
- `paydownBadge` is shared by both badges;
- `buildNarrative` moved out of `MonthlyPlaybook.tsx` and now narrates the **peak** in "LTV hit X% after drawing
  expenses" (it printed the settled figure, a number the LTV never "hit");
- a partial month no longer claims "back to 15%", an undefended one no longer claims "well below", and the quiet
  sentence is byte-identical.

**The figure rule (paydown-badge-followup spec v2): a bare LTV figure is coloured by THAT figure, and the figure must
be true.** Two pure helpers in `simpleModePlan`:
- `displaySettledLtv(row)` reads `AdvisorMonthRow.blocBalance`/`btcHeld` (⚠ NOT `MonthlyLogEntry.btcHeld`). It returns
  ∞ for debt with no collateral, 0 when the balance is paid off, and `blocLtv` otherwise.
- `isLtvFigureStressed(ltv, c)` is `ltv > c + CEILING_EPS`.

Both surfaces that show a bare figure now use them:
- the AFTER THIS MONTH box (`eomLtv` via `displaySettledLtv`, `eomStressed = isLtvFigureStressed(eomLtv)`);
- the plan bar (the projected `barStrikeLtv` via `displaySettledLtv`, coloured by `barStressed`).

⚠ **Run 2 (the plan of record):** Simple Mode's badge, AFTER box and plan bar are gone — THIS MONTH's card runs the
plan (§ The plan of record (Run 2)). `paydownReadout` / `paydownBadge`'s only app caller is now the Smart BLOC tab's
Playbook (`MonthlyPlaybook.tsx`), and `displaySettledLtv` / `isLtvFigureStressed` had no screen left: Run 3 deleted
them, with `deriveForMonth` / `composeMonthSummary` / `isOperatingMonth`.

Only the header keeps `badge.tone`, because its two halves are labelled.

The old `eomStressed = eomState === 'partial' || eomState === 'undefended'` was an `===` consumer that the new member
slipped past. It was deleted only after an equivalence sweep in `paydownPeak.test.ts` proved the figure rule is
identical to it on every collateralised row.

⚠ `currentRow` is null when the current month already carries a confirmed entry (`startingMonth = last.month + 1`).
It never is because `currentMonth > 12`: that value clamps. **PlaybookItems** rewords its "(reducing LTV back to 15%)"
subtext in the partial state. Its `=== 'partial'` check misses `noCollateral` too; that is safe only because runBLOC
never pays down without collateral.

## Strike Minimum Payment + NDP re-scope (Simple Mode Corrections A; store v19, NO bump)

Corrects how the BLOC monthly minimum (accrued interest, billed monthly / due the 15th per Strike's terms)
is modeled. The payment SOURCE is now an owner-selectable policy (Settings → Strike → MINIMUM PAYMENT SOURCE),
and the NDP clause is re-scoped to roll-mode only.

- **Two synced settings (`useStore.ts`):** `blocMinPaymentSource: 'income' | 'roll'` (default `'roll'` —
  today's exact behavior, the migration-free choice) + `blocStatementMinimum: number | null` (this month's
  user-entered statement figure; `null` → the computed one-month-interest estimate `balance × APR/12`; reset to
  `null` at month-confirm). Both in `buildSettingsPayload` + `SETTINGS_FIELDS` + defensive `migrateState`
  defaults; **no store version bump** (initial-state default + custom shallow merge, `simpleView` precedent). Ride
  into the plan backup + trusted snapshot automatically; the safe snapshot (ratios-only) is untouched. ⚠ Run 2 (the
  plan of record): on THIS MONTH and Daily the owed figure is the statement's, else the PLAN's month-1 interest
  (`planMinimumOwed` — what Strike bills); with nothing owed there is no minimum line, so never a "MISSED".
- **Engine (`runAdvisor.ts` — the engine left in 5e, D5-A; this bullet and the next are its history):** optional input `blocMinPaymentSource?` (defaults `'roll'` inside → every existing
  call site is byte-identical unless it threads the real value). After `blocInterest = blocBalance ×
  blocMonthlyRate` in BOTH branches: `roll` capitalizes (`blocBalance += blocInterest`, unchanged); `income` pays
  `blocMinPayment = min(income, interest)` from income (does NOT capitalize), re-capitalizes only the
  `blocMinShortfall = max(0, interest − income)`, and runs the LTV-paydown + BTC/CB-split on the reduced
  `incomeBudget = income − blocMinPayment`. New row fields `blocMinPayment` / `blocMinShortfall` (0 in roll).
  ⚠ The min-payment computation + the expense `blocDraw` + `fiatGap` + the Strike-LOC-funded cbPaydownDraw use RAW
  `income`/`expenses`, NOT `incomeBudget`.
- **`simpleModePlan.ts`:** `MonthPlan.minPayment` (= `row.blocMinPayment`); `deriveForMonth` subtracts it so
  `allocatedFromIncome = paydown + btcBoughtUsd + cbPayment + minPayment` still equals income;
  `composeMonthSummary` emits **"Pay/Paid the $X Strike minimum from income."** when `minPayment > 0`, else the
  existing **"Interest of $X capitalizes onto the balance."** (roll). (Both deleted in the plan of record's Run 3.)
- **Threading:** the store `blocMinPaymentSource` is passed into `runAdvisor` at ALL app call sites so projections
  show the income-mode tradeoff (lower balance/LTV, less BTC) honestly — since the plan of record's Run 2 that was three
  (AdvisorMain, OutlookProjection via its prop, SimpleModeView's log overlay; Daily no longer runs the Advisor), and none
  since Run 3; the plan reads the same setting as `strikeMinFromIncome` on every face, on THIS MONTH / Daily and on the
  Advisor tab.
- **Simple Mode UI (`SimpleModeView.tsx`):** income mode adds a FROM MONTHLY INCOME allocation row "Strike minimum
  · due the 15th" (amount = `blocStatementMinimum ?? estimate` + a `statement`/`est.` chip; tap the amount →
  inline field → `setBlocStatementMinimum`; no Skip pill — contractual). Roll mode keeps the Interest-capitalizes
  row. The current-month reality math (`effectiveInterest`/`expectedBtcBuying`/`expectedPaydown`/`eomBlocBalance`/
  `loggedStrikeBal`/`allocatedFromIncome`) all gate the income-mode terms on `isIncomeSource` (roll = 0 → byte-
  identical). ConfirmLogSheet relabels the interest row "Strike minimum paid" in income mode; `handleApply` writes
  `strikeMinPaid` + `strikeMinSource` to the entry, and in income mode resets `blocStatementMinimum` to null +
  stamps `ndpLastPaidDate` (an external minimum IS a non-draw payment). Box 2 "THIS MONTH" Draw line now anchors on
  the MONTH's total (`effectiveDrawAmount`) with `($X left)` as the countdown parenthetical (was a bare "Draw: $0"
  once the month's draws were logged), plus a `Min:` line in both modes. ⚠ Run 2 (the plan of record): THIS MONTH's
  card replaced this UI — the minimum's foot is `planMinimumLine` + its PAID / DUE / MISSED chip (income mode) or
  `planInterestRollsLine` (roll mode), the due day is an ordinal ("the 1st", `fmtDayOrdinal`), and there is no inline
  statement editor on THIS MONTH (the figure is entered in Settings → Strike Strategy).
- **NDP re-scope:** `ndpActionActive` (SimpleModeView) is gated on `blocMinPaymentSource === 'roll'` — the annual
  NDP surfaces (`showNdpRow`, the "NDP paid $X" summary, the status pill/badge) only exist while minimums roll.
  `getNdpStatus`'s signature/estimate (one month's interest) is unchanged. ⚠ Run 2 (the plan of record): on THIS MONTH
  the NDP surface is the card's `planNdpLine` ("1 day", never "1 days"), roll mode only, plus the NDP urgency card
  above it, which reads `ndp.status` in either mode. ⚠ Run 2.1 (BL19): the urgency card's estimate and the month review's
  NDP seed are computed to the cent — `planNdpEstimateUsd` on `planNdpBalance` (the Strike balance read, else 15% of the
  line); `getNdpStatus`'s own estimate stays a whole dollar, read only by full mode's AdvisorSidebar.
- **`MonthlyLogEntry` += `strikeMinPaid?` / `strikeMinSource?`** (optional additive, legacy-tolerant next to
  `ndpPaid?`).

## Threshold validation (Simple Mode Corrections B)

The three CB threshold `NumberInput`s (SettingsMain cbloan subpage) gain `max={85}` bounds; the ordering warning
extends to `rotate-back < target < trigger < 86% (Morpho liquidation)` (the plan of record's Run 3: `target < trigger <
86%` — the Rotate-back input left with runAdvisor's last screen). In `runAdvisor` (gone at 5e, D5-A) a `thresholdsOrdered`
guard (`cbRotateBackPct < cbLtvTargetPct < cbLtvTriggerPct`) leads BOTH the forward-paydown `if` and the
reverse-rotation `else if` — mis-ordered config suspends rotation for the month (no churn) while draw/interest/BTC
still run. Simple Mode's plan card surfaces an amber `.misorderNotice` "⚠ CB thresholds mis-ordered — rotation
advice suspended; fix in Settings → Coinbase Loan." when the persisted config violates ordering (covers
legacy/synced-in bad values). ⚠ Run 2 (the plan of record): that notice went with the old card — THIS MONTH runs the
plan, which reads no rotation thresholds; the Advisor's guard and Settings' ordering warning are unchanged.

## Cumulative savings-need line (Simple Mode Corrections C)

`SimpleModeView` computes `savingsNeed = Σ (max(0, fiatGap) + max(0, blocMinShortfall))` over the remaining
projection rows (`month ≥ currentMonth`) and renders a `.savingsNeed` line "Needs ~$X from savings over the next N
months" when `> $0` (N = remaining months with a gap) — muted normally, `.savingsNeedAlert` amber when `≥ 1× income`.
⚠ Run 2 (the plan of record): the line is `planSavingsLine` on THIS MONTH's card now — the bills nothing in the plan
pays (the run's `unfundedUsd`) over the strategy year's months left, same words, muted.

---

## Logging Consolidation — One Ledger, One Sign-off, a Pure Playbook (§1–§4 + §2b; store stays v19, NO bump)

Retires the **second writer** of monthly actuals. Before: the Daily view (**Ledger** — `dayLog` events that
roll up) AND the Monthly view's `ConfirmLogSheet` (**Playbook** — a parallel skip-adjusted derivation) both
wrote the same entry → "the amounts don't match." Now the **Ledger is the sole writer of actuals** and the
**Sign-off** (ReviewSheet) is the sole monthly confirmation; the Playbook renders its current month exactly
like any projected month (figures from the engine via `deriveForMonth`). ⚠ Run 2 (the plan of record): the
Playbook's figures now come from the plan's run (`usePlanMonth` — PlanMonthCard and Daily's plan card), not
`deriveForMonth`; the Ledger is still the only writer of actuals.

- **§1 Vocabulary + Invariant 1:** Ledger = Daily, Playbook = Monthly, Sign-off = ReviewSheet flow. **The
  Ledger is the only writer of ACTUALS** (`dayLog` events + the sign-off's entry fields); the Playbook never
  logs. (Invariant 2 / readings-unification is **§5b — DEFERRED**, see below.)
- **§2 Sign-off absorbs the confirm (ONE atomic write):** `confirmMonth(month, extras?)` (useStore) —
  `extras` (`expensesActual`/`ndpPaid`/`strikeMinPaid`/`strikeMinSource`) land WITH `confirmed:true` in a
  single `upsertLogEntry` (spread preserves `source:'daily'` → M2 guard passes; zero-arg callers unchanged).
  `ReviewSheet` gains a **SIGN-OFF DETAILS** group (Expenses actually paid; income-mode Strike-minimum-paid
  with the statement/est chip prefilled `rollup.streams.minPayment ?? blocStatementMinimum ?? estimate`;
  roll-mode NDP row). ⚠ Since the plan of record's Run 2.1 the three seeds are kept to the cent (`toCents`; the NDP's
  from `planNdpEstimateUsd`), so a sign-off stores cents unless edited. The **btcBought override retired** (fix a wrong
  buy by editing the event). Side-effects
  in `DailyModeView`'s confirm handler (mirror the corrections build): income → `setBlocStatementMinimum(null)`
  + stamp `ndpLastPaidDate`; roll → stamp when an NDP was recorded.
- **§2b The minimum payment, first-class:** a new `DayEvent` kind **`minPayment` `{ amount /* USD */ }`**
  (types.ts). `rollupMonth` (logUtils) sums it to `entry.strikeMinPaid` + `strikeMinSource:'income'` —
  **balance-NEUTRAL** (never `paydown`/balance; stocks still from readings; it's `isMonthlyMeaningful` via the
  default). `StreamAgg` gains a `minPayment` sum (calendarModel `aggregateEvents`). New synced setting
  **`blocMinPaymentDueDay`** (default 15, bounds 1–28; setter clamps; in payload + `SETTINGS_FIELDS` + migrate
  default; NO version bump). Pure **`minPaymentStatus(...)`** (simpleModePlan) → income: `PAID`/`DUE`/`MISSED`;
  roll: `ROLLS`. `EventSheet` gains a `'minPayment'` type-pill (income-mode only, gated on
  `blocMinPaymentSource`) — a one-field reading-free sheet (prefill `blocStatementMinimum ?? estimate`); the
  Paydown sheet shows a `Minimum · due the Nth · $X · STATUS` context line. Settings → Strike Strategy → a
  **MINIMUM PAYMENT** group (Source pills + This month's amount + Due day). Status chips (PAID/DUE/MISSED/ROLLS)
  on the Daily plan card + the Playbook Box 2 Min line. ⚠ Run 2 (the plan of record): the chip now follows the plan
  cards' minimum line — Daily's plan card and THIS MONTH's card foot (the current month) — in income mode only, and only
  with something owed (never a "MISSED" with nothing owed); roll mode shows the interest that rolls instead of a ROLLS
  chip, and Box 2 is gone. `MonthlyLogSection`/`Overlay` show `strikeMinPaid`;
  **`AdvisorSidebar`'s ANNUAL NON-DRAW PAYMENT card gates on `blocMinPaymentSource === 'roll'`** (an income
  minimum IS a monthly non-draw payment → the annual clause is gone).
- **§3 The Playbook goes pure (`SimpleModeView`):** RETIRED — `ConfirmLogSheet`, `handleApply`, the Pay/Skip
  pills, `custom*` overrides, the whole skip-adjusted block (`effective*`/`eom*`-skip/`expected*`/live
  `allocatedFromIncome`/`loggedStrike*`/`remainingDraw`), the "Log this month" button + logged-note Undo. The
  current month renders like any projected month via `selectedPlan`/`deriveForMonth`; Box 3 AFTER = the engine
  row's eom. A **sign-off pointer** ("Month N awaits sign-off in the Ledger →" → `setSimpleView('daily')`; shown
  when `currentEntry?.confirmed === false` or no entry) replaces the Log button; a read-only **MTD strip**
  ("Ledger: $X drawn · ₿Y bought · $Z paid ›" from `buildMonthRollup`) deep-links to the Ledger. Box 2/3 gain
  **paren symmetry** (plan headline + ledger progress: "Draw: $3,750 ($1,200 left)"). ⚠ Run 2 (the plan of record): the boxes are gone; the
  sign-off pointer and the Ledger strip live on in PlanMonthCard, their words from `planSignoffLine` / `planSignoffSub`
  / `planLedgerParts` (only what was logged, both loans' paydowns — never "$0 drawn"). `composeMonthSummary`'s
  skip args (`skipDraw/skipBtc/skipCb/unallocated` + `isCurrent`) are RETIRED from `MonthSummaryArgs`; the
  current voice = the imperative plan voice. (The plan of record's Run 3 deleted both.) **`advisorSkip*` stay DORMANT** in store + payload (sync compat;
  no consumers — none at all since the plan of record's Run 3 retired the Advisor tab's Pay / Skip).
- **§4 Advisor surfaces = history, not writers:** `MonthlyLogSection` inline-log/Edit gates to legacy
  `source !== 'daily'`; a daily month is a VIEWER ("Edit the day's events in the Ledger" hint) and its
  Unlog/Undo becomes **Reopen → `unconfirmMonth(month)`** (flip `confirmed→false`, entry + rollup preserved —
  DELETE would tombstone the month and suppress its own future rollups). `MonthlyLogOverlay` same rule (viewer
  for all; edit gated to manual; a `useEffect` forces `editing:false` for daily). `deleteLogEntry` remains only
  for legacy `manual` entries. New **`unconfirmMonth`** store action.
- **§5b DONE, and since Batch 3 one rule (the next section):** a `balanceReading` logged via the Daily FAB sets the
  balances the Dashboard shows, at once and on every device; the Safety card's and Quick Setup's editors log a
  journaled reading. **R2 RESOLVED:** a Coinbase balance read today starts its interest from today.

---

## What sets a loan's balance (Batch 3, BL96–BL97 — one rule on every device; store stays v21, NO bump)

(It took the place of "Logging Consolidation §5b — Readings-Unification", where a reading WROTE the balance, once, on the device that
logged it, and the answer travelled as a plan event. Spec `pbloc-spec-batch-3-v1`, its §9 the plan's review.)

**In plain words.** The journal and the plan's log reach every device and merge the same in any order. Each device works each loan's
balance out from those two, and sends nobody an answer. Until Batch 3 each device sent its answer and the last one sent stood, even over a
newer entry: of 40,000 invented histories of one, two and three devices, 8,531 ended with a wrong balance or date. Now none does.

🔴 **THE RULE** — `simulation/balances.ts`, pure, `settleBalance`; the Strike and the Coinbase balance each on its own:
1. The newest READING that states it (`newestReading`): by date, then `orderTs`, an exact tie by the larger id.
2. Unless one was TYPED (`typedWord`) for a later day, or for that same day later on than the reading was first logged.
3. With nothing left that says one, the last figure stays, with NO date — "not anchored yet": no interest is counted from a day nobody read.
   The last figure is the last word of the log whose day has come; else what an Undo's mark says; else a word still to come; else what is shown.

**What a reading states** (`reading.carried`, read only through `statedFigure`). A reading always holds Strike's balance, and one with a
Coinbase balance holds its coins too, so a save of one figure used to state the others as if they had been read that day. Now the reading names
what it only copied, and that sets nothing: no balance, no coins, no date, no answer to `unreconciledCbFlows`. No list = it states all it holds (every
entry from before Batch 3, and one logged in the sheet before Batch 3b). ⚠ One thing it does give (v1.1): with no entry left that states a lender's coins, the newest that still
carries them is the start (`coinsHeld`, the next section). A device set up later held only a new plan's sample, 1.48 ₿, and worked out a cushion from it. `statedCbCollateral` stays null, so the
Safety card asks for them. `emitBalanceReading` writes the list, and so does the entry sheet (Batch 3b, the next section); an edit in the sheet keeps it, less what was changed,
and keeps it though nothing is left on it (`rebuildEditedReading`). A box that holds a balance beside other figures states it only where it was CHANGED there (`SimpleMode/balanceBoxes.ts`'s
`changedHere`: the Safety card's Strike box, Quick Setup); saved for its credit line alone, it logs nothing. The Coinbase box holds one figure: Save states it.

**Dated ahead** (`readingHorizon`: today and two days on, for a device in another time zone may be a day ahead). A reading, a typed balance or a move
of coins (Strike's, Coinbase's, cold; with its other half and the reading saved with it) dated later sets nothing until its day, and hides nothing: the one
before it stays in force. The sheet says so (`aheadNote`), and the Journal lists every entry dated past today under "Dated ahead" (`datedAhead`), each
with its edit and its Delete — before, a mistyped date put an entry where no screen could reach it. The sheet's boxes take nothing from one either: they open with what the
app shows (`sheetPrefill`).

**When it is worked out** — these, and no other way:

| When | By | A word in the log | Sent |
|---|---|---|---|
| A journal action: add, edit, delete, undo (never a dollars-only buy edit) | `refreshBalances(set, get, was)` | what `wordsOwed` says is owed | the plan, if a word was written |
| A balance typed: Settings, the CB Loan tab, the Advisor tab, onboarding | `emitPlanSets` | the typed one (`hand`), and one from before Batch 3 said again as such; no note | the plan, as any edit |
| The plan pulled | `applyPlanFold` | none | nothing |
| The journal pulled | `setDayLog`, then `setLastRecordsSyncAt` | none | nothing |
| A restore, its Undo | `applyPlanBackup`, `undoRestore` (`docs/claude/backup.md`, R4 and R5) | the backup’s; the Undo’s mark, and no note either | the plan (a restore: the journal too) |
| The app opened; the local day turned | `persistConfig`'s rehydrate; `settleToday`, from AppShell's `useLocalDay()` | none | nothing |

⚠ This reverses §5b's "never on the sync path", on purpose: nothing is said for a pull, so no device can answer another. A viewer's app works nothing
out: it shows the owner's figures as they came. A device with no key never pulls, so the opening and the day's turn are what let a day come there (D7).
⚠ The day's turn sets nothing where nothing moved: a set saves the whole plan to the disk, and a page left open in another tab since the morning would
save its older copy over what was logged since — for good, on a device with no key.

**The log's words** (`PlanEvent.by`; `store/balanceWords.ts`'s `eventsOf` makes every one: the figure and its date, two events at one time under one mark):
- `hand` — a person typed it.
- `reading` — a NOTE of what the journal gave. Only an app from before Batch 3 goes by it (it reads the log's last word); here it tells the last figure, no more.
  ⚠ Written by a journal action and a restore, never by a balance typed or an Undo: what those say is what stands, and a note on the loan they are not of passed over a
  balance another phone had typed there before its own update, and not sent yet (found 2026-12-29, on Undo cards made by the version before's own code).
- `none` — an Undo's mark: the backup's words it names (`of`: each by the tail of its id, its time and its mark) were never said (`planEvents/fold.ts`'s `takenBack`).
- none at all — a word from before Batch 3. It counts as typed only while it is the last word of its figure, has a date and no reading of the journal gives it. (With no
  date it was never typed, for the app dates whatever is: it is a last figure whose reading is gone, or the sample a new plan starts with, $60,000 at Coinbase.) The first
  journal action settles which it was, on the journal AS IT WAS before that action (`wordsOwed`'s `was`): a typed one is said again as `hand`, a millisecond on, under the mark it had
  — its own time, never now — and one a reading gave is noted, a millisecond on too while it still stands. (Noted now, after no more than a buy, it passed over a balance typed on
  another device before its own update and not sent yet: found 2026-12-29.) The note has an id of its own: a device without the journal yet says that same word again as typed, and
  one id never holds two contents. ⚠ It is settled by this plan's own words too, without a restored backup's: one of those, typed later, may stand over a balance typed before the
  update, and that one must still be there once the restore is undone (D5; found 2026-12-29: a buy's note had passed over it). ⚠ On the journal this device holds: an entry logged while a sync is bringing the plan's log, its
  journal still to come, takes a reading's note for a typed one, and that stands until a later balance (known, and left: rule 5 settles it at the first).
- A balance shown with a date, no word of it in the log at all and no reading that gives it (typed on a phone with no key before the plan had a log) is such a word too, said
  after that day's readings (`heardOf`). ⚠ Which it is, is judged by the journal it was worked out from (`was`, where a pull brings another): a phone may hold the journal and
  not the plan yet, and there a reading's figure, once that reading was corrected elsewhere, would pass for a typed one and stay.
- `file: true` — a restored backup's; a note that repeats one names it (`of`) and goes with it.

**Said now is never behind** (`saidNow`; D4). A clock can run behind another device's, and a day can have turned there and not here. What is said now — a typed balance,
a new reading, Coinbase's coins — takes the later of today and the day of what it answers, and a time just past the newest of that day. A date picked on the calendar
is kept, and only the time is found (`saidTogether`: one save, one moment, for a flow, its other half and the reading). And no further: a balance goes past the words of its own
figure, never past the whole log (`stampedEvents`, `eventsOf`) — one setting changed on a clock a month ahead would put every balance typed after it a month on, over each
reading of its day still to come — and a time no clock says is passed over (`wholeMs`: only a file made by hand, restored before Batch 3, could have left one).

**The log's tidy-up never changes an answer** (`neverDropped`, read by `planEvents/compact.ts`): kept whatever its age are an Undo's mark, until a later one names all it
does, the last word and the last typed one — each with every later one that an Undo could take back or that waits for its day. ⚠ And the log must still fit in the one
event it is sent as: thirty-six restores, with nothing typed on the device since, held more than that by themselves. So with no history left to drop, the oldest of those
that say nothing as things stand go (`spare`): never the balance that stands, the last one no Undo can take back, nor a field's latest.

**Coinbase's liquidation price is not a balance.** It was the third figure a reading set (`reading.cbLiqPrice`, "New Coinbase liquidation price"), so an old typed one rode on and
was dated by new readings. It is worked out now: the debt with its interest ÷ (coins × 86%), `cbMetrics().liqPrice`. An old entry may still hold one: nothing reads it, and an
edit drops it. The stored pair goes to 0 and null at the first journal action (`refreshBalances`), so an older app works it out too. ⚠ It is as good as the coins: every
move at Coinbase is counted into them (`coinsHeld`), and the Safety card asks for them while the journal says none (`statedCbCollateral` null: what the store holds may
then be a new plan's sample).

**`emitBalanceReading(overrides)`** — how the Safety card's boxes, Quick Setup, onboarding and the collateral fields (Settings, the Advisor tab) log a reading: one write path, a journaled
`balanceReading`. Nothing given, nothing logged. It fills the figures not given from what the app shows and names them as carried; the Coinbase half only when its
balance is given. A `strikeCollateral` makes it a coins reading, its LTV on the NEW coins (v20, C-P3). ⚠ A reading is monthly-meaningful: it re-rolls the month and marks it `source:'daily'`.

**The date's own field.** `advisorActualBlocBalanceAsOf` and `cbLoanBalanceAsOf` are synced with their figures and written only with them: the setters for a date alone are gone.

**Named limits** (the coins' own are in the next section).
- A device not updated yet goes by the log's last word, and still sends one at every action: in 10,000 mixed runs it ended wrong 954 times and the updated one beside it 445. Update
  every device first.
- What an older app had already lost stays lost until the next balance.
- A balance typed on a device before its update, and not sent yet, is passed over by an entry on one already updated that itself changes that balance (a deletion, a correction, a
  reading for an earlier day): what the journal gives then is said now, after it, and a word without `by` counts only while it is the last (rule 5). The update played device by
  device, 4,000 stories: 215 of 7,808 balances ended without the one typed last, where the version before loses 620 in the same stories. So: update every device, and let each one
  sync, before anything is logged on any of them.
- A balance saved from the Safety card before Batch 3 holds the other loan's figure as if it had been read. Correct such an entry, and the other loan can move to that old figure; the next balance puts it right.
- Typed, then that morning's entry corrected: the typed one stands — the reading keeps the time it was first logged.
- Two devices that each delete what the other still had, before they have heard of each other: the last figure is whichever was said last (they always agree).

Tests: `balances.test.ts` (the rule), `balancesStore.test.ts` (every way in, through the store), `balancesRestore.test.ts` (the restore and its Undo), `balancesBench.test.ts` (random histories, judged by what was read
and typed), `sheetBalances.test.ts` and `datedAhead.test.tsx` (the sheet, the group), `workedOut.test.tsx` (the price), `e2e/balances.spec.ts`; `readingAnchors.test.ts` keeps §5b's questions, with today's answers.

---

## The coins at both lenders, and what the entry sheet states (Batch 3b, BL101 — store stays v21, NO bump)

(Spec `pbloc-spec-batch-3b-v1`, out of a hunt around Batch 3's rule. Its sync half — the journal looks at the relays before it goes out — is in `docs/claude/nostr.md`
§ Sync Architecture.)

**In plain words.** The coins at Strike and at Coinbase are counted one way: the last total you stated, and every move there since. What you don't type in the entry sheet, the
entry doesn't say. A move you delete takes its coins with it.

🔴 **THE COINS** — `coinsHeld(dayLog, venue, now, statedOnly)`, `simulation/logUtils.ts`, for `'strike'` and `'cb'` alike:
1. The start is the newest total that was STATED: by day, then `orderTs`, then the larger id, so that every device picks the same one. None stated: the newest that was only carried, in
   its place.
2. Plus every deposit there STRICTLY after it, less every withdrawal. A move saved with its reading shares its place, and a stated total holds it already; one dated before it is in it too.
3. Never below zero. Nothing dated past `readingHorizon` counts until its day. Null where the journal says no total: the caller's cache stands, and a move alone moves nothing.

Three doors: `deriveStrikeCollateral` (`getCurrentBtcHeld()`), `deriveCbCollateral`, and `statedCbCollateral`, which passes over a carried start (the Safety card asks where it is null). Until this batch
Coinbase's coins were the newest total alone, so a move there logged late, corrected or deleted changed neither the liquidation price nor the cushion until a balance was logged. Of 1,000 invented
owners who log late, slip, log twice and delete, 831 ended with wrong coins, 542 of them with more than there is; now none.

**A month's own figure** (`rollupMonth`, `priorStocksForMonth`) is Strike's coins as its last reading states them, or, where that one only carried them, as the journal gives them at that place
(`strikeCoinsAt`): a move before it may have come, gone or changed since.

**A move and the total saved with it go together** (`ownReadingAfterEdit`: same day, same place) when the move is corrected, deleted or brought back:

| The total saved with the move | Moves with it |
|---|---|
| only carried (on the reading's `carried` list) | always: it is the sheet's own sum |
| typed (there is a list, and it isn't on it) | never |
| in an entry from before the list | where it holds the move: what the journal gave before it, moved by it |

The deletion and the total it moved carry ONE stamp (`withoutMove`, `dayLogSlice.ts`), and an Undo — a restore's "bring them back" is the same one — puts back only what its delete took. ⚠ Without the stamp
a total typed without the move looks just like one the move was taken out of: 1 ₿ typed beside a 0.45 withdrawal stayed 1 at the delete and came back as 0.55.
⚠ A deletion that takes nothing out is stamped past every reading saved with the move, or the two could carry one stamp by chance: on a phone ten minutes behind the Mac that logged the entry, a total
typed over (0.7) and then the move's deletion were each "one past" the Mac's stamp, and the Undo made it 0.25. A carried total written again since the delete is
put right all the same, unless it holds the move already. A move whose date or lender is changed takes no total along, as before.

**What the sheet states.** Today's boxes open with what the app shows (`sheetPrefill`): the balances on the screen (Coinbase's with its interest, `cbFieldStart`; one nobody ever dated is no figure yet: the last reading's instead), Coinbase's coins, and the
LTVs, the last reading's while its figures stand, else worked out. No reading in the journal: they open empty. What nobody typed (`untouched`) goes on the reading's `carried` list. "Set balance" with nothing
typed says that all of it stands, but for coins no entry ever stated (`neverStated`): those may be the sample a new plan starts with, and stay carried, Save after Save. ⚠ Before, the boxes opened with the last
entry's figures and every Save stated them: a buy logged after a balance or coins typed in Settings brought the old ones back, dated today.

**The month's sign-off opens with that month's figures**: `DailyModeView` makes the ReviewSheet as it opens, for its boxes take their start once, when the sheet is made. **The day moves on**: with the Journal open
over midnight, "today" becomes the new day (`openedOn`); a day picked stays, and an open sheet keeps its own until it is closed.

**Named limits.**
- A total the sheet wrote before this batch can't be told from a typed one, and counts as stated: a move logged late for a day before it is held to be in it. One fresh balance with the coins typed in, and all is
  counted from there.
- A move logged late for a day whose total was typed counts again: the app can't know which came first. ⚠ At Coinbase that is new with this batch — a move there counted nothing by itself until now — and with a deposit
  it shows more coins than there are (1 of 8,000 figures in journals that `main` wrote; 30 wrong ones are put right).
- A device not updated yet doesn't count Coinbase's moves by themselves. Update every device.
- Coins only ever stated at Strike, that entry deleted: a phone set up later asks nothing and shows none.

Tests: `coinsAndSheet.test.ts` (the coins, a move and its total, what is typed; through the sheet's own builders and the store), `openJournal.test.tsx` (the sign-off's boxes, the day), `strikeCollateral.test.ts`,
`journalOrder.test.ts` and `journalOrderStore.test.ts`, `e2e/sheetFigures.spec.ts`.

---

## Strategy-Month Calendar Fix — anniversary bucketing, reconcile, start-balance carry (store stays v19)

**INVARIANT — a strategy month is a CALENDAR-ANNIVERSARY span, not average days.** Month N =
`[advisorStartDate + (N−1) calendar months, + N calendar months)`. Prior art computed months by
`floor(elapsedDays / 30.4375) + 1`, which pulled boundary days into the wrong month (a Jun-1 start
bucketed Jul 1 = 30 elapsed days into Month 1 — the owner's bug, in BOTH the calendar grid and the
Review/sign-off). One implementation now, in `logUtils.ts`:
- **`strategyMonthIndex(date, advisorStartDate)`** — the UNclamped 1-based calendar-anniversary index
  (may be <1 pre-start / >12 past-end). Day-of-month clamps for 29/30/31 starts (Jan 31 start → the Feb
  anniversary is Feb 28/29). Both dates parsed UTC-midnight (the date-only-ISO convention; mirrors
  `strategyMonthDate`, which already calendar-stepped — the two clocks now agree).
- **`bucketEventToMonth` = `clamp(strategyMonthIndex, 1, 12)`.** **`runAdvisor` now imports both** (no
  more duplicate clock): `getCurrentStrategyMonth(start) = bucketEventToMonth(todayLocalISO(), start)`;
  `isStrategyComplete(start) = strategyMonthIndex(todayLocalISO(), start) > 12`. "Today" is
  `todayLocalISO()` (the user's LOCAL calendar day) — a `yyyy-mm-dd` string in the same UTC-midnight
  space as `advisorStartDate` (consistent, no local/UTC mixing). runAdvisor→logUtils/format is cycle-free
  (both leaves). `calendarModel.monthDateRange` keeps its enumerate-AND-FILTER shape (the fixed
  `bucketEventToMonth` is authoritative); its 30.4375 constant only SIZES the scan window (margins widened
  to ±6 so the window always contains the 28–31-day calendar range). **Auto-fixed for free** (both read a
  FRESH rollup via `buildMonthRollup`/`bucketEventToMonth`): the calendar grid + the Review sheet/Daily
  activity card.

- **One-shot reconcile (`reconcileMonthBuckets`, useStore):** stored `monthlyLog` entries were rolled
  under the old buckets and don't re-roll on their own. Ascending loop 1..12; a month re-rolls (via the
  canonical `rerollMonth`) ONLY when its fresh rollup differs OR a **boundary strike-collateral move**
  changed its attribution. **The collateral blind spot (why the last clause exists):** `rollupMonth`
  returns `collateralDelta` SEPARATELY from the entry and the stored `collateralAdjustment` folds in
  graduated pending, so a moved `target:'strike'` deposit/withdraw changes NO comparable entry field —
  caught by comparing `strikeCollateralDelta(dayLog, start, m, bucketEventToMonth)` vs the same under the
  comparison-only, exported-solely-for-this **`legacyBucketEventToMonth`** (the pre-fix 30.4375 formula;
  NEVER used for live bucketing). Pure helpers extracted to `logUtils` (shared with `rerollMonth`, no
  drift): `strikeCollateralDelta` (bucket-parameterized; `rollupMonth` reuses it), `priorStocksForMonth`,
  `sameRollupFields` (rollup-owned-keys comparator, 0≡absent). Diff-guarded ⇒ **idempotent** (a re-run
  finds no diffs) and only CHANGED months publish. **Device-local flag `monthBucketReconcileDone`**
  (default false; rides `partializeState`'s `...rest`, ABSENT from `SETTINGS_FIELDS`/payload; migrate
  default `?? false`; no version bump; **5c:** settled `true` at every hydration of a store that holds no journal —
  `hydrateDeviceFlags` — and by `clearViewerData`, so a journal that arrives by sync is never re-rolled). Invoked once
  via **`useMonthBucketReconcile`** (AppShell, beside
  `useNostrAutoRestore`) — subscribes `done` + `hasData` so it fires after hydration (incl. the encrypted
  async-rehydrate path). **⚠ NEVER in viewerMode** (a viewer's `monthlyLog` comes from the owner's
  snapshot with an empty local `dayLog` → reconciling would delete every daily month). **⚠ NEVER before the plan
  loads (5c)** — against a seed plan (its start date today) it deleted months 2–4 and rewrote month 1 (5b's spec
  §16): `reconcileMonthBuckets` refuses (`refuseWithoutPlan`, the flag left unset) and the hook waits on
  `planMissing`. Cross-device:
  each device reconciles once against its own store; records LWW converges (a device that pulls another's
  reconciled month merges it, then its own reconcile no-ops).
- **REOPEN PRINCIPLE (state once, inherited by future rollup-touching fixes):** *a sign-off attests the figures its
  review shows and records; any operation that changes one of them reopens the month. A buy's dollars aren't one of
  them: a dollars-only buy edit on a current entry rewrites Income → BTC alone and keeps the sign-off (5d) — the
  pledged pair's display glitch aside, which can change the review's "Moved" row.*
  `rerollMonth`'s full path flips `confirmed→false` — the diff-guard makes this correct (unchanged months
  are skipped → `confirmed` preserved; a changed month's stale sign-off reopens, surfacing via the
  existing reconcile banner / "awaits sign-off" pointer).

- **Start-balance carry at sign-off (`DailyModeView` `onConfirm`):** the signed month's ENDING Strike
  balance becomes the next month's projection base — `setAdvisorMonthStartBalance(e.strikeBal)` after
  `confirmMonth`, **gated `safeViewedMonth === currentMonth − 1`** (a past-month sign-off via the ‹›nav
  must NOT clobber the current base; do NOT widen to `=== currentMonth`) and **narrowed
  `typeof e.strikeBal === 'number'`** (a provisional carry-forward month may leave `strikeBal` absent →
  don't write `undefined`/`NaN`). Fixes the "Playbook projects Month 2 from $0" report. Composes with the
  reopen principle: re-signing a reopened `currentMonth−1` carries the CORRECTED ending balance.
  **Documented residual:** an early sign-off of the STILL-current month won't stamp the base when the
  clock later rolls — rare (the banner flow signs after month end, hitting the gate); the Settings field
  stays editable (its second hint is the correction path). SettingsMain "Balance at start of this month"
  gained a second `fieldHint`: "Auto-carried from each month's sign-off — edit only to correct…".
  ⚠ The plan of record's Run 3: nothing reads the base — the projection that started from it left with `runAdvisor`
  — and the Settings field, its hints and Quick Setup's field are gone. The carry still writes the field, which stays
  inert until its key leaves (invariant 6).

---

