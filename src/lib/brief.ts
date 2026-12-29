// Turns the raw insider-buy feed into a short written brief via an LLM.
//
// Why this exists: the insiders page shows 25 cluster buys and 25 notable
// purchases as tables. That's accurate but it doesn't *read* — you have to scan
// the whole grid to notice that three Cybin executives bought independently in
// two days. A paragraph says it in one line.
//
// Generated once per day by scripts/write-brief.ts and committed as
// src/data/brief.json, so page views cost zero LLM calls and the free-tier
// quota can never be exhausted by traffic.

import { rankFeed, type Feed, type Place } from "./insider-ranking";
import type { InsiderBuy } from "./openinsider";

export interface Brief {
  /** The generated prose. Empty string means "no brief available" — render nothing. */
  text: string;
  /** ISO timestamp of when the brief was written. */
  generatedAt: string;
  /** Model that wrote it, recorded so a change in output is traceable. */
  model: string;
}

export interface BriefFile {
  brief: Brief;
}

/** The filings that a brief was written from. scripts/lib/snapshot.ts saves them, one file per day. */
export const briefDataPath = (brief: Pick<Brief, "generatedAt">): string =>
  `evals/fixtures/${brief.generatedAt.slice(0, 10)}.json`;

/** Days since the brief was written. Infinity when there is no brief. */
export function briefAgeDays(brief: Brief | null, now: Date): number {
  const written = Date.parse(brief?.generatedAt ?? "");
  if (!brief?.text || Number.isNaN(written)) return Infinity;
  return (now.getTime() - written) / 86_400_000;
}

const MODEL = "gemini-3.6-flash";

/**
 * Bump when the prompt changes, so eval results (evals/results/*.json) can be
 * compared before vs after.
 *   v1 — original prompt
 *   v2 — quote figures exactly, never add rows together (eval, 19 Nov 2026:
 *        3 of 7 samples wrote "$19.8 million", a total of two rows the model
 *        computed itself; LLM arithmetic isn't trustworthy on a finance page)
 *   v3 — every row the page shows, not the 12 newest of each table, and the
 *        ranking is worked out in code (3 Dec 2026: "the largest" was often only
 *        the largest of those 12)
 */
export const PROMPT_VERSION = "v3";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

// Hard ceiling on the reply. The prompt asks for ~90 words (~130 tokens), but
// this model spends output budget on internal reasoning before it writes, so a
// 300 ceiling truncated the paragraph mid-sentence at 19 characters. The
// headroom is for that thinking, not for a longer brief.
const MAX_OUTPUT_TOKENS = 4000;

/**
 * Compact the feed into the few fields the model needs.
 * Sending whole objects wastes tokens on keys the brief will never mention.
 */
export function toPromptRows(rows: InsiderBuy[]): string {
  return rows
    .map((r) => [r.ticker || "—", r.company, r.insiders, r.title, r.value.replace(/^\+/, "")].join(" | "))
    .join("\n");
}

/** First three places of a ranking. A wide tie ("3 insiders" at nine firms) says nothing, so it is left out. */
function topPlaces(places: Place[], show: (value: number) => string): string {
  return places
    .slice(0, 3)
    .filter((p, i) => i === 0 || p.tickers.length <= 4)
    .map((p) => `${p.tickers.join(", ")} (${show(p.value)})`)
    .join("; ");
}

