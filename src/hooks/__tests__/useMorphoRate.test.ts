import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

vi.mock('react', async (actual) => (await import('./reactByHand')).byHand(await actual()));
vi.mock('../usePageVisibility', () => ({ usePageVisibility: () => true }));

import { parseMorphoRate, useMorphoRate, useMorphoRateOnDemand, MORPHO_WINDOW, MORPHO_REALIZED_APY, CB_REALIZED_NET_APR } from '../useMorphoRate';
import { CB_PLATFORM_FEE_PCT, cbNetApr } from '../../simulation/runCoinbaseLoan';
import { ALL_IN, ALL_IN_CAPS } from '../../utils/format';
import { mount } from './reactByHand';

/** W0 (BL96) — what Morpho's REST address answers: averages, each window its own invented figure, so a wrong window shows. */
const rest = (six: unknown = 0.0494) => ({
  data: {
    borrow_apy_averages: { '6h': six, '24h': 0.05, '7d': 0.06, '30d': 0.07, '90d': 0.08, '1y': 0.09 },
    supply_apy_averages: { '6h': 0.01, '24h': 0.02, '7d': 0.03, '30d': 0.03, '90d': 0.03, '1y': 0.03 },
    chain_id: 8453, market_id: '0xinvented', last_indexed_block: 1_000,
  },
});

/** The app's own proxy (api/morpho-rate.js: plain ESM with no types, so it is named at run time), with Morpho played by `upstream` (null: out of reach). */
async function proxied(upstream: { ok: boolean; status: number; json: () => Promise<unknown> } | null) {
  const asked: unknown[][] = [], out = { status: 200, body: undefined as unknown, headers: {} as Record<string, string> };
  vi.stubGlobal('fetch', async (...as: unknown[]) => { asked.push(as); if (!upstream) throw new TypeError('fetch failed'); return upstream; });
  const res = {
    status: (n: number) => { out.status = n; return res; },
    json: (body: unknown) => { out.body = body; },
    setHeader: (name: string, value: string) => { out.headers[name] = value; },
  };
  const { default: handler } = await import(/* @vite-ignore */ new URL('../../../api/morpho-rate.js', import.meta.url).href);
  await handler({}, res);
  return { asked, ...out };
}
const says = (json: unknown) => proxied({ ok: true, status: 200, json: async () => json });

