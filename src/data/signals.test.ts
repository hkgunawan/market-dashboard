import { describe, it, expect } from "vitest";
import signals from "./signals.json";
import { UNIVERSE } from "@/lib/universe";
import type { SignalsFile } from "@/lib/flips";
import { MONTHLY_AMOUNT } from "@/lib/backtest";

const data = signals as SignalsFile;

describe("signals.json", () => {
  it("has a generatedAt timestamp", () => {
    expect(Number.isNaN(Date.parse(data.generatedAt))).toBe(false);
  });

  it("covers at least 90% of the universe", () => {
    expect(data.symbols.length).toBeGreaterThanOrEqual(Math.floor(UNIVERSE.length * 0.9));
  });

  it("has a finite close and an asOf date for every symbol", () => {
    for (const s of data.symbols) {
      expect(Number.isFinite(s.close), s.symbol).toBe(true);
      expect(s.asOf, s.symbol).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("has a valid alignment and trend for every symbol", () => {
    for (const s of data.symbols) {
      expect(["up", "down", "mixed"], s.symbol).toContain(s.alignment);
      expect([1, -1, null], s.symbol).toContain(s.daily.trend);
      expect([1, -1, null], s.symbol).toContain(s.weekly.trend);
    }
  });

  it("has no duplicate symbols", () => {
    expect(new Set(data.symbols.map((s) => s.symbol)).size).toBe(data.symbols.length);
  });

  // Files from before 6 Dec 2026 have no backtest, so these checks start with the first scan
  // that writes one.
  const tested = data.symbols.filter((s) => s.backtest);

  it("has sane backtest numbers where there are any", () => {
    for (const s of tested) {
      for (const rule of ["candles", "ha", "hold"] as const) {
        const r = s.backtest![rule];
        const at = `${s.symbol} ${rule}`;
        expect(r.from < r.to, at).toBe(true);
        expect(r.to, at).toBe(s.asOf); // tested to the same day as the signal
        expect(r.winRate, at).toBeGreaterThanOrEqual(0);
        expect(r.winRate, at).toBeLessThanOrEqual(1);
        expect(r.inMarket, at).toBeGreaterThanOrEqual(0);
        expect(r.inMarket, at).toBeLessThanOrEqual(1);
        expect(r.worstDrop, at).toBeGreaterThanOrEqual(-1);
        expect(r.worstDrop, at).toBeLessThanOrEqual(0);
        expect(Number.isFinite(r.perYear), at).toBe(true);
        expect(r.perYear, at).toBeGreaterThan(-1);
      }
      expect(s.backtest!.hold.trades, s.symbol).toBe(1);
    }
  });

  it.skipIf(tested.length === 0)("has a backtest for nearly every symbol once the scan writes them", () => {
    // only a symbol with less than about two years of history may miss it
    expect(tested.length / data.symbols.length).toBeGreaterThanOrEqual(0.9);
  });

  // The monthly buys start with the first scan after 10 Dec 2026.
  const monthly = tested.filter((s) => s.backtest!.monthly);

  it("has sane monthly-buy numbers where there are any", () => {
    for (const s of monthly) {
      const m = s.backtest!.monthly!;
      expect([m.from, m.to], s.symbol).toEqual([s.backtest!.hold.from, s.backtest!.hold.to]);
      expect(m.putIn, s.symbol).toBeGreaterThan(0);
      expect(m.putIn % MONTHLY_AMOUNT, s.symbol).toBe(0);
      expect(Number.isFinite(m.worth) && m.worth >= 0, s.symbol).toBe(true);
      expect(Number.isFinite(m.perYear) && m.perYear > -1, s.symbol).toBe(true);
      // the last close is one of the days, so the worst can't be better than it (less rounding)
      expect(m.worstVsPutIn, s.symbol).toBeLessThanOrEqual(m.worth / m.putIn - 1 + 1e-4);
      expect(m.worstVsPutIn, s.symbol).toBeGreaterThanOrEqual(-1);
      expect(m.from <= m.worstOn && m.worstOn <= m.to, s.symbol).toBe(true);
    }
  });

  it.skipIf(monthly.length === 0)("has the monthly buys in every backtest once the scan writes them", () => {
    expect(monthly.length).toBe(tested.length);
  });

  // Crypto and the US listings keep different calendars, so they must be
  // checked apart. On a Sunday the newest complete crypto bar is Saturday's
  // while the listed market's is still Friday's; pooled together, a perfectly
  // good dataset looks 98% stale. Pooling also lets fresh crypto hide a
  // frozen equity feed, which is the failure these checks exist to catch.
  const calendars = {
    crypto: data.symbols.filter((s) => s.class === "crypto"),
    listed: data.symbols.filter((s) => s.class !== "crypto"), // equities, index funds, the metal ETFs
  };
  const newestIn = (rows: typeof data.symbols) => rows.map((s) => s.asOf).sort().at(-1)!;

  it("is fresh — each calendar's newest bar is close to the generation time", () => {
    const maxAgeDays = { crypto: 2, listed: 5 }; // listed: a long weekend plus a holiday
    for (const [label, rows] of Object.entries(calendars)) {
      if (rows.length === 0) continue;
      const ageDays =
        (Date.parse(data.generatedAt) - Date.parse(`${newestIn(rows)}T00:00:00Z`)) / 86400_000;
      // A bar dated after the run that produced it is a bar that had barely
      // opened — the in-progress guard should already have dropped it.
      expect(ageDays, `${label} bar is dated after generatedAt`).toBeGreaterThanOrEqual(0);
      expect(ageDays, label).toBeLessThan(maxAgeDays[label as keyof typeof maxAgeDays]);
    }
  });

  it("is not a frozen feed — within each calendar, most symbols share the newest bar date", () => {
    for (const [label, rows] of Object.entries(calendars)) {
      if (rows.length === 0) continue;
      const onNewest = rows.filter((s) => s.asOf === newestIn(rows)).length;
      expect(onNewest / rows.length, label).toBeGreaterThanOrEqual(0.9);
    }
  });
});
