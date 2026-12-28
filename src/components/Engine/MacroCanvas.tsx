import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { usePageVisibility } from '../../hooks/usePageVisibility';
import { onScreenNow } from '../../lib/onScreen';
import { macroRegionAt, monthAtAngle, monthAtX, type MacroScene } from './macroScene';
import { drawMacroFrame, macroTravelling, newMacroMotion } from './macroDraw';
import { canvasDpr, frameDue, newPace } from './canvasPace';
import { letGo, type Tones } from './engineDraw';
import { MAT } from './enginePalette';
import type { MacroLabels } from './macroView';
import styles from './EngineFace.module.css';

/**
 * The Engine · Macro (BL61 step 2) — the canvas: the frame loop and the hand. It draws the scene (`macroScene`) with the
 * prototype's drawing (`macroDraw`) and the words it is handed, and keeps only motion between scenes, never saved.
 *
 * The frame loop runs only while the page is visible, the canvas is on screen and motion is allowed; under reduced
 * motion each scene is one still frame (Micro's rule — `EngineCanvas`).
 *
 * The hand travels in time, as in the prototype: a drag along the plan's chart — sideways, clearly, for a finger, so an
 * up-and-down stroke still scrolls the page (the canvas is `touch-action: pan-y`) — or a tap on it goes to that month;
 * a turn of the flywheel carries the plan with it, the bead under the hand (the wheel has a handle of its own,
 * `touch-action: none`, as the piston has on Micro). Nothing is saved: the month is the page's state.
 */

interface Props {
  scene: MacroScene;
  labels: MacroLabels;
  reducedMotion: boolean;
  /** What the canvas says to a screen reader (`macroAria`). */
  label: string;
  /** The hand travelled to a month. */
  onTravel: (month: number) => void;
}

function readTones(el: Element): Tones {
  const cs = getComputedStyle(el);
  const v = (n: string): string => cs.getPropertyValue(n).trim() || MAT.muted;   // never shown: every token is set
  return {
    green: v('--green'), amber: v('--amber'), red: v('--red'), btc: v('--btc'), text: v('--text-primary'), text2: v('--text-secondary'),
    accent: v('--orange'), coinbase: v('--venue-coinbase'), strike: v('--venue-strike'), card: v('--bg-card'), border: v('--border'),
  };
}

/** A press on the chart: where it began, by what, and whether it has taken the plan. */
interface Press { id: number; x0: number; y0: number; finger: boolean; nav: boolean; moved: boolean; travelling: boolean; cancelled?: boolean }
/** A turn of the wheel: the angle the wheel stood at, the hand's last angle, and how far it has turned since. */
interface Turn { id: number; from: number; last: number; turned: number }

/** The hand's angle round a centre: 0 at the top, growing clockwise — the flywheel's own measure. */
const handAngle = (x: number, y: number, cx: number, cy: number): number => Math.atan2(x - cx, -(y - cy));

