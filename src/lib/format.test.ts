import { describe, it, expect } from "vitest";
import { dollars, monthYear, percent, priceText, shortDollars } from "./format";

describe("priceText", () => {
  it.each([
    [329.0123, "$329.01"],
    [44004.1, "$44,004.10"],
    [0.000123456, "$0.0001235"],
  ])("%d → %s", (n, text) => {
    expect(priceText(n)).toBe(text);
  });
});

describe("percent", () => {
  it.each([
    [0.155, 1, "15.5%"],
    [0.07849, 1, "7.8%"],
    [-0.2531, 0, "-25%"],
    [-0.00004, 1, "0.0%"], // not "-0.0%"
    [1.5, 0, "150%"],
  ])("%d with %d digits → %s", (n, digits, text) => {
    expect(percent(n, digits)).toBe(text);
  });
});

describe("monthYear", () => {
  it("writes the month and the year", () => {
    expect(monthYear("2007-11-06")).toBe("Nov 2007");
    expect(monthYear("2022-05-08")).toBe("May 2022");
  });
});

describe("dollars", () => {
  it.each([
    [1383.4, "$1,383"],
    [12.4, "$12.40"],
    [98, "$98.00"],
  ])("%d → %s", (n, text) => {
    expect(dollars(n)).toBe(text);
  });
});

describe("shortDollars", () => {
  it.each([
    [1_234_000_000, "$1.2B"],
    [999_600_000, "$1.0B"],
    [80_400_000, "$80M"],
    [4_530_000, "$4.5M"],
    [9_990_000, "$10M"],
    [-80_000_000, "-$80M"], // was "$-80M"
    [-1_300_000_000, "-$1.3B"],
  ])("%d → %s", (n, text) => {
    expect(shortDollars(n)).toBe(text);
  });
});
