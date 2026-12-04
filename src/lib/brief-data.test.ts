import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { saveSnapshot } from "../../scripts/lib/snapshot";
import { briefDataPath, type BriefFile } from "./brief";
import { checkBrief } from "./brief-check";
import type { InsiderReport } from "./openinsider";

// The brief is written once a day, and the tables below it are newer. On 4 December 2026 it
// named a purchase of $20.20 million that had left the table, and it looked like a mistake.
// So the page links to the filings that it was written from.

const root = new URL("../../", import.meta.url);
const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, root), "utf8"));

describe("the brief on the page", () => {
  const { brief } = read<BriefFile>("src/data/brief.json");

  it("has its filings in the repo, and passes the check against them", () => {
    const path = briefDataPath(brief);
    expect(existsSync(new URL(path, root)), path).toBe(true);
    expect(checkBrief(brief.text, read<InsiderReport>(path))).toMatchObject({ ok: true });
  });
});

describe("the saved filings of a day", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "snapshot-"));
    vi.useFakeTimers({ now: new Date("2026-12-03T23:59:59Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true });
  });

  const feed = (generatedAt: string) => ({ generatedAt, clusterBuys: [], bigBuys: [] }) as InsiderReport;
  const saved = (file: string | null) => JSON.parse(readFileSync(file!, "utf8")).generatedAt;

  it("only change together with the brief", () => {
    const brief = { generatedAt: new Date().toISOString() };
    expect(saved(saveSnapshot(feed("first try"), { dir }))).toBe("first try");
    expect(saved(saveSnapshot(feed("this one passed"), { brief, dir }))).toBe("this one passed");
    expect(saved(saveSnapshot(feed("a later run that failed"), { dir }))).toBe("this one passed");
  });

  it("belong to the day of the brief, also when the run goes over midnight", () => {
    const brief = { generatedAt: new Date().toISOString() };
    vi.setSystemTime(new Date("2026-12-04T00:00:01Z"));
    expect(basename(saveSnapshot(feed("x"), { brief, dir })!)).toBe("2026-12-03.json");
    expect(basename(saveSnapshot(feed("x"), { dir })!)).toBe("2026-12-04.json");
  });
});
