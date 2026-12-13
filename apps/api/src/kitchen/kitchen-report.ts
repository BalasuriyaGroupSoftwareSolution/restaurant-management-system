import { DEFAULT_KITCHEN_STATION, type PosOrder } from '@dineflow/shared-types';

export interface StationFigures {
  station: string;
  name: string;
  targetMinutes: number;
  tickets: number;
  cancelled: number;
  /** Tickets with a ready time: the ones prep time is measured on. */
  timed: number;
  avgPrepSeconds: number | null;
  medianPrepSeconds: number | null;
  late: number;
  /** Late tickets as a share of timed ones, in basis points. */
  lateBp: number;
  byHour: { hour: number; tickets: number; late: number }[];
}

/**
 * The kitchen report from the tickets the tills synced with each order:
 * prep time is made (ticket created) to ready; a ticket is late when it took
 * longer than its station's target. Pure, so it is unit tested.
 */
export function kitchenFigures(
  orders: Pick<PosOrder, 'kitchenTickets'>[],
  stations: Map<string, { name: string; targetMinutes: number }>,
  hourOf: (iso: string) => number,
  defaultTarget = 15,
): StationFigures[] {
  const by = new Map<string, { secs: number[]; tickets: number; cancelled: number; late: number; hours: Map<number, { tickets: number; late: number }> }>();
  for (const o of orders) {
    for (const t of o.kitchenTickets ?? []) {
      const code = (t.station || DEFAULT_KITCHEN_STATION).toUpperCase();
      const s = by.get(code) ?? { secs: [] as number[], tickets: 0, cancelled: 0, late: 0, hours: new Map<number, { tickets: number; late: number }>() };
      by.set(code, s);
      if (t.kind === 'CANCEL') {
        s.cancelled++;
        continue;
      }
      s.tickets++;
      const h = hourOf(t.createdAt);
      const hr = s.hours.get(h) ?? { tickets: 0, late: 0 };
      hr.tickets++;
      s.hours.set(h, hr);
      if (!t.readyAt) continue;
      const secs = Math.max(0, Math.round((Date.parse(t.readyAt) - Date.parse(t.createdAt)) / 1000));
      s.secs.push(secs);
      const target = (stations.get(code)?.targetMinutes ?? defaultTarget) * 60;
      if (secs > target) {
        s.late++;
        hr.late++;
      }
    }
  }
  return [...by.entries()]
    .map(([code, s]) => {
      const sorted = [...s.secs].sort((a, b) => a - b);
      const mid = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2]! : Math.round((sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2)) : null;
      return {
        station: code,
        name: stations.get(code)?.name ?? code,
        targetMinutes: stations.get(code)?.targetMinutes ?? defaultTarget,
        tickets: s.tickets,
        cancelled: s.cancelled,
        timed: sorted.length,
        avgPrepSeconds: sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : null,
        medianPrepSeconds: mid,
        late: s.late,
        lateBp: sorted.length ? Math.round((s.late / sorted.length) * 10000) : 0,
        byHour: [...s.hours.entries()].sort((a, b) => a[0] - b[0]).map(([hour, v]) => ({ hour, ...v })),
      };
    })
    .sort((a, b) => b.tickets - a.tickets);
}
