import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { checkBrief } from "./brief-check";
import type { InsiderReport } from "./openinsider";

// Ten real briefs of November 2026, replayed against the real tables of their day.
// They are the test set of the checker itself: what it must find in each one was
// first worked out by hand.
//
// Five went live. Five were held back, but for the wrong reason: the check read
// "Eric L Oliver" as the ticker L and "Saba Capital Management, L.P." as L.P.
// All ten have a "largest" or "most" that is wrong for the whole table, because
// the model saw only the 12 newest rows of each.

interface RealBrief {
  day: string;
  published: boolean;
  /** What the check said at the time. */
  heldBackFor?: string[];
  /** What it must say now, and nothing else. */
  expected: string[];
  text: string;
}

const evals = new URL("../../evals/", import.meta.url);
const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, evals), "utf8")) as T;

const briefs = read<RealBrief[]>("real-briefs.json");
const feedOf = (day: string) => read<InsiderReport>(`fixtures/${day}.json`);

describe("real briefs", () => {
  it.each(briefs)("$day: finds the wrong rankings and raises no false alarm", ({ day, text, expected }) => {
    expect(checkBrief(text, feedOf(day)).problems).toEqual(expected);
  });

  it.each(briefs)("$day: still finds a ticker that is not in its rows", ({ day, text }) => {
    const { problems } = checkBrief(`${text} NVDA drew three insiders.`, feedOf(day));
    expect(problems).toContain("unknown ticker: NVDA");
  });

  it.each(briefs)("$day: still finds a figure that was changed", ({ day, text }) => {
    const wrong = text.replace(/\$\d/, (m) => (m === "$9" ? "$8" : "$9"));
    const { problems } = checkBrief(wrong, feedOf(day));
    expect(problems.filter((p) => p.startsWith("figure not in data"))).toHaveLength(1);
  });
});
