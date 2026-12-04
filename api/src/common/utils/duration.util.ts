export function parseDurationToMs(duration: string | number): number {
  if (typeof duration === 'number') {
    return duration;
  }

  const match = duration.match(/^(\d+)\s*(ms|s|m|h|d)?$/i);
  if (!match) {
    const num = Number(duration);
    if (!Number.isNaN(num)) {
      return num;
    }
    throw new Error(`Invalid duration string: ${duration}`);
  }

  const val = Number(match[1]);
  const unit = (match[2] || 'ms').toLowerCase();

  switch (unit) {
    case 'ms':
      return val;
    case 's':
      return val * 1000;
    case 'm':
      return val * 60 * 1000;
    case 'h':
      return val * 60 * 60 * 1000;
    case 'd':
      return val * 24 * 60 * 60 * 1000;
    default:
      return val;
  }
}
