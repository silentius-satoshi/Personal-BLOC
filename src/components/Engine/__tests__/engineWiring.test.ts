import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { useStore } from '../../../store/useStore';

/**
 * ⚠ The Engine · Micro's wiring (BL61, step 1), read off the source: the face has no render harness here (the canvas
 * needs a browser — `e2e/engine.spec.ts` drives it). Its facts are gathered where the Dashboard and THIS MONTH gather
 * them; it writes nothing; its frame loop runs only while it can be seen; its colours are tokens. Each assertion
 * carries the tag its planted bug turns red.
 */
const ROOT = process.cwd();
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
/** Code with its comments removed — block, JSX and line comments (a `//` after a `:` is a URL, kept). */
const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const DIR = 'src/components/Engine';
const FILES = readdirSync(join(ROOT, DIR)).filter((f) => /\.(ts|tsx|css)$/.test(f)).map((f) => `${DIR}/${f}`);
const FACTS = strip(read(`${DIR}/useEngineFacts.ts`));
const FACE = strip(read(`${DIR}/EngineFace.tsx`));
const CANVAS = strip(read(`${DIR}/EngineCanvas.tsx`));
const SCENE = read(`${DIR}/engineScene.ts`);
const VIEW = read(`${DIR}/engineView.ts`);
const DRAW = read(`${DIR}/engineDraw.ts`);
const TAPE = read(`${DIR}/tapeDraw.ts`);
const ART = read(`${DIR}/machineArt.ts`);
const PALETTE = `${DIR}/enginePalette.ts`;
const THEME_FILE = `${DIR}/engineTheme.ts`;
const importsOf = (src: string): string[] => [...src.matchAll(/^import[\s\S]*?from '([^']+)';/gm)].map((m) => m[1]);

describe('⭐ one source for each figure', () => {
  it('⭐ ONE SOURCE — the Dashboard\'s inputs as the Dashboard builds them; THIS MONTH\'s run and its month 1, as Daily reads it', () => {
    expect(FACTS, 'ONE SOURCE the Dashboard\'s inputs').toContain('const base = useStore(useShallow(selectSafetyViewInputs));');
    expect(FACTS, 'ONE SOURCE today\'s support, keyed on the day').toContain('const support = useMemo(() => supportToday(todayISO), [todayISO]);');
    expect(FACTS, 'ONE SOURCE the support joins them').toContain('({ ...base, supportToday: support })');
    expect(FACTS, 'ONE SOURCE THIS MONTH\'s run').toContain('const pm = usePlanMonth();');
    expect(FACTS, 'ONE SOURCE its month 1 — Daily\'s pr1').toContain('const month = pm.run.sim.rows[1] ?? pm.run.sim.last;');
    expect(read('src/components/Daily/DailyModeView.tsx'), 'ONE SOURCE premise: Daily\'s own').toContain(
      'const pr1 = pm.run.sim.rows[1] ?? pm.run.sim.last;');
    expect(FACTS, 'ONE SOURCE the Cycle Clock\'s leg').toMatch(/cycleLegAt\(now\)[\s\S]*cycleLegView\(now\)/);
    expect(FACTS, 'ONE SOURCE a price each second while open (BL64)').toContain('  useLivePrice({ perSecond: true });');
    // Batch 1b — the price, what is said of it and the levels' price are the app's one state, as the Dashboard's; the bar's is the market's. Mutation: a rule of the Engine's own → red
    expect(FACTS, 'ONE SOURCE the app\'s one price state').toMatch(/const market = useMarketPrice\(\);\s*const priced = usePriceState\(\);/);
    expect(FACTS, 'ONE SOURCE its price, its time').toMatch(/const livePrice = market\.price;\s*const liveAt = market\.at;/);
    expect(FACTS, 'ONE SOURCE its word').toContain("const feed: FeedState = priced.kind === 'typed' ? 'manual' : priced.kind === 'none' ? 'off' : priced.kind === 'heard' ? 'stale' : 'live';");
    expect(FACTS, 'ONE SOURCE the levels\' price').toContain('const level = priced.level;');
    expect(FACTS, 'ONE SOURCE no second answer to whether it is live').not.toMatch(/btcPriceMode|btcPriceUpdatedAt/);
    expect(FACTS, 'ONE SOURCE this month\'s move, as the Dashboard is told it (v1.4)').toContain('const moveBringsCbWithin = planMoveBringsCbWithin(pm.run.placement);');
    for (const f of ['src/components/SimpleMode/SimpleModeView.tsx', 'src/components/Daily/DailyModeView.tsx']) {
      expect(read(f), `ONE SOURCE premise: ${f} tells the Dashboard so`).toContain('moveBringsCbWithin={planMoveBringsCbWithin(pm.run.placement)}');
    }
    expect(FACTS, 'ONE SOURCE the minute clock, read again on a show (v1.4)').toContain('const now = useNow(60_000);');
    expect(FACTS, 'ONE SOURCE no clock of its own').not.toMatch(/setInterval|setTimeout/);
    expect(FACTS, 'ONE SOURCE never the old cadence').not.toMatch(/useBtcPrice/);
    expect(read('src/components/CoinbaseLoan/CoinbaseLoanMain.tsx'), 'ONE SOURCE the CB Loan tab reads the one expression')
      .toContain('const monthlyInterest = cbMonthlyInterest(accruedBalance, cbAprPct);');
    expect(SCENE, 'ONE SOURCE the scene: the Dashboard\'s view at the price drawn').toContain('const view = deriveSafetyView(inputs);');
    expect(SCENE, 'ONE SOURCE a tried price swaps the price alone, and is judged at itself').toContain('{ ...facts.safety, btcPrice: price, ...(!isTried && facts.level ? { levelPrice: facts.level } : {}) }');
    expect(SCENE, 'ONE SOURCE no engine run of its own').not.toMatch(/runCyclingSim|planMonthRun|placementPlan/);
    // BL68 call 3 — the month panel's logged figure is THIS MONTH's "paid": its rollup, its month, its sum. Mutation: the
    // minimum or a draw counted in, or the viewed month for today's → red
    expect(FACTS, 'ONE SOURCE the month, as THIS MONTH reads it').toContain('const month = getCurrentStrategyMonth(advisorStartDate);');
    expect(FACTS, 'ONE SOURCE the month\'s logged, as THIS MONTH gathers it').toContain(
      'const streams = buildMonthRollup(dayLog, advisorStartDate, month).streams;');
    // v1.1 (the owner's call D9): the panel names that month as THIS MONTH's card does. Mutation: the calendar's → red
    expect(FACTS, 'ONE SOURCE THIS MONTH\'s "paid", and its month').toContain('return { loggedUsd: streams.paydown + streams.cbPaydown, month };');
    expect(FACE, 'ONE SOURCE the panel names it').toContain('<small>{monthOf(log.month)}</small>');
    expect(read('src/components/SimpleMode/PlanMonthCard.tsx'), 'ONE SOURCE premise: THIS MONTH\'s rollup').toContain(
      'const mtd = buildMonthRollup(dayLog, advisorStartDate, currentMonth).streams;');
    expect(read('src/components/SimpleMode/SimpleModeView.tsx'), 'ONE SOURCE premise: THIS MONTH\'s month').toContain(
      'const currentMonth    = getCurrentStrategyMonth(advisorStartDate);');
    expect(read('src/components/Almanac/planMonthView.ts'), 'ONE SOURCE premise: THIS MONTH\'s "paid"').toContain(
      'const paid = streams.paydown + streams.cbPaydown;');
    expect(FACE, 'ONE SOURCE the panel, on the pipes\' figures').toContain(
      'const stroke = scene.card.flows !== null ? monthStroke(scene.card.flows, log.loggedUsd, scene.redLine) : null;');
  });
});

