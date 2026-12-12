import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import {
  creditUsedOf, deriveSafetyView, deriveViewerOverall, buildSafeSafety, computeViewerSafety, previewSafeSnapFromPayload,
  type SafetyViewInputs, type SafeSnapshot,
} from '../safetyView';
import { strikeAvailableCredit, computeStrikeLtv } from '../strikeCredit';
import { fmtLtvPct } from '../../utils/format';

/**
 * BL73 — "% used" counts against what Strike lets you borrow now: the balance over min(line, collateral × price × 50%),
 * the limit the "$X of $Y" beside it names — so it moves with the price once the collateral binds, on the Journal's card,
 * the Dashboard's credit gauge (a viewer's too) and the Almanac's credit rows. The owner, 2026-12-10: "i agree with your
 * suggestion for "% used"". v1.1 from Claude Code's plan (R1–R5): a sealed ∞ crosses JSON as null and is read back ∞; a
 * balance with no line is ∞; credit counts in the top line amber at most (the owner's call). Round, invented figures.
 */

const LINES = [0, 3_500, 10_000, 25_000, 30_000, 50_000, 100_000, 250_000];
const COLLS = [0, 0.01, 0.1, 0.5, 1, 2, 5];
const PRICES = [1_000, 20_000, 50_000, 80_000, 100_000, 100_200, 150_000, 300_000];
const DRAWS = [0, 500, 10_000, 15_000, 25_000, 60_000, 300_000];

/** The definition: the balance over the limit `strikeAvailableCredit` names — nothing drawn 0, a zero limit ∞. */
function direct(line: number, coll: number, price: number, drawn: number): number {
  if (!(drawn > 0)) return 0;
  const { limit } = strikeAvailableCredit(line, coll, price, drawn);
  return limit > 0 ? drawn / limit : Number.POSITIVE_INFINITY;
}
const lineShare = (line: number, drawn: number): number => (line > 0 ? drawn / line : 0);

const BASE: SafetyViewInputs = {
  advisorActualBlocBalance: 10_000, creditLine: 30_000, currentBtcHeld: 0.5, btcPrice: 100_000,
  strikeLiquidationLtvPct: 85, hasCbLoan: false, cbLoanBalance: 0, cbAprPct: 0, cbLoanBalanceAsOf: null,
  cbCollateralBtc: 0, cbLtvTriggerPct: 75, cbLiquidationPrice: 0,
};
const sealAt = (inputs: SafetyViewInputs): SafeSnapshot => ({
  safety: buildSafeSafety(deriveSafetyView(inputs), inputs.hasCbLoan),
  thresholds: { strikeLiqLtv: inputs.strikeLiquidationLtvPct / 100, cbLtvTriggerPct: 75, cbLiqFrac: 0.86 },
  btcPriceAtSnapshot: inputs.btcPrice,
  hasCbLoan: inputs.hasCbLoan,
});
/** What a viewer's device holds: the sealed copy after the relay — JSON, where ∞ is written null. */
const overTheWire = (snap: SafeSnapshot): SafeSnapshot => JSON.parse(JSON.stringify(snap)) as SafeSnapshot;

