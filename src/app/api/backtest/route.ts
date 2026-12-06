import { NextRequest, NextResponse } from "next/server";
import signalsJson from "@/data/signals.json";
import { findSignal, type SignalsFile } from "@/lib/flips";
import { cdnCache, isValidSymbol } from "@/lib/symbols";

const data = signalsJson as SignalsFile;
// false until the first scan that writes backtests: the page then shows nothing at all, rather
// than "no backtest" for every symbol
const ready = data.symbols.some((s) => s.backtest);

// The nightly backtest of one symbol, for the line under the chart. It comes from the file the
// scan wrote, so it costs no data call. Symbols the scan doesn't cover answer null.
export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol")?.trim().toUpperCase();
  if (!symbol) return NextResponse.json({ error: "symbol query param required" }, { status: 400 });
  if (!isValidSymbol(symbol)) return NextResponse.json({ error: "invalid symbol" }, { status: 400 });
  const backtest = findSignal(symbol, data)?.backtest ?? null;
  // changes only with a deployment, and a deployment starts with an empty CDN cache
  return NextResponse.json({ backtest, covered: data.symbols.length, ready }, { headers: cdnCache(3600) });
}
