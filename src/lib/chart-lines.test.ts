import { describe, it, expect } from "vitest";
import { INVISIBLE, slopeLine, supertrendLine } from "./chart-lines";
import { supertrend, type Supertrend } from "./indicators";

const colors = { up: "green", down: "red" };
const times = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("supertrendLine", () => {
  it("paints each piece in the colour of its trend and hides the jump between two trends", () => {
    const st: Supertrend = { value: [10, 11, 20, 19, 12, 13], direction: [1, 1, -1, -1, 1, 1] };
    expect(supertrendLine(times(6), st, colors)).toEqual([
      { time: 0, value: 10, color: "green" },
      { time: 1, value: 11, color: INVISIBLE }, // jumps from 11, under the price, to 20, above it
      { time: 2, value: 20, color: "red" },
      { time: 3, value: 19, color: INVISIBLE },
      { time: 4, value: 12, color: "green" },
      { time: 5, value: 13, color: "green" },
    ]);
  });

  it("leaves out the bars before the first value", () => {
    const st: Supertrend = { value: [null, null, 5, 6], direction: [null, null, 1, 1] };
    expect(supertrendLine(times(4), st, colors).map((p) => p.time)).toEqual([2, 3]);
  });

  // The bug this replaces: a green and a red line with holes, joined by the chart library
  // into long diagonals. With one point per bar there is no hole to join across.
  it("has a point for every bar, and one invisible piece per change of trend", () => {
    const closes = [...Array(30).keys()].map((i) => 100 + i);
    const wave = [...closes, ...closes.map((c) => 260 - c), ...closes, ...closes.map((c) => 260 - c)];
    const st = supertrend(wave.map((c) => ({ high: c + 1, low: c - 1, close: c })), 10, 3);
    const line = supertrendLine(times(wave.length), st, colors);
    const known = st.direction.filter((d) => d != null);
    const changes = known.filter((d, i) => i > 0 && d !== known[i - 1]).length;

    expect(changes).toBeGreaterThan(1);
    expect(line).toHaveLength(known.length);
    expect(line.filter((p) => p.color === INVISIBLE)).toHaveLength(changes);
  });
});

describe("slopeLine", () => {
  it("is green where the line rises or stays level and red where it falls", () => {
    expect(slopeLine(times(5), [1, 2, 2, 1, 3], colors).map((p) => p.color)).toEqual([
      "green", // 1 → 2
      "green", // 2 → 2
      "red", // 2 → 1
      "green", // 1 → 3
      "green", // the last point has no piece after it
    ]);
  });

  it("leaves out bars without a value", () => {
    expect(slopeLine(times(4), [null, 1, 2, null], colors)).toEqual([
      { time: 1, value: 1, color: "green" },
      { time: 2, value: 2, color: "green" },
    ]);
  });
});
