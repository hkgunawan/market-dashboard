import { NextRequest, NextResponse } from "next/server";
import { chartData } from "@/lib/chart-data";
import { getHistory, type Range } from "@/lib/market";
import { cdnCache, isValidSymbol } from "@/lib/symbols";
import { TdError } from "@/lib/twelvedata";

const RANGES: Range[] = ["1d", "5d", "1mo", "6mo", "1y", "5y"];

export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol")?.trim().toUpperCase();
  const range = (req.nextUrl.searchParams.get("range") ?? "6mo") as Range;
  const type = req.nextUrl.searchParams.get("type") === "ha" ? "ha" : "candles";
  if (!symbol) return NextResponse.json({ error: "symbol query param required" }, { status: 400 });
  // Reject anything that is not a single ticker: Twelve Data bills "A,B,C" as a
  // batch, so an unvalidated symbol could burn the daily quota in a few requests.
  if (!isValidSymbol(symbol)) return NextResponse.json({ error: "invalid symbol" }, { status: 400 });
  if (!RANGES.includes(range)) return NextResponse.json({ error: "invalid range" }, { status: 400 });

  try {
    return NextResponse.json(
      chartData(await getHistory(symbol, range), range, type),
      // intraday views move; daily/weekly candles barely change within the hour
      { headers: cdnCache(range === "1d" || range === "5d" ? 60 : 900) }
    );
  } catch (e) {
    return noChart(e);
  }
}

// The page gets a reason and has its own words for it (see ask-chart.ts).
function noChart(e: unknown): NextResponse {
  const error = e instanceof TdError ? e.reason : "down";
  // the CDN keeps this one: every question about an invented ticker costs a call
  if (error === "unknown") return NextResponse.json({ error }, { status: 404, headers: cdnCache(3600) });
  if (error !== "busy") return NextResponse.json({ error }, { status: 503 });
  // Twelve Data counts by the minute on the clock. Two seconds more, because its clock isn't ours.
  const retryAfter = 60 - (Math.floor(Date.now() / 1000) % 60) + 2;
  return NextResponse.json({ error, retryAfter }, { status: 503, headers: { "Retry-After": String(retryAfter) } });
}
