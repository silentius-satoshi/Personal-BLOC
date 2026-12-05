import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * v1.1 of the v2 look (Claude Code's m7; the owner's call) — the annual non-draw payment's day has a home on a phone. Full
 * mode is a computer's (BL67), so a phone has no Advisor sidebar, whose field set it to any day and cleared it; a phone
 * could only stamp today, at a month's sign-off. Settings → Strike Strategy now carries the sidebar's field, under the same
 * condition and through the same setter. Read off the source (the repo has no component-render harness); e2e/v2Look.spec.ts
 * (NDP) drives it on a phone.
 */
const ROOT = process.cwd();
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const SETTINGS = strip(read('src/components/Settings/SettingsMain.tsx'));
const SIDEBAR = strip(read('src/components/Advisor/AdvisorSidebar.tsx'));

describe('⭐ the non-draw payment\'s day in Settings', () => {
  it('⭐ NDP — Strike Strategy sets any day up to today and clears it, while minimums roll, through the sidebar\'s own setter', () => {
    // Mutation: the field gone, or shown in income mode, or a cleared field writing a blank → red
    const at = SETTINGS.indexOf("{settingsPage === 'strike' && !viewerMode && (");
    const end = SETTINGS.indexOf("{settingsPage === 'customize' && !viewerMode && (", at);
    expect(at, 'NDP premise: the Strike Strategy page').toBeGreaterThan(-1);
    const page = SETTINGS.slice(at, end);
    expect(page, 'NDP on Strike Strategy, while minimums roll (as the sidebar)').toMatch(
      /\{blocMinPaymentSource === 'roll' && \(\s*<div className=\{styles\.setupFieldGroup\}>\s*<span className=\{styles\.setupFieldLabel\}>\{NDP_FIELD\}<\/span>/);
    expect(SIDEBAR, 'NDP premise: the sidebar shows it while minimums roll').toContain("{blocMinPaymentSource === 'roll' && (<>");
    expect(page, 'NDP any day up to today').toMatch(/type="date"[\s\S]{0,200}aria-label=\{NDP_FIELD\}\s*value=\{ndpLastPaidDate \?\? ''\}\s*max=\{todayLocalISO\(\)\}/);
    expect(page, 'NDP a day picked is saved; a cleared field writes nothing (Sweep 3)').toMatch(
      /const paid = typedISODate\(e\.target\.value\);\s*if \(paid !== null\) setNdpLastPaidDate\(paid\);/);
    expect(page, 'NDP Clear clears, shown only with a day').toMatch(
      /\{ndpLastPaidDate !== null && \(\s*<button type="button" className=\{styles\.signOutBtn\} onClick=\{\(\) => setNdpLastPaidDate\(null\)\}>Clear<\/button>/);
    // one setter: the sidebar's, a plan edit (emitPlanSets — 5c's guard holds it before the plan loads)
    expect(SETTINGS, 'NDP the sidebar\'s setter').toContain('const setNdpLastPaidDate      = useStore((s) => s.setNdpLastPaidDate);');
    expect(SIDEBAR, 'NDP premise: the sidebar\'s setter').toContain('onChange={(e) => setNdpLastPaidDate(e.target.value)}');
    expect(read('src/store/slices/advisorJournalSlice.ts'), 'NDP premise: a plan edit').toContain(
      "setNdpLastPaidDate:          (v) => get().emitPlanSets([['ndpLastPaidDate', v]]),");
    expect(read('src/components/Settings/SettingsMain.tsx'), 'NDP the words').toContain("export const NDP_FIELD = 'Last non-draw payment';");
  });
});
