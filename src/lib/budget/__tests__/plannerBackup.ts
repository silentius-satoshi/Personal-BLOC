/** An invented planner backup: two people, round figures (this repo is public). January 2027 is made, February isn't. */
type Lists = Record<'meta' | 'bills' | 'accounts' | 'budgets' | 'income' | 'ious' | 'items' | 'purchases' | 'months', Record<string, Record<string, unknown>>>;

export const plannerLists = (): Lists => ({
  meta: { app: { start: '2027-01' } },
  bills: {
    b1: { name: 'Rent', owner: 'home', kind: 'bill', amount: 1000, dueDay: 1, payFrom: 'strike', cardId: null, payer: null, onlyYm: null, active: true, note: '' },
    b2: { name: 'Card payment', owner: 'you', kind: 'bill', amount: 100, dueDay: 31, payFrom: 'strike', cardId: 'a1', payer: null, onlyYm: null, active: true, note: '' },
    b3: { name: 'Water', owner: 'home', kind: 'bill', amount: null, dueDay: null, payFrom: 'loan', cardId: null, payer: null, onlyYm: null, active: true, note: '' },
    b4: { name: 'Phone', owner: 'sam', kind: 'bill', amount: 40, dueDay: 10, payFrom: 'strike', cardId: null, payer: 'Kim', onlyYm: null, active: true, note: '' },
    b5: { name: 'Music', owner: 'you', kind: 'sub', amount: 10, dueDay: 5, payFrom: 'a1', cardId: null, payer: null, onlyYm: null, active: true, note: '' },
    b6: { name: 'Yearly renewal', owner: 'you', kind: 'bill', amount: 60, dueDay: 12, payFrom: 'strike', cardId: null, payer: null, onlyYm: '2027-03', active: true, note: '' },
    b7: { name: 'Old gym', owner: 'you', kind: 'bill', amount: 25, dueDay: 2, payFrom: 'strike', cardId: null, payer: null, onlyYm: null, active: false, note: '' },
  },
  accounts: {
    a1: { name: 'Blue card', owner: 'you', kind: 'card', payWith: true, limit: 2000, apr: 20, balance: 500, asOf: '2027-01-10', at: 1000 },
    a2: { name: 'Car loan', owner: 'sam', kind: 'loan', payWith: false, limit: null, apr: null, balance: 3000, asOf: '2027-01-10', at: 1000 },
  },
  budgets: { g1: { name: 'Groceries', amount: 200, cardId: 'a1', order: 1 } },
  income: { n1: { name: 'Pay', amount: 2000, day: 15, btcPct: 10, unit: 'BTC', active: true } },
  ious: { o1: { person: 'Kim', amount: 20, note: 'Lunch' } },
  items: {
    '2027-01_b1': { ym: '2027-01', billId: 'b1', kind: 'bill', name: 'Rent', owner: 'home', due: '2027-01-01', planned: 1000, amount: 1000, status: 'paid', paid: 1000, paidOn: '2027-01-01', at: 5, paidFrom: 'strike', cardId: null, payer: null, note: '' },
    '2027-01_b2': { ym: '2027-01', billId: 'b2', kind: 'bill', name: 'Card payment', owner: 'you', due: '2027-01-31', planned: 100, amount: 100, status: 'part', paid: 30, paidOn: '2027-01-12', at: 2000, paidFrom: 'strike', cardId: 'a1', payer: null, note: '' },
    '2027-01_b3': { ym: '2027-01', billId: 'b3', kind: 'bill', name: 'Water', owner: 'home', due: null, planned: null, amount: 50, status: 'paid', paid: 50, paidOn: '2027-01-09', at: 500, paidFrom: 'loan', cardId: null, payer: null, note: '' },
    '2027-01_b4': { ym: '2027-01', billId: 'b4', kind: 'bill', name: 'Phone', owner: 'sam', due: '2027-01-10', planned: 40, amount: 40, status: 'due', paid: null, paidOn: null, at: null, paidFrom: 'strike', cardId: null, payer: 'Kim', note: '' },
    '2027-01_b5': { ym: '2027-01', billId: 'b5', kind: 'sub', name: 'Music', owner: 'you', due: '2027-01-05', planned: 10, amount: 10, status: 'paid', paid: 10, paidOn: '2027-01-20', at: 3000, paidFrom: 'a1', cardId: null, payer: null, note: '' },
    '2027-01_in-n1': { ym: '2027-01', billId: 'in-n1', kind: 'income', name: 'Pay', owner: 'you', due: '2027-01-15', planned: 2000, amount: 2000, status: 'paid', paid: 2000, paidOn: '2027-01-15', at: 2500, paidFrom: null, cardId: null, payer: null, note: '', coinUnit: 'BTC', btcPct: 10, toCoin: 200 },
  },
  purchases: {
    p1: { ym: '2027-01', date: '2027-01-09', at: 400, amount: 80, budgetId: 'g1', label: 'Groceries', cardId: 'a1', note: '' },
    p2: { ym: '2027-01', date: '2027-01-11', at: 1500, amount: 150.1, budgetId: 'g1', label: 'Groceries', cardId: 'a1', note: '' },
    p3: { ym: '2027-01', date: '2027-01-13', at: 2100, amount: -20.05, budgetId: 'g1', label: 'Groceries', cardId: 'a1', note: 'Returned' },
    p4: { ym: '2027-01', date: '2027-01-14', at: 2200, amount: 4.35, budgetId: null, label: 'Gift', cardId: null, note: '' },
  },
  months: { '2027-01': { ym: '2027-01', left: { cash: 100, cards: 25, cardId: 'a1', loan: 300, btc: 40, on: '2027-01-30', at: 9000 } } },
});

export const plannerBackup = (lists: unknown = plannerLists()): string => JSON.stringify({ app: 'Budget planner', exportedOn: '2027-01-31', data: lists });
