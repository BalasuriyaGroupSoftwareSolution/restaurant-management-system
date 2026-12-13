/**
 * Wall-clock times in a restaurant's time zone, without a date library.
 * Reservations are made in local time ("Friday 19:30 in Colombo") and stored
 * as instants.
 */

const parts = (at: Date, timeZone: string) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(at);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') % 24, min: get('minute'), s: get('second') };
};

/** Milliseconds the zone is ahead of UTC at that instant. */
function offsetAt(at: Date, timeZone: string): number {
  const x = parts(at, timeZone);
  return Date.UTC(x.y, x.m - 1, x.d, x.h, x.min, x.s) - Math.floor(at.getTime() / 1000) * 1000;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** A real calendar date as YYYY-MM-DD (so 2026-02-31 is refused). */
export const isLocalDate = (s: unknown): s is string => typeof s === 'string' && DATE.test(s) && new Date(`${s}T00:00:00Z`).getTime() > 0 && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const isLocalTime = (s: unknown): s is string => typeof s === 'string' && TIME.test(s);

/** The instant of a local date and time ("2026-12-20", "19:30") in the zone. */
export function localToInstant(date: string, time: string, timeZone: string): Date {
  const [, y, m, d] = DATE.exec(date)!.map(Number) as [number, number, number, number];
  const [, h, min] = TIME.exec(time)!.map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, h, min);
  let at = guess - offsetAt(new Date(guess), timeZone);
  at = guess - offsetAt(new Date(at), timeZone); // once more, for days the clocks change
  return new Date(at);
}

/** The local date ("2026-12-20") of an instant. */
export function localDateOf(at: Date, timeZone: string): string {
  const x = parts(at, timeZone);
  return `${x.y}-${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;
}

/** The local time ("19:30") of an instant. */
export function localTimeOf(at: Date, timeZone: string): string {
  const x = parts(at, timeZone);
  return `${String(x.h).padStart(2, '0')}:${String(x.min).padStart(2, '0')}`;
}

/** Minutes after midnight of "HH:MM". */
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const timeOfMinutes = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
