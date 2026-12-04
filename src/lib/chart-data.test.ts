import { describe, it, expect } from "vitest";
import { chartData } from "./chart-data";
import type { Candle } from "./yahoo";

const at = (iso: string) => Date.parse(iso) / 1000;
const bar = (time: number, close = 100): Candle => ({ time, open: close, high: close + 1, low: close - 1, close });

// `count` bars, the newest one at `end`
const bars = (end: string, count: number, seconds: number) =>
  Array.from({ length: count }, (_, i) => bar(at(end) - (count - 1 - i) * seconds));

// the five-minute bars of one US trading day, until the given time
const session = (day: string, until = "20:55") =>
  Array.from({ length: 78 }, (_, i) => bar(at(`${day}T14:30:00Z`) + i * 300)).filter((b) => b.time <= at(`${day}T${until}:00Z`));

const span = (range: Parameters<typeof chartData>[1], input: Candle[]) => {
  const { candles } = chartData(input, range, "candles");
  return [new Date(candles[0].time * 1000).toISOString().slice(0, 16), candles.length];
};

// The ranges of a stock are tested in src/app/api/history/route.test.ts.
describe("which bars belong to a range", () => {
  it("1D goes back to Friday on a Monday morning", () => {
    const input = [...session("2026-12-03"), ...session("2026-12-04"), ...session("2026-12-07", "15:00")];
    expect(span("1d", input)).toEqual(["2026-12-04T15:05", 78]);
  });

  it("crypto trades every day: 24 hours and 7 full days", () => {
    expect(span("1d", bars("2026-12-03T16:00:00Z", 408, 300))).toEqual(["2026-12-02T16:05", 288]);
    expect(span("5d", bars("2026-12-03T16:00:00Z", 456, 1800))).toEqual(["2026-11-26T16:30", 336]);
  });

  it("a young stock shows what there is", () => {
    expect(span("1y", bars("2026-12-03T00:00:00Z", 12, 86_400))).toEqual(["2026-11-22T00:00", 12]);
    expect(span("1d", session("2026-12-03", "14:40"))).toEqual(["2026-12-03T14:30", 3]);
  });

  it("no bars are a failure, not an empty chart", () => {
    expect(() => chartData([], "1y", "ha")).toThrow("no bars");
  });
});

describe("Heikin Ashi", () => {
  it("has the same bars and indicators of the same length", () => {
    const { candles, supertrend, macd } = chartData(bars("2026-12-03T00:00:00Z", 400, 86_400), "1mo", "ha");
    expect(candles).toHaveLength(31);
    expect([supertrend.value, supertrend.direction, macd.macd, macd.signal, macd.hist].map((l) => l.length)).toEqual(
      Array(5).fill(31)
    );
  });
});
