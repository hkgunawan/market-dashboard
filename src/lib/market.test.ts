import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Until 3 December 2026 the first visitor after a quiet time got old prices as if they
// were new: Tesla at $383.72 from 18 November, while it traded at $425.25. Next's fetch
// cache had handed out its last saved answer. These tests keep that from coming back.

const NOW = Date.parse("2026-12-03T15:30:00Z");
const secondsAgo = (s: number) => NOW / 1000 - s;
const DAY = 86_400;

type Handler = (url: URL) => unknown;
let calls: { url: URL; init: RequestInit & { next?: unknown } }[];

// Answers by host. A host without a handler, or one that returns undefined, refuses. A
// handler can also give a whole Response.
function providers(handlers: { finnhub?: Handler; twelvedata?: Handler; binance?: Handler }) {
  const byHost: Record<string, Handler | undefined> = {
    "finnhub.io": handlers.finnhub,
    "api.twelvedata.com": handlers.twelvedata,
    "data-api.binance.vision": handlers.binance,
  };
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(input);
      calls.push({ url, init });
      const body = byHost[url.host]?.(url);
      if (body instanceof Response) return body;
      return body === undefined ? new Response("refused", { status: 451 }) : new Response(JSON.stringify(body));
    })
  );
}

const hosts = () => calls.map((c) => c.url.host);
// cache.ts keeps answers in memory, so every test gets its own copy of the modules
const load = async () => {
  vi.resetModules();
  return import("./market");
};

