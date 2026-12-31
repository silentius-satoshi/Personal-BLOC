import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { MOTION_NOTE, useReducedMotion } from '../../hooks/useReducedMotion';
import { useEngineFacts } from './useEngineFacts';
import { ENGINE_MAX_W, SHEET_MQ, cardPlace, engineScene, type Rect, type TubeFrame } from './engineScene';
import {
  CARD_CLOSE, MONTH_TITLE, PART_NAMES, PART_ORDER, TRIED_NOTE, TRY_BACK, TRY_DOWN, TRY_UP, atSupportNote, engineAria,
  engineStatus, monthOf, monthStroke, partCard, planHaltText, type EnginePart,
} from './engineView';
import { useEngineMonthLog } from './useEngineFacts';
import EngineCanvas from './EngineCanvas';
import EnginePlate from './EnginePlate';
import EngineMacro from './EngineMacro';
import { MACRO_OPENS_YEARS } from './macroRun';
import { ENGINE_OPENS_ON, ENGINE_VIEW_LABEL, engineViews, type EngineViewKey } from './macroView';
import { todayLocalISO } from '../../utils/format';
import styles from './EngineFace.module.css';

/**
 * The Engine — the owner's page (BL67, in v2's look — BL68), in two views by v2's Micro · Macro switch (BL61 step 2,
 * BL69): Micro, below, the engine right now; Macro (`EngineMacro`), the whole machine to the run's end, on the plan of
 * record. The switch is under the price bar; the view is kept for the session, in memory, and a reload opens on Micro.
 * Going to Macro lets go of a tried price and an open card: they are Micro's.
 *
 * The Engine · Micro (BL61, step 1) — the owner's two loans as an engine, right now: a page of his header since BL67
 * (`EnginePage`, in v2's look — BL68), no longer an Almanac face. On v2's machine card: the price bar, the status (the
 * Dashboard's level in a pill, v2's sentence), the picture, and v2's month panel ("One month, one stroke"). The facts are the Dashboard's and THIS MONTH's (`useEngineFacts`); the picture and every word are
 * the scene's (`engineScene`, `engineView`); the canvas draws it (`EngineCanvas`).
 *
 * A tried price — the piston's drag, or the row's buttons — is this face's state and nothing else: it is never written,
 * and leaving the face forgets it. The face writes nothing.
 *
 * Over the picture, the price bar (BL67, `EnginePlate`) — the prototypes' nameplate, where the framing sentence was. On a
 * phone the parts' buttons are out of sight: a tap on the picture opens each part's card. They stay for VoiceOver and a
 * keyboard, which can't read the picture part by part — a key's focus inside the row shows it (EngineFace.module.css).
 *
 * A part's card pops up as the prototypes' does (the owner's look, 2026-11-25): on a phone, a sheet from the bottom of the
 * screen, the page moving just enough that the part tapped stays in view above it; on a computer, a card beside the part
 * (or beside the part's button), on the screen (`cardPlace`). The ✕, Escape, a tap anywhere else, the part again or its
 * button close it; another part swaps it. It is the face's last child — sticky to the screen's bottom as a sheet, never
 * `position: fixed` (EdgeBackGesture's page moves with a transform, which traps a fixed child: ui.md).
 */
type Opened = { part: EnginePart; from: 'canvas' | 'button'; at: Rect };

/** A press on a card within this long of its opening was aimed at what was there before (the prototypes' `guardPop`). */
const GUARD_MS = 350;

/** What the page scrolls in: the app scrolls <body> (html and body 100% tall — `utils/pageTop`), a browser may scroll the
 *  document; the nearest box up from the face that scrolls, so either way. */
function pageScroller(from: HTMLElement): Element {
  for (let el = from.parentElement; el !== null; el = el.parentElement) {
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight) return el;
  }
  return document.scrollingElement ?? document.documentElement;
}

/** The view and Macro's horizon, kept for the session — in memory, never stored (a reload opens on Micro, five years). */
let lastView: EngineViewKey = ENGINE_OPENS_ON;
let lastYears = MACRO_OPENS_YEARS;
/** The tube's frame, held between visits: coming back, one height still means one buffer. */
let lastFrame: TubeFrame | null = null;

/** The Engine page's own phone width (its stylesheet's): there the two sentences are read under the picture. */
const PAGE_PHONE_MQ = '(max-width: 720px)';

/** The switch's two marks: a lens that looks closer, a lens that looks wider (the prototype's). */
const VIEW_MARK: Record<EngineViewKey, string> = {
  micro: 'M12.7 12.7 17 17M6.1 8.5h4.8M8.5 6.1v4.8',
  macro: 'M12.7 12.7 17 17M6.1 8.5h4.8',
};

