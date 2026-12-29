// OpenInsider screens — free aggregation of SEC Form 4 insider filings.
// Form 4 must be filed within 2 business days of the trade, so this feed is
// near-real-time (vs the quarterly 13F page). We only read purchase screens:
// insiders SELL for a hundred reasons, but BUY for only one.

import { cached } from "./cache";
import { retry } from "./retry";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36";

export interface InsiderBuy {
  filingDate: string;
  tradeDate: string;
  ticker: string;
  company: string;
  // cluster screen: how many insiders bought; purchases screen: who bought
  insiders: string;
  title: string;
  price: string;
  qty: string;
  deltaOwn: string;
  value: string;
}

function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .trim();
}

// A Form 4 open-market buy must be filed within 2 business days of the trade.
// Rows where the filing lags the trade by weeks are late/amended/foreign filings
// (e.g. a TSM ADR row priced at $86.85 vs a $425 quote → a nonsensical "+390%").
// Drop them so the feed stays the near-real-time signal it claims to be.
const MAX_FILING_LAG_DAYS = 14;
export function filingLagOk(filing: string, trade: string): boolean {
  const f = Date.parse(filing.slice(0, 10));
  const t = Date.parse(trade.slice(0, 10));
  if (Number.isNaN(f) || Number.isNaN(t)) return true; // can't tell → keep
  return (f - t) / 86_400_000 <= MAX_FILING_LAG_DAYS;
}

// What stands in the ticker cell of a company that isn't listed, like VineBrook Homes Trust.
const NO_TICKER = new Set(["NA", "N/A", "NONE"]);

// The ticker cell contains tooltip JS before the anchor text — keep what follows the last '>'.
// Empty when the company has no ticker. NA is also a real one, of the chip company Nano Labs,
// and the page once showed that share price next to VineBrook's purchases: "−95%".
export function cleanTicker(raw: string, company: string): string {
  const stripped = raw.replace(/<[^>]+>/g, "").trim();
  const parts = stripped.split(">");
  const ticker = parts[parts.length - 1].trim();
  return NO_TICKER.has(ticker.toUpperCase()) && !/^nano labs\b/i.test(company) ? "" : ticker;
}

/** A row of the purchases screen. The source has one for every filing, not for every purchase. */
interface Filing {
  buy: InsiderBuy;
  /** Shares held after the purchase, as this person counts them. */
  owned: number;
  /** Held through a fund, a company or a relative, not in the person's own name. */
  indirect: boolean;
}

const LARGE_OWNER = "10%"; // the title of somebody who owns that much and has no job at the company

// One purchase can stand there two or three times. A fund files it, and so does the person it
// has on the board. The brief of 28 December 2026 called such a pair "two separate transactions".
//
// The same number of shares at the same price is not enough: in an offering, several directors
// often buy the same round amount. But two people can't both hold the same shares in their own
// name, so one of them must hold them indirectly. And then either both end with the same
// holding, or one is only a large owner (a fund, a holding company) and the other is the person
// behind it. Tried on 4,000 purchases, filed from June to December 2026.
function isSamePurchase(a: Filing, b: Filing): boolean {
  const same = (...keys: (keyof InsiderBuy)[]) => keys.every((key) => a.buy[key] === b.buy[key]);
  if (!same("ticker", "company", "tradeDate", "qty")) return false;
  if (same("insiders")) return true; // corrected later, and that can change the price
  if (!same("price") || !(a.indirect || b.indirect)) return false;
  const sameHolding = Math.abs(a.owned - b.owned) <= 0.002 * Math.max(a.owned, b.owned);
  return sameHolding || [a, b].some(({ buy }) => buy.title === LARGE_OWNER);
}

/** One row for each purchase, with everybody who filed it. The newest filing gives the numbers. */
function onePerPurchase(filings: Filing[]): InsiderBuy[] {
  const purchases: Filing[][] = [];
  for (const filing of filings) {
    const known = purchases.find((filed) => filed.some((other) => isSamePurchase(filing, other)));
    if (known) known.push(filing);
    else purchases.push([filing]);
  }
  return purchases.map((filed) => {
    const names = new Set(filed.map(({ buy }) => buy.insiders));
    const roles = new Set(filed.flatMap(({ buy }) => buy.title.split(", ")));
    const jobs = [...roles].filter((role) => role !== LARGE_OWNER);
    return {
      ...filed[0].buy,
      insiders: new Intl.ListFormat("en-GB").format(names), // "A, B and C"
      title: [...jobs, ...(roles.has(LARGE_OWNER) ? [LARGE_OWNER] : [])].join(", "), // "Dir, 10%", as the source writes it
    };
  });
}

async function fetchRows(path: string): Promise<string[][]> {
  const res = await fetch(`http://openinsider.com/${path}`, {
    headers: { "User-Agent": UA },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000), // on a bad day it can take 40 seconds to say nothing
  });
  if (!res.ok) throw new Error(`openinsider ${res.status}`);
  const html = await res.text();
  const table = html.match(/<table[^>]*tinytable[\s\S]*?<\/table>/)?.[0];
  if (!table) throw new Error("openinsider table not found");
  return [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .slice(1) // header
    .map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => c[1]));
}

export interface InsiderReport {
  clusterBuys: InsiderBuy[];
  bigBuys: InsiderBuy[];
  generatedAt: string;
}

async function buildReport(): Promise<InsiderReport> {
  const [cluster, buys] = await Promise.all([
    fetchRows("latest-cluster-buys"),
    fetchRows("insider-purchases-25k"),
  ]);

  // cluster: [X, filing, trade, ticker, company, industry, insCount, type, price, qty, owned, dOwn, value, ...]
  const clusterBuys: InsiderBuy[] = cluster
    .filter((c) => c.length >= 13 && filingLagOk(decode(c[1]), decode(c[2])))
    .slice(0, 25)
    .map((c) => ({
      filingDate: decode(c[1]).slice(0, 10),
      tradeDate: decode(c[2]),
      ticker: cleanTicker(c[3], decode(c[4])),
      company: decode(c[4]),
      insiders: `${decode(c[6])} insiders`,
      title: decode(c[5]), // industry on this screen
      price: decode(c[8]),
      qty: decode(c[9]),
      deltaOwn: decode(c[11]),
      value: decode(c[12]),
    }));

  // purchases: [X, filing, trade, ticker, company, insiderName, title, type, price, qty, owned, dOwn, value, ...]
  const filings: Filing[] = buys
    .filter((c) => c.length >= 13 && filingLagOk(decode(c[1]), decode(c[2])))
    .map((c) => ({
      buy: {
        filingDate: decode(c[1]).slice(0, 10),
        tradeDate: decode(c[2]),
        ticker: cleanTicker(c[3], decode(c[4])),
        company: decode(c[4]),
        insiders: decode(c[5]),
        title: decode(c[6]),
        price: decode(c[8]),
        qty: decode(c[9]),
        deltaOwn: decode(c[11]),
        value: decode(c[12]),
      },
      owned: Number(decode(c[10]).replace(/,/g, "")),
      indirect: /\bindirect shares\b/.test(c[5]), // only the tooltip on the name says it
    }));
  const bigBuys = onePerPurchase(filings).slice(0, 25);

  return { clusterBuys, bigBuys, generatedAt: new Date().toISOString() };
}

export async function getInsiderReport(): Promise<InsiderReport> {
  // now and then the site answers without its table, and a moment later it is there again
  return cached("openinsider:report", 30 * 60_000, () => retry(buildReport, [1000, 3000]));
}
