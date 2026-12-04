import { describe, it, expect, vi, afterEach } from "vitest";
import { askChart, NoChart } from "./ask-chart";

const chart = { candles: [], supertrend: { value: [], direction: [] }, macd: { macd: [], signal: [], hist: [] } };
const busy = () => new Response(JSON.stringify({ error: "busy", retryAfter: 42 }), { status: 503 });
const fine = () => new Response(JSON.stringify(chart));

// answers one after the other; the last one stays
const server = (...answers: (() => Response)[]) => {
  const ask = vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0])());
  vi.stubGlobal("fetch", ask);
  return ask;
};

const waits: number[] = [];
const sleep = async (ms: number) => void waits.push(ms);

afterEach(() => {
  waits.length = 0;
  vi.unstubAllGlobals();
});

describe("askChart", () => {
  it("waits for the next minute when the free calls are used up, and tells the page", async () => {
    const ask = server(busy, fine);
    const onWait = vi.fn();
    expect(await askChart("AAPL", "6mo", "ha", { onWait, sleep })).toEqual(chart);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(onWait).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([42_000]);
  });

  it("gives up after three tries, because a refused call counts too", async () => {
    const ask = server(busy);
    await expect(askChart("AAPL", "6mo", "ha", { sleep })).rejects.toThrow("down");
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("doesn't ask again when waiting wouldn't help", async () => {
    for (const reason of ["unknown", "used-up", "down"]) {
      const ask = server(() => new Response(JSON.stringify({ error: reason }), { status: 503 }));
      await expect(askChart("AAPL", "6mo", "ha", { sleep })).rejects.toThrow(new NoChart(reason as "down"));
      expect(ask).toHaveBeenCalledTimes(1);
    }
  });

  it("calls an answer that it can't read a failure", async () => {
    server(() => new Response("<html>504</html>", { status: 504 }));
    await expect(askChart("AAPL", "6mo", "ha", { sleep })).rejects.toThrow(new NoChart("down"));
  });

  it("stops when the visitor has already clicked something else", async () => {
    const stop = new AbortController();
    const ask = server(busy, fine);
    const gone = askChart("AAPL", "6mo", "ha", { signal: stop.signal, sleep: async () => stop.abort() });
    await expect(gone).rejects.toThrow();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("asks for the chart of the ticker, range and type", async () => {
    const ask = server(fine);
    await askChart("BRK/B", "1mo", "candles");
    expect(ask).toHaveBeenCalledWith("/api/history?symbol=BRK%2FB&range=1mo&type=candles", { signal: undefined });
  });
});
