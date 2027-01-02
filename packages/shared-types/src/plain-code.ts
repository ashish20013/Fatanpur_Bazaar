/** `REFUND_PENDING` → `Refund pending`. Codes are for the server; a person reads words. Anything else passes unchanged. */
export function plainCode(s: string): string {
  if (!/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(s) || s.length < 4) return s;
  const words = s.toLowerCase().replace(/_/g, ' ');
  return words[0]!.toUpperCase() + words.slice(1);
}
