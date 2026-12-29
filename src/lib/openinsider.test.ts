import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanTicker, filingLagOk } from "./openinsider";

describe("filingLagOk", () => {
  it("keeps timely filings (within the 2-day rule + buffer)", () => {
    expect(filingLagOk("2026-06-16", "2026-06-15")).toBe(true);
    expect(filingLagOk("2026-06-16", "2026-06-02")).toBe(true); // 14 days, at the edge
  });

  it("drops stale/anomalous filings (the TSM case: traded Mar, filed Jun)", () => {
    expect(filingLagOk("2026-06-16", "2026-03-30")).toBe(false);
  });

  it("keeps a row when a date can't be parsed (don't over-filter)", () => {
    expect(filingLagOk("", "2026-06-15")).toBe(true);
  });
});

describe("cleanTicker", () => {
  it("extracts the symbol from an anchor cell", () => {
    expect(cleanTicker('<a href="/AAPL">AAPL</a>', "Apple Inc.")).toBe("AAPL");
  });

  it("strips tooltip markup and keeps the text after the last '>'", () => {
    expect(cleanTicker('<font color="red">tooltip junk>NVDA', "Nvidia Corp")).toBe("NVDA");
  });

  it("trims surrounding whitespace", () => {
    expect(cleanTicker("  MSFT  ", "Microsoft Corp")).toBe("MSFT");
  });

  // 28 December 2026: the page showed Nano Labs' price of $0.85 next to VineBrook's $17.75, "−95%".
  it("knows that NA means \"none\", except for the company that really trades as NA", () => {
    expect(cleanTicker('<a href="/NA">NA</a>', "Vinebrook Homes Trust, Inc.")).toBe("");
    expect(cleanTicker("N/A", "Some Private Fund")).toBe("");
    expect(cleanTicker("NONE", "Some Private Fund")).toBe("");
    expect(cleanTicker('<a href="/NA">NA</a>', "Nano Labs Ltd")).toBe("NA");
  });
});

// Real rows of openinsider.com, newest filing first. Behind the shares held stands how: in the
// person's own name (direct) or through a fund, a company or a relative (indirect).
const cells = (row: string) => row.trim().split(" | ");

function purchasesTable(rows: string[]): string {
  const trs = rows.map((row) => {
    const [filed, trade, ticker, company, who, title, price, qty, owned, how, dOwn, value] = cells(row);
    return `<tr><td></td><td><div><a href="http://www.sec.gov/x.xml">${filed}</a></div></td><td><div>${trade}</div></td>
      <td><b> <a href="/${ticker}" onmouseover="Tip('<img src=\\'https://x/?chart=${ticker}\\'>', DELAY, 1)">${ticker}</a></b></td>
      <td><a href="/${ticker}">${company}</a></td><td><a href="/insider/x/1" title="${owned} ${how} shares\n1 Main Street">${who}</a></td>
      <td>${title}</td><td>P - Purchase</td><td>${price}</td><td>${qty}</td><td>${owned}</td><td>${dOwn}</td><td>${value}</td></tr>`;
  });
  return `<table width="100%" class="tinytable"><thead><tr><th>X</th></tr></thead><tbody>${trs.join("\n")}</tbody></table>`;
}

/** The individual purchases on our page, made from these rows of the source. */
async function bigBuys(...rows: string[]) {
  vi.stubGlobal("fetch", async (url: string) => new Response(purchasesTable(url.includes("cluster") ? [] : rows)));
  vi.resetModules(); // the report is kept in memory for half an hour
  const { getInsiderReport } = await import("./openinsider");
  return (await getInsiderReport()).bigBuys;
}

