# The tabs and screens — reference

<!-- Moved word for word from CLAUDE.md (BL21). This is the only copy: edit it here. -->

## Tab Architecture (`AppShell.tsx`)

```typescript
const ALL_TABS_META = [
  { key: 'living',    fullLabel: 'Living on Bitcoin', shortLabel: 'LO₿'      },
  { key: 'bloc',      fullLabel: 'Smart BLOC',        shortLabel: '₿LOC'     },
  { key: 'powerlaw',  fullLabel: 'Power Law',         shortLabel: 'Power Law' },
  { key: 'converter', fullLabel: 'Sats',              shortLabel: '丰'        },
  { key: 'mining',    fullLabel: 'Miners',            shortLabel: 'Miners'    },
  { key: 'coinbase',  fullLabel: 'CB Loan',           shortLabel: 'CB'        },
  { key: 'liqsim',   fullLabel: 'Emergency',         shortLabel: 'Emerg'    },   // the Emergency Console (D3, Run 4); key kept for saved layouts
  { key: 'almanac',  fullLabel: 'Almanac',            shortLabel: 'Almanac'  },
  { key: 'advisor',  fullLabel: 'Advisor',            shortLabel: 'Adv'      },
];
```

Visible tabs = `tabOrder` ordered → filtered by `hiddenTabs`. Tab bar uses `DndContext` + `SortableContext` (horizontal, 5px activation threshold). Settings page uses vertical sortable with ⠿ handles. New keys not in `tabOrder` auto-append to end.

