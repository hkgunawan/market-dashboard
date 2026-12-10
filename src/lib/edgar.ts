// SEC EDGAR 13F accumulation tracker.
// Compares the holdings of each fund at the end of two quarters, the same two for every
// fund, to find what it accumulated, then aggregates across funds.
// EDGAR asks for a descriptive User-Agent and ≤10 req/s; we fetch sequentially. That takes
// about 10 seconds, so the route keeps the finished report for a day.

import { searchSymbol } from "./finnhub";
import { retry } from "./retry";

const UA = "market-dashboard personal project hendrakg94@gmail.com";

// Concentrated, conviction-driven managers — deliberately excludes quant giants
// (Renaissance, Bridgewater, Citadel) whose thousands of positions carry no
// per-stock conviction signal and would dwarf the aggregate. Scion (Michael Burry) is not
// in the list any more: its last report was for September 2025.
export const FUNDS = [
  { cik: 1067983, name: "Berkshire Hathaway", manager: "Greg Abel" },
  // Pershing Square Inc. reports for the group since June 2026. The fund company (1336528)
  // only files a notice that says so.
  { cik: 2026053, name: "Pershing Square", manager: "Bill Ackman" },
  { cik: 1536411, name: "Duquesne Family Office", manager: "Stanley Druckenmiller" },
  { cik: 1656456, name: "Appaloosa", manager: "David Tepper" },
  { cik: 1040273, name: "Third Point", manager: "Dan Loeb" },
  { cik: 1061768, name: "Baupost Group", manager: "Seth Klarman" },
  { cik: 1029160, name: "Soros Fund Management", manager: "Soros family office" },
  { cik: 1135730, name: "Coatue Management", manager: "Philippe Laffont" },
  { cik: 1167483, name: "Tiger Global", manager: "Chase Coleman" },
] as const;

export interface Holding {
  name: string;
  cusip: string;
  shares: number;
  value: number; // USD (13F values are reported in dollars since 2023)
}

export interface FundMove {
  fund: string;
  manager: string;
  type: "NEW" | "ADD" | "TRIM" | "EXIT";
  pctChange: number | null; // null for NEW
  sharesNow: number;
  sharesPrev: number;
  estDollarsMoved: number; // |delta shares| * current avg price
}

export interface IssuerSignal {
  name: string;
  cusip: string;
  ticker: string | null; // resolved from CUSIP via OpenFIGI; null if unresolved
  priceAtPeriod: number | null; // value-weighted 13F market price at quarter-end (value / shares)
  estBuyPrice: number | null; // estimated accumulation price: midpoint of prior- and this-quarter-end price
  buyers: FundMove[];
  sellers: FundMove[];
  score: number;
  estDollarsAdded: number;
  /** Only what funds bought that didn't own the stock a quarter ago. */
  estDollarsNew: number;
}

/**
 * Finished reports are kept for a day, also over a deployment. Raise this when the report or the
 * way it is made changes, or visitors still get the old one.
 */
export const REPORT_VERSION = 2;

