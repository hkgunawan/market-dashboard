// Runs in the browser: asks our own API for a chart. The free plan for stock charts allows 8
// calls a minute, and a visitor who clicks quickly uses them up. Then it waits for the next
// minute and asks again.

import type { ChartData } from "./chart-data";
import type { TdReason } from "./twelvedata";
import type { Range } from "./yahoo";

export class NoChart extends Error {
  constructor(readonly reason: TdReason) {
    super(reason);
  }
}

const TRIES = 3; // not more, because a refused call counts too

interface Options {
  signal?: AbortSignal;
  onWait?: () => void;
  sleep?: (ms: number) => Promise<void>;
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function askChart(
  symbol: string,
  range: Range,
  type: "candles" | "ha",
  { signal, onWait, sleep = pause }: Options = {}
): Promise<ChartData> {
  const url = `/api/history?symbol=${encodeURIComponent(symbol)}&range=${range}&type=${type}`;
  for (let i = 1; ; i++) {
    signal?.throwIfAborted();
    const res = await fetch(url, { signal });
    const answer = await res.json().catch(() => ({ error: "down" }));
    if (res.ok) return answer;
    if (answer.error !== "busy") throw new NoChart(answer.error);
    if (i === TRIES) throw new NoChart("down");
    onWait?.();
    await sleep(answer.retryAfter * 1000);
  }
}
