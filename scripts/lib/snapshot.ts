// Saves the insider feed a brief was written from, one file per UTC day, into
// evals/fixtures/. Those real feeds are the eval set for `npm run eval`, and the page links
// to the one of its brief.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { briefDataPath, type Brief } from "../../src/lib/brief";
import type { InsiderReport } from "../../src/lib/openinsider";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const FIXTURES = join(ROOT, "evals", "fixtures");

/**
 * Every day gets a feed, also when no brief passes. But once a brief is published, only the
 * next published one may replace its feed: otherwise the page would link to newer data.
 */
export function saveSnapshot(
  report: InsiderReport,
  { brief, dir = FIXTURES }: { brief?: Pick<Brief, "generatedAt">; dir?: string } = {},
): string | null {
  try {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, basename(briefDataPath(brief ?? { generatedAt: new Date().toISOString() })));
    if (existsSync(file) && !brief) return file;
    const { clusterBuys, bigBuys, generatedAt } = report;
    writeFileSync(file, `${JSON.stringify({ generatedAt, clusterBuys, bigBuys }, null, 2)}\n`);
    return file;
  } catch (err) {
    // A snapshot is for measurement only. Never let it stop the brief.
    console.error(`snapshot not saved: ${(err as Error).message}`);
    return null;
  }
}

export function loadSnapshots(): { name: string; report: InsiderReport }[] {
  let names: string[] = [];
  try {
    names = readdirSync(FIXTURES).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return [];
  }
  return names.map((name) => ({
    name,
    report: JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as InsiderReport,
  }));
}
