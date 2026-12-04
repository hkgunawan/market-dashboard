import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { REPORT_VERSION, buildSmartMoneyReport, type SmartMoneyReport } from "@/lib/edgar";
import { cdnCache } from "@/lib/symbols";

// Without a saved report it takes ~45 requests to EDGAR, one after the other — allow time for it.
export const maxDuration = 120;

class HalfReport extends Error {
  constructor(readonly report: SmartMoneyReport) {
    super("some funds are missing");
  }
}

// Reading the filings takes about 10 seconds, and they change four times a year. So the
// finished report is kept for a day. This cache also survives a deployment, and there are two
// of them a day. It may hand out an older report first, which would be wrong for a price. Here
// it is fine: the page says which quarter it shows.
const savedReport = unstable_cache(
  async () => {
    const report = await buildSmartMoneyReport();
    if (report.funds.some((f) => f.missing === "no answer")) throw new HalfReport(report); // never save half of it
    return report;
  },
  ["smart-money", String(REPORT_VERSION)],
  { revalidate: 86_400 }
);

export async function GET() {
  try {
    return NextResponse.json(await savedReport(), { headers: cdnCache(3600) });
  } catch (e) {
    if (e instanceof HalfReport) return NextResponse.json(e.report, { headers: cdnCache(300) });
    return NextResponse.json({ error: "down" }, { status: 503 });
  }
}