export interface SmartMoneyReport {
  asOfPeriod: string; // e.g. "2026-03-31"
  comparedTo: string;
  generatedAt: string;
  // "not filed": no report for one of the two quarters. "no answer": the SEC didn't send it.
  funds: { name: string; manager: string; missing: "not filed" | "no answer" | null }[];
  topAccumulated: IssuerSignal[];
  topNewPositions: IssuerSignal[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const edgarFetch = (url: string): Promise<Response> =>
  retry(async () => {
    await sleep(120); // stay politely under EDGAR's rate limit
    const res = await fetch(url, { headers: { "User-Agent": UA }, cache: "no-store" });
    if (!res.ok) throw new Error(`EDGAR responded ${res.status} for ${url}`);
    return res;
  }, [1000, 3000]);

interface Filing {
  form: "13F-HR" | "13F-HR/A"; // a report, or a correction of one
  acc: string;
  period: string; // the last day of the quarter
  filed: string;
}

async function listFilings(cik: number): Promise<Filing[]> {
  const res = await edgarFetch(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`);
  const r = (await res.json()).filings.recent;
  return (r.form as string[])
    .map((form, i) => ({ form, acc: r.accessionNumber[i], period: r.reportDate[i], filed: r.filingDate[i] }))
    .filter((f): f is Filing => f.form === "13F-HR" || f.form === "13F-HR/A");
}

export function quarterBefore(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month - 3, 0)).toISOString().slice(0, 10); // day 0 = the last day of the month before
}

// A fund has 45 days to report a quarter. Until at least half of them have done it, the
// quarter before is the newest one that says something.
function newestQuarter(lists: Filing[][]): string {
  const quarters = [...new Set(lists.flat().map((f) => f.period))].sort().reverse();
  const newest = quarters.find((q) => lists.filter((l) => l.some((f) => f.period === q)).length * 2 >= lists.length);
  if (!newest) throw new Error("no fund with a report");
  return newest;
}

// What a fund held at the end of a quarter. A report can be corrected later, and the
// amendment says whether it replaces the report or only adds what was missing.
async function holdingsAt(cik: number, filings: Filing[], period: string): Promise<Map<string, Holding>> {
  const reports = filings
    .filter((f) => f.period === period)
    .sort((a, b) => a.filed.localeCompare(b.filed) || a.acc.localeCompare(b.acc));
  let held = new Map<string, Holding>();
  for (const { form, acc } of reports) {
    const rows = await getHoldings(cik, acc);
    if (form === "13F-HR/A" && (await onlyAdds(cik, acc))) rows.forEach((h) => addHolding(held, h));
    else held = rows;
  }
  return held;
}

const folder = (cik: number, acc: string) =>
  `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, "")}`;

async function onlyAdds(cik: number, acc: string): Promise<boolean> {
  const cover = await (await edgarFetch(`${folder(cik, acc)}/primary_doc.xml`)).text();
  return /<(?:\w+:)?amendmentType>\s*NEW HOLDINGS/i.test(cover);
}

function addHolding(to: Map<string, Holding>, h: Holding): void {
  const there = to.get(h.cusip);
  to.set(h.cusip, there ? { ...there, shares: there.shares + h.shares, value: there.value + h.value } : h);
}

async function getHoldings(cik: number, acc: string): Promise<Map<string, Holding>> {
  const idx = await (await edgarFetch(`${folder(cik, acc)}/index.json`)).json();
  const xmlFile = (idx.directory.item as { name: string }[])
    .map((i) => i.name)
    .find((n) => n.endsWith(".xml") && !/primary_doc/i.test(n));
  if (!xmlFile) throw new Error(`no infotable xml in ${acc}`);
  const xml = await (await edgarFetch(`${folder(cik, acc)}/${xmlFile}`)).text();

  // Funds may repeat an issuer across rows (managers, share classes) — aggregate by CUSIP.
  // Skip puts/calls: those are bets, not share accumulation.
  const holdings = new Map<string, Holding>();
  const tableRe = /<(?:\w+:)?infoTable>([\s\S]*?)<\/(?:\w+:)?infoTable>/g;
  const field = (block: string, tag: string) => {
    const m = block.match(new RegExp(`<(?:\\w+:)?${tag}>\\s*([^<]*?)\\s*<`, "i"));
    return m ? m[1] : "";
  };
  for (const [, block] of xml.matchAll(tableRe)) {
    if (field(block, "putCall")) continue;
    if (field(block, "sshPrnamtType").toUpperCase() !== "SH") continue;
    const cusip = field(block, "cusip").toUpperCase();
    if (!cusip) continue;
    const shares = parseInt(field(block, "sshPrnamt"), 10) || 0;
    const value = parseInt(field(block, "value"), 10) || 0;
    addHolding(holdings, { name: field(block, "nameOfIssuer"), cusip, shares, value });
  }
  return holdings;
}

// Stock splits. After an r-for-1 split a fund that did nothing holds r times the shares, and one
// share is worth about 1/r of what it was: the price moved in the quarter too. NVIDIA's 10-for-1
// of June 2024 looked like every holder had bought 900% more. A reverse split usually gets a new
// CUSIP, so it shows as an exit and a new position; these funds rarely hold such companies.
const SPLIT_RATIOS = [2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 30, 40, 50];

/** The value of one share a quarter ago, divided by its value now. */
const perShareFall = (before: Holding, after: Holding) => before.value / before.shares / (after.value / after.shares);
const positive = (...holdings: Holding[]) => holdings.every((x) => x.shares > 0 && x.value > 0);

/**
 * The r of an r-for-1 split between two quarters, or null. The shares must be an exact multiple,
 * because a fund that also traded can't be told from one that bought, and one share must have lost
 * about that much value: a fund that doubled by buying kept its price per share.
 */
export function splitRatio(before: Holding, after: Holding): number | null {
  if (!positive(before, after)) return null;
  const r = Math.round(after.shares / before.shares);
  if (!SPLIT_RATIOS.includes(r)) return null;
  // whole shares: each account can lose a few to rounding
  if (Math.abs(after.shares - r * before.shares) > r + 1e-4 * after.shares) return null;
  const fall = perShareFall(before, after);
  const priceMove = r / fall; // 1 + what the price did in the quarter
  return fall >= 1.4 && priceMove >= 0.55 && priceMove <= 2.2 ? r : null;
}

/**
 * Splits between the two quarters, by CUSIP, found in any fund that held the stock in both. A fund
 * that still has the same number of shares rules a split out, because a split changes every holder.
 */
export function findSplits(funds: { now: Map<string, Holding>; prev: Map<string, Holding> }[]): Map<string, number> {
  const splits = new Map<string, number>();
  const unchanged = new Set<string>();
  for (const { now, prev } of funds) {
    for (const [cusip, after] of now) {
      const before = prev.get(cusip);
      if (!before) continue;
      if (before.shares === after.shares) unchanged.add(cusip);
      const r = splitRatio(before, after);
      if (r && !splits.has(cusip)) splits.set(cusip, r);
    }
  }
  for (const cusip of unchanged) splits.delete(cusip);
  return splits;
}

/** The quarter before in today's shares: r times as many after a split, worth the same. */
export function inTodaysShares(prev: Map<string, Holding>, splits: Map<string, number>): Map<string, Holding> {
  const out = new Map<string, Holding>();
  for (const [cusip, h] of prev) {
    const r = splits.get(cusip);
    out.set(cusip, r ? { ...h, shares: h.shares * r } : h);
  }
  return out;
}

/**
 * Many more shares while one share lost much of its value: most likely a split that no fund could
 * confirm, because every holder also traded. Buying into a crash looks the same, but no move is
 * better than a wrong one.
 */
export function unclearSplit(before: Holding, after: Holding): boolean {
  return positive(before, after) && after.shares / before.shares >= 1.5 && perShareFall(before, after) >= 1.5;
}

/** `prev` must already be in today's shares (`inTodaysShares`). */
export function diffFund(
  fund: { name: string; manager: string },
  now: Map<string, Holding>,
  prev: Map<string, Holding>
): { cusip: string; name: string; move: FundMove }[] {
  const moves: { cusip: string; name: string; move: FundMove }[] = [];
  const price = (h: Holding) => (h.shares > 0 ? h.value / h.shares : 0);

  for (const [cusip, h] of now) {
    const old = prev.get(cusip);
    if (old && unclearSplit(old, h)) continue;
    const sharesPrev = old?.shares ?? 0;
    if (h.shares === sharesPrev) continue;
    const delta = h.shares - sharesPrev;
    const type: FundMove["type"] = sharesPrev === 0 ? "NEW" : delta > 0 ? "ADD" : "TRIM";
    moves.push({
      cusip,
      name: h.name,
      move: {
        fund: fund.name,
        manager: fund.manager,
        type,
        pctChange: sharesPrev === 0 ? null : (delta / sharesPrev) * 100,
        sharesNow: h.shares,
        sharesPrev,
        estDollarsMoved: Math.abs(delta) * price(h),
      },
    });
  }
  for (const [cusip, old] of prev) {
    if (now.has(cusip)) continue;
    moves.push({
      cusip,
      name: old.name,
      move: {
        fund: fund.name,
        manager: fund.manager,
        type: "EXIT",
        pctChange: -100,
        sharesNow: 0,
        sharesPrev: old.shares,
        estDollarsMoved: old.value,
      },
    });
  }
  return moves;
}

const MIN_DOLLARS = 20_000_000; // ignore moves below $20M — noise for funds this size

export function scoreMove(m: FundMove): number {
  if (m.type === "NEW") return 2;
  if (m.type === "ADD") return m.pctChange !== null && m.pctChange >= 25 ? 1.5 : 1;
  if (m.type === "TRIM") return m.pctChange !== null && m.pctChange <= -50 ? -1 : -0.5;
  return -1.5; // EXIT
}

// Resolve CUSIP → ticker via OpenFIGI (keyless: <=10 jobs/request, <=25 requests/min),
// then fall back to a Finnhub name search for the few CUSIPs OpenFIGI can't map.
// The CUSIP of a foreign company starts with a letter. It is called CINS then, and
// OpenFIGI finds nothing when it is asked for it as a CUSIP (Ferrari, Alcon, ASML).
async function resolveTickers(issuers: { cusip: string; name: string }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byCusip = new Map(issuers.map((s) => [s.cusip, s.name]));
  const unique = [...byCusip.keys()];
  for (let i = 0; i < unique.length; i += 10) {
    const batch = unique.slice(i, i + 10);
    try {
      const res = await fetch("https://api.openfigi.com/v3/mapping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch.map((id) => ({ idType: /^[A-Z]/.test(id) ? "ID_CINS" : "ID_CUSIP", idValue: id, exchCode: "US" }))),
        cache: "no-store",
      });
      if (!res.ok) {
        await sleep(1000);
        continue;
      }
      const rows = (await res.json()) as { data?: { ticker?: string; marketSector?: string }[] }[];
      rows.forEach((row, j) => {
        const match = row.data?.find((d) => d.ticker && d.marketSector === "Equity") ?? row.data?.[0];
        if (match?.ticker) out.set(batch[j], match.ticker);
      });
      await sleep(300);
    } catch {
      /* leave this batch's CUSIPs unresolved */
    }
  }
  // Finnhub name-search fallback for whatever OpenFIGI missed
  for (const cusip of unique) {
    if (out.has(cusip)) continue;
    const name = byCusip.get(cusip);
    if (!name) continue;
    const sym = await searchSymbol(name);
    if (sym) out.set(cusip, sym);
  }
  return out;
}

export async function buildSmartMoneyReport(): Promise<SmartMoneyReport> {
  const lists = new Map<number, Filing[]>();
  for (const { cik } of FUNDS) {
    const list = await listFilings(cik).catch(() => null);
    if (list) lists.set(cik, list);
  }
  if (lists.size === 0) throw new Error("no fund: the SEC doesn't answer");
  const asOfPeriod = newestQuarter([...lists.values()]);
  const comparedTo = quarterBefore(asOfPeriod);

  const issuers = new Map<string, IssuerSignal>();
  const qEnd = new Map<string, { value: number; shares: number }>(); // value-weighted quarter-end price per CUSIP
  const qPrev = new Map<string, { value: number; shares: number }>(); // same, for the prior quarter — used to estimate where they accumulated
  const fundMeta: SmartMoneyReport["funds"] = [];

  // Every fund first: a split shows in a fund that didn't trade the stock, and it counts for all.
  const held: { fund: (typeof FUNDS)[number]; now: Map<string, Holding>; prev: Map<string, Holding> }[] = [];
  for (const fund of FUNDS) {
    const filings = lists.get(fund.cik);
    const note = (missing: SmartMoneyReport["funds"][number]["missing"]) =>
      fundMeta.push({ name: fund.name, manager: fund.manager, missing });
    if (filings && ![asOfPeriod, comparedTo].every((q) => filings.some((f) => f.period === q))) {
      note("not filed");
      continue;
    }
    try {
      if (!filings) throw new Error("no list of filings");
      const now = await holdingsAt(fund.cik, filings, asOfPeriod);
      const prev = await holdingsAt(fund.cik, filings, comparedTo);
      held.push({ fund, now, prev });
      note(null);
    } catch {
      note("no answer");
    }
  }

  const splits = findSplits(held);
  for (const { fund, now, prev: asFiled } of held) {
    const prev = inTodaysShares(asFiled, splits);
    for (const h of now.values()) {
      const e = qEnd.get(h.cusip);
      if (e) {
        e.value += h.value;
        e.shares += h.shares;
      } else {
        qEnd.set(h.cusip, { value: h.value, shares: h.shares });
      }
    }
    for (const h of prev.values()) {
      const after = now.get(h.cusip);
      if (after && unclearSplit(h, after)) continue; // its price can't be compared with today's
      const e = qPrev.get(h.cusip);
      if (e) {
        e.value += h.value;
        e.shares += h.shares;
      } else {
        qPrev.set(h.cusip, { value: h.value, shares: h.shares });
      }
    }

    for (const { cusip, name, move } of diffFund(fund, now, prev)) {
      if (move.estDollarsMoved < MIN_DOLLARS) continue;
      let sig = issuers.get(cusip);
      if (!sig) {
        sig = { name, cusip, ticker: null, priceAtPeriod: null, estBuyPrice: null, buyers: [], sellers: [], score: 0, estDollarsAdded: 0, estDollarsNew: 0 };
        issuers.set(cusip, sig);
      }
      (move.type === "NEW" || move.type === "ADD" ? sig.buyers : sig.sellers).push(move);
      sig.score += scoreMove(move);
      sig.estDollarsAdded += (move.type === "NEW" || move.type === "ADD" ? 1 : -1) * move.estDollarsMoved;
      if (move.type === "NEW") sig.estDollarsNew += move.estDollarsMoved;
    }
  }

  const all = [...issuers.values()];
  const topAccumulated = all
    .filter((s) => s.buyers.length > 0)
    .sort((a, b) => b.buyers.length - a.buyers.length || b.score - a.score || b.estDollarsAdded - a.estDollarsAdded)
    .slice(0, 25);
  const topNewPositions = all
    .filter((s) => s.buyers.some((b) => b.type === "NEW"))
    .sort((a, b) => b.estDollarsNew - a.estDollarsNew)
    .slice(0, 15);

  // attach the quarter-end price level + resolve tickers, only for the issuers we actually show
  const shown = [...new Set([...topAccumulated, ...topNewPositions])];
  for (const s of shown) {
    const e = qEnd.get(s.cusip);
    const thisPx = e && e.shares > 0 ? e.value / e.shares : null;
    s.priceAtPeriod = thisPx;
    // Estimate where they accumulated: assume buying was spread across the quarter, so the
    // average fill sits roughly midway between last quarter's and this quarter's end price.
    // No prior-quarter holding (all brand-new) → fall back to the quarter-end level.
    const p = qPrev.get(s.cusip);
    const prevPx = p && p.shares > 0 ? p.value / p.shares : null;
    s.estBuyPrice = thisPx != null ? (prevPx != null ? (prevPx + thisPx) / 2 : thisPx) : null;
  }
  const tickers = await resolveTickers(shown.map((s) => ({ cusip: s.cusip, name: s.name })));
  for (const s of shown) s.ticker = tickers.get(s.cusip) ?? null;

  return {
    asOfPeriod,
    comparedTo,
    generatedAt: new Date().toISOString(),
    funds: fundMeta,
    topAccumulated,
    topNewPositions,
  };
}
