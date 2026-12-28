import { describe, it, expect, vi, beforeEach } from 'vitest';

// applyViewerEvent is module-internal — we drive it through the exported fetchViewerSnapshot (querySync → applyViewerEvent).
// Mocks mirror sync.test.ts: SimplePool, the @nostrify NSecSigner (its nip44.decrypt returns the snapshot JSON), and the
// store module (getState/setState over a plain object). P3 focus: the viewer RAW-SETS cbCollateralBtc and never injects
// an event into its own dayLog (BUG3), and a revoked snapshot wipes without applying the scalar.

const { mockState, mockPool, decryptImpl } = vi.hoisted(() => ({
  mockState: {} as Record<string, any>,
  mockPool: {
    querySync:     vi.fn(),
    close:         vi.fn(),
    subscribeMany: vi.fn(),
    listConnectionStatus: () => new Map([['wss://r', true]]),   // BL96 — asked through askRelays: this pool makes no socket, and says it is there
  },
  decryptImpl: { fn: vi.fn() as ReturnType<typeof vi.fn> },
}));

vi.mock('nostr-tools/pool', () => ({
  SimplePool: vi.fn(function() { return mockPool; }),
}));

vi.mock('@nostrify/nostrify', () => ({
  NSecSigner: vi.fn(function() { return { nip44: { decrypt: decryptImpl.fn } }; }),
}));

vi.mock('../../../store/useStore', () => ({
  useStore: {
    getState: () => mockState,
    setState: (patch: any) => Object.assign(mockState, typeof patch === 'function' ? patch(mockState) : patch),
  },
}));

import { fetchViewerSnapshot, setUnwrappedViewerKey, getViewerPubkeyHex, openViewerSync, closeViewerSync, applyViewerSnapshot } from '../viewerSync';
import { viewerDTag } from '../publish';

// BL48 (the independent check) — a trusted snapshot applies only with the plan itself: its four figures, its start date
// and its loan flag (`trustedSnapshotOk`). Every trusted fixture here carries this one; the tests' own fields go over it.
const PLAN = { income: 4000, expenses: 3500, creditLine: 10000, blocApr: 13, advisorStartDate: '2026-01-01', hasCbLoan: false };

function resetStore(overrides: Partial<Record<string, any>> = {}) {
  Object.keys(mockState).forEach((k) => delete mockState[k]);
  Object.assign(mockState, {
    viewerMode:          true,
    viewerWriterPubkey:  'o'.repeat(64),
    viewerSecretKey:     null,            // holder populated separately (Phase 3 wrapped key)
    nostrSigningMethod:  'local',
    nostrRelays:         ['wss://r'],
    cbCollateralBtc:     0.5,             // sentinel — proves raw-set overwrites / revoked leaves it
    strikeCollateralBtc: 0.7,             // C-P4 sentinel — same raw-set/fallback/revoked semantics
    coldStorageBtc: 0.9,                  // cold sentinel — the owner's derived live total arrives the same way
    dayLog:              [],
    applyViewerSettings:     vi.fn(),
    setMonthlyLog:       vi.fn(),
    setDeletedMonths:    vi.fn(),
    setStrikeUsdBalance: vi.fn(),
    setStrikeBtcAvailable: vi.fn(),
    setStrikeRate:       vi.fn(),
    setCbCollateralBtc:  vi.fn(),         // MUST stay uncalled — it would emit a cbCollateralReading into the viewer's dayLog
    setViewerDataLoaded: vi.fn(),
    setViewerLastSyncAt: vi.fn(),
    setViewerSafeSnapshot: vi.fn(),       // Viewer V2 — the C-safe transient
    setViewerUnlocked:   vi.fn(),
    setViewerUnanswered: vi.fn(),         // BL96
    clearViewerData:     vi.fn(),
    ...overrides,
  });
}

