import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useStore } from '../../store/useStore';
import { getCurrentStrategyMonth, getNdpStatus } from '../../simulation/runAdvisor';
import { usePlanMonth } from '../Almanac/usePlanMonth';
import {
  planMonthSummary, planMonthActions, planStatus, planRowDot, planRowNoteColor, planRowAmountColor, planMinimumOwed, planGoalLine,
  planMinimumLine, planInterestRollsNote, planLedgerTargets, planBars, planBarsCaption, planNdpEstimateUsd, planNdpBalance, VENUE_COLOR,
  PLAN_CRASH_TITLE, planMoveBringsCbWithin,
} from '../Almanac/planMonthView';
import { VenueText } from '../SimpleMode/PlanMonthCard';
import { bucketEventToMonth } from '../../simulation/logUtils';
import { strikeAvailableCredit } from '../../simulation/strikeCredit';
import { minPaymentStatus } from '../../simulation/simpleModePlan';
import { accruedCbBalance } from '../../simulation/cbMetrics';
import { SafetyDashboard } from '../SimpleMode/SafetyDashboard';
import { datedAhead, describeDayEvent } from './dailyView';
import { Calendar } from './Calendar';
import { buildDayActivity, buildMonthRollup, readingTargetDate, formatMoves } from './calendarModel';
import { EventSheet, isEditableKind } from './EventSheet';
import { MonthEventsModal } from './MonthEventsModal';
import { Snackbar } from '../ui/Snackbar';
import { ReviewSheet } from './ReviewSheet';
import type { SheetType } from './eventSheetModel';
import { ViewToggle } from '../Layout/ViewToggle';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { COMPUTER_MQ } from '../Layout/ownerPages';
import { BackupNagCard } from '../Entry/BackupNagCard';
import { usePlanMissing } from '../../hooks/usePlanLoad';
import { useShownPrice } from '../../hooks/useShownPrice';
import { fmtUSDCents, todayLocalISO, toLocalISO, fmtLtvPct, shownUsd } from '../../utils/format';
import { isCrashDay } from '../Tools/crashPlaybookView';
import type { DayEvent } from '../../simulation/types';
import styles from './DailyModeView.module.css';

interface DailyModeViewProps {
  /** The owner's header (BL67 — OwnerHeader, the Journal's page marked): AppShell's, as for every owner page. */
  header: ReactNode;
  simpleView: 'dashboard' | 'monthly' | 'daily';
  setSimpleView: (v: 'dashboard' | 'monthly' | 'daily') => void;
}

// Strategy-month → "Month Year" (copied from SimpleModeView — kept local so Daily owns its own copy).
function getMonthLabel(advisorStartDate: string, monthNum: number): string {
  const [y, m] = advisorStartDate.split('-').map(Number);
  const d = new Date(y, m - 1 + (monthNum - 1), 1);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

// P2 — UTC ±days shift of a yyyy-mm-dd string (week paging).
function shiftDay(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + days * 86_400_000);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

// ISO yyyy-mm-dd → "Mon D" (local, no UTC shift — parse the parts).
function fmtDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// Map an event kind → its log-row dot/ring + amount tone (presentation; describeDayEvent stays generic).
function eventTone(kind: DayEvent['kind']): { dot: string; ring: boolean; amt: string } {
  switch (kind) {
    case 'buy':      return { dot: styles.dotO, ring: false, amt: styles.amtPos };
    case 'paydown':  return { dot: styles.dotG, ring: false, amt: styles.amtNeu };
    case 'draw':     return { dot: styles.dotN, ring: false, amt: styles.amtNeu };
    case 'minPayment': return { dot: styles.dotR, ring: false, amt: styles.amtNeu };
    case 'deposit':  return { dot: styles.dotG, ring: false, amt: styles.amtNeu };
    case 'withdraw': return { dot: styles.dotY, ring: false, amt: styles.amtNeu };
    case 'balanceReading':
    case 'cbCollateralReading': return { dot: '', ring: true, amt: styles.amtAnchor };
  }
}

/** One event of a log. A tap opens it in the sheet, where it has an editor; the "Dated ahead" group gives it its own Delete too (AHEAD-ENTRY). */
function LogRow({ ev, when, onEdit, onDelete }: { ev: DayEvent; when: string; onEdit?: () => void; onDelete?: () => void }) {
  const d = describeDayEvent(ev);
  const tone = eventTone(ev.kind);
  return (
    <div
      className={`${styles.logRow} ${onEdit ? styles.logRowClickable : ''} ${onDelete ? styles.logRowDelete : ''}`}
      data-testid={onEdit ? 'log-row' : undefined}
      role={onEdit ? 'button' : undefined}
      tabIndex={onEdit ? 0 : undefined}
      onClick={onEdit}
      onKeyDown={onEdit ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onEdit(); } } : undefined}
    >
      <span className={styles.logTime}>{when}</span>
      <span className={styles.logType}>
        {tone.ring ? <span className={styles.ring} /> : <span className={`${styles.dot} ${tone.dot}`} />}
        {d.label}
      </span>
      <span className={`${styles.logAmt} ${tone.amt}`}>{d.detail}</span>
      {onDelete && <button className={styles.logDelete} aria-label={`Delete ${d.label}, ${when}`} onClick={(e) => { e.stopPropagation(); onDelete(); }}>Delete</button>}
    </div>
  );
}

