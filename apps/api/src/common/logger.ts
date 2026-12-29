/**
 * Minimal structured logger (one JSON line per event → Hostinger log files stay greppable).
 * Redacts anything that looks like a secret; OTPs/tokens must never be logged (SECURITY_AUDIT §8).
 */
import { writeProblem } from './problem-log';

type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const REDACT = /^(otp|code|pin|authorization|cookie|signature|aadhaar\w*|account_?(no|number)|\w*(password|token|secret|private_?key|api_?key|_hash|_otp))$/i;

/** The same secrets inside free text: provider errors and URLs quote phone numbers and keys back at us. */
const IN_TEXT: [RegExp, string][] = [
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+/g, '[token]'],
  [/\bAIza[\w-]{30,}/g, '[key]'],
  [/\b[a-f0-9]{64}\b/gi, '[token]'],
  [/([?&](?:key|api_?key|token|sig|signature|secret|otp|password)=)[^&\s"']+/gi, '$1[redacted]'],
  [/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g, '[phone]'],
];
export function scrubText(s: string): string {
  return IN_TEXT.reduce((t, [re, to]) => t.replace(re, to), s);
}

function redact(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return scrubText(v);
  if (depth > 4 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = REDACT.test(k) ? '[redacted]' : redact(val, depth + 1);
  return out;
}

export class Log {
  static level: Level = (process.env.LOG_LEVEL as Level) || 'info';
  static write(level: Level, msg: string, meta?: Record<string, unknown>): void {
    if (ORDER[level] < ORDER[Log.level]) return;
    const safe = meta ? (redact(meta) as Record<string, unknown>) : undefined;
    const line = JSON.stringify({ t: new Date().toISOString(), level, msg: scrubText(msg), ...(safe ?? {}) });
    if (level === 'error' || level === 'warn') {
      process.stderr.write(line + '\n');
      // Also, in words, into storage/logs/problems.log — the file the shopkeeper hands over after
      // a test run. It is fed the REDACTED copy, never the raw meta.
      writeProblem(level, scrubText(msg), safe);
    } else process.stdout.write(line + '\n');
  }
  static debug(msg: string, meta?: Record<string, unknown>): void { Log.write('debug', msg, meta); }
  static info(msg: string, meta?: Record<string, unknown>): void { Log.write('info', msg, meta); }
  static warn(msg: string, meta?: Record<string, unknown>): void { Log.write('warn', msg, meta); }
  static error(msg: string, meta?: Record<string, unknown>): void { Log.write('error', msg, meta); }
}
