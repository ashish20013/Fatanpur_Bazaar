import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * A1 — boot-time env validation. Any missing/placeholder secret → process.exit(1) with a clear
 * message. Silently running on defaults is not allowed (SECURITY_AUDIT §10).
 */
const PLACEHOLDER = /^(change[-_ ]?me|secret|password|xxx+|<.*>|test|default)$/i;
const secret = (name: string): z.ZodString =>
  z
    .string({ error: (iss) => (iss.input === undefined ? `${name} is required` : `${name} must be text`) })
    .min(32, `${name} must be at least 32 characters (use: openssl rand -hex 32)`)
    .refine((v) => !PLACEHOLDER.test(v), `${name} looks like a placeholder`);

/** Hosts allowed to carry staging test logins: anything named staging…, or this machine. */
function isTestHost(origin: string): boolean {
  try {
    const h = new URL(origin).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h.startsWith('staging.') || h.startsWith('staging-');
  } catch {
    return false;
  }
}

const GUESSABLE = (code: string): boolean => /^(\d)\1*$/.test(code) || '0123456789'.includes(code) || '9876543210'.includes(code);

/**
 * Staging test logins are refused at boot unless they are complete, unguessable, time-limited and
 * — the important one — every allowed origin is a staging/local host. The live shop's .env lists
 * fatanpurbazaar.com, so these lines there stop the API from starting instead of opening a door.
 */
