// Batch 1 (BL96; spec `pbloc-spec-batch-1-v1`, rule 9) — when a viewer's app asks for the owner's copy, and when it stops: at once on coming to the
// front, and again on the owner's own ladder after an ask nobody answered, until one is. There is no DOM here: the hook is run by hand
// (reactByHand.ts), and the ask itself answers from a list (viewerCopy.test.ts tests it).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
  store: { viewerMode: true, viewerWriterPubkey: 'owner', viewerUnanswered: false } as Record<string, unknown>,
  asked: [] as number[], answers: [] as string[], from: 0, line: 'shut', draw: () => {},
}));
vi.mock('react', async (actual) => (await import('./reactByHand')).byHand(await actual()));
vi.mock('../../store/useStore', () => ({ useStore: Object.assign((pick: (s: unknown) => unknown) => pick(h.store), { getState: () => h.store }) }));
vi.mock('../../lib/nostr/viewerSync', () => ({
  openViewerSync: () => { h.line = 'open'; }, closeViewerSync: () => { h.line = 'shut'; },
  fetchViewerSnapshot: async () => {
    h.asked.push((Date.now() - h.from) / 1000);
    const how = h.answers.shift() ?? 'unanswered'; await Promise.resolve();
    if (how !== 'locked') { h.store.viewerUnanswered = how === 'unanswered'; h.draw(); }
    return how;
  },
}));
// (what useNostrSync, whose ladder it is, brings with it)
vi.mock('../../lib/nostr/syncNow', () => ({ syncNow: vi.fn() }));
vi.mock('../../lib/nostr/liveSync', () => ({ openLiveSync: vi.fn(), closeLiveSync: vi.fn() }));
vi.mock('../../lib/nostr/syncEngine', () => ({ publishViewerSnapshotNow: vi.fn() }));
vi.mock('@nostrify/react', () => ({ useNostr: () => ({ nostr: {} }) }));

import { useViewerSync } from '../useViewerSync';
import { mount } from './reactByHand';

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' }), win = new EventTarget();
let app: ReturnType<typeof mount> | null = null;
const set = (patch: Record<string, unknown>) => { Object.assign(h.store, patch); h.draw(); };
const wait = (s: number) => vi.advanceTimersByTimeAsync(s * 1000);
const show = (visibilityState: string) => { page.visibilityState = visibilityState; page.dispatchEvent(new Event('visibilitychange')); };
/** The app opened as a viewer's, its asks answered in turn (nobody, once the list is through); `asked` counts from here. */
const open = async (...answers: string[]) => {
  app?.unmount(); page.visibilityState = 'visible';
  Object.assign(h, { asked: [], answers, from: Date.now(), store: { viewerMode: true, viewerWriterPubkey: 'owner', viewerUnanswered: false } });
  app = mount(() => useViewerSync()); h.draw = app.draw; await wait(0);
};

describe('⭐ ASKS AGAIN — a viewer\'s app, after an ask that nobody answered', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('document', page); vi.stubGlobal('window', win); });
  afterEach(() => { app?.unmount(); app = null; vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('⭐ ASKS AGAIN — 5 s after it, then 10, 20, 40, 60 and each 60 s, hours on too, until an answer of either kind: then no more; and from 5 s again the next time nobody answers', async () => {
    // Mutations: not asked again → red: an installed iPhone app waits until it is closed and opened; at one pace → red; no end to it → red: a removed viewer's phone asks for ever; given up after some → red
    const silence = Array.from({ length: 7 }, () => 'unanswered');
    for (const answer of ['shown', 'none']) {
      await open(...silence, answer); await wait(1200);
      expect(h.asked, `ASKS AGAIN until "${answer}"`).toEqual([0, 5, 15, 35, 75, 135, 195, 255]);
    }
    h.answers = ['unanswered', 'unanswered', 'shown']; h.asked = []; h.from = Date.now(); win.dispatchEvent(new Event('focus')); await wait(600);
    expect(h.asked, 'ASKS AGAIN from the start').toEqual([0, 5, 15]);
    await open('shown'); await wait(600); expect(h.asked, 'ASKS AGAIN only then').toEqual([0]);
    await open(); await wait(3 * 3600); const sofar = h.asked.length; await wait(600); expect(h.asked.length - sofar, 'ASKS AGAIN three hours on').toBe(10);
  });

  it('⭐ ASKS AGAIN, its end — hidden, nothing asks, and the live line is shut; back in front it asks at once; signed out, or no longer a viewer, nothing does; another owner\'s viewer is asked for at once', async () => {
    // Mutations: a hidden app asks → red; the ladder kept after a sign-out → red
    await open(); await wait(6); show('hidden'); const before = h.asked.length; await wait(600);
    expect([before, h.asked.length, h.line], 'ASKS AGAIN hidden').toEqual([2, 2, 'shut']);
    h.answers = ['shown']; show('visible'); await wait(0); expect([h.asked.length, h.line], 'ASKS AGAIN back in front').toEqual([3, 'open']);
    await open(); set({ viewerMode: false }); await wait(600); win.dispatchEvent(new Event('online')); show('visible'); await wait(0);
    expect([h.asked, h.line], 'ASKS AGAIN signed out').toEqual([[0], 'shut']);
    await open('shown', 'shown'); await wait(3); set({ viewerWriterPubkey: 'another' }); await wait(600); expect(h.asked, 'ASKS AGAIN another owner').toEqual([0, 3]);
  });

  it('⭐ ASKS AGAIN, what starts it — back on line, at once, in front only; and the ask of another, the unlock page\'s or Refresh\'s: the app\'s own, with the key still locked, asked nothing, and opened no live line. That is opened with each one it asks by itself', async () => {
    // Mutations: `online` not listened for → red; the ladder begun by the hook's own asks alone → red: unlocked with no signal, the app waits for ever; the live line left shut by the ladder → red
    await open('unanswered', 'shown'); await wait(2); win.dispatchEvent(new Event('online')); await wait(600); expect(h.asked, 'ASKS AGAIN on line').toEqual([0, 2]);
    show('hidden'); win.dispatchEvent(new Event('online')); win.dispatchEvent(new Event('focus')); await wait(1); expect(h.asked.length, 'ASKS AGAIN on line, hidden').toBe(2);
    await open('locked', 'shown'); await wait(20); h.line = 'shut'; set({ viewerUnanswered: true }); await wait(600); expect([h.asked, h.line], 'ASKS AGAIN after another\'s').toEqual([[0, 25], 'open']);
  });
});
