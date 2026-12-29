// Restore (BL74, call 1) — the Restore screen's words (`restoreView.ts`), as functions of the counts: a few plain lines,
// each said only when it is true, and in the singular when it is one. ⚠ Invented counts; no amount is worded there.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { previewLines, previewWarnings, newPlanLine, undoPromise, doneLine, doneNote, undoOffer, undoneLine, refusedLine, entriesAndMonths, fmtDay, DELETED_NOTE_DAYS, bringBackLabel, balancesLine } from '../restoreView';
import type { RestoreCounts } from '../../../lib/backup/restorePlan';

const tally = (over: Partial<RestoreCounts['days']> = {}) => ({ broughtBack: 0, updated: 0, already: 0, kept: 0, stayDeleted: 0, ...over });
const counts = (over: Partial<RestoreCounts> = {}): RestoreCounts => ({
  inUse: true, days: tally(), months: { ...tally(), otherMonth: 0 }, broughtBackSpan: null, settingsChanged: 0, undoable: false, undoableAnyway: false, startDate: null,
  datedKept: 0, keptDiffering: [], fromReadings: 0, balancesSet: false, cbLoanOff: false, staleMonths: [], staleDeleted: [], noOverlap: false, deletedSpan: null, stays: { days: 0, months: 0, span: null }, lost: 0, revived: 0, unreadable: 0, reopened: [],
  revivedMoved: 0, bringBackStopped: false, ...over,
});

