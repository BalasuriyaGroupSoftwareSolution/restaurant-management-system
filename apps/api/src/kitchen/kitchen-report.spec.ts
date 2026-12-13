import { describe, expect, it } from 'vitest';
import type { KitchenTicket } from '@dineflow/shared-types';
import { kitchenFigures } from './kitchen-report.js';

const t = (station: string, made: string, ready: string | null, kind: 'NEW' | 'CANCEL' = 'NEW'): KitchenTicket => ({
  id: `${station}${made}`,
  station,
  number: 1,
  kind,
  status: ready ? 'READY' : 'NEW',
  lineIds: [],
  createdAt: `2026-12-13T${made}:00Z`,
  startedAt: null,
  readyAt: ready ? `2026-12-13T${ready}:00Z` : null,
  doneAt: null,
});

describe('kitchen report', () => {
  it('measures made-to-ready time per station and counts late tickets against the station target', () => {
    const orders = [
      { kitchenTickets: [t('GRILL', '10:00', '10:08'), t('BAR', '10:00', '10:02')] },
      { kitchenTickets: [t('GRILL', '10:30', '10:52'), t('grill', '11:00', null), t('GRILL', '11:05', null, 'CANCEL')] },
      { kitchenTickets: [t('', '11:10', '11:20')] },
    ];
    const stations = new Map([['GRILL', { name: 'Grill', targetMinutes: 20 }]]);
    const r = kitchenFigures(orders, stations, (iso) => new Date(iso).getUTCHours());
    const grill = r.find((x) => x.station === 'GRILL')!;
    expect(grill).toMatchObject({ name: 'Grill', tickets: 3, cancelled: 1, timed: 2, avgPrepSeconds: 900, medianPrepSeconds: 900, late: 1, lateBp: 5000 });
    expect(grill.byHour).toEqual([{ hour: 10, tickets: 2, late: 1 }, { hour: 11, tickets: 1, late: 0 }]);
    // No station row: the default 15 minute target and the code as the name; empty code is MAIN.
    expect(r.find((x) => x.station === 'BAR')).toMatchObject({ name: 'BAR', targetMinutes: 15, late: 0 });
    expect(r.find((x) => x.station === 'MAIN')).toMatchObject({ tickets: 1, avgPrepSeconds: 600 });
    expect(r[0]!.station).toBe('GRILL');
  });
});
