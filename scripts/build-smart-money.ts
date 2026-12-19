// Builds src/data/smart-money.json: what well-known funds bought last quarter, from their
// 13F filings at the SEC. Pages read the committed file, so nobody waits for the SEC.
//
// On failure it exits 1 and leaves the file alone: the page keeps the last good report.
// FINNHUB_API_KEY is optional. It finds the few tickers that OpenFIGI doesn't know.
//
//   npm run smart-money
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildSmartMoneyReport, type SmartMoneyReport } from "../src/lib/edgar";
import { nextReport } from "../src/lib/smart-money-file";
import { retry } from "../src/lib/retry";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../src/data/smart-money.json");
const RETRY_WAITS_MS = [60_000, 5 * 60_000, 15 * 60_000];

async function main() {
  const saved = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, "utf8")) as SmartMoneyReport) : null;
  const next = await retry(async () => nextReport(saved, await buildSmartMoneyReport()), RETRY_WAITS_MS);
  if (!next) {
    console.log(`Nothing new: still the quarter ending ${saved!.asOfPeriod}.`);
    return;
  }
  const noTicker = [...next.topAccumulated, ...next.topNewPositions].filter((s) => !s.ticker).map((s) => s.name);
  if (noTicker.length > 0) console.log(`no ticker found: ${[...new Set(noTicker)].join(", ")}`);
  writeFileSync(OUT, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`wrote ${OUT}: the quarter ending ${next.asOfPeriod}`);
}

main().catch((err) => {
  console.error(`\nNo new report: ${(err as Error).message}\nsrc/data/smart-money.json is untouched.\n`);
  process.exit(1);
});
