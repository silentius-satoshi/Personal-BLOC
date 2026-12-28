import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { shapeOf } from '../useEngineMacro';

/**
 * ⚠ The Engine · Macro's wiring (BL61 step 2), read off the source — the canvas needs a browser (`e2e/engineMacro.spec.ts`
 * drives it). Its run is THIS MONTH's facts through the plan's one builder; the scene and the words are pure; the
 * Engine crosses to beliefs in one file; it writes and stores nothing; its loop runs only while it can be seen. Each
 * assertion carries the tag its planted bug turns red.
 */
const ROOT = process.cwd();
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
/** Code with its comments removed — block, JSX and line comments (a `//` after a `:` is a URL, kept). */
const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const DIR = 'src/components/Engine';
const FILES = readdirSync(join(ROOT, DIR)).filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => `${DIR}/${f}`);
const importsOf = (src: string): string[] => [...src.matchAll(/^import[\s\S]*?from '([^']+)';/gm)].map((m) => m[1]);
/** The modules a file imports at run time (an `import type` line carries nothing). */
const runtimeImportsOf = (src: string): string[] => [...src.matchAll(/^import (?!type )[\s\S]*?from '([^']+)';/gm)].map((m) => m[1]);
const RUN = read(`${DIR}/macroRun.ts`);
const SCENE = read(`${DIR}/macroScene.ts`);
const VIEW = read(`${DIR}/macroView.ts`);
const DRAW = read(`${DIR}/macroDraw.ts`);
const HOOK = strip(read(`${DIR}/useEngineMacro.ts`));
const MACRO = strip(read(`${DIR}/EngineMacro.tsx`));
const CANVAS = strip(read(`${DIR}/MacroCanvas.tsx`));
const FACE = strip(read(`${DIR}/EngineFace.tsx`));
const PLATE = strip(read(`${DIR}/EnginePlate.tsx`));
const CSS = strip(read(`${DIR}/EngineFace.module.css`));
const PLAN_RUN = strip(read('src/components/Almanac/planRun.ts'));
const BELIEF = /simulation\/(powerLaw|cyclePath|cycleModel|pricePaths|cycleReplays)'?$/;