function checkTestLogins(
  e: { TEST_LOGIN_PHONES: string[]; TEST_LOGIN_OTP?: string; TEST_LOGIN_UNTIL?: string; ALLOWED_ORIGINS: string[]; PLAY_REVIEW_PHONE?: string },
  ctx: z.RefinementCtx,
): void {
  const any = e.TEST_LOGIN_PHONES.length > 0 || Boolean(e.TEST_LOGIN_OTP) || Boolean(e.TEST_LOGIN_UNTIL);
  if (!any) return;
  const bad = (message: string): void => ctx.addIssue({ code: 'custom', message });
  if (!e.TEST_LOGIN_PHONES.length || !e.TEST_LOGIN_OTP || !e.TEST_LOGIN_UNTIL) bad('TEST_LOGIN_PHONES, TEST_LOGIN_OTP and TEST_LOGIN_UNTIL must be set together, or none of them');
  if (!e.ALLOWED_ORIGINS.every(isTestHost)) bad('TEST_LOGIN_* is staging-only — ALLOWED_ORIGINS contains a non-staging host. Remove the TEST_LOGIN lines from this .env');
  if (e.TEST_LOGIN_PHONES.length > 20) bad('TEST_LOGIN_PHONES: at most 20 numbers');
  for (const p of e.TEST_LOGIN_PHONES) if (!/^[6-9]\d{9}$/.test(p)) bad(`TEST_LOGIN_PHONES: ${p} is not a 10-digit Indian mobile number`);
  if (e.PLAY_REVIEW_PHONE && e.TEST_LOGIN_PHONES.includes(e.PLAY_REVIEW_PHONE)) bad('TEST_LOGIN_PHONES must not include PLAY_REVIEW_PHONE');
  if (e.TEST_LOGIN_OTP && GUESSABLE(e.TEST_LOGIN_OTP)) bad('TEST_LOGIN_OTP is guessable (repeated or sequential digits) — use 8 random digits');
}

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.coerce.number().int().positive().default(3000),
    /* Which interface to listen on. 0.0.0.0 = every IPv4 address, which is what the web app
       and the hosting proxy dial. Left to Node it may bind IPv6-only and refuse them. */
    HOST: z.string().min(1).default('0.0.0.0'),
    APP_NAME: z.string().default('Fatanpur Bazaar'),
    APP_URL: z.string().url(),
    API_URL: z.string().url(),
    ALLOWED_ORIGINS: z
      .string()
      .min(1)
      .transform((s) =>
        s
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      )
      .refine((list) => !list.includes('*'), "ALLOWED_ORIGINS must be an allowlist — '*' is forbidden"),

    DB_HOST: z.string().min(1),
    DB_PORT: z.coerce.number().int().positive().default(3306),
    DB_NAME: z.string().min(1),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string(),
    DB_POOL_MIN: z.coerce.number().int().min(0).default(2),
    // ⚠️ 2 apps × 8 = 16 < 50 MySQL connections per user on Hostinger (HOSTING_CAPACITY B4)
    DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(8),

    JWT_SECRET: secret('JWT_SECRET'),
    JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
    APP_SECRET: secret('APP_SECRET'),
    // v2 P2.6 (MASTER §5.3) — own key for the panel's encrypted settings. Optional: without it, the
    // APP_SECRET-derived key keeps working exactly as before (common/utils/secretbox).
    SETTINGS_ENC_KEY: z.preprocess((v) => (v === '' ? undefined : v), secret('SETTINGS_ENC_KEY').optional()),
    ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    COOKIE_DOMAIN: z.string().optional(),
    TRUST_PROXY: z.coerce.number().int().min(0).default(1),
    /*
     * The handshake between the website server and this API. See common/edge.ts for why it has
     * to exist: without it every shopper reaches the API as the website's own address and they all
     * share one rate-limit bucket. Optional while developing (everything is one machine anyway);
     * required on the live shop, enforced below.
     */
    EDGE_SECRET: z.string().min(32, 'EDGE_SECRET must be at least 32 characters (use: openssl rand -hex 32)').optional(),

    /* 'minimoth' owns the whole challenge (it generates, delivers by WhatsApp-then-SMS, and
       verifies); the other two are couriers for a code we mint. settings.otp_driver overrides
       this at runtime so the shopkeeper can switch without a redeploy. */
    SMS_DRIVER: z.enum(['null', 'fast2sms', 'msg91', 'minimoth']).default('null'),
    MINIMOTH_API_KEY: z.string().min(10).optional(),
    SMS_API_KEY: z.string().optional(),
    SMS_SENDER_ID: z.string().optional(),
    SMS_TEMPLATE_ID: z.string().optional(),

    /*
     * Google Play review access.
     *
     * The app has no password — a reviewer who cannot receive our SMS cannot get past the login
     * screen, and Play rejects an app its reviewers cannot open. So ONE phone number, named here,
     * gets a FIXED code instead of a random one. Everything else about that login is the ordinary
     * flow: same table, same bcrypt compare, same 5-minute expiry, same three attempts, same
     * single-use consume, same rate limits.
     *
     * ⚠️ Why .env and not a setting: this decides who can enter the shop without an SMS. A row in
     * `settings` is editable from the admin panel by anyone who gets in there, and would travel in
     * a database dump. This cannot be turned on by accident, cannot be turned on remotely, and the
     * owner switches it off by deleting two lines and restarting.
     *
     * ⚠️ It is ONE number. There is no universal code, no "any phone with this OTP", no bypass
     * flag. Every other customer in the country is unaffected, and the review number itself still
     * has to present a code it would take ~50 million guesses to find — with three attempts per
     * code and five verifies per fifteen minutes.
     */
    PLAY_REVIEW_PHONE: z
      .string()
      .regex(/^[6-9]\d{9}$/, 'PLAY_REVIEW_PHONE must be a 10-digit Indian mobile number')
      .optional(),
    PLAY_REVIEW_OTP: z
      .string()
      .regex(/^\d{6,8}$/, 'PLAY_REVIEW_OTP must be 6 to 8 digits')
      .optional(),
    /** ISO date (YYYY-MM-DD). After it, the fixed code stops working — no redeploy needed. */
    PLAY_REVIEW_UNTIL: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'PLAY_REVIEW_UNTIL must look like 2026-12-31')
      .optional(),
    /** Minutes before a review order cancels itself. 0 disables the cleanup. */
    PLAY_REVIEW_ORDER_TTL_MIN: z.coerce.number().int().min(0).max(1440).default(10),

    /*
     * STAGING-ONLY test logins (v2 P2, owner's decision 7 Dec 2026).
     *
     * A few made-up numbers (test admin / customer / rider / seller) that log in with one fixed
     * code, so the staging site can be tested end to end without an SMS to anybody's phone.
     *
     * ⚠️ It can never run on the live shop: boot REFUSES these lines unless every ALLOWED_ORIGINS
     * host is a staging or local host (see superRefine below). It is .env-only for the same reasons
     * as the Play review code — not editable from any panel, not in a database dump.
     */
    TEST_LOGIN_PHONES: z
      .string()
      .optional()
      .transform((s) => (s ? s.split(',').map((p) => p.trim()).filter(Boolean) : [])),
    TEST_LOGIN_OTP: z
      .string()
      .regex(/^\d{8}$/, 'TEST_LOGIN_OTP must be 8 random digits')
      .optional(),
    /** ISO date (YYYY-MM-DD). Required with the above — test access always has an end date. */
    TEST_LOGIN_UNTIL: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'TEST_LOGIN_UNTIL must look like 2027-01-31')
      .optional(),

    FIREBASE_SERVICE_ACCOUNT: z.string().optional(),
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    VAPID_SUBJECT: z.string().default('mailto:support@fatanpurbazaar.com'),

    MAP_PROVIDER: z.enum(['osm', 'google']).default('osm'),
    MAP_API_KEY: z.string().optional(),

    STORAGE_PATH: z.string().min(1),
    PUBLIC_UPLOAD_URL: z.string().default('/uploads'),
    UPLOAD_MAX_MB: z.coerce.number().positive().max(20).default(8),

    SOCKET_PATH: z.string().default('/socket'),
    SOCKET_TRANSPORTS: z
      .string()
      .default('websocket,polling')
      .transform((s) =>
        s
          .split(',')
          .map((t) => t.trim())
          .filter((t): t is 'websocket' | 'polling' => t === 'websocket' || t === 'polling'),
      ),
    SOCKET_PING_INTERVAL: z.coerce.number().int().positive().default(25000),
    SOCKET_MAX_HTTP_BUFFER: z.coerce.number().int().positive().default(8192),

    TZ: z.literal('Asia/Kolkata', { error: 'TZ must be Asia/Kolkata (app + DB both run at +05:30)' }),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    /* Browser errors POSTed to /_client-error land in storage/logs/problems.log. Handy while
       testing, off in production unless deliberately switched on: it is an anonymous endpoint
       that writes to disk, so it should not be open by default on a live shop. */
    /* ⚠️ Not z.coerce.boolean(): that makes the string "false" true, because every non-empty
       string is truthy. Spelled out instead, and defaulting to on only outside production. */
    CLIENT_ERROR_LOG: z
      .enum(['0', '1', 'true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === '1' || v === 'true')),
    SETUP_TOKEN: z.string().optional(),
    GIT_COMMIT: z.string().default('dev'),
  })
  .superRefine((e, ctx) => {
    if (e.SETTINGS_ENC_KEY && [e.JWT_SECRET, e.JWT_REFRESH_SECRET, e.APP_SECRET].includes(e.SETTINGS_ENC_KEY)) {
      ctx.addIssue({ code: 'custom', path: ['SETTINGS_ENC_KEY'], message: 'SETTINGS_ENC_KEY must differ from the JWT secrets and APP_SECRET' });
    }
    if (new Set([e.JWT_SECRET, e.JWT_REFRESH_SECRET, e.APP_SECRET]).size !== 3) {
      ctx.addIssue({
        code: 'custom',
        message: 'JWT_SECRET, JWT_REFRESH_SECRET and APP_SECRET must all be different',
      });
    }
    if (e.NODE_ENV === 'production' && (e.SMS_DRIVER === 'fast2sms' || e.SMS_DRIVER === 'msg91') && !e.SMS_API_KEY) {
      ctx.addIssue({ code: 'custom', message: 'SMS_API_KEY is required when SMS_DRIVER is fast2sms or msg91' });
    }
    if (e.SMS_DRIVER === 'minimoth' && !e.MINIMOTH_API_KEY) {
      ctx.addIssue({ code: 'custom', message: 'MINIMOTH_API_KEY is required when SMS_DRIVER is minimoth' });
    }
    // Without it the live shop rate-limits every customer as one person: the tenth OTP in fifteen
    // minutes would be refused for everybody. That is a launch-day outage, so it is a boot error.
    if (e.NODE_ENV === 'production' && !e.EDGE_SECRET) {
      ctx.addIssue({ code: 'custom', message: 'EDGE_SECRET is required in production — set the SAME value in the website\'s .env (openssl rand -hex 32)' });
    }
    if (e.EDGE_SECRET && [e.JWT_SECRET, e.JWT_REFRESH_SECRET, e.APP_SECRET].includes(e.EDGE_SECRET)) {
      ctx.addIssue({ code: 'custom', message: 'EDGE_SECRET must be different from the JWT and APP secrets' });
    }
    /*
     * Half-configured review access is the dangerous shape, so it is a boot error either way.
     *
     * A phone with no code would be a number nobody can ever log in as; a code with no phone would
     * be a code looking for a phone. Both say someone edited .env half-way and stopped.
     */
    if (Boolean(e.PLAY_REVIEW_PHONE) !== Boolean(e.PLAY_REVIEW_OTP)) {
      ctx.addIssue({ code: 'custom', message: 'PLAY_REVIEW_PHONE and PLAY_REVIEW_OTP must be set together, or neither' });
    }
    /*
     * ⚠️ A guessable review code is worse than none: it is a published, permanent way into one
     * real account. 123456 and 11111111 are the first two things anyone tries, so the app refuses
     * to start on them rather than running with a code the owner believes is secret.
     */
    if (e.PLAY_REVIEW_OTP && (/^(\d)\1*$/.test(e.PLAY_REVIEW_OTP) || '0123456789'.includes(e.PLAY_REVIEW_OTP) || '9876543210'.includes(e.PLAY_REVIEW_OTP))) {
      ctx.addIssue({ code: 'custom', message: 'PLAY_REVIEW_OTP is guessable (repeated or sequential digits) — use 8 random digits' });
    }
    checkTestLogins(e, ctx);
  })
  .transform((e) => ({
    ...e,
    // Unset means "on while developing and testing, off on the live shop". Setting it either way
    // in .env always wins, so the shopkeeper can turn it on during a real-world test.
    CLIENT_ERROR_LOG: e.CLIENT_ERROR_LOG ?? e.NODE_ENV !== 'production',
  }));