/** The model gets every row the page shows: "the largest" must be the largest of the whole table. */
export function buildPrompt(feed: Feed): string {
  const ranking = rankFeed(feed);
  const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;
  // Task first, constraints last. An earlier version led with a block of
  // prohibitions and the model echoed the rules back instead of writing.
  return `Below is today's SEC Form 4 insider-purchase data from a market dashboard.

CLUSTER BUYS — multiple insiders bought the same stock
ticker | company | insider count | industry | total value
${toPromptRows(feed.clusterBuys)}

NOTABLE INDIVIDUAL PURCHASES
ticker | company | who bought | role | total value
${toPromptRows(feed.bigBuys)}

RANKING — already worked out from all the rows above
largest cluster totals: ${topPlaces(ranking.group, dollars)}
most insiders in one stock: ${topPlaces(ranking.buyers, (n) => `${n} insiders`)}
largest individual purchases: ${topPlaces(ranking.single, dollars)}

Write one paragraph of 2-3 sentences (roughly 90 words) describing what stands out, naming specific tickers and dollar figures from the rows above. Point out things a reader would miss while scanning the tables: an industry several names share, one company where an unusual number of insiders bought, or a purchase far larger than the rest.

Example of the tone and shape wanted:
"Pharmaceutical names keep coming back in this week's cluster buys, with CYBN, RLMD and QNRX all drawing several independent buyers. LILA has the largest cluster total at $47.8 million across six insiders, ahead of QNRX at $21.3 million, while ANGX drew the most insiders, with nine."

Describe only what the rows show — no motives, forecasts, or buy/sell language. Quote every dollar figure exactly as it appears in a single row (you may shorten it, e.g. $18.73 million); never add rows together or compute totals of your own. Call something the largest, highest, broadest or most only if it is first in the RANKING, name its ticker in the same sentence, and never rank inside a smaller group (no "largest outside of funds"). Return the paragraph alone, with no heading, label, or markdown.`;
}

/** Thrown when the API responds but the payload isn't usable. */
export class BriefError extends Error {}

/**
 * Pull the text out of a Gemini response.
 * Exported so the parsing is testable without a network call — this is the part
 * most likely to break when the provider changes its response shape.
 */
export function extractText(payload: unknown): string {
  const candidates = (payload as { candidates?: unknown[] })?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    // A blocked prompt returns no candidates but does explain itself.
    const reason = (payload as { promptFeedback?: { blockReason?: string } })?.promptFeedback
      ?.blockReason;
    throw new BriefError(reason ? `blocked: ${reason}` : "no candidates in response");
  }
  const parts = (candidates[0] as { content?: { parts?: { text?: string }[] } })?.content?.parts;
  const text = parts
    ?.map((p) => p?.text ?? "")
    .join("")
    .trim();
  if (!text) throw new BriefError("empty text in response");
  return text;
}

/**
 * Whether the text reads as a finished thought.
 *
 * Hitting the token ceiling truncates mid-sentence — one run ended on
 * "...belonged to GPI, where 10% owner". That text is long enough to pass a
 * simple length check but is visibly broken on the page, so require terminal
 * punctuation as well.
 */
export function looksComplete(text: string): boolean {
  return /[.!?]["')\]]?$/.test(text.trim());
}

/**
 * Strip artefacts the model adds despite the prompt: surrounding quotes, a
 * leading label, stray markdown emphasis. Cheaper and more predictable than
 * re-prompting.
 */
export function tidy(text: string): string {
  return text
    .replace(/^```[a-z]*\n?|```$/g, "")
    .replace(/^\s*(brief|summary)\s*:\s*/i, "")
    .replace(/\*\*/g, "")
    .replace(/^["']|["']$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function writeBrief(feed: Feed, apiKey: string): Promise<Brief> {
  const res = await fetch(`${ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: buildPrompt(feed) }] }],
      generationConfig: {
        // Low but not zero: deterministic enough to be reproducible, varied
        // enough that consecutive days don't read identically.
        temperature: 0.3,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      },
    }),
  });

  if (!res.ok) {
    // 429 is the free-tier quota; surface it plainly so the workflow log says why.
    const detail = res.status === 429 ? "rate limited / quota exhausted" : await res.text();
    throw new BriefError(`gemini ${res.status}: ${detail.slice(0, 200)}`);
  }

  return {
    text: tidy(extractText(await res.json())),
    generatedAt: new Date().toISOString(),
    model: MODEL,
  };
}
