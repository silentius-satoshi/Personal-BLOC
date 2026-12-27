import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { COMPUTER_MQ, journalTab, simpleAsDrawn } from '../ownerPages';

/**
 * The owner's header (BL67 item 2, BL68 — spec `pbloc-spec-v2-look-v1`): v2's app bar on every owner page — the brand,
 * Dashboard · Engine · Journal · Almanac, Settings at its right end with the backup dot, Full mode on a computer alone —
 * and full mode a computer's: a phone always opens simple mode, read at the screen, never written.
 *
 * The repo has no component-render harness, so the wiring is read off the source (as backPlace.test.ts and
 * viewerAccess.test.ts read AppShell); e2e/v2Look.spec.ts drives it.
 */
const ROOT = process.cwd();
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const SHELL = strip(read('src/components/Layout/AppShell.tsx'));
const HEADER = strip(read('src/components/Layout/OwnerHeader.tsx'));
const CSS = strip(read('src/components/Layout/OwnerHeader.module.css'));

describe('⭐ the rules (ownerPages)', () => {
  it('⭐ FULL MODE — a computer\'s: simple mode as drawn is the setting OR a screen under a computer\'s — every combination; full mode only with the setting, on a computer', () => {
    // v1.1 (Claude Code's m5): THE rule AppShell draws by (through useSimpleHere — SCREEN), never a copy of it
    let full = 0;
    for (const simpleMode of [false, true]) for (const computer of [false, true]) {
      const want = simpleMode || !computer;
      expect(simpleAsDrawn({ simpleMode, computer }), `FULL MODE ${simpleMode}/${computer}`).toBe(want);
      if (!want) full++;
    }
    expect(full, 'FULL MODE non-vacuous: one combination draws full mode').toBe(1);
    // a computer is the Almanac dock's own (ControlDock's WIDE). Mutation: 640 or 1023 → red
    expect(COMPUTER_MQ).toBe('(min-width: 1024px)');
    expect(read('src/components/Almanac/ControlDock.tsx'), 'FULL MODE premise: the dock\'s computer').toContain(`const WIDE = '${COMPUTER_MQ}';`);
  });

  it('⭐ JOURNAL TAB — the header\'s Dashboard and Journal leave a page drawn over simple mode for the tab it was on; never for a page of the header\'s', () => {
    expect(journalTab('living'), 'JOURNAL TAB the tab it was on').toBe('living');
    expect(journalTab('advisor'), 'JOURNAL TAB any journal tab').toBe('advisor');
    expect(journalTab('almanac'), 'JOURNAL TAB never the Almanac').toBe('living');
    expect(journalTab('engine'), 'JOURNAL TAB never the Engine').toBe('living');
  });
});

