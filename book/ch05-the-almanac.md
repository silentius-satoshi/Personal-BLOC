# Chapter 05 — The Almanac

*Part 1: Plan · The Personal ₿LOC Book*

Every bitcoiner carries two kinds of numbers in their head. The first kind is fact: your balance, your LTV, the price on the screen. The second kind is belief: where the power law says fair value sits, how long until the halving, where we are in the cycle. Both kinds are useful. Only one kind belongs anywhere near a liquidation calculation.

Personal ₿LOC keeps them in separate rooms. The beliefs live in the Almanac — a hub of model faces you can study, project with, and argue about. The facts live everywhere else. This chapter covers what the Almanac shows, and then the rule that matters more than any chart in it: how the wall between the two rooms is built.

## The power law

The oldest face in the Almanac is the power law: the observation that bitcoin's price, plotted against time since the genesis block, has tracked a straight line on log-log axes for its entire history. The model is one formula with three calibrations:

```
price = A × days^5.82        (days since 2009-01-03)

fair        A = 1.16e-17
support     A = 0.42e-17     (the floor)
resistance  A = 2.4e-17
```

Fair is the center of the historical channel. Support, the floor, is the line price has bounced off in every capitulation so far. Resistance is a calibration choice, and the code says so: cycle tops have decayed toward the trend every cycle, so a line parallel to fair cannot track them. It is set at about 2.07× fair, between the 2021 and 2025 tops. The earlier constant, 10^-16.12, was fitted to the 2017 tops and by now overstated the upside about threefold — the dangerous direction for a leverage tool, because an inflated upside makes a levered plan look safer than it is. The three A constants are deliberately independent — none is derived by scaling another — because they describe different edges of the same scatter.

What the power law gives you is a sense of *where you are in the channel*: near the floor, near fair, or stretched toward the ceiling. What it does not give you is a promise. Every one of those constants was fitted to the past; the model has no mechanism, only fit. The Almanac presents it as exactly that.

## The halving clock

The second face is not a model at all — it is arithmetic on the protocol. Every 210,000 blocks the subsidy halves. The fourth halving landed at block 840,000 in April 2024; the next comes at block 1,050,000, estimated around April 2028. The clock computes the current epoch, the blocks remaining, and the fraction complete from the block height alone — one source (`epochProgress`) drives the dial's hand, its arc, and its percentage, so the face cannot disagree with itself.

The Almanac opens on a grid of its faces, and the two clocks share one face, Clocks, behind a Halving · Cycle switch. That face opens on the Halving Clock, and its restraint is deliberate: the hero number is a day count, not a ticking seconds counter, because a countdown estimated from a 600-second block target does not deserve second-level precision. Honest instruments display honest resolution. The date is always marked as an estimate; the block number is the truth.

The halving math generalizes: when block 1,050,000 arrives, the fifth epoch derives with no code change. That is the difference between arithmetic and a story.

## The cycle dial

The third face is a story, and it says so. The cycle dial encodes one idealized premise: from the ATH of Monday, 6 October 2025, price falls to a low 364 days later, rises to the next high 1,064 days after that, and repeats. Both intervals are multiples of seven, so every projected turn lands on a Monday — a wink at the pattern's own tidiness. The projection runs fourteen turns, out to roughly 2050.

The dial is captioned in the app with the phrase that governs it: **a pattern, not a forecast.** And the interface enforces the epistemology. The halving face — the arithmetic — is the confident default. The cycle clock is opt-in; its markers render ghosted on the halving clock and only render solid when you deliberately switch to it. The one countdown in the app that ticks by the second lives on the cycle clock, counting to a *projected* low, and it carries a permanent "idealized cadence" tag explaining why it should not be believed. The app is most precise about the number it trusts least, and it labels the irony.

Unlike the halving math, the cycle projection is fixed-anchored: it is bolted to one specific ATH and does not generalize. If the pattern breaks — and patterns break — the dial does not adapt. It is a museum piece of a premise, on display, dated.

## The wall