describe('⭐ Restore\'s words', () => {
  it('⭐ LINES — what comes back, that nothing is removed, what changes: three lines, more only when they count something', () => {
    expect(previewLines(counts({ days: tally({ already: 340, kept: 5 }) })), 'LINES a backup that changes nothing').toEqual([
      { text: 'Nothing is missing from your journal' },
      { text: 'Keeps everything on this device', sub: 'Nothing you logged is removed' },
      { text: 'No settings will change' },
    ]);
    const busy = previewLines(counts({
      days: tally({ broughtBack: 12, updated: 1, stayDeleted: 2 }), months: { ...tally({ broughtBack: 1, stayDeleted: 2 }), otherMonth: 3 },
      broughtBackSpan: { from: '2026-11-03', to: '2026-12-09' }, deletedSpan: { from: '2026-10-02', to: '2026-10-19' }, settingsChanged: 7,
    }));
    expect(busy).toEqual([
      { text: 'Brings back 13 entries and 1 month', sub: 'Dated Nov 3, 2026 to Dec 9, 2026' },
      { text: 'Keeps everything on this device', sub: 'Nothing you logged is removed' },
      { text: 'Changes 7 settings to the backup’s' },
      { text: '2 entries in the backup are deleted in your journal', sub: 'Dated Oct 2, 2026 to Oct 19, 2026', offer: true },
      { text: '2 deleted months stay deleted' },
      { text: '3 months dated differently from yours are left out' },
    ]);
    const one = previewLines(counts({
      days: tally({ broughtBack: 1, stayDeleted: 1 }), months: { ...tally({ stayDeleted: 1 }), otherMonth: 1 },
      broughtBackSpan: { from: '2026-12-09', to: '2026-12-09' }, deletedSpan: { from: '2026-12-01', to: '2026-12-01' }, settingsChanged: 1,
    }));
    expect(one.map((l) => l.text), 'LINES the singular').toEqual([
      'Brings back 1 entry', 'Keeps everything on this device', 'Changes 1 setting to the backup’s',
      '1 entry in the backup is deleted in your journal', '1 deleted month stays deleted', '1 month dated differently from yours is left out',
    ]);
    expect([one[0].sub, one[3].sub], 'LINES one day').toEqual(['Dated Dec 9, 2026', 'Dated Dec 1, 2026']);
  });

  it('⭐ DELETED, SAID — entries the backup holds and this journal has deleted are named with their dates and ONE choice; "nothing is missing" is never said beside them', () => {
    // On v1.1 a person who came for the entries they deleted read "Nothing is missing from your journal".
    const lines = previewLines(counts({ days: tally({ already: 40, stayDeleted: 3 }), deletedSpan: { from: '2026-11-03', to: '2026-11-05' } }));
    expect(lines.map((l) => l.text), 'DELETED, SAID').toEqual([
      'Keeps everything on this device', 'No settings will change', '3 entries in the backup are deleted in your journal',
    ]);
    expect(lines.filter((l) => l.offer).length, 'DELETED, SAID one line carries the choice').toBe(1);
    expect([bringBackLabel(counts({ days: tally({ stayDeleted: 3 }) })), bringBackLabel(counts({ days: tally({ stayDeleted: 1 }) }))], 'DELETED, SAID the choice\'s words, for several and for one')
      .toEqual(['Bring them back too', 'Bring it back too']);
    // Months are not offered (a month comes back when an entry of it does): said, with no choice.
    const months = previewLines(counts({ months: { ...tally({ stayDeleted: 1 }), otherMonth: 0 } }));
    expect(months.map((l) => l.text)).toEqual(['Keeps everything on this device', 'No settings will change', '1 deleted month stays deleted']);
    expect(months.some((l) => l.offer), 'DELETED, SAID no choice for a month').toBe(false);
    // Nothing deleted, nothing back: the plain three lines, and no choice.
    expect(previewLines(counts()).some((l) => l.offer)).toBe(false);
  });

  it('⭐ STAYS, SAID — an entry here that the backup had deleted stays, and the preview and the last step say so, with its date: a person who deleted it on the lost phone would look for it to be gone (v1.10)', () => {
    const one = counts({ days: tally({ already: 40, kept: 1 }), stays: { days: 1, months: 0, span: { from: '2026-06-06', to: '2026-06-06' } } });
    expect(previewLines(one), 'STAYS one').toEqual([
      { text: 'Nothing is missing from your journal' },
      { text: 'Keeps everything on this device', sub: 'Nothing you logged is removed' },
      { text: '1 entry in your journal was deleted in the backup', sub: 'It stays here. Dated Jun 6, 2026' },
      { text: 'No settings will change' },
    ]);
    const two = counts({ stays: { days: 2, months: 1, span: { from: '2026-06-06', to: '2026-06-09' } }, settingsChanged: 1 });
    expect(previewLines(two)[2], 'STAYS several, and a month').toEqual({ text: '2 entries and 1 month in your journal were deleted in the backup', sub: 'They stay here. Dated Jun 6, 2026 to Jun 9, 2026' });
    expect(previewLines(counts({ stays: { days: 0, months: 1, span: null } }))[2], 'STAYS a month alone').toEqual({ text: '1 month in your journal was deleted in the backup', sub: 'It stays here' });
    expect(previewLines(counts()).some((l) => /deleted in the backup/.test(l.text)), 'STAYS only then').toBe(false);
    expect([doneLine(one), doneLine(two)], 'STAYS at the end').toEqual([
      '1 entry deleted in the backup is still in your journal. No settings changed.', '2 entries and 1 month deleted in the backup are still in your journal. 1 setting changed.']);
    // One the backup had deleted beside one deleted here: two lines, and the choice is the other one's.
    const both = previewLines(counts({ days: tally({ stayDeleted: 1 }), deletedSpan: { from: '2026-06-01', to: '2026-06-01' }, stays: one.stays }));
    expect(both.filter((l) => l.offer).map((l) => l.text), 'STAYS the choice').toEqual(['1 entry in the backup is deleted in your journal']);
  });

  it('⭐ REFUSED — a restore that would lose anything this device holds is given words, and only then', () => {
    expect(refusedLine(counts())).toBeNull();
    expect(refusedLine(counts({ lost: 1 }))).toBe('This backup can’t be added without losing entries on this device. Nothing was changed.');
  });

  it('⭐ WARNINGS — each only when it is true; an old backup only when it brings something back', () => {
    expect(previewWarnings(counts(), 10), 'WARNINGS nothing to say').toEqual([]);
    expect(previewWarnings(counts(), 400), 'WARNINGS an old backup that brings nothing back says nothing').toEqual([]);
    expect(previewWarnings(counts({ days: tally({ broughtBack: 1 }) }), DELETED_NOTE_DAYS), 'WARNINGS at 90 days exactly: not yet').toEqual([]);
    expect(previewWarnings(counts({ days: tally({ updated: 1 }) }), 91)).toEqual([
      'This backup is over 90 days old. It may bring back entries you deleted more than 90 days ago.',
    ]);
    expect(previewWarnings(counts({ noOverlap: true, startDate: { from: '2026-01-01', to: '2025-06-01' } }), 1)).toEqual([
      'This backup doesn’t seem to be from this plan. Check you picked the right file.',
      'Your plan’s start date will change to Jun 1, 2025.',
    ]);
    // Batch 3 — a loan switched off takes its tabs, its coins and its debt off every screen
    expect(previewWarnings(counts({ cbLoanOff: true }), 1), 'WARNINGS the loan').toEqual(['The Coinbase loan will be switched off.']);
  });

  it('⭐ THE PROMISE — "You can undo…" only where the restore will leave an Undo, however many settings change; and with the switch on, only where one is left whatever comes back', () => {
    // mutation: promised with the switch on for a balance alone → red (the entry brought back can be the reading that sets it: then nothing goes back)
    expect(undoPromise(counts({ undoable: true, settingsChanged: 2 }))).toBe('You can undo the settings change afterwards.');
    const back = (undoableAnyway: boolean, stayDeleted: number, on: boolean) => undoPromise(counts({ undoable: true, undoableAnyway, settingsChanged: 1, days: tally({ stayDeleted }) }), on) !== null;
    expect([back(false, 1, true), back(false, 1, false), back(true, 1, true), back(false, 0, true)], 'THE PROMISE a balance alone, the switch on; off; another setting too; nothing deleted').toEqual([false, true, true, true]);
    expect(readFileSync('src/components/Settings/RestoreBackupFlow.tsx', 'utf8').match(/undoPromise\(preview[^)]*\)/g), 'THE PROMISE the screen hands the switch on').toEqual(['undoPromise(preview, bringBack)', 'undoPromise(preview, bringBack)']);
    expect(undoPromise(counts({ undoable: false, settingsChanged: 2 })), 'THE PROMISE settings change, no record (a signed-in device without its plan)').toBeNull();
    expect(undoPromise(counts({ inUse: false, undoable: false, settingsChanged: 30 })), 'THE PROMISE a device not in use').toBeNull();
  });

  it('⭐ AFTER — the done line, the note for a month whose totals lag, the Undo\'s offer and its result', () => {
    expect(doneLine(counts())).toBe('Nothing was missing from your journal. No settings changed.');
    expect(doneLine(counts({ days: tally({ broughtBack: 12, updated: 1 }), months: { ...tally({ broughtBack: 1 }), otherMonth: 0 }, settingsChanged: 7 })))
      .toBe('13 entries and 1 month brought back. 7 settings changed.');
    expect(doneLine(counts({ days: tally({ broughtBack: 1 }), settingsChanged: 1 }))).toBe('1 entry brought back. 1 setting changed.');
    expect(doneLine(counts({ inUse: false, settingsChanged: 30 })), 'AFTER a device with no plan: no counts').toBe('The backup is now this device’s plan.');
    // What was deleted here: brought back on the owner's word, or said to have stayed deleted — never "nothing was missing".
    expect(doneLine(counts({ days: tally({ stayDeleted: 3 }), revived: 3 })), 'AFTER brought back on the owner\'s word').toBe('3 deleted entries brought back. No settings changed.');
    expect(doneLine(counts({ days: tally({ stayDeleted: 3 }) })), 'AFTER left deleted').toBe('3 deleted entries stayed deleted. No settings changed.');
    expect(doneLine(counts({ days: tally({ broughtBack: 2, stayDeleted: 1 }), revived: 1, settingsChanged: 1 })), 'AFTER both kinds').toBe('2 entries brought back. 1 deleted entry brought back. 1 setting changed.');
    expect(doneNote(counts()), 'AFTER no note when no month lags').toBeNull();
    // "every entry", not "the entries brought back": it may be one only this device had, in a month whose totals are the backup's
    expect(doneNote(counts({ staleMonths: [3] }))).toBe('Month 3’s totals may not count every entry until you next add, edit or delete one in that month.');
    expect(doneNote(counts({ staleMonths: [3, 5, 6] }))).toBe('The totals for Month 3, Month 5 and Month 6 may not count every entry until you next add, edit or delete one in those months.');
    expect(doneNote(counts({ startDate: { from: '2026-01-01', to: '2025-06-01' }, staleMonths: [3] })), 'AFTER a start date that changed says it of every month')
      .toBe('Your plan’s start date changed, so some months’ totals may be out of date until you next add, edit or delete an entry in them.');
    // "As they were before this restore" (after two restores that is the first one's), and the journal is never touched.
    expect(undoOffer(2)).toBe('Changed your mind? Undo puts 2 settings back as they were before this restore. Your journal isn’t touched.');
    expect(undoOffer(1, 'Dec 15, 10:55 PM')).toBe('You restored a backup on Dec 15, 10:55 PM. Undo puts 1 setting back as it was before this restore. Your journal isn’t touched.');
    expect(undoneLine({ putBack: 0, left: 0 })).toBe('There was nothing to undo.');
    expect(undoneLine({ putBack: 2, left: 0 })).toBe('2 settings put back.');
    expect(undoneLine({ putBack: 1, left: 1 })).toBe('1 setting put back. 1 setting changed since the restore was left as it is.');
    expect(undoneLine({ putBack: 0, left: 2 })).toBe('No settings were put back. 2 settings changed since the restore were left as they are.');
    // Batch 3 (the owner's B) — a balance that didn't go back is named, with what sets it. Until then the Undo put it back and said "Your balance will
    // update from your newest reading the next time you log an entry": it moved again at the next entry.
    const said = (over: Partial<Parameters<typeof undoneLine>[0]>) => undoneLine({ putBack: 2, left: 0, ...over });
    expect(said({ stays: ['advisorActualBlocBalance'] }), 'AFTER one stays').toBe('2 settings put back. Your Strike balance stays: your journal sets it.');
    expect(said({ stays: ['advisorActualBlocBalance', 'cbLoanBalance'], left: 1 }), 'AFTER both stay').toBe(
      '2 settings put back. 1 setting changed since the restore was left as it is. Your Strike balance and Coinbase balance stay: your journal sets them.');
    expect(said({ putBack: 0, stays: ['cbLoanBalance'] }), 'AFTER never "nothing to undo" beside a balance left alone').toBe('No settings were put back. Your Coinbase balance stays: your journal sets it.');
    expect(said({ moves: ['cbLoanBalance'] }), 'AFTER one fell to a newer reading than the one it had').toBe('2 settings put back. Your Coinbase balance is now the newest one in your plan.');
    expect(said({ moves: ['advisorActualBlocBalance', 'cbLoanBalance', 'coldStorageBtc'] }), 'AFTER the same backup restored on another device too').toBe(
      '2 settings put back. Your Strike balance, Coinbase balance and cold storage balance are now the newest ones in your plan.');
    expect(said({ stays: [], moves: [] }), 'AFTER none left: no clause').toBe('2 settings put back.');
  });

  it('⭐ CHECK YOUR BALANCES — where the restore set one: it is as old as the backup, and another device\'s newer one comes with the next sync, only where this device syncs', () => {
    const now = new Date(2026, 11, 28), made = new Date(2026, 11, 15, 21).toISOString(), set = counts({ balancesSet: true });
    expect(balancesLine(set, made, true, now)).toBe('Check your balances: this backup is from Dec 15, and a newer one from another device comes with the next sync.');
    expect(balancesLine(set, made, false, now), 'CHECK no key: it hears of no other device').toBe('Check your balances: this backup is from Dec 15.');
    expect(balancesLine(set, new Date(2025, 11, 15).toISOString(), false, now), 'CHECK another year\'s').toBe('Check your balances: this backup is from Dec 15, 2025.');
    expect(balancesLine(counts({ settingsChanged: 4 }), made, true, now), 'CHECK this device\'s own balances stand: nothing to check').toBeNull();
  });

  it('HELPERS — a device not in use; counts print with thousands; a day prints in the reader\'s calendar, never shifted', () => {
    expect(newPlanLine(240, 6)).toBe('Nothing is logged on this device yet, so the backup becomes its plan — 240 entries and 6 months.');
    expect(newPlanLine(0, 0)).toBe('Nothing is logged on this device yet, so the backup becomes its plan.');
    expect(entriesAndMonths(1234, 0)).toBe('1,234 entries');
    expect(entriesAndMonths(0, 0)).toBe('');
    expect(fmtDay('2026-01-01'), 'the first of the month stays the first').toBe('Jan 1, 2026');
    expect(fmtDay('not-a-date')).toBe('not-a-date');
  });
});