describe("one row for each purchase, not for each filing", () => {
  afterEach(() => vi.unstubAllGlobals());

  // The brief of 28 December 2026 called these two rows "two separate transactions of that exact amount".
  it("shows a fund's purchase once when its person on the board files it too", async () => {
    const rows = await bigBuys(
      "2026-12-23 17:38:50 | 2026-12-21 | PRLD | Prelude Therapeutics Inc | Bonita David P | Dir, 10% | $4.00 | +2,000,000 | 2,902,426 | indirect | +222% | +$8,000,000",
      "2026-12-23 17:35:49 | 2026-12-21 | PRLD | Prelude Therapeutics Inc | Orbimed Advisors LLC | Dir, 10% | $4.00 | +2,000,000 | 2,902,426 | indirect | +222% | +$8,000,000",
    );
    expect(rows).toEqual([
      {
        filingDate: "2026-12-23",
        tradeDate: "2026-12-21",
        ticker: "PRLD",
        company: "Prelude Therapeutics Inc",
        insiders: "Bonita David P and Orbimed Advisors LLC",
        title: "Dir, 10%",
        price: "$4.00",
        qty: "+2,000,000",
        deltaOwn: "+222%",
        value: "+$8,000,000",
      },
    ]);
  });

  it.each([
    ["a holding company and its director, who controls more shares", "Juniper Capital IV Gp, L.P. and Geiser Edward", "Dir, 10%", [
      "2026-11-24 17:00:28 | 2026-11-23 | PED | Pedevco Corp | Juniper Capital IV Gp, L.P. | 10% | $10.57 | +22,000 | 1,717,432 | indirect | +1% | +$232,540",
      "2026-11-24 17:00:12 | 2026-11-23 | PED | Pedevco Corp | Geiser Edward | Dir, 10% | $10.57 | +22,000 | 6,900,668 | indirect | 0% | +$232,540",
    ]],
    ["two funds with the same name", "Ares Management LLC", "10%", [
      "2026-12-04 16:31:12 | 2026-12-02 | CTEV | Claritev Corp | Ares Management LLC | 10% | $20.50 | +200,000 | 2,263,105 | indirect | +10% | +$4,100,000",
      "2026-12-04 16:30:27 | 2026-12-02 | CTEV | Claritev Corp | Ares Management LLC | 10% | $20.50 | +200,000 | 2,263,105 | indirect | +10% | +$4,100,000",
    ]],
    ["a fund and the firm that runs it", "Topline Capital Partners, LP and Topline Capital Management, LLC", "See Explanation in Footnotes, 10%", [
      "2026-12-18 16:51:46 | 2026-12-17 | ZVIA | Zevia Pbc | Topline Capital Partners, LP | 10% | $0.78 | +1,490,423 | 9,179,243 | direct | +19% | +$1,156,442",
      "2026-12-18 16:39:31 | 2026-12-17 | ZVIA | Zevia Pbc | Topline Capital Management, LLC | See Explanation in Footnotes | $0.78 | +1,490,423 | 9,179,243 | indirect | +19% | +$1,156,442",
    ]],
    ["three partners, one of them with four shares more", "Kuba Shaul, Shemesh Avraham and Ressler Richard S", "Dir", [
      "2026-12-22 21:50:08 | 2026-12-18 | CMCT | Creative Media & Community Trust Corp | Kuba Shaul | Dir | $5.82 | +438,712 | 808,991 | indirect | +118% | +$2,553,932",
      "2026-12-22 21:49:31 | 2026-12-18 | CMCT | Creative Media & Community Trust Corp | Shemesh Avraham | Dir | $5.82 | +438,712 | 808,991 | indirect | +118% | +$2,553,932",
      "2026-12-22 21:48:46 | 2026-12-18 | CMCT | Creative Media & Community Trust Corp | Ressler Richard S | Dir | $5.82 | +438,712 | 808,995 | indirect | +118% | +$2,553,932",
    ]],
  ])("one purchase: %s", async (_, insiders, title, filings) => {
    expect(await bigBuys(...filings)).toMatchObject([{ insiders, title }]);
  });

  it("takes a corrected filing instead of the first one, also when the price changed", async () => {
    const rows = await bigBuys(
      "2026-12-28 16:20:30 | 2026-12-22 | BNC | Bnb Standard Corp | Yzilabs Management Ltd. | 10% | $2.88 | +482,694 | 10,232,439 | direct | +5% | +$1,391,969",
      "2026-12-28 10:44:11 | 2026-12-22 | BNC | Bnb Standard Corp | Yzilabs Management Ltd. | 10% | $2.91 | +482,694 | 10,232,439 | direct | +5% | +$1,405,484",
    );
    expect(rows).toMatchObject([{ insiders: "Yzilabs Management Ltd.", price: "$2.88", value: "+$1,391,969" }]);
  });

  // The same number of shares at the same price is often just an offering with a round amount for each.
  it.each([
    ["two bosses", [
      "2026-12-22 16:18:39 | 2026-12-18 | XZO | Exzeo Group, Inc. | Baker Brook Armstrong | GC | $13.94 | +10,020 | 251,435 | direct | +4% | +$139,679",
      "2026-12-22 16:17:26 | 2026-12-18 | XZO | Exzeo Group, Inc. | Bulku Suela | CFO | $13.94 | +10,020 | 317,283 | direct | +3% | +$139,679",
    ]],
    ["a boss who owns more than 10%, and the president", [
      "2026-12-18 08:36:17 | 2026-12-17 | LIS | Lis Technologies Inc | Yu Jiang | CEO, COB, 10% | $6.00 | +41,000 | 7,841,000 | indirect | +1% | +$246,000",
      "2026-12-18 08:34:18 | 2026-12-17 | LIS | Lis Technologies Inc | Liebenberg Christo Johannes | Pres | $6.00 | +41,000 | 2,441,000 | direct | +2% | +$246,000",
    ]],
    ["three bosses who held the same before", [
      "2026-08-12 21:41:10 | 2026-08-03 | HEPA | Hepion Pharmaceuticals, Inc. | Stetz Gary S. | Interim CEO | $0.05 | +2,000,000 | 3,250,000 | direct | +160% | +$100,000",
      "2026-08-12 21:39:18 | 2026-08-03 | HEPA | Hepion Pharmaceuticals, Inc. | Purcell Michael J. | Dir | $0.05 | +2,000,000 | 3,250,000 | direct | +160% | +$100,000",
      "2026-08-12 21:36:31 | 2026-08-03 | HEPA | Hepion Pharmaceuticals, Inc. | Appajosyula Sireesh | COO | $0.05 | +2,000,000 | 3,250,000 | direct | +160% | +$100,000",
    ]],
    ["two directors who held nothing before", [
      "2026-09-22 11:23:05 | 2026-09-18 | BBD | Bank Bradesco | Caffarelli Paulo Rogerio | Dir | $17.98 | +31,266 | 31,266 | direct | New | +$562,163",
      "2026-09-22 09:16:40 | 2026-09-18 | BBD | Bank Bradesco | Nunes Regina Helena Jorge | Dir | $17.98 | +31,266 | 31,266 | direct | New | +$562,163",
    ]],
  ])("keeps the purchases of different people apart: %s", async (_, filings) => {
    expect((await bigBuys(...filings)).map((r) => r.insiders)).toEqual(filings.map((f) => cells(f)[4]));
  });

  it("still fills the table with 25 purchases", async () => {
    const twice = (i: number) => {
      const buy = `2026-12-22 | T${i}X | Company ${i} | Fund ${i} LLC | 10% | $5.00 | +10,000 | 500,000 | indirect | +2% | +$50,000`;
      return [`2026-12-23 12:00:00 | ${buy}`, `2026-12-23 11:00:00 | ${buy}`];
    };
    const rows = await bigBuys(...Array.from({ length: 30 }, (_, i) => twice(i)).flat());
    expect(rows.map((r) => r.ticker)).toEqual(Array.from({ length: 25 }, (_, i) => `T${i}X`));
  });
});
