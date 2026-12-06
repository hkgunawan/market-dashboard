import { describe, it, expect } from "vitest";
import { buildDigest, changesSince, fmtDay, isQuietHours, money, type DigestInput } from "./digest";
import type { SignalsFile, SymbolSignal } from "./flips";
import type { InsiderBuy } from "./openinsider";
import type { Trend } from "./indicators";
import type { AssetClass } from "./universe";

const sig = (
  symbol: string,
  cls: AssetClass,
  asOf: string,
  trend: Trend | null,
  flippedAt: string | null,
  weekly: Trend | null
): SymbolSignal => ({
  symbol,
  name: symbol,
  class: cls,
  close: 100,
  asOf,
  daily: { trend, macdHist: 0, flippedAt },
  weekly: { trend: weekly, macdHist: 0, flippedAt: null },
  alignment: "mixed",
});

// Saturday night's scan (Sunday morning in Jakarta) and Friday night's before it
const signals: SignalsFile = {
  generatedAt: "2026-12-06T04:06:38Z",
  symbols: [
    sig("AAPL", "equity", "2026-12-04", 1, "2026-09-03", 1),
    sig("NVDA", "equity", "2026-12-04", -1, "2026-12-04", 1),
    sig("BTC/USD", "crypto", "2026-12-05", 1, "2026-11-20", -1),
  ],
};
const previous: SignalsFile = {
  generatedAt: "2026-12-04T23:50:00Z",
  symbols: [
    sig("AAPL", "equity", "2026-12-03", 1, "2026-09-03", 1),
    sig("NVDA", "equity", "2026-12-03", 1, "2026-10-01", 1),
    sig("BTC/USD", "crypto", "2026-12-04", 1, "2026-11-20", -1),
  ],
};
const now = new Date("2026-12-06T07:30:00Z"); // 14:30 in Jakarta

const buy = (ticker: string, filingDate: string, insiders: string, value: string, title = ""): InsiderBuy => ({
  filingDate,
  tradeDate: filingDate,
  ticker,
  company: ticker,
  insiders,
  title,
  price: "$1",
  qty: "1",
  deltaOwn: "+1%",
  value,
});

const input = (over: Partial<DigestInput> = {}): DigestInput => ({
  watchlist: ["AAPL", "NVDA", "BTC-USD", "PLTR"],
  signals,
  previous,
  insiders: { clusterBuys: [], bigBuys: [], generatedAt: "2026-12-06T07:00:00Z" },
  earnings: { infos: [], failed: [] },
  scanFailed: false,
  now,
  ...over,
});

describe("changesSince", () => {
  it("reports the trends that are not what they were in the previous scan", () => {
    expect(changesSince(["AAPL", "NVDA", "BTC-USD"], signals, previous)).toEqual([
      { symbol: "NVDA", trend: -1, flippedAt: "2026-12-04", weekly: 1 },
    ]);
  });

  it("doesn't repeat a change when nothing moved, as over a weekend", () => {
    expect(changesSince(["AAPL", "NVDA", "BTC-USD"], signals, signals)).toEqual([]);
  });

  it("counts only today's flips when there is no earlier scan to compare with", () => {
    expect(changesSince(["AAPL", "NVDA"], signals, null).map((c) => c.symbol)).toEqual(["NVDA"]);
    const newcomer: SignalsFile = { ...previous, symbols: previous.symbols.filter((s) => s.symbol !== "NVDA") };
    expect(changesSince(["NVDA"], signals, newcomer).map((c) => c.symbol)).toEqual(["NVDA"]);
  });

  it("skips symbols the scan doesn't cover", () => {
    expect(changesSince(["PLTR"], signals, previous)).toEqual([]);
  });
});

