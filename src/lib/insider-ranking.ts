// Works out who is first in the insider tables, so the LLM doesn't have to.
//
// Almost every brief says "the largest" or "the most buyers". That is a question
// for code, not for a language model. The result goes two ways: into the prompt
// (brief.ts) and into the check before publishing (brief-check.ts).

import type { InsiderBuy, InsiderReport } from "./openinsider";

/** The two tables on the insiders page. */
export type Feed = Pick<InsiderReport, "clusterBuys" | "bigBuys">;

/** One place in a ranking. Equal values share a place. */
export interface Place {
  value: number;
  /** A company that isn't listed stands here by its name: "Vinebrook Homes Trust". */
  tickers: string[];
}

export interface Ranking {
  /** Cluster table, by total dollars. */
  group: Place[];
  /** Cluster table, by number of insiders. */
  buyers: Place[];
  /** Individual purchases, by dollars. */
  single: Place[];
}

/** "+$4,941,950" → 4941950. Returns null when the cell isn't a dollar value. */
export function parseValue(cell: string): number | null {
  const n = Number(cell.replace(/[^0-9.]/g, ""));
  return cell.includes("$") && Number.isFinite(n) && n > 0 ? n : null;
}

/** "3 insiders" → 3. Returns null for a person's name. */
export function parseCount(cell: string): number | null {
  const m = cell.match(/^(\d+) insiders?$/i);
  return m ? Number(m[1]) : null;
}

function places(rows: InsiderBuy[], read: (row: InsiderBuy) => number | null): Place[] {
  const byValue = new Map<number, Set<string>>();
  for (const row of rows) {
    const value = read(row);
    if (value === null) continue;
    const name = row.ticker.toUpperCase() || row.company.split(",")[0];
    byValue.set(value, (byValue.get(value) ?? new Set()).add(name));
  }
  return [...byValue]
    .sort(([a], [b]) => b - a)
    .map(([value, tickers]) => ({ value, tickers: [...tickers] }));
}

export function rankFeed({ clusterBuys, bigBuys }: Feed): Ranking {
  return {
    group: places(clusterBuys, (r) => parseValue(r.value)),
    buyers: places(clusterBuys, (r) => parseCount(r.insiders)),
    single: places(bigBuys, (r) => parseValue(r.value)),
  };
}