describe('⭐ it writes nothing', () => {
  it('⭐ WRITES NOTHING — no store function is named in the Engine\'s files; the tried price never leaves the face', () => {
    const fns = Object.entries(useStore.getState()).filter(([, v]) => typeof v === 'function').map(([k]) => k);
    expect(fns.length > 100 && fns.includes('setBtcPrice'), 'WRITES NOTHING premise: the store\'s functions').toBe(true);
    for (const f of FILES) {
      const code = strip(read(f));
      const named = fns.filter((n) => new RegExp(`\\b${n}\\b`).test(code));
      expect(named, `WRITES NOTHING ${f}`).toEqual([]);
      expect(code, `WRITES NOTHING ${f}: no raw write, no storage`).not.toMatch(/useStore\.setState|getState\(\)|localStorage|sessionStorage/);
    }
    expect(FACE, 'WRITES NOTHING the tried price is the face\'s state').toContain('const [tried, setTried] = useState<number | null>(null);');
    // …and let go of by the switch to Macro (BL61 step 2): Macro is the plan from today's real price
    expect(FACE.match(/\bsetTried\b/g)?.length, 'WRITES NOTHING set by the drag, the two steps, the two ways back and the switch only').toBe(6);
    expect(CANVAS, 'WRITES NOTHING the canvas only reports a tried price, kept in the frame')
      .toContain('onTry(Math.min(Math.exp(hi) * 0.985, Math.max(Math.exp(lo) * 1.01, price)));');
  });
});