**`SettingsMain.tsx` has its own local `ALL_TABS` constant** — must be kept in sync with `ALL_TABS_META` when adding new tabs. (The plan of record's Run 4 relabelled the `liqsim` tab "Emergency" in both.)

---

## Smart BLOC Sidebar (`InputsPanel.tsx`)

Flex-column panel with two sections:
- **`.scrollArea`** — scrollable inputs (income, expenses, BTC price, credit line, collateral, APR)
- **`.recommendations`** — sticky bottom panel:
  - Your plan's suggested line (the plan of record's Run 4): `suggestedLineUsd` (placement — THE MOVE's figure) on the plan's Coinbase leg (`planCbLoanBalanceOf` / `planCbCollateralOf`, accrued with `accruedCbBalance`) at `btcPrice`, and under it `decisionView`'s `suggestedLineWords` — one copy with THE MOVE's line. Green ✓ when the credit line already covers it, orange ↑ otherwise. It replaced "Recommended min credit line" (`Math.ceil(peakBalance × 1.10 / 500) × 500`, `peakBalance` the max of uncapped `runBlocYearOne` rows at a typed 0.15 ceiling).
  - Break-even draw: `income / (1 + blocApr/100/12)`. Green ✓ when `expenses ≤ breakEven`.

Collateral input reads `getCollateralForTier(activeTier, expenses, btcPrice, sandboxBtc)` where
`sandboxBtc = sandboxCollateralBtc ?? getCurrentBtcHeld()` — the Smart BLOC tab is a SANDBOX
(what-if collateral, in-memory, no write-back; see Dated Collateral Model). Editing auto-switches to
Custom tier. `advisorActualBtcHeld` is the month-0 BASELINE only (formerly `customCollateral`,
removed in store v6); the real position is edited in Settings/Advisor via their Strike collateral fields, whose
Save logs a balance reading (`emitBalanceReading({ strikeCollateral })`; v20, BL35 — of the coins alone: the balance it carries along keeps its
date, Batch 3).

**`SettingsDropdown` retired** (the header's gear-icon mini-panel, a pre-Settings-era relic duplicating
the BLOC APR field) — BLOC APR editing is now single-homed in Settings → Strike Strategy.

---

## CB Loan Tab (`CoinbaseLoanMain.tsx`, `CoinbaseLoanSidebar.tsx`) — its balance and its liquidation price (Batch 3)

- **LOAN BALANCE starts from what is owed today, its interest in** (`cbLoanCards.ts`'s `cbFieldStart`), with "As of Dec 3, with
  interest since." under it (`cbBalanceAsOfLine`). ⚠ One read or typed today starts as it was put in: the screens count its first day
  from the start (`accruedCbBalance`), so a field that did too would change what was just typed, and a second Save that day would add the
  same interest again. Settings › Coinbase Loan's "Loan balance" and the Safety card's Coinbase box start the same way.
- **The liquidation price is not a field.** Where one was, here and in Settings, one line says it: "Liquidation price ~$58,140, worked out
  from your balance and coins." (`cbLiqPriceLine`, on `cbSeizurePrice`; none with nothing to seize.)
- The AUTO-LIQ PRICE and DROP TO LIQ cards (`cbLiqCards`) and the liquidation maths below them (`LiquidationModeler`) run on that one
  debt. Pins: `workedOut.test.tsx` (WORKED OUT, CB-FIELDS), `cbLoanCards.test.ts`, `e2e/numberField.spec.ts` (COINBASE).
- **The price it stands on is the saved one (Batch 1b).** It says its time once that is more than 15 minutes old (`ui/SavedPriceAge`, under
  the price; the Advisor tab and THIS MONTH the same); its badge is full mode's one (`ui/PriceBadge`). SAFE / FAIR / POOR is judged at the
  lower of that price and the levels' own (`useTabLevelPrice`), so it never says "Safe" under its own crash-day banner; where BTC is just
  back above the trigger the banner says so (`crash.md`). Pins: `onePrice.test.tsx` (THE TABS' WORD, ONE CRASH DAY).

---

## Month-by-Month Breakdown

### `runBlocYearOne.ts`
```typescript
interface BlocYearOneInputs {
  collateralBtc: number; btcPrice: number; income: number; expenses: number;
  apr: number; ltvCeiling: number; creditLine: number; btcGrowthRate: number;
}
interface BlocMonthRow {
  month: number; phase: 1|2|3|4; creditExceeded: boolean;
  availableCredit: number; btcPriceThisMonth: number;
  // ...balance, ltv, paydown, btcBought, incomeTowardBtc
}
```

**Phase classification (strict priority):**
1. `creditExceeded === true` → Phase 4 (red) — credit maxed, cover expenses from fiat
2. `paydown > 0 && !firstPaydownSeen` → Phase 2 (amber) — first paydown
3. `paydown > 0` → Phase 3 (blue) — subsequent paydown
4. Otherwise → Phase 1 (green) — full BTC buying

**Draw algorithm:** `actualDraw = min(expenses, max(0, creditLine - balance))` → `balance += draw` → interest → LTV paydown → BTC buying.

**BTC growth:** `btcPriceThisMonth = btcPrice × (1 + btcGrowthRate)^((month-1)/12)`

**Recommended credit line:** run with `creditLine: Infinity` → `peakBalance × 1.10` rounded up to $500. (InputsPanel's "Recommended min" until the plan of record's Run 4; no screen shows it now — the sidebar shows the plan's suggested line.)

### Growth Scenario Toggle (local state)
Bear (−30%) / Flat (0%) / Power Law (dynamic) / Bull (+80%)
Power Law rate: `Math.pow((daysNow + 365.25) / daysNow, PL_B) - 1` ≈ 33% currently.

---

## Mining Tab

Per-device: `soloMining`, `poolName` (cosmetic), `poolFee` (EV math). No hardcoded pool names.
- Electricity = fiat overhead, never deducted from sats
- `data-no-toggle` on sliders/toggles prevents card click-to-enable
- Strategy cards = fixed presets patching `soloMining`, independent of per-device state
- `MiningOddsBar` reads devices from store directly
- `fmtMining` sats math inlined in `format.ts`
- Projection scrubber in `MiningProjectionTable`, not sidebar

---

