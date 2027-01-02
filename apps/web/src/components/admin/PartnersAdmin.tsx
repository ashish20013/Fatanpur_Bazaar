'use client';

import Link from 'next/link';
import { AdminKycDocs } from './AdminKycDocs';
import { useState } from 'react';
import { call } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { EmptyState, Badge, buttonClass } from '../ui';
import { useAdminAction } from './admin-client';
import { Notice, inputCls } from './form-kit';
import { TalkForPerson } from './TalkAdmin';

export interface PartnerAppRow {
  id: number;
  userId: number;
  phone: string;
  currentRole: string;
  requestedRole: 'SELLER' | 'WORKER' | 'DELIVERY_BOY' | 'DOCTOR';
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  fullName: string;
  businessName: string | null;
  villageText: string;
  /** v2 P9b — the category page the shop applied from */
  categoryHi?: string | null;
  about: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewerName: string | null;
  /** v2 P7c — a shop's KYC (bank only IFSC + last 4) */
  shop?: {
    address: string;
    gstin: string | null;
    fssai: string | null;
    aadhaarLast4: string | null;
    pin: { lat: string; lng: string; source: string | null; accuracyM: number | null } | null;
    bank: { ifsc: string; last4: string } | null;
    sellerId: number | null;
  } | null;
  /** v2 P14g — a medical store */
  med?: { licenceNo: string; licenceTill: string; pharmacist: string; pharmacistReg: string } | null;
  /** v2 P14h — a test centre */
  care?: { kind: string; regNo: string; regTill: string; doctor: string; doctorReg: string; types: string[] } | null;
  /** v2 P9d-1 — check regNo against the council register before approving (needs doctors.verify) */
  doctor?: { regNo: string; council: string; qualification: string; speciality: string; experienceYears: number | null; fee: string } | null;
}

const ROLE: Record<PartnerAppRow['requestedRole'], string> = { SELLER: 'Seller', WORKER: 'Worker', DELIVERY_BOY: 'Delivery partner', DOCTOR: 'Doctor' };
const TONE: Record<PartnerAppRow['status'], 'ok' | 'warn' | 'danger' | 'muted'> = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'danger', WITHDRAWN: 'muted' };
const FILTERS = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', ''] as const;

/**
 * v2 P2.1 — seller / worker / rider applications.
 *
 * Approve is the ONLY place a customer gets a partner role. The API re-checks everything (role still
 * CUSTOMER, account active, application still pending) and logs the actor; this screen just asks.
 * Reject needs a reason — the customer sees it.
 */
