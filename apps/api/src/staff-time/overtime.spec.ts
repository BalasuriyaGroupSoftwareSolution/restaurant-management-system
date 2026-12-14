import { describe, expect, it } from 'vitest';
import { overtimeMinutes } from './staff-time.service.js';

const days = (list: [string, number][]) => new Map(list);

describe('overtimeMinutes', () => {
  it('is zero without rules', () => {
    expect(overtimeMinutes(days([['2026-12-07', 900]]), null, null)).toBe(0);
  });

  it('counts minutes over the daily limit', () => {
    // Mon 10h, Tue 7h, Wed 9h with an 8h day: 2h + 1h.
    expect(overtimeMinutes(days([['2026-12-07', 600], ['2026-12-08', 420], ['2026-12-09', 540]]), 480, null)).toBe(180);
  });

  it('takes the larger of the daily and weekly rules, per week', () => {
    // Six 8h days = 48h; 45h week gives 3h, the 8h day gives 0.
    const six = days(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'].map((d) => [d, 480]));
    expect(overtimeMinutes(six, 480, 2700)).toBe(180);
    // A long Monday in the next week is its own week.
    six.set('2026-12-14', 660);
    expect(overtimeMinutes(six, 480, 2700)).toBe(180 + 180);
  });

  it('a Sunday belongs to the week that started on Monday', () => {
    expect(overtimeMinutes(days([['2026-12-13', 600], ['2026-12-07', 2400]]), null, 2700)).toBe(300);
  });
});
