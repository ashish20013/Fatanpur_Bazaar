/** C305 — email addresses as a way to log in; the same rules on the website, in the app and on the server. */
export const EMAIL_RE = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9_+-])?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,24}$/;

/** As typed, only tidied. Null when it is not an address. */
export function cleanEmail(input: string): string | null {
  const e = input.trim().toLowerCase();
  return e.length <= 160 && EMAIL_RE.test(e) && !e.includes('..') ? e : null;
}

/** One mailbox, one key: Gmail ignores dots and everything after "+", so a.b+x@gmail.com is ab@gmail.com. */
export function emailKey(email: string): string {
  const at = email.lastIndexOf('@');
  const host = email.slice(at + 1);
  if (host !== 'gmail.com' && host !== 'googlemail.com') return email;
  return `${email.slice(0, at).split('+')[0]!.replace(/\./g, '')}@gmail.com`;
}

/** ra•••@gmail.com — for logs and for "the code went to…" */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const at = email.lastIndexOf('@');
  return at < 1 ? '•••' : `${email.slice(0, Math.min(2, at))}•••${email.slice(at)}`;
}

const HOSTS: Record<string, readonly string[]> = {
  'gmail.com': ['gmial.com', 'gamil.com', 'gmai.com', 'gmal.com', 'gmali.com', 'gnail.com', 'gmaill.com', 'gmail.co', 'gmail.con', 'gmail.in', 'gmail.cm', 'gmail.om', 'gmil.com', 'gemail.com'],
  'yahoo.com': ['yaho.com', 'yahooo.com', 'yahoo.co', 'yahoo.con', 'yhoo.com'],
  'outlook.com': ['outlok.com', 'outlook.con', 'outlook.co'],
  'hotmail.com': ['hotmial.com', 'hotmail.con', 'hotmai.com'],
  'rediffmail.com': ['redifmail.com', 'rediffmail.con', 'rediffmial.com'],
};

/** "ram@gmial.com" → "ram@gmail.com". Null when nothing looks wrong. */
export function emailTypo(email: string): string | null {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return null;
  const host = e.slice(at + 1);
  const right = Object.keys(HOSTS).find((h) => HOSTS[h]!.includes(host));
  return right ? `${e.slice(0, at)}@${right}` : null;
}
