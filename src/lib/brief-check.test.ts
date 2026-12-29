import { describe, it, expect } from "vitest";
import { checkBrief, checkRankings, findTickers, findFigures, sentences } from "./brief-check";
import { rankFeed, type Feed } from "./insider-ranking";
import type { InsiderBuy } from "./openinsider";

const row = (ticker: string, value: string, over: Partial<InsiderBuy> = {}): InsiderBuy => ({
  filingDate: "2026-11-18",
  tradeDate: "2026-11-17",
  ticker,
  company: `${ticker} Corp`,
  insiders: "3 insiders",
  title: "Real Estate",
  price: "$10.00",
  qty: "1,000",
  deltaOwn: "+5%",
  value,
  ...over,
});

// Rows reconstructed to match the real brief published on 19 Nov 2026
// (values rounded the way the brief quotes them).
const feed: Feed = {
  clusterBuys: [
    row("BPRE", "+$40,391,212"),
    row("RMIX", "+$1,074,337", { insiders: "4 insiders" }),
    row("FUN", "+$30,660,480"),
    row("STWD", "+$18,729,950"),
  ],
  bigBuys: [row("BPRE", "+$3,221,875", { insiders: "Kamfar Ramin", title: "Dir" })],
};

const REAL_BRIEF =
  "Bluerock Private Real Estate Fund (BPRE) generated the largest total transaction value at $40.39 million across three insiders, including a $3.22 million individual purchase by director Ramin Kamfar. Suncrete, Inc. (RMIX) stood out for overall participation, attracting a table-topping four insiders who acquired a combined $1,074,337. Real estate investment trusts and closed-end funds accounted for the largest commitments overall, with BPRE, Six Flags Entertainment Corporation (FUN) at $30.66 million, and Starwood Property Trust (STWD) at $18.73 million driving the three highest cluster totals.";

describe("checkBrief", () => {
  it("passes a real published brief whose facts all match the data", () => {
    expect(checkBrief(REAL_BRIEF, feed)).toEqual({ ok: true, problems: [] });
  });

  it("flags a ticker the model was never shown", () => {
    const r = checkBrief("Heavy buying at NVDA led the day at $40.39 million.", feed);
    expect(r.ok).toBe(false);
    expect(r.problems).toContain("unknown ticker: NVDA");
  });

  it("accepts capitals copied from a name or a job title in the rows", () => {
    const bigBuys = [
      row("SJT", "+$1,825,877", { insiders: "Oliver Eric L", title: "COB, 10%" }),
      row("DXYZ", "+$3,947,084", { insiders: "Saba Capital Management, L.P.", title: "10%" }),
    ];
    const text = "Eric L Oliver, the COB, led at SJT; Saba Capital Management, L.P. bought DXYZ.";
    expect(checkBrief(text, { clusterBuys: [], bigBuys }).ok).toBe(true);
  });

  it("still flags the same capitals when no row contains them", () => {
    expect(checkBrief("Eric L Oliver led at BPRE.", feed).problems).toEqual(["unknown ticker: L"]);
  });

  it("flags a dollar figure that matches no row", () => {
    const r = checkBrief("BPRE led with $52.1 million across three insiders.", feed);
    expect(r.problems).toContain("figure not in data: $52.1 million");
  });

  it("accepts a figure rounded the way the sentence rounds it", () => {
    // $40,391,212 → "$40.4 million" and "$40 million" are both honest.
    expect(checkBrief("BPRE led at $40.4 million.", feed).ok).toBe(true);
    expect(checkBrief("BPRE led at $40 million.", feed).ok).toBe(true);
  });

  it("accepts a truncated figure, which the model really produces", () => {
    // Found on real data, 19 Nov 2026: $30,666,320 was written as "$30.66 million"
    // (truncated, not rounded to 30.67). Imprecise, but not invented.
    const fun = { clusterBuys: [row("FUN", "+$30,666,320")], bigBuys: [] };
    expect(checkBrief("FUN drew $30.66 million.", fun).ok).toBe(true);
  });

  it("rejects a figure that is close but outside its own rounding", () => {
    // $40.30 million claims ±$5k; the true value is $91k away.
    expect(checkBrief("BPRE led at $40.30 million.", feed).ok).toBe(false);
  });

  it("flags investment advice and forecasts", () => {
    expect(checkBrief("BPRE looks undervalued.", feed).problems[0]).toMatch(/advice/);
    expect(checkBrief("Investors should buy RMIX.", feed).ok).toBe(false);
    expect(checkBrief("FUN will rally after this.", feed).ok).toBe(false);
  });

  it("does not treat describing insider buying as advice", () => {
    expect(checkBrief("Four insiders bought RMIX, the most buyers of any name.", feed).ok).toBe(true);
  });

  it("reports every problem, not just the first", () => {
    const r = checkBrief("NVDA is bullish at $99 million.", feed);
    expect(r.problems).toHaveLength(3);
  });
});