/** The trio's available credit, at the price the Safety card above it reads (BL72, `useShownPrice`): the card's Strike
 *  line says "… · $X available" from the same figures, so the two agree to the cent — on the saved price they parted
 *  whenever the line was bound by its collateral (Claude Code's plan of v1.0, its lead 1). A component of its own, so a
 *  price re-renders this figure alone, never Daily (FIGURES FRAME). */
function TrioAvailCredit({ creditLine, collateralBtc, drawn }: { creditLine: number; collateralBtc: number; drawn: number }) {
  const price = useShownPrice();
  return <span className={styles.trioNum}>{fmtUSDCents(strikeAvailableCredit(creditLine, collateralBtc, price, drawn).available)}</span>;
}

/**
 * Daily Mode — the day-level journal (P4a; the calendar, the event sheets and the month review since P4b–P4c). The
 * SafetyDashboard, the position trio and the plan card (THIS MONTH's run); a Week|Month calendar whose selected day drives
 * the activity card (`dayActivity`); a long press on a day, or the + button, opens the add sheet for it, and a row of the
 * day's log opens its event to edit — the sheets log, edit and delete the journal's events. Presentation aligned to
 * mode-toggle-preview.html (layered surfaces, divided trio, two-part activity card [aggregate streams + per-event log],
 * terminal playbook plan card).
 */
