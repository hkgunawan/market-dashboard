"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { Quote, Range } from "@/lib/yahoo";
import type { CompanyProfile } from "@/lib/finnhub";
import type { TdReason } from "@/lib/twelvedata";
import BacktestNote from "@/components/backtest-note";
import PositionSizeBox from "@/components/position-size-box";
import QuoteCard from "@/components/quote-card";
import SiteFooter from "@/components/site-footer";
import TvLink from "@/components/tv-link";
import { useChart } from "@/components/use-chart";
import { barSizeLabel } from "@/lib/position-size";
import { isValidSymbol } from "@/lib/symbols";
import { DEFAULT_WATCHLIST, STORAGE_KEY, canRemove, loadWatchlist, type WatchItem } from "@/lib/watchlist";

// lightweight-charts is the heaviest dependency and only renders client-side —
// defer it out of the initial bundle so first paint (watchlist) is fast.
const PriceChart = dynamic(() => import("@/components/price-chart"), {
  ssr: false,
  loading: () => <div className="h-[500px] animate-pulse rounded bg-[#161b22]" />,
});

const RANGES: { value: Range; label: string }[] = [
  { value: "1d", label: "1D" },
  { value: "5d", label: "1W" },
  { value: "1mo", label: "1M" },
  { value: "6mo", label: "6M" },
  { value: "1y", label: "1Y" },
  { value: "5y", label: "5Y" },
];

const NO_CHART: Record<TdReason, string> = {
  busy: "The free chart data allows 8 charts a minute, and this minute is used up. The chart loads by itself in less than a minute.",
  "used-up": "The free chart data for today is used up. It starts again at 00:00 UTC.",
  unknown: "The free data sources have no chart for this ticker.",
  down: "The chart data doesn't answer at the moment. Please try again in a few minutes.",
};

