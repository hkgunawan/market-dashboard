// Twelve Data — stocks, ETFs, forex/metals (XAU/USD). Free tier: 8 req/min, 800/day.
// Active only when TWELVEDATA_API_KEY is set; the TTL cache keeps us inside the quota.

import type { Candle, Quote, Range } from "./yahoo";

const BASE = "https://api.twelvedata.com";

export function hasTwelveData(): boolean {
  return Boolean(process.env.TWELVEDATA_API_KEY);
}

// One call costs the same for 22 bars and for 400, so 1M, 6M and 1Y share one series. Each
// series is longer than its chart, because the indicators need the bars before it (see
// chart-data.ts).
const DAILY = { interval: "1day", outputsize: 400 };
const RANGE_SERIES: Record<Range, { interval: string; outputsize: number }> = {
  "1d": { interval: "5min", outputsize: 288 },
  "5d": { interval: "30min", outputsize: 240 },
  "1mo": DAILY,
  "6mo": DAILY,
  "1y": DAILY,
  "5y": { interval: "1week", outputsize: 330 },
};

/** Ranges with the same interval come from the same call. */
export const tdInterval = (range: Range): string => RANGE_SERIES[range].interval;

/**
 * Why there is no answer. The page has its own words for each reason: the provider's text is
 * for me, not for a visitor ("consider switching to a higher tier plan").
 *   busy     the 8 calls of this minute are used up
 *   used-up  the 800 calls of this day are used up
 *   unknown  no such ticker, or not in the free plan
 *   down     anything else
 */
export type TdReason = "busy" | "used-up" | "unknown" | "down";

export class TdError extends Error {
  constructor(
    message: string,
    readonly reason: TdReason
  ) {
    super(message);
  }
}

function reasonFor(code: number, message: string): TdReason {
  if (code === 429) return /current minute/i.test(message) ? "busy" : "used-up";
  return code === 400 || code === 404 ? "unknown" : "down";
}

interface TdFailure {
  status?: string;
  code?: number;
  message?: string;
}

async function td<T>(path: string, params: Record<string, string>, apiKey?: string): Promise<T> {
  const key = apiKey ?? process.env.TWELVEDATA_API_KEY;
  if (!key) throw new Error("TWELVEDATA_API_KEY not set");
  const qs = new URLSearchParams({ ...params, apikey: key, timezone: "UTC" });
  // Never `next: { revalidate }` for a price or a chart. Next hands out the last saved
  // answer first, however old it is, and asks for a new one afterwards. This site has few
  // visitors, so the first one got prices from two weeks ago. The caches that are left
  // (cache.ts and the CDN header) both have a hard limit on age.
  const res = await fetch(`${BASE}${path}?${qs}`, { cache: "no-store" });
  const data = (await res.json()) as T & TdFailure;
  if (!res.ok || data.status === "error") {
    const message = data.message ?? String(res.status);
    throw new TdError(`Twelve Data: ${message}`, reasonFor(data.code ?? res.status, message));
  }
  return data;
}

export async function getTdQuote(symbol: string): Promise<Quote> {
  const q = await td<{
    symbol: string;
    name?: string;
    close: string;
    previous_close: string;
    change: string;
    percent_change: string;
    currency?: string;
    timestamp?: number;
  }>("/quote", { symbol });
  return {
    symbol: symbol.toUpperCase(),
    name: q.name ?? symbol.toUpperCase(),
    price: parseFloat(q.close),
    prevClose: parseFloat(q.previous_close),
    change: parseFloat(q.change),
    changePct: parseFloat(q.percent_change),
    currency: q.currency ?? "USD",
    marketTime: q.timestamp ?? 0,
  };
}

export async function getTdHistory(symbol: string, range: Range): Promise<Candle[]> {
  const { interval, outputsize } = RANGE_SERIES[range];
  return getTdSeries(symbol, interval, outputsize);
}

interface TdSeriesRow {
  datetime: string;
  open: string;
  high: string;
  low: string;
  close: string;
}

// Like getTdHistory, but the caller picks the interval, the depth and the key.
// The scanner needs 520 daily / 300 weekly bars, which RANGE_SERIES cannot express.
export async function getTdSeries(
  symbol: string,
  interval: string,
  outputsize: number,
  apiKey?: string
): Promise<Candle[]> {
  const data = await td<{ values?: TdSeriesRow[] }>(
    "/time_series",
    { symbol, interval, outputsize: String(outputsize) },
    apiKey
  );
  return (data.values ?? [])
    .map((v) => ({
      // datetime is UTC (we pass timezone=UTC); daily values have no time part
      time: Math.floor(
        Date.parse(v.datetime.includes(":") ? `${v.datetime}Z` : `${v.datetime}T00:00:00Z`) / 1000
      ),
      open: parseFloat(v.open),
      high: parseFloat(v.high),
      low: parseFloat(v.low),
      close: parseFloat(v.close),
    }))
    .reverse(); // Twelve Data returns newest-first
}

export interface TdUsage {
  currentUsage: number;
  dailyUsage: number;
  planDailyLimit: number;
}

export async function getTdUsage(apiKey?: string): Promise<TdUsage> {
  const u = await td<{
    current_usage: number;
    daily_usage: number;
    plan_daily_limit: number;
  }>("/api_usage", {}, apiKey);
  return {
    currentUsage: u.current_usage,
    dailyUsage: u.daily_usage,
    planDailyLimit: u.plan_daily_limit,
  };
}
