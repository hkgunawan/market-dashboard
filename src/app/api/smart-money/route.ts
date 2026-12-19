import { NextResponse } from "next/server";
import report from "@/data/smart-money.json";
import { cdnCache } from "@/lib/symbols";

// The report is built once a day by .github/workflows/smart-money.yml. It used to be built
// here, and then a visitor waited about 10 seconds whenever no saved one was left.
export async function GET() {
  return NextResponse.json(report, { headers: cdnCache(3600) });
}
