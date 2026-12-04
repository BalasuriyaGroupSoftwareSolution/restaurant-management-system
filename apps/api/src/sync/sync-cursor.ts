import { BadRequestException } from '@nestjs/common';

/**
 * Where a till is in the menu feed. `lo`..`hi` is the window of transaction
 * ids being read; `t`/`e`/`i` is the last row already sent inside it (for
 * paging). Opaque to the POS: it sends back exactly what it was given.
 */
export interface SyncCursor {
  v: 1;
  lo: string;
  hi: string | null;
  t: string;
  e: string;
  i: string;
}

export const START_CURSOR: SyncCursor = { v: 1, lo: '0', hi: null, t: '0', e: '', i: '' };

const DIGITS = /^\d{1,20}$/;

export function encodeCursor(c: SyncCursor): string {
  return Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string | undefined): SyncCursor {
  if (!raw) return START_CURSOR;
  let c: SyncCursor;
  try {
    c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as SyncCursor;
  } catch {
    throw new BadRequestException('Invalid sync cursor');
  }
  const ok =
    c &&
    c.v === 1 &&
    DIGITS.test(c.lo) &&
    (c.hi === null || DIGITS.test(c.hi)) &&
    DIGITS.test(c.t) &&
    typeof c.e === 'string' &&
    c.e.length <= 40 &&
    typeof c.i === 'string' &&
    c.i.length <= 40;
  if (!ok) throw new BadRequestException('Invalid sync cursor');
  return c;
}
