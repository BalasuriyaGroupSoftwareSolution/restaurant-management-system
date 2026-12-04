import type { ValueTransformer } from 'typeorm';

/**
 * PostgreSQL returns bigint columns as strings. Money is stored as bigint minor
 * units and used as a JavaScript number (exact up to 9e15).
 */
export const moneyTransformer: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | number | null) => (value === null ? null : Number(value)),
};
