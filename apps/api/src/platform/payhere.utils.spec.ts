import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  formatPayHereAmount,
  payHereAmountMinor,
  payHereCheckoutHash,
  payHereNotificationHash,
  verifyPayHereNotificationHash,
} from './payhere.utils.js';

describe('PayHere helpers', () => {
  it('creates the documented checkout and notification checksums', () => {
    const md5 = (value: string) => createHash('md5').update(value, 'utf8').digest('hex').toUpperCase();
    const secretHash = md5('merchant-secret');
    expect(payHereCheckoutHash('123', 'DF-order', '1250.00', 'LKR', 'merchant-secret'))
      .toBe(md5(`123DF-order1250.00LKR${secretHash}`));
    const signature = payHereNotificationHash('123', 'DF-order', '1250.00', 'LKR', '2', 'merchant-secret');
    expect(verifyPayHereNotificationHash(signature.toLowerCase(), '123', 'DF-order', '1250.00', 'LKR', '2', 'merchant-secret')).toBe(true);
    expect(verifyPayHereNotificationHash(signature, '123', 'DF-order', '1250.00', 'LKR', '-2', 'merchant-secret')).toBe(false);
  });

  it('converts only bounded two-decimal amounts without floating point', () => {
    expect(payHereAmountMinor('1250')).toBe(125000);
    expect(payHereAmountMinor('1250.3')).toBe(125030);
    expect(payHereAmountMinor('1250.30')).toBe(125030);
    expect(payHereAmountMinor('1.234')).toBeNull();
    expect(payHereAmountMinor('-1.00')).toBeNull();
    expect(formatPayHereAmount(125030)).toBe('1250.30');
    expect(() => formatPayHereAmount(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });
});
