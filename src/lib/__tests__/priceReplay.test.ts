import { describe, it, expect, vi, afterEach } from 'vitest';
import { hostClose } from '../../hooks/useBtcHistory';
import { deriveSafetyView, type SafetyViewInputs } from '../../simulation/safetyView';
import { isCrashDay } from '../../components/Tools/crashPlaybookView';
import { resetCandlesCache } from '../btcCandlesCache';
import { createLiveFeed, type LiveFeed, type SocketLike } from '../liveFeed';
import { priceStateOf } from '../shownPrice';

/**
 * THE REPLAY (Batch 1b, BL103) — the price on the screen, second by second, through the app's real feed, its real question to the app's own site
 * (`hostClose`) and its one state, on invented markets and networks: Coinbase refused, silent or slow; the site up or down; the app hidden, shown and
 * started again; a price typed and taken back; crashes; and now and then one wild price, from Coinbase and from the site alike. The judge knows the
 * market's price at every second, and nothing of the app. ⚠ SYNTHETIC: every figure is drawn from a seed, around a round $100,000.
 */
const rng = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const HISTORIES = 40, SECS = 14_400, T0 = 1_800_000_000_000, TYPED = 115_000, WILD = [0.1, 10, 0.8, 1.3];
type Line = { it: SocketLike; open: boolean; dead: boolean };
type Net = { sock: 'ok' | 'refused' | 'silent'; spot: 'ok' | 'refused' | 'hangs'; host: 'ok' | 'refused' };
/** $70,000 on 1 ₿ at Coinbase, nothing at Strike: the trigger is what puts its line near the market. */
const LOAN: SafetyViewInputs = { advisorActualBlocBalance: 0, creditLine: 50_000, currentBtcHeld: 1, btcPrice: 0, strikeLiquidationLtvPct: 85, hasCbLoan: true, cbLoanBalance: 70_000, cbAprPct: 0, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, cbLtvTriggerPct: 70 };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); resetCandlesCache(); });

