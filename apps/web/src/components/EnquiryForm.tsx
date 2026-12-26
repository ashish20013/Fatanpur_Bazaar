'use client';

import { useState } from 'react';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { sellers as nsSellers } from '@/lib/i18n/ns/sellers';
import { buttonClass } from './ui';

const field = 'w-full rounded-xl border border-line bg-card px-3 text-body';

/** MASTER §6 — "पूछताछ करें": the customer's number comes from their login, never from this form. */
export function EnquiryForm({ lang, productId, item, name }: { lang: Lang; productId: number | null; item: string; name: string | null }): React.ReactNode {
  const t = pickNs(lang, { sellers: nsSellers });
  const [f, setF] = useState({ name: name ?? '', village: '', message: t.sellers.askDefault(item) });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (done) return <p role="status" className="rounded-xl bg-em-50 p-4 text-body text-em-800">{t.sellers.askSent}</p>;
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        call('/enquiries', { method: 'POST', body: { productId, name: f.name.trim() || null, village: f.village.trim() || null, message: f.message.trim() } })
          .then(() => setDone(true))
          .catch((x: unknown) => setErr(errText(x, lang)))
          .finally(() => setBusy(false));
      }}
    >
      <label className="grid gap-1 text-base">{t.sellers.askName}<input className={`${field} h-12`} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="grid gap-1 text-base">{t.sellers.askVillage}<input className={`${field} h-12`} maxLength={80} value={f.village} onChange={(e) => setF({ ...f, village: e.target.value })} /></label>
      <label className="grid gap-1 text-base">{t.sellers.askMessage}<textarea required minLength={3} maxLength={500} rows={4} className={`${field} py-2`} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></label>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      <button type="submit" disabled={busy} className={buttonClass('primary', 'md', true)}>{t.sellers.askSend}</button>
    </form>
  );
}
