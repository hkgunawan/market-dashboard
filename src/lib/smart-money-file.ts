// Decides what goes into src/data/smart-money.json. scripts/build-smart-money.ts writes it
// once a day, because reading the filings takes 10 to 20 seconds, too long for a visit.

import type { IssuerSignal, SmartMoneyReport } from "./edgar";

/**
 * The report to save, or null when only its time is new: each commit is a deployment, and the
 * filings change about four times a year. Throws for a report that must not replace a good one.
 */
export function nextReport(saved: SmartMoneyReport | null, fresh: SmartMoneyReport): SmartMoneyReport | null {
  const silent = fresh.funds.filter((f) => f.missing === "no answer").map((f) => f.name);
  if (silent.length > 0) throw new Error(`the SEC didn't send the reports of ${silent.join(", ")}`);
  if (fresh.topAccumulated.length === 0) throw new Error("no company in the report");

  // The search for a ticker can fail without an error. Don't lose one that was found before.
  const known = new Map(
    [...(saved?.topAccumulated ?? []), ...(saved?.topNewPositions ?? [])].map((s) => [s.cusip, s.ticker])
  );
  const withTicker = (s: IssuerSignal) => ({ ...s, ticker: s.ticker ?? known.get(s.cusip) ?? null });
  const next = {
    ...fresh,
    topAccumulated: fresh.topAccumulated.map(withTicker),
    topNewPositions: fresh.topNewPositions.map(withTicker),
  };

  const same = saved && JSON.stringify({ ...next, generatedAt: saved.generatedAt }) === JSON.stringify(saved);
  return same ? null : next;
}
