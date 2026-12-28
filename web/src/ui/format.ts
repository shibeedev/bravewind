const STROOPS = 10_000_000n;

/** Stroops as XLM with at most two decimals. */
export function xlm(stroops: bigint | string): string {
  const cents = (BigInt(stroops) * 100n) / STROOPS;
  const rest = Number(cents % 100n);
  return `${(cents / 100n).toLocaleString('en-US')}${rest ? `.${String(rest).padStart(2, '0').replace(/0$/, '')}` : ''}`;
}

/** 95 becomes 1:35. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const short = (code: string) => (code.length > 12 ? `${code.slice(0, 5)}…${code.slice(-4)}` : code);
