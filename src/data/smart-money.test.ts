import { describe, it, expect } from "vitest";
import saved from "./smart-money.json";
import { FUNDS, quarterBefore, type SmartMoneyReport } from "@/lib/edgar";

// If this fails after a change to the report or the list of funds: npm run smart-money
const report = saved as SmartMoneyReport;
const companies = [...report.topAccumulated, ...report.topNewPositions];

describe("smart-money.json", () => {
  it("compares two quarters in a row", () => {
    expect(report.asOfPeriod).toMatch(/^\d{4}-(03-31|06-30|09-30|12-31)$/);
    expect(report.comparedTo).toBe(quarterBefore(report.asOfPeriod));
    expect(Date.parse(report.generatedAt)).toBeGreaterThan(Date.parse(report.asOfPeriod));
  });

  it("covers every fund on the list, and none is missing because the SEC didn't answer", () => {
    expect(report.funds.map((f) => f.name)).toEqual(FUNDS.map((f) => f.name));
    expect(report.funds.filter((f) => f.missing === "no answer")).toEqual([]);
  });

  it("has companies with buyers, and a ticker for nearly all of them", () => {
    expect(report.topAccumulated.length).toBeGreaterThan(0);
    expect(report.topNewPositions.length).toBeGreaterThan(0);
    for (const s of companies) expect(s.buyers.length, s.name).toBeGreaterThan(0);
    expect(companies.filter((s) => s.ticker).length / companies.length).toBeGreaterThanOrEqual(0.8);
  });
});
