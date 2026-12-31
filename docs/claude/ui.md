# Formatting, inputs, tokens, motion, chart zoom, mobile — reference

<!-- Moved word for word from CLAUDE.md (BL21). This is the only copy: edit it here. -->

## Dollar Formatting

```typescript
// Shared — exact, no sign
const WHOLE = new Intl.NumberFormat(undefined);   // built once — toLocaleString()'s output, byte for byte (Sweep 2b, F1)
export const fmtUSD = (n) => '$' + WHOLE.format(Math.round(Math.abs(n)));

// SummaryBar LOCAL — sign-preserving (NEVER replace with shared fmtUSD)
function fmtUSD(n) { return (n < 0 ? '-' : '') + '$' + Math.round(Math.abs(n)).toLocaleString(); }

// Chart Y-axis — abbreviated (exact causes label overlap)
(v) => v >= 1e6 ? '$' + (v/1e6).toFixed(1) + 'M' : v >= 1000 ? '$' + Math.round(v/1000) + 'k' : '$' + v

// THIS MONTH, Daily and Daily's sheets — to the cent, through ONE cached formatter (the plan of record's Run 2.1, BL19)
const USD_CENTS = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtUSDCents = (n) => '$' + USD_CENTS.format(Math.abs(n));

// A dollar VALUE kept to the cent — for a figure that seeds what gets stored (sign-off seeds, the minimum's estimate)
export const toCents = (n) => (Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0);
```

Which screen prints through which formatter: § Critical Constraints ("THIS MONTH, Daily and Daily's sheets print dollars
to the cent").

**Percents that carry a promise go through their one formatter** (`utils/format.ts`): a loan level through `fmtLtvPct`
(an infinite one is "∞", never "Infinity%"), and a "buffer" — the room to a liquidation price as the Engine and the
Safety card's Coinbase and Strike lines say it — through `fmtBufferPct`: "41.86% buffer", two decimals (BL71; one
until then), rounded DOWN, so it never shows more room than there is (BL64). Every other sentence for that distance
keeps its own rule — F11's "N% below today" first among them; `rules-in-full.md`'s buffer row lists each, and
moving one is the owner's call.

**The price that ticks is ONE price (BL71).** The price chart's headline — on the Dashboard, on THIS MONTH and Daily
and on a viewer's home, in whole dollars everywhere (BL72, the owner's look of 2026-12-09: the Journal's to the cent no
more, "to conform to the other btc price ticker") — is the Engine's price, figure for figure: `PriceChart.module.css`'s
`.price` carries `EngineFace.module.css`'s `.tkPrice` declarations (24px, 32px on a phone, bold, -0.02em, 1.15; the
Engine's typeface, `ENGINE_FONT`; tabular digits), counts to each new figure through `useCountTo`, and flashes the way
it moved through `hooks/useTickFlash.ts` — the page's own green or red at once, eased back over 0.6 s, for
`FLASH_MS` (650 ms) — never under reduced motion. The Engine's price bar flashes through the same hook. The Dashboard's
is drawn bigger (BL72 — `hero`, `.price.hero`: 40px on a phone and a computer, "there is more space above it", as
Strike's is); the Journal's stays the Engine's.

**Loan figures ride the price above them (BL72; Batch 1b).** The Dashboard's figures — the pill, the three gauges, the
venue and ownership bars, the goal tile — and the Journal's Safety card (its bars, "% used", the cushion lines and their
buffer) are drawn at the Engine's price — "% used" and the "Strike BLOC credit" gauge among them since BL73, which counts
the balance against what Strike lets you borrow at that price (`creditUsedOf`: the larger of the line's share and the LTV
over 50%), the limit the "$X of $Y" beside it names; under BL72 alone they were the line's share, with no price in
them. Which price that is, and what is said of it: § One price on a screen, and its age. It is read through
`hooks/useShownPrice.ts`, so the figures move
each second while a LIVE strip or the Engine holds the per-second channel, every 5 s otherwise; the hook asks for no
channel, and in manual mode draws nothing again (the typed price stands). On the Dashboard they are a component of their own
(`HomeFigures`), so a price re-renders them and the chart, never the screen or its header; the Safety card re-renders
itself once a price, never the screen under it (`e2e/livePrice.spec.ts` FIGURES FRAME). Daily's trio reads it for its
"Avail credit" (`TrioAvailCredit`, a component of its own), so it agrees to the cent with the card's "… · $X available"
beside it — on the saved price the two parted whenever Strike's line was bound by its collateral (v1.1, from Claude
Code's plan of v1.0). Settings → Your plan's GOAL
line reads the tile's one reading (`useNetCoinsToday`), so it moves with them; its field keeps what is typed. `useViewerSafety` hands the
shown price to `computeViewerSafety` as both its price and its inputs' — the trusted path reads its inputs' price, the
safe one scales by the one handed in. The plan's figures never read it: THIS MONTH, the Almanac's faces and the Engine's
month stay on the saved price — and so does Daily's plan card, which says the price it runs at ("BTC $100,000.00"). Its
crash day is the Safety card's since Batch 1b. Full mode's tabs on a computer keep their figures on the saved price
(BL64); their badge says the one state's word, and the Mining tab alone still reads the slow snapshot (`useBtcPrice`).

*The chart flashes from one live price to the next, and for nothing else (v1.1).* Its figure is the feed's only while the
price is live (`isTick`: since Batch 1b the state's own kind); any other — a last price that isn't live, a history's last
close where none was ever heard, the "BTC" placeholder — is "no figure" to the flash (`null`). So a price that comes back
counts to its new figure and never flashes, and neither does a range tapped (v1.0 flashed at each:
`e2e/liveChart.spec.ts` TICKS ONLY). *A flash under way ends on any
run of the effect that starts none* (`tickFlashOf`, pure; the effect sets its answer every run): the cleanup has
already cleared the flash's timer, so a run that returned first would leave the colour standing — v1.0 did, when the
figure went: a range with no history yet, tapped mid-flash, kept the price green until the next one (FLASH ENDS).
⚠ A second flash written in a component, or the chart's price restyled alone, turns `priceChart.test.ts` ONE PRICE
red; `e2e/liveChart.spec.ts` PRICE reads both prices' computed type in a browser — which is how the Engine's phone
size (a media rule) was found.

---

## One price on a screen, and its age (Batch 1b — BL103)

Until this batch the big price and the loan figures under it could be two prices, and an old one could be called "live":
every screen kept its own clock for the word (5 minutes), and past it the figures went back to the SAVED price, which could
be older still. Now there is one state, and what is drawn and what is said beside it both come from it.

- **The state** — `lib/shownPrice.ts` (pure: `PriceState`, `priceStateOf`), put together from the feed and the store in
  `lib/appPrice.ts`, read through `hooks/useShownPrice.ts`. Four kinds: **live** · **heard** (at its own time) · **typed** ·
  **none**. It is the newest price this device knows, the last one heard or the one saved, so the figures never step back
  to an older one. It carries the price, when it was the market's (`at`; null for a typed one) and the price the levels are
  judged at (`level`). `appPrice.market` is the same state as if none were typed: the big price's.
- **Who stands on it** — the Dashboard, the Journal's Safety card and trio, the Engine and Macro, a viewer's home, Settings'
  goal line; the market's alone: the big price, the Power Law tab's tile and dot. **Who doesn't** — the plan (THIS MONTH's
  run, the Almanac's faces, the Engine's month), Emergency and full mode's figures: the saved `btcPrice`, a minute behind
  while the app is open. Once that is over 15 minutes old (`OLD_PRICE_MS`) they say its time: THIS MONTH, the CB Loan and
  Advisor tabs through `ui/SavedPriceAge`, Emergency on its banner.
