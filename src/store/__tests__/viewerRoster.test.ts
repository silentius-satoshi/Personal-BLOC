import { describe, it, expect, beforeEach } from 'vitest';
import { useStore, migrateState, type ViewerSlot } from '../useStore';
import { foldPlanEvents } from '../../lib/planEvents/fold';

// Multi-viewer M1 — the roster (viewers + nextViewerIndex) replaces the 5 single-viewer scalars.
// Migration v21 is CLEAN-CUT (no back-compat): the old scalars are DROPPED, the roster starts empty.

describe('migrateState v21 — roster replaces the single-viewer scalars', () => {
  it('a v20 blob WITH the old scalars → they are dropped, roster empty', () => {
    const out: any = migrateState({
      monthlyLog: [],
      viewerNpub: 'npub1old', viewerPubkey: 'a'.repeat(64), viewerLabel: 'Viewer',
      viewerPrivacyTrusted: true, viewerKeyVersion: 3,
    });
    expect(out.viewers).toEqual([]);
    expect(out.nextViewerIndex).toBe(0);
    // the old scalars must NOT leak through ...rest
    expect('viewerNpub' in out).toBe(false);
    expect('viewerPubkey' in out).toBe(false);
    expect('viewerLabel' in out).toBe(false);
    expect('viewerPrivacyTrusted' in out).toBe(false);
    expect('viewerKeyVersion' in out).toBe(false);
  });

  it('a blob WITHOUT the old scalars → same empty roster', () => {
    const out: any = migrateState({ monthlyLog: [] });
    expect(out.viewers).toEqual([]);
    expect(out.nextViewerIndex).toBe(0);
  });
});

describe('roster setters', () => {
  beforeEach(() => { useStore.setState({ viewers: [], nextViewerIndex: 0, removedViewers: [], pendingViewerRevocations: [], planEvents: [] } as never); });

  const slot = (label: string, index: number): ViewerSlot =>
    ({ index, pubkeyHex: label.repeat(1).padEnd(64, '0'), npub: `npub1${label}`, label, tier: 'safe', keyVersion: 1 });

  it('⭐ THE NUMBER IT IS GIVEN — a viewer is added with the number their key was made with, and nothing is counted up beside the list', () => {
    // Mutation: a number of the store's own → red (it would no longer be the one the key was made with)
    const far = 4_321_987_654_321_098;   // one of 2^52, as the page draws them
    useStore.getState().addViewerSlot(slot('a', far)); useStore.getState().addViewerSlot(slot('b', 7));
    useStore.getState().removeViewerSlot(7); useStore.getState().addViewerSlot(slot('c', 12));
    expect(useStore.getState().viewers.map((v) => [v.label, v.index]), 'THE NUMBER IT IS GIVEN').toEqual([['a', far], ['c', 12]]);
    expect([useStore.getState().nextViewerIndex, useStore.getState().planEvents.some((e) => e.field === 'nextViewerIndex')], 'THE NUMBER IT IS GIVEN no count').toEqual([0, false]);
    expect(JSON.parse(JSON.stringify(foldPlanEvents(useStore.getState().planEvents).viewers))[0].index, 'THE NUMBER IT IS GIVEN whole, through the log').toBe(far);
  });

  it('updateViewerSlot merges a patch by index', () => {
    useStore.getState().addViewerSlot(slot('a', 0));   // tier safe, keyVersion 1
    useStore.getState().updateViewerSlot(0, { tier: 'trusted', keyVersion: 2 });
    const s0 = useStore.getState().viewers[0];
    expect(s0.tier).toBe('trusted');
    expect(s0.keyVersion).toBe(2);
    expect(s0.label).toBe('a');   // untouched fields preserved
  });

  it('⭐ ENDED FOR GOOD — removing a viewer, or giving one a new key, puts the old key among those never used again, a viewer removed with their number too, in the same emit; a change of tier does not', () => {
    // Mutations: the removal without the key, or the number → red; the rotation without the key → red; either's tombstone not queued → red
    const at = (field: string) => useStore.getState().planEvents.filter((e) => e.field === field).pop()!.ts;
    useStore.getState().addViewerSlot(slot('a', 0)); useStore.getState().addViewerSlot(slot('b', 1));
    useStore.getState().updateViewerSlot(0, { tier: 'trusted' });
    expect(useStore.getState().removedViewers, 'ENDED FOR GOOD a tier ends no key').toEqual([]);
    useStore.getState().updateViewerSlot(1, { pubkeyHex: 'f'.repeat(64), npub: 'npub1f', keyVersion: 2 });
    expect(useStore.getState().removedViewers, 'ENDED FOR GOOD rotated: the old key').toEqual([slot('b', 1).pubkeyHex]);
    expect(at('removedViewers'), 'ENDED FOR GOOD one emit (rotate)').toBe(at('viewers'));
    useStore.getState().removeViewerSlot(0);
    expect(useStore.getState().removedViewers, 'ENDED FOR GOOD removed: the key, and the number').toEqual(['0', slot('a', 0).pubkeyHex, slot('b', 1).pubkeyHex]);
    expect(at('removedViewers'), 'ENDED FOR GOOD one emit (remove)').toBe(at('viewers'));
    expect(useStore.getState().viewers.map((v) => v.pubkeyHex), 'ENDED FOR GOOD the list').toEqual(['f'.repeat(64)]);
    expect(useStore.getState().pendingViewerRevocations, 'ENDED FOR GOOD each is told so').toEqual([slot('b', 1).pubkeyHex, slot('a', 0).pubkeyHex]);
    // The plan log says what the screen shows (a reload, another device).
    expect(foldPlanEvents(useStore.getState().planEvents), 'ENDED FOR GOOD the log').toMatchObject({ viewers: useStore.getState().viewers, removedViewers: useStore.getState().removedViewers });
  });

  it('⭐ ALREADY GONE — a change to a viewer that is no longer in the list (removed on another device) writes nothing', () => {
    // Mutation: either guard out → red: the list is said again, as this device's newest word
    useStore.getState().addViewerSlot(slot('a', 0));
    const log = useStore.getState().planEvents;
    useStore.getState().updateViewerSlot(7, { tier: 'trusted' }); useStore.getState().removeViewerSlot(7);
    expect(useStore.getState().planEvents, 'ALREADY GONE').toBe(log);
  });
});

describe('the roster on the plan channel (4e — the hydrateSettings skip-guard retired)', () => {
  const incoming: ViewerSlot[] = [{ index: 5, pubkeyHex: 'b'.repeat(64), npub: 'npub1b', label: 'Sis', tier: 'trusted', keyVersion: 2 }];

  it('a folded roster pair applies (replace-on-fold) — viewers and nextViewerIndex together', () => {
    useStore.setState({ viewers: [], nextViewerIndex: 0 } as never);
    useStore.getState().applyPlanFold({ viewers: incoming, nextViewerIndex: 6 });
    expect(useStore.getState().viewers).toEqual(incoming);
    expect(useStore.getState().nextViewerIndex).toBe(6);
  });

  it('a fold without the roster leaves a populated local roster alone (absent = not set, §6)', () => {
    useStore.setState({ viewers: incoming, nextViewerIndex: 6 } as never);
    useStore.getState().applyPlanFold({ income: 1234 });
    expect(useStore.getState().viewers).toEqual(incoming);
    expect(useStore.getState().nextViewerIndex).toBe(6);
  });
});