describe('⭐ Restore\'s words, v1.3', () => {
  it('⭐ DONE MONTHS — the last step says what stayed deleted and what was left out, months included; "Nothing was missing" only when nothing else is said (L5)', () => {
    const months = { ...tally({ already: 2, stayDeleted: 1 }), otherMonth: 1 };
    expect(doneLine(counts({ months })), 'DONE MONTHS').toBe('1 deleted month stayed deleted. 1 month dated differently from yours was left out. No settings changed.');
    expect(doneLine(counts({ months: { ...tally({ stayDeleted: 2 }), otherMonth: 0 } })), 'DONE MONTHS plural').toBe('2 deleted months stayed deleted. No settings changed.');
    expect(doneLine(counts({ months: { ...tally({ already: 3 }), otherMonth: 0 } })), 'DONE MONTHS nothing else').toBe('Nothing was missing from your journal. No settings changed.');
  });

  it('⭐ DONE REOPENED — a signed-off month a bring-back opened again is named', () => {
    const c = counts({ days: tally({ stayDeleted: 1 }), revived: 1, reopened: [2] });
    expect(doneLine(c), 'DONE REOPENED').toBe('1 deleted entry brought back. Month 2 is open again and awaits sign-off. No settings changed.');
    expect(doneLine({ ...c, reopened: [2, 3] }), 'DONE REOPENED two').toBe('1 deleted entry brought back. Month 2 and Month 3 are open again and await sign-off. No settings changed.');
  });

  it('⭐ UNREADABLE — refused in plain words, before "losing entries" is ever weighed', () => {
    expect(refusedLine(counts({ unreadable: 1 })), 'UNREADABLE').toBe('This backup has an entry the app can’t read, so it can’t be restored. Nothing was changed.');
    expect(refusedLine(counts({ unreadable: 1, lost: 2 })), 'UNREADABLE first').toMatch(/can’t read/);
  });
});

