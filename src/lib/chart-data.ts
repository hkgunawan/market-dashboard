// Everything the chart needs for one range: candles, Supertrend and MACD.
//
// The indicators are computed on more bars than the chart shows. Supertrend starts with a
// guess ("up") and needs some bars before it is right, and a chart of one month has none to
// spare: a stock that had fallen two months ago was "up" on 1M and "down" on 6M. So the
// older bars are cut off at the end, not before.

import { heikinAshi, macdCM, supertrend, type MacdResult, type Supertrend } from "./indicators";
import type { Candle, Range } from "./yahoo";

export interface ChartData {
  candles: Candle[];
  supertrend: Supertrend;
  macd: MacdResult;
}

const DAY = 86_400;
const DAYS: Record<Range, number> = { "1d": 1, "5d": 7, "1mo": 31, "6mo": 183, "1y": 365, "5y": 1826 };

// The first bar that belongs to the range, counted back from the newest bar.
function firstShown(bars: Candle[], range: Range): number {
  const last = bars[bars.length - 1].time;
  let days = DAYS[range];
  if (range === "1d") {
    // One day means one trading day. 24 hours before a Monday morning it was Sunday, and
    // the chart would have a handful of bars.
    const date = (time: number) => Math.floor(time / DAY);
    const before = bars.findLast((b) => date(b.time) < date(last));
    if (before) days = date(last) - date(before.time);
  }
  return bars.findIndex((b) => b.time > last - days * DAY);
}

export function chartData(bars: Candle[], range: Range, type: "candles" | "ha"): ChartData {
  if (bars.length === 0) throw new Error("no bars");
  // On a Heikin Ashi chart the indicators are computed on the HA series too, as TradingView
  // does it.
  const candles = type === "ha" ? heikinAshi(bars) : bars;
  const trend = supertrend(candles, 10, 3);
  const macd = macdCM(candles.map((c) => c.close), 12, 26, 9);
  const from = firstShown(bars, range);
  return {
    candles: candles.slice(from),
    supertrend: { value: trend.value.slice(from), direction: trend.direction.slice(from) },
    macd: { macd: macd.macd.slice(from), signal: macd.signal.slice(from), hist: macd.hist.slice(from) },
  };
}
