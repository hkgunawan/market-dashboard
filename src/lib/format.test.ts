import { describe, it, expect } from "vitest";
import { shortDollars } from "./format";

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
