# Brief evals

The `/insiders` page carries a daily paragraph written by an LLM (Gemini, free tier) over SEC Form 4 insider-purchase data. On a finance page, bad prose isn't the risk that matters. The risk is a fluent sentence quoting a ticker or a dollar figure that isn't in the data. This folder is how that risk gets measured.

## What runs where

| | When | What |
|---|---|---|
| **Grounding check** (`src/lib/brief-check.ts`) | every daily run, before publishing | Every ticker-like token must come from the rows the model was shown. Every dollar figure must match a row value within the precision the sentence uses ("$40.39 million" → ±$10k). No buy/sell or forecast language. **If any check fails, the job tries again, up to four times. If nothing passes, the last good brief stays up.** |
| **Fixtures** (`fixtures/YYYY-MM-DD.json`) | saved by every daily run | The exact feed each brief was written from. The eval set grows by one real day at a time, with no hand-made examples. |
| **False alarms** (`false-alarms.json`) | every test run | Real briefs that the check held back by mistake, replayed against the real rows of their day (`src/lib/brief-replay.test.ts`). |
| **Eval** (`npm run eval`, or the *Evaluate insider brief* workflow) | on demand | Generates the brief several times per saved feed (temperature 0.3, so one sample proves little) and scores each output: complete · length · grounded · mentions the largest purchase. Results go to `results/`. |

All checks are deterministic code, not a second LLM grading the first, so a result is reproducible and costs nothing.

## Findings so far

- **19 Nov 2026, first run against real data:** the model wrote `$30.66 million` for $30,666,320. It **truncated** instead of rounding. That's imprecise, not invented, so the tolerance was widened from half a unit to one unit of the last written digit. A test pins this case.
- The same run flagged `$3.22 million`. It turned out to be real (Kamfar, $3,224,289) but had slid from row 12 to row 17 as newer filings arrived after the brief was written. That's why the daily job checks against the feed **at generation time** and saves that exact feed as a fixture, instead of re-fetching later.

- **19 Nov 2026, first eval (prompt v1, 10 calls on the 19 Nov feed):** 3 calls failed on Gemini 503s or dropped connections. Of the 7 that returned, all were complete, the right length and mentioned the largest purchase, but **only 4/7 were grounded**. All three failures wrote **"$19.8 million"**, a figure in no row. It equals two rows added together (e.g. STWD $18.73M + FBRT $1.15M). The model was computing totals on its own. → **Prompt v2:** quote each figure from a single row, never add rows. The run was also cancelled by the job timeout before saving, so the eval now saves after every sample and retries a 503 once.

- **19 Nov 2026, second eval (prompt v2, same feed, 10 calls):** **5/5 returned briefs were grounded**, complete, the right length, and mentioned the largest purchase. No computed totals appeared. The other 5 calls failed at the provider (Gemini 503 "high demand", then 429 quota), not on quality. **v1 → v2: grounded 4/7 → 5/5.** That's a small sample on a single day's feed, so it's encouraging, not proof. Re-run as fixtures accumulate.

- **3 Dec 2026, the check had false alarms, and the job hid them:** the page still showed the brief of 29 November. The logs of all 80 daily runs since 14 September were green, but only 48 runs had published a new brief. 26 runs hit a Gemini 503 and asked only once. 1 run could not read the feed. The other 5 briefs were held back by this check, and **all 5 were correct**: it read "Eric **L** Oliver" and "Saba Capital Management, **L.P.**" as unknown tickers. → Capitals that the rows themselves contain are accepted now, the job tries up to four times, and the run fails (and opens an alert) when the brief is more than 3 days old. All briefs published since the feeds are saved still pass, and so do the eval answers above.

## Limits (stated plainly)

- The check covers tickers and dollar figures. It does not check counts ("four insiders"), or whether a figure stands next to the right company.
- It says nothing about insight. A grounded brief can still be dull.
- Ticker detection is pattern-based. A new all-caps word can be a false positive, which fails safe: the brief is held back, never published wrong.
- An invented one-letter ticker passes if that letter is also someone's initial in the rows. Its dollar figure is still checked.
- The eval set is small and young, and the feed barely changes at weekends: the first 13 saved days hold 8 different feeds. Pass rates get more meaningful as fixtures accumulate.
