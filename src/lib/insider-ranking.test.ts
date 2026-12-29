import { describe, it, expect } from "vitest";
import { parseCount, parseValue, rankFeed } from "./insider-ranking";
import type { InsiderBuy } from "./openinsider";

const row = (ticker: string, value: string, insiders = "3 insiders"): InsiderBuy => ({
  filingDate: "2026-12-01",
  tradeDate: "2026-11-30",
  ticker,
  company: `${ticker} Corp`,
  insiders,
  title: "Real Estate",
  price: "$10.00",
  qty: "1,000",
  deltaOwn: "+5%",
  value,
});

describe("rankFeed", () => {
  // The rows arrive by filing date, so the largest can be anywhere.
  const ranking = rankFeed({
    clusterBuys: [
      row("COHR", "+$53,293,153", "3 insiders"),
      row("GNL", "+$701,270", "8 insiders"),
      row("BORR", "+$84,014,700", "2 insiders"),
    ],
    bigBuys: [
      row("LRN", "+$9,707,660", "Haggart Dylan G."),
      row("LAKEX", "+$9,900,000", "Clearlake Capital Ric Management, LLC"),
    ],
  });

  it("sorts the cluster table by dollars and by number of insiders", () => {
    expect(ranking.group.map((p) => p.tickers)).toEqual([["BORR"], ["COHR"], ["GNL"]]);
    expect(ranking.buyers[0]).toEqual({ value: 8, tickers: ["GNL"] });
  });

  it("ranks individual purchases on their own", () => {
    expect(ranking.single[0]).toEqual({ value: 9_900_000, tickers: ["LAKEX"] });
  });

  it("lets equal values share a place", () => {
    const { buyers } = rankFeed({
      clusterBuys: [row("ENOV", "+$1", "5 insiders"), row("BBT", "+$2", "4 insiders"), row("RMIX", "+$3", "5 insiders")],
      bigBuys: [],
    });
    expect(buyers).toEqual([
      { value: 5, tickers: ["ENOV", "RMIX"] },
      { value: 4, tickers: ["BBT"] },
    ]);
  });

  it("calls a company without a ticker by its name", () => {
    const vinebrook = { ...row("", "+$650,023", "2 insiders"), company: "Vinebrook Homes Trust, Inc." };
    const { group } = rankFeed({ clusterBuys: [vinebrook, row("SCM", "+$657,218")], bigBuys: [] });
    expect(group.map((p) => p.tickers)).toEqual([["SCM"], ["Vinebrook Homes Trust"]]);
  });

  it("skips cells without a number and handles an empty feed", () => {
    expect(rankFeed({ clusterBuys: [row("X", "", "insiders")], bigBuys: [] })).toEqual({
      group: [], buyers: [], single: [],
    });
  });
});

describe("parseValue", () => {
  it("parses feed cells and rejects non-dollar ones", () => {
    expect(parseValue("+$4,941,950")).toBe(4_941_950);
    expect(parseValue("+5%")).toBeNull();
    expect(parseValue("")).toBeNull();
  });
});

describe("parseCount", () => {
  it("reads a number of insiders, not a person's name", () => {
    expect(parseCount("12 insiders")).toBe(12);
    expect(parseCount("Haggart Dylan G.")).toBeNull();
    expect(parseCount("3i Group plc")).toBeNull();
  });
});
