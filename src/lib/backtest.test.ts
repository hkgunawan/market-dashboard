import { describe, it, expect } from "vitest";
import {
  backtestFlips,
  monthlyBuys,
  positionsFromTrend,
  simulate,
  COST_PER_SIDE,
  MONTHLY_AMOUNT,
  WARMUP_BARS,
} from "./backtest";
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

  it("comes with the monthly buys, on the same days as holding", () => {
    const bars = walk(700);
    const result = backtestFlips(bars)!;
    expect(result.monthly).toEqual(monthlyBuys(bars, WARMUP_BARS));
    expect([result.monthly!.from, result.monthly!.to]).toEqual([result.hold.from, result.hold.to]);
  });
});

// Bars on named days, from [day, open, close].
function onDays(rows: [string, number, number][]): Bar[] {
  return rows.map(([day, open, close]) => ({
    time: Date.parse(`${day}T00:00:00Z`) / 1000,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
  }));
}

const monthOf = (b: Bar) => new Date(b.time * 1000).toISOString().slice(0, 7);

describe("monthlyBuys", () => {
  it("buys $100 at the first open of every month, starting on the first test day", () => {
    const bars = onDays([
      ["2026-01-29", 50, 50], // before the test: not bought
      ["2026-01-30", 10, 10], // first test day: 99.9 / 10 = 9.99 units for $100
      ["2026-02-02", 8, 8], // first trading day of February: 12.4875 more, $200 in
      ["2026-02-03", 8, 6], // 22.4775 units × 6 = $134.87 against $200: the worst close
      ["2026-02-27", 6, 9],
      ["2026-03-02", 10, 11], // March: 9.99 more, 32.4675 units × 11 = $357.14 against $300
    ]);
    const r = monthlyBuys(bars, 1);
    expect(r).toMatchObject({ from: "2026-01-30", to: "2026-03-02", putIn: 300, worstOn: "2026-02-03" });
    expect(r.worth).toBeCloseTo(32.4675 * 11, 2);
    expect(r.worstVsPutIn).toBeCloseTo((22.4775 * 6) / 200 - 1, 4);
  });

  it("gives the yearly rate that grows every $100, from its own day, into what it is worth", () => {
    const bars = walk(900);
    const r = monthlyBuys(bars, WARMUP_BARS);
    const test = bars.slice(WARMUP_BARS);
    const buyDays = test.filter((b, i) => i === 0 || monthOf(b) !== monthOf(test[i - 1]));
    const end = test[test.length - 1].time;
    const grown = buyDays.reduce((sum, b) => sum + MONTHLY_AMOUNT * (1 + r.perYear) ** ((end - b.time) / DAY / 365.25), 0);
    expect(r.putIn).toBe(buyDays.length * MONTHLY_AMOUNT);
    expect(grown / r.worth).toBeCloseTo(1, 4);
  });

  it.each([0.2, -0.5])("earns about the price's own %s a year when it moves at a steady rate", (rate) => {
    // every calendar day, like a coin
    const bars = Array.from({ length: 900 }, (_, i): Bar => {
      const price = 100 * (1 + rate) ** (i / 365.25);
      return { time: T0 + i * DAY, open: price, high: price, low: price, close: price };
    });
    const r = monthlyBuys(bars, WARMUP_BARS);
    expect(r.perYear).toBeLessThan(rate); // the 0.1% of every buy
    expect(r.perYear).toBeCloseTo(rate, 2);
  });

  it("is only the cost below the money put in when the price never falls", () => {
    const bars = Array.from({ length: 900 }, (_, i): Bar => {
      const price = 100 + i;
      return { time: T0 + i * DAY, open: price, high: price, low: price, close: price };
    });
    const r = monthlyBuys(bars, WARMUP_BARS);
    expect(r.worstVsPutIn).toBeCloseTo(-COST_PER_SIDE, 6);
    expect(r.worstOn).toBe(r.from);
  });
});
