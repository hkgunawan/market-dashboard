"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Backtest } from "@/lib/backtest";
import { monthYear, percent } from "@/lib/format";

interface Answer {
  backtest: Backtest | null;
  /** How many symbols the nightly scan covers. */
  covered: number;
  /** false until the first scan that writes backtests. */
  ready: boolean;
}

// What trading the daily flips did on this symbol, for the candle type on the chart. It comes from
// the nightly scan, so it costs no data call.
export default function BacktestNote({ symbol, type }: { symbol: string; type: "candles" | "ha" }) {
  const [answer, setAnswer] = useState<{ of: string; data: Answer } | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/backtest?symbol=${encodeURIComponent(symbol)}`, { signal: stop.signal })
      .then((res) => (res.ok ? (res.json() as Promise<Answer>) : null))
      .then((data) => data && setAnswer({ of: symbol, data }))
      .catch(() => {}); // the line is extra: without an answer it stays away
    return () => stop.abort();
  }, [symbol]);

  if (!answer || answer.of !== symbol || !answer.data.ready) return null;
  const bt = answer.data.backtest;
  if (!bt) {
    return (
      <p className="mt-3 font-mono text-xs text-[#7d8590]">
        No backtest for {symbol}: the nightly scan covers the {answer.data.covered} symbols on the{" "}
        <Link href="/flips" className="text-[#58a6ff] hover:underline">
          Flips board
        </Link>
        .
      </p>
    );
  }

  const flips = type === "ha" ? bt.ha : bt.candles;
  const num = "text-[#e6edf3]";
  return (
    <section className="mt-3 border-t border-[#21262d] pt-3 font-mono text-xs leading-relaxed text-[#8b949e]">
      <p className="mb-1">
        <span className="text-[#e6edf3]">Backtest</span> · daily Supertrend flips on {symbol} since{" "}
        {monthYear(flips.from)}
        {type === "ha" ? " (Heikin Ashi candles, traded at real prices)" : ""}
      </p>
      <div className="grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-0.5">
        <span className="text-[#7d8590]">flips</span>
        <span>
          <span className={num}>{flips.trades}</span> trades · <span className={num}>{percent(flips.winRate, 0)}</span> won ·{" "}
          <span className={num}>{percent(flips.perYear)}</span> a year · worst drop{" "}
          <span className={num}>{percent(flips.worstDrop, 0)}</span> · up to{" "}
          <span className={num}>{flips.longestLosingStreak}</span> losses in a row
        </span>
        <span className="text-[#7d8590]">holding</span>
        <span>
          <span className={num}>{percent(bt.hold.perYear)}</span> a year · worst drop{" "}
          <span className={num}>{percent(bt.hold.worstDrop, 0)}</span>
        </span>
      </div>
      <p className="mt-1 text-[#7d8590]">
        Bought at the next open after the daily trend turned up, sold at the next open after it turned down, 0.1%
        cost each way. The scan only has symbols that are still around, which flatters holding. Past data, not a
        forecast.
      </p>
    </section>
  );
}
