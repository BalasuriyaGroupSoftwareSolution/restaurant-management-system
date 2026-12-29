import { describe, expect, it } from 'vitest';
import { productionConfigProblems } from './production-check.js';

const s = (c: string) => c.repeat(40);
const good = {
  NODE_ENV: 'production',
  JWT_ACCESS_SECRET: s('a'),
  JWT_REFRESH_SECRET: s('b'),
  JWT_EMAIL_VERIFICATION_SECRET: s('c'),
  JWT_PASSWORD_RESET_SECRET: s('d'),
  SHA_SECRET: s('e'),
  DB_PASSWORD: 'V3ry-long-database-password',
  ALLOWED_ORIGINS: 'https://app.dineflow.lk',
  API_URL: 'https://api.dineflow.lk',
};

describe('productionConfigProblems', () => {
  it('accepts a complete production setup', () => {
    expect(productionConfigProblems(good)).toEqual([]);
  });

  it('checks nothing outside production', () => {
    expect(productionConfigProblems({ NODE_ENV: 'development' })).toEqual([]);
  });

  it('refuses missing, short, development and repeated secrets', () => {
    const p = productionConfigProblems({
      ...good,
      JWT_ACCESS_SECRET: undefined,
      JWT_REFRESH_SECRET: 'short',
      JWT_EMAIL_VERIFICATION_SECRET: 'dev_jwt_email_verification_secret_key_long_enough',
      SHA_SECRET: s('d'),
    });
    expect(p).toEqual([
      'JWT_ACCESS_SECRET is not set',
      'JWT_REFRESH_SECRET is shorter than 32 characters',
      'JWT_EMAIL_VERIFICATION_SECRET looks like a development or example value',
      'SHA_SECRET is the same as JWT_PASSWORD_RESET_SECRET; use a different secret for each',
    ]);
  });

  it('refuses default database passwords, test settings and plain-HTTP addresses', () => {
    const p = productionConfigProblems({
      ...good,
      DB_PASSWORD: 'postgres',
      SEED_DB: 'true',
      RAMIS_ADAPTER: 'fake',
      ALLOWED_ORIGINS: 'http://app.dineflow.lk,*',
      API_URL: 'http://api.dineflow.lk',
    });
    expect(p).toHaveLength(6);
    expect(p).toContain('RAMIS_ADAPTER=fake is a test double');
    expect(p).toContain('ALLOWED_ORIGINS http://app.dineflow.lk is not https');
  });

  it('needs the dashboard address', () => {
    expect(productionConfigProblems({ ...good, ALLOWED_ORIGINS: '' })).toContain('ALLOWED_ORIGINS is not set (the dashboard address, https://...)');
  });

  it('requires a complete HTTPS PayHere configuration when any provider setting is enabled', () => {
    const partial = productionConfigProblems({ ...good, PAYHERE_MODE: 'live' });
    expect(partial).toContain('PAYHERE_MERCHANT_ID is required when PayHere is configured');
    expect(partial).toContain('PAYHERE_APP_SECRET is required when PayHere is configured');
    const complete = productionConfigProblems({
      ...good,
      PAYHERE_MODE: 'sandbox',
      PAYHERE_MERCHANT_ID: '123456',
      PAYHERE_MERCHANT_SECRET: 'merchant-secret',
      PAYHERE_APP_ID: 'app-id',
      PAYHERE_APP_SECRET: 'app-secret',
      PAYHERE_RETURN_URL: 'https://app.dineflow.lk/billing',
      PAYHERE_CANCEL_URL: 'https://app.dineflow.lk/billing',
    });
    expect(complete).toEqual([]);
  });
});
