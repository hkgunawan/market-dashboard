import { describe, it, expect } from "vitest";
import { UNIVERSE, liveUniverse, type AssetClass } from "./universe";

const CLASSES: AssetClass[] = ["equity", "metal", "crypto", "index"];

describe("universe", () => {
  it("has roughly the S&P 100 plus two index funds, metals and crypto", () => {
    expect(UNIVERSE.length).toBeGreaterThanOrEqual(100);
    expect(UNIVERSE.length).toBeLessThanOrEqual(110);
  });

  it("gives every entry a symbol, a name and a valid class", () => {
    for (const e of UNIVERSE) {
      expect(e.symbol, JSON.stringify(e)).toBeTruthy();
      expect(e.name, JSON.stringify(e)).toBeTruthy();
      expect(CLASSES, JSON.stringify(e)).toContain(e.class);
    }
  });

  it("has no duplicate symbols", () => {
    const seen = new Set(UNIVERSE.map((e) => e.symbol));
    expect(seen.size).toBe(UNIVERSE.length);
  });

  it("includes both metals as ETF proxies, the index funds and the crypto pairs", () => {
    const of = (cls: AssetClass) => UNIVERSE.filter((e) => e.class === cls).map((e) => e.symbol).sort();
    expect(of("metal")).toEqual(["GLD", "SLV"]);
    // QQQ and PAXG are on the default watchlist, so their backtest shows under its charts
    expect(of("index")).toEqual(["QQQ", "SPY"]);
    expect(of("crypto")).toEqual(["BTC/USD", "ETH/USD", "PAXG/USD"]);
  });

  it("uses Twelve Data crypto notation, not the site's dash form", () => {
    expect(UNIVERSE.some((e) => e.symbol.includes("-USD"))).toBe(false);
  });

  it("excludes knownDead entries from liveUniverse()", () => {
    expect(liveUniverse().every((e) => !e.knownDead)).toBe(true);
    expect(liveUniverse().length).toBeLessThanOrEqual(UNIVERSE.length);
  });
});
