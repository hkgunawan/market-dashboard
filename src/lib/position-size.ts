// "How many shares?" for a buy whose stop is the Supertrend line. A typical stock lost 57% of
// its trades in the backtest of 6 Dec 2026, and 67 of 103 had six or more losses in a row, so the
// size of each trade decides how much a losing streak costs. Runs in the browser, no data calls.

export interface SizeInput {
  /** Dollars in the account. */
  account: number;
  /** The loss at the stop, as a % of the account. */
  riskPct: number;
  /** What one share or coin costs now. */
  price: number;
  /** Where the trade is ended. */
  stop: number;
  /** Crypto can be bought in parts. Stocks are counted in whole shares here. */
  fractional: boolean;
}

export type SizeResult =
  | {
      ok: true;
      units: number;
      cost: number;
      /** What is lost if the price falls to the stop. A gap can open below it. */
      loss: number;
      lossPct: number;
      /** How far the stop is below the price, in %. */
      stopPct: number;
      /** The risk alone would have needed more money than the account. */
      capped: boolean;
      /** Whole shares only: the size in parts, when it is less than one share. */
      partial: number | null;
    }
  | { ok: false; reason: "stop-above" | "bad-input" };

// Down, never up: rounding up would risk more than asked. The tiny extra stops 0.3 * 1e6 =
// 299999.99999999994 from losing a whole unit to floating point.
const roundDown = (x: number, digits: number) => Math.floor(x * 10 ** digits + 1e-9) / 10 ** digits;

export function positionSize({ account, riskPct, price, stop, fractional }: SizeInput): SizeResult {
  const positive = [account, riskPct, price, stop].every((v) => Number.isFinite(v) && v > 0);
  if (!positive || riskPct > 100) return { ok: false, reason: "bad-input" };
  if (stop >= price) return { ok: false, reason: "stop-above" };

  const perUnit = price - stop;
  let exact = (account * (riskPct / 100)) / perUnit;
  let capped = false;
  if (exact * price > account) {
    exact = account / price; // no borrowed money
    capped = true;
  }
  const units = fractional ? roundDown(exact, 6) : Math.floor(exact + 1e-9);
  const loss = units * perUnit;
  return {
    ok: true,
    units,
    cost: units * price,
    loss,
    lossPct: (loss / account) * 100,
    stopPct: (perUnit / price) * 100,
    capped,
    partial: !fractional && units === 0 ? roundDown(exact, 4) : null,
  };
}

const BAR_SIZES: [seconds: number, name: string][] = [
  [60, "1-minute"],
  [300, "5-minute"],
  [900, "15-minute"],
  [1800, "30-minute"],
  [3600, "1-hour"],
  [14_400, "4-hour"],
  [86_400, "daily"],
  [604_800, "weekly"],
];

/**
 * The bar size of a chart, from the times of its bars: the smallest gap among the last ones,
 * because nights, weekends and holidays only make gaps longer. A stop on a 5-minute line is much
 * closer than one on a daily line, so the box must say which it is.
 */
export function barSizeLabel(times: number[]): string | null {
  const recent = times.slice(-20);
  let gap = Infinity;
  for (let i = 1; i < recent.length; i++) gap = Math.min(gap, recent[i] - recent[i - 1]);
  if (!Number.isFinite(gap) || gap <= 0) return null;
  return BAR_SIZES.find(([seconds]) => Math.abs(gap - seconds) / seconds < 0.1)?.[1] ?? null;
}
