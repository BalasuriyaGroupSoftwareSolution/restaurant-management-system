/** The website till (apps/web/till): its own app on the portal's address, so it opens with no internet. */
export const TILL_PATH = '/till/';

/** Website tills update with the website, so their version never matches a Windows release. */
export const isWebsiteTill = (appVersion: string | null | undefined) => !!appVersion?.includes('-web.');
