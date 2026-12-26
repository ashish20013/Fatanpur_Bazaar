/**
 * C190 (owner 26 Dec) — every paper is given with its full number, checked for shape here (the photo is checked by a
 * person). Aadhaar is the exception: UIDAI does not let a private business keep the number, so its last 4 digits and a
 * photo of the masked card.
 */
export type PaperKind = 'RC' | 'LICENCE' | 'PAN' | 'AADHAAR' | 'INSURANCE' | 'PERMIT' | string;
export const PAPERS_WITH_NUMBER: readonly PaperKind[] = ['RC', 'LICENCE', 'PAN', 'AADHAAR', 'INSURANCE', 'PERMIT'];
export const cleanPaperNumber = (s: string): string => s.toUpperCase().replace(/[\s\-.]/g, '');

const RULES: Record<string, { re: RegExp; hi: string; en: string }> = {
  LICENCE: { re: /^[A-Z]{2}\d{2}[A-Z0-9]{7,14}$/, hi: 'ड्राइविंग लाइसेंस का पूरा नंबर लिखें — जैसे UP72 20180012345', en: 'Write the full licence number — like UP72 20180012345' },
  PAN: { re: /^[A-Z]{5}\d{4}[A-Z]$/, hi: 'PAN का पूरा नंबर लिखें — 10 अक्षर, जैसे ABCDE1234F', en: 'Write the full PAN — 10 characters, like ABCDE1234F' },
  AADHAAR: { re: /^\d{4}$/, hi: 'आधार के सिर्फ़ आख़िरी 4 अंक लिखें — पूरा नंबर रखने की अनुमति नहीं है', en: 'Only the last 4 digits of Aadhaar — keeping the full number is not allowed' },
  INSURANCE: { re: /^[A-Z0-9/]{5,40}$/, hi: 'बीमा पॉलिसी का पूरा नंबर लिखें', en: 'Write the full policy number' },
  PERMIT: { re: /^[A-Z0-9/]{4,40}$/, hi: 'परमिट का पूरा नंबर लिखें', en: 'Write the full permit number' },
};
/** null = fine. For an RC the number is the vehicle's own number. */
export function paperNumberError(kind: PaperKind, value: string, vehicleNo?: string): { hi: string; en: string } | null {
  const v = cleanPaperNumber(value);
  if (kind === 'RC' && vehicleNo) return v === cleanPaperNumber(vehicleNo) ? null : { hi: 'RC पर वही गाड़ी नंबर होना चाहिए जो आपने ऊपर लिखा है', en: 'The RC must carry the same vehicle number as above' };
  const r = RULES[kind];
  return !r || r.re.test(v) ? null : { hi: r.hi, en: r.en };
}
