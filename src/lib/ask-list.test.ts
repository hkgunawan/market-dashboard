import { describe, it, expect, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/quotes/route";
import { askList } from "./ask-list";

// Until 29 December 2026 a watchlist sent all its tickers in one request. The server answered
// 20 of them and said nothing about the rest, so from the 21st on a card kept its loading
// animation for good. These tests ask the real route; only the prices behind it are made up.
vi.mock("@/lib/market", () => ({
  getQuotes: async (symbols: string[]) => ({ quotes: symbols.map((symbol) => ({ symbol })), failed: [] }),
}));

interface Answer {
  quotes: { symbol: string }[];
  failed: string[];
}

const tickers = (n: number) => Array.from({ length: n }, (_, i) => `T${i}`);
const route = (url: string) => GET(new NextRequest(new URL(url, "http://localhost")));

async function ask(symbols: string[]) {
  const groups = [];
  for await (const group of askList<Answer>("/api/quotes", symbols)) groups.push(group);
  return groups;
}

afterEach(() => vi.unstubAllGlobals());

describe("askList", () => {
  it.each([1, 20, 21, 45])("gets an answer for every one of %d tickers", async (n) => {
    const server = vi.fn(route);
    vi.stubGlobal("fetch", server);
    const answered = (await ask(tickers(n))).flatMap(({ answer }) => answer!.quotes.map((q) => q.symbol));
    expect(answered).toEqual(tickers(n));
    expect(server).toHaveBeenCalledTimes(Math.ceil(n / 20));
  });

  it("goes on when one group gets no answer, and says which tickers were in it", async () => {
    const answers = [() => Promise.reject(new TypeError("offline")), async () => new Response("", { status: 504 }), route];
    vi.stubGlobal("fetch", (url: string) => answers.shift()!(url));
    const groups = await ask(tickers(45));
    expect(groups.map(({ group, answer }) => [group[0], group.length, answer?.quotes.length ?? null])).toEqual([
      ["T0", 20, null],
      ["T20", 20, null],
      ["T40", 5, 5],
    ]);
  });
});
