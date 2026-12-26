import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Small AES-256-GCM box for the handful of secrets the shopkeeper types into the admin panel.
 *
 * The rule in this codebase is "secrets live in .env", and it stays the rule for anything the
 * server needs before it can boot — the database password, the JWT keys, the OTP key. The payment
 * gateway is the one case that cannot follow it: the owner will be handed his Cashfree keys weeks
 * after the site is live, from his phone, and telling him to SSH into Hostinger and edit a file to
 * start taking payments is not a plan. So those keys are typed into Admin → Payments.
 *
 * Typed in, but not left lying in a table. Two of those columns (the API secret and the webhook
 * secret) are enough to mint payment confirmations for orders nobody paid for, so a database dump
 * — a backup mailed to himself, an export, a stolen phpMyAdmin session — must not be enough to use
 * them. They are encrypted here with a key derived from APP_SECRET, which lives in .env and is
 * never in the database. Whoever holds the dump alone holds ciphertext.
 *
 * ⚠️ This protects a leaked dump, not a compromised server. Anyone who can read .env AND the
 * database can decrypt, and that is the honest limit of what is possible when the application
 * itself has to use the key. It is not a substitute for .env for anything .env can hold.
 *
 * ⚠️ Rotating APP_SECRET makes every value stored here unreadable. That is the intended behaviour
 * — a wrong key must fail loudly, not silently return rubbish to a payment call — and it is why
 * `open()` returns null instead of throwing: the caller reports "gateway keys not configured" and
 * the owner types them in again, which is a two-minute job, rather than the API failing to boot.
 */

const PREFIX = 'enc:v1:';
/**
 * v2 P2.6 (MASTER §5.4) — once the server has its own SETTINGS_ENC_KEY, new values are sealed with it
 * ('enc:v2:'), so rotating APP_SECRET no longer wipes the gateway keys. Old 'enc:v1:' values still open
 * (with APP_SECRET) until they are saved again. Without SETTINGS_ENC_KEY everything stays exactly as before.
 */
const PREFIX_V2 = 'enc:v2:';
function keyV2(encKey: string): Buffer {
  return createHash('sha256').update(`fb:settings-enc-v2:${encKey}`).digest();
}
function sealWith(plain: string, key: Buffer, prefix: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return prefix + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function openWith(stored: string, key: Buffer, prefix: string): string | null {
  try {
    const raw = Buffer.from(stored.slice(prefix.length), 'base64');
    if (raw.length < 29) return null;
    const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Seal with SETTINGS_ENC_KEY when the server has one (v2), else the APP_SECRET-derived key (v1). */
export function sealSetting(plain: string, env: { SETTINGS_ENC_KEY?: string; APP_SECRET?: string } = process.env): string {
  if (!plain) return '';
  return env.SETTINGS_ENC_KEY ? sealWith(plain, keyV2(env.SETTINGS_ENC_KEY), PREFIX_V2) : seal(plain, env.APP_SECRET ?? '');
}

/** Open either version. v2 without SETTINGS_ENC_KEY → null ("not configured"), never rubbish. */
export function openSetting(stored: string | null | undefined, env: { SETTINGS_ENC_KEY?: string; APP_SECRET?: string } = process.env): string | null {
  if (!stored) return null;
  if (stored.startsWith(PREFIX_V2)) return env.SETTINGS_ENC_KEY ? openWith(stored, keyV2(env.SETTINGS_ENC_KEY), PREFIX_V2) : null;
  return open(stored, env.APP_SECRET ?? '');
}

function keyFrom(appSecret: string): Buffer {
  // A label in the digest so this key can never collide with another use of APP_SECRET.
  return createHash('sha256').update(`fb:settings-secret:${appSecret}`).digest();
}

/** Encrypt a value for storage. An empty string stays empty — "not set" must look like "not set". */
export function seal(plain: string, appSecret: string): string {
  if (!plain) return '';
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyFrom(appSecret), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

/**
 * Decrypt a stored value. Returns null when it cannot be read — a wrong key, a truncated column,
 * a tampered row. Anything that was never sealed comes back as-is, so a key pasted straight into
 * the database by hand still works and nothing has to be migrated.
 */
export function open(stored: string | null | undefined, appSecret: string): string | null {
  if (!stored) return null;
  if (stored.startsWith(PREFIX_V2)) return null; // a v2 value needs openSetting()
  if (!stored.startsWith(PREFIX)) return stored;
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
    if (raw.length < 29) return null;
    const d = createDecipheriv('aes-256-gcm', keyFrom(appSecret), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Is there a value here at all? Answers the admin screen without decrypting anything. */
export function isSet(stored: string | null | undefined): boolean {
  return typeof stored === 'string' && stored.length > 0;
}

/**
 * What the admin screen shows instead of the value.
 *
 * Never the real thing, not even the last four characters: a gateway secret has no "last four"
 * that is safe to print, and a screenshot of the settings page travels further than anyone expects.
 */
export const MASK = '••••••••';

/**
 * v2 P7c (A41, MASTER §12 "bank details encrypted, alag key") — a shop's bank account. Its own key, never the
 * settings key itself: BANK_ENC_KEY when the server has one ('bank:k1:'), else a key derived for this purpose
 * only from SETTINGS_ENC_KEY / APP_SECRET ('bank:s1:'). Opening is only for the person who pays (audited).
 */
const BANK_K = 'bank:k1:';
const BANK_S = 'bank:s1:';
type BankEnv = { BANK_ENC_KEY?: string; SETTINGS_ENC_KEY?: string; APP_SECRET?: string };
function bankKey(material: string): Buffer {
  return createHash('sha256').update(`fb:bank-details-v1:${material}`).digest();
}
export function sealBank(plain: string, env: BankEnv = process.env): string {
  if (env.BANK_ENC_KEY) return sealWith(plain, bankKey(env.BANK_ENC_KEY), BANK_K);
  return sealWith(plain, bankKey(env.SETTINGS_ENC_KEY || env.APP_SECRET || ''), BANK_S);
}
export function openBank(stored: string | null | undefined, env: BankEnv = process.env): string | null {
  if (!stored) return null;
  if (stored.startsWith(BANK_K)) return env.BANK_ENC_KEY ? openWith(stored, bankKey(env.BANK_ENC_KEY), BANK_K) : null;
  if (stored.startsWith(BANK_S)) return openWith(stored, bankKey(env.SETTINGS_ENC_KEY || env.APP_SECRET || ''), BANK_S);
  return null;
}
