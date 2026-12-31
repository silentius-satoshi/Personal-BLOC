import { memo, useEffect, useMemo, useState, type RefObject } from 'react';
import { usePageVisibility } from '../../hooks/usePageVisibility';
import { MOTION_NOTE } from '../../hooks/useReducedMotion';
import type { EngineFacts } from './engineScene';
import { MACRO_BACKS, MACRO_PATHS, MACRO_PATH_LABEL, MACRO_OPENS_ON, MACRO_YEARS, type MacroBack, type MacroPath } from './macroRun';
import { AGAIN_ICON, GYRO_BOX, GYRO_RINGS, gyroTurn, macroPlayEnd, macroScene, type LampLevel, type MacroFacts, type MonthCard } from './macroScene';
import {
  BACK_LABEL, BACK_ON_LABEL, BACK_ON_NAME, BACK_ON_TEXT, BOARD_LABEL, LAMP_MARK, LAMP_NAME, LAMP_ORDER, MACRO_OPENS_SPEED, PATH_LABEL,
  PLAYER_LABEL, SCRUB_LABEL, SPEEDS, SPEED_LABEL, YEARS_LABEL, boardCell, boardVerdict, lampLabel, macroAria,
  macroLabels, macroNote, macroSteady, macroWhen, monthMsOf, monthWords, playWordOf, whenText, yearsText, type LampKey,
} from './macroView';
import { SIZE, useDayChangePct, useEngineMacro, useSteadyHeights } from './useEngineMacro';
import MacroCanvas from './MacroCanvas';
import styles from './EngineFace.module.css';

/**
 * The Engine · Macro (BL61 step 2, BL69) — the whole machine, today to the run's end, on the plan of record: the status
 * of the month shown and the alignment board, the picture (the flywheel, the plan as a chart, the loans at support, the
 * tanks), and a player to travel by. The run is THIS MONTH's own facts on a modelled path (`useEngineMacro`); the
 * picture and every word are the scene's and the view's (`macroScene`, `macroView`); the canvas draws it (`MacroCanvas`).
 *
 * The month, the path, how soon the price gets there, the speed and whether it is playing are this view's state and nothing
 * else: never written, and the month goes back to today when the view is left. The path, the window once picked and the
 * speed are kept for the session, in memory. It writes nothing.
 */

interface Props {
  facts: EngineFacts;
  /** Today's status figures — Micro's scene's card, at the price it draws (never a tried one: the face clears it). */
  today: MonthCard;
  width: number;
  wrapRef: RefObject<HTMLDivElement>;
  reducedMotion: boolean;
  /** How far the run goes, in years — the face's (the switch names its last year). */
  years: number;
  onYears: (years: number) => void;
}

/** Kept for the session, never stored. */
let lastPath: MacroPath = MACRO_OPENS_ON;
/** Null until the owner picks one: until then the window follows the price (`macroBackOpensOn`). */
let lastBack: MacroBack | null = null;
let lastSpeed = MACRO_OPENS_SPEED;

const LAMP_CLASS: Record<LampLevel, string> = {
  ok: styles.lampOk, watch: styles.lampWatch, off: styles.lampOff, liq: styles.lampLiq, idle: styles.lampIdle,
};
const RING_CLASS: Record<LampLevel, string> = {
  ok: styles.ringOk, watch: styles.ringWatch, off: styles.ringOff, liq: styles.ringLiq, idle: '',
};

