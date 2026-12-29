import { describe, it, expect } from "vitest";
import {
  extractText, tidy, buildPrompt, toPromptRows, looksComplete, briefAgeDays, BriefError,
} from "./brief";
import type { InsiderBuy } from "./openinsider";

const row = (over: Partial<InsiderBuy> = {}): InsiderBuy => ({
  filingDate: "2026-09-11",
  tradeDate: "2026-09-10",
  ticker: "CYBN",
  company: "Cybin Inc.",
  insiders: "2 insiders",
  title: "Pharmaceutical Preparations",
  price: "$12.35",
  qty: "400,000",
  deltaOwn: "+5%",
  value: "+$4,941,950",
  ...over,
});

describe("extractText", () => {
  it("pulls the text out of a normal response", () => {
    const payload = { candidates: [{ content: { parts: [{ text: "Insider buying clustered." }] } }] };
    expect(extractText(payload)).toBe("Insider buying clustered.");
  });

  it("joins multi-part responses", () => {
    const payload = { candidates: [{ content: { parts: [{ text: "One. " }, { text: "Two." }] } }] };
    expect(extractText(payload)).toBe("One. Two.");
  });

  it("explains itself when the prompt was blocked", () => {
    // A safety block returns no candidates but names the reason — surface it
    // rather than reporting a generic failure.
    expect(() => extractText({ promptFeedback: { blockReason: "SAFETY" } })).toThrow(
      /blocked: SAFETY/,
    );
  });

  it("throws on an empty or malformed payload rather than returning ''", () => {
    expect(() => extractText({})).toThrow(BriefError);
    expect(() => extractText({ candidates: [] })).toThrow(BriefError);
    expect(() => extractText({ candidates: [{ content: { parts: [{ text: "  " }] } }] })).toThrow(
      /empty text/,
    );
  });
});

describe("tidy", () => {
  it("strips a code fence the model wasn't asked for", () => {
    expect(tidy("```\nPharma led the week.\n```")).toBe("Pharma led the week.");
  });

  it("strips a leading label", () => {
    expect(tidy("Brief: Pharma led the week.")).toBe("Pharma led the week.");
    expect(tidy("Summary: Pharma led the week.")).toBe("Pharma led the week.");
  });

  it("strips wrapping quotes and markdown bold", () => {
    expect(tidy('"**Pharma** led the week."')).toBe("Pharma led the week.");
  });

  it("collapses newlines so the paragraph lays out in one block", () => {
    expect(tidy("Pharma led\nthe   week.")).toBe("Pharma led the week.");
  });

  it("leaves clean prose untouched", () => {
    const clean = "Three Cybin executives bought independently across two days.";
    expect(tidy(clean)).toBe(clean);
  });
});

describe("looksComplete", () => {
  it("accepts a finished paragraph", () => {
    expect(looksComplete("Pharma names dominated the week's cluster activity.")).toBe(true);
  });

  it("rejects the real truncation case — long enough to pass a length check, still broken", () => {
    // Actual output from a run that hit the token ceiling.
    expect(
      looksComplete(
        "Outsizing every cluster group, the single largest transaction belonged to GPI, where 10% owner",
      ),
    ).toBe(false);
  });

  it("allows a closing quote or bracket after the full stop", () => {
    expect(looksComplete('He called it "unusual."')).toBe(true);
    expect(looksComplete("Three insiders bought (per Form 4.)")).toBe(true);
  });

  it("accepts other terminal punctuation", () => {
    expect(looksComplete("Was it unusual?")).toBe(true);
  });

  it("ignores trailing whitespace", () => {
    expect(looksComplete("Ends properly.   ")).toBe(true);
  });
});

