/** $1.2B, $80M, -$80M, $4.5M */
export function shortDollars(n: number): string {
  const size = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (size >= 999_500_000) return `${sign}$${(size / 1_000_000_000).toFixed(1)}B`;
  return `${sign}$${(size / 1_000_000).toFixed(size < 9_950_000 ? 1 : 0)}M`;
}

/** A fraction as a percent: 0.155 → "15.5%", -0.25 → "-25%" with 0 digits. */
export function percent(fraction: number, digits = 1): string {
  const text = (fraction * 100).toFixed(digits);
  return `${text === `-${(0).toFixed(digits)}` ? (0).toFixed(digits) : text}%`; // never "-0.0%"
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2007-11-06" → "Nov 2007". Own month names: Intl's differ between installs. */
export function monthYear(iso: string): string {
  return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

/** A price to put in an order: always cents, and more digits for a coin under $1. */
export function priceText(n: number): string {
  return `$${n.toLocaleString("en-US", n >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 })}`;
}

/** $1,383 for an amount, $12.40 under $100, so a small amount still reads right. */
export function dollars(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: n < 100 ? 2 : 0, maximumFractionDigits: n < 100 ? 2 : 0 })}`;
}
