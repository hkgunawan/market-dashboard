"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Quote } from "@/lib/yahoo";
import { askChart } from "@/lib/ask-chart";
import { askList } from "@/lib/ask-list";
import SiteFooter from "@/components/site-footer";
import TvLink from "@/components/tv-link";
import { loadWatchlist } from "@/lib/watchlist";

// One-glance synthesis of everything the dashboard tracks, per watchlist ticker:
// trend (Supertrend) + momentum (MACD) + whether insiders / famous funds are
// buying it. Reuses the existing /api endpoints — no new backend.

// A missing value is still loading. null means that the source gave no answer.
interface Row {
  symbol: string;
  label: string;
  price?: number | null;
  changePct?: number | null;
  trend?: 1 | -1 | null;
  momentum?: number | null; // last MACD histogram
  insiders?: boolean | null;
  funds?: boolean | null;
}

// "Nobody is buying" and "we couldn't find out" must not look the same.
const empty = (value: null | false | undefined): string =>
  value === undefined ? "…" : value === null ? "n/a" : "—";

const last = <T,>(arr: (T | null)[]): T | null => {
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i] as T;
  return null;
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}

function readLabel(r: Row): { text: string; cls: string } {
  if (r.trend == null) return { text: empty(r.trend), cls: "text-[#7d8590]" };
  if (r.momentum == null) return { text: empty(r.momentum), cls: "text-[#7d8590]" };
  const up = r.trend === 1 && r.momentum >= 0;
  const down = r.trend === -1 && r.momentum < 0;
  if (up) return { text: "Bullish", cls: "text-[#3fb950]" };
  if (down) return { text: "Bearish", cls: "text-[#f85149]" };
  return { text: "Mixed", cls: "text-[#d29922]" };
}

