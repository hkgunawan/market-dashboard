import { describe, it, expect } from "vitest";
import { backtestFlips, positionsFromTrend, simulate, COST_PER_SIDE, WARMUP_BARS } from "./backtest";
import { heikinAshi, supertrend, type Bar } from "./indicators";

const DAY = 86_400;
const T0 = Date.parse("2026-01-01T00:00:00Z") / 1000;

// Bars from [open, close] pairs. Bar 1 to the last bar span exactly one year, so the yearly
// number equals the whole return and can be checked by hand.
function series(prices: [number, number][]): Bar[] {
  const last = prices.length - 1;
  return prices.map(([open, close], i) => ({
    time: i === 0 ? T0 : T0 + DAY + Math.round(((i - 1) / (last - 1)) * 365.25 * DAY),
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
  }));
}

// A made-up daily price walk, the same every time.
function walk(n: number, seed = 7): Bar[] {
  let s = seed;
  const rnd = () => (s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
  let price = 100;
  return Array.from({ length: n }, (_, i) => {
    const open = price * (1 + (rnd() - 0.5) * 0.01);
    const close = open * (1 + (rnd() - 0.5) * 0.04);
    price = close;
    return {
      time: T0 + i * DAY,
      open,
      high: Math.max(open, close) * (1 + rnd() * 0.01),
      low: Math.min(open, close) * (1 - rnd() * 0.01),
      close,
    };
  });
}

describe("simulate", () => {
  it("buys and holds from the open of the first test day", () => {
    const bars = series([[10, 10], [10, 11], [11, 12], [12, 13.2]]);
    const r = simulate(bars, null, 1);
    // 13.2 / 10, less the cost of buying once
    expect(r.perYear).toBeCloseTo((13.2 / 10) * (1 - COST_PER_SIDE) - 1, 4);
    expect(r).toMatchObject({ trades: 1, winRate: 1, worstDrop: 0, inMarket: 1 });
  });

  it("trades at the open of the day AFTER the decision", () => {
    // in after the close of day 0, out after the close of day 2
    const bars = series([[10, 10], [10, 11], [12, 12], [11, 10], [9, 9]]);
    const r = simulate(bars, [1, 1, 0, 0, 0], 1);
    // bought at 10 (open of day 1), sold at 11 (open of day 3), 0.1% each way
    expect(r.perYear).toBeCloseTo((11 / 10) * (1 - COST_PER_SIDE) ** 2 - 1, 4);
    expect(r.trades).toBe(1);
    expect(r.winRate).toBe(1);
    expect(r.inMarket).toBe(0.5); // days 1 and 2 of four
    // from 1.1988 at the close of day 2 down to 1.0978 at the open of day 3
    expect(r.worstDrop).toBeCloseTo((11 / 12) * (1 - COST_PER_SIDE) - 1, 3);
  });

  it("does not trade on a decision made at the last close", () => {
    const bars = series([[10, 10], [10, 11], [11, 12], [12, 13]]);
    const r = simulate(bars, [0, 0, 0, 1], 1);
    expect(r).toMatchObject({ trades: 0, winRate: 0, perYear: 0, inMarket: 0 });
  });

  it("loses the cost twice on a flat round trip", () => {
    const bars = series([[10, 10], [10, 10], [10, 10], [10, 10]]);
    const r = simulate(bars, [1, 0, 0, 0], 1);
    expect(r.perYear).toBeCloseTo((1 - COST_PER_SIDE) ** 2 - 1, 4);
    expect(r.winRate).toBe(0);
    expect(r.longestLosingStreak).toBe(1);
  });

  it("counts the longest run of losing trades", () => {
    // three trades bought at 10 and sold at 9, then one sold at 12
    const p = [10, 10, 9, 10, 9, 10, 9, 10, 12, 12];
    const bars = series(p.map((x) => [x, x] as [number, number]));
    const r = simulate(bars, [1, 0, 1, 0, 1, 0, 1, 0, 0, 0], 1);
    expect(r.trades).toBe(4);
    expect(r.winRate).toBe(0.25);
    expect(r.longestLosingStreak).toBe(3);
  });

  it("values an open trade at the last close", () => {
    const bars = series([[10, 10], [10, 11], [11, 12], [12, 13]]);
    const r = simulate(bars, [1, 1, 1, 1], 1);
    expect(r.trades).toBe(1);
    expect(r.winRate).toBe(1);
    expect(r.perYear).toBeCloseTo((13 / 10) * (1 - COST_PER_SIDE) - 1, 4);
  });
});

describe("backtestFlips", () => {
  it("needs a year of test after the warm-up", () => {
    expect(backtestFlips(walk(WARMUP_BARS))).toBeNull();
    expect(backtestFlips(walk(WARMUP_BARS + 300))).toBeNull(); // 300 days
    expect(backtestFlips(walk(WARMUP_BARS + 400))).not.toBeNull();
  });

  it("refuses a price that can't be right", () => {
    const bars = walk(700);
    bars[350] = { ...bars[350], close: 0 };
    expect(backtestFlips(bars)).toBeNull();
  });

  it("decides on Heikin Ashi candles but trades at real prices", () => {
    const bars = walk(700);
    const ha = positionsFromTrend(supertrend(heikinAshi(bars), 10, 3).direction);
    const result = backtestFlips(bars)!;
    expect(result.ha).toEqual(simulate(bars, ha, WARMUP_BARS));
    // trading at the smoothed HA prices would give a different, made-up result
    expect(result.ha).not.toEqual(simulate(heikinAshi(bars), ha, WARMUP_BARS));
  });

  it("never uses a later bar for an earlier decision", () => {
    const bars = walk(700);
    const full = positionsFromTrend(supertrend(bars, 10, 3).direction);
    const cut = positionsFromTrend(supertrend(bars.slice(0, 400), 10, 3).direction);
    expect(full.slice(0, 400)).toEqual(cut);
    const fullHa = positionsFromTrend(supertrend(heikinAshi(bars), 10, 3).direction);
    const cutHa = positionsFromTrend(supertrend(heikinAshi(bars.slice(0, 400)), 10, 3).direction);
    expect(fullHa.slice(0, 400)).toEqual(cutHa);
  });

  it("matches buying and holding when the trend never turns", () => {
    const steady = Array.from({ length: 700 }, (_, i): [number, number] => [100 + i, 100.5 + i]);
    const bars = steady.map(([open, close], i) => ({ time: T0 + i * DAY, open, high: close + 0.2, low: open - 0.2, close }));
    const result = backtestFlips(bars)!;
    expect(result.candles).toEqual(result.hold);
    expect(result.hold.trades).toBe(1);
  });

  it("dates the test from the first bar after the warm-up", () => {
    const bars = walk(700);
    const result = backtestFlips(bars)!;
    expect(result.hold.from).toBe(new Date(bars[WARMUP_BARS].time * 1000).toISOString().slice(0, 10));
    expect(result.hold.to).toBe(new Date(bars[699].time * 1000).toISOString().slice(0, 10));
  });
});