describe('⭐ the header (OwnerHeader)', () => {
  it('⭐ BAR — the brand, the four pages in v2\'s order with v2\'s icons, Settings at the right end; the page marked; in v2\'s look', () => {
    const keys = [...HEADER.matchAll(/\{ key: '(\w+)', name: '(\w+)', icon:/g)].map((m) => `${m[1]}:${m[2]}`);
    // GROWTH INVARIANT: four pages and Settings. Mutation: a fifth page → red
    expect(keys, 'BAR four pages, in order').toEqual(['dashboard:Dashboard', 'engine:Engine', 'journal:Journal', 'almanac:Almanac']);
    expect(HEADER, 'BAR the brand').toContain('<span className={styles.name}>Personal ₿LOC</span>');
    expect(HEADER, 'BAR each page named and marked').toMatch(/aria-label=\{p\.name\}\s*aria-current=\{page === p\.key \? 'page' : undefined\}/);
    expect(HEADER, 'BAR Settings, v2\'s sliders, last').toMatch(/<span className=\{styles\.settingsWrap\}>[\s\S]*M3 5h8M15 5h2M3 10h2M9 10h8M3 15h9M16 15h1[\s\S]*<\/span>\s*<\/div>\s*<\/nav>/);
    expect(HEADER, 'BAR in v2\'s look: the Engine page\'s theme on its root').toContain('<nav className={styles.appbar} style={ENGINE_THEME}');
    expect(read('src/components/Engine/EngineFace.module.css') + CSS, 'BAR premise: the files read').toMatch(/\.appbar/);
  });

  it('⭐ BACKUP DOT — the gate\'s amber dot on Settings, read in the header itself, so every owner page carries it (R2c-2)', () => {
    expect(HEADER, 'BACKUP DOT the gate, read here').toContain('const settingsAlert    = !isBackupGateSatisfied({ keyProvenance, backupVerifiedAt });');
    expect(HEADER, 'BACKUP DOT drawn while unsatisfied').toContain('{settingsAlert && <span className={styles.badgeDot} aria-hidden="true" data-backup-dot="" />}');
    expect(HEADER, 'BACKUP DOT said, too').toContain("aria-label={settingsAlert ? 'Settings — save your Recovery Key' : 'Settings'}");
    expect(CSS, 'BACKUP DOT amber').toMatch(/\.badgeDot \{[^}]*background: var\(--amber\);/);
  });

  it('⭐ FULL MODE ICON — from 1024 px only; it writes the setting, and only on a computer', () => {
    expect(HEADER, 'FULL MODE ICON the screen, read').toContain('const computer = useMediaQuery(COMPUTER_MQ);');
    expect(HEADER, 'FULL MODE ICON only there').toMatch(/\{computer && \(\s*<button type="button" className=\{styles\.iconBtn\} onClick=\{onFullMode\} aria-label="Switch to full app"/);
    for (const f of ['src/components/Daily/DailyModeView.tsx', 'src/components/SimpleMode/SimpleModeView.tsx']) {
      // the journal's "Full App →" link too: a phone's tap would write a setting the phone never shows
      expect(strip(read(f)), `FULL MODE ICON ${f}'s link, a computer's`).toMatch(/\{computer && \(\s*<button className=\{styles\.fullAppLink\} onClick=\{\(\) => setSimpleMode\(false\)\}>/);
    }
  });

  it('⭐ NEVER FIXED — in the page\'s flow, as v2\'s bar (EdgeBackGesture\'s page moves with a transform: ui.md)', () => {
    expect(CSS, 'NEVER FIXED').not.toMatch(/position:\s*(fixed|sticky)/);
    expect(CSS, 'NEVER FIXED premise: the bar\'s rule').toMatch(/\.appbar \{/);
  });
});

describe('⭐ one rule for the layout drawn (v1.1, Claude Code\'s M1)', () => {
  it('⭐ ONE RULE — no component reads the synced simpleMode but useSimpleHere: on a phone it is the computer\'s setting, not what the phone draws', () => {
    // Mutation: Settings → Sharing (or any page) back on useStore((s) => s.simpleMode) → red
    const all = (readdirSync(join(ROOT, 'src/components'), { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'));
    const READS = /useStore\(\s*\(?\w+\)?\s*=>\s*\w+\.simpleMode\b|getState\(\)\.simpleMode\b/;
    const readers = all.filter((f) => READS.test(strip(read(`src/components/${f}`)))).map((f) => f.split('/').pop());
    expect(readers, 'ONE RULE the hook alone reads it').toEqual(['useSimpleHere.ts']);
    expect(all.length, 'ONE RULE premise: the components read').toBeGreaterThan(100);
    for (const f of ['src/components/Settings/SharingPage.tsx', 'src/components/Settings/SettingsMain.tsx']) {
      expect(strip(read(f)), `ONE RULE ${f} asks it`).toMatch(/const \{ simpleHere(, computer)? \} = useSimpleHere\(\);/);
    }
    expect(strip(read('src/components/Settings/SharingPage.tsx')), 'ONE RULE the preview\'s button, as drawn').toContain('const preview = simpleHere ? (');
  });

  it('⭐ MONTHLY MODE — Settings\' switch says what this screen draws: on a phone, on, and no tap — full mode is a computer\'s (v1.1, Claude Code\'s m1)', () => {
    const SETTINGS = strip(read('src/components/Settings/SettingsMain.tsx'));
    // Mutation: the switch on the synced value, or a phone's tap writing a setting the phone never shows → red
    expect(SETTINGS, 'MONTHLY MODE as drawn; no tap on a phone').toContain('<Toggle value={simpleHere} onChange={setSimpleMode} disabled={!computer} />');
    expect(SETTINGS, 'MONTHLY MODE a phone says why').toContain("{computer ? 'Shows only your monthly plan — hides all charts and details' : MONTHLY_MODE_ON_A_PHONE}");
    expect(read('src/components/Settings/SettingsMain.tsx'), 'MONTHLY MODE the words').toContain("export const MONTHLY_MODE_ON_A_PHONE = 'A phone always shows Monthly Mode — full mode opens on a computer.';");
  });

  it('⭐ ONE WIDTH — on a computer one bar on every page: v2\'s 1240 px column, centred on the screen whatever the page\'s column (v1.1, the owner\'s call D7)', () => {
    // Mutation: the bar on its page's column again → red (e2e ONE WIDTH measures the tabs on every page)
    expect(CSS, 'ONE WIDTH v2\'s column, centred').toMatch(
      /@media \(min-width: 1024px\) \{\s*\.appbar \{\s*box-sizing: border-box;\s*width: min\(1240px, calc\(100vw - 48px\)\);\s*margin-left: calc\(50% - min\(620px, 50vw - 24px\)\);\s*margin-right: 0;\s*\}\s*\}/);
    expect(COMPUTER_MQ, 'ONE WIDTH premise: a computer is the full mode\'s').toBe('(min-width: 1024px)');
  });
});

describe('⭐ the wiring (read off AppShell)', () => {
  it('⭐ EVERY PAGE — the owner\'s header on the Dashboard, the Journal (Daily and Monthly), the Engine, the Almanac and Settings; never a viewer\'s or the preview\'s', () => {
    expect(SHELL, 'EVERY PAGE the Dashboard').toContain("ownerNav={ownerHeader('dashboard')}");
    expect(SHELL, 'EVERY PAGE Daily').toContain("<DailyModeView header={ownerHeader('journal')}");
    expect(SHELL, 'EVERY PAGE Monthly').toContain("<SimpleModeView header={ownerHeader('journal')}");
    expect(SHELL, 'EVERY PAGE the Engine').toContain("<EnginePage header={ownerHeader('engine')} />");
    expect(SHELL, 'EVERY PAGE Settings, the owner\'s').toContain("{ownerHeaderHere && <div className={styles.ownerBar}>{ownerHeader('settings')}</div>}");
    expect(SHELL, 'EVERY PAGE the Almanac, the owner\'s').toMatch(/\{ownerHeaderHere \? \(\s*<div className=\{styles\.ownerBar\}>\s*\{ownerHeader\('almanac'\)\}/);
    // Mutation: the header on a viewer's page, or in the owner's preview of one → red
    expect(SHELL, 'EVERY PAGE the gate').toContain('const ownerHeaderHere = !viewerMode && !previewing;');
    expect(SHELL.match(/ownerHeader\('/g)?.length, 'EVERY PAGE premise: six places, one each').toBe(6);
    for (const f of ['src/components/Daily/DailyModeView.tsx', 'src/components/SimpleMode/SimpleModeView.tsx']) {
      const src = strip(read(f));
      expect(src, `EVERY PAGE ${f} draws the header it is handed`).toContain('{header}');
      expect(src, `EVERY PAGE ${f} no brand of its own`).not.toMatch(/Personal ₿LOC/);
    }
    // one header: the old cluster gone, and the header drawn by AppShell alone
    const all = (readdirSync(join(ROOT, 'src'), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'));
    expect(all.filter((f) => /HeaderNavCluster/.test(f) || /HeaderNavCluster/.test(read(`src/${f}`))), 'EVERY PAGE the old cluster gone').toEqual([]);
    expect(all.filter((f) => /<OwnerHeader\b/.test(read(`src/${f}`))).map((f) => f.split('/').pop()), 'EVERY PAGE one place draws it').toEqual(['AppShell.tsx']);
  });

  it('⭐ SCREEN — simple mode as drawn is the setting OR a screen under 1024 px: read, never written', () => {
    const HOOK = strip(read('src/components/Layout/useSimpleHere.ts'));
    expect(HOOK, 'SCREEN read').toContain('const computer = useMediaQuery(COMPUTER_MQ);');
    expect(HOOK, 'SCREEN the rule, THE one').toContain('return { simpleHere: simpleAsDrawn({ simpleMode, computer }), computer };');
    expect(SHELL, 'SCREEN AppShell asks it').toContain('const { simpleHere } = useSimpleHere();');
    // Mutation: a phone writes simpleMode back to true (a synced setting) → red
    const effects = [...SHELL.matchAll(/useEffect\(\(\) => \{[\s\S]*?\}, \[[^\]]*\]\);/g)].map((m) => m[0]);
    expect(effects.length, 'SCREEN premise: the effects read').toBeGreaterThan(5);
    for (const e of effects) expect(e, 'SCREEN no effect writes the mode').not.toMatch(/setSimpleMode/);
    expect(SHELL.match(/setSimpleMode\(false\)/g)?.length, 'SCREEN full mode written by the header\'s icon alone').toBe(1);
  });

  it('⭐ WAYS — the header\'s pages: the journal by its view, leaving a page drawn over it; the Engine a tab; the Almanac\'s on a face to the grid; Settings once', () => {
    expect(SHELL, 'WAYS a page drawn over simple mode, left for the journal\'s tab').toContain("const leaveOver = () => {\n    if (activeTab === 'settings' || activeTab === 'almanac' || activeTab === 'engine') setActiveTab(journalTab(previousTab));");
    // Mutation: the Journal always on Daily → red (THIS MONTH, one tap from the Decision face its link opened — e2e LINK)
    expect(SHELL, 'WAYS the Dashboard on its view; the Journal on the view it was on, Daily from the Dashboard').toContain(
      "const toJournal = (view: 'dashboard' | 'daily') => {\n    if (view === 'dashboard' || simpleView === 'dashboard') setSimpleView(view);\n    leaveOver();");
    expect(SHELL, 'WAYS the Almanac\'s, on a face').toContain("onAlmanac={() => { if (activeTab !== 'almanac') goAlmanac(); else if (almanacTitleLink) almanacTitleLink(); }}");
    // v1.1 (the owner's call D5): on a subpage, Settings' own button goes to its list — the subpage's one-level back, as the
    // Almanac's goes to the grid from a face. Mutation: nothing on a subpage → red (e2e SETTINGS LIST)
    expect(SHELL, 'WAYS Settings, once; on a subpage, its list').toContain("onSettings={() => { if (activeTab !== 'settings') goSettings(); else settingsBackRef.current?.(); }}");
    // BL67 — a face's "‹ Almanac": back to the grid, named exactly "Almanac" for a screen reader
    expect(SHELL, 'WAYS ‹ Almanac').toMatch(/\{almanacTitleLink && \(\s*<button type="button" className=\{styles\.almanacBack\} onClick=\{almanacTitleLink\}>\s*<span aria-hidden="true">‹<\/span> Almanac\s*<\/button>/);
    // the edge swipe from Settings and the grid reveals the page it ends on — the Engine's too; and on the owner's way back to
    // the Almanac, plain app-bg (v1.1, Claude Code's m2: it lands on the grid). Mutation: the journal under it → red (e2e
    // SWIPE TO THE ALMANAC)
    expect(SHELL, 'WAYS Settings\' swipe').toContain('renderUnder={() => (settingsBackRef.current ? null : renderSimpleUnder(previousTab))}');
    expect(SHELL, 'WAYS the owner\'s swipe to the Almanac: plain').toMatch(/const renderSimpleUnder = \(to: StoreState\['previousTab'\]\) =>\s*ownerHeaderHere && to === 'almanac' \? null\s*:/);
    expect(read('src/components/Layout/backPlace.ts'), 'WAYS "← Engine"').toContain("if (to === 'engine' && !s.viewerMode && !s.viewerPreview) return 'Engine';");
  });
});
