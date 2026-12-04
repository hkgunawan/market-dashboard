import { describe, it, expect } from "vitest";
import { DEFAULT_WATCHLIST, canRemove, parseWatchlist } from "./watchlist";
import { toBinancePair } from "./binance";

describe("the start list", () => {
  // Without a company the earnings page is empty and signals shows only dashes.
  it("has at least two companies, not only gold, a fund and crypto", () => {
    const companies = DEFAULT_WATCHLIST.filter((w) => !toBinancePair(w.symbol) && w.symbol !== "QQQ");
    expect(companies.length).toBeGreaterThanOrEqual(2);
  });

  it("lets a visitor remove the companies, but never the whole list", () => {
    expect(DEFAULT_WATCHLIST.filter((w) => canRemove(w.symbol)).map((w) => w.symbol)).toEqual(["AAPL", "NVDA"]);
    expect(canRemove("TSLA")).toBe(true);
  });
});

describe("parseWatchlist", () => {
  it("keeps a visitor's own list as it is", () => {
    const own = [{ symbol: "TSLA" }, { symbol: "BTC-USD", label: "Bitcoin" }];
    expect(parseWatchlist(JSON.stringify(own))).toEqual(own);
  });

  it("gives the start list when nothing usable is stored", () => {
    for (const raw of [null, "", "not json", "null", "{}", "[]", '"AAPL"', '[{"symbol":"A,B,C"}]', "[null, 5]"]) {
      expect(parseWatchlist(raw), String(raw)).toBe(DEFAULT_WATCHLIST);
    }
  });

  it("drops broken entries and labels that are not text", () => {
    const raw = JSON.stringify([{ symbol: "AAPL", label: { text: "Apple" } }, { symbol: 5 }, null, { symbol: "NVDA" }]);
    expect(parseWatchlist(raw)).toEqual([{ symbol: "AAPL" }, { symbol: "NVDA" }]);
  });

  it("writes tickers in capitals, as the API answers them", () => {
    expect(parseWatchlist('[{"symbol":"aapl"}]')).toEqual([{ symbol: "AAPL" }]);
  });
});
