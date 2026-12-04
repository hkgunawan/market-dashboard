import { ImageResponse } from "next/og";

// The picture that a chat or LinkedIn shows when somebody shares a link to this site. Made
// once, when the site is built. The candles are a drawing, not real prices.
export const alt = "Markets: gold, crypto and stocks, with a daily AI brief that code has to approve";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const GREEN = "#3fb950";
const RED = "#f85149";
const MUTED = "#8b949e";

// open and close of each candle, from 0 (bottom) to 100
const CANDLES = [
  [30, 42], [42, 36], [36, 52], [52, 60], [60, 48], [48, 38], [38, 26], [26, 34],
  [34, 50], [50, 46], [46, 62], [62, 74], [74, 68], [68, 84], [84, 92],
];

const W = 400;
const H = 270;
const step = W / CANDLES.length;
const y = (v: number) => H - 20 - (v / 100) * (H - 50);

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#0d1117",
          color: "#e6edf3",
          padding: "56px 72px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: "column", width: 620 }}>
            <div style={{ display: "flex", fontSize: 30, color: MUTED }}>
              <span style={{ color: GREEN }}>$</span>
              <span style={{ marginLeft: 14 }}>market-dashboard</span>
            </div>
            <div style={{ display: "flex", marginTop: 18, fontSize: 96, letterSpacing: -3 }}>Markets</div>
            <div style={{ display: "flex", marginTop: 14, fontSize: 34, color: MUTED, lineHeight: 1.35 }}>
              Gold, crypto and stocks: trend signals, insider buys and fund filings.
            </div>
          </div>
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
            {CANDLES.map(([open, close], i) => {
              const color = close >= open ? GREEN : RED;
              const x = i * step + step / 2;
              return (
                <g key={i}>
                  <line x1={x} x2={x} y1={y(Math.max(open, close) + 6)} y2={y(Math.min(open, close) - 6)} stroke={color} strokeWidth={3} />
                  <rect x={x - 8} width={16} y={y(Math.max(open, close))} height={y(Math.min(open, close)) - y(Math.max(open, close))} rx={2} fill={color} />
                </g>
              );
            })}
          </svg>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            border: "2px solid #30363d",
            borderRadius: 14,
            padding: "22px 28px",
            fontSize: 30,
          }}
        >
          <span>A daily brief, written by an LLM.</span>
          <span style={{ color: MUTED, marginTop: 6 }}>Code checks every ticker and dollar figure before it goes live.</span>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, color: "#7d8590" }}>
          <span style={{ color: "#58a6ff" }}>markets.hendragunawan.com</span>
          <span>built by Hendra Gunawan</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
