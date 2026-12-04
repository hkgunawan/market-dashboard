"use client";

import { useEffect, useState } from "react";
import { askChart, NoChart } from "@/lib/ask-chart";
import type { ChartData } from "@/lib/chart-data";
import type { TdReason } from "@/lib/twelvedata";
import type { Range } from "@/lib/yahoo";

interface State {
  of: string; // which chart this belongs to
  chart?: ChartData;
  problem?: TdReason;
}

// The chart of one ticker. Both are missing while it loads, and "busy" means that it will
// load by itself in a moment.
export function useChart(symbol: string, range: Range, type: "candles" | "ha"): Omit<State, "of"> {
  const of = `${symbol} ${range} ${type}`;
  const [state, setState] = useState<State>({ of });

  useEffect(() => {
    const stop = new AbortController();
    const show = (result: Omit<State, "of">) => {
      if (!stop.signal.aborted) setState({ of: `${symbol} ${range} ${type}`, ...result });
    };
    askChart(symbol, range, type, { signal: stop.signal, onWait: () => show({ problem: "busy" }) })
      .then((chart) => show({ chart }))
      .catch((e) => show({ problem: e instanceof NoChart ? e.reason : "down" }));
    return () => stop.abort();
  }, [symbol, range, type]);

  // the answer for the chart before this one doesn't count
  return state.of === of ? { chart: state.chart, problem: state.problem } : {};
}
