import { describe, it, expect } from "vitest";
import type { IssuerSignal, SmartMoneyReport } from "./edgar";
import { nextReport } from "./smart-money-file";

const company = (cusip: string, ticker: string | null) =>
  ({ cusip, name: cusip, ticker, buyers: [], sellers: [], score: 1 }) as unknown as IssuerSignal;

const report = (over: Partial<SmartMoneyReport> = {}): SmartMoneyReport => ({
  asOfPeriod: "2026-09-30",
  comparedTo: "2026-06-30",
  generatedAt: "2026-12-18T03:20:00Z",
  funds: [{ name: "Fund", manager: "", missing: null }],
  topAccumulated: [company("A", "AAA")],
  topNewPositions: [company("B", "BBB")],
  ...over,
});
const today = "2026-12-19T03:20:00Z";

describe("nextReport", () => {
  it("takes the first report", () => {
    expect(nextReport(null, report())).toEqual(report());
  });

  it("changes nothing when only the time is new: every commit is a deployment", () => {
    expect(nextReport(report(), report({ generatedAt: today }))).toBeNull();
  });

  it("takes a report of a new quarter", () => {
    const fresh = report({ asOfPeriod: "2026-12-31", comparedTo: "2026-09-30", generatedAt: today });
    expect(nextReport(report(), fresh)).toEqual(fresh);
  });

  it("refuses half a report, and names the fund", () => {
    const half = report({ funds: [{ name: "Fund", manager: "", missing: "no answer" }] });
    expect(() => nextReport(report(), half)).toThrow("Fund");
  });

  it("accepts a fund that has not filed", () => {
    const fresh = report({ funds: [{ name: "Fund", manager: "", missing: "not filed" }] });
    expect(nextReport(report(), fresh)).toEqual(fresh);
  });

  // Finding a ticker can fail without an error, and then it would be gone for a day.
  it("keeps a known ticker when the new report has none", () => {
    const fresh = report({ topAccumulated: [company("B", null), company("A", null), company("C", null)] });
    expect(nextReport(report(), fresh)!.topAccumulated.map((s) => s.ticker)).toEqual(["BBB", "AAA", null]);
  });

  it("takes a new ticker over the old one", () => {
    expect(nextReport(report(), report({ topAccumulated: [company("A", "NEW")] }))!.topAccumulated[0].ticker).toBe("NEW");
  });

  it("refuses an empty report", () => {
    expect(() => nextReport(report(), report({ topAccumulated: [] }))).toThrow("no company");
  });
});
