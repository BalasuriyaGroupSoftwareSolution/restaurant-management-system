/** What the Tills page shows as the computer's name. */
export function hostname(): string {
  const ua = navigator.userAgent;
  const kind = /iPad|Macintosh.*Mobile/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android tablet' : /CrOS/.test(ua) ? 'Chromebook' : 'Web browser';
  return `${kind} (website till)`;
}
export const tmpdir = () => '/tmp';
