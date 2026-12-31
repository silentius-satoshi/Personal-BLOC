import { test, expect, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import { STORE_VERSION, subscribedChannels } from './helpers';

/**
 * The Engine · Micro (BL61, step 1) — an Almanac face, the owner's only: his two loans as an engine, right now. Hermetic:
 * Playwright's clock fixed at 23 Nov 2026, the spot price aborted (a manual $100,000 is seeded), the last hour's candles
 * stubbed with a synthetic hour, the long price history aborted. Round synthetic figures: $50,000 on 1 ₿ at Coinbase
 * (10% APR, no as-of date, so nothing accrues), $10,000 on 0.5 ₿ at Strike. Every word asserted here was worked out first
 * from the face's own view on this seed (`engineView` — Playwright can't import src/): the liquidation price $50,000 ÷
 * (1 ₿ × 86%) = $58,140, a 41.86% buffer at $100,000; Coinbase's interest $50,000 × 10% ÷ 12 = $417 a month. Each assertion
 * carries its tag. A trusted viewer's hub has no Engine: `viewerAlmanac.spec.ts` (WAY IN, PARITY).
 *
 * The hand (the owner's look, 2026-11-25): a part's card pops up on the screen as the prototypes' does — a sheet on a
 * phone, the part kept in view above it; beside the part on a computer — and the tape reads out as the Dashboard's chart,
 * to a finger and a mouse (POP PHONE, POP COMPUTER, READ). A finger's stroke is a real touch (CDP, as
 * `numberFieldSwipe.spec.ts`), so the page takes an up-and-down one as a phone does. The parts' places are the scene's
 * at the 372 px canvas this phone draws (`engineScene` on this seed — the e2e can't import src/).
 *
 * The price bar (BL67, the owner's ask, 2026-11-25): the prototypes' nameplate where the framing sentence was — Bitcoin, the
 * feed's state, the price, the day's move as a pill and a line, and where and when the price came from (PLATE; OPENS on the
 * seed's typed price). On a phone the parts' buttons are out of sight — the picture opens each card — and stay for
 * VoiceOver and a keyboard (PARTS); a computer keeps them (POP COMPUTER).
 */
const NOW = new Date('2026-11-23T12:00:00');
const SEED = `
  window.__APP_BOOTED = true;
  if (!sessionStorage.getItem('e2e-engine-seeded')) {
    sessionStorage.setItem('e2e-engine-seeded', '1');
    localStorage.setItem('personal-bloc-store', JSON.stringify({
      state: { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: 'manual', btcPrice: 100000,
        hasCbLoan: true, cbLoanBalance: 50000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, cbAprPct: 10,
        strikeCollateralBtc: 0.5, advisorActualBlocBalance: 10000, creditLine: 25000 },
      version: ${STORE_VERSION}
    }));
    localStorage.setItem('personal-bloc-onboarded', '1');
  }
`;
/** The last hour: sixty invented one-minute closes, a gentle wave about $99,500 (Coinbase's rows, newest first). */
function candles(): number[][] {
  const end = Math.floor(NOW.getTime() / 1000);
  return Array.from({ length: 60 }, (_, i) => {
    const p = 99_500 + Math.round(600 * Math.sin(i / 7)) + i * 12;
    return [end - (59 - i) * 60, p - 30, p + 30, p - 10, p, 1];
  }).reverse();
}

/** A day of invented 15-minute closes ending at `endMs` (the Dashboard chart's 1D, newest first): $98,000 at the start,
 *  a wave up to about $100,100, never under $98,000 — so with a live $100,250 last, the day is up 2.3% (2,250 ÷ 98,000)
 *  and its range $98,000 to $100,250. For the price bar (BL67), whose clock runs. */
function dayLine(endMs: number): number[][] {
  const end = Math.floor(endMs / 1000);
  return Array.from({ length: 96 }, (_, i) => {
    const p = 98_000 + Math.round(i * 20 + 700 * Math.sin(i / 9));
    return [end - (95 - i) * 900, p - 30, p + 30, p - 10, p, 1];
  }).reverse();
}

/** The status over the machine (BL68): v2's sentence, the buffer in the Dashboard's level colour. */
const STATUS = '41.86% buffer to the liquidation price';
const ARIA = "The Engine, right now. Bitcoin $100,000. Coinbase's liquidation price is $58,140, a 41.86% buffer. Coinbase's loan level 50.0%, Safe.";
const TRIED_NOTE = "A price you're trying: nothing is saved, and the plan doesn't change.";

async function start(page: Page): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.abort());
  await page.route(/\/api\/btc-candles/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(candles()) }));
  await page.route(/blockchain\.info|\/api\/btc-history/, (r) => r.abort());
  await page.addInitScript(SEED);
  await page.goto('/');
  await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
}
/** BL67 — the Engine is a page of the owner's header, no longer an Almanac face. */
async function openEngine(page: Page, opts: { tap?: boolean } = {}): Promise<void> {
  const tab = page.locator('[data-owner-header]').getByLabel('Engine', { exact: true });
  await (opts.tap ? tab.tap() : tab.click());
}
const canvas = (page: Page) => page.locator('canvas[role="img"]');
const tryRow = (page: Page) => page.getByRole('group', { name: 'Try a price' });
/** A status sentence, as the page heads the machine with it. */
const status = (page: Page, text = STATUS) => page.getByRole('heading', { name: text, exact: true });
/** The try row is out of sight on a phone (BL68), kept for a keyboard: a key's focus shows it, Enter presses. */
async function tryBtn(page: Page, name: string): Promise<void> {
  await tryRow(page).getByRole('button', { name }).focus();
  await page.keyboard.press('Enter');
}
const stored = (page: Page) => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('personal-bloc-store') ?? '{}').state ?? {};
  return { btcPrice: s.btcPrice, btcPriceMode: s.btcPriceMode, cbLoanBalance: s.cbLoanBalance, advisorActualBlocBalance: s.advisorActualBlocBalance };
});
/** The canvas as an image, to see whether it moved. */
const pixels = (page: Page) => canvas(page).evaluate((c: HTMLCanvasElement) => c.toDataURL());
/** Init script (FOOT): the tape's foot as the canvas drew it last — its lines (one, or three on a phone's tape: BL72),
 *  where their right end is and each one's baseline and width in its own type, and the red band drawn just before them,
 *  which spans the tape's box (its left edge, width, height and bottom). The foot's lines are the 600-weight ones, 11 px or
 *  a step smaller, right-aligned 8 px inside the band's right end. */