export type Env = z.infer<typeof schema>;

export function parseEnv(
  source: NodeJS.ProcessEnv,
): { ok: true; env: Env } | { ok: false; errors: string[] } {
  /*
   * An empty line in .env means "not set", not "set to an empty string".
   *
   * `FOO=` arrives from dotenv as `''`, and `z.string().optional()` only forgives `undefined` — so
   * a key the shopkeeper deliberately left blank crashed the server at boot with a validation
   * error about a value he never typed. He hit exactly this on CLIENT_ERROR_LOG, and every other
   * optional key here (MINIMOTH_API_KEY, SMS_API_KEY, VAPID_*, SETUP_TOKEN …) had the same
   * landmine waiting.
   *
   * Dropping the blanks before validation fixes all of them at once, and matches what anyone
   * editing a .env file expects. A key that is genuinely required still fails, because it is
   * missing either way.
   */
  const filled: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(source)) {
    if (typeof v === 'string' && v.trim() === '') continue;
    filled[k] = v;
  }
  const r = schema.safeParse(filled);
  if (r.success) return { ok: true, env: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`) };
}

let cached: Env | null = null;
/**
 * Read apps/api/.env into process.env, without overwriting anything already set.
 *
 * `dev` used to be the only script that loaded it (`node -r dotenv/config`), so `migrate`, `seed`
 * and `cron` all died with "Invalid environment — refusing to start" listing thirteen variables
 * that were sitting right there in the file. Loading it here means every entry point behaves the
 * same, whichever way it is launched. A real environment variable still wins, so hosting panels
 * and CI keep control.
 */
let envFileFound = false;

function loadDotEnv(): void {
  // src/config → dist/config at runtime; the file lives at the app root either way.
  const file = join(__dirname, '..', '..', '.env');
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return; // No .env is normal in production, where the panel sets real variables.
  }
  envFileFound = true;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    if (key in process.env) continue;
    let value = line.slice(eq + 1).trim();
    // A quoted value may legitimately contain '#' or spaces — an unquoted one may not.
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const hash = value.indexOf(' #');
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    process.env[key] = value;
  }
}

export function loadEnv(): Env {
  if (cached) return cached;
  loadDotEnv();
  const r = parseEnv(process.env);
  if (!r.ok) {
    const hint = envFileFound
      ? ''
      : '\n  ⚠️  apps/api/.env नहीं मिली — पहले `cp apps/api/.env.example apps/api/.env` कीजिए और उसे भरिए.\n     (no apps/api/.env found — copy .env.example to .env and fill it in)\n';
    console.error('\n❌ Invalid environment — refusing to start:\n  - ' + r.errors.join('\n  - ') + '\n' + hint);
    process.exit(1);
  }
  cached = r.env;
  return cached;
}
