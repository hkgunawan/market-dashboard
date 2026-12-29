// Runs in the browser: asks our own API about a whole list of tickers. One request can name only
// a few, because each ticker costs a call of a free plan. So a longer list goes in groups, one
// after the other: Finnhub also has a limit for each second.

import { MAX_SYMBOLS } from "./symbols";

/** The answer for each group as it comes in. null: no answer for these tickers. */
export async function* askList<T>(path: string, symbols: string[]): AsyncGenerator<{ group: string[]; answer: T | null }> {
  for (let i = 0; i < symbols.length; i += MAX_SYMBOLS) {
    const group = symbols.slice(i, i + MAX_SYMBOLS);
    const answer: T | null = await fetch(`${path}?symbols=${encodeURIComponent(group.join(","))}`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
    yield { group, answer };
  }
}
