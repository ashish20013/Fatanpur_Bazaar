'use client';

import { useEffect, useState } from 'react';
import { KYC_WITH_NUMBER, kycNumberError, type KycDocKind, type KycDocument } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { shopKyc as nsShopKyc } from '@/lib/i18n/ns/shopKyc';
import { buttonClass } from './ui';

const SHOP: KycDocKind[] = ['SHOP_PHOTO', 'GST', 'FSSAI', 'BANK_PROOF', 'PAN', 'LICENCE', 'OTHER'];
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
/** API paths come as /v1/…; the browser reaches them through the BFF (cookie, never a token in JS). */
export const bffFile = (u: string): string => `/api/bff${u.replace(/^\/v1/, '')}`;

/** v2 P7c-2 (C148) — a partner's own KYC papers: send one, see what was sent and its status. */
export function KycDocs({ lang, kinds = SHOP, all = false }: { lang: Lang; kinds?: KycDocKind[]; all?: boolean }): React.ReactNode {
  const t = pickNs(lang, { shopKyc: nsShopKyc }).shopKyc;
  const [docs, setDocs] = useState<KycDocument[] | null>(null);
  const [kind, setKind] = useState<KycDocKind>(kinds[0]!);
  const [no, setNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  // `all`: every one of these papers is needed → say what is left and move to the next by itself
  const left = all && docs ? kinds.filter((x) => !docs.some((d) => d.kind === x && d.status !== 'REJECTED')) : [];
  const load = (): void => void call<KycDocument[]>('/partners/documents').then(setDocs).catch(() => setDocs([]));
  useEffect(load, []);
  const next = left[0];
  useEffect(() => {
    if (next) setKind(next);
  }, [next]);

  async function upload(file: File): Promise<void> {
    setErr(null);
    setOk(false);
    if (!OK_TYPES.includes(file.type)) return setErr(t.docTypes);
    const wrong = kycNumberError(kind, no);
    if (wrong) return setErr(lang === 'hi' ? wrong.hi : wrong.en);
    if (file.size > 5 * 1024 * 1024) return setErr(t.docTooBig);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('kind', kind);
      fd.append('docNo', no);
      fd.append('file', file);
      const res = await fetch('/api/bff/partners/documents', { method: 'POST', body: fd, headers: { 'x-requested-with': 'fb-web' }, credentials: 'same-origin' });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: { message: string } } | null;
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? '—');
      setOk(true);
      setNo('');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="fb-card space-y-3 p-4" aria-labelledby="kyc-docs">
      <h2 id="kyc-docs" className="text-lg font-bold">{t.docsTitle}</h2>
      {kinds.includes('BAR_ID') ? null : <p className="text-sm text-ink-3">{kinds.includes('AADHAAR') ? t.docsHelpWorker : t.docsHelp}</p>}
      {all && docs ? <p className={`text-base font-semibold ${left.length ? '' : 'text-em-700'}`}>{left.length ? t.docLeft(left.map((x) => t.kinds[x]).join(', ')) : t.docAll}</p> : null}
      <label className="flex flex-col gap-1 text-base">
        {t.docKind}
        <select className="h-12 rounded border border-line-2 bg-card px-3 text-body" value={kind} onChange={(e) => {
            setKind(e.target.value as KycDocKind);
            setNo('');
          }}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {t.kinds[k]}
            </option>
          ))}
        </select>
      </label>
      {KYC_WITH_NUMBER.includes(kind) ? (
        <label className="flex flex-col gap-1 text-base">
          {kind === 'AADHAAR' ? t.docNoAadhaar : t.docNo}
          <input className="h-12 rounded border border-line-2 bg-card px-3 text-body uppercase" value={no} onChange={(e) => setNo(e.target.value)} maxLength={kind === 'AADHAAR' ? 4 : 40} inputMode={kind === 'AADHAAR' ? 'numeric' : undefined} autoComplete="off" />
        </label>
      ) : null}
      <label className={`${buttonClass('secondary', 'md')} cursor-pointer`}>
        {busy ? '…' : t.docUpload}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void upload(f);
          }}
        />
      </label>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {ok ? <p role="status" className="text-base text-em-700">{t.docSent}</p> : null}
      {docs && docs.length === 0 ? <p className="text-sm text-ink-3">{t.noDocs}</p> : null}
      {docs && docs.length ? (
        <ul className="divide-y divide-line">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-base">
              <span>
                {t.kinds[d.kind]} <span className={`text-sm font-semibold ${d.status === 'REJECTED' ? 'text-danger' : d.status === 'ACCEPTED' ? 'text-em-700' : 'text-ink-3'}`}>· {t.docStatus[d.status]}</span>
                {d.reviewNote ? <span className="block text-sm text-ink-3">{d.reviewNote}</span> : null}
              </span>
              <a href={bffFile(d.fileUrl)} className="font-semibold text-em-700">
                {t.docView}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
