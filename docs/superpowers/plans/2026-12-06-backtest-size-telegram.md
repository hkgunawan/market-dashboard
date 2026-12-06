# Backtest, position size and a daily message — plan

Spec: [2026-12-06-backtest-size-telegram-design.md](../specs/2026-12-06-backtest-size-telegram-design.md). Each task ends with `npm test` green.

## Backtest

1. `src/lib/backtest.ts` + tests: `backtestFlips()` for candles, Heikin Ashi and holding. Hand-made series first, checked by hand.
2. Universe: QQQ, SPY (class `index`), PAXG (crypto). Update `src/lib/universe.test.ts`.
3. `scripts/scan-signals.ts`: 5000 daily bars, a backtest per symbol in `signals.json`. `src/data/signals.test.ts`: valid numbers where they exist.
4. `findSignal()` in `src/lib/flips.ts` (site notation BTC-USD → universe notation) + `/api/backtest`.
5. Flips page: one summary line and three columns. Home page: one line under the chart.

## Position size

6. `src/lib/position-size.ts` + tests: `positionSize()` and `barSizeLabel()`.
7. The box under the chart, saved in the browser.

## Daily message

8. `src/lib/digest.ts` + tests: `buildDigest()`, `changesSince()`, `isQuietHours()`.
9. `scripts/send-digest.ts` (`npm run digest`) and `scripts/telegram-setup.ts` (`npm run telegram:setup`).
10. `.github/workflows/digest.yml`, with the alert issue of the other jobs.

## Finish

11. README and `CLAUDE.md`. Lint, tests, build. Look at both pages on a computer and at 390 px.
12. Push the branch, run the scan on it so the preview has numbers, show Hendra. Live only after his yes.
