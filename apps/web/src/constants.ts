export const PRODUCT_NAME = import.meta.env.VITE_PRODUCT_NAME;
export const PORTAL_URL = `${import.meta.env.VITE_PORTAL_URL}`;
export const WEBSITE_URL = `${import.meta.env.VITE_WEBSITE_URL}`;
// In development, call the API on the host the page was opened on (localhost or
// the LAN IP): auth cookies are SameSite=Lax and Chrome blocks a LAN page from
// calling localhost, so the page and the API must share a host.
const sameHostInDev = (url: string): string => {
  if (!import.meta.env.DEV || typeof window === 'undefined') return url;
  try {
    const u = new URL(url);
    u.hostname = window.location.hostname;
    return u.origin;
  } catch {
    return url;
  }
};

export const API_URL = sameHostInDev(`${import.meta.env.VITE_BACKEND_API_URL}`);
export const CAPTCHA_SITE_KEY = import.meta.env.VITE_CAPTCHA_SITE_KEY || '';
