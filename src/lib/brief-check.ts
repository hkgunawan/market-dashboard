// Checks a generated brief against the data it was written from.
//
// Why this exists: the brief is an LLM writing about SEC filings. The failure
// that matters on a finance page is not bad prose. It's a confident sentence
// with a ticker that wasn't in the feed or a dollar figure that doesn't exist.
// looksComplete() catches truncation. This catches made-up content.
//
// Four checks, all deterministic and offline (no second LLM call):
//   1. tickers   — every ticker-looking token must come from the rows sent
//   2. figures   — every dollar amount must match a row's value, within the
//                  precision the sentence itself uses ("$40.39 million" ≈ ±$10k)
//   3. rankings  — a sentence that says "largest" or "most" must name the ticker
//                  that really is first
//   4. advice    — no buy/sell recommendations or price forecasts
//
// Used in two places: write-brief.ts (a brief that fails is never published) and
// the eval script (pass rate across saved real feeds).

import { parseValue, rankFeed, type Feed, type Ranking } from "./insider-ranking";
import type { InsiderBuy } from "./openinsider";

export interface CheckResult {
  ok: boolean;
  problems: string[];
}

// Upper-case tokens that are ordinary words in this domain, not tickers.
// Keep this list short and specific. Anything not here and not in the feed
// counts as an invented ticker, which is the safe direction to fail in.
const NOT_TICKERS = new Set([
  "A", "I", "SEC", "CEO", "CFO", "COO", "CTO", "EVP", "SVP", "VP", "GC",
  "US", "USA", "U.S", "LLC", "LP", "INC", "PLC", "NV", "SA", "AG", "REIT",
  "ETF", "IPO", "EPS", "NYSE", "AI", "M", "B", "K", "Q1", "Q2", "Q3", "Q4",
]);

/**
 * Ticker-looking tokens in the text: 1–5 capitals, optionally a class suffix
 * (BRK.B). Mixed-case words like "REITs" don't match, which is intended.
 */
export function findTickers(text: string): string[] {
  const found = text.match(/\b[A-Z]{1,5}(?:\.[A-Z])?\b/g) ?? [];
  return [...new Set(found)].filter((t) => !NOT_TICKERS.has(t));
}

/**
 * Capitals the rows themselves contain: a middle initial ("Oliver Eric L"), a
 * company form ("Saba Capital Management, L.P."), a job title ("COB"). They look
 * like tickers, but the model copied them, it didn't make them up.
 *
 * Without this the check held back five briefs in November 2026 for a ticker that
 * wasn't one (evals/real-briefs.json). The price: an invented one-letter ticker
 * passes if that letter is also someone's initial. Its dollar figure is still
 * checked.
 */
function copiedCapitals(rows: InsiderBuy[]): string[] {
  return rows.flatMap((r) => findTickers(`${r.company} ${r.insiders} ${r.title}`));
}

export interface Figure {
  raw: string;
  amount: number;
  /** How far off the true value can be and still round to what was written. */
  tolerance: number;
}

const SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3,
  m: 1e6, mm: 1e6, million: 1e6,
  b: 1e9, bn: 1e9, billion: 1e9,
};

/**
 * Dollar figures in the text with their implied precision.
 * "$40.39 million" has two decimals of a million → ±$10,000.
 * "$1,074,337" is exact → ±$1.
 */
export function findFigures(text: string): Figure[] {
  const re = /\$\s?(\d[\d,]*(?:\.(\d+))?)\s*(thousand|million|billion|bn|mm|[kmb])?\b/gi;
  const out: Figure[] = [];
  for (const m of text.matchAll(re)) {
    const decimals = m[2]?.length ?? 0;
    const scale = m[3] ? SCALE[m[3].toLowerCase()] : 1;
    const amount = Number(m[1].replace(/,/g, "")) * scale;
    // One unit of the last written digit, so both rounding ($30.67M) and
    // truncation ($30.66M for $30,666,320 — seen on real output) pass.
    // Exact figures get $1 of slack.
    const tolerance = scale === 1 ? 1 : scale / 10 ** decimals;
    out.push({ raw: m[0].trim(), amount, tolerance });
  }
  return out;
}

// Words that claim a place in a ranking. "Led by" and "dominates" are left out on
// purpose: real briefs use them for themes and for parts of a table ("Saba's
// filings, led by $4.4 million in DXYZ"), so they would hold back good text.
const RANK = new RegExp(
  [
    String.raw`\b(?:(?:next|second)[- ])?(?:largest|biggest|highest|greatest|broadest|widest|table-topping)\b`,
    String.raw`\bmost(?= (?:\w+ )?(?:insiders|buyers|participants)\b)`,
    String.raw`\b(?:dwarf\w* )?(?:(?:every|all|any) other|the rest)\b`,
    String.raw`\bdwarf\w*`,
    String.raw`\bpeak(?:s|ed)\b`,
  ].join("|"),
  "gi",
);