describe('⭐ the price, replayed', () => {
  it('⭐ REPLAY — 40 histories: never "live" over a price that isn\'t the market\'s of the last minute, never "as of" a time it wasn\'t the market\'s, never back to an older one, never left behind; no level safer than its price or held too long; the card and the crash day one answer; and his typed price stays', async () => {
    const seen: Record<string, number> = {}, bad: Record<string, number> = {}, first: string[] = [];
    const add = (k: string): void => { seen[k] = (seen[k] ?? 0) + 1; };
    for (let seed = 1; seed <= HISTORIES; seed++) {
      const r = rng(seed * 7919 + 17), gauss = (): number => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
      // the market: a walk, and in one history of three a fall of 12% within 25 minutes
      const market = new Float64Array(SECS + 1), vol = (r() < 0.3 ? 1.6 : 0.6) / Math.sqrt(31_536_000), crash = r() < 0.35 ? Math.floor(r() * SECS * 0.6) : -1; market[0] = 100_000;
      for (let i = 1; i <= SECS; i++) market[i] = Math.round(market[i - 1] * (1 + vol * gauss() - (crash >= 0 && i > crash && i < crash + 1_500 ? 0.12 / 1_500 : 0)) * 100) / 100;
      const fresh = r() < 0.25;   // one phone in four is new, and half of those start where nothing answers
      let t = T0, net: Net = fresh && r() < 0.5 ? { sock: 'silent', spot: 'hangs', host: 'refused' } : { sock: 'ok', spot: 'ok', host: 'ok' }; const at = (): number => Math.min(SECS, Math.max(0, Math.floor((t - T0) / 1_000))), since = { sock: 0, spot: 0, host: 0, shown: 0 };
      vi.spyOn(Date, 'now').mockImplementation(() => t); resetCandlesCache(null);
      const wildly = (): number => (r() < 1 / 2_500 ? (add('a wild price from Coinbase'), WILD[Math.floor(r() * 4)]) : 1);
      // the app's own site: Coinbase's closes, one minute each, from a copy up to a minute old, one close in 60 a wild one — the same one in every answer
      const wildClose = Array.from({ length: SECS / 60 + 2 }, () => (r() < 1 / 60 ? WILD[Math.floor(r() * 4)] : 1));
      vi.stubGlobal('fetch', async () => {
        if (net.host !== 'ok') return { ok: false, status: 502, json: async () => ({}) };
        const upTo = Math.max(0, at() - Math.floor(r() * 60)), last = Math.floor(upTo / 60), rows: number[][] = [];
        for (let k = last; k > last - 60; k--) { const c = k < 0 ? market[0] : market[Math.min(upTo, k * 60 + 59)] * wildClose[k]; if (k === last && wildClose[k] !== 1) add('a wild close from the site'); rows.push([T0 / 1_000 + k * 60, c, c, c, c, 1]); }
        return { ok: true, status: 200, json: async () => rows };
      });
      // the device: its clock's timers, its socket, its saved price
      let timers = new Map<number, { at: number; fn: () => void }>(), socket = null as Line | null, id = 1, open = 0, visible = true, onVis: (() => void) | null = null;
      let mode: 'live' | 'manual' = 'live', saved: { price: number; at: number | null } = fresh ? { price: 95_000, at: null } : { price: 100_000, at: T0 };
      const settle = async (): Promise<void> => { for (let i = 0; i < 6 || open > 0; i++) await Promise.resolve(); };
      const later = (ms: number, fn: () => void): number => { timers.set(id, { at: t + ms, fn }); return id++; };
      const start = (): LiveFeed => {
        timers = new Map(); socket = null;
        const feed = createLiveFeed({
          openSocket: () => {
            const it: SocketLike = { send() {}, close() { me.dead = true; }, onopen: null, onmessage: null, onclose: null, onerror: null }, me: Line = { it, open: false, dead: false }; socket = me;
            if (net.sock === 'refused') later(300, () => { if (!me.dead) { me.dead = true; it.onclose?.(); } }); else if (net.sock === 'ok') later(200, () => { if (!me.dead) { me.open = true; it.onopen?.(); } });
            return it;
          },
          fetchSpot: () => (net.spot === 'ok' ? Promise.resolve(market[at()] * wildly()) : net.spot === 'refused' ? Promise.resolve(null) : new Promise((ok) => { later(5_000, () => ok(null)); })),
          fetchHost: () => { open++; return hostClose().finally(() => { open--; }); },
          savedPrice: () => (mode === 'live' && saved.at !== null ? { price: saved.price, at: saved.at } : null),
          now: () => t, setTimer: (fn, ms) => later(ms, fn), clearTimer: (x) => { timers.delete(x as number); }, isVisible: () => visible,
          onVisibility: (fn) => { onVis = fn; return () => { onVis = null; }; }, priceMode: () => mode, savePrice: (price, when) => { saved = { price, at: when }; },
        });
        feed.hold(); if (r() < 0.6) feed.holdPerSecond(); return feed;
      };
      let feed = start(), hiddenTill = 0, next = 0, was = -Infinity; await settle();
      const trigger = 0.99 + r() * 0.02;   // the price, against $100,000, at which the loan stands at its trigger
      const loan = { ...LOAN, cbLoanBalance: 70_000 * trigger };
      for (let i = 1; i <= SECS; i++) {
        for (;;) { let due: [number, { at: number; fn: () => void }] | null = null; for (const e of timers) if (e[1].at <= T0 + i * 1_000 && (due === null || e[1].at < due[1].at)) due = e; if (due === null) break; timers.delete(due[0]); t = Math.max(t, due[1].at); due[1].fn(); await settle(); }
        t = T0 + i * 1_000;
        if (r() < 1 / 700) {   // the network changes
          const old = net, q = r();
          net = q < 0.35 ? { sock: 'ok', spot: 'ok', host: r() < 0.8 ? 'ok' : 'refused' } : q < 0.65 ? { sock: r() < 0.5 ? 'refused' : 'silent', spot: r() < 0.5 ? 'refused' : 'hangs', host: 'ok' } : q < 0.8 ? { sock: 'silent', spot: 'hangs', host: 'refused' } : { sock: r() < 0.5 ? 'ok' : 'silent', spot: r() < 0.5 ? 'ok' : 'refused', host: r() < 0.7 ? 'ok' : 'refused' };
          for (const k of ['sock', 'spot', 'host'] as const) if (net[k] !== old[k]) since[k] = i;
        }
        if (visible && r() < 1 / 1_200) { visible = false; hiddenTill = i + Math.floor(r() < 0.5 ? r() * 60 : r() * 2_400); onVis!(); } else if (!visible && i >= hiddenTill) { visible = true; since.shown = i; onVis!(); await settle(); add('shown again'); }
        if (r() < 1 / 4_000) { feed = start(); since.shown = i; was = -Infinity; await settle(); add('started again'); }
        if (r() < (mode === 'live' ? 1 / 3_000 : 1 / 600)) {   // he types a price, or takes it back (as the store keeps it: `setBtcPriceMode`, `followLive`)
          if (mode === 'live') { mode = 'manual'; saved = { price: TYPED, at: t }; } else { mode = 'live'; const k = feed.get(); saved = k ? { price: k.price, at: k.at } : { ...saved, at: null }; was = -Infinity; }
        }
        if (net.sock === 'ok' && socket?.open && !socket.dead && i >= next) { socket.it.onmessage?.({ data: JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: String(market[i] * wildly()) }) }); next = i + (feed.channel() === 'ticker' ? 1 : 5); await settle(); }
        if (!visible || i - since.shown < 2) continue;
        // what the screen says now, and the judge
        const s = priceStateOf(mode, feed.get(), saved), wrong = (k: string): void => { bad[k] = (bad[k] ?? 0) + 1; if (first.length < 5) first.push(`${k}: history ${seed}, second ${i}, ${JSON.stringify(s)}, the market ${market[i]}, ${JSON.stringify(net)}`); };
        add(s.kind === 'heard' && feed.get()?.source === 'host' && feed.get()!.at === s.at ? 'heard, from the site' : s.kind);
        if (s.kind === 'typed') { if (s.price !== TYPED) wrong('typed, another shown'); continue; }
        if (s.price === null || s.level === null || s.at === null) continue;
        const from = (a: number, b: number): boolean => { let lo = Infinity, hi = -Infinity; for (let j = Math.max(0, a); j <= Math.min(i, b); j++) { lo = Math.min(lo, market[j]); hi = Math.max(hi, market[j]); } return s.price! >= lo * 0.99999 && s.price! <= hi * 1.00001; };
        const when = Math.floor((s.at - T0) / 1_000), age = i - when;
        if (s.kind === 'live' ? !from(i - 61, i) : !from(when - 125, when + 1)) wrong(s.kind === 'live' ? 'live, and not the market\'s of the last minute' : 'as of, and not the market\'s then');
        if (s.at < was - 1_000) wrong('stepped back to an older price'); was = Math.max(was, s.at);
        const up = (k: 'spot' | 'host'): number => (net[k] === 'ok' ? i - Math.max(since[k], since.shown) : -1);
        if (up('spot') > 100 && age > 65) wrong('left behind: Coinbase answers'); if (up('host') > 210 && age > 260) wrong('left behind: the site answers');   // (the site's: a copy up to a minute old, asked once a minute, its last close a wild one)
        const card = deriveSafetyView({ ...loan, btcPrice: s.price, levelPrice: s.level }).cbLevel, own = deriveSafetyView({ ...loan, btcPrice: s.price }).cbLevel, crashDay = isCrashDay({ hasCbLoan: true, cbDebt: loan.cbLoanBalance, cbCollateralBtc: 1, price: s.level, triggerPct: 70 });
        if (card === 'safe' && own !== 'safe') wrong('safer than its price'); if (crashDay !== (card !== 'safe')) wrong('the card and the crash day say two things');
        if (crashDay) add('a crash day'); if (card !== own) { add('a level held'); if (s.price > 100_000 * trigger * 1.0151) wrong('held too long'); }
      }
    }
    expect(bad, `REPLAY ${first.join('\n')}`).toEqual({});
    // …and it went everywhere: no line above is empty for want of its state
    const least = { live: 100_000, heard: 10_000, 'heard, from the site': 50_000, typed: 20_000, none: 1_000, 'a crash day': 50_000, 'a level held': 5_000, 'a wild price from Coinbase': 25, 'a wild close from the site': 15, 'shown again': 150, 'started again': 75 };
    for (const [state, n] of Object.entries(least)) expect(seen[state] ?? 0, `REPLAY premise: "${state}" was reached`).toBeGreaterThan(n);
  }, 60_000);
});
