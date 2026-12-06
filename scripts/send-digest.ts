// Sends the daily Telegram message (src/lib/digest.ts). Runs in GitHub Actions after the scan,
// see .github/workflows/digest.yml.
//
// The repo and its logs are public, so this never prints the message, the watchlist or the token:
// only counts, and what went wrong. `--dry-run` prints the message instead of sending it, and is
// refused in CI for that reason.
//
//   TELEGRAM_BOT_TOKEN=… TELEGRAM_CHAT_ID=… ALERT_WATCHLIST=AAPL,NVDA npm run digest
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { buildDigest, isQuietHours, type EarningsCheck } from "../src/lib/digest";
import { getInsiderReport, type InsiderReport } from "../src/lib/openinsider";
import { getEarnings, type EarningsInfo } from "../src/lib/finnhub";
import { parseSymbols } from "../src/lib/symbols";
import { DEFAULT_WATCHLIST } from "../src/lib/watchlist";
import type { SignalsFile } from "../src/lib/flips";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILE = "src/data/signals.json";
const dryRun = process.argv.includes("--dry-run");

if (dryRun && process.env.CI) {
  console.error("--dry-run prints the message, and the logs of this repo are public. Not in CI.");
  process.exit(1);
}

const token = process.env.TELEGRAM_BOT_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
if (!dryRun && (!token || !chatId)) {
  console.log("Telegram is not set up: the secrets TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are missing. Nothing sent.");
  process.exit(0);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The scan before this one, from git, so "changed" means changed since the last message.
function previousSignals(): SignalsFile | null {
  try {
    const commits = execFileSync("git", ["log", "-n", "2", "--format=%H", "--", FILE], { cwd: ROOT, encoding: "utf8" })
      .trim()
      .split("\n");
    if (commits.length < 2) return null;
    const text = execFileSync("git", ["show", `${commits[1]}:${FILE}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return JSON.parse(text) as SignalsFile;
  } catch {
    return null; // then only today's flips count as changes
  }
}

async function insiders(): Promise<InsiderReport | null> {
  try {
    return await getInsiderReport();
  } catch {
    return null;
  }
}

// One symbol after the other: Finnhub's free plan allows 60 calls a minute, and each symbol is two.
async function earnings(symbols: string[]): Promise<EarningsCheck | null> {
  if (!process.env.FINNHUB_API_KEY) return null;
  const stocks = symbols.filter((s) => !s.endsWith("-USD"));
  const infos: EarningsInfo[] = [];
  const failed: string[] = [];
  for (const symbol of stocks) {
    try {
      const info = await getEarnings(symbol);
      if (info) infos.push(info); // null: a fund or a coin, nothing to report
    } catch {
      failed.push(symbol);
    }
    await sleep(1100);
  }
  if (stocks.length > 0 && failed.length === stocks.length) return null;
  return { infos, failed };
}

async function main() {
  const watchlist = parseSymbols(process.env.ALERT_WATCHLIST ?? null, 30);
  if (watchlist.length === 0) watchlist.push(...DEFAULT_WATCHLIST.map((w) => w.symbol));

  const conclusion = process.env.SCAN_CONCLUSION ?? "";
  const text = buildDigest({
    watchlist,
    signals: JSON.parse(readFileSync(join(ROOT, FILE), "utf8")) as SignalsFile,
    previous: previousSignals(),
    insiders: await insiders(),
    earnings: await earnings(watchlist),
    scanFailed: conclusion !== "" && conclusion !== "success",
    now: new Date(),
  });

  if (dryRun) {
    console.log(text);
    return;
  }

  const quiet = isQuietHours(new Date());
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_notification: quiet, link_preview_options: { is_disabled: true } }),
    signal: AbortSignal.timeout(20_000),
  });
  const answer = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!res.ok || !answer.ok) {
    // Telegram's description never contains the token, and the URL is not printed
    console.error(`Telegram refused the message: ${res.status} ${answer.description ?? ""}`);
    process.exit(1);
  }
  console.log(`Sent: ${text.split("\n").length} lines for ${watchlist.length} symbols${quiet ? ", without a sound (night in Jakarta)" : ""}.`);
}

main().catch((err) => {
  // GitHub hides secrets in logs too, but an error text is scrubbed here anyway
  const text = String((err as Error).message).replaceAll(token || "\u0000", "***");
  console.error(`The message was not sent: ${text}`);
  process.exit(1);
});