- **"live" is the feed's word** (`LiveTick.live`): Coinbase's own price, no more than 60 s old (`LIVE_MS`). `watchLive`
  ends it once, for every screen: it looks once a second, and at every sign of being shown, since a phone's sleep stops a
  timer and never the clock. ⚠ No screen keeps a clock for the word, and none compares an age to say it.
- **Coinbase answers neither way** (a VPN it refuses, a network that blocks exchanges): the app's own site is asked, once a
  minute (`HOST_MS`), for its newest minute close (`hostClose`, `hooks/useBtcHistory.ts`: the last hour's candles, kept in
  the chart's own cache). It counts only if it is newer than the last price heard or saved, keeps its own time, and is
  never "live". A question to Coinbase that hangs is given up after 5 s; its socket, after three silent tries, is tried
  every five minutes. While Coinbase answers, the site is never asked for a price.
- **A wild price waits** (`admit`): more than 10% (`WILD_MOVE`) from the last — the first of a session, from the one saved —
  it is held until another agrees, from the other source or a second on. Never shown, never saved. The site's last close
  counts where the one before it agrees; where they don't, the one of the two that agrees with the close before them, the
  newer if both do; else nothing that minute.
- **The levels have a price of their own** (`levelAfter`): down with the price at once, up again only on a rise of 1.5%
  (`CLEAR_RISE`, half a point of LTV at 35%). Safe · Fair · Poor, the verdict, the Engine's lamps and a crash day are judged
  at it; every figure and every bar at the price itself. So a level doesn't flip with each price at its line, two screens
  can't say two things, and none is ever safer than its price. CB Loan and the Advisor stand on the saved price: they judge
  at the lower of the two (`useTabLevelPrice`). `deriveSafetyView` works the levels' LTVs out at `levelPrice` by the crash
  day's own division, so an exact tie is one answer (engines.md).
- **A crash day is one question** — `crashDayNow()` (`Tools/crashDayNow.ts`), at the levels' price: `crash.md`.
- **The words**, few: where nothing is wrong, nothing is added but "live". Under the big price, the day's change; not live,
  "as of 2:05 PM" in its place, the day too when it isn't today ("as of Dec 29, 2:05 PM"). Beside the Dashboard's status the
  short form (`priceWordShort`): "live", else "2:05 PM", "Dec 29" or "typed", on one line at 320 px, with the full words for
  a screen reader. The Journal's card doesn't say it again. On a phone (under 600 px) the word under the big price keeps a
  line of its own whatever it says; wider, it shares the price's line, where the longest has room. So nothing on the page
  moves as "live" ends.
- **A typed price** — the loans stand on it, the big price stays the market's, and one line says so (`ui/PriceNote`): "Loan
  figures use your own price, $80,000. Use the live price". Settings' goal line, where no price stands, says "price typed"
  (an old one, "price as of …"). That button and full mode's badges (`ui/PriceBadge`: LIVE only
  while live; "Not live" and "Manual" in amber) are one tap, `followLive` (`lib/appPrice.ts`): the mode back to live, the
  last price heard saved WITH ITS OWN TIME. ⚠ `setBtcPrice(price, at)` — a price keeps its own time; a typed one's is never
  read as a price heard (`savedPrice` in `lib/liveBtc.ts` and `appPrice` both give null while one is typed).
- **None ever heard** — a new plan's `btcPrice` is a sample (`btcPriceUpdatedAt` null). No loan figure and no level is drawn
  from it: "No Bitcoin price yet. Your loan levels need one, and show as soon as it comes." (`PriceNote`); the Engine draws
  its machine and says "No price yet: this is an example"; the screens on the saved price say the same in a few words
  (`EXAMPLE_PRICE`). A viewer: viewer.md.

Limits, named: coming back to the app the word can read "as of …" for up to a second; after a phone's sleep that nothing
announces, "live" can stand for as long. After weeks away the first price waits for a second
(10 s with the socket blocked) if BTC has moved more than 10%. Two devices can differ for a while at a line: each holds its
levels from the lowest price it heard itself, and starts afresh with each session. From the app's site the price is one to
two minutes old, and says so; two wild closes among its last three that agree would be believed.

Pinned by `shownPrice.test.ts`, `liveFeed.test.ts`, `liveBtc.test.ts`, `appPrice.test.ts`, `priceReplay.test.ts`,
`onePrice.test.tsx` and `e2e/onePrice.spec.ts` (`docs/claude/test-suite.md`, "One price on a screen, and its age").

---

## Date Formatting — `todayLocalISO()` / `toLocalISO()` (`src/utils/format.ts`)

**Never derive "today" or format a specific local `Date` via `new Date(...).toISOString().split('T')[0]`**
— `toISOString()` is always UTC. For "today", this shows TOMORROW's date once UTC has rolled over
while it's still evening in a behind-UTC zone (e.g. US) — a real bug that hit date-stamping
(`cbLoanBalanceAsOf`, `ndpLastPaidDate`), date-input `max` bounds, the Daily Mode event-filing date, and
several store defaults/seeds. The complementary bug (a LOCAL `Date` built via `new Date(y, m, d)` then
formatted via `.toISOString()`) shifts a day *earlier* in ahead-of-UTC zones — hit the month-entry-date
builders in `SimpleModeView`/`MonthlyLogOverlay`/`MonthlyLogSection`.

```typescript
export const toLocalISO = (date: Date): string => `${y}-${mm}-${dd}`;   // LOCAL getFullYear/getMonth/getDate
export const todayLocalISO = (): string => toLocalISO(new Date());
```

- **Use `todayLocalISO()`** anywhere "today" (the real wall-clock calendar day) is needed: date-stamping
  setters, date-input `max` attributes, day-event dates, `advisorStartDate` defaults/seeds.
- **Use `toLocalISO(date)`** anywhere a specific LOCAL `Date` object (e.g. `new Date(y, m, 1)`, the
  first-of-a-strategy-month) needs to become its correct calendar-day string — never `.toISOString()`.
- **`MonthlyLogSection.tsx`'s month-entry-date builder** goes one step further: it must extract
  `advisorStartDate`'s y/m from the RAW STRING (`.split('-').map(Number)`), never via
  `new Date(advisorStartDate).getFullYear()/.getMonth()` — that round-trip parses the string at UTC
  midnight (JS spec) then reads it back with LOCAL accessors, which shifts a MONTH in behind-UTC zones
  whenever the anchor date falls near a month boundary (mirrors `MonthlyLogOverlay.getMonthDate`'s
  already-correct pattern).
- **`useStore.ts`'s `strategyMonthDate`** is a distinct case — do NOT convert it to `toLocalISO`. Its
  output feeds `bucketEventToMonth`/`calendarModel.ts`'s UTC-string calendar-date convention, so it
  stays UTC-consistent THROUGHOUT (`setUTCMonth`/`getUTCMonth`, not local accessors) rather than mixing
  a UTC-parsed input with local month arithmetic (which was the actual bug — an off-by-one near month
  boundaries in behind-UTC zones).
