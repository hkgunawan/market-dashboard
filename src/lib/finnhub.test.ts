import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { searchSymbol } from "./finnhub";

// Real answers of 4 December 2026, shortened. The name search is the second choice: it only
// runs for companies whose number OpenFIGI doesn't know.
const ANSWERS: Record<string, [symbol: string, description: string][]> = {
  ALCON: [
    ["ALC.SW", "Alcon AG"],
    ["FBYD", "Falcon's Beyond Global Inc"],
    ["FLCN.V", "Falcon Energy Materials PLC"],
  ],
  AES: [
    ["AES.HM", "AES CORP"],
    ["AES", "The AES Corporation"],
  ],
  "BENDING SPOONS SPA": [["BSP", "Bending Spoons SpA"]],
};

beforeEach(() => {
  vi.stubEnv("FINNHUB_API_KEY", "k");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const found = ANSWERS[new URL(url).searchParams.get("q")!] ?? [];
      return new Response(
        JSON.stringify({ result: found.map(([symbol, description]) => ({ symbol, description, type: "Common Stock" })) })
      );
    })
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("searchSymbol", () => {
  it("finds the US ticker of a company", async () => {
    expect(await searchSymbol("AES CORP")).toBe("AES");
    expect(await searchSymbol("BENDING SPOONS SPA")).toBe("BSP");
  });

  // "alcon" is inside "falcon's", so Alcon got the ticker of a company that builds theme parks
  it("prefers no ticker to a wrong one", async () => {
    expect(await searchSymbol("ALCON AG")).toBeNull();
  });
});
