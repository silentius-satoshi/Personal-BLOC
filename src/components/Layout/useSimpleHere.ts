import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useStore } from '../../store/useStore';
import { COMPUTER_MQ, simpleAsDrawn } from './ownerPages';

/**
 * The layout as drawn on this screen (BL67; v1.1 — Claude Code's M1): `simpleHere` is `simpleAsDrawn` over the synced
 * `simpleMode` and the screen (`COMPUTER_MQ`, read, never written); `computer` is the screen. The ONE reader of the synced
 * `simpleMode` in the components: AppShell, Settings → Sharing's preview and Settings → Customization's Monthly Mode all
 * ask here, so a phone's Settings says what the phone draws, never the computer's setting (`ownerHeader.test.ts`'s ONE
 * RULE greps for any other reader).
 */
export function useSimpleHere(): { simpleHere: boolean; computer: boolean } {
  const simpleMode = useStore((s) => s.simpleMode);
  const computer = useMediaQuery(COMPUTER_MQ);
  return { simpleHere: simpleAsDrawn({ simpleMode, computer }), computer };
}