describe('⭐ "% used" against what Strike lets you borrow now (BL73)', () => {
  it('⭐ IDENTITY — the larger of the line\'s share and the LTV over 50% is the balance over the limit, edges and all', () => {
    // Mutation: creditUsedOf returning the line's share alone (today's figure) → red; the guard's ∞ dropped (a balance
    // with no line reading 0) → red
    let lineBinds = 0, collBinds = 0, inf = 0, zero = 0, noLine = 0, worst = 0;
    for (const L of LINES) for (const c of COLLS) for (const p of PRICES) for (const d of DRAWS) {
      const want = direct(L, c, p, d);
      const got = creditUsedOf(lineShare(L, d), computeStrikeLtv(d, c, p));
      if (!Number.isFinite(want) || want === 0) {
        expect(got, `IDENTITY edge L=${L} c=${c} p=${p} d=${d}`).toBe(want);
        if (want === 0) zero++; else inf++;
        if (L === 0 && d > 0) noLine++;
        continue;
      }
      worst = Math.max(worst, Math.abs(got - want) / want);
      if (strikeAvailableCredit(L, c, p, d).binding === 'line') lineBinds++; else collBinds++;
    }
    expect(worst, 'IDENTITY to 1e-12').toBeLessThan(1e-12);
    // non-vacuity: both bindings, both edges and the no-line case reached
    expect(Math.min(lineBinds, collBinds, inf, zero, noLine), 'IDENTITY every case reached').toBeGreaterThan(50);
  });

  it('⭐ VIEWER — a safe viewer, holding the copy as the relay delivers it, reaches the owner\'s figure and tone; so does the preview', () => {
    // The copy goes through JSON first, as the relay delivers it (R1: the v1.0 test sealed in memory, and its collateral
    // set had no 0). Mutations: the safe path's figure not re-priced → red; a sealed ∞ read as 0 → red; the top line's
    // credit cap on one path only → red
    let n = 0, moved = 0, infinite = 0;
    for (const L of [0, 10_000, 30_000, 100_000]) for (const c of [0, 0.1, 0.5, 2]) for (const d of [0, 500, 10_000, 25_000])
      for (const p0 of [20_000, 50_000, 100_000, 150_000]) for (const p1 of [20_000, 50_000, 100_000, 150_000]) {
        const inputs = { ...BASE, creditLine: L, currentBtcHeld: c, advisorActualBlocBalance: d, btcPrice: p0 };
        const sealed = sealAt(inputs);
        const viewer = computeViewerSafety(overTheWire(sealed), p1, inputs);
        const owner = computeViewerSafety(null, p1, { ...inputs, btcPrice: p1 });
        expect(viewer.mode, 'VIEWER premise: the safe path').toBe('safe');
        if (!Number.isFinite(owner.creditUsed) || p1 === p0) {
          expect(viewer.creditUsed, `VIEWER exact (L=${L} c=${c} d=${d} ${p0}→${p1})`).toBe(owner.creditUsed);
        } else {
          expect(Math.abs(viewer.creditUsed - owner.creditUsed) / Math.max(owner.creditUsed, 1e-300), 'VIEWER re-priced').toBeLessThan(1e-12);
        }
        expect([viewer.creditLevel, viewer.strikeLevel, viewer.overall], `VIEWER the tones (L=${L} c=${c} d=${d} ${p0}→${p1})`)
          .toEqual([owner.creditLevel, owner.strikeLevel, owner.overall]);
        if (p1 === p0) {
          const preview = computeViewerSafety(previewSafeSnapFromPayload({ privacyMode: 'safe', ...sealed }), p1, inputs);
          expect([preview.creditUsed, preview.overall], 'VIEWER the preview is the viewer').toEqual([viewer.creditUsed, viewer.overall]);
        }
        if (owner.creditUsed !== computeViewerSafety(null, p0, inputs).creditUsed) moved++;
        if (!Number.isFinite(owner.creditUsed)) infinite++;
        n++;
      }
    expect(moved, 'VIEWER non-vacuity: the figure moved with the price in many cases (246 of 1,024)').toBeGreaterThan(n / 5);
    expect(infinite, 'VIEWER non-vacuity: the ∞ cases (no collateral, no line) reached').toBeGreaterThan(50);
  });

  it('⭐ JSON — a debt with no collateral crosses the wire as null and comes back ∞: red for a safe viewer and the preview, as for the owner', () => {
    // R1 (Claude Code's plan, 2026-12-10): JSON writes ∞ as null, and the viewer read it 0 — "33%, safe" beside the
    // owner's "∞ used", red; its Strike and Coinbase LTV gauges the same, since the safe copy began. Mutation: the
    // scaler's `?? Infinity` dropped → red; the preview built in memory again → red (it shows ∞ where the viewer shows 0)
    const strike = { ...BASE, currentBtcHeld: 0 };
    const cb = { ...BASE, hasCbLoan: true, cbLoanBalance: 50_000, cbCollateralBtc: 0 };
    for (const inputs of [strike, cb]) {
      const sealed = sealAt(inputs);
      const wire = overTheWire(sealed);
      const owner = computeViewerSafety(null, 100_000, inputs);
      const viewer = computeViewerSafety(wire, 100_000, inputs);
      const preview = computeViewerSafety(previewSafeSnapFromPayload({ privacyMode: 'safe', ...sealed }), 100_000, inputs);
      for (const r of [viewer, preview]) {
        expect([r.creditUsed, r.creditLevel], 'JSON the credit').toEqual([owner.creditUsed, owner.creditLevel]);
        expect([r.strikeLtv, r.strikeLevel], 'JSON Strike\'s LTV').toEqual([owner.strikeLtv, owner.strikeLevel]);
        expect([r.cbLtv, r.cbLevel, r.overall], 'JSON Coinbase\'s LTV and the top line').toEqual([owner.cbLtv, owner.cbLevel, owner.overall]);
      }
      expect(owner.overall, 'JSON premise: the owner\'s top line is red').toBe('act');
    }
    expect(overTheWire(sealAt(strike)).safety.strikeLtv, 'JSON premise: the wire carries null for ∞').toBeNull();
    expect(overTheWire(sealAt(cb)).safety.cbLtv, 'JSON premise: …Coinbase\'s too').toBeNull();
    // the preview holds what the wire holds, not the builder's in-memory ∞ ("fidelity ≡ wire payload", ViewerPreview)
    expect(previewSafeSnapFromPayload({ privacyMode: 'safe', ...sealAt(strike) })!.safety.strikeLtv, 'JSON the preview\'s copy is the wire\'s').toBeNull();
  });

  it('⭐ WIRE — the safe copy seals the line\'s share, never the figure: sealed where the collateral binds, viewed where the line does', () => {
    // $10,000 drawn on a $30,000 line, 0.5 ₿. At $40,000 Strike lends $10,000 (all of it drawn: 100%); at $150,000 the
    // whole line (a third). Mutation: buildSafeSafety sealing creditUsed → the viewer keeps 100% at $150,000 → red
    const atLow = { ...BASE, btcPrice: 40_000 };
    const view = deriveSafetyView(atLow);
    expect(view.creditUsed, 'WIRE premise: the collateral binds when sealed').toBeCloseTo(1, 12);
    expect(view.lineUsed, 'WIRE premise: the line\'s share is smaller').toBeCloseTo(1 / 3, 12);
    const safe = buildSafeSafety(view, false);
    expect(safe.capacityUsed, 'WIRE the line\'s share on the wire').toBe(view.lineUsed);
    const seen = computeViewerSafety(overTheWire(sealAt(atLow)), 150_000, atLow);
    expect(seen.creditUsed, 'WIRE viewed where the line binds: the owner\'s third').toBeCloseTo(1 / 3, 12);
    expect(seen.creditLevel).toBe('safe');
    // the block's eleven keys as before — nothing added or renamed (safetyAtSupport.test.ts pins the same)
    expect(Object.keys(safe).sort(), 'WIRE the block\'s keys').toEqual([
      'capacityUsed', 'cbAtSupportLevel', 'cbLevel', 'cbLiqFrac', 'cbLtv', 'cbLtvAtSupport', 'crashLtv', 'creditLevel',
      'overall', 'strikeLevel', 'strikeLtv',
    ]);
  });

  it('⭐ SEALED LEVELS — a viewer reads five fields of the safe block and re-derives every level but the at-support one: the sealed creditLevel and overall, re-based by BL73, are read by nothing', () => {
    // R2 (Claude Code's plan): BL73 seals creditLevel and overall on the new base — kill criterion 1 allows it only
    // because nothing reads them off a copy. Every read of a copy's field, anywhere in the app, is the scaler's.
    // Widened with Macro (BL73's run, its Minor 2): a read is found under ANY name — the copy travels as `snap`,
    // `storeSnap`, `safeSnap` and the store's `viewerSafeSnapshot` — and no copy's block may be unpacked, where a read
    // would pass under another name. The Engine's own facts (`facts.safety`, not a copy) are listed by name.
    // Mutations: the scaler reading the sealed overall → red; a read of it under another name → red; the block
    // destructured, or given a name of its own → red
    const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = `${dir}/${n}`;
      if (statSync(p).isDirectory()) return n === '__tests__' ? [] : files(p);
      return /\.(ts|tsx)$/.test(n) && !/\.(test|spec)\./.test(n) ? [p] : [];
    });
    const text = files('src').map((f) => [f, strip(readFileSync(f, 'utf8'))] as const);
    const reads = text.flatMap(([f, s]) =>
      [...s.matchAll(/([\w$]+)\s*\??!?\.safety!?\??\.(\w+)/g)].map((m) => `${f} ${m[1]}.safety.${m[2]}`));
    expect([...new Set(reads)].sort(), 'SEALED LEVELS every read of a copy\'s field, under any name').toEqual([
      'src/components/Engine/engineScene.ts facts.safety.btcPrice',   // the Engine's own inputs, not a copy
      'src/simulation/safetyView.ts snap.safety.capacityUsed', 'src/simulation/safetyView.ts snap.safety.cbAtSupportLevel',
      'src/simulation/safetyView.ts snap.safety.cbLtv', 'src/simulation/safetyView.ts snap.safety.cbLtvAtSupport',
      'src/simulation/safetyView.ts snap.safety.strikeLtv',
    ]);
    const unpacked = text.flatMap(([f, s]) => [
      ...s.matchAll(/\}\s*=\s*[\w$.?!()[\]]*\.safety\b/g),                          // const { overall } = snap.safety
      ...s.matchAll(/\{[^{}]*\bsafety\b[^{}]*\}\s*=(?![=>])/g),                      // const { safety } = snap
      ...s.matchAll(/\(\s*\{[^{}]*\bsafety\b[^{}]*\}\s*(?::[^()]*)?\)\s*(?:=>|\{)/g),   // ({ safety }) => …
      ...s.matchAll(/=\s*[\w$.?!()[\]]*\.safety\b(?!\s*[.?!]\s*[\w.])/g),               // const block = snap.safety
      ...s.matchAll(/\[\s*['"]safety['"]\s*\]/g),                                       // snap['safety']
    ].map((m) => `${f} ${m[0]}`));
    expect(unpacked, 'SEALED LEVELS no copy\'s block is unpacked, named again or read by a bracket').toEqual([]);
  });

  it('TONE — with the collateral binding, amber from 75% and red from 90% of what you can borrow; the top line takes it amber at most (C1, the owner\'s call)', () => {
    // Mutation: creditLevel banded on the line's share → red (it stays green at a third throughout); the top line's
    // amber cap dropped (credit red → "Action needed" with no liquidation risk) → red
    const at = (price: number) => deriveSafetyView({ ...BASE, btcPrice: price });
    expect(at(60_000).creditLevel).toBe('safe');     // $10,000 of $15,000: 66.7%
    expect(at(50_000).creditLevel).toBe('watch');    // of $12,500: 80%
    expect(at(40_000).creditLevel).toBe('act');      // of $10,000: 100%
    expect(at(40_000).lineUsed, 'TONE premise: the line\'s share is a third — green on the old base').toBeCloseTo(1 / 3, 12);
    expect(at(40_000).strikeLevel, 'TONE premise: Strike\'s LTV, 50%, is green').toBe('safe');
    expect(deriveViewerOverall(at(40_000), false), 'TONE the top line: credit amber at most — "Worth keeping an eye"').toBe('watch');
    expect(computeViewerSafety(overTheWire(sealAt(BASE)), 40_000, BASE).overall, 'TONE …a viewer\'s too, sealed at $100,000').toBe('watch');
    // liquidation risk keeps the red: at $28,000 Strike's LTV is 71.4% (red from 69.7%)
    expect(at(28_000).strikeLevel).toBe('act');
    expect(deriveViewerOverall(at(28_000), false), 'TONE "Action needed" stays for liquidation risk').toBe('act');
  });

  it('THE CARD — "% used" agrees with the "$X of $Y" beside it: ∞ for a debt with no collateral or no line, 0 with nothing drawn', () => {
    for (const price of [100_000, 100_200, 80_000]) {
      const v = deriveSafetyView({ ...BASE, btcPrice: price });
      const cap = strikeAvailableCredit(BASE.creditLine, BASE.currentBtcHeld, price, BASE.advisorActualBlocBalance);
      expect(v.creditUsed, `THE CARD at $${price}`).toBeCloseTo(BASE.advisorActualBlocBalance / cap.limit, 12);
    }
    expect(fmtLtvPct(deriveSafetyView(BASE).creditUsed, 0), 'THE CARD at $100,000: $10,000 of $25,000').toBe('40%');
    const noColl = deriveSafetyView({ ...BASE, currentBtcHeld: 0 });
    expect(noColl.creditUsed).toBe(Number.POSITIVE_INFINITY);
    expect(noColl.creditLevel).toBe('act');
    expect(fmtLtvPct(noColl.creditUsed, 0), 'THE CARD ∞, never "Infinity%"').toBe('∞');
    // R3 (Claude Code's plan): a balance with no line sat at "0% used" beside "$10,000.00 of $0.00"
    const noLine = deriveSafetyView({ ...BASE, creditLine: 0 });
    expect(strikeAvailableCredit(0, BASE.currentBtcHeld, BASE.btcPrice, BASE.advisorActualBlocBalance).limit, 'THE CARD premise: "of $0.00"').toBe(0);
    expect(noLine.creditUsed, 'THE CARD a balance with no line: ∞').toBe(Number.POSITIVE_INFINITY);
    // nothing drawn: 0, with a line or without (C5)
    expect(deriveSafetyView({ ...BASE, advisorActualBlocBalance: 0 }).creditUsed).toBe(0);
    expect(deriveSafetyView({ ...BASE, advisorActualBlocBalance: 0, creditLine: 0 }).creditUsed).toBe(0);
  });

  it('⭐ ONE FIGURE — every screen that shows it reads creditUsed: the card, the gauge, Scenario and Ownership (A10); Scenario\'s price starts at $1,000', () => {
    const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    const card = strip(readFileSync('src/components/SimpleMode/SafetyDashboard.tsx', 'utf8'));
    const home = strip(readFileSync('src/components/Viewer/ViewerHomeView.tsx', 'utf8'));
    const scenario = strip(readFileSync('src/components/Almanac/ScenarioFace.tsx', 'utf8'));
    const ownership = strip(readFileSync('src/components/Almanac/OwnershipFace.tsx', 'utf8'));
    // the Journal's card: the words through the one formatter (∞, never "Infinity%"), the fill from the same figure.
    // Mutation: the text open-coded `(creditUsed * 100).toFixed(0)` → red
    expect(card, 'ONE FIGURE the card\'s words').toContain('`${fmtLtvPct(creditUsed, 0)} used`');
    expect(card, 'ONE FIGURE …never open-coded').not.toMatch(/\* 100\)\.toFixed\(0\)\}% used/);
    expect(card, 'ONE FIGURE the card\'s fill').toMatch(/Math\.min\(100, creditUsed \* 100\)/);
    expect(home, 'ONE FIGURE the Dashboard\'s gauge').toMatch(/label="Strike BLOC credit"\s+pct=\{s\.creditUsed \* 100\}/);
    expect(scenario, 'ONE FIGURE Scenario\'s row').toContain("{ label: 'Credit used', dim: d.creditUsed }");
    // R4 (Claude Code's plan): the price lever went to $0, where `ltvOf` reads no LTV and "Credit used" fell back to the
    // line's share. Mutation: its floor back to 0 → red
    expect(scenario, 'ONE FIGURE Scenario\'s price lever starts at $1,000').toMatch(/key: 'btcPrice',[^}]*min: 1_000 \}/);
    expect(scenario, 'ONE FIGURE …through the lever\'s own floor').toContain('min={l.min ?? 0}');
    // …and as it is typed: the field's `min` binds only when it is left (BL73's run, its Minor 1; `e2e/livePrice.spec.ts`
    // LEVER FLOOR). Mutation: the change written as typed → red
    expect(scenario, 'ONE FIGURE …the what-if takes the floor as it is typed')
      .toContain('onChange={(v) => setOverlay((o) => ({ ...o, [l.key]: Math.max(l.min ?? 0, v) }))}');
    // Ownership: the row's own LTV — its own price, a plan figure. Mutation: the line's share alone (today's) → red
    expect(ownership, 'ONE FIGURE Ownership, through the one rule at the row\'s price')
      .toContain('const creditUsed = creditUsedOf(s.creditLine > 0 ? selRow.strikeBalance / s.creditLine : 0, selRow.strikeLtv);');
  });
});
