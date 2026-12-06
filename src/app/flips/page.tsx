import Link from "next/link";
import signalsJson from "@/data/signals.json";
import { freshFlips, linkSymbol, summarizeBacktests, tradingViewUrl, type SignalsFile } from "@/lib/flips";
import { monthYear } from "@/lib/format";
import SiteFooter from "@/components/site-footer";
import FlipsTable from "./flips-table";

const data = signalsJson as SignalsFile;

export default function Flips() {
  const now = new Date(data.generatedAt);
  const { rows: fresh, total } = freshFlips(data.symbols, now);
  const summary = summarizeBacktests(data.symbols);

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-mono text-lg text-[#e6edf3]">flips</h1>
        <nav className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-[#8b949e]">
          <Link href="/" className="hover:text-[#e6edf3]">← markets</Link>
          <Link href="/signals" className="text-[#3fb950] hover:text-[#e6edf3]">signals →</Link>
          <Link href="/insiders" className="text-[#58a6ff] hover:text-[#e6edf3]">insider-buys →</Link>
          <Link href="/smart-money" className="text-[#d29922] hover:text-[#e6edf3]">smart-money →</Link>
          <Link href="/earnings" className="text-[#a371f7] hover:text-[#e6edf3]">earnings →</Link>
        </nav>
      </header>

      <p className="mb-4 max-w-3xl font-mono text-xs leading-relaxed text-[#8b949e]">
        Which large caps, the S&amp;P&nbsp;500 and Nasdaq&nbsp;100 funds (SPY, QQQ), gold (GLD, PAXG),
        silver (SLV) and crypto recently changed <span className="text-[#3fb950]">Supertrend</span>{" "}
        direction, and whether the weekly timeframe agrees. Scanned once a day, using finished
        trading days only. <span className="text-[#d29922]">Indicator output, not financial advice.</span>
      </p>

      {summary.tested > 0 && (
        <section className="mb-6 max-w-3xl rounded-lg border border-[#30363d] bg-[#0d1117] p-3 font-mono text-xs leading-relaxed text-[#8b949e]">
          <p>
            <span className="text-[#e6edf3]">Did the flips work?</span> Trading the daily flips since{" "}
            {monthYear(summary.since!)} (or a symbol&apos;s first trading day) made more than buying
            and holding on <span className="text-[#e6edf3]">{summary.flipsBetter} of {summary.tested}</span>{" "}
            symbols, and had a smaller worst drop on{" "}
            <span className="text-[#e6edf3]">{summary.smallerDrop}</span>.
          </p>
          <p className="mt-1 text-[#7d8590]">
            Bought at the next open after the trend turned up, sold at the next open after it turned
            down, 0.1% cost each way. Today&apos;s list only has the companies that survived, which
            flatters holding. Past data, not a forecast.
          </p>
        </section>
      )}

      <h2 className="mb-2 font-mono text-sm text-[#e6edf3]">
        changed direction in the last 7 days
        {total > fresh.length && (
          <span className="ml-2 text-xs text-[#7d8590]">showing {fresh.length} of {total}</span>
        )}
      </h2>

      {fresh.length === 0 ? (
        <p className="mb-8 font-mono text-xs text-[#7d8590]">Nothing flipped in the last 7 days.</p>
      ) : (
        <ul className="mb-8 space-y-1 font-mono text-xs">
          {fresh.map((r) => (
            <li key={r.symbol} className="flex flex-wrap items-baseline gap-x-3 border-b border-[#21262d] py-1.5">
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
              <span className="text-[#7d8590]">{r.name}</span>
              <span className={r.daily.trend === 1 ? "text-[#3fb950]" : "text-[#f85149]"}>
                daily turned {r.daily.trend === 1 ? "up" : "down"}
              </span>
              <span className="text-[#7d8590]">on {r.daily.flippedAt}</span>
              <span className="text-[#8b949e]">
                weekly {r.weekly.trend === r.daily.trend ? "agrees" : "does not agree"}
              </span>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-2 font-mono text-sm text-[#e6edf3]">full board</h2>
      <FlipsTable rows={data.symbols} now={now.getTime()} />

      <SiteFooter>
        Supertrend(10, 3) and MACD(12, 26, 9) on daily and weekly bars · gold is the GLD ETF and
        the PAXG token, silver the SLV ETF, not spot · dates in UTC · generated{" "}
        {data.generatedAt.slice(0, 16)}Z · indicator output, not investment advice
      </SiteFooter>
    </main>
  );
}
