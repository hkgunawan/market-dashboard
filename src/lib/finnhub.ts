// Finnhub — real-time US stock quotes. Free tier: 60 calls/min, no card, free forever.
// Used for the watchlist cards and for the insider-buys / smart-money tables, which need
// many prices at once — far more headroom than Twelve Data's 8/min. Active only when
// FINNHUB_API_KEY is set. Prices and company data are always fetched anew: see the note
// in twelvedata.ts on why `next: { revalidate }` is not used for anything that moves.

import type { Quote } from "./yahoo";

const BASE = "https://finnhub.io/api/v1";

export function hasFinnhub(): boolean {
  return Boolean(process.env.FINNHUB_API_KEY);
}

// Finnhub uses a dot for share classes (BRK.B), but OpenFIGI/EDGAR hand us a
// slash (BRK/B). Normalise so class shares can be priced.
export function toFinnhubSymbol(symbol: string): string {
  return symbol.replace("/", ".").toUpperCase();
}

/** Finnhub did answer: it has nothing on this ticker. */
export class NoSuchTicker extends Error {}

export async function getFinnhubQuote(symbol: string): Promise<Quote> {
  const token = process.env.FINNHUB_API_KEY;
  if (!token) throw new Error("FINNHUB_API_KEY not set");
  const sym = toFinnhubSymbol(symbol);
  const res = await fetch(`${BASE}/quote?symbol=${encodeURIComponent(sym)}&token=${token}`, { cache: "no-store" });
  // It says so in three ways: 403, an "error" text, or zeros. c is the current price.
  if (!res.ok && res.status !== 403) throw new Error(`Finnhub responded ${res.status} for ${symbol}`);
  const d = (await res.json()) as { c?: number; d: number | null; dp: number | null; pc: number; t: number };
  if (!d.c) throw new NoSuchTicker(`Finnhub has nothing on ${symbol}`);
  return {
    symbol: symbol.toUpperCase(),
    name: symbol.toUpperCase(),
    price: d.c,
    prevClose: d.pc,
    change: d.d ?? d.c - d.pc,
    changePct: d.dp ?? 0,
    currency: "USD",
    marketTime: d.t ?? 0,
  };
}

export interface CompanyProfile {
  name: string;
  industry: string | null;
  marketCap: number | null; // millions USD
  exchange: string | null;
  weburl: string | null;
  peTTM: number | null;
  high52: number | null;
  low52: number | null;
  divYield: number | null; // percent
  eps: number | null;
}

// One answer about a company. null means that the free plan has nothing on this symbol
// (403, foreign shares). Any other refusal is thrown, above all "too many requests": it
// must never be saved as "this is not a company" or "no earnings".
async function ask<T>(path: string): Promise<T | null> {
  const res = await fetch(`${BASE}/${path}&token=${process.env.FINNHUB_API_KEY}`, { cache: "no-store" });
  if (res.status === 403) return null;
  if (!res.ok) throw new Error(`Finnhub responded ${res.status} for ${path.split("&")[0]}`);
  return res.json();
}

interface ProfileAnswer {
  name?: string;
  finnhubIndustry?: string;
  marketCapitalization?: number;
  exchange?: string;
  weburl?: string;
}

// Fundamentals snapshot for an equity (free tier: profile2 + basic metrics).
// Returns null for non-equities (funds, unknown symbols) so the UI can hide it.
export async function getCompanyProfile(symbol: string): Promise<CompanyProfile | null> {
  if (!hasFinnhub()) return null;
  const sym = encodeURIComponent(toFinnhubSymbol(symbol));
  const [p, metrics] = await Promise.all([
    ask<ProfileAnswer>(`stock/profile2?symbol=${sym}`),
    ask<{ metric?: Record<string, number | null> }>(`stock/metric?symbol=${sym}&metric=all`),
  ]);
  if (!p?.name) return null; // no profile → not an equity we can describe
  const m = metrics?.metric ?? {};
  return {
    name: p.name,
    industry: p.finnhubIndustry || null,
    marketCap: p.marketCapitalization ?? null,
    exchange: p.exchange || null,
    weburl: p.weburl || null,
    peTTM: m.peTTM ?? null,
    high52: m["52WeekHigh"] ?? null,
    low52: m["52WeekLow"] ?? null,
    divYield: m.dividendYieldIndicatedAnnual ?? null,
    eps: m.epsTTM ?? null,
  };
}

export interface EarningsSurprise {
  period: string; // fiscal period end, e.g. "2026-03-31"
  actual: number | null;
  estimate: number | null;
  surprisePercent: number | null; // EPS beat/miss vs estimate, %
}

