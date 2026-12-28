# The test suite — reference

<!-- Moved word for word from CLAUDE.md (BL21). This is the only copy: edit it here. -->

## Test Suite

🔴 **`income − expenses` IS THE BASELINE, NOT THE STRATEGY.** The Cycling Cash-flow card read
"Surplus $X/mo buys bitcoin" with X = `income − expenses`. While the flywheel is DRAWING that is wrong by
the entire expense figure — the credit line pays the bill, so the WHOLE income buys (less Strike's minimum when income
pays it — the plan of record's Run 2, `strikeMinPaidUsd`). On a budget whose
surplus is a quarter of income, the copy understates the flywheel by **4x**. `income −
expenses` is the never-draw baseline the strategy is *measured against*. ⚠ The old copy was right in ONE
state — once the cap stops the draw, income pays the bill itself and only the surplus buys (again less Strike's
minimum when income pays it) — which is why
the fix is STATE-DEPENDENT (`cashFlowAtMonth`, keyed to the SCRUBBED month) rather than a swap: scrub past
the cap and the sentence changes.

⚠ **The engine now emits `CyclingRow.btcBoughtUsd`** and the view must read it, never re-derive it. A
cbColl delta is no longer the purchase — the sweep cascade and the emergency top-up move collateral into
that same pool. ⚠ Both faces also state the LEVERED half: the funded bill becomes Strike debt at the
Strike APR until the sweep moves it, so "the whole income buys bitcoin" is not free money. Ownership's
surplus-vs-interest line is a SOLVENCY read and stays; it gained the buys figure rather than losing it.


🔴 **`fmtLtvPct` IS THE ONLY LTV FORMATTER.** `computeStrikeLtv`, `cbMetrics.ltv` and
`computeLiquidationAnalysis.newLtv` deliberately return `POSITIVE_INFINITY` for debt with no collateral —
returning 0 there rendered the worst possible state as perfectly safe. But `(x * 100).toFixed(n)` on a
non-finite number silently produces the string **"Infinity%"**, and that shipped across the Safety
Dashboard, Simple Mode, the Coinbase Loan tab, the Liquidation Modeler, the Advisor, the Emergency
Console, Daily Mode, the Ledger face and the Monthly Playbook — only the two Almanac faces were guarded,
because the formatter was defined locally in `cyclingFaceView` instead of app-wide. It now lives in
`utils/format` and `cyclingFaceView` re-exports it. ⚠ **EDITABLE FIELDS ARE DIFFERENT:** a form value
round-trips through `parseFloat`, so `MonthlyLogSection.ltvFieldValue` / `MonthlyLogOverlay.ltvFieldNumber`
degrade a non-finite LTV to `0` rather than rendering `∞`. `utils/__tests__/fmtLtvPct.test.ts` greps
`src/components/` and FAILS on any re-open-coded `(…ltv * 100).toFixed(…)`.

⚠ **The guard's identifier class is `[A-Za-z0-9_]*`** — the narrower `[a-zA-Z]*` couldn't cross an
underscore, so it never saw `LiqSimulator.tsx`'s snake_case `cb_ltv_now`/`cb_ltv_new`/`sk_ltv_new`/
`sk_ltv_at_T`: four sites silently printing `0.0%` for an unbacked loan while this guard reported clean.
The guard watches FORMATTING only — it cannot catch a fallback that's computed inline and never rendered
via `.toFixed`, which is why `LiqSimulator`'s four LTVs were extracted to the pure
`src/components/Tools/liqSimulatorView.ts` (reusing `cbMetrics`/`computeStrikeLtv`, never a local
`value > 0 ? … : 0`) and pinned by `liqSimulatorView.test.ts` — a figure computed inline in a component is hard
to pin (the few `.test.tsx` render static markup, no DOM — verify in code: `git ls-files '*.test.tsx'`). (Both
files left with the Liq Sim in the plan of record's Run 4.)

⚠ **The ratio itself now lives in ONE place: `src/simulation/ltv.ts`.** `fmtLtvPct` is the single
*formatter*; `ltvOf` / `ltvOfUsd` are the single *computation*. The two guards are complementary and
both are needed — the formatter guard greps `src/components/` for `(…ltv * 100).toFixed(…)`, the
computation guard greps all of `src/` (excluding `__tests__`) for `<= 0 ? Number.POSITIVE_INFINITY`.
Reverting a computation while leaving `fmtLtvPct` in place does NOT trip the formatter guard; that gap
is exactly how LiqSimulator drifted. ⚠ `runCoinbaseLoan` was the one OUTLIER of the five, not a copy:
it omitted the `collateral <= 0` term, so a zero *price* reported ∞ where every other surface reports
0. Normalising it is inert only because `LiquidationModeler` returns early on
`liquidationPrice === 0 || btcPrice === 0` — if that early return is ever removed, this becomes
load-bearing. ✅ **The named follow-up is closed:** `emergencyModel`'s LTV routes through `ltvOf`, and copies of the
flattering `x > 0 ? a / b : 0` shape left with their code — `AdvisorMain`'s in the plan of record's Run 4 (its Coinbase
card reads Safety's `cbLtv`), `runAdvisor`'s four in 5e (batch 1, D5-A). Three remain, older than the batch, in the
strategy engines: `runBLOC.ts` (`btc * btcPrice > 0 ? loc / (btc * btcPrice) : 0`), `runMaxLeverage.ts` and
`runSmartBLOC_Living.ts` (`btc * finalBtcPrice > 0 ? loc / (btc * finalBtcPrice) : 0`). The computation grep still
matches only the `<= 0 ? Number.POSITIVE_INFINITY` shape; widening it to the flattering one needs those three fixed first
(the queue's backlog; batch 1's follow-ups, C-2).

⚠ **`deriveOwnership`'s `coldBtc` has TWO caller conventions.** It is ADDED to `btcHeld`, which is right
only when the caller's `btcHeld` EXCLUDES cold: the **viewer** passes strike+cb plus cold separately
(4-arg), while **both Almanac faces** pass `CyclingRow.btcHeld`, which already contains cold (3-arg).
Passing a row's `btcHeld` AND its `coldBtc` double-counts the pool, and `yoursShare` is clamped to [0,1]
so the result still looks plausible. `ownership.test.ts` pins both conventions and asserts the Almanac
call sites stay 3-arg. ⚠ Its cold guard is `Number.isFinite(c) && c > 0`, NOT `Math.max(0, c)` — the
latter returns NaN for NaN, which poisoned every field instead of clamping (matches `viewerVenue.clean`).
⚠ **It RETURNS `totalHeld` — the denominator every share was divided by — and a caller must render THAT,
never re-add cold itself.** `OwnershipBar` used to recompute it as `btcHeld + Math.max(0, coldBtc)`: a
second rule for one number, eight lines from the comment forbidding that exact expression, so the
displayed total could disagree with the shares beside it. `totalHeld` is correct under BOTH conventions —
with no 4th arg it is just `btcHeld`, so the Almanac's 3-arg call sites are unaffected.


🔴 **FIXTURES ARE SYNTHETIC. THIS REPO IS PUBLIC.** Every engine fixture uses round, invented numbers —
`cyclingSim.test.ts`'s `LIVE`, `ownership.test.ts`'s `SEED`, `emergencyModel.test.ts`'s `BASE`. They once
carried the owner's ACTUAL position (collateral, debts, credit line, monthly income and expenses), one of
them labelled "a real one", which published his finances to anyone who read the tests. The swap preserves
the SHAPE that makes each fixture useful — ~46% CB LTV and ~17% Strike LTV at month 0, a credit line that
binds before the collateral cap, skDrawn held to its documented `0.15 × skColl × price` relation — so the
pins still guard what they were written to guard. ⚠ If a future test needs a more realistic scenario,
change the RATIO, never the provenance. Absolute pins derived from a fixture carry a comment saying they
are fixture-bound, and where a value can be re-derived from a formula the test does that too (the seizure
pin re-derives `debt × CB_LIF / price` from the breaching row rather than trusting its own constant).
⚠ Scrubbing forward does NOT clean git history — earlier commits still contain the real figures.


All tests must pass — `npx vitest run` before every commit. (Every ⭐ below for the Advisor price path, the cold ledger, the
Coinbase debt events, the paydown badge, `provisional`, the Ledger cold total, the daily-month collateral correction,
the engine defense fixes, the support-anchored policy, the cold rules and the crash playbook was mutation-checked: revert the fix → the test
goes red.)
- **Support-anchored policy** (Run 1 — engine only; every ⭐ mutation-checked; see § Support-anchored policy):
  - `supportPolicy.test.ts` — the leaf: every zone boundary + the epsilon pair + junk → paused; headroom sign and
    junk → 0; sweep keep and junk → +∞; sale sizing and its clamp; ⭐ `resolveStrikeCall` cases a–f (cash first,
    ≥ at the call, the immediate sale leaves cash AND cold untouched, a partial cure spends cold before selling,
    f: an emptied Strike is `'none'` — no phantom sale); the breaker's consecutive rule and LATCH; the opt-in
    re-arm (null ≡ `nextBreakerState`, exactly the Nth month-end, a dip resets the count, the float guard, a second
    break); pay-down order.
  - `cyclingSimPolicy.test.ts` — ⭐ **G1** (policy absent, and every invalid variant, deep-equal the golden on its
    STORED path; the path itself matches P2 to a relative 1e-12; non-cycle modes ignore it; a guard walks
    `cyclingSim.ts`'s imports and fails on any implementation-approximated Math); the alignment pin + the opening row; ⭐ the ceiling invariant **plus the CONDUIT
    clause** (an accumulate row's Strike balance ≤ one month's interest on a full bill — ⚠ it is this clause, not
    the Strike ceiling, that catches price-for-support in the draw: once the migration keeps the full line at
    support, Strike's own ceiling cannot bind); ⭐ **G2** on every A5 path (non-vacuity from test 16's fixture +
    seeded cold) + an over-the-ceiling opening that DOES pull cold at support, so the field's accounting is pinned;
    ⭐ **G3** on every in-scope path (P6, P9 and the spec's synthetic 2.8× → 1.0× path included; P3 out of scope)
    + P9 as a real test (the ceiling fills, the defense engages, Coinbase survives) + the non-vacuity SUBSTITUTE
    (the OFF twin with its defense stack stripped liquidates; the policy never fires a defense); zones (hold =
    no new principal, payDown repays before buying, paused on P4/P5, the draw resumes ≤ 1.5); pay-down to zero with
    the buffer kept as collateral; restore order; ⭐ the modelled call (sale / cash cure / flag-only / cold cure);
    migration (full line at support, BOTH halves of the retrieval rule, the 60-day hold); the refinance ceiling;
    both breakers; ⭐ **G4** ledgers on every path + the call, cold-cure, liquidation and emptied-Strike fixtures,
    and every modelled call moved something; ⭐ no phantom sales (a sale that empties Strike is its last call; restore
    repays the debt left); the re-arm (absent ≡ undefined ≡ a never-firing N on every A5 path; P6 on exactly the Nth
    month-end; a dip resets; a second break; G2/G3/G4 at N = 6; the layering guard); `incomePath`; the clamps; the
    draw causes (v1.1 #1 / v1.2 #9); Strike called AFTER a Coinbase liquidation (v1.1 #3); P9's measured
    construction. G1 replays all three golden runs, and its import walker accepts either quote style.
  - `supportPolicyPaths.ts` (the shared SP_REPRO fixture and P1–P9 — never a test file),
    `goldens/supportPolicyG1.golden.json` (⚠ regenerate only deliberately, from the SHA in its meta — a diff means
    policy-absent behaviour moved), `supportPolicyReport.test.ts` (the env-gated A5 generator; its only asserts are
    FIDELITY — the OFF arm reproduces this suite's pinned 82 / 920 / 0, the re-arm table's months are the engine's
    events, and P7's all-in equity is the same with cash 0 and cash 6).
  - ⚠ The policy-OFF draw test's knife-edge mutants — `<` → `<=`, cap +0.1 pt, cap +1 pt — are NOT seen by the G1
    golden, P9-OFF included: the draw test runs after a month of interest and price growth, so its LTV never lands on
    or just over the cap. The whole suite sees all three: the ⭐ exact-at-cap pin in `cyclingSim.test.ts` (0% CB APR,
    a flat price, debt = cap × collateral × price, so the draw test reads exactly 0.5) kills each; +0.1 pt also fails
    the CB_LIF seizure pin, and +1 pt the A3/A5 grid pins. Mutation checks run in memory through vitest's Node API,
    and each must prove it applied (an exact-once match, controls green and red) before it can read as survived.
  - `cyclingSim.test.ts`'s TEST-ONLY grep now also covers `incomePath` and `modelStrikeLiquidation`.
- **Support policy faces — the pure layer** (Run 2a; every guarded line mutation-checked — revert it → red):
  - `cyclingSimPolicy.test.ts`:
    - `effectivePolicyStops`: a unit table; the engine's opening headrooms recover the helper's stops across a grid;
      above the defense line ≡ the clamped value; a source guard against an inline copy;
    - `baselineUnfundedUsd`: 0 on SP_REPRO, N × the gap, P7's income path, absent from the G1 golden;
    - `totalStrikeCureColdBtc`: Σ rows, and the ledger foots;
    - `allInEquity`: ⭐ P7 cash 0 ≡ cash 6, exact with no adjustments, cure cash subtracted.
  - `supportPolicyInputs.test.ts`:
    - the path, ⭐ bit-equal to the on-the-line price path from month 1;
    - `supportPolicyFor`: off / non-cycle → undefined, the cash, the liquidation fallback and the exact key set;
    - ⭐ the re-arm key is absent under a `vi.doMock` override of the constant;
    - ⭐ a face-shaped input IS Run 1's default policy plus the re-arm.
  - `supportPolicyView.test.ts`:
    - defaults, ranges, the clamp, the push and the flags; ⭐ the readout agrees with the engine's headrooms;
    - exhaustive labels and the call sentences;
    - ⭐ every adjacent headline pair, including a sale vs a re-armed break;
    - the details' order and edge cases;
    - Run 1's fixtures: the restore, P6 latched vs re-arm, the calls, P7, the cold alarm;
    - ⭐ `neverDraws` over every A5 path and grid cell, with each kind's defining property;
    - pause reasons; `drawPauseClause`; the strip, limit and cold gate; a layering guard.
  - `cyclingFaceView.test.ts` / `ownershipFaceView.test.ts`:
    - `creditExhaustedNote` never prints "$0/mo"; `strikeCapReading` sold / cured;
    - ⭐ the all-in verdict: a synthetic flip, and the engine's P3 $4k / $6k run, which loses on raw equity and wins
      all-in;
    - `cbLimit` and the three-argument `unfundedNote`.
    - The ONE moved pin: the verdict `toEqual` gains `allIn: false`, values unchanged.
  - Run 1's `CALL_*` / `callRun`, `runPolicy`, `RESTORE_OPENING`, `OVER_CEILING_COLD_OPENING` and the report's grid
    builders now live in `supportPolicyPaths.ts`, and the report's figures are byte-identical after the "all-in" rename.
- **Support policy faces — the card and the wiring** (Run 2b; every ⭐ proven red by reverting its fix, or by a
  temporary edit to a real face):
  - `supportPolicyView.test.ts`:
    - ⭐ `policyPauseReason` is null at bills $0 / −$500 / NaN in every zone, and on the engine at bills $0 (v1.2 #9);
    - ⭐ the breaker sentence states the re-arm rule when it doesn't fire in the run (a path that never recovers,
      re-arm 6); a true latch still says "stays that way" (v1.2 #12);
    - ⭐ `policyUnpaidNote` is the card's own unpaid line; the "(nothing was left for it this month)" parenthesis;
    - `billsRemainderTail` byte-equal to the pause reason's tail; `policyAlert`; `policyStopSentence`;
      `policyIgnoredNote` (exhaustive; ⭐ `'strikeLadder'` reachable at a 70% Strike liquidation LTV);
    - `ZONE_COLOR` / `ZONE_ORDER` / `zoneStripLabel`; ⭐ `settingReadouts`' clamp forms (v1.2 #13) and `payDownPushed`
      (v1.3 #17); ⭐ the effective stop in `policyTileSub` / `defenseLineNote` / `policyTip` (v1.3 #18);
      `policyColdNote` (since BL33 the rule alone — the goal's line is `policyColdGoalNote`, goalViews STAND COLD).
    - Moved pins: the latched-break headline now states the rule; P6's latched arm reads a reading with
      `rearmRule: null`; the pause-reason parenthesis.
  - `cyclingFaceView.test.ts`:
    - ⭐ `allIn` and `verdictBasisClause` on the $0.50 floor (a cure-only engine run → ", after reserve cash");
    - ⭐ `noBillsNote` (exact copy; the suffix at $0.50 vs $0.49; the engine at bills $0, policy on and off);
    - the opening and post-liquidation sentences;
    - ⭐ v1.3 #15, rows found by predicate: the shortfall-above-income invariant (P9 $4k, policy off); the policy-on
      cause on P9 ($4k) with `creditExhaustedMonth === null` asserted first; the zero-draw sentence on P2 with the
      policy off; partial / full / nothing-bought synthetic cases; a zero draw with unpaid bills; ⭐ a sub-dollar draw
      under the policy names the limits at support, never a full Strike line.
  - `ownershipFaceView.test.ts`: ⭐ `strikeCallVerdict` on both call fixtures (sold → red, cured → amber), with
    `strikeMarginMonth === null` asserted first; policy-off `called` byte-identical; `unfundedNote`'s required third
    argument (the 2-argument "same gap" case deleted, a dust case added).
  - `resetMirror.test.ts`: ⭐ `supportPolicy` in the `engineInputs` body and both dep arrays — proven red on all three
    faces with the key in `engineInputs` only.
  - `supportPolicyWiring.test.ts` (source-reading): see § Faces (Run 2) → Structural guards.
- **Support policy faces — copy follow-ups** (Run 2b.1; every ⭐ proven red by a temporary edit):
  - `cyclingFaceView.test.ts`:
    - ⭐ `rateStopNote`: both strings pinned (a dash drifting in "3–16%" goes red), no edge spaces;
    - ⭐ a $0 paycheck: the full draw ("No bitcoin bought this month.", identical policy on) and the partial draw
      ("covers none of the rest", off and on); ⭐ the engine: P1 at a $0 paycheck, off and on, both shapes present,
      and no drawing month's text matches `/\$0(?![\d,])/`;
    - ⭐ `creditExhaustedNote`: one sentence for every case; the engine's no-draw decision month keeps no "$0/mo"; ⭐ on
      P9 ($4k / $6k), policy off, it names `creditExhaustedMonth` with no "$" and no "thereafter" — the premises
      (a shortfall above the paycheck, a later full draw) asserted by predicate.
    - Moved pins: every `creditExhaustedNote` expectation (the "$X/mo … thereafter" and "income covers the rest"
      sentences are gone); the never-"$0/mo" check is kept on the engine's no-draw month.
  - `supportPolicyWiring.test.ts`: the two face-level pins (see § Faces (Run 2) → Structural guards).
- **Support policy faces — the last inline cash-flow sentences** (Run 2b.2; every ⭐ proven red by a temporary edit):
  - `cyclingFaceView.test.ts`:
    - ⭐ `stoppedCashFlowNote` and `noDrawCashFlowNote`, every shape whole (bills $6,000 against a $4,000 / $6,000 /
      $8,000 paycheck), and the $0.50 dust floor (sub-50¢ residue never reads as "$0 of bills went unpaid");
    - ⭐ the engine: P9 ($4k / $6k), policy off — its stopped month reads the unpaid shape, never "pays the bills
      again"; P2 at a $0 paycheck, policy off — no stopped month names $0 or says "pays the bills again"; P1 in `hold`
      at $4k / $6k — every month names $2,000 unpaid and no $0.
  - `supportPolicyWiring.test.ts`: the 2b.2 face-level pins (see § Faces (Run 2) → Structural guards); restoring
    either face from before 2b.2 turns them red.
  - No pin moved — no test pinned either sentence.
- **Support policy faces — the last zero buy figures** (Run 2b.3; every ⭐ proven red by a temporary edit):
  - `cyclingFaceView.test.ts`:
    - ⭐ `noBillsNote`'s two new shapes whole (debt repaid, nothing bought; nothing bought, nothing repaid) and
      `liquidatedCashFlowNote`'s paid-in-full shape;
    - ⭐ the $0.50 dust floor: a 30¢ repayment reads as nothing repaid, a 30¢ gap after a liquidation as paid in full;
    - ⭐ the engine: P2 with the policy on at $0 of bills — no month's `noBillsNote` (m > 0) matches
      `/\$0(?![\d,])/`, with the debt-repaid, nothing-bought row asserted present.
  - `supportPolicyWiring.test.ts`: ⭐ every face switches each printed buy figure on the dust floor — red on
    Ownership's unguarded leveraged branch.
  - Moved pin: the `noBillsNote` engine case's pay-down row. Its predicate (`policyZone === 'payDown' &&
    shownUsd(payDownUsd)`) landed on P2 month 21, which sent all the spare income to debt and bought nothing, so the
    pin enshrined "so $0/mo buys bitcoin." It now finds two rows by predicate: the first pay-down month that bought
    nothing (the new shape) and the first that both bought and repaid (today's shape, unchanged, asserted present).
- **Real cold in the projections** (real-cold spec v1; every ⭐ proven red by a temporary edit):
  - `cyclingSimPolicy.test.ts` — "real cold" block (a synthetic 0.5 ₿ seed; the stress is `stressFrom12`, price × f
    from m12):
    - ⭐ a seed nothing spends changes nothing but the seed (P1 on, P2 off, P2 on): premise = per-row retrievals equal;
      only `btcHeld` / `coldBtc` / `collateralValue` / `equity` move; `baselineBtc` +seed; the verdict's ₿ and all-in
      deltas equal. Red: the seed dropped from the baseline;
    - ⭐ G2 holds with the reserve on every A5 path (policy on) + two below-support spends (non-vacuity); ledgers foot.
      Red: the emergency top-up ungated (fires without a breach). ⚠ A price-relative reversion of the four ceiling
      sites (draw CB room, Strike ceiling, refinance cap, sweep keep) stays GREEN here (and in the unseeded G2) —
      defense in depth: the zones still keep cold below support. It turns four ceiling-at-support mechanism tests red
      instead: "every accumulate row sits under both ceilings at support", "P2 pay-down rows repay before they buy",
      "P2 at $16k / $6k: … 12 × bills of room at support", "every refinance month ends at or under the ceiling at
      support";
    - ⭐ the reserve saves what the swept pool couldn't: P1 × 0.4 from m12, policy off and the month-end reading, liq 12
      → none (by default Policy v2 seizes it on the way down at 12, with or without the reserve); the CALL fixture's
      sale → 0. Red: the engine ignores the seed.
  - `supportPolicyView.test.ts`: `shownBtc` / `DISPLAY_DUST_BTC`; ⭐ `coldShown` opens for a reserve alone;
    `policyReserveNote` every variant (⭐ P1 × 0.35 reads the FULL sentence — since Policy v2 the seizure on the way down
    kept the reserve out — and ⭐ F4's fixture at k2 0.5 reads the first clause only; see the cold-rules bullet below;
    the spent-and-saved FULL case is F4's fixture at k2 0.72). The three
    existing `coldShown` literals gained `openingColdBtc: 0` (type-only — no value moved).
  - `cyclingFaceView.test.ts`: `coldOriginsParts` every shape + ⭐ the footing on an engine run with all four parts;
    `coldMovesSentence`, `seedLine`, `sweepOffReserveNote`. BL33: `coldMovesSentence`'s no-reserve case takes the
    caller's sentence — its two tests retitled, with a neutral fixture in place of Cycling's retired one (the four faces'
    one sentence is `NOTHING_MOVES_TO_COLD`, coldCard.test.tsx); `sweepOffReserveNote`'s new words, and ⭐ ONCE — it never
    says "nothing new moves" again (the card's moves line above it does).
  - `resetMirror.test.ts`: ⭐ `openingColdBtc` in the `engineInputs` body, its deps and the lens-reset deps.
  - `coldWiring.test.ts` (new, source-reading): ⭐ the selector reads `getCurrentColdBtc()`; ⭐ `openingBtc` includes the
    reserve; ⭐ no `deriveOwnership` call under `src/components/Almanac/` takes 4 args; ⭐ the "Keep me safe down to"
    slider sits behind `coldBufferPct > 0` (Cycling, Strategy) — since BL33 inside `<ColdStorageCard>`'s policy-off fork
    (`{!applied && (`), one slider per face.
  - `supportPolicyReport.test.ts` (env-gated): a "Real cold" table (A5 paths + P1/P2 × {0.6, 0.5, 0.4} + the CALL
    fixture × policy off/on × seed 0/0.5) and the P1 × 0.35 doomed-top-up table.
- **Cold rules — the doom gate ADOPTED, Strike first after a liquidation ADOPTED, C retired** (every ⭐ proven red by a
  temporary edit; the tests run on the SHIPPED defaults, the crash playbook included):
  - `cyclingSimPolicy.test.ts` — "cold rules" block (sweep = every A5 path, the stress rows and the CALL fixture × seeds
    0 / 0.5, policy on):
    - ⭐ D is the default: absent ≡ `doomGateCbTopUp: true`; policy OFF ignores it (`true` / `false` ≡ absent);
      non-vacuous on P1 × 0.35 under the month-end reading (`MONTH_END`) — by default it moves nothing there (Policy v2,
      F3). Red: the default flipped back;
    - ⭐ D is inert without a liquidation: every run the old order survives ≡ the default; non-vacuous (survivors that DO
      use the emergency top-up). Red: the top-up gated on something weaker than doom;
    - ⭐ D never pours into a doomed Coinbase (P1 × 0.35 from m12, 0.5 ₿, under `MONTH_END`; by default month 12 is
      seized on the way down, `topUpBtc` 0): premise under `doomGateCbTopUp: false` =
      liquidated at month 12 with the seed in that month's top-up; the default moves no cold and no Strike collateral
      that month, and the seed stays in cold. Red: the gate removed;
    - ⭐ Strike first is on by default and policy-only: absent ≡ `true`; policy OFF ignores it; no liquidation ⇒ `false`
      ≡ absent; non-vacuous on P1 × 0.35 under `MONTH_END`. Plus a pay-down month BEFORE any liquidation (`RESTORE_OPENING` on a 2.5 ×
      support path) still restores Coinbase first — ⚠ asserted on the BALANCES (Coinbase repaid, Strike only accrues):
      both legs open over their ceilings, so a Strike-first restore would total the same `restoreUsd`. Red: the default
      flipped; the `liqMonth` condition dropped;
    - ⭐ Strike first after a liquidation (P1 × 0.35 from m12, 0.5 ₿, under `MONTH_END` — by default there is no
      deficiency): ⚠ the premise is `deficiencyUsd > 0`, never the
      liquidation row's `cbDebt` (pushed PRE-seizure); Strike inside its own ceiling at support (why Strike's half of the
      restore takes nothing); the runs identical before the first post-liquidation month; off → the surplus repays
      Coinbase and Strike only accrues; on → it repays Strike and Coinbase only accrues; ledgers foot. Red: the gate
      removed;
    - ⭐ G2 under both variants (base and D, pinned to the pre-playbook order, × the sweep; ledgers foot; non-vacuous
      below-support spends). (The C tests are gone with C — their invariants are ported to the crash-playbook block.)
  - `supportPolicyView.test.ts` — `policyReserveNote`: ⭐ P1 × 0.35 on the defaults → the FULL sentence (premise: Coinbase
    liquidated — on the way down since Policy v2 — and `totalTopUpFromColdBtc === 0`); ⭐ F4's fixture at k2 0.5 → the
    first clause only (premises: seized on the way down at 2, cold at 1, none at 2, none above support). Red: the gate
    reverted to the liquidation month only. The synthetic-rows case pins "up to and including" (a later month keeps the sentence).
    ⚠ No test-only input name may appear in this file — the grep test reads `src/components/`, tests included.
  - `supportPolicyPaths.ts`: `COLD_RULE_VARIANTS` is EXPLICIT — `base` = `doomGateCbTopUp: false`, `D` = true, both
    pinned to the pre-playbook order (`strikeReleaseRules: false, topUpBeforeShift: false`); plus `stressFrom12` and
    `coldRuleRows()`, shared by the tests and the report.
  - `cyclingSim.test.ts`: the test-only grep covers `doomGateCbTopUp`, `strikeFirstAfterLiquidation` and the crash
    playbook's three switches (red: any of them planted in a face).
  - `supportPolicyReport.test.ts` (env-gated): the cold-rules block (base / D on the pre-playbook order, §4 v1.1 applied
    mechanically) and a third block, `-t "repayment"` — Strike first off vs on (every zone) × D off / on per grid × seed,
    with a fidelity check that the deficiency does not depend on the order; the real-cold doomed-top-up table carries
    the doom-gate-off arm.
- **Decision face (Run A — the engine touchpoints and the pure layer)** (every ⭐ proven red by a mutation):
  - **The temporary snapshot (§6.1) — the proof the extraction is inert.** Taken BEFORE any engine edit, over
    **6,362 runs**: `a5Cases()` ON and OFF, plus every `faceWorldGrid()` / `reachGrid()` cell both arms. ⚠ BOTH
    arms (R2): `sweepToCold`'s classic call site is reached only by a policy-OFF run. Three checkpoints — deep-equal
    after the keep extraction; **stored-keys** after the four row fields, then snapshot #2 with every key; deep-equal
    against #2 after the opening inputs, with `openingBroken` false everywhere. ⚠ `CyclingResult.last` is a full row
    INSIDE the result, so a stored-keys comparison must project it onto the same keys or the added fields read as a
    diff. **Never committed.** Any diff stops the run.
  - `cyclingSimPolicy.test.ts` — I22 (both leaves called — since BL32 each with the month's stand-down flag,
    `goalStandDown`, assigned exactly once — neither expression inlined; `strikeKeepBtc` ≡ the leaf at
    that month, through the engine's own `effectivePolicyStops`); ⭐ the three footings on BOTH arms + per-arm
    non-vacuity; `strikeKeepBtc` null with the policy absent; I23 (absent ⇒ identical; ⭐ junk ⇒ as if absent; policy
    OFF inert; ⭐ a seeded broken breaker re-arms at the Nth month with `modelBrokenMonth` still null; ⭐ a seeded
    hold blocks the migration, with the unseeded run migrating inside the same window).
  - `placement.test.ts` — I1 (both keeps are the leaves), I2 (conservation; a fill and a drain never coexist),
    ⭐ **I3 the equivalence sweep** (20,001 random positions across all three zones, every routing branch reached —
    v1's rejected "excess → cold" rule fails it by 1.2 ₿), I4 (every gate, incl. ⭐ the all-or-nothing "under 50%
    after" refusal, and `cbToCold` independent of a blocked Strike leg), I5, ⭐ I6/I7 against the engine over
    `a5Cases()` × four owner fixtures, I8 (the suggested line's rounding, clamps and defense term), I16 (junk in ⇒
    no junk out, per input), I27 (the 0.01 ₿ threshold), ⭐ I30 (`cbOverCeilingUsd`, incl. SP_REPRO with
    `cbDebt: 50_000`). ⚠ Below support, over-the-ceiling and past-liquidation coincide by construction, so that
    case also pins the state CHECK ORDER.
  - `planSearch.test.ts` — I9 (the stitched floor; ragged → []), I11 (⭐ each ranking rule, ties → lowest index,
    ⭐ M4 on a genuinely MIXED call — the support path covers one price path but not the other — ⚠ AMENDED by W1,
    see below), I12. (⚠ The
    block labelled "I10 / I12" never tested I10's dated degeneracy — Run B built it and relabelled the block.)
  - `decisionMemory.test.ts` — ⭐ **I24**: chains of fresh two-month runs, each from the realized balances and
    seeded with the breaker folded over the realized month-ends, reproduce the continuous run to 1e-9 ₿ on P6, both
    false-recovery paths and a stressed P2. ⭐ NON-VACUITY: unseeded, the $50k false recovery re-borrows, is
    liquidated, and ends behind. Adds `falseRecoveryPath` to `supportPolicyPaths.ts`.
  - `decisionView.test.ts` — ⭐ **I13** the completeness sweep (12,275 runs / ~490k rows: `a5Cases()` (15) both arms ×
    six owner fixtures, both grids off and on, the synthetic grid, and the three `callRun` fixtures — the ONLY
    source of a cash cure, a cold cure and a Strike sale; every kind reached). The plan of record's Run 2 added the fifth
    fixture, `strikeMinFromIncome: true` — the ONLY source of a `payMinimum` action (12,215 runs before). BL32 added the
    sixth, a debt-free owner at a goal under its coins — the ONLY source of a month's `strikeToCold` (12,245 before; the
    `it`'s title carries the count). ⚠ Collect mismatches, don't `expect`
    in the innermost loop (8M assertions is 110s of suite time; one assertion at the end is 3s), and reuse the
    schedule's own actions rather than re-deriving them. I14 (no `$0`, no `0.000 ₿`), ⭐ I31 (`moveCard`'s every
    line by example, plus a sweep of placement states × the breaker's four readings × with and without a loan),
    ⭐ I29's line, ⭐ S3's over-the-limit line REPLACING the aligned line.
  - `decisionChartView.test.ts` — I15 (⭐ the exact seam; the support line continuous across it), downsampling,
    I16 (a gap, never a 0), ⭐ I29's cliff path (≡ `cbMetrics().liqPrice`; under the path on a run that never
    liquidates; null with no loan, no collateral, and on/after the liquidation row — ⚠ a RUN can't test the no-loan
    case, since the policy buys and pledges its way into one).
  - `supportPolicyInputs.test.ts` — ⭐ `supportAtDates` bit-equal to `buildSupportPath`; ⭐ I25 (the fold equals a
    direct fold and the engine's own zone, on three paths × 72 months, from a 2027-01-31 start so `addMonths` lands
    every engine month on a calendar month-end; ⚠ `brokenMonth` is excluded — a seeded break has no "correct" month
    number, which is why the engine never reads one); junk CARRIES the state; no usable history ⇒ null; I26.
  - `supportPolicyView.test.ts` — ⭐ the opening-broken reading through **both** `policyHeadline` and
    `policyDetails` (R1), ⭐ R5's re-arm clause with `brokenMonth` null and "It broke again in month N.", the
    in-run head unchanged, and ⭐ a source test that `brokenMonth !== null` survives exactly once (inside
    `brokeInRun`) with both gates calling `hadBreak`.
- **Decision face (Run B — the face)** (every ⭐ proven red by a mutation or a temporary edit):
  - `placement.test.ts` — ⭐ **M7**: Strike 0.004 ₿ over its keep, $140,000 on 2 ₿ ⇒ exactly $20,000 over its limit
    at support (premise: not worth moving, `opening` 2 ₿ ≠ `after` 2.004 ₿). Red when `cbOverCeilingUsd` reads
    `after` (19,760) — the one mutation Run A's tests missed (the I30 case there sits under the limit, so both read 0).
  - `planSearch.test.ts` — ⭐ **I10**, built as the face builds its paths (anchor 80,000; anchor-independent, pinned
    at 30,000 and 250,000 too): 2026-09-29 identical to Support bit for bit at windows 48, 120 and on the line;
    2028-01-01 departs first at month 31 at window 48 (the 4-yr path is lowest there), and is identical again on the
    line at horizon 240. Red when `worstCasePath` returns `paths[0]` (the departure) or takes `Math.max` (the
    identities); `sameSeries` red when it always returns true.
  - `decisionView.test.ts` — the Run B copy, each red first: ⭐ the path-invariant line closes every applied card and
    never an unavailable or off one; ⭐ the line's Try / Back action; ⭐ the 'loading' breaker reading (the I31 sweep
    now feeds all five readings) and `breakerReading`; ⭐ D13's crash note verbatim, and ⭐ `scheduleToText` printing
    it (the old "work from the Emergency Console on the day" line is gone); the disclaimer (policy on / off);
    ⭐ `pathSublabel` / `pathNote` every shape, with D4's degeneracy sentence; ⭐ `scheduleHeader`; ⭐ `outcomeTiles`
    (dust reads "none" / "even", never "$0" or "0.000 ₿"); `stressNote`, `moveCardText`, the file name, the
    manual-price note; ⭐ the Today row and the loan line's "today" require `sim.policyApplied`.
  - `decisionChartView.test.ts` — ⭐ `chartDomain` (spans every plotted price; a gap never drags it to 0; nothing ⇒
    null) and ⭐ `xExtent`. Its three `yearTicks` cases moved to `chartZoom.test.ts` with chart zoom: `timeTicks`
    gives two of them unchanged, and the ≤ 6-year span yearly labels, by design.
  - `decisionWiring.test.ts` (new, source-reading, 35 checks — 36 with W1's, 37 with the legend note's — see
    § Decision face → the wiring guard). Every check proven red by one of 23 temporary edits, each restoring the file.
- **Decision face — W1: Worst (modeled) = closest to a forced sale** (each ⭐ red under a named mutation, every file
  restored):
  - `planSearch.test.ts` — I11 AMENDED, each rule ALONE deciding and `worstBy` naming it: ⭐ rule 1 (a doomed path
    beats a safe one that comes CLOSER to seizure first — red dropping "any liquidation is worse than none"); ⭐ an
    earlier liquidation (the later one comes closer first and ends poorer — red dropping or flipping the month
    compare); ⭐ rule 2 (P6 vs P1, policy on: P1 is richer and holds more ₿ "yours", yet comes closer — red dropping
    the cushion rule, whose fallback is also v1.8's pick); ⭐ **the W1 regression** (policy off, 2028-01-01, horizon
    60, window 48, 1.3× support, SP_REPRO at 12% / 10%: the 4-yr cycle rides the 70% defense line and is crowned —
    the old ranking crowns Resistance, dropping the cushion rule crowns Support); ⭐ ∞ with no Coinbase loan (red
    reading it as 0); ⭐ rule 3 (two ∞ paths, the poorer — red dropping the equity rule); ⭐ rule 4 (identical paths ⇒
    index 0, `'index'` — red when ties replace); ⭐ M4, both halves (⚠ the second half now RANKS both paths: the policy
    applies only to a price path exactly as long as the support path, so the 73-month P1 had been silently unranked
    under the 85-month support path and the doomed path won alone); ⭐ W1b (A ties B closest and is poorer, C poorer
    still ⇒ `'cushion'` — red naming the runner-up's rule); ⭐ W1a (a gap wider than ε decides, a narrower one ties;
    two cushions an ulp apart tie; the engine lands Support and the 4-yr cycle on the defense line and the dollars
    break it — red on an exact comparison, which crowns the 4-yr cycle); `minCushionOf` (the minimum, skipping the
    liquidation row; ∞ with no loan, dust or no collateral; ⭐ T1 skips month 0 by the row's own month — red counting
    month 0, skipping by array position, or starting at month 2); ⭐ **T1** (policy on, 2026-09-29, horizon 240,
    window 48, 1.2× support, 0.8 ₿ on Coinbase owing $45,000, SP_REPRO at 12% / 10%: today is every path's tightest
    month ⇒ Support, `'cushion'` — red counting month 0, which ties every path at today's cushion and lets the dollars
    crown the 4-yr cycle). ⚠ The noise pin asserts only the TOLERANT outcome —
    the cushions' last bits are Math.pow's, which differ on CI's Node 22.
  - `cbMetrics.test.ts` — `cbSeizurePrice` ≡ `cbMetrics().liqPrice`; ⭐ null under 50¢ (50¢ counts), ⭐ with no
    collateral, ⭐ on a `postLiquidation` row; junk → null. Red dropping each guard.
  - `decisionChartView.test.ts` — ⭐ the cushion reads the cliff from month 1 (min price ÷ cliff over
    months ≥ 1, on a safe and a liquidating run; the cliff still draws month 0 — red when the cliff skips today; since
    Policy v2 the liquidating run is seized on the way down, so its liquidation row is the survivor — no debt, no
    seizure price — and the "cushion counts the liquidation row" mutation is caught by cbMetrics.test and
    planSearch.test instead) and ⭐ ONE seizure-price rule (source: both files call
    `cbSeizurePrice(` and name no `CB_LLTV` / `cbMetrics(` / `.liqPrice` outside comments — red pasting a formula
    into either). The cliff tests drop the trigger argument (`liqPrice` never read it).
  - `decisionView.test.ts` — ⭐ the four crown sentences (red swapping two clauses); a plain path names no rule.
  - `decisionWiring.test.ts` — ⭐ `pathNote` gets `worstBy: crown.worstBy` (red on a literal).
  - `supportPolicyView.test.ts` — ⭐ ONE dust floor: `DUST_USD =` and `shownUsd =` defined once in `src/`, in
    `utils/format.ts`, and re-exported as the SAME binding (red re-adding a local definition).
  - Suite lists: `resetMirror.test.ts` — the face in `FACES`; ⭐ red under the old cold regex (G1), then the widened
    regex, ⭐ red again for a seed with no store fallback and for an inverted ternary, and ⭐ red when `breakerSeed` is
    dropped from the reset list. `coldWiring.test.ts` — the face in `FACES` (⭐ red for `st.coldStorageBtc` and for an
    `openingBtc` without the reserve). `stressAnchor.test.ts` — red on its own once the face existed, then listed.
  - `e2e/navigation.spec.ts` — ⭐ the Decision smoke (G9): with history stubbed (THE MOVE, the plan-of-record line,
    the chart, no crash) and with it failing (the "didn't load" breaker line). Red when the hub's branch is removed.
- **Chart zoom** (§ Chart zoom, spec through v1.11; every ⭐ red under its named mutation, every file restored and
  hash-checked):
  - `src/lib/__tests__/chartZoom.test.ts` — round synthetic figures:
    - ⭐ 1–2 scale and pixels (the log midpoint of [1,000, 100,000] is 10,000; the plot's top pixel is the HIGH end);
    - ⭐ 3–6 the box: Plotly's rule, including the 20px cap and the 8px click; direction never matters; a dates-only box
      leaves y auto; a box pins log-space prices;
    - ⭐ 7–10 step, pan, pinch and the clamp. ⚠ Test 10 pins the shift at BOTH ends (Z7): a clip at the low end
      stayed green until [−50, 50] days → [0, 100] joined the high-end case;
    - ⭐ 11 `timeTicks` ≡ the frozen old `yearTicks` at density 6 over a 500-plus-span sweep; ⭐ 12 the zoomed re-flow
      at UTC month starts; ⭐ 13 a fixed month table ("Sep", never ICU's "Sept");
    - ⭐ 14–15 `logTicks` pins, and a differential over 510 domains against recharts' own vendored d3
      (`victory-vendor/d3-scale`, imported by the TEST only) — the proof that the unzoomed axis is unchanged;
    - ⭐ 16 the base formatter while its labels are distinct; ⭐ 17 the double tap; 18 the note's wording;
      ⭐ 19–20 Z3a / Z3b;
    - ⭐ 21 `lockAxis` (Z6) — red dropping the absolute values (a leftward scrub reads as vertical), the 8px gate (a
      tap's twitch locks), or with ties held sideways;
    - ⭐ 22 `nextMode` (Z15) — red under the old radio rule (a computer keeps the pressed Pan), or resting on Zoom on
      a phone too (a touch device could never get back to scrolling);
    - ⭐ 23–28 the reach, on a HOME of 1,000 days × $1,000–$100,000 and the Decision shape's REACH ($0.01–$10M, the
      dates' reach = home):
      - ⭐ 23 − from home: 4 decades, 8 shifted down inside the reach, then the whole reach and no further; the dates
        stay auto (red ignoring the reach, with a span at the reach → auto, or without the early return);
      - ⭐ 24 a pan at home moves the price; 10 heights stop at the reach's top with the span kept; sideways stays home
        (red ignoring the reach, or clipping instead of shifting);
      - ⭐ 25 a pan up and back down is auto again, and its view IS home (Reset's); half a span off home stays pinned
        (red dropping the home check, or either of its end conjuncts);
      - ⭐ 26 a reach equal to home ≡ a FROZEN copy of the pre-reach `normAxis`, bit for bit (`Object.is`) — 4 homes
        (incl. epoch-ms and Z3a's 60 days) × 13 unit pins + 5 junk + auto + 3,000 seeded random pins, plus `[750,
        1e12 − 750]` on `[0, 1e12]`; both outcomes counted > 100. Green before and after BY DESIGN — it guards the
        refactor (red dropping the home check's span conjunct, or the early return);
      - ⭐ 27 the reach always contains home, end by end (red with no union — a "zoom out" that zooms in — or dropping
        `r0 === h0` / `r1 === h1`);
      - ⭐ 28 `leavesHome` (an inside box and home false; a price zoom-out and a pan up true) and the note's two wordings
        (red with `||` → `&&`, or a note that never says reset).
  - `src/components/ui/__tests__/chartZoomWiring.test.ts` — source-reading:
    - per adopter (`ADOPTERS`: DecisionFace, PowerLawChart): `useChartZoom(` once; both axes `domain={zoom.view.x|y}`
      with `allowDataOverflow` and `ticks={`; `timeTicks(` / `logTicks(`; the probe;
    - ⭐ the Tooltip: `active={zoom.quiet ? false : undefined}`, `isAnimationActive={false}` and `wrapperStyle={{
      transitionProperty: 'none' }}` (red back on `zoom.dragging`, or dropping either of the others — Z23);
    - ⭐ Z17: every `/<(Area|Line)\b/` tag has `activeDot={!zoom.quiet}` (red dropping it from one series). ⚠ Z24: `\b`,
      not a trailing space — Power Law's band `<Line` is followed by a newline, inside its `.map`;
    - ⭐ Z18: ONE `<ChartZoomToolbar`, inside the `chartHead` element, and `<ChartHead zoom={zoom} />` before
      `<ChartZoomFrame zoom={zoom}>` (red with the toolbar back inside the box);
    - VIEW ONLY: `zoom` reaches no data memo (Decision's `engineInputs` / `chart` / `domain` / `xRange`, PowerLaw's
      `chartData`), and the eight `buildChartSeries` arguments stand;
    - `chartZoom.ts` imports nothing; exactly ONE `passive: false`, on the touchmove;
    - ⭐ every touch listener states its `passive:` option and touchstart's is `true` (red dropping touchstart's
      options object — an element's listener is non-passive by default in WebKit);
    - ⭐ the Z6 lock goes through `lockAxis(` (red open-coding it in the hook);
    - ⭐ `pressMode` goes through `nextMode(` (Z15 — red with the old rule inline);
    - Z1's three `pointer-events: none` rules; ⭐ Z9's toolbar order (red swapping + and − back);
    - ⭐ Z17, quiet outlives the gesture: `endDrag` / `endPinch` never call `setQuiet(`; two `setQuiet(true)` (the
      arm, the pinch's start) and two `setQuiet(false)` (the wakes); the touchmove wake reads `wake !== null && !drag &&
      e.touches.length === 1`, the mousemove wake `!drag && !pinch`, and its listener is passive (red with `endPinch`
      clearing quiet, or `!drag` dropped from the touchmove wake);
    - ⭐ Z18, one layout: no `@media` block mentions `.toolbar`, and `.toolbar` has no `position: absolute` and no
      `opacity` (red with the fine-pointer overlay restored);
    - ⭐ the reach: every `normalizePins(` call in the hook (≥ 5) ends its arguments with `reach`; Decision calls
      `useChartZoom(fullView, TIME_LOG, reachView)`, PowerLaw `useChartZoom(fullView, TIME_LOG)` (red with the pan
      frame dropping `L2.reach`);
    - its helpers: `tag()` / `tagAt()` skip a `/>` inside `{…}`, `memoBody()` matches parens (a multi-line memo never
      runs into the next), `stripComments()` drops comments (a `//` after a `:` is a URL, kept), and `callArgs()`
      reads a call's arguments to its matching paren.
  - e2e: the Decision zoom smoke (⭐ BOX — red with the box back at 316; ⭐ ROW — red with the toolbar back inside the
    box), ⭐ the Z6 synthetic-touch test (red dropping the scrub's preventDefault, or holding a vertical stroke too; its
    pinch lifts in the same task as its last move, so ⭐ Z14 — red dropping the release's apply), ⭐ the Z17 pinch test
    (red at its own tag: the Tooltip back on `dragging` → TIP-AFTER; no `activeDot` on History → DOTS-DURING;
    `endPinch` clearing quiet → TIP-AFTER; a second finger not clearing `wake` → LEFTOVER; a wake at touchstart →
    FRESH-START; no mousemove wake → WAKE), ⭐ the price-reach test (red ignoring the reach → OUT; a note that never says
    reset → NOTE), ⭐ the Z18 computer test (red at ROW with the toolbar back in the box, or the overlay CSS back), and
    the Power Law drag test's zoom, ⭐ STEADY and title-row assertions — § Build & Deploy → E2E. The title row at 30px
    (Z22) now turns the 360px Power Law test red at ROW almanac loading (30), on a FRESH dev server: since the Power Law
    face, "Price and the bands" fits on one line beside the toolbar at 390, so the 390 test's STEADY no longer sees it.
- **Decision face — the chart zoom follow-up** (D2 and the legend note, spec v1.5; every ⭐ red under its named
  mutation, every file restored and hash-checked):
  - `decisionChartView.test.ts` — ⭐ `pathOnSupport` on the defaults, Support on the line (premise: month 0 is spot;
    red comparing from month 0); ⭐ bit for bit — a one-ulp nudge in one month is off the line (red with a relative
    1e-12 tolerance); false with a stress, a 48-month window, Fair, a short or ragged path, and months 0; ⭐ every
    month 1…horizon is compared — a one-ulp sweep (red stopping a month short or starting a month late); ⭐ both a
    month short → false over the horizon (red without the length guard).
  - `decisionView.test.ts` — ⭐ `SCHEDULE_KEEP_HEADER` / `SCHEDULE_KEEP_KEY` and ⭐ `ON_SUPPORT_NOTE`, pinned exactly.
  - `decisionWiring.test.ts` — ⭐ the note reads `pathOnSupport(displayedPath, supportPath, months)` (red with
    `pricePath`, which would keep the note under an engaged stress); I31's non-vacuity anchor is now 'Moves'.
  - e2e — ⭐ D2: the `schedule-keep` header cell is ONE line and doesn't overflow at 390px and 375px (red with "Keep ₿
    at support" restored: two lines at 390px); ⭐ the first Decision smoke sees the legend note on the defaults (red
    when it isn't rendered).
- **Sticky controls — the control dock** (Run 1, spec `pbloc-spec-sticky-controls-v1.md` v1.1; Run 1b, v1.3; Run 2,
  v1.6 — D6–D8 — and v1.7 — R4–R6 and Δ12's measured need; 62 named mutations — Run 1b's MT1–MT4 and Run 2's MP1–MP23
  among them — each an exact-once edit, red at its own tag, every file restored and md5-checked):
  - `src/components/Almanac/__tests__/controlDockView.test.ts` (10) — the dock's words:
    - ⭐ TODAY and ⭐ READOUT (the month: "today" at 0; the scrubber card's readout, word for word);
    - ⭐ OFF and ⭐ MINUS (the stress: "0%" and plain at 1×; a true minus, down bad, up good — red with a hyphen);
    - ⭐ LENGTH — every path's tab value fits 8 characters, no two alike, and BAND: Support / Fair are `PL_BAND_LABEL`'s
      (red with "Resistance", or a typed 'Floor');
    - ⭐ THOUSANDS — "$40k" · "$3.5k" · "$128k", and $99,950 → "$100k" (red with the prototype's unrounded format:
      "$100.0k");
    - ⭐ STATES (the policy tab reads `policyCardState`'s four states) and ⭐ FIVE-TABS (the order, each from its helper);
    - Run 2: ⭐ PARENT-TABS (Month · Stress · Path · Policy, each from its helper) and ⭐ STRATEGY-TABS (the same four,
      then Lens; LENS: Position / Flywheel, each ≤ 8 characters).
  - `src/components/Almanac/__tests__/controlDockWiring.test.ts` (17, source-reading):
    - PREMISE — EdgeBackGesture's `.page` still has `will-change: transform` (red when it doesn't: the guard is then
      vacuous);
    - ⭐ STICKY-CSS — `.dock` is sticky, nothing in its CSS is fixed or hex (TOKENS), its z-index sits under an open
      InfoTip's (STACK), and no stylesheet sets `scroll-padding` (NO-SCROLL-PADDING);
    - ⭐ ONE-DOCK — the face's last child (after the disclaimer, nothing after it but the print portal), and the dock
      reads no store (LAYOUT-ONLY);
    - ⭐ ONCE — "Inspect month" / "Price stress multiplier" exist once, in the dock's panels, and VIEWER: the Line is
      `disabled={s.viewerMode}` with `viewerMode: st.viewerMode,` in the selector (R1);
    - ⭐ NOTES — the scrubber's three notes read inside the chart card;
    - ⭐ DOUBLED — `.faceDocked.faceDocked` 0 under 1024 px and 12 px from it, the dock's media query and `WIDE` at 1024
      (R2), and FULL-MODE: `[data-active-tab="almanac"] .main` is no scroll container (`overflow-x: clip;
      overflow-y: visible; min-width: 0`, and no auto / scroll / hidden) with `padding-bottom: 0`;
    - ⭐ ONE-PICKER — `PathPicker` in the What-if card and, `compact`, in the dock;
    - ⭐ SIX-ONCE — each support-policy slider written once in the app, in SupportPolicyCard.tsx (since the plan of
      record's Run 4 the six labels are one constant, `PLAN_RULE_LABEL`: no component types a `label="…"`, and each
      `label={PLAN_RULE_LABEL.…}` is written once, in SupportPolicyCard.tsx);
    - ⭐ ONE-BRANCH — the card's disclosure and the dock's panel both render `SupportPolicySliders`, branching on
      `policyCardState`;
    - Run 2, each looping Cycling, Ownership and Strategy:
      - ⭐ P-ONE-DOCK — one dock, after the disclaimer, and nothing after it but the face's own closing tag;
      - ⭐ P-ONCE — RENAME (no `aria-label="Month"`; "Inspect month" once) · the month and stress inputs once, in the
        dock · RANGE (each face's stress range) · WORDS (`monthReadout`, the `post-liq` flag, `stressPct`; R6) · SCRUB
        (Ownership's `.dockScrub`);
      - ⭐ P-NOTES — the four notes once, in place, never in the dock (non-vacuous: the dock exists);
      - ⭐ P-DOUBLED — the root takes `faceDocked`, each module the doubled 0 / 12px pair, no hex;
      - ⭐ P-ONE-PICKER — one `PATH_META.map`, two `<PathPicker `, the picker's `aria-pressed`;
      - ⭐ P-TIMING — the dock's 4-yr timing range carries the card's attributes and the lock, and only while 4-yr is on;
      - ⭐ P-LENS (Strategy) — I20 (the switch once, in the dock; both views remain), F18 (the Stress writes `setLens`,
        the Lens `setLensView`), LENS-NO-RESET;
      - ⭐ P-POLICY — the dock's `SupportPolicyControls` carries the card's props and `layout="grid"`; the tab reads
        `policyCardState` with the face's mode.
  - e2e `e2e/controlDock.spec.ts` (13) — hermetic (prices aborted, history stubbed, `seedLoanAndGoto`):
    - phone (390×844): the edge — STICKY · OPAQUE (`rgb(14, 18, 25)`) · PINNED at scroll 0, ¼, ½, ¾ · END (under the
      disclaimer, on the same edge) · ONCE-DOM; the tabs — TABS (five, Month open) · EDGE (the slider starts right of
      `edge-back-zone`) · MONTH / READOUT (five ArrowRights) · FOLD · ARIA · PATH-TAB · REMOTE (the What-if card's Fair
      pressed); Policy — POLICY (under half the screen, scrolls) · NOTE (the stress note once, in the chart card) ·
      POLICY-TAB · REMOTE-POLICY;
    - computer (1440×900, `isMobile: false, hasTouch: false` — Z20): the edge at 888 (12 px up) · ONCE-DOM · LAYOUT
      1023 (the tabs) / LAYOUT 1024 (the chips); the bar — LIVE · UP (Policy's panel above the month slider, the chart
      box above the dock) · TAB-INTO · ESCAPE (after a blur) · ESCAPE-FOCUS · EDIT-ESC (a typed value's Escape cancels
      only the edit; a second folds the panel); the tabs at 900×900 (Run 1b, DC1) — TABS · TABS-ESCAPE (Escape from the
      Path panel's Fair button folds it) · TABS-FOCUS (the Path tab has focus) · TABS-EDIT-ESC (a typed value's Escape
      cancels only the edit; the panel stays) · TABS-PAGE (with focus on `<body>`, Escape leaves the open tab alone).
      Red on HEAD's dock at TABS-ESCAPE; MT1 no `onKeyDown` → TABS-ESCAPE · MT2 no focus return → TABS-FOCUS · MT3 no
      text-field skip → TABS-EDIT-ESC · MT4 `dropId` left on under 1024 px (the bar's document listener hears the page)
      → TABS-PAGE;
    - full mode (Δ1): one test, two contexts (the computer and the phone), `simpleMode: false`, Tools → Almanac →
      the Decision tile → the edge checks with a surface tag;
    - Run 2 — the parents (`expectPinned` takes `end` — the dock's preceding sibling, `.shell` on Ownership — and
      `minScroll` 600):
      - phone: Cycling (ONCE-DOM · TABS · EDGE · NOTE · the edge · PATH-TAB · REMOTE · TIMING · TIMING-REMOTE ·
        PATH-4YR · POLICY-TAB · REMOTE-POLICY); Ownership (RENAME · READOUT · TABS · EDGE · NOTE · the edge, END under
        `.shell` · PATH-TAB · REMOTE · POLICY-TAB); Strategy (TABS · EDGE · LENS-ONCE · VIEW · STRESS · LENS ·
        STRESS-HOLDS · LENS-BACK · NOTE · the edge);
      - computer: the three bars in one test (ONCE-DOM · LIVE · NO-WRAP at 1440 and 1024, each width's layout awaited
        first · UP · 4YR-UP · the edge at 888); Strategy's Lens chip (LENS-CHIP · LENS-UP · LENS-VIEW · ESCAPE ·
        ESCAPE-FOCUS);
      - full mode: Ownership, the computer and the phone.
    - Run 2's red-at: MP1 Cycling's dock first → P-ONE-DOCK, PINNED at 0 · MP2 Ownership's dock in `.side` →
      P-ONE-DOCK, PINNED at 0 (full mode, phone), NO-WRAP (Ownership at 1440) · MP3 the switch also on the page → P-LENS
      I20, LENS-ONCE · MP4 the Lens writes nothing → P-LENS F18, LENS · MP5 `lensView` in the reset list →
      LENS-NO-RESET, STRESS-HOLDS · MP6 the Lens live → LIVE · MP7 the stress note in the dock → P-NOTES, NOTE · MP8
      `aria-label="Month"` → RENAME (both) · MP9 a single `.faceDocked` → P-DOUBLED · MP10 Ownership's root without
      `faceDocked` → P-DOUBLED, END on the same edge (phone, full mode) · MP11 the dock's timing max → P-TIMING · MP12 a
      lock on the card's timing only → P-TIMING · MP13 a second `PATH_META.map` → P-ONE-PICKER · MP14 no `aria-pressed`
      → P-ONE-PICKER, REMOTE · MP15 the dock's Policy ignores onChange → P-POLICY, POLICY-TAB · MP16 the Stress writes
      the month → P-LENS F18, STRESS · MP17 Ownership's stress min 0.35 → RANGE · MP18 back on `styles.scrub` → SCRUB ·
      MP19 no Lens tab → STRATEGY-TABS, TABS · MP20 'Flywheel view' → LENS · MP21 Path before Stress → PARENT-TABS,
      TABS · MP22 the inline readout → WORDS, READOUT · MP23 the chip's 11px padding back → NO-WRAP (Strategy at 1440).
    - R15 (the lenses, Run 2 — spec `pbloc-spec-policy-v2-lenses-v1.md` v1.5): `expectPinned` first waits for the
      Support policy card's futures line to land — `aria-busy="false"`, not "Running the …" — tagged `LANDED <surface>`;
      then it measures. The line grows when its first run lands, and a landing between the END check's two reads moved
      the block under the dock. Measured with `--grep "the three bars" --repeat-each=6 --retries=0`: on an idle M1, 0 of
      6 failed without the wait and 0 of 6 with it; under six busy loops, 4 of 12 failed without it — every one at
      `END: under the block before it ownership computer` — and 0 of 12 with it (the reviewer's 2 cores: 2–3 of 6
      failed without it, 12 of 12 passed with it).
  - Measured, never moved: the phone chart-zoom tests' plot centre (y ≈ 702) clears the dock's top (y 710) by ~8–9 px,
    and their box and pan drags end under the dock but complete (pointer capture). A taller dock would turn them red —
    a kill criterion, never a moved target.
- **Milestones on a phone** (spec `pbloc-spec-milestones-phone-v1.md` v1.5, Run 2 — the switch table; 28 named mutations,
  MV1–MV28, each an exact-once edit, red at its own tag, every file restored and md5-checked; red first on `c8d7a5b`'s
  source — 4 of 8 and 7 of 7):
  - `src/components/Almanac/__tests__/milestones.test.ts` (8, each titled by its tag):
    - YEAR — `msYearLabel` over 12, 13, 18, 36, 60, 120;
    - QUERIES — the two query strings, and SIDE: Ownership's max is one under the `.shell` breakpoint read from its CSS;
    - VIEWS — per face, the views PARTITION the table's columns less Year (read from the face's own `<thead>` source) and
      keep its ORDER; one key a view, each named; LABEL-IN-NAME — a lettered view's spoken name contains its text;
    - ⭐ ONE-MARKUP — per face: one `useMediaQuery(MS_TABLE…)`, one `<MilestoneSwitchTable`, one table, the table first in
      the switch and the switch table in its else; its own views, and no other face's;
    - ⭐ STRATEGY-COLUMNS — Yours · Debt · Equity;
    - ⭐ LAYOUT-ONLY — MilestoneSwitchTable imports only `react` and its CSS; WORDLESS — no word in a quoted literal, a
      template literal's text or JSX text (roles, keys and spaces only; an arrow's `=>` is not a tag's end); TOKENS — no hex;
    - ⭐ FIT — `.th`, `.td`, `.turn` nowrap; `.td` and `.value` at `clamp(10px, 3.2vw, 12.5px)`;
    - ⭐ TABS — CLAMP (`.tabValue`); BLEED (the dock's margin reads `--dock-bleed`, whose value is `.main`'s padding).
  - e2e `e2e/milestones.spec.ts` (7) — hermetic (`seedLoanAndGoto`, prices aborted, history stubbed), every assertion
    tagged; `expectFit` and `readPhone` check the switch exists first, so a missing one fails fast at a tag:
    - phone: FIT, ONCE — the switch table, no table, > 1 row; FIT on every view at 390 and 320 px: every header and figure
      on one line (a flag may wrap under its year), no two cells' text closer than 3 px, the table inside its card, no
      sideways scroll in the card or the page;
    - phone: SWITCH — > 1 view; NAME-ONCE (no switch button has a `title`); the first pressed on open; each button pressed
      alone, showing Year + its own columns, none in two views; VIEW-STAYS on Strategy and Ownership (a picked row keeps
      the last view);
    - phone: JUMP — one button a row on Strategy and Ownership; tap the first, Enter the last, Space the first, each
      moving the dock's `month N · X yr`; LIT, only that row, also while focused; Cycling's table holds no button;
    - computer (Z20): SAME — on ONE page, the table (1440 px; Ownership's at 900, its Horizon typed to 36 months — D7),
      then every view at 390, row for row: year, flags, turn, DIM and every column's text; PARTITION; FIT. On the 4-yr
      path, then at month 0 with the stress at its floor; turn, flagged and dimmed rows each > 0, on all three faces;
    - computer: EDGES — 767 the switch table + FIT, 768 and 1440 the table; Ownership 919 the table, 920 and 1440 the
      switch table; NO-SCROLL; ALIGN (R5);
    - TABS, BLEED — fresh phone contexts at 320 and 360 px, simple and full mode, Strategy's Flywheel: no tab value cut;
      BLEED x 0, the window's width; FIT on every view;
    - FULL — full mode at 320 px (Cycling's frame, 218 px), the probe seed, all three faces, the 4-yr path then a deep
      stress (flagged rows > 0), FIT on every view.
  - Red at (measured 4 Oct 2026, the 4-yr path's 5 Oct trough still a row):
    - MV1 Cycling's query always matches → W ONE-MARKUP cycling: the query · E ONCE, SWITCH (views), JUMP (rows), SAME
      (the switch table at 390), EDGES cycling 767, FULL; MV2 Strategy's switch table rendered over its table too → W
      ONE-MARKUP strategy: one switch table · E ONCE, SWITCH (the first view on open), JUMP and SAME (strict-mode
      violations: two tables, two switches), EDGES strategy 767, TABS, FULL;
    - MV3 Strategy's $ view without Equity → U PARTITION strategy · E PARTITION strategy 4-yr; MV4 Yours in two of
      Ownership's views → U PARTITION ownership · E SWITCH ownership: Yours in one view, PARTITION ownership 4-yr; MV5
      Strategy's Equity cell reads the debt → E SAME strategy 4-yr row 0: Equity;
    - MV6 Ownership's rows don't jump → E JUMP ownership: one button a row; MV7 Enter ignored → E JUMP strategy Enter;
    - MV8 the figures at a fixed 12.5 px → W FIT .value: the clamp · E FIT FULL cycling 4-yr Bitcoin: the table inside its
      card; MV9 Ownership's side column the table → U QUERIES · E EDGES ownership 920; MV10 the table from 640 → U QUERIES
      · E EDGES cycling 767;
    - MV11 the component imports the store → W LAYOUT-ONLY; MV12 `switchLabel || 'figures'` → W WORDLESS;
    - MV13 Strategy remounts the switch table on a pick (`key={monthIdx}`) → E VIEW-STAYS strategy; MV14 no
      `aria-pressed` → E SWITCH cycling: the first view on open; MV22 the switch opens on its last view → the same;
    - MV15 the turn's line dropped → E SAME cycling 4-yr row 0: turn — **dated**: from 5 Oct 2026 `row 2: turn` (rows 12,
      24, then the 3 Sep 2029 peak at 35; measured with the app's clock at 7 Oct); MV16 Cycling drops `post-liq` → E SAME
      cycling stress row 0: flags, FULL cycling: flagged rows (non-vacuous); MV17 Strategy's rows never dim → E SAME
      strategy stress row 0: dim; MV18 the year always to one decimal → U YEAR · E SAME cycling 4-yr row 1: year —
      **dated**: from 5 Oct 2026 `row 0: year`; MV19 Ownership's LTV view out of order → U ORDER ownership ltv;
    - MV20 `.on.on` single again → E LIT strategy Enter; MV21 `.td` may wrap → W FIT .td · E FIT FULL cycling stress
      Bitcoin: every header and figure on one line;
    - MV23 Ownership passes two of its views → W ONE-MARKUP ownership: its own views · E PARTITION ownership 4-yr; MV26
      Ownership imports Strategy's views under its own name → W ONE-MARKUP ownership: no other face's views · E PARTITION
      ownership 4-yr; MV27 the LTV view's name back to "Loan to value" → U LABEL-IN-NAME cycling ltv; MV28 the switch
      buttons' `title` back → E NAME-ONCE cycling;
    - MV24 the tab values at 12px → W CLAMP · E TABS simple 320; MV25 no bleed → W BLEED · E TABS full 320.
  - Every e2e runs on a fresh server, through an out-of-tree config: the repo's own, with `testDir` and the `webServer`
    cwd pointed at the repo, port 5174 and `reuseExistingServer: false` — a long-running server can serve a stale composed
    CSS module, and the owner's 5173 is never reused. The measurement harness (production builds, the fit sweep, the
    markup check against `c8d7a5b`) lives outside the tree: inside it, `npm run lint` fails on its node globals.
- **Policy v2 — the lenses: the futures** (spec `pbloc-spec-policy-v2-lenses-v1.md` v1.8 — MF1–MF60: Run 1's MF1–MF33,
  Run 2's MF34–MF56 and R16's MF57–MF60, MF7 in Run 2's form, MF32 / MF33 retired with W-1 / W-2 and MF49 with R16 —
  plus KILL300 and the O3-ORDER control; each an exact-once edit on a sandbox copy, run on the unit files and then the
  e2e with `--retries=0` on a fresh 5174 server, restored and md5-checked, red at its own tag. R16's run took the e2e
  for MF7, MF8, MF11, MF14, MF20, MF22, MF36, MF39, MF41 and KILL300):
  - `src/simulation/__tests__/futures.test.ts` (12, + the report):
    - SEEDED (DISTINCT) · PREFIX (count, months; ⭐ R13 `PREFIX: the faces' count` — `FUTURES_COUNT` is 1,000 or §9's
      300, nothing else) · ANCHOR · JUNK;
    - REGIMES and CALIBRATION (dip p50 / p10, worst) — they draw a fixed `FAMILY` of 1,000, never `FUTURES_COUNT` (D-3),
      so §9's cut moves no calibration target;
    - WALL pricePaths · QUANTILE · OUTCOME (⭐ Run 2 `seizedMonth`) · SEIZED (the premise: policy off, `liqMonth` null,
      the way-down test at month 2; ⭐ Run 2 the month — `off: the month`, `on: the month`, ⭐ `month 0` (a loan opening
      past 86% is seized at month 0, the month-end reading's), ⭐ `the earlier` (no cold reserve: the way-down test at 2,
      the month-end reading at 4)) · SUMMARY (COUNTS on / off / hold; ⭐ Run 2 `when` — seized at months 16, 2, 13 and
      12, out of order, and one never: 2 within the year, half by month 12; `when — odd`; `when — none`) · WALL
      monteCarlo;
    - `FUTURES_REPORT` — `describe.runIf`, skipped in the gate; F3's table and Run 2's two timing columns (within a year,
      half of the seizures by month):
      `FUTURES_REPORT=1 npx vitest run src/simulation/__tests__/futures.test.ts --reporter=verbose`.
  - `src/components/Almanac/__tests__/futuresFace.test.ts` (15) — a module-level, calling-through `vi.mock` spy on
    `priceFutures`:
    - RUN · SAME FUTURES (⭐ D-2 `REUSE` — a setting draws no futures, a new horizon draws once) · ANCHOR GRID;
    - SHARE · RANGE (HORIZON, ⭐ Run 2 `HORIZON words`, ⭐ `WHEN month` (December rolls the year), TITLE, ⭐ R12 `TIP: no
      count` — the ⓘ contains neither "1,000" nor the count — ⭐ R14 `TIP: not the four paths`) · FOUR (⭐ Run 2 the subs:
      `the middle`, `the cold middle`, `when`, `all early`, `none early`, `a year`, `none seized`, O-1 `none`) · CHANCE
      ALONE (⭐ R16 `twin`: 191 seized, 190 of them in the first year — the value "19.1%" over "19.0% within a year") ·
      LINE (running, and whole lines: on, off, never, all, off never, ⭐ `all early`, ⭐ `a year`, ⭐ `13 months`, ⭐ R16
      `twin` — "19.1% of them — 19.0% within the first year", ⭐ O-3 `close early` in R16's words — "19.4% of them —
      18.5% …", ⭐ `none early`; ⭐ W-4 `NAME` — no word futuresView builds says "future");
    - LATEST ONLY (a fake worker; ⭐ D-2 `content key` and `300 ms`, read off `useFutures`' source) · FALLBACK (a failed
      reply; no worker);
    - EVERY FACE (ONE RUN, INPUTS, LINE per face) · STRATEGY (after the tiles, before the lenses; ⭐ D-1 `the tip label`)
      · WORKER (the reply; the tsconfigs; the spawn) · LAYOUT-ONLY (imports, WORDLESS, TOKENS, CLAMP) · WALL.
  - `e2e/futures.spec.ts` (5; hermetic; it reads shapes and behaviour, never a figure, and the count as `[\d,]+`):
    READOUT (+ WORKER; OFF, with Run 2's ⭐ `OFF rows: when` and `OFF: why`; ON) · LINE (all four faces; NOT-CYCLE;
    Run 2's sentences, the WHEN clause required whenever some seize — O-2) · SAME · FIT (the ×10 seed, full mode,
    320 px) · FALLBACK.
  - Red first on `45c9049`'s source: both unit files fail to load (`'../pricePaths'`; `futuresRun`, by its absolute
    path under the spy); the e2e 5 of 5, at `READOUT: the readout` · `LINE cycling: one line` · `SAME first: the readout`
    · `FIT: the readout` · `FALLBACK worker: the readout`.
  - Run 2, red first on `0228baf`'s source (its three test files): the unit files load, and 7 `it`s are red at their
    first tag — `OUTCOME seizedMonth` · `SEIZED off: the month` · `SUMMARY: when — the premise` · `TITLE` ·
    `FOUR: the middle` · `CHANCE ALONE` · `LINE`; soft-asserted, 31 tags are red, and RANGE stops at `HORIZON words`
    (`0228baf` has no `horizonWords`); the e2e 5 of 5, at `READOUT: the readout` · `LINE cycling` ·
    `SAME first: the readout` · `FIT: the readout` · `FALLBACK worker: the readout`.
  - R16, red first (the patched test file on Run 2's futuresView): 2 `it`s red — CHANCE ALONE at `CHANCE ALONE: twin`,
    LINE at `LINE twin`; soft-asserted, `LINE close early` too.
  - W-5 (spec v1.10 — the coin subs read "where 8 of 10 simulations end · half end above x ₿", a no-break space
    before ₿), red first (the new test file on the old words): FOUR at `FOUR: the middle`; soft-asserted, `FOUR: none`
    and `FOUR: the cold middle` too. A plain space back before ₿ → `FOUR: the middle` (on phones the ₿ wrapped alone
    in 22 of 56 measured subs without it, 0 with).
  - Red at (U = futures.test.ts, W = futuresFace.test.ts, E = the e2e):
    - MF1 one generator for every future → U SEEDED (DISTINCT) · REGIMES · CALIBRATION; MF2 drawn only to the horizon →
      U PREFIX months; MF3 month 0 from the curve → U ANCHOR · JUNK; MF4 no shocks, MF5 troughs higher → U CALIBRATION
      dip p50; MF6 pricePaths imports the engine → U WALL pricePaths;
    - MF7 (Run 2's form — the seizure month from `liqMonth` alone) → U SEIZED off · SUMMARY: when — the premise; MF8
      `countsSeizures` always true → U COUNTS off · E READOUT (OFF rows), LINE (NOT-CYCLE readout); MF9 no interpolation
      → U QUANTILE; MF10 monteCarlo imports a belief → U WALL monteCarlo;
    - MF11 the cache keyed by nothing → W SAME FUTURES (+ RUN, LATEST ONLY) · E LINE ownership (Cycling's 60-month
      futures on its 24-month face: the policy can't apply, so the line reads policy-off); MF12 no anchor grid → W ANCHOR
      GRID; MF13 every share rounded → W SHARE · FOUR · LINE · CHANCE ALONE (Run 2: the seizure sub carries a share);
      MF14 the four rows whatever the policy → W CHANCE ALONE · E READOUT (OFF rows), LINE (NOT-CYCLE readout);
    - MF15 a replaced request never settles → W LATEST ONLY (timeout); MF16 a failed reply settles null → W FALLBACK
      failed reply; MF17 no worker settles null → W FALLBACK no worker · E FALLBACK; MF18 the worker never spawns → E
      READOUT (WORKER);
    - MF19 the readout only in the Flywheel lens → E 5 of 5; MF20 Cycling passes no line → W LINE CyclingFace · E LINE
      cycling; MF21 Decision on the raw anchor → W INPUTS DecisionFace; MF22 the line for another strategy too → E LINE
      (NOT-CYCLE: no line); MF23 the card writes a word → W WORDLESS; MF24 `Math.random` → U SEEDED · PREFIX · W RUN,
      SAME FUTURES · E SAME, FALLBACK; MF25 the values a fixed 17 px → W CLAMP · E FIT;
    - MF26 the cache keyed by the inputs too → W SAME FUTURES: REUSE; MF27 the hook keyed by the job's identity → W
      LATEST ONLY: content key; MF28 no debounce → W LATEST ONLY: 300 ms; MF29 the ⓘ label written in the face → W
      STRATEGY: the tip label; MF30 "1,000" back in the ⓘ → W TIP: no count; MF31 a count of 100 → U PREFIX: the faces'
      count; MF32 and MF33 retired with W-1 and W-2 (Run 2), and MF49 with R16 (one decision now serves the line and
      the readout, so "all" can't differ between them).
    - Run 2 (MF37, MF40, MF42, MF52 and MF55 re-anchored in `seizedShares` since R16): MF34 the first year as `< 12` →
      U SUMMARY: when; MF35 the upper median → U SUMMARY: when; MF36 the month label a month late → W WHEN month ·
      FOUR: when · CHANCE ALONE · LINE; MF37 the year guard removed ("within the first year" at a year) → W FOUR: a
      year · LINE a year; MF38 "futures" in a shown word → W NAME; MF39 the line drops WHEN → W LINE · E OFF line,
      LINE cycling (O-2); MF40 "all" removed → W FOUR: all early · LINE all; MF41 the start not handed through → W RUN
      · SAME FUTURES · E OFF rows: when, LINE cycling;
    - Run 2's D-3 — each passed the prototype's whole set, unit and e2e: MF42 the year guard past 12 months → W LINE
      13 months · CHANCE ALONE: twin; MF43 `monthYear`'s year off at December → W WHEN month · CHANCE ALONE: twin ·
      LINE twin (the twins' Dec 2026); MF44 the months unsorted → U SUMMARY: when; MF45 the lower median as
      `floor(n / 2) − 1` → U SUMMARY: when — odd; MF46 the first year as `<= 13` → U SUMMARY: when; MF47 a truthy filter
      drops month 0 → U SEIZED: month 0; MF48 the later of the two tests → U SEIZED: the earlier; MF50 "of the futures"
      in the bare seizure sub → W FOUR: none seized · NAME; MF51 the cold sub from the coins you own → W FOUR: none
      (O-1's pin comes first in the `it`; soft-asserted, FOUR: the cold middle is red too); MF52 "none within the first
      year" dropped → W FOUR: none early · LINE none early; MF53 the way-down test alone → U SEIZED: month 0;
    - Run 2's options and R14: MF54 a "none" range names its middle (O-1) → W FOUR: none; MF55 O-3 and R16 off, the
      alike pair as it prints → W CHANCE ALONE: twin · LINE twin (it was LINE close early before R16); MF56 v1.4's tip
      phrase back (R14) → W TIP: not the four paths.
    - R16: MF57 the total left whole (Run 2's words) → W CHANCE ALONE: twin · LINE twin; MF58 the readout's value from
      `shareText` → W CHANCE ALONE: twin; MF59 the line's total from `shareText` → W LINE twin; MF60 the first year's
      decimal dropped → W CHANCE ALONE: twin · LINE twin; O3-ORDER, the control (the decimal rule decided before "all")
      → W FOUR: all early · LINE all.
  - Green where expected: MF7 and MF36 at the e2e (it reads shapes, not figures); MF18, MF19 and MF22 at the unit (the
    e2e sees them); MF31 at the e2e (it reads the count as `[\d,]+`). **KILL300** (`FUTURES_COUNT = 300` — §9's cut) is
    green on the unit files and the e2e: the cut is one constant, and every word that shows the count follows it.
- **Power Law chart polish** (spec `pbloc-spec-powerlaw-polish-v1`, P1–P11; every ⭐ red under its named mutation,
  every file restored and hash-checked):
  - `src/utils/__tests__/fmtTooltipUsd.test.ts` — ⭐ never "$0" for a positive price (red with `fmtUSD` for every
    value: "$0" at $0.04; red without the sub-cent branch); ⭐ a log-spaced sweep from 1e-15 to 1e7: nothing reads as
    zero, nothing prints in exponent notation (red with `String(v)` below a cent).
  - `src/components/PowerLaw/__tests__/powerLawView.test.ts`:
    - ⭐ `PL_SERIES` — the `PL_BAND_LABEL` names plus "History", D1's tokens, all distinct, only Resistance dashed (red
      on "Fair Value", on History taking Fair's colour, on a dashed Support);
    - ⭐ the tooltip head is UTC (red with local getters: "Dec 2026" for 1 Jan 2027);
    - ⭐ `vite.config` pins the forks pool;
    - ⭐ the rows: order, > 0 only, priced through `fmtTooltipUsd` (red dropping the filter, or with `fmtUSD`);
    - ⭐ `historyDrawn` / `legendEntries` (red at `>= 1`).
    - ⚠ **The suite's first TZ pin:** `vi.stubEnv('TZ', 'Pacific/Honolulu')` (UTC−10, no DST) BEFORE any Date is
      made, restored in `afterAll`. In a UTC container local time IS UTC, so without it the local-getters mutation
      would pass vacuously. The pin only takes effect in a child process, so `vite.config.ts` pins `pool: 'forks'`
      (vitest's default, made explicit). Under `--pool=threads` the premise — `new Date(Date.UTC(2027, 0, 1))
      .getFullYear() === 2026` — fails loudly rather than vacuously.
  - `src/components/PowerLaw/__tests__/powerLawWiring.test.ts` (source-reading, 12 checks since the Power Law face — its
    files are read LAZILY, '' while absent, and every face check opens with a positive anchor, so a missing file is red
    at its own assertion and can't pass a negative check):
    - no hex in any PowerLaw source file (the list names `PowerLawChart.tsx`, `PowerLawFace.tsx` and
      `PowerLawFace.module.css`);
    - the `useId` gradient;
    - the grid, plus the history `<Area>` with `isAnimationActive={false}` (P2);
    - Today as one timestamp per mount;
    - the CSS-sized box: comments stripped, ≥ 2 `--pl-*` values, every one a length, `height: var(--pl-plot)`, and no
      `--pl-toolbar` (P8 — red on a unitless `--pl-plot: 360`, and with `--pl-toolbar` back: Z18 moved the toolbar to
      the title row, so a term that was always 0px went);
    - ONE tooltip price formatter in both tooltips;
    - the swatches through `legendEntries(`, with the FACE rendering none (its code, comments stripped) and the chart
      only once loaded — on ONE error test, `error !== null` / `error === null` (red with the chart branch back on
      `!error`: an empty error string rendered the error box AND the chart);
    - one tick colour on both zoom charts (P6);
    - the face's copy comes from powerLawView (replaces the old sidebar check, D6): `todayTiles(`, `modelLines()`,
      `{PL_FACE_TITLE}`, `{PL_FRAMING}`, `{PL_DISCLAIMER.lead}` / `.body`, `style={{ color: t.color }}`, and the chart's
      `{PL_CHART_TITLE}`; no `$`+digit and no band name in the face's code (W6); D1's order in PowerLawFace's render
      (E1); `useState(() => new Date())` for today;
    - ONE layout — `PowerLawFace.module.css` is exactly the twelve compose-only rules (W4);
    - both surfaces bare — the Almanac branch `<PowerLawFace />`, AppShell's `? null` inside `<aside>` and
      `? <PowerLawFace />` inside `<main>`, both `[data-active-tab="powerlaw"]` rules, and the four old files gone
      (W1–W3);
    - no block-height fetch — no `useMempoolData` / `mempool` / `useChainTip` / `fetch(` in the face (W5),
      `useMempoolData.ts` gone, the face's hooks exactly `useLivePrice` + `usePowerLawData` (BL64; `useBtcPrice` before), `useLivePrice(` only in
      TodayTiles, and `export const PowerLawChart = memo(function PowerLawChart(` (R2 — red with the memo dropped).
  - `src/styles/__tests__/composedOverrides.test.ts` — ⭐ ONE source-reading `it`, and it IS the audit (P9–P11).
    - **What it checks.** For every composing rule in every `*.module.css` under `src/`, no single-class rule of the
      composing class declares a property the composed class sets. Media queries are included, and the composed
      class's own `composes:` is followed.
    - **Shorthand-aware.** Two declarations clash when the longhands they set intersect, so `border` covers
      `border-color`.
    - **Non-vacuous.** A control pair must clash (`border` against `border-color`, with `border-radius` against
      `border` as the negative), and the five doubled overrides must be found (PowerLawMain's went with its file, spec
      pbloc-spec-powerlaw-face-v1):
      - MiningMain and ConverterMain `.main.main`;
      - DecisionFace `.chartBox.chartBox` and `.moveCard.moveCard`;
      - PowerLawChart `.chartBox.chartBox`.

      It also finds a sixth, PowerLawChart `.chartEmpty.chartEmpty`, which is correct.
    - **Red when:**
      - `max-width` goes back beside `composes:` (MiningMain's `.main.main` → `.main` — C1);
      - `height` goes back beside `composes:` (DecisionFace);
      - MiningMain's `.main.main` is deleted;
      - ConverterMain's is un-doubled;
      - `.moveCard`'s `border-color` goes back beside `composes:`.
- **Sats face — the rates under the converter** (spec `pbloc-spec-sats-rates-v1`; every ⭐ red under its named mutation,
  at its own test or tagged assertion, every file restored and hash-checked):
  - `src/components/Converter/__tests__/converterView.test.ts`:
    - ⭐ `rateRows(82_000)`: the nine rows exact, with no unit words, covering fmtUsdLocal's three bands (V3: the unit
      words back → red);
    - ⭐ S4: at 0, −1, NaN and ∞ every dollar cell is "—" (V1: the guard dropped; V2: `>= 0`; V2b: `Number.isFinite`
      dropped → "$∞"). The sats and bitcoin cells are compared with the priced rows, never with literals, so V3 turns
      only the first test red.
  - `src/components/Converter/__tests__/converterWiring.test.ts` (source-reading, 3 checks):
    - ⭐ ConverterSidebar renders no table, no store setter and no table styles, and keeps its four headers (W1: the
      old block pasted back);
    - ⭐ S2: `fillFromRate` calls the fields' own updates; the store setters appear once each, inside those updates;
      the row — sliced, since ConverterField has an Enter handler of its own — has the click and Enter / Space (W2: the
      row on the store setters; W3: `onKeyDown` dropped);
    - ⭐ the `<section>` prints `rateRows`' text — no price, `SATS_PER_BTC`, `fmtUsdLocal(`, `toFixed(` or
      `toLocaleString(` inside it — after the converter card, and neither component defines the unit or the formatter
      (W4: a dollar cell back on inline maths).
  - e2e (`navigation.spec.ts`, "Sats face") — every assertion is tagged, and each mutation, run with `--retries=0`, is
    red at its own tag:

    | Tag | Mutation |
    |---|---|
    | S1 | E2: `<ConverterMain />` wrapped in a `.facePanel` div |
    | S2 | E1: the row back on the store setters (the fields stay "0") |
    | KEY | E5: `tabIndex` dropped |
    | D2 | E4: the inset class removed (x = 0) |
    | D1@390 | E3: the unit words back |
    | D1@375 | E6: the ≤480px rule back to 13px / 12px |
    | SCROLL@350 | E7: the sidebar's three min-widths back (340 in 316) |
- **InfoTip fit** (spec `pbloc-spec-infotip-fit-v1`, v1.1; every ⭐ red under its named mutation, at its own test or
  tagged assertion, every file restored and md5-checked):
  - `src/components/ui/__tests__/infoTipModel.test.ts` (26):
    - ⭐ `tipShift` (14) — the rows, at 390 unless noted:
      - fits ⇒ 0;
      - off the left, and in the left gutter ⇒ right to 16;
      - off the right, and in the right gutter ⇒ left to width − 16;
      - exactly on both gutters ⇒ 0;
      - too wide ⇒ the left edge pinned (20..400 → −4);
      - six non-finite rows, each non-zero without the guard;
      - the spec's measured panels (129..481 at 390 → −107; 129..472 at 375 → −113).

      The mutations:
      - T1: the left branch dropped;
      - T2: the right branch dropped;
      - T3: gutter 0;
      - T4: gutter 17;
      - T5: the screen edge compared instead of the gutter — only the two in-gutter rows catch it;
      - T6: too wide pins the right;
      - T7: the guard dropped;
      - T8: the too-wide check dropped.
    - ⚠ `<` → `<=` on any of the three comparisons is an EQUIVALENT mutant. The shift is continuous at each gutter, so
      no row can catch it. It was run once and stayed green, as expected.
    - ⭐ `nextTipState` (12) — all 12 transitions. The mutations:
      - R1: a press toggles a hover-opened tip shut;
      - R2: leaving closes a pinned tip;
      - R3: hover demotes a pinned tip;
      - R4: a second press keeps it;
      - R5: dismiss spares a pinned tip;
      - R6: a first press only hovers.
  - `src/components/ui/__tests__/infoTipWiring.test.ts` (source-reading, 8 checks, comments stripped first):
    - the model imports nothing;
    - the `useLayoutEffect` places the panel through `tipShift(`, with `getBoundingClientRect()` and
      `documentElement.clientWidth`, and adds and removes a `resize` listener;
    - no React hover props;
    - native `pointerenter` / `pointerleave`, each `send('hover…')` gated on `pointerType === 'mouse'`;
    - `useReducer(nextTipState`, the click sends `'press'`, and nothing toggles;
    - the CSS: no 480px rule, `left: -8px`, the max-width tied to `2 × TIP_GUTTER_PX`, `transition-property: none`;
    - unchanged: unmount when closed, Escape, the outside pointerdown, the aria attributes.

    The mutations:
    - W1: `onMouseEnter` back;
    - W2: a gate dropped;
    - W3: the resize listener dropped;
    - W4: `window.innerWidth`;
    - W5: the 480 rule back;
    - W6: the transition guard dropped;
    - W7: the click back to a toggle.
  - e2e (`navigation.spec.ts`, "InfoTip") — every assertion is tagged, and each mutation, run with `--retries=0`, is
    red at its own tag. The red-first run puts HEAD's InfoTip under the new test. The rects in the table are what each
    run measured.

    | Tag | Mutation |
    |---|---|
    | TAP | HEAD (I3): one tap leaves it shut |
    | FIT@390 | E1: `tipShift` → 0 (129..481 at 390) |
    | FIT@375 | E2: the resize listener dropped (22..365 at 375); E3: `transition-property` dropped (123..466 at 375 — F3) |
    | COMPAT-MOUSE | E4: `onMouseEnter` / `onMouseLeave` back |
    | COMPAT-TOUCH | E5: the hover-in gate dropped |
    | CLICK-KEEPS | E6: a press on a hover-opened tip toggles it shut |
    | AWAY-KEEPS | E7: leaving closes a pinned tip |
    | ESCAPE | E8: Escape no longer closes |
- **The sheet-entry race** (spec `pbloc-spec-e2e-sheet-race-v1`, v1.4; tests and docs only. Every count is from
  `--retries=0` on this Mac, and every mutation was restored and md5-checked — see § Build & Deploy → E2E):
  - e2e (`eventSheet.spec.ts`, "the sheet openers") — one test per opener: `openConsentSheet`, `openEventSheet`,
    `openEventSheetEdit`. Its `beforeEach` aborts the app's own font files (R6; self-hosted since 5e — `APP_FONT_FILES`, the dev server's URLs
    and a build's alike), then slows the slide to 1 s with an
    author `!important` on `[data-testid="draggable-sheet"]`. Each test reads the box top the instant the opener returns,
    then again 1.2 s later:
    - PREMISE: the sheet's inline transform is `translateY(0px)` (the CSSOM adds the unit, R5). The test id sits on the
      element the entry slides, so the helper and AT-REST measure the right box; on a wrapper both would pass vacuously;
    - ⭐ AT-REST: the two tops are equal.
  - **Red first** — the openers as they were at `5cb35a6`:
    - the natural race: consent ×20 → 5 failed, every one at `toHaveCount(0)` (the drag ran below the screen);
      eventSheet ×20 → 0 failed (180 passed · 40 skipped);
    - AT-REST ×5 → 15 of 15 red, PREMISE passing. At return vs settled: consent 779–783 vs 459.75, add 712–756 vs
      301.75, edit 786–806 vs 608.25.
  - **After the fix:** AT-REST ×5 → 15 passed; consent ×20 → 20 passed; eventSheet ×20 → 240 passed · 40 skipped.
  - **Mutations:**

    | # | Mutation | Result |
    |---|---|---|
    | M1 | `return;` as the helper's first statement | AT-REST ×5 → 15 of 15 red (at return 710–844); consent ×20 → 11 failed, every one at `toHaveCount(0)`; eventSheet ×20 → 60 failed, all at AT-REST (20 per opener), and its other tests 180 passed · 40 skipped |
    | M2 | the edit opener's call dropped | AT-REST ×3 → only `openEventSheetEdit` red (3 of 9) |
    | M3 | the add opener's call dropped | AT-REST ×3 → only `openEventSheet` red (3 of 9) |
    | M4 | the consent opener's call dropped | AT-REST ×3 → only `openConsentSheet` red (3 of 9) |

    The natural race is consent's alone on this Mac: under M1 the four box-reading eventSheet tests still passed 80 of
    80, so AT-REST is what turns a lost wait red everywhere.
- **The Power Law face** (spec `pbloc-spec-powerlaw-face-v1`, v1.1; every ⭐ red under its named mutation, at its own test
  or tag, every file restored and hash-checked; the e2e with `--retries=0` on a fresh server):
  - `powerLaw.test.ts` — ⭐ `plDateAtPrice` over 3 bands × 71 log-spaced levels ($1–$10M): a UTC midnight, `≥ usd` that
    day, `< usd` the day before; ⭐ the face's two projections (2028-02-29, 2032-11-24). U1 `ceil` → `floor`, U2 `days + 1`
    and U3 every band through fair's A turn both red.
  - `powerLawView.test.ts`:
    - ⭐ today's tiles with a price — keys, labels, `$50,000 · −50.0% · $200,000 · $100,000 · $40,000`, colours, "live"
      (V1 Resistance `--red`; V2 an ASCII hyphen);
    - ⭐ vs Fair — 150k `+50.0%` green "above"; 100k `0.0%` green "above"; 99,990 `0.0%` red "below" (the colour follows the
      true side); 99,900 `−0.1%` (V2; V3 `above = dev > 0`);
    - ⭐ no live price (null, 0, −1, NaN, ∞) — "—", "no live price yet", vs Fair dropped, never NaN (V4 the guard dropped);
    - ⭐ the band subs from the constants (V5 a typed "2.1× fair");
    - ⭐ modelLines — under the Honolulu TZ pin: the formula, "(3 Jan 2009)", the projections line exactly, and
      `fmtMonthYear` in UTC (premise: 1 Nov 2032 UTC is 31 Oct locally) (V7; V8; local getters → "Oct 2032");
    - ⭐ derived, never typed — a source read of modelLines' body: `plDateAtPrice(` twice, `fmtCoef(PL_A_FAIR)`, no
      Mon-YYYY literal, no `~20xx` or `20xx–20xx` (V6 a typed "Nov 2032" — the rendered text alone stays green; V7);
    - ⭐ fmtCoef — `1.16 × 10⁻¹⁷`, `4.2 × 10⁻¹⁸`, `2.4 × 10⁻¹⁷`, `1 × 10⁵`, and the carry `9.999e-18 → 1 × 10⁻¹⁷` (V8; the
      carry dropped → "10 × 10⁻¹⁸").
  - powerLawWiring (12 checks — above): W1–W3 at "both surfaces bare"; W4 at ONE layout and the composedOverrides audit;
    W5 at "no block-height fetch"; W6 at the copy check; the memo dropped (R2) and `useLivePrice()` (BL64; `useBtcPrice()` before) called in
    PowerLawFace (Δ1) at "no block-height fetch"; the tiles above the chart (E1) at the copy check's D1 order too.
  - composedOverrides: C1 (MiningMain's `.main.main` → `.main`) is red at the audit's clashes.
  - **Red first** (the tests on d521cd1's code): 15 red — powerLaw 2 and powerLawView 7 ("not a function", except the
    source read, at its body anchor), powerLawWiring 6 (checks 1, 7, 9–12; 2–6 and 8 green); composedOverrides green;
    the rewritten e2e at IN VIEW (1,190.5 > 844), the 360px test at SIDEBAR full.
  - e2e (§ Build & Deploy → E2E): E1 the tiles above the chart → IN VIEW (880.2 > 844); E2 a head line that appears
    with the price → PRICE (310.5 → 333.25); E3 a mempool fetch in the face → OFFLINE (two requests — Strict Mode);
    E4 the long title back → TITLE (390) and ROW almanac 47.25 (360); E5 the full-mode hide dropped → SIDEBAR full;
    R1's probe (a 300px spacer above the chart card and the body scrolled 300 at open) → TOP (300); the title row at
    30px (Z22) → ROW almanac loading (30), the 390 test green.
- **5a — the plan log's size** (spec `pbloc-spec-plan-log-size-v1` v1.1 — § Phase 4 → 5a; 4 new test files, no existing
  test changed; the suite 2,494 → 2,516, 152 → 155 files; e2e 66 → 67; 19 mutations, MB1–MB19, each an exact-once edit run
  on its test files with `--reporter=verbose` — the e2e too for MB1, MB10, MB11 — red at its tag, the file restored from a
  saved copy and sha-checked, the tree's digest unchanged):
  - `src/lib/planEvents/__tests__/planLogSize.test.ts` (13, pure) — ⭐ BURST (a 173-notch drag → its last notch; the edits
    before and after stay) · ⭐ BURST edge (exactly the window is a burst, +1 ms two edits) · ⭐ BURST per field · ⭐ BURST
    device-blind · ⭐ BURST pairs · ⭐ BURST ties · 90 DAYS · ⭐ BUDGET (the payload fits, oldest first, every latest kept, no
    tighter than needed) · ⭐ BUDGET latest-only · BUDGET untouched (+ premise) · ⭐ BUDGET wrapper (250 edits padded to
    32,760 B as a bare log — 32,771 B as the payload — lose exactly their oldest edit: the deterministic catch for MB19) ·
    ⭐ FOLD-SAFE (1,500 seeded logs against an independent oracle — the fold, every latest, idempotence, only the rules, the
    budget, oldest first; non-vacuous) · ⭐ CONVERGE (200 seeded three-device histories: no step moves a fold; they settle
    within 6 rounds on one log). Both sweeps carry an explicit 60 s timeout, as cyclingSim's sweeps do: a few seconds
    alone, they ran past vitest's 5 s default in a loaded full suite (FOLD-SAFE 18.5 s, CONVERGE 8–9 s, on the build's Mac).
  - `src/store/__tests__/planLogEmit.test.ts` (6, the REAL store, fake timers) — ⭐ EMIT drag (173 notches → ONE income event,
    the last value, in the fold and the scalar) · ⭐ EMIT pause (a 5-second rest is one burst) · ⭐ EMIT history (15 s apart →
    two; the ts advances) · ⭐ EMIT pairs · ⭐ EMIT other fields · ⭐ PUBLISH (a log from an older build — a 78,730 B payload —
    goes out inside the budget, the fold unchanged, the oldest history trimmed; the stub signer has no nip44, so the
    publish compacts, persists, then fails network-free).
  - `src/lib/nostr/__tests__/payloadSize.test.ts` (3) — ⭐ PADDING (nostr-tools' own NIP-44: 40,960 → 40,960, 40,961 →
    49,152; the budget pads to itself) · ⭐ TINT · ⭐ DEVPANEL (source-reading).
  - `e2e/planLogSize.spec.ts` (1) — DRAG: a 1-second drag of Living's Monthly Income slider leaves one income event in the
    persisted log, at the slider's value, under 2,000 B (INCOME slider · DRAG moved the slider · DRAG one event · DRAG the
    slider's value · DRAG log size).
  - Red-first (a plain export of bd9c31a outside the repo, never `-t`): A, the tests alone — 17 red, 2 green (90 DAYS, EMIT
    history), `payloadSize.test.ts` can't load; B, + the two constants on main's rules and `payloadSize.ts` — 16 red, 6
    green (90 DAYS, BUDGET untouched, CONVERGE, EMIT history, PADDING, TINT), BUDGET wrapper red at "fits" (32,771), PUBLISH
    at "inside the budget" (78,730); the e2e on main's code red at DRAG one event (61).
  - The mutations, red at: MB1 (the burst rule off) → every BURST, FOLD-SAFE only the rules, EMIT drag / pause / pairs /
    other fields, PUBLISH the drag, e2e DRAG one event (61) · MB2 (`>=`) → BURST edge W, FOLD-SAFE only the rules · MB3 (the
    walk forward) → 16: `planEvents.test`'s 3 compaction tests and all 13 here · MB4 (keyed by device too) → BURST
    device-blind, FOLD-SAFE only the rules · MB5 (no 90 days) → 2 `planEvents.test` compaction tests, 90 DAYS, FOLD-SAFE only
    the rules · MB6 (no budget) → BUDGET fits (70,512), BUDGET latest-only, BUDGET wrapper fits (32,771), FOLD-SAFE budget,
    PUBLISH inside the budget (60,608) · MB7 (newest first) → BUDGET trimmed some, BUDGET wrapper trims the oldest, FOLD-SAFE
    oldest first, PUBLISH oldest first · MB8 (a latest trimmable) → BUDGET latest-only · MB9 (no commas) → BUDGET fits
    (33,268), BUDGET wrapper fits (32,771), FOLD-SAFE idempotent, PUBLISH inside the budget (33,347) · MB10 (the emit appends
    raw) → EMIT drag, pause, pairs, other fields, e2e (61) · MB11 (compact before appending) → the same EMITs (2 events), e2e
    (2) · MB12 (the publish sends raw) → PUBLISH inside the budget (78,730) · MB13 → TINT near · MB14 (step 49,152) →
    PADDING at the step · MB15 → DEVPANEL tint · MB16 → DEVPANEL log size · MB17 (1 s) → EMIT pause, BURST device-blind ·
    MB18 (60 s) → EMIT history, BUDGET wrapper trims the oldest (its edits are a minute apart — one burst) · MB19 (no
    wrapper — the prototype's first version) → BUDGET wrapper fits (32,771), FOLD-SAFE budget (#160).
- **5b — the journal's size** (spec `pbloc-spec-journal-pages-v1` v1.1 — § Phase 4 → 5b; 5 new test files, 2 changed
  assertions; the suite 2,516 → 2,555, 155 → 160 files; e2e unchanged; 26 mutations, MS1–MS26, each an exact-once edit run
  against the five 5b files plus `sync.test` and `liveSync.test` with `--reporter=verbose`, red at its tag, the file
  restored and md5-checked, the tree's digest unchanged):
  - `src/lib/nostr/__tests__/journalPages.test.ts` (17, pure) — LAYOUT · ⭐ DETERMINISTIC · ⭐ DETERMINISTIC TIES · ⭐ SPLIT ·
    ⭐ SPLIT tight · COMMAS (300 items of 327 B: 99 a page, never the 100th) · OVERSIZE · ⭐ CANONICAL · BUILD · SIZES · V1 ·
    MANIFEST and PAGE · ⭐ UNION · ⭐ UNION ≡ FOLD · AGED (2,000 random sets of parts; a tombstone past the TTL keeps an older
    copy deleted, as one merge did before 5b) · ⭐ FETCH · PUBLISH · ⭐ LISTING · ⭐ TARGET.
  - `src/lib/nostr/__tests__/journalSync.test.ts` (17; one device, the real modules over mocked relays and store) — ⭐ LAZY ·
    ⭐ MIGRATE · ORDER · ⭐ FULL · PARTIAL · ⭐ MISSING-HELD · RETRY · REPUBLISH · ⭐ CARRY · ⭐ TORN · RESUME · ⭐ GUARD ·
    NO-RECONNECT · WARN · PRUNE · ⭐ STUB · FULL AGAIN · ⭐ PRE-PULL · PRE-PULL-DIRTY · PRE-PULL-TOO-LARGE ·
    ⭐ WRITE-DURING-PUBLISH · DIRTY-KEPT · ⭐ SKEW · FLOOR · ⭐ WRITE-DURING-PULL · MID-PULL · ⭐ DECRYPT · TOMBSTONES ·
    ⭐ LIVE · ECHO-SKIP · LIVE-PULL · ⭐ RECONNECT · SIZE-NOT-SIGNER.
  - `src/lib/nostr/__tests__/journalSweep.test.ts` (1) — ⭐ SWEEP, the kill criterion: per seed, 2–4 devices on one key,
    each on its own module instances, some on the pre-5b app; clocks up to 10 s off; two relays, one always a stock strfry
    (an event past 65,536 B, measured as NIP-44 would send it, is refused); 120 random steps (writes, bursts, re-dated
    edits, deletes, re-logs, syncs, live pulls, a write during a pull, injected relay failures, dropped pages,
    relaunches, updates). After every step, on every device: no id or month twice, nothing lost without a newer
    tombstone, nothing deleted back. At the end every device holds exactly the oracle's journal, and a new device
    signed in gets all of it from the relays. Non-vacuous: 17 counters must be above zero. 40 seeds in the suite;
    `SWEEP_FROM` / `SWEEP_SEEDS` (the first and the LAST seed) and `SWEEP_TOTALS` for longer runs — 1–250 and 251–500
    passed in 79 s each on the build's Mac, their totals equal to the spec's (the test's timeout is 600 s).
  - `src/lib/nostr/__tests__/relayLimits.test.ts` (3) — ⭐ NIP44-LEN (against nostr-tools' real NIP-44: 40,960 → 54,704,
    40,961 → 65,628) · ⭐ PROBE · NIP-11.
  - `src/components/Settings/__tests__/syncTooLargeNotice.test.tsx` (1; `renderToStaticMarkup`, no DOM) — ⭐ WARN.
  - Changed: `sync.test.ts` — "4e/5b: the pull asks for records, the journal manifest, plan-events and prefs only";
    `liveSync.test.ts` — "LIVE four".
  - Red-first (a plain export of a494e97 outside the repo; the new modules and tests on main's sync code): 20 red, 42
    green of 62 — all 17 of `journalSync`, the sweep (`pullJournalNow is not a function`), LIVE four and the pull's d-tag
    pin.
  - The sweep found two defects in the prototype's first versions: a write made while a pull waited for pages was lost
    (WRITE-DURING-PULL; MS1 puts it back) and a device whose clock ran behind never converged (SKEW, seed 420; MS24).
  - The mutations, red at: MS1 (merge the journal read before the fetch) → SWEEP at the step (seed 1 step 53, "month 10
    LOST on d3"), MID-PULL · MS2 (the manifest without its tombstones) → BUILD, SWEEP (seed 1 doesn't converge) · MS3
    (fetch only the months held) → FETCH, CARRY, WRITE-DURING-PULL, DECRYPT, SWEEP (seed 1) · MS4 (no full check) → FULL,
    RETRY, SWEEP (seed 2: a new device can't get the whole journal) · MS5 (no carry) → CARRY, SWEEP non-vacuity (carried)
    · MS6 (the manifest, every page from this device, goes out before the pages) → ORDER, TORN, STUB, PRE-PULL, SKEW,
    SWEEP non-vacuity (tornRuns) · MS7 (this device's listing) → CARRY, GUARD · MS8 (every page failure a size refusal) →
    TORN, RECONNECT, SWEEP non-vacuity (tornRuns) · MS9 (the guard off) → GUARD (41,098 B reached the signer), RECONNECT,
    WARN · MS10 (no prune) → PRUNE · MS11 (no stub) → TARGET, STUB, SWEEP non-vacuity (stubWrites) · MS12 (records:v1 alone
    always behind) → LAZY, ORDER, PRE-PULL, `sync.test` IGNORED and "identical" · MS13 (the pre-pull publish clears dirty)
    → PRE-PULL-DIRTY, SWEEP non-vacuity (v1Refused — a reshuffled history) · MS14 (dirty cleared after every publish) →
    DIRTY-KEPT · MS15 (no echo skip) → ECHO-SKIP · MS16 (a size refusal a failure in syncNow) → SIZE-NOT-SIGNER · MS17 (no
    retry) → RETRY · MS18 (plain JSON.stringify) → CANONICAL · MS19 (the pull ignores records:v1) → ORDER, six `sync.test`
    records cases · MS20 (no commas) → COMMAS (100 a page) · MS21 (an endless budget) → COMMAS (300 on one page),
    OVERSIZE (a crash), SWEEP (seed 1) · MS22 (a missing page kept as held) → REPUBLISH, CARRY, SWEEP (seed 2) · MS23
    (NIP-44's chunk at a quarter) → NIP44-LEN (32,769 B), PROBE · MS24 (no floor) → SKEW FLOOR · MS25 (the union's tie
    to the later part) → UNION ≡ FOLD (parts #7) · MS26 (the union applies its own tombstones) → UNION, AGED.
- **5d — a buy's dollars** (spec `pbloc-spec-buy-dollars-v1` v1.1 — § Phase 4 → 5d; 1 new unit file, 5 changed — four
  sheet fixtures gain `buyUsd: null`, three of them nothing else; the suite 2,610 → 2,638, 165 → 166 files; a new e2e
  spec, 3 tests; 33 mutations, MD1–MD33, each an exact-once edit run against its unit files and, where marked, the e2e
  spec (`--retries=0`), red at its tag, the file restored and md5-checked):
  - `src/store/__tests__/buyDollarsStore.test.ts` (21, the REAL store) — ⭐ SIGNOFF (dollars-only keeps · figures kept
    — a sign-off's own $2,500 for $3,000 drawn, a $210 minimum for $200, an NDP · btc reopens · date reopens · unsigned
    stays unsigned · legacy · manual month · lagging entry — a newer event · — BTC bought · — the balances stay · rule)
    · ⭐ ANCHOR other edits (a reading edited $5,000 → $5,500 moves the balance) · ⭐ KILL2 nothing else moves ×9 (the
    whole store before and after, a deep copy: an unsigned month; a signed month; a pledged buy with a Coinbase loan and
    a cold move; a buy with no dollars yet; a sign-off's own figures; the review's rounded seeds; a hand-entered Strike
    collateral; balances typed in Settings on the day of a reading; two signed months).
  - `src/components/Daily/__tests__/eventSheet.test.ts` — the 5d block (7): ⭐ DOLLARS typed · guess · cents · pledge ·
    edit kept · old figure · implied; `FULL` gains `buyUsd: null`.
  - `src/components/Daily/__tests__/dailyView.test.ts` — ⭐ ROW buy dollars ("₿ 0.0125 · $1,000.00", tagged "CENTS a logged buy's dollars"; was "(~$1,000.00)").
  - Fixtures only (`buyUsd: null` in each `SheetState`): `eventSheetCold.test.ts`, `cbDebtSheet.test.ts`,
    `dailyModeStore.test.ts`.
  - `e2e/buyDollars.spec.ts` (3; a manual $100,000 price, so the guess is exact) — ⭐ E DOLLARS add (E DOLLARS tap
    premise — $0.00 before any bitcoin · — no hint before a guess · E DOLLARS tap — the guess still comes · E DOLLARS
    gate — premise · — no dollars, no save · — dollars typed, save on) · ⭐ E DOLLARS edit (E DOLLARS edit gate — no
    dollars, no save · — dollars back, save on) · ⭐ E SIGNOFF (premise — the seeded sign-off · premise — the dollars
    field · figures kept · re-rolled).
  - Red-first (a plain export of `a68c494` with only the 7 test and e2e files): vitest 21 red (16 by an AssertionError, 5
    by a TypeError), 2,617 passed, 6 skipped, every file loading; the full e2e (`--retries=0`) 3 red, 71 passed, 2
    skipped. The mutations: the spec's §6.3 and Appendix P.
- **5c — the plan-load guard** (spec `pbloc-spec-plan-load-guard-v1` v1.1 — § Phase 4 → 5c; 5 new test files, 6 changed;
  the suite 2,555 → 2,610, 160 → 165 files; a new e2e spec, 4 tests; 65 mutations, MC1–MC65, each an exact-once edit
  run against the new unit files plus `calendarModel.test` and `sync.test` (MC64–MC65 with `escapeHatch.test` too) —
  and, for the screens, the e2e spec — red at its tag, the file restored and md5-checked, the tree's digest unchanged):
  - `src/store/__tests__/planLoadGuard.test.ts` (26, the REAL store) — planMissing (who waits — whatever the key; who
    never does) · ⭐ MINT (a minted key holds its plan; a rolled-back stamp takes it back) · ⭐ GUARD (day events; the
    monthly log — a manual log, a delete, a sign-off, a reopen; ⭐ PLAN EDITS — the setup modal's four fields, a viewer
    added, the Coinbase collateral; ⭐ RELAYS — kept local; ⭐ LATCH — the key-custody stamp goes through; non-vacuity
    twice) · ⭐ INCIDENT (5b's §16 on the real store: planless, the reconcile changes nothing and its flag waits; the
    premise; once the plan loads, a no-op and the sign-offs stand) · ⭐ HYDRATE (a fresh store; no blob — the escape
    hatch on a minted key; a blob from before 5c — a plan log and a plan sync time, or a minted key; a blob that
    carries the flag; the reconcile flag; ⭐ MERGE — the persist merge's wiring; ⭐ VIEWER CLEAR; a restored backup) ·
    ⭐ HELD (the plan and the journal at the gate, dirty kept; non-vacuity; the public relay list; the viewer fan-out)
    · ⭐ START (only after a confirm, only on 'none', only while waiting).
  - `src/lib/nostr/__tests__/planLoadPull.test.ts` (15; the store, the pool and the engine mocked) — ⭐ STATUS (applied ·
    decrypt · parse — the log names the error and the size, never the payload · shape · apply · prefs untouched) ·
    ⭐ TRIM (past the step, republished even when nothing is missing; within it, not) · ⭐ PULL (none — and still
    waiting · absent · ⭐ PUT BACK · put back empty · unreachable · not-reached · applied).
  - `src/lib/nostr/__tests__/syncNowHeld.test.ts` (1) — both channels HELD, no Reconnect, the log says why.
  - `src/components/Settings/__tests__/planNotLoadedNotice.test.tsx` (4; `renderToStaticMarkup`) — ⭐ NOTICE · ⭐ NONE
    (the two readings, "Start a new plan") · nothing unsettled or loaded · every reason's words, a backup-gated key's
    included.
  - `src/components/Entry/__tests__/noPlanNotice.test.tsx` (5; the store and the hooks mocked) — ⭐ NO-PLAN ('none' and
    waiting: no "starting fresh", "Start a new plan"; the entry fork's sign-in card promises no fresh start either) ·
    ⭐ NO-PLAN unreachable · loaded · unsettled · as before 5c.
  - `e2e/planLoadGuard.spec.ts` (4) — ⭐ PAUSED (the note, Save off, no sign-off banner) · ⭐ LOADED (non-vacuity) ·
    ⭐ HEADLINE (bought 0.04, moved 0.05 Strike → Coinbase: "+0.0400 ₿", "+$4,000 stacked", "Moved: Strike −0.0500 ₿ ·
    Coinbase +0.0500 ₿", in Week and in Month) · ⭐ REVIEW (the review sheet's "Moved" row; no "Net collateral").
  - Changed: `calendarModel.test.ts` (25 → 29: `netBtc` → `moves`; ⭐ HEADLINE, ⭐ PLEDGE, `formatMoves` twice) ·
    `sync.test.ts` (a relay answers; IGNORED's log check is now no "unreadable" or "parse failed" line — 5c retired
    "payload parse failed (skipped)" from the apply) · `journalSync.test.ts` / `journalSweep.test.ts` (the pools answer;
    `setPlanLoaded`) · `characterization.test.ts` (98 persisted keys, 104 with the plan of record's Run 1, 107 with its
    Run 2, 108 with BL14's goal; `planLoaded: false`).
  - Red-first and the mutations: the spec's §6.3 and Appendix P.
- **Phase 4e — the `settings:v1` bridge retired** (spec `bitbloc-spec-4e-bridge-stop-v1` v1.3 — § Phase 4; 25 test files,
  3 new; the suite 2,505 → 2,494, 149 → 152 files; 32 mutations + X-PARITY-ORDER, each an exact-once edit run on its
  unit files with `--reporter=verbose`, red at its tag, the file restored and md5-checked, the tree's digest unchanged):
  - `src/lib/nostr/__tests__/bridgeRetired.test.ts` (5) — the RELAY layer is mocked (`nostr-tools/pool`, every relay
    ACKs; a signer that works — G3), so a publish routed inside `publish.ts`, the bridge's own path, is seen:
    - ⭐ RETIRED — a code-only walk of `src/` (comments stripped, `__tests__` skipped) for the channel and its machinery
      (`settings:v1`, `SETTINGS_DTAG`, `publishSettings`, `scheduleSettingsPublish`, `syncSettingsToNostr`,
      `[sS]ettingsDirty`, `[lL]astSettingsSyncAt`, `[lL]astV1FallbackApplyAt`, `hydrateSettings`,
      `synthesizeGenesisEvents`, `pickPlanFields`, `sawSettingsV1`, `sawPlanEvents`); the one allowed hit is
      `store/persistConfig.ts` (its strip);
    - ⭐ CHAIN — on a plan publish the only non-viewer d-tag that reaches the relays is plan-events (CHAIN only the plan
      channel); the fan-out and the revocation reach `viewerDTag(…)` of the two pubkeys and the revocation queue clears;
      from a planted DIVERGED reading (CHAIN parity premise, G6) only a parity call inside this publish turns it OK
      (CHAIN parity);
    - SEED — before the first pull both publishes refuse, nothing reaches a relay, and both dirty flags stay (green on
      the pre-4e code by design: it pins what 4c already did);
    - ⭐ RETRY — `syncDirty`'s truth table, plus RETRY wired and RETRY waits for the unlock (source pins on the hook);
    - ⭐ PLAN SYNCED — Settings → SYNC reads `relativeSync(lastPlanEventsSyncAt)` under "Plan synced".
  - `src/store/__tests__/viewerSettingsApply.test.ts` (4, the REAL store) — ⭐ VIEWER plan (a trusted snapshot lands the
    plan fields) · ⭐ VIEWER strip (never the viewer's relays, roster, gate stamp or cold stamp — "the rest still lands")
    · ⭐ VIEWER keys (the applier's whitelist IS the trusted snapshot's key set; whitelist + strip = SETTINGS_FIELDS) ·
    ⭐ PREFS / PREFS whitelist · ⭐ RAW (neither applier emits or dirties).
  - `src/lib/planEvents/__tests__/coverage.test.ts` (3) — ⭐ COVERAGE (pure: a non-seed absent field is listed; seed-valued
    and logged ones are skipped) · ⭐ COVERAGE real store (a fresh store reads none; a raw write is a gap; its emit
    clears it) · ⭐ COVERAGE row (DevPanel's call against `getInitialState()`, and the row's label).
  - Changed: `sync.test.ts` 26 → 19 (the pull asks for three; changes nothing + IGNORED; ROSTER pull) ·
    `liveSync.test.ts` +1 (LIVE three) · `useNostrSync.test.ts` +1 (⭐ RETRY locked) · `planEventsCutover.test.ts` 21 → 17
    (LATCH authed clear / one emit site / null returns first · ⭐ ROSTER, ROSTER peer · ⭐ RETIRED <key> · ⭐ STRIP <key>)
    · `relaySync.test.ts` 11 → 6 (RELAYS defaults) · `settingsClobber.test.ts` 4 → 2 · `backupGate.test.ts` 27 → 24 ·
    `planEvents.test.ts` 23 → 20 · `viewerRoster.test.ts` 8 → 7 · `characterization.test.ts` (the 97 persisted data
    keys) · 12 more retargeted, same counts.
  - Red-first (the 25 test files on the pre-4e app code): 24 red, `coverage.test.ts` can't load, 228 green — SEED, LATCH,
    ROSTER (+ peer, + pull) and RELAYS defaults are green by design.
  - The mutations, red at: M-CHAIN → CHAIN fan-out · M-REVOKE → CHAIN revocation · M-VIEWER → VIEWER plan, VIEWER strip:
    the rest still lands · M-VIEWER-CALL → `viewerSync.test.ts`'s 5 trusted-path `it`s · M-PREFS → PREFS whitelist ·
    M-STRIP-VIEWER → VIEWER strip, VIEWER keys · M-RETRY → RETRY plan · M-RETRY-WIRE → RETRY wired · M-PARTIALIZE →
    STRIP settingsDirty · M-PULL → the pull asks for three · M-PULL-LIT → RETIRED, LIVE three · M-READ → changes nothing ·
    M-LATCH → LATCH authed clear (+ both RAW-clear tests) · M-SEED → SEED plan · M-SEED-PREFS → SEED prefs · M-RETIRED →
    RETIRED · M-SAW → RETIRED · M-LIVE-ASM → LIVE three (RETIRED stays green — why LIVE three exists) · M-LABEL → PLAN
    SYNCED · M-PARITY → CHAIN parity · M-ROSTER-GUARD → ROSTER peer · M-RELAY-GUARD → RELAYS defaults · M-RAW → RAW ·
    M-HIDDEN (a `publish.ts` helper sending an assembled `settings:v1` d-tag from the plan publish's success) → CHAIN
    only the plan channel (RETIRED stays green — why the watch is at the relay layer) · M-READ-SWALLOW, M-READ-DIRTY →
    IGNORED · M-SYNC-GUARD → ROSTER pull · M-RETRY-AUTH → RETRY locked · M-RETRY-AUTH-WIRE → RETRY waits for the unlock
    · M-COVERAGE-SEED → COVERAGE, COVERAGE fresh store · M-COVERAGE-FOLD → COVERAGE, COVERAGE emitted · M-COVERAGE-ROW →
    COVERAGE row; the check X-PARITY-ORDER (an earlier `it` reads parity, and the publish's call is dropped) → CHAIN
    parity. An `it` stops at its first failure: M-RETRY shows RETRY plan only, M-READ the first "not called" check.
- **The plan of record (Run 1 — the support policy's saved settings)** (spec `pbloc-spec-plan-of-record-v1` v1.1 — § The
  plan of record (Run 1); 1 new unit file, 1 new e2e, 5 changed; the suite 2,494 → 2,509, 152 → 153 files; e2e 68 → 69;
  49 mutations, each an exact-once edit run on its unit files with `--reporter=verbose` (the e2e too for nine), red at
  its tag, the file restored and md5-checked, the tree's digest unchanged):
  - `src/store/__tests__/planPolicy.test.ts` (14, the REAL store) — ⭐ PLAN FIELDS (synced, in the backup, never prefs;
    C1 the one default; the ranges one object; six keys — no off switch; the slices' initial state is C1, read from
    `getInitialState()`; `lib/planPolicy.ts` has zero imports) · ⭐ EMIT · ⭐ CLAMP · ⭐ QUIET (an unchanged value or
    `enabled` emits nothing) · ⭐ RESET (all six, one ts, folds to C1) · ⭐ READ (the reader clamps: junk reads C1, out of
    range the edge) · ⭐ FOLD · ⭐ BACKUP (the six export; a pre-Run-1 backup validates and restores, leaving them be) ·
    ⭐ VIEWER (a trusted viewer receives and applies the six raw; a safe snapshot carries none) · ⭐ SEED (both seed
    resets) · ⭐ FACES START FROM THE PLAN (the four faces' order and deps; no face writes the plan; the hook only reads) ·
    ⭐ SETTINGS (owner-only page and row; writes through the store; its C1 label, no off switch; one clamp; the faces'
    label; THE ONLY EDITOR — a comment-stripped walk of `src/` outside the store and the tests, more than 100 files:
    only `YourPlanSection.tsx` names the setters, and no file names `emitPlanSets`) · ⭐ ONE CLAMP (70) · ⭐ CONSOLE (the
    console, THIS MONTH's crash line, the Outlook and both its parents pass the plan's limit — since Run 3 the console and
    the card's inputs hook, `usePlanCardInputs`; the Outlook left with runAdvisor).
  - `src/components/Tools/__tests__/crashPlaybookView.test.ts` — ⭐ PLAN STOP (0.45 at C1; 0.55 when the plan says 55;
    the depth follows; junk reads 0.45; 99 reads the 70% edge); the depth loop runs four plan limits {40, 45, 55, 70}.
    (Run 3 deleted `playbookDepthFor` with the Outlook: the depth's line and the depth loop went; PLAN STOP stays.)
  - `e2e/planOfRecord.spec.ts` (1, hermetic) — Settings → "Your plan" opens at C1 with no off switch; one notch saves
    46%; the Decision face's card opens on it; its what-if moves to 47% and "Back to your plan" returns 46%; Settings
    still holds 46%; "Back to the defaults (C1)" returns 45%. Every step carries a tag (PLAN row … PLAN C1 again).
  - Changed: `planEvents.test.ts` (`PLAN_EVENT_FIELDS` 35 → 41) · `characterization.test.ts` (blob 97 → 103; payload 39 →
    45 keys, 38 → 44 entries; C-trusted +6, with the D9 note) · `viewerSnapshot.test.ts` (the trusted key set 34 → 40) ·
    `planEventsCutover.test.ts` (a title).
  - Red-first (the new and moved tests on `bd9c31a`'s code): 8 red, and `planPolicy.test.ts` can't load; with the two
    pure modules added, 12 of 14 red — READ and FOLD green by construction; the e2e red at "PLAN row".
  - The mutations (spec Appendix P, MR1–MR49) are red at their tags. MR24 (the hook overrides the limit) and MR25 (the
    hook drops `useShallow`) are green at the unit by design — the e2e catches them (PLAN saved; Your plan opens).
- **The plan of record (Run 2 — THIS MONTH and Daily)** (spec `pbloc-spec-plan-of-record-v1` v1.7.2 — § The plan of
  record (Run 2); 6 new test files, 13 changed; the suite 2,625 → 2,703 (+6 skipped), 166 → 172 files (171 / 1); e2e
  72 → 73 (+2 skipped); 104 mutations — M01–M100 unit, E1–E4 through the e2e — applied from the review's
  `pbloc-por-run2-mutations-v1.7.1.json`, each an exact-once edit run on its test files, restored and md5-checked, and
  red at its tag by an ASSERTION (M64 at its untagged test). A "Test timed out" never counts as a red):
  - `planRun.test.ts` (12) — ⭐ ONE (the run's placement input and engine inputs are the builders' own, at today's price
    and S₀) · ⭐ MOVE (the horizon can't change the move: S₀ is the same on 12 and 60 months, over 96 cells) · ⭐ GATE
    (off, the seed's $60,000 on 1.48 ₿ never reaches a plan) · ⭐ SWITCH (the over household is back in month 8; never
    month 0; one rule with the status — dust) · ⭐ INT (Σ `strikeInterestUsd` is the total, both modes) · ⭐ MIN (false ≡
    absent; income pays the minimum before the buy; only an unpaid part capitalises; the drawing-month identity).
  - `planMonthView.test.ts` (31) — ⭐ WORDS (every sentence the two cards print, the meter's spoken one included, over 600
    runs × 12 months — three incomes, the last also with a 3-month cash reserve, five prices, five Coinbase legs,
    three Strike legs, both minimum modes; over
    40,000 strings asserted: never "should", "need to" or "safe", never "$0", "₿0.000" or "0.000 ₿") · NOTE · ⭐ STATUS
    (today's fact, the time and the catch-up; later months; N8 after a liquidation, swept; invariant 4 — no new
    Coinbase borrowing in a month over the limit, over 1,000 such months; Δ9's three bodies against the run; Δ8's
    refused policy) · ⭐ ROWS (the kinds are `planSchedule`'s for every month, 13 reached; muted anchors; "today";
    unpaid) · ⭐ VENUE · ⭐ AFTER (the row's support; the engine's verdict; the meter read aloud; the cliff is
    `cbSeizurePrice`; never "₿0.000 held") · ⭐ TRACK · ⭐ FOOT (ordinals, the minimum, the NDP, the Ledger, next month,
    the savings count, the price line; `planLedgerTargets` against the month's to-do rows — Δ4) · ⭐ BREAKER (fresh,
    cached, loading, none; Δ6, Δ12) · LOGGED · CRASH.
  - `planRunWiring.test.ts` (17) — ⭐ ONE (the face and the hook build through planRun; no main screen calls
    `runCyclingSim(` or `placementPlan(`; Δ7's 15 facts read by the same expression in both selectors; Δ3's today per
    render and the accrual's key) · ⭐ GATE · ⭐ MIN · ⭐ CARD (the hook on both screens; `runAdvisor` only for the overlay
    — none at all since Run 3;
    no figure formatted in the card; no dead toggle; next month hidden at month 12; Δ4, Δ5, Δ8, Δ10) · ⭐ I31 (every text
    of three or more words on either plan card, read off its syntax tree, is one of eleven listed labels) · NOTE ·
    ⭐ CACHE (one write, fresh only, in an effect; read through `planBreakerCacheOf`) · ⭐ HOLD · WHATIF · CRASH.
  - `planRunStore.test.ts` (6) — ⭐ DEVICE (the three keys' defaults from `getInitialState()`; the setters write and emit
    nothing; never synced; persisted; `clearViewerData` clears the viewer's date) · ⭐ HOLD (the trusted snapshot's date;
    never in the safe one).
  - `strikeHoldRule.test.ts` (3) — ⭐ HOLD (invariant 8: over 4,000 journals × 9 days, `strikeHoldFrom` and
    `strikeHoldAt(latestStrikeDepositISO(…))` both equal `3580f92`'s rule, frozen in the test; the device's fact; the
    edges — day 60, day 61, a future deposit, junk, null).
  - `strikeMinimum.test.ts` (3) — ⭐ INT, ⭐ MIN at the engine's other sites (the policy-off cycle, hold, clearStrike,
    clearBoth), and Δ11's baseline: a "hold" run equals never-draw in both modes.
  - Changed: viewerSync (+2, HOLD), cyclingFaceView (+4: MIN ×3, GATE), decisionView (the sweep's fifth fixture —
    12,245 runs; `payMinimum`; the first line), decisionWiring (the pins read planRun.ts), crashPlaybookView (the
    fixture carries the hold's fact), emergencyConsoleWiring, monthlyPlaybookWiring (two label sites; the card's crash
    status), resetMirror (the builder call), ownershipFaceView (two fixture fields), advisorPricePath (three
    `runAdvisor` callers — none since Run 3, invariant 3), characterization (107 persisted keys), planPolicy (ONE CLAMP,
    CONSOLE), viewerSnapshot
    (`strikeLastDepositISO`); the e2e `planOfRecord.spec.ts` ("Run 2": DAILY status · DAILY row · MONTH status … ·
    CATCH-UP · WHY · NOTE shows … stays dismissed) and `navigation.spec.ts` (the Decision smoke's first line).
  - ⚠ **Why five sweeps carry 60 s** (spec v1.7.1, §13.13): WORDS, STATUS (invariant 4), ROWS and AFTER (at support) in
    `planMonthView.test.ts`, and HOLD in `strikeHoldRule.test.ts`, end `}, 60_000);` with a one-line reason. On Node 26,
    `Number.prototype.toLocaleString` — what `fmtUSD` called for every dollar figure until Sweep 2b — is about 40× slower than on Node 22
    (27 µs a call against 0.7), and WORDS makes over 400,000 `expect` calls (419,287 over 147,763 sentences). Without the
    timeouts WORDS (9–10 s alone on Node 26, ~20 s in a loaded full suite) and ROWS (~6 s loaded) ran past vitest's 5 s
    default. HOLD (about 1 s on both Nodes) carries 60 s as headroom for a loaded suite. Measured in the build's two
    full runs on Node 26.11.1: WORDS 20.4 / 20.2 s, ROWS 6.0 / 6.1 s.
  - Red-first (the new and moved tests on `3580f92`'s code, in a plain export outside the repo): six files can't load
    (planRun, planMonthView, strikeMinimum and decisionWiring — no planRun.ts; planRunWiring — no usePlanMonth.ts;
    crashPlaybookView — "dayLog is not iterable"); 24 tests red (planRunStore 4, strikeHoldRule 3, characterization 3,
    cyclingFaceView 4, viewerSync 2, planPolicy 2, monthlyPlaybookWiring 2, and viewerSnapshot, decisionView,
    advisorPricePath and emergencyConsoleWiring 1 each); resetMirror and ownershipFaceView green by construction; the
    e2e red at "DAILY status", and the Decision smoke at `navigation.spec.ts:301` (Run 2 flips the card's first line,
    `PLAN_OF_RECORD_LINE`). Of the 24, 19 fail by an AssertionError and 5 by a TypeError, each calling a function Run 2 adds.
  - The mutations (spec Appendix P2, M01–M100 and E1–E4) are red at their tags by an assertion.
- **The plan of record (Run 2.1 — the device check's fixes)** (spec `pbloc-spec-plan-of-record-v1` v1.12 — § The plan of
  record (Run 2.1); 5 unit files and 2 e2e specs changed, no new file; the suite 2,703 → 2,714 (+6 skipped), 172 files
  (171 / 1); e2e 73 → 75 (+2 skipped); 60 unit mutations and 8 through the e2e, each an exact-once edit from
  `pbloc-por-run21-mutations-v1.12.json`, red at its tag (the 60 unit ones by an AssertionError), restored and
  md5-checked):
  - `planMonthView.test.ts`, the block "⭐ RUN 2.1" (+7):
    - ⭐ CENTS the formatter — two decimals, grouped, no sign; `fmtUSD` stays whole (the faces and full mode); `toCents`
      keeps a stored value to the cent (1.005 → 1.01);
    - ⭐ every to-do amount and every buy's dollars to the cent, over 600 runs × 4 months (60 s): CENTS a to-do amount ·
      a buy's dollars · the refinance fee · TODAY'S PRICE a later month's buy · TODAY'S PRICE never this month's;
    - ⭐ CENTS every figure on the card, over 600 runs × 12 months (60 s): the status, its catch-up, the after box, the
      price line, the savings need and "Why this plan?";
    - ⭐ CENTS the NDP estimate to the cent · the engine keeps its whole dollar (full mode) · the NDP balance: the
      reading, else 15% of the line;
    - ⭐ CENTS "Why this plan?": the face stays whole; the cards' words to the cent; the same words;
    - ⭐ DOT the split covers the border; one venue is its colour; a "—" is a ring;
    - ⭐ BARS against the plan · nothing logged yet · over the target · a past month · no target, no fill · never
      "$0 / $0" · Week's caption.
  - ⭐ WORDS' zero rule (δ1) is `/(?<![\d.,])\$0(?:\.00)?(?!\d|[.,]\d)/` — a zero, whole or ".00", not followed by a digit,
    or by a "." or "," and a digit — with a nine-string self-check ("WORDS the zero rule sees $0.00"). The old rule
    couldn't see "$0.00" (MC59 — the after box's zero Strike balance) or a zero before a sentence's own comma or full stop
    (MC60 — "Strike's interest, $0.00, rolls…").
  - Moved pins, same file: the status, its catch-up and the limit line; the later status; a liquidated month's body; the
    after box; the savings need; the price line; the interest; the Ledger so far; a logged payment and month-end; next
    month (cents, and the label); the tiny buy (month 2, so labelled); ROWS through `fmtUSDCents`; VENUE `border-box`.
  - `planRunWiring.test.ts`:
    - CARD — BARS (Week reads the current month; the month so far in both scopes; a past month has no target; one
      builder; Week's caption; no bar composed in the screen); CARD Daily paydown, both loans; the interest sites to the
      cent;
    - ⭐ CENTS — Daily's other figures: the month rollup; the borrow sheet's fee; the paydown sheet's minimum — its cents,
      whatever the ordinal (δ2) — and, apart, ORDINAL the paydown sheet's due day (δ5); the minimum's estimate kept to
      the cent; the sheet's estimate and price; the month review's totals and its Coinbase note; the sign-off seeds kept
      to the cent; no seed rounds to a dollar;
    - ⭐ CENTS — no whole-dollar figure on THIS MONTH or Daily: no `fmtUSD(` or `toLocaleString(` in DailyModeView,
      PlanMonthCard, SafetyDashboard, PriceChart, dailyView, EventSheet, eventSheetModel, ReviewSheet, planMonthView or
      MonthEventsModal (δ3, last); THIS MONTH's NDP card and its estimate, one NDP balance on both screens, the review's
      NDP seed; the Safety card's price chart; the price chart and the month log whole by default; only the Outlook's
      re-anchor stays whole on Simple mode's own lines (Run 3 moved it onto THIS MONTH, to the cent — Simple mode has no
      whole-dollar figure left).
  - `crashPlaybookView.test.ts`: ⭐ `fmtStepUsdCents` — a step to the cent, floored (a capped shift never prints over the
    line), none under $1; the line's five shift pins move to cents; the sweep's parity test reads the line's shift whole
    (`wholeOf`) against the card's.
  - `dailyView.test.ts` and `cbDebtSheet.test.ts`: the day log's amounts, a reading's balances, the Coinbase and Strike
    rows and the stale-balance note to the cent (+1 test: a paydown, and the suggested balance).
  - e2e, `planOfRecord.spec.ts` — "the plan of record — Run 2.1" (+2):
    - E BARS caption · week · month · no caption in Month;
    - E CENTS Daily row · no whole dollars on Daily · the price · THIS MONTH row and amount · the status to the cent · no
      whole dollars on THIS MONTH. Each scan reads the screen's text — a whole figure before a comma or a full stop
      counts — and needs more than five figures to the cent;
    - E TODAY'S PRICE this month: dollars to the cent · this month: no label · E month 2 · E TODAY'S PRICE a later
      month.
  - Moved e2e pins: Run 2's MONTH test (the status, the to-do, the catch-up, "Why this plan?") and planLoadGuard's
    "+$4,000.00 stacked", now tagged "E HEADLINE stacked, to the cent" (δ6).
  - Sweep times (Node 26.11.1, the file alone): WORDS 6.4 s, the to-do CENTS sweep 0.8 s, the card's 0.5 s; in a loaded
    full suite 14.3 s, 1.6 s and 1.1 s — all inside their 60 s.
  - Red-first (a plain export of `520c233` with only the 7 test and e2e files): 37 red — 27 by an AssertionError, 10 by a
    TypeError (`fmtUSDCents` 7 times; `planBars`, `fmtStepUsdCents` and `planNdpEstimateUsd` once each) — 2,677 passed,
    every file loading; the full e2e (`--retries=0`) 4 red, 71 passed, 2 skipped: the two new tests at "E BARS caption"
    and "E TODAY'S PRICE this month: dollars to the cent", Run 2's MONTH test at "DAILY status", HEADLINE at "E HEADLINE
    stacked, to the cent".
  - The mutations (spec §14.9): MC1–MC60, every one red at its tag by an AssertionError. 21 don't pass tsc and none needs
    to — vitest never type-checks: eleven name a formatter their file doesn't import (MC20, MC21, MC24–MC28, MC32, MC33,
    MC48, MC57), ten leave a name unused (MC15, MC17, MC35, MC49–MC51, MC53, MC55, MC56, MC58). Through the e2e
    (`-g "Run 2.1"`, `--retries=0`, the unmutated control first): MC1 → E CENTS Daily row; MC3 → E TODAY'S PRICE a later
    month; MC10, MC41, MC42 → E CENTS no whole dollars on Daily; MC15, MC23 → E BARS week; MC17 → E BARS caption.
- **The plan of record (Run 3 — the year)** (spec `pbloc-spec-plan-of-record-v1` v1.16 — § The plan of record (Run 3);
  one new unit file, `planYearWiring.test.ts`, and one deleted, `outlookView.test.ts`; the suite 2,742 → 2,727 (+6
  skipped), 173 files (172 / 1) — 41 test names gone and 26 new, at least 8 of the 41 renamed or re-homed; e2e 78 → 81
  (+2 skipped); 47 unit mutations and 5 through the e2e, each an exact-once edit from
  `pbloc-por-run3-mutations-v1.16.json`, red at its tag by an assertion, restored and md5-checked):
  - `planYearWiring.test.ts` (12, new; read off the source — no render harness):
    - ⭐ YEAR — the Advisor tab's one run (`usePlanCardInputs`, once); THIS MONTH's card with its crash line, NDP and
      Ledger; the Ledger from full mode; no plan rows, Pay / Skip, runAdvisor month or projection; the sidebar's
      projection line gone;
    - ⭐ INPUTS — the NDP as THIS MONTH read it; the annual clause in roll mode only; the accrued Coinbase balance
      behind the loan switch; the crash gate on it; THIS MONTH takes them and computes no second NDP;
    - ⭐ LOG — both screens hand the log and the overlay their run's rows (`planLogRows`); both take `PlanLogRow`s, no
      Advisor row and no income residual, and start their forms from the plan's paydown and month-end LTVs;
    - ⭐ PATHS — no switch; THIS MONTH's link; the Advisor tab's, while the Almanac tab can open; the link's face;
      `goAlmanac` unchanged (no face, no argument — the nav passes it as `onClick`); the effect that forgets the face;
      both modes pass the face; the hub reads it at mount; the expenses prompt owner-only;
    - ⭐ INV6 — no component reads `advisorSkip*`, `cbRotateBackPct` or `advisorMonthStartBalance` (a sweep of more
      than 100 component files); one writer left, the sign-off's carry; their keys stay in `SETTINGS_FIELDS` and
      `VALIDATE_WHITELIST`, so an older backup restores; no Rotate-back input; the order check without it; no
      month-start field in Settings or Quick Setup; no "Outlook" in Settings.
  - `planMonthView.test.ts`, "⭐ LOG — Run 3" (+3): ⭐ LOG strategy month k is the run's month k − current + 1, over every
    run × current month {1, 4, 12} — more than 10,000 rows, each the run's own figures — and this month is the card's
    month 1; ⭐ LOG PAID — the Strike paydown plus Coinbase's is Daily's "paid" target every month, with a refinance, a
    cash cure (a household past Strike's call) and spare income each reached; ⭐ PATHS and REANCHOR — the link's words,
    the prompt to the cent, no banned word.
  - Rewritten for the new source: `planRunWiring` (CARD — the card takes its screen's run and runs nothing itself; no
    `runAdvisor` on any plan screen; HOLD, CRASH and the NDP's CENTS pins read the hook; THIS MONTH has no whole-dollar
    formatter); `monthlyPlaybookWiring` (3 — no plan screen says "CB paydown"; the crash line builds in the hook, its
    builder's first line pinned whole; both screens call the hook once and build no line); `advisorPricePath` (⭐
    invariant 3 — more than 200 source files, and only `runAdvisor.ts`'s definition says `runAdvisor(`); `planPolicy`
    (CONSOLE — the console and the hook); `crashPlaybookView` (PLAN STOP and the one stop call, re-homed).
  - Deleted with their code: `outlookView.test.ts` (7); `playbookDepthFor`'s three (two re-homed); the Outlook label's
    and legend's (rewritten, 5 → 3); the `simpleModePlan` helpers' 16 (runAdvisor's own two — a monthly Coinbase payment
    lowers the row's LTV and is reserved once — re-homed) and `deriveForMonth`'s two in paydownState;
    `displaySettledLtv` / `isLtvFigureStressed`' (paydownState 3, paydownPeak 2; the stuck case keeps its engine
    assertion).
  - e2e, `planOfRecord.spec.ts` — "the plan of record — Run 3" (+3): YEAR (the Advisor tab: the card's status, its
    to-do to the cent, no Skip, Pay or projection; LOG the plan's buy, paused; PATHS the Decision face; full mode's
    Tools menu opens the default face once the hub is left — the grid since BL45) · PATHS (THIS MONTH: no Outlook switch;
    the link; ← Back; the nav's button opens the default face — checked by its own words, "Next halving"; since BL45 the
    grid, by its navigation's name, "Faces") · REANCHOR (the prompt to the
    cent; Update; the field to the cent).
  - Red-first (`dcd6cb5`'s app code with the new tests): 25 red — 23 by an AssertionError, 2 by a TypeError
    (`planLogRows`, `planStrikePaidUsd`); `planYearWiring` and `planRunWiring` load only once `usePlanCardInputs.ts`
    exists, so an empty one stood in. Green by design: INV6's keys, ONE's absences, the re-homed crash pins. The e2e: 3
    red, at "YEAR the card's status", "PATHS no Outlook switch" and "REANCHOR on THIS MONTH, to the cent".
  - The mutations (spec §15.7): Y01–Y47, every one red at its tag by an assertion. Through the e2e (`-g "Run 3"`,
    `--retries=0`; the unmutated tree passes): Y23 → REANCHOR saved to the cent; Y24 → PATHS the Decision face; Y31 →
    PATHS the default face; Y32 → PATHS forgotten on leaving (YEAR) and PATHS the default face; Y35 → PATHS the
    Decision face (both).
- **The plan of record (Run 4 — Safety and the edges)** (spec `pbloc-spec-plan-of-record-v1` v1.20 §16 — § The plan of
  record (Run 4); three new unit files and one deleted, `liqSimulatorView.test.ts`; the suite 2,727 → 2,764 (+6
  skipped), 173 → 175 files; e2e 81 → 89 (+2 skipped). The mutations are spec v1.20 §16's — no counts here):
  - `src/utils/__tests__/timeLimit.test.ts` (7, new):
    - ⭐ STALL — `withTimeLimit`: a request that never answers fails AT the limit, not before, with an AbortError (as
      fetch reports it); the limit is 15 s; a request that answers in time is never aborted afterwards and leaves no
      timer; an unmount (the outer signal) aborts at once, and an outer signal already aborted never starts a live one;
      an error inside the limit passes through unchanged;
    - ⭐ STALL — read off the source (no render harness): both hooks fetch AND read the body inside the limit, one fetch
      each; `usePowerLawData` ends its loading and aborts on unmount; `useBtcHistory` keeps the chart drawn for its range
      when a refresh fails (`shownRange`) and aborts on unmount. *(5e, F12, moved these pins: the chart draws from this
      device's copy, so a failed load keeps whatever history it can draw and says so only with nothing to draw —
      `error: failed && !drawn`, no `setCandles` left; the unmount still aborts. Still 7 tests.)*
  - `src/simulation/__tests__/safetyAtSupport.test.ts` (17, new; round synthetic figures):
    - ⭐ ATS — debt ÷ (collateral × support) beside the plan's limit; none without a reading (no loan, dust, no
      collateral, no or zero support, no limit, junk); "over" is THIS MONTH's rule — a sweep against `placementPlan`'s
      `cbOverCeilingUsd` (116 positions) that reaches both sides, the half cent and the 50¢ dust floor (`DUST_USD`)
      from both sides; amber at most, never red;
      `planCbLimitOf` equals the plan's own run (`planPolicySettingsOf(planPolicyOf(s)).cbStopEffPct / 100`) over the
      setting's range (40–70), past both ends and on nine junk values; `supportToday` is the plan's S₀ on five dates; the words — to the cent, whole, no price on the
      safe path, never "safe";
    - ⭐ MOVE — Safety reads the position as it stands, THIS MONTH's card after the move: over a sweep, the only way
      the two differ is Safety "over" and the card "within", when this month's move tops Coinbase up from Strike
      (`planMoveBringsCbWithin`; the plan's `strikeToCbBtc` above 0) — within at support stays within after the move —
      and an inert plan never counts; the owner's line names the move then, and only then;
    - ⭐ VERDICT — over at support with today's bars green → amber, in its own words; within → today's words; today's
      amber keeps its words; red stays red; no loan, or no support supplied → no reading, nothing changes;
    - ⭐ VIEWER — the owner seals the ratio and its verdict, the viewer folds the verdict and never scales the ratio;
      the safe line has no price; an older snapshot shows no reading and leaves the overall as it was; the trusted path
      reads it live with the support price; no absolute — two positions with the same ratios seal the same block
      (except within 50¢ of the limit, or on a debt under 50¢, where the dust floor decides — one bit about size), and
      the block's keys are exact.
  - `src/components/Advisor/__tests__/planEdgesWiring.test.ts` (16, new; read off the source, beside the pure words):
    ⭐ GATE (the console's one gate is the loan and the Liq Sim's three files are gone; every label — the tab, the face
    and Settings' tab list — and no component's code names the Liq Sim; the Decision face's
    `consoleRuns`; with the loan off, neither of the loan's tabs stays open; the crash day in `usePlanCardInputs` and
    Daily; `isCrashDay` at and under the trigger and with no loan) · ⭐ INV6 (no component reads or writes `cbPaymentStrategy` or `cbMonthlyPayment` — a sweep of more than 100
    component files; their keys stay in `SETTINGS_FIELDS` and `VALIDATE_WHITELIST`; no strategy pills, "Monthly
    payment", "payment strategy" in any case, MONTHLY PAYMENT or "Min. payment"; the crash-day thresholds sit inside the loan's block) · ⭐ RULES (YOUR
    PLAN's rows as the plan runs them, no typed rules; C1's six values in the sliders' words; a pushed pay-down zone; a
    limit held to its line) · ⭐ CBTAB (no protocol; the crash day, its banner and card, the two alert rows, the bar's
    marker, the shell's two links; Safety's level and words; no projection or second classifier; the plan's year; the
    words of `atTriggerLine`, `cbTabCrashDayLine` and `CONSOLE_LINK`, one copy — decisionView's alert reads it) ·
    ⭐ COLOUR (the Advisor tab's Current LTV is Safety's; no tiers) · ⭐ SAFETY (today's support, keyed on the day; one
    input set; the line to the cent; amber when over; the verdict; the move from THIS MONTH's and Daily's own run) · ⭐ VIEWER (the trusted path's support; the gauge's
    sub-line; the snapshot's support and the plan's limit) · ⭐ MIN (the suggested line on the plan's Coinbase leg,
    accrued; its words; no year-one minimum; `suggestedLineWords`, one copy with THE MOVE).
  - Changed: `planMonthView.test.ts` (REANCHOR on BL26's words and both buttons, to the cent; +1, ⭐ REANCHOR one figure
    — a 2,000-step sweep across half-cent edges: the line, Update's label and `toCents` agree) · `monthlyLog.test.ts`
    (+2, ⭐ F-R4-1: the month in progress stays out, a bound of 13 counts all twelve (THIS MONTH passes 12 once the year is
    done), fewer than three before this
    one → no prompt; a month that records no expenses stays out — never "averaged $0.00") · `planRunWiring.test.ts`
    (CENTS: the prompt's words, Update to the cent, Keep dismisses; REANCHOR: the month in progress stays out) ·
    `decisionView.test.ts` (`consoleRuns` in the context; the console pointer — no strategy named — the crash note and
    THE MOVE's alert read "(it runs once your Coinbase loan is switched on)") · `planYearWiring.test.ts` (INPUTS: the
    crash gate without the strategy) · `controlDockWiring.test.ts` (⭐ SIX-ONCE on `PLAN_RULE_LABEL`) ·
    `safetyView.test.ts` (the selector maps the plan's Coinbase limit at support) · `characterization.test.ts` (the safe
    snapshot: `cbLimitAtSupport` 0.45 at C1; `cbLtvAtSupport` null and `cbAtSupportLevel` 'safe', the seed having no
    Coinbase loan) · `viewerSnapshot.test.ts` (`cbAtSupportLevel` a level, `cbLtvAtSupport` a ratio or null, the safe
    thresholds' key set exact).
  - Deleted with its code: `liqSimulatorView.test.ts` (6).
  - e2e, `planOfRecord.spec.ts` — "the plan of record — Run 4" (+8): STALL (both histories held open: no breaker line
    and the chart loading while open; past the 15 s limit the cached breaker's line and "price history unavailable") ·
    SAFETY ×3 (THIS MONTH over the plan's limit at support: the line, amber, today's bar green, the at-support verdict
    and the card agreeing; Daily within the limit: the line, no tone, today's verdict; with 2 ₿ on Strike, this
    month's move tops Coinbase up: the line names the move, still amber, and the card reads within) · VIEWER (the
    owner's Dashboard, the trusted path: the line in whole dollars, and the overall folds it) · CONSOLE (with a Coinbase loan
    the `liqsim` tab runs the console) · NO LOAN (with the loan switched off, the Emergency tab gives way to the first tab,
    never an empty page) · CBTAB (the "On a crash day" card and its words; no Emergency Protocol and no
    projection; the "Your trigger" row; the link opens the console). Run 3's REANCHOR reads BL26's words, with a month in
    progress that stays out of the average; `navigation.spec.ts`'s MOVE-ALERT reads the alert with no strategy clause.
- **The plan of record (Run 4.1 — the at-support line's words)** (spec `pbloc-spec-plan-of-record-v1` v1.24 §17 — the
  owner's F-R4-2, BL29; the suite 2,764 → 2,766 (+6 skipped), 175 files; e2e 89 (+2 skipped), unchanged. The mutations
  are spec v1.24 §17's — no counts here):
  - `src/simulation/__tests__/safetyAtSupport.test.ts` (+2): ATS's words — "If BTC were at support ($S): X% LTV — over
    the plan's L% limit", or "within" by the reading's level, to the cent, whole, with no price on the safe path, never
    "safe" · ⭐ ATS — the figure agrees with the word: $10 past a 45% limit on 1 ₿ prints 45.1% over, $10 under 45.0%
    within, 45¢ past it on 0.01 ₿ (within by the 50¢ rule) 45.0% within, a 45.5% limit prints its decimal (45.6% over),
    a 45.25% limit both of its decimals (45.3% over; 30¢ past it, within, 45.2%), the nearest tenth on either side (49¢
    past a 45% limit on 0.004 ₿, within, 45.0% where one decimal alone reads 45.2%; $10 past a 45.21% limit, 45.3% over
    where it reads 45.2%), a 40.305% limit printed as the hundredths the figure is held against (40.31%), and a figure
    far from the limit doesn't move — ten cases, each with its premise · ⭐ VIEWER — the safe line says over or within
    by the owner's verdict, the trusted line by the live reading — never the ratio (45¢ past the limit on 0.01 ₿: sealed
    and read on the safe path, "within", 45.0%; read live on the trusted path, the same with the support price) ·
    MOVE's two lines, the move clause after a semicolon.
  - e2e, `planOfRecord.spec.ts` — Run 4's SAFETY ×3 and VIEWER read the new words: over and within on THIS MONTH and
    Daily, the move clause, the Dashboard in whole dollars.
- **5e — start-up and offline** (spec `pbloc-spec-batch-1-v1` v0.3 §2.1, batch 1 build 1 — F1, F2, F12, E1, with
  `runAdvisor`'s removal, D5-A; six new unit files, one deleted (`cbLtvTrigger.test.ts`), nine changed; the suite
  2,766 → 2,770 (+6 skipped), 175 → 180 files; e2e 89 → 94 (+2 skipped), one new spec. Twelve planted bugs, each an
  exact-once edit, red at its tag, the file restored and md5-checked — `Claude outputs/batch-1/build-1-report.md`):
  - `src/lib/nostr/__tests__/firstPull.test.ts` (12, new; the pull and the publish engine mocked so each can be held
    open, the store and syncNow real): ⭐ F1 SHOWN — a fresh sign-in's sync raises "Loading your plan…" in the same
    tick, before any await · ⭐ F1 LANDS ×2 — still up after the plan applies (planLoaded true mid-pull), down when the
    pull returns, settled while the publish is still in flight; down on nothing, on a failure and on a throw, and a pull
    that found nothing never sets planLoaded · ⭐ F1 ONCE · ⭐ F1 HOLDS — a device holding its plan, a viewer, an
    unbacked-up key and a missing signer never see it · ⭐ F1 LATE — a first pull that starts once the app is on screen
    never raises it · ⭐ F1 ESCAPE ×3 — "Open the app" at 15 s, not before (fake timers); pressing it ends the screen
    and the pull's end still settles; the limit; the words (`renderToStaticMarkup`) · ⭐ F1 GATE ×3 — AppShell's branch
    after F and before G, its hook alone on its line, the app-on-screen effect; syncNow's three marker calls, the start
    first in the `try`; no F1 file sets planLoaded or touches the store.
  - `src/lib/nostr/__tests__/firstPullFresh.test.ts` (5, new; the store, syncNow and the publish engine real, only the
    relays mocked): ⭐ F1 5c FRESH ×3 — a fresh sign-in whose first pull brings the journal and no plan ('absent'),
    nothing ('none'), or no relay ('unreachable'): through the screen and after it, a day event, a sign-off, a reopen,
    a manual log, the reconcile and a plan edit are all refused; the monthly log is the pulled array itself; signed
    months stay signed; no plan event · non-vacuity (a pull that applies the plan: the same writes land) · 5c untouched.
  - `src/__tests__/swDiag.test.ts` (8, new — index.html's inline script, run in `node:vm` with a fake window, document
    and clock): ⭐ F2 QUIET · ⭐ F2 WINDOW (15 s, not 14,999 ms) · ⭐ F2 GONE ×2 (the panel removes itself when the app
    starts; the paint-time re-check) · ⭐ F2 FIRST MOMENT ×2 (errors, a failed load and a rejection heard before the
    panel; the first 50 kept, the rest counted) · ⭐ F2 SWDEBUG · ⭐ F2 ES5.
  - `src/styles/__tests__/fonts.test.ts` (5, new): ⭐ E1 FACES ×2 (six faces, each range the package's unicode.json's;
    ₿ is extended Latin's) · ⭐ E1 PIN (exactly 5.3.0, the lock, OFL-1.1) · ⭐ E1 NO-GOOGLE (index.html; no source
    imports the package's CSS) · ⭐ E1 CSP (no Google host; `'self'` for styles and fonts).
  - `src/lib/__tests__/btcCandlesCache.test.ts` (18, new): ⭐ F12 OLD ×4 (5:00 drawn unlabeled, 5:00.001 drawn labeled; a
    day-old copy drawn, labeled; the timer) · ⭐ F12 EDGE ×2 (an edge-cached copy dated by its candles, labeled at once)
    · ⭐ F12 NEWER ×4 (never newer → older; a newer or equal replaces; a future-held copy gives way; ranges apart) · ⭐
    F12 FUTURE · ⭐ F12 SHAPE · ⭐ F12 LABEL ("as of 2:05 PM", "as of Oct 18, 2:05 PM", local midnight) · ⭐ F12 STORE ×2
    · ⭐ F12 OWN KEY (one module; no store, backup, sync or usePowerLawData file imports it) · ⭐ F12 RANGE · ⭐ F12
    MONEY (the counting price prints through `money`; the label in place of the change; muted).
  - `src/hooks/__tests__/useCountTo.test.ts` (4, new): ⭐ F12 COUNT ×3 (starts on screen, ends exactly, monotone,
    eases out; the hook jumps on the first draw, from no figure and with reduced motion; rAF's clock, never Date.now).
  - Changed: `timeLimit.test.ts` (STALL's chart pins moved to the new source, 7 → 7); `wipeLocalPlanData.test.ts` (a
    second device-level key); and D5-A's seven files — `cbLtvTrigger` 18 → deleted, `simpleModePlan` 9 → 3,
    `paydownState` 14 → 12, `paydownPeak` 10 → 4, `advisorPricePath` 12 → 4 (invariant 3 turned around: GONE),
    `monthlyLog` 25 → 17, `aprAnchors` 2 → 1.
  - e2e, `startup.spec.ts` (5, new): ⭐ E1 FONTS (the app's own woff2 files, ₿'s included, nothing from Google) · ⭐ F12
    AT ONCE (a minute-old copy drawn at once while the request is held, then the live history, to the cent — whole
    since BL72) · ⭐ F12 OLD
    (a copy 5:01 old drawn at once, muted, "as of …"; the live history removes the label) · ⭐ F2 GONE (~16 s of real
    time) · ⭐ F2 SWDEBUG. `eventSheet.spec.ts`'s AT-REST aborts the app's own font files (`APP_FONT_FILES`).
  - The planted bugs: MF1a/MF1b (the two ends of the marker) → F1 LANDS · MF1c → F1 ESCAPE · MF1d → F1 LATE · M5c (the
    reconcile's guard) → planLoadGuard INCIDENT · M5c-b (the monthly-log guard) and M5c-c (the day-event guard) → F1 5c
    FRESH and GUARD · MF2a → F2 GONE · MF2b (the listeners back inside the panel) → F2 FIRST MOMENT · MF12a (the label
    dropped) → F12 OLD and EDGE · MF12b → F12 FUTURE · MF12c → F12 NEWER. M5c alone left FRESH green: the reconcile's
    own writes still pass the monthly-log guard, so 5c held — the reason M5c-b exists.
- **BL14 — the plan's goal amount** (spec `pbloc-spec-batch-1-v1` v0.6 §2.2, batch 1 build 2 — the reviewer's prototype
  v2, applied byte for byte; six new unit files and one new e2e spec, eleven changed; the suite 2,770 → 2,844 (+6
  skipped), 180 → 186 files; e2e 94 → 97 (+2 skipped). 94 planted bugs — 26 in the engine, 12 in the field and the store,
  12 in the wiring, 44 in the words — each an exact-once edit, red at its listed tests, the files restored and
  md5-checked: `Claude outputs/batch-1/build-2-mutations-v2.json` and `build-2-report.md`):
  - `src/simulation/__tests__/goalAmount.test.ts` (22, new): ⭐ GOAL OFF ×2 (absent, null, junk, zero, negative — every row
    and result field as with no goal; policy-only and cycle-only) · ⭐ GOAL BELOW (a goal never reached: every
    pre-existing field the same; net coins read, never acted on) · ⭐ GOAL STOP ×2 (accumulate, hold: nothing drawn,
    bought or refinanced) · ⭐ GOAL ORDER (Strike first, then Coinbase, to zero, over a sweep's goal months) · ⭐ GOAL HOLD
    (nothing owed: the spare income kept) · ⭐ GOAL NET (the read point: after Coinbase's interest, before Strike's) ·
    ⭐ GOAL REENTRY (no latch) · ⭐ GOAL ZONE (the zone and the breaker stay the price's, over the face grids) · ⭐ GOAL
    BASELINE ×3 (the never-draw world keeps the same goal, read at the same point) · ⭐ GOAL KEPT ×3 (the run's Σ
    `goalHeldUsd` and the baseline's leftover, replayed from its rule; both in all-in equity, bit-identical with no goal;
    a run that clears its loans for less keeps more — a real win, not a tie) · ⭐ GOAL TIE ×5 (at the goal from month 1,
    a tie and never a beat; with the minimum paid from income; never without a goal; the floor is `DUST_USD`; the futures
    count ties apart) · ⭐ GOAL DEFENSE (a goal month over Coinbase's defense line still shifts the same debt to Strike).
  - `src/components/Almanac/__tests__/goalViews.test.ts` (23, new): ⭐ GOAL LINE ×4 · ⭐ GOAL PAIR · ⭐ GOAL WHY ×6 (the
    pause reason; the policy card's headline, "Buy zone"; the verdict's stop clause and sentence; the mixed never-borrows;
    a goal reached later or never keeps the zone's words; no bills) · ⭐ GOAL MARK · ⭐ GOAL WORDS ×3 (δ1–δ3; δ3 is the N8
    sweep's goal twin) · ⭐ GOAL MOVE (δ4 — THE MOVE's over-limit line, read from THE MOVE's facts) · ⭐ GOAL DEFENSE ×2
    (δ-L2's "borrows only for a crash defense" in every sentence; δ-L7's playbook note) · ⭐ GOAL VERDICT ×5 (a tie at the
    goal, its residue of either sign; never "even" without a goal; the kept income counted and named; the faces render
    the tie; the futures say how many tie).
  - `src/lib/__tests__/planGoal.test.ts` (5, new): ⭐ GOAL READ · ⭐ GOAL INPUT · ⭐ GOAL FIELD · ⭐ NET · ⭐ AT.
  - `src/store/__tests__/planGoalStore.test.ts` (12, new; the real store): ⭐ GOAL SEED · EMIT · QUIET · CLEAR · SANITIZE ·
    FOLD · PERSIST · BACKUP · VIEWER (G2-A: the trusted snapshot carries it; the safe one names neither the field nor the
    amount) · SEED RESETS · EDITOR (the setter only in YourPlanSection) · READ (every reader through `planGoalOf`).
  - `src/components/Viewer/__tests__/goalTile.test.tsx` (3, new): ⭐ GOAL TILE ×3 (the words; nothing to show; the tile
    rendered with `renderToStaticMarkup`).
  - `src/components/Settings/__tests__/yourPlanGoal.test.ts` (3, new): ⭐ GOAL FIELD ×3 (saved on blur and Enter; δ-L10,
    the field reads the store back; the hint's words, δ-L9).
  - Changed: `planRun.test.ts` (+3, ⭐ GOAL — one goal for THIS MONTH and the Decision card over the grid × five goals; no
    goal byte-identical; THE MOVE never reads it — renamed in BL32: it reads the goal only to stand down) ·
    `planRunWiring.test.ts` (+3, ⭐ GOAL — the five selectors, memos and
    deps; THIS MONTH's and Daily's goal line; the schedule's mark, THE MOVE's goal read and the tile's gate) ·
    `characterization.test.ts` (108 blob keys; the payload 46 keys, 45 entries; the trusted settings 41, 40 normalized) ·
    `planEvents.test.ts` (`PLAN_EVENT_FIELDS` 41 → 42) · `viewerSnapshot.test.ts` (the trusted key set gains
    `planGoalNetBtc` — a conscious expose) · fixtures only: `cyclingFaceView` and `ownershipFaceView` (mkRow),
    `planMonthView` and `strikeMinimum` (facts), `supportPolicyView` (readings: `atGoal`, `goalDefense`), `futuresFace`
    (`tiesNeverDraw`).
  - e2e, `goal.spec.ts` (3, new): GOAL (Settings sets it; Daily and THIS MONTH read it under and at it; a bad entry
    changes nothing; "No goal" clears it) · TILE (₿0.500 of ₿2.000, "net coins today · 25%", no plan move) · TILE — none
    without a goal.
- **BL32 — the stand-down** (spec `pbloc-spec-batch-1-v1` v0.10 §2.2, batch 1 build 2b — the reviewer's prototype v2,
  applied byte for byte; one new unit file, eight changed; the suite 2,844 → 2,875 (+6 skipped), 186 → 187 files; e2e
  97 → 97 (+2 skipped). 55 planted bugs — 8 in the leaves, 18 in the engine, 9 in THE MOVE, 4 in the builders and the
  Decision face's wiring, 16 in the words — each an exact-once edit, red at its listed tests (236), the files restored
  and md5-checked: `Claude outputs/batch-1/build-2b-mutations-v2.json` and `build-2b-report.md`):
  - `src/simulation/__tests__/goalStandDown.test.ts` (19, new; SYNTHETIC round figures; every engine run asserts
    `policyApplied` first — off, the goal is off too): ⭐ STAND RULE ×2 (`goalStandsDown` — at the goal and both
    balances EXACTLY 0, any other balance a loan still open; `goalOf` — a finite number above zero, else none) · ⭐ STAND
    KEEPS (told to stand down both keeps are 0; junk still keeps everything; absent, the keep as before) · ⭐ STAND MOVE
    ×3 (debt-free at the goal: both keeps 0, Strike straight to cold, Coinbase emptied, the coins conserved; the pause and
    the breaker hold nothing back; already all in cold — nothing to move, dust not worth moving) · ⭐ STAND HOLD ×2 (THE
    MOVE: inside Strike's hold its coins stay, Coinbase's go; the engine: Coinbase's in month 1, Strike's when the hold
    ends, straight to cold) · ⭐ STAND OPEN ×2 (THE MOVE: a loan open — $0.01 included — a goal above the coins, or no
    goal: exactly as without a goal, 56 comparisons; the engine: a month that doesn't stand down moves nothing straight to
    cold and keeps as before, and the cold ledger foots through a stand-down that meets coins still pending from Strike's
    two-hop migrations) · ⭐ STAND ENGINE ×2 (month 1 releases Strike straight to cold and sweeps Coinbase, then nothing
    moves — Strike's coins the first to reach cold; below support and broken alike) · ⭐ STAND CADENCE (a face's
    every-3-months what-if: Coinbase swept in month 1, Strike's coins in month 3, straight to cold) · ⭐ STAND SEIZED ×2
    (after an on-the-way-down seizure; after month 0's month-end seizure, a surviving debt repaid first — nothing moves
    until it is 0) · ⭐ STAND MONEY (only the venues move) · ⭐ STAND LEDGER (Σ (Coinbase → cold + Strike → cold) is the
    cold from both venues) · ⭐ STAND I3 (3,000 random debt-free positions at the goal — every state, held or not, any
    income: month 1 ≡ THE MOVE's `after`, never through Coinbase — beside the 20,001-position I3 sweep without a goal) ·
    the at-goal reading THE MOVE uses is the engine's (an ulp under the goal is at it).
  - `goalViews.test.ts` 23 → 34: ⭐ STAND WORDS ×4 (the one phrase; the why line, the moves to cold, no keeps' sentence,
    no line words (δ1) and the what-if's way back; inside the hold only what moves (δ2) and the hold line, while a dollar
    owed keeps "keep X ₿ on Strike"; all in cold, and a loan open keeps the no-goal card) · ⭐ STAND ROWS ×5 (Today's
    Strike → cold row; the month that repays the last loan stands down — its own Strike → cold, month-end, never through
    Coinbase; a small one "can wait" in both places; "Why this plan?" from the engine's flag — never with a loan open,
    never on a 30¢ loan; no Coinbase loan never "opens one", held or not) · ⭐ STAND LIMIT (δ3 — the Ownership face's
    limit line at a stand-down month; every other month as before; the face renders the helper) · ⭐ STAND COLD (the
    cold card's sentence with the run's applied goal; the Cycling and Unified faces pass it — BL33: `policyColdGoalNote`,
    the rules' second line after the rule, from the run's own goal through `coldCardView`, and the four faces build the
    card from their run).
  - `planRunWiring.test.ts` 22 → 23: ⭐ GOAL — THE MOVE gets the goal too (the Decision face's placement memo passes it
    and depends on it).
  - Changed: `planRun.test.ts` (15 → 15: ⭐ GOAL renamed "THE MOVE reads the goal only to stand down (BL32)" — the grid
    plus four debt-free owners: a loan open, or below the goal, the placement as with none; a stand-down sends every coin
    to cold; ONE hands the builders the goal) · `decisionView.test.ts` (⭐ I13's sixth owner fixture; `strikeToCold`
    joins the row kinds — 12,245 → 12,275 runs) · `cyclingSimPolicy.test.ts` (⭐ I22: both engine calls with the flag;
    the flag assigned once) · fixtures only: `safetyAtSupport` (`goalNetBtc: null` ×3), `cyclingFaceView` and
    `ownershipFaceView` (`mkRow`).
- **BL33 — the goal and cold storage sections** (spec `pbloc-spec-batch-1-v1` v0.13 §2.2c, batch 1 build 2c — the
  reviewer's prototype v2, applied byte for byte; two new unit files and one new e2e spec; six unit files and one e2e spec
  changed; the suite 2,875 → 2,902 (+6 skipped), 187 → 189 files; e2e 97 → 98 (+2 skipped). UI and words only: no
  pre-existing expected figure moved. 42 planted bugs — 13 in the goal section, 11 in Settings' cold group, 18 in the
  cold card — each an exact-once edit, red at its listed tests (54), the files restored and md5-checked:
  `Claude outputs/batch-1/build-2c-mutations-v2.json` and `build-2c-report.md`):
  - `src/components/Almanac/__tests__/coldCard.test.tsx` (14, new; SYNTHETIC round figures): ⭐ COLD VIEW ×7 (the outcome,
    the origins, the moves and the rules in order; the stand-down line only with the goal the run applied, between the
    rule and the reserve's; the reserve's line only when true of the run; the policy off — no rules; the moves line's
    shapes and the one no-reserve sentence; no body when cold can't be non-zero; on the plan's own run the total is the
    run's cold and the parts foot) · ⭐ COLD CARD ×2 (renders exactly the view, the rules folded one a line; the Decision
    card leaves its total to the strip, and a bodiless card is the face's own) · ⭐ COLD FACES ×5 (an `it.each` over the
    four faces — one card, through the one view, with the face's labels and buffer, composing none of the card's
    sentences, never nested — and where each card sits).
  - `src/components/Settings/__tests__/coldStorageGroup.test.ts` (6, new; source-reading — no DOM harness renders
    SettingsMain): ⭐ COLD AS-OF ("Entered <day>, plus N moves since." — never "logged since"; "Not dated yet" for a null
    or unreadable stamp) · ⭐ COLD WORDS (no "anchor", journal or sweep jargon) · ⭐ COLD GROUP (its own group after the
    Strike BLOC's, never behind `hasCbLoan`) · ⭐ COLD FIELD ×2 (the live total, `setColdStorageBtc`, `decimals={8}`,
    named; `NumberInput` names its input only when asked) · ⭐ MENU (the two rows' subtitles).
  - `yourPlanGoal.test.ts` 3 → 6: GOAL FIELD's words are now `GOAL_LEAD` + `GOAL_RULES` (four, the stand-down's phrase
    among them) · ⭐ GOAL FIRST · ⭐ GOAL NOW ×2 (the reading is the tile's — the saved goal, `useViewerSafety(null)`,
    `useNetCoinsToday`, `goalNowView`; `GoalNow` renders exactly the view).
  - `goalTile.test.tsx` 3 → 6: ⭐ GOAL NOW ×3 (with a goal it IS the tile's view; no goal, net coins alone — no bar, no
    negative zero; nothing when net coins can't be read).
  - `cyclingFaceView.test.ts` 135 → 136: ⭐ ONCE (`sweepOffReserveNote` never repeats the card's moves line); its new
    words, and `coldMovesSentence`'s two retitled tests with a neutral fixture.
  - Changed, the count unchanged: `goalViews.test.ts` (34: STAND COLD — `policyColdGoalNote`, and the card's rules from the
    run's own goal through `coldCardView` on all four faces) · `planRunWiring.test.ts` (23: GOAL — the tile's reads and
    gate in `useNetCoinsToday`, one `netCoinsBtc` call, Settings reads the same hook) · `coldWiring.test.ts` (the slider
    inside the card's policy-off fork).
  - e2e: `coldStorage.spec.ts` (1, new): COLD — GROUP (its own group, the live total, what it is made of), ENTER (a new
    total, re-dated), NET (Your plan reads it in net coins today), FACES (one card on each of the four faces; the Decision
    card leaves the total to its strip; the rules folded) · `goal.spec.ts` (3): + NOW (the goal group first; net coins
    today with and without a goal), RULES (the fold and the stand-down's phrase) and the AT reading.
- **BL34–BL35 — a number field saves only what the owner typed, when he says so** (spec `pbloc-spec-batch-1-v1` v0.18
  §2.2d, batch 1 build 2d — F-2c-1, with the plan review's F1; the reviewer's prototype v3, applied byte for byte; one new
  unit file and two new e2e specs; `coldStorage.test.ts` (a comment), `coldStorageGroup.test.ts` (NumberInput's new `save`
  prop) and `coldStorage.spec.ts` (Enter saves the total) changed; the suite 2,902 → 2,913 (+6 skipped), 189 → 190 files;
  e2e 98 → 110 (+2 skipped). One shared component's rules and the swipe-back's blur: no store, sync or figure change. 28
  planted bugs — 12 in the rules, 10 in the wiring, 4 in the fields, 2 in the swipe-back — each an exact-once edit, red at
  its listed unit tests (and, for 23 of them, at the e2e), the files restored and md5-checked:
  `Claude outputs/batch-1/build-2d-mutations-v3.json` and `build-2d-report.md`):
  - `src/components/ui/__tests__/numberInputModel.test.ts` (11, new; SYNTHETIC round figures; no DOM harness renders a
    focus or a blur, so the rules are pure and their wiring is read off the source): ⭐ UNTOUCHED (a click in and out saves
    nothing — at sat precision, past the shown decimals, a stored figure outside the range, a dated field) · ⭐ SYNCED · ⭐
    TYPED (saved, clamped, to its decimals) · ⭐ ONCE (a figure the field shows isn't saved again; unreadable text saves
    nothing) · ⭐ DATED (a dated field's re-entry saves — its save dates it; "Save — dated today") · ⭐ MODES (only a live
    field saves as typed; a button field keeps its typing when left) · ⭐ WIRING (`save` required; the rule; a held figure;
    typing marks the field, focus clears it unless held; leaving, Enter, Save and Cancel; a sync never overwrites a held
    figure; two writers, no third) · ⭐ SITES ×3 (all 45 fields, by file and in order — 11 button, 15 leave, 19 live; every
    file that renders one; Strike's two collateral fields emit the saved figure; a dated figure or a reading has its Save
    button, a plan setting is never live) · ⭐ GESTURE (`EdgeBackGesture` blurs the focused field before a committed
    swipe's `onBack()` and before its forwarded tap's click — F1).
  - e2e: `numberField.spec.ts` (8, new; hermetic — round synthetic figures, prices aborted or stubbed, a fixed day; every
    assertion tagged; all eight red on `8ee997a`'s NumberInput, and the last five on build 2d's first cut): COINBASE (a
    click into the balance, the collateral and the liquidation price and out saves and logs nothing, holds nothing for
    Save, and the Dashboard keeps both figures' interest — on `8ee997a` it went from ~$70,731 and $50,522 to ~$70,006 and
    $50,004, and the collateral logged a reading) · COLD (the cold total keeps its date and its move) · PRICE (the live
    price stays live) · BUTTON (a typed balance saves nothing as typed or when left, is held through a second focus, saves
    once on Save, dated today) · JOURNAL (Cancel restores and logs nothing; Coinbase's collateral logs one reading, on
    Save — none per keystroke) · STRIKE (Strike's collateral logs one balance reading, on Save) · LEAVE (a plan setting
    saves once, on leaving; no Save button; a typed negative saves as 0) · DATED (an unchanged liquidation price,
    re-entered and saved by Enter, is dated today).
  - e2e: `numberFieldSwipe.spec.ts` (4, new; a real touch stream — CDP touch events, since a mouse drag's mousedown blurs
    the field itself; hermetic, every assertion tagged; the first three red on `8ee997a`'s `EdgeBackGesture`): SWIPE (a
    typed plan setting saves once when the page is swiped away) · TAP (… and when a tap on the 20px strip leaves through
    "← Back") · GOAL (the goal field too) · HELD (a typed dated figure is dropped with the page, as designed — nothing
    saved, no Save left over).
  - `coldStorage.spec.ts` (1): ENTER saves the total by Enter (a Save field). `coldStorageGroup.test.ts` (6): its two
    renders pass `save`. `coldStorage.test.ts`: one comment. Counts unchanged.
- **F-2d-1 — a typed plan setting saves when the app goes away, and the edit goes on** (spec `pbloc-spec-batch-1-v1`
  v0.22 §2.2e, batch 1 build 2e — found at build 2d's preview look, on the owner's iPhone: a plan setting typed and then
  left by a switch to another app was lost once iOS closed the app; the reviewer's prototype v2, applied byte for byte —
  v1 ended the edit and put an emptied field's old figure back under the caret (the plan review's finding B); one new e2e
  spec, and one test more in `numberInputModel.test.ts`; the suite 2,913 → 2,914 (+6 skipped), 190 files; e2e 110 → 115
  (+2 skipped). One shared component: no store, sync or figure change. 8 planted bugs, each an exact-once edit, red at its
  listed unit tests and at the e2e, the files restored and md5-checked: `Claude outputs/batch-1/build-2e-mutations-v2.json`
  and `build-2e-report.md`):
  - `src/components/ui/__tests__/numberInputModel.test.ts` (12): ⭐ MODES gains `awaySaves` (only a `'leave'` field saves
    when the app goes away) · ⭐ WIRING (the rule's one writer, `writeTyped`; leaving ends the edit, the app going away
    doesn't) · ⭐ AWAY (new — `NumberInput` saves a focused plan setting on the window's blur or the page turning hidden,
    once for both, without ending the edit, and lets its listeners go).
  - e2e: `numberFieldAway.spec.ts` (5, new; plays the app's side as WebKit does — a bare `blur` on the field and the
    window's blur, then the page hidden — and reads the plan log in the same task; counts saves by their events' ids, since
    a second save of the same figure within 10 s replaces the first event; hermetic, every assertion tagged; HOME and HIDE
    red on `107d3d6`'s NumberInput, HOME and CLEARED on the first prototype's): HOME (saved on the window's blur, in
    `localStorage` at once; once for both signals; the field keeps the typing; nothing more when it is left afterwards;
    nothing when the page is shown) · HIDE (the page turning hidden alone saves) · CLEARED (an emptied field saves nothing,
    stays empty, and saves only what is typed after) · UNTOUCHED (focused, not typed: nothing) · HELD (a typed dated
    figure keeps its typing and its Save, and saves nothing).
- **Batch 1 build 3 — the FIRE engine** (spec `pbloc-spec-batch-1-v1` v0.28 §2.3 — the FIRE plan v0.2's Run 1; its plan
  `Claude outputs/batch-1/build-3-plan.md` and the go appended to it; five new unit files and two goldens;
  `runSellToLive.ts` and `useLivingSimulation.ts` changed by the tax lift only; the suite 2,914 → 2,993 (+6 skipped),
  190 → 195 files; e2e 115 (+2 skipped), unchanged. 31 planted bugs, each an exact-once edit, red at its listed tests, the
  files restored and md5-checked: `Claude outputs/batch-1/build-3-mutations.json` and `build-3-report.md`):
  - `src/simulation/__tests__/fire.test.ts` (43; SYNTHETIC round figures — Appendix A's household is the FIRE plan's own
    invention): ⭐ E4 TARGETS (Appendix A to the cent; equal rates, equal bits) · ⭐ E3 FUNDED · ⭐ SCALE (after tax; it
    meets its mark in the FI month) · ⭐ INFLATION · ⭐ WORKING · ⭐ GAP · ⭐ RETIRED · ⭐ ORDER · ⭐ POOL · ⭐ NEED (this
    month's share; ₿ owned meets ₿ needed in the FI month) · ⭐ FI · ⭐ FI AFTER TAX (the pre-tax reading comes earlier, so
    it can't pass vacuously) · ⭐ RUN OUT · ⭐ NO TIE (one value, in dollars: over 40,000 seeded fixtures and the 68 doubles
    at the start test's boundary no passing draw runs out, and both wrong forms would) · ⭐ CAPACITY (the stop held fixed;
    within $10; monotone) · ⭐ LOWEST · ⭐ PARITY (`goldens/fireParity.golden.json`, its md5 pinned — the reference model
    behind the FIRE plan's §1.3, never regenerated from fire.ts) · ⭐ EDGES · ⭐ NEVER NaN · ⭐ G-FIRE
    (`goldens/fireTimeline.golden.json`, fire.ts's own rows, exact).
  - `src/simulation/__tests__/fireBreakEven.test.ts` (10; tolerance only — Math.pow): ⭐ M3 (the eight values, ±0.001) ·
    ⭐ MONOTONE (8 fixtures × 2 horizons over a 301-point growth grid, each one crossing; the break-even rising with the
    withdrawal) · ⭐ NULL · ⭐ STOP FIXED · ⭐ REASONS.
  - `src/simulation/__tests__/taxes.test.ts` (8): ⭐ TAX RATE · ⭐ TAX FORMULA (bit for bit against the pre-lift expression)
    · ⭐ TAX NET · ⭐ TAX LIVING (every row's tax over 500 Living runs is the pre-lift expression with the literal 0.30, bit
    for bit; both sites call it) · TAX JUNK. `living.test.ts` unchanged and green.
  - `src/simulation/__tests__/cycleReplays.test.ts` (13; synthetic histories — no price series is committed): ⭐ PEAK ·
    ⭐ MONTH-END · ⭐ MONTH-END ≡ BREAKER (1,500 seeded histories against `breakerFromHistory`) · ⭐ TROUGH and RECLAIM ·
    ⭐ SPLICE · ⭐ TAIL · ⭐ EDGES · ⭐ WINDOWS.
  - `src/simulation/__tests__/fireWalls.test.ts` (5): ⭐ APPROX (fire.ts's and taxes.ts's import graph, comments stripped) ·
    ⭐ IMPORTS · ⭐ BELIEF (one belief importer; no simulations; the risk core imports no FIRE module) · ⭐ TEST-ONLY (the
    survival-guard grep's list, found by its pattern).
- **Crash playbook (Run 1)** (every ⭐ proven red by a temporary edit):
  - `cbDefense.test.ts` — the leaves: `strikeReleasableBtc` (⭐ exactly 40% releases to just UNDER 50%; ⭐ 40.01% → 0, the
    hold → 0; a balance of 0 → all of it; junk → 0); `ceilingLiquidationMultiple` (stop ÷ lltv; junk → +∞); `topUpToCbLtv`'s
    release cap (⭐ binds the Strike leg only; ⭐ absent ≡ undefined ≡ a non-binding cap, `toStrictEqual` across the
    fixtures; NaN / negative / ±∞ → no Strike leg, never NaN); `cbDoomedThisMonth`'s release term (⭐ it REPLACES the
    margin term — alive under the margin bound, doomed under the rules; ⭐ absent ≡ byte-identical, non-finite → false).
  - `crashPlaybook.test.ts` (new) — every order (none / topUpFirst / shiftFirst below the depth and at or above support /
    doomed), ⭐ a full top-up records no shift step, cold before Strike, ⭐ the release rules (over 40%, the hold, a binding
    release left just under 50%), ⭐ the fallback only for the shift's shortfall, ⭐ the dust drop, coins and debt
    conserved, `shortfallBtc` > 0 exactly when the line doesn't hold, junk → none.
  - `cyclingSimPolicy.test.ts` — the "crash playbook" block: ⭐ the switches (absent ≡ the playbook across the A5 paths,
    the stress rows and a double-drop sample; policy OFF ignores all three; each non-vacuous on a named fixture);
    ⭐ release rules 1–3 (Strike 46% → no Strike leg; the line full + Strike 36% → month-end Strike LTV < 50%; the hold —
    month 2's premise through the leaf, red by dropping ONLY the hold condition); ⭐ the release-aware doom question;
    ⭐ P9 with 0.05 ₿ (all the cold, then released Strike collateral, no shift; rows before the dip ≡ R's); ⭐ shift first
    below the depth ≡ R; ⭐ the dust drop; no phantom shift after a full restore (the synthetic grid); ⭐ the pre-shift
    reserve with a Strike cap of 40; ⭐ P3 on `reachGrid()[0]`; the repayment-split identity; `firstUnheldMonth`;
    ⭐ **parity** — the engine's month 1 ≡ `crashPlaybook().after`, bit for bit, with every order and step kind; ⭐ G2 under
    the playbook and any depth. The G3 P9 pin moved to `firstDefenseMonth ?? firstTopUpMonth` (the dip is now a top-up).
  - `supportPolicyView.test.ts` — the after-liquidation lines: ⭐ "after Strike" while Strike owes, "first" once it is
    repaid (reach cell 0 — a month-0 seizure, the one way a leftover arises since Policy v2 — months 2–6, then 7–9 and
    repaid at 10), month 0 keeps the words before it, no line says "room at support"; ⭐ the accumulate
    headline (constructed); ⭐ `repaidTail` in the pause reason (P6 and reach cell 0 moved — see the report).
  - `cyclingFaceView.test.ts` — `playbookNote` shapes, `defendedFromSub`, `collateralMovedFlag`, `unheldMonth`, and the
    engine-backed P9 at $4k with 0.05 ₿. `supportPolicyWiring.test.ts` — the face-level pins (Structural guards).
  - `supportPolicyReport.test.ts` (env-gated) — the `-t "crash playbook"` block: pre / R / playbook / anyDepth per set,
    all grids, double drops by first-leg depth, custody, the invariants ("STOP — invariant broken" if either is non-zero)
    and §4 v1.1 applied mechanically.
- **Crash playbook (Run 2 — the Emergency Console)** (every ⭐ proven red by a temporary edit; round synthetic figures):
  - `src/components/Tools/__tests__/crashPlaybookView.test.ts`:
    - the builder: ⭐ pass-through + the four lender constants; ⭐ the stop at support through `effectivePolicyStops`
      (on the plan's limit — C1 in LIVE since the plan of record's Run 1: target 70 → 0.45, 40 → 0.40, every target 40–85 equal to the helper), with a source guard — the module calls
      `effectivePolicyStops(` and holds no inline min (the values alone can't tell the one clamp from a copy);
      ⭐ cold under a satoshi (or junk) → 0;
    - ⭐ Strike's 60-day hold on both sides (60 days back → in hold through the deposit + 60 days; 61 → free); the
      latest deposit sets the dates, a future-dated one counts; other targets, a withdrawal and junk dates never hold;
      the builder's `strikeInHold` agrees;
    - the formatters: ⭐ `fmtStepBtc` FLOORS (a binding release prints `0.59999`, never `0.60000`); ⭐ the float guard
      (`0.3 − 0.25` prints `0.05000`, `0.04999` without it); `fmtStepUsd` (whole dollars, none under $1);
      ⭐ `fmtMultiplePair` widens (0.70× → `0.700` / `0.698`; 0.6975× → `0.6975` / `0.6977`);
    - `waitingCard`: the target–trigger band waits; at the trigger, at or under the target, past 86% and on junk → null;
    - `playbookCard`, one fixture per shape with exact strings: none / junk; ⭐ top up first (LIVE); cold then Strike;
      below the depth; at or above support; ⭐ doomed at the open, saved by the debt shift (held — never doom);
      ⭐ the doom warning (after ≥ 86%, the cold untouched); ⭐ short (the floored release, the named rest); ⭐ an exact
      tie at 86% (not doomed, no step, the whole card `toEqual`, outcome doom); the four gap shapes; the widened
      multiples; no Strike balance;
    - ⭐ the sweep (the spec grid, the waiting card included): no NaN / Infinity / undefined / "$0" / "0.00000 ₿";
      topUpFirst never ends past 86% — a tie AT 86% is possible (the exact-86% ⭐); a held outcome ends at or under
      the target; ⭐ residue cold never moves; non-vacuous (every order and outcome occurs);
    - ⭐ layering: the module imports no power law, cycle model, store or React.
  - `src/components/Tools/__tests__/emergencyConsoleWiring.test.ts` (source-reading): ⭐ the console calls the view's
    four helpers, `crashPlaybook(` and `accruedCbBalance(`, reads the live figures (the Strike balance is
    `advisorActualBlocBalance`) and keeps `plBandsAt(`; ⭐ none of the Phase-1 surface survives in it; ⭐ SettingsMain
    has no "Emergency ceiling" field (deleted in Run 2) and no reader of its setting.
- **Crash playbook (Run 3 — the Monthly Playbook)** (every ⭐ proven red by a temporary edit; round synthetic figures):
  - `crashPlaybookView.test.ts` (extended):
    - `monthPlaybookLine` — one exact whole-object `toEqual` per shape (the `LINE_CASES` table; the `LINE_*` strings
      are the line's, not the card's):
      - none / junk → null;
      - ⭐ top up first (LIVE);
      - cold then Strike;
      - ⭐ three listed steps — premise `result.steps.length === 3`; `.slice(0, 2)` → red;
      - ⭐ doomed at the open, saved by the shift — premise `result.doomed`; doom keyed off `result.doomed` → red;
      - the doom outcome;
      - ⭐ short — `₿0.59999`; `fmtColdBtc` prints `₿0.60000` → red;
      - the gaps: Strike over 40%, a $0.30 line, nothing movable, the exact-86% tie;
      - at or above support.
    - `playbookDepthFor` (deleted in the plan of record's Run 3 with the Outlook legend, its only screen; the
      one-call guard stays, under "the live builder's Coinbase stop at support"):
      - ⭐ it equals the builder's stop at support ÷ 86% for every target 40–85 × plan limits {40, 45, 55, 70} (the plan
        of record, Run 1; `'0.52'` at 65 and `'0.47'` at 40 on the C1 45% limit; a literal → red);
      - ⭐ the module calls `effectivePolicyStops(` exactly once. A second inlined call → red, while the Run 2 presence
        guard stays green.
    - The sweep gains a 72% Coinbase LTV (a waiting card clearly inside the band) and the line:
      - ⭐ the line lists exactly the card's steps — count, order, printed amount — and some line lists three;
      - the line is null iff `'none'`;
      - it has the same outcome kind, gap presence and past-liquidation presence as the card;
      - no NaN / Infinity / undefined / "$0" / "₿0.00000".
  - `monthlyPlaybookWiring.test.ts` (new, source-reading):
    - ⭐ the one label;
    - ⭐ the four label sites render `CB_PAYDOWN_LABEL` and say neither "CB paydown" nor "pay down CB", comments included
      (two sites since the plan of record's Run 2 — "the two Advisor sites", OutlookProjection and AdvisorMain; the test
      also fails if SimpleModeView, DailyModeView or PlanMonthCard names the label, or either bare wording, again);
    - ⭐ the space beside every label expression is kept. JSX drops whitespace at a line break, so "between" ⏎
      `{playbookDepthFor(…)}` renders "between0.70×";
    - ⭐ SimpleModeView builds through `playbookInputFromLive` / `crashPlaybook` / `monthPlaybookLine` / `plBandsAt` on the
      live figures (`strikeBalance: advisorActualBlocBalance`) and holds neither deleted name; since Run 2 it hands the
      line to the card (`crashLine={playbookLine}`), whose status shows `{PLAN_CRASH_TITLE}`, with `crashNote(true)` as a
      foot under the rows (Box 3's suffix retired with the boxes);
    - ⭐ OutlookProjection computes the legend's depth — no typed depth multiple anywhere in its source (`0.70×` before
      Policy v2, `0.52×` since).
    - The plan of record's Run 3 rewrote the file: the label and the Outlook left (runAdvisor is on no screen), so it
      pins that no plan screen says "CB paydown" or "pay down CB", comments included, and that the card's crash line
      builds in `usePlanCardInputs` — which THIS MONTH and the Advisor tab each call once — with neither screen building
      it itself.
- **Policy v2 — Run A (the model)** (every ⭐ red under a named mutation, every file restored and md5-checked):
  - `seizeOnTheWayDown.test.ts` (new) — ONE streaming pass over the kill sweep's grids (a5 with its cash-6 twin, the
    cold rows × seeds 0 / 0.5, the double drops, face-world, synthetic both arms, reach) at the fixtures' policy and at
    C1 (`V2_DEFAULTS`); each run is checked and dropped (counters and the first five violation labels kept), and the
    switch flips run on a stride (every 4th double drop and reach cell — reach cells 0 and 4 are month-0 seizures — and
    every 16th synthetic cell). ⭐ I1 the kill criterion (non-vacuous: fired, hidden, unchanged, same-month and later
    all occur); ⭐ I2 the seizure (the price after the interest, 0.898 of the pool, debt exactly 0, nothing acted, the
    survivor); ⭐ I3 month 1 on — always on the way down, no deficiency, nothing left owing; month 0 the month-end
    reading; ⭐ I4 what the rule retires; I5 absent ≡ on, the policy-off engine ignores it; ⭐ I6 one liquidation price
    (source and values); I8 the month-end F9 (covered pools found by predicate — the old round trip recomputed from the
    breaching row, never a cell index); ⭐ I7 the resolution — equal to the run, all ten reasons reached, the answers
    pinned; `resolveSupportPolicy` has one caller.
  - `cyclingSimPolicy.test.ts` — ⭐ F4's describe (k2 0.72: saved only by the reserve's month-1 top-up; k2 0.5: seized
    with the cold inside). The tests of a mechanism the rule retires run under `MONTH_END` (`{ seizeOnTheWayDown:
    false }`), each beside one line pinning what the default does; the ones whose mechanism is still reachable moved to
    fixtures that open under 86%.
  - ⭐ I9 (`supportPolicyView.test.ts`, F5a), ⭐ I10 (`decisionView.test.ts`, F5b), ⭐ I11 (`placement.test.ts` — C1
    within 0.025 ₿, worse at least once), F5c (`ownershipFaceView.test.ts` — the price, never "at 0.0%"; a 30¢ price
    names no price), F5d (`cyclingFaceView.test.ts` — engine-backed on F4's fixture, plus synthetic).
  - The forbidden-input grep in `cyclingSim.test.ts` names `seizeOnTheWayDown` (red when planted in a component file).
  - `supportPolicyPaths.ts`: `V2_DEFAULTS` and F4's `lineFirstInputs` / `LINE_FIRST_SUPPORT`; `policyFor` stays the
    fixtures' pre-v2 policy.
  - `supportPolicyReport.test.ts` (env-gated) — the `-t "policy v2"` block: PV2-1 (liquidations month-end → rule, fired
    and where the month-end reading liquidated them, Δ yours, month-end breaches and deficiencies m ≥ 1) and PV2-2 (the
    runs each switch moves, rule on · month-end), with the kill criterion as its fidelity check.
- **Policy v2 — Run B (the faces)** (every ⭐ red first — new helpers stubbed with HEAD's behaviour, so each failed on an
  assertion — and red under a named mutation, each an exact-once edit restored from a scratchpad copy and md5-checked):
  - `seizeOnTheWayDown.test.ts` — two checks inside the existing pass (no new runs):
    - ⭐ B1, every seizure price under its month's price — non-vacuous, F11's floor and cap rows both occur. Red with
      `cbSeizurePrice` dropping `postLiquidation ||` (a month-0 seizure's liquidation row is at or above the price).
    - ⭐ B5, `firstOpenPastLltvMonth` — under the applied policy the rule's month (or null) in both readings. On the
      stride's policy-off arm it is the FIRST month rebuilt from the rows (non-vacuous: rescued, same month, later, and
      multi-open runs all occur). Red gated on `seizeOnWay`, recording the last month, and evaluated at month-end.
  - `supportPolicyView.test.ts`:
    - ⭐ `fmtBelowPct`'s table (red dropping the floor or the cap);
    - ⭐ the card's line on synthetic readings (red placing it after the Strike line);
    - ⭐ engine-backed: P1 every month, C1's double drop m13 ("less than 1%"), P6 at C1 m45 ("more than 99%"), reach
      cell 0, and a 60¢-on-2 ₿ row (R9).
  - `cbMetrics.test.ts` — R9: the dust-floor test re-pinned (50¢ on 0.5 ₿ seizes at $1.16; 60¢ on 2 ₿ → null). Red, with
    test 3 and `chartCliffUsd`'s test, dropping the price floor.
  - `cyclingFaceView.test.ts`:
    - ⭐ `chartCliffUsd` (red on the dust floor);
    - ⭐ `openPastLltvNote`'s shapes (red dropping the same-month exclusion or the applied gate);
    - ⭐ engine-backed: P1 × 0.5 from m12 is named, × 0.4 is not (liquidated that month), the 0.6 / 0.6 double drop is
      named (liquidated later), and policy on, none.
  - `ownershipFaceView.test.ts`:
    - ⭐ `liq` is `chartCliffUsd` on every row and null from the liquidation month on (the first face-world cell with a
      month-end liquidation and a deficiency, found by predicate). Red restoring the old formula.
    - ⭐ B6: a 30¢ deficiency is never printed (red dropping the guard).
  - `decisionView.test.ts` — four tests:
    - ⭐ the alert (red dropping the console clause or the validity guard, or pushing the line after the depth line);
    - ⭐ at or past the trigger (red dropping `T < price`);
    - ⭐ F11 and dust — `PLACE`'s fixtures pinned with `strikeCollateralBtc: 0.01`, so nothing moves. ⚠ A bare
      `place({ cbDebt: 0.6 })` sweeps to 1.2 ₿ and is a 58¢ cliff, not a dust case. Red on `pctInt`, on
      `m.liqPrice > 0`, and dropping R11's sliver gate;
    - ⭐ B4: `seedsFromMove` agrees with the run at a Strike liquidation LTV of 1 / 50 / 70 / 0 / 71 / 85% (red with
      HEAD's rule).
  - `decisionWiring.test.ts` — ⭐ ONE `ENGINE_CONTEXT` (red re-declaring `cbLtvCapPct` in `engineInputs`). The
    literal-'cycle' and gate checks moved to `ENGINE_CONTEXT` / `seedsFromMove`. (Since the plan of record's Run 2 these
    pins read planRun.ts too: `PLAN_ENGINE_CONTEXT`, spread by `engineInputsOf`, which declares none of the five.)
  - `supportPolicyWiring.test.ts`:
    - ⭐ each face's "Coinbase seizes" series in the Decision chart's style, and Cycling's `hasCliff` gate (R10; red
      restoring `strokeWidth={2}`, or dropping the gate);
    - ⭐ one formula: `chartOwnershipRows` names no LLTV, and both callers pass `(rows, limitStopPct)`;
    - ⭐ each face renders `openPastLltvNote(sim)`;
    - ⭐ the four deficiency prints are guarded.
  - `cyclingSimPolicy.test.ts` — the G1 golden stores no `firstOpenPastLltvMonth` (G1 compares stored keys; never
    regenerated).
  - `ownershipFaceView.test.ts`'s 14 `chartOwnershipRows` calls dropped their `CB_LLTV`; `supportPolicyView.test.ts`'s
    L375 reads the Strike line at `[2]`.
  - `supportPolicyReport.test.ts` (env-gated, `-t "policy v2"`) — PV2-3 (B5 with the policy off, per grid: flagged ·
    never / that month / later · what rescued month N) and PV2-4 (B1: rows with a cliff, at or above the price, the
    closest, under 1%, 99.5% or more). Fidelity: the field against the rows (policy off) and the rule (policy on), and no
    cliff at or above the price.
- **Engine defense fixes** (16 tests; every ⭐ mutation-checked):
  - `cyclingSim.test.ts`:
    - ⭐ **a liquidation ENDS the Coinbase loop.** The fixture is a V-path (crash → seizure at month 4 → recovery to
      $150k) with defense, sweep 30 and cadence 1. After the seizure: no `strikeToCbBtc`, `cbDebt` grows by
      interest only, and the fee count, fee total and refinanced total equal the run cut off at the seizure.
      Each gate reverted alone goes red (refinance → the month-6 re-borrow; migration → month 10);
    - ⭐ **above an 81.7% stop, no phantom yield.** A stop-84 single crash where the CB top-up runs: no
      `firstSurvivalYieldMonth`, no cut, the reserve is Strike's whole need, and the coin movement is what it
      always was. The premise is stated with the old 5-arg need. Reverting the engine call OR the leaf goes red;
    - ⭐ **unfunded bills**, 4 cases:
      - the stopped branch: $46,000 on a flat $100k (the stop holds from month 2), and $2,000 on REPRO's own
        4-yr path;
      - the drawing branch: the line runs dry under an 85% stop, $3,000 a month;
      - a default budget → 0;
      - `hold` → a gap > 0 while `cycleUnfunded` stays false.

      Every case checks Σ rows, `> 0 ⇒ btcBoughtUsd 0`, and `firstUnfundedMonth`. Zeroing each branch alone goes
      red;
    - ⚠ the A3/A5 guard-only `strikeWorse`/`futile` and the calls pins MOVED with the terminal-liquidation fix
      (see the STRIKE-side evidence bullet). Every Coinbase count is unchanged.
  - `cbDefense.test.ts`:
    - ⭐ `topUpToCbLtv` with NaN cold → `fromColdBtc` 0, no NaN anywhere;
    - `cbSurvivalCollateralBtc(…, stopLtv)`, with the existing tests unchanged:
      - (b) at or below the survival line ≡ the 5-arg value;
      - (c) ⭐ above it ≡ `topUpToCbLtv(...).requiredBtc` at that stop (the two leaves agree on "BTC to reach an
        LTV");
      - (d) NaN / ±∞ / 0 / negative ≡ the 5-arg value.

      (b) and (d) are red only under `tsc` at the old signature, since JS ignores an extra argument.
  - `emergencyModel.test.ts`, the LTV through `ltvOf`:
    - no-debt-no-collateral stays 0 / `'normal'`;
    - ⭐ zero-collateral CB debt → ∞ / `'liquidated'`.

    Reverted, the site goes red, and the `classifyStage` pins don't move (the other two sites were deleted in Run 2).
  - `ownershipFaceView.test.ts`:
    - ⭐ `cycleUnfunded` only in cycle mode;
    - ⭐ `unfundedNote`'s exact cause-neutral sentence.
- **`provisional` clears on a reading** (`provisional-clears-on-reading-spec-v1`, 16 tests; every ⭐ mutation-checked):
  - `dailyMode.test.ts`:
    - ⭐ a reading emits `provisional: false` explicitly;
    - carry-forward → true, no stocks → absent;
    - `sameRollupFields` IGNORES `provisional` (the old "differs … / provisional" case is INVERTED on purpose — never
      restore the compare).
  - `dailyModeStore.test.ts`:
    - ⭐ adding a reading clears the flag (the ReviewSheet promise);
    - ⭐ a legacy key-less entry and ⭐ a stale `true` are both inert to the reconcile;
    - self-heal un-signs the month (LD4, pinned);
    - delete → true again;
    - F1 pins Correction 1's `sameRollupFields` premise;
    - ⭐ 3b: a past-dated reading leaves current collateral at 0.6 (the mutation double-counts to 0.7) and records no
      `btcHeld`.
  - `calendarModel.test.ts`: ⭐ `readingTargetDate` (4 cases).
  - `eventSheet.test.ts`: ⭐ `readingCollateralPolicy`, `readingComplete`'s waiver, and the builder omitting (never 0).
- **Ledger cold total** (`ledger-cold-total-onboarding-date-spec-v2`, 7 tests):
  - `ledgerCold.test.ts`:
    - ⭐ logged/unlogged split;
    - ⭐ the footing invariant;
    - the visible total is unchanged;
    - the four footnote rows;
    - ⭐ one residue at all three sites (the premise is asserted first);
    - ⭐ `COLD_EPS` hides no satoshi, and `fmtColdBtc` never prints a real move — or a zero — as `0.00000`/`-0.00000`.
  - `recordedCollateralStore.test.ts`: ⭐ a backdated onboarding records collateral in TODAY's month; month 1 has no
    row.
- **Daily-month collateral correction** (`daily-month-collateral-edit-spec-v2`, 15 tests):
  - `monthlyLogForm.test.ts`:
    - ⭐ `source` preserved, never forced;
    - ⭐ only null removes;
    - byte-identical carry-through;
    - ⭐ the strict parser rejects `'0.42abc'` / `'-1'` / `'1e-3'` / sub-satoshi / > 21M;
    - ⭐ the durability truth table.
  - `recordedCollateralStore.test.ts`:
    - ⭐ a write to a SIGNED daily month lands (M2 satisfied);
    - ⭐ `stable` survives a re-roll, starting signed so the LD4 reopen is real;
    - `fragile` is overwritten;
    - ⭐ the carry-forward re-tracks (SE1);
    - a reading wins;
    - Clear record;
    - ⭐ the classifier matches real re-rolls on all 5 fixtures;
    - ⭐ the `stable` hint's second clause (delete / backfill).
- **Paydown badge** (45 tests — 33, plus 12 from paydown-badge-followup spec v2, listed in the last sub-bullet):
  - `src/simulation/__tests__/paydownPeak.test.ts` — sweeps both engines:
    - the sweep is non-vacuous (it reaches paid, partial and undefended months);
    - ⭐ peak ≥ settled, strictly greater when a paydown fires;
    - ⭐ a paydown ⇒ peak > ceiling;
    - peak > ceiling with an income budget ⇒ a paydown (deliberately NOT a biconditional);
    - ⭐ ∞ peak at zero collateral, with the `blocLtv` dependency written into the test (A3).
  - `src/simulation/__tests__/paydownState.test.ts`:
    - the four states, each via the real engine; ⭐ partial and ⭐ undefended;
    - the float boundary;
    - `paydownReadout`: ⭐ the ledger wins on a closed month, ⭐ the in-progress month keeps the plan;
    - ⭐ `deriveForMonth` paydown = `blocPaydown` with the allocation summing to income (sweep);
    - ⭐ the decoupled case.
    - (Both left with `deriveForMonth` in the plan of record's Run 3 — no screen had called it since Run 2.)
  - `src/components/Playbook/__tests__/playbookView.test.ts`:
    - badge text and tone for every state;
    - no state says "triggered";
    - ⭐ the narrative's hit clause reports the peak;
    - partial and undefended sentences;
    - the quiet sentence byte-identical.
  - **Spec v2 — `noCollateral` + the figure rule** (every ⭐ mutation-checked):
    - `paydownState.test.ts`:
      - ⭐ the guard runs FIRST (moving it below `paydown > 0` → `'defended'` → red);
      - ⭐ A2 through the engine (month 1 of a fresh install draws unbacked and pays OFF, so `displaySettledLtv` is 0;
        month 2 is `defended`);
      - ⭐ the stuck case reads ∞ (`displaySettledLtv` returning `blocLtv` → red);
      - `peak === 0` is quiet;
      - the `isLtvFigureStressed` table;
      - `displaySettledLtv` is the identity when there is collateral.
    - `paydownPeak.test.ts`: ⭐ the figure rule is equivalent to `state ∈ {partial, undefended}` on every sweep row — this
      BLOCKED the `:213` deletion until it passed.
    - The plan of record's Run 3 deleted `displaySettledLtv` and `isLtvFigureStressed` (no screen since Run 2) with their
      table, identity and figure-rule tests; A2 and the stuck case keep their engine assertions (the state, the balance,
      the engine's own 0).
    - 5e (batch 1, D5-A): `runAdvisor` left the code, and with it every engine half here. `paydownPeak.test.ts` keeps
      runBLOC's sweep and its zero-collateral month (10 → 4); `paydownState.test.ts` keeps the four states' own
      classifier checks — their "through the real engine" lines went — and drops A2 and the stuck case (14 → 12).
    - `playbookView.test.ts`:
      - ⭐ a projected `LTV ∞ · drawn with no collateral behind it` (dropping the substitution → red);
      - ⭐ in progress keeps the LEDGER figure + `now · plan:` (substituting in progress → red);
      - ⭐ a real runBLOC zero-collateral month is `noCollateral`, and its narrative says none of "no income left",
        "back to 15%", "well below", "0.0%" or "Infinity";
      - the runAdvisor-shaped narrative names the paydown with no %;
      - "triggered" is covered for all five states.
- **Coinbase debt events** (42 tests):
  - `src/simulation/__tests__/cbDebtRollup.test.ts`:
    - `flowVenue` — ⭐ a legacy target-less draw still rolls up (flipping the default to `'cb'` goes red);
    - ⭐ a mixed month keeps a CB borrow out of `expensesActual`; ⭐ a CB-only month rolls up to `{}`;
    - `unreconciledCbFlows` (a)–(f) — ⭐ backfill-before-anchor excluded, ⭐ a Strike-only reading doesn't reconcile;
    - characterisation of pre-existing defect 1, plus its no-op control.
  - `src/store/__tests__/cbDebtEvents.test.ts`:
    - ⭐ a CB borrow THEN a Strike draw → `expensesActual` = the Strike draw; ⭐ the same for paydown;
    - ⭐ a CB-only month creates nothing, and manual/confirmed months stay so;
    - ⭐ the venue-flip edit re-rolls the OLD month (the `monthOf(before)` union);
    - characterisation of pre-existing defect 2.
  - `src/components/Daily/__tests__/cbDebtSheet.test.ts`:
    - ⭐ a Strike flow keeps its exact key set; ⭐ no loan collapses to Strike; ⭐ a CB flow is written alone;
    - the fee comes from `cbBorrowFee` across the bracket break;
    - ⭐ `rebuildEditedFlow` keeps the venue;
    - the stale-balance note and the labels.
  - `calendarModel.test.ts`:
    - the old field-by-field `streams` assertions are now one whole-object `toEqual`;
    - ⭐ mixed-venue `buildMonthRollup`.
  - `src/lib/backup/__tests__/validateCbFlows.test.ts`.
- `src/simulation/__tests__/advisorPricePath.test.ts` — 4 since 5e (batch 1, D5-A): the three month-1-step tests below
  (`cycleConvergencePath`'s own, nothing else pins them) and ⭐ invariant 3 — GONE, turned around: every non-test
  .ts/.tsx under `src/` (more than 200, the engine's old file among them) is read, and none defines or calls
  `runAdvisor`, `deriveAdvisorStart`, `getTier`, `getTierColor`, `getTierLabel`, `runCoinbaseLoan` or `classifyLtv`;
  `runAdvisor.ts` still exports `getCurrentStrategyMonth`, `isStrategyComplete` and `getNdpStatus`. Its history, (12)
  until 5e: It opened with the operating-plan
  GOLDEN, captured at HEAD 07ab7a2 BEFORE the engine edit (monthly + ltvTriggered mid-year inline snapshots), and the
  equivalence no-path ≡ explicit-CAGR path (full rows). Then:
  - a path overrides the CAGR and reaches the LTV math;
  - indexing is months-elapsed (startingMonth 5);
  - degenerate entries ([], short, NaN, 0, negative, Infinity) fall through to the CAGR;
  - rising vs falling diverge (monthly strategy — ltvTriggered can tie at target);
  - ⭐ the NAMED month-1-step trap at fixed UTC dates: the sign flips with the anchor, m≥1 sits ON the curve,
    mid-2029 is not monotone, and the step lifts month-1 CB LTV;
  - ⭐ invariant 3 (the plan of record's Run 3; it replaced the grep guard that only OutlookProjection hands runAdvisor a
    pricePath): every non-test .ts/.tsx under `src/` — more than 200 files, a non-vacuity floor — is read, and only
    `runAdvisor.ts`'s own definition contains `runAdvisor(`; no screen calls the engine, which stays one release as the
    comparison engine. *(The goldens, the pricePath tests, the engine step and this form of invariant 3 left with the
    engine in 5e.)*
- `src/components/Advisor/__tests__/outlookView.test.ts` — DELETED in the plan of record's Run 3 with `outlookView.ts` and
  the Outlook (it held 7: the subtitle Record, the signed `lineStep`, `footerCbLtv`)
- `src/simulation/__tests__/coldStorage.test.ts` — `deriveColdStorage` (8):
  - no cold events → the anchor exactly;
  - the (date, ts) boundary — the rev-1 date-only rule would lose a move logged after re-typing the total;
  - with no anchor, every move sums;
  - sign comes from the kind, and other targets are ignored;
  - the result is never NaN or negative;
  - `coldMovesSinceAnchor` agrees with the derive;
  - the strike and cb derives are unaffected by cold moves.
- `src/store/__tests__/coldStorage.test.ts` — (7):
  - the paired setter shares ONE ts;
  - re-entering the live total is lossless;
  - a cold move creates no month and keeps manual + confirmed months as they were (the BUG1 class);
  - the trusted snapshot ships the DERIVED cold total — the anchor stays in settings, `coldStorageBtcAsOf` is
    stripped, and the safe snapshot ships none;
  - a `SETTINGS_FIELDS` tripwire;
  - a grep guard that no component reads the raw `coldStorageBtc` anchor.
- `src/components/Daily/__tests__/eventSheetCold.test.ts` — (9):
  - a no-loan cold deposit stays cold and is written ALONE;
  - 'cb' still collapses to strike without a loan;
  - the three-way `COLLATERAL_TARGET_RULES` and the target-venue withdraw cap;
  - `totalHoldingsAfter` — the transfer double-count is a decision, shown before save;
  - the cold log labels.
- `src/simulation/__tests__/cyclePath.test.ts` — the 4-yr cycle path (23): `CYCLE_LOW_MULT` derived; trough ≡
  support compared as PRICES (relative, 1e-12); exact multiples at every turn (pins exactness, not the exact-hit
  shortcut — the interpolation is exact there without it); monotone between turns; the ms phase shift
  translates all 14 turns × 25 shifts exactly (incl. 2034-07-31); clamps + never NaN; the plConvergencePath
  mirror; `cycleTurnsInHorizon` (rows 1/36/48 on the 2026-09-12 default; ties → later pinned by a 2026-08-20
  start, since the 09-20 tie lands on row 1 via the snap either way; row-0 snap; no row 0 over two years of
  starts); the drawdown gap (Support `=== 0`, cycle ≈ −52%); and an engine run on a synthetic position that
  liquidates inside the 2029→30 descent while the same position on Support never does
- `src/components/Almanac/__tests__/resetMirror.test.ts` — grep-style guard: each face's lens-reset dep array ⊇
  its `engineInputs` deps minus `startDate` (16 — four faces, Cycling, Ownership, Unified and Decision, four each). Proven red on
  `coldBufferPct` before that fix, and again on `strikeCapPct` across all three faces before this one. Since the plan of
  record's Run 2 its regexes accept the Decision face's builder call (`engineInputsOf({ … })`) as well as the parents'
  object literal, and the cold check accepts the face's fact `coldBtc: s.openingColdBtc` (the seeding ternary moved into
  `engineInputsOf`, pinned by decisionWiring)
- `src/lib/crypto/__tests__/cryptoClient.test.ts` — Phase 2a crypto worker. In node `typeof Worker === 'undefined'`, so every op takes the SYNCHRONOUS in-thread FALLBACK (byte-identical to pre-2a). Fallback round-trip encrypt→decrypt at `logn:1` returns the original sk; wrong passphrase → `CryptoError` `kind:'passphrase'`; malformed input → `kind:'malformed'`; **caller-buffer safety** (after `nip49Encrypt(sk,…)` the caller's `sk` is NOT zeroed — the internal-copy contract); pure helpers `encode{Encrypt,Decrypt}Request` (op/field names + transfer list) and `classifyWorkerFailure` (known kinds passthrough, unknown → `'generic'`). The worker itself (real Worker + WebKit) is device-gated, not unit-tested
- `src/lib/nostr/__tests__/disconnect.test.ts` — R2c-6b, the three teardowns as a contrast set (6 cases; `escapeHatch.test.ts`'s `window.location.reload` + localStorage shims, installed before the store import). Seeds a VERIFIED local owner, then: **`signOutLocal`** retains the identity (`nostrPubkey`/`nostrSigningMethod`/`nostrAuthEnabled` → lands on `LocalUnlockGate`, not the login screen), retains `writerKeyWrapped`/`writerKeyWrapMeta` (something is left to unlock), ⭐ **retains `keyProvenance` + `backupVerifiedAt`** (a verified key stays verified across sign-out — no backup ladder, no nag), and clears only `nostrSigner`/`isAuthenticated`/`nostrLogin` + reloads once. **`reconnectNostr`** shows the SAME retention (proving `signOutLocal` added its flag without altering the shared teardown NIP-46 depends on). **`disconnectNostr`** CLEARS pubkey/method/`keyProvenance`/`backupVerifiedAt` — the contrast that gives "Sign out" and "Remove local key" their different weights; if a future edit collapses the two teardowns, this fails. **`signOut(method)` dispatch** — the three teardowns are same-module siblings (un-spyable from `signOut`), so each arm is pinned by its unique store fingerprint, with `nostrAuthEnabled` seeded FALSE as the discriminator (only `signOutLocal` sets it): `'local'` → auth true + pubkey/key/provenance retained; `'nip46'` → pubkey + provenance retained, auth still false, `nostrLogin` cleared; ⭐ `'nip07'` → pubkey/method/provenance/`backupVerifiedAt` all **null**, i.e. **NOT `reconnectNostr`** (whose retained pubkey would let `useNostrAutoRestore` silently re-authenticate through the extension — the regression this test names); `null` → no-op, no `reload()`. Plus `signOutConfirmMessage` copy-truth: a PIN key is never promised a biometric, and the nip07 string makes no identity-retention claim. **R2c-6b remanence contrast** (seeds `personal-bloc-store` + `personal-bloc-onboarded` + `bloc-device-tag` on the shim): ⭐ `disconnectNostr` WIPES the blob AND the onboarded flag (the latter is what shows the fresh entry fork — blob-only would be a half-fix) while retaining the device tag; `signOut('nip07')` wipes too (it IS disconnectNostr); `signOutLocal` + `reconnectNostr` RETAIN both — the pin that fails if anyone unifies the teardowns. All three wipe assertions go red with the `wipeLocalPlanData()` call removed (verified). Plus `identityForgetConfirmMessage`: both normal branches name the local-data removal + the unsynced-changes loss; ⭐ the `neverSynced` branch NEVER says "stays on the relay" (a generated + unverified key has no relay copy) and names the action it warns about
- `src/lib/store/__tests__/wipeLocalPlanData.test.ts` — R2c-6b, **the key inventory as an executable contract** (in-memory `localStorage` + `sessionStorage` shims, installed before the import): `it.each` over the 9 plan-scoped localStorage keys + the 1 sessionStorage key (all removed) and the 3 device-level keys (retained — `bloc-device-tag`, since 5e `bloc-btc-candles`, the price chart's public prices, and since BL96 `bloc-viewer-removals`, the removals a viewer's device was told of); `leaves nothing behind but the device-level keys` (a whole-map equality — a NEW app storage key that nobody classified fails HERE); ⭐ `removes personal-bloc-onboarded, not just the blob` (the half-fix pin); idempotent + never throws on an already-clean device
- `src/lib/__tests__/bufferAliasing.test.ts` — R2c-7b, the executable form of the R2c-7a **`.slice()` Critical Constraints row** (3 cases, pure, no React). Reconstructs the hazard: a `Uint8Array` in a struct (React state) + a consumer that PERSISTS its argument then zeros it in a `finally` before throwing (`establishLocalOwner`'s real ordering — wrap+persist BEFORE deriving the pubkey). **ALIASED** → the throw zeros `state.sk` in place, and the retry persists 32 ZERO bytes (a corrupted credential for an identity that never existed). **COPIED** → `.slice()` sacrifices the copy, `state.sk` survives, the retry persists the real key. Plus `.slice()` is a copy not a view. ⚠ It does NOT exercise NostrAuthGate's retry (no render harness — house rule); it makes "copy a buffer you're about to zero" fail loudly if a refactor deletes the copy as redundant
- `src/lib/backup/__tests__/recoveryFile.test.ts` — R2c-7b pure file builder (10 cases): plaintext-words body, plaintext-nsec body, encrypted-ncryptsec body (`(ENCRYPTED)` + names the passphrase, and does NOT say "never share it" — a different mitigation); a `PERSONAL BLOC RECOVERY KEY` header precedes a blank line + the artifact for ALL THREE kinds (the header is the honest mitigation for a plaintext artifact — never droppable by kind); exactly one trailing newline; filenames per kind (plaintext → `DO-NOT-SHARE`, encrypted → `-encrypted` and NOT `DO-NOT-SHARE`, `qr` → `.png` keeping the marker)
- `src/lib/nostr/__tests__/ncryptsec.test.ts` — R2c-7a-fix, the two layers that let the Recovery-key tab tell a malformed payload from a wrong passphrase (15 cases, real `nip49` output, `logn:1` so scrypt stays fast). **Layer 1 `isWellFormedNcryptsec`:** a real encrypt output → true; **a full handoff token (`ncryptsec + ':' + npub`) → false** (the exact input R2c-7a misreported as "Wrong passphrase" — it still prefix-matches as `encrypted`, so only the shape gate catches it); truncated / bare nsec / trailing newline / uppercase / garbage → false; **a 1-char typo PASSES** (documented hole — length + charset intact → Layer 2 owns it); `NCRYPTSEC_LENGTH === 162` pinned across `logn` 1/8/16 (a silent length change would disable the gate; `logn:20` is omitted — 2²⁰ scrypt rounds blow the 5s timeout for zero extra coverage, and `logn` is one payload byte so it cannot affect length). **Layer 2 `classifyNcryptsecError`:** `decrypt(valid, wrongPass)` → `'passphrase'`; broken checksum / wrong prefix / full token → `'malformed'`; a non-Error throw → `'malformed'` (safe default); discriminates on `'invalid tag'` specifically
- `src/store/__tests__/backupNagDismissed.test.ts` — R2c-2 session-transient dismissal (mirrors `remotePlanFound.test.ts`): default `false`; absent from `buildSettingsPayload`; **EXCLUDED from `partializeState`** (persisting it would keep the nag dismissed across launches, defeating the ladder); `dismissBackupNag()` sets true. NO module latch (single writer)
- `src/lib/__tests__/backupGate.test.ts` — R2a-1 pure predicate (6 cases): `'generated'`+null → false; `'generated'`+ts → true; `'imported'`/`'external'`/`null` → true (the last IS the legacy grandfathering); `backupVerifiedAt: 0` → true (the check is `!= null`, not truthiness)
- `src/store/__tests__/backupGate.test.ts` — R2a-1 store plumbing (24 cases since 4e): field posture (both default null; `backupVerifiedAt` IN `buildSettingsPayload`, `keyProvenance` NOT; both ride `partializeState`); `setKeyProvenance` write-once (a different non-null → ignored + warns "already set"; the SAME value → silent no-op — an establish retry must not warn; `null` clears, then a new provenance sticks; **R2c-6-final: writes through to standalone `personal-bloc-provenance` [stamp writes, `null` clears], and an ignored write-once conflict never touches it**); **bypass 1 — `gateHydratedIdentity` prefers the standalone provenance over the blob (⭐ escape-hatch survival: blob has NO `keyProvenance`, standalone `'generated'` → `keyProvenance:'generated'` → `isBackupGateSatisfied` FALSE, still gated; standalone wins even when the blob disagrees). Both go red if the `gateProvenance ??` line is removed (verified);** `setBackupVerifiedAt` (an authed stamp sets the field, emits a plan event and marks `planDirty`; a PRE-AUTH stamp — onboarding's quiz-pass, before K3 — sets the field only, nothing dirty, no event; the `null` teardown clear marks nothing dirty and emits nothing); 4e — the latch on the apply paths that remain (neither `hydratePrefs` nor `applyViewerSettings` can write it — not a null, not a stamp — while a sibling field still lands; a peer's real stamp arrives through the fold, `applyPlanFold`); gate integration (**the interim K2 bridge stamp pair → satisfied** — this fails loudly at R2c if the bridge line is removed without a ceremony replacing it; generated-unverified → gated; both-null legacy → satisfied; `gateHydratedIdentity` nulls both on the signed-out branch while non-identity data passes through, and leaves both alone when signed in); publish guards (4e: `publishPlanEventsNow` bails at the gate BEFORE `setNostrSyncing`, `planDirty` held for the ceremony; `publishPrefsNow` likewise). ⚠ Assert warn CONTENT, not call count — zustand's persist middleware warns on every `set` under node ("storage is currently unavailable")
- `src/simulation/__tests__/gestureModel.test.ts` — Gesture & Motion System pure state machine (35 cases, node/no-DOM): slop (sub-slop stays tracking; tap→cancelled); **R2c-3 capture-on-arm contract** (DraggableSheet's y/8/24 config: tap down→up → cancelled [never armed → usePointerDrag never captures → native click survives]; 20px<24 → axisLocked; 30px≥24 → armed = the capture frame); axis-lock (x dominates → axisLocked; ratio < 1.4 → cancelled; wrong dominant axis → cancelled); **P1 arm-on-lock** (single move past slop+armThreshold → armed; single-move flick commits via velocity); arm/disarm both directions; commit-by-distance + commit-by-velocity (real timestamps) + release-below-both → cancelled; velocity 3-sample window math + 0-guards (<2 samples, Δt=0) + window bounded at 3; primaryDelta per axis; rubberBand f(0)=0/monotonic/asymptote<max/sign-preserving; terminal identity from committed & cancelled; cancel from every non-terminal phase. **P1.3 resolveScrollClaim** (7 cases): claim at scrollTop 0+down, no claim scrolled, no claim up-at-top, stays claimed once claimed even if scrollTop later >0, two-way release at dyClaim≤0, re-claim after release, + the claim-BASELINE case (claim after 180px travel → release at 20px back up from the claim point, dyClaim=−20, NOT 180 from touchstart). (DraggableSheet + usePointerDrag/haptics/useReducedMotion DOM behavior defers to the device gate.)
- `dailyMode.test.ts` (Strategy-Month Calendar Fix block) — calendar-anniversary `bucketEventToMonth` (Jun-1 start: Jun 30=M1, **Jul 1=M2**, Aug 1=M3; Jan-31 start short-month clamp Feb 28=M2; `strategyMonthIndex` unclamped <1 pre-start / =13 at start+12mo = the completion signal) + `strikeCollateralDelta` (strike ±, ignores cb/non-collateral, honors the bucket fn — calendar vs `legacyBucketEventToMonth` place a boundary deposit in different months) + `sameRollupFields` (0≡absent; undefined-entry↔empty-fresh; differ on amount/stock/provisional). `dailyModeStore.test.ts` reconcile block: a boundary event M1→M2 empties the stale M1 daily entry + creates M2, second run idempotent, flag set; **Correction 1** — a boundary strike deposit re-rolls BOTH neighbors even when every `sameRollupFields` key matches (the collateral-delta comparison caught it); `monthBucketReconcileDone` default-false / rides partialize / absent from `buildSettingsPayload`. `collateral.test.ts` fixture re-expressed in calendar terms (`startMonthsBack(4)` → deterministic Month 5).
- `src/simulation/__tests__/readingAnchors.test.ts` — §5b Readings-Unification pure `deriveReadingAnchors`: guard (date ≥ asOf; null asOf always applies; idempotent already-anchored → empty patch), select-by-DATE-not-ts (edited older reading with a newer ts does NOT win), delete/date-move fallback (date+value proxy re-points to the survivor; no survivor → unchanged; KNOB-SET IMMUNITY — unrelated same-day delete whose value ≠ the knob-set anchor doesn't clobber), cbLiqPrice omit/present, Strike-only reading leaves CB anchors alone. (`dailyModeStore.test.ts` §5b block: add re-anchors advisorActualBlocBalance/cbLoanBalance/cbLiquidationPrice + asOf=today; `setDayLog` merge folds cbCollateralBtc but NOT the balance anchors; delete-fallback; `advisorActualBlocBalanceAsOf` synced/default-null/stamped. `eventSheet.test.ts`: `reading.cbLiqPrice` omitted when blank/0, present when entered, never on a collateral move.)
- **Hotfix 1 — the journal's order** (spec `pbloc-spec-hotfix-1-v1` — audit A2-1, A2-2, A2-3, A2-4 from Hardening 1; the
  suite 2,766 → 2,818 (+6 skipped), 175 → 178 files; e2e unchanged. Every ⭐ red under its named mutation, spec §5):
  - `src/simulation/__tests__/journalOrder.test.ts` (24, pure) — `orderTs`; ⭐ A2-1 the Coinbase collateral by date, then
    `orderTs` (edited, restored, backfilled; same day; a tie to the later in the list; the cache); ⭐ exact ties as each
    ts rule had them (≥ to the later in the list, > to the first); ⭐ A2-4 a month's close,
    the carry-forward and `correctionDurability` on the same reading; ⭐ A2-3 the LD6 pair stays inside its reading, edited
    or restored, and the anchor by place; HJ-04 (Hardening 1's held GAP) a backfilled deposit is not re-summed; the other
    "after" rules — `unreconciledCbFlows`, the cold anchor, `deriveReadingAnchors` — and the prefill; ⭐ `ownReadingAfterEdit`
    (the change in whole sats, a withdrawal, found by place after earlier edits, and nine nulls); ⭐ SWEEP — 400 random
    journals (Strike, Coinbase and cold moves with and without their readings, borrows, pledged buys, backfills, several
    saves a day), a third of each re-saved unchanged and the list re-ordered by ts: every figure unchanged, the sweep
    reaching re-saves, backfills, LD6 pairs and the cold anchor's own day.
  - `src/store/__tests__/journalOrderStore.test.ts` (23, the REAL store) — the audit's probes with their own figures:
    ⭐ A2-1 P1 (the Mar 25 collateral 2 stays current after the Mar 5 typo is fixed), P12 (no crash day), Undo, backfills;
    ⭐ A2-4 P1/P2 (month 3 closes on Mar 25, month 4 carries it); ⭐ A2-3 P5 (₿1.12 — the sheet's own readout — not
    ₿1.22), P7 (delete ₿1.1, Undo exactly ₿1.1), a second correction, a withdrawal, two Strike moves a day, an unchanged
    re-save, a move logged alone, a Coinbase move's reading, a past-dated pair; the corrected pair wins a merge both ways;
    the morning reading edited, or deleted and restored (the balance anchors, the collateral), a Coinbase borrow and a cold
    move inside their anchors.
  - `src/lib/backup/__tests__/validateJournalOrder.test.ts` (5) — ⭐ A2-2 P4 (no collateral: the month's LTV ∞, the file
    null, the backup validates); `strikeLtv` null yes, missing or another type no; the other required figures still
    refuse null; ⭐ `at` rides the file, and a non-finite `at` is a malformed day event.
  - `buyDollarsStore.test.ts`'s KILL2 (×9) — the edited buy gains `at` (its old ts) beside its usd and ts: still nothing
    else moves.
- **N1 — an edit keeps a reading's Strike collateral as recorded** (spec `pbloc-spec-n1-reading-collateral-v1` — BL39;
  the suite 2,818 → 2,827 (+6 skipped), 178 → 179 files; e2e 89 → 92 (+2 skipped). Every ⭐ red under its planted bug,
  `Claude outputs/n1/n1-mutations.json` — 20, M2 and M4 equivalent):
  - `src/components/Daily/__tests__/eventSheet.test.ts` — the N1 block (6): ⭐ POLICY none (not required, no fallback) ·
    ⭐ POLICY figure (required, its own figure — 0 included — never today's total) · POLICY adds (today's and a past-dated
    add as before) · ⭐ SAVE none (no `strikeCollateral`, whatever the field holds — today's total, 0 or empty) · ⭐ SAVE
    figure (the field's figure; empty → its own; 0 kept) · SAVE as before (byte-identical to the old inline rebuild: id,
    date and ts, the LTVs ÷100, today's price, the CB block only on a reading that has one).
  - `src/store/__tests__/editedReadingStore.test.ts` (3, the REAL store; the sheet's adds through the real builder, its
    edit through the real rebuild) — ⭐ PROBE (spec §1: ₿1 on Mar 1, deposits of 0.1 and 0.2 added for Mar 10 and Mar 12;
    fixing the Mar 10 reading's balance with the field at today's total leaves ₿1.3, not ₿1.5) · ⭐ FIGURE (a reading that
    records ₿1 keeps it, and its month's `btcHeld`, when its balance is fixed: ₿1.2, not ₿1.4) · ⭐ SAFETY
    (`emitBalanceReading({ strikeBal })` records none; an edit keeps none; the total and the month's `btcHeld` unchanged).
  - `e2e/editedReading.spec.ts` (3; today's journal: a reading of ₿1, a Safety-card balance after it, a ₿0.2 deposit
    alone after both — today's ₿1.2 is no reading's figure) — ⭐ E NONE (premise ×2 · the field hidden · the note · Save
    on · stored without `strikeCollateral` · the trio still ₿1.20000) · ⭐ E FIGURE (premise ×2 · the field reads
    1.00000000, not 1.20000000 · kept on Save · the trio still ₿1.20000) · E PAST (a past-dated add: the field hidden,
    the past-date note, never the edit's).
  - Red first (the three test files alone on `82722e1`): vitest 8 red — POLICY none and figure on their assertions, the
    three SAVE and the three store tests "is not a function" — and POLICY adds with the 34 existing tests green; e2e
    (`--retries=0`) E NONE red (the field is there), E FIGURE red (`1.20000000` — every reading edit showed today's
    total), E PAST green.
- **Batch 1 build 4 — the FIRE face** (spec `pbloc-spec-batch-1-v1` v0.33–v0.35 §2.3 — the FIRE plan v0.2's Run 2; its plan
  `Claude outputs/batch-1/build-4-plan.md`, with the go and the fix-up appended to it; five new unit files and one e2e
  spec; the suite 3,108 → 3,175 (+6 skipped), 214 → 219 files — 65 new `it`s, and `coldWiring.test.ts` 11 → 13, its
  per-face checks run on FireFace — then 3,175 → 3,178 with the fix-up's three (⭐ CAPACITY STATES, ⭐ TINY, ⭐ FOLD and
  LINK); e2e 118 → 128 (+2 skipped; the base's 118 ran as 117 passed + 1 flaky), the fix-up's three PILL checks inside an
  existing test. 41 planted bugs — build 4's 35 and the fix-up's six, M36–M41 — each an exact-once edit, red at its
  listed tests, the files restored and md5-checked: `Claude outputs/batch-1/build-4-mutations.json` and
  `build-4-report.md`):
  - `src/components/Almanac/__tests__/fireFaceView.test.ts` (26; round invented paths — exact figures only where the path is
    + − × ÷, the return factor and the replays' tails to a tolerance): ⭐ DATES (≡ `futuresView`'s `monthYear` over a sweep)
    · ⭐ SAVINGS (signed) · ⭐ BUFFER (the spending) · ⭐ RETURN · ⭐ TAX · ⭐ POSITION ≡ NET COINS (2,000 seeded positions,
    bit for bit) · ⭐ POSITION · ⭐ WORDS (since the fix-up, the ⓘ's last sentence — (b′)'s correction) · ⭐ LASTS THROUGH ·
    ⭐ EDGES · ⭐ TINY (the fix-up: a little owned, under the 0.05-year floor — "Less than a month of spending funded." and
    "You: less than a month"; nothing at all stays "nothing owned") · ⭐ STOP HELD (a crafted replay path on which a
    re-resolved "at FI" would move) · ⭐ LOWEST · ⭐ ALL THREE · ⭐ CAPACITY STATES (the fix-up: the stop first — no stop
    month, a stop past the horizon, a working gap — over all four history states, the runs built as the face builds them,
    empty without a stop inside the horizon; never "couldn't be replayed") · ⭐ HI BINDS · ⭐ BUFFER (the capacity: × 1.1 is
    the engine's to the cent, equal at 0, the buffer said) · ⭐ HISTORY · ⭐ BREAK-EVEN · ⭐ GAPS · ⭐ TODAY'S DOLLARS · ⭐ SCALE
    · ⭐ MILESTONES ×2 (horizons 240, 120 and 30; the views a partition) · ⭐ BANNED (60 s; over households that reach a zero in Other assets,
    ₿ owned, Portfolio and Years funded: "$0", "$0.00", "₿0", "₿0.000", "0.0 years", the banned words, NaN, Infinity,
    undefined, "all N years").
  - `src/components/Almanac/__tests__/fireReplays.test.ts` (4; a synthetic history, a flat level an era under invented
    tops): ⭐ SPLICE AT STOP · ⭐ NO STOP · ⭐ REASONS · ⭐ HORIZON.
  - `src/components/Almanac/__tests__/fireWiring.test.ts` (23, source-reading): ⭐ C8 · ⭐ LAST and UNGATED (build 4b:
    ⭐ DEPLOY GATE) · ⭐ THIRTEEN ·
    ⭐ BELIEF · ⭐ NO SIM · ⭐ NO FETCH · ⭐ WRITES · ⭐ RESET · ⭐ SHARED INFLATION · ⭐ TEST-ONLY (the survival-guard grep's
    list, read by its pattern, over every FIRE file — sources, CSS, tests and the e2e) · ⭐ POSITION · ⭐ ANCHOR · ⭐ HORIZON ·
    ⭐ CLAMP · ⭐ STABLE (the read memoised on `s.fireInputs`; no call or literal in the engine-input or reset dependencies)
    · ⭐ RESET MIRROR · ⭐ VIEWER · ⭐ SITES · ⭐ CSS · ⭐ FOLD and LINK (the fix-up: `<details className={styles.fold}>` and
    the credit's `styles.link`, both composed from `CyclingFace.module.css` — its pointer, its ' ›' marker and
    `--text-secondary`) · ⭐ DOCK LAST · ⭐ I31 · ⭐ WORDLESS.
  - `src/lib/__tests__/fireInputs.test.ts` (7): ⭐ DEFAULTS ×3 · ⭐ READ RULE ×4.
  - `src/store/__tests__/fireInputsStore.test.ts` (7, the REAL store; distinctive typed figures): ⭐ PERSISTED · ⭐ LEAK
    (the settings payload, the backup, both snapshot tiers, the prefs, the plan events) · ⭐ LISTS (the six) · ⭐ SETTER ·
    ⭐ RESTORE · ⭐ SEEDS · ⭐ WIPE.
  - `controlDockView.test.ts` +1: ⭐ FIRE-TABS.
  - `e2e/fire.spec.ts` (10; the clock fixed at 12 Oct 2026, a manual $100,000 and ₿2 on Strike, a synthetic history stubbed
    — round invented tops on real dates; the seed runs once a tab, so PERSIST's reload keeps what was typed): ⭐ PILL
    (since the fix-up, three computed styles too: the Assumptions' cursor a pointer, its `::after` marker " ›", and the
    credit link's colour, `--text-secondary`'s rgb(208, 208, 208)) · ⭐ TILES · ⭐ REPLAYS · ⭐ FAILED · ⭐ OFFLINE · ⭐ DOCK ·
    ⭐ STRESS HOLDS · ⭐ PHONE TABLE · ⭐ NO SIDEWAYS · ⭐ PERSIST.
  - Moved on purpose (the go's list): `numberInputModel.test.ts` SITES (45 → 56 fields; [11, 15, 19] → [11, 26, 19]) ·
    `fireWalls.test.ts` BELIEF's importers (the view, the replays and `lib/fireInputs.ts`) · `supportPolicyView.test.ts`'s
    view-module walls (`fireFaceView.ts`; the pattern widened) · `milestones.test.ts` FACES and its import ·
    `stressAnchor.test.ts` (five faces) · `coldWiring.test.ts` FACES · `decisionWiring.test.ts`'s last pill
    (`entries.length - 2`) · the characterization's two `it`s (109 keys; the seed's `fireInputs: null`).
  - Red first: each new test file ran red before its module landed. `fireFaceView.ts` was written before its test, so it
    was moved aside, the test run red, and the file restored by md5. The fix-up's three tests came with the reviewer's
    prototype; its six planted bugs each undo one fix and turn its test red (M36–M37 CAPACITY STATES, M38 TINY, M39
    WORDS, M40–M41 FOLD and LINK and e2e PILL).
- **Batch 1 build 4b — the FIRE face off the public app, and its hover box** (spec `pbloc-spec-batch-1-v1` v0.39–v0.40
  §2.3 — BL42, BL41; its plan `Claude outputs/batch-1/build-4b-plan.md`, with the go appended; Light, no planted bugs; one
  new unit file; the suite 3,178 → 3,182 (+6 skipped), 219 → 220 files; e2e unchanged, 128 (+2 skipped)):
  - `src/lib/__tests__/fireDeploy.test.ts` (2): ⭐ DEPLOY RULE ×2 — shown with neither flag, and with a value other than
    '1' (`'0'`, `'true'`, `''`, `' 1'`, `'11'` — as App.tsx's and AppShell's own `=== '1'` reads); hidden at `VITE_LANDING`
    '1', `VITE_DEMO` '1', both, and either one with the other `'0'`.
  - `fireWiring.test.ts` 23 → 24: ⭐ LAST and UNGATED became ⭐ DEPLOY GATE — the entry last and spread on
    `FIRE_ON_THIS_DEPLOY`, the one FIRE entry, never on `hasCbLoan`, `halving` first; the env read once, where the pill is
    built (the rule's call in the hub, `import.meta` twice there, the rule's one call across `src/`, no FIRE source reading
    `import.meta` — every env check on comment-stripped code, so a doc comment can't turn it red); unreachable where hidden
    (the fallback effect; the constant read three times). New ⭐ ONE DEFINITION — the two `<Line>`s' `stroke` and
    `strokeDasharray`, the legend's two spans and `FireTip` read `FIRE_LINES`; `LineMark` dashed only for a dashed line; no
    colour literal in any of them, and no `var(--btc)` or `var(--text-secondary)` in the face; the view, comments stripped,
    spells each once, inside `FIRE_LINES` (the Milestones' ₿ owned cell reads it too); the marks composed from
    `CyclingFace.module.css` (14 px, a 2 px top border in `currentColor`; dashed). `SOURCES` gains `lib/fireDeploy.ts` and
    `FIRE_FILES` its test, so NO SIM, NO FETCH and TEST-ONLY read them.
  - `fireFaceView.test.ts` 26 → 27: ⭐ HOVER BOX — `FIRE_LINES` (₿ owned: `--btc`, solid; ₿ needed: `--text-secondary`,
    `'5 4'`); on month 0 and on a gap month, the two ₿ rows carry those same objects and the dollar rows `null`; a gap row
    keeps its line.
  - Moved on purpose: `fireWiring.test.ts`'s LAST and UNGATED — its expected last entry, now the spread (BL42). Nothing
    else moved.
  - Red first (the four test changes alone, on `2e4d351`): `fireDeploy.test.ts` didn't load, its module missing;
    `fireWiring.test.ts`'s DEPLOY GATE and ONE DEFINITION red, and NO SIM and TEST-ONLY through their non-empty checks while
    `lib/fireDeploy.ts` was missing (NO FETCH green); `fireFaceView.test.ts`'s HOVER BOX red — `FIRE_LINES` read as
    `undefined`, so the file loaded; the other 46 green (`build-4b-logs/red-first.log`).
- **Batch 1's follow-ups — the whole-branch review's findings** (spec `pbloc-spec-batch-1-v1` v0.44–v0.45 §5; its plan
  `Claude outputs/batch-1/follow-ups-plan.md`, with the go appended; Standard, on `main`; no new files; the suite 3,182 →
  3,194 (+6 skipped), 220 files; e2e 128 → 129 (+2 skipped). 14 planted bugs, each an exact-once edit, red at its listed
  tests, the files restored and md5-checked: `Claude outputs/batch-1/follow-ups-mutations.json` and
  `follow-ups-report.md`):
  - `fireFaceView.test.ts` 27 → 33: ⭐ CUT · ⭐ CUT EDGE · ⭐ CUT ONE · ⭐ CUT ORDER · ⭐ CUT SWEEP (F-1 — through the
    replays' crossing, on a month-end history of round prices whose lows are 10–14 month-ends after each top; the sweep's
    shown side against the engine's own capacities on the same paths, in the same run — never a stored figure a tail
    feeds) · ⭐ LIMITS (F-3). BANNED reaches the cut state (its three phrases among the texts); BREAK-EVEN's two lines
    moved (F-2). Every fixture reading carries its own path's low (`lowAfter`), so none is cut.
  - `fireReplays.test.ts` 4 → 5: ⭐ LOW — each replayed path carries the leaf's `troughMonth`; a cycle that didn't replay,
    none.
  - `planGoal.test.ts` 5 → 9: GOAL INPUT's '2,5' moved to 2.5 (D-2) · ⭐ GOAL INPUT — a comma decimal · ⭐ GOAL INPUT —
    every input the field took before (the old rule frozen, over every string of up to five characters: it takes 4,817,
    none moves) · ⭐ GOAL TEXT ×2 (D-4 — the cases; the round trip over every goal under 100 sats and a sweep to 21M ₿).
  - `planGoalStore.test.ts` 12 → 13: ⭐ GOAL TEXT — a blur with nothing typed writes no plan event (the setter's unchanged
    check, `planInputsSlice.ts:91`).
  - `e2e/fire.spec.ts` 10 → 11: ⭐ CUT (the dock's Horizon at 120 months, At FI month 110: all three cut); REPLAYS'
    break-even line moved.
  - Moved on purpose: `planGoal.test.ts` L31, `fireFaceView.test.ts` L303–304, `e2e/fire.spec.ts` L116. Nothing else
    moved.
  - Red first (the five test files alone, on `c488c65`): vitest 13 red — CUT, CUT EDGE, CUT ONE and CUT SWEEP (the
    capacity shown where it is cut), LIMITS, BREAK-EVEN, BANNED (at "reaches the cut state", its old checks green), LOW
    (no lows), GOAL INPUT ×2 ('2,5' and '0,5' not goals), GOAL TEXT ×2 and the store's ("goalText is not a function") —
    and 47 green, CUT ORDER and the frozen copy among them; e2e REPLAYS and CUT red, 9 green — CUT's first run red at its
    own locator (the Horizon's value and its max label both read "20 yr"), fixed in the test and run again
    (`follow-ups-logs/red-first*.log`).
- **Customization (BL15) — one Settings page, and the venue colours** (spec `pbloc-spec-batch-1-v1` v0.48–v0.50 §2.4, §6;
  its plan `Claude outputs/customization/customization-plan.md`, with the go appended; Heavy, the reviewer's prototype
  v3.1 applied byte for byte; the suite 3,194 → 3,245 (+6 skipped), 220 → 223 files; e2e 129 → 130 (+2 skipped). 33
  planted bugs — 29 in the unit tests, 4 of them also turning the e2e red — each an exact-once edit, red at its tagged
  tests, the files restored and md5-checked: `Claude outputs/customization/mutations-v3.json` and
  `customization-report.md`):
  - `src/lib/__tests__/venueColors.test.ts` (25, new; pure — tolerances and thresholds, never an exact golden on
    `Math.pow` / `Math.cbrt`): ⭐ TOKENS ×2 (the defaults, the status colours and the four surfaces are `tokens.css`'s) ·
    SHARMA ×2 (CIEDE2000 on the published Sharma–Wu–Dalal pairs, both ways; symmetric, zero on itself) · WCAG · DEFAULTS
    ×2 · EXEMPT ×3 (a venue's own default skips the status test, and only its own) · SWATCHES ×2 (each passes; any three
    different pass together) · REFUSE ×5 (each reason in order, each bar refusing what a weaker bar would pass, the words)
    · SWEEP (4,105 colours × 3 venues: the rule is exactly its three measures) · CLEAN · RESOLVE ×5 (the rule at the sink:
    a lone failure, a clash with a default, two clashing venues in any order and the cascade, every palette the picker can
    store, 3,000 stored prefs) · SINK.
  - `src/store/__tests__/venueColorsStore.test.ts` (17, new; the REAL store, the real prefs publish — its relay write
    captured as the wire carries it — and the real receive path): ⭐ SET · REFUSED · RULE (2,460 cases) · DEFAULT / RESET ·
    UNCHANGED · HIDDEN · NEVER (no colours in the prefs object, the backup or the trusted snapshot until chosen; {} once
    reset) · ROUND TRIP · OLD WRITE · FRESH AFTER OLD · JUNK · NULL · LATER · LWW (the limit) · BACKUP · VIEWERS · NO BUMP.
  - `src/components/Settings/__tests__/venueColorsWiring.test.ts` (9, new; read off the source): ⭐ TOKENS ONLY ×3 · STAYS
    · SURFACES · ONE PAGE ×2 (v3.1: the row's plain subtitle, and the viewer's early return to `ViewerSettings` before the
    row — no viewer reaches the page) · SINK · PICKER.
  - `e2e/customization.spec.ts` (1, new; a fixed day, live prices aborted, the history stubbed): ⭐ CUSTOMIZE — one page; the
    colour a venue wears stores nothing; a swatch recolours Daily's cold figure; a refused swatch writes nothing and says
    why; a reload keeps the pick; "Back to the default colors".
  - Moved on purpose — the five pins: `planEvents.test.ts` (PREFS_FIELDS 4 → 5), `characterization.test.ts` (the settings
    payload 46 → 47 keys; v3.1 also its trusted snapshot's comment, 47 → 42), `viewerSnapshot.test.ts` (the trusted key
    set + `venueColors` — a CONSCIOUS EXPOSE), `planMonthView.test.ts` (the venue map reads the venue tokens),
    `coldStorageGroup.test.ts` (the page anchor `'display'` → `'customize'`). Nothing else moved.
  - Red first (the reviewer's, on `main` with the new and changed tests alone — spec §6.2, §6.6): the rule's and the
    store's files can't load (no `venueColors` module); the wiring 8 of 9 red (its ninth, STAYS, the same on `main`); each
    moved pin red, one test each; the e2e red at "ONE PAGE the row"; v3.1's new ONE PAGE assertion red with the viewer's
    early return removed.
- **The Almanac grid (BL40, BL45) — the hub opens on its faces as a grid** (spec `pbloc-spec-almanac-grid-v1` v1.0;
  Standard, the reviewer's prototype applied byte for byte; the suite 3,245 → 3,255 (+6 skipped), 223 → 224 files; e2e
  130 → 138 (+2 skipped). 22 planted bugs — 19 through the unit tests, 20 through the e2e — each an exact-once edit, red
  at its tagged tests, the files restored and md5-checked: `Claude outputs/almanac-grid/mutations-grid.json`):
  - `src/components/Almanac/__tests__/almanacGrid.test.ts` (10, new; the rule pure, the wiring read off the source): ⭐
    CATALOGUE (every face once, its name, its group) · ORDER (your plan's, then bitcoin's, as picked) · GATES (each of
    the three gates on its own faces, all eight combinations) · PILLS (the grid offers exactly the faces the pill row
    did — the pill row's rule kept as the reference) · GROUPS (never a heading over nothing) · GRID (the default is the
    grid; the link's face opens from outside; no face mounts on the grid) · ONE RULE (the hub's gates go to the rule; no
    gate of its own; the fallback to the grid) · BACK (a face reports its way to the grid; the link's does not; the ring)
    · SHELL (Branch I's chain; full mode's hub) · ICONS (one drawing a face, no two alike, decorative).
  - `e2e/almanacGrid.spec.ts` (8, new; every test that opens a plan face aborts live prices and stubs the history):
    ⭐ GRID (the groups, the order, three to
    a row, every icon its own, no face mounted) · GATED (no loan: its three faces gone; a logged month: the Ledger) · OPEN
    (a tile, ← Almanac, the ring drawn and moving) · SWIPE (a face → the grid → out) · LINK (the plan's link: ← Back or one
    swipe to THIS MONTH; ← Almanac to the grid) · INSIDE (the Decision face's link to Cycling moves inside the hub) · FULL
    (full mode: five to a row; a face and back) · NARROW (two to a row at 320, three at 360 and 390; no name broken or
    cut).
  - `e2e/helpers.ts` gains `openAlmanacFace(page, name)` — the grid's way to a face, by "← Almanac" first from a face —
    and every face spec opens its faces through it: `navigation.spec.ts` (the face-nav tests rewritten for the grid: the
    hub opens on the grid; the Halving Clock, then the Cycle Clock, by their tiles; the drag test on the Halving Clock;
    the gated-face skip over every face the grid offers but Decision and FIRE; the edge swipe from the grid),
    `futures.spec.ts`, `controlDock.spec.ts`, `milestones.spec.ts`, `coldStorage.spec.ts`, `fire.spec.ts` (PILL: the FIRE
    tile last in Your plan) and `planOfRecord.spec.ts` (PATHS: the grid, not the Halving Clock, once the hub is left).
  - Moved on purpose — the hub's pins: `fireWiring.test.ts` (DEPLOY GATE on the FIRE tile and `faceShown`; THIRTEEN's
    union in `almanacGrid.ts`), `decisionWiring.test.ts` (I21: the branch's `openFace`; the Decision tile ungated, first),
    `planEdgesWiring.test.ts` (GATE: the console's tile, "Emergency", on the loan) and `planYearWiring.test.ts` (PATHS:
    the grid read at mount; both modes pass `initialFace`). Nothing else moved.
  - Red first (the reviewer's, on `main`'s app code with the new and changed tests and the two new modules alone, unwired
    — spec §4): the hub's pins red at their tags — GRID, ONE RULE, BACK and SHELL, DEPLOY GATE, I21's branch, PATHS — while
    the rule's own tests pass on the module; the e2e red at all eight: GRID, GATED, OPEN, SWIPE, LINK, INSIDE, FULL and
    NARROW.
- **The Almanac's header (2026-10-31) — nothing between the header and the page; on a face the header's "Almanac" is
  the way to the grid** (spec `pbloc-spec-almanac-header-v1` v1.0, on the grid's branch; Standard, the reviewer's
  prototype applied byte for byte; the suite 3,255 → 3,257 (+6 skipped), 224 files; e2e 138 → 139 (+2 skipped). 13
  planted bugs — 9 through the unit tests, 13 through the e2e — each an exact-once edit, red at its tagged tests, the
  files restored and md5-checked: `Claude outputs/almanac-header/mutations-header.json`):
  - `almanacGrid.test.ts` 10 → 12: ⭐ TITLE (new — the hub hands the header the way to the grid on any face, the plan's
    link's too, and null on the grid; the eyebrow only where no header names the hub; full mode's link; no row of its
    own on a face; the shell's state, its stable setter and the title's two forms) · BADGE (new — once, heading
    Bitcoin). Moved: GRID (`renderFace` in the grid's place), BACK (the "← Almanac" button gone), SHELL (the report
    carries `registerTitleLink`).
  - `e2e/almanacGrid.spec.ts` 8 → 9: ⭐ TITLE (new — the grid's first heading 16px under the header; the badge once, at
    the right of Bitcoin's heading, on its line; a face's first line where the grid's was, the header's height kept; no
    "← Almanac", no badge on a face; the header's "Almanac" to the grid, the ring, still in the Almanac; no link on the
    grid). Moved: OPEN and LINK (the header's "Almanac" for "← Almanac"), FULL (the eyebrow's link, none on the grid;
    the badge; a face where the grid's first heading was), GRID and NARROW (the tiles read as `button[class*="tile"]` —
    the badge is a button inside the grid's `nav`).
  - `e2e/helpers.ts` — `openAlmanacFace` goes back by the button named "Almanac"; `navigation.spec.ts` — the gated-face
    test likewise, and two comments. Nothing else moved.
  - Red first (the reviewer's, on the branch's app code at `7366719` with the new and changed tests): the unit test 4 of
    12 red — GRID, TITLE, BADGE and SHELL; the e2e red at TITLE, OPEN, LINK and FULL — GRID, GATED, SWIPE, INSIDE and
    NARROW pass, reading the old grid the same way — and at `navigation.spec.ts`'s three tests that go back from a face
    through `openAlmanacFace`.
- **The header's way out, named (BL47, 2026-10-31) — "← Dashboard" or "← Journal" for where it goes; the Almanac's
  never itself** (spec `pbloc-spec-back-label-v1` v1.0; Standard, the reviewer's prototype applied byte for byte; the
  suite 3,257 → 3,266 (+6 skipped), 224 → 225 files; e2e 139 → 144 (+2 skipped). 17 planted bugs — 17 through the
  unit tests, 14 through the e2e (three — a viewer's "Home", the preview's name, the viewer checked before the Almanac
  — the dev server can't reach) — each an exact-once edit, red at its tagged tests, the files restored and
  md5-checked: `Claude outputs/back-label/mutations-back.json`):
  - `src/components/Layout/__tests__/backPlace.test.ts` (9, new; the rule pure, the wiring read off the source): ⭐
    NAMES (the owner's journal by its view, every tab but the Almanac's) · VIEWER ("Home", whatever the view) · PREVIEW
    · ALMANAC (a Settings trip from the Almanac goes back to it, for anyone) · EXIT (never the Almanac itself; so never
    named so) · WIRED (both headers say the rule's name; no bare "← Back") · EXIT WIRED (the Almanac's button and its
    swipe leave by `almanacExit`; Settings' swipe keeps `previousTab`) · ORDER (the branches the rule mirrors) · GUARD
    (the hidden-tab guard is full mode's, re-run on a switch of mode — Claude Code's F1).
  - `e2e/backPlace.spec.ts` (5, new): ⭐ DASH (from the Dashboard: "← Dashboard" in Settings, on the grid and on a
    face; a tap opens the Dashboard) · JOURNAL (from Daily: "← Journal"; a tap opens Daily) · MONTH (from THIS MONTH:
    "← Journal"; a tap opens THIS MONTH) · NOWHERE (full mode's Almanac → the brand menu's Settings → the simple view:
    "← Almanac"; the Almanac then says "← Journal" and leaves — by its "←", and by its swipe from the grid; the swipe's
    proof is the Almanac gone, since its under-layer shows the journal while it animates) · HIDDEN (the five journal tabs
    hidden, no loan: simple mode opens the journal, both "←" go where they say; full mode still opens the first tab shown).
  - `e2e/helpers.ts` gains `headerBack(page)` — the header's "←" by any of its five names — read by every spec that left
    by "← Back": `navigation.spec.ts` (tap forwarding), `planOfRecord.spec.ts` (three), `coldStorage.spec.ts`,
    `goal.spec.ts`, `customization.spec.ts`, `numberField.spec.ts`, `numberFieldSwipe.spec.ts` (TAP) and
    `almanacGrid.spec.ts` (the header's bottom); LINK reads "← Journal" by name.
  - Moved on purpose — `almanacGrid.test.ts` TITLE (Branch I's "←": the way out, named) and SHELL (the swipe from the
    grid: `almanacOut`); `planEdgesWiring.test.ts` GATE (the guard's dependencies carry the mode). Nothing else moved.
  - Red first (the reviewer's, on `3618327`'s app code with the new and changed tests and `backPlace.ts` alone, unwired):
    the unit tests red at WIRED, EXIT WIRED and GUARD, TITLE and SHELL, and GATE — the rule's own five pass on the
    module, and ORDER on AppShell; the e2e red at all five of `backPlace.spec.ts` (HIDDEN: simple mode opened on the
    Almanac), and at the twelve that leave by the header — `navigation`'s
    tap forwarding, `planOfRecord`'s PLAN and PATHS, `almanacGrid`'s TITLE and LINK, `coldStorage`'s COLD, `goal`'s GOAL,
    `customization`'s CUSTOMIZE, `numberField`'s COINBASE, BUTTON and DATED, `numberFieldSwipe`'s TAP — each waiting on
    the header's new name. Seventeen of the 69 tests in the nine files.
- **The Almanac on a computer (BL46's A, 2026-11-01) — from 1200px the faces are a list beside the open face** (spec
  `pbloc-spec-almanac-desktop-v1` v1.0; Standard, the reviewer's prototype applied byte for byte; the suite 3,266 →
  3,270 (+6 skipped), 225 files; e2e 144 → 155 (+2 skipped). 17 planted bugs — 16 through the unit tests, 15 through
  the e2e — each an exact-once edit, red at its tagged tests, the files restored and md5-checked:
  `Claude outputs/almanac-desktop/mutations-list.json`):
  - `almanacGrid.test.ts` 12 → 16: ⭐ WIDTH (new — from 1200px; the list's footprint read off the CSS, 192px; a 960px
    face fits beside it in full mode; the control bar's own 1024) · FIRST (new — the face last open while the list
    shows it, else Decision, in all eight gate combinations; non-vacuous) · LIST (new — the drawn groups as buttons, the
    open one marked, its icon and name; the hub's name only where no header gives it) · KEEP (new — one tree both sides
    of 1200: the two wrappers, `display: contents`; the list's face kept as the open one; the session's last face in
    memory only). Moved: GRID (the face on screen is `shown`, in its wrapper), BACK and TITLE (none in the list), BADGE
    (one element, under Bitcoin's heading in the list).
  - `e2e/almanacList.spec.ts` (11, new; every test aborts live prices and stubs the history): ⭐ LIST (at 1280 the
    grid's faces in its order, Decision first and marked, its face beside the list; no grid page, no link; the header's
    "←" leaves) · ONE CLICK (a face in place, the list kept) · GATED (no loan, no log: the grid's faces for that plan) ·
    SWIPE (one stroke out) · STAY (the list in view after a 1,500px scroll) · AGAIN (the face last open on return; a
    reload, Decision) · EDGE (1199 the grid, 1200 the list; the list's face kept on narrowing; a face's element kept
    across 1200 both ways) · FULL (full mode: the list's title, Decision, one click, the switch; under the tab bar after
    a scroll) · BADGE (under Bitcoin's heading, over its first face, inside the list) · FIT ×2 (at 1200, simple and
    full: room for 960px; each face its own width; nothing sideways; the plan faces' bar one line, over the face;
    non-vacuous).
  - Moved on purpose — `e2e/almanacGrid.spec.ts` FULL (1280 → 1199px, the widest window the grid serves); a comment in
    `e2e/helpers.ts` (`openAlmanacFace` finds a face in the list as well). Nothing else moved: `controlDock`,
    `milestones` and `navigation`'s computer tests reach their faces through the list at 1280 and 1440, unchanged.
  - Red first (the reviewer's, on `a04a1fc`'s app code with the new and changed tests and `almanacGrid.ts`'s two new
    exports alone, unwired): the unit tests red at GRID, BACK, TITLE, BADGE, WIDTH, LIST and KEEP — FIRST passes on the
    module; the e2e red at all eleven of `almanacList.spec.ts`, while `almanacGrid.spec.ts`'s nine pass — the grid as
    before.
- **Trusted viewers in the Almanac (BL48, 2026-11-01) — a trusted viewer opens the hub from his home's bar; a safe
  viewer never** (spec `pbloc-spec-trusted-viewers-v1` v1.4; Heavy, the reviewer's prototype applied byte for byte, then
  the pre-merge independent check's fix, v1.3, the same way; the suite 3,270 → 3,300 (+6 skipped), 225 → 229 files; e2e
  155 → 164 (+2 skipped). 54 planted bugs — 54 through the unit tests, 29 through the e2e — each an exact-once edit, red
  at its tagged tests, the files restored and md5-checked:
  `Claude outputs/trusted-viewers/mutations-viewers.json`):
  - `src/components/Layout/__tests__/viewerAccess.test.ts` (7, new; the tier pure, AppShell's wiring read off the
    source): ⭐ TIER (by the last snapshot applied — trusted without a safe block, safe with one, none for the owner or
    before the first; all eight states) · OPENS (the owner and a trusted viewer, never a safe or a waiting one;
    non-vacuous) · ONE READ (AppShell asks `viewerAccess` once each) · HOME (a viewer's home takes the Almanac tab
    unless it opens; the way in on the home and the under-layer, trusted only) · PAGES (a viewer's Settings and Almanac
    are simple mode's pages, before the full-mode shell) · PUT BACK (the effect takes `activeTab` and `previousTab` off
    the Almanac) · BAR (Home · Almanac · Settings, the middle one only when handed its way in).
  - `src/components/ui/__tests__/viewerWhatIf.test.tsx` (4, new; rendered to static markup over a mocked store — a server
    render reads zustand's initial state): ⭐ LOCK (a viewer's field, slider and switch lock outside the Almanac; the
    owner's never) · WHAT-IF (inside the hub's provider live, inside FIRE's locked again) · ONLY THERE (the provider in
    the hub and FIRE's face, nowhere else) · ONE READ (the three inputs ask `useViewerLocked`, no `viewerMode` of their
    own).
  - `src/lib/__tests__/ledgerColdViewer.test.ts` (4, new): ⭐ ONE RULE (`coldMovedOf` — the journal on the owner's
    device, the owner's copy on a viewer's, never his own journal) · ROUND TRIP (the owner's months through the
    snapshot's JSON and the check read the same) · CHECKED (a whole month ≥ 1 and a finite number, or dropped; nothing
    valid → null) · FACE (the Ledger reads the rule; no Copy CSV or Download for a viewer).
  - `src/components/Almanac/__tests__/viewerAlmanacWiring.test.ts` (6, new): ⭐ WRITES (the hub's import closure, the
    store excepted, names only the listed store functions — two reads, the viewer's own tools, three writes no viewer
    reaches; checked against the real store's functions; a face that names a new one fails it until it is decided) ·
    WAYS IN (the pre-merge independent check: fails on a store module imported for anything but the hook or a type,
    `useStore` other than `useStore(` or `useStore.getState().name`, `getState()` not followed by a name, an inline arrow
    selector returning or indexing its state; each rule sees its plant. It reads text — comments stripped, imports by
    quoted relative path — and the re-check of the fix found thirteen ways past it and WRITES alike: a new store access
    is still the review's) · COPIES (no
    copy, download or print of the schedule for a viewer, V5 A) · PIN (Scenario's Pin row and drift line the owner's
    only; the viewer's framing) · NO WORD (the family word the first viewer's examples used — in no file git would
    commit, the docs included; the file builds it from its letters, so it passes its own sweep) ·
    PREVIEW (the banner reads no roster label).
  - `almanacGrid.test.ts` 16 → 19: ⭐ OWNER ONLY (FIRE leaves a viewer's hub before any gate) · NOTE (over every plan
    face a viewer gets but the Ledger; never the owner) · WHAT-IF (the faces inside `ViewerWhatIf` true) — new; moved:
    GATES, PILLS and ORDER (a fourth gate, a viewer's device — sixteen combinations), ONE RULE (the hub reads four), GRID
    and KEEP (the face inside the provider), FIRST's title. `viewerSync.test.ts` 11 → 14: ⭐ DEMOTE flipped on purpose —
    it pinned the bug (a safe snapshot cleared nothing, D13); now the wipe first, then the safe block (by
    `invocationCallOrder`); new ⭐ COLD ×2 (the trusted apply raw-sets the checked copy; an older snapshot's none → null)
    and ⭐ OWNER (`applyViewerSnapshot` is a no-op off `viewerMode`); since the independent check its trusted fixtures
    carry the plan (`PLAN`) — nothing they assert moved. `viewerSnapshot.test.ts` 16 → 17: the trusted
    shape gains `coldMovedByMonth`; new ⭐ COLD (the Ledger's own rule over the owner's journal; the safe payload never
    carries it). `clearViewerData.test.ts` 2 → 4: its test tagged ⭐ WIPE — it now resets `viewerColdMovedByMonth` and
    `venueColors` (V6 A), the layout prefs kept; new, on the real store, ⭐ SHAPE (the independent check: a payload that
    isn't an object, or a trusted one without the plan or with what an older owner's may lack there but the wrong kind,
    is refused and wipes before any of it applies — its nine shapes and a case for each rule; a revocation still returns
    before the check; the owner's own payload, the real builder's through JSON, applies, and an older owner's without
    what it may lack) and ⭐ CLOSED (a well-formed
    one whose months' write throws part-way wipes too — never loaded without its safe block, which the tier reads as
    trusted).
    `characterization.test.ts`: 110 persisted keys with `viewerColdMovedByMonth`, its seed null. `fireWiring.test.ts`:
    the tile owner-only; VIEWER pins FIRE's provider. `controlDockWiring.test.ts` ONCE: the dock's Line a what-if, no
    longer locked for a viewer (R1 → V4 B). `backPlace.test.ts`: ORDER (AppShell's branch strings) and GUARD (the
    hidden-tab guard the owner's full mode's alone — never a viewer's); `planEdgesWiring.test.ts` GATE: the guard's
    effect re-runs on `viewerMode` too. Seven files' test data renamed to "Viewer" (labels only).
  - `e2e/viewerAlmanac.spec.ts` (9, new — the first viewer e2e: an owner's context builds the real trusted and safe
    payloads, the viewer's page applies them through the relay path's own `applyViewerSnapshot`; round synthetic
    figures, live prices aborted, the history stubbed, a fixed day): PARITY (a phone, the loan and a logged month:
    twelve faces — the owner's thirteen less FIRE — field for field and line for line but BL48's own lines; the
    Ledger's "→ Cold" the owner's) · PARITY LIST (a computer's list, no loan and no log: the same, face for face; FIRE's
    entry the owner's alone) · WAY IN · SAFE (and trusted-shaped snapshots that can't apply — settings not an object, and the independent check's
    `settings: null`, which threw nothing: wiped, never trusted) ·
    DEMOTE (a safe snapshot with a plan face open: home; the store and the saved store without the owner's months, loan,
    colours or cold moves) · FULL MODE (the owner's full mode with the Almanac's tab hidden: the viewer's pages his own,
    the Almanac open) · WHAT-IF (five plan faces' sliders, Decision's dock Line and Scenario's lever move the face; the
    saved store byte-identical; "Reset to live") · MINING · PREVIEW. Each test checks the way in before its tap.
  - Red first (the reviewer's, on `c3a2877`'s app code with the new and changed tests): the unit tests 31 red of 192
    across the 19 new and changed files — three files fail to load (two new modules, and `clearViewerData.test.ts`,
    whose CLOSED imports the tier); WRITES green on the base (it holds today; V4i shows it bites); the e2e red at all
    nine — at their setup on the base (`applyViewerSnapshot` is new), and with the base's apply exported alone each at
    its own step.
  - The pre-merge independent check's fix (v1.3, spec §14) — red first on `c9ec715`'s app code with its new and changed
    tests: SHAPE red (CLOSED, WAYS IN and the sync tests green — CLOSED pins the catch v1.2 had, WAYS IN holds today and
    Y1–Y4 show it bites); e2e SAFE red at the `settings: null` case.
- **"→ Cold" always shown (BL49, 2026-11-02) — the Ledger's column when none is logged or a month is placed; a quiet
  month "—", the total ₿0.00000** (spec `pbloc-spec-cold-column-v1` v1.2; Standard, the reviewer's measured prototype,
  v1.2 after Claude Code's two plan reviews, applied byte for byte; the suite 3,300 → 3,303 (+6 skipped), 229 files; e2e
  164 → 165 (+2 skipped). 11 planted bugs — 11 through the unit tests, 7 through the e2e; v1.2's K11, the gate taking
  an infinite figure, caught by ALWAYS's and AGREE's new lines — each an exact-once edit, red at its tagged tests, the
  files restored and md5-checked: `Claude outputs/cold-column/mutations-cold.json`):
  - `ledgerCold.test.ts` 12 → 13: ⭐ ALWAYS (was "shows only when a month that HAS a ledger row moved a non-zero
    amount": a map — an empty one, a month with no row, a month that nets to zero — the column; null or omitted, none;
    v1.1: a month or a figure it can't place (NaN; v1.2 an infinite one), none — one it can place beside it, the column)
    · new ⭐ CSV KEEPS (an owner with no cold move keeps "→ Cold", a quiet month an empty cell, never 0; null — none) ·
    moved: the one residue (the column shows; the total snaps to 0 → "0.00000", never "-0.00000") and the satoshi
    tolerance (the gate's new signature).
  - `ledgerColdViewer.test.ts` 4 → 6: ONE RULE (a viewer without a copy: null, no column — it was `{}`) · CHECKED (an
    empty map stays empty; a map with nothing valid, null) · new ⭐ ZERO (an owner with no cold move: the column on his
    device and, through the snapshot's JSON, his viewer's; an older snapshot, none) · new ⭐ AGREE (v1.1, Claude Code's
    plan review: the owner's gate and his viewer's, through the snapshot's JSON, over eight journals — none logged, a
    placed move, a blank start date, an unreadable date, a move with no amount, a blank start with none logged, one
    placed and one not, v1.2 a sum past any number) · FACE (+ the face's gate, a quiet month "—", the total always a
    number).
  - `viewerSnapshot.test.ts` COLD: + an owner with no cold move sends an empty map, never none — his viewer's column at
    zero (CI runs no e2e; this holds the chain on the unit side).
  - `e2e/viewerAlmanac.spec.ts` 9 → 10: new COLD ZERO (an owner who logged no cold move: his Ledger shows "→ Cold", the
    month "—", the total ₿0.00000; his trusted viewer's the same; an older snapshot, none).
  - Red first (the reviewer's, on `0e63afb`'s app code with the new and changed tests): the unit tests red at ALWAYS,
    CSV KEEPS, the one residue and the satoshi tolerance (`ledgerCold.test.ts`, 4 of 13) and at ONE RULE, CHECKED,
    ZERO, AGREE and FACE (`ledgerColdViewer.test.ts`, 5 of 6); COLD green — the owner's payload already sends the empty
    map (BL48), and K8 shows it bites; e2e COLD ZERO red at the owner's Ledger, the other nine green. On v1.0's code,
    ALWAYS and AGREE red — the corner v1.1 closes.
- **"Preview as viewer": his bar, and his Almanac (BL50, 2026-11-03) — the preview draws the viewer's bar; a trusted
  preview's "Almanac" opens his hub on the owner's figures, nothing saved** (spec `pbloc-spec-preview-bar-v1` v1.0;
  Standard, the reviewer's measured prototype, checked by an independent agent, applied byte for byte; the suite
  3,303 → 3,308 (+6 skipped), 229 → 230 files; e2e 165 → 171 (+2 skipped). 35 planted bugs — 35 through the unit tests,
  30 through the e2e — each an exact-once edit, red at its tagged tests, the files restored and md5-checked:
  `Claude outputs/preview-bar/mutations-preview-bar.json`):
  - `src/components/Almanac/__tests__/seenAsViewer.test.tsx` (1, new; rendered to static markup over a mocked store):
    ⭐ LENS (the hub as a viewer sees it — a viewer's device, or the owner's trusted preview; never the owner's own, the
    context off or absent).
  - `src/components/Layout/__tests__/viewerAccess.test.ts` 7 → 9: ⭐ PREVIEW TIER (the tier the owner previews: none
    unless he previews in simple mode — never in full mode, where nothing draws it, nor on a viewer's device; sixteen
    states, non-vacuous) · ⭐ PREVIEW WIRING (AppShell: one roster read; the Safe/Trusted choice kept there and dropped
    with the preview; the tier from it; a safe preview taken off the Almanac and off a way back that names it; the lens
    around the simple-mode hub alone, the full-mode hub none — named in two files, its module exporting nothing else to
    provide it; the label over it, sticky) — new; moved: ONE READ (the import), HOME (the preview's way in; the
    under-layer — the preview while it lasts), PAGES (Branch I refuses a safe preview), BAR (the bar's gate the
    Dashboard's alone; the preview's Settings and ⚙ drawn, inert; its way in, trusted only; no roster read of its own).
  - `src/components/Almanac/__tests__/viewerAlmanacWiring.test.ts` 6 → 8: ⭐ GATES (new — in the hub's import closure
    `viewerMode` in six modules only, each for its data or its own lock — the lens, the inputs' lock, the two data rules,
    the Ledger's months, FIRE's lock; the four faces read the lens once; the Ledger's Mining column never under it; the
    list's memory one per lens) · ⭐ CALL SITES (new, the independent check's — each store function WRITES allows, named
    only where it belongs: the pin in Scenario, FIRE's two in FIRE's face, each device tool in its own tool); moved:
    COPIES and PIN (the lens), PREVIEW (the label is `previewLabel`'s).
  - Moved on purpose — source pins of the gates now on the lens, or of AppShell's strings: `almanacGrid.test.ts` GRID,
    ONE RULE and KEEP (the list's memory, one per lens), `fireWiring.test.ts` DEPLOY GATE, `controlDockWiring.test.ts`
    ONCE (its VIEWER premise; "no lock of its own" covers the lens too), `ledgerColdViewer.test.ts` FACE,
    `backPlace.test.ts` ORDER (Branches I and J).
  - `e2e/viewerAlmanac.spec.ts` 10 → 16 (a describe of its own): PREVIEW BAR (Trusted: Home · Almanac · Settings; Safe:
    Home · Settings; the ⚙ and Settings disabled, a forced tap stays) · PREVIEW HUB (the owner's preview — his Mining
    switch on — against a real trusted viewer handed his snapshot: twelve faces, field for field and line for line but
    the label) · PREVIEW SAVES NOTHING (five plan faces' sliders, Decision's dock Line, Scenario's lever: the faces move;
    the stored store, `planEvents`, the pin, FIRE's inputs and inflation unchanged; no FIRE, Pin or copies) · PREVIEW WAY
    BACK ("← Preview" and the swipe — its under-layer the preview — keep the choice; no Mining column in the preview's
    Ledger; on a long face scrolled away, the label still on screen; Exit; his own Almanac: thirteen faces, copies, Pin,
    his Mining column, no note; the choice ends with the preview) · SAFE PREVIEW (no way in; the Almanac tab put back; a
    roster turned safe with the grid open → the preview; Settings opened inside the hub, then the roster turned safe →
    "← Preview", never "← Almanac") · FULL MODE PREVIEW (the flag set in full mode, a safe roster and a trusted one:
    nothing drawn, his Almanac tab open and his). `e2e/backPlace.spec.ts`: its header (the preview's "← Preview" is
    reached on screen now).
  - Red first (the reviewer's, on BL49 v1.2's app code with the new and changed tests): the unit tests 17 red of 92
    across the seven other files, and `seenAsViewer.test.tsx` fails to load (a new module) — every moved test and every
    new one but CALL SITES, and no other (WRITES, WAYS IN and NO WORD green); CALL SITES green — the base already calls
    each store function where it belongs, and P31 (the independent check's plant) turns it red; the e2e red at five of
    the six, each at its first step on the bar or the way in (no bar on the base — the owner's report); FULL MODE
    PREVIEW green — it holds on the base, which has no tier to get wrong, and P13 (the prototype's own first miss) shows
    it bites.
- **App updates: "New version ready · Update", one tap, never a restart by itself (BL51, 2026-11-03) — with the queue's
  three — the Dashboard's coin bars (A4-1), a dust debt's sign (A4-10), Sharing's button in full mode — and the preview
  at its top, his Dashboard after it** (spec `pbloc-spec-app-updates-v1` v1.1; Standard, the reviewer's measured
  prototype, checked by an independent agent, applied byte for byte; the suite 3,308 → 3,334 (+6 skipped), 230 → 235
  files; e2e 171 → 179 (+2 skipped). 39 planted bugs — 39 through the unit tests, 16 through the e2e — each an
  exact-once edit, red at its tagged tests, the files restored and md5-checked: `Claude
  outputs/app-updates/mutations-app-updates-v1.1.json`):
  - `src/lib/__tests__/appUpdate.test.ts` (12, new; the module with fake envs — a `fetch`, a registration and its
    worker, a page and a clock): ⭐ STAMP (version.json's sha and time, trimmed; anything else none; the bundle's own,
    its two constants) · ⭐ COMPARE (another commit, or the same one built again, available; this build current; no stamp
    unknown, never an update) · ⭐ FETCH (past every cache, within 15 s; an older deploy's SPA page, a 404, a 500, no
    network, no answer — no stamp) · ⭐ CHECK ×3 (through checking to current, available or unknown; an offer kept
    through a check and on an unknown answer, taken away by this build's stamp — a failed tap's too, its words until the
    next tap; two at once share one request; none while applying; a check's answer never undoes a tap, nor a tap that
    failed meanwhile) · ⭐ APPLY ×4 (a new worker found — no restart while it installs, the tap's own 5 s after it is
    active; already active — the 5 s at once; failing to install — 'failed', no restart; nothing new, or no worker — a
    plain restart; offline — 'failed', no restart, a second tap works, one tap at a time) · ⭐ SCHEDULE ×2 (10 s in; back
    to the front once a minute at most, counted from the start, on screen; hourly on screen; its stop removes all; the
    default check only checks).
  - `src/lib/__tests__/appUpdateWiring.test.ts` (6, new; the source): ⭐ ONE START (main.tsx starts the checks once,
    after `registerSW({ immediate: true })`, unchanged) · ⭐ ONLY THE TAP (`applyUpdate` named by the two buttons'
    handlers alone; the checks never restart or touch the worker) · ⭐ WORKER CALLS (only the tap's env and DevPanel's
    one diagnostic reach the service worker — DevPanel's on its Refresh tap alone, never on opening; the seven files
    that restart the app, by name — the independent check planted a hook that readied the new worker, and every other
    BL51 test stayed green) · ⭐ STAMP FILE (version.json from the bundle's own two constants, a build's alone, never
    precached) · ⭐ PLACES (the card on the home, never the preview; the row in the owner's About and the viewer's
    Settings; nowhere else) · ⭐ NO STORE.
  - `src/components/ui/__tests__/appUpdateViews.test.tsx` (4, new; rendered in each of the seven states, each reached
    through the module): ⭐ CARD ×2 (only when another build is live — ready, updating, failed; the words) · ⭐ ABOUT ×2
    (the button and the line in every state, "Try again" after a failed tap; the viewer's row the same words).
  - With it, from the queue: `planRunWiring.test.ts` 23 → 24, ⭐ GATE (new: the Dashboard's two coin bars read Coinbase's
    coins through `planCbCollateralOf`, A4-1) · `goalTile.test.tsx` 6 → 7, ⭐ DUST DEBT (new: with a goal too, a debt
    that rounds to nothing reads "₿0.000" — the tile, Settings → Your plan, the pair they share, and THIS MONTH's goal
    line and "Why this plan?", each rendered at a dust debt; A4-10) ·
    `src/components/Settings/__tests__/sharingPreview.test.tsx`
    (1, new): ⭐ PREVIEW BUTTON (Monthly Mode the button; full mode a line in its place) ·
    `src/utils/__tests__/pageTop.test.ts` (1, new): ⭐ PREVIEW AT TOP (both scrollers to the top; Sharing's button and "✕
    Exit preview" each put the page at its top first, and nothing else does).
  - `e2e/appUpdate.spec.ts` (6, new; `/version.json` routed, Playwright's clock): UPDATE CARD (the card at the open
    check; no restart through three hours of checks; one tap restarts once) · UPDATE FOREGROUND (once a minute at most;
    an older deploy's page no update; offline keeps the offer) · UPDATE STALL (a request that never answers ends at its
    limit; the next check goes out and finds the build) · UPDATE ABOUT (this build the latest; the page or no network
    "Couldn’t check"; another "Update", one tap) · UPDATE PREVIEW (never in the owner's preview; his Dashboard has it
    after) · UPDATE VIEWER (a viewer's home and Settings). `e2e/goal.spec.ts` 3 → 4: COINS (the loan off: the
    Dashboard's two coin bars count no Coinbase coins, as the goal tile doesn't). `e2e/viewerAlmanac.spec.ts`: FULL MODE
    PREVIEW's title (the flag reaches full mode through a switch now, never Sharing's button) and PREVIEW AT TOP (new: a
    key and three viewers seeded, his journal his Dashboard — Sharing's button tapped from the foot of its page, the
    preview at its top, its greeting on the screen; the preview scrolled to its foot, "✕ Exit preview" — his Dashboard
    at its top).
  - Red first (the reviewer's, on BL50 v1.1's app code with the new and changed tests): the four files of the new
    modules fail to load; in the other three, 3 red of 32 — GATE, DUST DEBT and PREVIEW BUTTON, every new test and no
    other; the e2e red at its six UPDATE tests (no check, no card, no row), at COINS (the bar 2.480 ₿, 60% on Coinbase —
    the seed's 1.48 ₿ with the loan off) and at PREVIEW AT TOP (the preview 442 px down); FULL MODE PREVIEW green (its
    title alone changed).
- **Sweep 2a — docs and purge (BL52, 2026-11-03)** (spec `pbloc-spec-sweep-2a-v1` v1.1; Light, the reviewer's measured
  prototype, checked by three independent agents, applied byte for byte; the suite 3,334 → 3,335 (+6 skipped), 235 →
  236 files; e2e unchanged, 179 (+2 skipped). The purge needs no test of its own — three dead components
  (`AppUnlockGate`, `StoreMigrationGate`, `PoolSetupPanel`) and two unused packages (`@simplewebauthn/server`,
  `@vercel/kv`) left the tree, and the production build, its stamp pinned, is byte for byte the base's. Seven planted
  bugs, each red at its tagged test, the files restored and md5-checked: `Claude
  outputs/sweep-2a/mutations-sweep-2a.json`):
  - `src/lib/__tests__/rulesDiet.test.ts` (1, new): ⭐ RULES DIET (every `.md` under `.claude/rules/`, a subfolder's
    too: within the budget, 84 KiB — 77,345 bytes at Sweep 2a, 110,876 before — each file within its cap, 32 KiB, and
    pointing to its full text in `docs/claude/rules-in-full.md`, which is there: a section per file, more than its
    heading).
  - Moved on purpose: `appUpdateWiring.test.ts` ⭐ WORKER CALLS (the restart list loses `StoreMigrationGate.tsx`,
    deleted — six files now) · `viewerAlmanacWiring.test.ts` NO WORD (its premise reaches `README.md` — the master
    index is gone — and its title no longer names it).
  - Red first — the base's code with these tests: WORKER CALLS (seven files restart the app; the list names six) and
    RULES DIET (no full text) red; NO WORD green (its premise moved, not its rule).
- `src/lib/nostr/__tests__/establishOwner.test.ts` — Phase 1.5 `establishLocalOwner` (5 cases, mocked wrapSecretKey/syncNow/NSecSigner; nip06Key NOT mocked → real derivation): PIN path persists the wrapped pair + sets nostrPubkey(from sk)/nostrSigningMethod='local'/isAuthenticated=true IN ORDER (invocationCallOrder pubkey<method<auth) + calls syncNow/markSignerFresh + zeros the payload, wrap 5th arg 'sk'; PRF path forwards the passkey label (not a pin), 5th arg 'sk'; **R2b-1 entropy path** — `generatePlanKey()` entropy wrapped with 5th arg 'nip06-entropy' + **nostrPubkey === getPublicKey(sk) DERIVED INTERNALLY (never passed in)** + the entropy buffer zeroed; **R2c-4b words-import** — `entropyFromWords(VECTOR_WORDS)` wrapped as 'nip06-entropy' and **nostrPubkey === getPublicKey(skFromWords(VECTOR_WORDS))** (⚠ wrapping entropy instead of the sk did NOT change who we signed in as) + buffer zeroed; **the asymmetry** — an nsec import (no `payloadKind`) still wraps 'sk'
- `src/lib/backup/__tests__/exportPlan.test.ts` — Plan Export/Backup Tool: `buildPlanBackup` excludes viewerNpub/viewerPubkey/viewerLabel/nostrRelays (sharing/transport config) while including real plan settings (income/creditLine/cbLtvTriggerPct); includes the full records set (monthlyLog/deletedMonths/dayLog/deletedDayEvents); the wrapper has format/schemaVersion/storeVersion/exportedAt/plan; device-local/session fields (devMode/viewerMode/planDirty/initialSettingsPullDone/nostrPubkey) stay naturally absent; ⭐ WHEN EACH BALANCE WAS SAID (Restore v1.9: `figureTimes`)
- `src/store/__tests__/settingsClobber.test.ts` — Fresh-install seed-clobber — the pull gate (4e: the successor to Fix C/D, both retired with the bridge, and to Fix B, retired with the settings branch): with `!initialSettingsPullDone` both `publishPlanEventsNow` and `publishPrefsNow` refuse at the gate, before `setNostrSyncing`, and the edit waits (`planDirty` stays true); after the pull the plan publish passes the gate (publishing not broken)
- `src/simulation/__tests__/safetyView.test.ts` — Viewer Revamp V1 `deriveSafetyView`/`deriveViewerOverall` (19 cases): credit bands at the new 0.75/0.90 edges + creditLine-0 guard; Strike LTV bands (0.646/0.697 at 85% liq) + crashLtv (20%-of-price) + zero-collateral guard; CB LTV gating (!hasCbLoan → cbLtv 0/safe even with cb inputs) + bands + cbCollateral-0 guard; overall = worst of gauges SHOWN, credit INCLUDED, cb folded only when hasCbLoan. The plan of record's Run 4 (D7): the selector test also maps the plan's Coinbase limit at support (`cbLimitAtSupport`, through its clamp); the at-support reading's own tests are `safetyAtSupport.test.ts` (ATS, VERDICT, VIEWER)
- `smartBloc.test.ts` — uses `runBLOC` (not `runBlocYearOne`)
- `simpleModePlan.test.ts` — `minPaymentStatus` (§2b: roll → ROLLS; income PAID / DUE / MISSED) — 3 since 5e (D5-A), when runAdvisor's own behaviour tests (6) left with the engine. Until then, runAdvisor's own behaviour (the comparison engine, kept one release): **Simple Mode Corrections:** income source ends month 12 with a LOWER BLOC balance than roll (+ roll === omitted-input default); shortfall path (min > income → pay income, capitalize the rest); **mis-ordered thresholds guard** (target ≥ trigger → cbPaydownDraw/cbLtvTriggered suppressed, draw/interest still run); a monthly CB payment lowers the row's LTV below the start-of-month figure and is reserved from income once. The plan of record's Run 3 deleted `deriveForMonth`, `isOperatingMonth` and `composeMonthSummary` (no screen since Run 2) with their tests
- `src/store/__tests__/strikeMinPayment.test.ts` — Simple Mode Corrections A synced settings: `blocMinPaymentSource`/`blocStatementMinimum` default roll/null, appear in `buildSettingsPayload`, a folded plan event applies both (cross-device — 4e: the plan channel), and a fold lacking them doesn't clobber (absent = not set, §6)
- `src/components/Daily/__tests__/dailyView.test.ts` — Daily Mode P4a pure helpers: `selectMonthEvents` (bucketEventToMonth filter, asc-by-ts sort, empty-month) + `describeDayEvent` per kind (draw/paydown USD — to the cent since the plan of record's Run 2.1, as are a buy's dollars, a minimum and a reading's balances; buy BTC ±usd; deposit/withdraw target labels; cbCollateralReading BTC; balanceReading Strike-always + CB-when-present)
- `src/components/Daily/__tests__/calendarModel.test.ts` — Daily Mode P4c-1a pure calendar model (15 cases): `monthDateRange` (every date buckets back to its strategy month via bucketEventToMonth — load-bearing; contiguous+ascending; month 1 starts at advisorStartDate; boundary last-of-N/first-of-N+1 adjacency), `weekDates` (7 dates Mon→Sun, Monday-first incl. Sunday-input), `buildDayCells` (draw→[logged]; balanceReading→[reading]; both→both; cb-deposit→[logged,cbCollateral]; strike-deposit→[logged]; empty→[]; weekday Mon=0..Sun=6), timezone no-drift (exact yyyy-mm-dd near a month boundary)
- `src/components/Daily/__tests__/eventSheet.test.ts` — Daily Mode P4b-1 pure helpers (import `../eventSheetModel`): `readingComplete` gate matrix (Strike-only when !hasCbLoan; +CB fields iff hasCbLoan) + `buildEventsFromSheet` per type (setBalance→[reading]; draw/paydown→[flow,reading] USD; buy→[buy usd=amount*price (untyped dollars → the guess),reading] BTC; collateral→[deposit target,reading], target strike+cb, defaults strike when !hasCbLoan), reading carries price, **LTV percent ÷100 → fraction (11.2→0.112)**, CB reading fields present iff hasCbLoan, flow+reading share ts with distinct ids. **v20 (C-P3):** `readingComplete` false when strikeCollateral null; reading carries strikeCollateral from `s.strikeCollateral` (falls back to the `currentStrikeCollateral` arg); manual override wins; `autoStrikeCollateral` post-move total (deposit+/withdraw−/pledged-buy+/else current); pledge ON → [buy,deposit target:'strike' amount=buy,reading] shared date+ts distinct ids, pledge OFF → [buy,reading]. **5d:** ⭐ DOLLARS typed · guess · cents · pledge · edit kept · old figure · implied. **N1:** ⭐ POLICY none · ⭐ POLICY figure · POLICY adds · ⭐ SAVE none · ⭐ SAVE figure · SAVE as before
- `src/store/__tests__/planBars.test.ts` — `showPlan*Bar` default true, setters, device-local (neither `hydratePrefs` nor `applyViewerSettings` can write them — absent from SETTINGS_FIELDS)
- `src/store/__tests__/relaySync.test.ts` — Option C: `buildSettingsPayload` INCLUDES `nostrRelays` + `buildViewerSnapshotPayload` settings STRIPS it; 4e — the `hydrateSettings` relay guard retired: a folded `nostrRelays` event replaces the local list (add + remove propagate) and ⭐ a folded `DEFAULT_RELAYS` replaces a custom one (RELAYS defaults); a fold without the field leaves the list alone while a sibling lands; + the publish-trigger follow-on (`setNostrRelaysAndSync` sets the list AND marks `planDirty` — a plan event; plain `setNostrRelays` sets it RAW — fake timers swallow the debounce)
- `src/store/__tests__/viewerPublishGate.test.ts` — `publishRecordsNow` viewerMode backstop: with full publish creds + `viewerMode:true` → returns false at the gate (`setNostrSyncing` never called); with `viewerMode:false` → passes the gate (`setNostrSyncing(true)` called) and only then fails at the stub-signer publish step (owner baseline unchanged); the plan-events and prefs publishes are blocked for a read-only viewer too (4e — they replaced the settings publish)
- `cbMetrics.test.ts` — `cbMetrics` (ltv/liqPrice/triggerPrice/pctTo* + divide-by-zero guards), `accruedCbBalance` (null/0-day/30-day compounding), `activeLiqPrice` entered-vs-computed authority + cushion divergence, `barLevel`/`worseLevel` state selection, Strike 85% gauge, refactor-safety (cbMetrics == old inline Main/Sidebar formulas)
- `emergencyModel.test.ts` — the Emergency Console's retained model (crash playbook Run 2): `classifyStage` (the liquidation price, the ladder band prices, a positive distance), the two last-resort walls (`wall3Sale` / `wall4External` round-trip to a target liquidation price), `CB_LADDER` pinned, and the LTV through `ltvOf` (⭐ no debt and no collateral stays 0 / normal; ⭐ zero-collateral Coinbase debt is ∞ / liquidated). Deleted in Run 2 with their tests: `firepower`, `drawToLtv`, `floorTable`, `direSwitch`, `surplus`
- `src/simulation/__tests__/cycleModel.test.ts` — Almanac CycleClock P1 (12 cases): `epochFromHeight` epoch-5 classification + 2028 rollover (Epoch 6/1.5625, no code change); `epochProgress.fraction` 0..1 single-source (half-open — ~1 just below endBlock, 0 at rollover) + `blocksRemaining === 1_050_000 − h` exactness; `dateAtBlock` 144-blocks≈1-day; `blockAtDate(H4.date)===H4.block`; `CYCLE_TURNS` IMG_7080 premise (14 turns, anchor high @ 6 Oct 2025, first low Mon 5 Oct 2026 @ +364d, every turn `getUTCDay()===1`, strictly increasing, strict high/low alternation); `nextTurnAfter` selection + null past end
- `living.test.ts`
- `mining.test.ts`
- `monthlyLog.test.ts` — deriveCurrentPosition/upsertEntry (deriveAdvisorStart's 8 left with it in 5e, D5-A: 25 → 17) + the persistConfig v20 backfill replica + 4 badge status tests (the recomputeBtcHeld chain tests were DELETED with the function — spec v3) + `computeExpenseReanchor` (spec §9; the plan of record's Run 4 added ⭐ F-R4-1 ×2 — the month in progress and a month that records no expenses stay out of the average)
- **The Decision card in sections (R1 — B′, BL45, 2026-11-04)** (spec `pbloc-spec-decision-sections-v1` v1.0; Standard,
  the reviewer's measured prototype, applied byte for byte; the suite 3,335 → 3,347 (+6 skipped), 236 → 237 files; e2e
  179 → 182 (+2 skipped)):
  - `src/components/Almanac/__tests__/moveSections.test.ts` (9, new): ⭐ SECTIONS premise (the sweep reaches every state,
    venue and line kind) · ⭐ LINES (every line placed once, but `moves` and, save at the stand-down, `why`) · ⭐ FIGURES
    (a sweep: every figure the card prints is on its sections; the new ones THE MOVE's) · ⭐ FOLD (a warning never folds
    out of sight; folded, the warnings and the what-if's way back alone) · ⭐ COINBASE FOLDED · ⭐ TODO (THIS MONTH's own
    rows; each row's venues its dot's — `venuesOf`, one rule) · ⭐ HELD (`opening`, never the deferred end) · ⭐ SHARE
    (the Dashboard's split; its ends) · ⭐ B′ (the board, text for text, on its own plan).
  - `decisionWiring.test.ts` (+3): ⭐ ONE CONTEXT · ⭐ RENDERED ONCE · ⭐ FOLDED ON EACH VISIT;
    `e2e/decisionSections.spec.ts` (3, new): TODO · FOLDED · COINBASE FOLDED · OPEN · FOLD again · VISIT · WIDTH ·
    TARGET.
  - Moved on purpose: `decisionWiring.test.ts` B1 and `planRunWiring.test.ts` GOAL and WHATIF read the card's context
    from its memo (`moveCtx`), the fields and their sources unchanged; `e2e/navigation.spec.ts`'s cliff on screen reads
    the folded Coinbase card's "Seizes at" and, opened, its price alert (MOVE-CLIFF, MOVE-ALERT).
- **Cold storage ahead (R1b — BL54, 2026-11-04)** (spec `pbloc-spec-cold-ahead-v1` v1.0; Standard, the reviewer's
  measured prototype, applied byte for byte; the suite 3,347 → 3,354 (+6 skipped), 237 → 238 files; e2e 182 → 183 (+2
  skipped)):
  - `src/components/Almanac/__tests__/coldAhead.test.ts` (6, new): ⭐ ALWAYS (the card with nothing in cold: "nothing
    yet", "—", no share) · ⭐ AHEAD (the cold card alone; its label names the path, ", stressed"; plain, unfolded;
    today's facts untouched) · ⭐ NEXT (the first month after today that moves coins into cold, whatever their size — a
    small one marked as its row marks it; its sources; into cold only; none) · ⭐ GOAL (none set; reached; the
    stand-down; not within the horizon; never "-0.000") · ⭐ END (the horizon's cold; "nothing") · ⭐ AHEAD FIGURES (a
    seeded sweep of runs, coins out of cold among them: Next and its parts are the reference rule's, every figure the
    run's own).
  - `decisionWiring.test.ts` (+1): ⭐ AHEAD WIRED (the displayed run, never `baseSim`; the path by the dock's name, its
    stress; shown open only, under its label); `e2e/decisionSections.spec.ts` (+1): ALWAYS · AHEAD · PATH.
  - Moved on purpose: `decisionWiring.test.ts` ⭐ ONE CONTEXT — the sections read the look ahead too.
- **Sweep 2b — words and formats (BL52, 2026-11-05)** (spec `pbloc-spec-sweep-2b-v1` v1.0; Light, the reviewer's
  measured prototype, applied byte for byte; the suite 3,354 → 3,378 (+6 skipped), 238 → 242 files):
  - `src/utils/__tests__/fmtWhole.test.ts` (5, new): ⭐ F1 — `fmtUSD`, `fmtMiningUSD` and `fmtMining`'s sats held to
    their old `toLocaleString()` expressions over 20,000 values (NaN, ±∞, −0, the .5 boundaries, past 10¹⁵ and 2⁵³), and
    `format.ts` with no `toLocaleString` and one `WHOLE`. Green on the old code by design — it pins that nothing moves —
    but for the source check.
  - `src/lib/__tests__/ledgerCsv.test.ts` (+6): ⭐ F2 — dollars to the cent, coins to the satoshi, no exponent, −0 → 0, a
    cold residue month empty, the unchanged cells (LTVs, Mo, Mining sats, empty, non-finite), a 400-month sweep.
  - `planMonthView.test.ts` (+1): ⭐ W1 METER (over, within, a two-decimal limit, the nearest tenth on the verdict's
    side). Moved on purpose: ⭐ AFTER's "the meter read aloud" — BL29's words now, the verdict the engine's.
  - `src/components/CoinbaseLoan/__tests__/cbLoanCards.test.ts` (5, new): ⭐ W2 (nothing owed; no collateral; a loan; the
    drop's colours at 25% and 40%) · ⭐ W2 WIRED (the tab renders both cards from `cbLiqCards`).
  - `src/components/Daily/__tests__/dailyWords.test.ts` (5, new): ⭐ W3 (Daily's month rollup names Coinbase's paydowns,
    under their own gate) · ⭐ PAST NOTE (provisional only with no reading of its own, one in the month before, and a
    move that feeds the month — v1.1: never a Coinbase or cold one) · ⭐ PAST NOTE WIRED (and `COLLATERAL_FEEDS_MONTH` held
    to the store's `isMonthlyMeaningful`).
  - `src/components/Almanac/__tests__/strikeTermsWords.test.ts` (2, new): ⭐ STRIKE 85 (BL53 — the Ownership face's
    Strike LTV tile and disclaimer, and — v1.1 — the CB Loan tab's Strike-vs-Coinbase table and six lines of the book:
    the 72-hour cure is the 70% call's; the liquidation LTV sells at once).
- **Sweep 2c — layout and motion (BL52, 2026-11-05)** (spec `pbloc-spec-sweep-2c-v1` v1.1; Light, the reviewer's
  measured prototype, applied byte for byte; the suite 3,378 → 3,383 (+6 skipped), 242 → 243 files; e2e 183 → 186):
  - `src/components/ui/__tests__/sweep2cA11y.test.ts` (5, new): ⭐ M1 REDUCED MOTION (the reduced-motion block's
    `transition-property: opacity`) · ⭐ L1 ONE NAME (no `role="img"` carries a title) · ⭐ L2 CHART TEXT (no faint or
    ghost fill, by name or by value; a faint axis gives its ticks a fill; the legacy charts' notes and every face's
    subtitle muted) · ⭐ L5 ALL-IN (`ALL_IN`'s and `ALL_IN_CAPS`' word joiner; no bare "all-in" in code under src/, in
    either case, comments aside) · ⭐ RECOVERY KEY (the
    sign-in's paste field through PassphraseInput, "Show recovery key"; the masked-field grep finds the widget alone).
  - `e2e/layoutMotion.spec.ts` (3, new): ⭐ M1 SNAP (Reduce Motion: a toggle's knob home within two frames; without it,
    it glides) · ⭐ L3 STILL (the Decision chart holds still while the history loads, at 390, 375, 515 and 600 px) · ⭐ L4 GUTTER
    (full mode at 390: the face's 16 px gutter alone, the dock 0–390).
  - Moved on purpose: `decisionView.test.ts` (the breaker's loading line, L3; "all-in equity" with the joiner, L5) and
    `goalViews.test.ts` (the tiles' and the lenses' "all-in", L5).
- **The borrow lane — the engine rule (BL42/BL55, 2026-11-07)** (spec `pbloc-spec-borrow-lane-v1` v0.3; Heavy, the
  reviewer's measured prototype; the suite +1 file, +8 tests): `src/simulation/__tests__/livingOnCredit.test.ts` —
  ⭐ LANE OFF (absent, a golden over 309 runs — the paths × three households × the policy's switches, and a path that
  opens in pay-down with a balance on Strike — on the STORED paths in `goldens/livingOnCreditLaneOff.golden.json`, each
  held to its builder within a relative 1e-12 (⚠ the builders use Math.pow; regenerate only deliberately, on Node 22);
  junk, the policy off, a goal or another mode read as absent)
  · ⭐ EVERY ZONE (the line pays in hold, pay-down and below support, where today's run draws nothing — two-year
  stretches on the plan's $40k line, Strike a conduit throughout) · ⭐ STOPS (within the plan's stops at support, and
  below support at today's price; Strike a conduit; tighter stops end it sooner) · ⭐ BREAKER (no draw while it is
  tripped; the reserve pays; then the end; a re-arm draws again) · ⭐ FROM COLD (coins come back as the line needs room,
  the refinance's fee included — with no bear buffer the lane lasts; across 40 futures no lane ends unpaid outside the
  breaker with coins left in cold; the cold ledger foots) · ⭐ RESERVE (after the line; grows by its factor) ·
  ⭐ INFLATION (the bill steps every 12 months, on the stop month's calendar) · ⭐ NEVER DROPPED (line + reserve + unpaid
  = the bill, every month; the end is the first unpaid bill or the seizure).
- **The borrow lane — build 2, the lane on the FIRE face (BL42/BL55/BL57, 2026-11)** (spec `pbloc-spec-borrow-lane-v1`
  v0.8 §13–§14; Heavy, the reviewer's measured prototype and its fixup; the suite: −1 file and +1 — `fireDeploy.test.ts`
  goes with build 4b's gate, `fireLane.test.ts` comes — and +18 tests, 3,409 + 6 skipped in 244 files):
  - `src/components/Almanac/__tests__/fireLane.test.ts` (12, new; paths that ride the support path, k × support, so each
    zone is chosen by construction; every figure compared with the sell lane's or the engine's own, never stored):
    ⭐ SAME COINS (the sell lane's ₿ at the stop month's start, placed, no debt; working months' buys included; stop now:
    net of today's loans) · ⭐ RESERVE (the sell lane's other assets at the stop month, never the plan's months of bills;
    its factor, the bill's inflation and calendar) · ⭐ THE PLAN (the inputs equal planRun's builders' on the owner's plan
    and terms — income 0, no goal, no hold) · ⭐ BREAKER (today's only when work stops now; it bites) · ⭐ FIRST BILL (B1:
    lane month k pays face month stop + k − 1's bill to 1e-12, stops 0, 1, 11, 12, 13, 24, 35 at 0, 2 and 7% inflation; the
    opening pays none; the stop month repeated at the front of both paths) · ⭐ THE END (lasts, unpaid below support,
    seized in a crash — read from `livingOnCredit` only; the source names no `firstUnfundedMonth`, headroom or `liqMonth`;
    one engine run) · ⭐ THE LINE STOPS (B2: ₿ owned, borrowing from the stop month to the end, the row carried in at the
    month's price) · ⭐ KEPT AND TAX (B3: ₿ yours vs the sell lane's at the last month, the debt, the repayment's tax by
    `sellToNet`; none at your own cost above the price; none when it ends) · ⭐ IN THE BREAKER · ⭐ NONE (each reason) ·
    ⭐ FUTURES (each path's lane tallied, the stop held, read to the horizon) · ⭐ ONE CROSSING (`futuresFor` on the lane's
    job ≡ `fireLaneFutures` on the drawn futures).
  - `fireFaceView.test.ts` (+6): ⭐ BORROW WORDS ×3 (it lasts: the outcome, kept, tax and cold lines; it ends: unpaid,
    seized, the breaker — red, no kept line; no lane, each reason's words) · ⭐ SHARE (lasts / runs out / seized side by
    side, the lenses' `shareText`; the futures a savings gap runs out before the stop, named; held while a newer run
    goes for the same stop; another stop's or horizon's, or none:
    "Running the simulations…") · ⭐ SELLING RUNS OUT · ⭐ THIRD LINE (its definition, points, axis, hover-box row, and the
    end's marker on the side with room). BANNED sweeps the card over the same households and adds "recommend(s/ed/ing)",
    "better", "best", "never sell", "will last" and "risk-free". LIMITS adds the repayment's tax at the coins' month-0
    cost (B3).
  - `fireWiring.test.ts`: DEPLOY GATE → ⭐ PUBLIC (on every deploy for the owner, never a viewer's; the hub reads no env;
    `fireDeploy` gone); NO SIM → ⭐ NO SIM ON SELLING (the sell lane's sources read no simulation and run no engine; the
    view takes `futuresView`'s words only; the face runs no engine; the lane imports no futures module); new ⭐ ONE RUN
    (one `useFutures(`, the lane's job, the stop held, the anchor on the grid) and ⭐ THE LANE (the run on the displayed
    path, the plan and terms, today's breaker, the card after the replays); POSITION adds the lane's three
    three-argument `deriveOwnership` calls; ONE DEFINITION three lines, the legend items on one line (`.legendItem`).
  - `almanacGrid.test.ts`: eight gate combinations (no deploy gate), FIRE the owner's on every deploy. `futuresFace.test.ts`
    WALL adds `FireFace.tsx` and `fireLane.ts`. `fireWalls.test.ts` BELIEF's importers add `fireLane.ts`.
  - `e2e/fire.spec.ts` (+1): ⭐ BORROW (the third line and its legend; at FI, the card's words on the seed; the simulations'
    line lands from the worker; Now: today's breaker, folded from the stubbed history, and the end's marker). The framing
    reads "— or borrow against it instead —".
- **The Clocks name the leg the cadence is on (step 0 of the Engine, BL61, 2026-11-23)** (spec
  `pbloc-spec-cycle-clock-leg-v1` v1.1; Light, the reviewer's measured prototype; +1 file, +14 tests):
  - `src/simulation/__tests__/cycleModel.test.ts` (+4): ⭐ LEG ×2 (just after the 5 Oct 2026 low the leg rises to the
    3 Sep 2029 high; inside the first bear it descends from the 6 Oct 2025 high to the 5 Oct 2026 low — each with its
    fraction) · ⭐ AT A TURN (every inner turn starts the leg after it at fraction 0; a millisecond before, the leg
    before it is all but done) · the projection's ends (null before the anchor and from the last turn on).
  - `src/components/Almanac/__tests__/cycleClocks.test.tsx` (10, new; a synthetic height; the clock faked with
    `vi.setSystemTime`, the Cycle Clock's one `document.hidden` read stubbed — a static render runs no effect):
    ⭐ LEG WORDS ×2 (`cycleLegView` after a low and inside a bear, whole) and its null · ⭐ CLOCK LEG ×3 (after a low:
    "Projected peak", "~ Mon 3 Sep 2029", "Rising phase ~5% floor → peak", "Since proj. floor 48d 5 Oct 2026 low", and
    none of the descending words; inside the first bear, the descending words as before; in a later fall (1 Mar 2030)
    the turn behind is that leg's own, "Since proj. peak 179d 3 Sep 2029 high", where `main` hard-coded "6 Oct 2025
    high"; the hues follow the leg — the eyebrow
    and the phase amber while rising, the turn behind maroon, and the reverse inside a bear) · ⭐ CARD LEG ×3 (the Halving Clock's
    pattern card: a peak ahead and a floor behind, "rising", after a low; a floor ahead and a peak behind,
    "descending", inside the first bear and in a later fall — Sep 2029's peak behind it there) · ⭐ DIAL WORDS (the cycle emphasis's `aria-valuetext` reads the epoch's progress and
    never "descending").
- **The live price (BL64, 2026-11-23)** (spec `pbloc-spec-live-price-v1`; Standard, the reviewer's measured prototype;
  +4 files, +21 unit tests, +8 e2e — v1.1's clocks and save rule included): one feed for the app (lib/liveFeed.ts, lib/liveBtc.ts) — Coinbase's batch feed on
  screen, its per-second feed only while held, a price at most once a second, the REST price when it is silent, the saved
  price by its old rule.
  - `src/lib/__tests__/liveFeed.test.ts` (13, new; a fake socket, clock and REST price): ⭐ ONE CONNECTION (three holders,
    one socket; a screen swap keeps it; the last holder gone a second closes it) · ⭐ CHANNELS (the batch on open; the
    per-second feed on the same socket while held, back a second after the last holder — a remount changes nothing) · ⭐ AMOUNT-FREE (only the four subscribe and unsubscribe
    messages) · ⭐ ONE A SECOND (a burst reaches the screen as its latest, a second on) · ⭐ SLOW (`useBtcPrice`'s screens
    about every 10 s) · ⭐ PUSH RULE (the saved price on a 0.1% move or a minute, weighed on the slow snapshot — a 0.1% move
    between two waits for the next — live mode alone, once however many screens) · ⭐ FAST MARKET (v1.1: a 0.1% move each second on
    the per-second feed saves 4 times in 30 s, never closer than 9 s; v1.0's save on each tick → 30) · ⭐ QUIET (a silent socket hands over to the REST price every 10 s; a speaking one stops it) · ⭐ RECONNECT
    (5 s after one that spoke, 45 s after a silent one, the REST price alone after three silent; shown again, a fresh
    start) · ⭐ HIDDEN · ⭐ NO SOCKET · ⭐ GARBAGE · ⭐ LIVE POINT.
  - `src/lib/__tests__/liveWiring.test.ts` (7, new; read off the source): ⭐ ONE SOCKET (`new WebSocket(` in liveBtc.ts
    alone) · ⭐ ONE REST PRICE (the spot URL in liveFeed.ts alone) · ⭐ ONE WRITER (`setBtcPrice(` in the five sidebars'
    taps and liveBtc.ts; the hooks write nothing) · ⭐ FRAME (AppShell holds the feed with `useLiveFeedHold()`, which keeps
    no state, and reads no price) · ⭐ CADENCES (useBtcPrice on the slow snapshot; the chart, the Power Law face and its
    chart on useLivePrice) · ⭐ CLOCKS (v1.1: the console's own `useNow(30_000)`, no `Date.now()` as it draws; AppShell's
    `useLocalDay()`; the day clock holds the day, set to the day alone, woken at the next local midnight) · ⭐ TESTS NEVER
    REACH COINBASE (playwright.config.ts's host rules).
  - `src/hooks/__tests__/useClock.test.ts` (1, new; v1.1): ⭐ MIDNIGHT (`msToNextLocalDay` from any moment lands on the next
    local midnight — 30 s before it, 1 ms before it, at midnight itself a whole day).
  - `e2e/livePrice.spec.ts` (8, new; a fake feed through `page.routeWebSocket`, the REST price and the history routed):
    ⭐ ONE FEED (one socket across screens, asking only for the BTC-USD batch) · ⭐ CHART (the Dashboard chart's headline
    follows each tick) · ⭐ FRAME (React's devtools hook counts renders by name: over five ticks the chart renders on each,
    AppShell and DailyModeView never; the counter sees all three at the start, so it isn't vacuous) · ⭐ SAVED PRICE (live
    mode, on an installed clock: +0.05% leaves the saved price; +0.2% shows at once and is saved at the next slow snapshot)
    · ⭐ CONSOLE CLOCK (v1.1: full mode's Emergency tab, no price for 16 minutes — the stale banner comes on its own) ·
    ⭐ DAY (v1.1: manual mode, 23:59 → 00:01 with nothing else moving — Daily's "Today's log" turns with the day) · ⭐ POWER LAW (the price tile and the chart's live dot follow) ·
    ⭐ NO REAL FEED (no feed routed: no frame from Coinbase, and the REST price still comes).
  - Moved on purpose: `powerLawWiring.test.ts` D2 (the face's hooks `useLivePrice` + `usePowerLawData`; the tiles read the
    live price), `viewerAlmanacWiring.test.ts` CALL SITES (`setBtcPrice` at `src/lib/liveBtc.ts`, not the hook), and a
    comment in `stressAnchor.test.ts`.
  - `playwright.config.ts`: Chromium resolves `ws-feed.exchange.coinbase.com` and `api.coinbase.com` nowhere, so no run
    reaches the real price — every machine starts with none, as an offline one always did.
- **Engine · Micro (step 1 of the Engine, BL61, 2026-11-23)** (spec `pbloc-spec-engine-micro-v1`; Standard, the
  reviewer's measured prototype, v1.5: the drawing ported from the owner's prototypes, the picture riding the live price
  each second and v3's buffer words — BL64; the plan review's fixes — v1.4; the re-check's — v1.5; +4 files, +36 tests;
  e2e +1 spec, +6 tests). Synthetic round figures: $50,000 on 1 ₿ at Coinbase (10% APR, no as-of date), $10,000 on 0.5 ₿ at Strike,
  $100,000:
  - `src/components/Engine/__tests__/engineScene.test.ts` (17): ⭐ DASHBOARD (every figure at today's price is
    `deriveSafetyView`'s on the same inputs — the levels and words, the liquidation price, the accrued debt, the gauge's
    bands as `cbBarLevel`'s, the at-support reading — Strike's liquidation price `computeViewerSafety`'s, the buffer the
    Dashboard's `liqDropPct`; the needle on its dial, past 100% or infinite at its end) · ⭐ LIVE (live, the whole picture rides the live price — the Dashboard's call at it, the
    month unmoved; manual, stale or off, the saved price; a tried price over both — BL64) · ⭐ TRIED (a tried price is the same call with the price swapped: the levels move, the
    lines and the month stay, the facts are untouched; 0 and NaN are no price; live, the motor rests) · ⭐ SELLS (at or
    under the line, "Coinbase would sell · up to ₿…", `computeLiquidationAnalysis`'s full-repayment case; a cent above,
    not) · ⭐ NO LOAN (no Coinbase coins with the loan off, never the store's seed
    collateral) · ⭐ MONTH (in: the CB Loan tab's monthly interest, Strike's interest, the bills' draw; out: spare income's
    repayments, the minimum from income, the cure) · ⭐ MOVES BETWEEN (a refinance or a defense is neither; a refinance's
    fee is new debt, in) · ⭐ SHARES ·
    ⭐ PROTOTYPE (the layout, the bay, the flywheel, the worm, the motor and every tap area at the prototype's own numbers,
    a 372 px canvas) · ⭐ SCALE (the prototypes' live rule) · ⭐ BAY (each tube as wide as its coins, filling the bay; no
    floor of anyone's coins) · ⭐ WIDTH (300–700 px, everything inside) · ⭐ CYCLE (a peak at the top, a floor at the
    bottom, from the Cycle Clock's own leg) · ⭐ TAPE (each minute's close at its minute's end, the half hour and three
    minutes; the live price while live or stale) · ⭐ CHARGE (a particle per slice of debt worth today's price × 3 ÷ 260)
    · ⭐ TAGS (one rule, scene and canvas) · ⭐ REGIONS (the prototype's order, the last drawn winning; a fingertip; the
    way back only while tried).
  - `src/components/Engine/__tests__/engineView.test.ts` (9): ⭐ WORDS (Safe · Fair · Poor, the at-support line the
    owner's Dashboard's — `cbAtSupportLine`, and this month's move's clause as `ownerAtSupportLine` adds it; the buffer
    v3's — one decimal, rounded down, never more room than there is) · ⭐ HEADLINE (a debt with no coins held against it,
    said so) · ⭐ FORMATS · ⭐ CANVAS WORDS (the prototypes',
    "41.8% buffer" among them) · ⭐ TAPE WORDS · ⭐ CARDS (every part's card in seven states; no "should", "guarantee",
    "recommend", NaN, Infinity, undefined) · ⭐ PRICE · ⭐ MONTH CARD · ⭐ CYCLE CARD.
  - `src/components/Engine/__tests__/engineDraw.test.ts` (2, v1.5; on a canvas that draws nothing and notes each call):
    ⭐ GAUGE (the needle trembles on its dial — read off its rest, so an infinite level or a price tried far under the
    line stays on it; still under reduced motion — and the figure wears the Dashboard's bar colour, `LEVEL_COLOR[cbLevel]`,
    whenever the loan is on: a debt with no coins behind it is Poor, its "∞" red; both as drawn too, the figure's colour
    and the needle's tip) · ⭐ FINITE (eleven states of the loans, today or tried, moving or still, from the first frame
    or from today's picture: no infinite or NaN number, nor a colour made of one, reaches the canvas).
  - `src/components/Engine/__tests__/engineWiring.test.ts` (8, read off the source): ⭐ ONE SOURCE (the Dashboard's inputs
    as it builds them; THIS MONTH's run and its month 1, Daily's `pr1`; the CB Loan tab's one expression; the scene runs
    no engine; the live price each second while open, never the old cadence — BL64) · ⭐ WRITES NOTHING (no store function named in `src/components/Engine/`; the tried price the face's state)
    · ⭐ FRAMES (the loop only while visible, on screen and in motion; cancelled on leaving; motion built once) · ⭐ HAND
    (the handle drags, it holds where taken, the scale holds still, a fingertip; a cancelled touch opens nothing) · ⭐ STAGE (the prototypes' width; a still
    charge under reduced motion) · ⭐ TOKENS (one file writes a colour — by its code, or its name in any quotes or bare in
    the CSS (v1.5) — and no token's; the canvas reads the tokens) · ⭐
    LAYERS (the drawing reads the scene, the words and the paint, computes no figure of the loans, and prints every
    dollar through the words) · ⭐ HUB.
  - Moved on purpose — the face added: `almanacGrid.test.ts` (CATALOGUE, ORDER, GATES and PILLS count the Engine, first
    in your plan; OWNER ONLY: the Engine and FIRE), `decisionWiring.test.ts` I21 (Decision first after the Engine),
    `fireWiring.test.ts` THIRTEEN (the header counts FOURTEEN), `viewerAlmanacWiring.test.ts` WRITES and CALL SITES (THIS
    MONTH's breaker cache, `setPlanBreakerCache`, at `usePlanMonth.ts` alone — reached through the Engine, owner only).
  - `e2e/engine.spec.ts` (6, new): ⭐ LIVE FEED (open, the Engine asks the feed for each second and its headline rides a
    tick; closed, the feed goes back to 5 s — BL64) · ⭐ OPENS · ⭐ TRIED (the store keeps today's price; a reload forgets the tried one) ·
    ⭐ DRAG (a drag on the piston's handle tries a lower price; a tap opens its card) · ⭐ PARTS (a second tap on the
    picture closes the card) · ⭐ MOTION (the picture
    moves; off screen the loop stops, and starts again on screen; under reduced motion it is one still frame). Moved on purpose: `almanacGrid.spec.ts` (Your plan's tiles start
    with the Engine), `almanacList.spec.ts` (fourteen), `viewerAlmanac.spec.ts` (fourteen for the owner; a viewer's, the
    owner's less the Engine and FIRE; WAY IN: no Engine).
- **The Engine's hand (BL66, 2026-11-25)** (spec `pbloc-spec-engine-hand-v1`; Standard, the reviewer's measured
  prototype; the owner's look of step 1: its cards opened off the screen, and its tape read out to a mouse alone; +0 files,
  +5 tests; e2e +3 tests). The same synthetic figures as step 1's:
  - `engineScene.test.ts` ⭐ PLACE (`cardPlace`, the prototypes' `openPop`: 12 px right of a part, level with it; left of
    it where the screen ends; centred where neither fits; above a button, else under it from its left edge; always 8 px
    inside the screen).
  - `engineView.test.ts` ⭐ READOUT WORDS (the Dashboard tooltip's en-US clock, to the second — "8:34:12 AM", read off a
    local time so any zone prints it; "BTC : $100,011", whole dollars; the live price card's last line says how to read
    the tape). TAPE WORDS loses the old hover's words.
  - `engineDraw.test.ts` ⭐ READOUT (`readPoint`: the nearest price, the pen too, none left of the tape's edge; `readBoxX`:
    right of its line, left at the end; as drawn — the line at the nearest price, not under the pointer, the dot on it in
    the line's colour, the box on the card's colour with the moment and the price; a finger's, pinned, rides the tape five
    minutes further left with the same words, and goes when its moment leaves the tape; the box flips at the right end) —
    and FINITE now reads the tape in every state, under a mouse and pinned.
  - `engineWiring.test.ts` ⭐ READ (clearly sideways, the prototypes' rule; only a press begun on the tape; let go,
    pinned; taken by the page, gone; a reading or a mouse's drag is no tap; a new touch takes it away) · ⭐ POP (never
    `position: fixed`; the face positioned; absolute from 640, a sticky sheet under it, the CSS's query the script's;
    the face's last child; `cardPlace`; the part moved above the sheet through the page's scroller; Escape; a press
    elsewhere, the card, the picture and the buttons deciding for themselves; the 350 ms guard; a swap). HAND reads the
    fingertip off the press that ended.
  - `e2e/engine.spec.ts` (9): ⭐ POP PHONE (eleven parts by a finger: each card all on the screen, a sheet 8 px from its
    edges, the part kept above it; the ✕, Escape, a tap elsewhere, a tap on no part, the part again; a swap) · ⭐ POP
    COMPUTER (1280 × 800: four parts' cards on the screen, 330 px, never over their part; a button's above or under it;
    Escape) · ⭐ READ (under reduced motion: a finger sliding along the tape reads it, the readout stays where it let
    go, no card; the next touch takes it away; an up-and-down stroke scrolls the page and reads nothing; a tap still
    opens the tape's card, which says how; a mouse reads it and its readout goes with it; the edge swipe still leaves the
    face). DRAG and PARTS ask for the card as a dialog on the screen.
- **The Engine's price bar (BL67, 2026-11-25)** (spec `pbloc-spec-engine-top-v1`; Light, the reviewer's measured
  prototype; the owner's ask: the prototypes' nameplate where the framing sentence was, and no parts' buttons on a phone;
  +1 file, +7 tests; e2e +1 test). The same synthetic figures as step 1's; the price bar's day an invented line:
  - `engineView.test.ts` ⭐ PLATE WORDS (the pill in the prototypes' words for each feed state; the day's move "▲ 2.0%",
    "▼ 1.0%", flat "▲ 0.0%", one decimal; live: "Coinbase · time · 24h range $50.0K to $51.0K", the canvas's `usdK`; last
    seen: the time it was heard, no range; your typed price: no move, no line; no live price yet: the saved one, said; an
    old line or one price: no move) · ⭐ PLATE LINE (`sparkPoints`: lowest at the bottom, highest at the top, flat across
    the middle, in the 58 × 18 box; its colour the move's).
  - `src/lib/__tests__/priceMove.test.ts` (new) ⭐ MOVE (`lineChangePct`: last against first, none under two prices or a
    first not above 0) · ⭐ RANGE · ⭐ ONE MOVE (the Dashboard chart's "(1D)" and the bar read `lineChangePct`; neither
    computes its own; the bar's line is the chart's 1D history with the live price last, while fresh).
  - `engineWiring.test.ts` ⭐ PLATE (in the face's head on the face's figures; the framing sentence gone; it counts as
    the Dashboard's price, prints whole, flashes only while live and never under reduced motion, and a flash under way
    ends when either stops; never a live region; no feed of its own; the line's colour the move's; the dot still under
    reduced motion) · ⭐ PHONE PARTS (out of sight under 640 px until a key's focus is in the row — the sheet's
    breakpoint — never `display: none` or `aria-hidden`).
  - `e2e/engine.spec.ts` (10): ⭐ PLATE (live, the clock running: the pill, the price, "▲ 2.3%" off the day's line with
    the live price last, "Coinbase · time · 24h range $98.0K to $100K", the line in green, all on the screen; a lower
    price flashes red and settles; motion reduced while a flash is under way ends it at once, for good — v1.0 left it
    on, red first 3 of 3; under reduced motion the new price at once, no flash) · OPENS (the bar on the seed's typed
    price; the framing sentence gone) · PARTS (on a phone the row out of sight, its eight buttons there for VoiceOver; a
    key's focus shows it; Enter opens "This month", all of it on the screen, and closes it) · POP COMPUTER (the row in
    sight on a computer) · READ (the page given room to scroll: the face is about a phone's height without the row).
- **Recorded Strike collateral (spec v3)** — `src/simulation/__tests__/recordedCollateral.test.ts` (pure): ⭐ each month records its OWN reading's `strikeCollateral`; ⭐ a reading without it leaves `btcHeld` ABSENT and the reroll bridge keeps the stored value (mutation `?? 0` → red); zero records 0 (truthiness mutation → red); carry-forward + provisional; ⭐ a cold-destined buy doesn't move `btcHeld`; grep guard `recomputeBtcHeld` absent from `src/` (non-vacuous walker); onboarding source-order guard (`emitBalanceReading` after `setAdvisorStartDate`, baseline write kept). `src/store/__tests__/recordedCollateralStore.test.ts` (real store): cold-destined buy; ⭐ B1 a Strike-only re-anchor records NOTHING, not 0; §9 onboarding anchor; ⭐ B2 a joining device's reconcile reopens no confirmed month (mutation: `btcHeld` in `ROLLUP_NUM_KEYS` → red); ⭐ A4 a `btcHeld`-less entry end to end (CSV → buildPlanBackup → validatePlanBackup → applyPlanBackup; mutation: `btcHeld` back in the validator's required list → red) + the validator both ways. `src/lib/__tests__/ledgerCold.test.ts` (`coldMovedByMonth`, `hasColdColumn`, the CSV column + empty Strike col). `src/components/Advisor/__tests__/monthlyLogForm.test.ts` (`strikeColFragment`: blank → omitted, "0" → 0). `viewerSync.test.ts` S4 + `sync.test.ts`: entries apply VERBATIM (recompute mutation → red). `dailyModeStore.test.ts`: a reading without `strikeCollateral` / a buy records no `btcHeld`
- `dailyMode.test.ts` — Daily Mode P1: `bucketEventToMonth` (date→month 1–12, clamp) + `rollupMonth` (flows draw/buy±usd/paydown; `target:'strike'` deposit/withdraw signed into `collateralDelta`, `target:'cb'` + `cbCollateralReading` journal-only/ignored; latest-`balanceReading`-by-ts stocks, `cbCollateral` never in entry; carry-forward `provisional` w/ priorStocks; empty→`{}`; entry never has collateralAdjustment/btcHeld/cbCollateral/source/confirmed; date-boundary isolation). P2a: `deriveCbCollateral` (latest cbCollateral-bearing event by ts across both kinds; cache fallback; ignores readings w/o cbCollateral)
- `src/store/__tests__/dailyModeStore.test.ts` — Daily Mode P2a store: add(draw+balanceReading)→entry flows+stocks/source:daily/btcHeld intact; buy→btcHeld; **C1 double-count** (two strike deposits + edit-one + delete-one each net once via getCurrentBtcHeld); target:cb journal-only (no collateral change; cb-only month creates NO entry / doesn't flip a manual month to daily; mixed cb+draw month is daily via the draw) + cbCollateral feeds the clock; **BUG1** (cbCollateralReading creates no monthlyLog entry); Partial→Full preserves miningSats/ndpPaid/loggedAt; **C2** (setCbCollateralBtc emits a cbCollateralReading, absent from buildSettingsPayload); **M2** guard (non-daily upsert vs a daily month blocked); confirmMonth + reopen-on-edit; date-change re-rolls both months; `migrateState` v19 backfill (source/confirmed, cbCollateralReading seed for hasCbLoan, cbLtvAction default, cbCollateralBtc reproduced); `partializeState` includes dayLog+cbLtvAction. **P3:** `deleteDayEvent` writes a numeric `deletedDayEvents[id]` + removes the event; a journal-only `addDayEvent(cbCollateralReading)` sets `recordsDirty` + leaves `monthlyLog` empty (publish trigger for the no-month path); raw `setDayLog([cbColl@ts1, cbColl@ts2])` derives `cbCollateralBtc` to the newest (the fold) WITHOUT rerolling monthlyLog; `setDeletedDayEvents` raw-set; `partializeState` includes `deletedDayEvents`
- `src/store/__tests__/collateral.test.ts` — **v20 reading-anchored Strike collateral** on the REAL store: a `balanceReading.strikeCollateral` anchors `getCurrentBtcHeld`; a post-anchor `deposit target:'strike'` adds once; **SEMANTIC SHIFT** — a bare deposit with no reading does NOT move current; `target:'cb'` never touches Strike; latest reading re-anchors; Strike LTV tracks `getCurrentBtcHeld` (not the frozen baseline); baseline stability (`advisorActualBtcHeld` never moves); `setDayLog` folds the strike derive; sandbox isolation; delete keeps the surviving months' RECORDED `btcHeld` verbatim + tombstone; ⭐ upsert never rewrites another month's `btcHeld` (spec v3). `src/simulation/__tests__/strikeCollateral.test.ts` — pure `deriveStrikeCollateral` (anchor by date/ts, post-anchor sum, atomic same-ts flow+reading NOT double-counted, backfill excluded, buys/cb ignored, withdraw sign, no-anchor→fallback)
- `src/store/__tests__/clearViewerData.test.ts` — `clearViewerData()` resets viewer-hydrated fields (monthlyLog→[], deletedMonths→{}, strike*→null, financial SETTINGS_FIELDS→seeds, viewerDataLoaded→false) — the data-remanence fix. Since the plan of record's Run 2 it also resets `viewerStrikeDepositISO` → null (pinned by `planRunStore.test.ts`'s DEVICE)
- `src/lib/store/__tests__/storeCrypto.test.ts` — Phase B encrypted persist adapter (PIN path, in-memory localStorage shim): setItem writes a {ct,iv} envelope (NOT plaintext) + getItem decrypts it; LOCKED (no key) → getItem null + setItem writes NOTHING; plaintext (non-envelope) passthrough; wrong key → getItem null (no throw)
- `src/lib/store/__tests__/storeMigration.test.ts` — Phase C migration (PIN path, localStorage shim, `decryptBlob` vi.mock for the fault path): plaintext→encrypted round-trips to the EXACT original + idempotent; **VERIFY-BEFORE-DELETE — a forced verify mismatch returns false AND the plaintext SURVIVES** (the critical encryption-arc test); no-key → false untouched; encrypted→plaintext restores exactly; decrypt failure → false, envelope intact
- `src/store/__tests__/writerKeyStandalone.test.ts` — the wrap credential is standalone-backed: `setWriterKeyWrapped`/`setWriterKeyWrapMeta` write through to `personal-bloc-writer-key-wrapped`/`-meta` (NOT the persist blob); setting null clears them
- `src/lib/store/__tests__/escapeHatch.test.ts` — escape hatch: `resetPlanToSeeds` (plan/records/strike → seeds; writer credential + nostr identity/relays PRESERVED; 5c: the case marks its signed-in store loaded first — a store without the plan refuses the setters, and the case then proved nothing about income, expenses, credit line and cold; MC64); `resetAndResync` is now RELOAD-BASED — clears all four (enc flag + pending-decrypt marker + on-disk `personal-bloc-store` blob + in-memory key via `clearStoreEncryptionState`) then `window.location.reload()` (node `window`/`localStorage` shims; `reloadMock`); idempotent (no flag/blob/key → still reloads, no throw); + **THE STRUCTURAL GUARANTEE — the module references NO publish symbol** (source-read assertion — a push is impossible by construction, relay data can never be erased; 4e widened the regex to `/\bpublish\w*\(|syncEngine|schedule\w*Publish/`, so the plan and prefs publishers are covered too — F8)
- `mergeRecords.test.ts` — per-month entries merge table: union, newest-wins, loggedAt fallback, tie rule, tombstones, 90-day GC, ⭐ STAMP (`nextJournalStamp`, A3-6), string-key coercion. P3 dayLog block: union-by-id, higher-ts-wins (edit in place), exact-ts tie→local, tombstone-newer→suppressed, edit-after-delete→survives + stale tombstone dropped, >90d GC, idempotent
- `aprAnchors.test.ts` — pins APR unit conventions: runBlocYearOne=decimal (runCoinbaseLoan=percentage left with its projection in 5e, D5-A: 2 → 1)
- `strikeCredit.test.ts` — strikeAvailableCredit = min(line, collateral×50%) − drawn; computeStrikeLtv (value + zero-collateral/price guards)
- `src/hooks/__tests__/useBtcHistory.test.ts` — pure `parseCandles` (newest-first → asc, close index 4, s→ms, slice newest `count`, empty/malformed guards) + `RANGE_CFG` (1H/1D/1W granularity/count ≤300)
- `src/lib/nostr/__tests__/keyVault.test.ts` — PIN-path wrap→unwrap round-trip (PBKDF2→HKDF→AES-GCM), wrong-PIN rejects, malformed-meta throws, PIN-required guards, fresh salt/iv per wrap (the PRF/Face-ID path needs WebAuthn — verified on-device, not jsdom); + Phase-A store-key suite: deriveStoreKey round-trips encryptBlob/decryptBlob, is independent of the nsec-wrap key (same pin+salt, different HKDF info → can't cross-decrypt) while the wrap path still unwraps, wrong-pin blob rejects, random IV per encrypt; + 3a.1 `deriveStoreKeyFromNsec` suite: deterministic (same nsec+pubkey round-trips), nsec-dependent + pubkey-salted (cross-decrypt throws), independent from the nsec-wrap key (can't decrypt the wrap ciphertext), and does not mutate the caller sk; + R2a-2 `payloadKind` suite: wrapping entropy records the kind and `unwrapSecretKey` returns a **32-byte** sk (not the 16-byte payload — that length assertion is what proves derivation rather than passthrough) whose pubkey matches `deriveSkFromEntropy`; a new `'sk'` wrap records `payloadKind:'sk'`; **LEGACY** — meta with the field stripped AND JSON round-tripped (exactly how `WK_META_KEY` persists it) unwraps byte-identically as `'sk'`; `unwrapRecoveryPayload` returns the payload AS STORED (entropy stays 16 bytes, it must NOT derive) and reports `'sk'` for absent; a made-up FUTURE `payloadKind` falls through the legacy path rather than becoming unreadable; the malformed-meta + PIN-required guards still fire through the new reader
- `src/lib/nostr/__tests__/nip06Key.test.ts` — R2a-2 NIP-06 derivation (24 cases, node/real WebCrypto). **The published-vector case PINS the derivation path** (`m/44'/1237'/0'/0/0`, account 0, no passphrase): `leader monkey parrot ring guide accident before fence cannon height naive bean` → sk `7f7ff03d…ba9a` / pubkey `17162c…cd917` / `nsec10allq0…`, plus an independent cross-check that the spec's own npub decodes to the same pubkey. ⚠ **A failure here is DATA LOSS, not a stale fixture.** Also: 16 bytes → 12 words; `skFromWords ∘ wordsFromEntropy === deriveSkFromEntropy` (round-trip); deterministic + distinct-per-entropy; entropy not mutated; `generatePlanKey` self-consistency (both derivation routes reach the same sk, pubkey matches) + fresh entropy per call; `InvalidSeedWordsError` on bad checksum (`'abandon'×12` — ⚠ the canonical `abandon×11 + about` IS valid, so it can't be used here), on a non-English word (`ábaco`), and on empty/whitespace; the error message never leaks the words; `skFromWords` normalizes a hand-typed phrase (padded/doubled spaces, newlines, mixed case). **R2c-4b `entropyFromWords` suite:** `entropyFromWords ∘ wordsFromEntropy === identity` (round-trip); returns 16 bytes; ⚠ **`deriveSkFromEntropy(entropyFromWords(w)) === skFromWords(w)` on the published vector — IDENTITY PRESERVATION, the property the words-import flip rests on** (a failure means every words-import silently authenticates as a different key); normalizes exactly as `skFromWords`; `InvalidSeedWordsError` on bad checksum / non-English / empty; **the error never contains a seed word** (pins the validate-first + rethrow guard against @scure/base's `Unknown letter: "<word>"`)
- `src/lib/nostr/__tests__/ownerGate.test.ts` — `isOwnerPubkey`: matches the owner, rejects a non-owner/null key when configured, unset/empty env → true (no lockout)
- `src/lib/nostr/__tests__/proxyAuth.test.ts` — `getProxyAuthHeader` token cache: caches within ~50s (signs once), re-signs after expiry / on url change / on method change, returns the `"Nostr "` scheme prefix (mock signer, stubbed `Date.now`, `resetProxyAuthCache` per case)
- `src/lib/nostr/__tests__/relays.test.ts` — `normalizeRelayUrl` (passthrough/trailing-slash/lowercase/prepend-wss/reject-http/reject-garbage/localhost-ws/reject-nonlocalhost-ws), `addRelay` (append/dup/invalid), `DEFAULT_RELAYS` shape; + P2 `importNip65RelayList` (mocked pool: found→all-r-tags flat + normalize/dedupe, newest-event-wins, no-event→{found:false}, throw→{found:false}, no-usable-r-tags→{found:true,relays:[]})
- `src/lib/nostr/__tests__/publishRelayList.test.ts` — P2 `publishRelayListNip65` event-shape (mocked signer+pool): PLAIN kind-10002, content '', flat `r` tags, `signer.nip44.encrypt` NEVER called (G2), publishes to `publishTo` when wider than the tag list
- `src/hooks/__tests__/useRelayStatus.test.ts` — P3 pure `readyStateToStatus` mapping (1→connected, 0→connecting, 2/3/other→offline); the hook's socket lifecycle is device-verified, not unit-tested
- `src/lib/nostr/__tests__/ownerAuth.test.ts` — `validateOwnerRequest` (imported from `api/_lib/ownerAuth.js`): valid owner-signed token → `{ ok: true }`; wrong/non-owner key → 403; expired ts / url mismatch / method mismatch / malformed token / missing header / unset owner → 401 (real schnorr via `finalizeEvent` + test keys)
- `src/hooks/__tests__/useMorphoRate.test.ts` — W0 (BL96), Morpho's REST answer through the app's own proxy and `parseMorphoRate`: ⭐ REST SHAPE · ⭐ UNAVAILABLE · ⭐ OLD BUILD · ⭐ WINDOW SAID (Batch 1's entry, below); and the realized band, with its all-in twin
- `src/lib/__tests__/recoveryQuiz.test.ts` — R2c-1 ceremony verify logic (pure, node, injected `rand`, 19 cases): `pickQuizIndices` (an injected sequence yields the expected distinct pair; both ∈ 0–11; **a CONSTANT rand still returns two distinct indices** — the loop-free proof; default `Math.random` over 500 draws always distinct+in-range); `checkQuizAnswers` (correct → true; one wrong → false; **transposed answers → false**; trims+lowercases); `checkNsecTail` (last-6 → true; input trimmed; wrong → false; **case-sensitive** — an upper-cased tail of a lowercase nsec fails). **R2c-7b-fix `checkBackupPassphrase`** (the encrypted path): exact match; ⚠ **trims BOTH sides** — surrounding whitespace on either input still matches (the load-bearing case: the ceremony encrypts with `filePass.trim()`, so comparing untrimmed would reject a re-entry that *would* decrypt the file); inner whitespace IS significant (a passphrase is not a seed phrase — no normalization); case-sensitive; a real mismatch fails; **an empty expected passphrase never passes** (nothing can confirm by submitting nothing); an empty re-entry against a real passphrase fails
- `src/lib/__tests__/recoveryGrid.test.ts` — R2b-3 capture-grid logic (pure, node, real wordlist + validateWords, 19 cases): `distributePaste` (12-exact from any focus → 'fill-from-start'; 5@focus9 → 3 tokens truncated at box 12; 5@focus0 → all 5; single/zero → []; 2@box12 → 1); `suggestWords` ('ab' → abandon/ability/able/about capped at 4; case-insensitive; custom max; 'zzz'/''→[]; a full word still returns itself); `phraseStatus` (NIP-06 vector → valid; **one word swapped to ANOTHER valid word → 'bad-checksum'** — all words valid, checksum fails; normalizes case+whitespace; any empty / <12 → incomplete); `isWord` (case/whitespace-insensitive membership)
- `src/lib/nostr/__tests__/recoveryInput.test.ts` — R2b-2 shape classification (pure, node): `nsec1…` → `nsec` trimmed; a MALFORMED `nsec1garbage` still routes to the nsec door (nip19.decode owns the verdict); UPPERCASE `NSEC1…` → not nsec (bech32 is lowercase) → single token → unknown; exactly 12 tokens → `words`; newlines/tabs/doubled-spaces collapse to single spaces; **12 NONSENSE tokens → `words`, then `skFromWords` throws `InvalidSeedWordsError`** (the classifier/validator boundary); a real phrase round-trips classifier → skFromWords → 32-byte sk; unknown table (empty, whitespace-only, 11 tokens, 13 tokens, single word, garbage, an npub). **R2c-7a fourth kind:** `ncryptsec1…` → `encrypted` trimmed; a malformed `ncryptsec1garbage` still routes to the decrypt door (nip49.decrypt owns the verdict); UPPERCASE → unknown; **the disjointness pin** — `'ncryptsec1'.startsWith('nsec1') === false`, so no check order can confuse the two prefixes (a future prefix edit that introduces a collision fails here)
- `src/store/__tests__/remotePlanFound.test.ts` — R2b-2 (`vi.hoisted` localStorage shim): defaults null; absent from `buildSettingsPayload`; **EXCLUDED from `partializeState`** (session-transient — persisting it would surface a stale `false` on the next boot before any pull ran). Set-once latch asserted as ONE lifecycle `it` (the latch is module-level and vitest isolates the registry per FILE, not per `it`): record(false) → false; record(true) → still false; setRemotePlanFound(null) [Dismiss] → null; **record(false) again → still null** (a bare `=== null` guard instead of the latch would resurrect the notice here)
- `src/lib/nostr/__tests__/sync.test.ts` — 4e: ⭐ the pull asks for records, the journal manifest, plan-events and prefs only (never `settings:v1`); ⭐ a stale `settings:v1` that still arrives changes nothing, on an empty-log and on a migrated device — **IGNORED**: only the records branch's five setters are called and the pull logs no "payload parse failed (skipped)" (`applyRemoteEvent` swallows a throw, so a revived branch calling a setter the mock lacks would otherwise pass); ⭐ **ROSTER pull** — an empty roster and `DEFAULT_RELAYS` reach `applyPlanFold` unfiltered; the prefs pull goes through `hydratePrefs`; records merge-apply (legacy array + v2 payload), relay-behind dirty flag, **fetchAndSync `{ok, planFound}`** (R2b-2: decrypt failure + events present → `{ok:false, planFound:true}` — an unreachable signer must never claim "no plan found"; empty relay → `{ok:true, planFound:false}`; a d-tag-less event doesn't count as a plan), publishEncrypted first-ACK. P3: a records payload carrying dayLog/dayLogDeletions → setDayLog/setDeletedDayEvents called with the merged values; a legacy payload without dayLog hydrates safely (defaults []/{}, no throw). (4e retired the settings-watermark, settings-dirty, Fix B, DUAL-READ STRIP and 4d-stamp tests with the settings branch; the decrypt-failure and d-tag-less fixtures moved to plan-events.)
- `src/store/__tests__/viewerSnapshot.test.ts` — viewer snapshot builders. **⚠ Carries the EXHAUSTIVE trusted-settings key-set assertion (`Object.keys(snap.settings).sort()` vs a 42-key literal — 34 before the plan of record's Run 1 EXPOSED its six policy settings, D9; 40 with them, 41 with BL14's goal, 42 with BL15's venue colours, each a conscious expose) — brittle BY DESIGN.** The sibling deep-equal test is only DIFFERENTIAL (it derives its expectation from `buildSettingsPayload`), so a newly-synced field would leak into every trusted viewer's snapshot and still pass; the exhaustive set is the backstop. Adding a synced setting must be a conscious decision to EXPOSE (add the key here) or to STRIP (add it to `buildViewerSnapshotPayload`'s destructure) — never paste the key in to make the test green. Also: R2a-1 `backupVerifiedAt` is the 4th stripped key; `keyProvenance` is device-local (absent from the payload and BOTH tiers). Plus: owner viewer-config (viewerNpub/Pubkey/Label) IN buildSettingsPayload but STRIPPED from snapshot.settings (+nostrRelays); the Option-B shape (settings+records+strike+**cbCollateralBtc** P3 + **strikeCollateralBtc** C-P4); **P3 BUG2** — snap.cbCollateralBtc === deriveCbCollateral(dayLog,cache) (newest reading, not the cache); **C-P4** — snap.strikeCollateralBtc === deriveStrikeCollateral(dayLog,cache) (the reading, not the cache) + the SAFE payload's Object.keys excludes BOTH scalars; snap.records has entries+deletions but NOT dayLog; viewer-side fields device-local. The plan of record's Run 2 (D9): the C-trusted top-level key set gains `strikeLastDepositISO` (exhaustive; the latest logged Strike deposit date — the viewer reads the 60-day hold from it); the safe snapshot never carries it. The plan of record's Run 4 (D9): the safe block's levels include `cbAtSupportLevel`, `cbLtvAtSupport` is a ratio or null, and the safe thresholds' key set is exhaustive (`cbLimitAtSupport` joins `cbLiqFrac`, `cbLtvTriggerPct` and `strikeLiqLtv`)
- `src/lib/nostr/__tests__/viewerSync.test.ts` — P3/C-P4 viewer hydrate (mocked SimplePool + NSecSigner decrypt + store getState/setState): **BUG3** — a snapshot raw-sets cbCollateralBtc + strikeCollateralBtc (C-P4) AND leaves dayLog empty + NEVER calls setCbCollateralBtc (no spurious reading injected into the viewer's journal); a pre-P3/pre-C-P4 snapshot without the scalars keeps the existing values (?? fallback); a revoked snapshot → clearViewerData, neither scalar applied. 4e: the trusted path calls `applyViewerSettings` (the mock's applier — `viewerSettingsApply.test.ts` pins what it keeps on the REAL store); M-VIEWER-CALL turns its 5 trusted-path `it`s red. The plan of record's Run 2 (D9): ⭐ HOLD — a trusted snapshot raw-sets `viewerStrikeDepositISO` from `strikeLastDepositISO` (no journal event on the viewer), and a pre-Run-2 snapshot with none reads null, never a stale date
- `src/lib/nostr/__tests__/log.test.ts` — nostrLog ring: 50-cap, newest-last, clear
- `src/lib/nostr/__tests__/deviceTag.test.ts` — stable persisted tag, 'anon' fallback, platform label prefix
- `src/lib/nostr/__tests__/liveSync.test.ts` — singleton: double open → one sub, close+reopen, no-pubkey guard; ⭐ **LIVE four** (4e/5b — the live sub's `'#d'` is exactly records / the journal manifest / plan-events / prefs; RETIRED's name grep can't see an assembled d-tag, this can)
- `src/lib/nostr/__tests__/session.test.ts` — `waitForNostrExtension` (the async-injection-race fix): already-present → true immediately; injected mid-poll (fake timers) → true; absent through the timeout → false
- `src/lib/nostr/__tests__/restoreSignerSingleFlight.test.ts` — `restoreSigner` single-flight (Bug 2): two concurrent calls share ONE ceremony (`unwrapSecretKey` invoked once) + resolve to the SAME signer (stub NSecSigner + mocked unwrapSecretKey, no real crypto); a later non-concurrent call runs the worker again (guard cleared on settle); + #5 live-method re-verify: a method flipped to 'nip46' between the entry destructure and the pre-unwrap guard (counter-backed getter on a `getState` spy) bails BEFORE `unwrapSecretKey` (no spurious passkey) and returns the current signer. **P0 pin-forwarding + the pin-aware guard** (5 cases, a deferred `unwrapSecretKey` impl holds a call genuinely in-flight; `beforeEach` re-installs the default impl since `mockClear` keeps the old one): a supplied pin reaches `unwrapSecretKey(ct, meta, '1234')`; no pin → `undefined` (the PRF path is byte-identical); ⭐ **a pin-bearing call does NOT join a pinless in-flight restore** (two workers — it would otherwise inherit the doomed promise's failure and report a wrong PIN); a pinless call DOES join a pinned one (one ceremony, same signer); two pinless PRF callers still share ONE ceremony
- `src/simulation/__tests__/strikeCreditHardening.test.ts` — Hardening 1 (HS-01); each title starts with its GAP id and names the rule it pins: `STRIKE_MAX_DRAW_LTV`: `fullyBackedPrice` is the line over collateral at the 50% draw LTV
- `src/simulation/__tests__/cbMetricsHardening.test.ts` — Hardening 1 (HS-02, HS-03); each title starts with its GAP id and names the rule it pins: `accruedCbBalance` and `accruedCbLiquidationPrice` never age backwards (a future as-of returns the figure unchanged)
- `src/simulation/__tests__/safetyViewHardening.test.ts` — Hardening 1 (HS-04…HS-11); each title starts with its GAP id and names the rule it pins: an entered liq price with a null as-of is never aged (HS-04); the trusted viewer's Coinbase balance is the owner's accrued balance (HS-05); the trusted Strike liq price is bloc ÷ (btcHeld × liq LTV fraction) (HS-06); drop% floors at 0 past the liquidation LTV (HS-07); the safe viewer's Strike bands sit at 0.76/0.82 × the liquidation LTV (HS-08); `scaleSafetyView` with no price keeps factor 1 (HS-09); Safety's CB bar reds at the liq price's fraction × 0.93, not Morpho's 86% (HS-10); the safe viewer's CB bands sit at the sealed `cbLiqFrac` × 0.93 (HS-11)
- `src/simulation/__tests__/runCoinbaseLoanHardening.test.ts` — Hardening 1 (HS-13, HS-14); each title starts with its GAP id and names the rule it pins: at exactly the liquidation price the loan is already liquidatable (HS-13); the LIF penalty is never negative when the seizure is capped by the collateral (HS-14)
- `src/simulation/__tests__/logUtilsHardening.test.ts` — Hardening 1 (HJ-05, HJ-06, HJ-07, HJ-25, HJ-26); each title starts with its GAP id and names the rule it pins: the Strike collateral anchor is the latest by (date, ts), a same-day tie going to the later ts (HJ-05); the CB anchor likewise (HJ-06); `deriveCurrentPosition` reads the last LOGGED month whatever the array order (HJ-07); the expenses re-anchor prompt fires above 5% drift, exactly 5% does not (HJ-25); a non-finite as-of in `coldStorageBtc` is no anchor, like null (HJ-26)
- `src/simulation/__tests__/cyclingSimHardening.test.ts` — Hardening 1 (HE-02, HE-06, HE-07, HE-10, HE-11, HE-27…HE-31); each title starts with its GAP id and names the rule it pins: the draw stops at Strike's ceiling AT SUPPORT (HE-02); a Strike cure's cold at support counts in `coldRetrievedAboveSupportBtc` (HE-06); a 68% stop under a 90% cap runs at the engine's 66.5% clamp (HE-07); collateral leaving Strike starts no hold (HE-10); a migration landing exactly ON the 50% draw line is refused (HE-11); a sub-half-cent Strike residue clears to exactly zero (HE-27); a cure's cold deposit holds the migration two months (HE-28); no sweep after the seizure month (HE-29); on the support line the engine shifts first (HE-30); a top-up landing an ulp over the line holds it (HE-31)
- `src/simulation/__tests__/supportPolicyHardening.test.ts` — Hardening 1 (HE-26); each title starts with its GAP id and names the rule it pins: at exactly 85% LTV the sale is immediate, cash untouched
- `src/simulation/__tests__/crashPlaybookHardening.test.ts` — Hardening 1 (HE-12, HE-13); each title starts with its GAP id and names the rule it pins: the fallback top-up asks doom again after the shift (HE-12); a shift-first draw under half a cent is booked, not dropped as dust (HE-13)
- `src/store/__tests__/persistConfigHardening.test.ts` — Hardening 1 (HJ-08…HJ-13, HY-17…HY-20, HK-13, HK-14); each title starts with its GAP id and names the rule it pins: `migrateState` keeps what is stored: v11 `btcHeld` and `expensesActual` (HJ-08, HJ-09); v19 backfills `confirmed`/`source` only where undefined and seeds `cbCollateralReading` only into an empty journal (HJ-10…HJ-12); v20 keeps a stored `strikeCollateralBtc` (HJ-13); v7 fills only an absent `cbLtvTriggerPct` (HY-17); v8 `btcPriceMode`, v10 `nostrLogin`, v13 `cbLoanBalanceAsOf` survive (HY-18…HY-20); v17 `viewerMode` is `?? false`, a stored true carried (HK-13); v18 leaves an existing plaintext `viewerSecretKey` in place (HK-14)
- `src/lib/__tests__/ledgerCsvHardening.test.ts` — Hardening 1 (HJ-23, HJ-24); each title starts with its GAP id and names the rule it pins: the CB bal and CB LTV cells sit under their own headers (HJ-23); RFC 4180, a quote inside a quoted cell is doubled (HJ-24)
- `src/components/Daily/__tests__/calendarModelHardening.test.ts` — Hardening 1 (HJ-21, HJ-22); each title starts with its GAP id and names the rule it pins: Strike's minimum is balance-neutral, summed into `minPayment` never `paydown` (HJ-21); a withdraw-only day carries the logged pip (HJ-22)
- `src/lib/nostr/__tests__/keyVaultHardening.test.ts` — Hardening 1 (HK-01, HK-02); each title starts with its GAP id and names the identity.md row it pins: `unwrapSecretKey` returns the 32-byte sk and zeroes the decrypted NIP-06 entropy it derived it from (HK-01); `WrapMeta.payloadKind`, a stored vector: a PIN-wrapped key from an earlier build, meta with no `payloadKind`, still unwraps to its 32 bytes, so a wrapped key can never become unreadable (HK-02)
- `src/lib/crypto/__tests__/cryptoClientHardening.test.ts` — Hardening 1 (HK-03, HK-04); each title starts with its GAP id and names the identity.md row it pins: the worker path transfers a copy and never neuters the caller's sk (HK-03); a worker `ok:false` keeps its classified kind, a malformed payload is never reported as the wrong passphrase (HK-04)
- `src/lib/nostr/__tests__/establishOwnerHardening.test.ts` — Hardening 1 (HK-06); each title starts with its GAP id and names the identity.md row it pins: the signer `establishLocalOwner` stores still signs after it zeroes the payload (a held key buffer is zeroed on success/teardown, never in an establish finally; always pass a `.slice()`)
- `src/lib/nostr/__tests__/sessionHardening.test.ts` — Hardening 1 (HK-07, HK-08); each title starts with its GAP id and names the identity.md row it pins: a restored local signer still signs after `restoreSigner` zeroes the unwrapped sk (HK-07); the `restoreSigner` single-flight guard is PIN-aware, a pinless caller after the doomed pinless restore settles joins the pinned restore (HK-08)
- **Hardening 1** (branch `claude/hardening-1`, base c7f709e → 690c38d) — a mutation hunt, then its tests. Suite: 2,914 passed + 6 skipped in 190 files → 2,968 passed + 6 skipped in 205 files (+54 tests, +15 files, the 15 above: safety 13, store-journal 21, engine 13, keys 7). The hunt (Stage 1): 149 mutants planned (cap 160), 143 run in scratch worktrees through four tiers (own tests → vitest related → every source-reading test → `tsc -b`), all restored by md5; 36 killed (31 T1, 5 T2), 107 survived — 105 GAP, 2 EQUIVALENT (HE-20, HE-40), 0 SUSPECT; 54 GAPs tested here, HJ-04 held for audit A2-3's fix, the other 50 left to Hardening 2. Gate (8db636b): G1 `eslint.config.js` ignores `'Claude outputs/**'`; G2 `tsconfig.e2e.json` (tsconfig.node.json's flags + DOM, types node; `e2e/**/*.ts` + `playwright.config.ts`) referenced from `tsconfig.json`, so `tsc -b` type-checks the e2e; G3 `{ timeout: 60_000 }` on five sweeps (placement L108, supportPolicyView L505, crashPlaybookView L569, goalAmount L193, cyclingSimPolicy L1412); G4 `e2e/numberFieldSwipe.spec.ts` L106 `.tap()` → `.click()` (audit A6-2: the HELD test failed alone 2 of 3 before, passed 3 of 3 after). Docs (de3865c / 5aa8186): 25 STALE pointers corrected (almanac.md 13, file-structure.md 12). Records: branch `claude/hardening-1-records`, folder `hardening-1-records/`.
- **Sweep 3, Group 1 — tests and docs (2026-11-24)** (spec `pbloc-spec-sweep-3-v1` v1.2; Light; the run's report:
  `Claude outputs/sweep-3/report.md`):
  - `src/lib/__tests__/rulesPaths.test.ts` (1, new): ⭐ RULES PATHS (every source file a scoped `.claude/rules/*.md`
    names — `x.ts`, `x.tsx`, `x.css`, a path ending in one, or a slash-qualified module like `lib/planGoal` — exists
    under `src/` and sits under one of that file's `paths:` globs; only `general.md` is unscoped; journal.md's `e.ts`
    is no file). Mutation: drop `"src/lib/planGoal.ts"` from engine.md's `paths:` → red.
  - Strengthened: `cyclingSim.test.ts` ⭐ the Strike leg never breaches the margin-call LTV (A6-1 — `cycleMonths: 3`
    keeps the leg open; asserts open rows > 0 and one after a Strike sweep; RISING's `cycleMonths: 1` → red) ·
    `goalAmount.test.ts` ⭐ GOAL KEPT (A6-6 — one assertion per side, more than 5 of 24) · `cyclePath.test.ts` 3
    (A6-4 — ⭐ SHORTCUT, `cycleMultAt`'s exact-hit line pinned in the source, in place of the exp∘log canary;
    deleting the line → red).
  - e2e: `appUpdate.spec.ts` UPDATE CARD waits for each hour's check, out and back · `navigation.spec.ts` the Almanac
    swipe proves the page left gone · `helpers.ts` `openAlmanacFace`'s way back is the button without an aria-label.
  - Titles only: `viewerSettingsApply.test.ts` PREFS (five prefs keys) · `ledgerCold.test.ts` (→ Cold whenever the
    moves are known).
- **Sweep 3, Group 2 — words and display (2026-11-24)** (the same spec; each on the state that broke it, no changed string
  with NaN, Infinity, undefined or "$-"):
  - `decisionView.test.ts` (+4): ⭐ KEEP IT ×2 (A1-5 — a buy after a seizure is kept, from the seizure month on the way
    down, from the month after a month-end one; a seized run's schedule pledges none) · ⭐ FLOORED (A1-7 — `fmtMoveBtc3`:
    every sub-threshold ₿ floored, the batch line and each "(small — can wait)") · ⭐ OPENED BY BUYS (A1-12 — the
    pledged buy's month and the first borrow's, from the rows). `coldAhead.test.ts`'s reference follows `fmtMoveBtc3`.
  - `supportPolicyView.test.ts` (+1): ⭐ UNPAID AFTER SEIZURE (A1-6, a real run seized on the way down in the buy zone).
  - `ownershipFaceView.test.ts` (+4): ⭐ DUST · ⭐ REAL · ⭐ WIRED (A1-10 — `shownDefense` / `shiftShown`: the note, the
    tile and every ⇄ on Cycling, Ownership and Strategy) · ⭐ AXIS (A4-9 — `btcAxisDecimals`).
  - `fmtLtvPct.test.ts` (+3): ⭐ DAILY READING (A4-4) · ⭐ SCENARIO (A4-5, `fmtPpDelta`) · ⭐ CUSTOM TIER (A4-6); the guard's
    TierCards exemption narrowed to the constant tiers' line.
  - `fmtWhole.test.ts` (+1): ⭐ MINING NEGATIVE (A4-7); F1's mining reference takes the same negative branch.
  - `safetyAtSupport.test.ts` (+1): ⭐ VERDICT WHICH BAR · `ledgerCsv.test.ts` (+1): ⭐ DAGGER (A2-9) ·
    `dailyWords.test.ts` (+1): ⭐ DELETE NOTE.
- **Sweep 3, Group 3 — small fixes (2026-11-24)** (the same spec; 3.1 stopped and 3.5 left out — the report says why):
  - `src/utils/__tests__/typedISODate.test.ts` (2, new): ⭐ START DATE · ⭐ START DATE WIRED (a cleared start-date field
    writes nothing — Settings, the sidebar, onboarding).
  - `src/components/ui/__tests__/edgeBackInert.test.ts` (1, new): ⭐ EDGE INERT WIRED · `e2e/edgeBackInert.spec.ts` (1, new):
    ⭐ EDGE INERT (a real second-finger tap on the revealed nav opens nothing; the page takes taps after a cancelled and a
    committed swipe). Plant — no `inert` → red: the Almanac opened.
  - `src/utils/__tests__/pageTop.test.ts`: BL51's PREVIEW AT TOP becomes ⭐ PAGE TOP (AppShell alone resets, keyed on the
    page drawn; the two buttons no longer call it) · `e2e/pageTop.spec.ts` (4, new): ⭐ PAGE TOP at 390 and 1280 px — full
    mode's "Switch to simple view", and an edge swipe out of a scrolled Settings. Plant — the reset off → all four red.
  - `src/hooks/__tests__/useStrikeData.test.ts` (1, new): ⭐ STRIKE GUARD (A5-8) · `demoSeed.test.ts` (+1): ⭐ SANDBOX ONLY
    (A5-7).
- **Sweep 3, Group 5 — Hardening 2's GAPs, tests only (2026-11-24)** (the same spec; Hardening 1's survivors, each mutant
  re-planted on this tree: 43 kept of 45 — HS-18 and HS-19 dropped, killed now by `moveSections.test.ts`'s ⭐ FIGURES;
  HS-37 dropped in the plan, the live price's file). 28 new files, 43 tests; each title starts with its GAP id and names
  the rule it pins; each red under its mutant, the file restored by md5 (the report holds every red message):
  - `src/simulation/__tests__/placementHardening2.test.ts` (HE-03 `strikeRoomUsd` is the room AT SUPPORT) ·
    `planSearchHardening2.test.ts` (HE-33 no path rankable: every path still ranked) · `runBlocYearOneHardening2.test.ts`
    (HE-23 Phase 4: `creditExceeded` first) · `miningUtilsHardening2.test.ts` (HS-39 `dailyEV_sats` is the gross mined sats).
  - `src/lib/__tests__/planPolicyHardening2.test.ts` (HE-04 a non-finite saved setting reads its default) ·
    `src/lib/planEvents/__tests__/compactHardening2.test.ts` (HY-02 the budget counts UTF-8 bytes).
  - `src/lib/nostr/__tests__/`: `syncEngineHardening2.test.ts` (HY-03 the publish sends the compacted log it persists; HY-05
    the `records:v1` stub carries the `minCreatedAt` floor; HY-07 a plan size refusal clears `planDirty`, raises no
    Reconnect) · `publishHardening2.test.ts` (HY-04 the guard measures UTF-8 bytes) · `syncGuardHardening2.test.ts` (HY-06
    exactly the step goes out, a byte past is refused) · `syncHardening2.test.ts` (HY-10 `recordsDirty` breaks a tie for the
    local edit; HY-11 a prefs copy no newer than the watermark is never re-applied; HY-15 a manifest-only pull is
    "absent") · `syncNowHardening2.test.ts` (HY-14 the foreground rebuild is NIP-46 only).
  - `src/store/__tests__/`: `dailyRoutingHardening2.test.ts` (HJ-02, HJ-03 a Coinbase draw re-rolls and lags no month;
    HJ-14 a journal-made month is dated at its anniversary; HJ-17 an emptied month goes only when the journal owns it;
    HJ-20 the reading context carries the CB liquidation price) · `advisorJournalSliceHardening2.test.ts` (HJ-15 the
    reconcile re-rolls month 12; HJ-16 it leaves a current signed month signed; HJ-18 a signed provisional month stays
    provisional; HY-09 a month-log write kicks the records publish) · `dayLogSliceHardening2.test.ts` (HY-16 a
    `cbLiquidationPrice` of 0 is never stamped on a reading).
  - `src/hooks/__tests__/useNostrSyncHardening2.test.ts` (HY-13 `isAuthenticated` in the retry effect's deps — a source
    read).
  - `src/components/Almanac/__tests__/`: `planMonthViewHardening2.test.ts` (HS-15 the catch-up moves cold that exactly
    covers it; HS-16 an unpaid-bills month paints amber) · `supportPolicyViewHardening2.test.ts` (HS-17 exactly 50¢ over
    reads over) · `decisionViewHardening2.test.ts` (HS-23 the seizure price in the formatter handed; HS-24 the one-short
    breaker names 10% under support; HS-25 30¢ of Strike room is "no room") · `ownershipFaceViewHardening2.test.ts` (HS-26
    Yours counts cold once) · `planRunHardening2.test.ts` (HS-31 a broken breaker seed breaks THE MOVE's placement input).
  - `src/components/`: `Tools/__tests__/crashPlaybookViewHardening2.test.ts` (HE-16 the 8-dp step tier floors) ·
    `MonthBreakdown/__tests__/MonthBreakdownHardening2.test.ts` (HE-39 the tier at the starting `btcPrice` — a source pin)
    · `Settings/__tests__/coldStorageViewHardening2.test.ts` (HS-27 a 9 pm entry reads that local day) ·
    `ui/__tests__/numberInputModelHardening2.test.ts` (HS-28 a `'live'` field hands on a typed 0; HS-29 retyping the shown
    figure saves nothing) · `Daily/__tests__/DailyModeViewHardening2.test.ts` (HS-34 every component's
    `strikeAvailableCredit` call passes price third, drawn fourth — a source walk) ·
    `Summary/__tests__/SummaryBarHardening2.test.ts` (HS-38 a deficit prints its minus — a static render, the store a mocked
    selector) · `ui/__tests__/PassphraseInputHardening2.test.ts` (HS-40 the masked input carries all four iOS suppressions)
    · `Settings/__tests__/SettingsMainHardening2.test.ts` (HS-43 every tab Settings lists carries the bar's own name).
- **Sweep 3 — on `main` (2026-11-25)** (spec `pbloc-spec-sweep-3-landing-v1` v1.1: its commit re-applied on the
  Engine's top, with the lines its report kept for after those merges):
  - `cyclingFaceView.test.ts` (+1): ⭐ DUST SUB (A1-10 — the CB LTV tile's "defended from" counts a shift from
    `SHIFT_DUST_USD`, policy off or on; under the policy a month the playbook moved collateral in still reads).
    Mutation: `row.defended` back in `defendedFromSub` → red. `ownershipFaceView.test.ts` ⭐ DUST checks the tile's
    sub on the audit's run too.
  - e2e: `almanacGrid.spec.ts` ⭐ SWIPE and ⭐ LINK prove the page left gone — the grid, the face, the edge zone (1.5's
    snippets). `engine.spec.ts` ⭐ TRIED opens the Almanac after its reload, as `futures.spec.ts` does: it had passed
    through the old guard 1.6 fixed (`openAlmanacFace` read the journal's "Almanac" as the hub, and clicked it).

- **The v2 look — the owner's header and the Engine page (BL67 item 2, BL68; 2026-11-26)** (spec `pbloc-spec-v2-look-v1`;
  Standard; no store change):
  - `Layout/__tests__/ownerHeader.test.ts` (new): ⭐ FULL MODE (`fullModeShown` over all eight combinations, one shown;
    the computer is the dock's `WIDE`), ⭐ JOURNAL TAB, ⭐ BAR (four pages in v2's order — the growth invariant —, the
    brand, Settings last, the theme on the root), ⭐ BACKUP DOT (read in the header, said in its label), ⭐ FULL MODE
    ICON (from 1024 px; the journal's "Full App →" a computer's), ⭐ NEVER FIXED, ⭐ EVERY PAGE (six places draw the
    header — the Dashboard, Daily, Monthly, the Engine, Settings, the Almanac —, gated `ownerHeaderHere`; the old
    cluster gone; AppShell alone draws it), ⭐ SCREEN (no effect writes `simpleMode`; the icon alone writes it), ⭐ WAYS.
  - `Engine/__tests__/engineWiring.test.ts`: ⭐ THEME (new — `ENGINE_THEME` is v2's palette exactly; every token the
    Engine's CSS, the header's and the canvas read is the theme's, or the app's same value, or a venue's; no venue token;
    no hex repeats an app token; two roots import it; no font or colour of the CSS's own); ⭐ TOKENS re-worded (two
    files write a colour); ⭐ PAGE replaces ⭐ HUB (the Engine's branch, the owner's alone; no tile, face or icon; the
    tab never persisted); ⭐ STAGE (the card's width), ⭐ PLATE (+ FIT: one line, no ellipsis, measured then fitted),
    ⭐ PHONE PARTS (+ the try row), ⭐ ONE SOURCE (+ the month's logged, THIS MONTH's "paid").
  - `Engine/__tests__/engineView.test.ts`: ⭐ STATUS replaces ⭐ HEADLINE (the Dashboard's level in the pill — Fair past
    the trigger, Poor at or under the liquidation price — v2's words; no loan, nothing owed, no coins); ⭐ MONTH (v2's
    words, the 50¢ thresholds, the red line only with one, an empty bar never NaN); ⭐ FIT (`fitFontPx`).
  - The Engine leaves the grid: `almanacGrid.test.ts` (thirteen faces, Decision first, FIRE the owner's only),
    `decisionWiring.test.ts`, `fireWiring.test.ts` (⭐ THIRTEEN), `viewerAlmanacWiring.test.ts` (THIS MONTH's breaker
    cache no longer reachable from the hub). AppShell's pins follow `simpleHere`: `backPlace.test.ts`,
    `viewerAccess.test.ts`, `planEdgesWiring.test.ts`, `planYearWiring.test.ts`, `pageTop.test.ts`.
  - e2e: `v2Look.spec.ts` (new): ⭐ EVERY PAGE (the header and the backup dot on every owner page, its page marked), ⭐ FULL
    MODE (a phone opens simple mode and writes nothing; from 1024 px the setting holds), ⭐ ENGINE PAGE (no tile; "←
    Engine"), ⭐ ‹ ALMANAC, ⭐ FIT (one line, never cut, at 320–430 px), ⭐ THEME (v2's font and green on the page and the
    bar alone; Coinbase the app's blue), ⭐ MONTH (the pipes' figures; THIS MONTH's "$200.00 paid" logged so far).
    `engine.spec.ts` opens the Engine by the header and reads the status; its try row by a key (out of sight on a
    phone); its colours v2's. Full mode's tests run at 1280 px (full mode is a computer's); the halves that drove full
    mode on a phone are gone (that state no longer exists).
  - **v1.1 (2026-11-26, after Claude Code's check on the owner's Mac — C1, M1, M2, m1–m7, the owner's calls D5, D7, D9,
    D11):** `engineView.test.ts` ⭐ FIT LOOP (new — `fitFontLoop` measures again until the line fits: a width in
    proportion takes one step; Apple's, `8·px + 180` — 276 px at 12 px in 274, as the owner's Mac measured at 320 px —
    takes two more, and one step alone leaves it over (the premise); a line that never fits stops at `FIT_FLOOR_PX`,
    each step a tenth smaller; no width, as styled). Mutation: the loop cut to one step → red. ⭐ MONTH + the month named
    "Month 3 of 12" (`monthOf`) and `monthInLabel` (the fee named). `engineWiring.test.ts` ⭐ PLATE (the loop wired,
    each size measured; never one step alone), ⭐ WHOLE (new — no line limit, no ellipsis in the Engine's or the
    header's CSS), ⭐ ONE SOURCE (the month and its name). `ownerHeader.test.ts` ⭐ FULL MODE (`simpleAsDrawn`, THE rule
    — `fullModeShown`, which nothing drew by, is gone: m5), ⭐ SCREEN (AppShell asks `useSimpleHere`), ⭐ ONE RULE (new —
    no component reads the synced `simpleMode` but the hook; Sharing and Settings ask it), ⭐ MONTHLY MODE (new — on a
    phone on, no tap, says why), ⭐ ONE WIDTH (new — the computer's one bar), ⭐ WAYS (Settings' button on a subpage →
    its list; the owner's swipe to the Almanac plain). `sharingPreview.test.tsx` ⭐ PREVIEW ON A PHONE (new — the
    screen mocked: a phone with full mode set on the computer has the button). `Settings/__tests__/ndpField.test.ts`
    (new) ⭐ NDP. `viewerAccess.test.ts` ⭐ HOME (the plain under-layer, the owner's alone).
  - e2e v1.1: ⭐ FIT runs at a FIXED clock — at noon and at 10:58:58 PM, a test each (12:xx PM cut the line on the
    owner's Mac while 11:59 AM fitted; `live()` read the real clock) — from 280 px, on invented round ends ($80.0K to
    $90.0K); the fit cut to one step is red on Apple's font alone (Linux's fonts scale evenly: the unit FIT LOOP is the
    sandbox's red). ⭐ MONTH on a plan started the 15th (month 3; the calendar's November holds a month-2 payment the
    figures leave out). New: ⭐ STATUS WHOLE (320 px, a price tried), ⭐ SETTINGS LIST, ⭐ SWIPE TO THE ALMANAC (premise:
    from the journal the journal shows), ⭐ ONE WIDTH (1440 and 1100 px), ⭐ ON A PHONE, SETTINGS SAYS WHAT THE PHONE
    DRAWS, ⭐ NDP.
- **LIVE on the price chart (BL65; 2026-12-04, v1.1 2026-12-05)** (spec `pbloc-spec-live-chart-v1`; Standard; no store
  change; +2 unit files, +16 unit tests, +1 e2e file, +10 e2e): the Dashboard's chart opens on the Engine's tape. v1.1
  (Claude Code's check of v1.0, spec §10) added `onScreen.test.ts`, WAITING's old live price, PER SECOND's "on, then
  off", ⭐ SOCKET LOG, and made `subscribedChannels` strict.
  - `src/components/SimpleMode/__tests__/liveStrip.test.ts` (14, new). The frame is pure, so it is drawn on a canvas
    that draws nothing and notes each call (the Engine's recorder); the component's wiring is read off its source.
    ⭐ STRIP WORDS (the pill; it opens on 5 and a tap goes to the other; the corner by the feed's state; stale past
    `STALE_MS`; the screen reader's line; the readout's price in the chart's dollars; 120 px; pads 30 / 24, gutter 20) ·
    ⭐ TAPE CLOCK (`tapeClock` on the 12-hour clock, midnight "12:00", to the second on a short span — the Engine's tape
    too) · ⭐ STRIP FINITE (eight states × both motions × three widths, 90 frames each with prices arriving, the window
    changed, a readout followed and pinned: no infinite or NaN number reaches the canvas) · ⭐ WAITING (no live price and
    no close in the window: "Waiting for prices", no pen — "No prices right now" once the history failed, BL23, unless a
    live price draws the tape; a 20-minute-old history waits at 5 minutes and draws, faint, at 30; a LIVE price older
    than the window and 90 s — the feed down with the app open — sets no pen either: the corner says how old it is, the
    box waits, or says there are none; inside 30 minutes it is drawn, faint — v1.1) · ⭐ PEN (at the tape's right end a gutter in, in `--btc`, at the live price by the strip's own pads; the line
    ends at it and stays in the plot's room; the corner's words in the strip's type; two whole-dollar levels; 12-hour
    times) · ⭐ WINDOW (5 minutes at once; a tap eases to 30 and back; at once under reduced motion) · ⭐ TICK (a price
    that moved: "+$21" floating left of the pen in green, seven sparks thrown its way in the paint's colour, a ring; a
    fall in red, thrown down; reduced motion: none of the three, the line kept) · ⭐ AWAY (three prices heard between
    frames join the tape, unanswered, and the line runs through them on coming back; after 90 s with none the tape
    starts over and the minute closes inside the gap are drawn; a minute apart is no gap) · ⭐ STRIP READOUT (the nearest price in
    the chart's cents, a line at it, a box on `--bg-card`; `data-read`'s words; pinned, it rides the tape; past the left
    edge, gone) · ⭐ ONE TAPE (both `engineDraw` and `liveStripDraw` call `drawTape` / `drawPen` / `hearTick` and keep no
    tape of their own; the strip's frame imports the tape, the paint, the Engine's words and a point's type) ·
    ⭐ MARKET ONLY (no store, no plan, no loan word, nothing kept, no colour in the strip's three files or its CSS; the
    tokens it reads; the app's type) · ⭐ LIVE FIRST (the pills' order; it opens on LIVE; the headline's range on LIVE is
    1D; the strip where the chart was, in the chart's dollars; `aria-pressed`; the chart's two users and no prop to turn
    LIVE off; the head row wraps, the price never narrower than itself; the window is the strip's own state) ·
    ⭐ ON SCREEN (`useLivePrice({ perSecond: onScreen })`, off until the observer speaks, and by its newest entry —
    `setOnScreen(onScreenNow(es))`, no entry read in the strip, v1.1; the channel's only two holders;
    the loop's condition, its still frame, its cancel; reduced motion's frame a price and frame a second; a price heard
    off screen) ·
    ⭐ STRIP HAND (`pan-y`; the sideways rule; let go → pinned; taken by the page → gone and no tap; the touch that takes
    a readout away is no tap; a tap → the other window; Enter and Space; a button by name; a mouse's readout follows and
    leaves with it).
  - `src/lib/__tests__/onScreen.test.ts` (2, new — v1.1). ⭐ NEWEST WORD (`onScreenNow`: one entry; "on, then off" is
    off and "off, then on" is on; three entries: the last; an empty batch is not on. Mutations: any entry on, every
    entry on, the first entry) · ⭐ ONE RULE FOR BOTH (the Engine's canvas and the strip each hand their observer's batch
    to it and read no entry themselves; they are the app's only two observers, and an entry is read in `lib/onScreen.ts`
    alone). `engineWiring.test.ts` ⭐ FRAMES pins the Engine's line with it.
  - `engineWiring.test.ts` ⭐ LAYERS now lists `./tapeDraw` among the drawing's imports and holds `tapeDraw.ts` itself
    to the paint and a point's type — no dollar printed, no loan named. The Engine's own ⭐ READOUT and ⭐ FINITE
    (`engineDraw.test.ts`) draw the shared tape through the Engine, unchanged.
  - `e2e/liveChart.spec.ts` (10, new; a fake feed, the history and the REST price routed; the strip's words read off
    `data-read`): ⭐ SOCKET LOG (v1.1 — `subscribedChannels` itself, no page: the feed's own sequences give the channel
    left on; a second subscribe, the other channel's before the first is given back, an unsubscribe of a channel that
    is off, and five messages that are not the feed's each come back `unexpected: …`; a new socket starts with nothing
    on. Mutation: the helper letting them through, as v1.0's set did) · ⭐ LIVE OPENS (the pills, LIVE pressed, the strip 120 px tall and as wide as the chart, live, drawn in
    the orange, no recharts under it; "$100,000.00" and "+1.01% (1D)"; a range brings the chart back and names its own
    change) · ⭐ PER SECOND (the channels the socket is left subscribed to: the per-second one with the strip on screen,
    the batch on a range and scrolled away, back each time; one socket; and — v1.1, C1 — with the strip scrolled
    away, its own observer handed one callback of two entries, "on, then off" (an init script keeps each observer with
    its callback: `open(page, { observers: true })`, `fling`): the batch feed still 700 ms on, and no frame asked for.
    Mutation: the observer read by any entry → red) · ⭐ AWAY (three prices sent while the strip is
    scrolled away: back on screen, a mouse drawn back from the pen reads all three) · ⭐ TICKS (the headline and the pen's price
    follow each tick; the left end reads a minute's close) · ⭐ WINDOW (a tap, Enter, Space; a range and back, or a
    reload, opens on 5; nothing kept) · ⭐ READ (real touches through CDP: a sideways slide reads, stays where it lets
    go, pinned a second on; the next touch only takes it away; an up-and-down stroke scrolls and neither reads nor
    taps; a mouse reads, clicks the window, leaves) · ⭐ STILL (frames asked for in half a second: many on screen, none
    scrolled away, none under reduced motion — where a price is still drawn and the tape moves with no price) ·
    ⭐ NARROW (280 px: the pills under the price, at the right, nothing past the screen; 390: one line) · ⭐ VIEWER (a
    viewer's home: LIVE, the channel held, whole dollars).
  - `e2e/livePrice.spec.ts` ⭐ ONE FEED now reads the channels the socket is left subscribed to (Daily: the strip's
    per-second channel; the Power Law face and the grid: the batch) instead of the exact messages — which of the two
    lands first on open is a race. `subscribedChannels` (e2e/helpers.ts) reads a fake feed's log — one list per socket
    — and gives the channel left on. Strict since v1.1 (v1.0 folded the messages into a set, so a second subscribe or a
    stray unsubscribe passed ONE FEED and the Engine's LIVE FEED): each message must be the feed's own, to the letter,
    and a subscribe while a channel is on, or an unsubscribe of one that is off, comes back `unexpected: …` — the
    sequence the exact lists held before BL65, less the one race. Three planted feed bugs (a second subscribe; an
    unsubscribe of the off channel on open; the new channel before the old is given back) turn ONE FEED, LIVE FEED and
    PER SECOND red; on v1.0 all three passed ONE FEED and LIVE FEED. ⭐ FRAME also counts the
    strip (`LiveStripCanvas`: once a price — at most 10 renders over five ticks where the chart, counting its headline,
    makes about 125) and the Safety card the chart sits in (never).
  - `e2e/engine.spec.ts` ⭐ LIVE FEED reaches the Engine from the Almanac's grid and leaves for it (the journal's chart
    holds the per-second channel now): the batch, the per-second channel with the Engine open, the batch again.
  - `e2e/planOfRecord.spec.ts` STALL: the chart opens on its strip, so a history that never answers shows there —
    `data-empty` "Waiting for prices" while the request is open, "No prices right now" past the limit — and on a range
    in the chart's own words, "price history unavailable", as before.
- **The buffer words (BL64's call 3 A, its follow-up; 2026-12-04)** (Light; no store change; +1 unit file, +3 unit
  tests, +1 e2e): the Safety card says the room to liquidation as the Engine does.
  - `src/utils/__tests__/fmtBufferPct.test.ts` (3, new): ⭐ BUFFER (the round loan's 41.86% is "41.8%"; rounded down;
    "0.0%" at or under the line; "—" for a figure that isn't one) · ⭐ NEVER MORE ROOM (7,300 buffers from none to all:
    never above the true figure, never a tenth below) · ⭐ ONE FORMATTER (the Engine's `bufferPctText` is it; the Safety
    card's three lines print through it with the word "buffer"; no "drop away" left on the card, and its stale-price
    warning in the same word — "the buffer is smaller than shown" (v1.2); a grep of
    `src/components/` finds no `(…DropPct * 100).toFixed(…)`).
  - `e2e/engine.spec.ts` ⭐ SAME WORDS (Daily: Coinbase's line "· 41.8% buffer ·", Strike's after its flip "· 76.4%
    buffer ·", no "drop away"; then the Engine's status). `e2e/planOfRecord.spec.ts` SAFETY reads Coinbase's line on
    THIS MONTH.
- **The Clocks (BL63; 2026-12-04)** (Light; no store change; +1 unit file, +3 unit tests, +1 e2e): the Halving Clock
  and the Cycle Clock, one face with a switch.
  - `src/components/Almanac/__tests__/clocksFace.test.tsx` (3, new; a static render, as `cycleClocks.test.tsx`):
    ⭐ ONE TILE (bitcoin's four, "Clocks" first, ungated) · ⭐ SWITCH with ⭐ UNCHANGED (the face's markup is the switch
    — a tablist "Clock", Halving chosen — followed by the Halving Clock's own markup, byte for byte; no Cycle Clock
    under it) · ⭐ CYCLE (one clock or the other, each its own component; the Cycle Clock's link turns the switch; the
    clock last shown in a module variable; no store, no storage; the switch's CSS in tokens).
  - Moved on purpose: `almanacGrid.test.ts` (twelve faces; `clocks` in the catalogue, the order, the gates and the
    pill-row reference; BACK reads the link in `ClocksFace`), `fireWiring.test.ts` (⭐ THIRTEEN is ⭐ TWELVE).
  - `e2e/almanacGrid.spec.ts` ⭐ CLOCKS (one tile; the badge still heads Bitcoin — counted inside the Bitcoin group,
    v1.2: a page-wide count stayed green with the badge under Your plan; the switch over the clock; each
    clock's own words; one clock at a time; the Cycle Clock's link; kept across the grid; nothing stored; a reload opens
    on Halving). The lines that named the two tiles name "Clocks": `almanacGrid`, `almanacList` (twelve items; AGAIN
    reopens the face on its Cycle Clock), `navigation` (the Clocks swap by their switch; "Next halving" asked `exact`),
    `backPlace`, `viewerAlmanac` (twelve faces, a viewer's eleven). With one tile, `readFace` reads the clock the
    face opens on, so PARITY, PARITY LIST and PREVIEW HUB turn the switch and compare the Cycle Clock too (v1.2:
    `readCycleClock`, its premise the Cycle Clock's own link — without the tap it is red); v1.1 had let it out of all three.
    And the first read is held to the Halving Clock (`halvingRead`, cut with Macro: with the face opening on Cycle the
    three stayed green and compared the Cycle Clock twice). ⚠ The entries above are dated: BL48's and BL50's keep the
    counts they shipped with (thirteen, a viewer's twelve) — an entry here is its batch's record, never rewritten.
- **The look's three (BL71; 2026-12-08; v1.1 the same night)** (spec `pbloc-spec-look-three-v1`; Standard; no store
  change; the owner's three words at the Light batch's look, built on its branch before the merge; +1 unit file,
  +4 unit tests, +4 e2e). Round figures: the Light batch's loan — $50,000 on 1 ₿ at $100,000. v1.1 is the review of
  Claude Code's plan for v1.0, before any run: the chart's flash from one live price to the next only, a flash that
  ends with its figure, the tape's foot fitted, the opening window read off the tape.
  - `utils/__tests__/fmtBufferPct.test.ts` ⭐ BUFFER (two decimals, rounded down: "41.86%"; the formatter's `1e-9` held by
    1 − 0.9 and 0.57 — "10.00%" and "57.00%", not "9.99%" and "56.99%"; "0.00%" at or under the line) · ⭐ NEVER MORE ROOM
    (never above the true figure, never a hundredth below it).
  - `SimpleMode/__tests__/priceChart.test.ts` (3, new): ⭐ ONE PRICE ×2 (the chart's `.price` carries the Engine's
    `.tkPrice` declarations, its phone size and its reduced-motion rule, the Engine's typeface and tabular digits, the
    same two flash rules; both prices count through `useCountTo` and flash through `useTickFlash`; the chart's figure
    is the feed's price only while the line ends in it — `isTick` — and anything else is no figure to the flash, v1.1;
    a flash is made in the hook alone) · ⭐ TICK FLASH (v1.1: `tickFlashOf` by a table — up, down, the same price, from
    or to no figure, off; and the effect sets its answer on every run, before either return. Mutation: an early return
    before the flash is cleared → red).
  - `Engine/__tests__/engineView.test.ts` TAPE WORDS gains FOOT FIT (v1.1: `liqFooterFit` — the width's own wording
    at 11 px when it fits, the same words at 10 px a little short, the next shorter after that, the price alone
    always; measured with steady digits, so "41.11%" and "40.00%" fit alike; a sweep of widths and rooms, with the
    counts that stepped down and that went smaller as its premise) · `engineDraw.test.ts` ⭐ FOOT (v1.1, new: every canvas width from
    300 to 760 — the foot drawn from 8 px inside the box's right end and 4 px clear of its left, or the price alone; at
    11 px or 10, the first that fits from the width's own wording; every wording drawn somewhere, both sizes reached.
    Mutations: the width's wording whatever its room, v1.0; nothing kept clear at the box's ends; no smaller step;
    straight to the price alone → red).
  - Moved on purpose: `engineView.test.ts` WORDS, STATUS, CANVAS WORDS, TAPE WORDS (the buffer's figures, two decimals);
    `engineWiring.test.ts` ⭐ PLATE (the flash's lines are the hook's; the bar says when); `liveStrip.test.ts` STRIP
    WORDS (it opens on 30), WINDOW (v1.1: a first frame on the window it opens on, 30 minutes, at once — its words said
    "opens on 5" of the test's own frame) and LIVE FIRST (v1.1: the frame is drawn on the strip's own window).
  - `e2e/liveChart.spec.ts` ⭐ PRICE (new: the headline's computed type on the Journal and the Dashboard is the Engine's
    own price's — 32px on a phone, 24px on a computer; it flashes the page's green on a higher price and its red on a
    lower one, then settles; under reduced motion it jumps and never flashes; to the cent on the Journal, whole on the
    Dashboard) · ⭐ TICKS ONLY (v1.1, new: with this device's copies of the day and the week six minutes old, every
    colour the price takes is watched frame by frame — no green or red at the hand-over, none at a range tapped; a
    live price then flashes and the watch sees it. Red on v1.0, at the hand-over) · ⭐ FLASH ENDS (v1.1, new: a range
    with no history yet, tapped mid-flash — the colour settles and stays. Red on v1.0: green for the whole wait).
    Moved on purpose: LIVE OPENS, WINDOW and READ (the strip opens on 30: the same taps, from the other window) —
    and, v1.1, LIVE OPENS and WINDOW read the tape's left end under a mouse (`backMin`: about half an hour back on
    opening, about five minutes after a tap), since the words alone passed a strip that said 30 and drew 5; AWAY and
    TICKS tap to the last 5 minutes first — three prices a second apart are three places there; NARROW (the price to
    the cent at 32px: on a phone the head row is two lines. v1.0 held "the pills under the price at 390" — true of
    this workspace's sans, not of a narrower face, where the pills keep the price's line and the day's change goes
    under it; v1.1 holds what is true on any: at 390 two lines, nothing over the price or the change, the pills at
    the right; at 280 the pills under; at 600 one line);
    `e2e/engine.spec.ts` ⭐ FOOT (v1.1, new: the tape's foot as the canvas drew it — `fillText` watched — at ten widths
    from 390 to 470: its left end inside the tape's box at each, at 11 px or 10; the price alone at 390, the short
    wording where it fits, and the 10 px step somewhere on the walk — true of any typeface 0.86 to 1.1 times as wide
    as this workspace's, and of most up to 1.5; a face narrower than 0.86 never needs the step. Red on v1.0 at 392 in this workspace: "$58,140 ·
    41.86% below ↓", 145 px in a 151 px box; red with no smaller step) and SAME WORDS' title (it said "one
    decimal"); `e2e/engine.spec.ts` and `planOfRecord.spec.ts` SAFETY (the buffer's figures: 41.86%, 76.47%, 28.22%,
    35.40%).

- **The look's four (BL72; 2026-12-09)** (spec `pbloc-spec-look-four-v1`; Standard; no store change; the owner's look at
  the look's three — the live figures, the Engine tape's foot on a phone, the Dashboard's price, the strip's look, the
  Journal's dollars; +1 unit file, +4 unit tests, +3 e2e; v1.1, from Claude Code's plan of v1.0: Daily's trio figure at
  the shown price — no test added, three widened). Round figures: $50,000 on 1 ₿ at Coinbase at $100,000 — 50.0%, a
  41.86% buffer; at a live $100,200, 49.9% and 41.97%; Strike's $30,000 line on 0.5 ₿ with $10,000 drawn, bound by its
  collateral — $15,000.00 available at $100,000, $15,050.00 at $100,200.
  - `lib/__tests__/shownPrice.test.ts` (new, 3): ⭐ SHOWN PRICE (the feed's state and the price by a table — live, stale
    past 5 minutes, manual, off; the live price while live, else the saved one) · ⭐ ONE RULE (the Engine's feed and
    price, the hook, the Safety card and the Dashboard's reading, net coins and bars read it; the hook asks no channel and
    in manual mode hears no price and runs no minute clock; `useViewerSafety` hands the shown price in as its inputs' too — the
    trusted path read its inputs' saved price in the first cut, and the browser's LIVE FIGURES saw "Coinbase LTV 50%" at
    a live $100,200; v1.1: Daily's trio figure, `TrioAvailCredit`, at the shown price) · ⭐ FIGURES APART (the
    Dashboard's screen reads no price; its figures are `HomeFigures`, handed the owner's mark as the screen reads it —
    truthiness; v1.1: Daily reads no shown price and computes no available credit, its trio's figure its own component).
  - `SimpleMode/__tests__/liveStrip.test.ts` ⭐ PLAIN (new: no dashed level, no box fill or border, no level or time
    lines, nothing rounded; the price line stroked first and only the pen's ring after it; the fill 0.22 to none; the line
    green up, red down, muted old, the faint grey stale; the waiting strip draws no box). Moved on purpose: the tones (no
    `--btc`; `--text-muted`), PEN (the line's colour; no levels or times named), STRIP FINITE's premise (the waiting
    words alone, 12 calls a frame), MARKET ONLY (the tokens; no bitcoin orange), LIVE FIRST (the strip told its tone),
    ON SCREEN (a still frame on a change of colour).
  - `Engine/__tests__/engineView.test.ts` TAPE WORDS' FOOT FIT → one line wider than `FOOT_STACK_MAX_W` (190), three on
    a phone's tape — at 11 px, a step smaller, or the price alone; the same lines and size whichever digits show; the
    sweep reaches both sizes of the stack. `engineDraw.test.ts` ⭐ FOOT (every canvas width from 300 to 760: three lines on
    a phone's tape, each inside the box, the last over the times and the others above it; one line wider; the plot's
    room 62 px under its lowest price with three lines, 50 with one — `tapePadBottom`).
  - `priceChart.test.ts` ONE PRICE (the Dashboard's `.price.hero` 40px, no phone rule of its own; the Dashboard's chart
    alone is `hero`); `btcCandlesCache.test.ts` F12 MONEY and `planRunWiring.test.ts` CENTS (the Safety card's chart in
    whole dollars — moved on purpose); `planRunWiring.test.ts` GOAL (net coins at the shown price, read in `HomeFigures`);
    `planEdgesWiring.test.ts` SAFETY and VIEWER (the card's one input set at the shown price; the viewer's reading too).
  - `e2e/livePrice.spec.ts` ⭐ LIVE FIGURES ×2 (new: live mode, the clock installed so the saved price stays — a tick to
    $100,200 moves the Journal's card to "49.9% LTV" and "41.97% buffer" and the Dashboard's gauge to "Coinbase LTV
    49.9%", and back with the next; v1.1: the card's Strike line and Daily's trio both to "$15,050.00" — the two agree;
    manual mode: the card, the trio and the gauge stand at the typed price) · ⭐ FIGURES FRAME (new: live mode, five prices
    — the Safety card, Daily's trio figure (v1.1) and the Dashboard's figures re-render 5 to 7 times, the screen, its
    header and the frame never). Moved on purpose: CHART, FRAME, SAVED PRICE, NO REAL FEED (whole dollars).
    `e2e/liveChart.spec.ts`: LIVE OPENS and STILL count the line's colour, the page's green or red (`lineInk`; the orange
    before); PRICE (the Dashboard's type at 40px, phone and computer; whole dollars on the Journal); READ, TICKS, AWAY,
    NARROW, TICKS ONLY, FLASH ENDS (whole dollars); NARROW's comment (Apple's face is wider, measured on the Mac).
    `e2e/startup.spec.ts` ⭐ F12 AT ONCE and ⭐ F12 OLD: the device's copy and the live history on Daily in whole dollars
    ("$98,765", then "$99,000"; to the cent until then). Left as it is: `planOfRecord.spec.ts` RUN 2.1's scan of Daily
    and THIS MONTH finds no whole-dollar figure because no price reaches that page's chart (the Coinbase hosts resolve
    nowhere); a change that gives it one must leave the chart out of the scan — its headline is whole since BL72.
    `e2e/engine.spec.ts` ⭐ FOOT (the foot's lines as the canvas drew them, at ten widths from 390 to 470: three at 11 px on
    a phone's tape — the price between — on baselines 52, 39 and 26 px over the box's bottom, the red band 72 px; one line
    with the buffer wider; every line inside the box).

- **"% used" against what Strike lets you borrow now (BL73; 2026-12-10)** (spec `pbloc-spec-credit-used-v1`; Heavy — a
  Safety figure; no store change, no wire change; +1 unit file, +11 unit tests, +2 e2e; with the look's four's M1, m1 and
  m2; v1.1 from Claude Code's plan — R1 a sealed ∞ read back, R3 a balance with no line, R4 Scenario's price floor, R5 the
  owner's call: the top line takes credit amber at most). Round figures: $10,000 drawn on a $30,000 line, 0.5 ₿ — Strike
  lends $25,000 at $100,000 (40% used), $20,000 at $80,000 (50%), $10,000 at $40,000 (100%).
  - `simulation/__tests__/creditUsed.test.ts` (new, 8): ⭐ IDENTITY (`creditUsedOf` — the larger of the line's share and
    the LTV over 50% — against the balance over `strikeAvailableCredit`'s limit, over 3,136 cases to 1e-12, the edges
    exact: nothing drawn 0, a debt with no collateral or no line ∞; each binding, each edge and the no-line case reached
    more than 50 times) · ⭐ VIEWER (the copy through JSON, as the relay delivers it: a viewer's figure and tones — the
    credit's, Strike's, the top line's — against the owner's, exact at the sealed price and where ∞, to 1e-12 elsewhere;
    the preview the viewer; collateral 0 and no line in the grid; the figure moved in 246 of 1,024) · ⭐ JSON (a debt with
    no collateral, Strike's and Coinbase's: the wire carries null, a viewer and the preview read ∞ and red, as the owner)
    · ⭐ WIRE (sealed at $40,000, where the collateral binds, viewed at $150,000, where the line does: the viewer reads the
    owner's third, which a sealed figure would hold at 100%; the safe block's eleven keys) · ⭐ SEALED LEVELS (every read of
    a copy's field in the app is the scaler's five — the sealed `creditLevel` and `overall` are read by nothing) · TONE
    (with the collateral binding, green at 66.7%, amber at 80%, red at 100%, the line's share a third; the top line amber
    at most, a viewer's too; red stays for liquidation risk at $28,000) · THE CARD (the figure is the "$X of $Y" beside it;
    "40%" at $100,000; ∞ with no collateral and with no line, "∞" through `fmtLtvPct`; 0 with nothing drawn) · ⭐ ONE
    FIGURE (the card's words and fill, the Dashboard's gauge, Scenario's row and Ownership's — at the row's own LTV, A10 —
    read `creditUsed`; Scenario's price lever starts at $1,000).
  - `safetyView.test.ts`: the bands' premise (line-bound, the figure the line's share); creditLine 0 — the line's share 0,
    "% used" ∞ with a balance and 0 with none; `scaleSafetyView`'s three prices carry `creditUsed` (1.0 at the sealed
    price, 2.0 at half, the line's 0.70 at double) beside the line's share passed through; `deriveViewerOverall` — red
    credit alone now amber (was red), amber credit amber. `scenarioDiff.test.ts`: the price-drop case's premise rewritten
    (credit used rises with the drop but was already red at 100%) and a new case — a $50,000 price what-if takes
    "Credit used" from 40% to 80%, green to amber, the LTV green.
  - `lib/__tests__/shownPrice.test.ts` ⭐ READERS (new — the look's four's m2: the six files that read the shown price;
    THIS MONTH's `usePlanCardInputs` on the saved price).
  - `e2e/livePrice.spec.ts` ⭐ CREDIT USED ×2 (new: live mode, the clock installed — the Journal's card "40% used" beside
    "$10,000.00 of $25,000.00", then at a live $80,000 "50% used" beside "$10,000.00 of $20,000.00", the saved price
    unmoved; the Dashboard's "Strike BLOC credit 50%", and 40% back with the next price; manual mode: the card and the
    gauge stand at 40% while the chart hears $80,000).

- **The Engine under support (2026-12-23)** (spec `pbloc-spec-engine-truth-v1`, part 1; Standard; no store change, no engine
  change; +12 unit tests, +1 e2e; synthetic round figures — the browser's seed is Micro's). Found with BTC a third under
  support: Macro assumed a 51% rise next month and never said it, neither view named the breaker one month-end short of
  tripping, and the month panel said the red line sinks in a month it rises.
  - `Almanac/__tests__/supportPolicyInputs.test.ts`: ⭐ NEXT ×2 (`breakerNext`: a close a dollar under its line, handed to the
    real fold, breaks the model and a dollar over it doesn't, in any month and over a year's end; nothing from a fold that
    stops short of last month's end, or with none).
  - `Engine/__tests__/engineScene.test.ts`: ⭐ RED LINE ×2 (over a sweep of positions, zones and settings run through the
    real plan, the way the line moves is that month's `cbSeizurePrice` against today's, and the reason true of the month —
    every reason reached; on the scene, none with no line, no month or a sale on the way) · ⭐ HALT (THE MOVE's own state;
    the deciding month-end only one short, and known).
  - `engineView.test.ts`: ⭐ RED LINE WORDS (each reason; the case v2's words had backwards) · ⭐ HALT WORDS (paused, one
    short, broken, a travelled month, a break nothing re-arms; every month named; no advice). Moved on purpose: MONTH (the
    red line's half of its sentence is `redLineText`'s; "a little each month" is "this month").
  - `macroRun.test.ts`: ⭐ BACK (on the line from the window's end on; "Never" keeps today's distance, month after month) ·
    ⭐ OPENS (never a step up; the owner's pick stands whatever the price) · ⭐ ONE STORY (at eight prices from 0.35
    to 0.995 of support, the breaker fresh or one short: on Support neither THIS MONTH nor Macro's next month borrows; on
    the other paths only a month back over support does; on the old start the same sixteen months borrow). Moved on purpose: SAME RUN sweeps the
    three windows; PATHS and DEFAULTS name the window.
  - `macroScene.test.ts`: ⭐ HALT (each month's from the run's own zone; today's the plan's; none after a sale); OUTSIDE today
    at a halt. `macroView.test.ts`: OUTSIDE WORDS and AT SUPPORT at a halt, PLAYER (`macroNote`: a first step of 5% or more,
    either way). `macroWiring.test.ts`: SWITCH (`lastBack`, in memory alone). `engineWiring.test.ts` ONE SOURCE:
    a name. `macroDraw.test.ts` KEY CLEAR: the key's words stand on a plate, the lines behind them.
  - v1.3, from Claude Code's run (2026-12-27): HALT says a break whatever THE MOVE's state; ⭐ RED LINE, a third (debt moved in named only when
    it did more than the interest); `engineDraw.test.ts` GAUGE (the number over the needle); `macroDraw.test.ts` ⭐ NOT STRUCK OUT (a tank's level
    never a line through its words). SAME RUN has a minute.
  - `e2e/engineMacro.spec.ts`: ⭐ UNDER SUPPORT (an invented history — September closed over support, October 25% under it —
    and BTC a third under it in November: both views say the plan is paused and what November decides, the lamp isn't green, neither borrows next
    month; 1 month, picked, borrows and says the rise; Never doesn't).
  - Mutations: named in each ⭐; planted by the package's `plants.py`.

- **The Engine's look, live feed and speed (2026-12-23)** (spec `pbloc-spec-engine-truth-v1`, part 2; Standard; no store
  change; +1 unit file, +16 unit tests, +2 e2e; synthetic round figures).
  - `Engine/__tests__/canvasPace.test.ts` (3, new): ⭐ DUE (every frame while something travels, on 60 and 120 Hz; thirty a
    second at rest on 60, 90 and 120; a jittery screen loses none; a hand is answered on the next frame) · ⭐ SHARP (three
    pixels a point, never more than the screen has) · ⭐ BEHIND (fifteen more late frames than timely ones,
    travelling or at rest, and it is two until the picture is opened again; a hiccup, a screen at rest, Low Power Mode's 33 ms or
    a page that was away says nothing).
  - `engineScene.test.ts`: ⭐ SCALE (the prototypes' rule) is gone for ⭐ FRAME (hung on the loan; one height one buffer; the
    very object held through a 45% fall, the red line unmoved; the loan moves the red line alone; a new one when either runs
    out of room; no number breaks it) and ⭐ STAYS (a dragged price stays, over every price the hand can reach; a stretch is
    never kept) · ⭐ RAIL (at 241 prices for five positions it says what `cbBarLevel` says) · ⭐ ROUGH (the half hour's range,
    the live price counted, nothing older; the motor's speed).
  - `engineDraw.test.ts`: ⭐ PUSH (two engines alike but for the way the price went stand apart; the first price, the idle
    stroke alone) · ⭐ TURN (settles at the half hour's roughness, no price arriving) · ⭐ SLEPT (after ten minutes' sleep the
    line runs through each minute's close; a minute without a price is no gap) · ⭐ RAIL DRAWN (each stretch in its colour, at
    its price; only what is left) · ⭐ TRAVELLING. `macroDraw.test.ts`: ⭐ TRAVELLING.
  - `engineView.test.ts`: ⭐ LIVE WORDS. `engineWiring.test.ts`: ⭐ PACE · ⭐ HELD · ⭐ FIRST SCREEN. `macroWiring.test.ts` STEADY:
    the shape. `SimpleMode/__tests__/liveStrip.test.ts` AWAY: the gap's name moved (`TAPE_GAP_MS`), its rule unchanged.
  - `e2e/engine.spec.ts`: ⭐ STILL (a 128 px drag across the red line: the picture doesn't move a pixel, the piston stays where
    it is left) · ⭐ FIRST SCREEN (390 × 844: the whole tube; Macro's Play and slider, and in their own place at the page's
    end). Moved on purpose: OPENS, TRIED (the two sentences under the picture), POP PHONE and POP COMPUTER (the parts' new
    places); `engineMacro.spec.ts` TODAY ×2 (Micro's words from both places), LIVE TICK (a second's price lays out nothing; a
    twenty-year run fewer than one change a month); `v2Look.spec.ts` STATUS WHOLE.
  - Mutations: named in each ⭐; planted by the package's `plants.py`.

- **The engine itself (2026-12-23)** (spec `pbloc-spec-engine-truth-v1`, part 3; Standard; no store change; +8 unit tests;
  synthetic round figures). How the machine's parts look is `machineArt.ts`'s; these hold what a change of look must not break.
  - `engineDraw.test.ts`: ⭐ DRAWN ONCE (every call made off the screen, where the parts are painted, is counted: a price
    falling or at rest paints none again; a new width, sharpness or holding does) · ⭐ LET GO (a picture that closes empties every
    canvas it kept, and its own; `engineWiring.test.ts` ⭐ LET GO: both canvases do, once, as they close) · ⭐ ONE HEIGHT (at four
    prices and loans the piston's foot stands at the price and the red line at the liquidation price, each piston inside its
    glass) · ⭐ NAMES CLEAR
    (every fourth width from 300 to 760, six kinds of loan: both pipes pass more than a union's half width outside every name
    under the tubes) · ⭐ OLD BROWSER (no `createConicGradient`: it draws, every number finite). `macroDraw.test.ts`: ⭐ BOTH
    FLOW (a month that pays both tanks: two colours in the trunk, half a period apart, no steel over either) · ⭐ DRAWN ONCE (at
    rest nothing; on the way to another month nothing either, the flywheel drawn straight on the picture; there, the flywheel
    alone, once).
  - Moved on purpose: `engineDraw.test.ts` GAUGE (the needle is a blade now, its tip at 0.84 of the dial, not 0.78), RAIL DRAWN
    (the rail 3.5 px further right), FINITE (five widths and five places of the cycle too); `engineWiring.test.ts` and
    `macroWiring.test.ts` LAYERS (the new file among what a drawing may read, and what that file itself may).
  - Mutations: named in each ⭐; planted by the package's `plants.py`.

- **Engine · Macro (step 2 of the Engine, BL61, BL69; 2026-12-04)** (spec `pbloc-spec-engine-macro-v1`; Standard; no
  store change; +5 unit files, +77 unit tests, +1 e2e file, +21 e2e — v1.1 added seven unit tests and four e2e, v1.3 six
  and two, v1.4 four and two, with one more in `supportPolicyView.test.ts`, v1.5 one and one, with one more in
  `supportPolicyWiring.test.ts`). Synthetic round figures throughout: $50,000 on 1 ₿
  at Coinbase, $20,000 on 1 ₿ at Strike (the unit tests), $10,000 on 0.5 ₿ (the browser's seed, Micro's), $100,000.
  - `src/components/Engine/__tests__/macroRun.test.ts` (10, new): ⭐ ONE SEQUENCE ×3 (THIS MONTH's run is `planPathRun`
    on its flat year, field for field, and carries its facts; a path of any length — the support line, the rows and the
    path as long as it; the caller's path never kept or changed) · ⭐ SAME RUN (on each path and at 5 and 20 years the
    rows are the Decision face's own sequence's, built a second time in the test: the path, the support line, THE MOVE,
    the engine's whole result) · ⭐ MONTH 0 (Macro starts where THIS MONTH starts: the same start date, move and
    support, today's price exactly) · ⭐ PATHS · ⭐ HORIZON (5, 10, 20 years; junk opens on five; one year to twenty) ·
    ⭐ DEFAULTS (read off `DecisionFace.tsx`: Support, on the line, 60 months, a 240-month cap, the cycle unshifted) ·
    ⭐ CALENDAR ×2 (month m is m calendar months on, its leg the Cycle Clock's; the turns strictly inside the run, each
    in the month that holds it).
  - `macroScene.test.ts` (25, new): ⭐ LAYOUT ×2 (the prototype's phone machine at 390 px; never narrower than 300 px
    or wider than 700) · ⭐ GEOMETRY · ⭐ SERIES (the run's path and support line; month-ends on the Decision chart's
    own liquidation line, today's the Dashboard's; the zones; every line inside the scale) · ⭐ ROW VIEW ×2 (a travelled
    month's status is `deriveSafetyView` on the row — levels, liquidation price, buffer, at-support reading; the
    Dashboard's as-of date and an entered liquidation price never reach a row: the debt is not accrued again) ·
    ⭐ TODAY ×2 (month 0 is Micro's card, the very object; with a move to make this month, the liquidation price, the
    loans at support, "over" and cold storage are still the position as it stands — never the run's opening — and the
    move shows as month 1's) · ⭐ LOANS (each loan at that month's support by `ltvOf`, under the plan's own stops; "over"
    by the plan's month-end rule) · ⭐ TANKS (what the line paid this month and so far; who paid the rest — income, the
    cash reserve, nothing: the four parts are the bill, and income never pays more than it is; at the goal; cold
    storage against the run's peak, on a run handed in where it falls) · ⭐ GYRO · ⭐ OUTSIDE ×2 (today the day's move,
    calm under 5%, rough from 10%, nothing to read for a typed price; a travelled month, the plan's zone) · ⭐ ENGINE ·
    ⭐ PLAN (the whole run, the same at every month) · ⭐ VERDICT · ⭐ PLAY END (v1.1: Play stops at the last month, at
    a sale's month, at month 1 for a run that sells in its opening month — on $95,000 against 1 ₿ at $100,000 the run's
    `liqMonth` is 0 — never at today; over the grid the stop is a month of the run that says the sale) · ⭐ MONTH PART (v1.1: for every month of twenty runs
    `macroMonth` is the scene's own month, card, sale, lamps and verdict — alone, and with the run's figures handed
    in) · ⭐ MONTH · ⭐ WHEEL (the flywheel never turns back; a hand's angle finds its month) · ⭐ REGIONS · ⭐ STRIKE SOLD
    (v1.3: on $25,000 against 0.5 ₿ at Strike with a $40,000 line, income $4,000 and bills $3,500 — month 1's call sells,
    Coinbase never does — the plan's figure is each month's `strikeLiquidatedBtc` over the months shown, the engine's own
    total; a month's sale its row's, today's none) · ⭐ EVERY COIN (v1.4: $35,000 on the same 0.5 ₿ — month 1's
    immediate sale takes every coin and leaves debt: the month's sale carries what is still owed, the run's figure the
    last sale's, and the faces' summary the same figure off the same run; a later sale back to 65% after coins came back
    is the last sale's; a sale under the coins' value, none; coins unknown, never "every coin"; a call met in part by the
    cash reserve carries the row's cash, cold under the display floor none) · ⭐ STRIKE LAMP (v1.3: the Plan lamp "coins sold" at every month;
    Play plays the run) · ⭐ STRIKE SWEEP (v1.3: over 54 runs the plan's figure says a sale exactly where the engine sells
    Strike's coins inside the horizon — sales and none both reached).
  - `macroView.test.ts` (21, new): ⭐ SWITCH · ⭐ ONE MONTH (today "Today:", a travelled month its own name; the
    sentence is Micro's on the month's figures) · ⭐ SOLD (the sale's sentence; no at-support line; the tank's "coins
    sold: no new debt", on the engine's own rule — nothing drawn after a sale) · ⭐ AT SUPPORT (the Dashboard's line on
    either side of the limit, every month with a reading; the move's clause today only) · ⭐ OUTSIDE WORDS · ⭐ ENGINE
    WORDS · ⭐ PLAN WORDS · ⭐ BOARD WORDS · ⭐ BOARD CELL (a pressed lamp's reading over its name, in its own level) ·
    ⭐ STEADY LIST (v1.1: on six kinds of run, whatever the page shows at any month with any lamp pressed — the
    status's four texts, the bar's first cell, each lamp's reading, built as the page builds them from the whole scene —
    is in `macroSteady`'s list, each once) · ⭐ STEADY TEXT (v1.1: the headline whole; the chip and the at-support line
    only where the month has them; a run with a sale lists both kinds) ·
    ⭐ LABELS (the flywheel, the chart's key with the month's figures, the limits by `limitText` — a held limit keeps
    its decimals, "Both limits 45%" where they are alike — the titles, the note) · ⭐ TANK WORDS (who pays; why the line
    rests in each zone, at the goal; never "pays" on a resting line; the cash reserve named; v1.3: a month with no bills
    says so, never "no room to borrow" — every month of a run with no bills) · ⭐ COLD MOVE (v1.3: 4 ₿ at Coinbase, a move
    this month that sends coins to cold — month 1 says them "since today" (v1.4: shorter, to read at 320 px), no later
    month does, and a run with no move never) · ⭐ ARIA · ⭐ PLAYER (v1.3: Play names the year of the month it stops at; "again" only
    once a Play reached it) · ⭐ STRIKE WORDS ×2 (v1.3: on STRIKE SOLD's run, the lamp names the coins and the month at
    every month, never "no coins are sold"; the sale's month — "Jan 2027: Strike's margin call sold …" — and the
    picture's words say it, the month after reads as before, and the list the status keeps its height for holds it;
    several months of sales, with Coinbase's sale, with bills nothing pays — each said; v1.4: the sale's month keeps
    Coinbase's own chip and headline — Safe, where v1.3 said "Poor" — with the sale the line under them; with no Coinbase
    loan the sale heads the month with no chip, and the month after says "Coinbase can sell nothing"; the lamp's
    every-coin words — one sale, several, nothing more owed) · ⭐ STRIKE MONTH (v1.4: the sale's month whole on a scene
    handed in — the cure's cash, its cold, both; every coin and what is still owed, or nothing more; the chip and headline
    Coinbase's; in Coinbase's sale month the sale joins its line, in the status and the picture; no reading, no chip) ·
    ⭐ SLIVER (v1.5: `soldBtcText` — ₿0.500, ₿0.001 at the display floor, ₿0.00049, ₿0.00016, ₿0.00006, ₿0.00000040,
    "under ₿0.00000001"; a ₿0.00016 sale in the status's second line, the no-chip headline, the picture's words and the
    lamp; and against the engine a scan — Strike $25,000–$29,000 by $5 on 0.5 ₿, no Coinbase loan, a one-month
    reserve, Support and the 4-yr cycle — where a cash cure a few dollars short sells a sliver: no sale's words say
    "₿0.000", the sliver's say its five places; sales and slivers each asserted met. ⚠ its pattern reads a SALE's
    amount alone — cold storage may well hold ₿0.000) ·
    ⭐ STRIKE SAYS (v1.4: 108 runs — three Strike loans, four Coinbase positions (as given, none, selling in month 1,
    already over its line today), a cash reserve or a little cold, three paths: every month Strike's call sells in says
    the sale by `strikeOwedAfterSale` — every coin and what is still owed, never "back to 65%", or back to 65%, never
    "every coin" — names the cure's cash and cold exactly when the row has them, keeps Coinbase's chip (or its sale's,
    or none); the month after says nothing of it; and the lamp and the faces' sentence agree with Macro's figure. 43
    sale months: 10 every coin, 33 back to 65%, 4 with cash, 4 with cold, 22 in or after Coinbase's sale — 11 after —
    11 under Coinbase's chip, 10 with none; each kind asserted met. v1.5: the kind is read off the row's own coins and
    `strikeOwedAfterSale` checked against it — it was the test's own oracle; no sale says "₿0.000"; and the run's
    words — the lamp, the faces' sentence — say what the last sale left, "leaving $X owed", never "is still owed": met
    in runs that left debt, and in runs that went on to repay it).
  - `macroDraw.test.ts` (10, new; the frame drawn on a canvas that draws nothing and notes each call — the Engine's
    recorder, its text as wide as its letters at the font's size): ⭐ FINITE (twelve kinds of position — no Coinbase
    loan, nothing on Strike, a debt with no coins behind it, a sale, unpaid bills, a goal, a cash reserve, a move to
    make, no bills, nothing anywhere — on three paths, three widths and five months, moving and still: no infinite or
    NaN number reaches the canvas) · ⭐ WORDS (every word printed is one `macroLabels` handed it, or a year the scene
    marks; the flywheel's, the chart's, the loans' and each tank's words are all printed) · ⭐ NARROW (the key names
    every zone the run has at any width, in order, inside the chart; the title gives way to it — the long one, the
    short one, then none; the pipe's note only where it fits; both limits named once where they are alike) · ⭐ FIT (a
    tank's words at the size that fits the tank, 300 to 700 px, never past its wall) · ⭐ FIT (v1.1: the flywheel's
    words inside the picture on a rising and a falling month, 300 to 700 px — the leg's two parts at one size, the rest
    starting where the word ends, smaller at 300 px where at 12.5 px it would pass the edge; and again on a font a
    fifth wider — the recorder's `LETTER` — where the foot at its own 11 px would pass a 300 px edge) · ⭐ KEY CLEAR (v1.1: over
    four runs, four widths and four months no turn's year is printed over the chart's key, each turn keeps its mark,
    and at least one year did give way) · ⭐ STILL (reduced motion: forty
    frames on, the same calls — no bubbles, no wave, no moving dashes; a new month at once; with motion the same scene
    does move; v1.3: chance held at 0 for the still frames, so a bubble or puff reduced motion failed to hold back rises
    in every frame — a planted one is red every run, where v1.3's first plant run saw D2 green once; v1.4: each thing
    that could move is one the months have — liquid deeper than the 8 px bubbles need, and a shut valve for steam — and
    with motion each shows in forty frames; the stub let go in a `finally`) · ⭐ READABLE (v1.4: month 1's cold line after
    today's move at 10 px or more at 300, 320 and 390 px — v1.3's "…, with this month's move" was drawn at 6 px at
    320) · ⭐ PLAYHEAD (it
    comes to the scene's month, never back, never past; held by a hand, at once) · ⭐ NEAR.
  - `macroWiring.test.ts` (11, new; read off the source): ⭐ ONE RUN (the hook hands THIS MONTH's facts, the very
    object, to the plan's builder; no engine or placement call in the Engine's folder; `planMonthRun` is `planPathRun`
    on its flat year, one body; the builder stays belief-free) · ⭐ CROSSING (beliefs become numbers in two Engine
    files: the facts hook and `macroRun.ts`) · ⭐ LAYERS (the drawing's imports; no figure and no dollar of its own;
    the page writes no text between tags and no label in place) · ⭐ READS ONLY (no store, no storage; the path, the
    view and the horizon in module variables) · ⭐ SWITCH · ⭐ DAY (the Outside lamp's day is the price bar's own
    expression) · ⭐ BAR (one row; one lamp pressed at a time; each ring by its own lamp; never a fixed height) · ⭐ FIT
    (the tanks' words fitted, measured; the pipe's note only where it fits) · ⭐ STILL (v1.3: Play's word by `playWordOf`
    at the stop's own month; "again" marked by a Play that reached it, unmarked by a hand's travel; v1.4: the stop is
    `stopKey` — path, horizon and month — never the run object; v1.5: the effect that stops Play sets the month to the
    stop, `Math.min(m, end)`, before it marks it) · ⭐ HAND (v1.3: a finger's wobble still taps; the
    chart's press captures its pointer; v1.4: a mouse's main button alone, on the chart and the wheel; a lost pointer
    ends the press on both; v1.5: `onCancel` alone marks a press `cancelled`, and `onClick` returns on it) · ⭐ STEADY (v1.1: the
    page and the list build a month's words by `monthWords`, on `macroMonth`; the text and the bar carry their least
    heights; the twin has the status's own classes on its own elements, each twice in the file; the hook measures on a
    new list and a new layout only — the twin's width and the headline's size, the window's resize heard as well as the
    twin's — every text, cell and reading, and leaves the twin empty; it lays out only what it has not measured in this
    layout, and a new layout forgets; `.statusText` is the readout's grid, declaration for declaration).
  - Moved on purpose: `engineWiring.test.ts` WRITES NOTHING (the tried price is set in six places: the switch lets go
    of it); `e2e/engine.spec.ts` POP COMPUTER (the switch's row puts Micro's pipes under an 800 px fold: the test
    brings the picture on screen first, and asserts the pipes are on it); `onScreen.test.ts` ⭐ ONE RULE FOR BOTH is ⭐ ONE
    RULE FOR ALL (v1.2: Macro's canvas is the app's third observer. It was written before LIVE's rule, on the old line —
    "any entry on" — and ONE RULE turned red when Macro was cut on LIVE's tree; it reads its observer through
    `onScreenNow` now, and `macroWiring.test.ts` ⭐ STILL pins the line. Mutation: Macro's canvas back on any entry →
    both red).
  - `e2e/engineMacro.spec.ts` (21, new; the Engine spec's seed and fixed clock — 23 Nov 2026 — so "Today" is Nov 2026
    and month 14 is Jan 2028): ⭐ SWITCH (opens on Micro; Macro's status, picture and note; Micro's try row gone; kept
    across the header's pages; nothing written; a reload opens on Micro) · ⭐ TODAY ×2 (Macro's status is Micro's under
    "Today: ", word for word; with a move to make this month — 2 ₿ on Strike, nothing drawn — the status keeps the
    move's clause, the picture reads Coinbase at support as it stands, 74%, and next month the plan's, within) ·
    ⭐ BOARD (one bar, 52 px; each lamp's level and sentence; three full-size buttons; a pressed lamp's reading in the
    cell, the bar's height unchanged; a travelled month reads the zone) · ⭐ TRAVEL with ⭐ STEADY (the slider, a key a
    month; the status, the picture and the player name one month; the at-support line over and within; the picture
    sits where it sat at seven months; Back to today) · ⭐ PLAY (2× first; Play beckons until played; the months go by;
    Pause stays on its month; it stops at the last month and offers to play again; again starts from today; a hand on
    the slider pauses it) · ⭐ HAND (a real finger's sideways stroke along the chart travels to month 30; an up-and-down
    one scrolls the page and travels nowhere; a tap goes to month 45; a mouse drags; off the chart nothing; the wheel:
    half a turn on, a quarter back, back past the start to today, never before it; a finger on the wheel never scrolls
    the page; v1.3: a finger's tap that wobbles 6 px still goes there, and a mouse let go off the canvas, back over the
    chart with no button, travels nowhere; v1.4: a right-button drag along the chart, or round the wheel, travels
    nowhere, and a press whose pointer is released mid-drag travels no further; v1.5: a finger's press whose pointer
    is released — after a 1 px move, so the capture was really held — taps nowhere, and the same touch with its pointer
    kept taps to month 40) · ⭐ PATHS (Support, Fair, the 4-yr cycle; 20 years to 2046; a shorter run holds the month inside it;
    kept for the session; nothing written; a reload opens on Support, five years) · ⭐ SAME PLAN (3 ₿ behind the loan:
    the Decision face's "By the end" on Support — the month and the coins in cold storage — is Macro's last month's) ·
    ⭐ STILL (reduced motion: no frames asked for, a still frame a month, Play still steps) · ⭐ MOVING (the loop runs
    on screen) · ⭐ OFF SCREEN (v1.3: at 390 × 500 the picture starts under the fold — no loop; on screen, the loop; Play
    pressed and the page scrolled away, none; the canvas's own observer handed a fling's "on, then off" in one callback:
    still none — S22, "any entry on", runs 31 frames there; back on screen, the loop) · ⭐ NARROW (320 px: no sideways scroll, the bar and each lamp inside the screen, no word cut) · ⭐ EVERY
    MONTH (v1.1: every month of four runs, each on a page of its own — 390 px; 440 px, where the headline is one line
    today and two from next month; 480 px on the twenty-year cycle, where the line under it gains a line; and a seed on
    which Coinbase sells coins, so the at-support line leaves — the picture sits in one place, the words and the bar
    keep one height, exactly the tallest month's; the hidden twin is left empty and outside the status; a new width
    measures again — 70 px narrower, where the words need more room. v1.0's STEADY saw seven months at 390 px, and at
    440 px the picture moved 23 px leaving today. Where a line wraps is the font's: the run with a sale changes height on
    any font, and that is the premise asserted) · ⭐ COMPUTER (v1.1: an 840 px window, the 4-yr cycle and a sale —
    every month kept at one height; widened to 1130 px, where the column is as wide but the headline grows from 19 to
    26 px and the tallest month takes more room, and narrowed back: each time the picture sits in one place and the
    words are kept exactly as tall as the tallest month there) · ⭐ SELLING TODAY (v1.1: $90,000 on 1 ₿, past the liquidation level
    today, at 351 px: the status as it stands — "would sell"; the Engine lamp's "under liquidation" takes two lines in
    the bar's cell, a fifth wider than its room, and the bar is that tall pressed or not, the picture in one place; Play
    is "Play the plan to 2026" (v1.3: the year it stops at), plays to month 1 — "Coinbase sold coins in Nov 2026 on this
    path." — and only then offers "again"; travelled past the stop by hand, it is not "again") · ⭐ STRIKE SELLS (v1.3:
    the browser's seed with $25,000 on Strike and a $40,000 line — the run v1.2's check found the lamp saying "no coins
    are sold" over: the Plan lamp names the coins and Dec 2026 at today, pressed "Strike sold Dec 2026"; month 1's status
    and the picture's words say the same coins; month 2 reads as before; Play plays on past it; v1.4: month 1's headline
    is Coinbase's own buffer, its chip Safe, with the sale the line under it) · ⭐ EVERY COIN (v1.4: $37,000 on Strike's
    0.5 ₿ — the lamp says every coin behind its loan (₿0.500) in Dec 2026 and what it left owed; month 1 and the
    picture say what is still owed, never "back to 65%"; v1.5: at the run's last month the Engine lamp says nothing is
    owed on Strike — the run repaid it — and the Plan lamp says the same "leaving $… owed", never "is still owed") ·
    ⭐ NO COINBASE LOAN (v1.4: no Coinbase loan, $25,000 on Strike — today
    and month 2 say "There is no Coinbase loan, so Coinbase can sell nothing."; month 1's sale heads the status, with no
    chip) · ⭐ LIVE TICK (v1.1: the feed live, the clock running: a price 0.09% up — the saved price stays, so
    the run is the same — changes today's headline, and the hidden twin sees a handful of changes, at most 40: one text
    laid out, not sixty-one; v1.4: Play from month 59 stops at the end with "again", and a price 0.5% up — a new run —
    keeps it) · ⭐ STOP MOVES (v1.5: the feed live, the clock running, Play at 1×: past month 6 the price falls to
    $55,000, under the loan's liquidation price — the new run sells in Dec 2026, so its stop is month 1, behind the
    playhead: Play stops AT month 1 and offers "Play the plan again"; again plays to the same stop).
  - `src/components/Almanac/__tests__/supportPolicyView.test.ts` (v1.4, +1): the faces' every-coin sentence — one sale,
    nothing more owed, several months — and the summary reading the run's LAST sale; against the engine, `callRun` with
    $55,000 on Strike sells its whole 1 ₿ and leaves debt, and $45,000's immediate sale stops at 65% ("every coin" is
    never read from the call's state). v1.5: named ⭐ EVERY COIN SAID; the sentence says what the sale left —
    "leaving $600 owed", "leaving nothing owed" (`owedLeftWords`) — and the month's own words stay `owedAfterWords`.
    `supportPolicyWiring.test.ts` (v1.5, +1): ⭐ FOOTER — Strategy's footer and Decision's disclaimer both end the
    model's sale "…back to 65%, or of every coin where the loan has reached their value." `decisionView.test.ts`'s G4
    string moved with it. `engineView.test.ts`'s no-loan and nothing-owed sentences moved on purpose: "…so
    Coinbase can sell nothing." (the owner's call, 2026-12-11: Micro and Macro alike).

- **Restore — the journal added, a preview, an Undo (BL74's call 1; the queue's 5b; 2026-12-16)** (spec
  `pbloc-spec-restore-v1` v1.2; Heavy; one device-local store key, no store bump; +5 unit files, +79 unit tests; +1 e2e
  file, +6 e2e tests; every ⭐ red with its line planted out — the lists below are v1.1's, and **v1.2's changes are the
  last item**):
  - `src/lib/backup/__tests__/restorePlan.test.ts` (40 since v1.2, new; `planRestore`, PURE): ⭐ LATER ENTRY (an entry logged after
    the backup stays, counted "kept") · ⭐ BROUGHT BACK (with the dates of what comes back) · ⭐ BACKUP'S NOTE (a
    "deleted" note in the backup, newer than this device's copy, removes nothing — its premise: the journal's plain
    merge WOULD delete both) · a note for something this device does not hold is carried · ⭐ OTHER MONTH (under
    another start date the backup's month for another calendar month never replaces this device's; control: the same
    calendar month under two start dates is one month) · ⭐ THE MONTH BEFORE (v1.1: the plan's month for a number and the month
    before it are one month — the app's writers have dated one month a day or a whole month EARLY — either side holding
    the early one, the file carrying a start date or none; any other two are two: the month after, two early ones, a
    year apart) · ⭐ A MONTH APART (v1.1: two plans that start one month apart give the same answer when the file is
    restored again — the plan's month is by the start date AFTER the restore; the limit pinned as it is: this device's
    plan the earlier one reads as the old writers' early date, and the newer copy wins both times) · ⭐ TIE (the same stamp: this
    device's copy) · NEWER COPY (and its date is among what comes back) · ⭐ DELETED HERE · OLD DELETION (past 90 days
    it comes back — BL74's call 2) · ⭐ SETTINGS (APPLY_FIELDS only) · ⭐ PREFS STAY (v1.1: a device in use keeps its
    layout, tabs, unit and colours, and none is in the Undo; a device with no plan takes the file's) · ⭐ NEWER DATE
    STAYS (v1.1: a balance this device dated after the file's stays, typed or read, and is still written; not on a
    device not in use) · ⭐ OLDER
    DATE GOES (the file's where its date is newer or the same; a figure the file never dated is the older) · EVERY
    DATED FIGURE (Coinbase's two by day, cold storage by stamp; a file with none is untouched) · ⭐ UNITS (only what
    changes; a figure with its date) · ⭐ UNPRINTABLE (a number JSON cannot carry is never recorded) · ⭐ STALE MONTH
    and its three controls · ⭐ START DATE (a device in use — one with no key by its journal — and not one with nothing
    of its own) · ⭐ NO OVERLAP · ⭐ CAN UNDO (v1.1: `undoable` — an Undo is promised only where a record is left: in
    use and a setting changes; a no-key device by its journal; never a signed-in device that had not loaded its plan,
    nor when the only change is one the record cannot hold) · IN USE · **the sweep — 600 seeded device × backup
    pairs** (v1.1, wider: notes past their 90 days, the same id twice in a file, a device entry under its own newer
    note, a month dated the month before, the month after and another year, start dates the same, a month apart
    either way and a year apart, a device not in use, dated figures either side newer, prefs in the file): ⭐ SUPERSET
    (every entry and month this device holds is still held, at its own copy or a newer one of the same month — the
    rule said again in the test, not read from the code) · ⭐ NOTHING INVENTED (every entry after is this device's copy or the backup's, untouched) · ⭐ THE COUNTS
    ADD UP (after = held + brought back; every held one counted once; the months left out are the rule's own, no more and
    no fewer; prefs written only on a device not in use; and a NON-VACUITY check that the sweep reached all 29 kinds it
    names) · ⭐ TWICE IS ONCE (the journals compared by
    content: a merge writes the notes' map in the order it met the ids) · ⭐ EMPTY DEVICE (no plan loaded, nothing
    logged — though it typed a balance after the file's and chose a layout: the journal as a pull's merge holds it; the
    settings the file's, key for key).
  - `src/store/__tests__/restoreMerge.test.ts` (22 since v1.2, new; the REAL store, one fixed clock for the file): ⭐ ONE DEVICE ·
    ⭐ BROUGHT BACK · ⭐ SAME COUNTS (what `planRestore` counted on the state before is what `applyPlanBackup` returns
    and writes — all four parts of the journal, months and "deleted" notes included) · ⭐ ONE COMMIT (a watcher sees
    one change) · ⭐ BALANCE EVENTS (this device's newer-dated balance and its date ride the events at ONE ts) · EVERY
    FIELD AN EVENT · ⭐ UNDO (forward events newer than the restore's; a setting the restore did not change gets none;
    the record used up) · ⭐ NEVER THE JOURNAL · ⭐ AN EDIT SINCE STAYS · ⭐ A FIGURE AND ITS DATE (back at one ts; whole
    when the date alone moved since) · ⭐ PREFS STAY (in use: the layout stays, nothing to send, the Undo holds plan
    settings only; no plan: the file's, and they go out) · ⭐ THE RECORD (none on a device not in use, none when
    nothing changed — an earlier one is not kept; replaced by the next; Dismiss) · ⭐ NO KEY (v1.1: a device that never
    signed in never "loads a plan" — it is in use by its journal, so its restore has an Undo, and the Undo works; a
    signed-in device that had not loaded its plan gets none, journal or not) · ⭐ ANOTHER PLAN (cleared by
    `clearViewerData` and `resetPlanToSeeds`; dropped unused under another key, and on a signed-in device that has not
    loaded its plan) · ⭐ DEVICE-LOCAL (in the blob; in no payload or field list) · ⭐ ROUND TRIP (the app's own export
    on the device that made it changes nothing). ⚠ The plan log is compacted as it grows: the tests read the LATEST
    event per field, never the log's length.
  - `src/lib/nostr/__tests__/restoreSync.test.ts` (7 since v1.2, new; `syncClocks.test.ts`'s harness — the real store, publish,
    pull and merge over one fake relay, devices that wake in turn): ⭐ ONE DEVICE (an older backup restored on the
    device that made it: the later entry is here at once, after its own publish and pull, after a reload, and on a
    device that never saw the plan) · ⭐ DELETED STAYS (here and on a new device) · NEW DEVICE (a backup restored
    before the first sync is added to what the relays hold, and reaches the first device — green before this piece
    too: the control) · ⭐ UNDO TRAVELS (the setting put back goes out by the edit's own 2 s debounce, and is what a
    new device loads). **Red first on the code before this piece:** ONE DEVICE ("expected [ 'r1' ] to deeply equal
    [ 'e', 'r1' ]") and DELETED STAYS ("expected [ 'r1', 'x' ] to deeply equal [ 'r1' ]"), each by its first
    assertion. ⚠ ISOLATION (v1.1, Claude Code's L7): each story has its own relay and signs with its own mark, and
    the relay takes no other story's events — so a publish left pending by a story that failed (a plan edit's is 2 s
    away; the app makes a pool when it needs one) never lands in the next story's relay, in any order. Probed both
    ways: without the mark the straggler's `plan-events:v1` is in the next story's relay.
  - `src/components/Settings/__tests__/restoreView.test.ts` (7 since v1.2, new; the words): ⭐ LINES · ⭐ WARNINGS (each only when
    true; the old-backup one only when something comes back, and not at 90 days exactly) · ⭐ THE PROMISE (v1.1: "You
    can undo…" only where the restore will leave an Undo, however many settings change) · ⭐ AFTER (the done line;
    the note for a start date that changed, else for a lagging month; the Undo's offer and result, singular and
    plural) · HELPERS.
  - `e2e/restore.spec.ts` (6 since v1.2, new; the store read back as the app saved it; the seed planted ONCE so a reload finds
    what the app saved): ⭐ PREVIEW AND UNDO (the three lines; the restore; the Undo on the last step) · ⭐ UNDO LATER
    (the Backup page's card, after the screen is closed and after a reload) · DISMISS · NO PLAN YET · ⭐ THE SCREEN
    STAYS (v1.1, at 1280×800: a backup made in the other layout does not swap the shell under the restore — the last
    step and the Undo show, this device keeps its layout, and the layout is not counted).
  - Changed: `characterization.test.ts` (the blob's 111 keys, `restoreUndo: null` in the seed);
    `applyPlanBackup.test.ts` (one title: on a device with no journal the records are the backup's).
  - Mutations (57, each an exact-once edit, red where named, the file restored and md5-checked; `plants.py`, its
    six browser ones with `--e2e`): P1 the journal replaced, not added → LATER ENTRY, SUPERSET, both ONE DEVICEs · P2,
    P3 the backup's "deleted" notes applied to what this device holds → BACKUP'S NOTE, SUPERSET · P4 a month of another
    calendar month replaces this device's → OTHER MONTH, SUPERSET · P4b any two dates one month apart read as
    one month → THE MONTH BEFORE, SUPERSET · P4c no early date allowed for (v1.0's rule) → THE MONTH BEFORE · P4d the
    plan's month by this device's start date → A MONTH APART, TWICE IS ONCE · P5 a
    tie to the backup → TIE · P6 this device's own notes left out → DELETED HERE, DELETED STAYS · P7 every key
    applied → SETTINGS, `applyPlanBackup.test.ts`'s gate test · P8 a newer-dated figure replaced by the file's →
    NEWER DATE STAYS, EVERY DATED FIGURE, BALANCE EVENTS · P9 a dated figure always this device's → OLDER DATE GOES, A
    FIGURE AND ITS DATE · P9b the same day to this device · P9c a never-dated file figure wins → OLDER DATE GOES · P9d the rule on a device
    not in use → NEWER DATE STAYS, EMPTY DEVICE · P10
    a figure and its date in separate units → UNITS, A FIGURE AND ITS DATE · P11 the Undo lists every field → UNITS
    (both), THE RECORD, ROUND TRIP · P12 no month ever stale → STALE MONTH, THE COUNTS ADD UP (non-vacuity) · P13 a
    journal-only entry makes one stale → its controls · P14 a start date on a device not in use · P14b only where the plan was loaded (v1.0) → START DATE · P15 a
    month dated otherwise a shared entry → NO OVERLAP · P16 "kept" counts the backup's too → LATER ENTRY, THE COUNTS
    ADD UP, ONE DEVICE · P17 a brought-back entry re-stamped → NOTHING INVENTED · P18 a device in use takes the file's
    prefs → PREFS STAY (both), THE COUNTS ADD UP · P19 an unprintable number recorded → UNPRINTABLE · P20 an entry
    under this device's own note counts as held → TWICE IS ONCE · P21 the dates leave out a newer copy → NEWER COPY ·
    S1, S2 the store writes the file's months, its notes → SAME COUNTS · S3 Strike's collateral from the file's
    journal → ONE DEVICE · S4 a record whenever a setting changed → THE RECORD, NO KEY · S4b an Undo only where the plan was loaded (v1.0) ·
    S4c on a signed-in device without its plan → CAN UNDO, NO KEY · S4d an Undo promised though nothing changes → CAN
    UNDO, THE COUNTS ADD UP · S5 an earlier record kept → THE RECORD · S6 a setting put
    back though changed since → AN EDIT SINCE STAYS, A FIGURE AND ITS DATE · S7 the Undo leaves its record → UNDO · S8
    the Undo under another key → ANOTHER PLAN · S9 the Undo touches the journal → NEVER THE JOURNAL · S10, S11 the
    record survives a reset · S12 the Undo on a device that has not loaded its plan → ANOTHER PLAN · S13 the Undo a
    raw set, no event → UNDO, UNDO TRAVELS · V1, V2 the old-backup warning (always; at 90 days) → WARNINGS · V3 the
    "nothing is removed" line dropped → LINES · V4 a lagging month never said · V6 a changed start date says nothing
    of the months → AFTER · V7 the Undo promised whenever a setting changes → THE PROMISE · V5 a newer copy not counted as coming back → LINES, WARNINGS, AFTER · E1 no Undo on the
    last step → PREVIEW AND UNDO · E2 none on the Backup page → UNDO LATER, DISMISS · E3 the preview counted on an
    empty device → PREVIEW AND UNDO · E4 P1 in the browser → PREVIEW AND UNDO, UNDO LATER, DISMISS · E5 P18 in the
    browser, on a computer → THE SCREEN STAYS · E6 the preview never says an Undo follows → PREVIEW AND UNDO.
  - **v1.2 — the closing cut (BL75, 2026-12-16; after Claude Code's run of v1.1: its C1, M1, M2, the "twice is once"
    gap with a note past 90 days, three surviving mutants and the test gaps it named).** +24 unit tests (55 → 79), one
    new file; +1 e2e test (5 → 6); 98 planted bugs (89 unit, 9 browser), each red where named, none by an error.
    - `restorePlan.test.ts` (30 → 40): ⭐ NO DATE (a month whose date cannot be read — `''` reads as a number — is not
      "another month") · ⭐ HELD TWICE (an id, or a month number, this device holds twice is read at its newest copy;
      its premise: the plain merge keeps the file's copy) · TWICE IN THE FILE · ⭐ DELETED, LISTED (`deletedHere`,
      `deletedSpan`; a copy newer than the note comes back and is not listed) · ⭐ OLD NOTE HOLDS (a note past its 90
      days holds the entry back and is KEPT, for an entry and a month; the same file again answers the same; its
      premise: the plain merge drops the note) · NEWER DATE STAYS and OLDER DATE GOES re-pinned (a kept pair is NOT
      written) · ⭐ DATE WITHOUT A FIGURE · ⭐ A DATE TO COME (a year ahead: the file's; within two days: this device's;
      the file's undated figure gets no date) · ⭐ NO OVERLAP re-pinned · ⭐ NOT THIS PLAN (another plan whose months
      line up is still warned — its premise: the month IS shared by number) · ⭐ LOGGED SINCE (a device whose every
      entry is newer than the backup is not warned; an old entry edited since still asks — `at`) · ⭐ A NOTE IS
      EVIDENCE (either side's "deleted" notes; an empty backup never warns) · ⭐ IN USE (a month alone; a note alone —
      and it then keeps its look). **The sweep is wider** (38 kinds, each reached): a file entry OLDER than a note past
      its 90 days (the gap that hid the "twice is once" failure: every file entry was younger than every old note),
      an id twice on the DEVICE, months and no entries, notes and nothing else, an empty backup, a signed-in device
      without its plan, a month with no date (the test's own statement of the month rule says so too); SUPERSET also reads `counts.lost` (0) and that no id is in the journal twice; THE COUNTS ADD
      UP also: the list of what stays deleted is its count, absent from the journal, each note kept as this device
      held it; a kept dated pair is never written; an empty backup never warns; TWICE IS ONCE also compares what stays
      deleted.
    - `restoreMerge.test.ts` (16 → 22): BALANCE EVENTS became ⭐ THE BALANCE STANDS (this device's newer-dated balance
      gets NO event of the restore's — another device's event for it is still the newest) · ⭐ PAST THE LOG (the
      restore's events are stamped past an event stamped ahead) · ⭐ CB COLLATERAL (the merged journal's newest
      reading, either side) · ⭐ FIRST PULL (the gate, in all four starts) · ⭐ STAYS DELETED · ⭐ BRING BACK (past the
      note, in its old place, the month re-rolled, `revived`; twice is once) · BRING BACK, nothing to bring.
    - `src/store/__tests__/restoreGuard.test.ts` (3, new; `mergeRecords` wrapped so it can be made to lose an entry —
      no journal tried makes the real one): PREMISE · ⭐ LOST IS COUNTED (an entry gone, an older copy in its place, a
      month gone) · ⭐ REFUSED (the store writes nothing — a snapshot of eleven keys is equal — and the screen's words).
    - `restoreSync.test.ts` (4 → 7): every device is now SIGNED IN and "a device that never saw the plan" is a real one
      (`newDevice()`: no plan loaded; each story says it then holds one from the relays — Claude Code's N5: every
      device woke with `planLoaded` already true) · NEW DEVICE became ⭐ (the relays' plan log is the very same event
      until a pull has read it) · ⭐ FIRST PULL EMPTY (C1: a new device whose first pull found nothing restores; the
      relays' `nextViewerIndex` is still `[2]` before and after its next sync, this device and the next load it, and
      the backup's setting stands after the pull — ⚠ only the NUMBER is written: no viewer is made, nothing in the
      keys area runs) · ⭐ EMPTY RELAYS (the other side: relays that hold nothing — the restore waits for one pull,
      then goes out; never stranded) · ⭐ BROUGHT BACK TRAVELS (an entry brought back on the owner's word is taken by
      the device that still held its note, and by a new device).
    - `restoreView.test.ts` (5 → 7): LINES re-pinned · ⭐ DELETED, SAID (the line, its dates, ONE choice; "nothing is
      missing" never beside it; months said and not offered; "it" for one) · ⭐ REFUSED · AFTER re-pinned (brought
      back on the owner's word; stayed deleted; the Undo's words).
    - `applyPlanBackup.test.ts`: "sets initialSettingsPullDone true" became "does NOT force the first-pull gate open".
    - `e2e/restore.spec.ts` (5 → 6): ⭐ DELETED, OFFERED (the line and the switch, off; restored — it stays deleted and
      its note holds; the same file again says the same; switched on — it is back and its note lifted).
    - New mutations (41; P8, P9 and P15 re-cut to the new code): P22 a kept pair re-written at the restore's ts (v1.1) → NEWER DATE
      STAYS, THE COUNTS ADD UP, THE BALANCE STANDS, ONE COMMIT · P23 a date with no figure → DATE WITHOUT A FIGURE ·
      P24, P24b, P24c the date to come (always wins; no slack; left on the file's undated figure) → A DATE TO COME ·
      P25 months as evidence beside entries → NOT THIS PLAN · P26, P26b the warning asks of entries logged since; by
      the last edit → LOGGED SINCE · P27, P27b notes no evidence · P28 an empty backup warns → A NOTE IS EVIDENCE ·
      P29 `''` read as a month → NO DATE · P30, P30b an old note dropped → OLD NOTE HOLDS, TWICE IS ONCE · P31, P31b
      an id held twice read at its first copy → HELD TWICE, SUPERSET · P32, P32b notes / months do not make a device
      in use → IN USE · P33 what stays deleted not listed → DELETED, LISTED, THE COUNTS ADD UP, BRING BACK · P34,
      P34b, P34c a loss not counted → LOST IS COUNTED, REFUSED · S14 the gate forced open (v1.1) → FIRST PULL, FIRST
      PULL EMPTY, EMPTY RELAYS, NEW DEVICE, the old test · S14b open after a pull that found nothing · S14c always
      shut → FIRST PULL · S15 a losing restore applied → REFUSED · S16 the bring-back does nothing · S16b it runs
      unasked → STAYS DELETED, DELETED STAYS · S16c a raw write at the backup's stamp → BRING BACK, BROUGHT BACK
      TRAVELS · S16d not reported · S17 Coinbase's collateral from the file's journal → CB COLLATERAL · S18 the
      restore's events stamped by the clock alone → PAST THE LOG · V8 "nothing is missing" beside deleted entries ·
      V9 no choice on the line · V13 "them" for one → DELETED, SAID · V11, V11b the last step silent on what stayed
      deleted, or came back → AFTER · V12 no words for a refusal → REFUSED · E7 the choice not passed on · E8 no
      choice shown · E9 on by default → DELETED, OFFERED. ⚠ The runner refuses a plant that goes red by an error (a
      name that does not exist, a failed transform) and not by an assertion — two of v1.1's did.
  - **v1.3 (2026-12-18; after Claude Code's run of v1.2: its Medium A — the reviewer's — and Minors 1, 3–6, 9).** +18
    unit tests (in the five files), +1 e2e test (6 → 7); 121 planted bugs (111 unit, 10 browser), each red where named.
    - `restorePlan.test.ts` (40 → 51): ⭐ R4B TIE (a backup with a morning reading, a reading logged here that afternoon:
      the afternoon's three figures stand, none written; its premise: the newest reading is this device's own) · ⭐ R4B
      TO COME · ⭐ R4B THE FILE'S OWN (the file's figure against the file's own newer reading stays the file's) · ⭐ R4B
      A NEWER COPY (a reading both hold, edited here) · ⭐ R4B NOT KEPT (a pair R4 keeps is never written — its premise:
      R4b runs, the file's newer price is written) · ⭐ SAME READING (`latestReading` is `deriveReadingAnchors`' choice
      over 400 seeded journals; same-day ties reached) · ⭐ UNREADABLE (merged, and held back) · ⭐ A DELETED MONTH GAINS
      AN ENTRY · ⭐ MONTH NOTES ARE EVIDENCE (either side; mutants N3, N4) · ⭐ A MONTH'S AGE (by `loggedAt`; N2) · A
      DATE TO COME re-pinned (the undated file figure takes the day the backup was made, never a day ahead; the horizon
      day is within the slack — N6). **The sweep is 900 pairs**: seeds 601–900 enrich the same worlds with every kind of
      entry, `at` ≠ `ts`, signed-off months and months edited since, stamps and an export ahead of the clock, Coinbase's
      and cold's dated pairs, and the three figures IN STEP with each side's own newest reading — with a reading this
      device logged after the backup on a day it holds one, and one dated ahead; THE COUNTS ADD UP also: a pair is
      written whole, and `datedKept` is the pairs the file carries and the restore does not write; ⭐ NEXT ENTRY KEEPS IT
      (over the enriched worlds: the journal's own rule moves nothing after the restore — Medium A, as a property).
    - `restoreMerge.test.ts` (22 → 26): ⭐ R4B ON THE STORE (the afternoon's balance stands, with no event; the next
      entry keeps it) · ⭐ REOPENED · ⭐ STALE AFTER A BRING-BACK · ⭐ UNREADABLE REFUSED (nothing written).
    - `restoreView.test.ts` (7 → 10): ⭐ DONE MONTHS (L5) · ⭐ DONE REOPENED · ⭐ UNREADABLE.
    - `e2e/restore.spec.ts` (6 → 7): ⭐ UNREADABLE (refused at the read, in plain words; nothing changes).
    - New mutations (22; P24c, S15, S16, S16b, S16c, S16d and E3 re-cut): P24d the undated figure left undated · P24e a
      backup dated ahead dates the figure ahead → A DATE TO COME · S15b an unreadable backup applied → UNREADABLE
      REFUSED · R1 R4b off (v1.2) → R4B TIE, TO COME, A NEWER COPY, NEXT ENTRY KEEPS IT, R4B ON THE STORE · R2 R4b over
      a kept pair (Claude Code's fix6) → R4B NOT KEPT · R3 R4b from the file's own readings (fix6c) → R4B THE FILE'S OWN
      · R4 a landing on this device's pair written → R4B TIE, R4B ON THE STORE · R5, R6 the choice of reading (a tie to
      the earlier; by the last edit) → SAME READING · U1, U2 unreadable not counted (at all; where held back) →
      UNREADABLE · M1 a deleted month's entry unnamed → A DELETED MONTH GAINS AN ENTRY · M2 a rolled month still named →
      STALE AFTER A BRING-BACK · M3 a reopened month unreported → REOPENED · V20, V21 the done line silent on months →
      DONE MONTHS · V22 … on a reopened month → DONE REOPENED · V23 no words for an unreadable file → UNREADABLE · W1–W4
      Claude Code's four surviving mutants (N2, N3, N4, N6) → A MONTH'S AGE, MONTH NOTES ARE EVIDENCE, A DATE TO COME ·
      E10 an unreadable file offered at the read → UNREADABLE (e2e). Not planted: the screen's catch of an error the
      checks did not foresee (a backstop — no file the checks pass is known to throw).
  - **v1.4 (2026-12-19; the reviewer's, found before Claude Code ran v1.3 — R4b's trigger).** +4 unit tests; e2e
    unchanged; 123 planted bugs (113 unit, 10 browser).
    - `restorePlan.test.ts` (51 → 54): ⭐ R4B DELETED HERE (two readings of one day in the backup, the later deleted
      here since: the journal's newest is a reading the file HOLDS, not the file's newest — the three figures stand,
      none written, the next entry moves nothing; its second half pins the limit: a deleted reading dated AFTER what is
      left brings its figure back with the backup's settings) · ⭐ R4B MOVED HERE (the same, the file's newest moved to
      an earlier day here) · R4B BROUGHT IN (the limit, pinned: a reading the backup brings in is newer than a pair
      this device keeps — not written, and the next entry takes it).
    - `restoreMerge.test.ts` (26 → 27): ⭐ HISTORIES — 1,200 seeded histories MADE by the store's own actions on a
      moving clock (`vi.setSystemTime`): readings (Strike's figure alone on a plan with no Coinbase loan), balances
      typed in Settings, draws, readings deleted and edited; two devices share a history, part, one exports, the other
      restores. After each restore: a figure the restore WROTE moves at the next entry only as it would have on the
      device that made the file; a figure it LEFT moves only as before it; the store's next entry does exactly what
      the rule said; the same file again changes nothing; the Undo puts every figure back; with the switch on, a
      brought-back reading leaves nothing for the next entry to move. It reaches what it claims: this device's own
      reading newest (561), a Coinbase plan whose newest reading carries Strike's figure alone (132), v1.4's ground
      (50), "as the file" moves (48), "as before" moves (26), restores with an Undo (518), with a bring-back (217).
      Red on v1.3's code at seed 38 ("written by the restore, moves at the next entry"). ⚠ Its clock fakes `Date` — the
      file's other tests do not; `afterEach` restores it — and starts at a fixed moment (1 June 2026, noon on the
      device), so the histories are the same whenever and wherever it runs: the same counts in eight time zones.
    - New mutations (2; R1 and R3 re-cut): R7 R4b asking whether the file HOLDS the journal's newest reading (v1.3) →
      R4B DELETED HERE, R4B MOVED HERE, HISTORIES · R8 the file's own newest by its id alone → R4B A NEWER COPY. R1
      (R4b off) is now also red by R4B DELETED HERE, R4B MOVED HERE and HISTORIES; R3 (R4b always) by HISTORIES — no
      figure then moves "as the file", which the replay requires it to reach.
  - **v1.5 (2026-12-20; after Claude Code's run of v1.4: its Medium M-1 and Minors 1–8, 10).** +20 unit tests, +5
    browser tests; 172 planted bugs (156 unit, 16 browser).
    - `restorePlan.test.ts` (54 → 63): ⭐ R4B DELETED HERE's second half turned over (a deleted reading dated after
      what is left no longer brings its figure back: none of the three is written) · ⭐ R4B THE TRAP (the fallback is
      never written over a figure this device dated later) · ⭐ R4B FALLS BACK, WRITTEN (where this device's own figure
      is older than the newest reading left, that reading's figure is written — settled at the restore) · ⭐ R4B NO
      READING LEFT (nothing to fall back to: this device's stands; a figure typed on the file's device is still the
      file's) · ⭐ R4B FILE'S OWN, ONE PAIR ORPHANED (the journal's newest IS the file's own, and still a pair resting on
      a deleted reading is not written) · R4B BROUGHT IN (its premise: all three pairs kept) · R4B MOVED THERE (the
      limit's other story, pinned) · ⭐ UNREADABLE SHAPES (29 shapes, each refused, merged or held back — four of them a
      date that is not a day) · ⭐ READABLE (15 entries as the app's own file can hold them — a blank LTV or price, a buy with no
      dollars, a leap day — and two that are wrong, not unreadable: an amount below zero, a real day still to come) · ⭐ KEPT, DIFFERING · ⭐ THE BACKUP'S DAY IS THIS DEVICE'S (TZ pinned, New York: 9 pm is
      that day, not UTC's next) · A DELETED MONTH GAINS AN ENTRY (`staleDeleted`). The sweep: variant D in 87 of its 300
      enriched worlds (an older reading of the same day on both sides, the file's newest deleted here — v1.4's ground
      and v1.5's, which no world made before: Claude Code's finding), and three more kinds NON-VACUITY requires it to
      reach (`variantD` 87, `keptByTheRule` 511 pairs, `restsOnDeleted` 288 pairs), with the assertion that a figure resting on a deleted reading is never
      written as the file has it.
    - `restoreMerge.test.ts` (27 → 34): ⭐ A DELETED READING'S BALANCE (stays out with its reading — no event, not in
      the Undo, the next entry keeps this device's; the switch brings both back and the Undo leaves what the reading
      set) · THE SWITCH, UNDER A STRIKE-ONLY READING (a limit, pinned: the brought-back reading is not the newest, so a
      Coinbase figure the newest does not carry stays this device's) · ⭐ THE UNDO FOLLOWS (`follows`: 1 where the backup brought in a newer reading, and the next entry does
      set it again; 0 otherwise) · ⭐ BRING-BACK, RECOUNTED · ⭐ BRING-BACK STOPS (the journal's undo made to throw on
      its second call: nothing thrown, one entry back, the commit stands, the Undo offered) · ⭐ REOPENED, ONLY THOSE
      (a signed-off month left alone is not named; one the COMMIT brought back signed is) · ⭐ UNREADABLE SHAPES
      REFUSED (seven shapes, nothing written; the app's own export of a reading with LTV ∞ validates, holds it blank,
      and is restored). ⭐ HISTORIES gains: nothing the app wrote is unreadable; no balance the restore writes rests
      on a reading the journal does not hold, and none is dated before this device's own; `revivedMoved` and the
      Undo's `follows` are exact, with and without the bring-back; the limit's count is exact for these 1,200 (0).
      It reaches v1.5's ground (306 pairs; 18 dated after this device's own — what v1.4 wrote), a bring-back that set
      a balance (65), an Undo a reading follows (364 of 495; 46 after a bring-back). At 30,000 (not in the suite; the
      reviewer's run and Claude Code's extended replay): nothing fails; the limit is 1 and 2.
    - `restoreView.test.ts` (10 → 14): ⭐ KEPT, SAID · ⭐ MONTH, WITH THE SWITCH · ⭐ DELETED MONTH, NOTED · ⭐
      BRING-BACK, SAID; LINES, DELETED, SAID, DONE REOPENED and AFTER re-worded ("No settings will change"; "is open
      again and awaits sign-off"; the Undo's `follows`).
    - `e2e/restore.spec.ts` (7 → 12): ⭐ UNREADABLE SHAPES (six shapes refused one after another, then a blank LTV
      taken) · ⭐ KEPT, SAID · ⭐ THE SWITCH, SAID (on: the month line adds its "unless", and no balance a reading sets
      is promised to stay) · ⭐ AN ERROR, SAID (the screen's two catches, reached through the
      page's own store module — `import()` of the dev build's `/src/store/useStore.ts`: an error made where a real one
      would come from) · ⭐ THE DIALOG HOLDS (320×568: on the body, its top on the screen — it was −22 px — a press on
      the left edge lands on it, and two edge swipes leave it open; each of the four red on its own without the portal).
    - New mutations (49; six re-cut where their line moved): R9 no fallback (v1.4) · R10 the fallback written bare
      (fix14a's trap) · R11 nothing to fall back to, written all the same · R12 "rests on" by the date alone · R13
      "does not hold" asked of the journal before the restore · R14 the fallback by the plain rule · U3–U12 each
      clause of `unreadableEntry` out, and each blank the app's own file holds refused (U5b, U9b, U10b, U12) · U13–U13c
      the date not checked, checked by its shape alone, or a day to come refused · K1, K2
      `keptDiffering` · M1b a deleted month not named apart · D1 the backup's day by UTC · S19, S19b the bring-back's
      catch · S20, S20b its recounts · S21 `revivedMoved` · S22, S23 the reopened months (Claude Code's mutants M7,
      M8) · S24, S24b `follows` · V24–V31 the words · E11 no portal · E12 the switch not passed · E13, E14 the two
      catches (his M9, M10) · E15, E16 a shape and a word, seen in the browser.
  - **v1.6 (2026-12-20; v1.5 withdrawn before its run — the leads of Claude Code's plan for it: 1, 2, 4, 5, 6, 7, 8, 9).**
    +6 unit tests (121 → 127 in the five files), +1 browser test (12 → 13); 186 planted bugs (168 unit, 18 browser).
    - `restorePlan.test.ts` (63 → 66): ⭐ R4B NO FIGURE HERE (a device that never dated the figure has none to keep:
      the file's three pairs are written though their reading is deleted here, the next entry moves nothing, the same
      file again changes nothing; pair by pair beside a dated figure, which stands; a dated 0 — a loan paid off — is a
      figure of its own; with a reading left, the journal's) · ⭐ FROM READINGS (`fromReadings`: 1 where the fallback
      writes the reading left, 0 where R4 writes the backup's own, where the figure is kept, on a device not in use) ·
      ⭐ ONE ID TWICE, ONE UNREADABLE (the restore reads the first copy of an id, as the merge does: an unreadable
      second copy is never merged or offered; an unreadable first copy refuses the file). The sweep's three R4b counts
      are now pinned exactly (87, 511, 288 — "above 0" passed on one world), and its assertion on a figure resting on
      a deleted reading is scoped to a device with a dated figure of its own.
    - `restoreMerge.test.ts` (34 → 36): ⭐ NO BALANCE OF ITS OWN (on the store: the journal held, the note for the
      backup's only reading, the balances never set — the backup's three figures land with their dates and the loan
      switch, nothing is "kept", the next entry keeps them, the switch on gives the same; the control: a dated figure
      of this device's stands) · ⭐ BRING-BACK STOPS, THE LAST ENTRY (`upsertLogEntry` made to throw inside the
      journal's undo of a delete: the entry is back, its month not rolled — `bringBackStopped` with none left, and the
      month in `staleMonths`; the control names no month) · THE UNDO FOLLOWS gains the re-dated case (the backup's
      newer reading carries the same figure: `follows` 0, and the next entry moves the date alone). ⭐ HISTORIES: one
      seed in twelve (100) is a device that holds the journal and never had the balances — never left without a
      figure the file carries (its ground, 22 pairs: the file's figure taken though its reading is deleted in this
      journal); "rests on a reading the journal does not hold" is asserted of a figure written over a figure of this
      device's; the Undo's `follows` is checked BY DOING IT — one journal-only entry logged on the store, the figures
      read, the store put back — and `revivedMoved` against the figures observed after the same restore without the
      switch (neither shares a formula with the code now: Claude Code's lead 8). It reaches: v1.5's ground 303 pairs
      (14 dated after this device's own), a bring-back that set a balance 63, an Undo a reading follows 408 of 560 (83
      after a bring-back), an Undo whose balance is only re-dated 11.
    - `restoreView.test.ts` (14 → 15): ⭐ TO THE BACKUP'S, ONLY THEN ("Changes N settings" alone where `fromReadings`
      is above 0) · KEPT, SAID re-worded ("Your Strike balance here is kept, not the backup's"; "loan figures" for
      three; no claim about dates; no line for cold storage or a figure with no name; nothing with the switch on) ·
      BRING-BACK, SAID re-worded ("updated from your newest reading"; stopped with every entry back).
    - `e2e/restore.spec.ts` (12 → 13): ⭐ NO BALANCE OF ITS OWN (the preview: "Changes 7 settings to the backup's",
      no "kept" line; saved: the loan on with its balance, the liquidation price, the Strike balance, the reading still
      deleted) · KEPT, SAID and THE SWITCH, SAID re-worded.
    - New mutations (14; six re-cut where their line moved — R10, R11, S20, S24b, V28, V31): R15 v1.5's rule (a device
      with no figure keeps its starting one) → R4B NO FIGURE HERE, NO BALANCE OF ITS OWN, HISTORIES · R16 "its own" read
      off the figure's size · R17 "its own" never (v1.4's limit, back) · F1, F2 `fromReadings` never, or always · V32
      "to the backup's" regardless · V33 "more up to date … so it stays" · V34 cold storage named · V35 "updated to
      match" · V36 a stop inside the last entry unsaid · S25 the last entry taken for rolled · S26 `follows` counting a
      re-dating → THE UNDO FOLLOWS, HISTORIES · E17, E18 R15 and V33 seen in the browser.
  - **v1.7 (2026-12-22; v1.6 withdrawn before its run — the owner's call: a dated figure is sent with when it was true).**
    +10 unit tests (127 → 137 in the five files); 201 planted bugs (183 unit, 18 browser).
    - `restorePlan.test.ts` (66 → 67): ⭐ SAID (`said`, per dated figure written: the end of its own day; the backup's
      own never after the backup was made; a reading's own day for a figure R4b takes from a reading; cold storage's own
      stamp; 0 for one never dated; nothing for a pair that is kept).
    - `restoreMerge.test.ts` (36 → 42): ⭐ STAMPED WHEN TRUE (the pair at one stamp, the end of its day; every other
      setting said now; past this device's own last word on either half, and the log folds to it) · ⭐ NEVER PAST NOW (a
      balance taken from a reading of today, which reached the journal by a sync: one typed a minute later elsewhere
      still wins) · ⭐ TWO RESTORES, ONE STAMP (two devices restoring past the same last word stamp the pair the same:
      forty draws, always one device's pair whole) · ⭐ PUT BACK, NOT SAID NOW (the Undo) · ⭐ BROUGHT BACK, NOT SAID NOW
      (the balances the switch's readings set; the journal's own stamp does not stay in the log) · ⭐ TWO DEVICES (1,500
      seeded worlds on a moving clock: two devices part, one makes the backup or a third does, one restores before it has
      pulled the other — three in ten a new device that has the journal and not the plan — some bring entries back, some
      Undo, and the two logs meet by `unionPlanEvents` + `foldPlanEvents`: never one's figure with the other's date, and
      no older dated figure the restore wrote over a newer one — but for the Undo's limit, counted). ⭐ HISTORIES also
      folds this device's own log after the restore, the Undo and the bring-back: it says what the screen shows.
    - `restoreSync.test.ts` (7 → 10; the harness's relays can now hold back one d-tag): ⭐ NEWER ELSEWHERE (a phone that
      has not synced restores an older backup: the balances typed at home since are every device's once it syncs; the
      same with the Undo tapped first) · ⭐ THE PLAN COMES LATE (a new device whose journal came and whose plan did not,
      without and with the switch) · ⭐ NO PLAN COMES (the control: nothing newer on the relays — the backup's balances
      are the plan's, here and on the next new device).
    - New mutations (15; four re-cut where their line moved — S7, S9, S13, S18): A1 said now (v1.6, `main`) · A2, A3
      behind, or level with, this device's own last word · A4 past now · A5 a figure and its date stamped apart · A6 a
      mark per event · A7 the backup's figure said after the backup was made · A8 a reading's capped by it · A9 the start
      of the day · A10 an undated figure said now · A11 cold storage left out · A12 the Undo's said now · A13, A14 the
      bring-back's said now, or re-stamped beside the journal's own · A15 the other settings not this device's newest word.
  - **v1.9 (2026-12-23; v1.7 and v1.8 withdrawn before their runs — each plan of Claude Code's for a run found the rules
    wrong; v1.8's own tests and mutations went with its rules).** +45 unit tests (137 → 182: 181 in seven files, one in
    `exportPlan.test.ts`); 244 planted bugs (226 unit, 18 browser; `plants.py` runs only the tests a plant names). Since then
    a device that never had a Coinbase balance starts at the app's own 60,000, undated, in every story here (it was 0).
    - `exportPlan.test.ts` (+1): ⭐ WHEN EACH BALANCE WAS SAID (the file's two times, off the plan log and the last contact;
      the validator takes the file with them and without).
    - `restorePlan.test.ts` (67 → 68): ⭐ SAID, BY THE FILE (typed that day at nine: at nine; logged days later: the
      end of its day; set back by a deletion after the last contact: at that contact; in contact since: when it was said;
      never in contact: the same; a clock three hours fast there; a time no clock gave; times it can't read: the day; and a
      reading's figure by its own day, or now while that lasts).
    - `restoreMerge.test.ts` (42 → 53): ⭐ BROUGHT BACK, SAID WHEN TRUE (was NOT SAID NOW; and never past now) · ⭐ FOLLOWS THE
      JOURNAL, A READING BROUGHT BACK (what the deletion had set comes later: it stands until the journal has been read since —
      not as a publish of this device's own ends — then the reading's balance is said just past it, once — nine cases, each
      with the plan first and with the journal first: a reading for an earlier day since, one of the same day, a balance for that
      day of no reading, one typed after the deletion or before it, a newer reading, a word said after the restore, the reading deleted again, and every
      reading with it) · ⭐ FOLLOWS THE JOURNAL, ITS READING GONE (no bring-back: the reading a balance came from was deleted,
      corrected, moved or gone past elsewhere; nothing left to go back to; the newest without the figure; corrected, then
      deleted; an answer at the restore's own stamp, the clock held; restored twice, also where its reading was gone by then; one the restore only kept; one the
      bring-back took; the backup's device's own word with the very same time — and what does not follow: a typed one, in the
      file or since, and one another device said since) ·
      ⭐ NEVER STOPS A SYNC (a journal the rule can't read) · ⭐ UNDER ANOTHER KEY (void there, and what was brought back with it; one made before there was a
      key stands) · ⭐ GONE PAST (no bring-back: another device's balance for an earlier day, or of a reading that is not the
      newest, gives way; one typed for the newest reading's own day stays) · ⭐ STILL BACK (the same file restored again, another one, an Undo of either: the answer stands) · ⭐ NOT
      THE UNDO'S (a balance the Undo put back stays through a sync; another device's word is answered) · ⭐ A COPY WRITTEN
      AFTER THE NOTE (no switch: by its device's times; an old backup's limit, pinned) · ⭐ ITS OWN WORD, KEPT ×2 (over 90 days
      old; a log past its budget) · ⭐ THE PAIR GOES BACK WHOLE (the Undo). ⭐ TWO DEVICES: half its backups are old ones,
      without the times; devices in use that hold the other's deletions and not its plan's last words, devices nothing had
      reached yet, phones that deleted their newest reading and are lost, restores over 90 days after a deletion; the two
      then sync in the app's order. ⭐ HISTORIES: every other backup is an old one.
    - `restoreDevices.test.ts` (new, 3; about 25 s), judged by what every device ever HELD, never by the rule's stamps or
      by a log that has been tidied: ⭐ A PHONE LOST (500 histories: offline it deletes, corrects, types, logs late, restores,
      undoes, goes over a balance within seconds of sending it, waits 100 days, or is itself a phone restored and never
      synced; then its backup goes on a new phone before the first sync. None it had put behind it is back; one it never
      heard of, for a later day, wins; with none of those the backup's own stand) · ⭐ BACK WITH ITS BALANCES (400 histories
      of three devices, some closed with the journal out and the plan not: where the reading brought back is the journal's
      newest, each of the three balances is its own or a later day's, restored before a sync or after one, the same file
      or another restored after it, or the restore undone — and the same histories without the answer, to show it is what
      does it) · ⭐ IN STEP WITH ITS READINGS (300 histories: any of three devices restores, with the switch or without, while
      the others log, correct and delete what it has not heard of. No balance a restore took from a reading is left as that of
      one that is gone, where the newest has one, and no other device's stands that the journal has gone past — and the same
      without following, for the ground).
    - `restoreRows.test.ts` (new, 29; about 20 s): Claude Code's two tables, and a third, row by row, through the real `syncNow`,
      publish and pull. Every timer is fake, so an app is left open or closed at once by the clock. PUT BEHIND IT (six, and the
      one limit pinned: a wrong reading a relay had stored though the phone never heard its OK) · NEVER HEARD OF, LOGGED LATE ·
      BACK (eleven things home may do after the deletion; the same backup restored again, and another one undone; the reading
      deleted again — also with every other reading, and a publish of the phone's own ending between the plan and the journal;
      a deletion over 90 days old) · LIVE (home's plan word comes alone on the live line: the journal is read, then it is
      answered, or not; a sync that answers asks the relays no more than the next one) · FOLLOWS (a restore, with the
      switch or without, took a balance from a newer reading that home, offline, had deleted; a new phone's, from one home had
      corrected, from one home had deleted with nothing to say of it — four runs, the two words tie by a random id — and one
      logged late there over home's for an earlier day).
    - `restoreSync.test.ts` stays at v1.7's ten.
    - New mutations (43; A2–A5, A7, A8, A11–A15, S5, S7, S9–S11 and R12 re-cut where their line moved): A4b a reading of
      today brought back said at the end of today · B2 this device's last word read after the bring-back · B9 the Undo
      writes what changed alone · G1 nothing follows the journal (v1.7) · G2 answered before the journal is in · G3 a word
      said since answered too · G4 answered as said now · G5 after a bring-back only a balance for an earlier day gives way · G6 the record taken
      away by an Undo · G7 a journal the rule can't read stops the sync · G8, G9 left by the two resets · G10 a word that comes
      alone not looked into · G11 the journal asked for twice in a sync · G12 no times in the backup · G13 a date said again
      alone missed · G14 the first word, not the last · G15 the start of the second of the last contact · G16 never in contact
      taken for long ago · G17 the contact not looked at · G18 as its device said it · G19 the contact alone · G20 later than
      it was said · G21 any time taken · G22 held to now · G23 times that are no whole numbers · G24 this device's own word
      answered too · G25 answered as a publish of its own ends · G26 the last sync's reading of the journal taken for one
      since · G27 only another device's word looked at, not the balance as the restore left it · G28 the rule not asked
      afresh: a balance of a later day than any reading left stays · G29 what it said not followed in turn · G30 the same said
      again at every sync · G31 no record in the commit: only a bring-back leaves one · G32 a balance no reading gave followed
      too · G33 the bring-back leaves none · G34 a typed balance of the newest reading's own day gives way with nothing brought
      back · G35 used under another key · G36 void where it was made before there was one · G37 only this device's own word
      followed · G38 an answer at the restore's own stamp not followed · G39 what is back forgotten at a later restore · G40 what an earlier
      restore left forgotten at a later one, its reading gone.
  - **v1.10 (2026-12-23; v1.9 withdrawn before its run, on Claude Code's plan for it: every lost phone here had been restored
    before its first sync, and a new phone signs in first).** +22 unit tests (182 → 204), +1 browser test (13 → 14); 302
    planted bugs (283 unit, 19 browser).
    - `restoreDevices.test.ts` (3; about 40 s): ⭐ A PHONE LOST plays each of its 500 histories in BOTH ORDERS from one start
      — the backup on a new phone before its first sync, and after it — and asks that the journal and the balances end
      the same. (Four ways they need not, each counted and bounded: an entry the lost phone had deleted STAYS on the
      phone that signs in first; home's own balance is of a reading it deleted, with none to go back to — signed in first
      it gives way; a balance typed at home and never heard of, for a later day than the newest reading left, once the
      reading behind the backup's is gone — TYPED THERE's limit; a deletion over 90 days old, its note gone from one device and not yet from the other.) About 1 balance
      in 20 is `laterDay`'s: the lost phone's own said again over one for an earlier day.
    - `restoreRows.test.ts` (29 → 38): `onANewPhone` runs every lost-phone row in both orders. New rows: corrected, moved
      offline to an earlier day, typed and then read; what an Undo had left on a phone itself restored; an old reading
      corrected at home, then again on the phone; a balance typed on the phone over one for an earlier day entered at home
      later — and not where it may be a deleted reading's, LEFT SHOWING; TYPED THERE (its reading was deleted at home, which
      had typed a balance it never heard of: with no reading left it stands; with an older one left the two orders part,
      pinned as they are); ⭐ HEARD OF, AND GONE PAST; ⭐ STAYS,
      AND IS SAID (a wrong draw: it stays, is counted with its date, its month is named, and one tap ends it on every
      device); ⭐ NEVER ANSWERED FOR GOOD (`relay.hides`: a page one phone can't read; `relay.sent`: the sends counted).
    - `restorePlan.test.ts` (68 → 76): ⭐ STAYS, SAID (the entries and months held under a newer note of the backup's; not one
      written since that note; a month not beside the entry that keeps it) · ⭐ STALE MONTH, THE OTHER WAY (the month is the
      backup's, an entry only this device's) · ⭐ BY WHEN IT WAS SAID (fourteen rows) · ⭐ …BUT NOT WHERE THE BACKUP'S MAY BE A
      DELETED READING'S, LEFT SHOWING · ⭐ …ASKED AGAIN · ⭐ …TYPED AFTER THAT READING · ⭐ R4B CHANGED THERE · ⭐ R4B AS IT WAS (a
      balance this device holds beside its own readings, out of step, is not moved by a restore that changes none of
      them) · ⭐ R4B BY ITS OWN JOURNAL (the same file again) · R4B BROUGHT IN and R4B MOVED THERE, once pinned limits, now
      say what is right.
    - `restoreMerge.test.ts` (53 → 57): ⭐ THE LATER DAY STANDS (R4 again, once the others' words are in: seven cases, the Undo,
      a device that never had a balance, an answer whose own reading goes too, the very stamp of the restore, a log out of
      order) · ⭐ KEPT THROUGH A BRING-BACK ·
      ⭐ TYPED, AND ITS DAY'S READING WRITTEN AGAIN · ⭐ NEVER ANSWERED IN TURN (and what is no answer: said by hand, for an
      earlier day, said before) · ⭐ NOT THE UNDO'S, wider (what the restore had left is not said again over one that comes in) · ⭐ ITS READING GONE, wider (one
      of this device's own, which the restore kept, with none left to go back to: it stays).
      ⭐ HISTORIES: no balance the restore LEFT moves at the next entry because of the restore (`broughtIn` must be 0; it
      counted a limit). ⭐ TWO DEVICES knows the two new ends: the restore's again, and the other's again.
    - `exportPlan.test.ts` (WHEN EACH BALANCE WAS SAID: a phone itself restored hands on what its backup's device had heard) ·
      `restoreView.test.ts` (15 → 16): ⭐ STAYS, SAID · `e2e/restore.spec.ts` (13 → 14): ⭐ STAYS, SAID; THE DIALOG HOLDS with
      that line in it.
    - New mutations (58; 41 re-cut where their line moved): R3b, R18–R22 whose readings and whose balance R4b asks of · H1, H2,
      H4–H10, H17–H20 R4 by when each was said, clause by clause · H11–H16 what stays, and the months · G5b–G5d, G20b, G24b, G39b,
      G42–G47, G50–G58 the second asking, clause by clause · J1–J8 Claude Code's eight for v1.9, as they read now · V40–V42
      the words · E19 H11 seen in the browser. ⚠ Conditions that no replay (200,000 histories) and no test could tell from
      their absence were taken out of the code rather than pinned. And one step was cut back: the others' last word was
      asked again over a reading that was left, too, and of this device's own balance, and could bring a deleted reading's back (IN STEP asks for it by
      name now: what is said again after a restore is a balance a reading that is there gives, or the backup's own, which no
      reading of its journal gave).
- **Sharing — a change reads the relays first, and a removed viewer stays removed (BL74's call 3; the queue's 5c; 2026-12-24)**
  (spec `pbloc-spec-sharing-v1` v1.7; Heavy; one plan field, `removedViewers`, and one device-local flag, `viewerCopiesOwed`, no store bump; a random number for each new
  viewer, BL86; no plan over one unseen, BL87; silence is no answer, BL89; the relays looked at right before each send, BL90; a removal dated ahead of the clock, a change read
  back, BL92, and three seconds later, BL93; none made over one made since the tap, BL94; +3 unit files, +83 unit tests; +1 e2e file, +20 e2e tests; every ⭐ red with its line planted out):
  - `src/lib/nostr/__tests__/pullGate.test.ts` (8, new; the gate on its own, no store and no relay): ⭐ THE LATEST WORD (of two pulls that overlap
    the one that began last counts, whichever lands last) · ⭐ LOOK FIRST (none before the session has pulled, nor within seconds of a pull or
    a look; then one, for all who ask at once; a clock set back; a relay just added; a pull under way is waited for, and will do; none with nothing to send) · ⭐ LOOKED
    AGAIN (one that took its time, or brought a relay: once more, three at most; one that could not see: not; a pull begun meanwhile isn't waited for where the look was good) · ⭐ GOOD FOR
    A MOMENT (a second and a half; and not at all once it was called old) · ⭐ WHO ANSWERED LAST (of these very relays, less than a minute ago, where one was silent) · ⭐ WHAT THE RELAYS HOLD (the newest, not the last to come) · ⭐ NOT AGAIN TO THE SAME (ten minutes
    where they took it; two seconds, and twice as long each time, where one didn't; from the start where it changed, or one relay more has answered) · ⭐ AT ONCE (a later one there, the list being changed, a tap).
  - `src/lib/nostr/__tests__/askRelays.test.ts` (6, new; nostr-tools' OWN pool on sockets in this process, copies signed with an invented
    key): ⭐ SAID, NOT SILENT (holds none, holds the copy, shows it and stops: it has answered; refuses the question, never answers, too late, shows
    something else and stops, or a forged copy, hangs up, not reached in time, not there: it has not) · ⭐ SAID EACH ON ITS OWN (of several, those that
    have not; given longer, the late one and the one slow to reach have) · ⭐ EACH RELAY'S OWN (the copy each holds as the asking ends: one replaced while
    the question was open is not held any more; of one that keeps every old copy, its newest) · ⭐ PUT AWAY (the phone sleeps while the question is out, for hours or seconds: what one
    relay had said by then is no answer; a page busy for a moment has slept through nothing) · ⭐ OF ONE SECOND (two copies with one date: the lower id is the newer) · ⭐ NOT WAITED FOR AGAIN (a relay that did not answer a moment ago, silent or out of reach, has a third of a
    second more than the others, and is hung up on; back in time, it is heard).
  - `src/lib/nostr/__tests__/sharingList.test.ts` (63, new; two devices THROUGH THE SYNC ITSELF — pull, merge, publish, each
    opening a fresh module graph on what the device had stored — on one fake relay that can be behind, refuse, be out of reach, slow, or
    silent, and in some stories two more beside it, alike, or one of them silent too; a viewer is a plain object whose "key" is its number, so no key is made): ⭐ IN THE SAME SECONDS (the phone's
    removal reaches the relay right before the Mac's edit, its copies, a change of its own to the list, or a new key for her, on a relay that says no to an older plan and on one that says nothing: the removal and the tombstone stand, the edit goes
    out merged at once, no trouble is shown) · ⭐ BALANCES OFF (switched off on the phone as the Mac sends a copy with them) · ⭐ TWO LISTS AT ONCE (the phone adds someone in the very moment the Mac adds, removes or switches one: first or next, saved before or after, said or not, both changes are in it when the Mac says "sent", and no one on it is told to go) ·
    ⭐ LANDS AFTER (the phone's plan lands two seconds after the Mac's change, over it, its list saved before or after, or its log with the Mac's change in it and its list without; what stands as "sent" is said; and another after that) · ⭐ BY WHICHEVER WAY (the phone's plan comes live while the Mac's change waits to be read back: the repair that sends the plan then sends both) · ⭐ ONE AT A TIME (two changes tapped, one of them failing) · ⭐ A NEW KEY AND A SWITCH (a new token on one device, his balances off on the other: the new key, and none, whichever puts it together) ·
    ⭐ SET LAST (a person's balances switched here as the Mac is at the list: what the Mac set since stands, an hour after or a second, also by a build that keeps no time; a list of the Mac's that had not heard of it takes nothing back, sent in the same moment, or an hour later, or dated by a fast clock; and one set here after a fast clock's is the later) · ⭐ OVER WHEN IT IS OVER (someone added here, taken off the list two hours later by an older build: off it) · ⭐ SET SINCE THE TAP (a new token, or a switch, tapped on a phone that is put away before it is made: what the Mac did since stands, not even for a moment otherwise, her newer key is not ended; what is tapped after that is made) · ⭐ NOT READ BACK (the relay answers no question after it; another's list each time it is read back: "kept") ·
    ⭐ THE LIST IT WAS MADE ON (what the other device switched while a key was made is not put back; a new key it gave meanwhile stays, though a third device had not heard of it) · ⭐ LEFT OUT, NOT ENDED (a list that had not heard of her: she is not told to go; one removed is) ·
    ⭐ HEARD ON THE WAY (the phone's list, brought live or shown by one relay alone while the Mac's was being sent over it) · ⭐ AND ONCE MORE (a second one right after) · ⭐ KEPT, AND ONE MORE (a change kept here goes with the next) ·
    ⭐ WHAT THE OTHER KNOWS (a plan dated last on a list from before; a new person the other has heard of and changed) · ⭐ AHEAD OF THE CLOCK (30 s, 10 s, none; a tombstone ten minutes) · ⭐ REFUSED ONCE (asked too often: no word on the next, dated ahead like any; a relay that takes nothing from the future, or a minute of it: each once more, at once; a tombstone alone) · ⭐ REFUSED, NOT UNANSWERED (what none answered is not sent again; what is refused never under what the relays have) · ⭐ NOT OVER HER TOMBSTONE (a copy turned down, for a later one being there or for now, as she is told to go: not sent again) · ⭐ THE ONE BEGUN LATER (a copy still with the signer when she is removed) · ⭐ TOLD, THEN SENT (the
    tombstone too) · ⭐ TOLD ALREADY (another device's own tombstone is there first) · ⭐ TOLD BY AN OLDER COPY TOO · ⭐ THE COPIES ALONE (a look and the copies, nothing else sent; no one to send to, no look) · ⭐ NOT THE JOURNAL AGAIN (two relays take and answer nothing, the third shows an old one; with something new in it, at once; and
    where all answer, put right at once) · ⭐ NOT EVERY MINUTE (the plan, on one relay; at the next try where another device's took its place there, and not for one of its own, shown late) · ⭐ A BAD MOMENT (one relay dead, another that takes nothing as an edit goes out: seconds later; one that never does: less and less often; a tap: at once) · ⭐ WORTH THE WAIT (a slow relay it is owed to has the longer time) · ⭐ NOT KEPT WAITING (one found silent a moment ago) · ⭐ ONE REFUSAL (of the newest one shown, older than this device's own) · ⭐ BROKEN OFF (a signer that can't be brought back; a look half-way) · ⭐ THE KEYS
    PUT OUT (the page's code: both wiped) · ⭐ ONE OF THREE (the
    change is on two relays, and the phone hears the third, which missed it: nothing changed on it, no one fed, what is done there goes to it and stays owed) · ⭐ BEFORE IT
    LEAVES (put away while the signer has the plan, or a copy, in hand: hours later it takes the place of nothing sent since) · ⭐ TAKEN BACK (a new viewer who could not be sent, taken back
    hours later: who was added on the other device meanwhile stays; and out for good, though a list without her had come first) · ⭐ WHILE THE KEY IS MADE (put down in the middle of it: the list is read again right before it is
    saved, or nothing is changed) · ⭐ LEFT OPEN (a phone in
    front for hours, its live connection gone, while the Mac removes a viewer: a setting — also with the clock set back, and out of reach, where it waits and says so —, an
    entry, a change to the list: the removal stands, she is sent nothing, what was done goes out merged; the Mac's journal comes in) · ⭐ PUT AWAY
    MEANWHILE (its sync not over: the list is read again before the change is made, so who was added since stays) · ⭐ EVERY COPY (a restored phone beside an emptied
    relay, the one with the plan silent: when it answers, its copy, older by date, is taken in and sent to all) · ⭐ ONLY WHERE IT WAS READ (an edit goes to the relay
    that answered; the silent one, with the newest, keeps it, and nothing is lost) · ⭐ ON ONE ALONE (one relay's yes, the other silent: "kept", and owed) · ⭐ NOTHING NEW,
    NOTHING OPENED (three looks open no copy; an old copy on a relay that takes nothing is opened once, and starts no sending) · ⭐ A COPY THAT DOESN'T
    OPEN (held for one more try, then passed over; never for a signer that is away) · ⭐ SYNC FIRST (a phone that is behind
    changes the list as the relays have it, and it is on the relays at once) · ⭐ NO CONNECTION (nothing made, nothing sent) · ⭐
    ITS OWN READ (a sync under way read the relays before the tap, two seconds ago or half a one: a look of its own) · ⭐ NOT ITS READ (a copy the live subscription brings
    meanwhile; and a pull someone else begins as the shared sync ends) · ⭐ KEPT (not taken: made here, the next sync sends
    it) · ⭐ A NEW KEY (relays that say they hold none are read: the first viewer; and where they lost the plan, a change puts it back whole; one that does not
    answer changes nothing; beside one that never does, the plan goes to the others first) · ⭐ NO PLAN HERE · ⭐ NEVER AGAIN (a stale list
    saved last: gone on both, the last thing sent to her a tombstone, an edit since feeds the other viewer alone; and a viewer
    that list does not hold is off it, a named limit) · ⭐ HER NEW KEY TOO (removed on one device, given a new key on another
    that had not heard: out on both, the new key's last copy a tombstone) · ⭐ A NUMBER EACH (5,000 drawn: none twice, each whole
    and under 2^52, over the whole range) · ⭐ FOUR WORDS (what a token is locked with: 5,000 made, none twice, four words of the list
    each, over the whole of it) · ⭐ NOT BEFORE THE FIRST PULL (an entry logged before the session's pull goes out and
    feeds no one; its premise: the journal's publish) · ⭐ READ NOTHING (the same after a pull that found no relay, or one that does not
    answer, the first or a later one; the copies are owed, the journal is not sent again for them, and they go with the next that reads) · ⭐ NOT OVER A PLAN UNSEEN (no relay, or one that does
    not answer, four syncs running: this device's own waits, and goes merged; a slow one is given longer, and one tap does; one that says it
    holds none is given it) · ⭐ A RESTORED PHONE (a backup on a new phone before its first sync, where the relay does not answer: its plan waits, no one
    is added; then merged, as at once on a slow line) · ⭐ ONE SPEAKS FOR ITSELF (beside a silent relay that has the plan, the others say they hold
    none: no change, no one fed, the silent one left alone; the plan goes to the others, where it is taken, and is read there next) · ⭐ ANOTHER KEY FOR HER (a
    rotated-out key) · ⭐ UPDATED HERE (a store
    left by a build from before `removedViewers`: its first sync sets the list right, though the log brings nothing new).
  - `planEvents.test.ts` (20 → 22): ⭐ NEVER BACK (every order of the log; by the key, and by the number) · ⭐ KEPT WHILE IT ADDS
    (90 days, a burst, the budget; one that adds nothing goes). `planLogSize.test.ts`'s ⭐ FOLD-SAFE sweeps `removedViewers` too,
    its oracle with the rule written its own way. `viewerRoster.test.ts` (7 → 8): ⭐ THE NUMBER IT IS GIVEN (kept whole through
    the log; nothing counted up) · ⭐ ENDED FOR GOOD (removed — the key and the number — or given a new key: one emit, the
    tombstone queued; a tier ends nothing) · ⭐ ALREADY GONE. `publishAckQuorum.test.ts` (10 → 11): ⭐ ONE WORD FOR ALL (what several relays'
    answers to a send that failed come to: a later copy on one of them, a refusal, or no word).
  - Changed: `characterization.test.ts` (114 persisted keys, 48 settings), `useNostrSync.test.ts` (⭐ THE COPIES ALONE: what a tick sends), `bridgeRetired.test.ts` (RETRY's wiring, and that a tap or a wake is none), `viewerSnapshot.test.ts`,
    `viewerSettingsApply.test.ts`, `exportPlan.test.ts`, `validatePlanBackup.test.ts` (the removed keys leave in no snapshot and
    no backup, and come in by neither); `planLoadPull.test.ts` (15 → 16: ⭐ SEEN, the table of what a pull makes of the relays'
    plan); `viewerFanout.test.ts` (after the session's first pull); `removedViewer.test.ts` (its fixture's removal was the other
    device's; ⭐ LANDS re-cut: what waited on a pull that failed is not sent over a plan unseen); `planEventsCutover.test.ts` (an add
    emits the list alone); `planLoadGuard.test.ts` (its viewer brings a number).
  - `e2e/sharing.spec.ts` (20, new; Settings › Sharing in the browser, one relay in the test's own process, an invented key
    wrapped with a PIN, or with Face ID — Chromium's virtual authenticator, `hasPrf`): ⭐ ADD, NEW TOKEN, REMOVE (her number not the
    first of a count, and the one that gives her key, by the app's own derivation, before and after the new key) · ⭐ FACE ID (a new
    key takes the old one's place, and adds no one; thought better of, the next form is empty) · ⭐ TRY AGAIN (a mistyped
    PIN, then no connection: the form still hers, in view on a short screen, and so is what it says) · ⭐ ONE THING AT A TIME (the
    people, the form, the token, each alone; a name, the PIN, and the button waits for both; she starts at `safe`; the token copied
    whole, and opened by the four words beside it; there after 9 minutes, gone after 10) · ⭐ THE OTHER PHONE (it connects by the viewer's
    own sign-in, the token pasted and the words typed: no amount of the owner's on its screen until balances are shown; removed,
    nothing of the plan left on it) · ⭐ BY ITSELF (a phone opened with no relay, then with one that
    refuses the question each time the app asks again: an entry and an edit feed no one and go over nothing; once it answers, the dirty retry sends both) ·
    ⭐ GONE MEANWHILE (removed on the other device while the phone locks their new token: none is shown, and it says so) · ⭐ GONE IN THAT MOMENT (the removal lands right after the new token's plan) · ⭐ ANOTHER TOKEN MEANWHILE (the other device has read the new key and given a newer one: none is shown, and it says why) · ⭐ TAKEN UP LATER (a phone that has not heard of two new tokens gives the one after them; one put away while it makes a token, two more given meanwhile: the newer stands, and it says so) · ⭐ SET SINCE (balances switched on, and off on the other device before it is made: off, and it says so; tapped after that, on) · ⭐ TAKEN BACK ALL THE SAME (a new person's list turned down just as another device's, without him, comes in live: nothing changed, it says, and his number is never used) · ⭐ PUT DOWN (a phone put down while it locks a new person's token: an hour later, who was added on the other device is still in the list) · ⭐ LEFT OPEN (a phone in front that hears nothing
    live, an hour on: a setting, then an entry, each after a removal on the other device) · ⭐ BEHIND (two devices) · ⭐ NOT CHANGED (no connection: a tier, a
    removal, a new viewer) · ⭐ NOT TAKEN (a relay that answers and takes nothing: a new viewer taken back, no token, the list not saved again; a new key,
    or a removal, kept, and said to be on its way) · ⭐ LEFT IN THE MIDDLE (the page left while the list is read, or the key made: no one added whose token could not be shown) · ⭐ ONE CHANGE AT A TIME (no second tap;
    "Remove …?" not carried to the next card; the PIN gone with its form) · ⭐ A LONG NAME (43 letters at 320 px; the form keeps its person's name). With the page's new words: `sharingPreview.test.tsx`, `ownerHeader.test.ts` (ONE
    RULE), `viewerAlmanacWiring.test.ts` (PREVIEW), `e2e/viewerAlmanac.spec.ts` and `e2e/v2Look.spec.ts`.
  - Planted bugs (241, each an exact-once edit, red where named; S90–S92, S114, S115, S137 are out with the lines they cut): S1–S2 the fold (the filter; the keys by the last word) · S3, S27, S131
    the number (one of a few; 32 of its bits; Math.random) · S28 the store's own number in its place · S29–S30 a removal that ends the key
    alone · S4–S6 compaction (90 days and bursts; the budget; everything kept) · S7–S12 the store's actions (the key not ended;
    the tombstone not queued; a viewer already gone), S93, S196 one taken back by saving the list again, or only where they are in it just then · S13–S15, S18–S20, S32, S75, S94, S134 `changeSharing` (no read; no look right before the change, or once the
    key is made, or one a moment old; relays that did not answer; no plan; not sent; not said; a live copy; a sync that throws), S199, S200 one begun while another is under way, or never behind one that failed · S107–S110, S117, S140, S144, S147–S151, S170–S182, S188, S195, S197, S198 the reading back (none; at once and no later, or a second later; the last word alone; an old list for news; a new person
    as they were added; the tombstone not waited for; given up when second; something still to go; one try; a list heard on the way, live or on one relay; this change's own saves for another's; a number, or a key, that has ended put back; a switch left behind
    with the key that ended, or the other device's, where the key was made here; one made here left out of the list that came, or put over one set there since by a build that keeps no time; when it was set not kept, or by the clock alone, or lost as two lists are put together, S201–S203 one made over what was set, or given, since the tap, or dated as it is made; the lists put together only where the relays have just been looked at, or not as they are read back; "sent" where it could not be read, or once the goes are used up; the change measured from the key's being ready and not from its beginning; S204 never over) · S21, S33–S35, S78, S119, S136
    the fan-out (before the first pull; after it, whatever it saw; any pull that saw; owed to no one, or as the plan; no one to look for; a whole sync at each try) · S36, S40–S43, S98, S99 the plan over one unseen
    (sent; the copies that don't open; the sync that doesn't say; an older one shut once, or for good) · S31, S60–S63, S76, S77, S79–S81, S100, S101 the look before a send (a pull not waited for; none; for the copies; good for the day, or for five seconds; a clock set
    back; the journal left behind; the wait not said; the older of two; its own way out; one for each who asks; called old, and not heeded), S83, S87–S89, S97 (a relay just added; one look, however long it
    took; no end to them; a signer that is away; held behind the retry's own pull) · S142, S167 dated once it is locked, or its date kept in mind only then · S111–S113, S116, S141, S152, S153, S168, S169, S183–S187, S191–S194 ahead of the clock (a removal, a tombstone, any other change, the copy after one by the clock; every copy; a tombstone half a minute; refused, not sent once more, or dated ahead all the same, or from ten minutes to none, or its second word taken; one refusal for good; "newer" for trouble, or not heard beside a refusal; left for the
    next sync; out of reach for a no; a copy with balances; a copy sent over a later one, or once more though her tombstone has been begun; S205, S206 what none answered sent again, or under what the relays have), S143, S154, S190 the tombstones (two at them; one that meets a later one left for the next sync; whoever drops off the list told to go) · S102, S145, S146 what the relays hold · S103–S106, S155–S161, S165 the same plan to the same relays (one that changed; one more relay; for good; at each try; one that failed as long as one taken, or as short each time; one taken as if it failed; another
    device's in its place, or its own shown late taken for one; the list being changed; a tap; longer for others) · S120–S122, S189 the journal again (at each sync; not even where all answer; never; whatever is new in it) · S64–S67, S70, S71, S118 every copy (the newest alone; not
    sent on; opened each time; old news taken for news; one that doesn't open; whom it drops not told), S95, S96, S135 (beside one that is no plan; for a signer that is away; a look that broke off) · S68, S69 only where it was read, and two relays' yes · S85 one relay's word where there are three · S16, S17, S37–S39, S48, S49, S55–S59, S86,
    S124–S130, S164 the asking (their word not taken; silence taken for it; not asked again; given no longer, or none where the plan is owed; one silent relay keeps the plan off the others, or every look waiting, or is never waited for again, or not a moment; the silent ones alone asked again;
    waited for though the plan is there, or no relay is; one speaks for all; the plan sent to the silent ones too; a new key's not sent to
    those that hold none, or one sent by a device without the plan, or by one with nothing to send; two of one second; one just added hung up on) · S50–S54, S72–S74, S82, S84, S162, S163, S166 what a relay said, and holds (a refusal; whoever is reached; EOSE inside a copy; another spelling;
    a pool that takes no socket class; before a sleep, or a short one, or one that was none, or one its answer ended; another event; a forged one; every old copy; one replaced meanwhile) · S22–S25 the snapshot
    and the backup · S26, S133 the list set only where the log has moved, or the viewers alone · S44, S45, S132 the four words · S138, S139 the keys left in memory · X1–X45 (no 30) the page, in the browser (X8 a count; X9 a number
    that isn't the key's; X10 a new key not sent, and nothing said; X11, X12, X14, X36 whose new key; X13, X17 in view; X15, X16 the
    app's own retry; X18, X23 how long a token stays; X19 other words shown; X20 the button; X21 dollar amounts from the start; X22, X35 a
    name, or the PIN, left on the form; X24, X38 a token shown for someone gone meanwhile, or in that moment, X39 someone given a newer one said to be removed; X40 a new one not in the list just then said to be, and not taken back; X41 the key made from the page's own list; X42–X45 a token, or a switch, made over what was done since the tap, by the phone's clock alone, or with no word of it; X25 a refusal taken for "none"; X26, X27 no look before the plan, or the copies; X28 one taken back by saving the list again; X29 the list saved as it was before the token was made; X31 the
    page left in the middle; X32–X34 a second tap, and "Remove …?" on the next card; X37 a long name). One of Claude Code's own can't be caught, being no change: the look's pool told not to reconnect, which is the pool's default.
- **The household budget's skeleton (2026-12-27)** (spec `pbloc-spec-budget-skeleton-v1`; Standard; no store field, no sync, nothing kept;
  +2 unit files, +18 unit tests; +1 e2e file, +3 e2e tests; every ⭐ red with its line planted out). Invented, round figures, from one
  invented planner backup (`src/lib/budget/__tests__/plannerBackup.ts`):
  - `src/lib/budget/__tests__/budgetRules.test.ts` (12, new): ⭐ WHOLE CENTS · ⭐ THE MONTH (a part payment's rest; someone else's bill and a
    subscription in no bill total) · ⭐ NOT MADE YET (what the lists would put in it) · ⭐ SINCE ITS DAY (what moves a typed balance) · ⭐ SPENT ·
    ⭐ THREE FIGURES (for the loan plan; another coin is not bitcoin) · the year · ⭐ NEVER BEFORE THE FIRST · the calendar · ⭐ ALL OR NOTHING (one unreadable entry
    refuses the file) · a file that is something else · ⭐ ANY HOUSEHOLD (names from the file).
  - `src/components/Budget/__tests__/budgetPage.test.tsx` (6, new; the walls, read off the source): ⭐ APART · ⭐ NOTHING KEPT · ⭐ ONLY YOURS · the words.
  - `e2e/budget.spec.ts` (3, new): ⭐ OFF · ⭐ FIVE TABS, NOTHING KEPT (not after the page is left, not in the browser's storage, nothing sent) · ⭐ REFUSED.
  - Planted bugs (25): B1–B25, `plants.py`.
- **The sync fixes' leftovers (the queue's 5d; 2026-12-14)** (spec `pbloc-spec-sync-leftovers-v1` v1.5; Standard; no
  store change; +4 unit files, +26 unit tests; e2e unchanged; every ⭐ red with its line planted out):
  - `src/lib/nostr/__tests__/planPublishLane.test.ts` (15, new; the pull held at the relays' query, every publish
    recorded, never sent, and able to be held, failed or found too large): ⭐ ONE AT A TIME (an edit made while a
    sync's pull is held — its debounce's timer proved spent, which proves the timer and not that its publish waited:
    with a debounce that asks for nothing this test stays green and seven others go red — ONE plan publish after it, the edit and the other device's
    removal both in it — the state read after the wait — and nothing left unsent) · ⭐ MID-PUBLISH EDIT (an edit made
    while an event is going out: the first publish proved FINISHED by its log line, `planDirty` still set, and its own
    debounce sends it) · ⭐ ONE WAITING (by behaviour, not by the promise: three calls made while a publish is going out
    are one run behind it, which reads the log when it starts — the edit made after the calls is in it; a call made
    during that run waits behind it in turn, and the third run carries its edit) · ⭐ ONE ATTEMPT (while a
    publish fails, three calls made meanwhile cost no further attempt — one waiting would make two, a run per call
    four; each is told it failed, the edit stays unsent, and the next call publishes: the lane is free) · ⭐ FAILED AHEAD
    (v1.3, Claude Code's M3: a sync waiting behind a publish that fails ends at once, "plan FAILED", with no attempt
    of its own; a tap that joined it is told the same; a sync begun after it sends the edit and takes Reconnect
    down) · ⭐ NOTHING TO SEND (a publish with nothing
    unsent sends no event and returns true) · ⭐ ONE FAN-OUT OWED / OWED AGAIN (three asks during a held pull are one
    fan-out; the next held pull is owed its own — the early return and the reset) · ⭐ FLOOR HOLDS (an older plan copy
    applied after a newer one leaves `lastPlanEventsSyncAt` at the newest; the next publish's floor is one past it) ·
    PREFS FLOOR (a guard: an older prefs copy is not applied) · ⭐ OWN STAMP and ⭐ OWN STAMP, PREFS (a newer copy
    applied while this device's own event is going out stays the floor; the next plan edit is stamped past it; an older
    prefs copy arriving afterwards is not applied) · ⭐ REFUSED AHEAD (the publish ahead in the lane refused for its
    size: the sync behind it returns false and logs "plan TOO LARGE", never "sync ok") · RECONNECT (a guard: a plan
    publish that fails raises Reconnect and the next that succeeds takes it down, as before 5d — m5 is left as it is)
    · ⭐ AHEAD (a publish floored a day ahead of the clock is said in the log once, as a duration, with no amount; a
    level one says nothing; the prefs' and the journal's publishes say it of their own floors) · a guard that the d-tags
    the file mocks are the app's. ⚠ The size stub throws the guard's own `PayloadTooLargeError` (from `syncGuard`, not
    `publish`): a stub that throws anything else is a FAILED publish, and the test's premise (one attempt) says so.
    ⚠ Its tests share the lane's module state (`lastRefusal`, `planWaiting`) from one to the next: a wrong lane can be
    caught there by what an earlier test left behind — the pins below take fresh modules.
  - `src/lib/nostr/__tests__/planPublishLanePins.test.ts` (3, new at v1.4 — Claude Code's own, from its run of v1.3;
    every test takes fresh modules, `vi.resetModules()` and dynamic imports, so each is red by its own assertion, run
    alone or together): ⭐ A MARK OF ITS OWN (after a plan publish failed, a sync waiting behind a LATER one that goes
    is told it went, Reconnect is down and no "plan FAILED" is logged — the failure mark is cleared at every run's
    start; with that line gone the whole suite was green before this file) · ⭐ IN TURN AFTER A SKIP (once a call was
    told of a failure ahead, a call made during a later publish still waits behind it, and the run behind sends the
    edit made meanwhile — the waiter's place is freed before the guard returns; the lane file caught that only by test
    order) · ⭐ NOT TOLD BEFORE IT WENT (a call made while a publish is going out, with an edit made after that publish
    read the log, is told it went only once that edit has gone out — a lane whose calls join the run in flight, or
    that never runs behind, tells it early; the lane file caught those only at ONE WAITING's premise).
  - `src/lib/nostr/__tests__/clockAhead.test.ts` (4, new; pure): AHEAD BY · ⭐ THE LINE (nothing under ten minutes; the
    words give each cause what is true of it, in order — a clock that is, or was, set ahead: relays MAY refuse and the
    app MAY ask to reconnect, until that clock is right and the real time has passed the stamp; this clock behind:
    that ALONE refuses nothing; and last, one sentence for both — it clears once EVERY clock is right and the real time
    has passed the stamp — with no amount, never "then asks you to reconnect", never "then this clears by itself",
    never "nothing is refused": true or vacuous in the six mixes of Claude Code's run of v1.2) · HOW LONG · THE LOG'S LINE ("is, or was, ahead").
  - `src/components/Settings/__tests__/clockAheadNotice.test.tsx` (3, new): ⭐ SAYS SO (nothing while level; the title —
    "Check your devices' clocks", an instruction, never "disagree" — and the words once any of the three stamps runs
    ahead; gone when the clock passes it) · ⭐ MINUTE CLOCK (its own `useNow(60_000)`,
    no time read as it renders — off the source, as syncTick's CLOCK) · ⭐ MOUNTED (Settings draws it in SYNC,
    after the other two notices, before "Sync now"). ⚠ A server render reads the store's INITIAL state, so the test
    hands the selectors their state.
  - Changed: `syncClocks.test.ts` + ⭐ RE-LOG (a month logged again on a slow clock is stamped past the tombstone it
    lifts — `upsertLogEntry`'s tombstone argument, which no test held: the month write's plant replaced the whole
    stamp); and its four tests that write without a sync (SIGN-OFF, MONTH DELETE, UNDO, OWN READING) now let their own
    journal timer end inside them (`settle()`) instead of in the next test's relay.
  - ⚠ `removedViewer.test.ts`'s ⭐ PLAN EDIT reads the FIRST plan publish after the landing; since the lane that is the
    only one, so its "the removal is in it" now holds the state read after the wait too.
  - Mutations (30, each an exact-once edit, red where named, the file restored and md5-checked; `plants.py`; the
    numbers keep v1.1's, so the gaps are the unread mark's, cut with it): P1 the lane off → ONE AT A TIME · P2 a publish
    with nothing unsent still sends → NOTHING TO SEND, ONE AT A TIME · P3 `planDirty` cleared whatever the log →
    MID-PUBLISH EDIT · P4 the state read before the wait → ONE AT A TIME (and `removedViewer.test.ts`'s PLAN EDIT) · P5
    the owed fan-out's early return off · P6 its reset off → ONE FAN-OUT OWED (its first and its second half) · P7 the
    floor the last copy applied → FLOOR HOLDS · P9 a plan publish that succeeds never takes Reconnect down → RECONNECT
    · P15–P17 the plan's, the prefs' and the journal's ahead note off → AHEAD · P18 the month write's tombstone argument
    dropped → RE-LOG · P19 the words' line at zero → THE LINE, SAYS SO · P20 the log's line at zero → THE LOG'S LINE ·
    P21 the notice not mounted → MOUNTED · P22 the plan's own stamp a plain set → OWN STAMP · P23 the prefs' → OWN
    STAMP, PREFS · P27 the refusal ahead not said → REFUSED AHEAD · P28 the notice's clock read once → MINUTE CLOCK ·
    P29 the words without the slow clock's clause → THE LINE · P30 a run of its own queued for every call → ONE
    ATTEMPT (under publishes that succeed the extra runs find nothing unsent and send nothing: only the failing case
    tells them apart) · P32 the waiting run never frees its place → ONE WAITING (the call made during it is told the
    old answer and nothing is sent for it) · P34 "may ask you to reconnect" said as a certainty → THE LINE · P35 the run
    behind attempts again after the one ahead failed → ONE ATTEMPT, FAILED AHEAD · P37 the title a claim about the clocks
    again → SAYS SO · P38 no sentence on when it clears → THE LINE. The pins' four (v1.4): P39 the failure mark never
    cleared at a run's start → A MARK OF ITS OWN · P40 the waiter's place freed only when it runs → IN TURN AFTER A SKIP
    · P41 calls join the run in flight · P42 never a run behind → NOT TOLD BEFORE IT WENT.
  - Red first, on `main`'s code (`2c2fd30`'s tree): 11 of `planPublishLane.test.ts`'s ⭐ red — eight by their own
    assertion (two publishes where one is asked; `planDirty` cleared over an unsent edit; four attempts where one is
    asked; an event with nothing unsent; the floor set back to the older copy, by an apply and by this device's own
    stamp, the plan's and the prefs'; nothing said of a stamp a day ahead), and ONE WAITING, FAILED AHEAD and REFUSED
    AHEAD at a premise (`main` has no lane: every call publishes at once). ONE FAN-OUT OWED and RE-LOG are green there:
    they hold lines the sync fixes wrote and no test held. On v1.2's code (applied, never
    committed): ONE ATTEMPT and FAILED AHEAD red by their own assertion (two attempts where one is asked), THE LINE and
    SAYS SO red (the words, the title); the rest green.

- **The sync fixes — Hardening 2's A3-3 and A3-6 (BL70's item 2a; 2026-12-12)** (spec `pbloc-spec-sync-fixes-v1` v1.2;
  Standard; no store change; +2 unit files, +21 unit tests; e2e unchanged; every ⭐ red with its line planted out, every
  control green). A3-5 — a deleted entry back after the tombstones' 90 days — is NOT in it: its first cut (a rebuild for
  a device away past them) dropped entries a relay didn't return, and it became its own item:
  - `src/lib/nostr/__tests__/syncClocks.test.ts` (12, new; A3-6 — two devices through the REAL sync — publish, pull,
    merge — on one fake relay that keeps the newest event per d-tag, each wake a fresh module graph, the clock moved by
    fake Date): ⭐ DELETE · DELETE CONTROL · ⭐ EDIT · EDIT CONTROL (the laptop an hour slow) · ⭐ SIGN-OFF
    (`upsertLogEntry` stamps past the copy it replaces) · ⭐ MONTH DELETE (`deleteLogEntry`'s tombstone past the entry's
    stamp) · ⭐ UNDO (the restored event past its tombstone, which a merge then drops) · ⭐ OWN READING (a corrected Strike
    move stamped past its own reading's later stamp, so the reading's new total holds) · ⭐ PLAN · PLAN CONTROL · ⭐ PREFS ·
    PREFS CONTROL (a slow clock's plan edit and preference reach the relays, newer than the copy last seen).
  - `src/lib/nostr/__tests__/removedViewer.test.ts` (8, new; A3-3 — the pull held at the relays' query, or at the
    signer's restore, every publish recorded, never sent): ⭐ PLAN EDIT (no plan published while the pull is out; the one
    after it carries the removal; V gets nothing but a tombstone) · ⭐ JOURNAL (a day event logged meanwhile: the journal
    publishes, its fan-out waits, V not fed — ⚠ its premise, "the journal published", is waited for by the real clock
    and read BEFORE the pull lands: a page's digest is real crypto, off the thread, and read after the landing the test
    passes on a busy machine with the fan-out's wait taken out) · CONTROL (the same edit after the landing feeds nobody removed) ·
    ⭐ RE-TOMBSTONE (the fold that dropped V queues V's revocation, sent by this device) · ⭐ SIGNER (a NIP-46 signer still
    reconnecting: nothing is published until the pull behind it lands) · ⭐ LANDS (a pull that fails still lands, the gate open
    again: the edit that waited goes with the next pull that sees the plan — it went out at once until the sharing piece) · ⭐ ONE REPAIR (the relays' plan behind: one publish of the merged
    plan, not two) · ⭐ EVERY WAY OUT (no signer to pull with, or a restore that throws: the pull is landed).
  - Changed: `mergeRecords.test.ts` + ⭐ STAMP (`nextJournalStamp`: one past every stamp it supersedes, never behind the
    clock).
  - Mutations (18, each an exact-once edit, red where named, the file restored and md5-checked; `plants.py`):
    `nextJournalStamp` the clock → STAMP · the edit, its own-reading stamp, the delete, the Undo, the month's write and
    the month's delete stamped by the clock → EDIT, OWN READING, DELETE, UNDO, SIGN-OFF, MONTH DELETE · the plan floor
    and the prefs floor off → PLAN, PREFS · the fan-out's wait off → JOURNAL · the plan publish's wait off → PLAN EDIT ·
    the fold's revocation off → RE-TOMBSTONE · the pull marked after the signer's restore → SIGNER · a failed pull never
    landed → LANDS · the repair also fired inside `syncNow`'s pull → ONE REPAIR · the pull not landed before `syncNow`'s
    own publishes → PLAN EDIT (it never returns) · the no-signer exit, and a restore's throw, leaving the pull marked →
    EVERY WAY OUT.
  - `src/lib/__tests__/rulesDiet.test.ts` — the budget 84 → 86 KiB, raised on purpose in this change (the test's own
    rule): "The sync's clocks" row needs the room — the rules are 86,437 bytes with it (85,976 before).

- **Batch 1 — when a host doesn't answer (BL96, 2026-12-27)** (spec `pbloc-spec-batch-1-v1` v1.0 with its §7; no store-version bump):
  - `src/hooks/__tests__/useMorphoRate.test.ts` (W0, group 1): ⭐ REST SHAPE (the app's own proxy with Morpho played by the test: a plain GET, no key,
    the answer passed on as it came; the 6-hour average alone is read) · ⭐ UNAVAILABLE (null, a string, NaN, a negative, another shape: null, never 0;
    and in the app: no rate, an error, the figure from before gone) · ⭐ OLD BUILD (the parser and the line of `main` before it, copied, on what the
    new proxy sends: "unavailable", never an average as "(live)") · ⭐ WINDOW SAID (the four screens' source: the constant's words, no "live" or "right
    now" near this rate, every "Use X%" through `cbNetApr`; and drawn, with a rate there: the exact words, the figure "Use X%" saves). Mutations: the
    "24h" key; null read as 0; the old answer's place filled by the proxy; one old "(live)" kept.
  - `src/lib/nostr/__tests__/viewerCopy.test.ts` (group 2 and §7; new — the real store and sync, nostr-tools' own pool on sockets in this process,
    real NIP-44 under invented keys): ⭐ NO SIGNAL KEEPS · ⭐ ONE SILENT KEEPS · ⭐ ALL SAID NONE WIPES (the device's own storage too) · ⭐ NO RELAY TO
    ASK · ⭐ REMOVED WIPES (from one relay, from all, on the live line; the copy from before it stays out, and it is an answer from then on, silence or
    not) · ⭐ CAN'T OPEN WIPES (another key's, no object, no plan, no JSON) · ⭐ AT ONE RELAY'S WORD (a removal acts before the ask ends, a copy
    doesn't) · ⭐ REMOVED, THEN PUT AWAY (A1) · ⭐ REMOVED, THEN OPENED AGAIN, ⭐ TOLD ELSEWHERE (before a sign-out, or in another page of the app) and ⭐
    ONE KEY'S REMOVAL (`bloc-viewer-removals`: neither key in the clear, held to nobody else) · ⭐ BACK AFTER A WIPE (that very copy, by its id, and
    not twice) · ⭐ NEVER OLDER · ⭐ OLDER ONE ALONE (A3) · ⭐ REFRESH IS TRUE (how the ask says it ended) · ⭐ LATE NONE (A2) · ⭐ ONLY WHOSE COPY IT IS
    (a locked key asks nothing and marks nothing; a person signed out, or another by then) · ⭐ NEVER SAVED (the mark) · ⭐ NEVER REJECTS (a full
    storage) · ⭐ A NEW LINE AFTER A SILENCE (a live line opened to nobody) · ⭐ GIVEN LONGER (a slow line). ⚠ The live line takes only what is a minute
    old at most: date its events by the test's clock, or the pool drops them and the check checks nothing.
  - `src/hooks/__tests__/useViewerSync.test.ts` (new; React's effects run by hand): ⭐ ASKS AGAIN — the ladder and its end (hidden, signed out, another
    owner), and what starts it (`online`; the mark set by the unlock page's ask or Refresh's).
  - `src/components/Viewer/__tests__/viewerAsk.test.tsx` (new): ⭐ WAITING SAYS WHY · ⭐ REFRESH IS TRUE, its button · ⭐ NOT "CONNECTED" (Settings' Sync
    status while nobody answers).
  - `viewerSync.test.ts`: ⭐ BOTH CHECKS (the order and whose copy it is, looked at again once a copy is open) · `askRelays.test.ts`: ⭐ WHAT IT HAD
    HEARD (handed over apart; events, copies and silent as they were) · ⭐ TOLD AS IT COMES (each event at once; never one that is forged or wasn't
    asked for) · ⭐ NOTHING LEFT OPEN (no socket of an ask outlives it, one still being reached neither). `wipeLocalPlanData.test.ts`:
    `bloc-viewer-removals` among the keys a wipe keeps.
  - `src/hooks/__tests__/useStrikeOutage.test.ts` (group 3; new — the app's own three Strike proxies asked with a NIP-98 request under an invented
    key, Strike played by the test; and the hook): ⭐ OUTAGE IS NOT "NO KEY".
  - `src/lib/__tests__/liveFeed.test.ts` (+2): ⭐ SILENT SOCKET · ⭐ CLOCK SET BACK (each of the feed's gaps on its own; the harness's clock can be set
    apart from its timers) · `useClock.test.ts` (+1): ⭐ DAY AFTER SLEEP · `useBtcHistory.test.ts` (+3): ⭐ NO ASK WHILE FRESH.
  - `e2e/sharing.spec.ts` (+1): ⭐ NO SIGNAL — the other phone's relay goes out of reach, the app is put away and taken up: the copy is still there,
    and Refresh says why nothing newer came; in reach again it asks by itself; removed while out of reach, it holds nothing once it hears. Red on the
    code before it at "her copy is still there". The dev server has no gates: the waiting page and a restart are the unit tests'.
  - **A replay, outside the repo** (6,000 random histories of one viewer on three relays — the owner's sends and removals, the app put away, taken up,
    started again, a slow line in one of six — each lived through by both builds on the app's own store, sync, hook and pool; judged from the wire and
    the screen alone, with 9 s for a removal to act and 24.5 s for a copy to show: an ask after a silence can take 23 s). Before / since: a removed
    viewer still shown figures once a relay had shown the removal 0 / 0, across a restart 151 / 0 (`bloc-viewer-removals`; without it more than
    before: a silence no longer wipes, and the ladder asks more); an authorized one left waiting though a relay with the copy had answered 5,556 / 0,
    or though one that has it was up and nothing asked 690 / 0; an older copy over a newer one 0 / 0, across a restart 143 / 177 — more, not less:
    nothing of a copy but the removal is remembered there, and where the old one stood the code before it mostly showed the waiting page.
  - `src/hooks/__tests__/reactByHand.ts` — no test: React's `useState`, `useEffect`, `useRef`, `useCallback` and `useSyncExternalStore` run by hand,
    for a hook tested without a DOM (`vi.mock('react', async (actual) => (await import('./reactByHand')).byHand(await actual()))`, then
    `mount(() => useThing())`).
  - `src/lib/__tests__/rulesDiet.test.ts` — the budget 86 → 90 KiB, raised on purpose in this change: it had 3 bytes left, and "What wipes a viewer's
    copy" is a rule (89,191 bytes with it).

When `BlocYearOneInputs` gains new required fields, add defaults (e.g. `btcGrowthRate: 0`) to any test fixtures.

---

