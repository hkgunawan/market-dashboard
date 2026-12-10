import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { FUNDS, REPORT_VERSION, buildSmartMoneyReport, quarterBefore } from "./edgar";

// On 4 December 2026 the page said "What 10 famous funds accumulated in the quarter ending
// 2026-09-30". But it compared the two newest reports of each fund, whatever their quarter.
// Scion had filed its last one a year before. Pershing Square's was from March, because
// another company of the group files for it now.

const Q3 = "2026-09-30";
const Q2 = "2026-06-30";
const Q1 = "2026-03-31";

interface Report {
  form?: string;
  period: string;
  filed?: string;
  shares: Record<string, number>; // company → shares
  price?: Record<string, number>; // company → price of one share, $100 when not given
  amendment?: "RESTATEMENT" | "NEW HOLDINGS";
}

const M = 1_000_000;
const both = (now: Record<string, number>, before: Record<string, number>): Report[] => [
  { period: Q3, shares: now },
  { period: Q2, shares: before },
];

const cusip = (company: string) => (/^\w{9}$/.test(company) ? company : company.toUpperCase().padEnd(9, "0"));
const table = (shares: Record<string, number>, price: Record<string, number> = {}) =>
  `<informationTable>${Object.entries(shares)
    .map(
      ([company, n]) =>
        `<ns1:infoTable><ns1:nameOfIssuer>${company}</ns1:nameOfIssuer><ns1:cusip>${cusip(company)}</ns1:cusip>` +
        `<ns1:value>${Math.round(n * (price[company] ?? 100))}</ns1:value><ns1:shrsOrPrnAmt><ns1:sshPrnamt>${n}</ns1:sshPrnamt>` +
        `<ns1:sshPrnamtType>SH</ns1:sshPrnamtType></ns1:shrsOrPrnAmt></ns1:infoTable>`
    )
    .join("")}</informationTable>`;

const TICKERS: Record<string, string> = { N3167Y103: "RACE", "037833100": "AAPL" };

// A small EDGAR: the reports of each fund, newest first, as the SEC lists them.
function edgar(reports: (cik: number) => Report[], refuse: (url: string) => boolean = () => false) {
  const acc = (i: number) => `0000000000-26-${String(900 - i).padStart(6, "0")}`;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (refuse(url)) return new Response("busy", { status: 503 });
      if (url.includes("openfigi")) {
        const jobs = JSON.parse(String(init?.body)) as { idType: string; idValue: string }[];
        return new Response(
          JSON.stringify(
            jobs.map(({ idType, idValue }) =>
              (idType === "ID_CINS") === /^[A-Z]/.test(idValue)
                ? { data: [{ ticker: TICKERS[idValue] ?? "X", marketSector: "Equity" }] }
                : { warning: "No identifier found." }
            )
          )
        );
      }
      const list = url.match(/CIK0*(\d+)\.json/);
      if (list) {
        const all = reports(Number(list[1]));
        return new Response(
          JSON.stringify({
            filings: {
              recent: {
                form: all.map((r) => r.form ?? "13F-HR"),
                accessionNumber: all.map((_, i) => acc(i)),
                reportDate: all.map((r) => r.period),
                filingDate: all.map((r) => r.filed ?? "2026-11-16"),
              },
            },
          })
        );
      }
      const [, cik, number, file] = url.match(/data\/(\d+)\/(\d+)\/(.+)$/)!;
      const all = reports(Number(cik));
      const report = all.find((_, i) => acc(i).replace(/-/g, "") === number)!;
      if (file === "index.json") {
        return new Response(JSON.stringify({ directory: { item: [{ name: "primary_doc.xml" }, { name: "table.xml" }] } }));
      }
      return new Response(
        file === "primary_doc.xml"
          ? `<coverPage><amendmentInfo><amendmentType>${report.amendment}</amendmentType></amendmentInfo></coverPage>`
          : table(report.shares, report.price)
      );
    })
  );
}

// The code waits between two requests to the SEC. Here the clock runs ahead.
async function report() {
  const running = buildSmartMoneyReport();
  running.catch(() => {});
  await vi.runAllTimersAsync();
  return running;
}