const FOOT_WATCH = `
  (() => {
    window.__foot = null;
    const P = CanvasRenderingContext2D.prototype;
    const fillText = P.fillText, fillRect = P.fillRect;
    let band = null;
    let cur = null;
    P.fillRect = function (x, y, w, h) { band = { x, y, w, h }; cur = null; return fillRect.apply(this, arguments); };
    P.fillText = function (t, x, y) {
      const s = String(t);
      if (band && /^600 1[01]px /.test(this.font) && this.textAlign === 'right' && Math.abs(x - (band.x + band.w - 8)) < 0.01) {
        if (cur === null) {
          cur = { lines: [], ys: [], widths: [], font: this.font, right: x, boxX: band.x, boxW: band.w, boxH: band.h, boxBottom: band.y + band.h, canvasW: this.canvas.clientWidth };
          window.__foot = cur;
        }
        cur.lines.push(s); cur.ys.push(y); cur.widths.push(this.measureText(s).width);
      }
      return fillText.apply(this, arguments);
    };
  })();
`;
interface Foot {
  lines: string[]; ys: number[]; widths: number[]; font: string; right: number; boxX: number; boxW: number; boxH: number; boxBottom: number; canvasW: number;
}
const foot = (page: Page): Promise<Foot | null> => page.evaluate(() => (window as unknown as { __foot: Foot | null }).__foot);
/** The frames asked for in half a second — the frame loop's own pace (nothing else on the face asks for frames). */
const frames = (page: Page) => page.evaluate(() => new Promise<number>((res) => {
  let n = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb: FrameRequestCallback) => { n++; return raf(cb); };
  setTimeout(() => { window.requestAnimationFrame = raf; res(n); }, 500);
}));

