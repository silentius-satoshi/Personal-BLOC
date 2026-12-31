---
paths:
  - "src/store/**"
  - "src/lib/storeVersion.ts"
  - "src/lib/fireInputs.ts"
  - "src/lib/backup/**"
  - "src/lib/store/**"
  - "src/lib/planEvents/**"
  - "src/hooks/useBtcPrice.ts"
  - "src/hooks/useLivePrice.ts"
  - "src/hooks/useClock.ts"
  - "src/lib/liveFeed.ts"
  - "src/lib/liveBtc.ts"
  - "src/lib/shownPrice.ts"
  - "src/lib/appPrice.ts"
  - "src/hooks/useShownPrice.ts"
  - "src/components/Inputs/InputsPanel.tsx"
  - "src/components/CoinbaseLoan/CoinbaseLoanSidebar.tsx"
  - "src/components/LivingOnBitcoin/LivingInputsPanel.tsx"
  - "src/components/Advisor/AdvisorSidebar.tsx"
  - "src/components/Settings/**"
---

# Rules — the store's migrations

Read first, for what you touch: `docs/claude/store.md`, `docs/claude/build-deploy.md` (its store-version bump discipline).

Each rule's full text — its mechanism, measures and history — is in `docs/claude/rules-in-full.md` § `store.md`.