export default function EngineMacro({ facts, today, width, wrapRef, reducedMotion, years, onYears }: Props) {
  const [path, setPathState] = useState<MacroPath>(lastPath);
  const [picked, setPickedState] = useState<MacroBack | null>(lastBack);
  const [speed, setSpeedState] = useState(lastSpeed);
  const [month, setMonth] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [played, setPlayed] = useState(false);
  // the stop a Play last reached — its path, horizon and month (null since a hand last travelled): "again" is said there
  // alone. v1.4: keyed on the run object, a new price's run dropped it a moment after Play stopped
  const [reachedStop, setReachedStop] = useState<string | null>(null);
  const [peek, setPeek] = useState<LampKey | null>(null);
  const visible = usePageVisibility();
  const setPath = (p: MacroPath): void => { lastPath = p; setPathState(p); };
  const setPicked = (b: MacroBack): void => { lastBack = b; setPickedState(b); };
  const setSpeed = (v: number): void => { lastSpeed = v; setSpeedState(v); };

  const macro = useEngineMacro(path, years, picked);
  const dayChangePct = useDayChangePct(facts.livePrice, facts.liveAt);
  const macroFacts = useMemo<MacroFacts>(
    () => ({ safety: facts.safety, today, halt: facts.halt, macro, feed: facts.feed, dayChangePct }),
    [facts.safety, facts.halt, facts.feed, today, macro, dayChangePct],
  );
  const scene = useMemo(() => macroScene(macroFacts, width, month), [macroFacts, width, month]);
  const labels = useMemo(() => macroLabels(scene), [scene]);
  const { status, atSupport, lamps } = monthWords(scene, monthMsOf(macro), facts.moveBringsCbWithin);
  const cell = boardCell(scene, lamps, peek);
  // every month's words, laid out once in the hidden twin: the status keeps the tallest month's height (the picture
  // under it never moves while the plan plays)
  const steady = useMemo(() => macroSteady(macroFacts, facts.moveBringsCbWithin), [macroFacts, facts.moveBringsCbWithin]);
  const { sizerRef, textMin, barMin } = useSteadyHeights(steady);
  const tone = status.level === null ? '' : status.level === 'act' ? styles.lvAct : status.level === 'watch' ? styles.lvWatch : styles.lvSafe;

  // Play stops where the plan does: at the first month that says Coinbase sold coins on this path, or at the run's end.
  const end = macroPlayEnd(scene.planFig, scene.months);
  const atEnd = scene.t >= end;
  const stopKey = `${path} ${macro.back} ${years} ${end}`;
  useEffect(() => {
    if (!playing) return;
    if (!visible) { setPlaying(false); return; }
    const id = setInterval(() => setMonth((m) => Math.min(end, m + 1)), 1000 / speed);
    return () => clearInterval(id);
  }, [playing, visible, speed, end]);
  // Play ends AT the stop: a new price can pull the stop behind the playhead (Coinbase's sale month moved earlier), and
  // the interval's clamp never runs once Play has stopped (v1.5: v1.4 stopped past the stop and said "again" there)
  useEffect(() => {
    if (!playing || !atEnd) return;
    setPlaying(false);
    setMonth((m) => Math.min(m, end));
    setReachedStop(stopKey);
  }, [playing, atEnd, end, stopKey]);
  // A new run (another path, another horizon, a new price) keeps the month, held inside it.
  useEffect(() => { setMonth((m) => Math.min(m, scene.months)); }, [scene.months]);

  const travel = (m: number): void => { setPlaying(false); setPlayed(true); setReachedStop(null); setMonth(m); };
  const press = (): void => {
    if (playing) { setPlaying(false); return; }
    if (atEnd) setMonth(0);
    setPlayed(true);
    setPlaying(true);
  };
  const again = atEnd && reachedStop === stopKey;
  const playWord = playWordOf({ playing, atEnd, reached: reachedStop === stopKey, endMs: monthMsOf(macro)(end) });

  return (
    <>
      <div className={styles.steadyBox}>
      <div className={styles.readout} data-engine-status="" data-engine-view="macro">
        <div className={styles.statusText} style={textMin !== null ? { minHeight: textMin } : undefined} data-engine-status-text="">
          {status.chip !== null && <span className={`${styles.zoneChip} ${tone}`}>{status.chip}</span>}
          <h1 className={styles.verdict}>
            <span data-engine-lead="">{status.lead}</span>
            {status.head.pre}{status.head.strong !== '' && <b className={tone}>{status.head.strong}</b>}{status.head.post}
          </h1>
          <p className={styles.verdictSub}>{status.sub}</p>
          {atSupport !== null && (
            <p className={`${styles.atSupport} ${atSupport.halt === 'broken' ? styles.lvAct : atSupport.over || atSupport.halt !== null ? styles.lvWatch : styles.within}`}
              data-over={atSupport.over} data-engine-halt={atSupport.halt ?? undefined}>{atSupport.text}</p>
          )}
        </div>
        <div className={styles.lamps} style={barMin !== null ? { minHeight: barMin } : undefined} role="group" aria-label={BOARD_LABEL} data-engine-board="" data-verdict={scene.verdict}>
          <span className={styles.srOnly}>{boardVerdict(scene)}</span>
          <div className={`${styles.lamp} ${styles.lampAll} ${LAMP_CLASS[cell.level]}`} aria-hidden="true" data-engine-cell="" data-peek={peek ?? ''}>
            <svg className={styles.gyro} viewBox={GYRO_BOX} data-engine-gyro="">
              {GYRO_RINGS.map((g) => (
                <circle
                  key={g.key}
                  r={g.r}
                  strokeDasharray={g.dash}
                  strokeDashoffset={g.offset}
                  className={RING_CLASS[scene.lamps[g.key].level]}
                  style={{ transform: `rotate(${gyroTurn(scene.lamps[g.key].level)}deg)` }}
                  data-ring={g.key}
                />
              ))}
            </svg>
            <span className={styles.lampWord}>{cell.word}</span>
            <span className={styles.lampSub}>{cell.sub}</span>
          </div>
          {LAMP_ORDER.map((k) => (
            <button
              key={k}
              type="button"
              className={`${styles.lamp} ${LAMP_CLASS[scene.lamps[k].level]}`}
              data-lamp={k}
              data-level={scene.lamps[k].level}
              aria-pressed={peek === k}
              aria-label={lampLabel(k, lamps[k])}
              onClick={() => setPeek(peek === k ? null : k)}
            >
              <i className={styles.lampDot} aria-hidden="true">{LAMP_MARK[scene.lamps[k].level]}</i>
              <span className={styles.lampName} aria-hidden="true">{LAMP_NAME[k]}</span>
              <span className={styles.lampRead} aria-hidden="true">{lamps[k].read}</span>
            </button>
          ))}
        </div>
      </div>
      <StatusSizer sizerRef={sizerRef} />
      </div>
      <div ref={wrapRef} className={styles.wrap}>
        <MacroCanvas
          scene={scene}
          labels={labels}
          reducedMotion={reducedMotion}
          label={macroAria(scene, MACRO_PATH_LABEL[path])}
          onTravel={travel}
        />
      </div>
      {reducedMotion && <p className={styles.note} data-motion-note="">{MOTION_NOTE}</p>}
      <div className={styles.player} role="group" aria-label={PLAYER_LABEL} data-engine-player="">
        <div className={styles.playerMain} data-engine-player-main="">
        <button type="button" className={`${styles.playBtn} ${!played ? styles.beckon : ''}`} aria-label={playWord} data-playing={playing} onClick={press}>
          {!playing && again ? (
            <svg className={styles.icoAgain} viewBox={AGAIN_ICON.box} aria-hidden="true"><path d={AGAIN_ICON.arc} /><path d={AGAIN_ICON.head} /></svg>
          ) : (
            <i className={playing ? styles.icoPause : styles.icoPlay} aria-hidden="true" />
          )}
        </button>
        <div className={styles.scrubRow}>
          <input
            type="range"
            className={styles.scrub}
            min={0}
            max={scene.months}
            step={1}
            value={scene.t}
            aria-label={SCRUB_LABEL}
            aria-valuetext={macroWhen(scene)}
            onChange={(e) => travel(Number(e.target.value))}
          />
          <output className={styles.mmWhen} data-engine-when="">{whenText(scene)}</output>
        </div>
        </div>
        <div className={styles.playerMore}>
        <button type="button" className={styles.ghostBtn} disabled={scene.now} onClick={() => travel(0)}>{BACK_LABEL}</button>
        <div className={styles.seg} role="group" aria-label={SPEED_LABEL}>
          {SPEEDS.map((v) => (
            <button key={v.months} type="button" className={speed === v.months ? styles.segOn : ''} aria-pressed={speed === v.months} onClick={() => setSpeed(v.months)}>
              {v.label}
            </button>
          ))}
        </div>
        </div>
      </div>
      <div className={styles.dials}>
        <div className={styles.dial}>
          <span className={styles.dialLabel}>{PATH_LABEL}</span>
          <div className={styles.seg} role="group" aria-label={PATH_LABEL}>
            {MACRO_PATHS.map((p) => (
              <button key={p} type="button" className={path === p ? styles.segOn : ''} aria-pressed={path === p} onClick={() => setPath(p)}>
                {MACRO_PATH_LABEL[p]}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.dial}>
          <span className={styles.dialLabel}>{BACK_ON_LABEL}</span>
          <div className={styles.seg} role="group" aria-label={BACK_ON_NAME}>
            {MACRO_BACKS.map((b) => (
              <button key={b} type="button" className={macro.back === b ? styles.segOn : ''} aria-pressed={macro.back === b} onClick={() => setPicked(b)}>
                {BACK_ON_TEXT[b]}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.dial}>
          <span className={styles.dialLabel}>{YEARS_LABEL}</span>
          <div className={styles.seg} role="group" aria-label={YEARS_LABEL}>
            {MACRO_YEARS.map((y) => (
              <button key={y} type="button" className={years === y ? styles.segOn : ''} aria-pressed={years === y} onClick={() => onYears(y)}>
                {yearsText(y)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className={styles.note}>{macroNote(macro.run)}</p>
    </>
  );
}

/**
 * The status's hidden twin (`useSteadyHeights`): the status's own classes on the status's own elements, with nothing in
 * them — the hook fills its parts with each month's words to measure, and empties them. Out of sight, out of the
 * accessibility tree, out of the tab order; it never changes (so React never touches what the hook writes).
 */
const StatusSizer = memo(function StatusSizer({ sizerRef }: { sizerRef: RefObject<HTMLDivElement> }) {
  return (
    <div ref={sizerRef} className={`${styles.readout} ${styles.sizer}`} aria-hidden="true" data-engine-sizer="">
      <div className={styles.statusText} data-size={SIZE.text}>
        <span className={styles.zoneChip} data-size={SIZE.chip} />
        <h1 className={styles.verdict} data-size={SIZE.head} />
        <p className={styles.verdictSub} data-size={SIZE.sub} />
        <p className={styles.atSupport} data-size={SIZE.at} />
      </div>
      <div className={styles.lamps} data-size={SIZE.bar}>
        <div className={`${styles.lamp} ${styles.lampAll}`}>
          <svg className={styles.gyro} viewBox={GYRO_BOX} />
          <span className={styles.lampWord} data-size={SIZE.word} />
          <span className={styles.lampSub} data-size={SIZE.cellSub} />
        </div>
        {LAMP_ORDER.map((k, i) => (
          <button key={k} type="button" className={styles.lamp} tabIndex={-1}>
            <i className={styles.lampDot}>{LAMP_MARK.ok}</i>
            <span className={styles.lampName}>{LAMP_NAME[k]}</span>
            <span className={styles.lampRead} data-size={i === 0 ? SIZE.read : undefined} />
          </button>
        ))}
      </div>
    </div>
  );
});
