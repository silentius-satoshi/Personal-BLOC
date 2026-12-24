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
  correct here, a machine timestamp not a user-facing "today"), plan: { settings, records, figureTimes } }`.
  **`figureTimes` (Restore v1.9)** — `{ said, heard }`, times only: for each figure with its own date (Strike's balance,
  Coinbase's balance and liquidation price, cold storage) when this device's plan log last said it, or its date; and when
  this device was last in touch with the others — the newest copy of the plan it sent or read (`lastPlanEventsSyncAt`,
  whole seconds, so to the end of that second; 0 for never; ⚠ a send counts, though it reads nothing). A device not in
  touch since it was itself restored hands on what its backup's device had heard (`restoreFollows.heard`, v1.10). A
  figure's date is the day it is FOR; a deletion sets a balance back
  to an older day, long after it, and a restore that knew the day alone let the deleted reading's balance come back from
  another device. ⚠ An addition, not a new format: `schemaVersion` stays 1; an app from before it reads the file and passes
  the key by (the validator checks `settings`' keys and the records, never `plan`'s own); a file without it is read by the day.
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

**v1.2 (BL75, 2026-12-16 — the closing cut, after Claude Code's run of v1.1).** Six things changed; each is in its
place below: the restore no longer forces the first-pull gate open (`applyPlanBackup` (d)); a "deleted" note that
holds an entry back is kept whatever its age (R2); the entries the backup holds and this journal has deleted are
said, with one choice — "Bring them back too", off unless asked (R2, the screen); a dated figure this device keeps is
not written at all (R4); the "not from this plan" warning asks only of what the backup could have held (the counts);
and the promise "nothing is removed" is checked on the result (`counts.lost`).

**v1.3 (2026-12-18 — after Claude Code's run of v1.2).** Six things changed, each in its place below: the three
figures a reading sets follow the journal's own rule where this device's own reading is the newest (R4b); a figure the
file never dated takes the day the backup was made (R4); a backup holding an entry the journal can't read is refused
(`counts.unreadable`); a month this device deleted that gains an entry is named (`staleMonths`); a bring-back says
which signed-off months it opened (`reopened`) and drops the months it rolled from the note; and the last step says
what stayed deleted or was left out, months included. The screen also says an error it did not foresee, in plain
words, instead of a step that never moves on.

**v1.4 (2026-12-19 — the reviewer's, before Claude Code ran v1.3).** One rule changed: R4b now runs where the
journal's newest reading after the restore is **not the file's own newest** — v1.3 asked only whether the file HELD
that reading, and so missed a reading left newest because this device had deleted or moved the file's newest since
(below). Found by replaying histories the app can make on the real store, now a test (⭐ HISTORIES).

**v1.5 (2026-12-20 — after Claude Code's run of v1.4).** One Medium and its Minors, each in its place below: a
backup holding an entry whose figures are not numbers is refused (`counts.unreadable`, widened — such a file took
the Journal down, and a restore that only adds left no way to take the entry out); a balance whose reading stays
deleted is no longer written (R4b's second case — the limit v1.4 named, settled); the preview says which figure
stays where it differs from the backup's, and never that the settings "already match" (`keptDiffering`); a
bring-back reports what is true after it — the months still deleted, a balance its reading set, an error that
stopped it part-way; the Undo says when a reading will set a balance again (`follows`); and the Restore screen is
drawn on the page's body (a portal), outside Settings' swipe layer.

**v1.6 (2026-12-20 — v1.5 withdrawn before its run, on the leads of Claude Code's plan for it).** One Medium of
v1.5's own and the words it carried: a device that NEVER HAD a balance takes the backup's also where the reading
behind it is deleted in its journal — v1.5 kept "this device's figure" there, which was the app's starting 0, with
the Coinbase loan the same restore switched on, and the preview called it "more up to date" (R4b's second case, `own`).
The preview says "Changes N settings" without "to the backup's" where a figure is written from a reading in the
journal (`fromReadings`); a kept loan figure "is kept, not the backup's" — never "more up to date", never of cold
storage; the last step's "updated from your newest reading", and a bring-back that stopped is said also where every
entry is back and only the last one's month was left unrolled; the Undo's `follows` counts a balance whose FIGURE the
next entry changes, not one it only re-dates.

**v1.7 (2026-12-22 — v1.6 withdrawn before its run: the owner asked for one more review, and this was his call).** One
rule added, across devices: a dated figure is sent with WHEN IT WAS TRUE, never as said now (R4, below). Until then every
restored setting was this device's newest word, so a backup's older balance went over a newer one another device had
entered — on every device, once the plan logs met; the same on `main` and in v1.1–v1.6 (measured through the real sync).
The bring-back's balances and the Undo's follow the same rule.

**v1.9 (2026-12-23 — v1.7 and v1.8 withdrawn before their runs, each on Claude Code's plan for it).** Two rules, both
about a balance and the other devices. **(1) What a lost phone had put behind it stays behind it.** v1.7 gave a backup's
balance the time of its day alone: a phone that deleted a wrong reading offline, was backed up and lost, let the wrong
balance back in from the relays, beside a journal without it (`main` and v1.6 did not). v1.8 put the answer in the file
— the word the balance had gone over — read from a log that had been tidied, so in four of Claude Code's six histories
it was gone. v1.9 asks the file for two times instead (`figureTimes`, above): what that device had heard of by its last
contact is behind its balance; what it never heard of wins where it is for a later day (R4, ACROSS DEVICES; `placeOf`).
**(2) After a restore the balances keep in step with the journal.** A restore works by the journal as this device holds
it, and the rest may be on its way: the balance a deletion had set (said later than the reading's own), a newer reading,
or the deletion or the correction of the very reading a balance was taken from. v1.7 let the deletion's older balance
win over a reading that was brought back; v1.8 guessed when it had been said, and missed whatever home did after the
deletion; and on both, a balance taken from a reading another device had deleted stood on every device, beside a journal
without it (the reviewer's replay). v1.9 waits: once the journal has come in, the journal's own rule runs again on the
balances said before the restore, until someone says a newer one (`restoreFollows`; `followJournal` in `syncSlice`).
From v1.8 stay: this device's last word is read before the bring-back, whose own steps can drop it from the log; and the
Undo writes a figure and its date together where only one of them changed.

**v1.10 (2026-12-23 — v1.9 withdrawn before its run, on Claude Code's plan for it).** A new phone SIGNS IN before its backup
goes on it — an online one does so by itself, behind "Loading your plan…" — and v1.9's first rule held only for one restored
before its first sync. Signed in first, the phone held the relays' plan, was "in use", and R4 went by the day alone: what the
lost phone had put right came back, on every device, in 1,141 of Claude Code's 3,000 lost phones. Now **one rule holds in
either order**, and the two end the same: whose balance stands goes by when each was SAID (R4, below), at the restore and
again once the others' words are in; and the journal's rule then sets all three balances, this device's own too, inside the
restore's one commit (R4b: the limit "the next entry moves it" is gone). What differs is an ENTRY: the phone that signs in
first holds what the lost one had deleted, and a restore removes nothing — so it stays, and **the screen says so** (R1,
`counts.stays`), as it now says of every month whose totals miss an entry (`staleMonths`, both ways round). And another
phone's answer is never answered: two restored phones whose journals can't meet did, at every sync (its lead 2).


**Semantic — the settings are the backup's; the journal is ADDED (BL74, call 1; spec `pbloc-spec-restore-v1`).**
The imported plan fields are appended as plan events with a fresh ts, so they win the fold (the prefs republish
whole-object) — all but the figures that carry their own date, which win only over an older one (R4, ACROSS DEVICES). The backup's journal is merged INTO this device's, in the same commit, by the journal's own merge with
this device as the local side: nothing this device holds is removed, so nothing logged after the backup is lost — on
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
  a note past 90 days (`TOMBSTONE_TTL_MS`) from its result, and on v1.1 the same file restored again then brought the
  entry back ("twice is once" failed — `restorePlan.test.ts`'s OLD NOTE HOLDS). ⚠ LIMIT: only the merge drops old
  notes, so a device with no key keeps them for good; on a signed-in device the next pull's merge drops one past its
  90 days, as it always has — after that an old backup brings such an entry back (BL74's call 2: NOT fixed; the
  preview counts it as brought back and says so for a backup older than 90 days). So does a recent backup from a
  device that has not synced since the deletion — with no 90-day line — as that device's own next sync would
  (measured by Claude Code's run of v1.2).
  **`deletedHere`** (BL75) — the backup's copies of the day entries that stay deleted, with `counts.deletedSpan` (their
  first and last day): the screen says how many and offers to bring them back. On the owner's word
  (`applyPlanBackup(backup, { bringBack: true })`) the store runs the journal's own undo of a delete on each
  (`undoDayEventDeletion`) AFTER the commit — stamped past its note, so every device keeps it (`restoreSync.test.ts`'s
  BROUGHT BACK TRAVELS); its place in its day kept (`at`), its month re-rolled, the balance anchors re-read, as that
  action always does. Off unless asked: a deletion made here holds (BL74's D1). Months are not offered — a month
  comes back when an entry of it does. ⚠ Each is a real journal action: a brought-back entry's month is re-counted
  and, if it was signed off, reopened — the last step names it (`counts.reopened`, v1.3) — and a month it rolls is
  dropped from the note of months out of step; the newest reading by date re-anchors a balance, as after any entry
  (so a brought-back reading that is the journal's newest moves a balance: the done line counts the restore's own
  settings, not that). One store write per entry — measured in a browser, 200 of 2,000 entries: 1.3 s, and 5.4 s with
  the processor slowed four times (0.13 s and 0.24 s without the bring-back; on the owner's Mac 0.9 s and 3.7 s for the
  store call); a batch is in the backlog.
  ⚠ `counts.lost` reads entries and months by their stamps. It does not see a month the month rule takes for the same
  month and the backup holds NEWER — R1's month-apart limit, and another plan's backup that starts in the same month
  (warned by `noOverlap` where both sides hold day entries; NOT where either holds months only — then that plan's
  newer months replace this device's, with no line to say so: measured by Claude Code's run of v1.2, a named limit).
  **`counts.unreadable`** (v1.3; widened v1.5) — the backup's day entries the journal can't read
  (`unreadableEntry`): a figure it does arithmetic on is not a number it can use, or its date is not a day. Refused: a
  stamp that is not finite; a date that is not a real calendar day written yyyy-mm-dd;
  an amount (draw, paydown, minimum payment, buy, deposit, withdrawal) or a collateral reading that is not a finite
  number; a reading that is not an object, whose Strike balance is not a finite number, whose Strike collateral or
  Coinbase balance, collateral or liquidation price is present and not one, whose Strike LTV is missing or neither a
  number nor blank, or whose Coinbase LTV or price is present and neither. ⚠ NOT refused, each for a reason: an LTV or
  a price that is BLANK (`null`) — debt with no collateral is ∞, and a number JSON cannot carry prints as null in the
  app's own file (the validator's Hotfix 1 let it through for months); a buy's dollars that are blank (the same way);
  an amount below zero — wrong, not unreadable: nothing breaks, the Journal can delete the entry, and refusing a
  whole backup over one is the validator's call (backlog); a real day still TO COME — a device whose clock ran ahead
  writes one, so the file may be a person's own (R4 reads such a date as "can't tell").
  The validator lets all of these through (it is outside this piece's fence; the same list there is in the backlog).
  v1.3 refused only a reading with no reading, which throws in the journal's own rule. v1.5: Claude Code restored
  each other shape in a browser and opened every page — text inside a reading crashed the Journal, every Almanac face
  and 8 of 9 tabs; a buy with no amount crashed the Advisor; a paydown as text made a month read "0120"; a reading
  with no LTV rolls a month the app's own next backup is refused for (measured here); a reading dated "abc" sorts
  after every real day, so it is the journal's newest for good — the next entry sets the balances from it, every
  later one sets them back to it, and the Journal, which shows the plan's months up to this one, cannot reach it to
  delete it (measured here, on the store). And a restore only ADDS, so no
  later backup could take the entry out again (on `main`, which replaced the journal, one could). ⚠ What stays: a
  reading dated on a real day still to come does the same until its day comes — the Journal's own gap (it shows no
  month to come), in the backlog. Above 0 the store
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
  typed and nothing logged is a new device to a restore, as before this piece: the backup becomes its plan, every key.
- **R4 A DATED FIGURE KEEPS ITS NEWER DATE.** A figure that carries its own date (`x` with `xAsOf`: Strike's balance,
  Coinbase's balance, Coinbase's liquidation price, cold storage) stays this device's, on a device in use, where this
  device's date is the newer — whether a reading set it or it was typed; a figure the file never dated is the older.
  Of one day, the later said stands, where both times are known (v1.10, below); else the file's. **A kept pair is NOT
  WRITTEN at all** (v1.2; but where the journal's rule moves it, R4b): it stands exactly as it was, so the restore sends no
  event for it. On v1.1 it was re-written at the restore's own ts "so it wins everywhere" — and so it went over a newer
  event another device had written and this device had not pulled yet (measured by Claude Code; `restoreMerge.test.ts`'s
  THE BALANCE STANDS). Two edges: the file's side counts only with BOTH halves (a date with no figure is dropped — it
  dated this device's figure with the file's day), and a date of this device's still TO COME — past any day it could
  be today, two days of slack for a device a time zone ahead — is "can't tell", so the file's figure it is: dated,
  where the file never dated it, with the day the backup was made, or today if the file is dated ahead (v1.3 —
  undated, any older reading brought back took the balance over; measured by Claude Code). ⚠ LIMIT, without the
  times: two figures dated the SAME day go to the file — unless the journal's rule decides (R4b). ⚠ A device clock more
  than two days slow makes another device's correct date look to come, and the file's figure is taken.
  ⚠ The other figures the journal's actions set (the NDP's last-paid date, the month's start balance) carry no date of
  their own: they are the file's.
  **BY WHEN EACH WAS SAID (v1.10; Claude Code's plan for v1.9's run, its lead 1).** The day alone can't tell a newer
  balance from one the backup's device had HEARD OF AND PUT BEHIND IT — a wrong reading it deleted, corrected or moved, a
  restore it undid — and a new phone that signs in first holds just that when the backup comes. So where both times are
  known (this device's plan log has its own word on the figure; the file, `figureTimes`):
  (1) one the backup's device had heard of and gone past gives way: this device's word is no later than the time the
  backup's goes out with (below — a sync would take the later of the two), or within a second of it: an Undo's word comes
  just past the restore's, and the same file restored again after it must bring its balance back;
  (2) else the newer day stands, and of one day the later said;
  (3) but the backup's stands over one for an earlier day, or said earlier for its own, only where it is `sound`: on a
  reading of the backup's journal, or typed since the last deletion that journal knows of. Else it may be a deleted
  reading's, left showing: the deletion had come (a journal goes out at once), and what it set had not (a plan edit waits
  2 s, and an app can be closed in between). `restorePlan.test.ts`'s BY WHEN IT WAS SAID.
  **ACROSS DEVICES (v1.7; v1.9).** Another device may have entered a figure this one has not pulled. So each dated figure
  the restore writes goes out with a time of its own, never as said now (`planRestore`'s `said`; the store's
  `stampedEvents`). For the backup's own figure (`placeOf`): the end of the figure's day here — or its own stamp for cold
  storage — or that device's last contact with the others where it is later, and never later than the device said it. All it
  had heard of from the others, and all it had sent, is from before that contact: what it had put behind the figure stays
  behind it. What it never heard of is from after it, and wins where it is for a later day. A device never in contact had
  heard of nothing: the day. A backup without the times (made before v1.9): the end of the day, never after the backup was
  made — a guess. (At most a day ahead of now: a clock there may have run ahead, and its times are in order all the same; a
  file mended by hand could hold any.) A reading's figure (R4b) has the reading's day: this journal may hold a reading
  younger than the backup. 0 for a figure never dated. The stamp is moved up to just past this device's own last word on the
  pair, so this device's log folds to what the restore wrote. A figure and its date share one stamp, and one action's events
  end in one mark (the fold breaks a tie by id: two devices restoring past the same last word can stamp a pair the same, and
  a figure must not meet the other's date). When the relays' plan arrives, the later word wins on every device, as ever
  (`restoreSync.test.ts`: NEWER ELSEWHERE, THE PLAN COMES LATE; NO PLAN COMES is the control — with nothing newer on the
  relays, the backup's stand everywhere).
  **THEN THE REST COMES IN (v1.9, v1.10).** A restore works by the words and the journal this device holds, and the rest
  comes with the next sync. So it leaves a record (`restoreFollows`; device-local, persisted, like the Undo's): `at` — the
  stamp this device's next plan event would have had; `heard` — the backup's device's last contact; the key it was made
  under: void under another; and `left` — each of the three balances as the restore left it: `pair` (the figure and its
  date), when it was `said` (by the backup's device, where it is the backup's), whether it `rested` on a reading — here, in
  the backup, or as an earlier restore had left it — and whether it `stands` over one for an earlier day (3,
  above). At the end of each journal pull (`setLastRecordsSyncAt`, `sync.ts`'s last step) each balance whose standing word
  was said before `at` is settled again (`followJournal`), by the restore's own two rules:
  WHOSE — the one the restore left, where it still stands: whoever's word it is, for the relays may hold the backup's
  device's own, with the very same time, and a tie goes by a random id (measured: by the word's id, this failed on about
  half of the new phones). Or where another has come in over it: the restore's again, if it `stands`, its reading (where it
  rested on one) is there, and it is for a later day, or was said later for the same — what the stamps alone can't settle:
  a balance typed on the lost phone against one for an earlier day entered at home later; an old reading corrected at home,
  then again on the phone. Else the one that came in.
  THEN THE JOURNAL'S RULE, as in R4b: the newest reading's, unless it was typed for that reading's day after it was last
  written (`typedSince`), or is for a later day. One the restore left on a reading is asked afresh, whatever day it is for:
  its own may be gone. With none left to go back to, the others' last word that the backup's device had not heard of (said
  after `heard`) stands over the backup's own, as in R4b — a balance typed at home, say, which had deleted the reading (TYPED
  THERE). ⚠ Not over a reading that IS left: that word may be of a deleted reading too, left showing there, and it would come
  back on every device (measured: a history of `restoreDevices.test.ts`'s IN STEP). And not over a balance this device had
  itself, which the restore kept: it was said over what the others had, and stays, as after the app's own delete.
  **So a new phone ends the same whether it is restored before its first sync or signs in first** — replayed in both orders,
  `restoreDevices.test.ts`'s A PHONE LOST; row by row through the real sync, `restoreRows.test.ts`. They part in two places,
  each counted there. (1) Home's own balance is of a reading it deleted, with none to go back to: signed in first, the restore
  sees that, and it gives way — 1 balance in 400 of 44,000 replayed histories. (2) Home typed a balance the backup's device
  never heard of, for no later a day than the backup's own; the reading that one's came from has been deleted or changed at home
  since; and an older reading is left, there or in the backup. Signed in first the typed one stays, for a later day than the
  reading left; restored first, the phone goes by that reading — 4 balances in those 44,000 histories (TYPED THERE's second
  half). What
  the rules move is said again just past the word it answers, and is followed in turn. Never a word said since, by anyone;
  never what an Undo has put back here on purpose (it stays until the next entry, as the card says, and what the restore had
  left is not said again); never another phone's ANSWER — one for the same day, stamped within a second of this one's
  (`BY_HAND_MS`): two whose journals can't meet, a page one of them can't read, would answer each other at every sync (Claude
  Code's lead 2; NEVER ANSWERED FOR GOOD); nothing on a device nothing was restored on. ⚠ Only once the journal has been READ
  since the plan last came in (`journalIsIn`: the pull's own note, `journalState`'s `check.at`, against `planCameAt`): a sync
  applies the plan first, and the balance of a reading deleted again meanwhile would go out — for good, where no reading that
  is left has one to go back to (measured, on two drafts) — and a journal PUBLISH ends in the same setter: one of this
  device's own, on its way out as the sync begins, ends between the two. A plan word that comes alone, on the live line, asks
  for a journal pull where an answer is owed (`applyPlanFold`). ⚠ `deriveReadingAnchors`' own header says it never runs on the
  sync path; that stands for a plan nothing was restored on — this is a restore's own work, a part of which had to wait.
  (`sync.ts` still calls its last line "observability ONLY": true of the value; the setter answers too, and says so.) A later
  restore writes the record anew, and follows on what the earlier one left and still reads so (under the same key); an Undo
  leaves it, but for the balances it puts back. It goes with an in-place reset of the plan. A journal the rule can't read
  stops no sync: nothing is said.
  ⚠ LIMITS, named: until the phone that restored is next opened, home shows what it had (its next entry puts it right too); a
  balance for an earlier day said AFTER the restore, by a device that has not heard of it yet, stands until the journal's next
  action; where the newest reading left has no such figure, or none is left, the balance stays, as after the app's own delete;
  and what the journal's own actions say, with no restore on that device, is not followed: two devices that each log before
  they sync can fall out of step with the journal, as on `main`. For a backup's own balance (each until it is next said): a
  wrong balance that did reach a relay though the phone never learned it had, then was deleted offline; one entered elsewhere
  before the phone's last contact and not read there by then — sent after it, or that contact was a send, which reads nothing;
  one of a reading corrected elsewhere, never heard of, and deleted on the phone; one of a reading deleted at home, which had
  nothing to go back to there, for a later day; one the lost phone had put behind its own, where its backup goes on a third
  device that has not heard of it, and that holds the backup's newest reading as deleted; and "the end of its day", for a
  balance said after it, is the restoring device's own: up to a day apart between time zones. A balance an Undo had put back
  on the lost phone, older than its own newest reading, shows on the new one until the first sync, and is that reading's
  after it. A backup made before v1.9 has the day alone: what its device had put behind a balance is not known, and a balance
  of the same day entered elsewhere later that day can lose to it. A clock hours wrong anywhere; two devices that share one
  name (`deviceTag` — a phone copied whole to another, both kept). A setting that carries no date (income, the start date, a
  policy, the Coinbase loan's switch) is still the backup's on every device, by R3. And the Undo's, below (R5).
- **R4b A BALANCE FOLLOWS THE JOURNAL'S READINGS (v1.3; the trigger v1.4; a reading the journal no longer holds
  v1.5; this device's own balance too v1.10).** The three figures a reading sets (Strike's balance, Coinbase's balance and
  liquidation price) are re-derived by the journal at every add, edit, delete and undo (`deriveReadingAnchors`: the
  date-latest reading, then the later `orderTs`). On v1.2 R4 alone decided them, so where it gave the file's figure — a
  same-day tie, a date to come — the next entry took it back: a backup with a morning reading, a reading logged here that
  afternoon, the backup restored that evening showed the morning's balance until the next entry, and "Bring them back too"
  changed the answer (the reviewer's, measured by him and by Claude Code). Each side's figures were kept against ITS
  readings. So `planRestore` runs the journal's rule once over the merged journal, inside the one commit, on each of the
  three — the backup's pair, or this device's where R4 left it — in two cases:
  **(a) the journal's newest reading is not the newest of the side the pair comes from.** The file's: one logged here since,
  this device's newer copy of one, or (v1.4) an older one left newest because this device deleted or moved the file's newest.
  ⚠ v1.3 asked whether the file HELD the journal's newest reading (`fileSawIt`): two readings of one day in the backup, the
  later deleted here since, and the restore wrote the deleted reading's balance until the next entry took it back (9 of 6,000
  replayed histories). This device's (v1.10; until then a kept pair was never written, and the journal moved it at the next
  entry — a limit, pinned): the restore brought in a newer reading, or the backup's newer copy of one (R4B BROUGHT IN, R4B
  MOVED THERE). ⚠ But one TYPED for that reading's own day after it was last written stands (`typedSince`, v1.10), whoever's
  it is, as on one device: the next entry sets the reading's.
  **(b) the pair rests on a reading the journal no longer holds as one of the two had it (v1.5; v1.10)** — the backup's,
  deleted here or changed by this device's newer copy; this device's, changed by the backup's (R4B CHANGED THERE), or one it
  deleted with none to go back to, which the backup still shows. "Rests on" is the journal's own test for where a figure came
  from: a reading with that figure at that date (`orphaned`, in `deriveReadingAnchors`). The figure falls back as it does when
  a reading is deleted in the Journal — to the newest reading left. R4 is then asked again, of the OTHER side's pair: it
  stands where its date is the newer (never an older date written over it: Claude Code's fix14a did, bare, in 118 pairs of
  30,000 histories); and where the newest reading left does not carry the figure (the rule reads the newest reading alone:
  nothing to fall back to), wherever that side HAS a figure — a dated one (every figure the app writes today is dated — one
  last typed before the dates existed is not, and gives way as R4 has it) — but never one whose own reading is gone too, while
  there is a reading to fall back to, nor one of this device's the backup's device had heard of and gone past, nor one of the
  backup's that is not `sound` (v1.10, ASKED AGAIN). A reading that stays deleted takes its balance with it only where another
  stands in its place: a device that never dated the figure has none, and there the file's pair stands, as R4 has it everywhere (v1.6 — v1.5 left such a device at the app's starting figure, the
  loan switched on at 0: ⭐ R4B NO FIGURE HERE, ⭐ NO BALANCE OF ITS OWN, and 22 pairs of HISTORIES' 1,200). "Bring them back
  too" puts the reading back by the journal's own undo of a delete, which sets the balances by the journal's rule — the
  brought-back reading's where it is then the newest (limit 2, below). ⚠ Until v1.5 the deleted reading's balance came back
  with the settings while the reading stayed deleted (v1.4 named it a limit): 635 of Claude Code's 30,000 extended histories,
  244 of them over a figure typed here the same day; now none (his replay and the reviewer's, each 30,000, on v1.5).
  Otherwise R4 stands: the file's figure against the file's own readings is the file's, key for key; this device's is left as
  it was, not written. A pair that lands on this device's own is kept, not written. What the rule writes goes out with the
  reading's day, never as said now, so a newer figure another device has said still wins (v1.7 — v1.1's fault, and the reason
  a kept pair was not written until v1.10). Cold storage has no reading behind it: R4 alone. `latestReading` copies the rule's
  choice of reading — `simulation/logUtils.ts` is outside this piece's fence — and ⭐ SAME READING holds the two together. This
  and what follows it at the next sync (above) are the only places outside a journal action that run the rule; a reading that
  reaches this device by any other sync still moves no balance (as before this piece).
  ⚠ TWO LIMITS, each pinned as it is. (1) **As the file had it.** A backup whose own figure was out of step with its own
  newest reading — a reading that reached that device by a sync, say — is restored so, and the next entry moves it exactly as
  it would have on the device that made the file (⭐ HISTORIES holds the two equal); on a signed-in device the first sync does.
  (2) **With the switch on, a Coinbase figure under a newer reading that carries none.** The journal's rule reads the newest
  reading alone. A brought-back reading that is not the newest sets nothing, and where the newest carries no Coinbase figure (a
  Strike-only reading, as the Strike box logs) the device's Coinbase figure stays as it was, though the reading that carried
  the backup's is back — as when such a reading arrives by a sync (THE SWITCH, UNDER A STRIKE-ONLY READING; 199 figure-pairs in
  30,000 replayed histories, of 4,892 that rested on a deleted reading). v1.4 wrote the backup's figure there; v1.5 does not,
  because without the switch that is a deleted reading's balance.
- **R5 THE UNDO IS THE SETTINGS.** `undo` — each field the restore changes, before and after, in units that go back
  together (`x` with `xAsOf`). ⚠ Never the journal: taking an entry back is a delete on every device, and a device
  cannot tell an entry the backup brought back from one the relays held and had not delivered yet.
  ⚠ LIMIT, said on the card (v1.5): because the journal stays, a balance the Undo puts back to a day BEFORE a
  reading the restore brought in — or the bring-back put back — is set from that reading again at the next entry.
  `undoRestore()` returns `follows`, the balances it put back whose FIGURE the journal's rule will move (counted off
  `deriveReadingAnchors`; nothing more is written; v1.6: a reading with the same figure and another date only
  re-dates it, and is not counted — the number a person sees does not change), and the card adds "Your balance will update from your newest
  reading the next time you log an entry." Common where the backup is from a device that went on reading: 3 in 4
  Undos in the replay, whose two devices both keep reading (9,711 of 12,570). Whether the Undo should leave such a
  balance alone is the owner's call, in the backlog. As in every version of this piece.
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
  newer copy of the same entry) / `already` / `kept` / `stayDeleted`; the dates of what comes back; `settingsChanged`;
  `undoable` (a record will be left); `startDate` (a device in use getting another start date); `datedKept` (R4);
  `staleMonths`;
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
  (v1.6: the figures R4b writes from a reading in the journal, not as the backup has them), `staleDeleted`,
  `revivedMoved` (the balances a bring-back's readings set again) and `bringBackStopped` — the last two from the
  store's apply, which also recounts `months.stayDeleted` after a bring-back (a month it rolled is back); and since v1.10
  `stays` (R1: held here though the backup had deleted it).

- **`src/lib/storeVersion.ts` (NEW, zero-import):** `CURRENT_STORE_VERSION` — the SINGLE store-version
  constant, consumed by the persist `version`, `exportPlan`, `demoSeed` (`DEMO_SEED_STORE_VERSION`), and
  the validator's gate. `e2e/helpers.ts` keeps its own pinned literal (Playwright can't import `src/`).
- **`src/store/settingsFields.ts` (NEW, zero-import):** `SETTINGS_FIELDS` lifted out of
  `hydrateSettings`' closure (single source; 4e retired `hydrateSettings` — its two successors whitelist subsets:
  `hydratePrefs` PREFS_FIELDS, `applyViewerSettings` `VIEWER_SETTINGS_FIELDS`). Two derived subsets:
  **`VALIDATE_WHITELIST`** = `SETTINGS_FIELDS − {viewers, nextViewerIndex, nostrRelays}` (a file key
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
  event's optional `at` is a finite number) · **tombstone maps accepted as
  `Record<string,number>`** (JSON stringifies `deletedMonths`' numeric keys — do NOT reject on key
  typeof) · counts capped ≤100k (OOM guard) · `ImportSummary` (exportedAt + counts + income/expenses/
  balances preview).
- **`applyPlanBackup(backup, opts?) → RestoreCounts` store action (`syncSlice.ts`) — ONE atomic `set()`** of what
  `planRestore` worked out on the state as it is at the call: (a) the settings (R3, R4) as scalar writes + appended
  plan events at ONE ts (every plan field the file carries, changed or not — the backup's settings win the fold; since
  v1.7 a dated figure and its date share their own ts, when the figure was last true: R4, ACROSS DEVICES); (b) the merged journal (`monthlyLog`/`deletedMonths`/`dayLog`/`deletedDayEvents`;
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
  FIRST PULL). A device with no key never opens the gate and publishes nothing, as before. ⚠ WHAT IT LEAVES, each
  fenced here (`lib/nostr/**`) and for the sharing piece (5c): (i) the gate opens again after ONE pull, whatever that
  pull found (`syncNow` sets it "regardless of pullOk") — if that pull, too, returns nothing while the relays do hold
  the plan, the restored plan goes out and replaces it, as "Start a new plan" would, and the journal's manifest is
  rebuilt from an empty listing, so a page the relays hold drops out of the list for new devices until a device
  holding its entries syncs (the same on `main`: Claude Code's run of v1.2); (ii) before the session's journal pull
  the journal still goes out as `records:v1` (a merging reader loses nothing from it) and that branch fans out with
  this device's roster (`syncEngine.ts:116`) — one transient feed; (iii) THE SHARING WINDOW: a signed-in device whose
  first pull found nothing, and that then restores, holds the plan (`planLoaded`) and no sharing list (a backup
  carries none) until its next pull — its sharing list shows empty and can be edited, and an Add there takes slot 0:
  it feeds that slot's viewer at once with the new viewer's tier (a "safe" viewer is sent the trusted snapshot), and
  at the next sync the relays' list becomes that one viewer and the next slot steps back, so a later Add hands out a
  removed viewer's slot again (measured by Claude Code with invented roster objects; no key derived). Older than this
  piece in its class ("Start a new plan" after an empty pull opens the same window; on `main` the restore replaced the
  relays' list outright). The sharing piece's: Sharing's edits wait for the first pull, and `nextViewerIndex` folds as
  a maximum; (e) `restoreUndo` — the Undo's record — where `planRestore` says one is left (`counts.undoable`: the device
  was in use and a setting changed), else null (an earlier record is replaced). ⚠ Never on a signed-in device that had
  not loaded its plan (`planMissing`), journal or not: its settings may be the seeds, and an Undo would write them
  forward (5c). A device with no key gets one (it is in use by its journal — `restoreMerge.test.ts`'s NO KEY). The
  screen's "You can undo the settings change afterwards" is said on the same word (`restoreView`'s `undoPromise`) —
  never because settings change alone; (f) REFUSED — nothing written — where `planRestore` counts a loss
  (`counts.lost`), or where the backup holds an entry the journal can't read (`counts.unreadable`, v1.3); (g)
  `opts.bringBack` — after the commit, `undoDayEventDeletion` on each of `deletedHere` (R2); the balances its readings
  set are stamped again with when they were true, before anything is sent (v1.7: the journal stamps them now, and here
  they are a restore's; v1.8: past this device's last word on them as the COMMIT left the log — the journal's undo compacts
  it, and drops an outdated word past 90 days or the log's budget while another device may still hold it), and the
  record is written anew (`restoreFollows` — R4, THEN THE REST COMES IN); returned: `revived` (the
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
  `undoRestore` writes FORWARD — each setting back as a new plan event (one `emitPlanSets`), a dated figure just past the restore's own word
  on it and never as said now, its date beside it also where only one of the two changed (v1.8: written alone, the other
  half stayed at the restore's stamp, which another device's restore can share — one's figure under the other's date)
  (v1.7: it is an older figure still; ⚠ THE UNDO'S LIMIT: on a device that was behind when it
  restored, the figure it puts back is older than the backup's and is stamped past it, so it can go over one another
  device entered before the backup's was last true — 5b-2's to weigh, with the Undo's own rule) — and only the units whose every field still reads what the restore wrote: a setting changed since (here, or on another device and
  pulled) is the newer word and stays. The record holds plan fields only (it is made on a device in use, which keeps
  its prefs), and never a unit with a number JSON cannot carry (NaN, ±∞: it goes through JSON at every reload, and
  would come back null). It returns
  `{ putBack, left, follows }` (v1.5: `follows` — the balances it put back that a reading will set again), never touches the journal, and uses the record up. The record is the plan's it was made on: the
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
  a figure this device keeps can differ — then a line under it names it, "Your Strike balance here is more up to
  date than the backup's, so it stays"; v1.5 — but with the switch on, never of the three balances a reading sets:
  each entry brought back is a journal action, which may set them again, and the last step says what it did); one more line each only for what is deleted here and for months
  left out; a warning only when one applies (the file seems another plan's — `noOverlap`; the start date changes; the
  backup is over 90 days old and brings something back). **What is deleted here (BL75):** "N entries in the backup are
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
  restores that is the first one's settings, and the journal clause holds whether or not an entry came back). Every
  word is `restoreView.ts`'s (PURE: `previewLines`, `bringBackLabel`, `refusedLine`, `failedLine`,
  `previewWarnings`, `newPlanLine`, `undoPromise`, `doneLine`, `doneNote`, `undoOffer`, `undoneLine`). ⚠ `already`, `kept` and
  `datedKept` are counted and not shown: "Keeps everything on this device" covers the first two, and a
  figure that is the same on both sides needs no line (a loan figure that differs has `keptDiffering`'s: "Your Strike
  balance here is kept, not the backup's" — not with the switch on, and never of cold storage, whose kept figure is
  an anchor: the balance shown is the anchor plus the cold moves after it, which a restore can bring in). Mounted from the SettingsMain **Backup** subpage via a `restoreOpen`
  boolean beside "Export plan"; owner-only by construction. **`RestoreUndoCard.tsx`** — the Undo wherever a restore
  can be seen: the last step, and the Backup page (`dated`: it says when, and has Dismiss) for as long as the record
  is held, through a reload.
- **Tests:** `validatePlanBackup.test.ts` (round-trip of a real `buildPlanBackup`, all rejections,
  string-keyed `deletedMonths` accepted, the gate test, + a drift-guard pinning `VALIDATE_WHITELIST`/
  `APPLY_FIELDS` against `buildSettingsPayload` keys) + `applyPlanBackup.test.ts` (gated key stays gated,
  transport untouched, the first-pull gate NOT forced open, caches match the imported dayLog) + the restore's own five
  (`restorePlan.test.ts` — the rules and a 900-pair seeded sweep, 300 of its worlds enriched since v1.3 with every kind
  of entry, signed-off months, edits since, stamps ahead of the clock and the four dated pairs in step with each side's
  readings (⭐ NEXT ENTRY KEEPS IT); `restoreMerge.test.ts` — the store's commit, the
  bring-back and the Undo, and since v1.4 ⭐ HISTORIES: 1,200 histories made by the store's own actions on a moving
  clock — readings with Strike's figure alone, typed balances, readings deleted and moved, two devices parting —
  each restored, then one more entry (v1.5: no balance written over a figure of this device's rests on a reading the
  journal does not hold, none is dated before this device's own; v1.6: one history in twelve is a device that never
  had the balances, which is never left without one the file carries, and the Undo's `follows` is checked by logging
  the next entry and counting what moved; v1.7: this device's own plan log folds to the figures it shows) — and since v1.7
  ⭐ TWO DEVICES: 1,500 pairs of devices parting, one restoring before it has pulled the other's newer figures, and the
  two plan logs then met by the sync's own union and fold (v1.9: in the app's order, the plan and then the journal; some of
  them a device in use that has the other's deletions and not its plan's last words, some restoring over 90 days after a
  deletion); `restoreDevices.test.ts` (v1.9) — phones lost (since v1.10 each backup in both orders: before the new phone's
  first sync, and after it), readings brought back, and restores amid what the others log and delete, replayed among two and
  three devices and judged by what each ever held; `restoreRows.test.ts` (v1.9) — Claude Code's two tables and more, row by
  row, through the real sync, each lost phone's in both orders; `restoreGuard.test.ts` — the refusal; `restoreSync.test.ts` — through the real sync, a
  reload and real new devices; `restoreView.test.ts` — the words)
  + `e2e/restore.spec.ts` (on a phone, on a computer for THE SCREEN STAYS, and at 320×568 for ⭐ THE DIALOG HOLDS;
  UNREADABLE since v1.3; UNREADABLE SHAPES, KEPT, SAID, THE SWITCH, SAID and AN ERROR, SAID since v1.5 — the last
  reaches the screen's two last-resort catches through the page's own store module). No store bump.

---

