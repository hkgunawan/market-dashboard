import { describe, it, expect } from "vitest";
import { scoreMove, diffFund, splitRatio, unclearSplit, type Holding, type FundMove } from "./edgar";

const fund = { name: "Test Fund", manager: "Tester" };
const h = (name: string, cusip: string, shares: number, value: number): Holding => ({ name, cusip, shares, value });

describe("scoreMove — conviction scoring", () => {
  const mk = (type: FundMove["type"], pctChange: number | null): FundMove => ({
    fund: "F",
    manager: "M",
    type,
    pctChange,
    sharesNow: 0,
    sharesPrev: 0,
    estDollarsMoved: 0,
  });

  it("weights a brand-new position highest", () => {
    expect(scoreMove(mk("NEW", null))).toBe(2);
  });

  it("rewards a large add more than a small one", () => {
    expect(scoreMove(mk("ADD", 30))).toBe(1.5);
    expect(scoreMove(mk("ADD", 10))).toBe(1);
  });

  it("penalizes trims, and a big trim more", () => {
    expect(scoreMove(mk("TRIM", -60))).toBe(-1);
    expect(scoreMove(mk("TRIM", -20))).toBe(-0.5);
  });

  it("penalizes a full exit hardest", () => {
    expect(scoreMove(mk("EXIT", -100))).toBe(-1.5);
  });
});

describe("diffFund — quarter-over-quarter position diff", () => {
  it("classifies NEW / ADD / EXIT and estimates dollars moved", () => {
    const prev = new Map<string, Holding>([
      ["A", h("APPLE INC", "A", 100, 15000)], // ~$150/sh
      ["M", h("MICROSOFT", "M", 50, 20000)], // dropped next quarter -> EXIT
    ]);
    const now = new Map<string, Holding>([
      ["A", h("APPLE INC", "A", 150, 24000)], // ~$160/sh, +50 shares -> ADD +50%
      ["N", h("NVIDIA", "N", 10, 5000)], // ~$500/sh, brand new -> NEW
    ]);

    const byCusip = Object.fromEntries(diffFund(fund, now, prev).map((m) => [m.cusip, m.move]));

    expect(byCusip.A.type).toBe("ADD");
    expect(byCusip.A.pctChange).toBe(50);
    expect(byCusip.A.estDollarsMoved).toBe(50 * 160); // |delta shares| * current avg price

    expect(byCusip.N.type).toBe("NEW");
    expect(byCusip.N.pctChange).toBeNull();
    expect(byCusip.N.estDollarsMoved).toBe(10 * 500);

    expect(byCusip.M.type).toBe("EXIT");
    expect(byCusip.M.pctChange).toBe(-100);
    expect(byCusip.M.estDollarsMoved).toBe(20000);
  });

  it("ignores positions whose share count did not change", () => {
    const holdings = new Map<string, Holding>([["A", h("APPLE INC", "A", 100, 15000)]]);
    expect(diffFund(fund, holdings, new Map(holdings))).toHaveLength(0);
  });
});

describe("splitRatio — a stock split, not a trade", () => {
  // NVIDIA, 10-for-1 in June 2024: $903.56 on 28 March, $123.54 on 28 June
  const before = h("NVIDIA", "N", 1_000_000, 903_560_000);

  it("is an exact multiple of the shares, with one share worth about that much less", () => {
    expect(splitRatio(before, h("NVIDIA", "N", 10_000_000, 1_235_400_000))).toBe(10);
    // Walmart, 3-for-1 in February 2024: $157.65 on 29 December, $60.17 on 28 March
    expect(splitRatio(h("WALMART", "W", 3_000_000, 472_950_000), h("WALMART", "W", 9_000_000, 541_530_000))).toBe(3);
  });

  it("is not a fund that bought twice as many shares: one share kept its value", () => {
    expect(splitRatio(h("A", "A", 1_000_000, 100_000_000), h("A", "A", 2_000_000, 210_000_000))).toBeNull();
  });

  it("can't be told when the multiple isn't exact, because the fund also traded", () => {
    expect(splitRatio(before, h("NVIDIA", "N", 13_004_217, 1_606_540_968))).toBeNull();
  });

  it("needs shares and values above zero", () => {
    expect(splitRatio(h("X", "X", 0, 0), h("X", "X", 10, 100))).toBeNull();
    expect(splitRatio(h("X", "X", 10, 0), h("X", "X", 20, 100))).toBeNull();
  });
});

describe("unclearSplit — a split that no exact multiple confirms", () => {
  it("is many more shares while one share lost much of its value", () => {
    expect(unclearSplit(h("N", "N", 1_000_000, 903_560_000), h("N", "N", 13_000_000, 1_606_020_000))).toBe(true);
  });

  it("is not a fund that added a fifth to a stock that fell 40%", () => {
    expect(unclearSplit(h("A", "A", 5_000_000, 500_000_000), h("A", "A", 6_000_000, 360_000_000))).toBe(false);
  });

  it("is not a big purchase of a stock that held its price", () => {
    expect(unclearSplit(h("A", "A", 1_000_000, 100_000_000), h("A", "A", 3_000_000, 330_000_000))).toBe(false);
  });
});
