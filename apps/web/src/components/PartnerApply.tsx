'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { partner as nsPartner } from '@/lib/i18n/ns/partner';
import { join as nsJoin } from '@/lib/i18n/ns/join';
import { shopKyc as nsShopKyc } from '@/lib/i18n/ns/shopKyc';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { care as nsCare, careWords } from '@/lib/i18n/ns/care';
import { HOSPITAL_TYPES, LAB_KINDS, LAB_TYPES, careLawPapers, type CareKind, type CareType, type Role } from '@fb/shared-types';
import { ShopPinField, type ShopPin } from './ShopPinField';
import { KycDocs } from './KycDocs';
import { DeptPicker } from './DeptPicker';
import { formatDate } from '@/lib/format';
import { Badge, buttonClass } from './ui';

export type PartnerRoleKey = 'SELLER' | 'WORKER' | 'DELIVERY_BOY' | 'DOCTOR';
export type AppStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

export interface MyApplication {
  id: number;
  requestedRole: PartnerRoleKey;
  status: AppStatus;
  fullName: string;
  businessName: string | null;
  villageText: string;
  reviewNote: string | null;
  createdAt: string;
  /** a medical store: its own papers are asked */
  medical?: boolean;
  /** a test centre: the tests it asked for */
  care?: CareType[] | null;
  careKind?: CareKind | null;
}

const TONE: Record<AppStatus, 'ok' | 'warn' | 'danger' | 'muted'> = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'danger', WITHDRAWN: 'muted' };

/**
 * v2 P2.1 — the customer's side of "become a seller / worker / rider".
 *
 * ⚠️ The form only ASKS. It sends `requestedRole`, never `role`, and the API stores it as a request;
 * the account's role changes only when an admin approves it. So nothing here is a security gate.
 */
