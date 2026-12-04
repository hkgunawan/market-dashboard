import { NextRequest, NextResponse } from "next/server";
import { getCompanyProfile } from "@/lib/finnhub";
import { toBinancePair } from "@/lib/binance";
import { cached } from "@/lib/cache";
import { cdnCache, isValidSymbol } from "@/lib/symbols";

// Fundamentals snapshot for the selected ticker (equities only; crypto → null).
export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol")?.trim().toUpperCase();
  if (!symbol) return NextResponse.json({ error: "symbol query param required" }, { status: 400 });
  if (!isValidSymbol(symbol)) return NextResponse.json({ error: "invalid symbol" }, { status: 400 });
  try {
    const profile = toBinancePair(symbol)
      ? null
      : await cached(`profile:${symbol}`, 24 * 60 * 60_000, () => getCompanyProfile(symbol));
    return NextResponse.json({ profile }, { headers: cdnCache(6 * 3600) });
  } catch {
    // Finnhub didn't answer: the page goes without the company row, but only for a moment
    return NextResponse.json({ profile: null }, { headers: cdnCache(15) });
  }
}