export default function Signals() {
  const [rows, setRows] = useState<Row[]>([]);

  // The table stands at once, and each source fills its own columns when it answers. The
  // fund filings take about 20 seconds the first time, so nothing else waits for them.
  useEffect(() => {
    let cancelled = false;
    const stop = new AbortController();
    const watch = loadWatchlist(); // the same list as on the home page
    const fill = (columns: (symbol: string) => Partial<Row>) => {
      if (!cancelled) setRows((prev) => prev.map((r) => ({ ...r, ...columns(r.symbol) })));
    };

    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setRows(watch.map((w) => ({ symbol: w.symbol, label: w.label ?? w.symbol })));

    const fillPrices = async () => {
      for await (const { group, answer } of askList<{ quotes: Quote[] }>("/api/quotes", watch.map((w) => w.symbol))) {
        if (cancelled) return; // the visitor left, and every ticker costs a call
        const quotes = new Map(answer?.quotes.map((q) => [q.symbol, q]));
        fill((s) => (group.includes(s) ? { price: quotes.get(s)?.price ?? null, changePct: quotes.get(s)?.changePct ?? null } : {}));
      }
    };
    fillPrices();

    for (const { symbol } of watch) {
      askChart(symbol, "6mo", "candles", { signal: stop.signal })
        .then((h) => ({ trend: last(h.supertrend.direction), momentum: last(h.macd.hist) }))
        .catch(() => ({ trend: null, momentum: null }))
        .then((columns) => fill((s) => (s === symbol ? columns : {})));
    }

    getJson<{ clusterBuys: { ticker: string }[]; bigBuys: { ticker: string }[] }>("/api/insider-buys")
      .then((d) => new Set([...d.clusterBuys, ...d.bigBuys].map((b) => b.ticker)))
      .catch(() => null)
      .then((bought) => fill((s) => ({ insiders: bought && bought.has(s) })));

    getJson<{ topAccumulated: { ticker: string | null; estDollarsAdded: number }[] }>("/api/smart-money")
      .then((d) => new Set(d.topAccumulated.filter((i) => i.estDollarsAdded > 0).map((i) => i.ticker)))
      .catch(() => null)
      .then((accumulated) => fill((s) => ({ funds: accumulated && accumulated.has(s) })));

    return () => {
      cancelled = true;
      stop.abort();
    };
  }, []);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <header className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-mono text-lg text-[#e6edf3]">
          <span className="text-[#3fb950]">$</span> signals
        </h1>
        <nav className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-[#8b949e]">
          <Link href="/" className="hover:text-[#e6edf3]">
            ← markets
          </Link>
          <Link href="/flips" className="text-[#3fb950] hover:text-[#e6edf3]">
            flips →
          </Link>
          <Link href="/insiders" className="text-[#58a6ff] hover:text-[#e6edf3]">
            insider-buys →
          </Link>
          <Link href="/smart-money" className="text-[#d29922] hover:text-[#e6edf3]">
            smart-money →
          </Link>
          <Link href="/earnings" className="text-[#a371f7] hover:text-[#e6edf3]">
            earnings →
          </Link>
        </nav>
      </header>

      <p className="mb-2 max-w-3xl font-mono text-xs leading-relaxed text-[#8b949e]">
        Your watchlist at a glance — trend (<span className="text-[#3fb950]">Supertrend</span>), momentum (
        <span className="text-[#a371f7]">MACD</span>), and whether company insiders or famous funds are buying it.
        Edit the watchlist on the <Link href="/" className="text-[#58a6ff] hover:underline">markets</Link> page.{" "}
        <span className="text-[#d29922]">A research overview, not a buy list. Not financial advice.</span>
      </p>
      <p className="mb-6 font-mono text-[11px] leading-relaxed text-[#7d8590]">
        Column key — <span className="text-[#8b949e]">Trend</span>: Supertrend up/down ·{" "}
        <span className="text-[#8b949e]">Momentum</span>: MACD histogram (＋ bullish / − bearish) ·{" "}
        <span className="text-[#8b949e]">Insiders</span>: appears on the insider-buys feed ·{" "}
        <span className="text-[#8b949e]">Funds</span>: accumulated by a tracked 13F fund ·{" "}
        <span className="text-[#8b949e]">Read</span>: trend + momentum combined
      </p>

      <section className="overflow-x-auto rounded-lg border border-[#30363d] bg-[#0d1117]">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-[#21262d] font-mono text-[11px] uppercase text-[#7d8590]">
              <th className="py-2 pl-3 pr-3">Ticker</th>
              <th className="py-2 pr-3 text-right">Price</th>
              <th className="py-2 pr-3 text-right">Chg</th>
              <th className="py-2 pr-3">Trend</th>
              <th className="py-2 pr-3">Momentum</th>
              <th className="py-2 pr-3">Insiders</th>
              <th className="py-2 pr-3">Funds</th>
              <th className="py-2 pr-3">Read</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const read = readLabel(r);
              return (
                <tr key={r.symbol} className="border-b border-[#161b22]">
                  <td className="py-2.5 pl-3 pr-3">
                    <Link href={`/?symbol=${encodeURIComponent(r.symbol)}`} className="font-mono text-sm text-[#58a6ff] hover:underline">
                      {r.symbol}
                    </Link>
                    <TvLink symbol={r.symbol} className="ml-1.5" />
                    <div className="font-mono text-[10px] text-[#7d8590]">{r.label}</div>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono text-xs text-[#e6edf3]">
                    {r.price != null ? `$${r.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : empty(r.price)}
                  </td>
                  <td
                    className={`py-2.5 pr-3 text-right font-mono text-xs ${
                      r.changePct == null ? "text-[#7d8590]" : r.changePct >= 0 ? "text-[#3fb950]" : "text-[#f85149]"
                    }`}
                  >
                    {r.changePct != null ? `${r.changePct >= 0 ? "+" : ""}${r.changePct.toFixed(2)}%` : empty(r.changePct)}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">
                    {r.trend == null ? (
                      <span className="text-[#7d8590]">{empty(r.trend)}</span>
                    ) : r.trend === 1 ? (
                      <span className="text-[#3fb950]">▲ up</span>
                    ) : (
                      <span className="text-[#f85149]">▼ down</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">
                    {r.momentum == null ? (
                      <span className="text-[#7d8590]">{empty(r.momentum)}</span>
                    ) : (
                      <span className={r.momentum >= 0 ? "text-[#3fb950]" : "text-[#f85149]"}>
                        {r.momentum >= 0 ? "＋" : "−"}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">
                    {r.insiders ? (
                      <span className="text-[#3fb950]">● buying</span>
                    ) : (
                      <span className="text-[#7d8590]">{empty(r.insiders)}</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">
                    {r.funds ? (
                      <span className="text-[#d29922]">● accum.</span>
                    ) : (
                      <span className="text-[#7d8590]">{empty(r.funds)}</span>
                    )}
                  </td>
                  <td className={`py-2.5 pr-3 font-mono text-xs font-semibold ${read.cls}`}>{read.text}</td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="py-16 text-center font-mono text-sm text-[#7d8590]">
                  loading watchlist…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <SiteFooter>synthesizes the chart indicators · insider-buys · smart-money · not financial advice</SiteFooter>
    </main>
  );
}