export function PartnerApply({ lang, apps, defaultName, category = null, doctorDoor = false, only = null, held = [] }: { lang: Lang; apps: MyApplication[]; defaultName: string; category?: { slug: string; name: string; rides?: boolean; medical?: boolean; care?: 'LAB' | 'HOSPITAL' } | null; doctorDoor?: boolean; only?: PartnerRoleKey | null; held?: Role[] }): React.ReactNode {
  const t = pickNs(lang, { partner: nsPartner }).partner;
  const k = pickNs(lang, { shopKyc: nsShopKyc }).shopKyc;
  const j = pickNs(lang, { join: nsJoin }).join;
  // v2 P7c — a shop's KYC
  const [kyc, setKyc] = useState({ address: '', gstin: '', fssai: '', aadhaarLast4: '', holder: '', account: '', ifsc: '' });
  const [pin, setPin] = useState<ShopPin | null>(null);
  const router = useRouter();
  // v2 P9d-1 — doctors come only through a doctor category's door (MASTER §4), so the choice shows only then
  const [role, setRole] = useState<PartnerRoleKey>(only ?? 'SELLER');
  const [doc, setDoc] = useState({ regNo: '', council: '', qualification: '', experience: '', fee: '' });
  // v2 P14g — from the medical store page
  const medical = Boolean(category?.medical);
  const md = pickNs(lang, { md: nsMed }).md;
  const [med, setMed] = useState({ licenceNo: '', licenceTill: '', pharmacist: '', pharmacistReg: '' });
  // v2 P14h — from the test page
  const lab = Boolean(category?.care);
  const hospital = category?.care === 'HOSPITAL';
  const cd = careWords(pickNs(lang, { cd: nsCare }).cd, hospital);
  const [careDepts, setCareDepts] = useState<number[]>([]);
  const [care, setCare] = useState({ kind: (hospital ? 'HOSPITAL' : 'PATHOLOGY') as CareKind, regNo: '', regTill: '', doctor: '', doctorReg: '', types: (hospital ? ['OPD', 'BED'] : ['LAB']) as CareType[] });
  const [depts, setDepts] = useState<number[]>([]);
  // C191 — from the rides page: asked, never assumed (a ride-only rider gets no deliveries)
  const askRides = role === 'DELIVERY_BOY' && Boolean(category?.rides);
  const [rideWork, setRideWork] = useState<'BOTH' | 'RIDE' | null>(null);
  const [fullName, setFullName] = useState(defaultName);
  const [business, setBusiness] = useState('');
  const [village, setVillage] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const pending = apps.find((a) => a.status === 'PENDING');
  const roleName = (r: PartnerRoleKey): string => (r === 'SELLER' ? t.roleSeller : r === 'WORKER' ? t.roleWorker : r === 'DOCTOR' ? t.roleDoctor : t.roleRider);
  const businessLabel = role === 'SELLER' ? t.businessSeller : role === 'WORKER' ? t.businessWorker : t.businessRider;
  const doctor =
    role === 'DOCTOR'
      ? { regNo: doc.regNo.trim(), council: doc.council.trim(), qualification: doc.qualification.trim(), deptIds: depts, experienceYears: doc.experience ? Number(doc.experience) : undefined, fee: Number(doc.fee) }
      : undefined;
  const field = 'h-12 w-full rounded border border-line px-3 text-body outline-none focus:border-g-600';

  async function act(fn: () => Promise<unknown>, okText: string): Promise<void> {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      setMsg(okText);
      router.refresh();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: React.FormEvent): void {
    e.preventDefault();
    if (role === 'SELLER' && !pin) {
      setErr(k.pinNeed);
      return;
    }
    if (askRides && !rideWork) {
      setErr(j.rideNeed);
      return;
    }
    if (role === 'DOCTOR' && !depts.length) {
      setErr(t.docDepts);
      return;
    }
    const shop =
      role === 'SELLER' && pin
        ? {
            address: kyc.address.trim(),
            gstin: kyc.gstin.trim() || undefined,
            fssai: kyc.fssai.trim() || undefined,
            aadhaarLast4: kyc.aadhaarLast4.trim() || undefined,
            pin: { lat: pin.lat, lng: pin.lng, deviceFixId: pin.deviceFixId },
            bank: { holder: kyc.holder.trim(), account: kyc.account.replace(/\s/g, ''), ifsc: kyc.ifsc.trim().toUpperCase() },
          }
        : undefined;
    const body = { requestedRole: role, fullName: fullName.trim(), businessName: business.trim() || undefined, villageText: village.trim(), about: about.trim() || undefined, shop, categorySlug: askRides && rideWork === 'BOTH' ? undefined : category?.slug, doctor, med: medical && role === 'SELLER' ? { licenceNo: med.licenceNo.trim(), licenceTill: med.licenceTill, pharmacist: med.pharmacist.trim(), pharmacistReg: med.pharmacistReg.trim() } : undefined, care: lab && role === 'SELLER' ? { ...care, regNo: care.regNo.trim(), doctor: care.doctor.trim(), doctorReg: care.doctorReg.trim(), deptIds: hospital ? careDepts : undefined } : undefined };
    void act(() => call('/partners/applications', { method: 'POST', body }), t.sent);
  }

  const roles: { key: PartnerRoleKey; label: string; hint: string }[] = [
    { key: 'SELLER', label: t.roleSeller, hint: t.roleSellerHint },
    { key: 'WORKER', label: t.roleWorker, hint: t.roleWorkerHint },
    { key: 'DELIVERY_BOY', label: t.roleRider, hint: t.roleRiderHint },
    ...(doctorDoor ? [{ key: 'DOCTOR' as const, label: t.roleDoctor, hint: t.roleDoctorHint }] : []),
  ].filter((r) => r.key === 'SELLER' || !held.includes(r.key as Role)) as { key: PartnerRoleKey; label: string; hint: string }[];

  return (
    <div className="space-y-4">
      {msg ? <p aria-live="polite" className="text-base text-ok">{msg}</p> : null}
      {err && pending ? <p role="alert" className="text-base text-danger">{err}</p> : null}

      {pending ? (
        <div className="fb-card space-y-3 p-4">
          <p className="text-body">{t.pending}</p>
          <p className="text-base text-ink-2">
            {roleName(pending.requestedRole)} · {pending.fullName}
          </p>
          <button type="button" disabled={busy} onClick={() => void act(() => call(`/partners/applications/${pending.id}/withdraw`, { method: 'PATCH' }), t.withdrawn)} className={buttonClass('secondary', 'md', true)}>
            {t.withdraw}
          </button>
          {pending.care ? <KycDocs lang={lang} kinds={['CLINIC_REG', 'REGISTRATION', ...careLawPapers(pending.care), ...(pending.careKind === 'HOSPITAL' ? (['FIRE_NOC', 'BMW'] as const) : []), 'SHOP_PHOTO', 'PAN', 'AADHAAR']} all /> : pending.medical ? <KycDocs lang={lang} kinds={['DRUG_LICENCE', 'PHARMACIST', 'SHOP_PHOTO', 'PAN', 'AADHAAR']} all /> : pending.requestedRole === 'SELLER' ? <KycDocs lang={lang} /> : pending.requestedRole === 'WORKER' || pending.requestedRole === 'DELIVERY_BOY' ? <KycDocs lang={lang} kinds={['AADHAAR', 'PAN']} /> : pending.requestedRole === 'DOCTOR' ? <KycDocs lang={lang} kinds={['REGISTRATION', 'DEGREE', 'PAN', 'AADHAAR']} all /> : null}
        </div>
      ) : (
        <form onSubmit={submit} className="fb-card space-y-4 p-4">
          {only ? (
            <div className="space-y-1">
              <h2 className="text-lg font-bold">{medical && only === 'SELLER' ? md.join : lab && only === 'SELLER' ? (hospital ? cd.hJoin : cd.join) : j.role[only]}</h2>
              {category ? <p className="inline-block rounded bg-em-50 px-3 py-1 text-base font-semibold text-em-700">{j.forCategory(category.name)}</p> : null}
              <p>
                <Link href="/judein" prefetch={false} className="inline-flex min-h-11 items-center text-base font-semibold text-em-700">{j.otherWork}</Link>
              </p>
            </div>
          ) : (
          <fieldset>
            <legend className="mb-2 text-base font-semibold">{t.chooseRole}</legend>
            <div className="space-y-2">
              {roles.map((r) => (
                <label key={r.key} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded border px-3 py-2 ${role === r.key ? 'border-g-600 bg-g-50' : 'border-line'}`}>
                  <input type="radio" name="prole" className="h-5 w-5 shrink-0" checked={role === r.key} onChange={() => setRole(r.key)} />
                  <span>
                    <span className="block text-body font-semibold">{r.label}</span>
                    <span className="block text-base text-ink-2">{r.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          )}
          {askRides ? (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-base font-semibold">{j.rideAsk} *</legend>
              {(['BOTH', 'RIDE'] as const).map((x) => (
                <label key={x} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded border px-3 text-body ${rideWork === x ? 'border-g-600 bg-g-50' : 'border-line'}`}>
                  <input type="radio" name="ridework" className="h-5 w-5 shrink-0" checked={rideWork === x} onChange={() => setRideWork(x)} />
                  {x === 'BOTH' ? j.rideBoth : j.rideOnly}
                </label>
              ))}
            </fieldset>
          ) : null}
          <div>
            <label htmlFor="pa-name" className="mb-1 block text-base font-semibold">{t.fullName} *</label>
            <input id="pa-name" required minLength={2} maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} className={field} autoComplete="name" />
          </div>
          {role !== 'DOCTOR' ? (
            <div>
              <label htmlFor="pa-biz" className="mb-1 block text-base font-semibold">{businessLabel}</label>
              <input id="pa-biz" maxLength={120} value={business} onChange={(e) => setBusiness(e.target.value)} className={field} />
            </div>
          ) : null}
          <div>
            <label htmlFor="pa-village" className="mb-1 block text-base font-semibold">{t.village} *</label>
            <input id="pa-village" required minLength={2} maxLength={120} value={village} onChange={(e) => setVillage(e.target.value)} className={field} />
          </div>
          {!only && role === 'SELLER' && category ? <p className="rounded bg-em-50 px-3 py-1 text-base font-semibold text-em-700">{t.forCategory(category.name)}</p> : null}
          {role === 'SELLER' && medical ? (
            <fieldset className="space-y-3 rounded border border-line p-3">
              <legend className="px-1 text-base font-semibold">{md.kycTitle}</legend>
              <label className="block text-base">{md.kLicence} *<input required minLength={5} maxLength={60} value={med.licenceNo} onChange={(e) => setMed({ ...med, licenceNo: e.target.value })} className={`mt-1 ${field} uppercase`} autoComplete="off" /></label>
              <label className="block text-base">{md.kTill} *<input required type="date" value={med.licenceTill} onChange={(e) => setMed({ ...med, licenceTill: e.target.value })} className={`mt-1 ${field}`} /></label>
              <label className="block text-base">{md.kPharm} *<input required minLength={3} maxLength={100} value={med.pharmacist} onChange={(e) => setMed({ ...med, pharmacist: e.target.value })} className={`mt-1 ${field}`} /></label>
              <label className="block text-base">{md.kPharmReg} *<input required minLength={3} maxLength={40} value={med.pharmacistReg} onChange={(e) => setMed({ ...med, pharmacistReg: e.target.value })} className={`mt-1 ${field} uppercase`} autoComplete="off" /></label>
              <p className="text-sm text-ink-3">{md.kHelp}</p>
            </fieldset>
          ) : null}
          {role === 'SELLER' && lab ? (
            <fieldset className="space-y-3 rounded border border-line p-3">
              <legend className="px-1 text-base font-semibold">{cd.kTitle}</legend>
              {hospital ? null : <label className="block text-base">{cd.kKind} *
                <select value={care.kind} onChange={(e) => setCare({ ...care, kind: e.target.value as typeof care.kind })} className={`mt-1 ${field}`}>
                  {LAB_KINDS.map((x) => <option key={x} value={x}>{cd.kinds[x]}</option>)}
                </select>
              </label>}
              <div className="space-y-2">
                <p className="text-base">{cd.kTypes} *</p>
                <div className="flex flex-wrap gap-2">
                  {(hospital ? HOSPITAL_TYPES : LAB_TYPES).map((x) => {
                    const on = care.types.includes(x);
                    return <button key={x} type="button" aria-pressed={on} onClick={() => setCare({ ...care, types: on ? care.types.filter((y) => y !== x) : [...care.types, x] })} className={`min-h-11 rounded border px-4 text-base ${on ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>{on ? '✓ ' : ''}{cd.types[x]}</button>;
                  })}
                </div>
              </div>
              {hospital ? <DeptPicker lang={lang} label={cd.kDepts} first={cd.kDeptFirst} path="/care/depts" max={30} value={careDepts} onChange={setCareDepts} /> : null}
              <label className="block text-base">{cd.kReg} *<input required minLength={4} maxLength={60} value={care.regNo} onChange={(e) => setCare({ ...care, regNo: e.target.value })} className={`mt-1 ${field} uppercase`} autoComplete="off" /></label>
              <label className="block text-base">{cd.kTill} *<input required type="date" value={care.regTill} onChange={(e) => setCare({ ...care, regTill: e.target.value })} className={`mt-1 ${field}`} /></label>
              <label className="block text-base">{cd.kDoctor} *<input required minLength={3} maxLength={100} value={care.doctor} onChange={(e) => setCare({ ...care, doctor: e.target.value })} className={`mt-1 ${field}`} /></label>
              <label className="block text-base">{cd.kDoctorReg} *<input required minLength={3} maxLength={40} value={care.doctorReg} onChange={(e) => setCare({ ...care, doctorReg: e.target.value })} className={`mt-1 ${field} uppercase`} autoComplete="off" /></label>
              <p className="text-sm text-ink-3">{cd.kHelp}</p>
            </fieldset>
          ) : null}
          {role === 'SELLER' ? (
            <fieldset className="space-y-3 rounded border border-line p-3">
              <legend className="px-1 text-base font-semibold">{k.kycTitle}</legend>
              <div>
                <label htmlFor="pa-addr" className="mb-1 block text-base font-semibold">{k.address}</label>
                <input id="pa-addr" required minLength={5} maxLength={300} value={kyc.address} onChange={(e) => setKyc({ ...kyc, address: e.target.value })} className={field} />
              </div>
              <ShopPinField lang={lang} value={pin} onChange={setPin} />
              <p className="pt-2 text-base font-semibold">{k.bankTitle}</p>
              <div>
                <label htmlFor="pa-holder" className="mb-1 block text-base">{k.holder}</label>
                <input id="pa-holder" required minLength={2} maxLength={100} value={kyc.holder} onChange={(e) => setKyc({ ...kyc, holder: e.target.value })} className={field} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="pa-acct" className="mb-1 block text-base">{k.account}</label>
                <input id="pa-acct" required inputMode="numeric" pattern="[0-9 ]{9,22}" maxLength={22} value={kyc.account} onChange={(e) => setKyc({ ...kyc, account: e.target.value })} className={field} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="pa-ifsc" className="mb-1 block text-base">{k.ifsc}</label>
                <input id="pa-ifsc" required pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" maxLength={11} value={kyc.ifsc} onChange={(e) => setKyc({ ...kyc, ifsc: e.target.value.toUpperCase() })} className={`${field} uppercase`} autoComplete="off" />
              </div>
              <p className="text-sm text-ink-3">{k.bankSafe}</p>
              <div>
                <label htmlFor="pa-gst" className="mb-1 block text-base">{k.gstin}</label>
                <input id="pa-gst" maxLength={15} value={kyc.gstin} onChange={(e) => setKyc({ ...kyc, gstin: e.target.value.toUpperCase() })} className={`${field} uppercase`} />
              </div>
              {medical || lab ? null : <div>
                <label htmlFor="pa-fssai" className="mb-1 block text-base">{k.fssai}</label>
                <input id="pa-fssai" inputMode="numeric" pattern="[0-9]{14}" maxLength={14} value={kyc.fssai} onChange={(e) => setKyc({ ...kyc, fssai: e.target.value })} className={field} />
              </div>}
              <div>
                <label htmlFor="pa-aad" className="mb-1 block text-base">{k.aadhaar}</label>
                <input id="pa-aad" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={kyc.aadhaarLast4} onChange={(e) => setKyc({ ...kyc, aadhaarLast4: e.target.value.replace(/\D/g, '').slice(0, 4) })} className={field} />
                <p className="mt-1 text-sm text-ink-3">{k.aadhaarHelp}</p>
              </div>
            </fieldset>
          ) : null}
          {role === 'DOCTOR' ? (
            <fieldset className="space-y-3 rounded border border-line p-3">
              <legend className="px-1 text-base font-semibold">{t.docTitle}</legend>
              <div>
                <label htmlFor="pa-reg" className="mb-1 block text-base">{t.docRegNo} *</label>
                <input id="pa-reg" required minLength={3} maxLength={40} pattern="[A-Za-z0-9\/.\- ]{3,40}" value={doc.regNo} onChange={(e) => setDoc({ ...doc, regNo: e.target.value.toUpperCase() })} className={`${field} uppercase`} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="pa-council" className="mb-1 block text-base">{t.docCouncil} *</label>
                <input id="pa-council" required minLength={3} maxLength={80} value={doc.council} onChange={(e) => setDoc({ ...doc, council: e.target.value })} className={field} />
              </div>
              <div>
                <label htmlFor="pa-qual" className="mb-1 block text-base">{t.docQual} *</label>
                <input id="pa-qual" required minLength={2} maxLength={120} value={doc.qualification} onChange={(e) => setDoc({ ...doc, qualification: e.target.value })} className={field} />
              </div>
              <DeptPicker lang={lang} label={`${t.docDepts} *`} first={t.docDeptPick} value={depts} onChange={setDepts} />
              <div>
                <label htmlFor="pa-exp" className="mb-1 block text-base">{t.docExp}</label>
                <input id="pa-exp" inputMode="numeric" pattern="[0-9]{1,2}" maxLength={2} value={doc.experience} onChange={(e) => setDoc({ ...doc, experience: e.target.value.replace(/\D/g, '') })} className={field} />
              </div>
              <div>
                <label htmlFor="pa-fee" className="mb-1 block text-base">{t.docFee} *</label>
                <input id="pa-fee" required inputMode="numeric" pattern="[0-9]{1,5}" maxLength={5} value={doc.fee} onChange={(e) => setDoc({ ...doc, fee: e.target.value.replace(/\D/g, '') })} className={`${field} tabular-nums`} />
                <p className="mt-1 text-sm text-ink-3">{t.docFeeHelp}</p>
              </div>
              <p className="text-sm text-ink-3">{t.docCheck}</p>
            </fieldset>
          ) : null}
          <div>
            <label htmlFor="pa-about" className="mb-1 block text-base font-semibold">{t.about}</label>
            <textarea id="pa-about" maxLength={1000} rows={3} value={about} onChange={(e) => setAbout(e.target.value)} className="w-full rounded border border-line px-3 py-2 text-body outline-none focus:border-g-600" />
          </div>
          {err ? <p role="alert" className="rounded border border-danger px-3 py-2 text-base text-danger">{err}</p> : null}
          <button type="submit" disabled={busy} className={buttonClass('primary', 'md', true)}>
            {t.submit}
          </button>
        </form>
      )}

      {apps.length ? (
        <section>
          <h2 className="mb-2 text-lg">{t.myApps}</h2>
          <ul className="space-y-2">
            {apps.map((a) => (
              <li key={a.id} className="fb-card space-y-1 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-body font-semibold">{roleName(a.requestedRole)}</span>
                  <Badge tone={TONE[a.status]}>{t.status[a.status]}</Badge>
                </div>
                <p className="text-sm text-ink-3">{formatDate(a.createdAt, lang)}</p>
                {a.status === 'APPROVED' ? <p className="text-base text-ok">{t.approvedRelogin}</p> : null}
                {a.reviewNote ? (
                  <p className="text-base text-ink-2">
                    {t.note}: {a.reviewNote}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
