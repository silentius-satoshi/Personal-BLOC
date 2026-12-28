# The household budget — reference (the skeleton)

The owner keeps a household's bills, cards and spending in a private planner outside this app, and tries it for January 2027. The
skeleton is its place in Personal ₿LOC, ready before that trial ends (spec `pbloc-spec-budget-skeleton-v1`): the shapes, the maths, a
reader for the planner's backup file, and a page that draws them. **It keeps nothing and takes no entry.**

## What is there

- `src/lib/budget/types.ts` — the shapes. Lists set up once (people, bills, money in, cards and loans, categories, IOUs); a month
  is made from them; each payment and purchase is one entry. Whole cents (`Cents`), never a float.
- `src/lib/budget/rules.ts` — the maths, pure: a month's lines and what is left (`rowsOf`, `monthFacts`), spending (`spendFacts`), what a card
  owes now (`owedOn`), the year (`yearFacts`), and `loanFigures`: paid onto the loan, borrowed to pay bills, bitcoin bought. ⚠ They
  are shown. Nothing writes them into the journal or the month's log; the owner logs them. A second writer of a month's totals is what
  Logging Consolidation retired.
- `src/lib/budget/readPlanner.ts` — the planner's backup, read whole or refused in words. Household names come from the file. ⚠ It takes what
  the page draws. The planner's cash on hand, leftover order, last year's months and coin amounts are passed over: before a budget is kept, the
  reader takes them too, or moving in would lose them.
- `src/components/Budget/` — `BudgetPage` (Month, Calendar, Spend, Debts, Year) and its words (`budgetView.ts`).
- The way in: Settings › Budget, for the owner, in Developer mode alone (five taps on About's build line).

## The walls (`budgetPage.test.tsx`)

- **Apart:** the budget imports nothing of the store, the sync, the backup or the plan, and only `SettingsMain` imports it. So it can be in no
  plan event, journal page, viewer's copy, backup or diagnostic, and it needs no store-version bump.
- **Nothing kept:** no storage, no network, no log. The budget is `BudgetPage`'s own state; leaving the page drops it.
- **This repo is public:** no real bill, name or figure, in code or tests. The planner itself never comes in here.

## Not there, on purpose — each is decided before the page takes its first entry

- **Where it is kept.** On this device it would be plaintext, as plan data is until Phase 5. If it is synced: a channel of its own, encrypted to
  the owner's key, pages under the 40,960-byte limit, a look at the relays before each send; never the plan log, never a viewer. Forgetting
  the identity (`wipeLocalPlanData`) must then wipe it too.
- **A backup of its own, and Restore's rule for it.**
- **Entry forms, making a month, Undo; the planner's cash plan from payday to payday; its Home Screen widget.**
- **Its place:** a page of the header or a row in Settings.
