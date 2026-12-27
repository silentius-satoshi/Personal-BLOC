import { describe, it, expect, beforeEach } from 'vitest';
import { useStore, type ViewerSlot } from '../useStore';
import { buildSettingsPayload, buildViewerSnapshotPayload } from '../payloads';
import { deriveCbCollateral, deriveStrikeCollateral } from '../../simulation/logUtils';
import { previewSafeSnapFromPayload } from '../../simulation/safetyView';
import { coldMovedByMonth } from '../../lib/ledgerCsv';

const LEVELS = ['safe', 'watch', 'act'];

// A roster slot (Multi-viewer M1). M2: the SNAPSHOT tier is an explicit param to buildViewerSnapshotPayload —
// the slot is present only so the trusted-strip tests can prove the roster is stripped from the settings block.
const trustedSlot: ViewerSlot = { index: 0, pubkeyHex: 'a'.repeat(64), npub: 'npub1exampleviewer', label: "Viewer's iPhone", tier: 'trusted', keyVersion: 1 };

describe('viewer snapshot builders', () => {
  beforeEach(() => {
    // Reset the roster between cases. Raw set — no publish side effects.
    useStore.setState({ viewers: [], nextViewerIndex: 0 } as never);
  });

  it("buildSettingsPayload INCLUDES the owner's viewer roster (the plan backup carries it; the roster itself syncs as plan events)", () => {
    useStore.getState().addViewerSlot({ index: 0, pubkeyHex: 'a'.repeat(64), npub: 'npub1exampleviewer', label: "Viewer's iPhone", tier: 'safe', keyVersion: 1 });
    const payload = buildSettingsPayload(useStore.getState());
    expect('viewers' in payload).toBe(true);
    expect('nextViewerIndex' in payload).toBe(true);
    const roster = payload.viewers as ViewerSlot[];
    expect(roster.length).toBe(1);
    expect(roster[0]).toMatchObject({ index: 0, pubkeyHex: 'a'.repeat(64), npub: 'npub1exampleviewer', label: "Viewer's iPhone", tier: 'safe', keyVersion: 1 });
    // sanity: it also carries real synced settings
    expect('income' in payload).toBe(true);
    expect('advisorMonthStartBalance' in payload).toBe(true);
  });

  // ── Viewer V2 — C-SAFE branch ────────────────────────────────────────────────────────────────────
  it('C-safe payload has EXACTLY the safe keys — NO settings/records/strike/cbCollateralBtc', () => {
    const snap = buildViewerSnapshotPayload(useStore.getState(), 'safe');
    expect(Object.keys(snap).sort()).toEqual(
      ['asOf', 'btcPriceAtSnapshot', 'hasCbLoan', 'privacyMode', 'safety', 'snapshotVersion', 'thresholds'],
    );
    // the absolutes must be absent BY CONSTRUCTION
    expect('settings' in snap).toBe(false);
    expect('records' in snap).toBe(false);
    expect('strike' in snap).toBe(false);
    expect('cbCollateralBtc' in snap).toBe(false);
    expect('strikeCollateralBtc' in snap).toBe(false);   // C-P4 — the Strike scalar is trusted-only
  });

  it('C-safe payload: every leaf is a number / level-string / mode flag — and NO $ absolutes in safety', () => {
    useStore.setState({ hasCbLoan: true } as never);
    const snap = buildViewerSnapshotPayload(useStore.getState(), 'safe');
    expect(snap.snapshotVersion).toBe(2);
    expect(snap.privacyMode).toBe('safe');
    expect(typeof snap.asOf).toBe('number');
    expect(typeof snap.hasCbLoan).toBe('boolean');
    expect(typeof snap.btcPriceAtSnapshot).toBe('number');
    // thresholds — three config ratios
    for (const v of Object.values(snap.thresholds!)) expect(typeof v).toBe('number');
    // safety — ratios + level strings only
    const safety = snap.safety!;
    for (const k of ['capacityUsed', 'strikeLtv', 'crashLtv', 'cbLtv', 'cbLiqFrac'] as const) {
      expect(typeof safety[k]).toBe('number');
    }
    for (const k of ['creditLevel', 'strikeLevel', 'cbLevel', 'cbAtSupportLevel', 'overall'] as const) {
      expect(LEVELS).toContain(safety[k]);
    }
    // Run 4 (D9) — Coinbase's LTV at support: a ratio, or null with no reading (here: the seed's $60,000 on 1.48 ₿ — a ratio is sealed).
    expect(safety.cbLtvAtSupport === null || typeof safety.cbLtvAtSupport === 'number', 'D9 a ratio or none').toBe(true);
    expect(Object.keys(snap.thresholds!).sort(), 'D9 the limit rides the thresholds')
      .toEqual(['cbLimitAtSupport', 'cbLiqFrac', 'cbLtvTriggerPct', 'strikeLiqLtv']);
    // ⚠ the privacy correction — the two $ absolutes from SafetyView must NOT ride the safe block
    expect('accruedBalance' in safety).toBe(false);
    expect('cbLiqPrice' in safety).toBe(false);
  });

  // ── Per-tier build (M2): the tier PARAM selects the branch (not the roster) ─────────────────────────
  it("the tier param drives the branch — 'safe' → safe payload, 'trusted' → trusted payload", () => {
    const s = useStore.getState();
    expect(buildViewerSnapshotPayload(s, 'safe').privacyMode).toBe('safe');
    expect(buildViewerSnapshotPayload(s, 'trusted').privacyMode).toBe('trusted');
  });

  // ── C-TRUSTED (opt-in): today's full payload ──────────────────────────────────────────────────
  it("C-trusted payload STRIPS the owner's viewer roster + relays + backupVerifiedAt from settings", () => {
    useStore.setState({ viewers: [trustedSlot], nextViewerIndex: 1, backupVerifiedAt: 1_700_000_000_000 } as never);   // all present → must be stripped
    const snap = buildViewerSnapshotPayload(useStore.getState(), 'trusted');
    expect(snap.privacyMode).toBe('trusted');
    const snapSettings = snap.settings as Record<string, unknown>;
    expect('viewers' in snapSettings).toBe(false);
    expect('nextViewerIndex' in snapSettings).toBe(false);
    expect('nostrRelays' in snapSettings).toBe(false);
    expect('backupVerifiedAt' in snapSettings).toBe(false);   // R2a-1 — the owner's key-custody state is not the viewer's business
    // but still carries the real settings the viewer needs
    expect('income' in snapSettings).toBe(true);
    useStore.setState({ backupVerifiedAt: null } as never);
  });

  // ⚠ PRIVACY AUDIT — brittle BY DESIGN. The deep-equal test below is only DIFFERENTIAL (it derives its
  // expectation from buildSettingsPayload), so a newly-synced field would silently leak into every trusted
  // viewer's snapshot and still pass. This EXHAUSTIVE key set is the backstop: adding a synced setting must
  // be a conscious decision to expose (add it here) or to strip (add it to the destructure in
  // buildViewerSnapshotPayload). Do not "fix" a failure here by pasting in the new key without deciding.
  it("C-trusted settings has EXACTLY the expected key set — no synced field leaks in unnoticed", () => {
    useStore.setState({ viewers: [trustedSlot], nextViewerIndex: 1, backupVerifiedAt: 1_700_000_000_000 } as never);
    const snap = buildViewerSnapshotPayload(useStore.getState(), 'trusted');
    expect(Object.keys(snap.settings as Record<string, unknown>).sort()).toEqual([
      'advisorActualBlocBalance', 'advisorActualBlocBalanceAsOf', 'advisorActualBtcHeld',
      'advisorMonthStartBalance', 'advisorSkipBlocDraw', 'advisorSkipBtcBuying', 'advisorSkipCbPayment',
      'advisorStartDate', 'blocApr', 'blocMinPaymentDueDay', 'blocMinPaymentSource', 'blocStatementMinimum',
      'btcBuyingUnit', 'cbAprPct', 'cbEmergencyCeilingPct', 'cbLiquidationPrice', 'cbLiquidationPriceAsOf',
      'cbLoanBalance', 'cbLoanBalanceAsOf', 'cbLtvTargetPct', 'cbLtvTriggerPct', 'cbMonthlyPayment',
      'cbPaymentStrategy', 'cbRotateBackPct', 'coldStorageBtc', 'creditLine', 'expenses', 'hasCbLoan',
      'hiddenTabs',
      'income', 'ndpLastPaidDate',
      // BL14 (Batch 1, build 2) — a CONSCIOUS EXPOSE, the owner's G2-A: a trusted viewer's Dashboard draws the goal tile.
      'planGoalNetBtc',
      // The plan of record (Run 1, D9) — a CONSCIOUS EXPOSE: a trusted viewer's faces start from the owner's plan.
      'policyAccumulateBelow', 'policyBearBufferMonths', 'policyCashReserveMonths', 'policyCbStopAtSupportPct',
      'policyPayDownAbove', 'policyStrikeStopAtSupportPct',
      'simpleMode', 'strikeLiquidationLtvPct', 'tabOrder',
      // BL15 (Customization) — a CONSCIOUS EXPOSE (batch spec §2.4): a trusted viewer wears the owner's venue colours.
      // Present only once the owner has chosen (undefined never travels); the safe snapshot never carries it.
      'venueColors',
    ]);
    useStore.setState({ backupVerifiedAt: null } as never);
  });

  it('R2a-1: keyProvenance is device-local — absent from BOTH snapshot tiers and the settings payload', () => {
    useStore.setState({ keyProvenance: 'generated' } as never);
    const s = useStore.getState();
    expect('keyProvenance' in buildSettingsPayload(s)).toBe(false);
    const safe = buildViewerSnapshotPayload(s, 'safe');
    expect('keyProvenance' in safe).toBe(false);
    expect('settings' in safe).toBe(false);   // the safe tier has no settings block at all
    const trusted = buildViewerSnapshotPayload(s, 'trusted');
    expect('keyProvenance' in (trusted.settings as Record<string, unknown>)).toBe(false);
    useStore.setState({ keyProvenance: null } as never);
  });

  it('C-trusted has the Option-B shape: version/mode/asOf + settings + records + strike + cbCollateralBtc (P3) + strikeCollateralBtc (C-P4) + coldStorageBtc + strikeLastDepositISO (Run 2) + coldMovedByMonth (BL48)', () => {
    const snap = buildViewerSnapshotPayload(useStore.getState(), 'trusted');
    // coldStorageBtc is a conscious EXPOSE — the pre-derived LIVE cold total (anchor + journal). The viewer's dayLog
    // is [], so without it a viewer-side derive returns the bare anchor. Same pattern as strikeCollateralBtc (C-P4).
    expect(Object.keys(snap).sort()).toEqual(
      ['asOf', 'cbCollateralBtc', 'coldMovedByMonth', 'coldStorageBtc', 'privacyMode', 'records', 'settings', 'snapshotVersion', 'strike', 'strikeCollateralBtc',
        'strikeLastDepositISO'],   // Run 2 (D9) — the latest logged Strike deposit date: the viewer reads the 60-day hold from it
      // BL48 (V2 A) — coldMovedByMonth: the owner's net ₿ into cold per strategy month (the Ledger's "→ Cold"), pre-derived
    );
    expect(snap.records).toHaveProperty('entries');
    expect(snap.records).toHaveProperty('deletions');
    expect(snap.strike).toHaveProperty('usd');
    expect(snap.strike).toHaveProperty('btcAvail');
    expect(snap.strike).toHaveProperty('rate');
  });

  it('P3 (BUG2): C-trusted snapshot carries cbCollateralBtc derived from dayLog (scalar, not the journal)', () => {
    useStore.setState({
      dayLog: [{ id: 'c1', date: '2026-01-05', ts: 5000, kind: 'cbCollateralReading', cbCollateral: 2.25 }],
      cbCollateralBtc: 0.99,
    } as never);
    const s = useStore.getState();
    const snap = buildViewerSnapshotPayload(s, 'trusted');
    expect(snap.cbCollateralBtc).toBe(deriveCbCollateral(s.dayLog, s.cbCollateralBtc));   // single source — cannot drift
    expect(snap.cbCollateralBtc).toBeCloseTo(2.25);   // newest reading, not the 0.99 cache
  });

  it('C-P4 (BUG2 mirror): C-trusted snapshot carries strikeCollateralBtc derived from dayLog (scalar, not the cache)', () => {
    useStore.setState({
      dayLog: [{ id: 's1', date: '2026-01-05', ts: 5000, kind: 'balanceReading', reading: { strikeBal: 3000, strikeLtv: 0.1, strikeCollateral: 0.83 } }],
      strikeCollateralBtc: 0.11,
    } as never);
    const s = useStore.getState();
    const snap = buildViewerSnapshotPayload(s, 'trusted');
    expect(snap.strikeCollateralBtc).toBe(deriveStrikeCollateral(s.dayLog, s.strikeCollateralBtc));   // single source — cannot drift
    expect(snap.strikeCollateralBtc).toBeCloseTo(0.83);   // the reading's strikeCollateral, not the 0.11 cache
  });

  it('⭐ COLD — BL48 (V2 A): the C-trusted snapshot carries the owner\'s cold moves as the Ledger reads them (one rule); the safe one never', () => {
    useStore.setState({
      advisorStartDate: '2026-10-01',
      dayLog: [
        { id: 'c1', date: '2026-10-08', ts: 1, kind: 'deposit', amount: 0.1, target: 'cold' },
        { id: 'c2', date: '2026-11-03', ts: 2, kind: 'withdraw', amount: 0.04, target: 'cold' },
        { id: 's1', date: '2026-10-09', ts: 3, kind: 'deposit', amount: 0.2, target: 'strike' },   // not a cold move
      ],
    } as never);
    const s = useStore.getState();
    const snap = buildViewerSnapshotPayload(s, 'trusted');
    expect(snap.coldMovedByMonth, 'COLD the one rule').toEqual(coldMovedByMonth(s.dayLog, s.advisorStartDate));
    expect(snap.coldMovedByMonth, 'COLD the months').toEqual({ 1: 0.1, 2: -0.04 });
    expect('coldMovedByMonth' in buildViewerSnapshotPayload(s, 'safe'), 'COLD never safe').toBe(false);
    useStore.setState({ dayLog: [] } as never);
    // BL49 — an owner who logged no cold move sends an empty map, never none: his viewer's column at zero, as his own.
    const none = buildViewerSnapshotPayload(useStore.getState(), 'trusted');
    expect(none.coldMovedByMonth, 'COLD none logged: an empty map, never none (BL49)').toEqual({});
  });

  it("P3: the C-trusted snapshot's records carry entries + deletions but NOT the raw dayLog journal", () => {
    useStore.setState({
      dayLog: [{ id: 'c1', date: '2026-01-05', ts: 5000, kind: 'cbCollateralReading', cbCollateral: 2.25 }],
    } as never);
    const snap = buildViewerSnapshotPayload(useStore.getState(), 'trusted');
    expect(snap.records).toHaveProperty('entries');
    expect(snap.records).toHaveProperty('deletions');
    expect('dayLog' in (snap.records as object)).toBe(false);
  });

  it("C-trusted settings deep-equal buildSettingsPayload minus the viewer roster (and its removed keys) + nostrRelays + backupVerifiedAt + coldStorageBtcAsOf", () => {
    useStore.setState({ viewers: [trustedSlot], nextViewerIndex: 1, removedViewers: ['d'.repeat(64)] } as never);
    const s = useStore.getState();
    // coldStorageBtcAsOf is a conscious STRIP: the viewer receives cold pre-derived (top-level coldStorageBtc), so the
    // anchor's epoch-ms stamp means nothing on a device with no journal.
    const { viewers: _vs, nextViewerIndex: _ni, removedViewers: _rv, nostrRelays: _r, backupVerifiedAt: _bv, coldStorageBtcAsOf: _ca, ...ownerMinusStripped } = buildSettingsPayload(s);
    expect(buildViewerSnapshotPayload(s, 'trusted').settings).toEqual(ownerMinusStripped);
  });

  it('viewer-side fields (Phase 2) are device-local — never in the settings payload', () => {
    useStore.getState().setViewerMode(true);
    useStore.getState().setViewerWriterPubkey('b'.repeat(64));
    useStore.getState().setViewerSecretKey('c'.repeat(64));
    const payload = buildSettingsPayload(useStore.getState());
    expect('viewerMode' in payload).toBe(false);
    expect('viewerWriterPubkey' in payload).toBe(false);
    expect('viewerSecretKey' in payload).toBe(false);
    // reset so other suites see a clean store
    useStore.getState().setViewerMode(false);
    useStore.getState().setViewerWriterPubkey(null);
    useStore.getState().setViewerSecretKey(null);
  });

  it('V3: viewerDisplayName is device-local — absent from BOTH payload builders (settings + snapshot)', () => {
    useStore.getState().setViewerDisplayName('Viewer');
    // owner settings payload
    expect('viewerDisplayName' in buildSettingsPayload(useStore.getState())).toBe(false);
    // C-safe snapshot (no settings block at all)
    const safe = buildViewerSnapshotPayload(useStore.getState(), 'safe');
    expect('settings' in safe).toBe(false);
    expect('viewerDisplayName' in safe).toBe(false);
    // C-trusted snapshot settings
    const trusted = buildViewerSnapshotPayload(useStore.getState(), 'trusted');
    expect('viewerDisplayName' in (trusted.settings as Record<string, unknown>)).toBe(false);
    // reset for other suites
    useStore.getState().setViewerDisplayName(null);
  });

  // Owner "Preview as viewer" — the SafeSnapshot the preview injects can NEVER show more than the wire payload
  // (it IS the safe branch of buildViewerSnapshotPayload). Trusted mode → null (preview uses live-derive).
  it('previewSafeSnapFromPayload: safe payload → SafeSnapshot deep-equals the payload safe fields; trusted → null', () => {
    useStore.setState({ hasCbLoan: true } as never);
    const payload = buildViewerSnapshotPayload(useStore.getState(), 'safe');
    expect(payload.privacyMode).toBe('safe');
    const snap = previewSafeSnapFromPayload(payload);
    expect(snap).toEqual({
      safety: payload.safety,
      thresholds: payload.thresholds,
      btcPriceAtSnapshot: payload.btcPriceAtSnapshot,
      hasCbLoan: payload.hasCbLoan,
    });

    const trustedPayload = buildViewerSnapshotPayload(useStore.getState(), 'trusted');
    expect(previewSafeSnapFromPayload(trustedPayload)).toBeNull();

    useStore.setState({ hasCbLoan: false } as never);
  });

  // Preview-local override fidelity (M2) — even with a REAL trusted roster, forcing 'safe' (ViewerPreview passes
  // the tier explicitly) can never show more than the safe wire payload would.
  it("preview override: forced-'safe' payload (from a trusted-roster store) → SafeSnapshot deep-equals the safe wire fields", () => {
    useStore.setState({ viewers: [trustedSlot], nextViewerIndex: 1, hasCbLoan: true } as never);
    const forcedSafePayload = buildViewerSnapshotPayload(useStore.getState(), 'safe');
    expect(forcedSafePayload.privacyMode).toBe('safe');
    const snap = previewSafeSnapFromPayload(forcedSafePayload);
    expect(snap).toEqual({
      safety: forcedSafePayload.safety,
      thresholds: forcedSafePayload.thresholds,
      btcPriceAtSnapshot: forcedSafePayload.btcPriceAtSnapshot,
      hasCbLoan: forcedSafePayload.hasCbLoan,
    });

    useStore.setState({ viewers: [], hasCbLoan: false } as never);
  });
});