export default function MacroCanvas({ scene, labels, reducedMotion, label, onTravel }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef(scene);
  const labelsRef = useRef(labels);
  const [firstMotion] = useState(newMacroMotion);
  const motion = useRef(firstMotion);
  const tones = useRef<Tones | null>(null);
  const press = useRef<Press | null>(null);
  const lastPress = useRef<Press | null>(null);
  const turn = useRef<Turn | null>(null);
  const visible = usePageVisibility();
  const [onScreen, setOnScreen] = useState(true);
  const frame = useRef(0);
  const pace = useRef(newPace());
  sceneRef.current = scene;
  labelsRef.current = labels;

  const draw = useCallback((ts: number) => {
    const cv = canvasRef.current;
    if (cv === null) return;
    const ctx = cv.getContext('2d');
    if (ctx === null) return;
    if (tones.current === null) tones.current = readTones(cv);
    const s = sceneRef.current;
    const dpr = canvasDpr(pace.current, typeof window !== 'undefined' ? window.devicePixelRatio : 1);
    if (cv.width !== Math.round(s.W * dpr) || cv.height !== Math.round(s.H * dpr)) {
      cv.width = Math.round(s.W * dpr);
      cv.height = Math.round(s.H * dpr);
    }
    drawMacroFrame(ctx, s, labelsRef.current, motion.current, tones.current, { ts, dpr, reduce: reducedMotion });
  }, [reducedMotion]);
  const still = useCallback(() => draw(typeof performance !== 'undefined' ? performance.now() : 0), [draw]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (cv === null) return;
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((es) => { setOnScreen(onScreenNow(es)); });   // its newest word, never "any" (BL65 v1.1's rule; Micro's canvas the same)
      io.observe(cv);
    }
    return () => io?.disconnect();
  }, []);

  // What it drew goes with it (2026-12-23).
  useEffect(() => {
    const m = motion.current;
    const cv = canvasRef.current;
    return () => letGo(m, cv);
  }, []);

  // The frame loop: only while visible, on screen and in motion; otherwise one still frame a scene.
  useEffect(() => {
    const running = visible && !reducedMotion && onScreen;
    if (!running) {
      motion.current.last = 0;
      still();
      return;
    }
    const tick = (ts: number): void => {
      if (frameDue(pace.current, ts, macroTravelling(sceneRef.current, motion.current))) draw(ts);
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [visible, reducedMotion, onScreen, draw, still]);

  // Under reduced motion (or hidden), each new scene is drawn once.
  useEffect(() => {
    if (!visible || reducedMotion) still();
  }, [scene, labels, visible, reducedMotion, still]);

  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const moving = (): boolean => visible && !reducedMotion;
  const redraw = (): void => { if (!moving()) still(); };
  const travelTo = (x: number): void => { const s = sceneRef.current; onTravel(monthAtX(s, x, s.months)); };

  // ── the chart: a drag or a tap travels ──
  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;   // a mouse presses with its main button alone (v1.4)
    // the press keeps its pointer to the end: a mouse let go off the canvas still ends it here, as the wheel's handle does
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    press.current = {
      id: e.pointerId, x0: p.x, y0: p.y, finger: e.pointerType !== 'mouse',
      nav: macroRegionAt(sceneRef.current, p.x, p.y)?.id === 'nav', moved: false, travelling: false,
    };
    lastPress.current = null;
  };
  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const p = local(e);
    const m = motion.current;
    const pr = press.current !== null && press.current.id === e.pointerId ? press.current : null;
    if (pr === null) {
      if (e.pointerType === 'mouse') {   // a mouse: the ring and the cursor of what it can travel by
        const hit = macroRegionAt(sceneRef.current, p.x, p.y);
        const was = m.hover;
        m.hover = hit?.travel !== undefined ? hit.id : null;
        e.currentTarget.style.cursor = hit?.travel === 'drag' ? 'ew-resize' : 'default';
        if (was !== m.hover) redraw();
      }
      return;
    }
    const dx = Math.abs(p.x - pr.x0);
    const dy = Math.abs(p.y - pr.y0);
    if (dx + dy > 4) pr.moved = true;
    if (!pr.nav) return;
    // a finger takes the plan only by a clearly sideways stroke; a mouse, by any drag
    if (!pr.travelling && (pr.finger ? dx > 8 && dx > dy * 1.2 : pr.moved)) { pr.travelling = true; m.held = true; }
    if (pr.travelling) travelTo(p.x);
  };
  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const pr = press.current;
    if (pr === null || pr.id !== e.pointerId) return;
    press.current = null;
    lastPress.current = pr;
    motion.current.held = false;
    redraw();
  };
  // The page took the stroke (an up-and-down swipe scrolls it), or the press lost its pointer: no travel, and no tap.
  const onCancel = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const pr = press.current;
    if (pr === null || pr.id !== e.pointerId) return;
    press.current = null;
    lastPress.current = { ...pr, moved: true, cancelled: true };
    motion.current.held = false;
    redraw();
  };
  const onClick = (e: ReactMouseEvent<HTMLCanvasElement>): void => {
    const lp = lastPress.current;
    // a travel, or a mouse's drag, is no tap (Micro's rule: a finger's wobble still taps); nor is a press that was
    // cancelled or lost its pointer, whoever pressed (v1.5: a finger's lost capture still tapped — its click comes after)
    if (lp !== null && (lp.cancelled === true || lp.travelling || (!lp.finger && lp.moved))) return;
    const { x, y } = local(e);
    if (macroRegionAt(sceneRef.current, x, y)?.id === 'nav') travelTo(x);
  };
  const onLeave = (): void => {
    const m = motion.current;
    if (m.hover === null) return;
    m.hover = null;
    redraw();
  };

  // ── the flywheel's handle: a turn travels, the bead under the hand ──
  const F = scene.fly;
  const onWheelDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    const s = sceneRef.current;
    turn.current = { id: e.pointerId, from: s.wheelAngles[s.t] ?? 0, last: handAngle(p.x, p.y, s.fly.x, s.fly.y), turned: 0 };
  };
  const onWheelMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const tn = turn.current;
    if (tn === null || tn.id !== e.pointerId) return;
    const p = local(e);
    const s = sceneRef.current;
    const a = handAngle(p.x, p.y, s.fly.x, s.fly.y);
    let d = a - tn.last;
    if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
    tn.last = a;
    tn.turned += d;
    if (Math.abs(tn.turned) < 0.04) return;   // a tap is not a turn
    motion.current.held = true;
    onTravel(monthAtAngle(s.wheelAngles, tn.from + tn.turned));
  };
  const onWheelUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const tn = turn.current;
    if (tn === null || tn.id !== e.pointerId) return;
    turn.current = null;
    motion.current.held = false;
    redraw();
  };

  return (
    <div className={styles.stage} style={{ width: scene.W, height: scene.H }}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        style={{ width: scene.W, height: scene.H }}
        role="img"
        aria-label={label}
        data-engine-macro=""
        data-month={scene.t}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onLostPointerCapture={onCancel}
        onPointerLeave={onLeave}
        onClick={onClick}
      />
      <div
        className={styles.wheelHandle}
        style={{ left: F.x - F.Ro - 4, top: F.y - F.Ro - 4, width: F.Ro * 2 + 8, height: F.Ro * 2 + 8 }}
        aria-hidden="true"
        data-engine-wheel=""
        onPointerDown={onWheelDown}
        onPointerMove={onWheelMove}
        onPointerUp={onWheelUp}
        onPointerCancel={onWheelUp}
        onLostPointerCapture={onWheelUp}
      />
    </div>
  );
}
