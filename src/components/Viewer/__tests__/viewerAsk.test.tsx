// Batch 1 (BL96; spec `pbloc-spec-batch-1-v1`, rules 10 and 11) — the two screens that say how an ask for the owner's copy ended: the waiting page, and
// Refresh in a viewer's Settings. The waiting page is drawn as it is; Refresh's row is tapped by hand (no DOM here), with an ask that answers as told.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const h = vi.hoisted(() => ({ store: {} as Record<string, unknown>, ends: null as string | null, kept: null as unknown[] | null, at: 0 }));
vi.mock('react', async (actual) => {
  const react = await actual<typeof import('react')>();
  return { ...react, useState: (first: unknown) => {   // while `kept` is there a component is called by hand, and what it keeps is kept here
    if (!h.kept) return react.useState(first);
    const kept = h.kept, i = h.at++; if (!(i in kept)) kept[i] = first;
    return [kept[i], (v: unknown) => { kept[i] = v; }];
  } };
});
vi.mock('../../../store/useStore', () => ({ useStore: Object.assign((pick: (s: unknown) => unknown) => pick(h.store), { getState: () => h.store }) }));
vi.mock('../../../lib/nostr/viewerSync', () => ({
  getViewerNpub: () => null, resetViewerSession: vi.fn(),
  fetchViewerSnapshot: async () => { h.store.viewerUnanswered = h.ends === 'unanswered'; return h.ends; },
}));

import { ViewerWaitingGate } from '../../Auth/ViewerWaitingGate';
import { ViewerSettings } from '../../Settings/ViewerSettings';

type El = ReactElement<{ children?: unknown; onClick?: () => void; disabled?: boolean; className?: string }>;
const text = (n: unknown): string => (Array.isArray(n) ? n.map(text).join('') : isValidElement(n) ? text((n as El).props.children) : typeof n === 'string' || typeof n === 'number' ? String(n) : '');
const elements = (n: unknown): El[] => (Array.isArray(n) ? n.flatMap(elements) : isValidElement(n) ? [n as El, ...elements((n as El).props.children)] : []);

describe('⭐ the two screens that say how an ask ended', () => {
  beforeEach(() => { h.store = { viewerUnanswered: false, viewerLastSyncAt: 1, viewerDisplayName: null, almanacLiveEnabled: false }; h.kept = null; });

  it('⭐ WAITING SAYS WHY — after an ask nobody answered the waiting page says the relays can\'t be reached, that it opens by itself, and not a word of a new token; otherwise what it said before. The reset button is there either way, and works', () => {
    // Mutations: the old words kept → red: told to ask the owner for a new token, with nothing wrong; the button gone, or dead while nobody answers → red: a removed viewer is shut in
    const page = () => renderToStaticMarkup(<ViewerWaitingGate onReset={() => {}} />).replace(/&#x27;/g, "'");
    const answered = page(); h.store.viewerUnanswered = true; const unanswered = page();
    expect(unanswered, 'WAITING SAYS WHY').toContain("Can't reach the relays. Check your connection; this opens by itself.");
    expect([/token|rotated|Ask the owner/i.test(unanswered), /Reset viewing key/.test(unanswered)], 'WAITING SAYS WHY no token, the way out').toEqual([false, true]);
    expect([/new handoff token/.test(answered), /reach the relays/.test(answered), /Reset viewing key/.test(answered)], 'WAITING SAYS WHY answered').toEqual([true, false, true]);
    const taps = [true, false].map((silence) => { h.store.viewerUnanswered = silence; let reset = 0; const button = elements(ViewerWaitingGate({ onReset: () => { reset++; } })).find((e) => e.type === 'button')!; button.props.onClick?.(); return [!!button.props.disabled, reset]; });
    expect(taps, 'WAITING SAYS WHY the way out works').toEqual([[false, 1], [false, 1]]);
  });

  it('⭐ REFRESH IS TRUE, its button — "Couldn\'t reach the relays" after an ask nobody answered, and after no other: nothing newer, nothing there and nobody to ask are not errors; and it goes once the relays are heard again', async () => {
    // Mutation: the old test, "nothing arrived" → red: an error with every relay answering
    const page = () => { h.at = 0; return ViewerSettings(); }, says = () => /Couldn't reach the relays/.test(text(page()));
    const refresh = async (ends: string | null) => { h.ends = ends; elements(page()).find((e) => e.props.onClick && /^Refresh now/.test(text(e)))!.props.onClick!(); await new Promise((r) => setTimeout(r, 0)); return says(); };
    h.kept = [];
    expect([says(), await refresh('shown'), await refresh('unanswered'), await refresh('none'), await refresh(null)], 'REFRESH IS TRUE its button').toEqual([false, false, true, false, false]);
    await refresh('unanswered'); h.store.viewerUnanswered = false; expect(says(), 'REFRESH IS TRUE heard again').toBe(false);
  });

  it('⭐ NOT "CONNECTED" — while nobody answers, Settings\' Sync status says the relays can\'t be reached, and its dot isn\'t green, though the copy on the screen came a moment ago: a silence keeps the copy now, and its time with it. Answered, it says what it said before', () => {
    // Mutations: the row left as it was → red: "Connected · just now" in airplane mode, above "Couldn't reach the relays"; its dot left green → red
    const status = (silence: boolean, last: number | null) => {
      h.kept = []; h.at = 0; h.store.viewerUnanswered = silence; h.store.viewerLastSyncAt = last;
      const row = elements(ViewerSettings()).find((e) => /^Sync status/.test(text(e)))!; return [text(row).slice('Sync status'.length), elements(row).flatMap((e) => /dot(?:On|Warn)/.exec(e.props.className ?? '') ?? [])];
    };
    const now = Date.now(), unreached = ["Can't reach the relays", ['dotWarn']];
    expect([status(true, now), status(true, null), status(false, now), status(false, now - 3600_000), status(false, null)], 'NOT "CONNECTED"').toEqual([unreached, unreached, ['Connected · just now', ['dotOn']], ['Connected · 1h ago', ['dotWarn']], ['Waiting for data…', ['dotWarn']]]);
  });
});
