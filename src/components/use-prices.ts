"use client";

import { useEffect, useState } from "react";

// Finnhub's free plan allows 60 calls a minute, and one table can need more than 40. So a
// visitor who opens two tables in a row can get some rows without a price. Those are asked
// for again when the minute is over.
const ASK_AGAIN_MS = [60_000, 60_000];

interface PricesResponse {
  quotes?: { symbol: string; price: number }[];
  failed?: string[];
}

// Current prices for the rows of a table, by ticker. A table is still useful without them,
// so a failure only leaves a dash.
export function usePrices(tickers: string[]): Record<string, number> {
  const key = [...new Set(tickers)].join(",");
  const [prices, setPrices] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async (symbols: string, attempt: number) => {
      let failed: string[] = symbols.split(",");
      try {
        const res = await fetch(`/api/prices?symbols=${encodeURIComponent(symbols)}`);
        const data: PricesResponse = await res.json();
        if (cancelled) return;
        const found = Object.fromEntries((data.quotes ?? []).map((q) => [q.symbol.toUpperCase(), q.price]));
        setPrices((prev) => ({ ...prev, ...found }));
        failed = data.failed ?? [];
      } catch {
        /* offline for a moment: ask again below */
      }
      if (cancelled || failed.length === 0 || attempt >= ASK_AGAIN_MS.length) return;
      timer = setTimeout(() => load(failed.join(","), attempt + 1), ASK_AGAIN_MS[attempt]);
    };

    load(key, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  return prices;
}