const [first, second] = FUNDS;
const bought = (r: Awaited<ReturnType<typeof report>>) =>
  Object.fromEntries(r.topAccumulated.map((s) => [s.name, s.buyers.map((b) => `${b.fund} ${b.type}`)]));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {}); // retry() logs every failed try
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("which quarter", () => {
  it("is the same for every fund, and a fund without a report for it doesn't count", async () => {
    edgar((cik) =>
      cik === first.cik
        ? [
            { form: "13F-NT", period: Q3, shares: {} }, // "another company reports for me"
            { period: Q1, shares: { Old: 2 * M } },
            { period: "2025-12-31", shares: {} },
          ]
        : both({ New: 2 * M }, {})
    );
    const r = await report();
    expect([r.asOfPeriod, r.comparedTo]).toEqual([Q3, Q2]);
    expect(Object.keys(bought(r))).toEqual(["New"]);
    expect(r.funds.filter((f) => f.missing)).toEqual([{ name: first.name, manager: first.manager, missing: "not filed" }]);
  });

  it("stays the old one until at least half of the funds have reported the new one", async () => {
    const early = (count: number) =>
      edgar((cik) => {
        const old: Report[] = [
          { period: Q2, shares: { Old: 2 * M } },
          { period: Q1, shares: {} },
        ];
        return FUNDS.slice(0, count).some((f) => f.cik === cik) ? [{ period: Q3, shares: { New: 2 * M } }, ...old] : old;
      });

    early(2);
    let r = await report();
    expect([r.asOfPeriod, r.comparedTo, r.funds.filter((f) => f.missing).length]).toEqual([Q2, Q1, 0]);
    expect(bought(r).Old).toHaveLength(FUNDS.length);

    const half = Math.ceil(FUNDS.length / 2);
    early(half);
    r = await report();
    expect([r.asOfPeriod, r.comparedTo]).toEqual([Q3, Q2]);
    expect(bought(r).New).toHaveLength(half);
  });

  it("knows the quarter before", () => {
    expect([Q3, Q2, Q1, "2025-12-31"].map(quarterBefore)).toEqual([Q2, Q1, "2025-12-31", "2025-09-30"]);
  });
});

// Pershing Square Inc. corrected its June report on 16 November 2026. Without the correction,
// its $10 billion of own shares would be the biggest new position of the quarter.
describe("a corrected report", () => {
  const withAmendment = (amendment: "RESTATEMENT" | "NEW HOLDINGS", shares: Record<string, number>) =>
    edgar((cik) =>
      cik === first.cik
        ? [
            { period: Q3, shares: { Own: 5 * M, Kept: 5 * M } },
            { form: "13F-HR/A", period: Q2, filed: "2026-11-16", shares, amendment },
            { period: Q2, filed: "2026-08-14", shares: { Kept: 5 * M } },
          ]
        : both({}, {})
    );

  it("replaces the first one", async () => {
    withAmendment("RESTATEMENT", { Own: 5 * M, Kept: 5 * M });
    expect(bought(await report())).toEqual({});
  });

  it("or only adds what was missing", async () => {
    withAmendment("NEW HOLDINGS", { Own: 5 * M });
    expect(bought(await report())).toEqual({});
  });
});

describe("the biggest new positions", () => {
  it("are sorted by the number next to them, which is only what was bought new", async () => {
    // Microsoft is new for one fund ($200 million), and another one adds $900 million
    edgar((cik) =>
      cik === first.cik
        ? both({ Microsoft: 2 * M, Visa: 5 * M }, {})
        : cik === second.cik
          ? both({ Microsoft: 10 * M }, { Microsoft: M })
          : both({}, {})
    );
    const { topNewPositions } = await report();
    expect(topNewPositions.map((s) => [s.name, s.estDollarsNew])).toEqual([
      ["Visa", 500 * M],
      ["Microsoft", 200 * M],
    ]);
  });
});

