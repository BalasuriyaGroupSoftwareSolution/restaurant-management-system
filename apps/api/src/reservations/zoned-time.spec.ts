import { describe, expect, it } from 'vitest';
import { isLocalDate, isLocalTime, localDateOf, localTimeOf, localToInstant, minutesOf, timeOfMinutes } from './zoned-time.js';

describe('zoned time', () => {
  it('turns Colombo wall-clock time into the instant and back', () => {
    const at = localToInstant('2026-12-20', '19:30', 'Asia/Colombo');
    expect(at.toISOString()).toBe('2026-12-20T14:00:00.000Z');
    expect(localDateOf(at, 'Asia/Colombo')).toBe('2026-12-20');
    expect(localTimeOf(at, 'Asia/Colombo')).toBe('19:30');
    // Just after midnight local is still the previous day in UTC.
    expect(localToInstant('2026-12-20', '00:15', 'Asia/Colombo').toISOString()).toBe('2026-12-19T18:45:00.000Z');
  });

  it('copes with zones that change their clocks', () => {
    // London in summer is UTC+1, in winter UTC+0.
    expect(localToInstant('2026-07-01', '12:00', 'Europe/London').toISOString()).toBe('2026-07-01T11:00:00.000Z');
    expect(localToInstant('2026-12-01', '12:00', 'Europe/London').toISOString()).toBe('2026-12-01T12:00:00.000Z');
  });

  it('checks dates and times', () => {
    expect(isLocalDate('2026-12-20')).toBe(true);
    expect(isLocalDate('2026-13-01')).toBe(false);
    expect(isLocalDate('2026-02-31')).toBe(false);
    expect(isLocalDate('20-12-2026')).toBe(false);
    expect(isLocalTime('09:05')).toBe(true);
    expect(isLocalTime('24:00')).toBe(false);
    expect(minutesOf('19:30')).toBe(1170);
    expect(timeOfMinutes(1170)).toBe('19:30');
  });
});
