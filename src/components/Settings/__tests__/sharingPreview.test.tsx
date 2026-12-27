import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * BL51 (BL50 spec §10, its own call) — Settings → Sharing's "Preview as viewer" in full mode. The preview is drawn in
 * Monthly Mode alone (AppShell's Branch J; BL50's C9), so in full mode the button set the flag and showed nothing. Now
 * full mode gets a line in the button's place, saying where the preview opens; Monthly Mode keeps the button. Rendered
 * to static markup over a mocked store (the repo has no DOM harness); a non-local signer, so no roster renders. Each
 * assertion carries its tag.
 */
const mock = vi.hoisted(() => ({
  state: {
    nostrPubkey: '7e'.repeat(32), nostrSigningMethod: 'nip07', simpleMode: true, previousTab: 'living',
    setViewerPreview: () => {}, setActiveTab: () => {},
  } as Record<string, unknown>,
}));
vi.mock('../../../store/useStore', () => ({ useStore: (sel: (s: Record<string, unknown>) => unknown) => sel(mock.state) }));
// v1.1 (Claude Code's M1) — the screen: a computer (from 1024 px) or a phone, as the page reads it (useSimpleHere)
const screen = vi.hoisted(() => ({ computer: true }));
vi.mock('../../../hooks/useMediaQuery', () => ({ useMediaQuery: () => screen.computer }));
const { SharingPage, PREVIEW_IN_MONTHLY_MODE } = await import('../SharingPage');

describe('⭐ Sharing\'s preview', () => {
  it('⭐ PREVIEW BUTTON — in Monthly Mode the button; in full mode, where no preview draws, a line saying where it opens', () => {
    screen.computer = true;
    mock.state.simpleMode = true;
    const simple = renderToStaticMarkup(<SharingPage />);
    expect(simple, 'PREVIEW BUTTON premise: the page').toContain('To choose who can follow your plan');
    expect(simple, 'PREVIEW BUTTON Monthly Mode: the button').toMatch(/<button[^>]*>See what they see<\/button>/);
    expect(simple, 'PREVIEW BUTTON Monthly Mode: no line').not.toContain(PREVIEW_IN_MONTHLY_MODE);
    mock.state.simpleMode = false;
    const full = renderToStaticMarkup(<SharingPage />);
    expect(full, 'PREVIEW BUTTON full mode: no button').not.toContain('See what they see</button>');
    expect(full, 'PREVIEW BUTTON full mode: the line').toContain(`>${PREVIEW_IN_MONTHLY_MODE}<`);
    expect(PREVIEW_IN_MONTHLY_MODE, 'PREVIEW BUTTON the words').toBe('To see what they see, turn on Monthly Mode in Settings → Customization.');
  });

  it('⭐ PREVIEW ON A PHONE — a phone draws Monthly Mode whatever the computer\'s synced setting, so it has the button (v1.1, Claude Code\'s M1)', () => {
    // Mutation: the page back on the synced simpleMode → red: a phone with full mode set on the computer lost the button,
    // and its line sent the owner to a switch that changes the computer
    screen.computer = false;
    mock.state.simpleMode = false;
    const phone = renderToStaticMarkup(<SharingPage />);
    expect(phone, 'PREVIEW ON A PHONE premise: the page').toContain('To choose who can follow your plan');
    expect(phone, 'PREVIEW ON A PHONE the button').toMatch(/<button[^>]*>See what they see<\/button>/);
    expect(phone, 'PREVIEW ON A PHONE no line').not.toContain(PREVIEW_IN_MONTHLY_MODE);
    mock.state.simpleMode = true;
    expect(renderToStaticMarkup(<SharingPage />), 'PREVIEW ON A PHONE with Monthly Mode set too').toMatch(/<button[^>]*>See what they see<\/button>/);
    screen.computer = true;
  });
});