describe('⭐ ONE RUN — Macro runs the plan of record, from THIS MONTH\'s own facts', () => {
  it('⭐ ONE RUN — the hook takes THIS MONTH\'s facts and hands them to the plan\'s builder; the Engine runs no engine of its own', () => {
    // mutation: a second gathering of the facts from the store; the Engine calling the engine or the placement itself → red
    expect(HOOK, 'ONE RUN THIS MONTH\'s run').toContain('const pm = usePlanMonth();');
    expect(HOOK, 'ONE RUN its facts, the very object').toContain('const facts = pm.run.facts;');
    expect(HOOK, 'ONE RUN on the path, to the horizon').toContain('useMemo(() => macroRunOf(facts, path, years, picked), [facts, path, years, picked])');
    expect(HOOK, 'ONE RUN no store of its own').not.toMatch(/useStore|\/store\//);
    expect(strip(RUN), 'ONE RUN through the plan\'s builder').toContain('planPathRun(facts, macroPricePath(path, facts.price, startDate, months, back))');
    for (const f of FILES) {
      const src = strip(read(f));
      expect(src, `ONE RUN ${f}: no engine call`).not.toMatch(/\brunCyclingSim\(/);
      expect(src, `ONE RUN ${f}: no placement call`).not.toMatch(/\bplacementPlan\(/);
    }
    // the plan's builder: THIS MONTH is the path run on its flat year — one body, not two
    expect(PLAN_RUN, 'ONE RUN THIS MONTH through the same sequence').toMatch(
      /export function planMonthRun\(f: PlanMonthFacts\): PlanMonthRun \{\s*return planPathRun\(f, Array\.from\(\{ length: PLAN_RUN_MONTHS \+ 1 \}, \(\) => f\.price\)\);\s*\}/);
    expect(PLAN_RUN.match(/runCyclingSim\(/g)?.length, 'ONE RUN the builder calls the engine once').toBe(1);
    expect(PLAN_RUN, 'ONE RUN the builder stays belief-free: the path arrives as numbers').not.toMatch(/plConvergencePath|cycleConvergencePath|cycleLegAt/);
  });

  it('⭐ CROSSING — beliefs become numbers in one Engine file; the scene, the words and the drawing import none', () => {
    // mutation: the scene reading the cycle model; the words importing the path's names from the power law → red
    const crossers = FILES.filter((f) => runtimeImportsOf(read(f)).some((i) => BELIEF.test(i))).sort();
    expect(crossers, 'CROSSING the Engine\'s two: the facts hook (today\'s support and leg) and Macro\'s run').toEqual(
      [`${DIR}/macroRun.ts`, `${DIR}/useEngineFacts.ts`].sort());
    for (const [name, src] of [['macroScene', SCENE], ['macroView', VIEW], ['macroDraw', DRAW]] as const) {
      const imps = importsOf(src);
      expect(imps.length, `CROSSING ${name} non-vacuous`).toBeGreaterThan(2);
      for (const i of imps) expect(i, `CROSSING ${name} imports ${i}`).not.toMatch(/\/store\/|^react$|\/hooks\/|usePlanMonth|useEngineFacts|useEngineMacro/);
      expect(runtimeImportsOf(src), `CROSSING ${name}: the run reaches it as a type`).not.toContain('./macroRun');
    }
    expect(SCENE, 'CROSSING the run, a type').toMatch(/^import type \{ MacroPath, MacroRun, MacroTurn \} from '\.\/macroRun';$/m);
  });

  it('⭐ LAYERS — the drawing computes no figure and prints no dollar; every word is the view\'s', () => {
    expect(importsOf(DRAW).sort(), 'LAYERS the drawing reads the scene, the paint, the machine\'s shared parts, the type\'s fit and the words\' type')
      .toEqual(['../../simulation/supportPolicy', './engineDraw', './enginePalette', './engineView', './machineArt', './macroScene', './macroView', './tapeDraw'].sort());
    expect(DRAW, 'LAYERS from the Micro words it takes the fit alone').toMatch(/^import \{ fitFontLoop \} from '\.\/engineView';$/m);
    expect(DRAW, 'LAYERS the words, a type').toMatch(/^import type \{ MacroLabels \} from '\.\/macroView';$/m);
    expect(DRAW, 'LAYERS no figure of its own').not.toMatch(/deriveSafetyView|cbSeizurePrice|ltvOf\(|fmtUSD|fmtLtvPct|usdK|toLocaleString\(|\$\$\{|'\$'/);
    // the page composes no sentence: it prints no dollar, and neither a tag's text nor a label is written in it
    for (const [name, src] of [['EngineMacro', MACRO], ['MacroCanvas', CANVAS]] as const) {
      expect(src, `LAYERS ${name}: no dollar of its own`).not.toMatch(/toLocaleString\(|fmtUSD|fmtLtvPct|\$\$\{/);
      expect(src, `LAYERS ${name}: no text written between tags`).not.toMatch(/>[A-Za-z][A-Za-z ,.'’·-]*<\//);
      expect(src, `LAYERS ${name}: no label written in place`).not.toMatch(/aria-label="|title="|="[^"]* [^"]*"/);
    }
  });
});

describe('⭐ READS ONLY — nothing written, nothing stored', () => {
  it('⭐ READS ONLY — Macro\'s files touch no store and no storage; what it keeps for the session is a module variable', () => {
    // mutation: the path or the month saved to the store or to localStorage → red
    for (const [name, src] of [['EngineMacro', MACRO], ['MacroCanvas', CANVAS], ['useEngineMacro', HOOK], ['macroRun', strip(RUN)], ['macroScene', strip(SCENE)], ['macroView', strip(VIEW)]] as const) {
      expect(src, `READS ONLY ${name}: no store`).not.toMatch(/useStore|\/store\/|setState\(/);
      expect(src, `READS ONLY ${name}: no storage`).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    }
    expect(MACRO, 'READS ONLY the path, kept in memory').toMatch(/let lastPath: MacroPath = MACRO_OPENS_ON;[\s\S]*const setPath = \(p: MacroPath\): void => \{ lastPath = p; setPathState\(p\); \};/);
    expect(MACRO, 'READS ONLY the window, kept in memory once picked: until then it follows the price').toMatch(/let lastBack: MacroBack \| null = null;[\s\S]*const setPicked = \(b: MacroBack\): void => \{ lastBack = b; setPickedState\(b\); \};/);
    expect(MACRO, 'READS ONLY the month starts at today each time the view opens').toContain('const [month, setMonth] = useState(0);');
    expect(FACE, 'READS ONLY the view and the horizon, kept in memory').toMatch(/let lastView: EngineViewKey = ENGINE_OPENS_ON;\s*let lastYears = MACRO_OPENS_YEARS;/);
    expect(FACE, 'READS ONLY no storage on the face').not.toMatch(/localStorage|sessionStorage/);
  });
});

describe('⭐ SWITCH — the face\'s two views', () => {
  it('⭐ SWITCH — under the price bar; Macro takes the machine\'s place; a tried price and an open card are Micro\'s and go', () => {
    // mutation: Macro drawn with a tried price as "today"; Micro's card left open over Macro → red
    expect(FACE, 'SWITCH after the plate').toMatch(/<\/header>\s*<div className=\{styles\.mmBar\}>\s*<div className=\{styles\.mmSeg\} role="group" aria-label=\{ENGINE_VIEW_LABEL\}>/);
    expect(FACE, 'SWITCH pressed says which').toContain('aria-pressed={view === v.key} onClick={() => setView(v.key)}');
    expect(FACE, 'SWITCH going over lets go of Micro\'s tried price and card').toMatch(
      /const setView = \(v: EngineViewKey\): void => \{\s*if \(v === view\) return;\s*lastView = v;\s*setTried\(null\);\s*setOpen\(null\);\s*setViewState\(v\);\s*\};/);
    expect(FACE, 'SWITCH Macro in the machine\'s place, on today\'s own card').toMatch(
      /\{view === 'macro' \? \(\s*<EngineMacro facts=\{facts\} today=\{scene\.card\} width=\{width\} wrapRef=\{wrapRef\} reducedMotion=\{reducedMotion\}\s*years=\{years\} onYears=\{setYears\} \/>/);
    expect(FACE, 'SWITCH Micro\'s buttons are Micro\'s').toContain("{view === 'micro' && (<>");
    expect(FACE, 'SWITCH the canvas\'s box is measured again in each view').toMatch(/ro\.observe\(el\);\s*return \(\) => ro\.disconnect\(\);\s*\}, \[view\]\);/);
    expect(FACE, 'SWITCH Macro names the run\'s last year').toContain('engineViews(new Date(todayLocalISO()).getUTCFullYear() + years)');
    expect(FILES.filter((f) => /import EngineMacro from/.test(read(f))), 'SWITCH one way in').toEqual([`${DIR}/EngineFace.tsx`]);
  });

  it('⭐ DAY — the Outside lamp\'s day is the price bar\'s own: the Dashboard chart\'s 1D line, the live price its last point', () => {
    // mutation: a 24-hour change of Macro's own (another range, no live point, read while the history is stale) → red
    for (const [name, src] of [['the price bar', PLATE], ['Macro', HOOK]] as const) {
      expect(src, `DAY ${name}: the 1D history`).toContain("useBtcHistory('1D')");
      expect(src, `DAY ${name}: stale history, no move`).toContain('if (asOf !== null) return null;');
      expect(src, `DAY ${name}: the live price its last point`).toContain('withLivePoint(candles, tick, true)');
    }
    expect(HOOK, 'DAY the one move').toContain('return lineChangePct(withLivePoint(candles, tick, true));');
  });
});

describe('⭐ BAR — the alignment board is the prototype\'s one bar', () => {
  it('⭐ BAR — the verdict\'s cell with the gyro, then three buttons; a pressed lamp\'s reading goes in the cell, one at a time; the rings turn by their own lamps', () => {
    // mutation: the gyro's rings all read one lamp; two lamps pressed at once; a lamp's reading written by the page → red
    expect(MACRO, 'BAR one lamp pressed at a time, pressed again to let go').toContain('onClick={() => setPeek(peek === k ? null : k)}');
    expect(MACRO, 'BAR the pressed one, said').toContain('aria-pressed={peek === k}');
    expect(MACRO, 'BAR each button named by the view').toContain('aria-label={lampLabel(k, lamps[k])}');
    expect(MACRO, 'BAR the cell\'s words are the view\'s').toContain('const cell = boardCell(scene, lamps, peek);');
    expect(MACRO, 'BAR the verdict for a screen reader').toContain('<span className={styles.srOnly}>{boardVerdict(scene)}</span>');
    expect(MACRO, 'BAR each ring turns and colours by its own lamp').toMatch(
      /className=\{RING_CLASS\[scene\.lamps\[g\.key\]\.level\]\}\s*style=\{\{ transform: `rotate\(\$\{gyroTurn\(scene\.lamps\[g\.key\]\.level\)\}deg\)` \}\}/);
    expect(MACRO, 'BAR the rings\' geometry is the scene\'s').toContain('{GYRO_RINGS.map((g) => (');
    expect(MACRO, 'BAR the at-support line on either side of the limit').toContain('data-over={atSupport.over} data-engine-halt={atSupport.halt ?? undefined}>{atSupport.text}</p>');
    // one bar: the prototype's columns and height; it would grow before it cut a word
    expect(CSS, 'BAR one row: the cell, then three lamps').toMatch(/\.lamps \{[^}]*grid-template-columns: minmax\(0, 1fr\) repeat\(3, 52px\);[^}]*min-height: 52px;/);
    expect(CSS, 'BAR never a fixed height').not.toMatch(/\.lamps \{[^}]*[^-]height: 52px/);
    expect(CSS, 'BAR the gyro\'s rings ease, and are still under reduced motion').toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.gyro circle \{ transition: none; \} \}/);
  });

  it('⭐ FIT — the tanks\' words shrink to their tank, measured, never cut; the pipe\'s note prints only where it fits', () => {
    // mutation: the words printed at a fixed size (a narrow phone cuts them at the tank's wall) → red
    const draw = strip(DRAW);
    expect(draw, 'FIT measured until it fits').toMatch(/function fitted\([^)]*\): void \{\s*const px = fitFontLoop\(basePx, \(p\) => \{ ctx\.font = `\$\{weight\} \$\{p\}px \$\{FONT\}`; return ctx\.measureText\(text\)\.width; \}, room\);/);
    for (const line of ['inf.lab.state', 'inf.lab.line1', 'inf.lab.line2', 'inf.why', 'inf.alert']) {
      expect(draw, `FIT ${line} fitted`).toMatch(new RegExp(`fitted\\(ctx, ${line.replace(/\./g, '\\.')}, `));
    }
    expect(draw, 'FIT the note between the valves, or not at all')
      .toContain('if (ctx.measureText(l.pipeNote).width < s.valves[1].x - s.valves[0].x - 28) ctx.fillText(l.pipeNote,');
    expect(MACRO, 'FIT the player opens at the prototype\'s speed').toContain('let lastSpeed = MACRO_OPENS_SPEED;');
  });
});

describe('⭐ STILL — motion only while it can be seen, and never under reduced motion', () => {
  it('⭐ STILL — the loop runs while visible, on screen and in motion; a still frame a scene otherwise; Play stops when the page is hidden', () => {
    // mutation: the loop running off screen; Play running behind a hidden page; the beckon under reduced motion → red
    expect(CANVAS, 'STILL the loop\'s three conditions').toContain('const running = visible && !reducedMotion && onScreen;');
    // on screen is the observer's NEWEST word (`lib/onScreen.ts`): "on, then off" in one callback is off. Mutation: any entry → red
    expect(CANVAS, 'STILL on screen, as the observer says: its newest word').toContain('setOnScreen(onScreenNow(es))');
    expect(CANVAS, 'STILL a frame a scene').toMatch(/useEffect\(\(\) => \{\s*if \(!visible \|\| reducedMotion\) still\(\);\s*\}, \[scene, labels, visible, reducedMotion, still\]\);/);
    expect(CANVAS, 'STILL the loop is cancelled').toContain('return () => cancelAnimationFrame(frame.current);');
    expect(MACRO, 'STILL Play pauses behind a hidden page').toContain('if (!visible) { setPlaying(false); return; }');
    expect(MACRO, 'STILL Play\'s clock is cleared').toContain('return () => clearInterval(id);');
    expect(MACRO, 'STILL Play ends where the plan does, by the scene\'s own rule').toContain('const end = macroPlayEnd(scene.planFig, scene.months);');
    // v1.3: Play names the year of the month it stops at; "again" only where a Play reached it, never a month a hand took
    // it to (mutations: the run's last year; "again" at any stop → red). v1.4 (Claude Code's m5): the stop it reached is
    // the path's, the horizon's and the month's — a new price's run keeps it (mutation: keyed on the run object → red
    // here and in the LIVE TICK e2e)
    expect(MACRO, 'STILL the stop Play reaches').toContain('const stopKey = `${path} ${macro.back} ${years} ${end}`;');
    expect(MACRO, 'STILL Play\'s word').toContain('const playWord = playWordOf({ playing, atEnd, reached: reachedStop === stopKey, endMs: monthMsOf(macro)(end) });');
    // v1.5 (Claude Code's m2): Play ends AT the stop — a new price can pull the stop behind the playhead, and the interval's
    // clamp never runs once Play has stopped (mutation: the month left where it stood, past the stop, under "again" → red)
    expect(MACRO, 'STILL a Play that reaches the stop ends at it, and marks it')
      .toMatch(/useEffect\(\(\) => \{\s*if \(!playing \|\| !atEnd\) return;\s*setPlaying\(false\);\s*setMonth\(\(m\) => Math\.min\(m, end\)\);\s*setReachedStop\(stopKey\);\s*\}, \[playing, atEnd, end, stopKey\]\);/);
    expect(MACRO, 'STILL a hand\'s travel unmarks it').toContain('const travel = (m: number): void => { setPlaying(false); setPlayed(true); setReachedStop(null); setMonth(m); };');
    expect(strip(MACRO), 'STILL …never the run object').not.toMatch(/=== macro\b|setReached\w*\(macro\)/);
    expect(MACRO, 'STILL …and by no rule of the page\'s own').not.toMatch(/soldMonth \?\?/);
    expect(CSS, 'STILL no beckon under reduced motion').toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.beckon \{ animation: none; \}\s*\}/);
    expect(strip(DRAW), 'STILL the drawing holds every moving thing still').toMatch(/if \(!m\.init \|\| o\.reduce\) \{\s*m\.t = s\.t; m\.angle = target;/);
  });

  it('⭐ HAND — the chart takes a finger only by a sideways stroke; the wheel has a handle of its own that the page can\'t scroll under', () => {
    expect(CANVAS, 'HAND sideways, clearly').toContain('pr.finger ? dx > 8 && dx > dy * 1.2 : pr.moved');
    // v1.3: a finger's wobble is still a tap (Micro's own rule), and the press keeps its pointer to the end — a mouse let go
    // off the canvas still ends it (mutations: "any move is no tap"; no capture → red here and in the HAND e2e)
    expect(CANVAS, 'HAND a travel, a mouse\'s drag or a cancelled press is no tap').toContain('if (lp !== null && (lp.cancelled === true || lp.travelling || (!lp.finger && lp.moved))) return;');
    // v1.5 (Claude Code's m3): a press that was cancelled or lost its pointer says so — a finger's `moved` alone still taps
    expect(CANVAS, 'HAND a cancelled press is marked').toContain('lastPress.current = { ...pr, moved: true, cancelled: true };');
    expect(CANVAS.match(/cancelled: true/g), 'HAND …by `onCancel` alone: a plain press never is').toHaveLength(1);
    // v1.4 (Claude Code's m3, m4): a mouse presses with its main button alone — a right-button drag never travels — and a
    // press that loses its pointer ends there, on the chart and on the wheel (mutations: no button check; no lost-capture
    // handler → red here and in the HAND e2e)
    expect(strip(CANVAS), 'HAND the chart\'s press: the main button alone, and it keeps its pointer').toMatch(
      /const onDown = \(e: ReactPointerEvent<HTMLCanvasElement>\): void => \{\s*if \(e\.pointerType === 'mouse' && e\.button !== 0\) return;\s*e\.currentTarget\.setPointerCapture\(e\.pointerId\);/);
    expect(strip(CANVAS), 'HAND the wheel\'s press: the main button alone, and it keeps its pointer').toMatch(
      /const onWheelDown = \(e: ReactPointerEvent<HTMLDivElement>\): void => \{\s*if \(e\.pointerType === 'mouse' && e\.button !== 0\) return;\s*e\.currentTarget\.setPointerCapture\(e\.pointerId\);/);
    expect(CANVAS, 'HAND a press that loses its pointer ends: the chart').toMatch(/onPointerCancel=\{onCancel\}\s*onLostPointerCapture=\{onCancel\}/);
    expect(CANVAS, 'HAND …and the wheel').toMatch(/onPointerCancel=\{onWheelUp\}\s*onLostPointerCapture=\{onWheelUp\}/);
    expect(CANVAS, 'HAND a tap is not a turn').toContain('if (Math.abs(tn.turned) < 0.04) return;');
    expect(CSS, 'HAND the wheel\'s handle').toMatch(/\.wheelHandle \{[^}]*touch-action: none;/);
    expect(CSS, 'HAND the picture still scrolls the page').toMatch(/\.canvas \{[^}]*touch-action: pan-y;/);
  });
});

describe('⭐ STEADY — the status keeps its height for the whole run', () => {
  it('⭐ STEADY — the page and the list build a month\'s words by one function; a hidden twin with the status\'s own classes is measured with every month\'s words; the text and the bar are kept that tall', () => {
    // mutation: the list built apart from the page's words; the twin with a class of its own; the least height dropped
    // from the text or the bar; the twin measured each month → red
    expect(MACRO, 'STEADY the page\'s words').toContain('const { status, atSupport, lamps } = monthWords(scene, monthMsOf(macro), facts.moveBringsCbWithin);');
    const view = strip(VIEW);
    expect(view, 'STEADY the list\'s words, the same way').toContain('const w = monthWords(mo, monthMs, moveBringsCbWithin);');
    expect(view, 'STEADY the list\'s month is the scene\'s own part').toContain('const mo = macroMonth(facts, t, planFig);');
    expect(strip(SCENE), 'STEADY the scene reads its month from that part').toContain('const mo = macroMonth(facts, month);');
    expect(view, 'STEADY every lamp pressed, and none').toContain('for (const peek of [null, ...LAMP_ORDER]) {');
    expect(MACRO, 'STEADY the list, once a run').toContain('const steady = useMemo(() => macroSteady(macroFacts, facts.moveBringsCbWithin), [macroFacts, facts.moveBringsCbWithin]);');
    expect(MACRO, 'STEADY the text keeps the tallest month\'s height').toContain('<div className={styles.statusText} style={textMin !== null ? { minHeight: textMin } : undefined} data-engine-status-text="">');
    expect(MACRO, 'STEADY the bar too').toMatch(/<div className=\{styles\.lamps\} style=\{barMin !== null \? \{ minHeight: barMin \} : undefined\} role="group"/);
    // the twin: the status's own classes on the status's own elements, each part named for the hook
    for (const part of [
      '<div className={styles.statusText} data-size={SIZE.text}>',
      '<span className={styles.zoneChip} data-size={SIZE.chip} />',
      '<h1 className={styles.verdict} data-size={SIZE.head} />',
      '<p className={styles.verdictSub} data-size={SIZE.sub} />',
      '<p className={styles.atSupport} data-size={SIZE.at} />',
      '<div className={styles.lamps} data-size={SIZE.bar}>',
      '<span className={styles.lampWord} data-size={SIZE.word} />',
      '<span className={styles.lampSub} data-size={SIZE.cellSub} />',
      '<span className={styles.lampRead} data-size={i === 0 ? SIZE.read : undefined} />',
    ]) expect(MACRO, `STEADY the twin has ${part}`).toContain(part);
    expect(MACRO, 'STEADY the twin is the readout\'s box, out of sight').toContain('className={`${styles.readout} ${styles.sizer}`} aria-hidden="true" data-engine-sizer=""');
    expect(MACRO, 'STEADY the twin never re-renders (the hook writes its text)').toContain('const StatusSizer = memo(function StatusSizer(');
    expect(MACRO, 'STEADY the twin sits outside the status, so the status\'s own text is only its own')
      .toMatch(/<\/div>\s*<StatusSizer sizerRef=\{sizerRef\} \/>\s*<\/div>\s*<div ref=\{wrapRef\}/);
    // the real status: the same classes, in the same order
    for (const cls of ['styles.zoneChip', 'styles.verdict', 'styles.verdictSub', 'styles.atSupport', 'styles.lampWord', 'styles.lampSub', 'styles.lampRead']) {
      expect(MACRO.match(new RegExp(`${cls.replace('.', '\\.')}(?![A-Za-z])`, 'g'))?.length, `STEADY ${cls}: on the status and on its twin`).toBe(2);
    }
    // the hook: measured when the list changes and when the width does; every text, every cell, every reading; left empty
    expect(HOOK, 'STEADY measured on a new list').toMatch(/useLayoutEffect\(\(\) => \{[\s\S]*\}, \[steady\]\);/);
    expect(HOOK, 'STEADY every month\'s texts').toContain('for (const t of steady.texts) {');
    expect(HOOK, 'STEADY every cell').toContain('for (const c of steady.cells) {');
    expect(HOOK, 'STEADY every reading').toContain('for (const r of steady.reads) {');
    expect(HOOK, 'STEADY a month without a chip or an at-support line is measured without').toContain('if (t.chip === null) chip.remove();');
    expect(HOOK).toContain('if (t.at === null) at.remove();');
    expect(HOOK, 'STEADY only a new layout measures again').toContain('if (l === layout) return;');
    expect(HOOK, 'STEADY …and it does measure').toMatch(/layout = l;\s*measure\(l\);\s*\};/);
    expect(HOOK, 'STEADY the layout: the twin\'s width, and the headline\'s size, which follows the window where a computer\'s column does not')
      .toContain('const layoutOf = (): string => `${Math.round(el.getBoundingClientRect().width * 10) / 10} ${getComputedStyle(head).fontSize}`;');
    expect(HOOK, 'STEADY a new width, seen').toContain('const ro = typeof ResizeObserver === \'undefined\' ? null : new ResizeObserver(check);');
    expect(HOOK, 'STEADY a new window, seen').toContain("window.addEventListener('resize', check);");
    expect(HOOK, 'STEADY both let go').toContain("return () => { window.removeEventListener('resize', check); ro?.disconnect(); };");
    // only what has not been measured at this width is laid out: live, the facts are new every second
    expect(HOOK, 'STEADY a text already measured is not laid out again').toMatch(/let h = now\.text\.get\(key\) \?\? old\.text\.get\(key\);\s*if \(h === undefined\) \{\s*wroteText = true;/);
    expect(HOOK, 'STEADY nor a pair of the bar\'s words, nor a reading').toMatch(/let h = now\.cell\.get\(key\) \?\? old\.cell\.get\(key\);\s*if \(h === undefined\) \{ wroteCell = true;/);
    expect(HOOK).toMatch(/let h = now\.read\.get\(key\) \?\? old\.read\.get\(key\);\s*if \(h === undefined\) \{ wroteRead = true;/);
    // …and texts that differ in their digits alone are one shape, laid out once: every digit is as wide as the next (the
    // page's tabular figures). Mutation: the shape by the text itself (20 years: some 360 layouts at a tap) → red; a letter
    // or a mark folded in too (a "Dec" laid out as a "May") → red
    expect(HOOK, 'STEADY a text\'s key is its shape').toContain("const key = shapeOf([t.chip ?? NO_PART, t.head, t.sub, t.at ?? NO_PART].join('\\n'));");
    expect([shapeOf('Dec 2031: 45.49% buffer, $9,999'), shapeOf('$10,000')], 'STEADY the digits alone').toEqual(['Dec 0000: 00.00% buffer, $0,000', '$00,000']);
    expect(CSS, 'STEADY premise: the page\'s digits are one width').toMatch(/\.page \{[^}]*font-variant-numeric: tabular-nums;/);
    expect(HOOK, 'STEADY a new layout forgets them all').toContain('const old = seen.current.layout === layout ? seen.current : unseen(layout);');
    expect(HOOK, 'STEADY what this list measured is kept for the next, and nothing else').toContain('seen.current = now;');
    expect(HOOK, 'STEADY a chip that is not there is not an empty chip').toContain('t.chip ?? NO_PART, t.head, t.sub, t.at ?? NO_PART');
    expect(HOOK, 'STEADY the twin is left empty').toContain("for (const n of [chip, head, sub, at, read]) n.textContent = '';");
    expect(HOOK, 'STEADY it stores nothing').not.toMatch(/localStorage|sessionStorage|useStore/);
    // the styles: the twin out of sight and out of the flow; the words' grid is the readout's, one level down
    expect(CSS, 'STEADY the twin').toMatch(/\.sizer \{\s*position: absolute;\s*left: 0;\s*right: 0;\s*top: 0;\s*visibility: hidden;\s*pointer-events: none;/);
    expect(CSS, 'STEADY its box').toMatch(/\.steadyBox \{ position: relative; \}/);
    const grid = (sel: string): string => (new RegExp(`\\${sel} \\{([^}]*)\\}`).exec(CSS)?.[1] ?? '').replace(/\s+/g, ' ');
    for (const decl of ['grid-template-columns: auto 1fr;', 'column-gap: 12px;', 'row-gap: 4px;', 'align-items: center;', 'align-content: start;']) {
      expect(grid('.readout'), `STEADY premise: the readout's grid has ${decl}`).toContain(decl);
      expect(grid('.statusText'), `STEADY the words' grid has ${decl}`).toContain(decl);
    }
    expect(CSS, 'STEADY on a phone, one column, as the readout').toMatch(/@media \(max-width: 720px\) \{\s*\.statusText \{ grid-template-columns: 1fr; \}\s*\}/);
    expect(CSS, 'STEADY no pill: the sentence takes the row, as in the readout').toContain('.statusText > .verdict:first-child { grid-column: 1 / -1; }');
  });
});
