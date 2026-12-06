import { describe, it, expect } from "vitest";
import { barSizeLabel, positionSize } from "./position-size";

describe("positionSize", () => {
  it("sizes the trade so the loss at the stop is the risk", () => {
    // $100 of risk, $5 a share to the stop
    const r = positionSize({ account: 10_000, riskPct: 1, price: 100, stop: 95, fractional: false });
    expect(r).toMatchObject({ ok: true, units: 20, cost: 2000, loss: 100, lossPct: 1, stopPct: 5, capped: false, partial: null });
  });

  it("rounds down to whole shares, so the loss stays under the risk", () => {
    const r = positionSize({ account: 10_000, riskPct: 1, price: 100, stop: 93, fractional: false });
    expect(r.ok && r.units).toBe(14); // 14.28
    expect(r.ok && r.lossPct).toBeCloseTo(0.98, 6);
  });

  it("counts crypto in parts", () => {
    const r = positionSize({ account: 1000, riskPct: 1, price: 40_000, stop: 38_000, fractional: true });
    expect(r.ok && r.units).toBeCloseTo(0.005, 9);
    expect(r.ok && r.cost).toBeCloseTo(200, 6);
  });

  it("never spends more than the account", () => {
    // 2% risk with a stop 0.5% away would need $4,000
    const r = positionSize({ account: 1000, riskPct: 2, price: 100, stop: 99.5, fractional: false });
    expect(r).toMatchObject({ ok: true, units: 10, cost: 1000, capped: true });
    expect(r.ok && r.lossPct).toBeCloseTo(0.5, 6);
  });

  it("gives the size in parts when it is less than one share", () => {
    const r = positionSize({ account: 1000, riskPct: 1, price: 3000, stop: 2900, fractional: false });
    expect(r).toMatchObject({ ok: true, units: 0, partial: 0.1 });
  });

  it("refuses a stop above the price: the trend is down", () => {
    expect(positionSize({ account: 1000, riskPct: 1, price: 100, stop: 104, fractional: false })).toEqual({
      ok: false,
      reason: "stop-above",
    });
  });

  it("refuses input that can't be right", () => {
    const base = { account: 1000, riskPct: 1, price: 100, stop: 95, fractional: false };
    for (const bad of [{ account: 0 }, { riskPct: Number.NaN }, { riskPct: 150 }, { price: -1 }, { stop: 0 }]) {
      expect(positionSize({ ...base, ...bad })).toEqual({ ok: false, reason: "bad-input" });
    }
  });
});

describe("barSizeLabel", () => {
  const T = Date.parse("2026-12-01T00:00:00Z") / 1000;

  it("reads daily bars across a weekend", () => {
    const days = [0, 1, 2, 3, 6, 7, 8].map((d) => T + d * 86_400); // Tue..Thu, then Mon..Wed
    expect(barSizeLabel(days)).toBe("daily");
  });

  it("reads intraday and weekly bars", () => {
    expect(barSizeLabel([T, T + 300, T + 600, T + 900])).toBe("5-minute");
    expect(barSizeLabel([T, T + 14_400, T + 28_800])).toBe("4-hour");
    expect(barSizeLabel([T, T + 604_800, T + 2 * 604_800])).toBe("weekly");
  });

  it("answers null when it can't tell", () => {
    expect(barSizeLabel([T])).toBeNull();
    expect(barSizeLabel([T, T + 7777])).toBeNull();
  });
});
