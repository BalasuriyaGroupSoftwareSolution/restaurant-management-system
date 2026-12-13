import { describe, expect, it } from 'vitest';
import { tableOrders, upcomingByTable } from './TablesView';

describe('tables view', () => {
  it('groups open orders by table name, whatever the case or spaces', () => {
    const o = (id: string, tableLabel: string | null) => ({ id, receiptNo: id, status: 'OPEN', channel: 'DINE_IN', tableLabel, customerName: null, totalMinor: 100, lineCount: 1, openedAt: new Date().toISOString() }) as never;
    const map = tableOrders([o('a', '4'), o('b', ' 4 '), o('c', 'T2'), o('d', null)]);
    expect(map.get('4')?.map((x: { id: string }) => x.id)).toEqual(['a', 'b']);
    expect(map.get('t2')?.length).toBe(1);
    expect(map.size).toBe(2);
  });

  it('marks each table with its next booking within two hours', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    const b = (ref: string, minutes: number, tableIds: string[], status: 'BOOKED' | 'SEATED' = 'BOOKED') => ({ reference: ref, guestName: ref, partySize: 2, startsAt: new Date(now + minutes * 60_000).toISOString(), durationMinutes: 90, tableIds, status });
    const soon = upcomingByTable([b('later', 90, ['t1']), b('first', 30, ['t1']), b('far', 180, ['t2']), b('late', -10, ['t3']), b('sat', 10, ['t4'], 'SEATED')], now);
    expect(soon.get('t1')?.reference).toBe('first');
    expect(soon.has('t2')).toBe(false);
    expect(soon.get('t3')?.reference).toBe('late');
    expect(soon.has('t4')).toBe(false);
  });
});