test.describe('the Engine · Micro (BL61)', () => {
  test('⭐ OPENS — a page of the owner\'s header (BL67): v2\'s card named "Engine", the status and the canvas, drawn, saying what it shows', async ({ page }) => {
    await start(page);
    await openEngine(page);
    await expect(page.locator('[data-owner-header]').getByLabel('Engine', { exact: true }), 'OPENS the header marks it').toHaveAttribute('aria-current', 'page');
    const machine = page.getByRole('region', { name: 'Engine', exact: true });
    await expect(machine, 'OPENS the card, by its name').toBeVisible();
    await expect(machine.getByText('Engine', { exact: true }), 'OPENS on a phone the header\'s tab says it, and the picture has the room').toBeHidden();
    await expect(status(page), 'OPENS the status').toBeVisible();
    // the Dashboard's level in the pill, in v2's words for the rest (BL68 call 1)
    await expect(page.locator('[data-engine-status]'), 'OPENS the pill and the buffer (and the Dashboard\'s at-support line)').toHaveText(
      /^Safe41\.86% buffer to the liquidation price(If BTC were at support .*)?$/);
    await expect(page.locator('[data-engine-under]'), 'OPENS its two sentences, under the picture on a phone').toHaveText(
      "Coinbase sells coins to repay the loan only if bitcoin falls below $58,140. The loan is 50.0% of the coins' value; its limit is 86.0%.");
    // the price bar where the framing sentence was (BL67): the seed's typed price, said to be his
    const bar = page.getByRole('group', { name: "Bitcoin's price" });
    await expect(bar, 'OPENS the bar, all of it on the screen').toBeInViewport({ ratio: 1 });
    await expect(bar, 'OPENS the bar: Bitcoin, your price, the price, said').toHaveText('BitcoinYour price$100,000Using the price you typed.');
    await expect(page.getByText(/^Your two loans as an engine/), 'OPENS the framing sentence gone').toHaveCount(0);
    await expect(canvas(page), 'OPENS the canvas says what it shows').toHaveAttribute('aria-label', new RegExp(`^${ARIA.replace(/[.$()]/g, '\\$&')}`));
    const inked = await canvas(page).evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return n / (d.length / 4);
    });
    expect(inked, 'OPENS the canvas is drawn').toBeGreaterThan(0.2);
    await expect(page.getByText('Something crashed'), 'OPENS nothing crashed').toHaveCount(0);
  });

  test('⭐ TRIED — the buttons try a price: the figures follow it, it says nothing is saved, the store keeps today\'s; the way back', async ({ page }) => {
    await start(page);
    await openEngine(page);
    await expect(status(page)).toBeVisible();
    const before = await stored(page);
    await tryBtn(page, '−10%');
    await tryBtn(page, '−10%');
    await expect(tryRow(page), 'TRIED the price tried').toContainText('Test price $81,000');
    await expect(status(page, '28.22% buffer to the liquidation price'), 'TRIED the status follows').toBeVisible();
    await expect(page.locator('[data-engine-under]'), 'TRIED said to be tried').toContainText("This is a price you're trying, not the live one.");
    await expect(page.getByText(TRIED_NOTE, { exact: true }), 'TRIED nothing saved, said').toBeVisible();
    expect(await stored(page), 'TRIED nothing saved').toEqual(before);
    await page.reload();   // the tried price is the face's alone: gone with it
    await openEngine(page);
    await expect(status(page), 'TRIED gone on leaving').toBeVisible();
    await tryBtn(page, '+10%');
    await tryBtn(page, "Back to today's price");
    await expect(tryRow(page), 'TRIED the way back').toContainText('Price $100,000');
    await expect(page.getByText(TRIED_NOTE, { exact: true }), 'TRIED the note goes').toHaveCount(0);
  });

  test('⭐ DRAG — a drag on the piston tries a lower price; a tap on the piston opens its card; nothing is saved', async ({ page }) => {
    await start(page);
    await openEngine(page);
    await expect(status(page)).toBeVisible();
    const before = await stored(page);
    const handle = page.locator('[data-engine-piston]');
    const b = (await handle.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 70, { steps: 7 });
    await page.mouse.up();
    const shown = await tryRow(page).textContent();
    expect(shown, 'DRAG a price tried').toMatch(/^.*Test price \$\d{2},\d{3}.*$/);
    expect(Number((shown ?? '').match(/Test price \$([\d,]+)/)![1].replace(/,/g, '')), 'DRAG lower').toBeLessThan(100_000);
    expect(await stored(page), 'DRAG nothing saved').toEqual(before);
    await tryBtn(page, "Back to today's price");
    const b2 = (await handle.boundingBox())!;
    // a finger's tap wobbles a pixel or two: still a tap, not a drag
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
    await page.mouse.down();
    await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2 + 2);
    await page.mouse.up();
    await expect(page.getByRole('dialog', { name: 'Bitcoin $100,000' }), 'DRAG a tap opens the price\'s card').toBeInViewport({ ratio: 1 });
    await expect(tryRow(page), 'DRAG a tap tries nothing').toContainText('Price $100,000');
  });

  test('⭐ STILL — a drag stays where the finger leaves it, and the picture stays put under it: past the liquidation price the words over it change and it doesn\'t move a pixel', async ({ page }) => {
    // mutations: the headline free to grow (the picture dropped 22 px under the finger as Coinbase "would sell") → red; the
    // tube's scale fitted to the tried price on letting go (the piston sprang back) → red
    await start(page);
    await openEngine(page);
    await expect(status(page)).toBeVisible();
    await page.waitForTimeout(700);
    const handle = page.locator('[data-engine-piston]');
    const b = (await handle.boundingBox())!;
    const top0 = (await canvas(page).boundingBox())!.y;
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    const tops = new Set<number>();
    for (let i = 1; i <= 32; i++) {   // 128 px down, across the red line
      await page.mouse.move(x, y + i * 4);
      tops.add((await canvas(page).boundingBox())!.y);
    }
    await expect(page.getByRole('heading', { name: /^At \$\d{2},\d{3} Coinbase would sell coins to repay the loan\.$/ }), 'STILL premise: past the liquidation price').toBeVisible();
    await page.mouse.up();
    await page.waitForTimeout(700);   // the picture settles
    tops.add((await canvas(page).boundingBox())!.y);
    expect([...tops], 'STILL the picture never moved').toEqual([top0]);
    const b2 = (await handle.boundingBox())!;
    expect(Math.abs(b2.y - b.y - 128), 'STILL the piston is where the finger left it').toBeLessThan(3);
  });

  test('⭐ FIRST SCREEN — on a phone the whole tube, the piston, the red line and its rail, is on the first screen; Macro\'s Play and slider too, wherever the page is', async ({ page }) => {
    // mutations: the two sentences and the bar's own name back over the picture → red; Macro's Play row back in its place → red
    await start(page);
    await openEngine(page);
    await expect(status(page)).toBeVisible();
    expect((await canvas(page).boundingBox())!.y + 404, 'FIRST SCREEN the tube and what stands under it').toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.getByRole('group', { name: 'Engine view' }).getByRole('button', { name: /^Macro/ }).click();
    const row = page.locator('[data-engine-player-main]');
    await expect(row.getByRole('button', { name: /^Play/ }), 'FIRST SCREEN Play').toBeInViewport({ ratio: 1 });
    await expect(row.getByRole('slider'), 'FIRST SCREEN the slider').toBeInViewport({ ratio: 1 });
    const h = page.viewportSize()!.height;
    expect((await row.boundingBox())!.y + (await row.boundingBox())!.height, 'FIRST SCREEN resting 8 px over the screen\'s bottom').toBeCloseTo(h - 8, 0);
    // at the page's end it is in its own place, under the picture and over "Back to today"
    await page.evaluate(() => { document.body.scrollTop = 1e6; document.documentElement.scrollTop = 1e6; });
    await page.waitForTimeout(200);
    const r = (await row.boundingBox())!;
    const back = (await page.getByRole('button', { name: 'Back to today' }).boundingBox())!;
    const pic = (await page.locator('canvas[data-engine-macro]').boundingBox())!;
    expect(r.y >= pic.y + pic.height && r.y + r.height <= back.y, 'FIRST SCREEN at the end, in its place').toBe(true);
  });

  test('⭐ PARTS — a tap on the picture opens its card, in the face\'s words; on a phone the parts\' buttons are out of sight, kept for VoiceOver and a keyboard (BL67)', async ({ page }) => {
    // mutations: the buttons display: none, or never shown to a key's focus → red; still in sight on a phone → red
    await start(page);
    await openEngine(page);
    await expect(status(page)).toBeVisible();
    const box = (await canvas(page).boundingBox())!;
    await page.mouse.click(box.x + 54, box.y + 49);   // the gauge, where the scene draws it
    await expect(page.getByRole('dialog', { name: 'Loan level 50.0%' }), 'PARTS the gauge\'s card').toBeInViewport({ ratio: 1 });
    await page.mouse.click(box.x + 54, box.y + 49);   // as in the prototype, a second tap on an open part closes its card
    await expect(page.getByRole('dialog', { name: 'Loan level 50.0%' }), 'PARTS a second tap on the picture closes it').toHaveCount(0);
    const parts = page.getByRole('group', { name: "The engine's parts" });
    expect((await parts.boundingBox())!.width, 'PARTS out of sight on a phone').toBeLessThanOrEqual(1);
    await expect(parts.getByRole('button'), 'PARTS still there for VoiceOver').toHaveCount(8);
    const btn = parts.getByRole('button', { name: 'This month' });
    await btn.focus();
    expect((await parts.boundingBox())!.width, 'PARTS a key\'s focus shows the row').toBeGreaterThan(200);
    await page.keyboard.press('Enter');
    const month = page.getByRole('dialog', { name: 'This month' });
    await expect(month, 'PARTS the month, all of it on the screen').toBeInViewport({ ratio: 1 });
    await expect(month, 'PARTS the month').toContainText("In: Coinbase's interest $417 (at today's balance), Strike's interest");
    await expect(month, 'PARTS moves between the loans left out').toContainText('moves between the two loans are left out');
    await page.keyboard.press('Enter');
    await expect(month, 'PARTS a second press closes it').toHaveCount(0);
  });

  test('⭐ MOTION — the picture moves while it can; under reduced motion it is one still frame', async ({ page }) => {
    await start(page);
    await openEngine(page);
    await expect(status(page)).toBeVisible();
    await page.waitForTimeout(600);
    const a = await pixels(page);
    await page.waitForTimeout(500);
    expect(await pixels(page), 'MOTION it moves').not.toBe(a);
    expect(await frames(page), 'MOTION the loop runs').toBeGreaterThan(10);
    // off screen, no loop at all; back on screen, it runs again (v1.4). Mutation: the loop runs off screen → red
    await canvas(page).evaluate((c: HTMLCanvasElement) => { c.style.transform = 'translateY(-4000px)'; });
    await expect.poll(() => frames(page), { message: 'MOTION no loop off screen' }).toBeLessThan(3);
    await canvas(page).evaluate((c: HTMLCanvasElement) => { c.style.transform = ''; });
    await expect.poll(() => frames(page), { message: 'MOTION the loop again on screen' }).toBeGreaterThan(10);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(600);
    const c = await pixels(page);
    await page.waitForTimeout(700);
    expect(await pixels(page), 'MOTION still under reduced motion').toBe(c);
    expect(await frames(page), 'MOTION no loop under reduced motion').toBeLessThan(3);
  });

  test('⭐ SAME WORDS — the Safety card says the room to liquidation as the Engine does: "buffer", two decimals (BL71), rounded down, on Coinbase\'s line and Strike\'s (BL64)', async ({ page }) => {
    // mutations: the card back on "42% drop away" → red; Strike's line left in the old words → red
    // The seed: $50,000 on 1 ₿ at Coinbase → liquidation $58,139.53, 41.86% below $100,000; $10,000 on 0.5 ₿ at Strike
    // (85%) → $23,529.41, 76.47% below.
    await start(page);
    await expect(page.getByText('$41,860.47 above liq ~$58,139.53 · 41.86% buffer · $50,000.00 balance', { exact: true }), 'SAME WORDS Coinbase\'s line').toBeVisible();
    await page.getByText('⇄ liquidation', { exact: true }).click();
    await expect(page.getByText('₿0.50000 · $76,470.59 above liq ~$23,529.41 · 76.47% buffer · $10,000.00 balance', { exact: true }), 'SAME WORDS Strike\'s line').toBeVisible();
    await expect(page.getByText(/drop away/), 'SAME WORDS the old words gone').toHaveCount(0);
    await openEngine(page);
    await expect(status(page), 'SAME WORDS the Engine\'s').toBeVisible();   // "41.86% buffer to the liquidation price"
  });

  test('⭐ FOOT — the tape\'s foot is never cut: on a phone\'s tape three lines — "Liq price:", the price, "Buffer: …" (BL72) — wider one line, a step smaller or shorter where it must be (BL71 v1.1); every line starts inside the tape\'s box', async ({ page }) => {
    // mutations: one line on a phone's tape (v1.1: the price alone at 390, the short wording at 10 px at 392–405) → red at
    // 390–440; the lines on one baseline → red; v1.0's wording by the tape's width alone → red at 445–470 (up to ~25 px of
    // "Liquidation $58,140 · …" outside the box)
    await page.addInitScript(FOOT_WATCH);
    await start(page);
    await openEngine(page);
    await expect(canvas(page), 'FOOT premise: the canvas').toBeVisible();
    let stacked = 0;
    let single = 0;
    let before = -1;   // the canvas's width at the width before: each new width must redraw it
    for (const width of [390, 392, 393, 395, 402, 430, 440, 445, 450, 470]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => { (window as unknown as { __foot: unknown }).__foot = null; });
      const drawnAtThisWidth = async (): Promise<number | null> => {
        const [f, wide] = [await foot(page), await canvas(page).evaluate((c: HTMLCanvasElement) => c.clientWidth)];
        return f !== null && f.canvasW === wide && wide !== before ? wide : null;
      };
      await expect.poll(drawnAtThisWidth, { message: `FOOT premise at ${width}: a foot drawn on the canvas as it now is` }).not.toBeNull();
      const f = (await foot(page))!;
      before = f.canvasW;
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(f.font)?.[1]);
      expect([10, 11], `FOOT at ${width}: its type at its size, or a step smaller`).toContain(size);
      // drawn from its right end, 8 px inside the box; every line's left end inside the box too
      expect(Math.round(f.right - (f.boxX + f.boxW - 8)), `FOOT at ${width}: drawn from 8 px inside the box's right end`).toBe(0);
      f.lines.forEach((line, i) => {
        expect(f.right - f.widths[i], `FOOT at ${width}: "${line}" (${Math.round(f.widths[i])} px) starts inside the box (${Math.round(f.boxW)} px wide)`).toBeGreaterThanOrEqual(f.boxX + 1);
      });
      // the tape's box is a phone's (190 px or narrower — FOOT_STACK_MAX_W) or wider: three lines, or one with the buffer
      if (f.boxW <= 190) {
        stacked++;
        expect(f.lines, `FOOT at ${width}: three lines on a phone's tape, the price between`).toEqual(['Liq price:', '$58,140 ↓', 'Buffer: 41.86%']);
        expect(size, `FOOT at ${width}: at its size — room enough on any phone`).toBe(11);
        expect(f.ys.map((y) => Math.round(f.boxBottom - y)), `FOOT at ${width}: the last line over the times, the others above it`).toEqual([52, 39, 26]);
        expect(f.boxH, `FOOT premise at ${width}: the red band rises with the three lines`).toBe(72);
      } else {
        single++;
        expect(f.lines.length, `FOOT at ${width}: one line on a wider tape`).toBe(1);
        expect(f.lines[0], `FOOT at ${width}: a wording with the buffer`).toMatch(/^(Liquidation )?\$58,140 · 41\.86% below ↓$/);
        expect([Math.round(f.boxBottom - f.ys[0]), f.boxH], `FOOT at ${width}: one line over the times, its band`).toEqual([26, 46]);
      }
    }
    // the walk meets both: a phone's tape and a wider one (the boundary moves with the canvas, not with the typeface)
    expect([stacked >= 6, single >= 2], 'FOOT premise: three lines at the phones\' widths, one at the wider ones').toEqual([true, true]);
  });

  test('⭐ LIVE FEED — open, the Engine asks the feed for each second and rides it; closed, the feed goes back to its 5 s (BL64)', async ({ page }) => {
    // mutations: the Engine on the 5 s feed (no per-second hold) → red; the picture on the saved price while live → red
    // BL65 — the journal's chart opens on its LIVE strip, which holds the per-second channel too (`liveChart.spec.ts`), so
    // the Engine is reached from the Almanac's grid here, and left for it: a page with no strip, where the app is on 5 s.
    // The clock runs here: the feed lets one price a second through, which a fixed clock would hold for good.
    const sent: string[][] = [];   // what the app sent each socket, one list per socket (`subscribedChannels`)
    let feed: WebSocketRoute | null = null;
    await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (ws) => {
      const log: string[] = [];
      feed = ws;
      sent.push(log);
      ws.onMessage((m) => { log.push(String(m)); });
    });
    await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: '100000.00' } }) }));
    await page.route(/\/api\/btc-candles/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(candles()) }));
    await page.route(/blockchain\.info|\/api\/btc-history/, (r) => r.abort());
    await page.addInitScript(SEED.replace("btcPriceMode: 'manual'", "btcPriceMode: 'live'"));
    await page.goto('/');
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    const almanac = page.locator('[data-owner-header]').getByLabel('Almanac', { exact: true });
    await almanac.click();
    await expect(almanac, 'LIVE FEED premise: on the Almanac').toHaveAttribute('aria-current', 'page');
    await expect.poll(() => subscribedChannels(sent), { message: 'LIVE FEED the app: 5 s' }).toEqual(['ticker_batch']);
    await openEngine(page);
    await expect.poll(() => subscribedChannels(sent), { message: 'LIVE FEED the Engine: each second' }).toEqual(['ticker']);
    await expect(status(page), 'LIVE FEED at the saved price first').toBeVisible();
    // A move under 0.1% leaves the saved price where it is: the picture rides the live price alone.
    await page.waitForTimeout(1_100);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100050.00' }));
    await expect(canvas(page), 'LIVE FEED the picture rides the live price').toHaveAttribute('aria-label', /^The Engine, right now\. Bitcoin \$100,050\./);
    expect((await stored(page)).btcPrice, 'LIVE FEED the saved price stays').toBe(100_000);
    await page.waitForTimeout(1_100);
    // Batch 1b (rule 5): more than a tenth from the last, it waits for a second that agrees, a second on, and then counts
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '90000.00' }));
    await page.waitForTimeout(1_100);
    await expect(canvas(page), 'LIVE FEED one price alone, a tenth away, is not shown').toHaveAttribute('aria-label', /^The Engine, right now\. Bitcoin \$100,050\./);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '90000.00' }));
    await expect(status(page, '35.40% buffer to the liquidation price'), 'LIVE FEED the status rides it').toBeVisible();
    await almanac.click();   // leaving the Engine page (BL67: the header's way)
    await expect.poll(() => subscribedChannels(sent), { message: 'LIVE FEED closed: back to 5 s' }).toEqual(['ticker_batch']);
  });

  test('⭐ PLATE — the price bar on the live price: Live, the price, the day\'s move and line (the Dashboard\'s 1D), where and when; the price flashes the way it moved, never under reduced motion, and a flash under way ends when motion is reduced (BL67)', async ({ page }) => {
    // mutations: the move or the range off the Dashboard's line (no live price last) → red; no flash → red; a flash under
    // reduced motion → red; a flash left on when motion is reduced mid-flash (v1.0's) → red. The clock runs here, as in
    // LIVE FEED: the feed lets one price a second through.
    let feed: WebSocketRoute | null = null;
    await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (ws) => { feed = ws; ws.onMessage(() => {}); });
    await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: '100000.00' } }) }));
    await page.route(/\/api\/btc-candles/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(dayLine(Date.now())) }));
    await page.route(/blockchain\.info|\/api\/btc-history/, (r) => r.abort());
    await page.addInitScript(SEED.replace("btcPriceMode: 'manual'", "btcPriceMode: 'live'"));
    await page.goto('/');
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await openEngine(page);
    const bar = page.getByRole('group', { name: "Bitcoin's price" });
    const price = bar.locator('b');
    const colour = () => price.evaluate((e) => getComputedStyle(e).color);
    await page.waitForTimeout(1_100);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100250.00' }));
    await expect(bar.getByText('Live', { exact: true }), 'PLATE live').toBeVisible();
    await expect(price, 'PLATE the price the Engine draws').toHaveText('$100,250');
    await expect(bar.getByTitle('Past 24 hours'), 'PLATE the day\'s move: the Dashboard\'s 1D line, the live price last').toHaveText('▲ 2.3%, past 24 hours');
    await expect(bar, 'PLATE where and when, and the day\'s range').toContainText(/Coinbase · \d{1,2}:\d{2}:\d{2}\s[AP]M · 24h range \$98\.0K to \$100K$/);
    await expect(bar.locator('svg polyline'), 'PLATE the day\'s line, in the move\'s colour').toHaveCSS('stroke', 'rgb(47, 203, 133)');   // v2's green (BL68)
    await expect(bar, 'PLATE all of it on the screen').toBeInViewport({ ratio: 1 });
    // a lower price: the price flashes red, then settles back
    await page.waitForTimeout(1_100);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100180.00' }));
    await expect(price, 'PLATE flashes the way it moved').toHaveCSS('color', 'rgb(240, 97, 109)', { timeout: 600 });
    await expect(price, 'PLATE then settles').toHaveCSS('color', 'rgb(247, 248, 250)', { timeout: 3_000 });
    await expect(price, 'PLATE the new price').toHaveText('$100,180');
    // motion reduced while a flash is under way: the flash ends at once and never comes back (v1.0 left it on — the
    // effect's cleanup cleared its timer, and the re-run returned before clearing the flash)
    await page.waitForTimeout(1_100);
    const sent = Date.now();
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100220.00' }));
    await expect(price, 'PLATE flashes up').toHaveCSS('color', 'rgb(47, 203, 133)', { timeout: 450 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(Date.now() - sent, 'PLATE premise: motion reduced while the 650 ms flash is under way').toBeLessThan(550);
    await page.waitForTimeout(1_000);
    expect(await colour(), 'PLATE a flash under way ends when motion is reduced').toBe('rgb(247, 248, 250)');
    await expect(price, 'PLATE the price it flashed for').toHaveText('$100,220');
    // under reduced motion the price jumps to the new one and never flashes
    await page.waitForTimeout(1_100);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100300.00' }));
    await expect(price, 'PLATE reduced motion: the new price').toHaveText('$100,300');
    expect(await colour(), 'PLATE reduced motion: no flash').toBe('rgb(247, 248, 250)');
    await page.waitForTimeout(200);
    expect(await colour(), 'PLATE reduced motion: still no flash').toBe('rgb(247, 248, 250)');
  });

  test('⭐ POP PHONE — a tap on any part pops its card up from the screen\'s bottom, the part kept in view above it; ✕, Escape, a tap elsewhere or on the part again close it; another part swaps it', async ({ page }) => {
    // mutations: the card back under the parts' buttons → red (off the screen); the sheet not sticky → red; no scroll to
    // keep the part above it → red (the pipes); Escape, a tap elsewhere or the ✕ doing nothing → red
    await start(page);
    await openEngine(page, { tap: true });
    await expect(status(page)).toBeVisible();
    const parts: [name: string, x: number, y: number, title: string | RegExp][] = [
      ['the gauge', 54, 49, 'Loan level 50.0%'], ['the flywheel', 224, 58, /~\d+%$/], ['the motor', 308, 58, 'Live price'],
      ['the tape', 83, 248, 'Live price'], ['Coinbase\'s tube', 221, 244, 'Coinbase'], ['Strike\'s tube', 274, 244, 'Strike'],
      ['the red line', 219, 332, 'Liquidation $58,140'], ['the price', 333, 211, 'Bitcoin $100,000'],
      ['the liquidation price', 333, 352, 'Liquidation $58,140'], ['the piston', 240, 216, 'Bitcoin $100,000'],
      ['the pipes', 186, 483, 'This month'],
    ];
    for (const [name, x, y, title] of parts) {
      await toTop(page);
      // BL68 — v2's header, nameplate and status sit over the picture: a part low on it is brought onto the screen first
      const vh = page.viewportSize()!.height;
      const top0 = (await canvas(page).boundingBox())!;
      if (top0.y + y > vh - 60) {
        await page.evaluate((dy) => { document.body.scrollTop += dy; document.documentElement.scrollTop += dy; }, Math.ceil(top0.y + y - (vh - 60)));
        await page.waitForTimeout(150);
      }
      const c0 = (await canvas(page).boundingBox())!;
      await page.touchscreen.tap(c0.x + x, c0.y + y);
      const card = page.getByRole('dialog', { name: title });
      await expect(card, `POP PHONE ${name}: its card, all of it on the screen`).toBeInViewport({ ratio: 1 });
      const sheet = await rect(card);
      expect([sheet.left, sheet.right, page.viewportSize()!.height - sheet.bottom], `POP PHONE ${name}: a sheet, 8 px from the screen's edges`)
        .toEqual([8, 382, 8]);
      // the part stays in view, above it (the page moves just enough, smoothly)
      await expect.poll(async () => (await canvas(page).boundingBox())!.y + y + 10 <= (await rect(card)).top,
        { message: `POP PHONE ${name}: the part above the sheet` }).toBe(true);
      expect((await canvas(page).boundingBox())!.y + y, `POP PHONE ${name}: the part still on the screen`).toBeGreaterThan(0);
      await page.waitForTimeout(400);   // past the moment a press is taken for one aimed at what was there before
      await card.getByRole('button', { name: 'Close' }).tap();
      await expect(page.getByRole('dialog'), `POP PHONE ${name}: the ✕ closes it`).toHaveCount(0);
    }
    // the other ways out, and a swap
    // BL68 — v2's header, nameplate and status sit over the picture: the picture is brought to the screen's top before a
    // part low on it is tapped, so the part stays clear of an open sheet; every tap reads the picture where it is now
    const up = async (): Promise<void> => {
      const b = (await canvas(page).boundingBox())!;
      await page.evaluate((dy) => { document.body.scrollTop += dy; document.documentElement.scrollTop += dy; }, Math.round(b.y - 8));
      await page.waitForTimeout(150);
    };
    const tapAt = async (x: number, y: number): Promise<void> => {
      const b = (await canvas(page).boundingBox())!;
      await page.touchscreen.tap(b.x + x, b.y + y);
    };
    await toTop(page);
    await up();
    const gauge = page.getByRole('dialog', { name: 'Loan level 50.0%' });
    await tapAt(54, 49);
    await expect(gauge).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(gauge, 'POP PHONE Escape closes it').toHaveCount(0);
    await tapAt(54, 49);
    await expect(gauge).toBeVisible();
    await status(page).tap();
    await expect(gauge, 'POP PHONE a tap elsewhere closes it').toHaveCount(0);
    await up();
    await tapAt(54, 49);
    await expect(gauge).toBeVisible();
    await tapAt(130, 100);   // no part there (and above any sheet)
    await expect(gauge, 'POP PHONE a tap on no part closes it').toHaveCount(0);
    await tapAt(54, 49);
    await tapAt(274, 244);
    await expect(page.getByRole('dialog', { name: 'Strike' }), 'POP PHONE another part swaps it').toBeVisible();
    await expect(page.getByRole('dialog'), 'POP PHONE one card at a time').toHaveCount(1);
    await tapAt(274, 244);
    await expect(page.getByRole('dialog'), 'POP PHONE the part again closes it').toHaveCount(0);
  });

  test('⭐ POP COMPUTER — on a computer a part\'s card opens beside the part, on the screen, never over it; a part\'s button opens it beside the button; Escape closes it', async ({ browser, baseURL }) => {
    // mutations: the card where it was (under the buttons) → red (off the screen); placed over the part → red
    const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    try {
      await start(page);
      await openEngine(page);
      await expect(status(page)).toBeVisible();
      // BL61 step 2 — the Micro · Macro switch sits over the status, so on an 800 px screen the picture's foot is under
      // the fold: bring the picture on screen first, as a hand would
      await expect(page.getByRole('region', { name: 'Engine', exact: true }).getByText('Engine', { exact: true }), 'POP COMPUTER on a computer the card says its name').toBeVisible();
      await expect(page.locator('[data-engine-status]'), 'POP COMPUTER …and its two sentences over the picture').toContainText('Coinbase sells coins to repay the loan only if bitcoin falls below $58,140.');
      await expect(page.locator('[data-engine-under]')).toHaveCount(0);
      await canvas(page).scrollIntoViewIfNeeded();
      const c = (await canvas(page).boundingBox())!;
      expect(c.width, 'POP COMPUTER premise: the canvas at its widest').toBe(700);
      expect(c.y + 510, 'POP COMPUTER premise: the pipes are on the screen').toBeLessThanOrEqual(800);
      for (const [name, x, y, w, h, title] of [
        ['the gauge', 14, 9, 80, 80, 'Loan level 50.0%'], ['the price', 630, 196, 62, 30, 'Bitcoin $100,000'],
        ['Coinbase\'s tube', 487, 110, 83, 268, 'Coinbase'], ['the pipes', 0, 456, 700, 54, 'This month'],
      ] as const) {
        await page.mouse.click(c.x + x + w / 2, c.y + y + h / 2);
        const card = page.getByRole('dialog', { name: title });
        await expect(card, `POP COMPUTER ${name}: its card, all of it on the screen`).toBeInViewport({ ratio: 1 });
        const r = await rect(card);
        expect(r.width, `POP COMPUTER ${name}: a card, not a sheet`).toBe(330);
        const part = { left: c.x + x, top: c.y + y, right: c.x + x + w, bottom: c.y + y + h };
        const covers = r.left < part.right && r.right > part.left && r.top < part.bottom && r.bottom > part.top;
        const wide = w >= 330;   // a part wider than any card: the card is centred over it, as the prototypes do
        expect(covers && !wide, `POP COMPUTER ${name}: beside the part, never over it`).toBe(false);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog'), `POP COMPUTER ${name}: Escape closes it`).toHaveCount(0);
      }
      const parts = page.getByRole('group', { name: "The engine's parts" });
      expect((await parts.boundingBox())!.width, 'POP COMPUTER the parts\' buttons in sight on a computer (BL67)').toBeGreaterThan(200);
      const btn = parts.getByRole('button', { name: 'Strike' });
      await btn.click();
      const card = page.getByRole('dialog', { name: 'Strike' });
      await expect(card, 'POP COMPUTER from a button: on the screen').toBeInViewport({ ratio: 1 });
      const b = (await btn.boundingBox())!;
      const r = await rect(card);
      expect(r.bottom <= b.y - 9 || r.top >= b.y + b.height + 9, 'POP COMPUTER from a button: above it or under it').toBe(true);
    } finally {
      await ctx.close();
    }
  });

  test('⭐ READ — the tape reads out as the Dashboard\'s chart: a finger sliding along it, kept where it lets go until the next touch; an up-and-down stroke still scrolls; a tap still opens its card; a mouse\'s goes with it; the edge swipe still leaves', async ({ page }) => {
    // mutations: a finger reads nothing → red; its readout gone on letting go → red; a mouse's kept off the tape → red
    await page.emulateMedia({ reducedMotion: 'reduce' });   // one still frame a scene: what changes is the readout alone
    await start(page);
    await openEngine(page, { tap: true });
    await expect(status(page)).toBeVisible();
    await page.waitForTimeout(300);
    const plain = await pixels(page);
    const c = (await canvas(page).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent',
      { type, touchPoints: x === undefined ? [] : [{ x: c.x + x, y: c.y + y! }] });
    await touch('touchStart', 30, 250);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', 30 + i * 10, 250 + (i % 2)); await page.waitForTimeout(16); }
    await expect.poll(() => pixels(page), { message: 'READ a finger sliding along the tape reads it' }).not.toBe(plain);
    await touch('touchEnd');
    await page.waitForTimeout(300);
    const kept = await pixels(page);
    expect(kept, 'READ it stays where the finger let go').not.toBe(plain);
    await expect(page.getByRole('dialog'), 'READ a readout opens no card').toHaveCount(0);
    await page.touchscreen.tap(c.x + 130, c.y + 100);   // no part there (and above any sheet)
    await expect.poll(() => pixels(page), { message: 'READ the next touch takes it away' }).toBe(plain);
    // an up-and-down stroke from the tape scrolls the page and reads nothing. The page needs room to scroll: with the
    // parts' row out of sight on a phone (BL67) the face is about this phone's height, so the test gives it some.
    await page.evaluate(() => { const room = document.createElement('div'); room.style.height = '600px'; document.body.appendChild(room); });
    expect(await page.evaluate(() => document.body.scrollHeight - document.body.clientHeight), 'READ premise: room to scroll').toBeGreaterThan(100);
    await toTop(page);
    await touch('touchStart', 83, 330);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', 83 + (i % 2), 330 - i * 18); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await expect.poll(() => scrolled(page), { message: 'READ an up-and-down stroke scrolls the page' }).toBeGreaterThan(40);
    expect(await pixels(page), 'READ …and reads nothing').toBe(plain);
    await toTop(page);
    const c2 = (await canvas(page).boundingBox())!;
    await page.touchscreen.tap(c2.x + 83, c2.y + 248);
    await expect(page.getByRole('dialog', { name: 'Live price' }), 'READ a tap on the tape still opens its card').toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('dialog', { name: 'Live price' }), 'READ its card says how to read it')
      .toContainText('Slide a finger along the tape, or point at it, to read its price at any moment.');
    await page.keyboard.press('Escape');
    // a mouse: over the tape it reads; off it, gone — the card's sheet may have moved the page (BL68's taller top)
    const c3 = (await canvas(page).boundingBox())!;
    await page.mouse.move(c3.x + 100, c3.y + 250);
    await expect.poll(() => pixels(page), { message: 'READ a mouse over the tape reads it' }).not.toBe(plain);
    await page.mouse.move(c3.x + 130, c3.y + 100);   // still on the picture, off the tape (no part there: no ring)
    await expect.poll(() => pixels(page), { message: 'READ off the tape, gone' }).toBe(plain);
    await page.mouse.move(c3.x + 100, c3.y + 250);
    await expect.poll(() => pixels(page), { message: 'READ back over it' }).not.toBe(plain);
    await page.mouse.move(c3.x + 186, c3.y - 40);
    await expect.poll(() => pixels(page), { message: 'READ off the picture, gone' }).toBe(plain);
    // BL67 — the Engine is a page of the header, no longer a face: a stroke from the screen's edge across the tape starts
    // off the picture, so it reads nothing, and the page stays (the header's pages are its way out)
    const y = c2.y + 250;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 8, y }] });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 8 + (260 * i) / 12, y }] });
      await page.waitForTimeout(8);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('region', { name: 'Engine', exact: true }), 'READ the edge stroke: the page stays').toBeVisible();
    await expect.poll(() => pixels(page), { message: 'READ the edge stroke reads nothing' }).toBe(plain);
  });
});

/** The face's page at its top — the app scrolls <body>, a browser may scroll the document (utils/pageTop). */
async function toTop(page: Page): Promise<void> {
  await page.evaluate(() => { document.body.scrollTop = 0; document.documentElement.scrollTop = 0; });
  await page.waitForTimeout(150);
}
/** How far the page is scrolled, whichever box scrolls it. */
const scrolled = (page: Page): Promise<number> => page.evaluate(() => document.body.scrollTop + document.documentElement.scrollTop);
/** A box on the screen. */
const rect = (l: Locator): Promise<{ left: number; top: number; right: number; bottom: number; width: number }> =>
  l.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }; });
