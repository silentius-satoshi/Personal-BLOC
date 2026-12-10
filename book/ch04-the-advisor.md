# Chapter 04 — The Plan of Record

*Part 1: Plan · The Personal ₿LOC Book*

> **Rewritten since the first draft.** The first draft of this chapter described the Advisor engine: four priority tiers read off the Coinbase LTV, a "monthly" and an "LTV-triggered" strategy, a rotate-back band, and a four-scenario Outlook. The plan of record (2026-10-19) replaced all of it, and `runAdvisor` left the code in 5e. The Advisor *tab* is still there. This chapter describes the plan it shows now.

The Smart BLOC method of Chapter 03 manages one loan. Real positions are often two: a Strike BLOC, and a Coinbase loan (Morpho underneath) with a much harder edge. Morpho liquidates at 86% LTV instantly, with no margin call, no grace, and a penalty of roughly 4.4%. The plan of record is the engine that plans a year across both loans, plus the coins you hold in cold storage, so that edge stays far away.

Every month the plan answers the same questions: what to borrow, what to buy, what to repay, and where the coins should sit.

## One price for every limit: support

The engines before the plan of record measured every safety rule at *today's* price. That sounds natural, and it is backwards: as the price rose, every limit loosened, so the engine borrowed the most at the top.

The plan of record measures every limit at one stress price instead: **support**, the power law's floor (Chapter 05), the line every recorded cycle low has sat on. Each loan is sized so that it would sit exactly at its limit if the price fell to support today. That ceiling does not rise with the price.

Two limits, both yours to set:

- **Coinbase limit at support** — 45% by default (you can set 40–70%). Coinbase's debt may be at most 45% of what its collateral would be worth at support.
- **Strike limit at support** — 50% by default (30–60%).

Put 45% next to Morpho's 86%. A Coinbase loan sitting exactly at its limit only reaches liquidation if the price falls roughly 48% *below support* (0.45 ÷ 0.86 ≈ 0.52). The plan's limit is designed to run out long before the lender's begins.

If a loan is over its limit at support, the month's first job is to repay exactly the excess, Coinbase before Strike: Coinbase liquidates instantly, while Strike gives you a cure window.

## The zones

Where the price sits against support decides what the month does. The app writes it as a multiple, "1.50× support":

| Price against support | Zone | What the plan does |
|---|---|---|
| below 1× | Paused — below support | No new debt and no routine coin moves; spare income buys. |
| 1× up to 2.0× | Buy with the line | Borrows, within both limits, to buy bitcoin; spare income buys too. |
| above 2.0×, up to 3.0× | Hold — no new debt | Borrows nothing new; spare income buys. |
| above 3.0× | Pay down | Spare income repays Strike, then Coinbase, down to zero; what is left buys. |

The 2.0× and 3.0× edges are settings too ("Buy with the line up to", "Pay down above"). There is no latch on the zones: the hold band between them is the hysteresis, so a price that wobbles around one edge cannot make the plan flip between buying and repaying.

One state sits above the zones: the **breaker**. Two month-ends in a row more than 10% below support, and the plan reads "Model broken — decide again". It takes on no new debt, refinances nothing and makes no routine coin moves; spare income pays down first, then buys. The plan does not decide again on your behalf until six month-ends in a row are back at or above support.

## Where the coins sit

Each month the plan also places the collateral, and the Decision face's card (below) calls this the month's move:

- **Strike** keeps what its *full* credit line would need at support. Its surplus moves to Coinbase at month-end, subject to Strike's own rules, including the 60-day hold after any deposit.
- **Coinbase** keeps what its debt needs at support, plus the **borrowing room kept**: 12 months of expenses by default (0–48). The room is kept as collateral, never as unpaid debt.
- The rest goes to **cold storage**.

These are the routine moves. Below support, the crash defense (Chapter 10) is a separate step with its own rules.

In the buy zone, Strike acts as a conduit rather than a store. It draws only what Coinbase can take back at the next refinance, so its unused line stays a reservoir that the crash defense can draw on if the price breaks below support (Chapter 10).

One more setting, the **cash reserve** (0 months by default, up to 12), is money set aside in months of expenses. It pays bills that income and the line cannot, then a Strike cure. It is never refilled.