Here is the doctrine, and it is the real subject of this chapter: **no belief can make a risk number look better.** Not as a default, not as a hint, not as a fallback. The power law cannot soften a liquidation price. The cycle dial cannot postpone a crash-day step. No screen in the app will ever tell you that your position is safe *because the floor model says the price can't go lower*.

The wall has one door, and it opens on purpose. Since the plan of record (Chapter 04), the power law's support line is the stress price every plan limit is measured against. Measuring at support rather than today's price makes a limit *stricter* whenever the price sits above the floor, which is where it has always been. The same figure reaches two more places, each only to add caution: the Safety Dashboard's line for Coinbase at support, which can turn amber ("Watch") but never red, and the Emergency Console, which reads support to choose the order of its steps and labels it a historical regression, not a guarantee. The liquidation price, every LTV, the crash lens and the emergency ladder never read it. The cycle dial reaches none of them.

This is not a style guideline. It is the import graph. `powerLaw.ts` and `cycleModel.ts` import nothing at all. The risk modules — `safetyView`, `emergencyModel`, `crashPlaybook`, `supportPolicy` — import neither of them. Where support is needed, a screen asks the power law for one number and hands it in. The support policy has never heard of the power law: it receives a plain number. The `emergencyModel` behind the emergency console is clock-free and cycle-free by construction: it cannot ask what time it is, let alone where the cycle says we are. For the safety view, the Scenario face's diff and the console's view, tests read the import lines and fail if a belief appears in them; for the engine modules, the import graph itself is the record, and a reviewer can grep it.

Why so absolute? Because the failure mode is seductive. Every leveraged bitcoiner who has been liquidated had a model that said it couldn't happen. The floor has held *so far* is a statement about the past wearing the grammar of the future. An emergency console that discounted an 80% crash because the power-law floor sits at 60% down would be an emergency console that fails exactly when emergencies happen — at the edge of the historical distribution. So the crash lens multiplies the price by 0.2 without consulting the floor, and the emergency ladder fires on your actual LTV without asking the dial for permission.

The Almanac is not lesser for living behind the wall. Models are genuinely useful for the *planning* imagination — the Decision face, which runs your plan on the price path you pick, is one honest use, clearly labeled as a path among paths. The Almanac is where conviction lives. The dashboard is where consequences live. The wall is the app knowing the difference.

---

## From the code

- **Files:** `src/simulation/powerLaw.ts` (`supportToday` — the one number handed across), `src/simulation/cycleModel.ts`, `src/components/Almanac/ClocksFace.tsx` (the Halving · Cycle switch), `src/components/Almanac/CycleDial.tsx`, `src/components/Almanac/HalvingClock.tsx`, `src/components/Almanac/CycleClock.tsx`, `src/simulation/emergencyModel.ts` and `src/simulation/safetyView.ts` (walled consumers that never import either)
- **Numbers:** power law `A × days^5.82`, fair A = 1.16e-17, support (floor) A = 0.42e-17, resistance A = 2.4e-17 (≈ 2.07× fair; was 10^-16.12), genesis 2009-01-03 · halving interval 210,000 blocks; H4 at block 840,000 (Apr 2024); next at block 1,050,000 (~Apr 2028) · cycle: anchor Mon 6 Oct 2025 ATH, high→low 364 days, low→high 1,064 days, 14 turns, every turn a Monday
- **Tests:** `cycleModel.test.ts` (epoch rollover, fraction single-source, the Monday premise), `safetyAtSupport.test.ts` (`safetyView` and `scenarioDiff` import no belief; Safety's support is `supportToday`), `crashPlaybookView.test.ts` (the console's view imports nothing from `powerLaw`, `cyclePath` or `cycleModel`)

*Related chapters: ch04 (support, the plan of record's stress price — the one sanctioned crossing), ch09 (the risk numbers the wall protects), ch10 (the emergency console that cannot see the floor).*

<!-- DRAFT v0.1 — refreshed 2026-12 (resistance, the Clocks face, the wall's one door); Founder review -->