// NVIDIA split 10-for-1 in June 2024: a share closed at $903.56 on 28 March and at $123.54 on
// 28 June. Every fund that held it had ten times the shares without buying one, and the page
// counted that as buying 900% more.
describe("a stock split", () => {
  const nvidia = (before: number, after: number): Report[] => [
    { period: Q3, shares: { Nvidia: after }, price: { Nvidia: 123.54 } },
    { period: Q2, shares: { Nvidia: before }, price: { Nvidia: 903.56 } },
  ];

  it("is not buying, and the shares before it count ten times", async () => {
    edgar((cik) =>
      cik === first.cik
        ? nvidia(M, 10 * M) // did nothing
        : cik === second.cik
          ? nvidia(M, 13 * M) // bought 3 million of the new shares
          : both({}, {})
    );
    const r = await report();
    expect(bought(r)).toEqual({ Nvidia: [`${second.name} ADD`] });
    const [s] = r.topAccumulated;
    expect(s.buyers[0].pctChange).toBeCloseTo(30);
    expect(s.estDollarsAdded).toBeCloseTo(3 * M * 123.54);
    expect(s.estBuyPrice).toBeCloseTo((903.56 / 10 + 123.54) / 2); // the price before, in new shares
  });

  it("that no fund confirms is left out rather than guessed", async () => {
    // 13 times the shares and a share worth a seventh: a split plus buying, or buying into a crash?
    edgar((cik) => (cik === first.cik ? nvidia(M, 13 * M) : both({}, {})));
    expect(bought(await report())).toEqual({});
  });

  it("is never a fund that bought twice as many shares", async () => {
    edgar((cik) =>
      cik === first.cik
        ? [
            { period: Q3, shares: { Apple: 2 * M }, price: { Apple: 105 } },
            { period: Q2, shares: { Apple: M } },
          ]
        : both({}, {})
    );
    expect(bought(await report())).toEqual({ Apple: [`${first.name} ADD`] });
  });

  it("is not there when another fund still has the same number of shares", async () => {
    // a crash of 30% and a fund that doubled exactly: but a split would have changed every fund
    edgar((cik) =>
      cik === first.cik
        ? [
            { period: Q3, shares: { Tesla: 2 * M }, price: { Tesla: 70 } },
            { period: Q2, shares: { Tesla: M } },
          ]
        : cik === second.cik
          ? [
              { period: Q3, shares: { Tesla: 5 * M }, price: { Tesla: 70 } },
              { period: Q2, shares: { Tesla: 5 * M } },
            ]
          : both({}, {})
    );
    expect(bought(await report())).toEqual({ Tesla: [`${first.name} ADD`] });
  });
});

describe("the ticker of a company", () => {
  it("comes from its number, and foreign companies have another kind of number", async () => {
    edgar(() => both({ N3167Y103: 2 * M, "037833100": 3 * M }, {}));
    const { topAccumulated } = await report();
    expect(topAccumulated.map((s) => [s.cusip, s.ticker])).toEqual([
      ["037833100", "AAPL"],
      ["N3167Y103", "RACE"],
    ]);
  });
});

describe("the saved report", () => {
  it("gets a new version when its fields change: the page can't read an old one", async () => {
    edgar(() => both({ New: 2 * M }, {}));
    const r = await report();
    expect({ version: REPORT_VERSION, report: Object.keys(r), company: Object.keys(r.topNewPositions[0]) }).toEqual({
      version: 2,
      report: ["asOfPeriod", "comparedTo", "generatedAt", "funds", "topAccumulated", "topNewPositions"],
      company: [
        "name", "cusip", "ticker", "priceAtPeriod", "estBuyPrice",
        "buyers", "sellers", "score", "estDollarsAdded", "estDollarsNew",
      ],
    });
  });
});

describe("when the SEC doesn't answer", () => {
  it("asks again before it gives up on a fund", async () => {
    let refusals = 2;
    edgar(
      () => both({ New: 2 * M }, {}),
      (url) => url.includes(`/${second.cik}/`) && refusals-- > 0
    );
    const r = await report();
    expect(r.funds.every((f) => !f.missing)).toBe(true);
    expect(bought(r).New).toHaveLength(FUNDS.length);
  });

  it("names the fund that is missing, and shows the others", async () => {
    edgar(
      () => both({ New: 2 * M }, {}),
      (url) => url.includes(`/${second.cik}/`)
    );
    const r = await report();
    expect(r.funds.filter((f) => f.missing).map((f) => [f.name, f.missing])).toEqual([[second.name, "no answer"]]);
    expect(bought(r).New).toHaveLength(FUNDS.length - 1);
  });

  it("fails when there is nothing to show", async () => {
    edgar(
      () => [],
      (url) => url.includes("sec.gov")
    );
    await expect(report()).rejects.toThrow("no fund");
  });
});
