import { PORTAL_URL } from '../../constants';

/**
 * Address of a page in the DineFlow Cloud back office (the Portal app), for example
 * portalHref('login'). Restaurants sign in, sign up and work there; this public
 * site only links to it. In development the host follows the address bar
 * (localhost or the LAN IP) so the sign-in cookie is shared.
 */
export function portalHref(path = ''): string {
  const base = PORTAL_URL && PORTAL_URL !== 'undefined' ? PORTAL_URL : '/_Pages/Portal';
  let url = `${base.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    try {
      const u = new URL(url, window.location.href);
      u.hostname = window.location.hostname;
      url = u.toString();
    } catch {
      /* keep url */
    }
  }
  return url;
}
