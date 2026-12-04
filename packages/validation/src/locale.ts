/** ISO 3166-1 alpha-2 country code, e.g. "LK". */
export const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

/** ISO 4217 currency code, e.g. "LKR". */
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

/** Tenant slug used in URLs: lowercase letters, digits and dashes, 3 to 40 characters. */
export const TENANT_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;

/** True if the runtime knows the IANA time zone, e.g. "Asia/Colombo". */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}
