import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { checkBrief } from "./brief-check";
import { shownRows } from "./brief";
import type { InsiderReport } from "./openinsider";

// Replays real briefs against the real rows they were written from. In November
// 2026 the daily job held back these five, and all five were correct: the check
// read "Eric L Oliver" as the ticker L and "Saba Capital Management, L.P." as L.P.

interface FalseAlarm {
  day: string;
  saidToBeWrong: string[];
  text: string;
}

const evals = new URL("../../evals/", import.meta.url);
const read = <T>(path: string) => JSON.parse(readFileSync(new URL(path, evals), "utf8")) as T;

const alarms = read<FalseAlarm[]>("false-alarms.json");
const rowsOf = (day: string) => {
  const { clusterBuys, bigBuys } = read<InsiderReport>(`fixtures/${day}.json`);
  return shownRows(clusterBuys, bigBuys);
};

describe("briefs that were wrongly held back", () => {
  it.each(alarms)("$day passes now ($saidToBeWrong)", ({ day, text }) => {
    expect(checkBrief(text, rowsOf(day))).toEqual({ ok: true, problems: [] });
  });

  it.each(alarms)("$day still fails with a ticker that is not in its rows", ({ day, text }) => {
    const { problems } = checkBrief(`${text} NVDA drew three insiders.`, rowsOf(day));
    expect(problems).toEqual(["unknown ticker: NVDA"]);
  });

  it.each(alarms)("$day still fails when one figure is changed", ({ day, text }) => {
    const wrong = text.replace(/\$\d/, (m) => (m === "$9" ? "$8" : "$9"));
    expect(checkBrief(wrong, rowsOf(day)).ok).toBe(false);
  });
});
