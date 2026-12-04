/** $1.2B, $80M, -$80M, $4.5M */
export function shortDollars(n: number): string {
  const size = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (size >= 999_500_000) return `${sign}$${(size / 1_000_000_000).toFixed(1)}B`;
  return `${sign}$${(size / 1_000_000).toFixed(size < 9_950_000 ? 1 : 0)}M`;
}
