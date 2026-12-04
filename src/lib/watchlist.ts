// The watchlist lives in the visitor's browser. Three pages use it: the home page (where
// it can be changed), signals and earnings.

import { isValidSymbol } from "./symbols";

export interface WatchItem {
  symbol: string;
  label?: string;
}

// What a first-time visitor sees. The two companies are here on purpose: gold, an index
// fund and Bitcoin have no earnings, no insiders and no fund filings, so without a company
// the earnings page is empty and half of the signals page is dashes.
export const DEFAULT_WATCHLIST: WatchItem[] = [
  { symbol: "PAXG-USD", label: "Gold (PAXG)" },
  { symbol: "QQQ", label: "Nasdaq 100 (QQQ)" },
  { symbol: "BTC-USD", label: "Bitcoin" },
  { symbol: "AAPL", label: "Apple" },
  { symbol: "NVDA", label: "NVIDIA" },
];

// The first three can't be removed, so the list is never empty.
const FIXED = new Set(["PAXG-USD", "QQQ", "BTC-USD"]);
export const canRemove = (symbol: string): boolean => !FIXED.has(symbol);

export const STORAGE_KEY = "md.watchlist.v2";

// Stored data is untrusted: an old or hand-edited value must not crash a page.
export function parseWatchlist(raw: string | null): WatchItem[] {
  if (!raw) return DEFAULT_WATCHLIST;
  try {
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored)) return DEFAULT_WATCHLIST;
    const items = stored
      .filter((w): w is WatchItem => typeof w?.symbol === "string" && isValidSymbol(w.symbol))
      .map((w) => {
        const symbol = w.symbol.toUpperCase(); // as the API answers it
        return typeof w.label === "string" ? { symbol, label: w.label } : { symbol };
      });
    return items.length ? items : DEFAULT_WATCHLIST;
  } catch {
    return DEFAULT_WATCHLIST;
  }
}

// Browser only. Reading the storage can fail too, for example when cookies are blocked.
export function loadWatchlist(): WatchItem[] {
  try {
    return parseWatchlist(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_WATCHLIST;
  }
}
