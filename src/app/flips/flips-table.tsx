"use client";

import Link from "next/link";
import { useTableSort, SortTh } from "@/components/sortable";
import { utcDate } from "@/lib/bars";
import { daysBetween } from "@/lib/days";
import { linkSymbol, tradingViewUrl, type SymbolSignal } from "@/lib/flips";
import { percent } from "@/lib/format";

const trendLabel = (t: 1 | -1 | null) =>
  t === 1 ? <span className="text-[#3fb950]">up</span>
  : t === -1 ? <span className="text-[#f85149]">down</span>
  : <span className="text-[#7d8590]">—</span>;

const daysSince = (iso: string | null, now: number) => (iso == null ? null : daysBetween(iso, utcDate(new Date(now))));

export default function FlipsTable({ rows, now }: { rows: SymbolSignal[]; now: number }) {
  const { sorted, sort, toggle } = useTableSort<SymbolSignal>(
    rows,
    {
      symbol: (r) => r.symbol,
      close: (r) => r.close,
      daily: (r) => r.daily.trend,
      weekly: (r) => r.weekly.trend,
      momentum: (r) => r.daily.macdHist,
      alignment: (r) => r.alignment,
      since: (r) => daysSince(r.daily.flippedAt, now),
      flipsYear: (r) => r.backtest?.candles.perYear ?? null,
      holdYear: (r) => r.backtest?.hold.perYear ?? null,
      drop: (r) => r.backtest?.candles.worstDrop ?? null,
    },
    { key: "since", dir: "asc" }
  );
  const tested = rows.some((r) => r.backtest);

  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${tested ? "min-w-[980px]" : "min-w-[720px]"} border-collapse font-mono text-xs`}>
        <thead className="border-b border-[#30363d] text-[10px] uppercase tracking-wide text-[#7d8590]">
          <tr>
            <SortTh label="symbol" sortKey="symbol" sort={sort} onSort={toggle} className="py-2 text-left" />
            <SortTh label="close" sortKey="close" sort={sort} onSort={toggle} className="py-2 text-right" />
            <SortTh label="daily" sortKey="daily" sort={sort} onSort={toggle} className="py-2 text-right" />
            <SortTh label="weekly" sortKey="weekly" sort={sort} onSort={toggle} className="py-2 text-right" />
            <SortTh label="momentum" sortKey="momentum" sort={sort} onSort={toggle} className="py-2 text-right" title="MACD histogram" />
            <SortTh label="alignment" sortKey="alignment" sort={sort} onSort={toggle} className="py-2 text-right" />
            <SortTh label="days since flip" sortKey="since" sort={sort} onSort={toggle} className="py-2 text-right" />
            {tested && (
              <>
                <SortTh label="flips / yr" sortKey="flipsYear" sort={sort} onSort={toggle} className="py-2 pl-3 text-right" title="Trading the daily flips since the start of the history: % a year" />
                <SortTh label="hold / yr" sortKey="holdYear" sort={sort} onSort={toggle} className="py-2 text-right" title="Buying once and holding, same days: % a year" />
                <SortTh label="worst drop" sortKey="drop" sort={sort} onSort={toggle} className="py-2 text-right" title="The worst fall from a high: flips / holding" />
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.symbol} className="border-b border-[#21262d] hover:bg-[#161b22]">
              <td className="py-1.5">
                <Link href={`/?symbol=${encodeURIComponent(linkSymbol(r.symbol))}`} className="text-[#58a6ff] hover:underline">
                  {r.symbol}
                </Link>
                <a
                  href={tradingViewUrl(r.symbol)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`${r.symbol} on TradingView`}
                  className="ml-1 text-[#7d8590] hover:text-[#e6edf3]"
                >
                  tv&#8599;
                </a>
                <span className="ml-2 text-[#7d8590]">{r.name}</span>
              </td>
              <td className="py-1.5 text-right text-[#e6edf3]">
                {r.close.toFixed(2)}
                <span className="ml-2 text-[#7d8590]">{r.asOf}</span>
              </td>
              <td className="py-1.5 text-right">{trendLabel(r.daily.trend)}</td>
              <td className="py-1.5 text-right">{trendLabel(r.weekly.trend)}</td>
              <td className="py-1.5 text-right text-[#8b949e]">
                {r.daily.macdHist == null ? "—" : r.daily.macdHist.toFixed(2)}
              </td>
              <td className="py-1.5 text-right text-[#8b949e]">{r.alignment}</td>
              <td className="py-1.5 text-right text-[#8b949e]">{daysSince(r.daily.flippedAt, now) ?? "—"}</td>
              {tested &&
                (r.backtest ? (
                  <>
                    <td className="py-1.5 pl-3 text-right text-[#e6edf3]" title={`${r.backtest.candles.trades} trades since ${r.backtest.candles.from}`}>
                      {percent(r.backtest.candles.perYear)}
                    </td>
                    <td className="py-1.5 text-right text-[#8b949e]">{percent(r.backtest.hold.perYear)}</td>
                    <td className="py-1.5 text-right text-[#8b949e]">
                      {percent(r.backtest.candles.worstDrop, 0)} / {percent(r.backtest.hold.worstDrop, 0)}
                    </td>
                  </>
                ) : (
                  <td colSpan={3} className="py-1.5 text-right text-[#7d8590]" title="Less than about two years of history">
                    too new to test
                  </td>
                ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
