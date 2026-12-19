import { describe, it, expect, vi } from "vitest";
import saved from "@/data/smart-money.json";
import { GET } from "./route";

describe("/api/smart-money", () => {
  it("sends the saved report at once, without asking the SEC", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("s-maxage=3600");
    expect(await res.json()).toEqual(saved);
    expect(fetched).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