describe('viewerSync — applyViewerEvent (P3 scalar)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
    setUnwrappedViewerKey(new Uint8Array(32).fill(1));   // VALID scalar → getViewerPubkeyHex (real getPublicKey) works; getViewerSigner builds the mock NSecSigner
    mockPool.close.mockReturnValue(undefined);
    mockPool.querySync.mockResolvedValue([{ content: 'ct', created_at: 1, tags: [] }]);
  });

  it('BUG3: raw-sets cb+strike collateral scalars from the snapshot AND leaves dayLog empty (no spurious readings)', async () => {
    decryptImpl.fn.mockResolvedValue(JSON.stringify({
      settings: PLAN, records: { entries: [], deletions: {} }, strike: null, cbCollateralBtc: 3.33, strikeCollateralBtc: 4.44, coldStorageBtc: 5.55,
    }));

    await fetchViewerSnapshot();

    expect(mockState.cbCollateralBtc).toBeCloseTo(3.33);     // raw set via useStore.setState
    expect(mockState.strikeCollateralBtc).toBeCloseTo(4.44); // C-P4 — raw set in the SAME setState
    expect(mockState.coldStorageBtc).toBeCloseTo(5.55);      // cold — the pre-derived live total, same raw set
    expect(mockState.dayLog).toEqual([]);                    // viewer journal untouched
    expect(mockState.setCbCollateralBtc).not.toHaveBeenCalled();   // NEVER the emitting setter
    expect(mockState.setViewerDataLoaded).toHaveBeenCalledWith(true);
    expect(mockState.clearViewerData).not.toHaveBeenCalled();
  });

  it('a pre-P3/pre-C-P4 snapshot without the scalars leaves the existing values (fallback)', async () => {
    decryptImpl.fn.mockResolvedValue(JSON.stringify({
      settings: PLAN, records: { entries: [], deletions: {} }, strike: null,   // no cbCollateralBtc / strikeCollateralBtc
    }));

    await fetchViewerSnapshot();

    expect(mockState.cbCollateralBtc).toBeCloseTo(0.5);      // unchanged — ?? fallback to the current value
    expect(mockState.strikeCollateralBtc).toBeCloseTo(0.7);  // C-P4 — unchanged fallback
    expect(mockState.coldStorageBtc).toBeCloseTo(0.9);       // cold — a pre-cold-ledger snapshot keeps the existing value
    expect(mockState.setViewerDataLoaded).toHaveBeenCalledWith(true);
  });

  it('⭐ HOLD — Run 2 (D9): a trusted snapshot raw-sets the owner\'s latest Strike deposit date (the hold\'s one fact)', async () => {
    decryptImpl.fn.mockResolvedValue(JSON.stringify({
      settings: PLAN, records: { entries: [], deletions: {} }, strike: null, strikeLastDepositISO: '2026-09-01',
    }));

    await fetchViewerSnapshot();

    expect(mockState.viewerStrikeDepositISO, 'HOLD raw-set').toBe('2026-09-01');
    expect(mockState.dayLog, 'HOLD no journal event on the viewer').toEqual([]);
  });

  it('⭐ HOLD — a pre-Run-2 owner snapshot carries no date: the viewer reads no hold (null), never a stale one', async () => {
    resetStore({ viewerStrikeDepositISO: '2020-01-01' });
    decryptImpl.fn.mockResolvedValue(JSON.stringify({ settings: PLAN, records: { entries: [], deletions: {} }, strike: null }));

    await fetchViewerSnapshot();

    expect(mockState.viewerStrikeDepositISO, 'HOLD pre-Run-2').toBeNull();
  });

  it('a revoked snapshot wipes via clearViewerData and does NOT apply either scalar', async () => {
    decryptImpl.fn.mockResolvedValue(JSON.stringify({
      revoked: true, settings: {}, records: { entries: [], deletions: {} }, strike: null, cbCollateralBtc: 9.99, strikeCollateralBtc: 8.88,
    }));

    await fetchViewerSnapshot();

    expect(mockState.clearViewerData).toHaveBeenCalled();
    expect(mockState.cbCollateralBtc).toBeCloseTo(0.5);      // NOT overwritten — revoked returns before the scalar set
    expect(mockState.strikeCollateralBtc).toBeCloseTo(0.7);  // C-P4 — likewise untouched
    expect(mockState.setViewerDataLoaded).not.toHaveBeenCalled();
  });

  // ── Viewer V2 — mode-aware hydrate ──────────────────────────────────────────────────────────────
  it('⭐ DEMOTE — a C-safe snapshot wipes first (BL48), then stores the safe block — and does NOT applyViewerSettings/records/strike', async () => {
    decryptImpl.fn.mockResolvedValue(JSON.stringify({
      snapshotVersion: 2, privacyMode: 'safe', asOf: 1, hasCbLoan: true,
      btcPriceAtSnapshot: 100_000,
      thresholds: { strikeLiqLtv: 0.85, cbLtvTriggerPct: 75, cbLiqFrac: 0.86 },
      safety: { capacityUsed: 0.7, creditLevel: 'safe', strikeLtv: 0.5, strikeLevel: 'safe', crashLtv: 2.5, cbLtv: 0.5, cbLevel: 'safe', cbLiqFrac: 0.86, overall: 'safe' },
    }));

    await fetchViewerSnapshot();

    expect(mockState.setViewerSafeSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ hasCbLoan: true, btcPriceAtSnapshot: 100_000 }),
    );
    expect(mockState.applyViewerSettings).not.toHaveBeenCalled();   // no absolutes to hydrate in safe mode
    expect(mockState.setMonthlyLog).not.toHaveBeenCalled();
    expect(mockState.setViewerDataLoaded).toHaveBeenCalledWith(true);
    // ⭐ DEMOTE (BL48, V6 A — the downgrade item): a viewer demoted from trusted kept every trusted figure, since this
    // branch cleared nothing. Now it wipes them first — before the safe block, which the wipe would clear too.
    // mutations: no clearViewerData here → red; the clear after setViewerSafeSnapshot → red (the order)
    expect(mockState.clearViewerData, 'DEMOTE the wipe').toHaveBeenCalledTimes(1);
    expect(mockState.clearViewerData.mock.invocationCallOrder[0], 'DEMOTE wipe first')
      .toBeLessThan(mockState.setViewerSafeSnapshot.mock.invocationCallOrder[0]);
    expect(mockState.setViewerSafeSnapshot.mock.invocationCallOrder[0], 'DEMOTE the safe block, then loaded')
      .toBeLessThan(mockState.setViewerDataLoaded.mock.invocationCallOrder[0]);
  });

  it('⭐ COLD — BL48 (V2 A): a trusted snapshot raw-sets the owner\'s month-by-month cold moves, checked on the way in', async () => {
    decryptImpl.fn.mockResolvedValue(JSON.stringify({
      settings: PLAN, records: { entries: [], deletions: {} }, strike: null,
      coldMovedByMonth: { 1: 0.1, 2: -0.05, x: 3, 0: 1, 3: 'junk', 4: null },
    }));

    await fetchViewerSnapshot();

    expect(mockState.viewerColdMovedByMonth, 'COLD raw-set, junk dropped').toEqual({ 1: 0.1, 2: -0.05 });
    expect(mockState.dayLog, 'COLD no journal event on the viewer').toEqual([]);
  });

  it('⭐ COLD — an older owner\'s snapshot carries none: null (no column), never a stale copy', async () => {
    resetStore({ viewerColdMovedByMonth: { 1: 9 } });
    decryptImpl.fn.mockResolvedValue(JSON.stringify({ settings: PLAN, records: { entries: [], deletions: {} }, strike: null }));

    await fetchViewerSnapshot();

    expect(mockState.viewerColdMovedByMonth, 'COLD older snapshot').toBeNull();
  });

  it('⭐ OWNER — the exported apply is a no-op off viewerMode: an owner device never takes a viewer snapshot over its plan', () => {
    resetStore({ viewerMode: false });
    applyViewerSnapshot({ privacyMode: 'safe', safety: {} as never, thresholds: {} as never, btcPriceAtSnapshot: 1 });
    applyViewerSnapshot({ privacyMode: 'trusted', settings: { income: 1 } });
    applyViewerSnapshot({ revoked: true });
    for (const k of ['clearViewerData', 'setViewerSafeSnapshot', 'applyViewerSettings', 'setMonthlyLog', 'setViewerDataLoaded']) {
      expect(mockState[k], `OWNER ${k}`).not.toHaveBeenCalled();
    }
  });

  it('S4 — trusted entries land VERBATIM: btcHeld is the owner\'s recorded value, never recomputed off the baseline', async () => {
    // ⚠ SYNTHETIC figures. The old viewer path rebuilt btcHeld as advisorActualBtcHeld + Σ btcBought (5 + 0.2 = 5.2).
    // Mutation: restore that recompute in applyViewerEvent → month 1 reads 5.2 → red.
    const base = { date: '2026-01-01', income: 0, paydown: 0, strikeBal: 0, strikeLtv: 0, loggedAt: 1, expensesActual: 0 };
    decryptImpl.fn.mockResolvedValue(JSON.stringify({
      settings: { ...PLAN, advisorActualBtcHeld: 5 },
      records: { entries: [{ ...base, month: 1, btcBought: 0.2, btcHeld: 0.3 }, { ...base, month: 2, btcBought: 0.1 }], deletions: {} },
      strike: null,
    }));

    await fetchViewerSnapshot();

    const applied = mockState.setMonthlyLog.mock.calls[0][0];
    expect(applied[0].btcHeld).toBe(0.3);
    expect('btcHeld' in applied[1]).toBe(false);   // an unrecorded month stays unrecorded on the viewer too
  });

  it('C-trusted snapshot hydrates the full store and clears the safe snapshot', async () => {
    decryptImpl.fn.mockResolvedValue(JSON.stringify({
      snapshotVersion: 2, privacyMode: 'trusted',
      settings: { ...PLAN, income: 5000 }, records: { entries: [], deletions: {} }, strike: null, cbCollateralBtc: 1.1,
    }));

    await fetchViewerSnapshot();

    expect(mockState.setViewerSafeSnapshot).toHaveBeenCalledWith(null);
    expect(mockState.applyViewerSettings).toHaveBeenCalled();
    expect(mockState.setViewerDataLoaded).toHaveBeenCalledWith(true);
  });

  it('ignores an older live snapshot that finishes decrypting after a newer one', async () => {
    let onEvent: ((event: any) => void) | null = null;
    let resolveOld!: (value: string) => void;
    const oldDecrypt = new Promise<string>((resolve) => { resolveOld = resolve; });
    mockPool.subscribeMany.mockImplementation((_relays: unknown, _filter: unknown, opts: { onevent: (event: any) => void }) => {
      onEvent = opts.onevent;
      return { close: vi.fn() };
    });
    decryptImpl.fn.mockImplementation((_pk: string, content: string) => content === 'old'
      ? oldDecrypt
      : Promise.resolve(JSON.stringify({
        snapshotVersion: 2, privacyMode: 'trusted', settings: { ...PLAN, income: 5000 },
        records: { entries: [], deletions: {} }, strike: null,
      })));

    openViewerSync();
    onEvent!({ content: 'old', created_at: 1 });
    onEvent!({ content: 'new', created_at: 2 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    resolveOld(JSON.stringify({
      snapshotVersion: 2, privacyMode: 'trusted', settings: { ...PLAN, income: 4000 },
      records: { entries: [], deletions: {} }, strike: null,
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockState.applyViewerSettings).toHaveBeenCalledTimes(1);
    expect(mockState.applyViewerSettings).toHaveBeenCalledWith(expect.objectContaining({ income: 5000 }));
    closeViewerSync();
  });

  it('⭐ BOTH CHECKS — BL96: once a copy has been opened, or found it can\'t be, the order and whose copy it is are looked at again: an older one isn\'t applied by then and wipes nothing, and nothing is applied or wiped for the person who was here before', async () => {
    // Mutations: no second look at the order once it is open → red: an old copy over the newer one; none when it can't be → red: it wipes the newer one; none at whose copy it is → red: another person's figures, or theirs wiped
    let onEvent!: (event: any) => void;
    const opens: Record<string, { ok: (text: string) => void; no: (e: Error) => void }> = {}, settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    mockPool.subscribeMany.mockImplementation((_relays: unknown, _filter: unknown, opts: { onevent: (event: any) => void }) => { onEvent = opts.onevent; return { close: vi.fn() }; });
    decryptImpl.fn.mockImplementation((_pk: string, content: string) => new Promise<string>((ok, no) => { opens[content] = { ok, no }; }));
    const plan = JSON.stringify({ snapshotVersion: 2, privacyMode: 'trusted', settings: PLAN, records: { entries: [], deletions: {} }, strike: null });
    openViewerSync();
    onEvent({ id: 'a', content: 'older', created_at: 1 }); onEvent({ id: 'e', content: 'old', created_at: 1 }); onEvent({ id: 'b', content: 'newer', created_at: 2 });
    opens.newer.ok(plan); await settle(); opens.old.ok(plan); opens.older.no(new Error('invalid MAC')); await settle();
    expect([mockState.applyViewerSettings.mock.calls.length, mockState.clearViewerData.mock.calls.length], 'BOTH CHECKS the order').toEqual([1, 0]);
    onEvent({ id: 'c', content: 'theirs', created_at: 3 }); onEvent({ id: 'd', content: 'sealed', created_at: 4 });
    mockState.viewerWriterPubkey = 'p'.repeat(64);   // another owner's viewer, by the time they are open
    opens.theirs.ok(plan); opens.sealed.no(new Error('invalid MAC')); await settle();
    expect([mockState.applyViewerSettings.mock.calls.length, mockState.clearViewerData.mock.calls.length], 'BOTH CHECKS whose copy').toEqual([1, 0]);
    closeViewerSync();
  });
});

describe('viewerSync — M2 per-viewer d-tag filter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
    setUnwrappedViewerKey(new Uint8Array(32).fill(1));   // valid scalar → real getPublicKey
    mockPool.close.mockReturnValue(undefined);
    mockPool.querySync.mockResolvedValue([]);   // no events → fetch returns after querySync; the filter is still recorded
  });

  it("fetchViewerSnapshot queries with authors=[writer] and #d = viewerDTag(the viewer's OWN pubkey)", async () => {
    await fetchViewerSnapshot();
    expect(mockPool.querySync).toHaveBeenCalledTimes(1);
    const filterArg = mockPool.querySync.mock.calls[0][1] as Record<string, unknown>;
    const myHex = getViewerPubkeyHex()!;   // the viewer's own pubkey (from the in-memory holder)
    expect(filterArg['#d']).toEqual([viewerDTag(myHex)]);
    expect(filterArg.authors).toEqual(['o'.repeat(64)]);   // the writer (owner) pubkey — authors, NOT the d-tag
    expect(filterArg.kinds).toEqual([30078]);
  });

  it('viewerDTag is v2 + per-pubkey — two pubkeys yield two DISTINCT d-tags', () => {
    expect(viewerDTag('abc')).toBe('personal-bloc:viewer:v2:abc');
    expect(viewerDTag('aaa')).not.toBe(viewerDTag('bbb'));
  });
});