export function DailyModeView({ header, simpleView, setSimpleView }: DailyModeViewProps) {
  const computer = useMediaQuery(COMPUTER_MQ);   // full mode is a computer's (BL67): its link shows there alone
  const btcPrice   = useStore((s) => s.btcPrice);
  const blocApr    = useStore((s) => s.blocApr);
  const creditLine = useStore((s) => s.creditLine);

  const hasCbLoan         = useStore((s) => s.hasCbLoan);
  const cbLoanBalance     = useStore((s) => s.cbLoanBalance);
  const cbLoanBalanceAsOf = useStore((s) => s.cbLoanBalanceAsOf);
  const cbCollateralBtc   = useStore((s) => s.cbCollateralBtc);
  const cbAprPct          = useStore((s) => s.cbAprPct);
  const cbLtvTriggerPct   = useStore((s) => s.cbLtvTriggerPct);
  const blocMinPaymentSource = useStore((s) => s.blocMinPaymentSource);
  const effectiveCbBalance = hasCbLoan ? accruedCbBalance(cbLoanBalance, cbAprPct, cbLoanBalanceAsOf) : 0;

  const advisorActualBlocBalance    = useStore((s) => s.advisorActualBlocBalance);
  const setAdvisorMonthStartBalance = useStore((s) => s.setAdvisorMonthStartBalance);
  const currentBtcHeld              = useStore((s) => s.getCurrentBtcHeld());   // reading-anchored current Strike collateral (v20)
  const advisorStartDate            = useStore((s) => s.advisorStartDate);
  const monthlyLog                  = useStore((s) => s.monthlyLog);
  const dayLog                      = useStore((s) => s.dayLog);
  const coldBtc                     = useStore((s) => s.getCurrentColdBtc());   // the LIVE cold total (anchor + journal)
  const coldAsOf                    = useStore((s) => s.coldStorageBtcAsOf);
  const hasColdMoves = dayLog.some((e) => (e.kind === 'deposit' || e.kind === 'withdraw') && e.target === 'cold');
  const setSimpleMode               = useStore((s) => s.setSimpleMode);
  const viewerMode                  = useStore((s) => s.viewerMode);
  const confirmMonth                = useStore((s) => s.confirmMonth);
  const deleteDayEvent              = useStore((s) => s.deleteDayEvent);          // P2 — swipe-to-delete
  const undoDayEventDeletion        = useStore((s) => s.undoDayEventDeletion);    // P2 — snackbar undo
  // §2/§2b — sign-off details context
  const blocStatementMinimum    = useStore((s) => s.blocStatementMinimum);
  const blocMinPaymentDueDay    = useStore((s) => s.blocMinPaymentDueDay);
  const setBlocStatementMinimum = useStore((s) => s.setBlocStatementMinimum);
  const ndpLastPaidDate         = useStore((s) => s.ndpLastPaidDate);
  const setNdpLastPaidDate      = useStore((s) => s.setNdpLastPaidDate);

  const currentMonth = getCurrentStrategyMonth(advisorStartDate);

  // P4c-3b-ii — the LEDGER's viewed month (Month scope). Defaults to / resets to currentMonth; clamped
  // 1…currentMonth (no future, no Month 0). The calendar grid, activity rollup, reconcile + Review key off
  // this; the PLAN reference card + advisor projection stay currentMonth (Daily=ledger, Monthly=planner).
  const [viewedMonth, setViewedMonth] = useState(currentMonth);
  const safeViewedMonth = Math.min(Math.max(1, viewedMonth), currentMonth);

  // P4c-3b — reconcile state (for the VIEWED month). confirmed/provisional are ORTHOGONAL; the banner shows
  // iff UNCONFIRMED (confirm-as-provisional sets confirmed:true → banner gone, even though provisional
  // persists). Copy branches on provisional. A month with no entry yet → no banner. undefined ⇒ confirmed.
  const viewedEntry   = monthlyLog.find((m) => m.month === safeViewedMonth);
  const needsConfirm  = viewedEntry ? viewedEntry.confirmed === false : false;
  const isProvisional = viewedEntry?.provisional === true;
  const needsReview   = needsConfirm;
  // 5c — no sign-off on a device that hasn't loaded the plan: its month numbers come from the plan's start date, and the
  // sign-off's settings side effects (below) are plan writes. The store refuses the write too; this hides the way in.
  const writesPaused  = usePlanMissing();

  // Position — the live Strike reading (the trio); its available credit at the shown price, in `TrioAvailCredit` (BL72).

  // The plan of record (Run 2): Daily's planned figures are the plan's month 1 — the same run THIS MONTH reads.
  const pm = usePlanMonth();
  const pr1 = pm.run.sim.rows[1] ?? pm.run.sim.last;
  const pmRows = planMonthActions(pm.run.sim, pm.run.placement, 1);
  const pmGoalLine = planGoalLine(pr1, pm.run.engineInputs.goalNetBtc ?? null);   // BL14 — null with no goal
  // D13 — a crash day outranks the month's status, as on THIS MONTH (the console's gate and inputs).
  const crashDay = isCrashDay({
    hasCbLoan, cbDebt: effectiveCbBalance, cbCollateralBtc,
    price: btcPrice, triggerPct: cbLtvTriggerPct,
  });
  const pmStatus = crashDay
    ? { tone: 'bad' as const, title: PLAN_CRASH_TITLE }
    : planStatus(pm.run.sim, pm.run.placement, 1, {
      monthsBackUnder: pm.monthsBackUnder, cbStop: pm.run.placementInput.cbStop,
      support0: pm.run.supportPath[0], coldBtc: pm.coldBtc,
    });

  // §2b — the current month's Strike minimum: owed figure + status chip for the plan reference card.
  const isIncomeSource = blocMinPaymentSource === 'income';
  const strikeMinOwed = planMinimumOwed(blocStatementMinimum, pr1.strikeInterestUsd);   // the plan's month-1 interest
  const ndpBalance    = planNdpBalance(advisorActualBlocBalance, creditLine);   // THIS MONTH's NDP card reads the same
  const minLine = planMinimumLine(strikeMinOwed, blocMinPaymentDueDay);
  const minPaidCurrentMonth = dayLog
    .filter((e) => e.kind === 'minPayment' && bucketEventToMonth(e.date, advisorStartDate) === currentMonth)
    .reduce((sum, e) => sum + (e as Extract<DayEvent, { kind: 'minPayment' }>).amount, 0);
  const curMinStatus = minPaymentStatus({
    source: blocMinPaymentSource, paidSoFar: minPaidCurrentMonth, owed: strikeMinOwed,
    dueDay: blocMinPaymentDueDay, todayDay: Number(todayLocalISO().split('-')[2]), isCurrent: true,
  });

  // ── Calendar state ──
  const [logExpanded, setLogExpanded]       = useState(false);
  const [sheetOpen, setSheetOpen]           = useState(false);   // P4b — event-entry sheet (add/edit)
  const [editEvent, setEditEvent]           = useState<DayEvent | undefined>(undefined);
  const [monthModalOpen, setMonthModalOpen] = useState(false);   // P4c-1b — month-events modal
  const [reviewOpen, setReviewOpen]         = useState(false);    // P4c-3b — reconcile Review sheet
  const [sheetInitialType, setSheetInitialType] = useState<SheetType | undefined>(undefined); // P4c-3b — add-mode initial type
  const [scope, setScope]                   = useState<'week' | 'month'>('week');
  const [selectedDay, setSelectedDay]       = useState<string>(todayLocalISO());
  const [undoEvent, setUndoEvent]           = useState<DayEvent | null>(null);    // P2 — deleted event held for undo

  // P4c-3b-ii — entering Month scope opens on the current month; navigate back from there.
  useEffect(() => { if (scope === 'month') setViewedMonth(currentMonth); }, [scope, currentMonth]);

  // ── Activity — scope-driven (P4c-1b). Week → the selected day; Month → the VIEWED month's rollup. ──
  const dayActivity = useMemo(() => buildDayActivity(dayLog, selectedDay), [dayLog, selectedDay]);
  const monthRollup = useMemo(() => buildMonthRollup(dayLog, advisorStartDate, safeViewedMonth), [dayLog, advisorStartDate, safeViewedMonth]);
  // Run 2.1 (F13) — the bars read the month so far in BOTH scopes: the plan is monthly, so a day against the month's
  // target read "$0" most days. Week's bars are the CURRENT month's; Month's, the viewed month's.
  const currentRollup = useMemo(() => buildMonthRollup(dayLog, advisorStartDate, currentMonth), [dayLog, advisorStartDate, currentMonth]);
  const isMonth = scope === 'month';
  const view    = isMonth ? monthRollup : dayActivity;

  const today        = todayLocalISO();
  // The hunt's E7 — the day turned with the Journal open (AppShell re-draws it): today's day moves on with it, a day picked stays; an open sheet keeps its own.
  const [openedOn, setOpenedOn] = useState(today);
  if (openedOn !== today && !sheetOpen) { setOpenedOn(today); if (selectedDay === openedOn) setSelectedDay(today); }
  const ahead        = datedAhead(dayLog, today);
  const editOf       = (ev: DayEvent) => (!viewerMode && isEditableKind(ev.kind) ? () => { setEditEvent(ev); setSheetOpen(true); } : undefined);
  const boughtUsd    = view.streams.buyBtc * btcPrice;   // 5c rider — the headline is what was bought
  // The bars compare the Ledger with the plan's month 1 in the Ledger's own streams (planLedgerTargets): a paydown on
  // either loan counts, as the plan's does. A past month has no target — the plan keeps none for a month gone (D14).
  const target       = planLedgerTargets(pr1);
  const barRollup    = isMonth ? monthRollup : currentRollup;
  const barTarget    = isMonth && safeViewedMonth !== currentMonth ? null : target;
  const bars         = planBars({
    draw: barRollup.streams.draw, paid: barRollup.streams.paydown + barRollup.streams.cbPaydown, buyBtc: barRollup.streams.buyBtc,
  }, barTarget);
  const FILL: Record<'draw' | 'paid' | 'buy', string> = { draw: styles.fillDraw, paid: styles.fillPaydn, buy: styles.fillBuy };
  // What capitalises this month: all of Strike's interest rolled in; only the unpaid part when income pays the minimum.
  // The plan's current month — never shown against a past month's rollup.
  const capitalized  = pr1.strikeInterestUsd - pr1.strikeMinPaidUsd;
  const showCapitalized = safeViewedMonth === currentMonth && shownUsd(capitalized);

  const actTitle   = isMonth ? getMonthLabel(advisorStartDate, safeViewedMonth)
    : (selectedDay === today ? 'Today' : fmtDay(selectedDay));
  const actWhen    = isMonth ? `Month ${safeViewedMonth} · month-to-date` : fmtDay(selectedDay);
  const actMoves   = formatMoves(view.moves);
  const actUsdText = view.streams.buyBtc > 0 ? `+${fmtUSDCents(boughtUsd)} stacked`
    : isMonth
      ? (monthRollup.events.length > 0 ? 'no Bitcoin bought yet' : 'no activity yet this month')
      : (dayActivity.events.length > 0 ? 'no Bitcoin bought this day' : 'nothing logged this day');

  return (
    <div className={styles.root}>
      <div className={styles.content}>

        {/* BL67 — the owner's header (OwnerHeader): AppShell draws it, the Journal its page. */}
        {header}

        {/* R2c-5 — the backup nag also rides the Journal (an owner who lives here would never see the dashboard
            one). Self-gating + owner-only twice over: this surface is the !viewerMode branch of AppShell's
            renderOwnerJournal, AND the card gates on keyProvenance === 'generated' (null for a viewer).
            `backupNagDismissed` is session state, so a dismiss here also dismisses on the dashboard — one nag,
            one dismiss. Clears reactively when the ceremony stamps backupVerifiedAt. */}
        <BackupNagCard />

        <ViewToggle simpleView={simpleView} setSimpleView={setSimpleView} />

        <SafetyDashboard moveBringsCbWithin={planMoveBringsCbWithin(pm.run.placement)} />

        <div className={styles.cards}>

          {/* Position trio — Strike BLOC collateral / Strike BLOC balance / Avail credit */}
          <div className={styles.trioCard}>
            <div className={styles.trio}>
              <div className={styles.trioCell}>
                <span className={`${styles.trioNum} ${styles.trioNumBtc}`}>₿ {currentBtcHeld.toFixed(5)}</span>
                <span className={styles.trioLab}>Strike BLOC collateral</span>
              </div>
              <div className={styles.trioCell}>
                <span className={styles.trioNum}>{fmtUSDCents(advisorActualBlocBalance)}</span>
                <span className={styles.trioLab}>Strike BLOC balance</span>
              </div>
              <div className={styles.trioCell}>
                <TrioAvailCredit creditLine={creditLine} collateralBtc={currentBtcHeld} drawn={advisorActualBlocBalance} />
                <span className={styles.trioLab}>Avail credit</span>
              </div>
            </div>
            {/* Cold storage — a quiet footer row, NOT a 4th trio cell (the trio stays 3-across on mobile). Shown once
                there is something to show: a balance, or any cold move in the journal. */}
            {(coldBtc > 0 || hasColdMoves) && (
              <div className={styles.coldLine}>
                Cold storage <span className={styles.coldNum}>₿ {coldBtc.toFixed(5)}</span>
                <span className={styles.coldMeta}>
                  {' · '}{coldAsOf !== null ? `anchored ${toLocalISO(new Date(coldAsOf))}` : 'undated'}
                </span>
              </div>
            )}
          </div>

          {/* P4c-1a — Week|Month calendar: a tap selects a day and the activity card follows it; a long press opens the add sheet for that day */}
          <Calendar
            dayLog={dayLog}
            advisorStartDate={advisorStartDate}
            currentMonth={safeViewedMonth}
            scope={scope}
            selectedDay={selectedDay}
            monthLabel={getMonthLabel(advisorStartDate, safeViewedMonth)}
            onScopeChange={setScope}
            onSelectDay={setSelectedDay}
            onPrevMonth={() => setViewedMonth((m) => Math.max(1, m - 1))}
            onNextMonth={() => setViewedMonth((m) => Math.min(currentMonth, m + 1))}
            canPrevMonth={safeViewedMonth > 1}
            canNextMonth={safeViewedMonth < currentMonth}
            onPrevWeek={() => setSelectedDay((d) => shiftDay(d, -7))}
            onNextWeek={() => setSelectedDay((d) => shiftDay(d, 7))}
            canPrevWeek={selectedDay > advisorStartDate}   // don't page before the strategy start
            canNextWeek={selectedDay < today}              // don't page into a fully-future week
            onLongPressDay={(iso) => {
              if (viewerMode || iso > today) return;       // same future guard as the FAB
              setSelectedDay(iso); setEditEvent(undefined); setSheetInitialType(undefined); setSheetOpen(true);
            }}
          />

          {/* P4c-3b — reconcile banner: Month scope, owner-only, when the VIEWED month is unconfirmed.
              Copy differs for a provisional month (needs a reading) vs a clean unconfirmed one. */}
          {isMonth && !viewerMode && needsReview && !writesPaused && (
            <div className={styles.reconcileBanner}>
              <div className={styles.reconcileText}>
                <span className={styles.reconcileTitle}>
                  {isProvisional ? `Month ${safeViewedMonth} needs a balance reading` : `Month ${safeViewedMonth} — confirm your log`}
                </span>
                <span className={styles.reconcileSub}>
                  {isProvisional
                    ? "A logged day is missing its balances, so this month's figures are estimated."
                    : "Review this month's activity and sign off."}
                </span>
              </div>
              <button className={styles.reconcileBtn} onClick={() => setReviewOpen(true)}>Review</button>
            </div>
          )}

          {/* Activity aggregate — bought BTC (5c: was net), the moves, and the draw/paydown/buy streams (scope-driven: day or month rollup) */}
          <div className={styles.card}>
            <div className={styles.actHead}>
              <span className={styles.actTitle}>{actTitle}</span>
              <span className={styles.actWhen}>{actWhen}</span>
            </div>
            <div className={styles.actBig}>+{view.streams.buyBtc.toFixed(4)} ₿</div>
            <div className={styles.actUsd}>{actUsdText}</div>
            {/* 5c rider — moves between the owner's own places: never part of the headline, never hidden either */}
            {actMoves && <div className={styles.actMoves} data-testid="activity-moves">Moved: {actMoves}</div>}
            {/* Run 2.1 (F13) — Week's head is the day; its bars are the month so far, so they say so. */}
            {!isMonth && <div className={styles.streamsCaption}>{planBarsCaption(currentMonth)}</div>}
            <div className={styles.streams}>
              {bars.map((b) => (
                <div key={b.key} className={styles.stream}>
                  <span className={styles.streamLabel}>{b.label}</span>
                  <span className={`${styles.streamVal} ${b.muted ? styles.streamValMuted : ''}`}>{b.value}</span>
                  <div className={styles.track}><div className={`${styles.fill} ${FILL[b.key]}`} style={{ width: `${b.fillPct}%` }} /></div>
                </div>
              ))}
            </div>
            {isMonth && showCapitalized && <div className={styles.actFoot}>Interest capitalized this month <b>{fmtUSDCents(capitalized)}</b></div>}
          </div>

          {/* Log section — Week: editable per-event log; Month: read-only summed rollup + "from N entries" */}
          {isMonth ? (
            <div>
              <div className={styles.logHead}>
                <span className={styles.logTitle}>Month {safeViewedMonth} rollup</span>
                <span className={styles.logSub}>
                  {monthRollup.entryCount > 0 ? (
                    <button className={styles.entriesBtn} onClick={() => setMonthModalOpen(true)}>
                      from {monthRollup.entryCount} day {monthRollup.entryCount === 1 ? 'entry' : 'entries'}
                    </button>
                  ) : 'no entries'}
                </span>
              </div>
              {monthRollup.events.length === 0 ? (
                <div className={styles.empty}>No activity logged this month.</div>
              ) : (
                <div className={styles.logList}>
                  <div className={styles.logRow}>
                    <span className={styles.logTime}>sum</span>
                    <span className={styles.logType}><span className={`${styles.dot} ${styles.dotN}`} />Drawn (expenses)</span>
                    <span className={`${styles.logAmt} ${styles.amtNeu}`}>{fmtUSDCents(monthRollup.streams.draw)}</span>
                  </div>
                  <div className={styles.logRow}>
                    <span className={styles.logTime}>sum</span>
                    <span className={styles.logType}><span className={`${styles.dot} ${styles.dotO}`} />Bought bitcoin</span>
                    <span className={`${styles.logAmt} ${styles.amtPos}`}>+₿{monthRollup.streams.buyBtc.toFixed(4)}</span>
                  </div>
                  {monthRollup.streams.paydown > 0 && (
                    <div className={styles.logRow}>
                      <span className={styles.logTime}>sum</span>
                      <span className={styles.logType}><span className={`${styles.dot} ${styles.dotG}`} />BLOC paydown</span>
                      <span className={`${styles.logAmt} ${styles.amtNeu}`}>{fmtUSDCents(monthRollup.streams.paydown)}</span>
                    </div>
                  )}
                  {/* Sweep 2b, W3 — Coinbase's paydowns (journal-only): the bars count both loans, so the rollup names both;
                      BLOC paydown's green dot, so no venue colour reaches it. */}
                  {monthRollup.streams.cbPaydown > 0 && (
                    <div className={styles.logRow}>
                      <span className={styles.logTime}>sum</span>
                      <span className={styles.logType}><span className={`${styles.dot} ${styles.dotG}`} />Coinbase paydown</span>
                      <span className={`${styles.logAmt} ${styles.amtNeu}`}>{fmtUSDCents(monthRollup.streams.cbPaydown)}</span>
                    </div>
                  )}
                  {showCapitalized && (
                    <div className={styles.logRow}>
                      <span className={styles.logTime}>sum</span>
                      <span className={styles.logType}><span className={`${styles.dot} ${styles.dotR}`} />Interest capitalized</span>
                      <span className={`${styles.logAmt} ${styles.amtCost}`}>{fmtUSDCents(capitalized)}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className={styles.logHead}>
                <span className={styles.logTitle}>{selectedDay === today ? "Today's log" : `${fmtDay(selectedDay)} log`}</span>
                <span className={styles.logSub}>{dayActivity.events.length} event{dayActivity.events.length === 1 ? '' : 's'}</span>
              </div>
              {dayActivity.events.length === 0 ? (
                <div className={styles.empty}>Nothing logged this day.</div>
              ) : (
                <>
                  <div className={styles.logList}>
                    {dayActivity.events.slice(0, logExpanded ? dayActivity.events.length : 5).map((ev) => (
                      <LogRow key={ev.id} ev={ev} when={fmtDay(ev.date)} onEdit={editOf(ev)} />
                    ))}
                  </div>
                  {dayActivity.events.length > 5 && (
                    <button className={styles.logMoreBtn} onClick={() => setLogExpanded((x) => !x)}>
                      {logExpanded ? 'Show less' : `Show more (${dayActivity.events.length - 5} more)`}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {/* AHEAD-ENTRY (Batch 3) — entries dated past today, which the calendar doesn't reach: each opens as in the log and has its Delete, with the
              same undo as a swipe's; Delete alone for a Coinbase collateral reading, which has no editor. */}
          {ahead.length > 0 && (
            <div data-testid="dated-ahead">
              <div className={styles.logHead}>
                <span className={styles.logTitle}>Dated ahead</span>
                <span className={styles.logSub}>{ahead.length} event{ahead.length === 1 ? '' : 's'}</span>
              </div>
              <div className={styles.logList}>
                {ahead.map((ev) => (
                  <LogRow key={ev.id} ev={ev} when={ev.date.slice(0, 4) === today.slice(0, 4) ? fmtDay(ev.date) : `${fmtDay(ev.date)}, ${ev.date.slice(0, 4)}`}
                    onEdit={editOf(ev)} onDelete={viewerMode || writesPaused ? undefined : () => { deleteDayEvent(ev.id); setUndoEvent(ev); }} />
                ))}
              </div>
            </div>
          )}

          {/* Plan reference — terminal/playbook treatment of what the plan expects this month (read-only) */}
          <div className={styles.pbcard}>
            <div className={styles.pbHead}>This month's plan <span className={styles.pbRef}>· reference</span></div>
            <div className={styles.pbSub}>
              <span>Month {currentMonth} of 12 · <span className={styles.pbLtv}>LTV {fmtLtvPct(pr1.strikeLtv, 1)}</span></span>
              <span>BTC {fmtUSDCents(btcPrice)}</span>
            </div>
            {/* The month's one status — the same builder as THIS MONTH (title only; the catch-up lives there). */}
            {pmStatus.title && <p className={`${styles.pbStatus} ${styles[`pbStatus_${pmStatus.tone}`]}`}>{pmStatus.title}</p>}
            {/* BL14 (G1-C) — the goal line, as on THIS MONTH (the same run's month 1). */}
            {pmGoalLine && <p className={styles.pbFoot} style={{ marginLeft: 0 }}>{pmGoalLine}</p>}
            {/* The plan of record's month 1 — THIS MONTH's own rows (the Decision face's schedule, one table). */}
            {pmRows.map((a) => {
              const d = planRowDot(a);
              return (
                <div key={a.key} className={styles.pbRow} style={a.muted ? { opacity: 0.55 } : undefined}>
                  <span className={styles.dot} style={{ background: d.background, border: d.ring ? `1px solid ${d.ring}` : undefined }} />
                  <span>
                    <span className={styles.pbLab}>{a.muted ? a.label : <VenueText text={a.label} />}</span>
                    {a.note && <span className={styles.pbNote} style={{ color: planRowNoteColor(a) }}> {a.note}</span>}
                  </span>
                  <span className={styles.pbAmt} style={{ color: planRowAmountColor(a) }}>{a.amount}</span>
                </div>
              );
            })}
            {/* §2b — Strike's minimum: rolled in (a Strike row) or paid from income (the row above; its status here). */}
            {isIncomeSource ? (minLine && (
              <p className={styles.pbFoot}>
                {minLine}{' '}
                <span className={`${styles.minChip} ${styles[`minChip_${curMinStatus}`]}`}>{curMinStatus}</span>
              </p>
            )) : (shownUsd(pr1.strikeInterestUsd) && (
              <div className={styles.pbRow}>
                <span className={styles.dot} style={{ background: VENUE_COLOR.strike }} />
                <span><span className={styles.pbLab}><VenueText text="Strike interest" /></span><span className={styles.pbNote}> {planInterestRollsNote(blocMinPaymentDueDay)}</span></span>
                <span className={styles.pbAmt}>{fmtUSDCents(pr1.strikeInterestUsd)}</span>
              </div>
            ))}
            <details className={styles.pbWhy}>
              <summary>Why this plan?</summary>
              <div className={styles.pbNotebox}>{planMonthSummary(pm.run.sim, pm.run.placement, 1, pm.run.supportPath[1] ?? pm.run.supportPath[0], pm.run.engineInputs.goalNetBtc ?? null)}</div>
            </details>
          </div>

        </div>

        {computer && (
          <button className={styles.fullAppLink} onClick={() => setSimpleMode(false)}>
            Full App →
          </button>
        )}

      </div>

      {/* P4c-1b — month-events modal (read-only for viewers; editable rows reuse the P4b-2 edit sheet) */}
      <MonthEventsModal
        open={monthModalOpen}
        month={safeViewedMonth}
        events={monthRollup.events}
        advisorStartDate={advisorStartDate}
        viewerMode={viewerMode}
        onClose={() => setMonthModalOpen(false)}
        onEditEvent={(ev) => { setMonthModalOpen(false); setEditEvent(ev); setSheetOpen(true); }}
        onDeleteEvent={(ev) => { deleteDayEvent(ev.id); setUndoEvent(ev); }}
      />

      {/* P2 — undo the last swipe-delete (5s). undoDayEventDeletion re-adds with a fresh ts, beating the
          already-published tombstone via edit-after-delete (mergeRecords). Lives here so it survives the modal. */}
      <Snackbar
        key={undoEvent?.id /* a second Delete within the five seconds gets five of its own */}
        open={!!undoEvent}
        message="Event deleted"
        actionLabel="Undo"
        onAction={() => { if (undoEvent) undoDayEventDeletion(undoEvent); }}
        onDismiss={() => setUndoEvent(null)}
      />

      {/* P4b-1 add / P4b-2 edit — Daily-only write path. FAB opens add mode; a log-row tap opens edit mode.
          Hidden for read-only viewers. */}
      {!viewerMode && (
        <>
          {/* P4c-2 — future days can't be logged; the FAB greys out until today or a past day is selected. */}
          <button
            className={styles.fab}
            disabled={selectedDay > today}
            onClick={() => { setEditEvent(undefined); setSheetInitialType(undefined); setSheetOpen(true); }}
            aria-label="Log an event"
            title={selectedDay > today ? "Can't log a future date" : 'Log an event'}
          >+</button>
          <EventSheet
            open={sheetOpen}
            editEvent={editEvent}
            targetDate={selectedDay}
            initialType={sheetInitialType}
            onClose={() => { setSheetOpen(false); setEditEvent(undefined); setSheetInitialType(undefined); }}
          />
          {/* §2 — the SIGN-OFF (reconcile Review sheet); owner-only (the banner gates !viewerMode). The
              confirm is ONE atomic confirmMonth(month, extras); side-effects mirror the corrections build. */}
          {/* The hunt's F6 — mounted as it opens: its boxes start from this month's figures, not from what the Journal opened on */}
          {reviewOpen && <ReviewSheet
            open={reviewOpen}
            month={safeViewedMonth}
            rollup={monthRollup}
            isProvisional={isProvisional}
            source={blocMinPaymentSource}
            strikeMinPrefill={monthRollup.streams.minPayment > 0 ? monthRollup.streams.minPayment : strikeMinOwed}
            statementIsSet={monthRollup.streams.minPayment > 0 || blocStatementMinimum != null}
            ndpActive={blocMinPaymentSource === 'roll' && getNdpStatus(ndpLastPaidDate, ndpBalance, blocApr).status !== 'ok'}
            ndpPrefill={planNdpEstimateUsd(ndpBalance, blocApr)}
            onClose={() => setReviewOpen(false)}
            onConfirm={(extras) => {
              confirmMonth(safeViewedMonth, extras);
              // Side-effects (mirror the corrections build): income → fresh statement + stamp the NDP clock
              // (an external minimum IS a non-draw payment); roll → stamp when an NDP was recorded.
              if (blocMinPaymentSource === 'income') { setBlocStatementMinimum(null); setNdpLastPaidDate(todayLocalISO()); }
              else if (extras.ndpPaid !== undefined) { setNdpLastPaidDate(todayLocalISO()); }
              // Carry: the signed month's ENDING Strike balance is the NEXT month's start base — ONLY when the month
              // just signed is immediately before the active month (a past-month sign-off via the ‹›nav must not
              // clobber the current base). Narrowed to a number: a provisional month may leave strikeBal absent.
              // Inert since the plan of record's Run 3: nothing reads the base — the Advisor's projection, which started
              // from it, left every screen. The field stays until its key leaves (invariant 6).
              if (safeViewedMonth === currentMonth - 1) {
                const e = useStore.getState().monthlyLog.find((m) => m.month === safeViewedMonth);
                if (e && typeof e.strikeBal === 'number') setAdvisorMonthStartBalance(e.strikeBal);
              }
              setReviewOpen(false);
            }}
            onAddReading={() => {
              // The reading must land in the month UNDER REVIEW — the ‹ › nav moves viewedMonth, never selectedDay.
              const d = readingTargetDate(selectedDay, advisorStartDate, safeViewedMonth, today);
              if (d) setSelectedDay(d);   // the sheet reads targetDate={selectedDay}; batched with the open below
              setReviewOpen(false); setEditEvent(undefined); setSheetInitialType('setBalance'); setSheetOpen(true);
            }}
          />}
        </>
      )}
    </div>
  );
}
