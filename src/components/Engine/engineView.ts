import { fmtBufferPct, fmtLtvPct, fmtUSD, shownUsd } from '../../utils/format';
import { lineChangePct, lineRange, type PricePoint } from '../../lib/priceMove';
import { asOfLabel } from '../../lib/btcCandlesCache';
import { lastPriceAgo } from '../../lib/shownPrice';
import { CB_MOVE_BRINGS_WITHIN, cbAtSupportLine, type CbAtSupport, type SafetyLevel } from '../../simulation/safetyView';
import type { CycleLegView } from '../Almanac/cycleClockView';

/**
 * The Engine · Micro (BL61, step 1) — every word the face and its canvas show, in ONE pure module (the house rule: a
 * component composes no sentence). It takes plain figures — the scene's, which are the Dashboard's and THIS MONTH's — and
 * returns strings. No store, no clock, no DOM.
 *
 * Its words are the Dashboard's where the Dashboard has them: "Liquidation", the Coinbase bar's level words (Safe · Fair ·
 * Poor) and its at-support line (`cbAtSupportLine`, the same function, with this month's move's clause as the owner's
 * Dashboard adds it — v1.4). The room to Coinbase's liquidation price is the
 * owner's prototype's "buffer", rounded down (BL64) to two decimals (BL71) — the Safety card's Coinbase and Strike lines say it in the same word (`fmtBufferPct`). Dollars print whole, as on every Almanac face (`fmtUSD`); a loan level prints through `fmtLtvPct`.
 */

