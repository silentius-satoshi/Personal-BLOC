import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { emptyBudget, type Budget, type MonthRow, type Ym } from '../../lib/budget/types';
import { isOpen, leftOf, loanFigures, monthFacts, owedOn, rowsOf, spendFacts, stepFrom, yearFacts } from '../../lib/budget/rules';
import { MAX_BYTES, NOT_A_BACKUP, TOO_LARGE, readPlannerBackup } from '../../lib/budget/readPlanner';
import { todayLocalISO } from '../../utils/format';
import {
  BUDGET_CLEAR, BUDGET_LEAD, BUDGET_NOT_SAVED, BUDGET_OPEN, BUDGET_TABS, accountName, dayLabel, money, monthLabel, monthName,
  openingMonth, plural, rowAmount, rowLine, type BudgetTab,
} from './budgetView';
import styles from './BudgetPage.module.css';

/**
 * The household budget's page — the skeleton (docs/claude/budget.md): the five tabs, read-only, drawn from a backup of the
 * private planner. ⚠ The budget lives in this component's state and nowhere else: leaving the page drops it. Where it is
 * to be kept, and how, is the owner's call before the page takes its first entry.
 */
export function BudgetPage() {
  const [budget, setBudget] = useState<Budget>(emptyBudget);
  const [opened, setOpened] = useState<{ savedOn: string | null } | null>(null);
  const [problem, setProblem] = useState('');
  const [tab, setTab] = useState<BudgetTab>('month');
  const today = todayLocalISO();
  const [ym, setYm] = useState<Ym>(() => today.slice(0, 7));
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';   // the same file can be picked again
    if (!file) return;
    if (file.size > MAX_BYTES) { setProblem(TOO_LARGE); return; }
    let text: string;
    try { text = await file.text(); } catch { setProblem(NOT_A_BACKUP); return; }
    const read = readPlannerBackup(text);
    if (!read.ok) { setProblem(read.why); return; }   // what is open stays open
    setProblem(''); setBudget(read.budget); setOpened({ savedOn: read.savedOn }); setYm(openingMonth(read.budget, today));
  };
  const clear = () => { setBudget(emptyBudget()); setOpened(null); setProblem(''); setYm(today.slice(0, 7)); };

  const byYear = tab === 'year';
  const step = (k: number) => setYm(stepFrom(budget, ym, byYear ? 12 * k : k));
  const first = budget.start !== null && (byYear ? ym.slice(0, 4) <= budget.start.slice(0, 4) : ym <= budget.start);

  return (
    <div className={styles.page}>
      <div className={styles.lead}>
        <p>{opened ? `From your planner’s backup${opened.savedOn ? ` of ${dayLabel(opened.savedOn)}` : ''}.` : BUDGET_LEAD} {BUDGET_NOT_SAVED}</p>
        <input ref={fileRef} className={styles.file} type="file" accept="application/json,.json" onChange={(e) => { void onFile(e); }} aria-label={BUDGET_OPEN} tabIndex={-1} />
        {opened ? <button className={styles.btn} onClick={clear}>{BUDGET_CLEAR}</button> : <button className={styles.btn} onClick={() => fileRef.current?.click()}>{BUDGET_OPEN}</button>}
        {problem && <p className={styles.problem} role="alert">{problem}</p>}
      </div>

      <div className={styles.tabs} role="group" aria-label="Budget sections">
        {BUDGET_TABS.map((t) => (
          <button key={t.key} className={styles.tab} aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>

      {tab !== 'debts' && (
        <div className={styles.when}>
          <button className={styles.step} aria-label={byYear ? 'Previous year' : 'Previous month'} disabled={first} onClick={() => step(-1)}>‹</button>
          <h3 className={styles.whenTitle}>{byYear ? ym.slice(0, 4) : monthLabel(ym)}</h3>
          <button className={styles.step} aria-label={byYear ? 'Next year' : 'Next month'} onClick={() => step(1)}>›</button>
        </div>
      )}

      {tab === 'month' && <MonthTab budget={budget} ym={ym} today={today} />}
      {tab === 'calendar' && <CalendarTab budget={budget} ym={ym} today={today} />}
      {tab === 'spend' && <SpendTab budget={budget} ym={ym} />}
      {tab === 'debts' && <DebtsTab budget={budget} />}
      {tab === 'year' && <YearTab budget={budget} year={Number(ym.slice(0, 4))} onMonth={(m) => { setYm(m); setTab('month'); }} />}
    </div>
  );
}

interface MonthProps { budget: Budget; ym: Ym; today: string }

const Total = ({ label, value, line }: { label: string; value: string; line?: string }) => (
  <div className={styles.total}><span className={styles.totalLabel}>{label}</span><strong className={styles.totalValue}>{value}</strong>{line && <span className={styles.sub}>{line}</span>}</div>
);
const Group = ({ title, right, children }: { title: string; right?: string; children: ReactNode }) => (
  <section className={styles.group}><h4 className={styles.groupTitle}><span>{title}</span>{right && <span>{right}</span>}</h4><div className={styles.card}>{children}</div></section>
);
const Line = ({ name, sub, amount }: { name: string; sub?: string; amount: string }) => (
  <div className={styles.line}><div className={styles.lineMain}><span className={styles.lineName}>{name}</span>{sub && <span className={styles.sub}>{sub}</span>}</div><span className={styles.amount}>{amount}</span></div>
);
const Nothing = ({ children }: { children: string }) => <p className={styles.nothing}>{children}</p>;
const Rows = ({ budget, rows, today }: { budget: Budget; rows: MonthRow[]; today: string }) => (
  <>{rows.map((r) => <Line key={r.id} name={r.name} sub={rowLine(budget, r, today)} amount={rowAmount(r)} />)}</>
);
const cents = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

function MonthTab({ budget, ym, today }: MonthProps) {
  const f = monthFacts(budget, ym);
  const rows = rowsOf(budget, ym);
  const bills = rows.filter((r) => r.kind === 'bill' && r.payer === null);
  const open = bills.filter(isOpen); const done = bills.filter((r) => !isOpen(r));
  const others = rows.filter((r) => r.kind === 'bill' && r.payer !== null); const income = rows.filter((r) => r.kind === 'income');
  const loan = loanFigures(budget, ym);
  if (rows.length === 0) return <Nothing>{`No bills in ${monthName(ym)} yet.`}</Nothing>;
  return (
    <>
      <Total label={f.made ? 'Left to pay' : 'Planned, from your lists'} value={money(f.left)}
        line={[`${plural(f.open, 'bill')} to go`, f.made ? `${money(f.paid)} paid` : '', f.noAmount ? `${f.noAmount} with no amount yet` : ''].filter(Boolean).join(' · ')} />
      {open.length > 0 && <Group title="Still to pay" right={money(cents(open.map(leftOf)))}><Rows budget={budget} rows={open} today={today} /></Group>}
      {done.length > 0 && <Group title="Paid or skipped"><Rows budget={budget} rows={done} today={today} /></Group>}
      {others.length > 0 && <Group title="Paid by someone else"><Rows budget={budget} rows={others} today={today} /></Group>}
      {income.length > 0 && <Group title="Money in"><Rows budget={budget} rows={income} today={today} /></Group>}
      {f.made && (
        <Group title="For your loan plan">
          <Line name="Paid onto the loan" amount={money(loan.paidOnLoan)} />
          <Line name="Borrowed to pay bills" amount={money(loan.borrowed)} />
          <Line name="Bitcoin bought" amount={money(loan.bitcoinBought)} />
        </Group>
      )}
    </>
  );
}

function CalendarTab({ budget, ym, today }: MonthProps) {
  const rows = rowsOf(budget, ym);
  if (rows.length === 0) return <Nothing>{`Nothing is due in ${monthName(ym)}.`}</Nothing>;
  const days = [...new Set(rows.map((r) => r.due))];   // in order: rowsOf sorts by due day, no day last
  return (
    <>{days.map((d) => (
      <Group key={d ?? 'none'} title={d === null ? 'No due date' : dayLabel(d) + (d === today ? ' · today' : '')}><Rows budget={budget} rows={rows.filter((r) => r.due === d)} today={today} /></Group>
    ))}</>
  );
}

function SpendTab({ budget, ym }: { budget: Budget; ym: Ym }) {
  const f = spendFacts(budget, ym);
  const buys = budget.purchases.filter((p) => p.ym === ym).sort((a, b) => b.date.localeCompare(a.date) || (b.at ?? 0) - (a.at ?? 0));
  const category = (id: string | null): string | undefined => budget.categories.find((c) => c.id === id)?.name;
  if (f.categories.length === 0 && buys.length === 0) return <Nothing>{`No spending in ${monthName(ym)} yet.`}</Nothing>;
  return (
    <>
      <Total label="Spent" value={money(f.total)} line={[...f.byCard].filter(([, c]) => c !== 0).map(([id, c]) => `${accountName(budget, id)} ${money(c)}`).join(' · ')} />
      {f.categories.length > 0 && <Group title="Budgets">{f.categories.map((c) => <Line key={c.id} name={c.name} sub={`${money(c.used)} of ${money(c.amount)}`} amount={c.left < 0 ? `${money(-c.left)} over` : `${money(c.left)} left`} />)}</Group>}
      {buys.length > 0 && <Group title="Purchases">{buys.map((p) => <Line key={p.id} name={category(p.category) ?? (p.label || 'Purchase')} sub={[p.amount < 0 ? 'Refund' : '', dayLabel(p.date), accountName(budget, p.card), p.note].filter(Boolean).join(' · ')} amount={money(p.amount)} />)}</Group>}
    </>
  );
}

function DebtsTab({ budget }: { budget: Budget }) {
  const owed = budget.accounts.map((a) => ({ a, owes: owedOn(budget, a.id) })).sort((x, y) => y.owes - x.owes);
  if (owed.length === 0 && budget.ious.length === 0) return <Nothing>No cards or loans yet.</Nothing>;
  const list = (kind: 'card' | 'loan', title: string) => {
    const xs = owed.filter((x) => x.a.kind === kind);
    return xs.length > 0 && <Group title={title}>{xs.map(({ a, owes }) => <Line key={a.id} name={a.name} sub={[budget.people.find((p) => p.id === a.who)?.name ?? '', a.apr !== null ? `${a.apr}% interest` : '', a.limit !== null ? `limit ${money(a.limit)}` : ''].filter(Boolean).join(' · ')} amount={money(owes)} />)}</Group>;
  };
  return (
    <>
      <Total label="Owed on cards and loans" value={money(cents(owed.map((x) => x.owes)))} line="Your bitcoin loans are not in this. They stay in your loan plan." />
      {list('card', 'Cards')}
      {list('loan', 'Loans')}
      {budget.ious.length > 0 && <Group title="IOUs, you owe">{budget.ious.map((x) => <Line key={x.id} name={x.person} sub={x.note} amount={money(x.amount)} />)}</Group>}
    </>
  );
}

function YearTab({ budget, year, onMonth }: { budget: Budget; year: number; onMonth: (ym: Ym) => void }) {
  const f = yearFacts(budget, year);
  const shown = f.months.flatMap((m) => (m.facts ? [{ ym: m.ym, facts: m.facts }] : []));
  if (shown.length === 0) return <Nothing>{`Nothing planned for ${year} yet.`}</Nothing>;
  return (
    <>
      <Total label={`Bills planned for ${year}`} value={money(f.planned)} />
      <Group title="Months">
        {shown.map(({ ym, facts }) => (
          <button key={ym} className={`${styles.line} ${styles.lineBtn}`} onClick={() => onMonth(ym)}>
            <span className={styles.lineMain}><span className={styles.lineName}>{monthName(ym)}</span><span className={styles.sub}>{facts.made ? `${money(facts.paid)} paid · ${facts.open === 0 ? 'all paid' : `${facts.open} to go`}` : 'Not made yet'}</span></span>
            <span className={styles.amount}>{money(facts.planned)}</span>
          </button>
        ))}
      </Group>
    </>
  );
}
