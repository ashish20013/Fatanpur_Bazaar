import { randomBytes } from 'node:crypto';

/** Indian mobile: 10 digits starting 6–9. Stored as '91' + 10 digits. */
export const PHONE_RE = /^[6-9]\d{9}$/;

export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  return PHONE_RE.test(ten) ? `91${ten}` : null;
}

/**
 * C305 — an account opened with an email address has no number, but `users.phone` is NOT NULL and unique and half the shop
 * reads it. So the column holds a mark no phone can be, and everything that shows a number goes through localPhone().
 */
const NO_PHONE = 'MAIL';
export function noPhoneMark(): string {
  return `${NO_PHONE}${randomBytes(5).toString('hex')}`;
}
export function hasPhone(stored: string | null | undefined): boolean {
  return Boolean(stored) && /^91\d{10}$/.test(stored!);
}

/** the ten digits without 91; '' for an account without a number */
export function localPhone(stored: string): string {
  if (stored.startsWith(NO_PHONE)) return '';
  return stored.startsWith('91') && stored.length === 12 ? stored.slice(2) : stored;
}

/** Audit/log form: 9876XXXX10 (SECURITY_AUDIT §8 — never a full phone in logs). */
export function maskPhone(stored: string | null | undefined): string {
  if (!stored) return '';
  const p = localPhone(stored);
  if (!p) return '';
  return p.length === 10 ? `${p.slice(0, 4)}XXXX${p.slice(8)}` : 'XXXX';
}

/** A number typed with spaces, dashes, dots or Hindi digits is still a phone number (nobody's number is public, §2). */
export const writesPhone = (s: string): boolean => /\d{10}/.test(s.replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966)).replace(/[\s\-.()+_/]/g, ''));
