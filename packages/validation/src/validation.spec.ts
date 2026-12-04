import { describe, expect, it } from 'vitest';
import {
  defaultInvoiceSeriesCode,
  isValidBranchCode,
  isValidInvoiceSeriesCode,
  isValidPin,
  isValidTaxId,
  isValidTerminalCode,
  isValidTimeZone,
  normalizeCode,
  slugify,
  TENANT_SLUG_PATTERN,
} from './index.js';

describe('codes', () => {
  it('accepts short uppercase alphanumeric branch and terminal codes', () => {
    expect(isValidBranchCode('BR03')).toBe(true);
    expect(isValidBranchCode('br03')).toBe(false);
    expect(isValidBranchCode('BR_03')).toBe(false);
    expect(isValidBranchCode('TOOLONG')).toBe(false);
    expect(isValidTerminalCode('T1')).toBe(true);
    expect(isValidTerminalCode('T12345')).toBe(false);
  });

  it('uses the branch code as the default invoice series code', () => {
    expect(defaultInvoiceSeriesCode(' br03')).toBe('BR03');
    expect(() => defaultInvoiceSeriesCode('BR-03')).toThrow();
  });

  it('limits the invoice series code to 15 alphanumeric characters', () => {
    expect(isValidInvoiceSeriesCode('BR03T1')).toBe(true);
    expect(isValidInvoiceSeriesCode('A'.repeat(15))).toBe(true);
    expect(isValidInvoiceSeriesCode('A'.repeat(16))).toBe(false);
    expect(isValidInvoiceSeriesCode('BR 03')).toBe(false);
    expect(normalizeCode(' t1 ')).toBe('T1');
  });
});

describe('tax ids', () => {
  it('requires 9 digits for Sri Lanka', () => {
    expect(isValidTaxId('LK', '123456789')).toBe(true);
    expect(isValidTaxId('lk', '123 456 789')).toBe(true);
    expect(isValidTaxId('LK', '12345678')).toBe(false);
    expect(isValidTaxId('LK', '12345678A')).toBe(false);
  });

  it('falls back to a loose rule for other countries', () => {
    expect(isValidTaxId('GB', 'GB123456789')).toBe(true);
    expect(isValidTaxId('GB', '')).toBe(false);
  });
});

describe('staff PINs', () => {
  it('accepts 4 to 8 digits and rejects obvious PINs', () => {
    expect(isValidPin('2580')).toBe(true);
    expect(isValidPin('1234')).toBe(false);
    expect(isValidPin('12a4')).toBe(false);
    expect(isValidPin('123456789')).toBe(false);
  });
});

describe('locale', () => {
  it('checks IANA time zones', () => {
    expect(isValidTimeZone('Asia/Colombo')).toBe(true);
    expect(isValidTimeZone('Mars/Base')).toBe(false);
  });

  it('makes URL slugs', () => {
    const slug = slugify("Saman's Kitchen & Bar");
    expect(slug).toBe('saman-s-kitchen-bar');
    expect(TENANT_SLUG_PATTERN.test(slug)).toBe(true);
  });
});
