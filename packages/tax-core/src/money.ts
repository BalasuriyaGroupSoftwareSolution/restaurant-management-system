/**
 * Money is always an integer number of minor units (cents). JavaScript numbers
 * are exact for integers up to 9,007,199,254,740,991, far above any bill.
 */
export function assertMinorUnits(value: number, what = 'amount'): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${what} must be a whole number of minor units, got ${value}`);
  }
}

/** Formats minor units for display, e.g. 125050 with 2 decimals -> "1,250.50". */
export function formatMinor(amountMinor: number, decimals: number, locale = 'en-LK'): string {
  assertMinorUnits(amountMinor);
  const value = amountMinor / 10 ** decimals;
  return value.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Parses a typed amount like "1,250.50" into minor units, refusing extra decimals. */
export function parseToMinor(text: string, decimals: number): number {
  const cleaned = text.replace(/[,\s]/g, '');
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) throw new Error(`"${text}" is not an amount`);
  const [, sign, whole, fraction = ''] = match;
  if (fraction.length > decimals) throw new Error(`"${text}" has more than ${decimals} decimals`);
  const minor = Number(whole) * 10 ** decimals + Number(fraction.padEnd(decimals, '0') || '0');
  assertMinorUnits(minor);
  return sign ? -minor : minor;
}
