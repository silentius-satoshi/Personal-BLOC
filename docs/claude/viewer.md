# The viewer, sharing and the owner's IA — reference

<!-- Moved word for word from CLAUDE.md (BL21). This is the only copy: edit it here. -->

## Viewer Experience Revamp (V1 — the dedicated viewer home; store stays v19, NO bump)

The first phase of giving a read-only viewer a calm, abstracted experience
instead of the owner's dense Daily/Monthly surface. **V1 is the home page only** — three radial
status gauges + greeting + one overall pill, **C-safe DISPLAY only** (renders ratios/levels the
viewer already receives — NO absolute figures stripped from the snapshot yet; the C-safe/C-trusted
privacy mechanism + sharing-page revamp = V2, onboarding name step = V3, stripped viewer Settings =
V4, roles scaffolding = V5 — all out of scope). **READ-ONLY by construction** (no inputs).

- **`src/simulation/safetyView.ts`** (+ `__tests__/safetyView.test.ts`, 19 cases) — the PURE shared
  derivation; see the simulation/ file list above. The 3 dimensions reuse the owner's exact health
  math (`SafetyLevel` = `'safe'|'watch'|'act'`; badges Safe/Fair/Poor). The ONE new behavior: the
  credit gauge is **risk-colored** (band 0.75/0.90) — a deliberate divergence from the owner's
  always-green capacity bar (chosen by the user). Suite 425 → 444.
