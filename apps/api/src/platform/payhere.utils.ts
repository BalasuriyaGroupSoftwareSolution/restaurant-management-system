import { createHash, timingSafeEqual } from 'node:crypto';

const md5 = (value: string) => createHash('md5').update(value, 'utf8').digest('hex').toUpperCase();

export function payHereCheckoutHash(merchantId: string, orderId: string, amount: string, currency: string, secret: string): string {
  return md5(`${merchantId}${orderId}${amount}${currency}${md5(secret)}`);
}

export function payHereNotificationHash(
  merchantId: string,
  orderId: string,
  amount: string,
  currency: string,
  statusCode: string,
  secret: string,
): string {
  return md5(`${merchantId}${orderId}${amount}${currency}${statusCode}${md5(secret)}`);
}

export function verifyPayHereNotificationHash(
  suppliedHash: string,
  merchantId: string,
  orderId: string,
  amount: string,
  currency: string,
  statusCode: string,
  secret: string,
): boolean {
  if (!/^[0-9A-Fa-f]{32}$/.test(suppliedHash)) return false;
  const expected = Buffer.from(payHereNotificationHash(merchantId, orderId, amount, currency, statusCode, secret), 'ascii');
  const supplied = Buffer.from(suppliedHash.toUpperCase(), 'ascii');
  return timingSafeEqual(expected, supplied);
}

export function payHereAmountMinor(value: string): number | null {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const major = BigInt(match[1]);
  const minor = BigInt((match[2] ?? '').padEnd(2, '0'));
  const amount = major * 100n + minor;
  return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
}

export function formatPayHereAmount(amountMinor: number): string {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new RangeError('PayHere amount must be a positive safe integer in minor units');
  const amount = BigInt(amountMinor);
  return `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`;
}
