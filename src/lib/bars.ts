import type { Candle } from "./yahoo";
import type { AssetClass } from "./universe";

/** YYYY-MM-DD in UTC. */
export function utcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** The Monday (UTC) of the ISO week containing `d`, as YYYY-MM-DD. */
export function isoWeekStartUtc(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = t.getUTCDay(); // 0 = Sunday
  const backToMonday = dow === 0 ? 6 : dow - 1;
  t.setUTCDate(t.getUTCDate() - backToMonday);
  return utcDate(t);
}

// New York closes at 16:00. One hour later the day counts as finished.
const US_DAY_DONE_HOUR = 17;

/** The date and hour on the clock in New York, with daylight saving. */
export function newYorkClock(now: Date): { day: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return { day: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) };
}

// Crypto trades 24/7, so at scan time the current UTC day is always partial.
// Equities and the metal ETFs are US-listed, so their day is partial until the
// New York close. The scan is scheduled after it, but GitHub can start a job
// many hours late, in the middle of the next session, so check the clock.
//
// The comparison is `>=`, not `==`. The scan can outlive the clock it was
// handed — it starts at 23:30 UTC and crypto is fetched ~35 minutes later, on
// the far side of midnight — so a bar can be dated *after* `now`. Such a bar
// is even less complete than today's, never more.
export function dropInProgressDaily(bars: Candle[], cls: AssetClass, now: Date): Candle[] {
  if (bars.length === 0) return bars;
  const last = utcDate(new Date(bars[bars.length - 1].time * 1000));
  const ny = newYorkClock(now);
  const inProgress = cls === "crypto" ? last >= utcDate(now) : last >= ny.day && ny.hour < US_DAY_DONE_HOUR;
  return inProgress ? bars.slice(0, -1) : bars;
}

// Twelve Data labels weekly bars by week start and includes the in-progress
// week. `>=` for the same reason as above: a Sunday run finishing on Monday
// sees a week that has not begun by its own clock.
export function dropInProgressWeekly(bars: Candle[], now: Date): Candle[] {
  if (bars.length === 0) return bars;
  const last = bars[bars.length - 1];
  const lastWeek = isoWeekStartUtc(new Date(last.time * 1000));
  return lastWeek >= isoWeekStartUtc(now) ? bars.slice(0, -1) : bars;
}
