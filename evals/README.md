# Brief evals

The `/insiders` page carries a daily paragraph written by an LLM (Gemini, free tier) over SEC Form 4 insider-purchase data. On a finance page, bad prose isn't the risk that matters. The risk is a fluent sentence quoting a ticker or a dollar figure that isn't in the data. This folder is how that risk gets measured.

## What runs where

| | When | What |
|---|---|---|
| **Grounding check** (`src/lib/brief-check.ts`) | every daily run, before publishing | Every ticker-like token must come from the rows the model was shown. Every dollar figure must match a row value within the precision the sentence uses ("$40.39 million" → ±$10k). A sentence that says "largest" or "most" must name the ticker that really is first, worked out in code (`src/lib/insider-ranking.ts`). No buy/sell or forecast language. **If any check fails, the job tries again, up to four times. If nothing passes, the last good brief stays up.** |
| **Fixtures** (`fixtures/YYYY-MM-DD.json`) | saved by every daily run | The exact feed each brief was written from. The page links to the one of its brief. The eval set grows by one real day at a time, with no hand-made examples. |
| **Real briefs** (`real-briefs.json`) | every test run | A test set for the checker itself: ten real briefs of November 2026, replayed against the real tables of their day (`src/lib/brief-replay.test.ts`). What the check must find in each one was first worked out by hand. |
| **Eval** (`npm run eval`, or the *Evaluate insider brief* workflow) | on demand | Generates the brief several times per saved feed (temperature 0.3, so one sample proves little) and scores each output: complete · length · grounded (tickers, figures, advice) · ranked ("largest", "most") · mentions the largest purchase. Results go to `results/`. |

All checks are deterministic code, not a second LLM grading the first, so a result is reproducible and costs nothing.

## Findings so far

- **19 Nov 2026, first run against real data:** the model wrote `$30.66 million` for $30,666,320. It **truncated** instead of rounding. That's imprecise, not invented, so the tolerance was widened from half a unit to one unit of the last written digit. A test pins this case.
- The same run flagged `$3.22 million`. It turned out to be real (Kamfar, $3,224,289) but had slid from row 12 to row 17 as newer filings arrived after the brief was written. That's why the daily job checks against the feed **at generation time** and saves that exact feed as a fixture, instead of re-fetching later.

- **19 Nov 2026, first eval (prompt v1, 10 calls on the 19 Nov feed):** 3 calls failed on Gemini 503s or dropped connections. Of the 7 that returned, all were complete, the right length and mentioned the largest purchase, but **only 4/7 were grounded**. All three failures wrote **"$19.8 million"**, a figure in no row. It equals two rows added together (e.g. STWD $18.73M + FBRT $1.15M). The model was computing totals on its own. → **Prompt v2:** quote each figure from a single row, never add rows. The run was also cancelled by the job timeout before saving, so the eval now saves after every sample and retries a 503 once.

- **19 Nov 2026, second eval (prompt v2, same feed, 10 calls):** **5/5 returned briefs were grounded**, complete, the right length, and mentioned the largest purchase. No computed totals appeared. The other 5 calls failed at the provider (Gemini 503 "high demand", then 429 quota), not on quality. **v1 → v2: grounded 4/7 → 5/5.** That's a small sample on a single day's feed, so it's encouraging, not proof. Re-run as fixtures accumulate.

- **3 Dec 2026, the check had false alarms, and the job hid them:** the page still showed the brief of 29 November. The logs of all 80 daily runs since 14 September were green, but only 48 runs had published a new brief. 26 runs hit a Gemini 503 and asked only once. 1 run could not read the feed. The other 5 briefs were held back for a ticker that wasn't one: the check read "Eric **L** Oliver" and "Saba Capital Management, **L.P.**" as unknown tickers. → Capitals that the rows themselves contain are accepted now, the job tries up to four times, and the run fails (and opens an alert) when the brief is more than 3 days old.

- **3 Dec 2026, real figures, wrong ranking:** the first brief after that fix said that COHR's $53 million "dwarfs every other group transaction on the dashboard", above a table that starts with BORR's $84 million. The figure was real, so the check passed it. The cause was the prompt: it sent only the 12 newest of the 25 rows in each table, so "the largest" was the largest of those 12. All saved texts were then compared with the full tables of their day. **Each one had at least one wrong "largest" or "most":** the 6 published briefs with a saved feed, the 5 that were held back, and the 5 answers of the second eval. The eval had missed it, because it scored them against the same 12 rows. → **Prompt v3:** the model gets every row, and code works out the ranking and puts it in the prompt. A new check holds a brief back when a sentence with "largest" or "most" doesn't name the ticker that is first. **First eval with v3 (5 calls, 5 different days):** Gemini was overloaded and answered only 1 of them. That answer passed, a reading next to the table found no mistake, and it replaced the wrong text on the page. One answer proves very little, so this needs more runs.

- **29 Dec 2026, one purchase told as two:** the brief of 28 December said that PRLD's $8 million were "two separate transactions of that exact amount by Director David P. Bonita and 10% owner Orbimed Advisors LLC". It was one purchase of 2,000,000 shares by OrbiMed's funds. OrbiMed filed it, and so did Bonita, its person on the board, and the source has a row for every filing. The check can't see that, because the ticker and the dollars are real. **13 of the 40 saved feeds have such rows.** Five published briefs mention PRLD: two made two purchases of it (24 and 28 December), two can be read that way (26 and 27 December), one was right (25 December). → `src/lib/openinsider.ts` now makes one row of the filings of one purchase, for the page and for the model. The first idea for the rule was too simple: the same number of shares at the same price, and either one of the two owns more than 10% or both holdings grew by the same percentage. On 4,000 real purchases that hides somebody's own purchase in 14 cases: directors and executives who bought the same number of shares at the same price on the same day, as happens in an offering. So now one of them must also hold the shares indirectly. The saved feeds keep the double rows, because that is what the model was shown.

- **29 Dec 2026, a company without a ticker:** the source writes "NA" for VineBrook Homes Trust, and the site took that for Nano Labs, which really trades as NA. No brief had used the row yet. Such a company has no ticker now, and the ranking calls it by its name. Without that name the check would have accepted every "largest" on a day when such a company is first. A test pins this.

## Limits (stated plainly)

- The check covers tickers, dollar figures and rankings. It does not check counts ("four insiders"), or whether a figure stands next to the right company.
- A ranking counts as confirmed when the right ticker is in the same sentence. A word that isn't on the list ("dominates") is not checked.
- Whether two filings are one purchase is worked out from the rows, so it can be wrong. Known case: three officers of MKZR reported the same 33,400 shares, all held indirectly, and still make two rows.
- A true claim about a part of a table ("the largest outside of funds") is held back too, because code can't confirm it. The prompt asks for none.
- It says nothing about insight. A grounded brief can still be dull.
- Ticker detection is pattern-based. A new all-caps word can be a false positive, which fails safe: the brief is held back, never published wrong.
- An invented one-letter ticker passes if that letter is also someone's initial in the rows. Its dollar figure is still checked.
- The eval set is small and young, and the feed barely changes at weekends: the first 13 saved days hold 8 different feeds. Pass rates get more meaningful as fixtures accumulate.