describe("buildDigest", () => {
  it("says what changed, the trading days, and every symbol's trend", () => {
    const text = buildDigest(input());
    expect(text).toContain("Markets · Sun 6 Dec");
    expect(text).toContain("Prices: US to Fri 4 Dec · crypto to Sat 5 Dec");
    expect(text).toContain("• NVDA turned down ▼ on Fri 4 Dec, weekly doesn't agree");
    expect(text).toContain("AAPL ▲ up since 3 Sep · weekly ▲");
    expect(text).toContain("NVDA ▼ down since 4 Dec · weekly ▲");
    expect(text).toContain("BTC-USD ▲ up since 20 Nov · weekly ▼");
    expect(text).toContain("PLTR: not scanned (only the symbols on the Flips board are)");
    expect(text.trim().endsWith("https://markets.hendragunawan.com/flips")).toBe(true);
  });

  it("says so when nothing changed", () => {
    expect(buildDigest(input({ previous: signals }))).toContain("Nothing changed on your list.");
  });

  it("lists insider buys of the watchlist filed since the last scan, once each", () => {
    const text = buildDigest(
      input({
        insiders: {
          clusterBuys: [buy("AAPL", "2026-12-04", "3 insiders", "+$1,234,567"), buy("MSFT", "2026-12-04", "2 insiders", "+$9,000,000")],
          bigBuys: [
            buy("AAPL", "2026-12-04", "Cook Timothy D", "+$500,000", "CEO"), // part of the cluster above
            buy("NVDA", "2026-12-03", "Huang Jen Hsun", "+$2,000,000", "CEO"), // before the last scan
            buy("NVDA", "2026-12-04", "Kress Colette", "+$250,000", "CFO"),
          ],
          generatedAt: "2026-12-06T07:00:00Z",
        },
      })
    );
    const section = text.split("Insider buys on your list\n")[1].split("\n\n")[0];
    expect(section).toBe(
      ["• AAPL: 3 insiders bought $1.2M (filed Fri 4 Dec)", "• NVDA: Kress Colette (CFO) bought $250K (filed Fri 4 Dec)"].join("\n")
    );
  });

  it("caps a long insider list", () => {
    const many = Array.from({ length: 13 }, (_, i) => buy("AAPL", `2026-12-${String(5 + (i % 2)).padStart(2, "0")}`, `Person ${i}`, "+$30,000"));
    const text = buildDigest(input({ insiders: { clusterBuys: [], bigBuys: many, generatedAt: "" } }));
    expect(text).toContain("…and 3 more on the insider page");
  });

  it("says so when a source didn't answer, instead of claiming there is nothing", () => {
    const text = buildDigest(input({ insiders: null, earnings: null }));
    expect(text).toContain("The insider source didn't answer today.");
    expect(text).toContain("Couldn't check today.");
  });

  it("lists earnings of the watchlist in the next three days", () => {
    const e = (symbol: string, nextDate: string, nextHour: string | null) => ({
      symbol,
      nextDate,
      nextHour,
      epsEstimate: null,
      revenueEstimate: null,
      history: [],
    });
    const text = buildDigest(
      input({
        earnings: {
          infos: [e("NVDA", "2026-12-08", "amc"), e("AAPL", "2027-01-27", "amc"), e("MSFT", "2026-12-07", "bmo")],
          failed: ["PLTR"],
        },
      })
    );
    const section = text.split("Earnings in the next 3 days\n")[1].split("\n\n")[0];
    expect(section).toBe(["• NVDA: Tue 8 Dec, after the close", "Couldn't check: PLTR"].join("\n"));
  });

  it("warns when the scan failed, and claims no changes", () => {
    const text = buildDigest(input({ scanFailed: true }));
    expect(text).toContain("⚠️ Today's scan failed. This is the data of Sun 6 Dec.");
    expect(text).toContain("No new scan, so no changes.");
    expect(text).not.toContain("turned down");
  });

  it("names the year of a trend that started in another year", () => {
    const old: SignalsFile = { ...signals, symbols: [sig("KO", "equity", "2026-12-04", 1, "2025-05-04", 1)] };
    expect(buildDigest(input({ watchlist: ["KO"], signals: old }))).toContain("KO ▲ up since 4 May 2025");
  });
});

describe("helpers", () => {
  it("knows the night in Jakarta (UTC+7)", () => {
    expect(isQuietHours(new Date("2026-12-06T15:30:00Z"))).toBe(true); // 22:30
    expect(isQuietHours(new Date("2026-12-06T00:30:00Z"))).toBe(true); // 07:30
    expect(isQuietHours(new Date("2026-12-06T01:00:00Z"))).toBe(false); // 08:00
    expect(isQuietHours(new Date("2026-12-06T14:59:00Z"))).toBe(false); // 21:59
  });

  it("writes dollar amounts short", () => {
    expect(money("+$1,234,567")).toBe("$1.2M");
    expect(money("+$25,000")).toBe("$25K");
    expect(money("+$999")).toBe("$999");
    expect(money("+$2,500,000,000")).toBe("$2.5B");
    expect(money("n/a")).toBe("n/a");
  });

  it("writes a trading day with its weekday", () => {
    expect(fmtDay("2026-12-04")).toBe("Fri 4 Dec");
  });
});
