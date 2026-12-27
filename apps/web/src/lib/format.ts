import type { MoneyString } from '@fb/shared-types';

/**
 * ⚠️ Paisa kabhi JS float me nahi. Ye helpers sirf DISPLAY ke liye hain —
 * har hisaab server pe hota hai (A12) aur yahan sirf dikhaya jaata hai.
 */
export function rupees(amount: MoneyString | number | null | undefined): string {
  if (amount === null || amount === undefined) return '₹0';
  const s = typeof amount === 'number' ? amount.toFixed(2) : amount;
  const [intPart = '0', dec = '00'] = s.split('.');
  const grouped = groupIndian(intPart.replace(/^-/, ''));
  const sign = intPart.startsWith('-') ? '-' : '';
  return dec === '00' ? `₹${sign}${grouped}` : `₹${sign}${grouped}.${dec}`;
}

/** 1,23,456 — Indian grouping. */
function groupIndian(n: string): string {
  if (n.length <= 3) return n;
  const last3 = n.slice(-3);
  const rest = n.slice(0, -3);
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
}

export function discountPercent(mrp: MoneyString, price: MoneyString): number {
  const m = Number(mrp);
  const p = Number(price);
  if (!Number.isFinite(m) || !Number.isFinite(p) || m <= 0 || p >= m) return 0;
  return Math.round(((m - p) / m) * 100);
}

/** "1 किलो", "500 ग्राम", "10 का पैक" — unit_value + unit ka saaf label. */
export function unitLabel(unit: string, unitValue: number | string, lang: 'hi' | 'en' = 'hi'): string {
  const v = Number(unitValue);
  const n = Number.isInteger(v) ? String(v) : String(v).replace(/0+$/, '').replace(/\.$/, '');
  const hiMap: Record<string, string> = { kg: 'किलो', g: 'ग्राम', l: 'लीटर', ml: 'मिली', piece: 'नग', pack: 'का पैक', dozen: 'दर्जन', bundle: 'गड्डी', visit: 'विज़िट' };
  const enMap: Record<string, string> = { kg: 'kg', g: 'g', l: 'L', ml: 'ml', piece: 'piece', pack: 'pack', dozen: 'dozen', bundle: 'bundle', visit: 'visit' };
  const label = (lang === 'hi' ? hiMap : enMap)[unit] ?? unit;
  return `${n} ${label}`;
}

/** Hindi date: 12 सितंबर 2026 · शाम 4:05 (Asia/Kolkata) */
const HI_MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];

export function formatDate(iso: string | Date | null | undefined, lang: 'hi' | 'en' = 'hi'): string {
  if (!iso) return '';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d);
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
  const month = Number(get('month')) - 1;
  const pm = /p/i.test(get('dayPeriod'));
  const h = (Number(get('hour')) % 12) + (pm ? 12 : 0);
  const clock = `${get('hour')}:${get('minute')}`;
  const time = lang === 'en' ? `${clock} ${pm ? 'pm' : 'am'}` : `${h < 4 || h > 19 ? 'रात' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : 'शाम'} ${clock}`;
  const monthName = lang === 'hi' ? HI_MONTHS[month] : new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' }).format(d);
  return `${get('day')} ${monthName} ${get('year')} · ${time}`;
}

/** "2 मिनट पहले" — tracking ke stale label ke liye. */
export function minutesAgo(iso: string | null | undefined, now: number = Date.now()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.round((now - t) / 60000));
}

export function km(v: number | null | undefined): string {
  if (v === null || v === undefined) return '';
  return `${Math.round(v * 10) / 10}`;
}

/**
 * Image URL absolute banao (uploads API se DIRECTLY serve hote hain).
 *
 * ROOT CAUSE FIX: Pehle ye relative `/uploads/...` path return karta tha, jo Next.js ke rewrite
 * proxy se hoke jaata tha → double HTTP hop (Browser → Next.js → API → disk). 3G connection pe
 * ye timeout karta tha — images kabhi dikhte kabhi nahi.
 *
 * Ab ABSOLUTE URL return hota hai: `https://api.fatanpurbazaar.com/uploads/...`
 * Browser SEEDHA API server se image lega — Next.js proxy skip. 1 hop = 2x faster.
 *
 * `apiBase` me `NEXT_PUBLIC_API_URL` aata hai (e.g. `https://api.fatanpurbazaar.com`).
 * Dev me `http://localhost:3000` hota hai jo theek hai — dev me dono same machine pe hain.
 *
 * ⚠️ CORS: API pe `crossOriginResourcePolicy: 'cross-origin'` already set hai (main.ts),
 *    aur CSP `img-src` me `apiOrigin` already allowed hai (next.config.js).
 */
export function imageUrl(url: string | null | undefined, apiBase: string): string | null {
  if (!url) return null;
  if (url.startsWith('http')) return url;
  const path = url.startsWith('/') ? url : `/${url}`;
  // Har upload path ab DIRECTLY API se serve hogi — Next.js rewrite proxy skip
  return `${apiBase}${path}`;
}
