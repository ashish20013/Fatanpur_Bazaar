/** The six-digit code in a message ("123456 is your OTP…", or only the code itself). Null when there is none. */
export function otpIn(text: string): string | null {
  return /(?<!\d)\d{6}(?!\d)/.exec(text)?.[0] ?? null;
}

/** What somebody copied: only a bare code counts, never a number picked out of a longer text. */
export function copiedOtp(text: string): string | null {
  const t = text.trim();
  return /^\d{3}[\s-]?\d{3}$/.test(t) ? t.replace(/\D/g, '') : null;
}
