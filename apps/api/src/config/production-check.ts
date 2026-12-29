/**
 * Settings checked before the API starts with NODE_ENV=production (Stage 12).
 * A live restaurant must never run on a development secret, the default
 * database password, a plain-HTTP origin or the RAMIS test double, so the API
 * refuses to start and lists every problem at once.
 */
const SECRETS = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'JWT_EMAIL_VERIFICATION_SECRET', 'JWT_PASSWORD_RESET_SECRET', 'SHA_SECRET'] as const;
const MIN_SECRET_LENGTH = 32;
const WEAK_MARKERS = ['dev_', 'change_in_production', 'changeme', 'secret_key', 'ci-only', 'example'];
const WEAK_DB_PASSWORDS = new Set(['', 'postgres', 'password', 'admin', 'x']);

export function productionConfigProblems(env: Record<string, string | undefined>): string[] {
  if (env.NODE_ENV !== 'production') return [];
  const problems: string[] = [];

  const seen = new Map<string, string>();
  for (const key of SECRETS) {
    const value = env[key] ?? '';
    if (!value) problems.push(`${key} is not set`);
    else if (value.length < MIN_SECRET_LENGTH) problems.push(`${key} is shorter than ${MIN_SECRET_LENGTH} characters`);
    else if (WEAK_MARKERS.some((m) => value.toLowerCase().includes(m))) problems.push(`${key} looks like a development or example value`);
    else if (seen.has(value)) problems.push(`${key} is the same as ${seen.get(value)}; use a different secret for each`);
    if (value) seen.set(value, key);
  }

  if (WEAK_DB_PASSWORDS.has(env.DB_PASSWORD ?? '')) problems.push('DB_PASSWORD is empty or a default password');
  if (env.SEED_DB === 'true') problems.push('SEED_DB=true: seeding is not allowed in production');
  if ((env.RAMIS_ADAPTER ?? 'stub') === 'fake') problems.push('RAMIS_ADAPTER=fake is a test double');

  const origins = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  if (!origins.length) problems.push('ALLOWED_ORIGINS is not set (the dashboard address, https://...)');
  for (const o of origins) {
    if (o === '*' || o.includes('*')) problems.push(`ALLOWED_ORIGINS must list exact addresses, not ${o}`);
    else if (!o.startsWith('https://')) problems.push(`ALLOWED_ORIGINS ${o} is not https`);
  }
  if (env.API_URL && !env.API_URL.startsWith('https://')) problems.push('API_URL is not https (tills only connect over https)');

  const payHereKeys = [
    'PAYHERE_MODE',
    'PAYHERE_MERCHANT_ID',
    'PAYHERE_MERCHANT_SECRET',
    'PAYHERE_APP_ID',
    'PAYHERE_APP_SECRET',
    'PAYHERE_RETURN_URL',
    'PAYHERE_CANCEL_URL',
  ] as const;
  const hasPayHereSettings = payHereKeys.some((key) => !!env[key]?.trim());
  if (hasPayHereSettings) {
    for (const key of payHereKeys) {
      if (!env[key]?.trim()) problems.push(`${key} is required when PayHere is configured`);
    }
    if (env.PAYHERE_MODE && !['sandbox', 'live'].includes(env.PAYHERE_MODE.toLowerCase())) {
      problems.push('PAYHERE_MODE must be "sandbox" or "live"');
    }
    if (env.PAYHERE_MERCHANT_ID && !/^\d+$/.test(env.PAYHERE_MERCHANT_ID)) {
      problems.push('PAYHERE_MERCHANT_ID must contain only digits');
    }
    for (const key of ['PAYHERE_RETURN_URL', 'PAYHERE_CANCEL_URL'] as const) {
      if (env[key] && !env[key].startsWith('https://')) problems.push(`${key} is not https`);
    }
  }

  return problems;
}
