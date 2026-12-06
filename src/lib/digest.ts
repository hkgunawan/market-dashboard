// The daily Telegram message: what changed on the watchlist since the previous scan, insider buys
// of those symbols, earnings in the next days, and each symbol's trend. Plain text from pure
// functions, so it can be tested; scripts/send-digest.ts fetches the data and sends it.
//
// The repo and its logs are public: nothing here prints, and the script must never print the text.

import { findSignal, type SignalsFile, type SymbolSignal } from "./flips";
import type { InsiderBuy, InsiderReport } from "./openinsider";
import type { EarningsInfo } from "./finnhub";
import type { Trend } from "./indicators";

export const SITE = "https://markets.hendragunawan.com";
export const EARNINGS_DAYS = 3;
const MAX_INSIDER_LINES = 10;

export interface EarningsCheck {
  infos: EarningsInfo[];
  /** Symbols whose earnings could not be checked, so "none" isn't claimed for them. */
  failed: string[];
}

export interface DigestInput {
  /** In the site's notation: AAPL, BTC-USD. */
  watchlist: string[];
  signals: SignalsFile;
  /** The scan before this one. null when it isn't known. */
  previous: SignalsFile | null;
  /** null: the source didn't answer. */
  insiders: InsiderReport | null;
  /** null: no key, or no answer at all. */
  earnings: EarningsCheck | null;
  scanFailed: boolean;
  now: Date;
}

export interface Change {
  symbol: string;
  trend: Trend;
  flippedAt: string | null;
  weekly: Trend | null;
}

const utcDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, days: number) => utcDay(new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000));