| Constraint | Rule |
|---|---|
| Zustand v7 migration | Removes `customCollateral`; seeds `advisorActualBtcHeld` from it as fallback; adds `cbPaymentStrategy/TriggerPct/TargetPct` with defaults. `cbPaymentStrategy` is inert (no component reads or writes it); the key stays |
| Zustand v8 migration | Adds `btcPriceMode: 'live' \| 'manual'` (default `'live'`); typing a BTC price flips to `'manual'`; `followLive` alone restores `'live'` |
| The live price (BL64); ONE price state (Batch 1b) | ONE feed (`lib/liveFeed.ts`, wired in `lib/liveBtc.ts`): one Coinbase socket — the batch feed while the app is on screen, the per-second only while held (`holdPerSecond`: the Engine while open, the chart's LIVE strip while on screen; nothing else) — at most a price a second on screen; the REST price when it is silent; when neither answers, the app's own site's newest close (`hostClose`: once a minute, never called live); closed while hidden; it sends only its subscribe/unsubscribe for BTC-USD. A price over 10% off waits for one that agrees. The feed alone ends `live`, at 60 s. ONE state (`lib/shownPrice.ts`, read by `hooks/useShownPrice.ts`): live, heard at T, typed or none — the newest price known, never an older one nor a new plan's sample. On the Dashboard, the Journal, the Engine, a viewer's home and Settings' goal line the big price, the loan figures and their words are at it; every level and the crash day (`crashDayNow`, asked nowhere else) at its `level`, never above a price shown (CB Loan, the Advisor: `useTabLevelPrice`). The plan, Emergency and full mode stay on the saved `btcPrice`: written, at the price's own time, by the feed (a 0.1% move or 60 s, live mode only, on its ~10 s snapshot) and by `followLive`, every LIVE tap. AppShell holds the feed and `useLocalDay()`, reading nothing; a screen that ages a figure keeps `useNow`. Pins: `.test`s `liveFeed`, `liveBtc`, `shownPrice`, `appPrice`, `priceReplay`, `onePrice`, `liveWiring`, `useClock`, `liveStrip` (ON SCREEN); `e2e/` `onePrice`, `livePrice`, `liveChart` (PER SECOND) |
| Zustand v9 migration | Adds `lastRecordsSyncAt`; independent per-d-tag watermarks |
| Zustand v10 migration | Adds `nostrLogin` (JSON NIP-46 login) for session restore across reload |
| Zustand v11 migration | Adds `MonthlyLogEntry.btcHeld` (absolute) + `expensesActual`; resets `advisorActualBtcHeld` to month-0 baseline. `collateralAdjustment?` is optional (no bump) |
| Zustand v15 migration | Adds `writerKeyWrapped`/`writerKeyWrapMeta`: device-local, NEVER synced (not in `SETTINGS_FIELDS`/payload). `nostrSigningMethod` gains `'local'`. Both live OUT of the persist blob, in STANDALONE localStorage `personal-bloc-writer-key-wrapped`/`-meta`: seeded at module init, back-filled once from the legacy in-blob location, partialize-excluded; migrate falls back to the standalone seed, not null |
| Zustand v16 migration | Adds `advisorMonthStartBalance` (start-of-month BLOC balance, not the live `advisorActualBlocBalance`), default `advisorMonthStartBalance ?? advisorActualBlocBalance ?? 0`. SYNCED (in `SETTINGS_FIELDS`/payload). Inert (no screen runs the projection); the key stays |
| Zustand v17 migration | Adds `viewerMode` (`?? false`), `viewerWriterPubkey`/`viewerSecretKey` (`?? null`): device-local, NEVER synced (not in `SETTINGS_FIELDS`/payload/partialize-exclusion) |
| Zustand v18 migration | Adds `viewerKeyWrapped`/`viewerKeyWrapMeta` (the viewer key wrapped at rest, `?? null`): device-local, NEVER synced. LEAVES any plaintext `viewerSecretKey` in place (the one-time wrap-setup screen clears it). `viewerUnlocked` is transient (not persisted) |
| Zustand v20 migration | STRIPS `pendingCollateralAdjustment` (in the destructure, so it can't ride `...rest`). SEEDS `strikeCollateralBtc` from the RAW blob BEFORE stripping: `(rawLast?.btcHeld ?? advisorActualBtcHeld ?? 0) + pendingCollateralAdjustment` — a cache seed ONLY (no synthetic dayLog event); `getCurrentBtcHeld` is byte-identical pre/post. `advisorActualBtcHeld` STAYS (synced) |
| Zustand v21 migration | The roster (`viewers: ViewerSlot[]` + `nextViewerIndex`) REPLACES the 5 single-viewer scalars. Clean-cut, NO back-compat: the migrate destructure STRIPS the 5 and always seeds `viewers: []` + `nextViewerIndex: 0`. Both fields (and `removedViewers`, BL74) in `buildSettingsPayload` + `SETTINGS_FIELDS`; STRIPPED from the trusted viewer snapshot + the plan backup. Current store version = 21 |
| Zustand v19 migration | Backfills legacy `monthlyLog` entries with `source:'manual'`/`confirmed:true` (only where undefined); adds `dayLog` (`?? []`) + `cbLtvAction` (`?? 'paydown'`). A `hasCbLoan` user with a `cbCollateralBtc` gets ONE seeded `cbCollateralReading` in dayLog so `deriveCbCollateral` reproduces the pre-migration value; then `cbCollateralBtc = deriveCbCollateral(dayLog, persisted)`. `migrate`/`partialize` are the exported `migrateState`/`partializeState` (unit-testable) |
| Zustand v14 migration | Adds `showPlanIncomeBar`/`showPlanStrikeBar`/`showPlanCbBar` (`?? true`): device-local (NOT synced) |
| Zustand v12 migration | Adds `cbRotateBackPct` (`?? 55`), synced (in `SETTINGS_FIELDS`/settings payload). Inert (no reader); the key stays |
| Zustand v13 migration | Adds `cbLoanBalanceAsOf`/`cbLiquidationPriceAsOf` (ISO date, `?? null`) + `strikeLiquidationLtvPct` (`?? 85`); all three SYNCED (in `SETTINGS_FIELDS`/payload — each `asOf` must travel atomically with its value) |
| `fireInputs` is device-local — in no sync, backup or viewer field list | The FIRE face's inputs: ONE store key, plain `set`, in the blob via `partializeState`'s `...rest` (so encrypted at rest with it when that is on, removed by `wipeLocalPlanData` on an identity forget, reset to defaults by "Reset local data & re-sync"). In none of `SETTINGS_FIELDS`, `VIEWER_SETTINGS_FIELDS`, `PREFS_FIELDS`, `PLAN_EVENT_FIELDS`, nor any payload (`buildSettingsPayload`, the backup, either snapshot tier): never syncs, untouched by a restore, never reaches a viewer. Every reader goes through ONE rule, `fireInputsOf` (`lib/fireInputs`), memoised on the stored object — never once a render (the lens reset would fire every render); a missing, junk or out-of-range field reads its default; no default leans hopeful. No store version bump. Pins: `fireInputsStore.test.ts` (LEAK, LISTS, SETTER, RESTORE, WIPE), `fireInputs.test.ts` (READ RULE, DEFAULTS), `fireWiring.test.ts` (STABLE), the characterization |
| A restore ADDS; its Undo is the settings' (BL74, BL75, Batch 3) | `applyPlanBackup` commits `lib/backup/restorePlan`'s `planRestore` (the preview reads it too) in ONE `set`: the file's `APPLY_FIELDS` (a device in use keeps its prefs), its journal merged INTO this device's, its words on the dated figures each at the time it was said — the balances are worked out, never written. Never a replace, never its "deleted" note applied to what this device holds, never a month re-rolled; one that would lose an entry (`counts.lost`) writes nothing. It NEVER forces the first-pull gate open (open only if the pull is done AND the plan was loaded): a device that had not read the relays would replace their plan and the sharing roster. An entry deleted here comes back only on the owner's word (`bringBack`, by `undoDayEventDeletion`). `restoreUndo` is device-local, cleared by the in-place resets, void under another key; `undoRestore` writes forward, NEVER the journal: a setting only where still as restored; of a dated figure, a mark naming the backup's words alone. Pins: `restorePlan.test` (its sweep), `restoreMerge.test`, `balancesRestore.test`, `fileWords.test`, `restoreGuard.test`, `restoreSync.test` |