describe("briefAgeDays", () => {
  const brief = { text: "Three insiders bought.", generatedAt: "2026-11-29T07:30:00Z", model: "m" };

  it("counts the days since the brief was written", () => {
    expect(briefAgeDays(brief, new Date("2026-12-02T19:30:00Z"))).toBe(3.5);
  });

  it("treats a missing, empty or undated brief as infinitely old", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    expect(briefAgeDays(null, now)).toBe(Infinity);
    expect(briefAgeDays({ ...brief, text: "" }, now)).toBe(Infinity);
    expect(briefAgeDays({ ...brief, generatedAt: "soon" }, now)).toBe(Infinity);
  });
});

describe("toPromptRows", () => {
  it("sends only the fields the brief can mention, to keep the prompt small", () => {
    expect(toPromptRows([row()])).toBe(
      "CYBN | Cybin Inc. | 2 insiders | Pharmaceutical Preparations | $4,941,950",
    );
  });

  it("marks a company that has no ticker", () => {
    expect(toPromptRows([row({ ticker: "", company: "Vinebrook Homes Trust, Inc." })])).toMatch(/^— \| Vinebrook Homes Trust, Inc\. \| /);
  });

  it("handles an empty feed without producing a stray newline", () => {
    expect(toPromptRows([])).toBe("");
  });
});

describe("buildPrompt", () => {
  const prompt = buildPrompt({
    clusterBuys: [row()],
    bigBuys: [row({ ticker: "GME", company: "Gamestop Corp.", insiders: "Cohen Ryan" })],
  });

  it("includes both feeds", () => {
    expect(prompt).toContain("CYBN");
    expect(prompt).toContain("GME");
  });

  it("includes every row, so \"the largest\" is the largest of the whole table (v3)", () => {
    const rows = (prefix: string) => Array.from({ length: 25 }, (_, i) => row({ ticker: `${prefix}${i}X` }));
    const full = buildPrompt({ clusterBuys: rows("C"), bigBuys: rows("B") });
    for (const { ticker } of [...rows("C"), ...rows("B")]) expect(full).toContain(`\n${ticker} | `);
  });

  it("includes the finished ranking, largest first, whatever the order of the rows (v3)", () => {
    const ranked = buildPrompt({
      clusterBuys: [
        row({ ticker: "COHR", insiders: "3 insiders", value: "+$53,293,153" }),
        row({ ticker: "GNL", insiders: "8 insiders", value: "+$701,270" }),
        row({ ticker: "BORR", insiders: "2 insiders", value: "+$84,014,700" }),
      ],
      bigBuys: [row({ ticker: "LAKEX", insiders: "Clearlake", value: "+$9,900,000" })],
    });
    expect(ranked).toContain("largest cluster totals: BORR ($84,014,700); COHR ($53,293,153); GNL ($701,270)");
    expect(ranked).toContain("most insiders in one stock: GNL (8 insiders); COHR (3 insiders); BORR (2 insiders)");
    expect(ranked).toContain("largest individual purchases: LAKEX ($9,900,000)");
  });

  it("leaves a wide tie out of the ranking, because it says nothing", () => {
    const tie = Array.from({ length: 6 }, (_, i) => row({ ticker: `T${i}X`, insiders: "3 insiders" }));
    const { length } = buildPrompt({ clusterBuys: [row({ insiders: "9 insiders" }), ...tie], bigBuys: [] })
      .match(/most insiders in one stock: (.*)/)![1].split(";");
    expect(length).toBe(1);
  });

  // These assert the constraint is present, not its exact wording — the prompt
  // gets reworded when output quality needs tuning, and a brittle string match
  // would fail on a harmless edit while missing a genuine removal.
  it("forbids investment advice — the site is indicator output, not a buy list", () => {
    expect(prompt).toMatch(/buy\/sell language/i);
  });

  it("forbids speculation about motive or direction", () => {
    expect(prompt).toMatch(/no motives, forecasts/i);
  });

  it("forbids computed totals — the eval caught the model adding rows (v2)", () => {
    expect(prompt).toMatch(/never add rows together or compute totals/i);
  });

  it("asks for a bare paragraph, since the page renders it as prose", () => {
    expect(prompt).toMatch(/no heading, label, or markdown/i);
  });
});