describe("checkRankings", () => {
  // The tables of 3 December 2026, shortened. The model saw only the 12 newest
  // rows of each, so BORR, GNL and LAKEX were hidden from it.
  const dec3: Feed = {
    clusterBuys: [
      row("GAM", "+$980,290", { insiders: "5 insiders" }),
      row("COHR", "+$53,293,153", { insiders: "3 insiders" }),
      row("BORR", "+$84,014,700", { insiders: "2 insiders" }),
      row("GNL", "+$701,270", { insiders: "8 insiders" }),
    ],
    bigBuys: [
      row("LRN", "+$9,707,660", { insiders: "Haggart Dylan G.", title: "Dir" }),
      row("LAKEX", "+$9,900,000", { insiders: "Clearlake Capital Ric Management, LLC", title: "10%" }),
    ],
  };
  const problems = (text: string) => checkRankings(text, rankFeed(dec3));

  it("flags the sentence that started this: real figures, wrong ranking", () => {
    const published =
      "Coherent Corp. (COHR) dominates today's cluster activity with $53,293,153 across three insiders, a figure that dwarfs every other group transaction on the dashboard.";
    expect(checkBrief(published, dec3).problems).toEqual([
      'ranking not confirmed: "dwarfs every other group transaction" (first is BORR)',
    ]);
  });

  it("accepts the same kind of sentence about the ticker that is first", () => {
    expect(problems("BORR has the largest cluster total at $84,014,700, ahead of COHR at $53,293,153.")).toEqual([]);
  });

  it("knows what is ranked: dollars, number of insiders, or one person's purchase", () => {
    expect(problems("GNL drew the most insiders, with eight.")).toEqual([]);
    expect(problems("GNL shows the broadest participation.")).toEqual([]);
    expect(problems("LAKEX is the largest individual purchase.")).toEqual([]);

    expect(problems("GAM drew the highest number of insiders, with five.")).toHaveLength(1);
    expect(problems("BORR shows the broadest participation.")).toHaveLength(1);
    expect(problems("LRN is the largest individual purchase.")).toHaveLength(1);
    expect(problems("GNL is the largest commitment overall, with eight insiders.")).toHaveLength(1);
  });

  it("accepts first or second place for \"next largest\"", () => {
    expect(problems("COHR has the next largest cluster total.")).toEqual([]);
    expect(problems("GAM has the next largest cluster total.")).toHaveLength(1);
  });

  it("accepts any ticker of a shared first place", () => {
    const tie = rankFeed({ clusterBuys: [row("ENOV", "+$1"), row("RMIX", "+$2")], bigBuys: [] });
    expect(checkRankings("ENOV drew the most insiders.", tie)).toEqual([]);
    expect(checkRankings("RMIX drew the most insiders.", tie)).toEqual([]);
  });

  it("knows a company without a ticker by its name", () => {
    const ranking = rankFeed({
      clusterBuys: [row("", "+$9,000,000", { company: "Vinebrook Homes Trust, Inc." }), row("SCM", "+$657,218")],
      bigBuys: [],
    });
    expect(checkRankings("VineBrook Homes Trust has the largest cluster total.", ranking)).toEqual([]);
    expect(checkRankings("SCM has the largest cluster total.", ranking)).toHaveLength(1);
  });

  it("holds back a ranking inside a smaller group, because code can't confirm it", () => {
    expect(problems("Outside of funds, the largest individual purchase came from LRN.")).toHaveLength(1);
  });

  it("leaves themes and parts of a table alone", () => {
    expect(problems("Real estate names lead the cluster table. Saba's filings were led by $4,388,876 in DXYZ.")).toEqual([]);
  });
});

describe("sentences", () => {
  it("does not stop at a company form or an initial", () => {
    expect(sentences("H. B. Fuller Co. FUL drew six insiders. BORR led at $84.0 million. Funds follow.")).toEqual([
      "H. B. Fuller Co. FUL drew six insiders.",
      "BORR led at $84.0 million.",
      "Funds follow.",
    ]);
  });
});

describe("findTickers", () => {
  it("ignores common upper-case words that are not tickers", () => {
    expect(findTickers("The CEO and CFO filed with the SEC; a REIT and an ETF.")).toEqual([]);
  });

  it("ignores mixed-case plurals like REITs", () => {
    expect(findTickers("REITs dominated.")).toEqual([]);
  });

  it("keeps class-suffixed tickers whole", () => {
    expect(findTickers("Buying at BRK.B continued.")).toEqual(["BRK.B"]);
  });
});

describe("findFigures", () => {
  it("reads scaled figures with their precision", () => {
    expect(findFigures("$40.39 million")[0]).toMatchObject({ amount: 40_390_000, tolerance: 10_000 });
    expect(findFigures("$1.2 billion")[0]).toMatchObject({ amount: 1_200_000_000 });
    expect(findFigures("$500K")[0]).toMatchObject({ amount: 500_000 });
  });

  it("treats a plain figure as exact", () => {
    expect(findFigures("$1,074,337")[0]).toMatchObject({ amount: 1_074_337, tolerance: 1 });
  });

  it("does not swallow a sentence-ending period as a decimal", () => {
    expect(findFigures("a combined $1,074,337.")[0].amount).toBe(1_074_337);
  });
});
