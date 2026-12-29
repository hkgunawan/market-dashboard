import { describe, it, expect } from "vitest";
import { utcDate } from "./bars";
import { daysBetween, daysUntilReport, whenLabel } from "./days";

describe("daysBetween", () => {
  it.each([
    ["2026-12-28", "2026-12-29", 1],
    ["2026-12-28", "2026-12-28", 0],
    ["2026-12-31", "2027-01-01", 1],
    ["2027-03-13", "2027-03-15", 2], // New York puts its clocks forward in between
    ["2027-01-28", "2027-01-27", -1],
  ])("%s to %s: %d", (from, to, days) => {
    expect(daysBetween(from, to)).toBe(days);
  });

  // "Days since flip" on the Flips page. GitHub once started the scan 19 hours late.
  it("doesn't depend on the hour at which the scan ran", () => {
    for (const at of ["2026-12-29T00:20:00Z", "2026-12-29T18:30:00Z"]) {
      expect(daysBetween("2026-12-28", utcDate(new Date(at))), at).toBe(1);
    }
  });
});

// Apple reports on 27 January 2027, after the New York close: 28 January, 04:30 in Jakarta.
// Until 29 December 2026 the page counted hours and rounded them, so it was a day early from noon on.
describe("whenLabel", () => {
  it.each([
    ["2027-01-26T13:00:00+07:00", "tomorrow"], // was "today"
    ["2027-01-27T13:00:00+07:00", "today"], // was "reported"
    ["2027-01-28T02:00:00+07:00", "today"], // the date in Jakarta is over, but the report isn't out
    ["2027-01-28T13:00:00+07:00", "reported"],
    ["2027-01-26T18:00:00-05:00", "tomorrow"],
    ["2027-01-27T09:00:00-05:00", "today"],
    ["2027-01-27T23:59:00-05:00", "today"],
    ["2027-01-13T12:00:00-05:00", "in 14d"],
    ["2027-01-06T12:00:00-05:00", "in 3w"],
  ])("at %s: %s", (now, label) => {
    expect(whenLabel("2027-01-27", new Date(now))).toBe(label);
  });

  it("counts whole days for the colour of a report that is close", () => {
    expect(daysUntilReport("2027-01-27", new Date("2027-01-19T23:00:00-05:00"))).toBe(8);
    expect(daysUntilReport("2027-01-27", new Date("2027-01-20T01:00:00-05:00"))).toBe(7);
  });
});
