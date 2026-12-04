// Provider facade with graceful degradation:
//   crypto (X-USD)      -> Binance (no key), then Twelve Data
//   stock prices        -> Finnhub (60 calls a minute), then Twelve Data (8 a minute)
//   gold, currencies    -> Twelve Data (XAU/USD, EUR/USD)
//   stock charts        -> Twelve Data: Finnhub has no free history
//   no keys at all      -> Yahoo, the keyless local-dev path only. It is NOT a fallback
//                          in production: Yahoo blanket-429s datacenter IPs (Vercel,
//                          GitHub Actions), so it only added ~2s of retry backoff to
//                          every request that was already failing.
// All results go through the TTL cache so UI polling never bursts the upstreams.

import { cached } from "./cache";
import { getBinanceHistory, getBinanceQuote, toBinancePair } from "./binance";
import { getTdHistory, getTdQuote, hasTwelveData, tdInterval } from "./twelvedata";
import { getEarnings, getFinnhubQuote, hasFinnhub, NoSuchTicker, type EarningsInfo } from "./finnhub";
import { getHistory as yahooHistory, getQuote as yahooQuote, type Candle, type Quote, type Range } from "./yahoo";

export type { Candle, Quote, Range };

// Crypto symbol in Twelve Data's notation: BTC-USD -> BTC/USD.
function toTdCrypto(symbol: string): string {
  return symbol.toUpperCase().replace(/-USD$/, "/USD");
}

// EUR/USD or XAU/USD, but not BRK/B, which is a class of shares.
const isPair = (symbol: string) => /^[A-Z0-9]{2,10}\/[A-Z]{3}$/.test(symbol.toUpperCase());

// The page calls every price "now". So a price that is clearly old counts as missing,
// whatever went wrong on the way here. Around a holiday the US market can be closed for
// four days in a row, so the limit is a week.
const MAX_PRICE_AGE_S = 7 * 86_400;

function recent(q: Quote): Quote {
  if (q.marketTime && Date.now() / 1000 - q.marketTime > MAX_PRICE_AGE_S) {
    throw new Error(`${q.symbol}: the last price is from ${new Date(q.marketTime * 1000).toISOString().slice(0, 10)}`);
  }
  return q;
}

export async function getQuote(symbol: string): Promise<Quote> {
  if (toBinancePair(symbol)) {
    return cached(`quote:${symbol}`, 45_000, async () => {
      try {
        return recent(await getBinanceQuote(symbol));
      } catch (e) {
        if (!hasTwelveData()) throw e;
        const q = await getTdQuote(toTdCrypto(symbol));
        return recent({ ...q, symbol: symbol.toUpperCase() }); // normalize BTC/USD back to BTC-USD
      }
    });
  }
  if (hasFinnhub() && !isPair(symbol)) {
    try {
      return await cached(`quote:${symbol}`, 60_000, async () => recent(await getFinnhubQuote(symbol)));
    } catch (e) {
      // What Finnhub doesn't have, Twelve Data's free plan doesn't have either, and it charges
      // a call for every invented ticker. One request can name 20.
      if (e instanceof NoSuchTicker || !hasTwelveData()) throw e;
    }
  }
  // kept for 10 minutes: Twelve Data's 8 calls a minute also have to feed the charts
  if (hasTwelveData()) return cached(`quote:td:${symbol}`, 10 * 60_000, async () => recent(await getTdQuote(symbol)));
  return cached(`quote:yahoo:${symbol}`, 10 * 60_000, () => yahooQuote(symbol));
}

// The bars for a chart, with some older ones that only the indicators need: chart-data.ts
// cuts them off.
export async function getHistory(symbol: string, range: Range): Promise<Candle[]> {
  if (toBinancePair(symbol)) {
    return cached(`history:${symbol}:${range}`, 90_000, async () => {
      try {
        return await getBinanceHistory(symbol, range);
      } catch (e) {
        if (hasTwelveData()) return getTdHistory(toTdCrypto(symbol), range);
        throw e;
      }
    });
  }
  // Stocks: 30 minutes, to stay inside the free plan. 1M, 6M and 1Y are the same daily bars,
  // so whoever looks at all three uses one call.
  const series = hasTwelveData() ? tdInterval(range) : range;
  return cached(`history:${symbol}:${series}`, 30 * 60_000, () =>
    hasTwelveData() ? getTdHistory(symbol, range) : yahooHistory(symbol, range)
  );
}

export async function getQuotes(symbols: string[]): Promise<{ quotes: Quote[]; failed: string[] }> {
  // Yahoo blocks a burst of calls, so without any key it is one at a time
  const width = hasFinnhub() || hasTwelveData() ? 5 : 1;
  const results = await mapPool(symbols, width, (symbol) => getQuote(symbol).catch(() => null));
  return {
    quotes: results.filter((q): q is Quote => q != null),
    failed: symbols.filter((_, i) => results[i] == null),
  };
}

// Run an async fn over items with bounded concurrency (fast, but not an unbounded burst).
async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// Bulk current prices for the insider-buys / smart-money tables — fills all rows
// fast. Uses Finnhub (60/min) in parallel when available; otherwise falls back to
// the sequential, rate-limited path. Each symbol is cached 10 min.
export async function getBulkPrices(symbols: string[]): Promise<{ quotes: Quote[]; failed: string[] }> {
  if (!hasFinnhub()) return getQuotes(symbols);
  const fetchOne = (symbol: string) =>
    cached(`finnhub:${symbol}`, 10 * 60_000, async () => recent(await getFinnhubQuote(symbol))).catch(() => null);

  // First pass (modest concurrency to avoid bursting past Finnhub's rate limit)…
  const bySymbol = new Map<string, Quote>();
  const first = await mapPool(symbols, 8, fetchOne);
  first.forEach((q, i) => q && bySymbol.set(symbols[i], q));

  // …then a gentler retry for the few that came back null (transient 429/timeout),
  // so a couple of dropped calls don't leave permanent gaps in the table.
  const missing = symbols.filter((s) => !bySymbol.has(s));
  if (missing.length) {
    const retried = await mapPool(missing, 4, fetchOne);
    retried.forEach((q, i) => q && bySymbol.set(missing[i], q));
  }

  const quotes = symbols.filter((s) => bySymbol.has(s)).map((s) => bySymbol.get(s)!);
  const failed = symbols.filter((s) => !bySymbol.has(s));
  return { quotes, failed };
}

// Next earnings date + recent surprises for a set of symbols (Finnhub only). What has no
// earnings (crypto, funds) is left out. `failed` names the symbols without an answer, so
// the page doesn't have to call them "no earnings". Each cached 6h: the dates barely move.
export async function getBulkEarnings(symbols: string[]): Promise<{ earnings: EarningsInfo[]; failed: string[] }> {
  const companies = symbols.filter((s) => !toBinancePair(s)); // crypto: nothing to ask
  // null = has no earnings, undefined = no answer
  const results = await mapPool(companies, 6, (symbol) =>
    cached(`earnings:${symbol}`, 6 * 60 * 60_000, () => getEarnings(symbol)).catch(() => undefined)
  );
  return {
    earnings: results.filter((e): e is EarningsInfo => e != null),
    failed: companies.filter((_, i) => results[i] === undefined),
  };
}