- **`src/components/Viewer/ViewerHomeView.tsx`** (+ `.module.css`) — reads the store directly
  (recomputes on price tick), calls `deriveSafetyView`/`deriveViewerOverall`. Header (brand + ⚙ →
  `onOpenSettings`) → greeting ("Good morning/afternoon/evening"; **no name in V1** — the
  `viewerDisplayName` capture is V3) → overall pill (level dot + copy "All positions safe / Worth
  keeping an eye / Action needed" + "updated Nm ago" from `viewerLastSyncAt`; the worst gauge's, credit counted amber at
  most since BL73 — `creditForOverall`: room to borrow, not liquidation risk) → 3 `<RadialGauge>`
  cards (Strike credit / Strike LTV / Coinbase LTV, the CB card gated on `hasCbLoan`; each a gauge +
  Safe/Fair/Poor badge + a plain C-safe sub-line) → minimal bottom nav (Home + Settings). Local
  `LEVEL_COLOR` mirrors SafetyDashboard. Trusted-mode StatusCard subtext (`creditSub`/`strikeSubLine`/
  `cbSub`) is TWO-LINE (`\n`-joined + `.cardSub`'s `white-space: pre-line`) — e.g. "$X of $Y" / "$Z
  available" — reading cleanly beside the fixed 120px ring; safe-mode subs (short single phrases) are
  unaffected (no `\n`, render as before).
- **`src/components/Viewer/VenueBar.tsx`** (+ `.module.css`) + **`src/simulation/viewerVenue.ts`** — the
  collateral-COMPOSITION bar under the gauge cards (last child of `.cards`, so it inherits the 14px gap):
  a two-segment proportion bar + Strike / Coinbase / Combined figures with dollar values. Answers what none
  of the three gauges answer — what SHARE of the stack sits on the facility that liquidates instantly with
  no cure window (each gauge reports a ratio WITHIN one facility; none reports concentration ACROSS both).
  Pure `deriveVenueSplit(strikeBtc, cbBtc)` → `{strikeBtc,cbBtc,combinedBtc,strikeShare,cbShare,hasData}`;
  negatives/non-finites clamp to 0, `combined <= 0` → `hasData:false` → the component returns `null`
  (render NOTHING — not an empty bar, not a zero state). ⚠ Shares are EXACT quotients, never rounded in the
  module, or the two segment widths stop summing to 100%.
  - **⚠ NOT a fourth gauge, and deliberately BADGE-LESS.** The card grammar is gauge → Safe/Fair/Poor →
    sub-line; a badge needs a level, a level needs a threshold, and thresholds come from lender rules
    (`CREDIT_WARN_USED`/`CB_LLTV`/`strikeLiqLtv`). **No lender rule defines a venue-concentration
    threshold**, so a badge here would mean inventing a risk threshold and dressing it as a peer of three
    that are real. Never give it `barLevel()` colouring.
  - **⚠ NO level colour and NO new token.** `green`/`amber`/`red` are load-bearing as Safe/Fair/Poor on the
    cards directly above, so any of them on a *composition* read would be misread as a risk verdict — which
    rules out a green "Combined" figure just as much as a green Coinbase segment. The venues take the venue
    tokens — **`--venue-strike`**, **`--venue-coinbase`**, **`--venue-cold`**: Strike white, Coinbase blue and cold
    storage orange by default, the v5 prototype palette restored by owner decision, the same tokens as the Almanac
    faces' venue bars, so they agree (V1 shipped Strike `--btc` and Coinbase `--text-muted`; since BL15 Settings →
    Customization lets the owner change them, and a trusted viewer wears the owner's) — the total **`--text-primary`**.
  - **TRUSTED-ONLY**, gated `s.mode === 'trusted'` (`mode`/`figures` are set together in
    `computeViewerSafety`, so they can't disagree). NOT gated on `hasCbLoan` — collateral can sit on
    Coinbase with no loan against it — and never inferred from the values being non-zero, since a trusted
    owner with genuinely zero CB collateral must stay distinguishable from a safe-mode viewer.
    **The gate is structural, not cosmetic:** the C-safe snapshot carries no absolutes by construction, so
    the bar's two inputs *cannot exist* there (pinned in `viewerVenue.test.ts` against the REAL
    `buildViewerSnapshotPayload`). Extending it to safe mode would be a privacy decision — re-deriving the
    "2 unknowns, 1 equation" claim with a third ratio in play — not a UI task.
  - **NO PAYLOAD CHANGE was needed** — C-P4 already ships `strikeCollateralBtc` and VIEWER BUG2 ships
    `cbCollateralBtc` to the trusted viewer (`applyViewerEvent` raw-sets both in one `setState`).
    `ViewerHomeView` reads them through the DERIVES (`getCurrentBtcHeld()` / `planCbCollateralOf(st)` —
    Coinbase's coins as the plan counts them, none with the loan switched off, as the goal tile reads them, since
    BL51: Hardening 1's A4-1; `deriveCbCollateral(dayLog, cache)` before, which counted a fresh install's seed,
    1.48 ₿, with the loan off), never the raw caches — the viewer's `dayLog` is `[]` so each returns the hydrated
    scalar (Coinbase's with his owner's loan on), but the helper is the single definition. ⚠ Read-only: no
    `setCbCollateralBtc`/`emitBalanceReading` anywhere (they'd inject a reading into the viewer's OWN
    `dayLog`, which BUG3 exists to prevent). The dollar figures use a new `btcPrice` binding — the gauge
    sub-lines render pre-computed absolutes, so there was no resolved-price binding to reuse.
  - ⚠ **No CSS transition on the segment widths** — same iOS WebKit ghost-raster hazard that removed
    `RadialGauge`'s `stroke-dashoffset` transition (below). a11y mirrors the gauge: the bar is one
    `role="img"` with a worded `aria-label`, segments `aria-hidden`, the three cells carry the numbers.
  - **The OWNER DASHBOARD inherits it** — `AppShell` mounts `<ViewerHomeView previewSafeSnap={null}
    ownerNav=…/>` for `simpleView === 'dashboard'`, which forces the trusted live-derive, so any
    trusted-gated content renders there too. Trusted `ViewerPreview` likewise. Intended, not a leak.
- **`src/components/Viewer/RadialGauge.tsx`** (+ `.module.css`) — lightweight presentational SVG
  donut (stroke-dasharray fill, props `{pct,color,label}`, center "{pct}%", `role="img"`). NOT the
  Almanac `CycleDial` (coordinate-system-specialized). The `stroke-dashoffset` CSS transition on the
  progress circle was REMOVED (device-evidenced iOS WebKit ghost-arc artifact when an animating stroke
  shares an element with the `transform="rotate(-90 ...)"` attribute; trusted-mode-only, since safe
  mode's static snapshot `pct` never re-triggered the transition) — the gauge now renders statically.
  `.gauge` is also a FIXED-SIZE flex child (`flex: 0 0 auto` — no shrink): as a flex child of `.card`
  alongside `.cardBody`, it previously shrank unevenly under text pressure (device-measured 92/104/100px
  instead of 120×120, worse in trusted mode's longer subtext); that uneven safe↔trusted resize is what
  left iOS's stale-scale raster behind the fresh ring (device-confirmed — backgrounding the PWA
  re-rasterizes and clears the ghost until the next toggle). Independent of, and stacked with, the
  transition-removal fix above. **Precision:** the center text shows ONE-DECIMAL precision with the
  trailing zero stripped (`clamped % 1 === 0 ? clamped.toFixed(0) : clamped.toFixed(1)`) — was
  `Math.round`, which could misrepresent e.g. 8.8% as "9%". `ViewerHomeView`'s `StatusCard` mirrors the
  same clamp+format via a local `gaugePctLabel` helper so its `aria-label` always matches the visible text.
- **`AppShell.tsx`** — a new render branch `viewerMode && viewerDataLoaded && activeTab !== 'settings'
  && activeTab !== 'almanac'` → `<ViewerHomeView onOpenSettings={…}/>`, inserted AFTER the
  `PrivateAppNotice` owner gate and BEFORE the `simpleMode` branches. So the viewer home REPLACES
  Daily/Monthly for the viewer; Settings/Almanac still fall through to their existing simple-mode
  branches (a provisioned viewer has `simpleMode===true`). Owner (`viewerMode===false`) skips it. (BL48: the branch
  now takes the Almanac tab unless the Almanac opens for the viewer, and Settings and the Almanac are simple mode's
  pages for any viewer, whatever the owner's layout — § BL48.)
- **Store `viewerLastSyncAt: number | null`** (transient — NOT persisted, in the partialize
  exclusion alongside `viewerDataLoaded`; setter `setViewerLastSyncAt`) — set in `viewerSync.ts`
  `applyViewerEvent` on a valid hydrate (the freshness clock for the home pill), and since BL96 by an ask that found
  the copy on the screen to be the newest there. No persisted field →
  no store version bump.
- **`SafetyDashboard.tsx` UNTOUCHED** (V1) — it kept its inline level math. ✅ **RESOLVED (dedup spec
  v2, `fb35eb5`+):** SafetyDashboard now consumes `deriveSafetyView(selectSafetyViewInputs(...))` — its
  inline copy is gone and the store→inputs mapping is shared too (the ONE selector feeds owner +
  viewer + Viewer V2's snapshot builder), so the two surfaces can't drift. See the safetyView.ts
  file-list entry above. Zero owner-UX change (value-identical); safetyView gained the CB display
  intermediates (accruedBalance/cbLiqPrice/cbLiqFrac) so the dashboard could drop its whole block, and
  `safetyView.test.ts` pins them + the selector (suite 456 → 460). No store version bump.

---

## Viewer V2 — C-safe/C-trusted Privacy + Sharing Revamp (store stays v19, NO bump)

The owner→viewer snapshot is now **MODE-SHAPED**, default **C-safe** (privacy-first). Builds on the dedup
(`selectSafetyViewInputs`/`deriveSafetyView` are the shared owner+viewer source).

- **Two payloads, one `ViewerSnapshot` type (publish.ts, all fields optional → compat):**
  - **C-safe (default):** `{ snapshotVersion:2, privacyMode:'safe', asOf, hasCbLoan, btcPriceAtSnapshot,
    thresholds:{strikeLiqLtv, cbLtvTriggerPct, cbLiqFrac}, safety: ViewerSafeSafety }` — **NO
    settings/records/strike/cbCollateralBtc exist in it by construction** (the privacy audit is
    `Object.keys`). Every leaf is a health RATIO, a level string, or public price — no absolute is
    recoverable (2 unknowns, 1 equation). (The plan of record's Run 4, D9: `thresholds` gains `cbLimitAtSupport` — the
    plan's Coinbase limit at support — and `safety` gains `cbLtvAtSupport`, Coinbase's LTV at the snapshot day's
    support or null, and `cbAtSupportLevel`, the owner's verdict on it; no new top-level key. Together the two Coinbase
    ratios give price ÷ support, never the debt or the collateral — `safetyAtSupport.test.ts`, VIEWER — except one bit:
    the verdict, and whether a ratio is sealed at all, follow the 50¢ dust floor, so within 50¢ of the limit, or on a
    debt under 50¢, they say which side of 50¢ the position is — spec v1.20 §16.3.)
  - **C-trusted (opt-in):** today's full `{settings, records, strike, cbCollateralBtc}` + the common
    `{snapshotVersion:2, privacyMode:'trusted', asOf}`. (The two loans' balances in `settings` are the owner's as his own
    app worked them out — Batch 3; a viewer's app works none out, at a pull, at the opening or when the day turns.)
  - **`privacyMode` absent (pre-V2 event) → treated trusted** (compat).
- **⚠ Privacy correction (load-bearing):** the dedup put `accruedBalance` ($ debt) + `cbLiqPrice` ($ liq
  price) on `SafetyView` — ABSOLUTES. `ViewerSafeSafety` (safetyView.ts) is the ratio/level-only projection
  that **drops both** (keeps `cbLiqFrac`, a ratio — always 0.86 since Batch 3: it moved with a typed liquidation price). `buildSafeSafety(view, hasCbLoan)` builds it.
- **Price-scaling eliminates v1's frozen-gauge tradeoff.** Between owner publishes balance/holdings are
  constant (owner actions republish); only price drifts, and LTV ∝ 1/price. `scaleSafetyView(SafeSnapshot,
  livePrice)` (pure, safetyView.ts, tested) = `f = snapPrice/livePrice`; `strikeLtv'/cbLtv' = ×f`;
  `capacityUsed` unchanged (the line's share, price-free) and BL73's `creditUsed' = creditUsedOf(capacityUsed,
  strikeLtv')` — the owner's "% used" at the live price, from the two ratios the snapshot carries (the wire unchanged:
  the line's share is sealed, never the figure — a maximum can't be re-priced). A sealed LTV that is ∞ (a debt with no
  collateral) crosses the relay as JSON `null`, read back as ∞ (BL73's run, R1 — read as 0 it showed a viewer "safe"
  beside the owner's ∞, Strike's and Coinbase's gauges included); `crashLtv' = strikeLtv'×5`; re-`barLevel`s from the payload
  thresholds (Batch 1b: at the levels' own price, the third argument — `ui.md`, "One price on a screen, and its age"); `overall'`; `strikeDropPct = 1 − strikeLtv'/liqLtv`. **`livePrice` absent → factor 1 → the
  at-snapshot levels are the offline fallback.** (CB accrual drift between publishes is negligible for a
  gauge.) (Run 4, D9: `cbLtvAtSupport` passes unscaled — it is the snapshot day's reading — and `cbAtSupportLevel`
  folds into `overall'`; with no ratio it reads `'safe'`.)
- **Owner control — the C-safe/C-trusted tier.** ⚠ **SUPERSEDED at Multi-viewer M1:** the global
  `viewerPrivacyTrusted` boolean is GONE — the tier is now **per-viewer** (`ViewerSlot.tier: 'safe'|'trusted'`,
  default `'safe'`, part of the synced `viewers` roster). `buildViewerSnapshotPayload(s, tier)` branches on the
  explicit `tier` param (M2 — the fan-out passes each `slot.tier`; M1's `viewers[0]` read was removed). The roster is STRIPPED from the snapshot in BOTH
  branches (safe has no settings; trusted's strip is now `viewers`/`nextViewerIndex`/`removedViewers`/`nostrRelays`) AND from the
  **plan backup** (`exportPlan.ts`). (BL14, G2-A: the plan's goal, `planGoalNetBtc`, rides the trusted settings like the
  plan's six, the strip list unchanged; the safe branch never carries it — § BL14 below.) (BL15: the venue colours,
  `venueColors`, ride the trusted settings too — a conscious expose: a trusted viewer wears the owner's colours, through its
  own sink; undefined until the owner chooses, so they travel only then; the safe branch never carries them, and since BL48 a
  demoted or revoked viewer drops them with the figures. A viewer never
  edits them: its Settings is `ViewerSettings` — YOU, DEVICE, CONNECTION, ABOUT — with no Customization page, no Monthly
  Mode, no colours, no tabs.) SharingPage's tier `<Toggle>` calls `updateViewerSlot(index,{tier})` through `changeSharing`
  (BL74, call 3: the relays read first, then the change, sent at once — nostr.md § Sync Architecture), so a mode flip reaches
  the viewer at once.
- **Viewer hydrate (`viewerSync.ts` — `applyViewerSnapshot` since BL48, after the `revoked` check):** `privacyMode==='safe'`
  → `setViewerSafeSnapshot({safety, thresholds, btcPriceAtSnapshot, hasCbLoan})` + `viewerDataLoaded` +
  `viewerLastSyncAt`, **NO applyViewerSettings/records/strike** (4e; was hydrateSettings) — and since BL48 `clearViewerData()`
  FIRST, so a viewer demoted from trusted keeps nothing of the owner's (§ BL48); trusted/absent → clear the safe snapshot, then
  the existing full hydrate — since the independent check only with the plan in it, else wiped (§ BL48, the apply fails
  closed). **`viewerSafeSnapshot: SafeSnapshot | null`** is a new transient store field
  (partialize-excluded, cleared in `clearViewerData`).
- **Render (`ViewerHomeView.tsx`):** one `useViewerSafety(injectedSafeSnap?)` seam unifies both modes into a
  render shape — safe → `scaleSafetyView(viewerSafeSnapshot, liveBtcPrice)` (live via the app's one feed,
  held by AppShell's `useLiveFeedHold()` — BL64; the one price state since Batch 1b); trusted → `deriveSafetyView(selectSafetyViewInputs(s))` + computed figures. Gauges/pill/
  badges identical; only the SUB-LINES differ — C-safe = plain V1 language + live drop% ("Safe through a ~N%
  dip"); C-trusted = real figures (credit "$X of $Y · $Z available"; Strike/CB "Liq at ~$P · $B balance"). CB
  card gates on the seam's `hasCbLoan` (safe mode's store `hasCbLoan` is a seed default — comes from the
  snapshot). The hook's PURE core is **`computeViewerSafety(safeSnap, livePrice, inputs)`** (safetyView.ts,
  node-tested); the hook is just the three unconditional store reads + `injectedSafeSnap !== undefined ?
  injectedSafeSnap : storeSnap` pick. (Run 4, D7 / D9: the hook adds today's support to the trusted inputs —
  `supportToday(todayLocalISO())`, the clock read kept out of the pure core — and `computeViewerSafety` returns
  `cbAtSupport`: live, with the support price, on the trusted path; the snapshot's ratio, with no price, on the safe
  path; null with none. The CB card's sub-line — here and on the owner's Dashboard — adds `cbAtSupportLine`: whole
  dollars on the trusted path, no price on the safe one, nothing from an older snapshot — and, since Run 4.1 (BL29),
  "over" or "within" in words, by the level: the snapshot's `cbAtSupportLevel`, the owner's verdict, on the safe path.)
  Beside the seam, BL33's **`useNetCoinsToday(safety)`** — net coins today on the seam's TRUSTED figures only (null on
  the safe path): the goal tile's one reading, which Settings → Your plan reads too (§ BL14 below).
- **Owner "Preview as viewer" (`viewerPreview`, transient/NEVER persisted — partialize-stripped, so the app
  can't boot into preview):** the trigger sets `viewerPreview`; AppShell's owner simple-mode branch (J) renders
  `<ViewerPreview/>` instead of the Dashboard/Daily/Monthly fork. **Owner IA — the trigger RELOCATED** from the
  journal headers (the old 👁 button, now retired) into **Settings → Sharing (`SharingPage.tsx`; the link reads "See
  what they see" since the sharing piece's v1.2, and the tiers "Loan health" and "Balances too" there and here —
  `TIER_SEES`; "Safe" and "Trusted" stay the docs' and the code's words)**; it does `setViewerPreview(true); setActiveTab(previousTab);` so leaving Settings (branch H)
  drops into branch J, which shows the overlay while the owner previews (since BL50 AppShell's `previewing` —
  `previewTier`, simple mode only; § BL50). `ViewerPreview` itself is UNCHANGED
  (its banner + Safe/Trusted toggle stay — that is its job). `ViewerPreview` renders the
  REAL `ViewerHomeView` from the ACTUAL `buildViewerSnapshotPayload` — **safe mode injects a locally-built
  `SafeSnapshot`** (`previewSafeSnapFromPayload`, mirrors viewerSync's construction incl. `hasCbLoan ?? false`, and,
  since BL73's run (R1), reads the payload through JSON as the relay delivers it — ∞ as null — so the preview is the
  wire's copy, not the builder's in-memory numbers)
  as `previewSafeSnap`; **trusted mode passes `null`** → the live-derive path (what a trusted viewer's hydrated
  store shows). The renamed `preview` prop hid the settings affordances and the bottom nav until BL50 (a lone
  no-op Home button was dead weight) — since BL50 it draws both as the viewer's device does, his Settings inert
  (§ BL50) — and makes the pill age read the literal `'live preview'` (the owner device's
  `viewerLastSyncAt` is forever null → `relativeAge` would show an endless "syncing…"). A sticky PREVIEW top bar
  names the mode + "✕ Exit preview" AND carries a **Safe|Trusted override** (`override: boolean | null` — the
  preview's own state until BL50, AppShell's `previewOverride` since, so it outlives a visit to the Almanac;
  `effectiveTrusted = override ?? trusted`) — a pure what-if lens that **NEVER writes
  `viewerPrivacyTrusted`**; forcing safe hands the builder the tier — `buildViewerSnapshotPayload(getState(),
  'safe')`, its own parameter since M2 — so the mode is exercised via the REAL builder (fidelity ≡ wire payload
  under the hypothetical setting), and an amber "previewing" in place of "actual setting" flags drift. **Preview
  fidelity ≡ wire payload by construction** (the injected snap IS the safe branch of the payload — pinned by a
  deep-equal test, incl. the forced-safe-from-a-trusted-store override case). The viewer home (real viewer AND
  preview — one shared render path) embeds the full live `PriceChart` (`components/SimpleMode/PriceChart.tsx`,
  public Coinbase candles via `useBtcHistory`, self-fetching, no props/owner-data reads — privacy-clean for the
  viewer by construction) in a `.chartSlot` between the greeting and the pill, replacing an earlier plain-text
  BTC ticker. Since BL65 the chart opens on LIVE there too — the market's price second by second, in whole dollars; the
  strip reads no store, so nothing of the owner's can reach it (`docs/claude/ui.md`, "LIVE on the price chart"). Since
  BL72 its price is drawn bigger there (`hero`), and the home's figures — the pill, gauges, bars and goal tile — ride the
  live price as the Engine's do (`HomeFigures`, `useShownPrice`; on a viewer's device, its own feed): the safe path scales
  the snapshot's ratios by it, the trusted path derives at it (`docs/claude/ui.md`, "Loan figures ride the price above them").
  **⚠ A viewer whose phone knows no price of its own (Batch 1b, F2) never sees a figure at its sample.** One who sees loan
  health gets the owner's last price — `btcPriceAtSnapshot`, in the sealed copy already — and the big price says "as of the
  last update"; one who sees balances waits for the phone's first price, a second or so, once per phone ("No Bitcoin price
  yet. …"): that copy carries none, and gets no new field. From then on the phone's own price stands, live or with its time.
  A price typed on that phone before it was a viewer's says its one line, with "Use the live price": one who sees loan
  health has no other page to take it back on. The greeting sub-line was removed (the pill is the single overall-status
  element — it had duplicated the pill copy verbatim). No sync/publish/persistence/schema change; no store bump.
- **Sharing page extracted → `components/Settings/SharingPage.tsx`** (+ `.module.css`, the FIRST delegated
  subpage; SettingsMain renders `<SharingPage/>` for `settingsPage==='sharing'`, owner-only). YOUR SHARE
  CODE (owner npub + copy) + YOUR VIEWER (list-ready grant card: label + npub + Active dot + the "Show real
  figures" `<Toggle>` [`viewerPrivacyTrusted`] + Revoke-with-confirm; or the add-viewer form). The
  viewer-config store reads + drafts moved out of SettingsMain (only `npubCopied` stays — the Identity page
  also uses it).
- **No store version bump** (additive-with-default). Suite 460 → 470.

---

## Viewer V3 + V4 + V5 — Name Step, Viewer Settings, Role Scaffolding (store stays v19, NO bump)

Three small viewer-side phases. Builds on Viewer V2.

- **V3 — onboarding name step (`ViewerLoginFlow.tsx`).** After the handshake succeeds (`setViewerMode(true)`),
  the flow advances to an internal `step: 'connect' | 'name'` → the name screen (₿ · "What should we call
  you?" · "Just for your greeting — this stays on your device and is never shared." · one field · **Skip**
  + **Continue**, always enabled — empty = skip) → `setViewerDisplayName(name.trim() || null)` → `onDone()`.
  Name AFTER the handshake (don't collect a name for a connection that might fail). Runs for BOTH entry
  points (onboarding fork + Settings access door) for free — it's internal to the flow. No Back on the
  name step (the handshake already succeeded).
- **Store field `viewerDisplayName: string | null`** (default null) + plain `set()` setter. **DEVICE-LOCAL
  PERSISTED, NEVER synced** — the `almanacLiveEnabled` pattern: rides `partializeState`'s `...rest` (NOT in
  the exclusion → survives reloads), absent from `SETTINGS_FIELDS` / `buildSettingsPayload` / BOTH snapshot
  branches. Migrate default `?? null`. Greeting: `ViewerHomeView` renders `Good {timeofday}{name ? ', '+name
  : ''}` (nameless when null).
- **V4 — the stripped viewer Settings (`components/Settings/ViewerSettings.tsx` + `.module.css`, NEW).**
  `SettingsMain` early-returns `<ViewerSettings/>` when `viewerMode` (a viewer never reaches the owner
  menu/subpages/`accessFlow`); AppShell mounts it as `<SettingsMain hideHeader/>` inside `.simpleModeSettings`,
  which supplies the header and its "←" — "← Home" for a viewer (BL47). One FLAT screen (no subpages): **YOU** (Your name — inline edit: tap →
  field + Save/Cancel; empty Save clears to null) · **DEVICE** (Live block height — a LOCAL `role="switch"`
  button, NOT the shared `ui/Toggle` which self-disables in viewerMode; sets `almanacLiveConsented`+`Enabled`)
  · **CONNECTION** (Sync status: green/amber dot + `relativeAge(viewerLastSyncAt)` — since BL96 "Can't reach the relays", amber, while nobody
  answers: a silence keeps the copy, and its time with it; **Refresh now** →
  `await fetchViewerSnapshot()`, spins + disables; the inline error line shows when that ask ends 'unanswered', and
  then alone, until the relays are heard again (BL96 — it compared `viewerLastSyncAt` before and after, so "nothing
  newer" read "Couldn't reach the relays")) · **ABOUT** (Version = build
  string) · **[ Sign out ]** (red, full-width → `window.confirm` → `resetViewerSession()`). **Deliberate
  scope cut: NO theme toggle** (dark-only app). The old ungated Display/About viewer rows are gone.
  `relativeAge` was extracted from ViewerHomeView → `utils/format.ts` (shared by both).
- **Sign-out teardown — COMPLETE + SHARED (`resetViewerSession()` in `viewerSync.ts`).** Extracted from
  AppShell's `resetViewer` (which now just calls it — single source, no drift) and completed:
  `clearViewerData()` → clear wrapped key pair + plaintext migrant → **`setViewerDisplayName(null)`** →
  `setUnwrappedViewerKey(null)` (clears the in-memory holder + cached signer — the key-clear is explicit) →
  `setViewerMode(false)` + `setViewerWriterPubkey(null)` → `setOnboardingComplete(false)` → the device
  becomes UNDECIDED → **the fork renders** (never the empty owner shell). Shared by the Settings Sign-out
  AND the gate escapes (ViewerUnlockGate/ViewerWaitingGate). A sign-out that leaves residue isn't a sign-out.
- **V5 — dormant role scaffolding (`components/Viewer/RolePill.tsx`, NEW).** `useGrantedRoles(): readonly
  string[]` = today literally `viewerMode ? ['viewer'] : []` (derived, not stored — a future snapshot can
  carry granted roles and the derivation widens). `<RolePill roles={grantedRoles}/>` in the ViewerHomeView
  header returns **null unless `roles.length > 1`** — ships invisible. The seam exists so a second role
  (e.g. accountant) is additive, not a rewrite.
- **No store version bump.** Tests: `viewerDisplayName` absent from BOTH payload builders + `resetViewerSession`
  clears name/mode/writer/key/onboarding (472 total). `viewerDisplayName` added to the device-local
  persisted-but-unsynced list.

---

## Owner IA — dashboard-first + 5-icon header cluster (store stays v19, NO bump)

Promotes the owner's top-right header buttons into the **primary navigation** and adds a live owner Dashboard.
**⚠ AppShell's render-ladder auth/unlock/viewerMode gates (branches A–G) are UNTOUCHED** — all changes live in
the owner view-switching branch J (`simpleMode && activeTab !== 'settings'`) and the view components. The actual
viewer (a viewer's device, `viewerMode`) is caught by branch G before J, so viewerMode is untouched by construction.

- **`HeaderNavCluster` (`components/Layout/`, NEW) — the SINGLE 5-icon cluster = owner primary nav**, byte-identical
  on every simple-mode surface: **Dashboard · Journal · Full mode · Almanac · Settings**. The four app icons are
  inline `<svg>` (Full mode = the existing 4-rect grid glyph reused verbatim; Almanac = the existing book glyph
  reused verbatim; Dashboard = a gauge glyph; Journal = a ledger glyph); **Settings is the ⚙ glyph, unchanged**.
  The active surface's icon gets `.iconBtnActive` (--btc accent). Handlers: Dashboard→`setSimpleView('dashboard')`,
  Journal→`setSimpleView('daily')` (enters Journal; the inner `ViewToggle` then flips daily↔monthly),
  Full mode→`setSimpleMode(false)` (into the existing tab shell), Almanac/Settings→the view's existing
  `onOpenAlmanac`/`onOpenSettings`. Rendered in DailyModeView + SimpleModeView headers (`active="journal"`) and
  injected into ViewerHomeView via the `ownerNav` prop (`active="dashboard"`).
- **Dashboard surface = `ViewerHomeView` reused owner-side with TRUSTED-LIVE inputs.** AppShell branch J gains a
  `simpleView === 'dashboard'` case mounting `<ViewerHomeView previewSafeSnap={null} ownerNav={<HeaderNavCluster
  active="dashboard" …/>} …/>`. `previewSafeSnap={null}` forces the trusted live-derive path (the exact data path
  preview-Trusted uses) — **no preview banner, no Safe/Trusted toggle**; owners always see live truth. The ONE
  additive `ViewerHomeView` change (never a fork): optional `ownerNav?: ReactNode` — when present it (a) renders in
  the header actions IN PLACE of the lone ⚙ (the cluster carries Settings), (b) suppresses the bottom Home|Settings
  nav (`{!ownerNav && …}` — since BL50 the preview draws it), (c) pill age reads `'live'` (`preview ? 'live preview'
  : ownerNav ? 'live' : relativeAge(lastSync)` — the owner device's `viewerLastSyncAt` is null). Viewer +
  ViewerPreview never pass `ownerNav` → byte-identical to before.
- **`simpleView` gains `'dashboard'` and it is the DEFAULT** (`'dashboard' | 'monthly' | 'daily'`, default now
  `'dashboard'`). Persisted device-local (rides `...rest`, never synced) → **migrate-default only**: the custom
  merge preserves an existing user's persisted choice; no store version bump. DailyModeView/SimpleModeView/ViewToggle
  prop types widened to the 3-value union (the two journal views still render only for daily/monthly; ViewToggle
  still renders only its 2 buttons). A viewer never reaches branch J (branch G catches it), so the default is
  owner-only-relevant.
- **JOURNAL = the existing Daily/Monthly surface; its inner `ViewToggle` SURVIVES** (NOT subsumed into the cluster).
- **Preview relocated + 👁 retired:** the old header 👁 "Preview as viewer" buttons (DailyModeView/SimpleModeView)
  are removed (dead `setViewerPreview` selectors dropped); the trigger moved to Settings → Sharing (`SharingPage`,
  "See what they see" since the sharing piece's v1.2 → `setViewerPreview(true); setActiveTab(previousTab)`). `ViewerPreview` unchanged.
- **GROWTH INVARIANT — superseded by BL67 (2026-11-25), rewritten at the v2 look (spec `pbloc-spec-v2-look-v1`):**
  **four pages and Settings, on every owner page** — Dashboard · Engine · Journal · Almanac, then Settings at the
  header's right end (§ The owner's header, below). Every future tool becomes an **Almanac face** (the face-registration
  pattern), never a fifth page; the Almanac IS the app's hub. (The five-icon cluster this replaced, `HeaderNavCluster`,
  is gone; the Engine, an Almanac face from BL61, is a page of the header since BL67.)
- Tests: `src/store/__tests__/simpleView.test.ts` (default `'dashboard'`; setter accepts all 3; device-local /
  absent from `buildSettingsPayload`; rides `partializeState`; migrate-default no-clobber). The dashboard's
  live-figures path is the already-green `computeViewerSafety(null,…) → trusted` case in `safetyView.test.ts`.
  The repo has **no component-render harness** (no testing-library/jsdom, zero `.test.tsx`), so the JSX assertions
  (svg-not-emoji cluster, Journal toggle retained, preview trigger in Settings, 👁 gone) are covered by `tsc -b` +
  build + manual — a deliberate scope call (no harness introduced).

---

## The owner's header (BL67 item 2, BL68 — the v2 look; spec `pbloc-spec-v2-look-v1`; store unchanged, NO bump)

- **`OwnerHeader` (`components/Layout/`)** — v2's app bar (`personal-bloc-engine-prototype-v2.html`'s `.appbar`) on
  **every owner page**: the Dashboard (`ViewerHomeView`'s `ownerNav`, now the whole bar in place of its brand and ⚙),
  the Journal's Daily and Monthly (`DailyModeView` / `SimpleModeView`'s `header` prop — they draw no brand of their
  own), the Engine (`EnginePage`), the Almanac and its faces, and Settings (AppShell's `ownerBar`). The brand, then the
  four pages with v2's icons — Dashboard · Engine · Journal · Almanac, the open one marked `aria-current="page"` — and at
  its right end Settings (v2's sliders) carrying the **backup dot** (R2c-2, read in the header itself); on a computer
  (from 1024 px, `COMPUTER_MQ`) a Full mode icon beside it. On a phone (v2's 720 px) the pages take their own row, an
  icon over each name, everything tappable 44 px. On a computer it is **one bar on every page** (v1.1 — the owner's call
  D7): v2's 1240 px column, centred on the screen whatever the page's own (600 px on the journal, 760 on the Engine, the
  full width on the Almanac and Settings), so its tabs never move between pages — 24 px clear of the screen's edges under
  1288 px. **In the page's flow, as v2's bar — never `position: fixed` or sticky.** Drawn by AppShell alone, and only where `ownerHeaderHere` (`!viewerMode && !previewing`): **a viewer's home
  and the owner's preview of it are byte for byte as before.**
- **In v2's look:** the header puts the Engine page's theme on its root (`ENGINE_THEME`, `engineTheme.ts` — v2's
  palette and system font under the app's token names), so the bar is v2's and the page under it keeps the app's.
- **Its ways:** Dashboard and Journal open the journal on that view (`toJournal`), leaving a page drawn over simple
  mode for the tab it was on (`journalTab` — never the Almanac or the Engine); the Journal opens on the view it was
  last on — THIS MONTH stays one tap from the Decision face its link opened — and on Daily from the Dashboard (D4). The
  Engine is a tab of its own (`activeTab: 'engine'` — never persisted; the persisted `previousTab` can hold it, set
  afresh by every way in). The Almanac's, pressed on a face, goes to the grid; on a face v2's **"‹ Almanac"** pill
  (`styles.almanacBack`, in the app's colours: the Almanac page keeps the app's theme) does the same, and the owner's
  Almanac has no "←" row — the header's pages are the way out (a trusted viewer's Almanac and the owner's trusted
  preview keep theirs). Settings', pressed on a subpage, goes to its list — the subpage's one-level back
  (`settingsBackRef`, v1.1 — the owner's call D5); else a page's own button does nothing. Settings keeps its
  "← {page}" row under the header; `backPlace` names **"Engine"** when that is where it returns, and the edge swipe
  from Settings or the grid reveals the page it lands on (`renderSimpleUnder(to)`): the Engine page when the way back
  is it, and plain app-bg when it is the Almanac — the owner's Settings opened there, one tap since the header, used to
  show the journal and land on the grid (v1.1, Claude Code's m2; a viewer's and the preview's under-layer as before).
- **Full mode is a computer's:** `simpleAsDrawn` (`ownerPages.ts`) — the synced setting OR a screen under a
  computer's: a phone or a tablet upright always opens simple mode, whatever the synced setting says; read at the
  screen, **never written** (no effect writes `simpleMode`; only the owner's own choices do — the header's Full mode
  icon and the journal's "Full App →" link, each on a computer alone; full mode's "Switch to simple view"; Settings'
  Monthly Mode on a computer; the onboarding's ways out and a viewer's log-in). **One rule** (v1.1, Claude Code's M1): `useSimpleHere` is the components' one reader of the synced setting —
  AppShell, Settings → Sharing (the preview's button is Monthly Mode's: on a phone it is always there) and Settings →
  Customization (on a phone Monthly Mode shows on and takes no tap: "A phone always shows Monthly Mode — full mode opens
  on a computer.") all ask it; on a phone the synced value is the computer's. Full mode's tab
  bar has no Engine (its guard opens the first tab). **What a phone loses** (no simple-mode home): Living on Bitcoin,
  Smart BLOC and the CB Loan tab's liquidation modeler. Reached on a phone another way: Power Law, Sats, Mining and
  the Emergency console (Almanac faces), the CB loan's fields (Settings), the Advisor's card and month log (THIS
  MONTH's own, the Journal's Monthly), and its sidebar's fields — Settings' Strike Strategy and Coinbase Loan, the
  non-draw payment's day among them while minimums roll (v1.1, Claude Code's m7: a phone could only stamp today, at a
  sign-off).
- Tests: `src/components/Layout/__tests__/ownerHeader.test.ts`, the wiring pins in `backPlace.test.ts` /
  `viewerAccess.test.ts`, `sharingPreview.test.tsx` (PREVIEW ON A PHONE), `ndpField.test.ts`; `e2e/v2Look.spec.ts`.

## BL14 — the goal tile (G1-C, G2-A; batch 1 build 2; store stays v21, NO bump)

Spec `pbloc-spec-batch-1-v1` v0.6 §2.2. The goal and its rule: `engines.md` and `store.md` § BL14; THIS MONTH's goal line
and the faces' words: `almanac.md` § BL14.

- **`src/components/Viewer/goalTileView.ts`** (PURE) — `goalTileView(net, goal)`: `{ value, sub, fill, aria }`, e.g.
  "₿0.500 of ₿2.000", "net coins today · 25%" (or "net coins today · at or past your goal", by the engine's own
  `atGoalOf`), the bar's fill 0..1 (never over full), and the tile read aloud. `null` with no goal or with net coins that
  can't be read. Its figures go through `goalPair` / `netBtcText` (a figure under the goal never prints as the goal; a
  sign before the ₿ — none, since BL51 (Hardening 1's A4-10), on a dust debt that rounds to nothing: "₿0.000 of
  ₿2.000", never "−₿0.000"). 🔴 It never names a plan move — what the plan does at the goal is THIS MONTH's to say —
  and it has no colour verdict: reaching a goal is not a risk level. `GOAL_TILE_TITLE` = "Your goal". BL33: +
  `goalNowView(net, goal)`
  — Settings → Your plan's reading beside the goal field: with a goal it IS the tile's view; with none, net coins alone
  ("₿1.800", "net coins today", no bar; a dust debt never prints "-0.000"); `null` when net coins can't be read.
- **`src/components/Viewer/GoalTile.tsx`** (+ `.module.css`) — pure-from-props: the title, the value, a bar (no width
  transition, the VenueBar / RadialGauge iOS ghost-raster rule) and the sub-line, as `role="group"` with the aria label.
  The card shell is the gauge cards' and the ownership bar's; tokens only (`--btc` for the figure and the fill).
- **The gate (`ViewerHomeView`):** `s.mode === 'trusted' && f && goal !== null` — the owner's Dashboard and a TRUSTED
  viewer's, never a safe viewer's (the safe snapshot carries no amount and no goal), and only with a goal set (read
  through `planGoalOf`). "Preview as viewer" shows each the same way: a safe preview has no tile, a trusted one has the
  owner's. Since BL33 the three conditions are split, unchanged: `useNetCoinsToday(s)` returns null unless
  `safety.mode === 'trusted' && f`, and `goalTileView(netToday, goal)` is null without a goal — the tile reads the
  screen's own `s`, so every mode draws as before, the owner preview's included.
- **The figure: net coins TODAY, the plan's own definition** (`simulation/goal`'s `netCoinsBtc`), at the price shown
  (`useShownPrice`; none known, no tile — Batch 1b): Strike's coins (`getCurrentBtcHeld()`) + Coinbase's AS THE PLAN COUNTS THEM (`planCbCollateralOf` — none
  with the Coinbase loan switched off, D-R2-4; since BL51 the venue bar's `venueCbBtc` reads the same) + cold
  (`getCurrentColdBtc()`), less Strike's balance (`f.strike.balance`) and Coinbase's ACCRUED balance (`f.cb.balance`, 0
  with no loan) — each the read
  THIS MONTH's run makes, so the two agree. THIS MONTH's figure reads the month's decision (a month of Coinbase's interest
  later), so with a loan open it sits a little under the tile's: ₿0.497 against ₿0.500 on the e2e's seed — "this month"
  on one, "today" on the other. Since BL33 the figure is read in ONE place, `useNetCoinsToday` (exported beside
  `useViewerSafety`; `netCoinsBtc` is called once in the file): the tile reads it, and Settings → Your plan reads the same
  hook on `useViewerSafety(null)` — the owner Dashboard's own mount (AppShell's `previewSafeSnap={null}`). The two
  readings can differ only by Coinbase's interest accrued between their renders (`accruedCbBalance` reads the clock).
- **Viewers (G2-A):** the goal rides the trusted snapshot's settings like the plan's six (`VIEWER_SETTINGS_FIELDS` takes
  it; `VIEWER_SNAPSHOT_STRIP` unchanged), and a trusted viewer's tile is drawn from what that viewer already reads. The
  safe snapshot's fixed key list is unchanged (`viewerSnapshot.test.ts`).
- Tests: `src/components/Viewer/__tests__/goalTile.test.tsx` (3 — the words, nothing to show, and the tile rendered with
  `renderToStaticMarkup`; BL33: 6, + GOAL NOW ×3 — with a goal the tile's view, net coins alone without one, nothing
  when net coins can't be read); `planRunWiring.test.ts` GOAL (the gate, the reads — since BL33 in the hook, one
  `netCoinsBtc` call, and Settings reads the same hook); `e2e/goal.spec.ts` TILE (the figure and the share on the owner's
  Dashboard; no tile without a goal; BL33: NOW, RULES and the AT reading in Settings → Your plan).

---

## BL48 — trusted viewers in the Almanac (BL40's second piece; one viewer-side key, store stays v21, NO bump)

Spec `pbloc-spec-trusted-viewers-v1`; the owner's calls V1–V7 (BL48). A TRUSTED viewer opens the Almanac and reads every
face he gets on the owner's figures; a safe viewer never gets in; a demotion leaves nothing of the owner's; nothing a
viewer taps reaches the plan. What the faces do for a viewer: `almanac.md` § Trusted viewers in the Almanac.

- **The tier — `Layout/viewerAccess.ts` (PURE).** `viewerTier({ viewerMode, viewerDataLoaded, viewerSafeSnapshot })`:
  'trusted' or 'safe' by the shape of the snapshot last applied (a safe one sets `viewerSafeSnapshot`, a trusted — or a
  pre-V2 — one clears it), null for the owner and for a viewer before his first snapshot. `almanacOpensFor` — the owner
  and a trusted viewer. AppShell reads both once (`viewerTrusted`, `almanacOpen`).
- **The way in (V7 A).** `ViewerHomeView`'s `onOpenAlmanac`, passed by the viewer's branch only for a trusted viewer —
  the bottom bar reads Home · Almanac · Settings; without it Home · Settings, as before (a safe viewer's). The edge-back
  under-layer (`renderSimpleUnder`) passes the same, so the backdrop is the home the swipe reveals. The owner's Dashboard
  mount has its own nav and no bar.
- **The pages.** For any viewer, Settings and the Almanac are simple mode's pages — Branches H and I read
  `(simpleMode || viewerMode)` — so the owner's synced `simpleMode` (the trusted settings carry it) no longer opens the
  full-mode shell (its tab bar, Tools menu, mode switch, brand menu) on a viewer's device; the mode switch and tab drag
  there wrote the viewer's copy of two synced prefs. Branch I adds `almanacOpen`. And AppShell's hidden-tab guard is
  the owner's full mode's alone — `if (simpleMode || viewerMode || activeTab === 'settings') return;` — so the owner's
  synced hidden tabs (a stored or restored layout can hide the Almanac's) never bounce a trusted viewer's Almanac to his
  home (`backPlace.test.ts` GUARD, and `planEdgesWiring.test.ts` GATE — the guard re-runs on `viewerMode` too; e2e
  FULL MODE, with the Almanac's tab hidden).
- **A viewer the Almanac doesn't open for** — safe, demoted while it was open, or waiting for his first snapshot — is
  taken off it: an effect puts `activeTab` and `previousTab` back to 'living', so Settings never offers "← Almanac". A
  loaded one gets his home on the Almanac tab (Branch G: `!(activeTab === 'almanac' && almanacOpen)`); one still waiting
  has the waiting gate first (in production; the dev server skips the gates).
- **A demotion (V6 A — the downgrade item).** `applyViewerSnapshot`'s safe branch runs `clearViewerData()` before it sets
  the safe block (the wipe clears that block too — the order is load-bearing). `clearViewerData` now also drops
  `venueColors` (the owner's colours — a safe snapshot never carries them; BL44 left what a viewer keeps of them to
  BL48) and `viewerColdMovedByMonth`; it keeps the layout prefs, which a viewer's pages no longer follow. Measured: a
  safe snapshot with the Almanac open sends the viewer home, and the store and what a reload reads hold the seed's
  figures, the default colours and no cold moves (e2e DEMOTE).
- **The apply fails closed.** A trusted snapshot that can't apply leaves the device wiped — never loaded with its safe
  block cleared, which the tier reads as trusted: the Almanac opened for a safe viewer, on the seed's figures (the
  independent review's probe). Twice. Before any of it applies, a payload that isn't an object is refused, whatever its
  mode, and a trusted one must carry the plan (`trustedSnapshotOk`): `settings` an object with the four figures (income,
  expenses, the line, its rate) finite numbers, the start date a string and `hasCbLoan` a boolean; `records` an object
  with `entries` a list; `privacyMode` 'trusted' or none. What an older owner's snapshot may lack — the deletions, the
  Strike block, the collateral and cold figures, the deposit date — still falls back as before, but must be the right
  kind when it's there. A refused one runs `clearViewerData()` and throws: the pre-merge independent check found eight
  shapes (`settings: null` among them, and a bare `42`) that threw nothing and got through. And the trusted branch's
  writes still sit in a `try`: whatever throws part-way wipes and rethrows. Either way the event's catch skips the
  event — without moving the event clock, as after a failed decrypt, so an older snapshot can still apply after a
  refused one. A revocation is checked first: it wipes and returns, never refused. **What the check doesn't promise**
  (the re-check of the fix): a snapshot that carries the plan but lacks a figure beyond it — another setting, the Strike
  block, a collateral figure — lands trusted with that figure at what the device holds, the seed's after a promotion
  (every owner build since the per-viewer addresses sends the Strike block and both collateral figures; one older than a
  later field lacks it, as before — the policy's six settings, the goal, the colours and the cold anchor, the cold
  total, the deposit date); `snapshotVersion` isn't checked (a newer owner's additions are ignored, as before), nor the
  other settings' kinds (they apply as sent), nor the months themselves — not even that each is an object (a month that
  isn't would crash the Ledger). And an owner figure that isn't a finite number (a restored backup's `"5200"`, a NaN)
  refuses every trusted snapshot he sends: his viewers wait, under a hint about their key that doesn't fit. Each is the
  queue's. Pinned by `clearViewerData.test.ts` (SHAPE and CLOSED, on the real store) and e2e SAFE.
- **The apply, exported.** `applyViewerEvent` decrypts, orders, then calls `applyViewerSnapshot(snap)` — the one apply,
  exported so the e2e can hand a viewer page the REAL payload an owner page builds (the dev server skips the viewer
  gates). A no-op off `viewerMode`: an owner device never takes a viewer snapshot over its own plan.
- **The cold moves (V2 A).** The trusted snapshot's `coldMovedByMonth` → `viewerColdMovedByMonth` (persisted, device-
  local, null on an owner device), read by the Ledger through `coldMovedOf` — `almanac.md` § Trusted viewers. BL49: an
  empty map (the owner logged no cold move) stays empty — the column at zero, as on the owner's; a snapshot without the
  field, or a map with no month it can place, none — no column, as on the owner's (`almanac.md` § "→ Cold" always
  shown).
- **"Preview as viewer"** names no viewer: its banner reads "PREVIEW · what your viewer sees — Balances too" (it read
  the first roster slot's label, the owner's own nickname for one viewer). The name fields' examples say "viewer" (the
  owner's ask, BL48). Since BL50 it draws his bar, and a trusted preview's opens his Almanac (§ BL50).
- **Not in it:** the FIRE face for a viewer (V1 — C2 later: the owner's FIRE assumptions synced across his devices and to
  trusted viewers, with the borrow lane); the Engine (BL61 — it draws the owner's amounts: `ownerOnly`); the Ledger's Mining column (F1, the owner's call A: `showMiningInLog` is
  device-local and a viewer's stays off — the owner's is off too; `almanac.md` § Trusted viewers). The price stays each
  device's own quote, as on the viewer home since V2.
- Tests: `src/components/Layout/__tests__/viewerAccess.test.ts` (TIER, OPENS, ONE READ, HOME, PAGES, PUT BACK, BAR),
  `src/components/ui/__tests__/viewerWhatIf.test.tsx` (LOCK, WHAT-IF, ONLY THERE, ONE READ),
  `src/components/Almanac/__tests__/viewerAlmanacWiring.test.ts` (WRITES, WAYS IN, COPIES, PIN, NO WORD, PREVIEW),
  `src/lib/__tests__/ledgerColdViewer.test.ts` (ONE RULE, ROUND TRIP, CHECKED, FACE), `viewerSync.test.ts` (DEMOTE — the
  safe test flipped on purpose: it pinned the bug — COLD ×2, OWNER; its trusted fixtures carry the plan since the shape
  check), `viewerSnapshot.test.ts` (COLD; the trusted top-level key set), `clearViewerData.test.ts` (WIPE, CLOSED,
  SHAPE), `backPlace.test.ts` (GUARD), `characterization.test.ts` (110 persisted keys) and
  `e2e/viewerAlmanac.spec.ts` — the first viewer e2e (PARITY, PARITY LIST, WAY IN, SAFE, DEMOTE, FULL MODE, WHAT-IF,
  MINING, PREVIEW).

---

## BL50 — "Preview as viewer" draws his bar, and its Almanac works as he sees it (the owner's call B; store unchanged, NO bump)

Spec `pbloc-spec-preview-bar-v1`; the owner's call B (BL50), from BL48's live look: the preview didn't show the bar
"Home · Almanac · Settings". It does now, and a trusted preview's "Almanac" opens the hub as his trusted viewer reads it,
on the owner's device and figures, nothing saved. What the hub does under it: `almanac.md` § "Preview as viewer".
- **The bar.** `ViewerHomeView` draws the bottom nav whenever it has no `ownerNav` — the viewer's, and the owner's
  preview of it — and the lone ⚙ the same; with `preview` both Settings buttons are `disabled`: drawn as his device
  draws them, inert, since his settings live on his device (`.iconBtn:disabled, .navBtn:disabled` mute them).
  `ViewerPreview` passes `onOpenAlmanac` for a trusted preview only, so the bar reads Home · Almanac · Settings in
  Trusted mode and Home · Settings in Safe — a safe viewer has no Almanac. The owner's Dashboard mount keeps its own nav
  and no bar.
- **The tier — `previewTier({ viewerMode, viewerPreview, simpleMode, previewTrusted })` (`viewerAccess.ts`, pure).**
  'trusted' or 'safe' while the owner previews; null otherwise — always on a viewer's device, and in full mode: the
  preview is drawn in simple mode alone (Branch J). Settings → Sharing's button is Monthly Mode's alone since BL51
  (full mode shows a line in its place), but the flag outlives a switch to full mode — his own, or his other device's,
  synced — so in full mode it draws nothing and his Almanac tab stays his own. AppShell reads the roster once
  (`viewers[0]?.tier === 'trusted'` — M1: slot 0, as the preview read it) and keeps the preview's Safe/Trusted choice
  (`previewOverride`), so it outlives a visit to the Almanac; an effect drops it when the preview ends.
- **The pages.** Branch J renders `renderPreview()` while `previewing`, else the journal; the edge-back under-layer
  (`renderSimpleUnder`) the same, so a swipe out of the preview's Almanac reveals the preview and lands on it. Branch I
  takes the owner's trusted preview — `… && almanacOpen && previewing !== 'safe'` — with the label alone above its
  header (`PreviewLabel`: "PREVIEW · what your viewer sees — Balances too", sticky — a long face never scrolls the
  preview out of sight; no Exit or toggle there — the header's "← Preview", BL47's `backPlace`, is the way back) and the
  hub inside `PreviewAsViewer` (true), AppShell's one provider of it. A safe preview never gets in: Branch I refuses it,
  and an effect takes it off the Almanac tab (`almanacExit(previousTab)`) and off a way back that names it
  (`previousTab` 'almanac' → 'living': Settings opened inside the hub would say "← Almanac" and open the preview) — as
  when the roster's tier turns safe, synced from his other device, with the Almanac open.
- **What stays the owner's** (declared — the spec's §2.5). His corner notices (Syncing…, ⚠ Too large to sync, ⚠ Plan
  not loaded, Reconnect): his device's, over every page, the preview's as before. The device tools on the hub's faces —
  Mining's list, the Sats converter, the live-height switch — his own, as on his own Almanac. The price: his device's
  quote and mode, as the preview's home always read it.
- Tests: `viewerAccess.test.ts` (⭐ PREVIEW TIER — sixteen states, non-vacuous; ⭐ PREVIEW WIRING — the lens' one
  provider, the sticky label; ONE READ, HOME, PAGES and BAR moved), `seenAsViewer.test.tsx` (⭐ LENS),
  `viewerAlmanacWiring.test.ts` (⭐ GATES, ⭐ CALL SITES; COPIES, PIN and PREVIEW moved), `backPlace.test.ts` (ORDER moved)
  and `e2e/viewerAlmanac.spec.ts` (PREVIEW BAR, PREVIEW HUB, PREVIEW SAVES NOTHING, PREVIEW WAY BACK, SAFE PREVIEW, FULL
  MODE PREVIEW). § Test Suite → BL50's entry.

## BL51 — app updates: the home's card, and "Updates" in Settings (the owner's call A; store unchanged, NO bump)

Spec `pbloc-spec-app-updates-v1`. How a build is offered and applied: `build-deploy.md` § App updates. Here, where it
shows.
- **The card — `components/ui/UpdateCard.tsx`** (+ `.module.css`): "New version ready · Update" at the top of
  `ViewerHomeView`, under its header — every viewer's home and the owner's Dashboard (its `ownerNav` mount); never in
  the owner's preview of his viewer (`{!preview && <UpdateCard />}`): the card is the device's, not his viewer's. It
  shows while the session's state (`lib/appUpdate.ts`, read through `hooks/useAppUpdate.ts`) is 'available',
  'updating' (its button disabled, "Updating…") or 'failed' ("Couldn’t update — check your connection" · "Try
  again"); otherwise nothing. An offer stays on screen through a check, a failed tap's words with it until the next tap.
  Its button is the one tap, `applyUpdate()`.
- **"Updates" — `components/Settings/UpdateCheck.tsx`** (+ `.module.css`): under the build line in the owner's Settings
  → About, and in a row of its own under "Version" in a viewer's Settings (`inRow`). "Check for updates" checks on
  demand; once another build is live, "Update" — the same tap ("Try again" after a tap that failed, as on the card). A
  line under it for every state after the first: "Checking…", "You’re on the latest version", "Couldn’t check — check
  your connection", "New version ready", "Updating…", "Couldn’t update — check your connection".
- **With it, from the queue** (Light): the home's two coin bars count Coinbase's coins as the plan does (Hardening 1's
  A4-1 — § Viewer Experience Revamp, the venue bar); a dust debt reads "₿0.000" wherever the goal's figures print — the
  goal tile and Settings → Your plan, THIS MONTH's and Daily's goal line, "Why this plan?" and Daily's plan note, all
  through `goalPair` (A4-10 — § BL14); Sharing's "Preview as viewer" is Monthly Mode's (§ BL50's tier). And, from BL50's
  live look: Sharing's "Preview as viewer" opens the preview at its top, and "✕ Exit preview" opens his Dashboard at its
  top. The app scrolls `<body>`, and a page change used to keep the offset the last page left — the button sits at
  Sharing's foot, and "✕ Exit preview" rides the preview's sticky bar, so the preview opened part-way down its home
  (measured: 442 px down, its greeting off the screen) and his Dashboard at the preview's offset; BL51 had each of the
  two buttons put the page at its top first. Sweep 3 (3.4): AppShell resets it on every page change — one layout effect
  keyed on the page drawn (`utils/pageTop`'s `toPageTop`), so the preview, his Dashboard after it, and full mode's
  "Switch to simple view" all open at their top; the two buttons no longer call it.
- Tests: `appUpdateViews.test.tsx` (⭐ CARD, ⭐ ABOUT — in every state), `appUpdateWiring.test.ts` (⭐ PLACES),
  `planRunWiring.test.ts` (⭐ GATE, the coin bars), `goalTile.test.tsx` (⭐ DUST DEBT), `sharingPreview.test.tsx` (⭐
  PREVIEW BUTTON), `utils/__tests__/pageTop.test.ts` (⭐ PAGE TOP — BL51's PREVIEW AT TOP, moved by Sweep 3's 3.4),
  `e2e/appUpdate.spec.ts` (UPDATE PREVIEW, UPDATE VIEWER), `e2e/goal.spec.ts` (COINS) and `e2e/viewerAlmanac.spec.ts`
  (PREVIEW AT TOP). § Test Suite → BL51's entry.
