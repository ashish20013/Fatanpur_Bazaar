import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env';

/**
 * Staging test logins (owner decision 7 Dec 2026). The one property that matters: these lines can
 * never be live on the shop — the API refuses to boot with them next to a non-staging origin.
 */
const BASE: Record<string, string> = {
  NODE_ENV: 'production',
  APP_URL: 'https://staging.fatanpurbazaar.com',
  API_URL: 'https://staging-api.fatanpurbazaar.com',
  ALLOWED_ORIGINS: 'https://staging.fatanpurbazaar.com',
  DB_HOST: 'db',
  DB_NAME: 'fb',
  DB_USER: 'fb',
  DB_PASSWORD: 'x'.repeat(24),
  JWT_SECRET: 'a'.repeat(16) + 'b'.repeat(16) + 'c',
  JWT_REFRESH_SECRET: 'd'.repeat(16) + 'e'.repeat(16) + 'f',
  APP_SECRET: 'g'.repeat(16) + 'h'.repeat(16) + 'i',
  EDGE_SECRET: 'j'.repeat(16) + 'k'.repeat(16) + 'l',
  STORAGE_PATH: '/tmp/fb-storage',
  TZ: 'Asia/Kolkata',
};
const TEST = { TEST_LOGIN_PHONES: '6000000001,6000000002', TEST_LOGIN_OTP: '48261937', TEST_LOGIN_UNTIL: '2027-01-31' };
const errors = (r: ReturnType<typeof parseEnv>): string => (r.ok ? '' : r.errors.join(' | '));

describe('env: staging test logins', () => {
  it('boots on a staging origin with all three lines', () => {
    const r = parseEnv({ ...BASE, ...TEST });
    assert.equal(r.ok, true, errors(r));
    if (r.ok) assert.deepEqual(r.env.TEST_LOGIN_PHONES, ['6000000001', '6000000002']);
  });

  it('REFUSES to boot when any allowed origin is the live shop', () => {
    for (const origins of ['https://fatanpurbazaar.com', 'https://staging.fatanpurbazaar.com,https://www.fatanpurbazaar.com', 'https://fatanpurbazaar.com.evil.in']) {
      const r = parseEnv({ ...BASE, ...TEST, ALLOWED_ORIGINS: origins });
      assert.equal(r.ok, false, origins);
      assert.match(errors(r), /staging-only/);
    }
  });

  it('refuses half a configuration, a guessable code, and a missing end date', () => {
    assert.equal(parseEnv({ ...BASE, TEST_LOGIN_PHONES: '6000000001' }).ok, false);
    assert.equal(parseEnv({ ...BASE, ...TEST, TEST_LOGIN_OTP: '12345678' }).ok, false);
    assert.equal(parseEnv({ ...BASE, ...TEST, TEST_LOGIN_OTP: '77777777' }).ok, false);
    assert.equal(parseEnv({ ...BASE, ...TEST, TEST_LOGIN_OTP: '123456' }).ok, false);
    assert.equal(parseEnv({ ...BASE, TEST_LOGIN_PHONES: TEST.TEST_LOGIN_PHONES, TEST_LOGIN_OTP: TEST.TEST_LOGIN_OTP }).ok, false);
    assert.equal(parseEnv({ ...BASE, ...TEST, TEST_LOGIN_PHONES: '1234567890' }).ok, false);
  });

  it('without the lines, nothing changes (live shop .env)', () => {
    const r = parseEnv({ ...BASE, ALLOWED_ORIGINS: 'https://fatanpurbazaar.com,https://www.fatanpurbazaar.com' });
    assert.equal(r.ok, true, errors(r));
    if (r.ok) assert.deepEqual(r.env.TEST_LOGIN_PHONES, []);
  });
});
