/** Product name shown in UIs and logs. */
export const APP_NAME = 'DineFlow';

/**
 * IDs are plain strings at runtime. The aliases document intent in signatures,
 * e.g. `function openShift(branchId: BranchId, deviceId: DeviceId)`.
 */
export type TenantId = string;
export type BranchId = string;
export type DeviceId = string;
export type UserId = string;

/** ISO 8601 timestamp in UTC, e.g. "2026-12-04T14:12:52.000Z". */
export type IsoDateTime = string;

/** ISO 4217 currency code, e.g. "LKR", "USD". */
export type CurrencyCode = string;

/**
 * Money is always stored as an integer number of minor units (cents),
 * never as a floating point amount. LKR 1,250.50 is { amountMinor: 125050, currency: 'LKR' }.
 */
export interface Money {
  amountMinor: number;
  currency: CurrencyCode;
}
