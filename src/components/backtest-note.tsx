"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Backtest } from "@/lib/backtest";
import { dollars, monthYear, percent } from "@/lib/format";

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
  const m = bt.monthly; // missing until the first scan that writes it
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
        {m && (
          <>
            <span className="text-[#7d8590]">$100/month</span>
            <span>
              <span className={num}>{dollars(m.putIn)}</span> put in · worth <span className={num}>{dollars(m.worth)}</span> ·{" "}
              <span className={num}>{percent(m.perYear)}</span> a year ·{" "}
              {m.worstVsPutIn < 0 ? (
                <>
                  at worst <span className={num}>{percent(-m.worstVsPutIn, 0)}</span> below the money put in{" "}
                  <span className="whitespace-nowrap">({monthYear(m.worstOn)})</span>
                </>
              ) : (
                "never below the money put in"
              )}
            </span>
          </>
        )}
      </div>
      <p className="mt-1 text-[#7d8590]">
        Bought at the next open after the daily trend turned up, sold at the next open after it turned down, 0.1%
        cost each way.
        {m &&
          " $100/month buys at the first open of every month and never sells. Its % a year counts each $100 from the day it went in, a different measure from holding's."}{" "}
        The scan only has symbols that are still around, which flatters holding{m ? " and the monthly buys" : ""}. Past
        data, not a forecast.
      </p>
    </section>
  );
}
