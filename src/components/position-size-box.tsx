"use client";

import { useEffect, useState } from "react";
import { positionSize } from "@/lib/position-size";
import { dollars, percent, priceText } from "@/lib/format";

const STORAGE_KEY = "md.size.v1";

interface Props {
  symbol: string;
  /** The live price of the watchlist card. */
  price: number | null;
  /** The last value of the Supertrend line on the chart. */
  stop: number | null;
  /** "daily", "5-minute", …: a stop on a 5-minute line is much closer than on a daily one. */
  bars: string | null;
  heikinAshi: boolean;
}

// "If I buy, how many shares keep the loss at the stop small?" Account and risk stay in the
// browser. No advice: it only does the sum.
export default function PositionSizeBox({ symbol, price, stop, bars, heikinAshi }: Props) {
  const [account, setAccount] = useState("10000");
  const [risk, setRisk] = useState("1");

  // localStorage is client-only, so it is read after the first render
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (saved && typeof saved === "object" && "account" in saved && "risk" in saved) {
        /* eslint-disable react-hooks/set-state-in-effect */
        setAccount(String(saved.account));
        setRisk(String(saved.risk));
        /* eslint-enable react-hooks/set-state-in-effect */
      }
    } catch {
      // blocked or broken storage: the defaults stay
    }
  }, []);

  const save = (next: { account: string; risk: string }) => {
    setAccount(next.account);
    setRisk(next.risk);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // the box still works, it just forgets
    }
  };

  const crypto = symbol.endsWith("-USD");
  const accountValue = Number(account.replace(/[,\s$]/g, ""));
  const result =
    price != null && stop != null
      ? positionSize({ account: accountValue, riskPct: Number(risk), price, stop, fractional: crypto })
      : null;
  const units = (n: number) =>
    crypto ? `${n.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${symbol.replace(/-USD$/, "")}` : `${n} share${n === 1 ? "" : "s"}`;
  const input =
    "w-24 rounded border border-[#30363d] bg-transparent px-2 py-0.5 text-right font-mono text-xs text-[#e6edf3] outline-none focus:border-emerald-500/60";

  return (
    <section className="mt-3 border-t border-[#21262d] pt-3 font-mono text-xs leading-relaxed text-[#8b949e]">
      <p className="mb-2">
        <span className="text-[#e6edf3]">If you buy: how many?</span> · stop at the Supertrend line of this chart
        {bars ? ` (${bars} bars${heikinAshi ? ", Heikin Ashi" : ""})` : ""}
      </p>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2">
          account $
          <input
            className={input}
            inputMode="decimal"
            value={account}
            onChange={(e) => save({ account: e.target.value, risk })}
            aria-label="Account size in dollars"
          />
        </label>
        <label className="flex items-center gap-2">
          risk per trade
          <input
            className={`${input} w-14`}
            inputMode="decimal"
            value={risk}
            onChange={(e) => save({ account, risk: e.target.value })}
            aria-label="Risk per trade in percent of the account"
          />
          %
        </label>
      </div>

      {result == null ? (
        <p className="text-[#7d8590]">Waiting for the price.</p>
      ) : !result.ok ? (
        <p className="text-[#d29922]">
          {result.reason === "stop-above"
            ? "The Supertrend line is above the price: the trend is down, so there is no stop to buy against."
            : "Enter the account in dollars and a risk between 0 and 100%."}
        </p>
      ) : (
        <>
          <p>
            price <span className="text-[#e6edf3]">{priceText(price!)}</span> · stop{" "}
            <span className="text-[#e6edf3]">{priceText(stop!)}</span>, {result.stopPct.toFixed(1)}% below
          </p>
          {result.units > 0 ? (
            <p className="mt-1">
              {result.capped && "That risk would need more than the account, so this uses all of it: "}
              <span className="text-[#e6edf3]">{units(result.units)}</span> for{" "}
              <span className="text-[#e6edf3]">{dollars(result.cost)}</span> ({percent(result.cost / accountValue, 0)} of the
              account). At the stop the loss is <span className="text-[#e6edf3]">{dollars(result.loss)}</span>,{" "}
              {result.lossPct.toFixed(1)}% of the account.
            </p>
          ) : (
            <p className="mt-1">
              Less than one share: <span className="text-[#e6edf3]">{result.partial}</span>, if your broker sells parts of
              a share.
            </p>
          )}
          <p className="mt-1 text-[#7d8590]">A price can open below the stop, after a weekend or bad news, and then the loss is bigger.</p>
        </>
      )}
    </section>
  );
}
