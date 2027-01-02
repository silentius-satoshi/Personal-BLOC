import { test, expect, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import { STORE_VERSION, openAlmanacFace } from './helpers';

/**
 * The Engine · Macro (BL61 step 2, BL69) — the whole machine, today to the plan's end: the switch, the month's status
 * and the alignment bar, the flywheel, the plan as a chart, the loans at support, the two tanks, and a player to travel by.
 * Hermetic, as `engine.spec.ts`: Playwright's clock fixed at 23 Nov 2026 (so "Today" is Nov 2026 and month 14 is Jan
 * 2028), the spot price aborted (a manual $100,000 is seeded), the candles stubbed, the price history aborted. Round
 * synthetic figures: $50,000 on 1 ₿ at Coinbase (10% APR, nothing accrues), $10,000 on 0.5 ₿ at Strike, a $25,000 line.
 *
 * Every word asserted here was worked out first from the page on this seed (Playwright can't import src/): today is
 * Micro's own status under "Today: " — the liquidation price $50,000 ÷ (1 ₿ × 86%) = $58,140, a 41.86% buffer — and at
 * support ($67,175 today) Coinbase's loan would be 74.4%, over the plan's 45% limit. On the Support path the price sits
 * on support from next month: by Jan 2028 (month 14) it is $97,022, Coinbase is 48.4% there and income still pays the
 * bills; by the last month, Nov 2031, the line pays them. Each assertion carries its tag.
 *
 * The picture's places are the scene's at the 372 px canvas this phone draws (`macroLayout` — the chart runs from x 8 to
 * 364, so month m of 60 is at 8 + m ÷ 60 × 356; the flywheel's hub is at 66, 80). A finger's stroke is a real touch (CDP,
 * as `engine.spec.ts`), so the page takes an up-and-down one as a phone does.
 */
const NOW = new Date('2026-11-23T12:00:00');
const seedOf = (over: Record<string, unknown> = {}): string => `
  window.__APP_BOOTED = true;
  if (!sessionStorage.getItem('e2e-engine-seeded')) {
    sessionStorage.setItem('e2e-engine-seeded', '1');
    localStorage.setItem('personal-bloc-store', JSON.stringify({
      state: { onboardingComplete: true, simpleMode: true, simpleView: 'daily', btcPriceMode: 'manual', btcPrice: 100000,
        hasCbLoan: true, cbLoanBalance: 50000, cbLoanBalanceAsOf: null, cbCollateralBtc: 1, cbAprPct: 10,
        strikeCollateralBtc: 0.5, advisorActualBlocBalance: 10000, creditLine: 25000, ...${JSON.stringify(over)} },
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
/** A short invented price history, for the test that opens the Decision face (as `decisionSections.spec.ts`). */
const HISTORY = JSON.stringify({ values: [{ x: 1230940800, y: 0.1 }, { x: 1600000000, y: 10000 }, { x: 1780000000, y: 90000 }] });

const TODAY = 'Today: 41.86% buffer to the liquidation price';
const TODAY_ARIA = 'The whole machine, at today, on the Support path. The 4-year cycle is rising. Bitcoin is $100,000. '
  + 'At support: Coinbase 74% · Strike 30%. The line has paid $0 of bills so far. Cold storage holds ₿0.000.';
const M14 = 'Jan 2028: 43.72% buffer to the liquidation price';
const M14_ARIA = 'The whole machine, at Jan 2028, on the Support path. The 4-year cycle is rising. Bitcoin is $97,022. '
  + "At support: Coinbase 48% · Strike 28%. Income pays this month's bills. The line has paid $0 of bills so far. Cold storage holds ₿0.000.";
const LAST = 'Nov 2031: 54.65% buffer to the liquidation price';

async function start(page: Page, opts: { seed?: Record<string, unknown>; history?: boolean | string } = {}): Promise<void> {
  await page.clock.setFixedTime(NOW);
  await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.abort());
  await page.route(/\/api\/btc-candles/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(candles()) }));
  if (opts.history) {
    const body = opts.history === true ? HISTORY : opts.history;
    await page.route(/blockchain\.info/, (r) => r.fulfill({ contentType: 'application/json', body }));
  } else {
    await page.route(/blockchain\.info|\/api\/btc-history/, (r) => r.abort());
  }
  await page.addInitScript(seedOf(opts.seed));
  await page.goto('/');
  await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
}
const header = (page: Page, name: string): Locator => page.locator('[data-owner-header]').getByLabel(name, { exact: true });
const views = (page: Page): Locator => page.getByRole('group', { name: 'Engine view' });
const macro = (page: Page): Locator => page.locator('canvas[data-engine-macro]');
const month = (page: Page): Promise<number> => macro(page).getAttribute('data-month').then(Number);
const heading = (page: Page, text: string): Locator => page.getByRole('heading', { name: text, exact: true });
const scrub = (page: Page): Locator => page.getByRole('slider', { name: 'Travel through the plan, month by month' });
const when = (page: Page): Locator => page.locator('[data-engine-when]');
const board = (page: Page): Locator => page.locator('[data-engine-board]');
const lamp = (page: Page, k: 'outside' | 'engine' | 'plan'): Locator => board(page).locator(`[data-lamp="${k}"]`);
const playBtn = (page: Page): Locator => page.locator('[data-engine-player] [data-playing]');
const seg = (page: Page, group: string, name: string): Locator => page.getByRole('group', { name: group }).getByRole('button', { name, exact: true });

async function openMacro(page: Page, opts: { seed?: Record<string, unknown>; history?: boolean | string } = {}): Promise<void> {
  await start(page, opts);
  await header(page, 'Engine').click();
  await views(page).getByRole('button', { name: /^Macro/ }).click();
  await expect(macro(page)).toBeVisible();
}
/** Micro's words as a phone shows them: the level and the buffer over the picture, its two sentences under it, and the
 *  Dashboard's at-support line — in Macro's order, which keeps all four over its picture. */
async function microWords(page: Page): Promise<string[]> {
  const over = page.locator('[data-engine-status]');
  const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();
  return [flat(await over.locator('> span').innerText()), flat(await over.locator('h1').innerText()),
    flat(await page.locator('[data-engine-under]').innerText()), flat(await over.locator('p').innerText())];
}
const underToday = ([level, buffer, said, support]: string[]): string => `${level}\nToday: ${buffer}\n\n${said}\n\n${support}`;
/** Everything the browser keeps for the app, to see that Macro wrote nothing — but for what other parts keep as the test
 *  passes through them: the header's own page (`simpleView`) and the Dashboard chart's cache of public prices. */
const kept = (page: Page): Promise<string> => page.evaluate(() => JSON.stringify([localStorage, sessionStorage].map((box) =>
  Object.keys(box).filter((k) => k !== 'bloc-btc-candles').sort().map((k) => {
    const v = box.getItem(k) ?? '';
    if (k !== 'personal-bloc-store') return [k, v];
    const store = JSON.parse(v) as { state: Record<string, unknown> };
    delete store.state.simpleView;
    return [k, JSON.stringify(store)];
  }))));
/** The canvas as an image, to see whether it moved. */
const pixels = (page: Page): Promise<string> => macro(page).evaluate((c: HTMLCanvasElement) => c.toDataURL());
/** The frames asked for in half a second — the frame loop's own pace. */
const frames = (page: Page): Promise<number> => page.evaluate(() => new Promise<number>((res) => {
  let n = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb: FrameRequestCallback) => { n++; return raf(cb); };
  setTimeout(() => { window.requestAnimationFrame = raf; res(n); }, 500);
}));
/** Init script (OFF SCREEN): every IntersectionObserver the page makes is kept with its callback and what it watches —
 *  `e2e/liveChart.spec.ts`'s own — so a test can hand the canvas's observer a batch, as one callback can bring after a fling. */
const KEEP_OBSERVERS = `
  (() => {
    const Real = window.IntersectionObserver;
    const made = [];
    window.__observers = made;
    window.IntersectionObserver = class extends Real {
      constructor(cb, opts) { super(cb, opts); made.push({ io: this, cb, targets: [] }); }
      observe(el) { made.find((o) => o.io === this).targets.push(el); super.observe(el); }
    };
  })();
`;
/** One callback, two entries — "on, then off" — handed to the canvas's own observer, as a browser can after a fling
 *  through it. False if the page kept no observer watching the canvas. */
const fling = (page: Page): Promise<boolean> => macro(page).evaluate((cv) => {
  interface Kept { io: IntersectionObserver; cb: IntersectionObserverCallback; targets: Element[] }
  const kept = ((window as unknown as { __observers?: Kept[] }).__observers ?? []).filter((o) => o.targets.includes(cv)).pop();
  if (kept === undefined) return false;
  const now = performance.now();
  const entry = (isIntersecting: boolean, time: number): IntersectionObserverEntry =>
    ({ isIntersecting, intersectionRatio: isIntersecting ? 1 : 0, target: cv, time }) as unknown as IntersectionObserverEntry;
  kept.cb([entry(true, now - 16), entry(false, now)], kept.io);
  return true;
});
/** How far the page is scrolled, whichever box scrolls it. */
const scrolled = (page: Page): Promise<number> => page.evaluate(() => document.body.scrollTop + document.documentElement.scrollTop);
async function toTop(page: Page): Promise<void> {
  await page.evaluate(() => { document.body.scrollTop = 0; document.documentElement.scrollTop = 0; });
  await page.waitForTimeout(150);
}
/** The chart's x for month m of `months`, on the 372 px canvas (`monthX`). */
const chartX = (m: number, months = 60): number => 8 + (m / months) * 356;

test.describe('the Engine · Macro (BL61 step 2)', () => {
  test('⭐ SWITCH — the Engine opens on Micro; the switch opens Macro and names where it goes; the view is kept for the session, never stored', async ({ page }) => {
    // mutations: the Engine opening on Macro → red; the view written to the store → red; Micro's try row left under Macro → red
    await start(page);
    await header(page, 'Engine').click();
    const micro = views(page).getByRole('button', { name: /^Micro/ });
    const mac = views(page).getByRole('button', { name: /^Macro/ });
    await expect(micro, 'SWITCH opens on Micro').toHaveAttribute('aria-pressed', 'true');
    await expect(micro, 'SWITCH Micro, named').toHaveText('MicroUp close · right now');
    await expect(mac, 'SWITCH Macro names its last year: five years on').toHaveText('MacroZoomed out · to 2031');
    await expect(heading(page, '41.86% buffer to the liquidation price'), 'SWITCH Micro\'s status').toBeVisible();
    await expect(macro(page), 'SWITCH no Macro picture under Micro').toHaveCount(0);
    const before = await kept(page);

    await mac.click();
    await expect(mac).toHaveAttribute('aria-pressed', 'true');
    await expect(heading(page, TODAY), 'SWITCH Macro opens on today, and says so').toBeVisible();
    await expect(macro(page), 'SWITCH the whole machine, said').toHaveAttribute('aria-label', TODAY_ARIA);
    expect(await month(page), 'SWITCH at today').toBe(0);
    await expect(page.locator('[data-engine-status]'), 'SWITCH Macro\'s status block').toHaveAttribute('data-engine-view', 'macro');
    await expect(page.getByRole('group', { name: 'Try a price' }), 'SWITCH Micro\'s try row is Micro\'s').toHaveCount(0);
    await expect(page.getByText('Your saved plan, run on this path: a model, not a forecast. Nothing here is saved.'), 'SWITCH the note').toBeVisible();
    // drawn: the canvas is not blank
    expect((await pixels(page)).length, 'SWITCH drawn').toBeGreaterThan(20_000);

    // kept for the session: another page of the header and back
    await header(page, 'Dashboard').click();
    await expect(macro(page)).toHaveCount(0);
    await header(page, 'Engine').click();
    await expect(heading(page, TODAY), 'SWITCH still Macro on coming back').toBeVisible();
    await expect(mac).toHaveAttribute('aria-pressed', 'true');

    // back to Micro: its own status, its own picture
    await micro.click();
    await expect(heading(page, '41.86% buffer to the liquidation price'), 'SWITCH back to Micro').toBeVisible();
    await expect(macro(page)).toHaveCount(0);
    await mac.click();
    await expect(heading(page, TODAY)).toBeVisible();

    // never stored: nothing the browser keeps has changed, and a reload opens on Micro
    expect(await kept(page), 'SWITCH nothing written').toBe(before);
    await page.reload();
    await expect(header(page, 'Engine')).toBeVisible({ timeout: 15_000 });
    await header(page, 'Engine').click();
    await expect(views(page).getByRole('button', { name: /^Micro/ }), 'SWITCH a reload opens on Micro').toHaveAttribute('aria-pressed', 'true');
    await expect(heading(page, '41.86% buffer to the liquidation price')).toBeVisible();
    await expect(macro(page)).toHaveCount(0);
  });

  test('⭐ TODAY — Macro\'s month 0 is Micro\'s own status under "Today: ", with the Dashboard\'s at-support line; nothing has flowed yet', async ({ page }) => {
    // mutation: Macro's today built from the run's first row instead of Micro's card → the two statuses part → red
    await start(page);
    await header(page, 'Engine').click();
    const status = page.locator('[data-engine-status]');
    const words = await microWords(page);
    expect(words, 'TODAY premise: Micro\'s status on this seed').toEqual(['Safe', '41.86% buffer to the liquidation price',
      "Coinbase sells coins to repay the loan only if bitcoin falls below $58,140. The loan is 50.0% of the coins' value; its limit is 86.0%.",
      "If BTC were at support ($67,175): 74.4% LTV — over the plan's 45% limit"]);
    await views(page).getByRole('button', { name: /^Macro/ }).click();
    await expect(heading(page, TODAY)).toBeVisible();
    const macroText = await status.innerText();
    // the same words, the month named — then the alignment bar
    expect(macroText.startsWith(underToday(words)), `TODAY Macro's status is Micro's under "Today: " — got ${JSON.stringify(macroText)}`).toBe(true);
    await expect(status.locator('[data-over]'), 'TODAY over the plan\'s limit at support: said in amber').toHaveAttribute('data-over', 'true');
    await expect(when(page), 'TODAY the player\'s date').toHaveText('Today · $100K');
    await expect(page.getByRole('button', { name: 'Back to today' }), 'TODAY already there').toBeDisabled();
    await expect(scrub(page), 'TODAY the slider: today to month 60').toHaveAttribute('max', '60');
    await expect(scrub(page)).toHaveValue('0');
    await expect(scrub(page), 'TODAY the slider says the month').toHaveAttribute('aria-valuetext', 'Today');
    await expect(playBtn(page), 'TODAY Play names where it goes').toHaveAttribute('aria-label', 'Play the plan to 2031');
  });

  test('⭐ TODAY — with a move to make this month, Macro\'s today is still the position as it stands: the status, the loans at support and the key all say today\'s, and next month the plan\'s', async ({ page }) => {
    // mutation: Macro's today read from the run's opening (the position after the move) → the status loses the move's clause
    // and the picture reads Coinbase already within the limit → red
    // 2 ₿ on Strike with nothing drawn: this month's move sends what the line doesn't need to Coinbase, enough to bring it within
    const seed = { strikeCollateralBtc: 2, advisorActualBlocBalance: 0 };
    await start(page, { seed });
    await header(page, 'Engine').click();
    const status = page.locator('[data-engine-status]');
    const words = await microWords(page);
    expect(words[3], 'TODAY premise: Micro names this month\'s move').toBe(
      "If BTC were at support ($67,175): 74.4% LTV — over the plan's 45% limit; this month's move brings it within");
    await views(page).getByRole('button', { name: /^Macro/ }).click();
    await expect(heading(page, TODAY)).toBeVisible();
    expect((await status.innerText()).startsWith(underToday(words)), 'TODAY Macro\'s status is Micro\'s, the move\'s clause too').toBe(true);
    await expect(status.locator('[data-over]'), 'TODAY over the limit, as it stands').toHaveAttribute('data-over', 'true');
    await expect(macro(page), 'TODAY the picture reads the same position: Coinbase at support as the status says it; nothing owed on Strike')
      .toHaveAttribute('aria-label', /Bitcoin is \$100,000\. At support: Coinbase 74%\. /);
    // a month on, the plan's month-end: after the move, within the limit — and no move's clause
    await scrub(page).fill('1');
    await expect(status.locator('[data-over]'), 'TODAY next month, after the move: within').toHaveAttribute('data-over', 'false');
    await expect(status.locator('[data-over]')).toHaveText(/LTV — within the plan's 45% limit$/);
    const at1 = /At support: Coinbase (\d+)%/.exec((await macro(page).getAttribute('aria-label')) ?? '');
    expect(at1, 'TODAY next month the picture reads the plan').not.toBeNull();
    expect(Number(at1![1]), 'TODAY …within the limit').toBeLessThanOrEqual(45);
    // back to today: as it stands again
    await page.getByRole('button', { name: 'Back to today' }).click();
    await expect(macro(page)).toHaveAttribute('aria-label', /At support: Coinbase 74%\. /);
  });

  test('⭐ BOARD — one bar: the verdict and which are out, then Outside · Engine · Plan, each a button; a pressed lamp puts its reading in the bar, which keeps its height', async ({ page }) => {
    // mutations: a lamp's level from another lamp's figures → red; the bar growing a row when a lamp is pressed → red
    await openMacro(page);
    const b = board(page);
    await expect(b, 'BOARD today: a typed price is nothing to check, the loans are safe, the plan pays every bill').toHaveAttribute('data-verdict', 'ok');
    const cell = b.locator('[data-engine-cell]');
    await expect(cell, 'BOARD the verdict, and which are out').toHaveText('Alignedall three in line');
    await expect(lamp(page, 'outside'), 'BOARD Outside: no market price to read').toHaveAttribute('data-level', 'idle');
    await expect(lamp(page, 'outside')).toHaveAttribute('aria-label', 'Outside: the price is one you typed: no live price to check.');
    await expect(lamp(page, 'engine')).toHaveAttribute('data-level', 'ok');
    await expect(lamp(page, 'engine'), 'BOARD Engine: the Dashboard\'s levels').toHaveAttribute('aria-label',
      "Engine: Coinbase's loan is 50.0% of its coins' value (Safe); Strike's loan is 20.0% of its coins' value (Safe).");
    await expect(lamp(page, 'plan')).toHaveAttribute('data-level', 'ok');
    await expect(lamp(page, 'plan'), 'BOARD Plan: the whole run').toHaveAttribute('aria-label', 'Plan: on this path every bill is paid and no coins are sold.');
    await expect(b.getByText('Alignment: Aligned.', { exact: true }), 'BOARD the verdict for a screen reader').toHaveCount(1);
    // one bar, the prototype's: 52 px on a phone, each lamp a full-size target
    const h0 = (await b.boundingBox())!.height;
    expect(h0, 'BOARD one bar').toBe(52);
    for (const k of ['outside', 'engine', 'plan'] as const) {
      const box = (await lamp(page, k).boundingBox())!;
      expect(Math.min(box.width, box.height), `BOARD ${k}: a full-size target`).toBeGreaterThanOrEqual(44);
    }
    // a pressed lamp: its reading over its name, in the bar — and the bar keeps its height
    await lamp(page, 'engine').click();
    await expect(lamp(page, 'engine')).toHaveAttribute('aria-pressed', 'true');
    await expect(cell, 'BOARD the pressed lamp\'s reading').toHaveText('50% loan levelEngine');
    expect((await b.boundingBox())!.height, 'BOARD the bar keeps its height').toBe(h0);
    await lamp(page, 'outside').click();
    await expect(cell).toHaveText('your priceOutside');
    await expect(lamp(page, 'engine'), 'BOARD one lamp at a time').toHaveAttribute('aria-pressed', 'false');
    await lamp(page, 'plan').click();
    await expect(cell).toHaveText('every bill paidPlan');
    await lamp(page, 'plan').click();
    await expect(cell, 'BOARD pressed again: the verdict').toHaveText('Alignedall three in line');
    // travelling: Outside reads the plan's own zone that month, and the pressed reading follows the month
    await lamp(page, 'outside').click();
    await scrub(page).fill('14');
    await expect(cell, 'BOARD a travelled month: the price against support').toHaveText('at supportOutside');
    await expect(lamp(page, 'outside')).toHaveAttribute('data-level', 'ok');
    await expect(lamp(page, 'outside')).toHaveAttribute('aria-label', 'Outside: the price is at support (Buy with the line).');
  });

  test('⭐ TRAVEL — the slider travels month by month: the status, the picture and the date name one month; the status keeps its height, so the machine never jumps; Back to today', async ({ page }) => {
    // mutations: the status and the player naming different months → red; the at-support line dropped once within the limit (the machine jumps up) → red
    await openMacro(page);
    const status = page.locator('[data-engine-status]');
    /** How far the picture's top is under the switch's: the page may scroll, the picture must not move in it. */
    const drop = async (): Promise<number> => (await macro(page).boundingBox())!.y - (await views(page).boundingBox())!.y;
    const drop0 = await drop();
    await scrub(page).fill('14');
    await expect(heading(page, M14), 'TRAVEL month 14 is Jan 2028').toBeVisible();
    expect(await month(page)).toBe(14);
    await expect(when(page), 'TRAVEL the player names the same month, and the path\'s price').toHaveText('Jan 2028 · $97.0K');
    await expect(scrub(page)).toHaveAttribute('aria-valuetext', 'Jan 2028');
    await expect(macro(page), 'TRAVEL the picture, said').toHaveAttribute('aria-label', M14_ARIA);
    await expect(status, 'TRAVEL the row\'s own status, in Micro\'s sentence').toContainText(
      "Coinbase sells coins to repay the loan only if bitcoin falls below $54,604. The loan is 48.4% of the coins' value; its limit is 86.0%.");
    await expect(status.locator('[data-over]'), 'TRAVEL at support that month: on the line, so the loan is as it stands').toHaveText(
      "If BTC were at support ($97,022): 48.4% LTV — over the plan's 45% limit");
    await expect(status.locator('[data-over]'), 'TRAVEL no move\'s clause on a travelled month').not.toContainText("this month's move");
    // the keyboard: a month a key
    await scrub(page).focus();
    await page.keyboard.press('ArrowRight');
    expect(await month(page), 'TRAVEL a key, a month').toBe(15);
    await page.keyboard.press('ArrowLeft');
    expect(await month(page)).toBe(14);
    // the last month: the line pays the bills now, and Coinbase is within the limit — said, not dropped
    await scrub(page).fill('60');
    await expect(heading(page, LAST), 'TRAVEL the last month').toBeVisible();
    await expect(when(page)).toHaveText('Nov 2031 · $282K');
    await expect(status.locator('[data-over]'), 'TRAVEL within the limit: the line stays, quietly').toHaveAttribute('data-over', 'false');
    await expect(status.locator('[data-over]')).toHaveText(/^If BTC were at support \(\$281,960\): 39\.0% LTV — within the plan's 45% limit$/);
    await expect(macro(page)).toHaveAttribute('aria-label', /At support: Coinbase 39%\. The line pays \$3,500 of this month's bills\. The line has paid \$117,952 of bills so far\./);
    // STEADY — the machine sits where it sat: today, over the limit, within it
    for (const m of ['0', '1', '14', '17', '18', '30', '60']) {
      await scrub(page).fill(m);
      await expect.poll(() => month(page)).toBe(Number(m));
      expect(await drop(), `STEADY month ${m}: the picture has not moved`).toBe(drop0);
    }
    // Back to today
    await scrub(page).fill('30');
    const back = page.getByRole('button', { name: 'Back to today' });
    await expect(back).toBeEnabled();
    await back.click();
    await expect(heading(page, TODAY), 'TRAVEL back to today').toBeVisible();
    expect(await month(page)).toBe(0);
    await expect(back).toBeDisabled();
  });

  test('⭐ PLAY — Play runs the plan month by month and stops at its end; Pause holds the month; at the end it offers to play again; three speeds, the prototype\'s 2× first', async ({ page }) => {
    // mutations: Play running past the last month → red; Pause losing the month → red; the end still saying "Play the plan to 2031" → red
    await openMacro(page);
    const play = playBtn(page);
    await expect(seg(page, 'Speed', '2×'), 'PLAY opens at the prototype\'s speed').toHaveAttribute('aria-pressed', 'true');
    expect(await play.evaluate((b) => b.getAnimations().length), 'PLAY until it has played once, Play beckons').toBeGreaterThan(0);
    await seg(page, 'Speed', '4×').click();
    await expect(seg(page, 'Speed', '4×')).toHaveAttribute('aria-pressed', 'true');
    await play.click();
    await expect(play, 'PLAY playing').toHaveAttribute('data-playing', 'true');
    await expect(play).toHaveAttribute('aria-label', 'Pause');
    expect(await play.evaluate((b) => b.getAnimations().length), 'PLAY played once: no more beckoning').toBe(0);
    await expect.poll(() => month(page), { message: 'PLAY the months go by' }).toBeGreaterThan(4);
    const reached = await month(page);
    await play.click();
    await expect(play, 'PLAY paused').toHaveAttribute('data-playing', 'false');
    await expect(play).toHaveAttribute('aria-label', 'Play the plan to 2031');
    const held = await month(page);
    expect(held, 'PLAY Pause stays on the month it reached').toBeGreaterThanOrEqual(reached);
    await page.waitForTimeout(400);
    expect(await month(page), 'PLAY Pause holds the month').toBe(held);
    expect(held, 'PLAY premise: paused inside the run').toBeLessThan(60);
    // on to the end: it stops there, and offers to play again
    await play.click();
    await expect.poll(() => month(page), { message: 'PLAY to the last month', timeout: 12_000 }).toBe(60);
    await expect(play, 'PLAY stops at the end').toHaveAttribute('data-playing', 'false');
    await expect(play, 'PLAY at the end: play it again').toHaveAttribute('aria-label', 'Play the plan again');
    await expect(heading(page, LAST)).toBeVisible();
    await page.waitForTimeout(300);
    expect(await month(page), 'PLAY never past the last month').toBe(60);
    // again: from today
    await play.click();
    await expect(play).toHaveAttribute('data-playing', 'true');
    await expect.poll(() => month(page), { message: 'PLAY again starts from today' }).toBeLessThan(40);
    // travelling by hand takes the plan from the player
    await scrub(page).fill('20');
    await expect(play, 'PLAY a hand on the slider pauses it').toHaveAttribute('data-playing', 'false');
    await page.waitForTimeout(300);
    expect(await month(page)).toBe(20);
  });

  test('⭐ HAND — a finger dragged along the chart travels, a tap goes to that month, an up-and-down stroke still scrolls the page; a mouse drags it too; a turn of the flywheel travels, and the page stays put under it', async ({ page }) => {
    // mutations: any touch on the chart travelling (the page can't be scrolled past it) → red; the wheel's handle letting the page scroll → red
    await page.emulateMedia({ reducedMotion: 'reduce' });   // one still frame a scene
    await openMacro(page);
    await toTop(page);
    await macro(page).scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    let c = (await macro(page).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent',
      { type, touchPoints: x === undefined ? [] : [{ x: c.x + x, y: c.y + y! }] });
    // a sideways stroke along the chart: the plan follows the finger, to month 30
    await touch('touchStart', chartX(5), 260);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', chartX(5) + ((chartX(30) - chartX(5)) * i) / 10, 260 + (i % 2)); await page.waitForTimeout(16); }
    await expect.poll(() => month(page), { message: 'HAND a finger along the chart travels' }).toBe(30);
    await touch('touchEnd');
    await expect(page.getByRole('heading', { name: /^May 2029: / }), 'HAND month 30 is May 2029').toBeVisible();
    // an up-and-down stroke from the chart scrolls the page, and travels nowhere
    const at = await scrolled(page);
    c = (await macro(page).boundingBox())!;
    await touch('touchStart', chartX(45), 300);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', chartX(45) + (i % 2), 300 - i * 16); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await expect.poll(async () => Math.abs((await scrolled(page)) - at), { message: 'HAND an up-and-down stroke scrolls the page' }).toBeGreaterThan(40);
    expect(await month(page), 'HAND …and travels nowhere').toBe(30);
    // a tap goes to that month
    c = (await macro(page).boundingBox())!;
    await page.touchscreen.tap(c.x + chartX(45), c.y + 250);
    await expect.poll(() => month(page), { message: 'HAND a tap on the chart goes there' }).toBe(45);
    // v1.3: a finger's tap that wobbles a few pixels is still a tap — Micro's rule (mutation: "any move is no tap" → red)
    await touch('touchStart', chartX(10), 250);
    await touch('touchMove', chartX(10) + 6, 251);
    await touch('touchEnd');
    await expect.poll(() => month(page), { message: 'HAND a wobbly tap still goes there' }).toBeLessThanOrEqual(11);
    expect(await month(page), 'HAND …to the month under it').toBeGreaterThanOrEqual(10);
    // a mouse drags it
    c = (await macro(page).boundingBox())!;
    await page.mouse.move(c.x + chartX(45), c.y + 250);
    await page.mouse.down();
    await page.mouse.move(c.x + chartX(30), c.y + 252, { steps: 4 });
    await page.mouse.move(c.x + chartX(15), c.y + 250, { steps: 4 });
    await page.mouse.up();
    expect(await month(page), 'HAND a mouse drags the plan').toBe(15);
    // v1.3: let go off the canvas, the press still ends — a mouse back over the chart with no button travels nowhere
    // (mutation: no pointer capture on the chart → the press outlives the button → red)
    await page.mouse.move(c.x + chartX(15), c.y + 250);
    await page.mouse.down();
    await page.mouse.move(c.x + chartX(20), c.y + 250, { steps: 3 });
    await page.mouse.move(c.x - 5, c.y + 250, { steps: 6 });          // off the canvas's left edge, still pressed
    await page.mouse.up();
    const letGo = await month(page);
    await page.mouse.move(c.x + chartX(40), c.y + 250, { steps: 6 });  // back over the chart, no button
    await page.waitForTimeout(150);
    expect(await month(page), 'HAND let go off the canvas: back over the chart with no button, nothing travels').toBe(letGo);
    // v1.4 (Claude Code's m4): a mouse presses with its main button alone — a right-button drag travels nowhere, on the
    // chart or the wheel (mutation: no button check → red)
    await scrub(page).fill('15');
    await page.mouse.move(c.x + chartX(15), c.y + 250);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(c.x + chartX(35), c.y + 250, { steps: 6 });
    await page.mouse.up({ button: 'right' });
    expect(await month(page), 'HAND a right-button drag along the chart travels nowhere').toBe(15);
    await page.mouse.move(c.x + 66, c.y + 80 - 30);
    await page.mouse.down({ button: 'right' });
    for (let i = 1; i <= 8; i++) await page.mouse.move(c.x + 66 + Math.sin(i / 4) * 30, c.y + 80 - Math.cos(i / 4) * 30);
    await page.mouse.up({ button: 'right' });
    expect(await month(page), 'HAND …or round the wheel').toBe(15);
    // v1.4 (Claude Code's m3): a press that loses its pointer ends there — no travel after it, and no tap at its end
    // (mutation: no lost-capture handler → the press is left behind, and the moves after it travel → red)
    await page.evaluate(() => {
      const cv = document.querySelector('canvas[data-engine-macro]')!;
      cv.addEventListener('pointerdown', (e) => { (window as unknown as { __pid: number }).__pid = (e as PointerEvent).pointerId; }, { once: true });
    });
    await page.mouse.move(c.x + chartX(15), c.y + 250);
    await page.mouse.down();
    await page.mouse.move(c.x + chartX(18), c.y + 250, { steps: 2 });
    const before = await month(page);
    await macro(page).evaluate((cv) => cv.releasePointerCapture((window as unknown as { __pid: number }).__pid));   // the pointer is taken
    await page.mouse.move(c.x + chartX(40), c.y + 250, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    expect(await month(page), 'HAND a press that lost its pointer travels no further').toBe(before);
    await scrub(page).fill('15');
    // v1.5 (Claude Code's m3): a finger's press that loses its pointer is no tap either — its click comes after the loss
    // (mutation: the cancelled press read as a finger's wobble → the tap goes through, to month 40 → red). The 1 px move
    // makes the capture real first: a capture released before any event after the press was never held, and loses nothing.
    await page.evaluate(() => {
      const cv = document.querySelector('canvas[data-engine-macro]')!;
      cv.addEventListener('pointerdown', (e) => { (window as unknown as { __pid: number }).__pid = (e as PointerEvent).pointerId; }, { once: true });
    });
    c = (await macro(page).boundingBox())!;
    await touch('touchStart', chartX(40), 250);
    await touch('touchMove', chartX(40) + 1, 250);
    await page.waitForTimeout(30);
    await macro(page).evaluate((cv) => cv.releasePointerCapture((window as unknown as { __pid: number }).__pid));   // the pointer is taken
    await touch('touchEnd');
    await page.waitForTimeout(200);
    expect(await month(page), 'HAND a finger whose press lost its pointer taps nowhere').toBe(15);
    await touch('touchStart', chartX(40), 250);
    await touch('touchMove', chartX(40) + 1, 250);
    await page.waitForTimeout(30);
    await touch('touchEnd');
    await expect.poll(() => month(page), { message: 'HAND premise: the same touch, its pointer kept, taps there' }).toBe(40);
    await scrub(page).fill('15');
    // off the chart (the loans, the tanks) a tap travels nowhere
    await page.mouse.click(c.x + chartX(50), c.y + 420);
    await page.mouse.click(c.x + 90, c.y + 560);
    expect(await month(page), 'HAND a tap off the chart travels nowhere').toBe(15);

    // the flywheel: a turn of the hand carries the plan — clockwise on, back again, and all the way back to today
    await scrub(page).fill('0');
    c = (await macro(page).boundingBox())!;
    const hub = { x: c.x + 66, y: c.y + 80 };
    const round = async (from: number, to: number): Promise<void> => {
      const n = 12;
      for (let i = 1; i <= n; i++) {
        const a = from + ((to - from) * i) / n;      // 0 at the top, growing clockwise
        await page.mouse.move(hub.x + Math.sin(a) * 30, hub.y - Math.cos(a) * 30);
      }
    };
    await page.mouse.move(hub.x, hub.y - 30);
    await page.mouse.down();
    await round(0, Math.PI);                          // half a turn clockwise
    const on = await month(page);
    expect(on, 'HAND half a turn of the wheel: more than a year on').toBeGreaterThan(12);
    await round(Math.PI, Math.PI / 2);                // a quarter back
    const part = await month(page);
    expect(part, 'HAND a quarter back: earlier').toBeLessThan(on);
    expect(part).toBeGreaterThan(0);
    await round(Math.PI / 2, -Math.PI / 2);           // past where it started
    expect(await month(page), 'HAND back past the start: today, never before it').toBe(0);
    await page.mouse.up();
    await expect(heading(page, TODAY)).toBeVisible();
    // a finger that starts on the wheel turns it: the page stays put
    await toTop(page);
    await macro(page).scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    c = (await macro(page).boundingBox())!;
    const s0 = await scrolled(page);
    await touch('touchStart', 66 + 28, 80 - 10);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', 66 + 28, 80 - 10 + i * 9); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(200);
    expect(await scrolled(page), 'HAND a finger on the wheel never scrolls the page').toBe(s0);
    expect(await month(page), 'HAND …it turns the wheel').toBeGreaterThan(0);
  });

  test('⭐ PATHS — Support, Fair or the 4-year cycle; five, ten or twenty years; the month is kept inside the run; both are kept for the session, never stored', async ({ page }) => {
    // mutations: the horizon changing the switch's year but not the run → red; the path saved to the store → red
    await openMacro(page);
    const before = await kept(page);
    await expect(seg(page, 'Price path', 'Support'), 'PATHS opens on Support, as the Decision face').toHaveAttribute('aria-pressed', 'true');
    await expect(seg(page, 'How far', '5 yr'), 'PATHS …and five years').toHaveAttribute('aria-pressed', 'true');
    await scrub(page).fill('40');
    const support = await macro(page).getAttribute('aria-label');
    expect(support).toMatch(/^The whole machine, at Mar 2030, on the Support path\./);
    await seg(page, 'Price path', 'Fair').click();
    await expect(macro(page), 'PATHS Fair: another path, the same month').toHaveAttribute('aria-label', /^The whole machine, at Mar 2030, on the Fair path\./);
    expect(await macro(page).getAttribute('aria-label'), 'PATHS …and another price').not.toBe(support!.replace('Support path', 'Fair path'));
    await seg(page, 'Price path', '4-yr cycle').click();
    await expect(macro(page)).toHaveAttribute('aria-label', /^The whole machine, at Mar 2030, on the 4-yr cycle path\./);
    expect(await month(page), 'PATHS the month is kept').toBe(40);
    // twenty years: the switch, Play and the slider all go to 2046
    await seg(page, 'How far', '20 yr').click();
    await expect(views(page).getByRole('button', { name: /^Macro/ }), 'PATHS the switch names the new last year').toHaveText('MacroZoomed out · to 2046');
    await expect(playBtn(page)).toHaveAttribute('aria-label', 'Play the plan to 2046');
    await expect(scrub(page)).toHaveAttribute('max', '240');
    await scrub(page).fill('240');
    await expect(when(page), 'PATHS the last month of twenty years').toHaveText(/^Nov 2046 · \$/);
    // back to five: the month is held inside the run
    await seg(page, 'How far', '5 yr').click();
    await expect(scrub(page)).toHaveAttribute('max', '60');
    await expect.poll(() => month(page), { message: 'PATHS a shorter run holds the month inside it' }).toBe(60);
    await expect(when(page)).toHaveText(/^Nov 2031 · \$/);
    // kept for the session…
    await seg(page, 'How far', '10 yr').click();
    await header(page, 'Dashboard').click();
    await header(page, 'Engine').click();
    await expect(seg(page, 'Price path', '4-yr cycle'), 'PATHS the path, kept for the session').toHaveAttribute('aria-pressed', 'true');
    await expect(seg(page, 'How far', '10 yr'), 'PATHS the horizon too').toHaveAttribute('aria-pressed', 'true');
    expect(await month(page), 'PATHS the month starts at today each time the view opens').toBe(0);
    // …never stored
    expect(await kept(page), 'PATHS nothing written').toBe(before);
    await page.reload();
    await expect(header(page, 'Engine')).toBeVisible({ timeout: 15_000 });
    await header(page, 'Engine').click();
    await expect(views(page).getByRole('button', { name: /^Micro/ }), 'PATHS a reload opens on Micro').toHaveAttribute('aria-pressed', 'true');
    await views(page).getByRole('button', { name: /^Macro/ }).click();
    await expect(seg(page, 'Price path', 'Support'), 'PATHS a reload opens on Support').toHaveAttribute('aria-pressed', 'true');
    await expect(seg(page, 'How far', '5 yr')).toHaveAttribute('aria-pressed', 'true');
  });

  test('⭐ SAME PLAN — Macro\'s last month is the Decision face\'s: the same month named, the same coins in cold storage by the end', async ({ page }) => {
    // mutation: Macro run from other facts than THIS MONTH's (another opening, another move) → the two ends part → red
    // 3 ₿ behind the same Coinbase loan: coins to spare, so cold storage fills on the Support path
    await start(page, { seed: { cbCollateralBtc: 3 }, history: true });
    await page.getByLabel('Almanac').click();
    await openAlmanacFace(page, 'Decision');
    const move = page.getByRole('region', { name: "The support policy's move this month" });
    await expect(move).toBeVisible({ timeout: 8000 });
    const cold = move.getByRole('button', { name: /^Cold storage, / });
    await cold.click();
    const body = move.locator(`[id="${await cold.getAttribute('aria-controls')}"]`);
    await expect(body.getByText('Ahead, on the path below: Support', { exact: true }), 'SAME PLAN premise: the Decision face on Support').toBeVisible();
    const end = await body.innerText();
    const coins = /By the end\s+([\d.]+) ₿/.exec(end);
    const last = /([A-Z][a-z]{2} \d{4}), in 60 months/.exec(end);
    expect(coins, `SAME PLAN premise: the Decision face's cold storage by the end — got ${JSON.stringify(end)}`).not.toBeNull();
    expect(last, 'SAME PLAN premise: …and its last month, sixty months on').not.toBeNull();
    expect(Number(coins![1]), 'SAME PLAN premise: coins in cold storage by the end').toBeGreaterThan(0.1);

    await header(page, 'Engine').click();
    await views(page).getByRole('button', { name: /^Macro/ }).click();
    await scrub(page).fill('60');
    await expect(when(page), 'SAME PLAN the same last month').toHaveText(new RegExp(`^${last![1]} · \\$`));
    await expect(macro(page), 'SAME PLAN the same coins in cold storage').toHaveAttribute('aria-label', new RegExp(`Cold storage holds ₿${coins![1].replace('.', '\\.')}\\.$`));
  });

  test('⭐ UNDER SUPPORT — BTC a third under support, one month-end short of the break: both views say the plan is paused and what November decides, neither borrows next month, and the step up is the owner\'s to pick', async ({ page }) => {
    // the price history, invented: September closed over support, October 25% under it — one month-end counted
    const day = (y: number, m: number, d: number): number => Date.UTC(y, m, d) / 1000;
    const history = JSON.stringify({ values: [{ x: 1230940800, y: 0.1 }, { x: day(2026, 7, 31), y: 90000 }, { x: day(2026, 8, 30), y: 80000 }, { x: day(2026, 9, 31), y: 49000 }] });
    await openMacro(page, { seed: { btcPrice: 45000, cbLoanBalance: 12000, advisorActualBlocBalance: 6000 }, history });
    const halt = page.locator('[data-engine-halt]');
    const PAUSED = /^Today the plan is paused below support: no new debt\. If November closes under \$6\d,\d{3} too, that lasts until 6 month-ends in a row back at support\.$/;
    await expect(halt, 'UNDER SUPPORT Macro: the plan\'s state, not "within … if BTC were at support"').toHaveText(PAUSED);
    const said = await halt.innerText();
    await expect(board(page).getByText('Alignment: Nearly aligned. Not in line: outside.', { exact: true })).toHaveCount(1);
    await expect(lamp(page, 'outside')).toHaveAttribute('aria-label', /^Outside: the price is 3\d% under support \(Paused — below support\)\.$/);
    // it opens on two years: next month the model breaks and the line pays nothing
    const back = (name: string): Locator => seg(page, 'How soon the price gets to its path', name);
    await expect(back('2 years'), 'UNDER SUPPORT the window it opens on').toHaveAttribute('aria-pressed', 'true');
    const note = page.getByText(/Your saved plan, run on this path/);
    await expect(note).toHaveText(/^Your saved plan/);
    await scrub(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(halt).toHaveText('The model is broken: no new debt until 6 month-ends in a row back at support.');
    expect(await macro(page).getAttribute('aria-label'), 'UNDER SUPPORT the line pays no bills').not.toContain("of this month's bills. The line");
    await expect(macro(page)).toHaveAttribute('aria-label', /The line has paid \$0 of bills so far\./);
    // the old start, by hand: said over the note, and next month the plan borrows again
    await back('1 month').click();
    await expect(note, 'UNDER SUPPORT the step is said').toHaveText(/^This path has bitcoin \d\d% higher next month\. Your saved plan/);
    await expect(halt, 'UNDER SUPPORT back on the line: no halt').toHaveCount(0);
    await expect(macro(page)).toHaveAttribute('aria-label', /The line has paid \$[1-9][\d,]* of bills so far\./);
    // never: at a halt to the last month
    await back('Never').click();
    await scrub(page).focus();
    await page.keyboard.press('End');
    await expect(halt).toHaveText('The model is broken: no new debt until 6 month-ends in a row back at support.');
    await expect(macro(page)).toHaveAttribute('aria-label', /The line has paid \$0 of bills so far\./);
    // Micro says the same of today, and its month agrees: nothing drawn, and the red line's own way
    await views(page).getByRole('button', { name: /^Micro/ }).click();
    await expect(halt, 'UNDER SUPPORT Micro: the same sentence').toHaveText(said);
    await expect(page.locator('[data-engine-month]')).toContainText('The payments go to Strike, so interest still lifts the red line $');
    // kept for the session, never stored: a reload follows the price again
    expect(await kept(page)).not.toMatch(/never|MacroBack|"back"/);
    await page.reload();
    await header(page, 'Engine').click();
    await views(page).getByRole('button', { name: /^Macro/ }).click();
    await expect(back('2 years')).toHaveAttribute('aria-pressed', 'true');
  });

  test('⭐ STILL — under reduced motion the picture asks for no frames: each month is one still frame, and Play still steps the months', async ({ page }) => {
    // mutation: the frame loop running under reduced motion → red
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openMacro(page);
    await page.waitForTimeout(300);
    expect(await frames(page), 'STILL no frames asked for').toBe(0);
    const p0 = await pixels(page);
    await page.waitForTimeout(300);
    expect(await pixels(page), 'STILL the picture is still').toBe(p0);
    await scrub(page).fill('14');
    await expect.poll(() => pixels(page), { message: 'STILL a new month is drawn, once' }).not.toBe(p0);
    const p14 = await pixels(page);
    await page.waitForTimeout(300);
    expect(await pixels(page), 'STILL …and still again').toBe(p14);
    expect(await playBtn(page).evaluate((b) => b.getAnimations().length), 'STILL Play does not beckon').toBe(0);
    // Play is the owner's own press: it steps the months, each a still frame
    await playBtn(page).click();
    await expect.poll(() => month(page), { message: 'STILL Play steps the months' }).toBeGreaterThan(18);
    await playBtn(page).click();
    expect(await frames(page), 'STILL paused: no frames').toBe(0);
  });

  test('⭐ MOVING — with motion allowed the picture runs its frames while it is on screen', async ({ page }) => {
    // mutation: the loop never started → the pipes and the wheel never move → red
    await openMacro(page);
    await macro(page).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    expect(await frames(page), 'MOVING the frame loop runs').toBeGreaterThan(5);
  });

  test('⭐ OFF SCREEN — a fling\'s "on, then off" in one callback leaves the loop stopped while the plan plays: the canvas watches the screen by the newest word (`lib/onScreen.ts`), as Micro\'s does', async ({ page }) => {
    // v1.3 — the browser's proof of v1.2's H, which only the source pinned (mutation S22: "any entry on screen", the rule
    // LIVE v1.1 ruled out → the loop runs off screen after a fling → red)
    await page.setViewportSize({ width: 390, height: 500 });   // the picture starts under the fold
    await page.addInitScript(KEEP_OBSERVERS);
    await openMacro(page);
    await toTop(page);
    const top = await macro(page).evaluate((c) => c.getBoundingClientRect().top);
    expect(top, 'OFF SCREEN premise: at the top, the picture is under the fold').toBeGreaterThan(500);
    await expect.poll(() => frames(page), { message: 'OFF SCREEN under the fold: no loop' }).toBe(0);
    await macro(page).scrollIntoViewIfNeeded();
    await expect.poll(() => frames(page), { message: 'OFF SCREEN premise: on screen, in motion, the loop runs' }).toBeGreaterThan(5);
    await playBtn(page).click();
    await expect(playBtn(page)).toHaveAttribute('data-playing', 'true');
    await toTop(page);
    await expect.poll(() => frames(page), { message: 'OFF SCREEN scrolled away while it plays: no loop' }).toBe(0);
    expect(await fling(page), 'OFF SCREEN premise: the canvas\'s own observer took the batch').toBe(true);
    await page.waitForTimeout(100);
    expect(await frames(page), 'OFF SCREEN a fling\'s on-then-off: its newest word is off — no loop').toBe(0);
    await expect(playBtn(page), 'OFF SCREEN premise: the plan still plays').toHaveAttribute('data-playing', 'true');
    await macro(page).scrollIntoViewIfNeeded();
    await expect.poll(() => frames(page), { message: 'OFF SCREEN back on screen: the loop again' }).toBeGreaterThan(5);
  });

  test('⭐ NARROW — at 320 px nothing runs off the side, no word is cut, and the bar keeps its targets', async ({ page }) => {
    // mutation: the bar's lamps too wide for a narrow phone, or its cell kept on one line → sideways scroll, or a word cut → red
    // (the canvas's own words can't be measured from here: `macroWiring.test.ts` FIT pins that they are fitted)
    await page.setViewportSize({ width: 320, height: 760 });
    await openMacro(page);
    const noSide = (): Promise<number> => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth);
    expect(await noSide(), 'NARROW no sideways scroll at today').toBeLessThanOrEqual(0);
    await scrub(page).fill('14');
    expect(await noSide(), 'NARROW …nor on a travelled month').toBeLessThanOrEqual(0);
    const c = (await macro(page).boundingBox())!;
    expect(c.x, 'NARROW the picture inside the screen').toBeGreaterThanOrEqual(0);
    expect(c.x + c.width).toBeLessThanOrEqual(320);
    const bar = (await board(page).boundingBox())!;
    expect(bar.x, 'NARROW the bar inside the screen').toBeGreaterThanOrEqual(0);
    expect(bar.x + bar.width).toBeLessThanOrEqual(320);
    for (const k of ['outside', 'engine', 'plan'] as const) {
      const box = (await lamp(page, k).boundingBox())!;
      expect(Math.min(box.width, box.height), `NARROW ${k}: still a full-size target`).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, `NARROW ${k}: all of it inside the bar`).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
    }
    expect((await board(page).locator('[data-engine-cell]').boundingBox())!.width, 'NARROW the verdict keeps room for its words').toBeGreaterThan(90);
    // the bar's own cell and the status cut no word: nothing overflows its box
    for (const sel of ['[data-engine-cell]', '[data-engine-status] h1', '[data-engine-status] [data-over]', '[data-engine-when]']) {
      const over = await page.locator(sel).first().evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(over, `NARROW ${sel}: nothing cut`).toBeLessThanOrEqual(1);
    }
    await lamp(page, 'engine').click();
    expect(await board(page).locator('[data-engine-cell]').evaluate((el) => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]), 'NARROW a pressed lamp\'s reading fits the bar')
      .toEqual([0, 0]);
  });

  /** Every month of the run shown, by the slider's own event: where the picture sits under the switch, the words' own
   *  height and the height they are kept at, the bar's height, and whether the at-support line is there. */
  const everyMonth = (page: Page, months: number): Promise<{ m: number; drop: number; text: number; natural: number; bar: number; at: boolean }[]> => page.evaluate(async (last) => {
    const range = document.querySelector<HTMLInputElement>('[data-engine-player] input[type="range"]')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    const sw = document.querySelector('[role="group"][aria-label="Engine view"]')!;
    const cv = document.querySelector('canvas[data-engine-macro]')!;
    const out: { m: number; drop: number; text: number; natural: number; bar: number; at: boolean }[] = [];
    for (let m = 0; m <= last; m++) {
      set.call(range, String(m));
      range.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const text = document.querySelector('[data-engine-status-text]')!;
      const box = text.getBoundingClientRect();
      const kids = [...text.children];
      out.push({
        m: Number(cv.getAttribute('data-month')),
        drop: Math.round((cv.getBoundingClientRect().top - sw.getBoundingClientRect().top) * 10) / 10,
        text: Math.round(box.height * 10) / 10,
        natural: Math.round((kids[kids.length - 1].getBoundingClientRect().bottom - box.top) * 10) / 10,
        bar: Math.round(document.querySelector('[data-engine-board]')!.getBoundingClientRect().height * 10) / 10,
        at: text.querySelector('[data-over]') !== null,
      });
    }
    return out;
  }, months);

  test('⭐ EVERY MONTH — the picture never moves while the plan is travelled: every month of the run, at a phone\'s widths, when a headline wraps, a figure gains a digit, or coins are sold', async ({ browser }) => {
    // mutations: the words' least height dropped → red (after a sale the at-support line is gone, on any font; in this
    // workspace's font also at 440 px — "Today: …" is one line, "Dec 2026: …" two — and at 480 px); the list one month
    // short, or measured without the months after a sale → red; a new width not measured again → red. The bar's least
    // height: SELLING TODAY
    test.setTimeout(180_000);
    const cases: { width: number; seed: Record<string, unknown>; path: string; far: string; months: number; why: string }[] = [
      { width: 390, seed: {}, path: 'Support', far: '5 yr', months: 60, why: 'the phone the suite runs on' },
      { width: 440, seed: {}, path: 'Support', far: '5 yr', months: 60, why: 'the headline is one line today and two from next month' },
      { width: 480, seed: {}, path: '4-yr cycle', far: '20 yr', months: 240, why: 'the line under the headline gains a line as the figures gain digits' },
      { width: 390, seed: { cbLoanBalance: 84000 }, path: '4-yr cycle', far: '10 yr', months: 120, why: 'Coinbase sells coins on the path: the at-support line leaves' },
    ];
    let moved = 0;
    let last: Page | null = null;
    let lastKept = 0;
    for (const c of cases) {
      // a page of its own for each: its own width from the start, and its own seed
      if (last !== null) await last.context().close();
      const page = await (await browser.newContext({ viewport: { width: c.width, height: 844 }, hasTouch: true, isMobile: true })).newPage();
      last = page;
      await openMacro(page, { seed: c.seed });
      await seg(page, 'Price path', c.path).click();
      await seg(page, 'How far', c.far).click();
      await expect(scrub(page), `EVERY MONTH ${c.width} px: the run is ${c.months} months`).toHaveAttribute('max', String(c.months));
      const rows = await everyMonth(page, c.months);
      expect(rows.map((r) => r.m), `EVERY MONTH ${c.width} px ${c.path}: every month was shown`).toEqual(rows.map((_, i) => i));
      const drops = [...new Set(rows.map((r) => r.drop))];
      expect(drops, `EVERY MONTH ${c.width} px ${c.path} ${c.far} (${c.why}): the picture sits in one place`).toHaveLength(1);
      expect([...new Set(rows.map((r) => r.text))], `EVERY MONTH ${c.width} px: the words are kept at one height`).toHaveLength(1);
      expect([...new Set(rows.map((r) => r.bar))], `EVERY MONTH ${c.width} px: the bar too`).toHaveLength(1);
      // kept exactly as tall as the tallest month needs: no blank line more
      const tallest = Math.max(...rows.map((r) => r.natural));
      expect(Math.abs(rows[0].text - tallest), `EVERY MONTH ${c.width} px: as tall as the tallest month's words (${tallest}), no taller`).toBeLessThanOrEqual(0.6);
      if (Math.min(...rows.map((r) => r.natural)) < tallest - 1) moved++;
      lastKept = rows[0].text;
      // the hidden twin is left empty, and outside the status
      expect(await page.locator('[data-engine-sizer] [data-size]').evaluateAll((els) => els.filter((e) => e.children.length === 0).map((e) => e.textContent).join('')),
        `EVERY MONTH ${c.width} px: the twin is left empty`).toBe('');
      expect(await page.locator('[data-engine-status] [data-engine-sizer]').count(), 'EVERY MONTH the twin is not inside the status').toBe(0);
      if ('cbLoanBalance' in c.seed) {
        expect([rows.some((r) => r.at), rows.some((r) => !r.at && r.m > 0)], 'EVERY MONTH premise: this run has months with the at-support line and months without').toEqual([true, true]);
        // …so its words' own height does change, whatever the font: the test can fail
        expect(tallest - Math.min(...rows.map((r) => r.natural)), 'EVERY MONTH premise: a month without the at-support line is shorter by a line').toBeGreaterThan(8);
      }
    }
    // where a line wraps is the font's: three of the four runs change height in this workspace's font; one must on any
    expect(moved, 'EVERY MONTH premise: the words\' own height does change (the test can fail)').toBeGreaterThanOrEqual(1);

    // a new width measures again: the same run on a narrower screen, where the words take more lines — steady there too
    const page = last!;
    await page.setViewportSize({ width: 320, height: 844 });
    await page.waitForTimeout(200);
    const again = await everyMonth(page, 120);
    expect([...new Set(again.map((r) => r.drop))], 'EVERY MONTH after the screen changes width, still one place').toHaveLength(1);
    expect(Math.abs(again[0].text - Math.max(...again.map((r) => r.natural))), 'EVERY MONTH …and still as tall as the tallest month, at the new width').toBeLessThanOrEqual(0.6);
    expect(again[0].text, 'EVERY MONTH premise: 70 px narrower, the words need more room than they were kept (the test can fail)').toBeGreaterThan(lastKept + 8);
    await page.context().close();
  });

  test('⭐ COMPUTER — on a computer the headline\'s size follows the window where the column\'s width does not: widen the window, or narrow it, and the status is kept as tall as its tallest month again', async ({ browser }) => {
    // mutations: the window's resize not listened to → red (840 → 1130 px: the headline grows from 19 to 26 px while the
    // column stays as wide, the kept height went stale, and the picture moved 6 px at some months); the layout read
    // without the headline's size → red; what was measured kept across a new layout → red
    test.setTimeout(120_000);
    const page = await (await browser.newContext({ viewport: { width: 840, height: 900 } })).newPage();
    await openMacro(page, { seed: { cbLoanBalance: 84000 } });
    await seg(page, 'Price path', '4-yr cycle').click();
    await seg(page, 'How far', '10 yr').click();
    await expect(scrub(page)).toHaveAttribute('max', '120');
    const font = (): Promise<string> => page.locator('[data-engine-status] h1').evaluate((h) => getComputedStyle(h).fontSize);
    const width = (): Promise<number> => page.locator('[data-engine-status-text]').evaluate((e) => Math.round(e.getBoundingClientRect().width));
    const seen: { font: string; width: number; kept: number; tallest: number }[] = [];
    for (const w of [840, 1130, 840]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(200);
      const rows = await everyMonth(page, 120);
      const tallest = Math.max(...rows.map((r) => r.natural));
      expect([...new Set(rows.map((r) => r.drop))], `COMPUTER ${w} px: the picture sits in one place`).toHaveLength(1);
      expect([...new Set(rows.map((r) => r.text))], `COMPUTER ${w} px: the words are kept at one height`).toHaveLength(1);
      expect(Math.abs(rows[0].text - tallest), `COMPUTER ${w} px: as tall as the tallest month's words (${tallest}), no taller`).toBeLessThanOrEqual(0.6);
      seen.push({ font: await font(), width: await width(), kept: rows[0].text, tallest });
    }
    // premises: the column is as wide at both windows, the headline is not, and the words need more room with it (the test can fail)
    expect(seen[1].width, 'COMPUTER premise: the column is as wide in the wider window').toBe(seen[0].width);
    expect(seen[1].font, 'COMPUTER premise: …the headline is bigger').not.toBe(seen[0].font);
    expect(seen[1].tallest, 'COMPUTER premise: …and the tallest month takes more room').toBeGreaterThan(seen[0].tallest + 3);
    expect(seen[2].kept, 'COMPUTER back in the narrower window: kept as tall as there, not as in the wider one').toBeCloseTo(seen[0].kept, 0);
    await page.context().close();
  });

  test('⭐ SELLING TODAY — a loan already past its liquidation level: today is said as it stands, Play plays to the month that says the sale, and a lamp\'s two-line reading never moves the picture', async ({ browser }) => {
    // mutations: Play's stop at the sale's own month — 0: it stops before it starts, under the name "again" → red;
    // the bar's least height dropped → red (351 px: "under liquidation" takes two lines in the bar's cell, so the bar grows
    // 11 px on the press — the reading is a fifth wider than its room, so it wraps on any font)
    const page = await (await browser.newContext({ viewport: { width: 351, height: 844 }, hasTouch: true, isMobile: true })).newPage();
    await openMacro(page, { seed: { cbLoanBalance: 90000 } });
    // today, as it stands: "would sell" — and the plan's run sells this very month
    await expect(heading(page, 'Today: At $100,000 Coinbase would sell coins to repay the loan.'), 'SELLING TODAY the status is Micro\'s, as it stands').toBeVisible();
    await expect(lamp(page, 'engine')).toHaveAttribute('data-level', 'liq');
    await expect(lamp(page, 'engine')).toHaveAttribute('aria-label', 'Engine: the price is under the liquidation price.');
    await expect(lamp(page, 'plan'), 'SELLING TODAY the run sells in its opening month').toHaveAttribute('aria-label', 'Plan: on this path Coinbase sells coins in Nov 2026.');

    // the bar: one height pressed or not, and the picture in one place
    const b = board(page);
    const cell = b.locator('[data-engine-cell]');
    const at = async (): Promise<[number, number]> => [
      Math.round((await b.boundingBox())!.height * 10) / 10,
      Math.round(((await macro(page).boundingBox())!.y - (await views(page).boundingBox())!.y) * 10) / 10,
    ];
    await expect(cell).toHaveText('Not alignedtwo out of line');
    const rest = await at();
    for (const [k, text] of [['engine', 'under liquidationEngine'], ['plan', 'sold Nov 2026Plan'], ['outside', 'your priceOutside']] as const) {
      await lamp(page, k).click();
      await expect(cell, `SELLING TODAY ${k}: its reading in the bar`).toHaveText(text);
      expect(await at(), `SELLING TODAY ${k} pressed: the bar as tall, the picture where it was`).toEqual(rest);
      if (k === 'engine') {
        const lines = await cell.evaluate((el) => {
          const word = [...el.children].find((c) => c.textContent === 'under liquidation') as HTMLElement;
          return word.getBoundingClientRect().height / parseFloat(getComputedStyle(word).lineHeight);
        });
        expect(Math.round(lines), 'SELLING TODAY premise: this reading takes two lines here (the test can fail)').toBe(2);
        expect(rest[0], 'SELLING TODAY …so the bar is taller than the prototype\'s 52 px, from the start').toBeGreaterThan(52);
      }
    }
    await lamp(page, 'outside').click();
    await expect(cell, 'SELLING TODAY pressed again: the verdict').toHaveText('Not alignedtwo out of line');
    expect(await at()).toEqual(rest);

    // Play has a month to play: it stops at the first month that says the sale, and only then offers "again"
    const play = playBtn(page);
    // v1.3: it names the year of the month it stops at — the sale's, not the run's last (mutation: the last year → red)
    await expect(play, 'SELLING TODAY Play is not "again" before it has played, and names where it stops').toHaveAttribute('aria-label', 'Play the plan to 2026');
    await play.click();
    await expect.poll(() => month(page), { message: 'SELLING TODAY Play moves off today' }).toBe(1);
    await expect(heading(page, 'Dec 2026: Coinbase sold coins in Nov 2026 on this path.'), 'SELLING TODAY the month it stops at says the sale').toBeVisible();
    await expect(play).toHaveAttribute('data-playing', 'false');
    await expect(play).toHaveAttribute('aria-label', 'Play the plan again');
    await page.waitForTimeout(500);
    expect(await month(page), 'SELLING TODAY Play stays at the sale').toBe(1);
    expect(await at(), 'SELLING TODAY the month after the sale: the picture where it was').toEqual(rest);
    // again: from today, to the same month
    await play.click();
    await expect.poll(() => month(page), { message: 'SELLING TODAY again goes by today' }).toBe(0);
    await expect.poll(() => month(page), { message: 'SELLING TODAY …and back to the sale' }).toBe(1);
    await expect(play).toHaveAttribute('data-playing', 'false');
    // travelled past the sale by hand: the Engine lamp says the sale, the bar as it was; and Play is not "again" there —
    // no Play reached it (v1.3; mutation: "again" at any month past the stop → red)
    await scrub(page).fill('30');
    await expect(play, 'SELLING TODAY a hand took it past the stop: Play says where it goes').toHaveAttribute('aria-label', 'Play the plan to 2026');
    await lamp(page, 'engine').click();
    await expect(cell).toHaveText('coins soldEngine');
    expect(await at(), 'SELLING TODAY after the sale, pressed: the picture where it was').toEqual(rest);
    await page.context().close();
  });

  test('⭐ STRIKE SELLS — a run where Strike\'s modelled margin call sells coins: the Plan lamp says so at every month, the sale\'s month and the picture say it with the same coins, the month after reads as before, and Play plays on', async ({ page }) => {
    // ⚠ synthetic: Strike $25,000 on ₿0.5 with a $40,000 line — the run v1.2's check found the lamp saying "no coins are
    // sold" over. mutations: the lamp's all-clear over the run → red; the sale's month read as any other → red; Play
    // stopping at Strike's sale → red
    await openMacro(page, { seed: { advisorActualBlocBalance: 25000, creditLine: 40000 } });
    const cell = board(page).locator('[data-engine-cell]');
    await expect(lamp(page, 'plan'), 'STRIKE SELLS today: the run\'s sale, on the Plan lamp').toHaveAttribute('data-level', 'liq');
    const said = (await lamp(page, 'plan').getAttribute('aria-label')) ?? '';
    const named = /^Plan: on this path Strike's margin call sells (₿0\.\d{3}) in Dec 2026 to bring its loan back to 65% of its coins' value\.$/.exec(said);
    expect(named, `STRIKE SELLS the lamp names the sale: "${said}"`).not.toBeNull();
    const coins = named![1];
    expect(said, 'STRIKE SELLS never the all-clear').not.toContain('no coins are sold');
    await lamp(page, 'plan').click();
    await expect(cell, 'STRIKE SELLS pressed: its reading').toHaveText('Strike sold Dec 2026Plan');
    await lamp(page, 'plan').click();
    // the sale's month says it, with the lamp's coins — under Coinbase's own headline and chip, which the sale does not move
    // (v1.4, Claude Code's M2: v1.3 put "Poor" over a Coinbase loan the Dashboard calls Safe)
    await scrub(page).fill('1');
    await expect(page.getByRole('heading', { name: /^Dec 2026: \d+\.\d{2}% buffer to the liquidation price$/ }), 'STRIKE SELLS the sale\'s month: Coinbase\'s own headline').toBeVisible();
    const status = page.locator('[data-engine-status-text]');
    await expect(status, 'STRIKE SELLS …and the sale under it').toContainText(`Strike's margin call sold ${coins} this month, to bring its loan back to 65% of its coins' value.`);
    await expect(status.locator(':scope > span'), 'STRIKE SELLS the chip: the Dashboard\'s word for Coinbase').toHaveText('Safe');
    expect(await macro(page).getAttribute('aria-label'), 'STRIKE SELLS the picture says it').toContain(` Strike's margin call sold ${coins} this month.`);
    await expect(lamp(page, 'plan')).toHaveAttribute('aria-label', said);
    // the month after: Micro's sentence again; the lamp as it was
    await scrub(page).fill('2');
    await expect(page.getByRole('heading', { name: /^Jan 2027: \d+\.\d{2}% buffer to the liquidation price$/ }), 'STRIKE SELLS the month after reads as before').toBeVisible();
    expect(await macro(page).getAttribute('aria-label')).not.toContain("Strike's margin call");
    await expect(lamp(page, 'plan')).toHaveAttribute('aria-label', said);
    // Play plays on past it: a partial sale ends no plan
    await scrub(page).fill('0');
    const play = playBtn(page);
    await expect(play, 'STRIKE SELLS Play goes to the run\'s last year').toHaveAttribute('aria-label', 'Play the plan to 2031');
    await play.click();
    await expect.poll(() => month(page), { message: 'STRIKE SELLS Play plays on past the sale' }).toBeGreaterThan(4);
    await expect(play).toHaveAttribute('data-playing', 'true');
    await play.click();
  });

  test('⭐ EVERY COIN — a sale that takes every coin behind Strike\'s loan says so, never "back to 65%": what it left owed on the lamp, what is still owed in its month and in the picture', async ({ page }) => {
    // ⚠ synthetic: Strike $37,000 on ₿0.5 with a $40,000 line — over its coins' value in the sale's month. mutation (v1.4,
    // Claude Code's M3): the 65% sentence over a loan left on no coins → red
    await openMacro(page, { seed: { advisorActualBlocBalance: 37000, creditLine: 40000 } });
    const said = (await lamp(page, 'plan').getAttribute('aria-label')) ?? '';
    const named = /^Plan: on this path Strike's margin call sells every coin behind its loan \(₿0\.500\) in Dec 2026, leaving (\$[\d,]+) owed\.$/.exec(said);
    expect(named, `EVERY COIN the lamp: "${said}"`).not.toBeNull();
    const owed = named![1];
    await scrub(page).fill('1');
    const status = page.locator('[data-engine-status-text]');
    await expect(status, 'EVERY COIN the sale\'s month').toContainText(`Strike's margin call sold all ₿0.500 this month — every coin behind its loan — and ${owed} is still owed.`);
    await expect(status).not.toContainText('back to 65%');
    expect(await macro(page).getAttribute('aria-label'), 'EVERY COIN the picture').toContain(` Strike's margin call sold all ₿0.500 this month, and ${owed} is still owed.`);
    // v1.5 (Claude Code's M1): the run goes on and repays it — at its last month the Engine lamp says nothing is owed on
    // Strike, and the Plan lamp beside it still says what the sale left, never that it "is still owed" (mutation: the
    // month's words on the lamp → red)
    await scrub(page).fill('60');
    await expect(lamp(page, 'engine'), 'EVERY COIN premise: this run repays what the sale left').toHaveAttribute('aria-label', /; nothing is owed on Strike\.$/);
    expect(await lamp(page, 'plan').getAttribute('aria-label'), 'EVERY COIN the lamp says the run\'s sale the same at every month').toBe(said);
    expect(said, 'EVERY COIN …and never "is still owed"').not.toContain('still owed');
  });

  test('⭐ NO COINBASE LOAN — Strike\'s sale heads its month, with no chip; the months around it say Coinbase can sell nothing', async ({ page }) => {
    // ⚠ synthetic: no Coinbase loan; Strike $25,000 on ₿0.5 with a $40,000 line. mutations (v1.4, Claude Code's M1 and M2):
    // "…so nothing can be sold" over a month Strike sells in → red; a chip with no Coinbase reading → red
    await openMacro(page, { seed: { hasCbLoan: false, cbLoanBalance: 0, cbCollateralBtc: 0, advisorActualBlocBalance: 25000, creditLine: 40000 } });
    await expect(heading(page, 'Today: There is no Coinbase loan, so Coinbase can sell nothing.'), 'NO COINBASE LOAN today').toBeVisible();
    await scrub(page).fill('1');
    await expect(page.getByRole('heading', { name: /^Dec 2026: Strike's margin call sold ₿0\.\d{3} on this path\.$/ }), 'NO COINBASE LOAN the sale heads its month').toBeVisible();
    await expect(page.locator('[data-engine-status-text] > span'), 'NO COINBASE LOAN no chip').toHaveCount(0);
    await scrub(page).fill('2');
    await expect(heading(page, 'Jan 2027: There is no Coinbase loan, so Coinbase can sell nothing.'), 'NO COINBASE LOAN the month after').toBeVisible();
  });

  test('⭐ LIVE TICK — while the feed is live the facts are new every second: a second\'s price lays out nothing at all, and a longer run one text for each shape of its words, not for each month', async ({ page }) => {
    // mutation: nothing remembered — every month's words laid out again at each new price (some 110 layouts a second for
    // five years, 360 for twenty) → red; a text remembered by its very digits (each new price's "41.91%" laid out) → red. The clock runs here, as in the Engine's LIVE FEED: the feed lets one price a
    // second through. No month is named: the day is the machine's own.
    let feed: WebSocketRoute | null = null;
    await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (ws) => { feed = ws; ws.onMessage(() => {}); });
    await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: '100000.00' } }) }));
    await page.route(/\/api\/btc-candles/, (r) => r.fulfill({ contentType: 'application/json', body: '[]' }));
    await page.route(/blockchain\.info|\/api\/btc-history/, (r) => r.abort());
    await page.addInitScript(seedOf({ btcPriceMode: 'live' }));
    await page.goto('/');
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await header(page, 'Engine').click();
    await views(page).getByRole('button', { name: /^Macro/ }).click();
    await expect(macro(page)).toBeVisible();
    await expect(heading(page, TODAY), 'LIVE TICK at the saved price first').toBeVisible();
    await expect.poll(() => feed !== null, { message: 'LIVE TICK premise: the feed is open' }).toBe(true);
    await page.waitForTimeout(1_100);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100000.00' }));
    await expect(page.getByRole('group', { name: "Bitcoin's price" }).getByText('Live', { exact: true }), 'LIVE TICK premise: live').toBeVisible();
    await expect(heading(page, TODAY)).toBeVisible();
    const drop = async (): Promise<number> => Math.round(((await macro(page).boundingBox())!.y - (await views(page).boundingBox())!.y) * 10) / 10;
    const drop0 = await drop();
    // count every change the hidden twin sees from here on
    await page.evaluate(() => {
      const w = window as unknown as { __twin: number };
      w.__twin = 0;
      new MutationObserver((recs) => { w.__twin += recs.length; }).observe(document.querySelector('[data-engine-sizer]')!, { childList: true, characterData: true, subtree: true });
    });
    // a move under 0.1%: the saved price stays, so the plan's run is the same — only today's own words are new
    await page.waitForTimeout(1_100);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100090.00' }));
    await expect(heading(page, 'Today: 41.91% buffer to the liquidation price'), 'LIVE TICK today\'s words follow the live price').toBeVisible();
    await page.waitForTimeout(150);
    const changes = await page.evaluate(() => (window as unknown as { __twin: number }).__twin);
    expect(changes, 'LIVE TICK a price that changes digits alone: nothing is laid out').toBe(0);
    expect(await month(page), 'LIVE TICK the month shown is still today').toBe(0);
    expect(await drop(), 'LIVE TICK the picture where it was').toBe(drop0);
    expect(await page.locator('[data-engine-sizer] [data-size]').evaluateAll((els) => els.filter((e) => e.children.length === 0).map((e) => e.textContent).join('')),
      'LIVE TICK the twin is left empty').toBe('');
    // twenty years: 241 months' words, laid out once for each shape. Mutation: once for each month → red
    await page.evaluate(() => { (window as unknown as { __twin: number }).__twin = 0; });
    await seg(page, 'How far', '20 yr').click();
    await expect(scrub(page)).toHaveAttribute('max', '240');
    await page.waitForTimeout(150);
    const run = await page.evaluate(() => (window as unknown as { __twin: number }).__twin);
    expect(run, 'LIVE TICK premise: the twin is watched — a longer run has shapes of its own to lay out').toBeGreaterThan(0);
    expect(run, 'LIVE TICK …far fewer than a change for each of its 241 months (about 100; some 900 with a text for each)').toBeLessThan(241);
    await seg(page, 'How far', '5 yr').click();
    await expect(scrub(page)).toHaveAttribute('max', '60');
    // v1.4 (Claude Code's m5): the stop Play reached is the path's, the horizon's and the month's, so a new saved price's
    // run keeps "again" there (mutation: the stop keyed on the run object — a new run takes "again" away → red)
    await scrub(page).fill('59');
    const play = playBtn(page);
    await play.click();
    await expect(play, 'LIVE TICK Play stops at the run\'s end and offers to play again').toHaveAttribute('aria-label', 'Play the plan again');
    // the saved price is weighed on the slow snapshot alone, about each 10 s (`lib/liveFeed.ts`): a 0.5% move ten seconds
    // after the last price is saved, and the plan's run is built again
    await page.waitForTimeout(10_500);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100500.00' }));
    const saved = (): Promise<number | undefined> => page.evaluate(() =>
      (JSON.parse(localStorage.getItem('personal-bloc-store') ?? '{}') as { state?: { btcPrice?: number } }).state?.btcPrice);
    await expect.poll(saved, { message: 'LIVE TICK premise: the new price is saved — so the run is new' }).toBe(100500);
    await page.waitForTimeout(300);
    await expect(play, 'LIVE TICK a new run keeps "again"').toHaveAttribute('aria-label', 'Play the plan again');
  });

  test('⭐ STOP MOVES — a new price that pulls Coinbase\'s sale behind the playhead while the plan plays: Play ends at the stop, and offers to play again there', async ({ page }) => {
    // mutation (v1.5, Claude Code's m2): Play stopped where it stood — months past the stop, under "Play the plan again"
    // → red. The clock runs here, as in LIVE TICK; ⚠ synthetic: the seed's Coinbase loan sells below $58,139.53.
    let feed: WebSocketRoute | null = null;
    await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (ws) => { feed = ws; ws.onMessage(() => {}); });
    await page.route(/api\.coinbase\.com\/v2\/prices/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { amount: '100000.00' } }) }));
    await page.route(/\/api\/btc-candles/, (r) => r.fulfill({ contentType: 'application/json', body: '[]' }));
    await page.route(/blockchain\.info|\/api\/btc-history/, (r) => r.abort());
    await page.addInitScript(seedOf({ btcPriceMode: 'live' }));
    await page.goto('/');
    await expect(page.getByLabel('Log an event')).toBeVisible({ timeout: 15_000 });
    await header(page, 'Engine').click();
    await views(page).getByRole('button', { name: /^Macro/ }).click();
    await expect(macro(page)).toBeVisible();
    await expect.poll(() => feed !== null, { message: 'STOP MOVES premise: the feed is open' }).toBe(true);
    await page.waitForTimeout(1_100);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '100000.00' }));
    await expect(page.getByRole('group', { name: "Bitcoin's price" }).getByText('Live', { exact: true }), 'STOP MOVES premise: live').toBeVisible();
    await expect(lamp(page, 'plan'), 'STOP MOVES premise: at $100,000 no coins are sold, so Play runs to the last month').toHaveAttribute('aria-label', 'Plan: on this path every bill is paid and no coins are sold.');
    // the saved price is weighed on the slow snapshot alone, about each 10 s (`lib/liveFeed.ts`): wait it out, then play
    await page.waitForTimeout(10_500);
    await seg(page, 'Speed', '1×').click();
    const play = playBtn(page);
    await play.click();
    await expect.poll(() => month(page), { message: 'STOP MOVES the plan plays' }).toBeGreaterThanOrEqual(6);
    // the price falls under the loan's liquidation price: the plan's run now sells next month, so its stop is month 1 —
    // behind the playhead (twice, a second apart: a price more than a tenth from the last waits for one that agrees — Batch 1b, rule 5)
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '55000.00' }));
    await page.waitForTimeout(1_100);
    feed!.send(JSON.stringify({ type: 'ticker', product_id: 'BTC-USD', price: '55000.00' }));
    const saved = (): Promise<number | undefined> => page.evaluate(() =>
      (JSON.parse(localStorage.getItem('personal-bloc-store') ?? '{}') as { state?: { btcPrice?: number } }).state?.btcPrice);
    await expect.poll(saved, { message: 'STOP MOVES premise: the new price is saved — so the run is new' }).toBe(55000);
    await expect(lamp(page, 'plan'), 'STOP MOVES premise: the new run sells next month').toHaveAttribute('aria-label', `Plan: on this path Coinbase sells coins in ${new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}.`);   // (the clock runs: this month, by it)
    await expect(play, 'STOP MOVES Play stops').toHaveAttribute('data-playing', 'false');
    await expect.poll(() => month(page), { message: 'STOP MOVES …at the stop, not where it stood' }).toBe(1);
    await expect(play, 'STOP MOVES …and offers to play again there').toHaveAttribute('aria-label', 'Play the plan again');
    await page.waitForTimeout(600);
    expect(await month(page), 'STOP MOVES it stays at the stop').toBe(1);
    // again: from today, to the same stop
    await play.click();
    await expect(play, 'STOP MOVES again plays to the stop and stops').toHaveAttribute('aria-label', 'Play the plan again');
    expect(await month(page)).toBe(1);
  });
});