export function PartnersAdmin({ rows, status, total, freeShops = [] }: { rows: PartnerAppRow[]; status: string; total: number; freeShops?: { id: number; name: string }[] }): React.ReactNode {
  const a = useAdminAction();
  const [notes, setNotes] = useState<Record<number, string>>({});
  const note = (id: number): string => notes[id] ?? '';
  const [link, setLink] = useState<Record<number, string>>({});

  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-x-1 border-b border-line">
        {FILTERS.map((f) => (
          <Link
            key={f || 'all'}
            href={f ? `/admin/partners?status=${f}` : '/admin/partners?status=ALL'}
            role="tab"
            aria-selected={status === (f || 'ALL')}
            className={`-mb-px flex h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-base font-semibold no-underline ${status === (f || 'ALL') ? 'border-em-700 text-em-800' : 'border-transparent text-ink-2 hover:text-ink'}`}
          >
            {f ? f.charAt(0) + f.slice(1).toLowerCase() : 'All'}
          </Link>
        ))}
      </div>
      <Notice err={a.err} ok={a.ok} />
      {!rows.length ? (
        <EmptyState icon="user-plus" title="No applications here" body="New seller / worker / rider applications appear in Pending." />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="fb-card space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body font-semibold text-ink">
                  {r.fullName} <span className="font-normal text-ink-2">· wants to be</span> {ROLE[r.requestedRole]}
                </p>
                <Badge tone={TONE[r.status]}>{r.status}</Badge>
              </div>
              <dl className="grid gap-x-4 gap-y-1 text-base sm:grid-cols-2">
                <div><dt className="inline text-ink-3">Phone: </dt><dd className="inline tabular-nums">{r.phone}</dd></div>
                <div><dt className="inline text-ink-3">Village: </dt><dd className="inline">{r.villageText}</dd></div>
                {r.businessName ? <div><dt className="inline text-ink-3">Shop / skill / vehicle: </dt><dd className="inline">{r.businessName}</dd></div> : null}
                {r.categoryHi ? <div><dt className="inline text-ink-3">Category: </dt><dd className="inline">{r.categoryHi}</dd></div> : null}
                <div><dt className="inline text-ink-3">Account now: </dt><dd className="inline">{r.currentRole}</dd></div>
                <div><dt className="inline text-ink-3">Applied: </dt><dd className="inline">{formatDate(r.createdAt, 'en')}</dd></div>
                {r.reviewedAt ? <div><dt className="inline text-ink-3">Decided: </dt><dd className="inline">{formatDate(r.reviewedAt, 'en')}{r.reviewerName ? ` by ${r.reviewerName}` : ''}</dd></div> : null}
              </dl>
              {r.doctor ? (
                <dl className="grid gap-x-4 gap-y-1 rounded bg-paper px-3 py-2 text-base sm:grid-cols-2">
                  <div><dt className="inline text-ink-3">Registration no.: </dt><dd className="inline font-semibold tabular-nums">{r.doctor.regNo}</dd></div>
                  <div><dt className="inline text-ink-3">Council: </dt><dd className="inline">{r.doctor.council}</dd></div>
                  <div><dt className="inline text-ink-3">Degree: </dt><dd className="inline">{r.doctor.qualification}</dd></div>
                  <div><dt className="inline text-ink-3">Speciality: </dt><dd className="inline">{r.doctor.speciality}</dd></div>
                  {r.doctor.experienceYears !== null ? <div><dt className="inline text-ink-3">Experience: </dt><dd className="inline">{r.doctor.experienceYears} years</dd></div> : null}
                  <div><dt className="inline text-ink-3">Fee: </dt><dd className="inline tabular-nums">₹{r.doctor.fee}</dd></div>
                  <p className="text-sm text-ink-3 sm:col-span-2">Check the number on the NMC / State Medical Council register, open and accept every paper below, then approve. Approving needs the "Verify doctors" permission.</p>
                </dl>
              ) : null}
              {r.med ? (
                <dl className="grid gap-1 text-base sm:grid-cols-2">
                  <div><dt className="inline text-ink-3">Drug licence: </dt><dd className="inline font-semibold tabular-nums">{r.med.licenceNo}</dd></div>
                  <div><dt className="inline text-ink-3">Valid until: </dt><dd className="inline tabular-nums">{r.med.licenceTill}</dd></div>
                  <div><dt className="inline text-ink-3">Pharmacist: </dt><dd className="inline">{r.med.pharmacist}</dd></div>
                  <div><dt className="inline text-ink-3">Registration no.: </dt><dd className="inline tabular-nums">{r.med.pharmacistReg}</dd></div>
                  <p className="text-sm text-ink-3 sm:col-span-2">Medical store. Match the licence number, name, address and date with the photo and with the drug office, open and accept every paper below, then approve. Approving needs the “Medical stores” permission.</p>
                </dl>
              ) : null}
              {r.care ? (
                <dl className="grid gap-1 text-base sm:grid-cols-2">
                  <div><dt className="inline text-ink-3">Clinical registration: </dt><dd className="inline font-semibold tabular-nums">{r.care.regNo}</dd></div>
                  <div><dt className="inline text-ink-3">Valid until: </dt><dd className="inline tabular-nums">{r.care.regTill}</dd></div>
                  <div><dt className="inline text-ink-3">Doctor in charge: </dt><dd className="inline">{r.care.doctor}</dd></div>
                  <div><dt className="inline text-ink-3">Council no.: </dt><dd className="inline tabular-nums">{r.care.doctorReg}</dd></div>
                  <div className="sm:col-span-2"><dt className="inline text-ink-3">Will do: </dt><dd className="inline">{r.care.types.join(', ')}</dd></div>
                  <p className="text-sm text-ink-3 sm:col-span-2">{r.care.kind === 'HOSPITAL' ? 'Hospital' : 'Test centre'}. Match every number with its photo and with the CMO office, open and accept every paper below, then approve. Ultrasound also needs PC-PNDT, X-ray and CT an AERB paper. A hospital also needs its fire NOC and bio-medical waste paper. Approving needs the “Test centres and hospitals” permission.</p>
                </dl>
              ) : null}
              {r.shop ? (
                <dl className="grid gap-x-4 gap-y-1 rounded bg-paper px-3 py-2 text-base sm:grid-cols-2">
                  <div className="sm:col-span-2"><dt className="inline text-ink-3">Shop address: </dt><dd className="inline">{r.shop.address}</dd></div>
                  <div>
                    <dt className="inline text-ink-3">Pin: </dt>
                    <dd className="inline">
                      {r.shop.pin ? (
                        <a href={`https://www.openstreetmap.org/?mlat=${r.shop.pin.lat}&mlon=${r.shop.pin.lng}#map=18/${r.shop.pin.lat}/${r.shop.pin.lng}`} target="_blank" rel="noopener noreferrer">
                          {r.shop.pin.lat}, {r.shop.pin.lng}
                        </a>
                      ) : '—'}
                      {r.shop.pin?.source ? ` · ${r.shop.pin.source}${r.shop.pin.accuracyM ? ` ±${r.shop.pin.accuracyM} m` : ''}` : ''}
                    </dd>
                  </div>
                  <div><dt className="inline text-ink-3">Bank: </dt><dd className="inline">{r.shop.bank ? `${r.shop.bank.ifsc} · ••${r.shop.bank.last4}` : '—'}</dd></div>
                  <div><dt className="inline text-ink-3">GST: </dt><dd className="inline">{r.shop.gstin ?? '—'}</dd></div>
                  <div><dt className="inline text-ink-3">FSSAI: </dt><dd className="inline">{r.shop.fssai ?? '—'}</dd></div>
                  <div><dt className="inline text-ink-3">Aadhaar: </dt><dd className="inline">{r.shop.aadhaarLast4 ? `XXXX XXXX ${r.shop.aadhaarLast4}` : '—'}</dd></div>
                </dl>
              ) : null}
              <AdminKycDocs path={`/admin/partners/${r.id}/documents`} />
              {r.about ? <p className="whitespace-pre-line rounded bg-paper px-3 py-2 text-base text-ink-2">{r.about}</p> : null}
              {r.reviewNote ? <p className="text-base text-ink-2">Note: {r.reviewNote}</p> : null}
              {r.status === 'PENDING' ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-sm font-semibold text-ink-2">Note (required to reject — the applicant sees it)</span>
                    <input className={inputCls} maxLength={255} value={note(r.id)} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
                  </label>
                  {r.requestedRole === 'SELLER' && freeShops.length ? (
                    <label className="flex flex-col gap-1">
                      <span className="text-sm font-semibold text-ink-2">Shop (a new one is made from this application, or link a shop you added without a login)</span>
                      <select className={inputCls} value={link[r.id] ?? ''} onChange={(e) => setLink((l) => ({ ...l, [r.id]: e.target.value }))}>
                        <option value="">New shop: {r.businessName || r.fullName}</option>
                        {freeShops.map((s) => (
                          <option key={s.id} value={s.id}>
                            Link to: {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <TalkForPerson userId={r.userId} work={r.requestedRole} />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={a.busy !== null || r.currentRole !== 'CUSTOMER'}
                      onClick={() => void a.run(`ok${r.id}`, () => call(`/admin/partners/${r.id}/approve`, { method: 'POST', body: { note: note(r.id).trim() || undefined, sellerId: link[r.id] ? Number(link[r.id]) : undefined } }), `${r.fullName} is now a ${ROLE[r.requestedRole]}. They must log in again.`)}
                      className={buttonClass('primary', 'sm')}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={a.busy !== null || note(r.id).trim().length < 3}
                      onClick={() => void a.run(`no${r.id}`, () => call(`/admin/partners/${r.id}/reject`, { method: 'POST', body: { note: note(r.id).trim() } }), 'Application rejected.')}
                      className={buttonClass('secondary', 'sm')}
                    >
                      Reject
                    </button>
                  </div>
                  {r.currentRole !== 'CUSTOMER' ? <p className="text-base text-warn">This account already has the role {r.currentRole} — reject this application instead.</p> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-ink-3">{total} application(s). Approving changes the account&apos;s role, signs them out everywhere and is written to the activity log.</p>
    </div>
  );
}
