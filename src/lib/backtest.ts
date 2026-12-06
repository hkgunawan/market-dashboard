// Did the Supertrend flips make money on this symbol, and how did that compare with buying once
// and holding? A backtest of the rule the Flips page shows: in the market while the daily trend
// is up, out while it is down.
//
// No look-ahead: a decision is made at a bar's close and traded at the NEXT bar's real open. On
// Heikin Ashi candles the trend comes from the HA series, but the trades still use real prices,
// because nobody can buy at a Heikin Ashi price. Long only, no dividends, nothing earned on cash.

import { heikinAshi, supertrend, type Bar, type Trend } from "./indicators";

/** Commission and spread, per buy and per sell. */
export const COST_PER_SIDE = 0.001;
/** Supertrend starts with a guess, and its ATR needs time to settle. */
export const WARMUP_BARS = 200;
/** Less than a year of test after the warm-up is not worth showing. */
const MIN_TEST_DAYS = 365;
const DAY = 86_400;

export interface BacktestResult {
  /** First and last day of the test, YYYY-MM-DD (UTC). */
  from: string;
  to: string;
  trades: number;
  /** Share of trades that ended above their entry. An open trade counts at the last close. */
  winRate: number;
  /** Compounded growth per year: 0.078 is 7.8% a year. */
  perYear: number;
  /** The worst fall from a high, as a negative fraction: -0.64 is -64%. */
  worstDrop: number;
  longestLosingStreak: number;
  /** Share of days in the market. */
  inMarket: number;
}

export interface Backtest {
  /** Flips of normal candles, as on the Flips page. */
  candles: BacktestResult;
  /** Flips of Heikin Ashi candles, the chart's default view, traded at real prices. */
  ha: BacktestResult;
  /** Bought at the first open of the test and kept. */
  hold: BacktestResult;
}

/** 1 = in the market after this bar's close, 0 = out. Warm-up (null) counts as out. */
export function positionsFromTrend(direction: (Trend | null)[]): (0 | 1)[] {
  return direction.map((d) => (d === 1 ? 1 : 0));
}

// The page shows one decimal of a percent. With four stored decimals, 0.08549 became 0.0855 and
// then "8.6%": rounded twice. Five keep the second rounding honest, and signals.json small.
const round = (x: number) => Math.round(x * 100_000) / 100_000;
const isoDay = (time: number) => new Date(time * 1000).toISOString().slice(0, 10);

/**
 * Trades `positions`, decided at each bar's close, at the next bar's open, from bar `from` to
 * the end. `null` means: buy at the open of bar `from` and keep it.
 */
export function simulate(bars: Bar[], positions: (0 | 1)[] | null, from: number): BacktestResult {
  let equity = 1;
  let peak = 1;
  let worstDrop = 0;
  let holding = false;
  let entryEquity = 1;
  let trades = 0;
  let wins = 0;
  let losingRun = 0;
  let longestLosingStreak = 0;
  let daysIn = 0;

  const endTrade = () => {
    if (equity > entryEquity) {
      wins++;
      losingRun = 0;
    } else {
      losingRun++;
      longestLosingStreak = Math.max(longestLosingStreak, losingRun);
    }
  };

  for (let i = from; i < bars.length; i++) {
    const want = positions === null || positions[i - 1] === 1;
    const bar = bars[i];
    const prevClose = bars[i - 1].close;
    if (want && !holding) {
      entryEquity = equity;
      equity *= (bar.close / bar.open) * (1 - COST_PER_SIDE); // bought at the open
      holding = true;
      trades++;
    } else if (!want && holding) {
      equity *= (bar.open / prevClose) * (1 - COST_PER_SIDE); // sold at the open
      holding = false;
      endTrade();
    } else if (holding) {
      equity *= bar.close / prevClose;
    }
    if (holding) daysIn++;
    peak = Math.max(peak, equity);
    worstDrop = Math.min(worstDrop, equity / peak - 1);
  }
  if (holding) endTrade(); // the open trade, valued at the last close

  const years = (bars[bars.length - 1].time - bars[from].time) / DAY / 365.25;
  return {
    from: isoDay(bars[from].time),
    to: isoDay(bars[bars.length - 1].time),
    trades,
    winRate: trades ? round(wins / trades) : 0,
    perYear: round(equity ** (1 / years) - 1),
    worstDrop: round(worstDrop),
    longestLosingStreak,
    inMarket: round(daysIn / (bars.length - from)),
  };
}

/** null when the history is too short, or when a price can't be right. */
export function backtestFlips(bars: Bar[]): Backtest | null {
  if (bars.length <= WARMUP_BARS) return null;
  if ((bars[bars.length - 1].time - bars[WARMUP_BARS].time) / DAY < MIN_TEST_DAYS) return null;
  // one price of 0 would turn every number after it into Infinity or NaN
  const sane = bars.every((b) => [b.open, b.high, b.low, b.close].every((v) => Number.isFinite(v) && v > 0));
  if (!sane) return null;

  const candles = positionsFromTrend(supertrend(bars, 10, 3).direction);
  const ha = positionsFromTrend(supertrend(heikinAshi(bars), 10, 3).direction);
  return {
    candles: simulate(bars, candles, WARMUP_BARS),
    ha: simulate(bars, ha, WARMUP_BARS), // real bars: the HA series only decides
    hold: simulate(bars, null, WARMUP_BARS),
  };
}
