import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { scrubText } from '../../src/common/logger';
import { ZodPipe } from '../../src/common/pipes/zod.pipe';
import { matchTotp, newTotpSecret, totpAt, totpStep } from '../../src/common/utils/totp';

describe('log lines carry no secrets', () => {
  test('phones, tokens and keys inside free text are hidden; order numbers and amounts stay', () => {
    const jwt = `eyJhbGciOiJIUzI1NiJ9.${'a'.repeat(20)}.${'b'.repeat(20)}`;
    assert.equal(scrubText(`sms to +91 6000000001 failed, Bearer ${jwt}`), 'sms to [phone] failed, Bearer [token]');
    assert.equal(scrubText('GET https://x.in/js?key=abc123&v=2'), 'GET https://x.in/js?key=[redacted]&v=2');
    assert.equal(scrubText('order FB-2612-000123 for 1450.00 at 1767012345678'), 'order FB-2612-000123 for 1450.00 at 1767012345678');
  });
});

describe('names', () => {
  const pipe = new ZodPipe(z.object({ name: z.string(), note: z.string().optional(), lines: z.array(z.object({ nameHi: z.string() })).optional() }));
  test('markup in any name is refused, wherever it sits', () => {
    assert.throws(() => pipe.transform({ name: '<script>alert(1)</script>' }));
    assert.throws(() => pipe.transform({ name: 'राम', lines: [{ nameHi: 'आलू< img src=x>' }] }));
  });
  test('ordinary names and other text pass', () => {
    for (const name of ["Ram's shop", 'शर्मा किराना & सन्स', 'Rice < 5 kg', 'A/C #2 (new)']) assert.equal(pipe.transform({ name }).name, name);
    assert.equal(pipe.transform({ name: 'राम', note: 'gate <left>' }).note, 'gate <left>');
  });
});

describe('authenticator codes (RFC 6238)', () => {
  const RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
  test('the standard’s own examples', () => {
    assert.equal(totpAt(RFC, Math.floor(59 / 30)), '287082');
    assert.equal(totpAt(RFC, Math.floor(1111111109 / 30)), '081804');
    assert.equal(totpAt(RFC, Math.floor(20000000000 / 30)), '353130');
  });
  test('one step early or late is fine, two are not, and a used step is dead', () => {
    const secret = newTotpSecret();
    const now = Date.now();
    const s = totpStep(now);
    assert.equal(matchTotp(secret, totpAt(secret, s - 1), 0, now), s - 1);
    assert.equal(matchTotp(secret, totpAt(secret, s + 1), 0, now), s + 1);
    assert.equal(matchTotp(secret, totpAt(secret, s - 3), 0, now), null);
    assert.equal(matchTotp(secret, totpAt(secret, s), s, now), null);
  });
});