const SCREENS = ['SimpleMode/SafetyDashboard.tsx', 'Settings/SettingsMain.tsx', 'Almanac/CyclingFace.tsx', 'Almanac/OwnershipFace.tsx'];
/** Where a screen speaks of this rate: its file's lines, from the question "is there one?" to the word for none. */
const blockOf = (file: string) => {
  const lines = readFileSync(join(process.cwd(), 'src/components', file), 'utf8').split('\n');
  return { lines, from: lines.findIndex((l) => /Apy !== null \? \($/.test(l)), to: lines.findIndex((l) => l.includes('Morpho market rate unavailable')) };
};
/** Those lines, drawn by themselves: cut out of the file as they stand, compiled, and given a rate and an APR — what a person reads, what each button
 *  does, what was saved. (No screen is rendered whole here: there is no DOM, and each needs the whole store.) */
const drawn = (file: string, { rate, apr, error = false }: { rate: number | null; apr: number; error?: boolean }) => {
  const { lines, from, to } = blockOf(file), face = /Face\.tsx$/.test(file), saved: unknown[] = [];
  const jsx = face ? `${lines.slice(from - 1, to + 1).join('\n')}</p>` : lines.slice(from, to + 3).join('\n');   // (a face's lines: its row of buttons, and its note's first words)
  const code = ts.transpileModule(`const node = (<>\n${jsx}\n</>);`, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText;
  const given = {
    styles: {}, MORPHO_WINDOW, ALL_IN, ALL_IN_CAPS, CB_PLATFORM_FEE_PCT, cbNetApr,
    morphoRate: { borrowApy: rate }, morphoLoading: false, cbAprPct: apr, setCbAprPct: (v: number) => { saved.push(v); },   // the cards' names
    morphoApy: rate, morpho: { loading: false, fetched: error, error, fetchNow: () => {} }, set: (key: string, v: number) => { saved.push([key, v]); },   // the faces'
  };
  const node = new Function('React', 'given', `with (given) { ${code} return node; }`)({ createElement, Fragment }, given) as ReactNode;
  const text = (n: ReactNode) => renderToStaticMarkup(createElement(Fragment, null, n)).replace(/<[^>]*>/g, '').replace(/&#x27;/g, "'");
  const all = (n: ReactNode): ReactElement[] => (Array.isArray(n) ? n.flatMap(all) : isValidElement<{ children?: ReactNode }>(n) ? [n, ...all(n.props.children)] : []);
  return { says: text(node), saved, buttons: all(node).filter((n) => n.type === 'button').map((n) => ({ says: text(n), tap: (n.props as { onClick: () => void }).onClick })) };
};

describe('⭐ W0 — Morpho\'s rate from its REST address (BL96)', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('⭐ REST SHAPE — the proxy asks the averages of the one pinned market, by a plain GET with no key, and passes the answer on as it came; the app reads the 6-hour average alone. Whatever Morpho refuses with is a 502, and no answer, or one that is no JSON, a 500: none of them kept', async () => {
    // Mutations: the "24h" key → 5, red; the old address → red; the answer reshaped on its way → red; a refusal but the 429 passed on, or a failure kept five minutes → red
    const got = await says(rest());
    expect(got.asked, 'REST SHAPE the question').toEqual([[
      'https://api.morpho.org/v0/blue/markets/8453:0x9103c3b4e834476c9a62ea009ba2c884ee42e94e6e314a26f04d312434191836/apy-averages',
    ]]);
    expect([got.status, got.body, got.headers], 'REST SHAPE as it came').toEqual([200, rest(), { 'Cache-Control': 's-maxage=300, stale-while-revalidate' }]);
    const rate = parseMorphoRate(got.body);
    expect(Object.keys(rate), 'REST SHAPE one figure, no net').toEqual(['borrowApy']);
    expect(rate.borrowApy, 'REST SHAPE the 6-hour average, in percent').toBeCloseTo(4.94, 10);
    expect(cbNetApr(rate.borrowApy)!.toFixed(2), 'REST SHAPE all-in').toBe('6.44');
    for (const status of [429, 500, 404]) {
      const down = await proxied({ ok: false, status, json: async () => ({}) });
      expect([down.status, down.headers], `REST SHAPE Morpho refuses with a ${status}: a 502, kept nowhere`).toEqual([502, {}]);
    }
    for (const [how, broken] of [['no JSON', { ok: true, status: 200, json: async () => { throw new SyntaxError('not JSON'); } }], ['no answer', null]] as const) {
      const down = await proxied(broken);
      expect([down.status, down.headers], `REST SHAPE ${how}: a 500, kept nowhere`).toEqual([500, {}]);
    }
  });

  it('⭐ UNAVAILABLE — anything but a finite number, 0 or more, is null, never 0; a 0 is 0', () => {
    // Mutations: null read as 0 (`Number(v)`) → red; the `>= 0` left out → −1, red; a string taken → red
    const read = (six: unknown) => parseMorphoRate(rest(six)).borrowApy;
    expect([null, '0.0494', NaN, -0.01, Infinity, true, {}, [0.05]].map(read), 'UNAVAILABLE').toEqual(Array(8).fill(null));
    expect(read(0), 'UNAVAILABLE a zero is a rate').toBe(0);
    const other = [null, undefined, 'garbage', 42, [], {}, { data: null }, { data: {} }, { data: { borrow_apy_averages: null } }, { data: { borrow_apy_averages: { '24h': 0.05 } } }];
    expect(other.map((json) => parseMorphoRate(json).borrowApy), 'UNAVAILABLE another shape').toEqual(other.map(() => null));
  });

  it('⭐ UNAVAILABLE, the app — asked by itself (the card, Settings) or on a tap (the faces): a null, a refusal, whatever comes with it, or no answer is no rate and an error, and the figure from before goes with it', async () => {
    // Mutations: a null shown as 0 → red, in either; a refusal taken for an answer → red; the figure from before left on the screen → red
    vi.useFakeTimers();
    const good = { ok: true, status: 200, json: async () => rest() }, bad = [{ ...good, json: async () => rest(null) }, { ...good, ok: false, status: 502 }, null];
    for (const [how, use] of Object.entries({ 'by itself': useMorphoRate, 'on a tap': useMorphoRateOnDemand })) {
      const turns = bad.flatMap((b) => [good, b]), seen: unknown[] = []; let turn = 0;
      vi.stubGlobal('fetch', async () => { const answer = turns[turn++]; if (!answer) throw new TypeError('fetch failed'); return answer; });
      const app = mount(() => use()), tap = () => (app.now() as Partial<ReturnType<typeof useMorphoRateOnDemand>>).fetchNow?.();
      for (let n = 0; n < turns.length; n++) { tap(); await vi.advanceTimersByTimeAsync(n && how === 'by itself' ? 300_000 : 0); seen.push([app.now().rate.borrowApy?.toFixed(2) ?? null, app.now().error, app.now().loading]); }
      expect(seen, `UNAVAILABLE ${how}`).toEqual(bad.flatMap(() => [['4.94', false, false], [null, true, false]]));
      app.unmount();
    }
  });

  it('⭐ OLD BUILD — an app not updated yet asks the new proxy until its update is tapped: it finds nothing and says "unavailable", never an average as "(live)"', async () => {
    // Mutation: the proxy also fills the old answer's place, to be kind to old builds → red: an average as "(live)"
    /** The parser and the Safety card's line as they were on `main` (d613ff6), copied. */
    const oldParse = (json: unknown) => {
      const s = (json as any)?.data?.marketById?.state;
      const toPct = (v: unknown) => typeof v === 'number' && isFinite(v) ? v * 100 : null;
      return { borrowApy: toPct(s?.borrowApy), netBorrowApy: toPct(s?.netBorrowApy) };
    };
    const oldLine = (json: unknown) => {
      const { borrowApy } = oldParse(json);
      return borrowApy !== null ? `Morpho cbBTC/USDC (Base) market rate: ${borrowApy.toFixed(2)}% (live)` : 'Morpho market rate unavailable';
    };
    const oldAnswer = { data: { marketById: { state: { borrowApy: 0.05, netBorrowApy: 0.04 } } } };
    expect(oldLine(oldAnswer), 'OLD BUILD premise: it reads the old answer').toBe('Morpho cbBTC/USDC (Base) market rate: 5.00% (live)');
    expect(oldLine((await says(rest())).body), 'OLD BUILD').toBe('Morpho market rate unavailable');
    expect(parseMorphoRate(oldAnswer), 'OLD BUILD the other way: this build takes no rate of now for an average').toEqual({ borrowApy: null });
  });

  it('⭐ WINDOW SAID — the four screens take the window\'s words from the constant, and none calls this rate "live", "right now", "current" or "today\'s", in the lines around it or wherever Morpho is named; the fee is added in one place', () => {
    // Mutations: one old "(live)" kept → red; "Use live" → red; "right now" over two lines → red; the window's words typed by hand → red; a face adding the fee itself → red
    expect(MORPHO_WINDOW, 'WINDOW SAID the key and its words, together').toEqual({ key: '6h', words: '6-hour average', over: 'over the last 6 hours' });
    for (const file of SCREENS) {
      const { lines, from, to } = blockOf(file), block = lines.slice(from, to + 3);
      expect(from > 0 && to > from, `WINDOW SAID premise: ${file}'s block is found`).toBe(true);
      const near = [...lines.slice(from - 3, to + 3), ...lines.filter((l) => /morpho/i.test(l))].join(' ').replace(/save="live"/g, '').replace(/\s+/g, ' ');
      expect(near.match(/\blive|right now|\bcurrent\b|\btoday/gi), `WINDOW SAID ${file}`).toBeNull();
      expect(lines.filter((l) => /\b6[- ]hour/i.test(l)), `WINDOW SAID ${file} the window typed by hand`).toEqual([]);
      expect(block.filter((l) => /CB_PLATFORM_FEE_PCT\)|\+ CB_PLATFORM_FEE_PCT/.test(l)), `WINDOW SAID ${file} the fee added by hand`).toEqual([]);
    }
  });

  it('⭐ WINDOW SAID, drawn — with 4.9367% there: the exact words; "Use 6.44%" saves 6.44, the all-in figure as printed, when it is tapped and not before; the two cards hold the owner\'s APR against the all-in figure, so 6.44% has nothing to say. With no rate: a check to tap on a face, "unavailable" on a card', () => {
    // Mutations: the raw rate said as the all-in one → red; "Use 6.44%" saving 6, or the average without the fee → red; saved as the card opens → red; the APR held against the raw rate → red: a right one "differs" for ever
    const says = `Morpho cbBTC/USDC (Base), 6-hour average: 4.94% · ${ALL_IN} 6.44% with Coinbase's 1.5% platform fee`, differs = `Your APR differs from Morpho's 6-hour average, ${ALL_IN}.`;
    const face = "Use 6.44%RefetchMorpho cbBTC/USDC (Base) averaged 4.94% over the last 6 hours: 6.44% once Coinbase's 1.5% platform fee is on top. ";
    const enter = `. Enter the ${ALL_IN_CAPS} figure here.`, none = 'Morpho market rate unavailable';
    const expected = [   // at an APR of 4% · at 6.44% · what "Use" saves · no rate yet · none to be had
      [`${says}${differs} Use 6.44%`, says, [6.44], none, none],
      [`${says}${enter}${differs}`, `${says}${enter}`, [], none, none],
      [face, face, [['cbAprPct', 6.44]], "Check Morpho's rate", `Try again${none}. `],
      [face, face, [['cbAprPct', 6.44]], "Check Morpho's rate", `Try again${none}. `],
    ];
    SCREENS.forEach((file, n) => {
      const there = drawn(file, { rate: 4.9367, apr: 4 }), before = there.saved.length;
      there.buttons.filter((b) => b.says.startsWith('Use')).forEach((b) => b.tap());
      const none = drawn(file, { rate: null, apr: 4 }), failed = drawn(file, { rate: null, apr: 4, error: true });
      expect([there.says, drawn(file, { rate: 4.9367, apr: 6.44 }).says, there.saved, none.says, failed.says], `WINDOW SAID ${file} drawn`).toEqual(expected[n]);
      expect(before, `WINDOW SAID ${file} saved before the tap`).toBe(0);
    });
  });
});

describe('MORPHO_REALIZED_APY — the observed band the faces cite', () => {
  it('is ordered and plausible', () => {
    const b = MORPHO_REALIZED_APY;
    expect(b.p10).toBeLessThan(b.median);
    expect(b.median).toBeLessThan(b.p90);
    expect(b.p90).toBeLessThanOrEqual(b.max);
    expect(b.p10).toBeGreaterThan(0);
    expect(b.max).toBeLessThan(200);          // the IRM's MAX_RATE_AT_TARGET — a sanity ceiling, not a claim
  });

  it('⭐ excludes the market warm-up: p10 sits above the 1.6–3.1% opening months', () => {
    // Oct/Nov 2024 ran at 1.63% and 3.14% on a brand-new market's thin utilization. Folding those in
    // would drag the floor down for a reason that is a property of a NEW MARKET, not of this rate.
    expect(MORPHO_REALIZED_APY.p10).toBeGreaterThan(3.2);
  });

  it('states its own window, so the copy can never imply more history than exists', () => {
    expect(MORPHO_REALIZED_APY.months).toBeGreaterThan(0);
    expect(MORPHO_REALIZED_APY.months).toBeLessThan(48);   // one cycle — if this grows, re-run the query
    expect(MORPHO_REALIZED_APY.since).toMatch(/\w{3} \d{4}/);
  });

  it('⭐ CB_REALIZED_NET_APR is the market band PLUS Coinbase\'s platform fee, on every percentile', () => {
    // The faces quote the net band. Quoting the raw one told the owner the loan was 1.5 points cheaper
    // than it has ever been. Derived, so this can only fail if someone hand-types one of them.
    for (const k of ['p10', 'median', 'p90', 'max'] as const) {
      expect(CB_REALIZED_NET_APR[k]).toBeCloseTo(MORPHO_REALIZED_APY[k] + CB_PLATFORM_FEE_PCT, 10);
      expect(CB_REALIZED_NET_APR[k]).toBeGreaterThan(MORPHO_REALIZED_APY[k]);   // direction, not just delta
    }
    expect(CB_REALIZED_NET_APR.p10).toBeCloseTo(5.6, 10);
    expect(CB_REALIZED_NET_APR.p90).toBeCloseTo(9.0, 10);
    expect(CB_REALIZED_NET_APR.max).toBeCloseTo(11.4, 10);
    // The window is carried through unchanged — a net band over a different period would be a lie.
    expect(CB_REALIZED_NET_APR.months).toBe(MORPHO_REALIZED_APY.months);
    expect(CB_REALIZED_NET_APR.since).toBe(MORPHO_REALIZED_APY.since);
  });
});
