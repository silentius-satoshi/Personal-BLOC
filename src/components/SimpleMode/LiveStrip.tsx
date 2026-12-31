import {
  memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useBtcHistory } from '../../hooks/useBtcHistory';
import { useLivePrice } from '../../hooks/useLivePrice';
import { usePageVisibility } from '../../hooks/usePageVisibility';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { onScreenNow } from '../../lib/onScreen';
import { MAT } from '../Engine/enginePalette';
import { tapeOf } from '../Engine/engineScene';
import { drawStrip, hearStrip, newStripMotion, type StripTones } from './liveStripDraw';
import { LIVE_OPENS_ON, STRIP_H, otherWindow, stripAria, type LiveWindow, type StripTone } from './liveStripView';
import styles from './LiveStrip.module.css';

/**
 * The price chart's LIVE strip (BL65) — the canvas: the frame loop and the hand. It draws the Engine's tape
 * (`liveStripDraw` → `Engine/tapeDraw`, in its plain look — BL72) from the last hour's one-minute closes
 * (`useBtcHistory('1H')`, the chart's own 1H) and the live price, its line in the colour of the headline's change
 * (`tone`, handed in by the chart), and keeps only motion between frames, never saved. It reads no store: the market's
 * price alone.
 *
 * The per-second channel (BL64) is held only while the strip is on screen (`useLivePrice({ perSecond: onScreen })`): off
 * screen, or with another range chosen (the strip is gone), the feed goes back to its 5-second batch. On screen is the
 * observer's NEWEST word (`lib/onScreen.ts`): one callback can bring "on, then off", and reading any entry would keep
 * the channel and the frame loop going with the strip out of sight (v1.1, C1).
 *
 * The frame loop runs only while the page is visible, the strip is on screen and motion is allowed. Under reduced motion
 * each price is one still frame, and a slow clock (a frame a second) keeps the tape on the time while no price comes.
 *
 * The hand: a tap goes between the last 5 and the last 30 minutes (Enter or Space too); under a mouse, or a finger that
 * slides along it — sideways, clearly (more than 8 px, and more across than down: the Engine's rule), so an up-and-down
 * stroke still scrolls the page (`touch-action: pan-y`) — it reads out the price at that moment, as the chart's tooltip
 * does. A finger's readout stays on its moment when it lets go, until the next touch — which only takes it away.
 */

function readTones(el: Element): StripTones {
  const cs = getComputedStyle(el);
  const v = (n: string): string => cs.getPropertyValue(n).trim() || MAT.muted;   // never shown: every token is set
  return {
    green: v('--green'), red: v('--red'), muted: v('--text-muted'), card: v('--bg-card'), border: v('--border'),
    text: v('--text-primary'), font: cs.fontFamily || 'sans-serif',
  };
}

/** A press on the strip: where it began, by what, whether it moved, whether it reads the tape, and whether it only took a
 *  pinned readout away. */
interface Press { id: number; x0: number; y0: number; finger: boolean; moved: boolean; reading: boolean; tookRead: boolean }