export default function Dashboard() {
  const [watchlist, setWatchlist] = useState<WatchItem[]>(DEFAULT_WATCHLIST);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [selected, setSelected] = useState("PAXG-USD");
  const [range, setRange] = useState<Range>("6mo");
  const [candleType, setCandleType] = useState<"candles" | "ha">("ha");
  const [showBuild, setShowBuild] = useState(false);
  const [profile, setProfile] = useState<CompanyProfile | null>(null);
  const { chart, problem } = useChart(selected, range, candleType);
  const [newTicker, setNewTicker] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  // localStorage and the URL are client-only, so hydrate after mount (SSR renders the defaults first).
  // Honors a ?symbol= deep-link, e.g. a ticker clicked on the insider-buys page.
  useEffect(() => {
    let items = loadWatchlist();
    const rawParam = new URLSearchParams(window.location.search).get("symbol")?.trim().toUpperCase();
    const param = rawParam && isValidSymbol(rawParam) ? rawParam : undefined;
    if (param && !items.some((w) => w.symbol === param)) items = [...items, { symbol: param }];

    /* eslint-disable react-hooks/set-state-in-effect */
    setWatchlist(items);
    if (param) setSelected(param);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const persist = useCallback((items: WatchItem[]) => {
    setWatchlist(items);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  }, []);

  const symbols = useMemo(() => watchlist.map((w) => w.symbol), [watchlist]);
  const symbolsKey = symbols.join(",");

  // quotes: load + refresh every 60s
  useEffect(() => {
    if (!symbolsKey) return;
    let cancelled = false;
    let lastLoadedAt = 0;
    const load = async () => {
      // A tab left open in the background used to poll forever — the single
      // biggest source of upstream quota burn, spent on quotes nobody is
      // looking at. Skip while hidden; refresh on the way back.
      if (document.hidden) return;
      // …but only if the data is actually stale. Without this, alt-tabbing ten
      // times in a minute fires ten requests where the old code fired one, which
      // would make this "optimisation" a regression.
      if (Date.now() - lastLoadedAt < 60_000) return;
      lastLoadedAt = Date.now();
      try {
        const res = await fetch(`/api/quotes?symbols=${encodeURIComponent(symbolsKey)}`);
        if (!res.ok || cancelled) return;
        const data: { quotes: Quote[]; failed: string[] } = await res.json();
        if (cancelled) return;
        setQuotes((prev) => {
          const next = { ...prev };
          for (const q of data.quotes) next[q.symbol] = q;
          return next;
        });
        setUnavailable(data.failed ?? []);
      } catch {
        // Offline, or waking from sleep before the network is back. Keep showing
        // the last known quotes and let the next tick retry — an unhandled
        // rejection here would surface as a dev error overlay for nothing.
        lastLoadedAt = 0; // allow an immediate retry rather than waiting out the window
      }
    };
    load();
    const id = setInterval(load, 60_000);
    const onVisibility = () => {
      if (!document.hidden) load(); // catch up immediately rather than waiting out the interval
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [symbolsKey]);

  // fundamentals snapshot for the selected symbol (equities only; crypto → null)
  useEffect(() => {
    let cancelled = false;
    /* eslint-disable-next-line react-hooks/set-state-in-effect */
    setProfile(null);
    fetch(`/api/profile?symbol=${encodeURIComponent(selected)}`)
      .then((res) => res.json())
      .then((data: { profile?: CompanyProfile | null }) => !cancelled && setProfile(data.profile ?? null))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const addTicker = async () => {
    const symbol = newTicker.trim().toUpperCase();
    if (!symbol) return;
    setAddError(null);
    if (!isValidSymbol(symbol)) {
      setAddError("that doesn't look like a ticker — try AAPL or ETH-USD");
      return;
    }
    if (watchlist.some((w) => w.symbol === symbol)) {
      setAddError("already on the watchlist");
      return;
    }
    const res = await fetch(`/api/quotes?symbols=${encodeURIComponent(symbol)}`);
    const data: { quotes: Quote[] } = await res.json();
    if (!res.ok || data.quotes.length === 0) {
      setAddError(`no current price found for "${symbol}" — try a US ticker like AAPL, or crypto like ETH-USD`);
      return;
    }
    persist([...watchlist, { symbol }]);
    setNewTicker("");
  };

  const removeTicker = (symbol: string) => {
    const next = watchlist.filter((w) => w.symbol !== symbol);
    persist(next);
    if (selected === symbol && next.length > 0) setSelected(next[0].symbol);
  };

  const selectedLabel = watchlist.find((w) => w.symbol === selected)?.label ?? selected;
  const lastTrend = chart?.supertrend.direction.filter((v): v is 1 | -1 => v != null).at(-1);
  const lastHist = chart?.macd.hist.filter((v): v is number => v != null).at(-1);
  // the Supertrend line where the chart ends: the stop of the "how many?" box
  const lastLine = chart?.supertrend.value.filter((v): v is number => v != null).at(-1) ?? null;
  const barSize = chart ? barSizeLabel(chart.candles.map((c) => c.time)) : null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <header className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-mono text-lg text-[#e6edf3]">
          <span className="text-[#3fb950]">$</span> market-dashboard
        </h1>
        <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-[#8b949e]">
          <Link href="/signals" className="text-[#3fb950] hover:text-[#e6edf3]">
            signals →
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
          <Link href="/flips" className="text-[#f85149] hover:text-[#e6edf3]">
            flips →
          </Link>
          <span>refresh 60s</span>
        </nav>
      </header>

      <p className="-mt-4 mb-5 font-mono text-xs leading-relaxed text-[#8b949e]">
        Watchlist and charts with Supertrend and MACD, SEC insider buys and fund filings, and{" "}
        <Link href="/insiders" className="text-[#58a6ff] hover:underline">
          a daily AI brief that code has to approve&nbsp;→
        </Link>
      </p>

      <div className="-mt-3 mb-5">
        <button
          onClick={() => setShowBuild((s) => !s)}
          className="font-mono text-xs text-[#8b949e] hover:text-[#e6edf3]"
          aria-expanded={showBuild}
        >
          {showBuild ? "hide" : "how it's built"} ▾
        </button>
        {showBuild && (
          <section className="mt-3 rounded-lg border border-[#30363d] bg-[#0d1117] p-4 font-mono text-xs leading-relaxed text-[#8b949e]">
            <p className="mb-2 text-[#e6edf3]">How it&apos;s built</p>
            <ul className="space-y-1.5">
              <li>
                <span className="text-[#f85149]">An LLM that has to prove its numbers.</span> Once a day Google&nbsp;Gemini
                writes a short brief about the insider buys. Plain code then compares every ticker and dollar figure with
                the filings. If something is wrong, the job tries again. If nothing passes, the last good brief stays up. The
                evals are in the repo.
              </li>
              <li>
                <span className="text-[#3fb950]">Live data, resilient by design.</span> The watchlist takes stock prices
                from Finnhub and crypto from Binance. Twelve&nbsp;Data is the second source and draws the stock charts. Saved
                prices and charts have a hard limit on age, and a price older than a week counts as missing. Table prices are
                fetched a few at a time, and gaps are asked for again when the free limit resets.
              </li>
              <li>
                <span className="text-[#58a6ff]">Indicators are faithful community ports.</span> Supertrend
                (Kıvanç&nbsp;Özbilgiç) and the Ultimate&nbsp;MACD (Chris&nbsp;Moody) are reimplemented from their
                TradingView Pine scripts as pure, unit-tested functions, plus a Heikin&nbsp;Ashi transform — all computed
                server-side and drawn with lightweight-charts v5 panes.
              </li>
              <li>
                <span className="text-[#d29922]">Real regulatory data.</span> Insider buys are parsed from SEC Form 4
                (via openinsider), and &ldquo;smart money&rdquo; from SEC&nbsp;EDGAR 13F filings, always with the same two
                quarters for every fund. Company CUSIPs resolve to tickers via OpenFIGI, with a Finnhub name-search
                fallback for the ones it misses.
              </li>
              <li>
                <span className="text-[#a371f7]">Stack.</span> Next.js&nbsp;16 (App Router) · React&nbsp;19 ·
                TypeScript · Tailwind&nbsp;v4 · Vitest. Fully typed, tested, and deployed on Vercel with auto-deploy from
                GitHub. Free-tier only.
              </li>
            </ul>
            <p className="mt-3 text-[#7d8590]">
              Source:{" "}
              <a
                href="https://github.com/hkgunawan/market-dashboard"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#58a6ff] hover:underline"
              >
                github.com/hkgunawan/market-dashboard
              </a>
            </p>
          </section>
        )}
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {watchlist.map((item) => {
          const q = quotes[item.symbol];
          return q ? (
            <QuoteCard
              key={item.symbol}
              quote={q}
              label={item.label ?? item.symbol}
              selected={selected === item.symbol}
              onSelect={() => setSelected(item.symbol)}
              onRemove={canRemove(item.symbol) ? () => removeTicker(item.symbol) : undefined}
            />
          ) : unavailable.includes(item.symbol) ? (
            <div key={item.symbol} className="rounded-lg border border-[#30363d] bg-[#0d1117] p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-xs text-[#8b949e]">{item.label ?? item.symbol}</span>
                {canRemove(item.symbol) && (
                  <button
                    onClick={() => removeTicker(item.symbol)}
                    className="text-xs text-[#8b949e] hover:text-[#f85149]"
                    aria-label={`Remove ${item.symbol}`}
                  >
                    ✕
                  </button>
                )}
              </div>
              <p className="mt-2 font-mono text-xs text-[#d29922]">no current price from the free sources</p>
              <TvLink symbol={item.symbol} label="TradingView ↗" />
            </div>
          ) : (
            <div key={item.symbol} className="animate-pulse rounded-lg border border-[#30363d] bg-[#0d1117] p-4">
              <div className="h-3 w-16 rounded bg-[#21262d]" />
              <div className="mt-2 h-6 w-24 rounded bg-[#21262d]" />
              <div className="mt-1 h-4 w-20 rounded bg-[#21262d]" />
            </div>
          );
        })}
        <div className="flex flex-col justify-center rounded-lg border border-dashed border-[#30363d] p-4">
          <div className="flex gap-2">
            <input
              value={newTicker}
              onChange={(e) => setNewTicker(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addTicker()}
              placeholder="AAPL, ETH-USD…"
              className="w-full min-w-0 rounded border border-[#30363d] bg-transparent px-2 py-1 font-mono text-sm text-[#e6edf3] placeholder-[#484f58] outline-none focus:border-emerald-500/60"
            />
            <button
              onClick={addTicker}
              className="rounded border border-[#30363d] px-2 font-mono text-sm text-[#8b949e] hover:border-emerald-500/60 hover:text-[#3fb950]"
            >
              +
            </button>
          </div>
          {addError && <p className="mt-1 font-mono text-xs text-[#f85149]">{addError}</p>}
        </div>
      </section>

      <section className="mt-6 rounded-lg border border-[#30363d] bg-[#0d1117] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono text-sm text-[#e6edf3]">
            {selectedLabel} <span className="text-[#8b949e]">({selected})</span>
            <TvLink symbol={selected} label="TradingView ↗" className="ml-2" />
            {lastTrend != null && (
              <span className="ml-3 text-[#8b949e]">
                Supertrend:{" "}
                <span className={lastTrend === 1 ? "text-[#3fb950]" : "text-[#f85149]"}>
                  {lastTrend === 1 ? "▲ up" : "▼ down"}
                </span>
              </span>
            )}
            {lastHist != null && (
              <span className="ml-3 text-[#8b949e]">
                MACD hist:{" "}
                <span className={lastHist >= 0 ? "text-[#3fb950]" : "text-[#f85149]"}>
                  {lastHist >= 0 ? "+" : ""}
                  {lastHist.toFixed(2)}
                </span>
              </span>
            )}
            <span className="ml-3 text-xs text-[#7d8590]">Supertrend(10,3) · Ultimate MACD(12,26,9)</span>
            {candleType === "ha" && (
              <span
                className="ml-3 text-xs text-[#d29922]"
                title="Heikin Ashi candles are smoothed averages — the plotted close differs from the live price in the card above"
              >
                · HA (smoothed prices)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex gap-1 rounded border border-[#30363d] p-0.5">
              {([
                ["ha", "Heikin Ashi"],
                ["candles", "Candles"],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setCandleType(val)}
                  title={val === "ha" ? "Heikin Ashi (smoothed) — indicators recompute on HA" : "Standard candles"}
                  className={`rounded px-2 py-1 font-mono text-xs ${
                    candleType === val ? "bg-[#21262d] text-[#e6edf3]" : "text-[#8b949e] hover:text-[#e6edf3]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex gap-1">
              {RANGES.map((r) => (
                <button
                  key={r.value}
                  onClick={() => setRange(r.value)}
                  className={`rounded px-2 py-1 font-mono text-xs ${
                    range === r.value ? "bg-[#21262d] text-[#e6edf3]" : "text-[#8b949e] hover:text-[#e6edf3]"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        {profile && <CompanySnapshot p={profile} />}
        {problem ? (
          // as high as the chart, so nothing jumps when it comes
          <div className="flex h-[500px] flex-col items-center justify-center px-4 text-center font-mono text-sm leading-relaxed">
            <p className="max-w-md text-[#d29922]">{NO_CHART[problem]}</p>
            <p className="mt-3 text-xs">
              <TvLink symbol={selected} label={`open ${selected} on TradingView ↗`} className="!text-[#58a6ff] hover:underline" />
            </p>
          </div>
        ) : chart ? (
          <PriceChart candles={chart.candles} supertrend={chart.supertrend} macd={chart.macd} />
        ) : (
          <div className="h-[500px] animate-pulse rounded bg-[#161b22]" />
        )}
        <BacktestNote symbol={selected} type={candleType} />
        {chart && !problem && (
          <PositionSizeBox
            symbol={selected}
            price={quotes[selected]?.price ?? null}
            stop={lastLine}
            bars={barSize}
            heikinAshi={candleType === "ha"}
          />
        )}
      </section>

      <SiteFooter>unofficial market data (Binance · Finnhub · Twelve Data) · for personal use · not financial advice</SiteFooter>
    </main>
  );
}

function fmtCap(millions: number): string {
  if (millions >= 1_000_000) return `$${(millions / 1_000_000).toFixed(2)}T`;
  if (millions >= 1_000) return `$${(millions / 1_000).toFixed(1)}B`;
  return `$${Math.round(millions)}M`;
}

function CompanySnapshot({ p }: { p: CompanyProfile }) {
  const stat = (label: string, value: string) => (
    <span className="whitespace-nowrap">
      <span className="text-[#7d8590]">{label} </span>
      <span className="text-[#e6edf3]">{value}</span>
    </span>
  );
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[#21262d] pb-3 font-mono text-xs text-[#8b949e]">
      <span className="text-[#e6edf3]">{p.name}</span>
      {p.industry && <span className="rounded border border-[#21262d] px-1.5 py-0.5 text-[10px] text-[#8b949e]">{p.industry}</span>}
      {p.marketCap != null && stat("mkt cap", fmtCap(p.marketCap))}
      {p.peTTM != null && stat("P/E", p.peTTM.toFixed(1))}
      {p.eps != null && stat("EPS", `$${p.eps.toFixed(2)}`)}
      {p.low52 != null && p.high52 != null && stat("52w", `$${p.low52.toFixed(0)}–$${p.high52.toFixed(0)}`)}
      {p.divYield != null && p.divYield > 0 && stat("div", `${p.divYield.toFixed(2)}%`)}
      {p.weburl && (
        <a href={p.weburl} target="_blank" rel="noopener noreferrer" className="text-[#58a6ff] hover:underline">
          site ↗
        </a>
      )}
    </div>
  );
}
