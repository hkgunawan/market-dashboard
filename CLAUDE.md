# CLAUDE.md

Working rules for Claude Code in this repo. "I" is Hendra: I decide what gets built and what goes live. What the app does and how it works is in the [README](README.md).

Many of these rules come from a mistake that happened here, so they say why. When something goes wrong that a rule would have prevented, suggest one line for this file.

## How we work

1. **Spec first.** A new page or data source starts with a short spec in `docs/superpowers/specs/`: the goal, what is not part of it, how it can fail, and the tests. Then a plan with small tasks in `docs/superpowers/plans/`. Try the data source before you design around it: the first Flips spec had to go because Yahoo blocks cloud servers.
2. **A bug in the logic starts with a test that fails because of it.** Then comes the fix.
3. **Look at the result, not only at the tests.** Open the page. Compare what the model wrote with the table.
4. **I say yes before anything goes live.** A push to `main` deploys at once. A yes is for one change, not for the next one.
5. **Done means live.** CI is green, the deployment is finished, and the real page shows the change.

Tell me what you did not check. Green is not proof: the brief job was green 80 times in a row, and only 48 of those runs had published a new brief.

## Before a push

```bash
npm run lint
npm test             # no network, takes seconds
npm run build        # CI does not run this one
git pull --rebase    # up to three jobs commit to main every day
```

If something visible changed, look at it on a computer and at 390 px, the width of a phone. A wide table scrolls inside its own box, never the whole page. The site is dark for everyone. After a change to the chart, look at one where the trend turns several times: with a single turn, drawing bugs stay hidden.

## The daily brief

The model only writes. Code does the ranking and the checks.

- **Never let the model calculate or rank.** It added rows together, and its "largest" was only the largest of the rows it got. It gets every row of the table, and `src/lib/insider-ranking.ts` works out the order.
- **Know what one row of a source means before a table or the model gets it:** OpenInsider has one row per filing, not per purchase.
- **Never loosen `src/lib/brief-check.ts` to get today's brief out.** A day without a new brief is fine. A wrong brief is not.
- **To change the prompt:** raise `PROMPT_VERSION` in `src/lib/brief.ts` and write down why. Run the workflow "Evaluate insider brief" on your branch and compare the result with the older ones in `evals/results/`. Then read the answers yourself: 5 of 5 once passed, and all five had a wrong "largest" or "most".
- **To change the check:** first add the real text that it got wrong to `evals/real-briefs.json`, with what it must find. Work that out by hand, from the table, before you run the check.
- **Write every finding into `evals/README.md`**, the bad ones too, with the number of answers behind it.
- **Don't claim more than the check does.** It covers tickers, dollar figures and rankings, not "every number".

## Prices and charts

- Pages and API routes get them through `src/lib/market.ts`, never from a provider directly. It picks the source and treats a price older than a week as missing.
- Never use `next: { revalidate }` for something that moves. Next hands out its last saved answer first, however old it is. After a quiet time, the first visitor got a two-week-old Tesla price as "now". Use `cached()` and `cdnCache()`, which have an age limit.
- Numbers of different dates never stand in one table as if they were from the same day. Smart money compared the two newest reports of each fund, so a purchase from March was in the table for September.
- "No answer" is not "nothing there". If a source fails, the page says so, and a half answer is never saved.
- A ticker from the browser goes through `parseSymbols()` or `isValidSymbol()` before it reaches a provider. Twelve Data bills "A,B,C" as three calls.
- Everything runs on free plans: Finnhub for stock prices (60 calls a minute), Twelve Data for stock charts (8 a minute, 800 a day), Binance for crypto. Yahoo is only there for running the app locally without keys.
- Don't run `npm run scan` to try something. It takes 35 minutes and two calls for each symbol, and it overwrites the data behind the Flips page.

## The backtest

It tests the rule I trade by, so it must not flatter it.

- **No look-ahead.** A turn is decided at a day's close and traded at the next day's real open. A Heikin Ashi trend is traded at real prices: an HA open is an average, and nobody can buy at it. Two tests in `src/lib/backtest.test.ts` guard this. Keep them.
- **One setting, the one I use**, Supertrend(10, 3). Don't search for better settings: they only fit the past.
- Holding stands next to every result, on the same days and with the same costs. The page says what the test leaves out (dropped companies, dividends, interest).
- A change to the rules starts with a case worked out by hand in that test file.

## The daily message

- **Never print the message, the watchlist or the bot token.** The repo is public, and so is the log of every job. Log counts only. The watchlist is the ALERT_WATCHLIST secret.
- `npm run digest -- --dry-run` prints the message on your computer. It refuses to run in GitHub Actions.
- "What changed" compares with the previous version of `src/data/signals.json` in git, so the job needs a checkout with history.
- One message a day, after the scan. At night in Jakarta it arrives without a sound.

## Jobs and data

- `src/data/signals.json`, `src/data/brief.json`, `evals/fixtures/` and `evals/results/` are written by GitHub Actions. Don't edit them by hand.
- When something fails, a job keeps the last good data. It must also turn red when that data gets old, or nobody will notice.
- GitHub can start a job many hours late. Don't trust the schedule, look at the clock: `src/lib/bars.ts` leaves out a trading day that is not finished.
- Keys are in `.env.local`, in Vercel and in GitHub's secrets. Never print or commit them.

## Code and text

- Logic that can be wrong (indicators, checks, rankings, dates) is a pure function in `src/lib/`, with its test file next to it. `src/lib/market.test.ts` shows how to test the providers without the network.
- Comments say why, not what.
- Ask me before you add a package or a service.
- Text on the site is short and plain. No advice to buy or sell, and no price forecasts.
- A commit message says in one plain sentence what changed.
- `src/lib/claude-md.test.ts` fails when this file names a path, a command or a function that no longer exists.

## Next.js

@AGENTS.md
