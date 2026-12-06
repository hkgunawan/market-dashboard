import raw from "../data/universe.json";

// index: QQQ and SPY, US-listed funds that follow the Nasdaq 100 and the S&P 500. They keep the
// US calendar, like the stocks and the metal ETFs.
export type AssetClass = "equity" | "metal" | "crypto" | "index";

export interface UniverseEntry {
  symbol: string;
  name: string;
  class: AssetClass;
  /** Delisted or permanently unavailable. Kept for the record, skipped by the
   *  scanner, and excluded from the success-rate floor so index churn cannot
   *  slowly starve the error budget. */
  knownDead?: boolean;
}

export const UNIVERSE: UniverseEntry[] = raw as UniverseEntry[];

export function liveUniverse(): UniverseEntry[] {
  return UNIVERSE.filter((e) => !e.knownDead);
}
