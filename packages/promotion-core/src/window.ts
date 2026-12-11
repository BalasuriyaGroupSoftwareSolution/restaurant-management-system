import type { PromotionContext, PromotionDefinition, SkipReason } from './types.js';

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
};

/**
 * Is the promotion running at this moment, at this branch? Checks only the
 * schedule and branch: dates (both included), days of the week and the time
 * of day (an end before the start runs past midnight; the end is not
 * included). Returns null when it is running, else why not.
 */
export function scheduleProblem(p: PromotionDefinition, ctx: Pick<PromotionContext, 'date' | 'time' | 'weekday' | 'branchId'>): SkipReason | null {
  if (p.branchIds && p.branchIds.length > 0 && !p.branchIds.includes(ctx.branchId)) return 'NOT_THIS_BRANCH';
  if (p.startsOn && ctx.date < p.startsOn) return 'NOT_STARTED';
  if (p.endsOn && ctx.date > p.endsOn) return 'ENDED';
  if (p.days && p.days.length > 0 && !p.days.includes(ctx.weekday)) return 'NOT_THIS_DAY';
  if (p.startTime || p.endTime) {
    const now = minutes(ctx.time);
    const start = p.startTime ? minutes(p.startTime) : 0;
    const end = p.endTime ? minutes(p.endTime) : 24 * 60;
    const inside = start <= end ? now >= start && now < end : now >= start || now < end;
    if (!inside) return 'NOT_THIS_TIME';
  }
  return null;
}

/**
 * The branch's local date, time and weekday for an instant, in its IANA time
 * zone (e.g. Asia/Colombo). The till and the cloud both use this, so both
 * agree on whether a promotion was running.
 */
export function localMoment(at: Date, timeZone: string): { date: string; time: string; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
    weekday,
  };
}