export interface EarningsInfo {
  symbol: string;
  nextDate: string | null; // next report date, e.g. "2026-07-29"
  nextHour: string | null; // "bmo" (before open) | "amc" (after close) | "dmh" | ""
  epsEstimate: number | null;
  revenueEstimate: number | null;
  history: EarningsSurprise[]; // most recent first, up to 4 quarters
}

interface CalendarAnswer {
  earningsCalendar?: { date?: string; hour?: string; epsEstimate?: number | null; revenueEstimate?: number | null }[];
}

// Next earnings date + recent EPS surprise history for an equity (free tier:
// /calendar/earnings + /stock/earnings). Returns null for anything without
// earnings — funds, unknown symbols — so the UI can omit it.
export async function getEarnings(symbol: string): Promise<EarningsInfo | null> {
  if (!hasFinnhub()) throw new Error("FINNHUB_API_KEY not set");
  const sym = encodeURIComponent(toFinnhubSymbol(symbol));
  const from = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10);
  const [calendar, reports] = await Promise.all([
    ask<CalendarAnswer>(`calendar/earnings?symbol=${sym}&from=${from}&to=${to}`),
    ask<EarningsSurprise[]>(`stock/earnings?symbol=${sym}`),
  ]);
  const upcoming = (calendar?.earningsCalendar ?? [])
    .filter((e) => e.date && e.date >= from)
    .sort((a, b) => a.date!.localeCompare(b.date!))[0];
  const history: EarningsSurprise[] = (reports ?? []).slice(0, 4).map((h) => ({
    period: h.period,
    actual: h.actual ?? null,
    estimate: h.estimate ?? null,
    surprisePercent: h.surprisePercent ?? null,
  }));
  if (!upcoming && history.length === 0) return null; // no earnings → not an equity we track here
  return {
    symbol: symbol.toUpperCase(),
    nextDate: upcoming?.date ?? null,
    nextHour: upcoming?.hour || null,
    epsEstimate: upcoming?.epsEstimate ?? null,
    revenueEstimate: upcoming?.revenueEstimate ?? null,
    history,
  };
}

// Strip corporate-form noise that breaks Finnhub's search ("ASML HLDG NV" → "ASML").
function cleanCompanyName(name: string): string {
  return name
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(
      /\b(HLDGS?|HOLDINGS?|INC|CORP|CORPORATION|COMPANY|CO|LTD|LP|LLC|PLC|NV|SA|AG|SE|GROUP|GRP|CL|CLASS|DEL|COM|THE|TR|TRUST)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

interface SearchHit {
  symbol: string;
  type?: string;
  description?: string;
}

async function searchCandidates(q: string): Promise<SearchHit[]> {
  const token = process.env.FINNHUB_API_KEY;
  if (!token || !q) return [];
  try {
    const res = await fetch(`${BASE}/search?q=${encodeURIComponent(q)}&token=${token}`, {
      next: { revalidate: 86_400 },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { result?: SearchHit[] };
    return data.result ?? [];
  } catch {
    return [];
  }
}

// Resolve a company name → US ticker via Finnhub symbol search (free tier).
// Fallback for CUSIPs that OpenFIGI can't map. Tries the cleaned name, then
// progressively shorter forms, since 13F names carry abbreviations. Accepts a
// hit only if its description shares a whole word with the company name — guards
// against a shortened query grabbing an unrelated ticker. (Whole, because "alcon" is
// also a part of "Falcon's Beyond Global".)
export async function searchSymbol(name: string): Promise<string | null> {
  if (!process.env.FINNHUB_API_KEY) return null;
  const cleaned = cleanCompanyName(name);
  const words = cleaned.split(" ").filter(Boolean);
  const wantTokens = words.filter((w) => w.length >= 3).map((w) => w.toLowerCase());
  const matches = (hit: SearchHit) => {
    if (!wantTokens.length) return true; // nothing meaningful to check against
    const words = (hit.description ?? "").toLowerCase().split(/[^a-z0-9]+/);
    return wantTokens.some((t) => words.includes(t));
  };

  const queries = [...new Set([cleaned, words.slice(0, 2).join(" "), words[0]])].filter(Boolean);
  for (const q of queries) {
    const cands = await searchCandidates(q);
    // a US listing has a bare symbol (no "."); foreign listings carry a suffix
    const us = cands.filter((r) => r.symbol && !r.symbol.includes(".") && matches(r));
    const stock = us.find((r) => /stock|shrs|share/i.test(r.type ?? ""));
    const pick = (stock ?? us[0])?.symbol;
    if (pick) return pick;
  }
  return null;
}
