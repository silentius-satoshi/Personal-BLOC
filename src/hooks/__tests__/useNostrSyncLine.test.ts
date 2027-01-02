// Batch 7a (BL105; spec `pbloc-spec-batch-7a-v1`, rule 4) — when the owner's live line is opened, and when it is not: with the app in front only. There is no DOM here: the hook is
// run by hand (reactByHand.ts); the line itself is liveLine.test.ts's.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ store: {} as Record<string, unknown>, line: 'shut', opened: 0, synced: 0 }));
vi.mock('react', async (actual) => (await import('./reactByHand')).byHand(await actual()));
vi.mock('../../store/useStore', () => ({ useStore: Object.assign((pick: (s: unknown) => unknown) => pick(h.store), { getState: () => h.store }) }));
vi.mock('../../lib/nostr/syncNow', () => ({ syncNow: async () => { h.synced++; return true; } }));
vi.mock('../../lib/nostr/liveSync', () => ({ openLiveSync: () => { h.line = 'open'; h.opened++; }, closeLiveSync: () => { h.line = 'shut'; } }));
vi.mock('../../lib/nostr/syncEngine', () => ({ publishViewerSnapshotNow: vi.fn() }));
vi.mock('@nostrify/react', () => ({ useNostr: () => ({ nostr: {} }) }));

import { useNostrSync } from '../useNostrSync';
import { mount } from './reactByHand';

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' }), win = new EventTarget();
let app: ReturnType<typeof mount> | null = null;
const turn = (visibilityState: string) => { page.visibilityState = visibilityState; page.dispatchEvent(new Event('visibilitychange')); };
const says = (what: string) => win.dispatchEvent(new Event(what));
const open = (visibilityState: string, live = true) => {
  app?.unmount(); page.visibilityState = visibilityState;
  Object.assign(h, { line: 'shut', opened: 0, synced: 0, store: { viewerMode: false, nostrPubkey: 'owner', isAuthenticated: true, recordsDirty: false, planDirty: false, prefsDirty: false, pendingViewerRevocations: [], viewerCopiesOwed: false, keyProvenance: null, backupVerifiedAt: null } });
  app = mount(() => useNostrSync({ live }));
};

describe('⭐ THE LINE COMES BACK — the owner\'s, with the app in front only', () => {
  beforeEach(() => { vi.stubGlobal('document', page); vi.stubGlobal('window', win); });
  afterEach(() => { app?.unmount(); app = null; vi.unstubAllGlobals(); });

  it('⭐ THE LINE COMES BACK, PUT AWAY — the network comes back while the app is put away: what is unsent goes, as before, and no line is opened: a line keeps itself up now, and nobody would close that one until the app had been in front and gone again. In front, the same word opens it', () => {
    // Mutation: the listener opens it without a look at the page → red: a hidden window that holds a line, and renews it, for days
    open('visible'); expect(h.line, 'PUT AWAY premise: open in front').toBe('open'); turn('hidden'); expect(h.line, 'PUT AWAY premise: shut').toBe('shut');
    const before = h.synced; says('online'); says('focus'); expect([h.line, h.synced - before], 'PUT AWAY the network is back').toEqual(['shut', 2]);
    turn('visible'); expect(h.line, 'PUT AWAY in front again').toBe('open'); const n = h.opened; says('online'); says('focus'); expect(h.opened - n, 'PUT AWAY in front, the network back, and the window: the line is told each time').toBe(2);
    open('hidden'); says('online'); expect(h.line, 'PUT AWAY opened hidden').toBe('shut'); open('visible', false); says('online'); says('focus'); expect(h.opened, 'PUT AWAY a page that holds no line').toBe(0);
  });
});