const finnhubQuote = (c: number, t: number) => ({ c, d: -4.93, dp: -1.4, pc: c + 4.93, t });
const tdQuote = (close: string, timestamp: number) => ({
  symbol: "X",
  close,
  previous_close: "100",
  change: "1",
  percent_change: "1",
  timestamp,
});
const tdSeries = { values: [{ datetime: "2026-12-03", open: "1", high: "2", low: "1", close: "2" }] };
const binanceTicker = { lastPrice: "54483.05", priceChange: "-5000", priceChangePercent: "-8.42", closeTime: NOW - 1000 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("FINNHUB_API_KEY", "finnhub-key");
  vi.stubEnv("TWELVEDATA_API_KEY", "td-key");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("no saved answer without an age limit", () => {
  it("asks for every price, chart and company figure anew", async () => {
    providers({
      finnhub: (u) =>
        u.pathname.endsWith("/quote")
          ? finnhubQuote(346.02, secondsAgo(60))
          : u.pathname.endsWith("/calendar/earnings")
            ? { earningsCalendar: [{ date: "2027-01-28" }] }
            : u.pathname.endsWith("/stock/earnings")
              ? []
              : { name: "Apple Inc", metric: {} },
      twelvedata: (u) => (u.pathname === "/quote" ? tdQuote("1.16", secondsAgo(60)) : tdSeries),
      binance: (u) => (u.pathname.endsWith("/klines") ? [[NOW, "1", "2", "1", "2"]] : binanceTicker),
    });
    const { getQuotes, getHistory, getBulkPrices, getBulkEarnings } = await load();
    const { getCompanyProfile } = await import("./finnhub");
    await getQuotes(["AAPL", "BTC-USD", "EUR/USD"]);
    await getHistory("AAPL", "6mo");
    await getHistory("BTC-USD", "6mo");
    await getBulkPrices(["NVDA"]);
    expect((await getBulkEarnings(["AAPL"])).failed).toEqual([]);
    expect((await getCompanyProfile("AAPL"))?.name).toBe("Apple Inc");

    expect(new Set(hosts())).toEqual(new Set(["finnhub.io", "api.twelvedata.com", "data-api.binance.vision"]));
    for (const { url, init } of calls) {
      expect(init.cache, `${url.host}${url.pathname}`).toBe("no-store");
      expect(init.next, `${url.host}${url.pathname}`).toBeUndefined();
    }
  });
});

describe("a price that is clearly old", () => {
  it("counts as missing, even when both sources agree on it", async () => {
    providers({
      finnhub: () => finnhubQuote(383.72, secondsAgo(15 * DAY)),
      twelvedata: () => tdQuote("383.72", secondsAgo(15 * DAY)),
    });
    const { getQuotes, getBulkPrices } = await load();
    expect(await getQuotes(["TSLA"])).toEqual({ quotes: [], failed: ["TSLA"] });
    expect(await getBulkPrices(["TSLA"])).toEqual({ quotes: [], failed: ["TSLA"] });
  });

  it("is replaced by a newer one from the second source", async () => {
    providers({
      finnhub: () => finnhubQuote(383.72, secondsAgo(15 * DAY)),
      twelvedata: () => tdQuote("425.25", secondsAgo(60)),
    });
    const { getQuote } = await load();
    expect((await getQuote("TSLA")).price).toBe(425.25);
  });

  it("is still fine over a long weekend", async () => {
    providers({ finnhub: () => finnhubQuote(346.02, secondsAgo(4 * DAY)) });
    const { getQuote } = await load();
    expect((await getQuote("AAPL")).price).toBe(346.02);
  });
});

describe("which source is asked", () => {
  it("takes stock prices from Finnhub and leaves Twelve Data's 8 calls a minute for the charts", async () => {
    providers({ finnhub: () => finnhubQuote(346.02, secondsAgo(60)), twelvedata: () => tdSeries });
    const { getQuotes, getHistory } = await load();
    const { quotes } = await getQuotes(["QQQ", "AAPL", "NVDA"]);
    expect(quotes.map((q) => q.symbol)).toEqual(["QQQ", "AAPL", "NVDA"]);
    expect(hosts()).toEqual(["finnhub.io", "finnhub.io", "finnhub.io"]);
    await getHistory("AAPL", "6mo");
    expect(hosts().at(-1)).toBe("api.twelvedata.com");
  });

  it("takes gold and currency pairs from Twelve Data at once, but not share classes", async () => {
    providers({ finnhub: () => finnhubQuote(574.46, secondsAgo(60)), twelvedata: () => tdQuote("3760.95", secondsAgo(60)) });
    const { getQuote } = await load();
    expect((await getQuote("XAU/USD")).price).toBe(3760.95);
    expect((await getQuote("BRK/B")).price).toBe(574.46);
    expect(hosts()).toEqual(["api.twelvedata.com", "finnhub.io"]);
  });

  it("asks Twelve Data when Finnhub is busy", async () => {
    providers({ finnhub: () => new Response("{}", { status: 429 }), twelvedata: () => tdQuote("346.02", secondsAgo(60)) });
    const { getQuote } = await load();
    expect((await getQuote("AAPL")).price).toBe(346.02);
    expect(hosts()).toEqual(["finnhub.io", "api.twelvedata.com"]);
  });

  // Real answers of 4 December 2026. Twelve Data's free plan had nothing on these tickers
  // either, but it charges a call for each one, and a request can name 20.
  it.each([
    ["zeros", "ZZZZQ1", () => finnhubQuote(0, 0)],
    ["no access", "7203.T", () => new Response('{"error":"You don\'t have access to this resource."}', { status: 403 })],
    ["an error text", "^GSPC", () => ({ error: "Market data subscription required for CFD indices." })],
  ])("doesn't ask Twelve Data about a ticker that Finnhub doesn't have: %s", async (_, symbol, answer) => {
    providers({ finnhub: answer, twelvedata: () => tdQuote("1", secondsAgo(60)) });
    const { getQuotes } = await load();
    expect(await getQuotes([symbol])).toEqual({ quotes: [], failed: [symbol] });
    expect(hosts()).toEqual(["finnhub.io"]);
  });

  it("takes crypto from Binance, and from Twelve Data when Binance refuses", async () => {
    providers({ binance: () => binanceTicker });
    let market = await load();
    expect((await market.getQuote("BTC-USD")).price).toBe(54483.05);
    expect(hosts()).toEqual(["data-api.binance.vision"]);

    providers({ twelvedata: () => tdQuote("54279.67", secondsAgo(60)) });
    market = await load();
    const q = await market.getQuote("BTC-USD");
    expect([q.symbol, q.price]).toEqual(["BTC-USD", 54279.67]);
    expect(hosts()).toEqual(["data-api.binance.vision", "api.twelvedata.com"]);
  });

  it("keeps the order of the list and names what has no price", async () => {
    providers({
      finnhub: (u) => finnhubQuote(u.searchParams.get("symbol") === "NOPE" ? 0 : 100, secondsAgo(60)),
      twelvedata: () => ({ status: "error", message: "symbol not found" }),
    });
    const { getQuotes } = await load();
    const { quotes, failed } = await getQuotes(["NVDA", "NOPE", "AAPL"]);
    expect(quotes.map((q) => q.symbol)).toEqual(["NVDA", "AAPL"]);
    expect(failed).toEqual(["NOPE"]);
  });
});

// Finnhub's free plan allows 60 calls a minute, and a quick look at all pages needs more.
// A refusal used to be saved for hours as "No stocks with earnings on your watchlist."
describe("no answer is not the same as nothing there", () => {
  const answers = (u: URL) => {
    const apple = u.searchParams.get("symbol") === "AAPL";
    if (u.pathname.endsWith("/calendar/earnings")) return { earningsCalendar: apple ? [{ date: "2027-01-27" }] : [] };
    return apple ? [{ period: "2026-09-30", actual: 2.1, estimate: 2, surprisePercent: 3.6 }] : [];
  };
  const tooMany = () => new Response("{}", { status: 429 });

  it("names the companies it got no answer for, and asks for them again the next time", async () => {
    providers({ finnhub: (u) => (u.searchParams.get("symbol") === "AAPL" ? tooMany() : answers(u)) });
    const { getBulkEarnings } = await load();
    expect(await getBulkEarnings(["BTC-USD", "QQQ", "AAPL"])).toEqual({ earnings: [], failed: ["AAPL"] });

    providers({ finnhub: answers });
    const { earnings, failed } = await getBulkEarnings(["BTC-USD", "QQQ", "AAPL"]);
    expect(earnings.map((e) => [e.symbol, e.nextDate, e.history.length])).toEqual([["AAPL", "2027-01-27", 1]]);
    expect(failed).toEqual([]);
  });

  it("takes no half answer", async () => {
    providers({ finnhub: (u) => (u.pathname.endsWith("/stock/earnings") ? tooMany() : answers(u)) });
    const { getBulkEarnings } = await load();
    expect(await getBulkEarnings(["AAPL"])).toEqual({ earnings: [], failed: ["AAPL"] });
  });

  it("never asks about crypto, and leaves out foreign shares, which the free plan doesn't have", async () => {
    providers({ finnhub: () => new Response("{}", { status: 403 }) });
    const { getBulkEarnings } = await load();
    expect(await getBulkEarnings(["BTC-USD", "7203.T"])).toEqual({ earnings: [], failed: [] });
    expect(new Set(calls.map((c) => c.url.searchParams.get("symbol")))).toEqual(new Set(["7203.T"]));
  });

  it("doesn't save a missing company row either", async () => {
    providers({ finnhub: tooMany });
    await load();
    const { getCompanyProfile } = await import("./finnhub");
    await expect(getCompanyProfile("AAPL")).rejects.toThrow("429");
    providers({ finnhub: () => ({}) });
    expect(await getCompanyProfile("QQQ")).toBeNull();
  });
});
