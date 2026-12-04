// Turns indicator values into one line whose colour changes along the way.
//
// Two lines with holes, one green and one red, don't work: lightweight-charts skips
// points without a value and joins the rest, so every hole becomes a straight line right
// through the candles. One line with a colour per point does work. The colour of a point
// paints the piece between that point and the next one.

import type { Supertrend } from "./indicators";

export interface LinePoint {
  time: number; // unix seconds
  value: number;
  color: string;
}

export interface LineColors {
  up: string;
  down: string;
}

export const INVISIBLE = "rgba(0, 0, 0, 0)";

// Supertrend: below the price in an uptrend, above it in a downtrend. The two parts don't
// touch (Kıvanç's script draws them with line breaks too), so the piece where the trend
// changes is invisible.
export function supertrendLine(times: number[], { value, direction }: Supertrend, colors: LineColors): LinePoint[] {
  const points: LinePoint[] = [];
  times.forEach((time, i) => {
    const v = value[i];
    const dir = direction[i];
    if (v == null || dir == null) return;
    const changes = (direction[i + 1] ?? dir) !== dir;
    points.push({ time, value: v, color: changes ? INVISIBLE : dir === 1 ? colors.up : colors.down });
  });
  return points;
}

// MACD line, coloured by its slope: each piece has the "up" colour where it rises (or
// stays level) and the "down" colour where it falls.
export function slopeLine(times: number[], values: (number | null)[], colors: LineColors): LinePoint[] {
  const points: LinePoint[] = [];
  times.forEach((time, i) => {
    const v = values[i];
    if (v == null) return;
    points.push({ time, value: v, color: (values[i + 1] ?? v) >= v ? colors.up : colors.down });
  });
  return points;
}