function LiveStripCanvas({ money, tone }: { money: (n: number) => string; tone: StripTone }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [windowMin, setWindowMin] = useState<LiveWindow>(LIVE_OPENS_ON);
  const [width, setWidth] = useState(0);
  // Off screen until the observer says otherwise, so a chart mounted below the fold never asks for the per-second channel.
  const [onScreen, setOnScreen] = useState(typeof IntersectionObserver === 'undefined');
  const visible = usePageVisibility();
  const reducedMotion = useReducedMotion();
  const { candles, loading, error } = useBtcHistory('1H');
  const failed = error && !loading;   // its history failed and brought nothing (BL23); a retry under way waits again
  const tick = useLivePrice({ perSecond: onScreen });
  const points = useMemo(
    () => tapeOf({ candles, feed: tick === null ? 'off' : 'live', livePrice: tick?.price ?? null, liveAt: tick?.at ?? null }),
    [candles, tick],
  );

  const [firstMotion] = useState(newStripMotion);   // built once, not on every render
  const motion = useRef(firstMotion);
  const tones = useRef<StripTones | null>(null);
  const press = useRef<Press | null>(null);
  const lastPress = useRef<Press | null>(null);
  const frame = useRef(0);
  const isLive = tick !== null && tick.live;
  const facts = useRef({ points, isLive, windowMin, money, width, failed, tone });
  facts.current = { points, isLive, windowMin, money, width, failed, tone };

  const draw = useCallback((ts: number) => {
    const cv = canvasRef.current;
    const { points: p, isLive: on, windowMin: w, money: usd, width: W, failed: none, tone: tn } = facts.current;
    if (cv === null || !(W > 0)) return;
    const ctx = cv.getContext('2d');
    if (ctx === null) return;
    if (tones.current === null) tones.current = readTones(cv);
    const dpr = Math.min(2.5, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(STRIP_H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(STRIP_H * dpr);
      motion.current.read = null;   // a new width: the readout's place is gone with the old one
    }
    const out = drawStrip(ctx, motion.current, tones.current, {
      ts, now: Date.now(), dpr, reduce: reducedMotion, W, H: STRIP_H, closes: p.closes, live: p.live, isLive: on, failed: none, windowMin: w,
      money: usd, tone: tn,
    });
    // what the frame drew, for a test to read: never state
    if (cv.dataset.read !== out.read) cv.dataset.read = out.read;
    if (cv.dataset.feed !== out.feed) cv.dataset.feed = out.feed;
    if (cv.dataset.empty !== out.empty) cv.dataset.empty = out.empty;
  }, [reducedMotion]);
  const still = useCallback(() => draw(typeof performance !== 'undefined' ? performance.now() : 0), [draw]);

  // Its width is its slot's (the canvas is `width: 100%`: it has none of its own to hold a slot wide); on screen or not
  // is the observer's.
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (el === null) return;
    setWidth(Math.round(el.clientWidth));
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = wrapRef.current;
    if (el === null || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => { setOnScreen(onScreenNow(es)); });   // its newest word, never "any" (v1.1, C1)
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // The frame loop: only while visible, on screen and in motion; otherwise one still frame.
  useEffect(() => {
    const running = visible && !reducedMotion && onScreen && width > 0;
    if (!running) {
      motion.current.last = 0;
      still();
      return;
    }
    const next = (ts: number): void => {
      draw(ts);
      frame.current = requestAnimationFrame(next);
    };
    frame.current = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame.current);
  }, [visible, reducedMotion, onScreen, width, draw, still]);

  // A price that lands while no frame is drawn — the strip scrolled away — still joins the tape: back on screen, it
  // shows what the price did meanwhile, not a straight line across the time away.
  useEffect(() => {
    if (!onScreen) hearStrip(motion.current, points.live, false);
  }, [points, onScreen]);

  // Under reduced motion (or hidden), each new price, history, window or colour is drawn once …
  useEffect(() => {
    if (!visible || reducedMotion) still();
  }, [points, windowMin, width, failed, tone, visible, reducedMotion, still]);
  // … and a slow clock keeps the tape on the time while no price comes.
  useEffect(() => {
    if (!reducedMotion || !visible || !onScreen) return;
    const id = setInterval(still, 1_000);
    return () => clearInterval(id);
  }, [reducedMotion, visible, onScreen, still]);

  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const moving = (): boolean => visible && !reducedMotion;
  const redraw = (): void => { if (!moving()) still(); };
  const toggle = (): void => setWindowMin(otherWindow);

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const p = local(e);
    const finger = e.pointerType !== 'mouse';
    const m = motion.current;
    const tookRead = finger && m.read !== null;
    if (tookRead) { m.read = null; redraw(); }   // a new touch takes a finger's readout away — and is no tap
    press.current = { id: e.pointerId, x0: p.x, y0: p.y, finger, moved: false, reading: false, tookRead };
    lastPress.current = null;
  };
  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const p = local(e);
    const m = motion.current;
    const pr = press.current !== null && press.current.id === e.pointerId ? press.current : null;
    if (pr !== null && Math.abs(p.x - pr.x0) + Math.abs(p.y - pr.y0) > 4) pr.moved = true;
    if (e.pointerType === 'mouse') {   // a mouse: the readout follows it
      m.read = { x: p.x, at: null };
      redraw();
      return;
    }
    if (pr === null) return;
    const dx = Math.abs(p.x - pr.x0);
    const dy = Math.abs(p.y - pr.y0);
    if (!pr.reading && dx > 8 && dx > dy * 1.2) pr.reading = true;   // clearly sideways: it reads the tape
    if (pr.reading) { m.read = { x: p.x, at: null }; redraw(); }
  };
  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const pr = press.current;
    if (pr === null || pr.id !== e.pointerId) return;
    press.current = null;
    lastPress.current = pr;
    const m = motion.current;
    const c = m.chart;
    if (pr.reading && m.read !== null && c !== null && c.x1 > c.x0) {   // let go: the readout stays on its moment
      const x = Math.max(c.x0, Math.min(c.x1, m.read.x));
      m.read = { x, at: c.t0 + (x - c.x0) / (c.x1 - c.x0) * c.span };
      redraw();
    }
  };
  // The page took the stroke (an up-and-down swipe scrolls it): no readout, and no tap.
  const onCancel = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const pr = press.current;
    if (pr === null || pr.id !== e.pointerId) return;
    press.current = null;
    lastPress.current = { ...pr, moved: true };
    if (pr.reading) { motion.current.read = null; redraw(); }
  };
  const onLeave = (): void => {
    const m = motion.current;
    const following = m.read !== null && m.read.at === null && !(press.current?.reading ?? false);
    if (following) { m.read = null; redraw(); }
  };
  const onClick = (): void => {
    const lp = lastPress.current;
    lastPress.current = null;
    if (lp !== null && (lp.reading || lp.tookRead || (!lp.finger && lp.moved))) return;   // a readout, or a mouse's drag, is no tap
    toggle();
  };
  const onKey = (e: ReactKeyboardEvent<HTMLCanvasElement>): void => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    toggle();
  };

  return (
    <div ref={wrapRef} className={styles.strip}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        role="button"
        tabIndex={0}
        aria-label={stripAria(windowMin)}
        data-live-strip=""
        data-window={windowMin}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onPointerLeave={onLeave}
        onClick={onClick}
        onKeyDown={onKey}
      />
    </div>
  );
}

/** Memoized: the chart's headline counts to each new price frame by frame, and none of those renders is the strip's. */
export const LiveStrip = memo(LiveStripCanvas);
