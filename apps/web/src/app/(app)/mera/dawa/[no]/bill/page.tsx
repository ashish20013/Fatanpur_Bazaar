import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import type { MedOrderView } from '@fb/shared-types';
import { PrintButton } from '@/components/PrintButton';
import { istWhen, mmYyyy, rs } from '@/components/medical/bits';
import { ApiError } from '@/lib/api';
import { authed } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14g (C206) — the store's bill, to print or save: its name, licence and pharmacist, batch and expiry of every pack. */
export default async function Page({ params }: { params: Promise<{ no: string }> }): Promise<ReactNode> {
  const [{ no }, lang] = await Promise.all([params, currentLang()]);
  if (!/^MD-\d{8}-\d{4,6}$/.test(no)) notFound();
  const m = pickNs(lang, { m: nsMed }).m;
  const v = await authed<MedOrderView>(`/med/orders/${no}`).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  if (!v.store || !v.ship || !['OUT', 'DELIVERED'].includes(v.status)) notFound();
  return (
    <article className="mx-auto max-w-2xl space-y-4 bg-card p-4 text-base print:p-0">
      <header className="border-b border-line pb-3">
        <h1 className="text-xl font-bold">{v.store.name}</h1>
        {v.store.address ? <p>{v.store.address}</p> : null}
        <p>{m.licence}: {v.store.licenceNo}{v.store.gstin ? ` · GSTIN: ${v.store.gstin}` : ''}</p>
        <p>{m.pharmacist}: {v.store.pharmacist} ({m.regNo} {v.store.pharmacistReg})</p>
      </header>
      <div className="flex flex-wrap justify-between gap-2">
        <p>{m.billTitle}: <b className="tabular-nums">{v.medNumber}</b><br />{istWhen(v.deliveredAt ?? v.createdAt, lang)}</p>
        <p>{m.billFor}: <b>{v.ship.name}</b>{v.ship.village ? <><br />{v.ship.village}</> : null}</p>
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {v.lines.map((l) => (
          <li key={l.id} className="py-2">
            <span className="flex justify-between gap-3"><b>{l.name}</b><b className="tabular-nums">₹{rs(l.lineTotal)}</b></span>
            <span className="block text-sm">{[l.company, l.pack, `${l.quantity} × ₹${rs(l.price)}`].filter(Boolean).join(' · ')}</span>
            <span className="block text-sm tabular-nums">{m.batch} {l.batchNo} · {l.expiry ? m.exp(mmYyyy(l.expiry)) : ''}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between"><span>{m.fee}</span><span className="tabular-nums">₹{rs(v.deliveryFee)}</span></p>
      <p className="flex justify-between text-lg font-bold"><span>{m.total}</span><span className="tabular-nums">₹{rs(v.total ?? 0)}</span></p>
      <p className="text-sm text-ink-2">{m.paidBy} {m.notSeller}</p>
      <div className="print:hidden"><PrintButton label={m.print} /></div>
    </article>
  );
}
