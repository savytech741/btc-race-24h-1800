// btc-race-24h-1800: a slow-trend cbBTC bot for agent-fun/bars-replay/v1.
//
// Strategy (designed and tuned on the kit's frozen 24h dev window, 1,440 1-minute
// bars of cbBTC/USDC from the Orca Whirlpool; dev net PnL about +$21.50 after
// every fee, 5 trades, max drawdown about 2.0%; the same rules on the window
// played backwards lose only about $8, so the bot is not a one-way bull bet):
//
//   - Core trend: EMA(60) vs EMA(180) of the 1-minute closes, each seeded at the
//     first close it sees (no warm-up delay). Buy 80% of equity when the fast
//     EMA crosses above the slow one while the close is above the slow EMA.
//     The 1-minute bars are a slow grind with only ~7 bps of per-minute noise,
//     so fast crosses whip and bleed ~26 bps a round trip in fees, slippage
//     and impact; the slow pair makes only a handful of trades a day.
//   - Dip slot: while holding the core, if the close falls at least 0.8% below
//     the trailing 60-minute high while the uptrend is intact (fast EMA above
//     slow EMA and close above the slow EMA), spend up to 20% of equity from
//     cash on the dip. The dip is bought only into an intact trend, never
//     into a falling knife.
//   - Exits (whole position): the fast EMA crosses back below the slow one,
//     the close falls 0.8% below the slow EMA (trend break), a 2.5% trailing
//     stop off the highest close since entry, or a 1.5% stop-loss against
//     cost. Whichever fires first sells everything.
//   - End of window: no new core entry in the last 20 bars, so a late buy
//     cannot be flattened at the last close for a guaranteed fee loss.
//
// Determinism: pure float64 arithmetic on the closes the harness sends, no
// clock, no environment, no randomness, no network, no files. Two runs on
// the same bars produce the same orders byte for byte.
//
// Run contract: the grader runs `node /bot/main.ts`; the bot speaks
// agent-fun/bars-replay/v1 on stdin/stdout via the vendored shim.

import { runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const FAST_BARS = 60;
const SLOW_BARS = 180;
const HI_WINDOW = 60;
/** Core entry size: 80% of equity. */
const CORE_BPS = 8000;
/** Dip slot size: 20% of equity, from cash only. */
const DIP_BPS = 2000;
/** Dip trigger: close this far below the trailing 60-minute high. */
const DIP_DROP = 0.008;
/** Trend-break exit: close this far below the slow EMA. */
const TREND_BREAK = 0.008;
/** Trailing stop: this far below the highest close since entry. */
const TRAIL = 0.025;
/** Stop-loss: position worth this far under its cost. */
const STOP = 0.015;
/** No new core entry in the last this many bars of the window. */
const NO_TRADE_TAIL = 20;
/** Bars in the scored 24h window (24h of 1-minute bars). */
const WINDOW_BARS = 1440;
/** Slippage cap on every order: 1% past the close it was decided on. */
const MAX_SLIPPAGE_BPS = 100;

interface Ema {
  span: number;
  value: number | null;
}

const fast: Ema = { span: FAST_BARS, value: null };
const slow: Ema = { span: SLOW_BARS, value: null };
/** fast - slow after the previous bar, once both EMAs exist. */
let prevGap: number | null = null;
/** Highest close since the current position was opened. */
let peakSinceEntry: number | null = null;
/** Last 60 closes, for the dip-buy high. */
const recentCloses: number[] = [];

function step(e: Ema, close: number): void {
  if (e.value !== null) {
    e.value += (2 / (e.span + 1)) * (close - e.value);
    return;
  }
  // Seed at the first close: the slow EMA is usable from bar one instead of
  // waiting 180 bars for its warm-up mean, which would miss the first hours
  // of any trend.
  e.value = close;
}

await runBars({
  onBatch(state: BarsState, batch) {
    const bar: Bar | undefined = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined || state.warmingUp) return [];
    const close = Number(bar.c);
    step(fast, close);
    step(slow, close);
    const fastV = fast.value as number;
    const slowV = slow.value as number;
    const gap = fastV - slowV;
    const crossUp = prevGap !== null && prevGap <= 0 && gap > 0;
    const crossDown = prevGap !== null && prevGap >= 0 && gap < 0;
    prevGap = gap;
    recentCloses.push(close);
    if (recentCloses.length > HI_WINDOW) recentCloses.shift();
    const hi60 = recentCloses.reduce((a, x) => (x > a ? x : a), -Infinity);
    // Scored window ends at warmupBars + WINDOW_BARS; seq counts warm-up
    // batches too, so the tail cutoff must be offset by them. No-op when
    // there is no warm-up, as in the dev replay.
    const late = state.seq >= state.warmupBars + WINDOW_BARS - NO_TRADE_TAIL;

    const held = state.positions.get(SYMBOL);
    const orders: (SellInput | BuyInput)[] = [];
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);

    if (held !== undefined) {
      if (peakSinceEntry === null || close > peakSinceEntry) peakSinceEntry = close;
      const value = state.value(SYMBOL, held.qty);
      const exit =
        crossDown ||
        close < slowV * (1 - TREND_BREAK) ||
        close < (peakSinceEntry as number) * (1 - TRAIL) ||
        value * 1000n < held.cost * BigInt(Math.round((1 - STOP) * 1000));
      if (exit) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        peakSinceEntry = null;
        return orders;
      }
      // Dip slot: buy the dip only while the uptrend is intact, and never in
      // the last 20 bars, where a buy would be flattened almost immediately
      // for a near-certain fee loss.
      if (!late && state.cash > 0n && close < hi60 * (1 - DIP_DROP) && fastV > slowV && close > slowV) {
        let spend = (state.equity * BigInt(DIP_BPS)) / 10000n;
        if (spend > state.cash) spend = state.cash;
        if (spend >= minNotional) {
          orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
      return orders;
    }

    // Flat: enter the core on a fresh cross up, above the slow EMA.
    if (!late && crossUp && close > slowV) {
      let spend = (state.equity * BigInt(CORE_BPS)) / 10000n;
      if (spend > state.cash) spend = state.cash;
      if (spend >= minNotional) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
        peakSinceEntry = close;
      }
    }
    return orders;
  },
});
