import { createHmac, randomBytes } from 'node:crypto';
import { safeEqual } from './hash';

/** RFC 6238 one-time codes, as every authenticator app makes them: SHA-1, 30 seconds, 6 digits. */
const STEP_SEC = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret(): string {
  const bytes = randomBytes(20);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return (bits.match(/.{5}/g) ?? []).map((five) => ALPHABET[parseInt(five, 2)]).join('');
}

function fromBase32(secret: string): Buffer {
  let bits = '';
  for (const c of secret.toUpperCase()) {
    const i = ALPHABET.indexOf(c);
    if (i >= 0) bits += i.toString(2).padStart(5, '0');
  }
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export function totpAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const at = mac[mac.length - 1]! & 0x0f;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export const totpStep = (nowMs = Date.now()): number => Math.floor(nowMs / 1000 / STEP_SEC);

/**
 * The time step a code belongs to, or null. One step either side is accepted for a phone whose clock is a little off;
 * a step at or before `lastStep` is not, so a code that was used once is dead.
 */
export function matchTotp(secret: string, code: string, lastStep: number, nowMs = Date.now()): number | null {
  const now = totpStep(nowMs);
  for (const step of [now, now - 1, now + 1]) {
    if (step > lastStep && safeEqual(totpAt(secret, step), code)) return step;
  }
  return null;
}
