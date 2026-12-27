import { useState, useRef, useEffect, type ReactNode } from 'react';
import { useNostr } from '@nostrify/react';
import { nip19, getPublicKey } from 'nostr-tools';
import { cryptoClient } from '../../lib/crypto/cryptoClient';
import { useStore, type ViewerSlot } from '../../store/useStore';
import { changeSharing, newPassphrase, newViewerNumber } from '../../lib/nostr/sharingChange';
import { unwrapSecretKey } from '../../lib/nostr/keyVault';
import { deriveViewerKeyFromNsec } from '../../lib/nostr/viewerKey';
import { buildHandoffToken } from '../../lib/nostr/handoffToken';
import { Toggle } from '../ui/Toggle';
import { PassphraseInput } from '../ui/PassphraseInput';
import styles from './SharingPage.module.css';
import { useSimpleHere } from '../Layout/useSimpleHere';
import { TIER_SEES } from '../Layout/viewerAccess';

/** BL51 (BL50 §10) — in full mode, in the button's place: the preview is drawn in Monthly Mode (simple mode) alone. */
export const PREVIEW_IN_MONTHLY_MODE = 'To see what they see, turn on Monthly Mode in Settings → Customization.';

/**
 * Sharing subpage (Viewer M3; simplified in the sharing piece's v1.2, on the owner's word) — who can follow the owner's plan. Owner-only
 * (SettingsMain gates it `!viewerMode`). ONE thing at a time: the people (a tap opens one: what they see, a new token, remove), or the
 * form for a new person or a new token, or the token itself. LOCAL-SIGNER-ONLY but for the preview: every change needs the raw owner key,
 * and the owner MINTS every viewer key (there is no viewer-supplied-npub path — that model died at Handoff v4; the token carries the
 * owner's npub, so there is no share code to hand out either).
 */
export function SharingPage() {
  const nostrPubkey        = useStore((s) => s.nostrPubkey);
  const nostrSigningMethod = useStore((s) => s.nostrSigningMethod);
  // Preview-as-viewer trigger (relocated here from the journal headers) — sets the transient flag AND
  // leaves Settings so AppShell's branch J renders the (unchanged) ViewerPreview overlay.
  const setViewerPreview = useStore((s) => s.setViewerPreview);
  // BL51 (BL50 §10) — the preview is drawn in Monthly Mode alone: as drawn HERE (v1.1, Claude Code's M1) — a phone draws
  // it whatever the computer's synced setting, so a phone always has the button
  const { simpleHere } = useSimpleHere();
  const setActiveTab     = useStore((s) => s.setActiveTab);
  const previousTab      = useStore((s) => s.previousTab);

  if (!nostrPubkey) return <p className={styles.lead}>Sign in first, then you can share your plan.</p>;

  // The overlay carries its own toggle between the two tiers, under the same words.
  const preview = simpleHere ? (
    <button type="button" className={styles.link} onClick={() => { setViewerPreview(true); setActiveTab(previousTab); }}>See what they see</button>
  ) : (
    // BL51 (BL50 §10) — full mode draws no preview (BL50, C9): the button would set the flag and show nothing.
    <p className={styles.hint}>{PREVIEW_IN_MONTHLY_MODE}</p>
  );

  return nostrSigningMethod === 'local' ? <ViewerRoster preview={preview} /> : (
    <div className={styles.page}>
      <p className={styles.lead}>To choose who can follow your plan, use a device where you sign in with Face ID or a PIN.</p>
      {preview}
    </div>
  );
}

const TOKEN_STAYS_MS = 10 * 60_000;   // long enough to send it, and to read the passphrase out on a call

/** Sharing (BL74, call 3) — what a change that was not made, or not sent, says: true whatever the reason. */
export const NOT_CHANGED = 'Your sharing list couldn’t be synced, so nothing was changed. Check your connection and try again.';
export const NOT_SENT = 'Changed on this device, but not sent yet. It goes out with the next sync.';

/**
 * Viewer roster (M3) — LOCAL-SIGNER-ONLY (the raw owner sk is reachable only via the Face-ID/PIN unwrap; nip07/nip46 never expose it, so
 * the parent hides this). Both ADD and ROTATE ("New token") share ONE form and ONE derive engine (unwrap → deriveViewerKeyFromNsec →
 * a HANDOFF TOKEN, gone after 10 minutes, or with the page). A new person is asked for by name alone: the app makes up the passphrase,
 * and what they see starts at "safe" — dollar amounts are switched on, on purpose, on their card.
 * EVERY change goes through changeSharing (BL74, call 3): the relays are read first, the change is made on the merged
 * list and sent at once; where they can't be read nothing is changed, and the page says so.
 * `form` is what is asked for, and for whom: it stays until the token is made or the owner cancels, so a try that failed (a mistyped PIN, no
 * connection) is tried again as what it was. No replace-guard: ADD always uses a fresh number (nothing to overwrite), and a new token
 * says on its form that the old one ends (the only intentional overwrite).
 * ⚠ Never logs key material; keys zeroed after encode. Mirrors RevealRecoveryKey's unwrap/reveal pattern.
 */
