"use client";

import { useEffect, useRef } from "react";
import {
  createChart,
  createSeriesMarkers,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  LineStyle,
  type IChartApi,
  type UTCTimestamp,
  type SeriesMarker,
} from "lightweight-charts";
import type { Candle } from "@/lib/yahoo";
import type { Supertrend, MacdResult } from "@/lib/indicators";
import { slopeLine, supertrendLine, type LinePoint } from "@/lib/chart-lines";

interface Props {
  candles: Candle[];
  supertrend: Supertrend;
  macd: MacdResult;
}

const GREEN = "#3fb950";
const RED = "#f85149";
const YELLOW = "#d29922";
const TREND = { up: GREEN, down: RED };
// 4-colour MACD histogram (Chris Moody scheme)
const HIST_UP_RISING = "#29b6f6"; // positive & rising — bright blue
const HIST_UP_FALLING = "#1565c0"; // positive & falling — dark blue
const HIST_DN_FALLING = "#f85149"; // negative & falling — bright red
const HIST_DN_RISING = "#7d1f1b"; // negative & rising — dark red

export default function PriceChart({ candles, supertrend, macd }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8b949e",
        fontFamily: "var(--font-geist-mono), monospace",
        panes: { separatorColor: "#30363d", separatorHoverColor: "#484f58" },
      },
      grid: {
        vertLines: { color: "#161b22" },
        horzLines: { color: "#161b22" },
      },
      timeScale: { borderColor: "#30363d", timeVisible: true, secondsVisible: false },
      rightPriceScale: { borderColor: "#30363d" },
      crosshair: { horzLine: { labelBackgroundColor: "#30363d" }, vertLine: { labelBackgroundColor: "#30363d" } },
    });
    chartRef.current = chart;

    const t = (i: number) => candles[i].time as UTCTimestamp;
    const times = candles.map((c) => c.time);
    const onChart = (points: LinePoint[]) => points.map((p) => ({ ...p, time: p.time as UTCTimestamp }));

    // --- price pane (0): candles + supertrend + buy/sell markers --------------
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: GREEN,
      downColor: RED,
      borderUpColor: GREEN,
      borderDownColor: RED,
      wickUpColor: GREEN,
      wickDownColor: RED,
    });
    candleSeries.setData(
      candles.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close }))
    );

    const trendLine = supertrendLine(times, supertrend, TREND);
    if (trendLine.length)
      chart
        .addSeries(LineSeries, { color: GREEN, lineWidth: 2, priceLineVisible: false, lastValueVisible: false })
        .setData(onChart(trendLine));

    // Kıvanç's buy/sell signals fire on each trend flip
    const markers: SeriesMarker<UTCTimestamp>[] = [];
    supertrend.direction.forEach((dir, i) => {
      const prevDir = i > 0 ? supertrend.direction[i - 1] : null;
      if (dir == null || prevDir == null || prevDir === dir) return;
      markers.push(
        dir === 1
          ? { time: t(i), position: "belowBar", color: GREEN, shape: "arrowUp", text: "Buy" }
          : { time: t(i), position: "aboveBar", color: RED, shape: "arrowDown", text: "Sell" }
      );
    });
    if (markers.length) createSeriesMarkers(candleSeries, markers);

    // --- MACD pane (1): histogram + macd line (slope-coloured) + signal -------
    const hist = macd.hist
      .map((h, i) => {
        if (h == null) return null;
        const prev = i > 0 ? macd.hist[i - 1] : null;
        const rising = prev == null || h >= prev;
        const color =
          h >= 0 ? (rising ? HIST_UP_RISING : HIST_UP_FALLING) : rising ? HIST_DN_RISING : HIST_DN_FALLING;
        return { time: t(i), value: h, color };
      })
      .filter((p): p is { time: UTCTimestamp; value: number; color: string } => p != null);

    if (hist.length) {
      const histSeries = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, 1);
      histSeries.setData(hist);

      // MACD line, coloured by slope: green while rising, red while falling. It starts
      // together with the signal line.
      const macdValues = macd.macd.map((m, i) => (macd.signal[i] == null ? null : m));
      chart
        .addSeries(LineSeries, { color: GREEN, lineWidth: 2, priceLineVisible: false, lastValueVisible: false }, 1)
        .setData(onChart(slopeLine(times, macdValues, TREND)));

      const signal = macd.signal
        .map((s, i) => ({ time: t(i), value: s }))
        .filter((p): p is { time: UTCTimestamp; value: number } => p.value != null);
      const sigSeries = chart.addSeries(
        LineSeries,
        { color: YELLOW, lineWidth: 1, priceLineVisible: false, lastValueVisible: true },
        1
      );
      sigSeries.setData(signal);
      sigSeries.createPriceLine({
        price: 0,
        color: "#30363d",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
      });

      const panes = chart.panes();
      if (panes.length > 1) {
        panes[0].setHeight(330);
        panes[1].setHeight(140);
      }
    }

    chart.timeScale().fitContent();

    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, [candles, supertrend, macd]);

  return <div ref={containerRef} className="h-[500px] w-full" />;
}
