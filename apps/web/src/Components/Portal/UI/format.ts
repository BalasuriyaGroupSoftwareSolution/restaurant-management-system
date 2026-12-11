/** Shared formatting for the back office: money in minor units, dates in Sri Lanka time. */

export { money, toMinor, day, dayTime, errorText } from '../Platform/platform';

/** "5 min ago", "3 h ago", "2 days ago". */
export function ago(at: string | null | undefined): string {
  if (!at) return '';
  const mins = Math.round((Date.now() - new Date(at).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** Time of day only, like "14:05". */
export function clock(at: string | null | undefined): string {
  return at ? new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo' }) : '';
}

/** Percent change from before to now; null when there is nothing to compare with. */
export function percentChange(now: number, before: number): number | null {
  if (before === 0) return now === 0 ? 0 : null;
  return ((now - before) / before) * 100;
}
