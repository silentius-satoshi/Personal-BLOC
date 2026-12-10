# Chapter 08 — The Playbook

*Part 2: Log (the journal) · The Personal ₿LOC Book*

The Playbook is where the two halves of the app meet on one screen. Part 1's engines produce a twelve-month projection; Part 2's journal produces the record of what actually happened. The Playbook shows both — and the design problem it solves is keeping them honest about which is which. A projection wearing reality's clothes is how people get surprised in December.

## Twelve months, one run

Underneath the Playbook is the plan of record (Chapter 04). One run starts from your position today — the Strike balance and collateral your readings recorded, the Coinbase balance accrued to today, your cold coins — and today's price, applies your six plan rules, and steps month by month to the end of the strategy year, flat at today's price. Each month of the run carries the draw, the buy, the repayments, the coin moves, Strike's interest, and where both loans stand at month-end.

The card is one card for one month, with each fact once: a status, "To do this month", and "After this month" (both loans, with Coinbase shown against its limit at that month's support). Behind a tap sit "Why this plan?" — the zone, then the same sentences the Almanac's Decision face prints for that month's actions — and, when Coinbase is over its limit, "To be within it today": the catch-up, as arithmetic on the run's own numbers. Under the card, one line previews next month's draw, buy and repayment. If the plan cannot pay every bill from income and the line, the card says how much would have to come from savings over the months left. Every sentence comes from the shared view modules — `planMonthView`, and the Decision face's own where the two say the same thing — and the card composes none of its own; a test reads the card's syntax tree to make sure.

A scrubber runs across the top — months one through twelve — and its track is the year at a glance: each plan month coloured by whether it ends within the limits. Where you park the scrubber decides which of three voices the card speaks.

## Three voices: projected, current, logged

**Later months are the plan.** Park the scrubber on Month 9 and the badge reads PROJECTED: "The plan for month 9", from the same run, with any buy marked "at today's price" because the run assumes no growth. Nothing you logged in Month 3 edits Month 9 directly. What happened reaches the future through your readings: the next run starts from the position they record.

**The current month operates.** Its badge reads CURRENT, and it is the only month with live controls. The card shows "To do this month" and the minimum's line — with a PAID, DUE or MISSED chip when you pay Strike's minimum from income, or the interest that rolls into the line when you don't. Below it, the Ledger shows once: if the month still awaits sign-off, a pointer says so — "Month N awaits sign-off in the Ledger", with what the Ledger holds so far — and opens it; once the month is signed off, a strip shows the month's ledger alone.

An honesty note about how the app got here, because the book documents the journey too. An earlier design computed a parallel "skip-adjusted reality" inside the Playbook itself — pay/skip pills, custom overrides, its own confirm sheet that wrote the month's entry. That made the Playbook a second writer of actuals, and two writers produced the inevitable bug report: *the amounts don't match.* The Logging Consolidation retired the whole apparatus. Today the Ledger is the sole writer of actuals and the sign-off is the sole confirmation; the Playbook renders and narrates, and its current-month reality is a read-only window onto the journal. One writer, one truth.

**Past months are the record.** Scrub back and the card reads the Ledger, never the plan: "What month 4 recorded", then where things stood at month-end, with a ✓ LOGGED badge once the month has an entry. The plan keeps no history for a month gone, so there is nothing to average against and nothing to annotate. The record simply stands. A logged month offers "View / edit this month".

## Edits beat the plan — not the assumptions

The rule that keeps this coherent: **an entry's figures are authoritative for that month, and neither touches the Settings assumptions.**

There are three layers of number in the app, and they never write each other. At the bottom, the Settings assumptions — the income and expense figures the plan runs from, and your six plan rules. In the middle, the plan's run — recomputed from the assumptions and today's position, never stored. On top, per-entry actuals — what the Ledger and the sign-off recorded for months that happened.

When you sign off a month, the sign-off details land on that month's entry: the expenses you actually paid, the minimum actually paid, the non-draw payment. Those figures are the month's record wherever it appears — but they are *effective for that entry only*. Logging more expenses than your assumption corrects the record; it does not silently rewrite the assumption and reshape your remaining year. The plan you agreed to stays the plan until you change it yourself, in Settings, on purpose.

The app will, however, tell you when reality and assumption have drifted apart. On THIS MONTH, a pure helper compares your last three logged months that record expenses, before the current one, against the assumption. Past five percent of drift it shows one line — "Monthly expenses: your last 3 logged months averaged …; your plan uses …" — with two buttons that say what they do: **Update plan to …** and **Keep …**. Keep it, and the line stays quiet until the average moves materially again. The choice is yours. The plan is a model of your stated intentions; the record is a log of your acts; and only you promote one into the other.

## No carry needed

An earlier design bridged the record and the projection with one number: signing off a month stamped its ending Strike balance as the next month's projection base. The plan of record does not need it. Every run starts from today's position, which your readings already anchor, so the record and the plan meet at the readings. The sign-off still writes that start balance, and nothing reads it any more. The field stays only so that older backups restore.

## Two places, one card

You meet the Playbook on THIS MONTH (Simple mode's Monthly view) and on full mode's Advisor tab. They are not siblings that might drift apart; they are the same component, `PlanMonthCard`, given one run by the same hook on each screen. Daily's plan card reads the same month 1, and the Almanac's Decision face builds its move and its plan through the same builder, so the face and the card cannot disagree. That is the one-engine principle from Chapter 01 doing its quiet work: if two screens ever showed different numbers for the same month, that would be a bug, not a perspective.

What the Playbook adds up to is a discipline the lender's dashboard does not offer: the future stays clearly labeled as a plan, the past stays clearly labeled as a record, and the readings you take are the only door between them. Planning software, not financial advice — the playbook models the year you described; living it is up to you.

---

## From the code

- **Files:** `src/components/SimpleMode/PlanMonthCard.tsx` (the card, the scrubber, the three voices, the sign-off pointer), `src/components/Almanac/planMonthView.ts` (every sentence the card shows: `planStatus`, `planMonthActions`, `planAfter`, `monthTrack`, `planSignoffLine`, `planNextMonthLine`, `planSavingsLine`, `planReanchorWords`, `loggedMonthRows`), `src/components/Almanac/usePlanMonth.ts` and `src/components/SimpleMode/usePlanCardInputs.ts` (one run per screen), `src/components/Almanac/planRun.ts` (the builder shared with the Decision face), `src/simulation/simpleModePlan.ts` (`minPaymentStatus`), `src/simulation/logUtils.ts` (`computeExpenseReanchor`), `src/components/Daily/DailyModeView.tsx` (the confirm handler and its inert start-balance stamp)
- **Numbers:** one run per screen, flat at today's price, months from the current one to 12 · expense prompt at > 5% drift over the last 3 logged months with expenses, before the current month · min-payment status PAID / DUE / MISSED / ROLLS, due day 1–28 (default 15) · badges CURRENT / PROJECTED / ✓ LOGGED / PAST
- **Tests:** `planMonthView.test.ts`, `planRun.test.ts`, `planRunWiring.test.ts` (the card composes no words of its own), `planYearWiring.test.ts` (the Advisor tab), `simpleModePlan.test.ts` (`minPaymentStatus`), `dailyModeStore.test.ts` (confirm + reopen-on-edit)

*Related chapters: 04 (the plan of record these months come from), 06 (the Ledger that owns the actuals), 07 (the sign-off that seals each month's record).*

<!-- DRAFT v0.1 — refreshed 2026-12 (the plan of record's card); Founder review -->
