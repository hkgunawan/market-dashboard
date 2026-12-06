# Backtest, position size and a daily message — design

**Date:** 2026-12-06
**Status:** approved by Hendra on 6 December 2026 ("yes do 1 2 3"). Built on the branch `feat/backtest-size-telegram`.

## Why

The site shows signals, but nothing on it says whether they worked. A quick test on 6 December 2026 ran the app's own Supertrend code on 20 years of daily prices for the 103 US symbols of the Flips board, trading at the next open after each flip, with 0.1% cost per side:

| | Trading the daily flips | Buying once and holding |
|---|---|---|
| Typical stock (median), % a year | 2.5% | 7.8% |
| Flips better than holding | 7 of 103 | |
| Smaller worst drop | 89 of 103 (median −49%) | (median −64%) |
| Bitcoin since 2018, % a year | 22.8% | 16.4% |

A typical stock lost 57% of its trades, and 67 of the 103 had 6 or more losing trades in a row (NVIDIA: 9).

So three additions: show that test for every symbol, help to size a position so that a losing streak stays small, and send one message a day, so that nobody has to keep the page open.

## 1. "Did this signal work here?"

- `src/lib/backtest.ts`, pure functions. Long only: in the market while the daily Supertrend is up, out while it is down.
- **No look-ahead.** A decision uses the bars up to a day's close and is traded at the next day's real open. On Heikin Ashi candles the trend comes from the HA series, but the trades still use real prices: nobody can buy at a Heikin Ashi price.
- 0.1% cost per buy and per sell. The first 200 bars are warm-up. Less than a year of test after that gives no result.
- Results for normal candles (what the Flips page uses), for Heikin Ashi (the chart's default) and for buying once and holding: trades, share of trades won, % a year, worst drop, longest losing streak, share of days in the market.
- The nightly scan asks for 5000 daily bars instead of 520, about 20 years. Twelve Data bills one credit per call, whatever the size: on 6 December, 107 calls of 5000 bars used 107 credits.
- The universe gets QQQ and SPY (class `index`) and PAXG (crypto, history from May 2022), so the default watchlist is covered.
- Shown on the Flips page (columns, and one line that counts how often the flips beat holding) and under the chart on the home page, for the candle type on screen, through `/api/backtest`.

**Not part of it:** other rules, a search for the best settings (that only fits the past), short selling, dividends, interest on cash.

**Limits, said on the page:** today's list only has the companies that survived, which flatters holding. Past data, not a forecast.

## 2. "How many shares?"

- Under the chart on the home page. Account size and risk per trade (1% to start with) are saved in the browser.
- The stop is the last value of the Supertrend line on the chart on screen, and the box names the bar size: a line of 5-minute bars is a much closer stop than a daily one.
- Whole shares for stocks, parts for crypto. When that many shares would cost more than the account, the box says so and uses the account.
- When the trend is down, the line is above the price and there is no stop to buy against. The box says so.
- No data calls. `src/lib/position-size.ts`, pure.

## 3. One Telegram message a day

- `.github/workflows/digest.yml` runs when the scan has finished, and by hand. `scripts/send-digest.ts` builds one message for the symbols in the secret `ALERT_WATCHLIST`:
  - what changed since the previous scan (the previous `signals.json` in git),
  - insider buys of those symbols filed since then,
  - earnings in the next 3 days (Finnhub),
  - each symbol's trend, with the day it started.
- Between 22:00 and 08:00 in Jakarta it arrives without a sound.
- **The repo and its logs are public.** The job never prints the message, the watchlist or the token. All three are secrets.
- Without the Telegram secrets, the job says so and ends without failing. A send that Telegram refuses fails the run and opens the alert issue.
- When the scan failed, the message still goes out, and says that the data is from an earlier day.
- `npm run telegram:setup` finds the chat, sends a test message and saves the secrets with `gh`.

## How it can fail

| What fails | What happens |
|---|---|
| Twelve Data sends fewer bars | The backtest uses what it gets. Too little history: no result, and the page shows none |
| The scan fails | No new numbers. The last good `signals.json` stays, as before |
| openinsider or Finnhub don't answer | That part of the message says so. The rest goes out |
| Telegram refuses | The run is red and the alert issue opens |
| The secrets are missing | The job says so in its log and ends green |

## Tests

- Backtest: trades on the next real open, Heikin Ashi trades at real prices, costs, buying and holding, too little history, bad prices, the losing streak.
- Position size: rounding, the cap at the account, a stop above the price, bad input, names of bar sizes.
- Message: every part, nothing to report, a symbol that isn't scanned, a failed scan, quiet hours, changes against the previous scan.
- `signals.json`: backtest numbers are valid where they exist, and once the scan writes them, nearly every symbol has them.
