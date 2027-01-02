'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { youtubeWatchUrl } from '@fb/shared-types/dist/how-videos';
import { call } from '@/lib/client';
import { PUBLIC_API_URL } from '@/lib/env';
import { imageUrl, rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { Badge, buttonClass } from '../ui';
import { AdminKycDocs } from './AdminKycDocs';
import { nul, useAdminAction } from './admin-client';
import { TableWrap, Td, Th } from './table';

export interface SellerRow {
  id: number;
  name: string;
  nameHi: string | null;
  slug: string;
  isDefault: boolean;
  status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
  address: string | null;
  commissionPct: string;
  codEnabled: boolean;
  approvedOffers?: number;
  pendingOffers?: number;
  owner?: { userId: number; name: string | null; phone: string | null } | null;
  bank?: { ifsc: string; last4: string } | null;
}

export interface OfferRow {
  id: number;
  productId: number;
  variantId?: number | null;
  seller: { id: number; name: string; nameHi: string | null; status: string };
  price: string;
  stockQty: number;
  codEnabled: boolean;
  buyEnabled: boolean;
  videoUrl: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REMOVED';
  reason: string | null;
  product?: { id: number; name: string; nameHi: string | null };
  defaultPrice?: string;
  /** the pack it is for, when the product has more than one */
  pack?: string | null;
  /** C311 — the shop's own item, never on sale before */
  isNew?: boolean;
  category?: string | null;
  description?: string | null;
  /** what the catalog already shows for this product */
  image?: string | null;
  /** the shop's own photo and video that wait with the offer, or are accepted */
  photo?: { url: string; sm: string } | null;
  youtubeId?: string | null;
}

const field = 'h-12 w-full rounded border border-line px-3 text-body';

/** P3a (A33/A35) — shops, and the queue of offers waiting for a reviewer. Web twin of the app's AdminSellers. */
export function SellersAdmin({ lang, sellers, queue }: { lang: Lang; sellers: SellerRow[]; queue: OfferRow[] }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const a = useAdminAction();
  const router = useRouter();
  const [phones, setPhones] = useState<Record<number, string>>({});
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', nameHi: '', address: '', commissionPct: '', codEnabled: true });
  const nm = (s: { name: string; nameHi: string | null }): string => (lang === 'hi' ? (s.nameHi ?? s.name) : s.name);

  // A35 — reject/remove/pause/archive need a reason the seller sees: asked inline, never in a browser prompt.
  const [ask, setAsk] = useState<{ key: string; label: string; go: (reason: string) => Promise<unknown> } | null>(null);
  const [reason, setReason] = useState('');
  const review = (o: OfferRow, action: 'approve' | 'reject' | 'remove'): void => {
    const go = (r?: string): Promise<unknown> => call(`/admin/offers/${o.id}/${action}`, { method: 'POST', body: r ? { reason: r } : {} });
    if (action === 'approve') void a.run(`o${o.id}`, () => go(), t.staff.saved);
    else setAsk({ key: `o${o.id}`, label: `${t.staff.reject} — ${o.product ? nm(o.product) : ''} · ${nm(o.seller)}`, go });
  };
  const setStatus = (s: SellerRow, status: SellerRow['status']): void => {
    const go = (r?: string): Promise<unknown> => call(`/admin/sellers/${s.id}`, { method: 'PATCH', body: { status, reason: r } });
    if (status === 'ACTIVE') void a.run(`s${s.id}`, () => go(), t.staff.saved);
    else setAsk({ key: `s${s.id}`, label: `${status === 'PAUSED' ? t.staff.pause : t.staff.archive} — ${nm(s)}`, go });
  };
  const reasonBox = ask ? (
    <form
      role="alertdialog"
      aria-label={ask.label}
      className="grid gap-2 rounded-lg border border-au-300 bg-au-50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const r = reason.trim();
        if (!r) return;
        void a.run(ask.key, () => ask.go(r), t.staff.saved).then((ok) => {
          if (ok) {
            setAsk(null);
            setReason('');
          }
        });
      }}
    >
      <p className="font-semibold">{ask.label}</p>
      <label className="grid gap-1 text-base">{t.staff.reasonPrompt}<input autoFocus required maxLength={300} className={field} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <span className="flex gap-2">
        <button type="submit" disabled={a.busy !== null || !reason.trim()} className={buttonClass('primary', 'sm')}>{t.common.confirm}</button>
        <button type="button" onClick={() => { setAsk(null); setReason(''); }} className={buttonClass('secondary', 'sm')}>{t.common.cancel}</button>
      </span>
    </form>
  ) : null;

  return (
    <div className="space-y-5">
      <p className="text-base text-ink-3">{t.staff.sellersHelp}</p>
      {a.err ? <p role="alert" className="rounded bg-danger-bg p-3 text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-3 text-base text-em-800">{a.ok}</p> : null}
      {reasonBox}

      <section className="space-y-2">
        <h2 className="text-lg font-bold">{t.staff.offersToReview} <span className="text-ink-3">· {queue.length}</span></h2>
        {queue.length === 0 ? (
          <p className="text-base text-ink-3">{t.staff.noneToReview}</p>
        ) : (
          <ul className="grid gap-2">
            {queue.map((o) => (
              <li key={o.id} className="flex flex-wrap items-start gap-3 rounded-lg border border-line bg-card p-3">
                {o.photo || o.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- made at its final size by our own server
                  <img src={imageUrl(o.photo?.url ?? o.image ?? null, PUBLIC_API_URL) ?? undefined} width={600} height={600} alt={o.product ? nm(o.product) : ''} loading="lazy" className="h-28 w-28 shrink-0 rounded-lg object-cover" />
                ) : !o.isNew ? null : (
                  <span className="grid h-28 w-28 shrink-0 place-items-center rounded-lg bg-paper-2 p-2 text-center text-sm text-danger">{t.staff.noPhoto}</span>
                )}
                <div className="min-w-0 flex-1">
                  {o.isNew ? <p className="mb-1"><Badge tone="warn">{t.staff.newItem}</Badge>{o.category ? <span className="text-sm text-ink-2"> {t.staff.inCategory}: <b>{o.category}</b></span> : null}</p> : null}
                  <p className="font-semibold">
                    {o.product ? <Link href={`/admin/products/${o.product.id}`}>{nm(o.product)}</Link> : `#${o.productId}`} · {nm(o.seller)}
                  </p>
                  <p className="text-sm text-ink-3">
                    {o.pack ? `${o.pack} · ` : ''}{rupees(o.price)} · {t.staff.stock} {o.stockQty}
                    {o.defaultPrice ? ` · ${t.staff.defaultPrice} ${rupees(o.defaultPrice)}` : ''} · {o.codEnabled ? 'COD' : t.staff.off}
                  </p>
                  {o.isNew && o.description ? <p className="text-sm text-ink-2">{o.description}</p> : null}
                  {o.youtubeId ? <a href={youtubeWatchUrl(o.youtubeId)} target="_blank" rel="noreferrer" className="text-base font-semibold text-em-700">▶ {t.staff.watchVideo}</a> : null}
                </div>
                <div className="flex gap-2">
                  <button type="button" disabled={a.busy !== null} onClick={() => review(o, 'approve')} className={buttonClass('primary', 'sm')}>{t.staff.approve}</button>
                  <button type="button" disabled={a.busy !== null} onClick={() => review(o, 'reject')} className={buttonClass('secondary', 'sm')}>{t.staff.reject}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t.staff.sellers}</h2>
          <button type="button" onClick={() => setAdding((v) => !v)} className={buttonClass('secondary', 'sm')}>{t.staff.addSeller}</button>
        </div>
        {adding ? (
          <form
            className="grid gap-3 rounded-lg border border-line bg-card p-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void a.run('create', () => call('/admin/sellers', { method: 'POST', body: { name: f.name.trim(), nameHi: nul(f.nameHi), address: nul(f.address), commissionPct: nul(f.commissionPct), codEnabled: f.codEnabled } }), t.staff.saved).then((r) => {
                if (r) {
                  setAdding(false);
                  setF({ name: '', nameHi: '', address: '', commissionPct: '', codEnabled: true });
                }
              });
            }}
          >
            <label className="grid gap-1 text-base">{t.staff.sellerName}<input required minLength={2} className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
            <label className="grid gap-1 text-base">{t.staff.sellerNameHi}<input className={field} value={f.nameHi} onChange={(e) => setF({ ...f, nameHi: e.target.value })} /></label>
            <label className="grid gap-1 text-base sm:col-span-2">{t.staff.address}<input className={field} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
            <label className="grid gap-1 text-base">{t.staff.commissionPct}<input inputMode="decimal" placeholder="10" className={field} value={f.commissionPct} onChange={(e) => setF({ ...f, commissionPct: e.target.value })} /></label>
            <label className="flex min-h-12 items-center gap-2 text-base"><input type="checkbox" className="size-5" checked={f.codEnabled} onChange={(e) => setF({ ...f, codEnabled: e.target.checked })} />{t.staff.codAllowed}</label>
            <div className="sm:col-span-2"><button type="submit" disabled={a.busy !== null} className={buttonClass('primary', 'md')}>{t.common.save}</button></div>
          </form>
        ) : null}
        <TableWrap>
          <thead>
            <tr><Th>{t.staff.sellerName}</Th><Th>{t.staff.status}</Th><Th>{t.staff.shopLogin}</Th><Th>{t.staff.commissionPct}</Th><Th>COD</Th><Th>{t.staff.products}</Th><Th> </Th></tr>
          </thead>
          <tbody>
            {sellers.map((s) => (
              <tr key={s.id}>
                <Td>
                  <span className="font-semibold">{nm(s)}</span> {s.isDefault ? <Badge tone="ok">{t.staff.defaultSeller}</Badge> : null}
                  {s.address ? <span className="block text-sm text-ink-3">{s.address}</span> : null}
                </Td>
                <Td><Badge tone={s.status === 'ACTIVE' ? 'ok' : 'warn'}>{t.staff.sellerStatus[s.status]}</Badge></Td>
                <Td>
                  {s.isDefault ? (
                    '—'
                  ) : s.owner ? (
                    <span className="flex flex-col gap-1">
                      <span>
                        {s.owner.name ?? ''} <span className="tabular-nums text-ink-2">{s.owner.phone}</span>
                      </span>
                      {s.bank ? <span className="text-sm text-ink-3">{s.bank.ifsc} · ••{s.bank.last4}</span> : null}
                      <AdminKycDocs path={`/admin/sellers/${s.id}/documents`} />
                      <button
                        type="button"
                        disabled={a.busy !== null}
                        onClick={() => {
                          if (window.confirm(t.staff.confirmRemoveLogin)) void a.run(`u${s.id}`, () => call(`/admin/sellers/${s.id}/owner`, { method: 'DELETE' }), t.staff.loginRemoved).then(() => router.refresh());
                        }}
                        className={buttonClass('secondary', 'sm')}
                      >
                        {t.staff.removeLogin}
                      </button>
                    </span>
                  ) : (
                    <span className="flex flex-col gap-1">
                      <span className="text-sm text-ink-3">{t.staff.noLogin}</span>
                      <input
                        aria-label={t.staff.loginPhone}
                        title={t.staff.loginPhone}
                        inputMode="numeric"
                        maxLength={13}
                        placeholder="98XXXXXXXX"
                        className="h-11 w-40 rounded border border-line-2 bg-card px-2 text-base"
                        value={phones[s.id] ?? ''}
                        onChange={(e) => setPhones((p) => ({ ...p, [s.id]: e.target.value.replace(/[^\d+]/g, '') }))}
                      />
                      <button
                        type="button"
                        disabled={a.busy !== null || (phones[s.id] ?? '').length < 10}
                        onClick={() => void a.run(`l${s.id}`, () => call(`/admin/sellers/${s.id}/owner`, { method: 'PUT', body: { phone: phones[s.id] } }), t.staff.loginLinked).then(() => router.refresh())}
                        className={buttonClass('primary', 'sm')}
                      >
                        {t.staff.linkLogin}
                      </button>
                    </span>
                  )}
                </Td>
                <Td>{s.commissionPct}%</Td>
                <Td>{s.codEnabled ? t.staff.on : t.staff.off}</Td>
                <Td>{s.isDefault ? '—' : <Link href={`/admin/products?sellerId=${s.id}`} className="font-semibold text-em-700">{t.staff.offersN(s.approvedOffers ?? 0, s.pendingOffers ?? 0)}</Link>}</Td>
                <Td>
                  {s.isDefault ? null : s.status === 'ACTIVE' ? (
                    <span className="flex gap-2">
                      <button type="button" disabled={a.busy !== null} onClick={() => setStatus(s, 'PAUSED')} className={buttonClass('secondary', 'sm')}>{t.staff.pause}</button>
                      <button type="button" disabled={a.busy !== null} onClick={() => setStatus(s, 'ARCHIVED')} className={buttonClass('secondary', 'sm')}>{t.staff.archive}</button>
                    </span>
                  ) : (
                    <button type="button" disabled={a.busy !== null} onClick={() => setStatus(s, 'ACTIVE')} className={buttonClass('secondary', 'sm')}>{t.staff.activate}</button>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </section>
    </div>
  );
}
