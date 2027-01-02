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
  GST: { re: /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, hi: 'GST का पूरा नंबर लिखें — 15 अक्षर', en: 'Write the full GSTIN — 15 characters' },
  FSSAI: { re: /^\d{14}$/, hi: 'FSSAI का पूरा नंबर लिखें — 14 अंक', en: 'Write the full FSSAI number — 14 digits' },
  SHOP_LICENCE: { re: /^[A-Z0-9/]{4,40}$/, hi: 'लाइसेंस का पूरा नंबर लिखें', en: 'Write the full licence number' },
  REGISTRATION: { re: /^[A-Z0-9/]{3,40}$/, hi: 'प्रमाण-पत्र पर लिखा पूरा रजिस्ट्रेशन नंबर लिखें', en: 'Write the full registration number on the certificate' },
  DEGREE: { re: /^[A-Z0-9/]{3,40}$/, hi: 'डिग्री पर लिखा रोल या प्रमाण-पत्र नंबर लिखें', en: 'Write the roll or certificate number on the degree' },
  DRUG_LICENCE: { re: /^[A-Z0-9/,&]{5,40}$/, hi: 'ड्रग लाइसेंस का पूरा नंबर लिखें (फ़ॉर्म 20/21 पर लिखा है)', en: 'Write the full drug licence number (on Form 20/21)' },
  PHARMACIST: { re: /^[A-Z0-9/]{3,40}$/, hi: 'फ़ार्मासिस्ट का रजिस्ट्रेशन नंबर लिखें', en: 'Write the pharmacist’s registration number' },
  CLINIC_REG: { re: /^[A-Z0-9/]{4,40}$/, hi: 'क्लिनिकल रजिस्ट्रेशन का पूरा नंबर लिखें', en: 'Write the full clinical establishment registration number' },
  PCPNDT: { re: /^[A-Z0-9/]{4,40}$/, hi: 'PC-PNDT रजिस्ट्रेशन का पूरा नंबर लिखें', en: 'Write the full PC-PNDT registration number' },
  AERB: { re: /^[A-Z0-9/]{4,40}$/, hi: 'AERB लाइसेंस का पूरा नंबर लिखें', en: 'Write the full AERB licence number' },
  FIRE_NOC: { re: /^[A-Z0-9/]{3,40}$/, hi: 'फ़ायर NOC का पूरा नंबर लिखें', en: 'Write the full fire NOC number' },
  BMW: { re: /^[A-Z0-9/]{3,40}$/, hi: 'बायो-मेडिकल कचरे की अनुमति का पूरा नंबर लिखें', en: 'Write the full bio-medical waste authorisation number' },
  AMBULANCE: { re: /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/, hi: 'एम्बुलेंस का पूरा गाड़ी नंबर लिखें — जैसे UP72 AT 1234', en: 'Write the full vehicle number — like UP72 AT 1234' },
  CSC_ID: { re: /^[A-Z0-9]{6,20}$/, hi: 'CSC ID का पूरा नंबर लिखें — सर्टिफ़िकेट पर लिखा है', en: 'Write the full CSC ID — it is on the certificate' },
  BAR_ID: { re: /^[A-Z0-9/]{4,40}$/, hi: 'बार काउंसिल का पूरा रजिस्ट्रेशन नंबर लिखें — जैसे UP1234/2010', en: 'Write the full Bar Council number — like UP1234/2010' },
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

/** Papers of a shop or a worker: which of them carry a number, and is it right? (`LICENCE` here is a trade licence.) */
export const KYC_WITH_NUMBER: readonly PaperKind[] = ['GST', 'FSSAI', 'PAN', 'LICENCE', 'AADHAAR', 'REGISTRATION', 'DEGREE', 'DRUG_LICENCE', 'PHARMACIST', 'CLINIC_REG', 'PCPNDT', 'AERB', 'FIRE_NOC', 'BMW', 'AMBULANCE', 'CSC_ID', 'BAR_ID'];
export const kycNumberError = (kind: PaperKind, value: string): { hi: string; en: string } | null =>
  KYC_WITH_NUMBER.includes(kind) ? paperNumberError(kind === 'LICENCE' ? 'SHOP_LICENCE' : kind, value) : null;
