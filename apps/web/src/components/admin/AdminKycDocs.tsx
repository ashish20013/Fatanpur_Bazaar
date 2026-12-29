'use client';

import { plainCode } from '@fb/shared-types/dist/plain-code';
import { useState } from 'react';
import type { KycDocument } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { bffFile } from '../KycDocs';
import { buttonClass } from '../ui';

const KIND: Record<KycDocument['kind'], string> = { FIRE_NOC: 'Fire NOC', BMW: 'Bio-medical waste authorisation', AMBULANCE: 'Ambulance RC', CLINIC_REG: 'Clinical registration', PCPNDT: 'PC-PNDT registration', AERB: 'AERB licence', DRUG_LICENCE: 'Drug licence', PHARMACIST: 'Pharmacist registration', SHOP_PHOTO: 'Shop photo', GST: 'GST', FSSAI: 'FSSAI', BANK_PROOF: 'Bank proof', PAN: 'PAN', LICENCE: 'Licence', OTHER: 'Other', CSC_ID: 'CSC certificate', BAR_ID: 'Bar Council card', AADHAAR: 'Aadhaar (masked)', REGISTRATION: 'Council registration', DEGREE: 'Degree' };

/**
 * v2 P7c-2 — a reviewer's view of KYC papers (an application's or a shop's). Loaded only on tap; each "View"
 * is a 10-minute link made for this reviewer and recorded (kyc.view). Reject needs a reason — the partner sees it.
 */
export function AdminKycDocs({ path, reviewBase = '/admin/kyc-documents' }: { path: string; reviewBase?: string }): React.ReactNode {
  const [docs, setDocs] = useState<KycDocument[] | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const load = async (): Promise<void> => {
    setErr(null);
    try {
      setDocs(await call<KycDocument[]>(path));
    } catch (e) {
      setErr(errText(e, 'en'));
    }
  };
  const review = async (id: number, status: 'ACCEPTED' | 'REJECTED'): Promise<void> => {
    setErr(null);
    try {
      await call(`${reviewBase}/${id}/review`, { method: 'POST', body: { status, note: notes[id]?.trim() || undefined } });
      await load();
    } catch (e) {
      setErr(errText(e, 'en'));
    }
  };
  if (!docs)
    return (
      <div>
        <button type="button" onClick={() => void load()} className={buttonClass('secondary', 'sm')}>
          Documents
        </button>
        {err ? <p role="alert" className="text-sm text-danger">{err}</p> : null}
      </div>
    );
  return (
    <div className="space-y-2 rounded border border-line p-2">
      <p className="text-sm font-semibold text-ink-2">Documents ({docs.length})</p>
      {err ? <p role="alert" className="text-sm text-danger">{err}</p> : null}
      {docs.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
          <a href={bffFile(d.fileUrl)} className="font-semibold text-em-700">
            {KIND[d.kind]} ({d.mime === 'application/pdf' ? 'PDF' : 'photo'})
          </a>
          <b className="tabular-nums">{d.kind === 'AADHAAR' ? `ends ${d.docNo ?? '—'}` : d.docNo}</b>
          <span className={d.status === 'REJECTED' ? 'text-danger' : d.status === 'ACCEPTED' ? 'text-em-700' : 'text-ink-3'}>{plainCode(d.status)}</span>
          {d.status === 'PENDING' ? (
            <>
              <input aria-label="Reason (to reject)" placeholder="Reason (to reject)" maxLength={255} className="h-10 w-44 rounded border border-line-2 bg-card px-2" value={notes[d.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [d.id]: e.target.value }))} />
              <button type="button" onClick={() => void review(d.id, 'ACCEPTED')} className={buttonClass('primary', 'sm')}>
                Accept
              </button>
              <button type="button" disabled={(notes[d.id] ?? '').trim().length < 3} onClick={() => void review(d.id, 'REJECTED')} className={buttonClass('secondary', 'sm')}>
                Reject
              </button>
            </>
          ) : null}
        </div>
      ))}
    </div>
  );
}