function ViewerRoster({ preview }: { preview: ReactNode }) {
  const { nostr } = useNostr();
  const wrapMeta         = useStore((s) => s.writerKeyWrapMeta);
  const viewers          = useStore((s) => s.viewers);
  const addViewerSlot    = useStore((s) => s.addViewerSlot);
  const updateViewerSlot = useStore((s) => s.updateViewerSlot);
  const removeViewerSlot = useStore((s) => s.removeViewerSlot);
  const isPin = wrapMeta?.scheme === 'pin';

  const [openIndex, setOpenIndex] = useState<number | null>(null);   // whose card is open
  const [removing, setRemoving]   = useState(false);                 // … and asks "Remove them?"
  const [form, setForm]           = useState<{ rotate: number | null; who: string } | null>(null);   // null ⇒ the list; `rotate` null ⇒ a new person, else whose new token (and their name, should they be removed meanwhile)
  const [name, setName]           = useState('');
  const [pin, setPin]             = useState('');
  const [ready, setReady]         = useState<{ token: string; name: string; pass: string } | null>(null);   // the token, shown once — locked by the passphrase beside it
  const [copied, setCopied]       = useState(false);
  const [busy, setBusy]           = useState(false);
  const [error, setError]         = useState<string | null>(null);   // on the form
  const [note, setNote]           = useState<string | null>(null);   // under the list: what a change came to
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => { if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; } };
  const left = useRef(false);   // the page was left: a token could no longer be shown
  useEffect(() => { left.current = false; return () => { left.current = true; clearTimer(); }; }, []);   // unmount (leaving the page) discards the token

  const openForm = (rotate: number | null) => { setForm({ rotate, who: viewers.find((v) => v.index === rotate)?.label || 'Viewer' }); setError(null); setNote(null); };
  const closeForm = () => { setForm(null); setName(''); setPin(''); setError(null); };
  const hideToken = () => { clearTimer(); setReady(null); setCopied(false); };

  // Each view opens at its own title, and what a tap came to is said where it can be seen, however long the list.
  const titleRef = useRef<HTMLHeadingElement>(null), saidRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { titleRef.current?.scrollIntoView({ block: 'nearest' }); }, [form, ready]);
  useEffect(() => { saidRef.current?.scrollIntoView({ block: 'nearest' }); }, [form, ready, error, note]);

  // A change to someone already there. `change` runs on the list as the relays have it; once sent, each viewer's copy follows. (`stands`: it is
  // as it was tapped, and not as another device has set it since.)
  const changeRow = async (change: () => void, stands = () => true) => {
    setBusy(true);
    setNote(null);
    setRemoving(false);
    try {
      const made = await changeSharing(nostr, change);
      if (made === 'not-synced') setNote(NOT_CHANGED);
      else if (!stands()) setNote('What they see was changed on another device.');
      else if (made === 'kept') setNote(NOT_SENT);
    } finally { setBusy(false); }
  };
  const setTier = (slot: ViewerSlot, trusted: boolean) => {
    const tier = trusted ? 'trusted' : 'safe', tierAt = Math.max(Date.now(), (slot.tierAt ?? 0) + 1);   // when it was TAPPED: the phone can be put away before it is made. (Later than the one it follows, whatever the clocks say)
    return changeRow(() => updateViewerSlot(slot.index, { tier, tierAt }), () => useStore.getState().viewers.every((v) => v.index !== slot.index || v.tier === tier));
  };
  const remove = (slot: ViewerSlot) => changeRow(() => removeViewerSlot(slot.index));   // its tombstone goes with it

  // The shared derive engine — ADD (`rotate` null) or ROTATE (a viewer's number). ⚠ Handed whom it is for by the button that was tapped,
  // which says it, never left to read it off the state: with Face ID it used to run in the very tap that had just set that state, before
  // React had it, and every "Rotate" added a viewer. ROTATE is ATOMIC: derived at the TARGET version (stored kv + 1), committed on success
  // alone — a Face ID cancel or a wrong PIN changes nothing, and `keyVersion` always means "version of the key in force".
  const doDerive = async (rotate: number | null) => {
    setBusy(true);
    setError(null);
    setNote(null);
    let ownerSk: Uint8Array | null = null;
    let derived: Uint8Array | null = null;
    try {
      const { writerKeyWrapped, writerKeyWrapMeta, nostrPubkey: pk } = useStore.getState();
      if (!writerKeyWrapped || !writerKeyWrapMeta || !pk) { setError('Your key isn’t on this device.'); return; }
      const pass = newPassphrase();   // tokens are ALWAYS ncryptsec (R2c-7a-2 no-unprotected-key-artifacts): a new one for each
      // The unlock comes BEFORE the sync: a browser asks for Face ID only straight after a tap.
      try { ownerSk = await unwrapSecretKey(writerKeyWrapped, writerKeyWrapMeta, writerKeyWrapMeta.scheme === 'pin' ? pin : undefined); }
      catch { setError(isPin ? 'That PIN didn’t work. Try again.' : 'Couldn’t unlock. Try again.'); return; }
      const sk = ownerSk;
      const done: { token?: string; key?: string; name: string; added?: number } = { name: '' };
      const made = await changeSharing(nostr, async (still) => {
        const roster = useStore.getState().viewers;   // the list as the relays have it
        const rotateSlot = rotate !== null ? (roster.find((v) => v.index === rotate) ?? null) : null;
        if (rotate !== null && !rotateSlot) return;   // the viewer was removed on another device
        // M2 coupling — a viewer's key is made with their number, which is kept beside it. ADD: a number of their own.
        // ROTATE: the number they have; derive at the TARGET version (stored kv + 1).
        const index      = rotateSlot ? rotateSlot.index          : newViewerNumber();
        const keyVersion = rotateSlot ? rotateSlot.keyVersion + 1 : 1;   // target version, not stored version
        derived = await deriveViewerKeyFromNsec(sk, pk, keyVersion, index);   // 4-arg indexed (M2)
        const hex  = getPublicKey(derived);
        const npub = nip19.npubEncode(hex);
        // Build the handoff token — ALWAYS ncryptsec, and before the list changes: no viewer is added without one. Encrypt
        // the derived key BEFORE the finally zeros it (the client copies `derived` internally, so the finally's
        // `derived.fill(0)` still zeroes the caller's buffer).
        const token = buildHandoffToken(await cryptoClient.nip49Encrypt(derived, pass), nip19.npubEncode(pk));
        if (!(await still()) || left.current) return;   // that took a second, or an hour with the phone put down: the list is saved whole, so on the relays' own (and not at all once the page was left)
        if (rotateSlot) {
          // Atomic: pubkey + target kv together (tier preserved). Rotation = revoke-old + issue-new: the old key's tombstone
          // goes with it, so the old viewer device wipes + exits to the waiting gate (the Remove mechanism).
          updateViewerSlot(rotateSlot.index, { pubkeyHex: hex, npub, keyVersion });
        } else {
          addViewerSlot({ index, pubkeyHex: hex, npub, label: name.trim(), tier: 'safe', keyVersion: 1 });
          done.added = index;
        }
        done.token = token;
        done.key = hex;
        done.name = rotateSlot ? rotateSlot.label || 'Viewer' : name.trim();
      });
      if (made === 'not-synced') { setError(NOT_CHANGED); return; }
      // A new viewer no other device can hear of yet: taken back, and their token never shown — the next change made on
      // another device would leave them out of the list.
      if (made === 'kept' && done.added !== undefined) { removeViewerSlot(done.added, true); setError(NOT_CHANGED); return; }
      // Removed on another device, or given a newer token there, before this change or in the same moment: then there is no token, or one that opens nothing.
      const { viewers: now } = useStore.getState();
      if (!done.token || !now.some((v) => v.pubkeyHex === done.key)) { closeForm(); setNote(now.some((v) => v.index === rotate) ? 'They got a new token on another device.' : 'They were removed on another device.'); return; }
      if (made === 'kept') setNote(NOT_SENT);   // a new key, made here and not sent yet: said once its token is hidden
      closeForm();
      setReady({ token: done.token, name: done.name, pass });
      clearTimer();
      timerRef.current = setTimeout(hideToken, TOKEN_STAYS_MS);
    } catch {
      setError('That didn’t work, so nothing was changed. Try again.');   // no key, or no token: both are made before the list changes
    } finally {
      ownerSk?.fill(0);
      (derived as Uint8Array | null)?.fill(0);   // (assigned inside the change, where TypeScript doesn't follow it)
      setBusy(false);
    }
  };

  const copyToken = () => {
    if (ready) void navigator.clipboard?.writeText(ready.token).then(() => setCopied(true), () => {});   // said once it is; else it can be selected
  };

  if (ready) {
    return (
      <div className={styles.page}>
        <h3 ref={titleRef} className={styles.title}>{ready.name}’s token is ready</h3>
        <p className={styles.lead}>Send it to them, and tell them the passphrase another way, like on a call.</p>
        <dl className={styles.facts}>
          <div className={styles.fact}><dt>Token</dt><dd className={styles.token}>{ready.token}</dd></div>
          <div className={styles.fact}><dt>Passphrase</dt><dd>{ready.pass}</dd></div>
        </dl>
        <button type="button" className={styles.primary} onClick={copyToken}>{copied ? 'Copied ✓' : 'Copy token'}</button>
        <p className={styles.hint}>They open the app, choose “Connect to a shared plan”, paste the token and type the passphrase. Both stay here for 10 minutes.</p>
        <button type="button" className={styles.link} onClick={hideToken}>Done</button>
      </div>
    );
  }

  if (form) {
    const adding = form.rotate === null;
    const filled = (!adding || !!name.trim()) && (!isPin || pin.length >= 4);
    return (
      <div className={styles.page}>
        <h3 ref={titleRef} className={styles.title}>{adding ? 'Add someone' : `New token for ${form.who}`}</h3>
        {!adding && <p className={styles.lead}>Use this if they lost their phone or token. The old token stops working.</p>}
        {adding && (
          <div className={styles.field}>
            <label className={styles.field}>
              <span className={styles.label}>Name</span>
              <input
                className={styles.input}
                type="text"
                placeholder="Mom"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={busy}
                autoComplete="off"
              />
            </label>
            <span className={styles.hint}>They’ll see loan health, not dollar amounts. You can change that later.</span>
          </div>
        )}
        {isPin && (
          <div className={styles.field}>
            <span className={styles.label}>Your PIN</span>
            <PassphraseInput
              className={styles.input}
              inputMode="numeric"
              placeholder="PIN"
              aria-label="Your PIN"
              revealNoun="PIN"
              value={pin}
              onChange={(v) => { setPin(v); setError(null); }}
              disabled={busy}
            />
          </div>
        )}
        {error && <p ref={saidRef} className={styles.note}>{error}</p>}
        <button type="button" className={styles.primary} onClick={() => void doDerive(form.rotate)} disabled={busy || !filled}>
          {busy ? 'Syncing…' : 'Create token'}
        </button>
        <button type="button" className={styles.link} onClick={closeForm} disabled={busy}>Cancel</button>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <p className={styles.lead}>Let someone you trust follow your plan. They can look, but never change it.</p>

      {viewers.map((slot) => {
        const isOpen = openIndex === slot.index, who = slot.label || 'Viewer', trusted = slot.tier === 'trusted';
        return (
          <div key={slot.index} className={styles.person}>
            <button type="button" className={styles.personRow} aria-expanded={isOpen} onClick={() => { setOpenIndex(isOpen ? null : slot.index); setRemoving(false); }}>
              <span className={styles.avatar} aria-hidden="true">{[...who][0].toUpperCase()}</span>
              <span className={styles.personBody}>
                <span className={styles.personName}>{who}</span>
                <span className={styles.personSees}>Sees {TIER_SEES[trusted ? 'trusted' : 'safe'].toLowerCase()}</span>
              </span>
              <span className={isOpen ? styles.chevronOpen : styles.chevron} aria-hidden="true">›</span>
            </button>
            {isOpen && (
              <div className={styles.personMore}>
                <div className={styles.switchRow}>
                  <span className={styles.personBody}>
                    <span className={styles.switchTitle}>Show balances</span>
                    <span className={styles.hint}>Your plan in dollars too: balances, debts, liquidation prices.</span>
                  </span>
                  <Toggle value={trusted} onChange={(v) => void setTier(slot, v)} disabled={busy} />
                </div>
                {removing ? (
                  <div className={styles.actions}>
                    <span className={styles.ask}>Remove {who}? Their app stops showing your plan.</span>
                    <button type="button" className={styles.danger} onClick={() => void remove(slot)} disabled={busy}>Remove</button>
                    <button type="button" className={styles.quiet} onClick={() => setRemoving(false)}>Keep</button>
                  </div>
                ) : (
                  <div className={styles.actions}>
                    <button type="button" className={styles.quiet} onClick={() => openForm(slot.index)} disabled={busy}>New token</button>
                    <button type="button" className={styles.danger} onClick={() => setRemoving(true)} disabled={busy}>Remove</button>
                  </div>
                )}
                <span className={styles.code}>{slot.npub.slice(0, 12)}…{slot.npub.slice(-6)}</span>
              </div>
            )}
          </div>
        );
      })}

      {(busy || note) && <p ref={saidRef} className={busy ? styles.hint : styles.note} data-testid="sharing-note">{busy ? 'Syncing your sharing list…' : note}</p>}

      <button type="button" className={styles.add} onClick={() => openForm(null)} disabled={busy}>Add someone</button>
      {preview}
    </div>
  );
}