describe('⭐ the frame loop', () => {
  it('⭐ FRAMES — the loop runs only while the page is visible and motion is allowed, and stops on leaving; else one still frame', () => {
    expect(CANVAS, 'FRAMES the condition: off screen, no loop at all (v1.4)').toContain('const running = visible && !reducedMotion && onScreen;');
    expect(CANVAS, 'FRAMES on screen, as the observer says: its newest word (BL65 v1.1 — `lib/onScreen.ts`)').toContain('setOnScreen(onScreenNow(es))');
    expect(CANVAS, 'FRAMES the loop restarts with it').toContain('}, [visible, reducedMotion, onScreen, draw, still]);');
    expect(CANVAS, 'FRAMES motion built once (v1.4)').toContain('const [firstMotion] = useState(newMotion);');
    expect(CANVAS, 'FRAMES never one a render').not.toContain('useRef(newMotion())');
    expect(CANVAS, 'FRAMES a still frame otherwise').toMatch(/if \(!running\) \{[\s\S]*?still\(\);/);
    expect(CANVAS, 'FRAMES cancelled on leaving').toContain('return () => cancelAnimationFrame(frame.current);');
    expect(FACE, 'FRAMES the motion preference').toContain('const reducedMotion = useReducedMotion();');
  });

  it('⭐ PACE — both canvases are drawn as often and as sharply as `canvasPace.ts` says, and by nothing else', () => {
    const macro = strip(read(`${DIR}/MacroCanvas.tsx`));
    for (const [name, src, moving] of [['Micro', CANVAS, 'travelling'], ['Macro', macro, 'macroTravelling']] as const) {
      // Mutation: every frame drawn at rest, or a cap of the canvas's own → red
      expect(src, `PACE ${name}: a frame when one is due`).toContain(`if (frameDue(pace.current, ts, ${moving}(sceneRef.current, motion.current))) draw(ts);`);
      expect(src, `PACE ${name}: as sharp as the pace says`).toContain("const dpr = canvasDpr(pace.current, typeof window !== 'undefined' ? window.devicePixelRatio : 1);");
      expect(src.match(/devicePixelRatio/g)?.length, `PACE ${name}: read once`).toBe(1);
      expect(src, `PACE ${name}: its own, from the picture's opening`).toContain('const pace = useRef(newPace());');
    }
    expect(importsOf(read(`${DIR}/canvasPace.ts`)), 'PACE the rule is pure').toEqual([]);
  });

  it('⭐ LET GO — both canvases free what they drew as they close, once: a phone gives all of a page\'s canvases one small store', () => {
    for (const [name, src] of [['Micro', CANVAS], ['Macro', strip(read(`${DIR}/MacroCanvas.tsx`))]] as const) {
      // Mutation: left to the browser, or let go with every new scene (each frame would paint every part again) → red
      expect(src, `LET GO ${name}`).toMatch(/useEffect\(\(\) => \{\s*const m = motion\.current;\s*const cv = canvasRef\.current;\s*return \(\) => letGo\(m, cv\);\s*\}, \[\]\);/);
      expect(src.match(/letGo\(/g)?.length, `LET GO ${name}: nowhere else`).toBe(1);
    }
  });

  it('⭐ HELD — the tube\'s frame goes from one scene to the next, and from one visit to the next; in memory alone', () => {
    // Mutation: the frame not handed back (a new one at every price: the red line climbs in a crash, as it did) → red
    expect(FACE, 'HELD handed to the next scene').toContain('const scene = useMemo(() => engineScene(facts, width, tried, heldFrame.current), [facts, width, tried]);');
    expect(FACE, 'HELD kept from this one').toContain('useEffect(() => { heldFrame.current = scene.frame; lastFrame = scene.frame; }, [scene.frame]);');
    expect(FACE, 'HELD from the last visit').toContain('const heldFrame = useRef<TubeFrame | null>(lastFrame);');
    expect(SCENE, 'HELD the frame it gives back is the held one, never the stretch for a tried price').toMatch(
      /const frame = tubeFrame\(held, realPrice, owesCb \? cbLiq : 0\);\s*const scale: PriceScale = isTried \? frameWith\(frame, price\) : frame;/);
    expect(DRAW, 'HELD the canvas fits no scale of its own').toMatch(/const tl = Math\.log\(s\.scale\.lo\);\s*const th = Math\.log\(s\.scale\.hi\);/);
  });

  it('⭐ FIRST SCREEN — on a phone the picture comes before the sentences, under a headline of one height; Macro\'s Play row rests on the screen\'s bottom', () => {
    const css = strip(read(`${DIR}/EngineFace.module.css`));
    const phone = css.slice(css.lastIndexOf('@media (max-width: 720px)'), css.lastIndexOf('@media (max-width: 374px)'));
    expect(FACE, 'FIRST SCREEN the script\'s phone is the stylesheet\'s').toContain("const PAGE_PHONE_MQ = '(max-width: 720px)';");
    // the two sentences: over the picture on a computer, under it on a phone — said once either way. Mutation: both, or neither → red
    const [over, picture, under] = ['{!phone && <p className={styles.verdictSub}>{status.sub}</p>}', '<EngineCanvas',
      '{phone && <p className={styles.subUnder} data-engine-under="">{status.sub}</p>}'].map((x) => FACE.indexOf(x));
    expect(over > 0 && over < picture && picture < under, 'FIRST SCREEN over it on a computer, under it on a phone').toBe(true);
    expect(FACE.match(/\{status\.sub\}/g)?.length, 'FIRST SCREEN no third').toBe(2);
    // the headline keeps one height, so the picture stays put as a drag crosses the liquidation price (e2e STILL)
    expect(phone, 'FIRST SCREEN the headline\'s height').toMatch(/\.micro > \.verdict \{[^}]*min-height: 57px;/);
    expect(css, 'FIRST SCREEN on a narrow one, its two lines').toMatch(/@media \(max-width: 374px\) \{\s*\.micro > \.verdict \{ min-height: 65px; \}/);
    expect(phone, 'FIRST SCREEN the bar\'s own name: the header\'s tab says it').toContain('.brand { display: none; }');
    // Mutation: the player left in its place (1.4 screens down), or fixed → red
    expect(phone, 'FIRST SCREEN Play and the slider in reach').toMatch(/\.playerMain \{\s*position: sticky;\s*bottom: calc\(8px \+ env\(safe-area-inset-bottom, 0px\)\);/);
    expect(css.slice(0, css.lastIndexOf('@media (max-width: 720px)')), 'FIRST SCREEN on a computer, the one card').toContain('.playerMain, .playerMore { display: contents; }');
  });

  it('⭐ HAND — the drag lives on the piston\'s handle (no page scroll stolen elsewhere); a tap is not a drag', () => {
    const css = read(`${DIR}/EngineFace.module.css`);
    expect(css, 'HAND the picture scrolls').toMatch(/\.canvas \{[^}]*touch-action: pan-y;/);
    expect(css, 'HAND the handle drags').toMatch(/\.handle \{[^}]*touch-action: none;/);
    expect(CANVAS, 'HAND a tap is not a drag').toContain('if (!d.moved && Math.abs(p.x - d.x0) + Math.abs(p.y - d.y0) <= 4) return;');
    expect(CANVAS, 'HAND it holds where it was taken').toContain('off: pistonY.current - p.y');
    expect(CANVAS, 'HAND the scale holds still under the hand').toContain('m.held = true; m.hinted = true;');
    expect(CANVAS, 'HAND a fingertip finds a small part').toContain('regionAt(sceneRef.current, x, y, lp?.finger ?? false)');
    // a cancelled touch is not a tap: it opens nothing (v1.4). Mutation: the cancel as a release → red
    expect(CANVAS, 'HAND a cancel lets go').toContain('onPointerCancel={onCancel}');
    const cancel = CANVAS.match(/const onCancel = [\s\S]*?\n {2}\};/)?.[0] ?? '';
    expect(cancel, 'HAND premise: the cancel\'s own handler').toContain('drag.current = null;');
    expect(cancel, 'HAND a cancel opens nothing').not.toMatch(/onPart|onTry/);
  });

  it('⭐ READ — the tape reads out to a finger that goes clearly sideways, so an up-and-down stroke still scrolls; let go, it stays; taken by the page, it goes; a readout is no tap (2026-11-25)', () => {
    const css = read(`${DIR}/EngineFace.module.css`);
    expect(css, 'READ premise: the page may take an up-and-down stroke on the picture').toMatch(/\.canvas \{[^}]*touch-action: pan-y;/);
    // Mutation: any move reads (no sideways rule) → red
    expect(CANVAS, 'READ clearly sideways: the prototypes\' rule for the tape').toContain('if (!pr.reading && dx > 8 && dx > dy * 1.2) { pr.reading = true; onHand(); }');
    expect(CANVAS, 'READ only a press that began on the tape').toContain("tape: regionAt(sceneRef.current, p.x, p.y)?.id === 'tape'");
    const up = CANVAS.match(/const onCanvasUp = [\s\S]*?\n {2}\};/)?.[0] ?? '';
    expect(up, 'READ let go: pinned to its moment').toContain('m.read = { x, at: c.t0 + (x - c.x0) / (c.x1 - c.x0) * c.span };');
    const cancel = CANVAS.match(/const onCanvasCancel = [\s\S]*?\n {2}\};/)?.[0] ?? '';
    expect(cancel, 'READ taken by the page: gone').toContain('if (pr.reading) { motion.current.read = null; redraw(); }');
    expect(cancel, 'READ premise: the cancel\'s own handler').toContain('press.current = null;');
    // Mutation: the click after a readout opens the tape's card → red
    expect(CANVAS, 'READ a readout, or a mouse\'s drag, is no tap').toContain('if (lp !== null && (lp.reading || (!lp.finger && lp.moved))) return;');
    expect(CANVAS, 'READ a new touch takes a finger\'s readout away').toContain('if (finger && m.read !== null) { m.read = null; redraw(); }');
    expect(CANVAS, 'READ the box on the Dashboard tooltip\'s tokens').toContain("card: v('--bg-card'), border: v('--border')");
    // Mutation: a tap on no part leaves the card open → red; the piston's drag leaves it open → red
    expect(CANVAS, 'READ a tap on no part closes the card').toContain('if (hit === null) { onNothing(); return; }');
    expect(CANVAS, 'READ the piston\'s drag closes it, as the prototypes\'').toContain('if (!d.moved) onHand();');
    expect(CANVAS, 'READ the canvas\'s whole stroke').toMatch(/onPointerDown=\{onCanvasDown\}[\s\S]*onPointerMove=\{onCanvasMove\}[\s\S]*onPointerUp=\{onCanvasUp\}[\s\S]*onPointerCancel=\{onCanvasCancel\}/);
  });

  it('⭐ POP — a part\'s card pops up: the face\'s last child, a sheet under 640 px sticky to the screen\'s bottom (never fixed), beside its part from 640; Escape and a press elsewhere close it (2026-11-25)', () => {
    const css = strip(read(`${DIR}/EngineFace.module.css`));
    expect(css, 'POP never position: fixed (ui.md: EdgeBackGesture\'s page traps it)').not.toMatch(/position:\s*fixed/);
    expect(css, 'POP on a computer, placed in the face').toMatch(/\.face \{[^}]*position: relative;/);
    expect(css, 'POP beside its part').toMatch(/\.pop \{[^}]*position: absolute;/);
    // Mutation: the sheet fixed, or not sticky → red
    expect(css, 'POP a sheet under 640 px, sticky to the bottom').toMatch(/@media \(max-width: 639px\) \{\s*\.pop \{[^}]*position: sticky;[^}]*bottom: calc\(8px \+ env\(safe-area-inset-bottom, 0px\)\);/);
    expect(SCENE, 'POP the script\'s sheet is the CSS\'s').toContain("export const SHEET_MQ = '(max-width: 639px)';");
    // the face's last child. Mutation: the card back under the canvas, or before the parts → red
    const jsx = FACE.slice(FACE.indexOf('return ('));
    const last = jsx.lastIndexOf('<section');
    expect(last, 'POP premise: the card').toBeGreaterThan(jsx.indexOf('ref={partsRef}'));
    expect(jsx.slice(last), 'POP the face\'s last child').toMatch(/^<section ref=\{cardRef\} className=\{styles\.pop\} role="dialog"[^>]*>[\s\S]*<\/section>\n\s*\)\}\n\s*<\/div>\n\s*\);\n\}\s*$/);
    expect(FACE, 'POP placed as the prototypes place theirs').toContain('const p = cardPlace(open.at, open.from, el.offsetWidth, el.offsetHeight, document.documentElement.clientWidth, window.innerHeight);');
    expect(FACE, 'POP on a phone, the part kept in view above the sheet').toContain('if (over > 0) pageScroller(face).scrollBy({ top: over, behavior: reducedMotion ? \'auto\' : \'smooth\' });');
    // Escape and a press elsewhere. Mutation: no Escape, or a press anywhere closes (the picture's own taps then can't swap) → red
    expect(FACE, 'POP Escape closes').toContain("if (e.key === 'Escape') closeRef.current();");
    expect(FACE, 'POP a press elsewhere closes; the card, the picture and the buttons decide for themselves').toContain('for (const r of [cardRef, wrapRef, partsRef]) if (r.current?.contains(t)) return;');
    expect(FACE, 'POP a press, not a click').toContain("document.addEventListener('pointerdown', onDown);");
    expect(FACE, 'POP a press a moment after it opens was aimed at what was there').toContain('if (performance.now() - openedAt.current >= GUARD_MS) close();');
    expect(FACE, 'POP another part swaps it; the same one closes it').toContain('setOpen((o) => (o !== null && o.part === part ? null : { part, from, at }));');
  });

  it('⭐ STAGE — the canvas as wide as the prototype\'s on the same phone, on its card; under reduced motion a still charge, spread out', () => {
    const css = strip(read(`${DIR}/EngineFace.module.css`));
    // v2's card holds the picture (BL68): the card's own width — 372 px on a 390 px phone, 8 px of page and its 1 px edge
    // each side — centred from 700 px. Mutation: the page's gutter or the card's edge widened → red (e2e STAGE measures it)
    expect(css, 'STAGE the card\'s width').toMatch(/\.wrap \{[^}]*width: min\(700px, 100%\);[^}]*margin: 2px auto 0;/);
    expect(css, 'STAGE the page\'s gutter on a phone, v2\'s 8 px').toMatch(/@media \(max-width: 720px\) \{\s*\.pageCol \{ padding: 0 8px 24px; \}/);
    expect(css, 'STAGE v2\'s card').toMatch(/\.machine \{[^}]*border: 1px solid var\(--line\);[^}]*border-radius: 22px;/);
    expect(DRAW, 'STAGE the charge pours in only while it can move').toContain('const pour = init && !reduce;');
  });
});

