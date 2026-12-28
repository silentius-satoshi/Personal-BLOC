// React's hooks, run by hand — for a hook tested without a DOM (the repo has no render harness): what it keeps is kept here; an effect runs again when
// what it depends on changes, the old one stopped first; and a state set to what it already is draws nothing. As React does, and no more than that.
//   vi.mock('react', async (actual) => (await import('./reactByHand')).byHand(await actual()));
//   const hook = mount(() => useThing());   hook.now() · hook.draw() · hook.draws · hook.unmount()
type Stop = void | (() => void);
interface Slot { value?: unknown; deps?: unknown[]; stop?: Stop }
interface Mounted { slots: Slot[]; at: number; due: (() => void)[]; draws: number; drawing: boolean; again: boolean; result: unknown; run: () => unknown }
let on: Mounted | null = null;

function draw(m: Mounted): void {
  if (m.drawing) { m.again = true; return; }
  m.drawing = true;
  do {
    m.again = false; m.at = 0; on = m; m.result = m.run(); on = null; m.draws++;
    for (const run of m.due.splice(0)) run();
  } while (m.again);
  m.drawing = false;
}
/** The slot of the hook being called, and whose it is. */
const slot = (): [Slot, Mounted, boolean] => { const m = on!, i = m.at++, first = !(i in m.slots); return [m.slots[i] ??= {}, m, first]; };
const same = (now?: unknown[], then?: unknown[]): boolean => now !== undefined && now.every((d, n) => Object.is(d, then?.[n]));

export const byHand = (react: object): object => ({
  ...react,
  useState: (start: unknown) => {
    const [s, m, first] = slot(); if (first) s.value = typeof start === 'function' ? (start as () => unknown)() : start;
    return [s.value, (v: unknown) => { const next = typeof v === 'function' ? (v as (was: unknown) => unknown)(s.value) : v; if (!Object.is(next, s.value)) { s.value = next; draw(m); } }];
  },
  useEffect: (run: () => Stop, deps?: unknown[]) => {
    const [s, m, first] = slot(); if (!first && same(deps, s.deps)) return;
    m.due.push(() => { s.stop?.(); s.deps = deps; s.stop = run(); });
  },
  useRef: (start: unknown) => { const [s, , first] = slot(); if (first) s.value = { current: start }; return s.value; },
  useCallback: (fn: unknown, deps?: unknown[]) => { const [s, , first] = slot(); if (first || !same(deps, s.deps)) { s.value = fn; s.deps = deps; } return s.value; },
  useSyncExternalStore: (subscribe: (fn: () => void) => () => void, get: () => unknown) => {
    const [s, m, first] = slot(); if (first) s.stop = subscribe(() => draw(m));
    return get();
  },
});

export function mount<T>(run: () => T) {
  const m: Mounted = { slots: [], at: 0, due: [], draws: 0, drawing: false, again: false, result: undefined, run };
  draw(m);
  return { now: () => m.result as T, draw: () => draw(m), unmount: () => { for (const s of m.slots.splice(0)) s.stop?.(); }, get draws() { return m.draws; } };
}
