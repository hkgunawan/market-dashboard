// Days are counted on the calendar. Dividing hours by 24 and rounding is a day off for half of
// every day: on 26 January at 13:00 the page called a report of the 27th "today".

import { newYorkClock } from "./bars";

/** From one date to another, both YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000; // both are midnight UTC, so this is a whole number
}

/** The date of a report is a day in New York, wherever the visitor is. */
export function daysUntilReport(date: string, now = new Date()): number {
  return daysBetween(newYorkClock(now).day, date);
}

export function whenLabel(date: string, now = new Date()): string {
  const d = daysUntilReport(date, now);
  if (d < 0) return "reported";
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d <= 14) return `in ${d}d`;
  return `in ${Math.round(d / 7)}w`;
}