describe('⭐ the price bar, and the parts on a phone (BL67)', () => {
  const PLATE = strip(read(`${DIR}/EnginePlate.tsx`));
  const FLASH = strip(read('src/hooks/useTickFlash.ts'));
  const CSS = strip(read(`${DIR}/EngineFace.module.css`));

  it('⭐ PLATE — the bar where the framing sentence was, on the face\'s own figures; the price counts and flashes only while live; never a live region', () => {
    // Mutation: the framing sentence back, or the bar out of the face's head → red
    expect(FACE, 'PLATE on v2\'s nameplate, after the card\'s name (BL68)').toMatch(
      /<header className=\{styles\.plate\}>\s*<div className=\{styles\.brand\}><span className=\{styles\.mark\} aria-hidden="true">₿<\/span><span className=\{styles\.name\}>Engine<\/span><\/div>\s*<EnginePlate feed=\{facts\.feed\} price=\{scene\.realPrice\} livePrice=\{facts\.livePrice\} liveAt=\{facts\.liveAt\}\s*reducedMotion=\{reducedMotion\} \/>\s*<\/header>/);
    expect(FACE + VIEW + CSS, 'PLATE the framing sentence gone').not.toMatch(/ENGINE_FRAMING|styles\.framing|\.framing|Your two loans as an engine/);
    // the price the Engine draws (live, or the saved one), as the Dashboard counts its own
    expect(PLATE, 'PLATE counts as the Dashboard\'s price does').toContain('const shown = useCountTo(price);');
    expect(PLATE, 'PLATE prints it whole, as the Almanac').toContain('{fmtUSD(shown ?? price)}');
    // Mutation: the flash under reduced motion, or while not live, or one under way left on when either stops (v1.0's:
    // the re-run's cleanup cleared its timer and returned before clearing it) → red
    // (BL71: the rule is `hooks/useTickFlash.ts` — the Dashboard's and the Journal's price flash by it too; the bar says when)
    expect(PLATE, 'PLATE flashes only while live, never under reduced motion').toContain("const flash = useTickFlash(price, feed === 'live' && !reducedMotion);");
    expect(FLASH, 'PLATE no flash while off, without a move, nor from or to no figure').toContain('if (!on || from === null || price === null || from === price) return null;');
    expect(FLASH, 'PLATE the way it moved').toContain("return price > from ? 'up' : 'down';");
    expect(FLASH, 'PLATE a flash under way ends when either stops: the way is set on every run').toMatch(/const way = tickFlashOf\(before\.current, price, on\);\s*before\.current = price;\s*setFlash\(way\);\s*if \(way === null\) return;/);
    expect(PLATE, 'PLATE no flash of its own left').not.toMatch(/setFlash|FLASH_MS/);
    // the price moves each second: a screen reader reads it when asked, never on each move
    expect(PLATE, 'PLATE never a live region').not.toMatch(/aria-live|role="status"|role="alert"/);
    expect(PLATE, 'PLATE a group with a name').toContain('role="group" aria-label={PLATE_LABEL}');
    expect(PLATE, 'PLATE no feed of its own: the face\'s live price').not.toMatch(/useLivePrice|useBtcPrice/);
    expect(CSS, 'PLATE the line\'s colour is the move\'s').toMatch(/\.sparkUp \{ stroke: var\(--green\); \}[\s\S]*\.sparkDown \{ stroke: var\(--red\); \}/);
    expect(CSS, 'PLATE under reduced motion the dot is still').toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.pill\[data-feed='live'\] \.dot \{ animation: none; \}/);
    // BL68 (amended 2026-11-26) — the line is never cut and never wraps: it fits its type to its width. Mutation: the
    // ellipsis back, a wrap allowed, or the fit's measure gone → red (e2e FIT measures it at six phone widths)
    expect(CSS, 'PLATE FIT one line, never an ellipsis').toMatch(/\.plateNote \{[^}]*white-space: nowrap;/);
    expect(CSS, 'PLATE FIT never an ellipsis').not.toMatch(/text-overflow:\s*ellipsis/);
    // v1.1 (Claude Code's C1): measured at the stylesheet's size, then shrunk and measured again until it fits — each
    // measure at the size it tries (fitFontLoop's FIT LOOP pins the loop). Mutation: one step (fitFontPx alone) → red
    expect(PLATE, 'PLATE FIT measured at the stylesheet\'s size, then fitted, measured at each size it tries').toMatch(
      /el\.style\.fontSize = '';\s*const base = parseFloat\(getComputedStyle\(el\)\.fontSize\);\s*const px = fitFontLoop\(base, \(p\) => \{ el\.style\.fontSize = p < base \? `\$\{p\}px` : ''; return el\.scrollWidth; \}, el\.clientWidth\);\s*el\.style\.fontSize = px < base \? `\$\{px\}px` : '';/);
    expect(PLATE, 'PLATE FIT never one step alone').not.toMatch(/fitFontPx\(/);
    expect(PLATE, 'PLATE FIT again when its words or its width change').toContain('}, [view.note, room]);');
  });

  it('⭐ WHOLE — the Engine page cuts no words: no line limit, no ellipsis, in its CSS or its header\'s (v1.1, Claude Code\'s m3)', () => {
    // Mutation: the status line's 4-line limit back → red (e2e STATUS WHOLE measures it at 320 px with a price tried)
    for (const [name, css] of [['the Engine', CSS], ['the header', read('src/components/Layout/OwnerHeader.module.css')]] as const) {
      expect(css, `WHOLE ${name}: no line limit`).not.toMatch(/line-clamp/);
      expect(css, `WHOLE ${name}: no ellipsis`).not.toMatch(/text-overflow:\s*ellipsis/);
    }
  });

  it('⭐ PHONE PARTS — under 640 px the parts\' buttons are out of sight, never gone: VoiceOver and a keyboard keep them, and a key\'s focus shows them', () => {
    // Mutation: the row display: none, or hidden on a computer too, or hidden for good under a key's focus → red
    expect(CSS, 'PHONE PARTS out of sight under 640 px, until a key\'s focus is in the row — the try row too (BL68)').toMatch(
      /@media \(max-width: 639px\) \{\s*\.parts:not\(:focus-within\),\s*\.tryRow:not\(:focus-within\) \{[^}]*position: absolute;[^}]*width: 1px;[^}]*height: 1px;[^}]*overflow: hidden;[^}]*clip-path: inset\(50%\);/);
    expect(CSS, 'PHONE PARTS the try row never taken from VoiceOver').not.toMatch(/\.tryRow[^{]*\{[^}]*(display:\s*none|visibility:\s*hidden)/);
    expect(FACE, 'PHONE PARTS the try row, named').toContain('<div className={styles.tryRow} role="group" aria-label="Try a price">');
    expect(SCENE, 'PHONE PARTS the sheet\'s width, the same').toContain("export const SHEET_MQ = '(max-width: 639px)';");
    expect(CSS, 'PHONE PARTS never taken from VoiceOver').not.toMatch(/\.parts[^{]*\{[^}]*(display:\s*none|visibility:\s*hidden)/);
    expect(FACE, 'PHONE PARTS never hidden from VoiceOver').not.toMatch(/aria-hidden[^>]*\n?[^>]*partsRef|partsRef[^>]*aria-hidden/);
    expect(FACE, 'PHONE PARTS the row, named').toContain('<div ref={partsRef} className={styles.parts} role="group" aria-label="The engine\'s parts">');
  });
});

