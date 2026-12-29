import { NextRequest, NextResponse } from "next/server";
import { getBulkEarnings } from "@/lib/market";
import { cdnCache, MAX_SYMBOLS, parseSymbols } from "@/lib/symbols";

// Upcoming earnings + recent surprises for the watchlist (equities only; crypto/ETFs omitted).
export async function GET(req: NextRequest) {
  const symbols = parseSymbols(req.nextUrl.searchParams.get("symbols"), MAX_SYMBOLS);
  if (symbols.length === 0) {
    return NextResponse.json({ error: "symbols query param required" }, { status: 400 });
  }
  const data = await getBulkEarnings(symbols);
  // upstream values are cached 6h; an hour at the CDN keeps repeat views free. An answer
  // with gaps is kept only briefly.
  return NextResponse.json(data, { headers: cdnCache(data.failed.length ? 15 : 3600) });
}