describe('⭐ Restore\'s words, v1.5 (Claude Code\'s run of v1.4)', () => {
  it('⭐ KEPT, SAID — "No settings will change" never claims the settings match: a figure that differs and stays is named under it (Minor 1)', () => {
    const settingsLine = (over: Partial<RestoreCounts>) => previewLines(counts(over)).find((l) => /settings?/.test(l.text));
    expect(settingsLine({}), 'KEPT, SAID nothing kept: no second line').toEqual({ text: 'No settings will change' });
    expect(settingsLine({ keptDiffering: ['advisorActualBlocBalance'] }), 'KEPT, SAID one')
      .toEqual({ text: 'No settings will change', sub: 'Your Strike balance here is kept, not the backup’s' });
    expect(settingsLine({ settingsChanged: 2, keptDiffering: ['advisorActualBlocBalance', 'cbLoanBalance'] }), 'KEPT, SAID two, beside a change')
      .toEqual({ text: 'Changes 2 settings to the backup’s', sub: 'Your Strike balance and Coinbase balance here are kept, not the backup’s' });
    // v1.6 — never "more up to date": a figure dated EARLIER than the backup's is kept too, where the backup's rests on a
    // reading deleted here (Claude Code's plan for v1.5's run, its lead 2)
    for (const kept of [['advisorActualBlocBalance'], ['advisorActualBlocBalance', 'cbLoanBalance']]) {
      expect(settingsLine({ keptDiffering: kept })?.sub, 'KEPT, SAID no claim about dates').not.toMatch(/up to date|newer|stays?\b/);
    }
    // Cold storage is not said to be kept: the figure kept is its anchor, and the balance shown is the anchor plus the
    // cold moves after it — a cold move the restore brings in changes what a person sees (its lead 6). Nor a figure
    // with no name.
    expect(settingsLine({ keptDiffering: ['coldStorageBtc'] }), 'KEPT, SAID the cold balance: no line').toEqual({ text: 'No settings will change' });
    expect(settingsLine({ keptDiffering: ['advisorActualBlocBalance', 'coldStorageBtc'] })?.sub, 'KEPT, SAID cold beside a loan figure: the loan figure alone').toBe('Your Strike balance here is kept, not the backup’s');
    expect(settingsLine({ keptDiffering: ['someNewFigure'] }), 'KEPT, SAID a figure with no name: no line').toEqual({ text: 'No settings will change' });
    // With the switch on, nothing is said to be kept: an entry brought back is a journal action, which may set the
    // loan figures again (the last step says what it did).
    const both = counts({ days: tally({ stayDeleted: 1 }), keptDiffering: ['advisorActualBlocBalance', 'cbLoanBalance'] });
    const subOf = (on: boolean, c: RestoreCounts) => previewLines(c, on).find((l) => /settings?/.test(l.text))?.sub;
    expect(subOf(false, both), 'KEPT, SAID the switch off: both are kept').toBe('Your Strike balance and Coinbase balance here are kept, not the backup’s');
    expect(subOf(true, both), 'KEPT, SAID the switch on: nothing claimed').toBeUndefined();
    expect(subOf(true, counts({ keptDiffering: ['advisorActualBlocBalance'] })), 'KEPT, SAID nothing to bring back: the flag changes nothing').toMatch(/Strike balance/);
    // no word of the old claim anywhere
    expect(JSON.stringify(previewLines(counts())), 'KEPT, SAID never "already match"').not.toMatch(/already match/);
  });

  it('⭐ MONTH, WITH THE SWITCH — a deleted month "stays deleted" only as far as that is true: with the switch on the line says an entry brought back can restore it; the last step counts what is true then (Minor 2)', () => {
    const c = counts({ days: tally({ stayDeleted: 2 }), months: { ...tally({ stayDeleted: 1 }), otherMonth: 0 } });
    const monthLine = (on: boolean, over: RestoreCounts = c) => previewLines(over, on).find((l) => /deleted months?/.test(l.text))?.text;
    expect(monthLine(false), 'MONTH, WITH THE SWITCH off').toBe('1 deleted month stays deleted');
    expect(monthLine(true), 'MONTH, WITH THE SWITCH on').toBe('1 deleted month stays deleted, unless an entry you bring back restores it');
    expect(monthLine(true, counts({ days: tally({ stayDeleted: 1 }), months: { ...tally({ stayDeleted: 3 }), otherMonth: 0 } })), 'MONTH, WITH THE SWITCH on, several')
      .toBe('3 deleted months stay deleted, unless an entry you bring back restores one');
    // no entry to bring back: the switch is not on the screen, and the line is plain whatever the flag
    expect(monthLine(true, counts({ months: { ...tally({ stayDeleted: 1 }), otherMonth: 0 } })), 'MONTH, WITH THE SWITCH nothing to bring back').toBe('1 deleted month stays deleted');
    // the last step: the store recounts the months still deleted after a bring-back — none left, no clause
    expect(doneLine({ ...c, revived: 2, months: { ...c.months, stayDeleted: 0 } }), 'MONTH, WITH THE SWITCH done, the month came back').toBe('2 deleted entries brought back. No settings changed.');
  });

  it('⭐ DELETED MONTH, NOTED — an entry brought back into a month this journal has deleted is in no month\'s totals: said so, not "may not include" (Minor 3)', () => {
    expect(doneNote(counts({ staleMonths: [2], staleDeleted: [2] })), 'DELETED MONTH, NOTED one')
      .toBe('Month 2 is deleted in your journal, so what was brought back for it isn’t in any month’s totals yet. Add, edit or delete an entry in that month and it will be counted.');
    expect(doneNote(counts({ staleMonths: [2, 4], staleDeleted: [2, 4] })), 'DELETED MONTH, NOTED two')
      .toBe('Month 2 and Month 4 are deleted in your journal, so what was brought back for them isn’t in any month’s totals yet. Add, edit or delete an entry in each and it will be counted.');
    expect(doneNote(counts({ staleMonths: [2, 3], staleDeleted: [2] })), 'DELETED MONTH, NOTED beside a month whose totals lag')
      .toBe('Month 3’s totals may not count every entry until you next add, edit or delete one in that month. Month 2 is deleted in your journal, so what was brought back for it isn’t in any month’s totals yet. Add, edit or delete an entry in that month and it will be counted.');
    expect(doneNote(counts({ staleMonths: [3] })), 'DELETED MONTH, NOTED a held month keeps its own words').not.toMatch(/deleted in your journal/);
  });

  it('⭐ BRING-BACK, SAID — a balance a brought-back reading set again is said; a bring-back that stopped on an error says what is still deleted, never that the restore failed (Minors 4, 8)', () => {
    const c = counts({ days: tally({ stayDeleted: 3 }), revived: 3 });
    expect(doneLine({ ...c, revivedMoved: 1 }), 'BRING-BACK, SAID one balance').toBe('3 deleted entries brought back. Your balance was updated from your newest reading. No settings changed.');
    expect(doneLine({ ...c, revivedMoved: 3 }), 'BRING-BACK, SAID several').toBe('3 deleted entries brought back. Your balances were updated from your newest reading. No settings changed.');
    expect(doneLine(c), 'BRING-BACK, SAID none moved: no clause').toBe('3 deleted entries brought back. No settings changed.');
    expect(doneLine({ ...c, revived: 1, bringBackStopped: true }), 'BRING-BACK, SAID stopped part-way')
      .toBe('1 deleted entry brought back. Bringing back deleted entries stopped on an error: 2 are still deleted. No settings changed.');
    expect(doneLine({ ...c, revived: 2, bringBackStopped: true }), 'BRING-BACK, SAID stopped, one left').toMatch(/stopped on an error: 1 is still deleted\./);
    expect(doneLine({ ...c, revived: 0, bringBackStopped: true }), 'BRING-BACK, SAID stopped at the first')
      .toBe('Bringing back deleted entries stopped on an error: 3 are still deleted. No settings changed.');
    // v1.6 — it stopped inside the LAST entry, after that entry was back: nothing is still deleted, and it is still said
    expect(doneLine({ ...c, bringBackStopped: true }), 'BRING-BACK, SAID stopped with every entry back')
      .toBe('3 deleted entries brought back. Bringing back deleted entries stopped on an error. No settings changed.');
  });

  it('⭐ TO THE BACKUP\'S, ONLY THEN — a figure the restore writes from a reading in the journal is not said to change "to the backup\'s" (v1.6; Claude Code\'s lead 1)', () => {
    const line = (over: Partial<RestoreCounts>) => previewLines(counts(over)).find((l) => /settings?/.test(l.text))?.text;
    expect(line({ settingsChanged: 2 }), 'TO THE BACKUP\'S every figure written is the backup\'s').toBe('Changes 2 settings to the backup’s');
    expect(line({ settingsChanged: 2, fromReadings: 1 }), 'TO THE BACKUP\'S one is a reading\'s').toBe('Changes 2 settings');
    expect(line({ settingsChanged: 1, fromReadings: 1 }), 'TO THE BACKUP\'S one setting').toBe('Changes 1 setting');
    expect(line({ settingsChanged: 0, fromReadings: 0 }), 'TO THE BACKUP\'S none').toBe('No settings will change');
  });
});