describe('⭐ the walls', () => {
  it('⭐ TOKENS — two files write a colour: the machine\'s own paint, none the app has a token for, and the page\'s theme (BL68); the canvas reads the tokens', () => {
    expect(FILES, 'TOKENS premise: the palette is among the files').toContain(PALETTE);
    expect(FILES, 'TOKENS premise: the theme is among them').toContain(THEME_FILE);
    expect(FILES.filter((f) => f.endsWith('.css')).length, 'TOKENS premise: the face\'s CSS is among them').toBe(1);
    for (const f of FILES.filter((x) => x !== PALETTE && x !== THEME_FILE)) {
      // a colour by its code, or by its name in any quotes (v1.5: double quotes and backticks too)
      expect(strip(read(f)), `TOKENS ${f}: no colour`)
        .not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|(['"`])(?:gray|grey|white|black|red|green|blue|orange|yellow|purple|pink|silver|gold)\1/);
      // and in the CSS, a colour's name as a bare value — never a token's (`var(--green)`) or a property's (`white-space`)
      if (f.endsWith('.css')) {
        expect(strip(read(f)), `TOKENS ${f}: no colour by its bare name`).not.toMatch(/:[^;{}]*?(?<![-\w.])(?:gray|grey|white|black|red|green|blue|orange|yellow|purple|pink|silver|gold)(?![-\w])/);
      }
    }
    const tokens = [...read('src/styles/tokens.css').matchAll(/--[\w-]+:\s*(#[0-9a-fA-F]{3,8})\b/g)].map((m) => m[1].toLowerCase());
    expect(tokens.length, 'TOKENS premise: the tokens read').toBeGreaterThan(15);
    const paint = strip(read(PALETTE)).toLowerCase();
    expect(paint.match(/#[0-9a-f]{3,8}\b/g)?.length ?? 0, 'TOKENS premise: the paint is there').toBeGreaterThan(40);
    for (const hex of tokens) expect(paint, `TOKENS the palette repeats no token: ${hex}`).not.toMatch(new RegExp(`${hex}\\b`));
    expect(CANVAS, 'TOKENS the theme\'s colours').toMatch(/'--green'[\s\S]*'--amber'[\s\S]*'--red'[\s\S]*'--btc'[\s\S]*'--text-primary'[\s\S]*'--orange'/);
    expect(CANVAS, 'TOKENS the venue colours').toMatch(/'--venue-coinbase'[\s\S]*'--venue-strike'/);
    expect(CANVAS, 'TOKENS never the venue defaults').not.toMatch(/'--coinbase'|var\(--coinbase\)/);
    expect(strip(read(`${DIR}/EngineFace.module.css`)), 'TOKENS the stage is the card the prototypes draw on').toMatch(/\.stage \{[^}]*background: var\(--bg-card\);/);
  });

  it('⭐ THEME — the Engine page bypasses the app\'s theme for v2\'s (BL68, amended 2026-11-26): v2\'s own values, on the page and the header alone; Coinbase keeps the app\'s colour', async () => {
    const { ENGINE_THEME } = await import('../engineTheme');
    const { ENGINE_FONT } = await import('../enginePalette');
    // v2's :root (personal-bloc-engine-prototype-v2.html), under the app's token names. Mutation: a shade changed, or a
    // token of the app's left in → red
    expect(ENGINE_THEME, 'THEME v2\'s palette and type, exactly').toEqual({
      '--bg-app': '#0A0B0D', '--bg-card': '#111317', '--surface': '#111317', '--surface-2': '#1A1D23', '--surface-3': '#242830',
      '--bg-hover': '#242830', '--line': 'rgba(255,255,255,0.08)', '--line-2': 'rgba(255,255,255,0.05)',
      '--line-3': 'rgba(255,255,255,0.14)', '--border': 'rgba(255,255,255,0.14)', '--border-focus': 'rgba(255,255,255,0.14)',
      '--text-primary': '#F7F8FA', '--text-secondary': '#D5D9E0', '--text-muted': '#9AA1AD', '--text-faint': '#7F8794',
      '--green': '#2FCB85', '--amber': '#F2A93B', '--red': '#F0616D',
      '--mono': 'ui-monospace, "SF Mono", Menlo, "Courier New", monospace',
      '--shade-1': 'rgba(0,0,0,0.35)', '--shade-2': 'rgba(0,0,0,0.4)', '--on-btc': '#1a1205',
      '--sans': ENGINE_FONT, fontFamily: ENGINE_FONT,
    });
    // every token the Engine's CSS and its canvas read is the theme's, or the app's same value, or a venue's
    const read2 = (f: string) => strip(read(f));
    const used = new Set([...`${read2(`${DIR}/EngineFace.module.css`)}${read2('src/components/Layout/OwnerHeader.module.css')}`.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]));
    for (const m of CANVAS.matchAll(/v\('(--[\w-]+)'\)/g)) used.add(m[1]);
    expect(used.size, 'THEME premise: the tokens read').toBeGreaterThan(15);
    const inherited = ['--btc', '--orange', '--venue-coinbase', '--venue-strike'];
    for (const t of used) expect(t in ENGINE_THEME || inherited.includes(t), `THEME ${t} is the theme's — no app colour on the Engine page`).toBe(true);
    // what it leaves to the app is the same value there, or the venue palette (Settings → Customization)
    const app = Object.fromEntries([...read('src/styles/tokens.css').matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().toLowerCase()]));
    expect([app['--btc'], app['--orange']], 'THEME premise: v2\'s orange and accent are the app\'s').toEqual(['#f7931a', '#e8836a']);
    expect(Object.keys(ENGINE_THEME).filter((k) => k.startsWith('--venue')), 'THEME Coinbase keeps the app\'s colour (2026-11-26)').toEqual([]);
    for (const [k, v] of Object.entries(ENGINE_THEME)) {
      if (typeof v === 'string' && v.startsWith('#')) expect(Object.values(app), `THEME ${k} repeats no app token`).not.toContain(v.toLowerCase());
    }
    // on two roots and nowhere else. Mutation: the theme on the Dashboard, or the header without it → red
    const users = readdirSync(join(ROOT, 'src'), { recursive: true }) as string[];
    const importers = users.filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes('__tests__'))
      .filter((f) => /from '[./]*(Engine\/)?engineTheme'/.test(read(`src/${f}`))).map((f) => f.split('/').pop()).sort();
    expect(importers, 'THEME two roots put it on').toEqual(['EnginePage.tsx', 'OwnerHeader.tsx']);
    expect(read(`${DIR}/EnginePage.tsx`), 'THEME the page\'s root').toContain('<div className={styles.page} style={ENGINE_THEME} data-engine-page="">');
    expect(read('src/components/Layout/OwnerHeader.tsx'), 'THEME the header\'s root').toContain('<nav className={styles.appbar} style={ENGINE_THEME}');
    // and no type but the theme's: the system sans on the page, the app's mono nowhere (`--mono` is v2's)
    for (const f of [`${DIR}/EngineFace.module.css`, 'src/components/Layout/OwnerHeader.module.css']) {
      expect([...read2(f).matchAll(/font-family:\s*([^;]+);/g)].map((m) => m[1]).filter((v) => v !== 'inherit' && v !== 'var(--mono)'), `THEME ${f}: no font of its own`).toEqual([]);
      expect(read2(f), `THEME ${f}: no colour of its own`).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    }
  });

  it('⭐ LAYERS — the scene and the words are pure: no store, no React, no hook; the cycle reaches the scene as a type', () => {
    for (const [name, src] of [['engineScene', SCENE], ['engineView', VIEW], ['engineDraw', DRAW]] as const) {
      const imps = importsOf(src);
      expect(imps.length, `LAYERS ${name} non-vacuous`).toBeGreaterThan(1);
      for (const i of imps) expect(i, `LAYERS ${name} imports ${i}`).not.toMatch(/\/store\/|^react$|\/hooks\/|usePlanMonth|useEngineFacts/);
    }
    expect(SCENE, 'LAYERS the cycle, a type').toMatch(/^import type \{ CycleLeg \} from '\.\.\/\.\.\/simulation\/cycleModel';$/m);
    expect(VIEW, 'LAYERS the words import no belief at run time').not.toMatch(/^import \{[^}]*\} from '[^']*(cycleModel|powerLaw|cyclePath)'/m);
    expect(importsOf(DRAW).sort(), 'LAYERS the drawing reads the scene, the words, the paint, the machine\'s parts and the tape\'s drawing, nothing else')
      .toEqual(['../../simulation/safetyView', './engineScene', './enginePalette', './engineView', './machineArt', './tapeDraw'].sort());
    // the machine's parts (2026-12-23): the paint, the flywheel's measures and the shared shapes — they know no loan, no price
    // and no word, so how a part looks can never change what it says. Mutation: a part that reads the scene, or prints → red
    expect(importsOf(ART).sort(), 'LAYERS the parts read the paint, a measure and two shapes').toEqual(['./enginePalette', './engineScene', './tapeDraw'].sort());
    expect(ART, 'LAYERS from the scene, the flywheel\'s measures alone').toMatch(/^import \{ rotorDims \} from '\.\/engineScene';$/m);
    expect(strip(ART), 'LAYERS the parts print nothing and name no loan').not.toMatch(/fillText|strokeText|measureText|\.font\b|EngineScene|liqPrice|cbDebt|Coinbase|Strike/);
    // the tape's drawing (BL65: the Dashboard chart's LIVE strip draws it too): the paint, and a point's shape — nothing
    // of the Engine's scene or words at run time, so it says nothing of the loans. Mutation: the tape reading the scene → red
    expect(importsOf(TAPE).sort(), 'LAYERS the tape\'s drawing reads the paint alone').toEqual(['./enginePalette', './engineScene'].sort());
    expect(TAPE, 'LAYERS the tape takes a point\'s shape from the scene, as a type').toMatch(/^import type \{ TapePoint \} from '\.\/engineScene';$/m);
    expect(strip(TAPE), 'LAYERS the tape prints no dollar and names no loan: its words are handed in').not.toMatch(/toLocaleString\(|toLocaleTimeString\(|fmtUSD|\$\$\{|'\$'|liq|Liquidation|Coinbase|Strike/);
    expect(DRAW, 'LAYERS the drawing computes no figure: no engine, no safety view').not.toMatch(/deriveSafetyView|computeViewerSafety|computeLiquidationAnalysis|cbMonthlyInterest/);
    expect(DRAW, 'LAYERS every dollar it prints, through the words (v1.4)').not.toMatch(/toLocaleString\(|\$\$\{|'\$'/);
  });

  it('⭐ PAGE — the Engine is a page of the owner\'s header, no longer an Almanac face (BL67): its branch, drawn on simple mode for the owner alone; no tile, no face, no icon', () => {
    const shell = strip(read('src/components/Layout/AppShell.tsx'));
    // Mutation: the Engine's branch for a viewer or a preview, or in full mode → red
    expect(shell, 'PAGE its branch, the owner\'s alone').toContain("simpleHere && ownerHeaderHere && activeTab === 'engine' ? (");
    expect(shell, 'PAGE in v2\'s look, its header the owner\'s').toContain("const renderEnginePage = () => <div className={styles.simpleModeRoot}><EnginePage header={ownerHeader('engine')} /></div>;");
    expect(shell, 'PAGE the header\'s Engine opens it').toContain("onEngine={() => { if (activeTab !== 'engine') { fromHere(); setActiveTab('engine'); } }}");
    expect(shell, 'PAGE full mode has no tab for it: it opens the first').toContain("const shut = (k: string): boolean => k === 'engine' ||");
    expect(read('src/components/Almanac/almanacGrid.ts'), 'PAGE no tile, no face').not.toMatch(/'engine'/);
    expect(strip(read('src/components/Almanac/AlmanacView.tsx')), 'PAGE no branch').not.toMatch(/EngineFace|'engine'/);
    expect(read('src/components/Almanac/FaceIcon.tsx'), 'PAGE no icon').not.toMatch(/\n {2}engine: </);
    expect(read('src/store/types.ts'), 'PAGE a tab, never persisted').toMatch(/type ActiveTab = [^;]*\| 'engine' \| 'settings';/);
    expect(read('src/store/persistConfig.ts'), 'PAGE premise: the tab is never persisted').toMatch(/viewerPreview, storeUnlocked, writerKeyWrapped, writerKeyWrapMeta, activeTab,/);
  });
});
