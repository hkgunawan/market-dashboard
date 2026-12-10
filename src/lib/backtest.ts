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
  /** MONTHLY_AMOUNT at the first open of every month. Missing in files from before 10 Dec 2026. */
  monthly?: MonthlyBuys;
}

/** Dollars put in each month: a round sum that is easy to read, nothing more. */
export const MONTHLY_AMOUNT = 100;

export interface MonthlyBuys {
  /** First buy and last close, YYYY-MM-DD (UTC): the same days as the other results. */
  from: string;
  to: string;
  /** Dollars put in. */
  putIn: number;
  /** Dollars it was worth at the last close. */
  worth: number;
  /** Money-weighted: the yearly rate that grows each payment, from its own day, into `worth`.
   *  Not the same measure as holding's perYear, which counts all the money from the first day. */
  perYear: number;
  /** The lowest close against the money put in by then: -0.4 is 40% below it. */
  worstVsPutIn: number;
  worstOn: string;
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

/**
 * MONTHLY_AMOUNT at bar `from` and at the first open of every month after it, never sold: no
 * timing at all, the plan of someone who saves part of a salary. Same cost as a trade.
 */
export function monthlyBuys(bars: Bar[], from: number): MonthlyBuys {
  const end = bars[bars.length - 1].time;
  let units = 0;
  let putIn = 0;
  let worstVsPutIn = Infinity;
  let worstOn = "";
  let month = "";
  const yearsLeft: number[] = []; // from each buy to the last close
  for (let i = from; i < bars.length; i++) {
    const bar = bars[i];
    const day = isoDay(bar.time);
    if (day.slice(0, 7) !== month) {
      month = day.slice(0, 7);
      units += (MONTHLY_AMOUNT * (1 - COST_PER_SIDE)) / bar.open;
      putIn += MONTHLY_AMOUNT;
      yearsLeft.push((end - bar.time) / DAY / 365.25);
    }
    const vs = (units * bar.close) / putIn - 1;
    if (vs < worstVsPutIn) {
      worstVsPutIn = vs;
      worstOn = day;
    }
  }
  const worth = units * bars[bars.length - 1].close;
  return {
    from: isoDay(bars[from].time),
    to: isoDay(end),
    putIn,
    worth: Math.round(worth * 100) / 100,
    perYear: round(moneyWeighted(yearsLeft, worth)),
    worstVsPutIn: round(worstVsPutIn),
    worstOn,
  };
}

// The yearly rate r at which every payment, grown by (1 + r) for its years, adds up to `worth`.
// That sum only rises with r, so halving the range always closes in on the answer.
function moneyWeighted(yearsLeft: number[], worth: number): number {
  const grown = (r: number) => yearsLeft.reduce((sum, t) => sum + MONTHLY_AMOUNT * (1 + r) ** t, 0);
  let lo = -0.9999;
  let hi = 1;
  while (grown(hi) < worth && hi < 1e6) hi *= 2;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (grown(mid) < worth) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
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
    monthly: monthlyBuys(bars, WARMUP_BARS),
  };
}
