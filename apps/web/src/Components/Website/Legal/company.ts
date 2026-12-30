/**
 * The company behind this website, from deploy/prod.env (COMPANY_...), put in
 * at build time by deploy/deploy.ps1. Card payment companies such as PayHere
 * check that these are on the website.
 */
const env = import.meta.env;

export const COMPANY = {
  name: env.VITE_COMPANY_NAME || 'Balasuriya Group Software Solutions',
  registration: env.VITE_COMPANY_REGISTRATION || '',
  address: env.VITE_COMPANY_ADDRESS || '',
  phone: env.VITE_COMPANY_PHONE || '',
  email: env.VITE_COMPANY_EMAIL || '',
};

/** Shown on each policy. Change it when the text of a policy changes. */
export const POLICY_DATE = '30 December 2026';