export default function EngineFace() {
  const facts = useEngineFacts();
  const reducedMotion = useReducedMotion();
  const phone = useMediaQuery(PAGE_PHONE_MQ);
  const [view, setViewState] = useState<EngineViewKey>(lastView);
  const [years, setYearsState] = useState(lastYears);
  const [tried, setTried] = useState<number | null>(null);
  const [open, setOpen] = useState<Opened | null>(null);
  const faceRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const partsRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openedAt = useRef(0);
  const [width, setWidth] = useState(390);
  const titleId = useId();

  useEffect(() => {
    const el = wrapRef.current;
    if (el === null) return;
    let seen = -1;
    const fit = (w: number): void => {
      const fw = Math.floor(w);
      if (seen >= 0 && fw !== seen) setOpen(null);   // a new width moves the parts: an open card closes, as in the prototypes
      seen = fw;
      setWidth(Math.min(ENGINE_MAX_W, fw));
    };
    fit(el.clientWidth || 390);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((es) => { for (const e of es) fit(e.contentRect.width); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);   // each view draws in its own box: measured again when the view changes

  // the tube's frame is held from one scene to the next (`tubeFrame`), and from one visit to the next
  const heldFrame = useRef<TubeFrame | null>(lastFrame);
  const scene = useMemo(() => engineScene(facts, width, tried, heldFrame.current), [facts, width, tried]);
  useEffect(() => { heldFrame.current = scene.frame; lastFrame = scene.frame; }, [scene.frame]);
  const card = open !== null ? partCard(open.part, scene.card) : null;
  const atSupport = atSupportNote(scene.card);
  const step = (f: number): void => setTried((t) => (t ?? scene.realPrice) * f);
  const status = engineStatus(scene.card);
  const tone = status.level === null ? '' : status.level === 'act' ? styles.lvAct : status.level === 'watch' ? styles.lvWatch : styles.lvSafe;
  const log = useEngineMonthLog();
  const stroke = scene.card.flows !== null ? monthStroke(scene.card.flows, log.loggedUsd, scene.redLine) : null;
  /** Micro or Macro. Macro is the plan from today's real price: a tried price and an open card are Micro's, and go. */
  const setView = (v: EngineViewKey): void => {
    if (v === view) return;
    lastView = v;
    setTried(null);
    setOpen(null);
    setViewState(v);
  };
  const setYears = (y: number): void => { lastYears = y; setYearsState(y); };
  const views = engineViews(new Date(todayLocalISO()).getUTCFullYear() + years);

  /** Open a part's card beside `at` — or, if it is the one open, close it. */
  const show = (part: EnginePart, from: Opened['from'], at: Rect, opener: HTMLElement | null): void => {
    openedAt.current = performance.now();
    openerRef.current = opener;
    setOpen((o) => (o !== null && o.part === part ? null : { part, from, at }));
  };
  /** Close the card; a keyboard's focus inside it goes back to the button that opened it. */
  const close = (): void => {
    const inside = cardRef.current?.contains(document.activeElement) ?? false;
    setOpen(null);
    if (inside) openerRef.current?.focus();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  // Escape, or a press anywhere but the card, the picture and the parts' buttons, closes it (the picture and the buttons
  // decide for themselves: another part swaps it, the same part closes it). A press, not a click: a click would land after
  // the press that opened it.
  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') closeRef.current(); };
    const onDown = (e: PointerEvent): void => {
      const t = e.target instanceof Node ? e.target : null;
      if (t === null) return;
      for (const r of [cardRef, wrapRef, partsRef]) if (r.current?.contains(t)) return;
      closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  // Its place, before it is painted: a sheet on a phone (the page moves the part above it); beside what opened it on a
  // computer. Placed when it opens, and not again as its figures move.
  useLayoutEffect(() => {
    const el = cardRef.current;
    const face = faceRef.current;
    if (open === null || el === null || face === null) return;
    if (window.matchMedia(SHEET_MQ).matches) {
      el.style.left = '';
      el.style.top = '';
      if (open.from === 'canvas') {
        const over = open.at.y + open.at.h - (el.getBoundingClientRect().top - 12);
        if (over > 0) pageScroller(face).scrollBy({ top: over, behavior: reducedMotion ? 'auto' : 'smooth' });
      }
      return;
    }
    const f = face.getBoundingClientRect();
    const p = cardPlace(open.at, open.from, el.offsetWidth, el.offsetHeight, document.documentElement.clientWidth, window.innerHeight);
    el.style.left = `${Math.round(p.x - f.left)}px`;
    el.style.top = `${Math.round(p.y - f.top)}px`;
  }, [open, reducedMotion]);

  return (
    <div ref={faceRef} className={styles.face}>
      <section className={styles.machine} aria-label="Engine" data-engine-machine="">
        <header className={styles.plate}>
          <div className={styles.brand}><span className={styles.mark} aria-hidden="true">₿</span><span className={styles.name}>Engine</span></div>
          <EnginePlate feed={facts.feed} price={scene.realPrice} livePrice={facts.livePrice} liveAt={facts.liveAt}
            reducedMotion={reducedMotion} />
        </header>
        <div className={styles.mmBar}>
          <div className={styles.mmSeg} role="group" aria-label={ENGINE_VIEW_LABEL}>
            {views.map((v) => (
              <button key={v.key} type="button" className={view === v.key ? styles.segOn : ''} aria-pressed={view === v.key} onClick={() => setView(v.key)}>
                <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                  <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
                  <path d={VIEW_MARK[v.key]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
                <span className={styles.mmT}><b>{v.name}</b><small>{v.sub}</small></span>
              </button>
            ))}
          </div>
        </div>
        {view === 'macro' ? (
          <EngineMacro facts={facts} today={scene.card} width={width} wrapRef={wrapRef} reducedMotion={reducedMotion}
            years={years} onYears={setYears} />
        ) : (<>
        <div className={`${styles.readout} ${styles.micro}`} data-engine-status="">
          {status.chip !== null && <span className={`${styles.zoneChip} ${tone}`}>{status.chip}</span>}
          <h1 className={`${styles.verdict} ${status.head.pre === '' && status.head.strong !== '' ? styles.buffer : ''}`}>
            {status.head.pre}{status.head.strong !== '' && <b className={tone}>{status.head.strong}</b>}{status.head.post}
          </h1>
          {!phone && <p className={styles.verdictSub}>{status.sub}</p>}
          {atSupport !== null && <p className={`${styles.atSupport} ${styles.lvWatch}`}>{atSupport}</p>}
          {facts.halt !== null && (
            <p className={`${styles.atSupport} ${facts.halt.state === 'broken' ? styles.lvAct : styles.lvWatch}`} data-engine-halt={facts.halt.state}>
              {planHaltText(facts.halt, true)}
            </p>
          )}
        </div>
        <div ref={wrapRef} className={styles.wrap}>
          <EngineCanvas
            scene={scene}
            reducedMotion={reducedMotion}
            label={engineAria(scene.card)}
            openPart={open?.part ?? null}
            onPart={(p, at) => show(p, 'canvas', at, null)}
            onNothing={() => setOpen(null)}
            onHand={() => setOpen(null)}
            onTry={setTried}
            onBack={() => setTried(null)}
          />
        </div>
        {phone && <p className={styles.subUnder} data-engine-under="">{status.sub}</p>}
        {reducedMotion && <p className={styles.note} data-motion-note="">{MOTION_NOTE}</p>}
        {scene.tried && <p className={styles.note}>{TRIED_NOTE}</p>}
        {stroke !== null && (
          <section className={styles.stroke} aria-label={MONTH_TITLE} data-engine-month="">
            <h2 className={styles.mmH}>{MONTH_TITLE}<small>{monthOf(log.month)}</small></h2>
            <div className={styles.mmBal} role="img" aria-label={stroke.aria}>
              <i className={styles.balIn} style={{ width: `${stroke.pin.toFixed(1)}%` }} />
              <i className={styles.balOut} style={{ width: `${(100 - stroke.pin).toFixed(1)}%` }} />
            </div>
            <div className={styles.mmTiles}>
              <div className={styles.mmTile}><small>{stroke.inLabel}</small><b className={styles.flowIn}>{stroke.inText}</b></div>
              <div className={styles.mmTile}><small>Payments out</small><b className={styles.flowOut}>{stroke.outText}</b><i>{stroke.loggedText}</i></div>
              <div className={styles.mmTile}><small>The loans</small><b>{stroke.netText}</b></div>
            </div>
            <p className={styles.mmSay}>{stroke.say}</p>
          </section>
        )}
        </>)}
      </section>
      {view === 'micro' && (<>
      <div className={styles.tryRow} role="group" aria-label="Try a price">
        <button type="button" className={styles.ghostBtn} onClick={() => step(0.9)}>{TRY_DOWN}</button>
        <span className={styles.tryValue}>{scene.labels.priceTitle} {scene.labels.priceText}</span>
        <button type="button" className={styles.ghostBtn} onClick={() => step(1.1)}>{TRY_UP}</button>
        {scene.tried && <button type="button" className={styles.ghostBtn} onClick={() => setTried(null)}>{TRY_BACK}</button>}
      </div>
      <div ref={partsRef} className={styles.parts} role="group" aria-label="The engine's parts">
        {PART_ORDER.map((p) => (
          <button
            key={p}
            type="button"
            className={`${styles.part} ${open?.part === p ? styles.partOn : ''}`}
            aria-pressed={open?.part === p}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              show(p, 'button', { x: r.left, y: r.top, w: r.width, h: r.height }, e.currentTarget);
            }}
          >
            {PART_NAMES[p]}
          </button>
        ))}
      </div>
      </>)}
      {card !== null && (
        <section ref={cardRef} className={styles.pop} role="dialog" aria-labelledby={titleId} data-engine-card="">
          <div className={styles.popHead}>
            <span id={titleId} className={styles.popTitle}>{card.title}</span>
            <button
              type="button"
              className={styles.popClose}
              aria-label={CARD_CLOSE}
              onClick={() => { if (performance.now() - openedAt.current >= GUARD_MS) close(); }}
            >
              ✕
            </button>
          </div>
          {card.lines.map((l) => <p key={l} className={styles.popLine}>{l}</p>)}
        </section>
      )}
    </div>
  );
}
