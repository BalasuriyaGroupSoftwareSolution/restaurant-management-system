import { describe, expect, it } from 'vitest';
import { decideAutoInstall, hourIn, nextPostponeUntil, type UpdatePolicyInput } from './update-policy.js';

const NOW = Date.parse('2026-12-12T16:00:00Z');
const HOUR = 3_600_000;

const free: UpdatePolicyInput = {
  ready: true,
  version: '0.3.0',
  mandatory: false,
  now: NOW,
  openOrders: 0,
  shiftOpen: false,
  idleSeconds: 20 * 60,
  localHour: 21,
  postponedUntil: null,
  attempt: null,
};

describe('update policy', () => {
  it('installs only when the till is free', () => {
    expect(decideAutoInstall(free)).toEqual({ install: true });
    expect(decideAutoInstall({ ...free, ready: false })).toEqual({ install: false, waitingFor: 'NOT_READY' });
    expect(decideAutoInstall({ ...free, openOrders: 1 })).toEqual({ install: false, waitingFor: 'OPEN_ORDERS' });
    expect(decideAutoInstall({ ...free, idleSeconds: 14 * 60 })).toEqual({ install: false, waitingFor: 'IN_USE' });
    expect(decideAutoInstall({ ...free, shiftOpen: true })).toEqual({ install: false, waitingFor: 'SHIFT_OPEN' });
  });

  it('installs with a shift open only in the quiet hours (2-5 am), and never with an open order', () => {
    expect(decideAutoInstall({ ...free, shiftOpen: true, localHour: 3 })).toEqual({ install: true });
    expect(decideAutoInstall({ ...free, shiftOpen: true, localHour: 5 })).toMatchObject({ install: false });
    expect(decideAutoInstall({ ...free, shiftOpen: true, localHour: 3, openOrders: 2 })).toEqual({ install: false, waitingFor: 'OPEN_ORDERS' });
  });

  it('respects a postpone for a normal update, but not for a required one', () => {
    const postponed = { ...free, postponedUntil: NOW + HOUR };
    expect(decideAutoInstall(postponed)).toEqual({ install: false, waitingFor: 'POSTPONED' });
    expect(decideAutoInstall({ ...postponed, mandatory: true })).toEqual({ install: true });
    expect(decideAutoInstall({ ...free, postponedUntil: NOW - 1 })).toEqual({ install: true });
  });

  it('waits 30 minutes after a failed install and stops after 3 failures of the same version', () => {
    const lastAt = new Date(NOW - 10 * 60_000).toISOString();
    expect(decideAutoInstall({ ...free, attempt: { version: '0.3.0', count: 1, lastAt } })).toEqual({ install: false, waitingFor: 'RETRY_LATER' });
    const old = new Date(NOW - 31 * 60_000).toISOString();
    expect(decideAutoInstall({ ...free, attempt: { version: '0.3.0', count: 2, lastAt: old } })).toEqual({ install: true });
    expect(decideAutoInstall({ ...free, attempt: { version: '0.3.0', count: 3, lastAt: old } })).toEqual({ install: false, waitingFor: 'FAILED_TOO_OFTEN' });
    // Failures of an older version do not count against a new one.
    expect(decideAutoInstall({ ...free, attempt: { version: '0.2.9', count: 3, lastAt } })).toEqual({ install: true });
  });

  it('lets a manager postpone a day at a time, for at most 3 days, and never a required update', () => {
    const readySince = NOW;
    const first = nextPostponeUntil({ mandatory: false, now: NOW, readySince, postponedUntil: null });
    expect(first).toBe(NOW + 24 * HOUR);
    const second = nextPostponeUntil({ mandatory: false, now: NOW, readySince, postponedUntil: first });
    expect(second).toBe(NOW + 48 * HOUR);
    const third = nextPostponeUntil({ mandatory: false, now: NOW, readySince, postponedUntil: second });
    expect(third).toBe(NOW + 72 * HOUR);
    expect(nextPostponeUntil({ mandatory: false, now: NOW, readySince, postponedUntil: third })).toBeNull();
    expect(nextPostponeUntil({ mandatory: true, now: NOW, readySince, postponedUntil: null })).toBeNull();
  });

  it('reads the hour in the restaurant time zone', () => {
    // 21:30 UTC is 03:00 the next day in Colombo (UTC+5:30).
    expect(hourIn('Asia/Colombo', Date.parse('2026-12-12T21:30:00Z'))).toBe(3);
    expect(hourIn('UTC', Date.parse('2026-12-12T21:30:00Z'))).toBe(21);
  });
});