## The minimum payment: income or roll

Strike bills a monthly minimum, the accrued interest, and you choose how the plan meets it:

- **Roll** (the default): the interest capitalizes onto the balance. Nothing is paid, and the loan compounds.
- **Income:** the minimum is paid from income after the bills and before any buy or repayment. If income runs short, only the unpaid part capitalizes, and the card says so rather than pretending it was paid.

## Your goal, if you set one

You can give the plan a goal in net coins: your bitcoin less what you owe, counted in ₿. Below the goal, nothing changes. At the goal, the plan borrows nothing and buys nothing, and spare income repays the loans. Once both loans are repaid it holds, and the spare income stays with you. With no goal set, every screen reads exactly as it would without the feature.

## Where you meet the plan

**The Monthly Playbook card** shows this month's plan, one card and one month, with each fact once. You find it on THIS MONTH (the Monthly view) and on full mode's Advisor tab, and Daily's plan card reads the same month. Chapter 08 walks through it.

The run behind the card starts from your position today: the Strike balance and collateral from your readings, the Coinbase balance accrued to today, your cold coins, and today's price. It then runs the year **flat at today's price**. The plan you operate from never assumes growth.

**The Advisor tab** now shows a progress bar and the position cards, then that same card, then the month log with the plan's figures for the months still ahead, then a link. Its sidebar lists the plan's six rules where the old priority tiers used to stand.

**The year on other prices** lives in the Almanac. Under the card, "Your plan on other price paths — the Almanac's Decision face" opens the Decision face: this month's move, then the plan it starts, on a price path you pick from six, with the support floor as the default. That is where assumptions about the future belong, kept away from the card you act on.

## One editor

The six settings live in one place: **Settings → Your plan**, with "Back to the defaults (C1)" to undo your changes. They are part of your synced plan. The Almanac's faces let you try what-ifs on them, and a what-if never writes to your plan.

## What remains of the Advisor

The Coinbase page in Settings still holds the crash-day **trigger and target** (75% and 65% by default). They drive the Emergency Console (Chapter 10), not the monthly plan. The old rotate-back threshold, payment strategy, monthly payment and the Pay/Skip toggles no longer do anything. Their keys stay in the data only so that an older backup still restores.

*Planning software, not financial advice. Bitcoin-collateralized borrowing carries liquidation risk — model it before you live it.*

---

## From the code

- **Files:** `src/simulation/supportPolicy.ts` (zones, the limits at support, the breaker, the two keeps), `src/simulation/cyclingSim.ts` (the month, in order), `src/simulation/placement.ts` (the month's move), `src/lib/planPolicy.ts` (the six settings, their defaults and ranges), `src/components/Almanac/planRun.ts` (one builder for the Decision face and the card), `src/components/Almanac/usePlanMonth.ts` (the run from today's position), `src/components/SimpleMode/PlanMonthCard.tsx`, `src/components/Advisor/AdvisorMain.tsx`, `src/components/Settings/YourPlanSection.tsx`, `src/simulation/runAdvisor.ts` (now only the strategy-month and NDP helpers)
- **Numbers:** Coinbase limit at support 45% (40–70) · Strike limit at support 50% (30–60) · buy with the line up to 2.0× support (1.0–2.5) · pay down above 3.0× (1.5–5.0) · borrowing room kept 12 months (0–48) · cash reserve 0 months (0–12) · breaker: 2 month-ends below 0.9 × support, re-arms after 6 at or above · Strike's hold 60 days · minimum `'income' | 'roll'`, default roll · crash-day trigger / target 75 / 65 · Morpho LLTV 86%, instant, ~4.4% penalty
- **Tests:** `supportPolicy.test.ts`, `placement.test.ts`, `planPolicy.test.ts`, `planRun.test.ts`, `planRunWiring.test.ts`, `planMonthView.test.ts`, `planYearWiring.test.ts`

*Related chapters: ch03 (the one-loan method), ch05 (support, and the wall it crosses on purpose), ch08 (the Monthly Playbook card), ch10 (the crash-day trigger and the console).*

<!-- DRAFT v0.2 — rewritten for the plan of record; Founder review -->
