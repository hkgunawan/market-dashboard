import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// What a visitor gets when they click a chart. On 4 December 2026 a quick click through the
// charts ended with the provider's own text in red: "You have run out of API credits for the
// current minute … consider switching to a higher tier plan at https://twelvedata.com/pricing".

const NOW = Date.parse("2026-12-03T21:10:20Z");
const DAY = 86_400;
const iso = (t: number) => new Date(t * 1000).toISOString();

interface Row {
  time: number;
  close: number;
}

// Trading days of a stock that fell by a third in October and has moved sideways since.
function dailyRows(): Row[] {
  const rows: Row[] = [];
  for (let time = Date.parse("2024-06-03T00:00:00Z") / 1000; time <= Date.parse("2026-12-03T00:00:00Z") / 1000; time += DAY) {
    if ([0, 6].includes(new Date(time * 1000).getUTCDay())) continue;
    const fallen = time >= Date.parse("2026-10-12T00:00:00Z") / 1000;
    rows.push({ time, close: (fallen ? 100 : 150) + (rows.length % 2) });
  }
  return rows;
}

// Five-minute or half-hour bars of the same trading days, from 14:30 to 21:00 UTC.
function intradayRows(minutes: number): Row[] {
  return dailyRows().flatMap(({ time, close }) =>
    Array.from({ length: 390 / minutes }, (_, i) => ({ time: time + 14.5 * 3600 + i * minutes * 60, close: close + (i % 3) }))
  );
}

const SERIES: Record<string, () => Row[]> = {
  "1day": dailyRows,
  "1week": () => dailyRows().filter((r) => new Date(r.time * 1000).getUTCDay() === 1),
  "5min": () => intradayRows(5),
  "30min": () => intradayRows(30),
};

let calls: URL[];

// Answers like Twelve Data: the newest bar comes first, and never more than were asked for.
function twelveData(refuse?: { status: number; message: string }) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input);
      calls.push(url);
      if (refuse) {
        return new Response(JSON.stringify({ code: refuse.status, message: refuse.message, status: "error" }), {
          status: refuse.status,
        });
      }
      const interval = url.searchParams.get("interval")!;
      const rows = SERIES[interval]().slice(-Number(url.searchParams.get("outputsize")));
      const values = rows.reverse().map(({ time, close }) => ({
        datetime: interval.endsWith("min") ? iso(time).slice(0, 19).replace("T", " ") : iso(time).slice(0, 10),
        open: String(close),
        high: String(close + 1),
        low: String(close - 1),
        close: String(close),
      }));
      return new Response(JSON.stringify({ values }));
    })
  );
}

const load = async () => {
  vi.resetModules(); // cache.ts keeps answers in memory
  const { GET } = await import("./route");
  return async (range: string, symbol = "AAPL") => {
    const res = await GET(new NextRequest(`http://localhost/api/history?symbol=${symbol}&range=${range}`));
    return { res, body: await res.json() };
  };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("FINNHUB_API_KEY", "finnhub-key");
  vi.stubEnv("TWELVEDATA_API_KEY", "td-key");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the bars of a range", () => {
  const days = (candles: { time: number }[]) => [...new Set(candles.map((c) => iso(c.time).slice(0, 10)))];

  it("shows one trading day for 1D and five for 1W", async () => {
    twelveData();
    const chart = await load();
    const day = (await chart("1d")).body.candles;
    expect(days(day)).toEqual(["2026-12-03"]);
    expect(day).toHaveLength(78);
    expect(days((await chart("5d")).body.candles)).toEqual([
      "2026-11-27",
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ]);
  });

  it("reaches back as far as the button says", async () => {
    twelveData();
    const chart = await load();
    const first = async (range: string) => iso((await chart(range)).body.candles[0].time).slice(0, 10);
    expect(await first("1mo")).toBe("2026-11-03");
    expect(await first("6mo")).toBe("2026-06-04");
    expect(await first("1y")).toBe("2025-12-04");
  });
});

describe("the indicators", () => {
  it("say the same about today on 1M, 6M and 1Y", async () => {
    twelveData();
    const chart = await load();
    const today = [];
    for (const range of ["1mo", "6mo", "1y"]) {
      const { supertrend, macd } = (await chart(range)).body;
      today.push([supertrend.direction.at(-1), supertrend.value.at(-1), macd.hist.at(-1)]);
    }
    expect(today[0][0]).toBe(-1); // it fell, and nothing has turned it since
    expect(today[1]).toEqual(today[0]);
    expect(today[2]).toEqual(today[0]);
  });

  it("start with the first bar, also on the short ranges", async () => {
    twelveData();
    const chart = await load();
    for (const range of ["1d", "5d", "1mo", "6mo", "1y"]) {
      const { candles, supertrend, macd } = (await chart(range)).body;
      for (const line of [supertrend.value, supertrend.direction, macd.macd, macd.signal, macd.hist]) {
        expect(line, range).toHaveLength(candles.length);
        expect(line[0], range).not.toBeNull();
      }
    }
  });
});

describe("the 8 free calls a minute", () => {
  it("are spent once for 1M, 6M and 1Y together", async () => {
    twelveData();
    const chart = await load();
    for (const range of ["1mo", "6mo", "1y"]) await chart(range);
    expect(calls).toHaveLength(1);
  });

  it("when they are used up, the page gets a reason and a time, not the provider's text", async () => {
    twelveData({
      status: 429,
      message:
        "You have run out of API credits for the current minute. 9 API credits were used, with the current limit being 8. Wait for the next minute or consider switching to a higher tier plan at https://twelvedata.com/pricing",
    });
    const { res, body } = await (await load())("6mo");
    expect(res.status).toBe(503);
    expect(body).toEqual({ error: "busy", retryAfter: 42 }); // it was 20 seconds past the minute, plus 2 to be safe
    expect(res.headers.get("retry-after")).toBe("42");
    expect(res.headers.get("cache-control")).toBeNull();
  });
});

describe("other reasons for no chart", () => {
  it("the calls of the whole day are used up", async () => {
    twelveData({ status: 429, message: "You have run out of API credits for the day. 801 API credits were used." });
    const { res, body } = await (await load())("6mo");
    expect([res.status, body]).toEqual([503, { error: "used-up" }]);
  });

  it("the ticker is unknown: the CDN keeps that, so asking again costs nothing", async () => {
    twelveData({ status: 404, message: "**symbol** or **figi** parameter is missing or invalid." });
    const { res, body } = await (await load())("6mo", "NOPEX");
    expect([res.status, body]).toEqual([404, { error: "unknown" }]);
    expect(res.headers.get("cache-control")).toContain("s-maxage=3600");
  });

  it("the source is down", async () => {
    twelveData({ status: 500, message: "Internal Server Error" });
    const { res, body } = await (await load())("6mo");
    expect([res.status, body]).toEqual([503, { error: "down" }]);
  });
});
