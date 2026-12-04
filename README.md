# Markets

[![CI](https://github.com/hkgunawan/market-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/hkgunawan/market-dashboard/actions/workflows/ci.yml)

**Live: [markets.hendragunawan.com](https://markets.hendragunawan.com)**

A dashboard for gold, crypto, indices and stocks, running on free data and free hosting. One part needed more care than the rest: a short daily brief, written by an LLM. On a finance page a made-up number is worse than no text at all, so plain code checks every brief before it goes live.

I designed it and built it with Claude Code. Written specs, tests, CI and evals decide when something is done.

![The markets page: a watchlist and a gold chart with Supertrend and MACD](docs/markets.png)

| Page | What it shows |
|---|---|
| [Markets](https://markets.hendragunawan.com) | Your watchlist with charts: candles or Heikin Ashi, Supertrend and MACD, from 1 day to 5 years |
| [Signals](https://markets.hendragunawan.com/signals) | The same watchlist in one table: trend, momentum, and whether insiders or big funds are buying |
| [Flips](https://markets.hendragunawan.com/flips) | 105 symbols (the S&P 100, gold, silver, Bitcoin, Ethereum): which ones just changed trend, and does the weekly trend agree? |
| [Insider buys](https://markets.hendragunawan.com/insiders) | Company insiders who bought their own stock (SEC Form 4), with the daily brief on top |
| [Smart money](https://markets.hendragunawan.com/smart-money) | What well-known funds bought last quarter (SEC 13F) |
| [Earnings](https://markets.hendragunawan.com/earnings) | The next earnings dates for your watchlist, and who beat the estimates before |

## The daily brief: an LLM that has to prove its numbers

![The insider page: the brief says which model wrote it, when, and what was checked](docs/insiders.png)

Once a day, a job gives the newest insider purchases to Google Gemini and asks for one short paragraph. Then plain code compares the paragraph with the rows the model saw ([`brief-check.ts`](src/lib/brief-check.ts)):

- **Tickers:** every ticker must come from those rows.
- **Dollar figures:** every figure must match one row, within the rounding the sentence uses.
- **Rankings:** a sentence with "largest" or "most" must name the ticker that really is first. Code works that out, not the model.
- **Advice:** no recommendations and no price forecasts.

If something is wrong, the job tries again, up to four times. If nothing passes, the last good brief stays up. The result is saved in the repo, so visitors never cause an LLM call. The tables on the page move on during the day, so the brief links to the rows it was written from.

### Evals

The job also saves the data of each day in [`evals/fixtures`](evals/fixtures), so the evals run on real days, not on made-up examples. `npm run eval` writes the brief several times and scores every answer.

The first eval found a real problem: only 4 of 7 answers passed. The other 3 all said "$19.8 million", a number that is in no row, because the model had added two rows together. The next prompt told it to copy each figure from a single row and never add rows, and 5 of 5 passed. That is a small sample from one day: a good sign, not proof. All findings and limits are in [`evals/README.md`](evals/README.md).

### What went wrong after launch

On 3 December 2026 the page still showed the brief of 29 November. The first 80 daily runs were all green, but only 48 of them had published a new brief:

| Runs | Why there was no new brief | What changed |
|---|---|---|
| 26 | Gemini's free tier was overloaded, and the job asked only once | Up to four tries, over about 20 minutes |
| 5 | The check was wrong: it read "Eric **L** Oliver" and "Saba Capital Management, **L.P.**" as unknown tickers | Capital letters that come from the rows are accepted. The five briefs are now [test cases](src/lib/brief-replay.test.ts), with the real data of their day |
| 1 | The data source did not answer | The same four tries |

The bigger mistake was that nobody could see it. A job that keeps the old text and stays green looks the same as a job that works. Now the run fails when the brief is more than 3 days old, and that opens an alert.

### Real numbers, wrong sentence

The first brief after that fix passed every check, and it was still wrong. It said that COHR's $53 million "dwarfs every other group transaction on the dashboard", above a table that starts with BORR's $84 million. The number was real. But the prompt held only the 12 newest of the 25 rows in each table, so "the largest" was only the largest of those 12.

All 16 texts that could be compared with the full table of their day had at least one wrong "largest" or "most". The evals had missed it, because they looked at the same 12 rows.

Now the model gets every row, and code works out who is first. A brief is held back when a sentence says "largest" or "most" without naming that ticker. Ten real briefs, read by hand first, are the [test set](src/lib/brief-replay.test.ts) of the check itself.

## Jobs that say when they are broken

Two GitHub Actions jobs update the data once a day and commit it. Each commit starts a new deployment.

- **Signal scan** ([`scan.yml`](.github/workflows/scan.yml)): two calls for each of the 105 symbols. The free plan allows 8 calls a minute, so the job waits 9.5 seconds between calls and needs about 35 minutes. If fewer than 90% of the symbols work, it writes nothing, and the site keeps the last good data.
- **Daily brief** ([`brief.yml`](.github/workflows/brief.yml)): see above.
- Both run all tests before they commit.
- When a job fails or runs out of time, it opens one GitHub issue. When it works again, it closes the issue.
- GitHub sometimes starts a job hours late, once 19 hours. So the scan checks the clock in New York and leaves out a trading day that is not finished.

## Architecture

**On every visit** the browser only talks to the app's own API routes. They check the input, cache the answer and choose the data provider.

```mermaid
flowchart LR
  browser(["Browser"]) --> api["API routes<br/>check tickers,<br/>set the CDN cache"]
  api --> market["market.ts<br/>picks the provider,<br/>caches the answer"]
  api --> sec["SEC filings<br/>Form 4 and 13F"]
  market --> td["Twelve Data<br/>stock charts"]
  market --> fh["Finnhub<br/>stock prices, earnings"]
  market --> bn["Binance<br/>crypto"]
  sec ~~~ corner[" "]
  %% the empty corner keeps GitHub's zoom buttons off the boxes
  style corner fill:none,stroke:none
```

**Once a day** GitHub Actions prepares what would be too slow or too costly on a visit: the Flips board and the brief.

```mermaid
flowchart LR
  scan["Signal scan"] --> tests{"Tests"}
  brief["Gemini brief"] --> check{"Check against<br/>the filings"}
  check --> tests
  tests --> json[("JSON files<br/>in the repo")]
  json --> pages(["/flips, and the brief<br/>on /insiders"])
```

- **Free plans set the limits.** Every ticker is checked before it goes to a provider, because a list with commas would be billed as many calls. The CDN and a small cache answer repeated requests. Slightly old data is better than an error, but there is a limit: a price older than a week counts as missing. When the free minute for charts is used up, the page says so and loads the chart by itself in the next one.
- **The watchlist has a second source.** If Finnhub or Binance doesn't answer, the app asks Twelve Data. Binance blocks cloud servers at its normal address, so the app uses its public address for market data.
- **Indicators run on the server** as pure functions ([`indicators.ts`](src/lib/indicators.ts)). Supertrend and the Ultimate MACD are ported from their TradingView scripts and have unit tests.

## How it was built

The Flips page is a good example, because its documents are in the repo:

1. **[The spec](docs/superpowers/specs/2026-08-15-signal-flips-design.md)** came first: the goal, what is *not* part of it, the data source, how it can fail, and the tests. Checking the data source before writing code showed that Yahoo blocks GitHub's and Vercel's servers, so version 1 of the spec was thrown away.
2. **[The plan](docs/superpowers/plans/2026-08-15-signal-flips.md)** split the work into small tasks, each with its own tests.
3. **Claude Code** worked through the tasks. The tests and CI decided when a task was done.

Its working rules are in [`CLAUDE.md`](CLAUDE.md). Many of them come from a mistake that happened here.

More than 200 unit tests and the linter run on every push.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · lightweight-charts · Google Gemini · Vitest · GitHub Actions · Vercel

## Run it

```bash
npm install
npm run dev     # http://localhost:3000
npm test
```

Crypto, gold and the SEC pages work without any key. Free keys in `.env.local` add the rest:

```
TWELVEDATA_API_KEY=...   # stock charts (twelvedata.com)
FINNHUB_API_KEY=...      # stock prices and earnings (finnhub.io)
```

With a free Gemini key (aistudio.google.com), `GEMINI_API_KEY=... npm run brief` writes a brief and `GEMINI_API_KEY=... npm run eval` runs the evals.

## Good to know

The data is free, unofficial and for personal use. By law, insider filings can be 2 business days old and fund filings 45 days. **This is not financial advice.**

[MIT License](LICENSE)
