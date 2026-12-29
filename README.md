# Markets

[![CI](https://github.com/hkgunawan/market-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/hkgunawan/market-dashboard/actions/workflows/ci.yml)

**Live: [markets.hendragunawan.com](https://markets.hendragunawan.com)**

A dashboard for gold, crypto, indices and stocks, running on free data and free hosting. One part needed more care than the rest: a short daily brief, written by an LLM. On a finance page a made-up number is worse than no text at all, so plain code checks every brief before it goes live.

I designed it and built it with Claude Code. Written specs, tests, CI and evals decide when something is done.

![The markets page: a watchlist and a gold chart with Supertrend and MACD](docs/markets.png)

| Page | What it shows |
|---|---|
| [Markets](https://markets.hendragunawan.com) | Your watchlist with charts: candles or Heikin Ashi, Supertrend and MACD, from 1 day to 5 years. Under the chart: what trading the trend turns did on that symbol, and how many shares keep a loss at the stop small |
| [Signals](https://markets.hendragunawan.com/signals) | The same watchlist in one table: trend, momentum, and whether insiders or big funds are buying |
| [Flips](https://markets.hendragunawan.com/flips) | 108 symbols (the S&P 100, the S&P 500 and Nasdaq 100 funds, gold, silver, Bitcoin, Ethereum): which ones just changed trend, does the weekly trend agree, and did trading the turns work there before? |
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

In the last week of December it happened again, in a different way. The brief of the 28th said that PRLD's $8 million were "two separate transactions of that exact amount". It was one purchase. The investment firm had filed it, and so had its person on the company's board, and the data source has one row for every filing. The ticker and the dollars were real, so the check found nothing. Of the five briefs that mentioned PRLD, two said this outright, two could be read that way, and one was right.

This time the model had read its rows correctly, so the fix is in the data: filings of the same purchase become one row before the page or the model gets them ([`openinsider.ts`](src/lib/openinsider.ts)). The first idea for that rule was too simple. On 4,000 real rows it would have hidden somebody's own purchase in 14 cases, because two directors can buy the same number of shares at the same price on the same day. Now one of the two must also hold the shares indirectly, for example through a fund. That can still be wrong, and a known gap is in the [limits](evals/README.md#limits-stated-plainly).

## Did the signal work? A backtest of my own rule

I trade by the Supertrend turns that the site draws, so the site should say whether they worked. Every night the scan replays them on up to 20 years of daily prices for each symbol ([`backtest.ts`](src/lib/backtest.ts)):

- **No look-ahead.** A turn is decided at a day's close and traded at the next day's real open. A Heikin Ashi trend is traded at real prices too: a Heikin Ashi "open" is an average, and nobody can buy at it.
- 0.1% cost for each buy and each sell. Long only: in the market while the trend is up, in cash while it is down.
- **One setting, the one I use** (10, 3). No search for the best one: a setting picked to fit the past only describes the past.
- Holding is always shown next to it, on the same days and with the same costs.
- **And $100 every month.** The same days also show a plan with no timing at all: $100 bought at the first open of every month, with the same cost, never sold. Its % a year is money-weighted (each $100 counts from the day it went in), so it is not the same measure as holding's. It isn't there because it wins: when the money is already there, putting it all in at once did better about two times in three in [Vanguard's study](https://corporate.vanguard.com/content/dam/corp/research/pdf/cost_averaging_invest_now_or_temporarily_hold_your_cash.pdf). It is there because pay comes once a month, and the line shows how far below the money put in it fell on the way.

The first run, on 6 December 2026, was not kind to my rule. On 103 US stocks, trading the turns made more than holding on only 7. It did have a smaller worst drop on 89 of them (median −49% against −64%), but a typical stock lost 57% of its trades. On Bitcoin since 2018 the turns did better: 22.8% a year against 16.4%. The Flips page counts this again every night, from the data of that day.

The test flatters holding and the monthly buys in one way: today's list only has the companies that survived. It also leaves out dividends and interest on cash. It is past data, not a forecast.

## Jobs that say when they are broken

Three GitHub Actions jobs update the data once a day and commit what changed. Each commit starts a new deployment. A fourth sends one message.

- **Signal scan** ([`scan.yml`](.github/workflows/scan.yml)): two calls for each of the 108 symbols, and the backtests. The free plan allows 8 calls a minute, so the job waits 9.5 seconds between calls and needs about 35 minutes. If fewer than 90% of the symbols work, it writes nothing, and the site keeps the last good data.
- **Daily brief** ([`brief.yml`](.github/workflows/brief.yml)): see above.
- **Fund holdings** ([`smart-money.yml`](.github/workflows/smart-money.yml)): reads the newest 13F filings of every fund on the list, which takes 10 to 20 seconds. If the SEC doesn't send one of them, the job tries again and then writes nothing: half a report is never saved. Most days nothing changed, and then there is no commit.
- **Daily message** ([`digest.yml`](.github/workflows/digest.yml)): after each scan, one Telegram message about my watchlist: what turned since the last scan, new insider buys and earnings in the next 3 days. It compares with the previous version of the data in git, so a weekend doesn't repeat Friday. The repo is public, and so are its logs, so the job logs counts only, never the message or the watchlist.
- The jobs that commit run all tests before they commit.
- When a job fails or runs out of time, it opens one GitHub issue. When it works again, it closes the issue.
- GitHub sometimes starts a job hours late, once 19 hours. So the scan checks the clock in New York and leaves out a trading day that is not finished.

## Architecture

**On every visit** the browser only talks to the app's own API routes. They check the input, cache the answer and choose the data provider.

```mermaid
flowchart LR
  browser(["Browser"]) --> api["API routes<br/>check tickers,<br/>set the CDN cache"]
  api --> market["market.ts<br/>picks the provider,<br/>caches the answer"]
  api --> sec["SEC filings<br/>Form 4"]
  market --> td["Twelve Data<br/>stock charts"]
  market --> fh["Finnhub<br/>stock prices, earnings"]
  market --> bn["Binance<br/>crypto"]
  sec ~~~ corner[" "]
  %% the empty corner keeps GitHub's zoom buttons off the boxes
  style corner fill:none,stroke:none
```

**Once a day** GitHub Actions prepares what would be too slow or too costly on a visit: the Flips board with its backtests, the brief, and what the funds bought.

```mermaid
flowchart LR
  scan["Signal scan<br/>and backtests"] --> tests{"Tests"}
  brief["Gemini brief"] --> check{"Check against<br/>the filings"}
  check --> tests
  funds["13F filings<br/>of the funds"] --> tests
  tests --> json[("JSON files<br/>in the repo")]
  json --> pages(["/flips, /smart-money,<br/>the brief on /insiders"])
  json --> message(["One Telegram<br/>message"])
```

- **Free plans set the limits.** Every ticker is checked before it goes to a provider, because a list with commas would be billed as many calls. The CDN and a small cache answer repeated requests. Slightly old data is better than an error, but there is a limit: a price older than a week counts as missing. When the free minute for charts is used up, the page says so and loads the chart by itself in the next one.
- **The watchlist has a second source.** If Finnhub or Binance doesn't answer, the app asks Twelve Data. Binance blocks cloud servers at its normal address, so the app uses its public address for market data.
- **Indicators run on the server** as pure functions ([`indicators.ts`](src/lib/indicators.ts)). Supertrend and the Ultimate MACD are ported from their TradingView scripts and have unit tests.

## How it was built

The Flips page is a good example, because its documents are in the repo:

1. **[The spec](docs/superpowers/specs/2026-08-15-signal-flips-design.md)** came first: the goal, what is *not* part of it, the data source, how it can fail, and the tests. Checking the data source before writing code showed that Yahoo blocks GitHub's and Vercel's servers, so version 1 of the spec was thrown away.
2. **[The plan](docs/superpowers/plans/2026-08-15-signal-flips.md)** split the work into small tasks, each with its own tests.
3. **Claude Code** worked through the tasks. The tests and CI decided when a task was done.

The backtest, the shares box and the daily message went the same way: [spec](docs/superpowers/specs/2026-12-06-backtest-size-telegram-design.md), [plan](docs/superpowers/plans/2026-12-06-backtest-size-telegram.md).

Its working rules are in [`CLAUDE.md`](CLAUDE.md). Many of them come from a mistake that happened here.

More than 300 unit tests and the linter run on every push.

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

For the daily message, make a bot with @BotFather in Telegram, put `TELEGRAM_BOT_TOKEN=...` in `.env.local`, send the bot one message, and run `npm run telegram:setup`. It finds your chat, sends a test message and saves both as GitHub secrets. `npm run digest -- --dry-run` prints the message without sending it.

## Good to know

The data is free, unofficial and for personal use. By law, insider filings can be 2 business days old and fund filings 45 days. **This is not financial advice.**

[MIT License](LICENSE)