// Our own names, not Intl's: its data differs between installs ("Sept" on this PC, maybe "Sep"
// on GitHub's runner), and the message must read the same everywhere.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const at = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** "Fri 4 Dec" for a trading day (UTC). */
export function fmtDay(iso: string): string {
  const d = at(iso);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

// "3 Sep", or "4 May 2025" when it isn't the year of `ref`
function fmtSince(iso: string, ref: string): string {
  const d = at(iso);
  const year = iso.slice(0, 4) === ref.slice(0, 4) ? "" : ` ${d.getUTCFullYear()}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}`;
}

// Jakarta is UTC+7 all year, without daylight saving.
const JAKARTA_MS = 7 * 3_600_000;
const jakartaDate = (now: Date) => utcDay(new Date(now.getTime() + JAKARTA_MS));

/** Night in Jakarta, 22:00 to 08:00: the message then arrives without a sound. */
export function isQuietHours(now: Date): boolean {
  const hour = new Date(now.getTime() + JAKARTA_MS).getUTCHours();
  return hour >= 22 || hour < 8;
}

/** "+$1,234,567" (openinsider's form) as "$1.2M". */
export function money(value: string): string {
  const n = Number(value.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n === 0) return value.replace(/^\+/, "");
  if (n >= 1e9) return `$${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}K`;
  return `$${Math.round(n)}`;
}

/**
 * Daily trends of the watchlist that are not what they were in the previous scan. Compared with
 * the previous file, not with "flipped today", so a weekend doesn't repeat Friday three times
 * and a day without a scan doesn't hide a change.
 */
export function changesSince(watchlist: string[], signals: SignalsFile, previous: SignalsFile | null): Change[] {
  const changes: Change[] = [];
  for (const symbol of watchlist) {
    const now = findSignal(symbol, signals);
    if (!now || now.daily.trend == null) continue;
    const before = previous && findSignal(symbol, previous);
    const changed = before
      ? before.daily.trend != null && before.daily.trend !== now.daily.trend
      : now.daily.flippedAt === now.asOf; // no earlier scan to compare with: only today's flip counts
    if (changed) changes.push({ symbol, trend: now.daily.trend, flippedAt: now.daily.flippedAt, weekly: now.weekly.trend });
  }
  return changes;
}

const arrow = (t: Trend) => (t === 1 ? "▲ up" : "▼ down");

function insiderLines(report: InsiderReport, watchlist: string[], since: string): string[] {
  const wanted = new Set(watchlist);
  const fresh = (b: InsiderBuy) => wanted.has(b.ticker) && b.filingDate >= since;
  const lines: string[] = [];
  const clustered = new Set<string>();
  for (const b of report.clusterBuys.filter(fresh)) {
    clustered.add(`${b.ticker} ${b.filingDate}`);
    lines.push(`${b.ticker}: ${b.insiders} bought ${money(b.value)} (filed ${fmtDay(b.filingDate)})`);
  }
  // a cluster row already sums up the single buys of the same filing day
  for (const b of report.bigBuys.filter(fresh)) {
    if (clustered.has(`${b.ticker} ${b.filingDate}`)) continue;
    const who = b.title ? `${b.insiders} (${b.title})` : b.insiders;
    lines.push(`${b.ticker}: ${who} bought ${money(b.value)} (filed ${fmtDay(b.filingDate)})`);
  }
  if (lines.length > MAX_INSIDER_LINES) {
    const more = lines.length - MAX_INSIDER_LINES;
    return [...lines.slice(0, MAX_INSIDER_LINES), `…and ${more} more on the insider page`];
  }
  return lines;
}

const WHEN: Record<string, string> = { bmo: ", before the open", amc: ", after the close" };

function listLine(symbol: string, s: SymbolSignal | null): string {
  if (!s) return `${symbol}: not scanned (only the symbols on the Flips board are)`;
  if (s.daily.trend == null) return `${symbol}: no trend yet`;
  const since = s.daily.flippedAt ? ` since ${fmtSince(s.daily.flippedAt, s.asOf)}` : "";
  const weekly = s.weekly.trend == null ? "" : ` · weekly ${s.weekly.trend === 1 ? "▲" : "▼"}`;
  return `${symbol} ${arrow(s.daily.trend)}${since}${weekly}`;
}

export function buildDigest(input: DigestInput): string {
  const { watchlist, signals, previous, insiders, earnings, scanFailed, now } = input;
  const rows = watchlist.map((symbol) => ({ symbol, s: findSignal(symbol, signals) }));
  const out: string[] = [`Markets · ${fmtDay(jakartaDate(now))}`];

  // which trading day the numbers are from: the US and crypto keep different calendars
  const newest = (crypto: boolean) =>
    rows.filter((r) => r.s && (r.s.class === "crypto") === crypto).map((r) => r.s!.asOf).sort().at(-1);
  const us = newest(false);
  const crypto = newest(true);
  const asOf = [us && `US to ${fmtDay(us)}`, crypto && `crypto to ${fmtDay(crypto)}`].filter(Boolean).join(" · ");
  if (asOf) out.push(`Prices: ${asOf}`);
  if (scanFailed) out.push(`⚠️ Today's scan failed. This is the data of ${fmtDay(utcDay(new Date(signals.generatedAt)))}.`);

  out.push("", "What changed since the last scan");
  const changes = scanFailed ? [] : changesSince(watchlist, signals, previous);
  if (scanFailed) out.push("No new scan, so no changes.");
  else if (changes.length === 0) out.push("Nothing changed on your list.");
  for (const c of changes) {
    const weekly = c.weekly == null ? "" : `, weekly ${c.weekly === c.trend ? "agrees" : "doesn't agree"}`;
    const day = c.flippedAt ? ` on ${fmtDay(c.flippedAt)}` : "";
    out.push(`• ${c.symbol} turned ${c.trend === 1 ? "up ▲" : "down ▼"}${day}${weekly}`);
  }

  out.push("", "Insider buys on your list");
  if (!insiders) out.push("The insider source didn't answer today.");
  else {
    const since = previous ? utcDay(new Date(previous.generatedAt)) : addDays(utcDay(now), -3);
    const lines = insiderLines(insiders, watchlist, since);
    out.push(...(lines.length ? lines.map((l) => `• ${l}`) : ["None filed since the last scan."]));
  }

  out.push("", `Earnings in the next ${EARNINGS_DAYS} days`);
  if (!earnings) out.push("Couldn't check today.");
  else {
    const today = utcDay(now);
    const last = addDays(today, EARNINGS_DAYS);
    const soon = earnings.infos
      .filter((e) => e.nextDate && e.nextDate >= today && e.nextDate <= last && watchlist.includes(e.symbol))
      .sort((a, b) => a.nextDate!.localeCompare(b.nextDate!));
    out.push(...(soon.length ? soon.map((e) => `• ${e.symbol}: ${fmtDay(e.nextDate!)}${WHEN[e.nextHour ?? ""] ?? ""}`) : ["None on your list."]));
    if (earnings.failed.length) out.push(`Couldn't check: ${earnings.failed.join(", ")}`);
  }

  out.push("", "Your list", ...rows.map((r) => listLine(r.symbol, r.s)), "", `${SITE}/flips`);
  return out.join("\n");
}
