'use client';

import { useEffect, useState } from 'react';
import type { KycDocKind, KycDocument } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { shopKyc as nsShopKyc } from '@/lib/i18n/ns/shopKyc';
import { buttonClass } from './ui';

const KINDS: KycDocKind[] = ['SHOP_PHOTO', 'GST', 'FSSAI', 'BANK_PROOF', 'PAN', 'LICENCE', 'OTHER'];
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
/** API paths come as /v1/…; the browser reaches them through the BFF (cookie, never a token in JS). */
export const bffFile = (u: string): string => `/api/bff${u.replace(/^\/v1/, '')}`;

/** v2 P7c-2 (C148) — a partner's own KYC papers: send one, see what was sent and its status. */
export function KycDocs({ lang }: { lang: Lang }): React.ReactNode {
  const t = pickNs(lang, { shopKyc: nsShopKyc }).shopKyc;
  const [docs, setDocs] = useState<KycDocument[] | null>(null);
  const [kind, setKind] = useState<KycDocKind>('SHOP_PHOTO');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const load = (): void => void call<KycDocument[]>('/partners/documents').then(setDocs).catch(() => setDocs([]));
  useEffect(load, []);

  async function upload(file: File): Promise<void> {
    setErr(null);
    setOk(false);
    if (!OK_TYPES.includes(file.type)) return setErr(t.docTypes);
    if (file.size > 5 * 1024 * 1024) return setErr(t.docTooBig);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('kind', kind);
      fd.append('file', file);
      const res = await fetch('/api/bff/partners/documents', { method: 'POST', body: fd, headers: { 'x-requested-with': 'fb-web' }, credentials: 'same-origin' });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: { message: string } } | null;
      if (!res.ok || !json?.ok) throw new Error(json?.error?.message ?? '—');
      setOk(true);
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
      <p className="text-sm text-ink-3">{t.docsHelp}</p>
      <label className="flex flex-col gap-1 text-base">
        {t.docKind}
        <select className="h-12 rounded border border-line-2 bg-card px-3 text-body" value={kind} onChange={(e) => setKind(e.target.value as KycDocKind)}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t.kinds[k]}
            </option>
          ))}
        </select>
      </label>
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
