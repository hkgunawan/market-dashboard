import { describe, it, expect, vi, beforeEach } from "vitest";
import type { SmartMoneyReport } from "@/lib/edgar";

const build = vi.fn();
vi.mock("@/lib/edgar", () => ({ REPORT_VERSION: 1, buildSmartMoneyReport: () => build() }));

// Next's cache only exists inside Next. This one saves forever, and never an error.
const saved = new Map<string, unknown>();
vi.mock("next/cache", () => ({
  unstable_cache: (load: () => Promise<unknown>, key: string[]) => async () => {
    if (!saved.has(key[0])) saved.set(key[0], await load());
    return saved.get(key[0]);
  },
}));

const report = (...missing: SmartMoneyReport["funds"][number]["missing"][]) => ({
  asOfPeriod: "2026-09-30",
  funds: missing.map((m, i) => ({ name: `Fund ${i}`, manager: "", missing: m })),
});

const get = async () => {
  const { GET } = await import("./route");
  const res = await GET();
  return { status: res.status, cache: res.headers.get("cache-control"), body: await res.json() };
};

beforeEach(() => {
  saved.clear();
  build.mockReset();
});

describe("/api/smart-money", () => {
  it("builds the report once", async () => {
    build.mockResolvedValue(report(null, "not filed"));
    expect((await get()).body).toEqual(report(null, "not filed"));
    expect((await get()).cache).toContain("s-maxage=3600");
    expect(build).toHaveBeenCalledTimes(1);
  });

  it("shows a report with gaps, but doesn't save it", async () => {
    build.mockResolvedValueOnce(report(null, "no answer")).mockResolvedValueOnce(report(null, null));
    const half = await get();
    expect([half.status, half.body, half.cache]).toEqual([
      200,
      report(null, "no answer"),
      expect.stringContaining("s-maxage=300,"),
    ]);
    expect((await get()).body).toEqual(report(null, null));
  });

  it("doesn't send the error text to the page", async () => {
    build.mockRejectedValue(new Error("EDGAR responded 503 for https://data.sec.gov/…"));
    expect(await get()).toEqual({ status: 503, cache: null, body: { error: "down" } });
  });
});