- **`src/components/Daily/calendarModel.ts` stays UTC by design** — it never derives "today"; it only
  does UTC-midnight ms-stepping arithmetic on `'yyyy-mm-dd'` strings that are already correct (matching
  `bucketEventToMonth`'s spec-mandated UTC-midnight parse of date-only ISO strings). This is internally
  self-consistent and DST-safe; converting it to local-time arithmetic would risk DST bugs. `DailyModeView`
  compares its `today`/`selectedDay` as opaque `'yyyy-mm-dd'` strings, so once `todayLocalISO()` produces
  the correct calendar day upstream, it flows into the UTC-string calendar logic with no mismatch.
- **Almanac** (`HalvingClock`/`CycleClock`/`CycleDial`) and `DevPanel.tsx`'s diagnostic
  `now: new Date().toISOString()` stay UTC/full-ISO by design — unaffected.

---

## NumberInput

`prefix` (e.g. `'$'` or `'₿'`) renders before the number. `suffix` renders inside the input — **avoid suffix for BTC amounts** (cursor issues). Omit `decimals` to let user type freely. Use an external label or hint for units instead. Suppresses the `value → raw` re-sync while focused (fixes mid-type clobber on high-decimal fields like BTC amounts). **Every field says how it saves — `save`, a required prop (BL35; `ui/numberInputModel.ts`):**

- `'button'` — a figure read off Strike or Coinbase (the three dated setters — the two balances and cold storage —, Coinbase's collateral reading, Strike's collateral reading). Typing saves nothing; once a readable figure is typed, "Save — dated today" and Cancel appear under the field. Save, or Enter, saves it once — even unchanged, since its save dates it (the reconciliation); Cancel restores it. Leaving the field keeps the typing and its buttons; leaving the page drops it.
- `'leave'` — a plan setting: a field of the synced plan, or the manual BTC price. Typing saves nothing; leaving the field, or Enter, saves it once — and the app going away with the field focused saves what was typed, the edit going on (F-2d-1).
- `'live'` — a draft or a what-if (the Log sheet's and the Safety card's fields, each with its own Save; the Scenario levers; the what-if collateral; the mining override), and the read-only dry-powder field: each keystroke hands a readable, non-negative figure on.

Leaving, Enter and Save go through ONE rule, `numberCommit`: nothing unless the owner typed since the field took focus (a `'button'` field holding typing: since its last Save or Cancel), never the figure it already shows (a `'button'` field aside), clamped to `[min, max]`; untouched or unreadable, the field shows its current value again — a value synced in while it had focus is shown, never overwritten, and a held figure keeps its text. Before BL34–BL35 every blur re-saved the shown figure and every keystroke saved its partial: a click in and out re-dated a dated figure (F-2c-1 — Coinbase's balance and liquidation price dropped their interest since entry); writers that do more than save (a price switches the app to a manual price, Coinbase's collateral logs a journal reading, the Log sheet's Strike collateral marks itself touched) fired on a mere focus-and-leave; and Coinbase's collateral logged a journal reading per keystroke. `numberInputModel.test.ts`'s SITES pins each field's mode.

**Leaving the page (F1, BL34–BL35):** React runs no `onBlur` for a field it unmounts, so a page closed from code must blur the focused field first, as a tap on the header's "←" does — or a typed `'leave'` field (and the goal field, which also saves on leaving) goes unsaved. `EdgeBackGesture` blurs before a committed swipe's `onBack()` and before its forwarded tap's click: neither a touch swipe nor that click moves focus (measured with a real touch stream — a mouse drag's mousedown blurs the field itself). A held `'button'` figure is dropped with the page, as designed. Pinned by `numberInputModel.test.ts` (GESTURE) and `e2e/numberFieldSwipe.spec.ts`.

**Leaving the app (F-2d-1, build 2e):** going away isn't leaving the field. On the owner's iPhone, a plan setting typed and then left by a switch to another app was lost once iOS closed the app: no React `onBlur` ran — React listens for `focusout`, and the app going away sends the field none (WebKit's loss of page focus sends it a bare `blur`, by its source; the phone showed only that no save ran). So a focused `'leave'` field saves what was typed, by `numberCommit` (`awaySaves`), when the window loses focus (the app switcher) or the page turns hidden (`visibilitychange`: the Home Screen, another app) — and the edit goes on: the field keeps its text and its typed mark, so the owner comes back to it as he left it, and leaving it afterwards saves only a figure typed since (`numberCommit` never re-saves the figure the field shows). Ending the edit there instead — rewriting the field's text, as leaving does — put an emptied field's old figure back under the caret: cleared, away and back, then 4200 typed, it read "40004200" and saved $40,004,200 (measured on build 2e's first prototype; its plan review's finding B). The two signals, should they come together, save once. With the default plain storage the write reaches `localStorage` in the same task; with at-rest encryption on (the DevPanel's flag, off by default) it follows an encrypt. A partial figure is saved as typed so far: the app going away is leaving, as a desktop tab switch already is. A typed `'button'` figure keeps its typing and its Save — dropped if iOS closes the app, as leaving the page drops it. The goal field and `SliderInput`'s edit box also save only on leaving, and not when the app goes away (older; logged). Pinned by `numberInputModel.test.ts` (MODES, WIRING, AWAY) and `e2e/numberFieldAway.spec.ts`, which plays the app's side as WebKit does and counts saves by their events' ids.

---

## Design Tokens

```css
--orange: #E8836A  --green: #4ECB82  --red: #E8504A  --amber: #F0A030
--bg-app / --bg-base (both #09090E, darkest)  --bg-card #111318 (slightly lighter)  --bg-input  --bg-hover
--text-primary / secondary / ghost / muted / faint  --border
/* Daily Mode P4a (mode-toggle-preview.html) — layered surfaces + accents, additive: */
--surface #0e1219 / --surface-2 #151b25 / --surface-3 #1c2431  --line / --line-2 (translucent white borders)
--btc #f7931a (bitcoin accent, distinct from --orange)  --mono (mono font stack)
--coinbase #0052FF (the Coinbase venue's default, read through --venue-coinbase — the design system's only brand-colour token)  --maroon #8B3A3A (CycleClock low/floor marker)
--maroon-lift #AE7575 (the Almanac 4-yr cycle path — --maroon lifted 30% toward white: 5.00:1 on --surface; raw --maroon is 2.47:1)
/* BL15 (Customization) — the venue tokens every venue mark reads; Settings → Customization sets a chosen colour on :root: */
--venue-strike var(--text-primary) / --venue-coinbase var(--coinbase) / --venue-cold var(--btc)
/* Gesture & Motion System P0 — springs as duration+easing pairs (CSS transitions AND WAAPI): */
--motion-fast 120ms / --motion-standard 200ms / --motion-settle 320ms
--ease-standard / --ease-decelerate (cubic-beziers)  --ease-spring / --ease-spring-soft (linear() spring curves)
```
`--bg-base: #09090E` (= `--bg-app`) is defined in `tokens.css` — it had been referenced in 25 places across
15 files but never defined (resolved transparent: 23 `background:` uses masked by the dark app bg, 2
`color:` uses = invisible dark-on-bright button text in SafetyDashboard, both fixed by the one definition).

**Venue palette — ONE convention: the venue tokens (BL15).** Every mark that stands for a venue reads
`--venue-strike`, `--venue-coinbase` or `--venue-cold` — the venue bars and dots in
`src/components/Viewer/VenueBar.module.css`, `src/components/Almanac/OwnershipFace.module.css` and
`src/components/Almanac/CyclingFace.module.css`, the faces' Strike, Coinbase and Cold lines with the limits drawn in their
venue's colour, the plan's venue map (`planMonthView`'s `VENUE_COLOR` — THIS MONTH's and Daily's dots and venue words), the
cold totals and the rows of the charts' shared hover box — never `--text-primary`, `--coinbase` or `--btc` directly (what
keeps its own colour: `.claude/rules/ui.md`, the venue colours). **One change reaches all of them** — they read the same
three tokens. They default to Strike white (`--text-primary`), Coinbase blue (`--coinbase`) and cold storage orange
(`--btc`); Settings → Customization changes them (`lib/venueColors` — the swatches and THE rule: at least 3:1 on the four
surfaces a venue mark sits on — `--bg-app`, `--bg-card`, `--surface`, `--surface-2`, the hover box moved there from
`--surface-3`, where Coinbase's blue reads 2.7:1 — at least CIEDE2000 20 from another venue's colour and 10 from green,
amber and red, a venue's own default exempt from that last test; it runs in the picker, the store's setter and at the
sink). `--coinbase` is still the design system's only brand-colour token; the bar for adding a second is the same argument
made for it (a venue read, not a level colour — no lender rule defines a venue threshold, so a green/amber/red on a
composition bar reads as a risk verdict it doesn't have).

**Chart colours — one colour per concept across faces** (Power Law polish D1, P5, P6):
- **The concepts:** Support `--green`, Fair `--btc` and Resistance `--amber` (the faces' PATH_META), and History
  `--btc` (the Decision chart's history area).
- ⚠ **The one exception — Fair on the Power Law chart is `--text-secondary`.** There all four are drawn at once, over
  the same months. Fair would collide with History outright, and `--btc` and `--amber` are only ΔE 10.8 apart. Every
  other pair is ≥ 41 apart. Neutral is also what this chart always drew Fair in.
- **Every series line clears 3:1** on `--surface` (green 9.1 · btc 8.2 · amber 8.7 · text-secondary 12.2).
- **Dashes (P5):** dashed means Resistance on the Power Law chart, and a modeled path on the Decision chart. History,
  Fair and Support are solid on both.
- **Quiet text (P6):** both zoom charts' tick labels and the chart empty state are `--text-muted` (5.3:1). The other
  eight charts, the Power Law subtitle and its disclaimer (`--text-ghost`, 2.0:1) wait for the queued cross-chart
  contrast pass.

**Motion vocabulary (Gesture & Motion System P0):** springs (`--ease-spring`/`--ease-spring-soft`, `linear()`
approximations, Safari 17.2+) belong on anything that *moved under a finger* (sheets, swiped rows); beziers
(`--ease-standard`/`--ease-decelerate`) on anything that merely *appears* (fades, scrim). `transform`/`opacity`
only — no layout property is animated. A global `@media (prefers-reduced-motion: reduce)` block in `global.css`
collapses all CSS transitions to 80ms cross-fades of opacity alone (was 1-of-78 modules; now one global policy; Sweep
2c, M1: `transition-property: opacity`, so a transform, a colour or a size changes at once); the JS side reads
`useReducedMotion` to snap finger-tracking motion between rest states. Gestures still FUNCTION under reduced motion.

**The web font — IBM Plex Mono, self-hosted (5e, E1, called A):** `src/styles/fonts.css`, imported by `global.css`, holds
six `@font-face` rules of our own — extended Latin and Latin, each at 400, 600 and 700, woff2 only, `font-display: swap` —
pointing at `@fontsource/ibm-plex-mono`'s files (pinned at exactly 5.3.0; SIL OFL 1.1). Each face carries its subset's
`unicode-range`, copied from the package's `unicode.json`, so a face is fetched only for what it draws: the app's only
extended-Latin character is ₿ (U+20BF). Never the package's ready-made CSS (its per-subset files carry no range; its
per-weight files bring every subset, about 65 KiB more). The build emits the six files with hashed names and the
precache takes them (`vite.config.ts`' woff2 glob), so the font works offline; no request goes to Google, and Google's
hosts left `vercel.json`'s CSP. Characters in no subset (→ ⚠ ∞ Σ Δ) fall back to the system font, as they did with
Google. Pinned by `src/styles/__tests__/fonts.test.ts` and e2e `startup.spec.ts` (E1 FONTS).

---

## Gesture & Motion System (P0 — foundation layer; no consumer surfaces changed)

Pure infrastructure for native-app touch fidelity — the base every later phase (sheets, journal gestures,
edge-back, micro-interactions) consumes. **Zero new dependencies.** P0 ships the primitives ONLY; nothing renders
differently yet. NON-NEGOTIABLES (design.md §0): no gesture ever commits a financial write (swipes reveal/navigate/
dismiss/stage — commit is always an explicit labeled tap); emergency surfaces stay gesture-free; every gesture has a
visible tap equivalent; motion explains causality, never decoration.

- **`src/lib/gestureModel.ts`** (PURE, no React, no DOM) — the single gesture STATE MACHINE, fully node-testable.
  `advance(state, event, config): GestureState` = `(state, event) → state'`, states `idle → tracking → axisLocked →
  armed → committed|cancelled` (committed/cancelled TERMINAL → `advance` is their identity). Beyond `slop` (default
  8) it axis-locks ONLY when the dominant axis beats the cross axis by `axisLockRatio` (default 1.4) AND matches
  `config.axis`, else CANCELS (releases to native scroll). `armThreshold`/`commitThreshold`/`commitVelocity` are
  REQUIRED (per-surface); commit on release = `|primaryDelta| ≥ commitThreshold` OR `|velocity| ≥ commitVelocity`.
  **P1 arm-on-lock fix:** the move that crosses `slop` + passes the axis test evaluates `armThreshold` in the SAME
  call (`dominantMag ≥ armThreshold ? 'armed' : 'axisLocked'`), so a single-move flick (`down→one big move→up`)
  reaches the velocity-commit branch instead of cancelling from `axisLocked`.
  A `cancel` event (incl. synthesized second-pointer) cancels from any non-terminal phase. Also `createGesture`,
  `velocity` (px/s over a 3-sample rolling window along the locked axis; 0 if <2 samples or Δt=0), `primaryDelta`,
  `rubberBand(pull,max) = pull*max/(pull+max)` (sign-preserving, asymptote < max). Consumed by `usePointerDrag`
  (thin adapter) — see hooks/. **P1.3 `resolveScrollClaim({claimed},{scrollTop,goingDown,dyClaim}) →
  {claim,claimed}`** (pure) — the bottom-sheet scroll/drag handoff rule: claim a downward stroke only at
  `scrollTop<=0`; stay claimed until `dyClaim<=0` (release measured from the CLAIM point, not touchstart) hands
  control back to native scroll. Consumed by DraggableSheet's non-passive touchmove listener.
- (P1.3's temporary `gestureDebug.ts` + `GestureDebugOverlay.tsx` + the DevPanel GESTURE DEBUG toggle were
  DELETED in P2 — the touch handoff is device-proven.)
- **`src/lib/haptics.ts`** — capability-honest haptics, no faking. `haptics = { tick, confirm, warn }` +
  `hapticsSupport(): 'vibrate'|'none'` (detected once, cached). Ladder (P1.2 lock-down): `navigator.vibrate()`
  patterns (Android/Chromium) → `'none'` for EVERYTHING else, **including iOS**. ⚠ **iOS has NO programmatic
  haptic path (device-verified Jul 2026):** WebKit's `<input switch>` system haptic fires ONLY on a physical user
  tap of the control, not on synthetic activation — all three variants (`label.click()`/`input.click()`/`checked+
  dispatch`) × both host pointer-events states were silent, so the entire ios-switch path was DELETED. Called at
  exactly two moment-types: a gesture crossing `armed` (`tick`) + a `confirm` landing; `warn` on a blocked action —
  no-ops on iOS/desktop, live on Android. Every haptic has a same-instant visual twin (§5.4) — the VISUAL channel
  is the primary feedback channel; haptics are seasoning where the platform allows them. (design.md §1.3's iOS ≥18
  haptics-table row is superseded → `none`; design.md is owner-maintained and not edited here.)
- **`src/hooks/usePointerDrag.ts` / `src/hooks/useReducedMotion.ts`** — see the hooks/ file list above.
- **Test:** `src/simulation/__tests__/gestureModel.test.ts` (23 cases, node/no-DOM: slop, axis-lock ratio + wrong
  axis, arm/disarm both directions, commit-by-distance + commit-by-velocity, velocity window math + 0-guards,
  rubberBand monotonic/sign-preserving, terminal identity, cancel from every phase). The hook/haptics DOM behavior
  defers to the P1 device gate (`hapticsSupport()` from the console).

---

## Gesture & Motion System (P2 — Journal gestures)

Gestures on the Journal, all riding `usePointerDrag` (pointer events; Chromium-e2e-able unlike the P1.3 touch
handoff). NON-NEGOTIABLE 1 governs: no gesture commits a financial write — swipes REVEAL/NAVIGATE; deletes are a
TAP on a revealed control. Zero new deps. Removed the P1.3 gesture-debug scaffolding (device-proven).

- **`SwipeStrip` (components/ui)** — the shared pager; see the ui/ file list. Calendar + MonthlyLogOverlay adopt it.
- **`useLongPress` (hooks)** + **`Snackbar` (components/ui)** — see the hooks/ + ui/ lists.
- **Calendar (`components/Daily/Calendar.tsx`)** — the wdRow+grid unit is wrapped in `<SwipeStrip>`; `renderPane`
  renders the target month/week purely (`monthDateRange(currentMonth+offset)` / `weekDates(shiftISO(selectedDay,
  offset*7))`). MONTH paging reuses the existing `onPrevMonth`/`onNextMonth`/`canPrev/NextMonth`; WEEK paging is
  NEW (`onPrevWeek`/`onNextWeek`/`canPrev/NextWeek` — DailyModeView shifts `selectedDay` ±7, bounds
  `advisorStartDate..today`). Nav buttons remain (gesture additive). Each day cell is a `<DayCell>` sub-component
  (hooks-in-a-map → its own `useLongPress`) with `data-testid="day-cell"`/`data-date`; a 500ms hold → new
  `onLongPressDay` → DailyModeView selects the day + opens the pre-dated add sheet (future-day guarded like the
  FAB); `data-holding` eases the cell bg to `--surface-3` over the hold. The SwipeStrip's `onSwipeStart` cancels a
  pending long-press (the strip captures the pointer).
- **Swipe-to-delete (`components/Daily/MonthEventsModal.tsx`)** — editable rows wrap in a local `SwipeDeleteRow`
  (design.md §3.3): usePointerDrag axis 'x', LEFT-only (rightward → rubberBand 16, reveals nothing), track
  0→96px, **armThreshold 64** (arm → icon settles + `haptics.tick`), **`commitThreshold`/`commitVelocity`
  Infinity — NO velocity/full-swipe delete, velocity NEVER deletes ledger data (non-negotiable 1)**. The arm is
  DIRECTION-GATED (`onArm: dxRef>=0 → return`; rest-open requires `armedRef && dx<0`) — same class as P1's
  DraggableSheet dy>0 gate. Release armed → row rests OPEN at 96px (spring); else springs shut. Delete = a TAP on
  the revealed button → 200ms `max-height` collapse (the ONE sanctioned height animation) → `onDeleteEvent(ev)`.
  ONE row open at a time (`openRowId`; scrolling the list closes it; `data-open` on the row). a11y: an off-screen
  focusable `Delete` button (visible on focus) → deletion never requires the gesture. Non-editable/viewer rows
  stay inert (no swipe).
- **Undo (`Snackbar` + store `undoDayEventDeletion(event)`)** — DailyModeView holds the deleted `DayEvent` (the
  store discarded it) and shows a 5s Snackbar; UNDO calls `undoDayEventDeletion` which re-adds the event with a
  FRESH `ts` — `nextJournalStamp(event.ts, tombstone)`, past both (A3-6) — and `at`, the ts it was first logged with, so it keeps its place in its day (Hotfix 1, A2-3) —
  and strips the `deletedDayEvents` tombstone (mirrors add/delete's cache/reroll/publish tail). A move of coins takes
  the total saved with it along, both ways (Batch 3b — `docs/claude/journal.md` § The coins at both lenders).
  **LWW guarantee:** `deleteDayEvent` publishes the tombstone via the 400ms-debounced `publishRecordsNow`, so it
  likely reaches relays within the window; undo does NOT need to beat it — per `mergeRecords` a dayLog event is
  suppressed only when `tombstone.ts > event.ts` (strict), so a restore stamped past its tombstone SURVIVES on
  every device and drops the stale tombstone (the canonical edit-after-delete revive). `recordsDirty` + syncNow
  make it durable if the immediate publish fails.
- **MonthlyLogOverlay migration (`components/Advisor/MonthlyLogOverlay.tsx`)** — the legacy `handleTouchStart`/
  `handleTouchEnd` ±50px month-swipe (the app's LAST pre-standard gesture code) is DELETED; the card region is a
  `<SwipeStrip>` (onPage → `setCurrentIdx` 0..11, canPage → idx bounds). `renderCard()` → `renderMonthCard(mn,
  active)` — the `active` (center) pane renders the full stateful card (edit form / LOG button, single-instance
  form state tied to currentIdx); neighbors (±1) render the read-only view (logged→view grid; else projected).
  Nav buttons + dots + keyboard nav stay.

---

## Chart zoom (shared, view-only — the Decision chart + PowerLawChart; store unchanged, NO bump)

bitbo's Plotly zoom on the two dates × log-price charts — the Decision face chart and `PowerLawChart` (a full-mode tab
and an Almanac face) — through ONE shared piece: the pure helpers `lib/chartZoom.ts`, the thin hook
`hooks/useChartZoom.ts` and the frame `ui/ChartZoomFrame.tsx`. Spec `pbloc-spec-chart-zoom-v1.md` (through v1.11). It stays on
Recharts: Plotly's smallest build is ~1.2 MB against a ~2 MB offline precache, and it would look like no other chart.
**VIEW ONLY** — no store, engine or sync change, and no number shown anywhere changes. Per mount, session only: a face
or tab switch resets it.

**The model.**
- The view is two domains `{ x, y }`. Each axis is AUTO (`null` — it follows the chart's own full extent, HOME: `xExtent`
  / `chartDomain` on Decision; the first and last row × `[0.01, 1e8]` on PowerLaw) or PINNED. Reset = both auto. A
  dates-only box pins x and leaves y alone (Plotly's behaviour).
- **The reach** — how far zoom-out and pan may go — is separate from home. A chart passes it to the hook (a memo); it
  defaults to home. The Decision chart's price reaches $0.01–$10M (bitbo's), its dates' reach is home; PowerLaw passes
  none (its home is already $0.01–$100M).
- All the math runs in SCALED space (identity on a linear axis, `ln` on a log one), so +/−, pan, pinch and the clamp are
  one code path on both axes, and the price axis works in log space by construction.
- **The clamp (`normalizePins`), every render:** the reach always contains home (the union, axis by axis). Raise a pin's
  span to the minimum (90 days, ×1.1 on price); a span at or above the reach's IS the reach — AUTO when the reach is home
  (so data shorter than the minimum is auto, never a pin wider than the data — Z3a); then SHIFT the pin inside the reach
  — never clip it, so it keeps its zoom level; a pin back at home (home's span, at home's place, within FULL_EPS) is
  AUTO. With the reach equal to home this is the old clamp bit for bit — the cap line is the old one, and everything
  under it is the old arithmetic (a frozen-oracle sweep pins it, ⭐26). The hook derives the
  clamped view at render and writes it back in an effect with a TOLERANT compare (the `clampMonth` pattern — a log→exp
  round trip moves the last bit, and an exact compare would write back forever).
- **When the data changes under a zoom:** a pinned axis stays put and is clamped into the new reach (which contains the
  new home); an auto axis follows the data. A path, reversion-window, horizon, stress or live-price change keeps the window (so paths compare in one
  frame); Reset or a double-click brings the full view back.

**Gestures — computer.** Zoom is the default mode on `(pointer: fine)`, and a mouse drag always draws a box unless Pan
is pressed (a mouse can't scroll by dragging).

| Input | Zoom (default) | Pan |
|---|---|---|
| Drag inside the plot | A box, shaded outside; release zooms. Plotly's dragbox rule: `dy < min(max(0.6·dx, 8), 20)` → dates only (nothing under 8px); `dx < min(0.6·dy, 20)` → price only; else both. The tooltip, its cursor and the active dots hide from the arm until the next mouse move (Z17) | Pans both axes, clamped to the reach |
| Drag starting on an axis label | nothing | nothing |
| Esc during a drag | cancels it | cancels; the view snaps back |
| Double-click | reset | reset |
| Wheel / trackpad scroll | scrolls the page (no wheel listener) | same |
| Toolbar — Zoom · Pan · + · − · Reset (Z9, pinned) | in the chart card's title row, right-aligned, always visible — one layout on every device, never over the plot (Z18; the old fine-pointer overlay covered the end of the modeled path). Zoom is the resting mode, and **Pan is a toggle — click it again to go back to Zoom** (Z15; clicking the pressed Zoom keeps Zoom). + and − scale ×2 about the centre (log space on price) — − goes past home to the reach; Reset (home) is disabled until zoomed | |

**Gestures — phone (the iOS PWA).** Nothing is pressed by default ("Scroll"); the toolbar sits in the card's title row,
as on a computer (Z18), so the chart box no longer grows for it (Decision 280px, Power Law 360px; the title wraps to two
lines beside it — three or four below about 375px, Z25), and Zoom / Pan are toggles.

| Input | Scroll (default) | Zoom pressed | Pan pressed |
|---|---|---|---|
| One-finger vertical drag | scrolls the page, as before. A stroke that starts more vertical than sideways is never held, even if it turns sideways | draws the box | pans |
| One-finger sideways drag | moves the tooltip. **Z6:** once a stroke that started on the plot passes 8px more sideways than vertical, the page holds still until the finger lifts, even with a wobble | draws the box | pans |
| Tap | the tooltip at that date | same | same |
| Double-tap | reset | same | same |
| Two-finger pinch | zooms about the fingers. An axis scales only if the fingers started ≥ 40px apart along it (a sideways pinch zooms dates only); moving both fingers pans. A second finger hands a scrub over to the pinch. No tooltip, cursor or marker during it, and none after the lift until a fresh touch moves or a tap (Z17) | same | same |
| After a box | — | Zoom un-presses itself (one-shot), so the next drag scrolls | Pan stays until tapped again |
| Swipe from the left edge | back — the 20px zone sits above the page and the plot starts ~80px in | same | same |

**How it's done.**
- `touch-action` follows the mode on the gesture surface (`div.area`): `pan-y` in Scroll (the page scrolls, horizontal
  strokes still reach recharts' tooltip, and there is no native pinch or double-tap zoom), `none` in Zoom / Pan.
- One-finger box and pan: pointer events, window listeners once a gesture starts, capture on ARM (never at
  pointerdown), rAF-batched; the box is drawn by direct style writes, never a React render per frame.
- 🔴 **The `touchmove` is the ONE non-passive listener** (the DraggableSheet precedent), scoped to the chart area. It
  calls `preventDefault()` only while two fingers that started on the chart (`targetTouches`) pinch, or under a Z6
  sideways scrub — and only while `e.cancelable` (once the page has taken a touch it is let go). `touchstart` /
  `touchend` / `touchcancel` are passive: **a touchstart is NEVER cancelled**, so taps always reach the tooltip and the
  double-tap reset. A `gesturestart` preventDefault guards against WebKit's own page pinch.
- **Z6 — the scrub lock.** The decision is the pure `lockAxis(dx, dy)`: `null` under 8px (it may still be a tap — the
  tap rule's and the drag's arm threshold), `'x'` when more sideways than vertical, else `'y'` (a perfect diagonal
  scrolls). Only a Scroll-mode stroke that starts on the plot, with one finger on the screen, is tracked. `'y'` lets go
  (the page scrolls, as before); `'x'` cancels every remaining cancelable touchmove. A scrub is not `dragging`, so the
  tooltip shows throughout. **Why it exists (Z13):** the owner's device check — made on the chart BEFORE chart zoom,
  which set no `touch-action` at all — found a sideways scrub's vertical drift scrolling the page, so the chart slid
  away. `pan-y` arrived with chart zoom, and whether WebKit's `pan-y` alone holds the page is untested: the lock exists
  because `pan-y` alone isn't guaranteed. The stroke, like `drag` and `pinch`, lives in the gesture effect's closure —
  one per chart (Z11).
- **The pinch lands its last move at release (Z14)**, as the drag does: each move records the fingers, and the release
  applies them itself — a lift before the next frame would otherwise drop the final move with the queued frame.
- **The toolbar's mode rule (Z15)** is the pure `nextMode(cur, pressed, fine)`: an unpressed button selects its mode;
  pressing the pressed one returns a computer to Zoom, its resting mode (so Pan is a toggle and the pressed Zoom
  stays), and a touch device to Scroll (`null`). `pressMode` only calls it — a wiring check pins that.
- Double-tap is detected on `pointerup` (each tap < 250 ms and < 8px; two within 300 ms and 30px); a mouse uses the
  native `dblclick`.
- 🔴 **Z1:** `.plot`, `.box` and `.note` are `pointer-events: none`. They paint above the SVG, so without it recharts
  gets no hover and no tap and the tooltip dies on both charts (the Decision smoke's hover step proves it).
- **Z17 — quiet gestures.** recharts draws its active dots off its OWN `isTooltipActive` (never the Tooltip's `active`)
  and follows `changedTouches[0]`, so a pinch drew two markers jumping between the fingers, and the tooltip popped back
  under the last finger when `dragging` cleared. Now the hook's `quiet` is set at a drag's arm and a pinch's start and
  NEVER cleared by the gesture's end; the chart passes `active={zoom.quiet ? false : undefined}` to its Tooltip (box and
  cursor) and `activeDot={!zoom.quiet}` to every series. It wakes only on the first `touchmove` of a touch that started
  ALONE (a second finger clears `wake`, so a pinch's leftover finger can't) or on a `mousemove` — a computer's mouse,
  and the compat mousemove a TAP sends after touchend, which is how a tap shows the tooltip at all. Never at touchstart:
  recharts still holds the old finger's place until the tap's mousemove, so a wake there would flash the old tooltip.
  Both wake events are Continuous-priority in React 18, so `setQuiet(false)` and recharts' own update land in ONE render
  — the tooltip's first frame is at the finger.
- **No slide (Z23):** each Tooltip carries `isAnimationActive={false}` (recharts' default glides the box 400ms from its
  last place) AND `wrapperStyle={{ transitionProperty: 'none' }}` — under Reduce Motion the global rule gave every
  element an 80ms transition on `all`, which slid it. Since Sweep 2c (M1) that rule moves opacity only, and its
  `!important` outranks this guard, kept in case the rule ever widens again.
- "Double-click to zoom back out" / "Double-tap…" shows ONCE per app session (a module flag), then fades. Once the view
  leaves home (a zoom out or a pan past it — `leavesHome`) it says "…to reset the view" instead: a double-tap then zooms
  back IN.

**The axis labels re-flow.**
- Dates — `timeTicks(domain, tickDensity(plotWidth))`: the finest of 1 mo · 3 mo · 6 mo · 1 y · 2 y · 4 y · 8 y with
  `span / step ≤ density`, where `density = max(6, ⌊plotWidth / 100⌋)`. At density 6 it IS the old `yearTicks` for every
  span over 6 years (a frozen-oracle sweep pins it). Ticks sit on UTC month / 1-January starts; `fmtTimeTick` formats
  from a fixed month table (Node's ICU prints "Sept"), and the first visible tick carries its year.
- Price — `logTicks` is d3-scale's `log.ticks` ported (a differential test against recharts' own vendored d3 proves the
  unzoomed axis unchanged). `priceTickFormatter` keeps each chart's own formatter unless its labels would repeat, or a
  positive tick would read as zero (Z3b — never "$0.00" for $0.004); then it adds decimals.
- Deliberate unzoomed differences: Decision shows 1-year labels for spans ≤ 6 years, and on a desktop the next-finer
  step just past a `yearTicks` threshold; PowerLaw's dates are UTC 1-January starts (they were arbitrary weeks, labelled
  in local time); both X axes gain `allowDataOverflow`, which recharts needs to narrow a domain.

**⚠ Known limit (Z4, Z5).** Zoom shows only the points each chart already carries — Decision's history is
stride-downsampled to ≤ 800 points (about weekly) and PowerLaw's rows are weekly — so a 3-month window is coarse: about
a dozen points. Per-view resampling is a possible follow-up, and it must keep zoom out of the data memos. But the source
itself is 4-day (blockchain.info returns one point every 4 days), so per-view resampling could at most double today's
detail; daily detail would need another source.

**Adoption recipe (for the other eight Recharts charts).** A numeric X axis; `useChartZoom(full, scales[, reach])` called
once, with a memoised NON-NULL full extent (and, optionally, a memoised reach); `domain={zoom.view.x}` /
`domain={zoom.view.y}` plus `allowDataOverflow` on BOTH axes; explicit `ticks`; `<Customized component={zoom.probe}/>`;
the Tooltip's `active={zoom.quiet ? false : undefined} isAnimationActive={false} wrapperStyle={{ transitionProperty:
'none' }}`; `activeDot={!zoom.quiet}` on EVERY series; the chart wrapped in `ChartZoomFrame`, inside its own memoised
component, and `<ChartZoomToolbar zoom={zoom}/>` in the card's title row (a 32px-min-height row: the label, then the
toolbar); recharts' rule — no fragments around conditional children. Then add the file to `ADOPTERS` in
`chartZoomWiring.test.ts`.

**Tests.** `src/lib/__tests__/chartZoom.test.ts` (each ⭐ names the mutation that turns it red) and the source-reading
`src/components/ui/__tests__/chartZoomWiring.test.ts` (the recipe per adopter — the quiet, no-slide Tooltip, every
series' `activeDot`, the toolbar in the title row; VIEW ONLY — `zoom` reaches no data memo, and the eight
`buildChartSeries` arguments stand; zero imports in `chartZoom.ts`; exactly ONE `passive: false`, on the touchmove; every
touch listener states its `passive:`, touchstart's `true`; the lock goes through `lockAxis(`; `pressMode` goes through
`nextMode(`; quiet outlives the gesture; one toolbar layout; every clamp passes the reach; Z1's three rules; Z9's
order), plus five e2e — the Decision zoom smoke (with Z18's box and title row), the Z6 synthetic-touch test (its pinch
lifts in the same task as its last move, so it proves Z14 too), the Z17 pinch test, the price-reach test and the Z18
computer test — and the Power Law drag test's zoom, STEADY and title-row assertions (see § Build & Deploy → E2E).
**The iOS device gate stays mandatory** — Chromium can't
prove the arbitration: (1) a vertical scroll that starts on each chart is smooth (if not, pinch moves to Zoom/Pan-only —
decision 1's fallback); (2) a sideways drag moves the tooltip and the page stays still, even with a wobble, while a
vertical start still scrolls; (3) a pinch zooms the chart, never the page; (4) a double-tap resets and a tap shows the
tooltip; (5) Zoom is one-shot after a box; (6) Pan pans and toggles off; (7) the edge swipe goes back in every mode;
(8) the toolbar in each card's title row is tappable; (9) a pan at full history stays smooth; (10) the seam and
inspected-month hairlines behave after a zoom; (11) a pinch shows no markers, and no tooltip after the lift — a fresh
tap shows it at the tap, with no slide; (12) on the Decision chart, − and a vertical pinch-out reach $0.01–$10M, Pan
plus a drag moves the price up to $10M, the note reads "Double-tap to reset the view", and Reset returns the fitted
view; (13) the chart box doesn't jump when the history loads.

---

## LIVE on the price chart (BL65 — the Dashboard's chart opens on the Engine's tape; NO store change)

The price chart (`SimpleMode/PriceChart.tsx` — atop the Safety card on THIS MONTH and Daily, and on a viewer's home and
the owner's preview of it) has four pills: **LIVE · 1H · 1D · 1W**. It opens on LIVE, everywhere, every time.

- **What LIVE shows**: the market's price second by second, drawn plain, as the chart's other ranges are (BL72, the
  owner's look of 2026-12-09: "replicate how it looks for strike's btc price chart … keep the live animation and its
  pulse with its +/- numbers") — the line price to price and its fill (0.22 of its colour to none, `PriceChart`'s own),
  in the headline change's colour (`stripTone`: green up, red down; grey only when no price comes — Batch 1b), the
  pen resting at the live price with its glow and the ring a fresh price sends out, how much the last price moved
  floating off it ("+$21"), sparks thrown up or down with the move, and the window named in the corner ("Live · last 30
  min"). No box, no price levels, no times, no dashed level: nothing crosses the pen (until BL72 the box's right edge — where
  the pen sits — and the dashed level both ran through it, and its levels read as a stale price). No loan figure, no plan figure: it reads no store, so a viewer
  sees what the owner sees.
- **The headline is the same on LIVE**: the one price (§ One price on a screen, and its age), counting to each new one, in
  whole dollars, and the DAY's change, "+0.52% (1D)" — `LIVE_HEADLINE_RANGE`; not live, "as of 2:05 PM" stands in the
  change's place (Batch 1b: the PRICE's time — until then the history's, F12). A history more than five minutes old says its
  own time on its ranges ("chart as of 1:40 PM") and is drawn grey there; on LIVE neither the line nor the price goes grey
  for it while prices come, Coinbase's or the site's (`coming`). The strip itself needs no history: it draws from this
  device's copy of the last hour (`useBtcHistory('1H')`) and from the prices heard alone if that is all there is.
- **The window**: the last 30 minutes, or the last 5 after a tap on the chart (a tap again goes back; Enter and Space
  do the same — the canvas is a button, "Bitcoin's live price, the last 30 minutes. Press to show the last 5
  minutes."). It opens on 30 (`LIVE_OPENS_ON` — BL71, the owner's call at the Light batch's look: as much as the
  Engine's own tape holds; it opened on 5 until then), eases between the two, and is never remembered: a reload, or a
  range and back, is 30 again. `e2e/liveChart.spec.ts` reads the tape's left end under a mouse — about half an hour
  back on opening (LIVE OPENS), about five minutes after a tap (WINDOW) — so the window drawn is the one named.
- **The readout** — the chart's tooltip, on the tape: under a mouse, or a finger sliding along it, the nearest price
  the tape holds — a line down the chart, a dot on the price line, and a box with its moment to the second and
  "BTC : $100,011" in the chart's own dollars. A finger reads only when it goes clearly sideways (more than 8 px and
  more than 1.2× as far across as down), so an up-and-down stroke scrolls the page (`touch-action: pan-y`). A finger's
  readout stays on its moment where it let go, riding the tape, until the next touch — which only takes it away (it
  changes nothing else); a mouse's goes with the mouse.
- **One drawing with the Engine** — `Engine/tapeDraw.ts`: `drawTape`, `drawPen`, `hearTick`, the sparks, `readPoint`,
  `readBoxX`. The Engine's `drawLiveTape` and the strip's `drawStrip` (`liveStripDraw.ts`) each hand it their place,
  pads, window, words and type, and its look (`TapeLook`: the Engine's — the box, levels, times, dashed level — or
  `'plain'`, the strip's, BL72); the Engine adds its liquidation foot and its title, the strip its corner and the
  sparks at its pen. Change the tape's look in `tapeDraw.ts`, once. The strip's own numbers and words are
  `liveStripView.ts`'s: 120 px tall (the chart's height), 30 px over the plot and 24 under (the pen's ring), 20 px right
  of the pen.
- **The per-second channel** (the live price's rule, `.claude/rules/store.md`) is held only while the strip is on
  screen — an IntersectionObserver's word, off until it speaks — and given back a second after it leaves: another
  range, the page scrolled, another screen. The Engine is the channel's only other holder. "On screen" is the
  observer's NEWEST word (`lib/onScreen.ts`'s `onScreenNow`, v1.1): one callback can bring two entries for the strip —
  on, then off, after a fling through it — and "any entry on" would hold the channel and the frame loop with the strip
  out of sight until it next crossed an edge. The Engine's canvas reads its observer through the same rule. It means in
  the viewport: an observer cannot see a sheet drawn over the strip, so on a short phone (375 × 667, where the event
  sheet covers the strip whole) the channel stays held while the sheet is open — a known limit (spec §10).
- **Away and back**: scrolled away, no frame is drawn, but each price that lands (every 5 s there) still joins the
  tape (`hearStrip`), unanswered — no move floated, no sparks — so coming back shows what the price did, not a straight
  line across the time away. A tape that heard nothing for 90 s (`TAPE_GAP_MS` in `tapeDraw.ts`, the Engine's tape too since 2026-12-23 — the app was hidden, where the feed
  sleeps) starts over, and the minute closes fill the gap.
- **Motion**: the frame loop runs only while the page is visible, the strip is on screen and motion is allowed. Under
  reduced motion the line stays and what moves for its own sake goes — the ring, the pen's breath, the floating move,
  the sparks, the window's easing; a still frame is drawn when a price lands, and one a second otherwise so the tape
  keeps the time. One quiet line under it says so (`MOTION_NOTE`, the Engine's too — Batch 1b).
- **Nothing to draw**: with no live price and no close inside the window the strip says "Waiting for prices" and draws
  no pen — never an old price as today's; once its history's load has failed with nothing to draw (BL23: a request that
  never answers ends as failed) it says "No prices right now" until a retry is under way or a price lands (a range
  keeps the chart's own "loading…", then "Can't reach the price history right now. Your loan figures don't use it.").
  With a history but no live price the line is the
  paint's faint grey and the corner says "Last 30 min" ("Last 5 min" on the other window); a last price that is no longer
  live reads "Last price 7 min ago", then in hours and days (`lastPriceAgo`), and the line goes grey once none has come for
  five minutes (`stripGrey`). A last price older than the window (and 90 s more — the closes' own line) sets no pen either
  (v1.1): with the feed down ten minutes and the app open, the 5-minute strip says "Last price 10 min ago" in its
  corner and waits in its box, where v1.0 drew a pen and two levels beside "Waiting for prices"; on 30 minutes that
  price is still inside the window and is drawn, faint.
- **The head row wraps** (`.head { flex-wrap: wrap }`, `.readout { min-width: min-content }`, the pills
  `margin-left: auto`): where the price, the day's change and the four pills can't share a line, something goes under
  the price — never over it. Since BL71 the price is the Engine's size (32px on a phone; the Dashboard's 40px since
  BL72), so on a phone the row is two lines: on the narrower ones the pills go under the price, at the right; where the
  price and the pills still fit one line, they keep it and the day's change goes under the price instead. Which, at a
  given width, turns on the typeface's width and the price's size — so `e2e/liveChart.spec.ts` NARROW holds what is true
  on any typeface: at 390 two lines with nothing covered and the pills at the right, at 280 the pills under the price,
  at 600 one line. (v1.0 held "the pills under the price at 390" — true of this workspace's sans with the Journal's
  cents; Apple's face, 2.6% wider, lays the row out as this workspace's does at 390–430: measured on the Mac at BL71.)
  Until BL71 the row wrapped only under about 290 px.

⚠ Traps. (1) The tape is drawn at 60 frames a second while it is on screen: keep `drawStrip` light, and never start
the loop off screen or under reduced motion. (2) `canvas.dataset.read` / `.feed` / `.empty` are what the frame drew —
the e2e reads them; they are not state. (3) The Engine's tape and this strip share `TapeMotion`; a field added there is both
canvases'. `LiveStrip` is memoized: the headline's count re-renders the chart about 25 times a price, and the strip
must not ride those. The Engine's tape has neither `hearStrip`'s gap rule nor its hearing off screen: after a long hide it draws a
straight line across the gap, as it always did — a backlog line, not this piece's. (4) A second reader of `useLivePrice({ perSecond … })` holds the per-second channel — `liveStrip.test.ts`
ON SCREEN lists the only two. (5) The strip's labels are in the app's type (read from CSS where it stands), the
Engine's in the prototypes' system sans: `font` is handed in. (6) The pills are `<button>`s and the canvas has
`role="button"`: an e2e that wants the pills asks for `button` elements. (7) On a page with the chart, which of the
socket's subscribe messages lands first is a race (the strip's hold against the socket's open): an e2e asserts the
channel the socket is left on (`subscribedChannels`, e2e/helpers.ts), never the exact messages. The helper is strict
(v1.1): it reads one log per socket and returns `unexpected: …` for a second subscribe, a subscribe before the other
channel is given back, an unsubscribe of a channel that is off, or any message that is not the feed's own — keep a
fake feed's log per socket (`sent: string[][]`), or a reconnect's first subscribe reads as a second one. (8) Another
IntersectionObserver must read its entries through `onScreenNow` — `onScreen.test.ts` ONE RULE FOR ALL lists the only
three observers (the Engine's two canvases — Macro's the third, which met the rule red — and the strip) and the one
place an entry is read.

Pinned by `liveStrip.test.ts` and `e2e/liveChart.spec.ts` (`docs/claude/test-suite.md`, "LIVE on the price chart").

---

## Mobile Responsive

- Tab bar: `overflow-x: auto`, short labels ≤640px
- All tables: wrapped in `overflow-x: auto; -webkit-overflow-scrolling: touch`. The three parents' Milestones are a
  switch table under 768 px — one line a year, a few columns at a time (§ Milestones on a phone)
- 4-col grids (Tier, Strategy): `overflow-x: auto` container, keep 4 cols
- 3-col grids (Mining): same
- CB Loan stat grid: 2-col at ≤640px
- AppShell's `.main`: `padding: 20px` at every width (≤640px adds only `overflow-x: hidden; min-width: 0`); the tools'
  own `.main` compose toolContainer's 16px sides
- `[data-active-tab="bloc"] .sidebar`: `overflow: hidden; padding: 0` (InputsPanel handles internally)

---