/** The Dashboard's Coinbase badge words (`SafetyDashboard.tsx`'s `cbBadge`). */
export const LEVEL_WORD: Record<SafetyLevel, string> = { safe: 'Safe', watch: 'Fair', act: 'Poor' };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A turn's date as the Cycle Clock prints it — "5 Oct 2026" (UTC; a fixed month table, never the device's locale). */
export function turnDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A month as the Engine names it — "Mar 2028" (UTC; the same fixed month table). */
export function monYear(ms: number): string {
  const d = new Date(ms);
  return `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A coin amount in a card or the headline: three decimals, two from ₿10. */
export function btcText(btc: number): string {
  return `₿${Number.isFinite(btc) ? btc.toFixed(Math.abs(btc) >= 10 ? 2 : 3) : '—'}`;
}

/** A coin amount on the canvas, as the prototypes print it: two decimals. */
export function btc2(btc: number): string {
  return `₿${Number.isFinite(btc) ? btc.toFixed(2) : '—'}`;
}

/** A dollar figure where the canvas has little room, as the prototypes print it (their `usdK`): whole dollars under
 *  $10,000, then "$50.0K" to $100,000, "$150K" to a million, then "$1.25M" ("$12.5M" from ten million). */
export function usdK(n: number): string {
  const a = Math.abs(n);
  if (!Number.isFinite(a)) return '—';
  const sign = n < 0 ? '−' : '';
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
  if (a >= 1e5) return `${sign}$${Math.round(a / 1e3)}K`;
  if (a >= 1e4) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  return `${sign}${fmtUSD(a)}`;
}

/** The buffer to Coinbase's liquidation price as the owner's prototype writes it (BL64), a decimal on (BL71): two
 *  decimals, rounded DOWN, so it never shows more room than there is ("41.86%"). The app's one buffer formatter (`fmtBufferPct`): the Safety card's
 *  Coinbase and Strike lines print through it too, in the same word. */
export function bufferPctText(drop: number): string {
  return fmtBufferPct(drop);
}

/** The price's state, as the motor's lamp and the tape show it — the app's one (`lib/shownPrice.ts`, Batch 1b): live, heard a while ago, typed, or
 *  none ever heard, where the Engine runs on a new plan's sample and says so. */
export type FeedState = 'live' | 'stale' | 'manual' | 'off';

/** The tape's title, by the prototype's rule: how much it shows, and whether it is live. `narrow` is a tape under 330 px. */
export function tapeTitle(feed: FeedState, minutes: number, agoMin: number, narrow: boolean): string {
  if (feed === 'stale') return lastPriceAgo(agoMin);
  const live = feed === 'live';
  if (minutes < 2) return live ? (narrow ? 'Live' : 'Price · live') : 'Price';
  return narrow ? `Last ${minutes} min` : `Price · ${live ? 'live, ' : ''}last ${minutes} minutes`;
}

/** The tape's foot while Coinbase's liquidation price is under its window: its four wordings, longest first — the
 *  prototypes' three, then the price alone. */
export function liqFooters(liqText: string, bufferText: string): [string, string, string, string] {
  return [
    `Liquidation price ${liqText} · ${bufferText} below ↓`,
    `Liquidation ${liqText} · ${bufferText} below ↓`,
    `${liqText} · ${bufferText} below ↓`,
    `${liqText} ↓`,
  ];
}

/** Which wording the tape's width names, by the prototypes' rule: 0 the longest … 3 the price alone. */
function liqFooterBand(tapeW: number): number {
  return tapeW > 300 ? 0 : tapeW > 190 ? 1 : tapeW > 150 ? 2 : 3;
}

/** The tape's foot, as wide as the tape allows — by its width alone (the prototypes' rule). */
export function liqFooter(tapeW: number, liqText: string, bufferText: string): string {
  return liqFooters(liqText, bufferText)[liqFooterBand(tapeW)];
}

/** The foot's type: its size, and the one step smaller it takes before its words get shorter. */
export const FOOT_PX = 11;
export const FOOT_SMALL_PX = 10;

/** A wording with every digit as "0", to measure by. What the foot says must not turn on which digits it shows: a live
 *  price moves the buffer's every few seconds, and where digits keep their own widths "41.11%" is narrower than "40.00%"
 *  — measured as shown, the foot would change its words from one price to the next at a width near the fit. */
const steadyDigits = (s: string): string => s.replace(/\d/g, '0');

/** The foot on a phone (BL72 — the owner's look of 2026-12-09: "for phone, i'd need more context than just '$n ↓'"): three
 *  lines, the liquidation price between its name and its buffer, in his words. */
export function liqFooterStack(liqText: string, bufferText: string): [string, string, string] {
  return ['Liq price:', `${liqText} ↓`, `Buffer: ${bufferText}`];
}

/** A tape this narrow or narrower draws its foot as three lines (`liqFooterStack`): every phone's — 95 to 189 px on a page
 *  320 to 444 px wide (a Pro Max is 440) — where one line said the price alone, or the price and its buffer a pixel
 *  smaller. Wider, one line. */
export const FOOT_STACK_MAX_W = 190;

/** How far apart the stacked foot's lines are: its size and two pixels. */
export const footLead = (px: number): number => px + 2;

/**
 * The foot the tape draws — its lines, and their size. On a phone (`FOOT_STACK_MAX_W`, BL72) three lines — "Liq price:",
 * the price with its arrow, "Buffer: …" — at the foot's 11 px or, where one is wider than `room` (the width it has inside
 * the tape's box), a step smaller; where even that doesn't fit, the price alone. Wider (BL71, v1.1): the one-line wording
 * its width names — at its size or a step smaller — or the next shorter that fits the same way; the price alone always
 * may. `widthAt` measures a line in the foot's own type at a size. The foot is drawn inside the box's clip, from its right
 * end: a line wider than the box lost its first letters (v1.0 cut "$58,140 · 41.86% below ↓" at its "$" on a 393 px
 * phone).
 */
export function liqFooterFit(tapeW: number, liqText: string, bufferText: string, room: number,
  widthAt: (text: string, px: number) => number): { lines: string[]; px: number } {
  const all = liqFooters(liqText, bufferText);
  const alone = { lines: [all[all.length - 1]], px: FOOT_PX };
  if (tapeW <= FOOT_STACK_MAX_W) {
    const stack = liqFooterStack(liqText, bufferText);
    for (const px of [FOOT_PX, FOOT_SMALL_PX]) {
      if (stack.every((line) => widthAt(steadyDigits(line), px) <= room)) return { lines: stack, px };
    }
    return alone;
  }
  for (let i = liqFooterBand(tapeW); i < all.length - 1; i++) {
    for (const px of [FOOT_PX, FOOT_SMALL_PX]) {
      if (widthAt(steadyDigits(all[i]), px) <= room) return { lines: [all[i]], px };
    }
  }
  return alone;
}

/** What a live tick moved the price by, floating off the tape's pen ("+$21", "−$7"). */
export function tickDelta(by: number): string {
  return `${by > 0 ? '+' : '−'}${fmtUSD(Math.abs(by))}`;
}

/** A moment along the tape's bottom: the hour and minute on the 12-hour clock ("1:05" — the readout's and the price
 *  bar's clock, BL68; the prototypes print 24 hours), and the second too on a short span ("1:05:30"). No AM or PM: the
 *  tape shows the last minutes, and its readout names the moment whole. */
export function tapeClock(ms: number, secs: boolean): string {
  const t = new Date(ms);
  const hm = `${t.getHours() % 12 || 12}:${String(t.getMinutes()).padStart(2, '0')}`;
  return secs ? `${hm}:${String(t.getSeconds()).padStart(2, '0')}` : hm;
}

/** The tape's dollars — its scale's two levels: whole, the app's one format (`fmtUSD`), never the drawing's own (v1.4). */
export function tapePriceText(price: number): string {
  return fmtUSD(price);
}

/** The chart's readout, in the Dashboard chart's words (`PriceChart`'s tooltip, the owner's ask of 2026-11-25): its
 *  clock — `toLocaleTimeString('en-US')`, the device's time, as there — to the second, because the tape holds a price a
 *  second ("8:34:12 AM"); and its price, named as there ("BTC : $100,011"), in the Almanac's whole dollars. */
export function readoutTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}
export function readoutPrice(price: number): string {
  return `BTC : ${fmtUSD(price)}`;
}

/** What a change of the loan moved Coinbase's liquidation price by, in its tag for a moment ("▼ $1,240"). */
export function liqShift(by: number): string {
  const a = Math.abs(by);
  return `${by < 0 ? '▼' : '▲'} ${a >= 1e4 ? usdK(a) : fmtUSD(a)}`;
}

/** The month's two flows, as the scene hands them over: THIS MONTH's run (the plan of record's month 1) and the CB Loan
 *  tab's monthly interest. */
export interface FlowFigures {
  /** Coinbase's interest a month at today's balance — the CB Loan tab's "Monthly interest". 0 with no Coinbase loan. */
  cbInterestUsd: number;
  /** Strike's interest this month — THIS MONTH's figure (`strikeInterestUsd`, its estimate of Strike's minimum). */
  strikeInterestUsd: number;
  /** Drawn on Strike for the bills this month (`strikeDrawn`). */
  drawnUsd: number;
  /** Coinbase's fee on this month's refinance (`refinancedFeeUsd`): new debt, so it is in — the move itself isn't (v1.4). */
  feeUsd: number;
  /** Repaid from spare income this month, on both loans (`strikeRepaidUsd + cbRepaidUsd`). */
  repaidUsd: number;
  /** Strike's minimum paid from income this month (`strikeMinPaidUsd`). */
  minPaidUsd: number;
  /** The cash reserve's cure of a Strike call this month (`cashToCureUsd`). */
  cureUsd: number;
  /** In: the interest, the draw and a refinance's fee. Out: the repayments, the minimum and the cure. */
  inUsd: number;
  outUsd: number;
}

/** Everything the canvas writes that the scene settles at rest, from its figures — the prototypes' words, their
 *  "buffer" among them (BL64). */
export interface EngineLabels {
  priceTitle: string;
  priceText: string;
  /** Over the price's tag while a price is tried: a tap goes back to today's. */
  backHint: string;
  /** Over the price's tag until the piston has been dragged. */
  dragHint: string;
  liqTitle: string;
  liqText: string;
  bufferText: string;
  bufferWord: string;
  gaugeText: string;
  gaugeLiqMark: string;
  cbName: string;
  cbCoins: string;
  cbOwe: string;
  skName: string;
  skCoins: string;
  skOwe: string;
  /** Coinbase would sell: the banner's two lines; null while it wouldn't. */
  bannerTitle: string | null;
  bannerCoins: string | null;
  inTitle: string;
  inText: string;
  outTitle: string;
  outText: string;
  motorName: string;
  wheelTop: string;
}

export interface LabelFigures {
  price: number;
  tried: boolean;
  hasCbLoan: boolean;
  cbCoins: number;
  cbDebt: number;
  cbLiq: number;
  cbLtv: number;
  cbLevel: SafetyLevel;
  cbLiqFrac: number;
  skCoins: number;
  skDebt: number;
  drop: number | null;
  sells: boolean;
  atSupportOver: boolean;
  flows: FlowFigures | null;
  feed: FeedState;
  /** What Coinbase would sell at the price drawn, at most (the CB Loan tab's liquidation math, its full-repayment case);
   *  null while it wouldn't. */
  sellBtc: number | null;
}

/** A price on the canvas: whole dollars, "$1.25M" from a million (the prototypes' tags). */
const tagUsd = (n: number): string => (Math.abs(n) >= 1e6 ? usdK(n) : fmtUSD(n));

export function engineLabels(f: LabelFigures): EngineLabels {
  const cbOwes = f.hasCbLoan && shownUsd(f.cbDebt);
  const draws = f.flows !== null && shownUsd(f.flows.drawnUsd);
  const fee = f.flows !== null && shownUsd(f.flows.feeUsd);
  return {
    priceTitle: f.tried ? 'Test price' : 'Price',
    priceText: tagUsd(f.price),
    backHint: '↺ back to live',
    dragHint: '↕ drag',
    liqTitle: 'Liquidation',
    liqText: tagUsd(f.cbLiq),
    bufferText: f.drop === null ? '—' : bufferPctText(f.drop),
    bufferWord: 'buffer',
    gaugeText: f.hasCbLoan ? fmtLtvPct(f.cbLtv, 0) : '—',
    gaugeLiqMark: (f.cbLiqFrac * 100).toFixed(0),
    cbName: 'Coinbase',
    cbCoins: btc2(f.cbCoins),
    cbOwe: cbOwes ? `owe ${usdK(f.cbDebt)}` : 'no loan',
    skName: 'Strike',
    skCoins: btc2(f.skCoins),
    skOwe: shownUsd(f.skDebt) ? `owe ${usdK(f.skDebt)}` : 'paid',
    bannerTitle: f.sells ? 'Coinbase would sell' : null,
    bannerCoins: f.sells && f.sellBtc !== null ? `up to ${btc2(f.sellBtc)}` : null,
    inTitle: draws ? 'INTEREST AND DRAWS IN' : fee ? 'INTEREST AND A FEE IN' : 'INTEREST DRIPS IN',
    inText: f.flows === null ? '—' : `+${fmtUSD(f.flows.inUsd)} a month`,
    outTitle: 'PAYMENTS FLOW OUT',
    outText: f.flows === null ? '—' : `${shownUsd(f.flows.outUsd) ? '−' : ''}${fmtUSD(f.flows.outUsd)} a month`,
    motorName: 'Price motor',
    wheelTop: 'Top',
  };
}

/**
 * The status over the machine (BL68) — v2's readout: a pill with the Dashboard's level word (Safe · Fair · Poor), then the
 * sentence that matters and the line under it, in v2's words with the app's figures. The level decides the pill's colour
 * and the sentence's figure — the Dashboard's three levels (BL68 call 1), painted in v2's shades by the page's theme.
 * `strong` is the part v2 sets in bold: the buffer, or "would sell coins"; empty when nothing is.
 */
export interface EngineStatus {
  /** The Dashboard's level for Coinbase at the price drawn — at or under the liquidation price, 'act'; null with no loan
   *  reading (no loan, nothing owed, or no coins behind the debt). */
  level: SafetyLevel | null;
  chip: string | null;
  head: { pre: string; strong: string; post: string };
  sub: string;
}

const TRIED_SAY = " This is a price you're trying, not the live one.";

export function engineStatus(f: Pick<LabelFigures, 'hasCbLoan' | 'cbDebt' | 'cbLiq' | 'cbCoins' | 'cbLtv' | 'cbLevel' | 'cbLiqFrac'
  | 'drop' | 'sells' | 'tried' | 'price' | 'sellBtc' | 'skCoins'>): EngineStatus {
  const plain = (head: string, sub: string): EngineStatus => ({ level: null, chip: null, head: { pre: head, strong: '', post: '' }, sub });
  if (!f.hasCbLoan) return plain('There is no Coinbase loan, so Coinbase can sell nothing.', `With no loan there is no liquidation price. Strike holds ${btcText(f.skCoins)}.`);
  if (!shownUsd(f.cbDebt)) return plain('Coinbase: nothing owed, so Coinbase can sell nothing.', 'With nothing owed there is no liquidation price.');
  if (!(f.cbLiq > 0) || f.drop === null) return plain(noCoinsWords(f.cbDebt), 'With no coins behind it there is no liquidation price.');
  const tried = f.tried ? TRIED_SAY : '';
  if (f.sells) {
    const sold = f.sellBtc !== null ? ` It would sell up to ${btcText(f.sellBtc)} of the ${btcText(f.cbCoins)} behind the loan.` : '';
    return {
      level: 'act', chip: LEVEL_WORD.act,
      head: { pre: `At ${fmtUSD(f.price)} Coinbase `, strong: 'would sell coins', post: ' to repay the loan.' },
      sub: `That is under the liquidation price of ${fmtUSD(f.cbLiq)}.${sold}${tried}`,
    };
  }
  return {
    level: f.cbLevel, chip: LEVEL_WORD[f.cbLevel],
    head: { pre: '', strong: bufferPctText(f.drop), post: ' buffer to the liquidation price' },
    sub: `Coinbase sells coins to repay the loan only if bitcoin falls below ${fmtUSD(f.cbLiq)}. The loan is ${fmtLtvPct(f.cbLtv)} of the coins' value; its limit is ${fmtLtvPct(f.cbLiqFrac)}.${tried}`,
  };
}