// What is being ranked stands right after the ranking word: "largest overall
// cluster buy | at $15 million". The first of these subjects decides.
const CLAUSE_END = /[,;:—–(]| (?:at|with|across|from|by|in|on|among|for|as|where|which|that|while|and|came|was|is)\b/;
const SUBJECTS: [keyof Ranking, RegExp][] = [
  ["buyers", /\b(?:insiders?|buyers?|participa\w+|breadth|consensus|count|group of \w+ (?:insiders|buyers))\b/i],
  ["single", /\bindividual(?! (?:insiders|buyers))\b|\b(?:single|solo|standalone)[- ](?:insider|purchase|transaction|trade|filing|buy|commitment)\b/i],
  ["group", /\b(?:cluster|group\w*|totals?|volume)\b/i],
];

/** Split into sentences, but not after "Corp." or an initial. */
export function sentences(text: string): string[] {
  return text.split(/(?<=(?<!\b(?:Inc|Corp|Co|Ltd|Bros|Jr|Sr|Dr|Mr|Ms|St|[A-Z]))[.!?])\s+(?=[A-Z$"“])/);
}

/** Which rankings can a claim mean? `after` is the text behind the ranking word. */
function claimKinds(word: string, after: string): (keyof Ranking)[] {
  if (/^(?:broadest|widest|most)$/i.test(word)) return ["buyers"];
  const subject = after.split(CLAUSE_END)[0];
  let first: { kind: keyof Ranking; at: number } | null = null;
  for (const [kind, re] of SUBJECTS) {
    const at = subject.search(re);
    if (at >= 0 && (!first || at < first.at)) first = { kind, at };
  }
  if (first) return [first.kind];
  // "The largest commitment" is about dollars. "Every other name" can mean anything.
  return /largest|biggest/i.test(word) ? ["group", "single"] : ["group", "buyers", "single"];
}

/**
 * A sentence that claims a ranking must name the ticker that really is first (for
 * "next largest": first or second).
 *
 * Why this exists: every figure in a brief can be real while the sentence is wrong.
 * Until 3 December 2026 the model saw only the 12 newest rows of each table. It
 * wrote that COHR's $53 million "dwarfs every other group transaction on the
 * dashboard", above a table that starts with BORR's $84 million.
 *
 * The price: a true claim about a part of the table ("the largest outside of
 * funds") is held back too, because code can't confirm it. The prompt forbids them.
 */
export function checkRankings(text: string, ranking: Ranking): string[] {
  const problems = new Set<string>();
  for (const sentence of sentences(text)) {
    for (const m of sentence.matchAll(RANK)) {
      const after = sentence.slice(m.index + m[0].length);
      const depth = /^(?:next|second)/i.test(m[0]) ? 2 : 1;
      const first = claimKinds(m[0], after)
        .flatMap((kind) => ranking[kind].slice(0, depth))
        .flatMap((place) => place.tickers);
      // a ticker counts only in capitals ("ALL" is one), a company's name in any spelling
      const named = first.some((name) =>
        new RegExp(`\\b${name.replace(/\W/g, "\\$&")}\\b`, /[a-z]/.test(name) ? "i" : "").test(sentence)
      );
      if (named) continue;
      const phrase = `${m[0]}${after.split(CLAUSE_END)[0]}`.replace(/[.!?]$/, "");
      problems.add(`ranking not confirmed: "${phrase}" (first is ${[...new Set(first)].slice(0, 4).join(" or ") || "nobody"})`);
    }
  }
  return [...problems];
}

// Phrases that turn a description into a recommendation or a forecast.
// Plain "buy"/"bought" is NOT here: the whole feed is insider buys.
const ADVICE = [
  /\b(you|investors|readers) (should|could|might want to) (buy|sell|consider)\b/i,
  /\b(we|i) (recommend|suggest)\b/i,
  /\b(strong buy|buy signal|sell signal|buy now|price target)\b/i,
  /\b(undervalued|overvalued|bullish|bearish)\b/i,
  /\bwill (rise|soar|rally|climb|jump|surge|fall|drop)\b/i,
  /\bguarantee[ds]?\b/i,
];

/** Validate a brief against the feed it was written from. */
export function checkBrief(text: string, feed: Feed): CheckResult {
  const problems: string[] = [];
  const rows = [...feed.clusterBuys, ...feed.bigBuys];

  const known = new Set([...rows.map((r) => r.ticker.toUpperCase()), ...copiedCapitals(rows)]);
  for (const t of findTickers(text)) {
    if (!known.has(t)) problems.push(`unknown ticker: ${t}`);
  }

  const values = rows.map((r) => parseValue(r.value)).filter((v): v is number => v !== null);
  for (const f of findFigures(text)) {
    const match = values.some((v) => Math.abs(v - f.amount) <= f.tolerance);
    if (!match) problems.push(`figure not in data: ${f.raw}`);
  }

  problems.push(...checkRankings(text, rankFeed(feed)));

  for (const re of ADVICE) {
    const hit = text.match(re);
    if (hit) problems.push(`advice language: "${hit[0]}"`);
  }

  return { ok: problems.length === 0, problems };
}
