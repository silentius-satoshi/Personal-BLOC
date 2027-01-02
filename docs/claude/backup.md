# Plan export and import — reference

<!-- Moved word for word from CLAUDE.md (BL21). This is the only copy: edit it here. -->

## Plan Export / Backup Tool (EXPORT phase only; store unchanged)

A local, in-hand copy of the owner's plan independent of the relay/sync path — motivated by the
fresh-install settings-clobber incident (the relay was the *only* copy, with no way to get data out).
**Read-only / export-only this phase** — no import/restore (a separate, later, more careful build that
writes to the store + interacts with sync). The nsec key-backup ("save your recovery key") is a
different artifact (Phase 1.5) — not this tool.

- **`src/lib/backup/exportPlan.ts`** (+ `__tests__/exportPlan.test.ts`) — `buildPlanBackup(s:
  StoreState): PlanBackup`, a pure function reusing `buildSettingsPayload` (so future-added settings
  fields flow into the backup automatically) and stripping ONLY the sharing/transport config
  (`viewerNpub`/`viewerPubkey`/`viewerLabel`/`nostrRelays` — re-establishable, relationship-specific,
  not irreplaceable). Bundles the FULL records set (`monthlyLog`, `deletedMonths`, `dayLog`,
  `deletedDayEvents` — the RAW dayLog journal, not just rolled-up months; `cbCollateralBtc` needs no
  special handling since it's a derived cache reconstructable from the exported `dayLog`). Wrapper:
  `{ format: 'personal-bloc-plan-backup', schemaVersion: 1, storeVersion: 19, exportedAt (UTC ISO —
  correct here, a machine timestamp not a user-facing "today"), plan: { settings, records, figureTimes, words } }`.
  **`words` (Batch 3)** — what this device last SAID of each dated figure (the two loans' balances, cold storage), as its
  plan log holds it: its last word, its last typed one, any later one that could still come to stand, and the marks an
  Undo left (`datedWords`, by the tidy-up's own list, `neverDropped`). A restore puts them into the log of the device it
  runs on, each at the time it was said, as a sync would (R4). Words from before Batch 3 are settled first, on a copy. At
  most 16,384 characters (`MAX_WORDS_CHARS`, half the log's budget — the validator refuses more): over it the oldest goes
  first, but never a figure's last word nor its last typed one. A backup's word this device holds leaves as this device's
  own (`file` is stripped): in its own backup it is.
  **`figureTimes` (Restore v1.9)** — `{ said, heard }`, times only: when this device's plan log last said each figure with
  its own date, and when this device was last in touch with the others (`lastPlanEventsSyncAt`, whole seconds, so to the
  end of that second; 0 for never; ⚠ a send counts, though it reads nothing). Kept for an app from before Batch 3, which
  reads a file by them; this one reads `said` alone, and only of a file that has no `words`.
  ⚠ Both are additions, not a new format: `schemaVersion` stays 1; an app from before one reads the file and passes the
  key by (the validator refuses an unknown key of `settings`, never one of `plan`'s own).
  `downloadPlanBackup(s)` serializes + calls the SHARED `downloadBlob` (below), filename
  `personal-bloc-backup-{todayLocalISO()}.json` (the LOCAL date, per the date-fix convention).
- **`src/lib/backup/downloadFile.ts`** (R2c-7b) — `downloadBlob(blob, filename)`, the browser-standard
  anchor/`download`/click/`revokeObjectURL` save, EXTRACTED VERBATIM from `downloadPlanBackup` (the
  iOS-verified original). Two callers: the plan backup + the Recovery Key ceremony's save aids — one
  implementation, so they can't drift. iOS caveat (unchanged): a standalone PWA may OPEN the file rather
  than save it, which is why every download surface also offers a copy/share alternative.
- **`src/lib/backup/recoveryFile.ts`** (R2c-7b, PURE; + `__tests__/recoveryFile.test.ts`) — the ceremony's
  downloadable-backup content. `RecoveryArtifactKind = 'words' | 'nsec' | 'ncryptsec'` — a THREE-KIND union
  (not `(kind, encrypted)`) so the impossible `('ncryptsec', false)` combination is unrepresentable.
  `buildRecoveryFileText(kind, artifact)` = a warning header + blank line + artifact + trailing newline
  (plaintext → "anyone with this file can open your plan…"; encrypted → "(ENCRYPTED) — you need your
  passphrase to restore this…"). `recoveryFileName(kind, today, qr?)` → `personal-bloc-recovery-key[-qr]-
  {DO-NOT-SHARE|encrypted}-{today}.{txt|png}`. ⚠ `DO-NOT-SHARE` is the mitigation for a PLAINTEXT file; an
  encrypted file's mitigation is the passphrase, so its name carries `-encrypted` instead. ⚠ These functions
  HANDLE the secret but never own its lifecycle — never log/persist `artifact` here.
- **`SettingsMain.tsx` — "Backup" subpage** — `'backup'` added to `SettingsPage`/`SUBPAGE_TITLES`; a
  menu row (💾, `!viewerMode`-gated) placed right after "Identity & Security" (recovery-adjacent); the
  subpage is one paragraph + an "Export plan" button (`styles.syncButton`, calls
  `downloadPlanBackup(useStore.getState())`). No confirm (read-only, harmless). Owner-only.
- **Device-local/session fields are naturally absent** (not in `buildSettingsPayload`/the records
  set) — `devMode`, `viewerMode`, `planDirty`, `initialSettingsPullDone`, nostr identity fields
  never need explicit stripping.
- **Import/restore SHIPPED** — see the next section (was deferred here).

---

## Plan Import / Restore (the restore counterpart; store unchanged, NO bump)

Loads a `PlanBackup` file back in: **pick → validate fully → preview in counts → confirm → ONE ATOMIC
apply → normal sync resumes → an Undo for the settings.** Owner-only (mounted inside SettingsMain's `!viewerMode` tree).

**v1.2 (BL75, 2026-12-16 — the closing cut, after Claude Code's run of v1.1).** The restore no longer forces the
first-pull gate open (`applyPlanBackup` (d)); a "deleted" note that holds an entry back is kept whatever its age (R2);
the entries the backup holds and this journal has deleted are said, with one choice — "Bring them back too", off unless
asked (R2, the screen); the "not from this plan" warning asks only of what the backup could have held (the counts); and
the promise "nothing is removed" is checked on the result (`counts.lost`).

**v1.3 to v1.10 (2026-12-18 to 23 — each on a run or a plan of Claude Code's).** What they added and still holds, each in
its place below: a backup holding an entry the journal can't read is refused (`counts.unreadable`; v1.3, widened v1.5); a
month this device deleted that gains an entry is named (`staleMonths`, v1.3), and so is every month whose totals miss an
entry, either way round (v1.10); a bring-back says which signed-off months it opened (`reopened`), the months still
deleted, a balance its reading set, and an error that stopped it part-way (v1.3, v1.5, v1.6); the last step says what
stayed deleted or was left out; an error nothing foresaw is said in plain words, never a step that does not move on; the
preview never says the settings "already match", and names a balance that stays where it differs (`keptDiffering`), in
words true of every way it can stay (v1.6); the Restore screen is drawn on the page's body, outside Settings' swipe layer
(v1.5); what the backup's journal had deleted and this one holds stays, and is said (`counts.stays`, v1.10); and ⭐
HISTORIES, histories the app can make, replayed on the real store (v1.4).

⚠ **What those versions built for the BALANCES is gone (Batch 3).** Until then the last balance any device SAID won on every
device, so a restore had to work out what to say, when to date it, and what to say again once the others' words came in: R4's
clauses, R4b (a balance follows the journal's readings), `followJournal` with its record `restoreFollows`, `placeOf`,
`typedSince`, `latestReading`. Each version mended the last one's cases, and each run found more. Their stories stay as tests
(`balancesRestore.test.ts`, `restoreRows.test.ts`, `restoreDevices.test.ts`), judged by what was really read and typed.

**Batch 3 (BL96, 2026-12-28).** Every device works each balance out by one rule (journal.md § What sets a loan's balance), so
a restore says nothing of its own: it adds the backup's words and entries, and the rule answers (R4). The Undo takes back the
backup's words and nothing else (R5). A file's words are checked before anything is built on them (`validatePlanBackup`). A
figure and its date count as one setting. The preview says when the Coinbase loan will be switched off, and the last step says
to check the balances where the restore set one.

**Semantic — the settings are the backup's; the journal is ADDED (BL74, call 1; spec `pbloc-spec-restore-v1`).**
The imported plan fields are appended as plan events with a fresh ts, so they win the fold (the prefs republish
whole-object) — all but the figures that carry their own date, which are worked out (R4). The backup's journal is merged
INTO this device's, in the same commit, by the journal's own merge with this device as the local side: nothing this device holds is removed, so nothing logged after the backup is lost — on
one device or several. True point-in-time rollback is Phase 4f event-replay; a restore is not it, and cannot be used to
take journal entries back.

⚠ **Until this piece a restore REPLACED the journal** and published the result at once, while the screen said entries
logged after the backup "will merge back from your relays". With one device they did not: the relays then held the
replaced journal too (measured 2026-12-13; `restoreSync.test.ts`'s ONE DEVICE and DELETED STAYS are red on that code).

**The rules — `src/lib/backup/restorePlan.ts` (`planRestore`, PURE; its header is the authority):**
- **R1 ADD ONLY.** `mergeRecords(device, backup)`, with two things kept out of the backup's side: a "deleted" note
  (tombstone) for an entry or month this device HOLDS — the plain merge would delete it — and a month the backup
  numbers the same but holds for ANOTHER CALENDAR MONTH (months are keyed by number from the plan's start date: two
  calendar months under one number come from two start dates; this device's stays, the backup's is counted
  `otherMonth` and not brought in). **What stays though the backup had deleted it is SAID (v1.10)** — `counts.stays`: the
  entries held here under a newer note of the backup's, with their dates, and a month so deleted where no such entry falls in
  it: "1 entry in your journal was deleted in the backup · It stays here. Dated Jun 6, 2026", and again on the last step. A
  new phone that signs in first holds what the lost one had deleted offline; deleting it again in the Journal is one tap, and
  puts its balance right on every device (`restoreRows.test.ts`). Which calendar month: the test reads the two entries' own
  dates (`otherCalendarMonth`): two dates in one calendar month are one month, and so are the plan's month for that number with the month BEFORE it — the app's
  writers have dated one month three ways (`MonthlyLogOverlay`'s 1st, `dailyRouting`'s start day, and before the date
  fix a day or a whole month EARLY in some time zones). Any other two are two months. "The plan's month" is by the
  start date in force AFTER the restore (the file's, where it carries one) — never this device's before it: the first
  restore makes the two start dates equal, and a rule that read this device's answered otherwise the second time
  (measured with start dates one month apart; `restorePlan.test.ts`'s A MONTH APART).
  ⚠ LIMIT: a file whose plan starts exactly one calendar month AFTER this device's cannot be told from the old
  writers' early dates — there its newer month replaces this device's, as a sync's merge (which reads no date) always
  would; the preview's start-date warning shows. The other way round, this device's month stays. "Holds" leaves
  out an entry under this device's own newer note (no consistent journal
  has one; a pull drops it). A note for something this device does not hold is carried, to go on doing its work.
  **One copy per id on each side:** the merge reads the FIRST copy it finds (`find`). The file's side is read just so
  (as a pull would read it); this device's side is read at its NEWEST copy (`newestDays` / `newestMonths`) — read at
  its first, an id held twice lost its newer copy to the file's (measured on v1.1; no journal the app writes holds an
  id twice; `restorePlan.test.ts`'s HELD TWICE).
  **The promise is checked:** `counts.lost` counts what this device holds that the result no longer holds at its own
  copy or a newer one. It is 0 on every journal tried; above 0 the store applies NOTHING and the screen refuses the
  file (`restoreView`'s `refusedLine`). `restoreGuard.test.ts` makes the merge lose an entry to show it.
- **R2 A DELETION HERE HOLDS.** An entry deleted in this device's journal after its last write stays deleted (its
  note is newer than the backup's copy), counted `stayDeleted`. **The note is KEPT whatever its age**: the merge drops
  an old note past the newest 400 of its kind (`NOTES_KEPT`; until Batch 7a, any past 90 days) from its result, and on v1.1 the same file restored again then brought the
  entry back ("twice is once" failed — `restorePlan.test.ts`'s OLD NOTE HOLDS). ⚠ LIMIT: only the merge drops old
  notes, so a device with no key keeps them for good; on a signed-in device what a pull's merge has dropped is gone — every note past
  90 days, until Batch 7a — and an old backup brings such an entry back (BL74's call 2: NOT fixed; the
  preview counts it as brought back and says so for a backup older than 90 days: "It may bring back entries you deleted a long time ago."). So does a recent backup from a
  device that has not synced since the deletion — with no 90-day line — as that device's own next sync would
  (measured by Claude Code's run of v1.2).
  **`deletedHere`** (BL75) — the backup's copies of the day entries that stay deleted, with `counts.deletedSpan` (their
  first and last day): the screen says how many and offers to bring them back. On the owner's word
  (`applyPlanBackup(backup, { bringBack: true })`) the store runs the journal's own undo of a delete on each
  (`undoDayEventDeletion`) AFTER the commit — stamped past its note, so every device keeps it (`restoreSync.test.ts`'s
  BROUGHT BACK TRAVELS); its place in its day kept (`at`), its month re-rolled, the balances worked out again, as that
  action always does — and, of a move of coins, what its delete took out of the total saved with it put back, no more (Batch 3b). Off unless asked: a deletion made here holds (BL74's D1). Months are not offered — a month
  comes back when an entry of it does. ⚠ Each is a real journal action: a brought-back entry's month is re-counted
  and, if it was signed off, reopened — the last step names it (`counts.reopened`, v1.3) — and a month it rolls is
  dropped from the note of months out of step; and one that is then the newest reading to state a balance moves it, as
  after any entry (the done line counts the restore's own settings, not that). One store write per entry — measured in a browser, 200 of 2,000 entries: 1.3 s, and 5.4 s with
  the processor slowed four times (0.13 s and 0.24 s without the bring-back; on the owner's Mac 0.9 s and 3.7 s for the
  store call); a batch is in the backlog.
  ⚠ `counts.lost` reads entries and months by their stamps. It does not see a month the month rule takes for the same
  month and the backup holds NEWER — R1's month-apart limit, and another plan's backup that starts in the same month
  (warned by `noOverlap` where both sides hold day entries; NOT where either holds months only — then that plan's
  newer months replace this device's, with no line to say so: measured by Claude Code's run of v1.2, a named limit).
  **`counts.unreadable`** (v1.3; widened v1.5) — the backup's day entries the journal can't read
  (`unreadableEntry`): a figure it does arithmetic on is not a number it can use, or its date is not a day. Refused: a
  stamp, or an `at`, no clock says (`wholeMs`: a whole number of ms, less than fifty years from now — until Batch 3 any finite one
  passed; but what is said next is said past it, on every device, and past one at 9e15 the phone's own next backup was refused);
  a date that is not a real calendar day written yyyy-mm-dd;
  an amount (draw, paydown, minimum payment, buy, deposit, withdrawal) or a collateral reading that is not a finite
  number; a reading that is not an object, whose Strike balance is not a finite number, whose Strike collateral or
  Coinbase balance, collateral or liquidation price is present and not one, whose Strike LTV is missing or neither a
  number nor blank, whose Coinbase LTV or price is present and neither, or (Batch 3, D1) whose `carried` is not a list of
  figures a reading holds. ⚠ NOT refused, each for a reason: an LTV or
  a price that is BLANK (`null`) — debt with no collateral is ∞, and a number JSON cannot carry prints as null in the
  app's own file (the validator's Hotfix 1 let it through for months); a buy's dollars that are blank (the same way);
  an amount below zero — wrong, not unreadable: nothing breaks, the Journal can delete the entry, and refusing a
  whole backup over one is the validator's call (backlog); a real day still TO COME — a device whose clock ran ahead
  writes one, so the file may be a person's own (it sets nothing until its day: Batch 3).
  The validator lets all of these through (it is outside this piece's fence; the same list there is in the backlog).
  v1.3 refused only a reading with no reading, which throws in the journal's own rule. v1.5: Claude Code restored
  each other shape in a browser and opened every page — text inside a reading crashed the Journal, every Almanac face
  and 8 of 9 tabs; a buy with no amount crashed the Advisor; a paydown as text made a month read "0120"; a reading
  with no LTV rolls a month the app's own next backup is refused for (measured here); a reading dated "abc" sorts
  after every real day, so it is the journal's newest for good — the next entry sets the balances from it, every
  later one sets them back to it, and the Journal, which shows the plan's months up to this one, cannot reach it to
  delete it (measured here, on the store). And a restore only ADDS, so no
  later backup could take the entry out again (on `main`, which replaced the journal, one could). (A
  reading dated on a real day still to come did the same until that day came. Since Batch 3 it waits for it, and the
  Journal lists it under "Dated ahead", where it can be deleted.) Above 0 the store
  applies NOTHING and the screen refuses the file at its read; counted on everything the file carries, held back or
  not.
- **R3 SETTINGS.** Every `APPLY_FIELDS` key the file carries (the validate↔apply split below is unchanged), each
  through `incomingSetting` (lib/venueColors — the one rule for a setting on its way in). Two exceptions: R4, and **on
  a device IN USE the five prefs (`PREFS_FIELDS`) stay this device's** — a backup's are an older taste, and its
  `simpleMode` swapped the shell under the Restore screen itself: on a computer the two layouts mount `SettingsMain`
  in two places (`AppShell`), so the screen vanished mid-restore with no last step and no Undo in sight (measured;
  `e2e/restore.spec.ts`'s THE SCREEN STAYS). A device NOT in use takes the file's prefs, as before
  (⚠ there the shell can still swap under the screen — older than this piece; its last step carries no count and no
  Undo).
  **IN USE** = this device has loaded a plan (`planLoaded`) or holds anything in its journal: an entry, a month, or a
  "deleted" note (v1.2 — a device that deleted all it logged is not a new device: its notes hold the backup's entries
  back, and on v1.1 the screen read "the backup becomes its plan — 1 entry" and gave none). ⚠ `planLoaded` is the
  sync's word (5c): a device with no key never sets it, so it is in use by its journal. A no-key device with settings
  typed and nothing logged is a new device to a restore, as before this piece: the backup becomes its plan, every key
  (its dated figures by R4, as everywhere).
- **R4 A DATED FIGURE IS NOT WRITTEN: IT IS WORKED OUT (Batch 3).** The two loans' balances and cold storage. The backup
  carries what its device last SAID of each, and when (`plan.words`). A restore adds those words to this device's log
  (`fileWords`) and the backup's entries to its journal, as if the backup's phone had synced one last time; then each
  balance is what the app's one rule makes of the two (`figureIn` → `settleBalance`: the newest reading that states it,
  unless one was typed for a later day, or for that day later on), and cold storage is the later word. So a phone restored
  before its first sync ends as one that signs in first; the same file twice is once; what was read or typed later, here or
  anywhere else, stands; and nothing is left to settle when the others' words come in.
  - **The words.** Each goes in at the time it was said — never as said now — with an id the app makes (the file's are never
    used) and `file: true`, by which an Undo and the balance rule know it. One this log holds already (same figure, date,
    time and speaker) is not brought twice (`saidIn`); one an Undo took back counts as not said, so the same file restored
    again after it brings its balance back. This device's own words from before Batch 3 are settled first, on its journal as
    it stood, as a journal action would (`own`), and stay its own. A note the restore has to make rests on the backup, so it
    is `file` too.
  - **A file from before Batch 3** holds no words: its figure alone, with its day. That figure counts as READ where the newest
    reading of the file's own journal gives exactly it, for exactly that day (the entries then say it, and the word is only a
    note), else as TYPED. It was said when the file says (`figureTimes`, v1.9 on) or, failing that, at the end of its day —
    no later than the backup was made. One with no date was never typed (the app dates whatever is): a note, older than any word. A date
    that is a moment is read as its day; what is no day at all, as no date. One it never had (0, undated) says nothing.
    ⚠ LIMIT: two such figures for one day are told apart by that time alone — 20 wrong in 10,000 balances for a file with
    `figureTimes`, 45 for the oldest kind (BENCH 3, test-suite.md). A new file: 0.
  - **Checked first (D1).** `validatePlanBackup` refuses a word for any other field, or with a part of the wrong kind; past it,
    `fileWords` still takes the dated figures' alone. On the core as first built a doctored file put a viewer of its own on
    the sharing list. With an entry the journal can't read (`counts.unreadable`) nothing is worked out, for nothing is applied.
  - **Coinbase's liquidation price is in no restore**: the file's stored pair is left out, and every screen works the price out.
  - ⚠ The figures the journal's actions set that carry no date of their own (the NDP's last-paid date, the month's start
    balance) are the file's, by R3; and so, on every device, is a setting with no date (income, the start date, a policy, the
    Coinbase loan's switch).
- *(R4b — a balance follows the journal's readings — is R4 itself since Batch 3.)*
- **R5 THE UNDO IS THE SETTINGS.** `undo` — each field the restore changes, before and after, in units that go back
  together (`x` with `xAsOf`). ⚠ Never the journal: taking an entry back is a delete on every device, and a device
  cannot tell an entry the backup brought back from one the relays held and had not delivered yet.
  **Of a dated figure it takes back the backup's words, and those alone (Batch 3, D5; `undoMarks`).** Nothing is said again. A
  MARK goes into the log (`by: 'none'`) that names each word the restore brought (`RestoreUndo.words`, by the tail of its id);
  a word a mark names is said by no one (`takenBack`, `planEvents/fold`). What was typed anywhere else — before those words or
  after them, heard of here or not — stands, and of a loan the restore didn't touch nothing is noted. The measure: once every
  device has synced, each balance is what it would be had the backup's words never come; the entries it added stay. ⚠ Named by
  id and not by time alone: the backup's own phone may be alive, and its word of that same moment must stand. A mark is written
  for every figure the restore brought words of, also one it did not change: they would count again once an entry goes. It
  carries what stands without them — for an app from before Batch 3, which goes by the log's last word, and for a plan that
  says the figure nowhere else.
  **So a balance the journal sets is left alone (the owner's call B, 2026-12-20).** The backup's readings stay in the journal,
  and the newest goes on setting it. `undoRestore()` names it in `stays`, and in `moves` one that went to another figure than
  the old or the restored (a newer reading, or the same backup restored on another device too); the card says which. An Undo is
  promised only where something would go back (`counts.undoable`: `goesBack`), and offered only while something would
  (`undoPutsBack` — a newer reading can come by a sync since; the card then doesn't show). Until Batch 3 it put such a balance
  back, and the next entry took it away again: 3 in 4 Undos of the replay.
  **An Undo left by the version before** named no words. They are found by what they say, and by the mark all that restore wrote ends
  in, its settings too (`unnamed`): the same balance typed on another device that day ends in its own, and stands. What settles one
  is named with it (`wordsOwed` says it again as typed, a millisecond on, under the same mark), heard of or not: this device may have
  tidied the word away, while another holds it still, or settles it yet — and unnamed, it brought the balance back after the Undo.
  **A balance typed on another device before ITS update** has no `by`, and counts only while it is the last word. Heard under a backup's
  later one, it is settled as this plan alone would (`wordsOwed`, by its own words), so that the Undo leaves it.
  ⚠ A second device that restores the same file AFTER hearing of the first brings nothing (twice is once). So undone on the first,
  the balances go back on both, as the settings do. (Before it has heard, it brings words of its own, and they stand.)
  **One mark a figure is enough.** A mark takes over what this plan's own marks before it name (never a backup's: that one can be
  taken back itself), and the log's tidy-up lets go of a mark once a later one names all it does (`neverDropped`). Kept for good,
  one for every restore undone, they filled the log: from the 33rd nothing of the plan could be sent, and no screen said so
  (measured 2026-12-28, through the app's own sync). ⚠ LIMIT: a mark names a hundred words at most (`MARK_NAMES`; its own restore's
  always, every one). Past a hundred undone restores the oldest names go for want of room, and a device that was away since then can
  say such a word again.
- ⚠ **No month is re-rolled** (as on a pull). A month this device rolled AFTER the backup, that gains a monthly entry
  from it, keeps totals that don't count the entry until its next edit: `counts.staleMonths` names them and the screen
  says so. The other way round, too (v1.10): a month whose entry is the BACKUP's, rolled there later, does not count what only
  this device holds — logged or corrected here since, or deleted there and staying (R1). So does a month this device
  deleted, whose backup copy its note holds back (R2), that gains an entry (v1.3): the entry is counted in no month until the month's next edit rolls it again (a re-log lifts the note) —
  `counts.staleDeleted` names those apart (v1.5), and the last step says of them "Month N is deleted in your journal,
  so what was brought back for it isn't in any month's totals yet", not that its totals "may not count every entry". Re-rolling inside a restore would roll under the backup's start date — the 5c incident's path.
- ⚠ **So a restore does not repair a month this device damaged after the backup** — rolled under a start date changed
  by mistake, or deleted when its entries were moved out of it: the newer copy, or the deletion, stays (R1, R2). The
  start date itself comes back with the settings; the preview warns that it changes and the last step says the months'
  totals may be out of date. Before this piece a restore did repair them, by replacing the journal — and lost every
  entry logged since. A repair that keeps both (re-roll the months on a tap, after the restore) is in the backlog.
- **The counts** (`RestoreCounts` — read off the merge's own result): per kind `broughtBack` / `updated` (the backup's
  newer copy of the same entry) / `already` / `kept` / `stayDeleted`; the dates of what comes back; `settingsChanged`
  (a figure and its date are ONE setting: Batch 3); `undoable` (a record will be left: something would go back, R5);
  `startDate` (a device in use getting another start date); `datedKept` (R4: the dated figures that come out as this device
  shows them); `staleMonths`;
  `noOverlap` (the file may be another plan's — v1.2's rule: asked only of what the backup COULD have held, an entry
  first logged at or before the backup was made (`orderTs`; a month by `loggedAt`) — a new device that logged one
  entry today is not warned about its own backup; an id is shared when both sides know it, as an entry or as a
  "deleted" note; where both sides hold day entries they alone are the evidence, because months match by number and
  any two plans that start in the same month share every number; an empty backup never warns); `inUse` (a device not
  in use gets no counts: the backup simply becomes its plan); since v1.2 `deletedSpan`, `lost` and `revived` (the
  deleted entries brought back on the owner's word — 0 from `planRestore`, set by the store's apply); and since v1.3
  `unreadable` (above 0, refused) and `reopened` (the signed-off months a bring-back opened — [] from `planRestore`);
  and since v1.5 `keptDiffering` (the dated figures left as this device's that DIFFER from the backup's, by their
  setting's name — `datedKept` also counts pairs that are the same, so it cannot drive a line), `fromReadings`
  (v1.6: the figures that move, and not to the backup's own — the journal has a newer reading), `staleDeleted`,
  `revivedMoved` (the balances a bring-back's readings set again) and `bringBackStopped` — the last two from the
  store's apply, which also recounts `months.stayDeleted` after a bring-back (a month it rolled is back); since v1.10
  `stays` (R1: held here though the backup had deleted it); and since Batch 3 `balancesSet` (a loan's balance or the cold
  total isn't what this device showed, or a bring-back's reading set one: the last step says to check them) and `cbLoanOff` (the Coinbase loan is on here and
  off in the backup), and `undoableAnyway` (an Undo has something to put back whatever is brought back).

- **`src/lib/storeVersion.ts` (NEW, zero-import):** `CURRENT_STORE_VERSION` — the SINGLE store-version
  constant, consumed by the persist `version`, `exportPlan`, `demoSeed` (`DEMO_SEED_STORE_VERSION`), and
  the validator's gate. `e2e/helpers.ts` keeps its own pinned literal (Playwright can't import `src/`).
- **`src/store/settingsFields.ts` (NEW, zero-import):** `SETTINGS_FIELDS` lifted out of
  `hydrateSettings`' closure (single source; 4e retired `hydrateSettings` — its two successors whitelist subsets:
  `hydratePrefs` PREFS_FIELDS, `applyViewerSettings` `VIEWER_SETTINGS_FIELDS`). Two derived subsets:
  **`VALIDATE_WHITELIST`** = `SETTINGS_FIELDS − {viewers, nextViewerIndex, removedViewers, nostrRelays}` (a file key
  outside it → reject as tampered/foreign — the transport fields must never be restored), and
  **`APPLY_FIELDS`** = that `− backupVerifiedAt`.
  **Phase 4b partition** (for the event-sourced plan core): **`PREFS_FIELDS`** = `[tabOrder, hiddenTabs,
  simpleMode, btcBuyingUnit]` (+ `venueColors` since BL15 — five) (device-taste, stays whole-object LWW on `prefs:v1` — a stale clobber is
  cosmetic + self-corrects) and **`PLAN_EVENT_FIELDS`** = the other **33** (event-sourced). `33 plan + 4
  prefs = 37 SETTINGS_FIELDS`. ⚠ AMENDMENT to the 4a design lock's §3: `backupVerifiedAt` (R2a-1, joined
  the synced set after the lock was written) is a PLAN field. `PlanField = Exclude<SettingsField,
  PrefsField>` and `PLAN_EVENT_FIELDS` uses a **type-guard filter predicate** (`(f): f is PlanField`) so
  the array narrows to `readonly PlanField[]` — a naive `.filter()` widens the element type and would make
  `PlanField` the wrong (too-wide) union.
- **⚠ THE CRITICAL VALIDATE↔APPLY SPLIT.** `backupVerifiedAt` **is** in the validate whitelist (every
  export carries it — must not reject) but is **NOT** in `APPLY_FIELDS` — `applyPlanBackup` **never
  writes it** (and `keyProvenance` is never in the payload). *The stamp attests KEY custody, not plan
  data — a backup restores a plan onto whatever key the device holds.* Without this, importing any
  export onto a generated-unverified key would open R2a-1's eleven gate sites for an un-backed-up key.
  A gated key imports fine (data lands local-only, engine gated) and **stays gated** — the gate opens
  only via the real ceremony. Pinned by tests.
- **`src/lib/backup/validatePlanBackup.ts` (NEW, PURE/node-tested):** `validatePlanBackup(raw) → {ok,
  backup, summary} | {ok:false, reason}`. Imports only `CURRENT_STORE_VERSION`, `VALIDATE_WHITELIST`,
  and TYPE-only `PlanBackup` (so it never pulls useStore). Checks (all before any store touch): format
  string · `schemaVersion===1 && storeVersion===CURRENT_STORE_VERSION` (**lean-reject** mismatch,
  version-honest message) · every settings key ∈ `VALIDATE_WHITELIST` (unknown/transport → reject) ·
  four record collections present + per-event/entry shape-checks (Hotfix 1: a month's `strikeLtv` is a number OR
  null — JSON's form of an ∞ LTV, Strike debt with no collateral recorded, which the app's own export carries; a day
  event's optional `at` is a finite number) · **the backup's words** (`plan.words`, Batch 3's D1; a file from before has
  none): each a word for one of the two balances, cold storage or a date of theirs, every part of the right kind and no part
  it doesn't know — the figure finite, the day a real one (cold storage's a moment), the time a whole number the log can still
  go past (`wholeMs`), `by` one of its three or none, `of` a list of the names an Undo or a note gives (none longer than an id's
  tail; a note's at most fifty, `MAX_NOTE_NAMES`, a mark's 128: with no end to them no backup could be made on that device again,
  or the log would hold more than can be sent) — at most a hundred words of one figure, for this restore's Undo names every one in
  one mark, and 16,384 characters in all; else the file is refused, as for an unknown setting (they go into the log every device follows) ·
  **tombstone maps accepted as
  `Record<string,number>`** (JSON stringifies `deletedMonths`' numeric keys — do NOT reject on key
  typeof) · counts capped ≤100k (OOM guard) · `ImportSummary` (exportedAt + counts + income/expenses/
  balances preview).
- **`applyPlanBackup(backup, opts?) → RestoreCounts` store action (`syncSlice.ts`) — ONE atomic `set()`** of what
  `planRestore` worked out on the state as it is at the call: (a) the settings (R3) as scalar writes + appended
  plan events at ONE ts (every plan field the file carries, changed or not — the backup's settings win the fold), and the
  dated figures as they come out, with the backup's words in the log at their own times (R4); (b) the merged journal (`monthlyLog`/`deletedMonths`/`dayLog`/`deletedDayEvents`;
  per-entry `btcHeld` carried verbatim as historical ledger); (c) `cbCollateralBtc`/`strikeCollateralBtc` folded from
  the MERGED `dayLog` in the SAME commit (the `setDayLog` discipline); (d) `planDirty`/`recordsDirty` (+ `prefsDirty`
  when a pref was restored) + `planLoaded` (5c). **⚠ THE FIRST-PULL GATE IS NOT FORCED OPEN (BL75).** It was set
  `true` "to let the publishes proceed at once"; now `initialSettingsPullDone` stays open only where this session's
  pull is done AND the device had loaded its plan — else it is shut again, and the restore's publishes wait for a pull
  that reads the relays first (the next sync: `useNostrSync`'s dirty retry, first try 5 s on while the app is open —
  the slice cannot start one, `syncNow` needs the hook's `nostr`). Forced open, a device that had not read the relays'
  plan replaced it with its own log, which holds no sharing roster (a backup never carries `viewers`,
  `nextViewerIndex` or `nostrRelays`): the roster was gone from the relays and the next viewer added got slot 0's key
  again (Claude Code's C1, in four starts; `restoreSync.test.ts`'s FIRST PULL EMPTY and NEW DEVICE, `restoreMerge.test.ts`'s
  FIRST PULL). A device with no key never opens the gate and publishes nothing, as before. ⚠ WHAT IT LEAVES: (i) the gate opens again after ONE pull, whatever that
  pull found (`syncNow` sets it "regardless of pullOk") — if that pull, too, returns nothing while the relays do hold
  the plan, and none was ever seen here, the restored plan goes out and replaces it, as "Start a new plan" would (a relay that
  refuses the question or runs out of time has not said it holds none: it is asked once more, and is not written to while it stays
  silent; what it held is merged in once it answers: the sharing piece), and the journal's manifest is
  rebuilt from an empty listing, so a page the relays hold drops out of the list for new devices until a device
  holding its entries syncs (the same on `main`: Claude Code's run of v1.2). Two more it left were the sharing piece's, and are
  settled (BL74, call 3; nostr.md § Sync Architecture): the journal's publish before the session's pull fed this device's roster
  as it last knew it — no viewer is fed but on a list a pull has read now; and THE SHARING WINDOW — a signed-in device whose first pull found
  nothing, and that then restores, shows an empty sharing list, and an Add there took slot 0, another viewer's key — a change
  reads the relays first now, and a new viewer's number is random (BL86), so no one gets another's key. What stays: relays that
  answer and don't hold the old list look like a new key's; (e) `restoreUndo` — the Undo's record, with the ids of the words it put in the log (`words`) — where `planRestore` says one is left (`counts.undoable`: the device
  was in use and something would go back), else null (an earlier record is replaced). ⚠ Never on a signed-in device that had
  not loaded its plan (`planMissing`), journal or not: its settings may be the seeds, and an Undo would write them
  forward (5c). A device with no key gets one (it is in use by its journal — `restoreMerge.test.ts`'s NO KEY). The
  screen's "You can undo the settings change afterwards" is said on the same word (`restoreView`'s `undoPromise`) —
  never because settings change alone; and with "Bring them back too" on, only where a setting that is no balance goes back too
  (`undoableAnyway`: an entry brought back can be the reading that sets the balance); (f) REFUSED — nothing written — where `planRestore` counts a loss
  (`counts.lost`), or where the backup holds an entry the journal can't read (`counts.unreadable`, v1.3); (g)
  `opts.bringBack` — after the commit, `undoDayEventDeletion` on each of `deletedHere` (R2: a journal action each, so the
  balances follow the entries that are back); returned: `revived` (the
  entries back in the journal), `reopened` (the signed-off months it opened — read AFTER the commit, so a month the
  backup returned signed counts) and `staleMonths` less the months it rolled (v1.3); and since v1.5 the months still
  deleted (recounted), `staleDeleted` less the months it rolled, `revivedMoved`, and `bringBackStopped`: an error
  inside the bring-back comes after the commit, so it is caught there (v1.6: the last entry back is then not counted
  as rolled — the journal's undo sets the entry before it re-rolls — and its month is named as one whose totals may lag) — the restore stands, the publishes are still
  kicked, and the last step says how many entries are still deleted (before, the screen said "Can't restore this
  file" over a restore that had been applied). Then kicks `publishPlanEventsNow()` + the records
  publish (both
  gate/auth/viewer-guarded → no-op for a gated/unauth/viewer key, and while the first-pull gate is shut); restored
  prefs ride the next sync.
- **The Undo — `restoreUndo` + `undoRestore()` + `dismissRestoreUndo()` (`syncSlice.ts`).** The record
  (`RestoreUndo`: when, the backup's date, the key the device held, the units) is ONE device-local store key, in the
  blob via `partializeState`'s `...rest` like `fireInputs`: in no sync, backup or viewer field list, no store bump.
  `undoRestore` writes FORWARD, in one `emitPlanSets`: each setting back as a new plan event, only where every field of its
  unit still reads what the restore wrote (a setting changed since — here, or on another device and pulled — is the newer
  word and stays); and for the dated figures the marks alone (R5), whether or not they changed since. The record holds plan fields only (it is made on a device in use, which keeps
  its prefs), and never a unit with a number JSON cannot carry (NaN, ±∞: it goes through JSON at every reload, and
  would come back null). It returns
  `{ putBack, left, stays, moves, follows }` — `stays`, the balances the journal goes on setting; `moves`, those that went to
  another figure; `follows`, how many of both — never touches the journal, and uses the record up. A record made before Batch 3
  has no `words`: the words that say what it wrote are then the ones it takes back. The record is the plan's it was made on: the
  two in-place resets of the plan clear it (`clearViewerData`, `resetPlanToSeeds`); it carries the key the device held,
  and under another key — or on a signed-in device that has not loaded its plan (5c: the Undo is a plan edit) — it is
  never offered and is dropped unused. ⚠ `identitySlice` is not touched: the key's own teardown (`setKeyProvenance(null)`
  — a rolled-back mint, Disconnect) is covered by the key in the record, and Disconnect removes the blob.
- **`RestoreBackupFlow.tsx` (+ `.module.css`):** ceremony-style overlay (`{onClose}`, own
  `.overlay`/`.modal` z-index 99999; owns the screen so no back-chain/edge-swipe escapes mid-restore). Drawn through
  a PORTAL to `document.body` since v1.5 (the pattern of MonthlyLogOverlay, DraggableSheet and Snackbar). ⚠ Inside
  Settings it was not the screen's: EdgeBackGesture's `.page` has `will-change: transform`, which makes it the
  overlay's containing block (`ControlDock` names the trap), and its 20 px swipe zone lies above the page — at
  320×568 the modal's top was 22 px off the screen, and two swipes from the left edge left the Backup page and then
  Settings, closing the restore without a word (measured by Claude Code and again here; ⭐ THE DIALOG HOLDS). The
  same trap holds NostrAuthGate, ViewerLoginFlow and RecoveryKeyCeremony where Settings mounts them (ui.md's list;
  not this piece's). Steps `pick → validating → summary → applying → done
  → error`; `<input type="file" accept="application/json">` + `FileReader.readAsText`, 10 MB cap before
  parse. The summary is the PREVIEW: `planRestore`'s counts on the device as it is when the file is read, said in a
  few plain lines (the owner's word, 2026-12-15: consumer-friendly and simple) — what comes back (with its dates),
  that nothing is removed, how many settings change ("No settings will change", never "already match the backup":
  a balance this device keeps can differ — then a line under it names it, "Your Strike balance here is kept, not the
  backup's" — but not with the switch on, for an entry brought back can be a newer reading than the one that sets it, and
  the last step says what it did); "to the backup's" only where every figure that moves is the backup's (`fromReadings`);
  one more line each only for what is deleted here and for months
  left out; a warning only when one applies (the file seems another plan's — `noOverlap`; the start date changes; "The
  Coinbase loan will be switched off." — `cbLoanOff`, Batch 3; the backup is over 90 days old and brings something back). **What is deleted here (BL75):** "N entries in the backup are
  deleted in your journal", their dates, and the screen's ONE choice — a `Toggle`, "Bring them back too" ("it", for
  one), off unless asked. "Are deleted in your journal" — never "you deleted" (a deletion can come from another
  device) and never "since the backup" (it can be older than the backup: v1.1 said so wrongly). "Nothing is missing
  from your journal" is never said beside it. Deleted months are said ("N deleted months stay deleted") and not
  offered; with the switch on the line adds ", unless an entry you bring back restores it" (v1.5 — an entry brought
  back rolls its month again). A restore that would lose anything this device holds is refused at the file's read and again at the tap,
  and so is a backup holding an entry the journal can't read (v1.3). An error the checks did not foresee is said in
  plain words — at the read "This backup can’t be read. Nothing was changed.", at the apply `failedLine` (true before
  the commit and after it: the restore only adds) — where `main` and v1.2 left "Checking backup…" or "Restoring…" for
  good. A device not in use gets one sentence ("Nothing is logged on this
  device yet, so the backup becomes its plan" — not "no plan": a no-key device may hold settings typed by hand). No
  amount is shown.
  The apply runs `planRestore` again at the tap; the last step says what it did — what came back, and what stayed
  deleted or was left out, months included ("Nothing was missing" only when nothing else is said; v1.3 — v1.2 said it
  after a preview that had said a deleted month stays deleted), which signed-off months a bring-back opened ("Month
  3 is open again and awaits sign-off"), and since v1.5 a balance the bring-back set ("Your balance was updated from
  your newest reading." — v1.6's words: the reading may be one the restore brought in) and a bring-back that stopped
  on an error (said whenever it stopped, v1.6: also where every entry is back) — says when months' totals may be out of date (a start date that changed; else a
  month that gained entries — the no-re-roll ⚠ above), and offers the
  Undo ("Undo puts N settings back as they were before this restore. Your journal isn’t touched." — after two
  restores that is the first one's settings, and the journal clause holds whether or not an entry came back). **Where the
  restore set a balance (`balancesSet`) it says one more sentence (Batch 3, `balancesLine`):** "Check your balances: this
  backup is from Dec 15, and a newer one from another device comes with the next sync." — the second half only on a device
  that syncs (signed in, past the backup gate), for one with no key hears of none; the year is said where it isn't this one. It goes once the Undo is tapped.
  **After an Undo** each balance that didn't go back is named, with what sets it now: "Your Strike balance stays: your journal
  sets it.", or "… is now the newest one in your plan." Every
  word is `restoreView.ts`'s (PURE: `previewLines`, `bringBackLabel`, `refusedLine`, `failedLine`,
  `previewWarnings`, `newPlanLine`, `undoPromise`, `doneLine`, `balancesLine`, `doneNote`, `undoOffer`, `undoneLine`). ⚠ `already`, `kept` and
  `datedKept` are counted and not shown: "Keeps everything on this device" covers the first two, and a
  figure that is the same on both sides needs no line (one that differs has `keptDiffering`'s — never of cold storage,
  whose kept figure is an anchor: the balance shown is the anchor plus the cold moves after it, which a restore can bring in). Mounted from the SettingsMain **Backup** subpage via a `restoreOpen`
  boolean beside "Export plan"; owner-only by construction. **`RestoreUndoCard.tsx`** — the Undo wherever a restore
  can be seen: the last step, and the Backup page (`dated`: it says when, and has Dismiss) for as long as the record
  is held, through a reload. It counts what would go back as things stand (`undoPutsBack`: a figure and its date once, a
  balance the journal sets not at all), and shows nothing where that is 0.
- **Tests:** `validatePlanBackup.test.ts` (round-trip of a real `buildPlanBackup`, all rejections,
  string-keyed `deletedMonths` accepted, the gate test, + a drift-guard pinning `VALIDATE_WHITELIST`/
  `APPLY_FIELDS` against `buildSettingsPayload` keys); `fileWords.test.ts` (Batch 3 — ⭐ A FILE'S WORDS: which are refused,
  the ids, the app's own full file, `carried`); `applyPlanBackup.test.ts` (gated key stays gated,
  transport untouched, the first-pull gate NOT forced open, caches match the imported dayLog); `restorePlan.test.ts` — the
  rules (R4's cases each in what a person sees), and a 900-pair seeded sweep, 300 of its worlds enriched since v1.3 with
  every kind of entry, signed-off months, edits since and stamps ahead of the clock (⭐ THE COUNTS ADD UP, ⭐ NEXT ENTRY KEEPS
  IT: the journal's next action moves no balance after a restore); `restoreMerge.test.ts` — the store's commit, the
  bring-back and the Undo, and ⭐ HISTORIES: 1,200 histories made by the store's own actions on a moving clock, each
  restored, then one more entry, the same file again, and an Undo; `balancesRestore.test.ts` (Batch 3) — restore first or
  sign in first, twice, what comes in after, ⭐ THE BACKUP'S WORD ALONE (D5, and measured on 400 stories against a plan the
  backup's words never reached), what the screens say of it; `balancesBench.test.ts` — the reviewer's benches, small;
  `restoreDevices.test.ts` — phones lost, readings brought back, restores amid what the others log and delete, among two and
  three devices, judged by what each really read and typed; `restoreRows.test.ts` — Claude Code's two tables and more, row by
  row, through the real sync, each lost phone's in both orders; `restoreSync.test.ts` — through the real sync, a reload and
  real new devices; `restoreGuard.test.ts` — the refusal; `restoreView.test.ts` — the words;
  `e2e/restore.spec.ts` (on a phone, on a computer for THE SCREEN STAYS, and at 320×568 for ⭐ THE DIALOG HOLDS; YOUR
  BALANCES, SAID since Batch 3; AN ERROR, SAID reaches the screen's two last-resort catches through the page's own store
  module) and `e2e/balances.spec.ts`'s CHECK YOUR BALANCES (a new phone, out of reach of the relays). No store bump.

---