/** The status's sentence, whole — what a screen reader and a test read. */
export function statusText(st: EngineStatus): string {
  return `${st.head.pre}${st.head.strong}${st.head.post}`;
}

/** A Coinbase debt with no coins held against it — its loan level is infinite and it has no liquidation price (v1.4). */
function noCoinsWords(debt: number): string {
  return `Coinbase: ${fmtUSD(debt)} owed, with no coins held against it.`;
}

/** The owner's Dashboard's at-support line (`ownerAtSupportLine`), in the Almanac's whole dollars: `cbAtSupportLine`, and
 *  — while Coinbase is over and this month's move brings it within — the move's clause (v1.4). */
export function atSupportText(r: CbAtSupport, moveBringsCbWithin: boolean): string {
  return cbAtSupportLine(r, fmtUSD) + (r.over && moveBringsCbWithin ? CB_MOVE_BRINGS_WITHIN : '');
}

/**
 * The plan at a halt: paused below support, or its breaker has tripped ("the model is broken") — and, one month-end short of
 * the break, the month-end that decides. It is the plan's state at today's price and stays put while a price is tried.
 */
export interface PlanHalt {
  state: 'paused' | 'broken';
  /** Month-ends in a row back at support that start the plan again after a break; null when nothing does. */
  rearm: number | null;
  /** While broken: how many of those so far. Null on a modelled month. */
  backSoFar: number | null;
  /** The month-end that would break the model: its last day, and the close it counts under. Null while none would, or when
   *  the price history doesn't reach last month's end. */
  decides: { monthEndISO: string; usd: number } | null;
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function planHaltText(h: PlanHalt, now: boolean): string {
  const the = now ? 'Today the' : 'The';
  const until = h.rearm !== null ? ` until ${h.rearm} month-ends in a row back at support` : ' for the rest of this run';
  if (h.state === 'broken') return `${the} model is broken: no new debt${until}${h.backSoFar !== null && h.rearm !== null ? ` (${h.backSoFar} so far)` : ''}.`;
  const decides = h.decides !== null
    ? ` If ${MONTH_NAMES[Number(h.decides.monthEndISO.slice(5, 7)) - 1]} closes under ${fmtUSD(h.decides.usd)} too, that lasts${until}.` : '';
  return `${the} plan is paused below support: no new debt.${decides}`;
}

/** The at-support line, under the headline while Coinbase is over the plan's limit at support (`atSupportText`); null
 *  within it, or with no reading. */
export function atSupportNote(f: Pick<CardFigures, 'cbAtSupport' | 'moveBringsCbWithin'>): string | null {
  return f.cbAtSupport !== null && f.cbAtSupport.over ? atSupportText(f.cbAtSupport, f.moveBringsCbWithin) : null;
}

/**
 * The price bar over the picture (BL67) — the owner's prototypes' nameplate, where the face's framing sentence was (his
 * ask, 2026-11-25: "replace it with how it looks in the screenshot … showing the price and coinbase information"). The
 * market's price as the Engine draws it, the feed's state in a pill, the day's move as a pill and a line, and where and
 * when the price came from. The day's move and range are the Dashboard chart's 1D line, one expression
 * (`lib/priceMove.ts`): the two never disagree. The pill and the line show only while the price is the market's (live, or
 * last seen) and the line is fresh (the Dashboard then prints its "as of" instead). The range's ends print as the
 * prototypes print them (`usdK`, above: "$98.0K").
 */
export const PLATE_ASSET = 'Bitcoin';
export const PLATE_SOURCE = 'Coinbase';
export const PLATE_LABEL = "Bitcoin's price";
export const PLATE_DAY = 'Past 24 hours';

/** The feed's state, in the prototypes' words. */
export function platePill(feed: FeedState): string {
  return feed === 'live' ? 'Live' : feed === 'stale' ? 'Last seen' : feed === 'manual' ? 'Your price' : 'Not live';
}

/** The day's line in a 58 × 18 box, as the prototypes draw theirs: a point per price, oldest at the left; a flat line
 *  across the middle. */
export function sparkPoints(line: readonly PricePoint[]): string {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of line) {
    if (p.price < lo) lo = p.price;
    if (p.price > hi) hi = p.price;
  }
  const n = line.length;
  return line.map((p, i) => {
    const x = (i / (n - 1)) * 56 + 1;
    const y = 16 - (hi > lo ? (p.price - lo) / (hi - lo) : 0.5) * 14;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

export interface PlateView {
  pill: string;
  /** The day's move — "▲ 2.3%": the Dashboard's 1D figure, one decimal. */
  change: { up: boolean; text: string } | null;
  spark: { up: boolean; points: string } | null;
  note: string;
}

/** With no price ever heard, the Engine runs on a new plan's sample: said on the bar, on the price's card and by Macro's Outside lamp (Batch 1b). */
export const NO_PRICE_YET = 'No price yet: this is an example';

/** The bar's words and marks. `day` is the Dashboard chart's 1D line with the live price as its last point, while that
 *  history is fresh — else null; `liveAt`, when this device heard the live price; `now`, for the day of one heard before today. */
export function plateView(feed: FeedState, liveAt: number | null, day: readonly PricePoint[] | null, now = liveAt ?? 0): PlateView {
  const market = feed === 'live' || feed === 'stale';
  const line = market && day !== null && day.length >= 2 ? day : null;
  const pct = line !== null ? lineChangePct(line) : null;
  const change = pct === null ? null : { up: pct >= 0, text: `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(1)}%` };
  const spark = pct === null || line === null ? null : { up: pct >= 0, points: sparkPoints(line) };
  const range = feed === 'live' && line !== null ? lineRange(line) : null;
  let note: string;
  if (feed === 'manual') note = 'Using the price you typed.';
  else if (feed === 'off' || liveAt === null) note = NO_PRICE_YET;
  else if (feed === 'stale') {
    const when = asOfLabel(liveAt, now).replace(/^as of /, '');   // "Dec 29, 2:05 PM", or the time alone today
    note = `${PLATE_SOURCE} · last price ${when.includes(',') ? `on ${when}` : `at ${readoutTime(liveAt)}`}`;
  }
  else note = `${PLATE_SOURCE} · ${readoutTime(liveAt)}${range === null ? '' : ` · 24h range ${usdK(range.lo)} to ${usdK(range.hi)}`}`;
  return { pill: platePill(feed), change, spark, note };
}

/** The note under the canvas while a price is tried. */
export const TRIED_NOTE = "A price you're trying: nothing is saved, and the plan doesn't change.";

/** The live price card's way to read the tape, as the Dashboard's chart reads (the owner's ask of 2026-11-25). */
export const TAPE_READ_NOTE = 'Slide a finger along the tape, or point at it, to read its price at any moment.';

/** A part's card's way out, for a screen reader. */
export const CARD_CLOSE = 'Close';

/** The try row's buttons. */
export const TRY_DOWN = '−10%';
export const TRY_UP = '+10%';
export const TRY_BACK = "Back to today's price";

/** The parts a tap (or a button) can open, in the row's order. */
export type EnginePart = 'price' | 'sale' | 'coinbase' | 'strike' | 'gauge' | 'cycle' | 'tape' | 'month';
export const PART_NAMES: Record<EnginePart, string> = {
  price: 'Price', sale: 'Liquidation', coinbase: 'Coinbase', strike: 'Strike', gauge: 'Loan level', cycle: 'Cycle',
  tape: 'Live price', month: 'This month',
};
export const PART_ORDER: readonly EnginePart[] = ['price', 'sale', 'coinbase', 'strike', 'gauge', 'cycle', 'tape', 'month'];

/** A part's card: its title and its lines. */
export interface PartCard { title: string; lines: string[] }

export interface CardFigures extends LabelFigures {
  realPrice: number;
  /** The tape's half hour, high to low, in percent (`roughOf`): what the motor's speed says. */
  roughPct: number | null;
  cbAprPct: number;
  skLtv: number;
  skLevel: SafetyLevel;
  skLiq: number;
  strikeLiqLtvPct: number;
  cbLtvTriggerPct: number;
  cbActAt: number;
  cbAtSupport: CbAtSupport | null;
  /** This month's move brings Coinbase within its limit at support (THIS MONTH's `planMoveBringsCbWithin`, as the owner's
   *  Dashboard is told it): the at-support line says so (v1.4). */
  moveBringsCbWithin: boolean;
  leg: CycleLegView | null;
}

/** What the motor's speed says. */
export function roughText(roughPct: number | null): string {
  return roughPct === null ? 'The motor turns while the price is live, faster the rougher the market.'
    : `The motor turns faster the rougher the market: bitcoin ranged ${roughPct.toFixed(2)}% in this half hour.`;
}

/** A part's card, in words. */
export function partCard(part: EnginePart, f: CardFigures): PartCard {
  switch (part) {
    case 'price':
      return {
        title: f.tried ? `Test price ${fmtUSD(f.price)}` : `Bitcoin ${fmtUSD(f.price)}`,
        lines: f.tried
          ? [`Today's price is ${fmtUSD(f.realPrice)}. The piston, the loan levels, the buffer and the gauge follow the price you're trying; the month's two pipes stay the plan's, at today's price.`, TRIED_NOTE]
          : [f.feed === 'manual' ? 'Your manual price — the one every screen reads while it is set.'
            : f.feed === 'off' ? `${NO_PRICE_YET}.`
              : f.feed === 'stale' ? 'The last price heard: every screen reads it until a new one comes.'
                : 'The price every screen reads, kept live while the app is open.',
          'Drag the piston, or use the buttons below, to try another price.'],
      };
    case 'sale': {
      if (!f.hasCbLoan || !shownUsd(f.cbDebt) || !(f.cbLiq > 0)) {
        return {
          title: 'Liquidation',
          lines: [!f.hasCbLoan ? 'No Coinbase loan, so there is no liquidation price.'
            : shownUsd(f.cbDebt) ? `${noCoinsWords(f.cbDebt).slice(0, -1)}, so there is no liquidation price.`
              : 'Coinbase: nothing owed, so there is no liquidation price.'],
        };
      }
      return {
        title: `Liquidation ${fmtUSD(f.cbLiq)}`,
        lines: [
          `If bitcoin falls to ${fmtUSD(f.cbLiq)}, Coinbase sells coins to repay its loan — at ${fmtLtvPct(f.cbLiqFrac, 0)} loan to value.`,
          f.drop === null ? '' : f.sells
            ? 'This price is at or under it.'
            : `The buffer to it is ${bufferPctText(f.drop)}: how far bitcoin would have to fall to reach it.`,
        ].filter((l) => l !== ''),
      };
    }
    case 'coinbase':
      return {
        title: 'Coinbase',
        lines: !f.hasCbLoan
          ? ['No Coinbase loan is switched on.']
          : [
            `${btcText(f.cbCoins)} held, ${fmtUSD(f.cbDebt)} owed, with interest to today.`,
            `Its loan level is ${fmtLtvPct(f.cbLtv)} — ${LEVEL_WORD[f.cbLevel]}, as on the Dashboard.`,
            ...(f.cbAtSupport !== null ? [atSupportText(f.cbAtSupport, f.moveBringsCbWithin) + '.'] : []),
          ],
      };
    case 'strike':
      return {
        title: 'Strike',
        lines: [
          `${btcText(f.skCoins)} held, ${fmtUSD(f.skDebt)} owed.`,
          shownUsd(f.skDebt) && f.skLiq > 0
            ? `Its loan level is ${fmtLtvPct(f.skLtv)} — ${LEVEL_WORD[f.skLevel]}; Strike sells at ${fmtLtvPct(f.strikeLiqLtvPct / 100, 0)}, if bitcoin falls to ${fmtUSD(f.skLiq)}.`
            : 'Nothing owed, so Strike has nothing to sell.',
        ],
      };
    case 'gauge':
      return {
        title: f.hasCbLoan ? `Loan level ${fmtLtvPct(f.cbLtv)}` : 'Loan level',
        lines: f.hasCbLoan
          ? [
            `Coinbase's loan against its coins at this price — ${LEVEL_WORD[f.cbLevel]}, the Dashboard's word.`,
            `Safe under your ${fmtLtvPct(f.cbLtvTriggerPct / 100, 0)} trigger, Fair to ${fmtLtvPct(f.cbActAt, 0)}, Poor from there; Coinbase sells at ${fmtLtvPct(f.cbLiqFrac, 0)}.`,
          ]
          : ['No Coinbase loan is switched on.'],
      };
    case 'cycle':
      return f.leg === null
        ? { title: 'The 4-year cycle', lines: ['Outside the Cycle Clock\'s projection.'] }
        : {
          title: `${f.leg.phase} ~${f.leg.pct}%`,
          lines: [
            `The wheel turns once every four years, as the Cycle Clock's cadence: ${f.leg.route}, from the ${turnDate(f.leg.prev.date)} ${f.leg.prev.word} toward the ${turnDate(f.leg.next.date)} ${f.leg.next.word}.`,
            'An idealized pattern, not a forecast; it moves no figure here.',
          ],
        };
    case 'tape':
      return {
        title: 'Live price',
        lines: [
          f.tried
            ? 'A price is being tried, so the motor rests; the tape still shows the market\'s last half hour.'
            : f.feed === 'manual'
              ? 'A manual price is set, so the motor rests; the tape still shows the market\'s last half hour.'
              : f.feed === 'live' ? `The market's last half hour, price by price: each new one sparks down the wire, and lifts or drops the piston its way. ${roughText(f.roughPct)}`
                : f.feed === 'stale' ? 'The live price hasn\'t updated for a while; the tape shows the last prices it has.'
                  : 'No live price yet; the tape fills in as prices arrive.',
          TAPE_READ_NOTE,
        ],
      };
    case 'month': {
      const fl = f.flows;
      if (fl === null) return { title: 'This month', lines: ['The plan\'s month isn\'t ready yet.'] };
      const ins = [
        f.hasCbLoan ? `Coinbase's interest ${fmtUSD(fl.cbInterestUsd)} (at today's balance)` : null,
        `Strike's interest ${fmtUSD(fl.strikeInterestUsd)}`,
        shownUsd(fl.drawnUsd) ? `${fmtUSD(fl.drawnUsd)} drawn for the bills` : null,
        shownUsd(fl.feeUsd) ? `Coinbase's fee on the refinance ${fmtUSD(fl.feeUsd)}` : null,
      ].filter((s): s is string => s !== null);
      const outs = [
        shownUsd(fl.repaidUsd) ? `${fmtUSD(fl.repaidUsd)} repaid from spare income` : null,
        shownUsd(fl.minPaidUsd) ? `Strike's minimum, ${fmtUSD(fl.minPaidUsd)}, paid from income` : null,
        shownUsd(fl.cureUsd) ? `${fmtUSD(fl.cureUsd)} from the cash reserve` : null,
      ].filter((s): s is string => s !== null);
      return {
        title: 'This month',
        lines: [
          `In: ${ins.join(', ')} — ${fmtUSD(fl.inUsd)}.`,
          outs.length > 0 ? `Out: ${outs.join(', ')} — ${fmtUSD(fl.outUsd)}.` : 'Out: nothing is repaid this month.',
          'The plan\'s month, as THIS MONTH shows it; moves between the two loans are left out, but a refinance\'s fee is new debt, so it is in.',
        ],
      };
    }
  }
}

/** What the canvas says to a screen reader. */
export function engineAria(f: LabelFigures): string {
  const parts = [`The Engine, ${f.tried ? 'at a price you are trying' : 'right now'}. Bitcoin ${fmtUSD(f.price)}.`];
  if (f.hasCbLoan && shownUsd(f.cbDebt) && f.cbLiq > 0 && f.drop !== null) {
    parts.push(f.sells
      ? `At or under Coinbase's liquidation price, ${fmtUSD(f.cbLiq)}.`
      : `Coinbase's liquidation price is ${fmtUSD(f.cbLiq)}, a ${bufferPctText(f.drop)} buffer.`);
    parts.push(`Coinbase's loan level ${fmtLtvPct(f.cbLtv)}, ${LEVEL_WORD[f.cbLevel]}.`);
  } else if (f.hasCbLoan && shownUsd(f.cbDebt)) parts.push(noCoinsWords(f.cbDebt));
  if (f.flows !== null) parts.push(`This month ${fmtUSD(f.flows.inUsd)} flows into the loans and ${fmtUSD(f.flows.outUsd)} is paid out.`);
  return parts.join(' ');
}

/**
 * v2's month panel under the machine (BL68 call 3) — "One month, one stroke": what drips into the loans this month and
 * what flows out of them, as the pipes carry it. The pipes' own figures (`engineFlows`: THIS MONTH's run, month 1, and
 * the CB Loan tab's interest — no new math); what is logged so far is THIS MONTH's "paid" (the Ledger's paydowns on both
 * loans this month, `planLedgerParts`' figure). The words began as v2's (`renderMM`), each 50¢ its threshold; the red line
 * is Coinbase's liquidation price, named only while there is one. v2 read its direction off the two loans' total — false
 * whenever the payments go to Strike, or coins are pledged: the line is Coinbase's alone. It is read off the plan's own next
 * month now (`redLineMove`), and says why.
 */
export const MONTH_TITLE = 'One month, one stroke';

export interface MonthStroke {
  inLabel: string;
  inText: string;
  outText: string;
  loggedText: string;
  netText: string;
  /** The in share of the bar, 0–100. */
  pin: number;
  aria: string;
  say: string;
}

/** What drips in, named for what it holds (v1.1 — the owner's call D11): interest always; the draws and a refinance's fee
 *  when there are any (each 50¢ its threshold). */
export function monthInLabel(fl: Pick<FlowFigures, 'drawnUsd' | 'feeUsd'>): string {
  const draws = fl.drawnUsd > 0.5;
  const fee = fl.feeUsd > 0.5;
  return draws && fee ? 'Interest, draws and fee in' : draws ? 'Interest and draws in' : fee ? 'Interest and fee in' : 'Interest in';
}

/** What moves the red line by next month: how far, in dollars, and the thing that moves it most that way. */
export type RedLineWhy = 'interest' | 'interestStrike' | 'moved' | 'coinsOut' | 'coinsIn' | 'repaid' | 'gone';
export interface RedLineMove { byUsd: number; why: RedLineWhy }

/** The red line's sentence: under a dollar it holds still; else what moves it, which way and how far. */
export function redLineText(r: RedLineMove): string {
  if (r.why === 'gone') return "By next month Coinbase's loan is repaid, and the red line goes.";
  if (Math.abs(r.byUsd) < 1) return 'The red line holds still.';
  const by = `the red line ${fmtUSD(Math.abs(r.byUsd))} by next month.`;
  switch (r.why) {
  case 'interest': return `Interest lifts ${by}`;
  case 'interestStrike': return `The payments go to Strike, so interest still lifts ${by}`;
  case 'moved': return `Debt moved onto Coinbase's loan lifts ${by}`;
  case 'coinsOut': return `Coins leaving Coinbase lift ${by}`;
  case 'coinsIn': return `Coins added at Coinbase lower ${by}`;
  case 'repaid': return `Coinbase's loan shrinks, which lowers ${by}`;
  default: { const never: never = r.why; throw new Error(`unhandled red line reason: ${String(never)}`); }
  }
}

export function monthStroke(fl: Pick<FlowFigures, 'inUsd' | 'outUsd' | 'drawnUsd' | 'feeUsd'>, loggedUsd: number, line: RedLineMove | null): MonthStroke {
  const inn = fl.inUsd;
  const out = fl.outUsd;
  const net = inn - out;
  const pin = (inn / Math.max(1, inn + out)) * 100;
  const nothing = inn < 0.5 && out < 0.5;
  const loans = nothing ? 'Nothing is owed, so nothing moves through the loans this month.'
    : Math.abs(net) < 0.5 ? 'What drips in and what flows out are about even, so the loans hold still.'
      : net < 0 ? 'More flows out than drips in, so the loans shrink this month.'
        : 'More drips in than flows out, so the loans grow this month.';
  const say = nothing || line === null ? loans : `${loans} ${redLineText(line)}`;
  return {
    inLabel: monthInLabel(fl),
    inText: `+${fmtUSD(inn)}`,
    outText: `${out > 0.5 ? '−' : ''}${fmtUSD(out)}`,
    loggedText: `${fmtUSD(loggedUsd)} logged so far`,
    netText: `${net < -0.5 ? '−' : net > 0.5 ? '+' : ''}${fmtUSD(Math.abs(net))}`,
    pin,
    aria: `Of everything moving through the loans this month, ${Math.round(pin)}% drips in and ${Math.round(100 - pin)}% flows out.`,
    say,
  };
}

/** The panel's month (v1.1 — the owner's call D9): the strategy month its figures are, named as THIS MONTH's card names
 *  it — "Month 3 of 12" — and not the calendar's, which a plan that didn't start on the 1st straddles. After the plan's
 *  year, month 12, as THIS MONTH's. */
export function monthOf(month: number): string {
  return `Month ${month} of 12`;
}

/** The price line's type on a phone (BL68, amended 2026-11-26): the whole line on one line, its text shrinking just enough
 *  to fit — never a second line, never cut. `needed` is its width at `basePx`, `room` the width it has; a tenth of a pixel
 *  down from the exact fit, so rounding never pushes it over. ONE step: `fitFontLoop` takes as many as the font needs. */
export function fitFontPx(basePx: number, needed: number, room: number): number {
  if (!(needed > 0) || !(room > 0) || needed <= room) return basePx;
  return Math.floor(basePx * (room / needed) * 10 - 1) / 10;
}

/** The smallest the line's type goes: a floor for the loop, far under any phone's need (a 280 px phone needs ~11 px). */
export const FIT_FLOOR_PX = 6;

/** The fit, measured until it fits (v1.1 — Claude Code's C1 on the owner's Mac): a font's width is not its size times a
 *  constant — Apple's system font loosens as it shrinks, so one step (`fitFontPx`) left the line 1–5 px over at 280–320 px.
 *  `widthAt(px)` sets the size and measures; each step is at least a tenth of a pixel smaller, so it ends — at a fit, or at
 *  `FIT_FLOOR_PX`. Already fitting, it measures once and keeps `basePx`; with no width measured, as styled. */
export function fitFontLoop(basePx: number, widthAt: (px: number) => number, room: number): number {
  if (!(room > 0)) return basePx;
  let px = basePx;
  let needed = widthAt(px);
  for (let i = 0; i < 40 && needed > room && px > FIT_FLOOR_PX; i++) {
    px = Math.max(FIT_FLOOR_PX, Math.min(fitFontPx(px, needed, room), Math.round(px * 10 - 1) / 10));
    needed = widthAt(px);
  }
  return px;
}
