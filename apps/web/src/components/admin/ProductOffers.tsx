'use client';

import { useState } from 'react';
import { call } from '@/lib/client';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { Badge, buttonClass } from '../ui';
import { nul, useAdminAction } from './admin-client';
import type { OfferRow, SellerRow } from './SellersAdmin';
import { packTitle, type PacksData } from './ProductRulesPanel';

export interface ProductOffersData {
  product: { id: number; itemType: 'PRODUCT' | 'SERVICE'; pinnedSellerId: number | null; listedBy?: number | null; waiting?: boolean };
  default: { sellerId: number; sellerName: string; price: string; stockQty: number; codEnabled: boolean | null };
  offers: OfferRow[];
}

const field = 'h-12 w-full rounded border border-line px-3 text-body';

/**
 * P3a (A33–A35) — every shop selling this product, on the product's own admin page:
 * add a shop's offer (it waits for approval), approve / reject / remove with a reason, edit stock,
 * and pin one shop as the best seller. The default seller's price and stock are the product's own.
 */
export function ProductOffers({ lang, data, sellers, packs }: { lang: Lang; data: ProductOffersData; sellers: SellerRow[]; packs?: PacksData | null }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const a = useAdminAction();
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ sellerId: '', variantId: '', price: '', stockQty: '', codEnabled: true, videoUrl: '' });
  // P3b — a shop's offer is for one pack; '' = the base pack
  const livePacks = (packs?.variants ?? []).filter((v) => v.isActive);
  const packName = (id: number | null | undefined): string => {
    const v = id ? (packs?.variants ?? []).find((x) => x.id === id) : undefined;
    return v ? packTitle(v, lang) : packs ? packTitle(packs.base, lang) : '';
  };
  const [ask, setAsk] = useState<{ id: number; action: 'reject' | 'remove' } | null>(null);
  const [reason, setReason] = useState('');
  const pin = data.product.pinnedSellerId;
  const others = sellers.filter((s) => !s.isDefault && s.status === 'ACTIVE');
  const nm = (s: { name: string; nameHi: string | null }): string => (lang === 'hi' ? (s.nameHi ?? s.name) : s.name);
  if (data.product.itemType !== 'PRODUCT') return null;

  const setPin = (sellerId: number | null): void => void a.run('pin', () => call(`/admin/products/${data.product.id}/pin`, { method: 'PUT', body: { sellerId } }), t.staff.saved);
  const pinBtn = (sellerId: number, live: boolean): React.ReactNode =>
    pin === sellerId ? (
      <button type="button" disabled={a.busy !== null} onClick={() => setPin(null)} className={buttonClass('secondary', 'sm')}>{t.staff.pinned} ✕</button>
    ) : live ? (
      <button type="button" disabled={a.busy !== null} onClick={() => setPin(sellerId)} className={buttonClass('secondary', 'sm')}>{t.staff.pinThis}</button>
    ) : null;

  return (
    <section className="space-y-3 rounded-lg border border-line bg-card p-3">
      <h2 className="text-lg font-bold">{t.staff.productOffers}</h2>
      <p className="text-sm text-ink-3">{t.staff.productOffersHelp}</p>
      {a.err ? <p role="alert" className="rounded bg-danger-bg p-2 text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-2 text-base text-em-800">{a.ok}</p> : null}
      <p className="text-sm">{pin === null ? <Badge tone="muted">{t.staff.autoBest}</Badge> : null}</p>

      <ul className="grid gap-2">
        {/* C311 — a shop's own item has no stock of ours */}
        {data.product.listedBy ? null : <li className="flex flex-wrap items-center gap-2 rounded border border-line p-2">
          <span className="min-w-0 flex-1">
            <span className="font-semibold">{data.default.sellerName}</span> <Badge tone="ok">{t.staff.defaultSeller}</Badge>
            <span className="block text-sm text-ink-3">{rupees(data.default.price)} · {t.staff.stock} {data.default.stockQty}</span>
          </span>
          {pinBtn(data.default.sellerId, true)}
        </li>}
        {data.offers.map((o) => (
          <li key={o.id} className="grid gap-2 rounded border border-line p-2">
            <span className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{nm(o.seller)}</span>{' '}
                <Badge tone={o.status === 'APPROVED' ? 'ok' : o.status === 'PENDING' ? 'warn' : 'muted'}>{t.staff.offerStatus[o.status]}</Badge>
                <span className="block text-sm text-ink-3">
                  {livePacks.length ? `${packName(o.variantId)} · ` : ''}{rupees(o.price)} · {t.staff.stock} {o.stockQty} · {o.codEnabled ? 'COD' : t.staff.off}
                  {o.reason ? ` · ${o.reason}` : ''}
                </span>
              </span>
              {pinBtn(o.seller.id, o.status === 'APPROVED')}
            </span>
            {o.status !== 'REMOVED' ? (
              <span className="flex flex-wrap gap-2">
                {o.status === 'PENDING' || o.status === 'REJECTED' ? (
                  <button type="button" disabled={a.busy !== null} onClick={() => void a.run(`o${o.id}`, () => call(`/admin/offers/${o.id}/approve`, { method: 'POST', body: {} }), t.staff.saved)} className={buttonClass('primary', 'sm')}>{t.staff.approve}</button>
                ) : null}
                {o.status === 'PENDING' ? (
                  <button type="button" disabled={a.busy !== null} onClick={() => setAsk({ id: o.id, action: 'reject' })} className={buttonClass('secondary', 'sm')}>{t.staff.reject}</button>
                ) : null}
                <button type="button" disabled={a.busy !== null} onClick={() => setAsk({ id: o.id, action: 'remove' })} className={buttonClass('secondary', 'sm')}>{t.staff.remove}</button>
                <NumEdit key={`q${o.stockQty}`} now={String(o.stockQty)} onSave={(v) => void a.run(`st${o.id}`, () => call(`/admin/offers/${o.id}`, { method: 'PATCH', body: { stockQty: Number(v) } }), t.staff.saved)} label={t.staff.setStock} />
                <NumEdit key={`p${o.price}`} money now={o.price} onSave={(v) => void a.run(`pr${o.id}`, () => call(`/admin/offers/${o.id}`, { method: 'PATCH', body: { price: v } }), t.staff.saved)} label={t.staff.setPrice} />
              </span>
            ) : null}
            {ask?.id === o.id ? (
              <form
                role="alertdialog"
                aria-label={t.staff.reasonPrompt}
                className="grid gap-2 rounded bg-au-50 p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const r = reason.trim();
                  if (!r) return;
                  void a.run(`r${o.id}`, () => call(`/admin/offers/${o.id}/${ask.action}`, { method: 'POST', body: { reason: r } }), t.staff.saved).then((ok) => {
                    if (ok) {
                      setAsk(null);
                      setReason('');
                    }
                  });
                }}
              >
                <label className="grid gap-1 text-base">{t.staff.reasonPrompt}<input autoFocus required maxLength={300} className={field} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
                <span className="flex gap-2">
                  <button type="submit" disabled={!reason.trim() || a.busy !== null} className={buttonClass('primary', 'sm')}>{t.common.confirm}</button>
                  <button type="button" onClick={() => setAsk(null)} className={buttonClass('secondary', 'sm')}>{t.common.cancel}</button>
                </span>
              </form>
            ) : null}
          </li>
        ))}
      </ul>

      {others.length ? (
        <button type="button" onClick={() => setAdding((v) => !v)} className={buttonClass('secondary', 'sm')}>{t.staff.addOffer}</button>
      ) : null}
      {adding ? (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run('add', () => call(`/admin/products/${data.product.id}/offers`, { method: 'POST', body: { sellerId: Number(f.sellerId), variantId: f.variantId ? Number(f.variantId) : null, price: f.price.trim(), stockQty: Number(f.stockQty || 0), codEnabled: f.codEnabled, videoUrl: nul(f.videoUrl) } }), t.staff.saved).then((r) => {
              if (r) {
                setAdding(false);
                setF({ sellerId: '', variantId: '', price: '', stockQty: '', codEnabled: true, videoUrl: '' });
              }
            });
          }}
        >
          <label className="grid gap-1 text-base">{t.staff.chooseSeller}
            <select required className={field} value={f.sellerId} onChange={(e) => setF({ ...f, sellerId: e.target.value })}>
              <option value="">—</option>
              {others.map((s) => <option key={s.id} value={s.id}>{nm(s)}</option>)}
            </select>
          </label>
          {livePacks.length ? (
            <label className="grid gap-1 text-base">{t.staff.packs}
              <select className={field} value={f.variantId} onChange={(e) => setF({ ...f, variantId: e.target.value })}>
                <option value="">{packName(null)} ({t.staff.basePack})</option>
                {livePacks.map((v) => <option key={v.id} value={v.id}>{packName(v.id)}</option>)}
              </select>
            </label>
          ) : null}
          <label className="grid gap-1 text-base">{t.staff.price} (₹)<input required inputMode="decimal" pattern="\d{1,7}(\.\d{1,2})?" className={field} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
          <label className="grid gap-1 text-base">{t.staff.stock}<input required inputMode="numeric" pattern="\d{1,6}" className={field} value={f.stockQty} onChange={(e) => setF({ ...f, stockQty: e.target.value })} /></label>
          <label className="flex min-h-12 items-center gap-2 text-base"><input type="checkbox" className="size-5" checked={f.codEnabled} onChange={(e) => setF({ ...f, codEnabled: e.target.checked })} />{t.staff.codAllowed}</label>
          <label className="grid gap-1 text-base">{t.staff.videoLink}<input inputMode="url" className={field} value={f.videoUrl} onChange={(e) => setF({ ...f, videoUrl: e.target.value })} /></label>
          <button type="submit" disabled={a.busy !== null} className={buttonClass('primary', 'md')}>{t.common.save}</button>
        </form>
      ) : null}
    </section>
  );
}

function NumEdit({ now, onSave, label, money = false }: { now: string; onSave: (v: string) => void; label: string; money?: boolean }): React.ReactNode {
  const [v, setV] = useState(now);
  return (
    <span className="flex items-center gap-1">
      <input aria-label={label} inputMode={money ? 'decimal' : 'numeric'} className={`h-10 rounded border border-line px-2 text-body ${money ? 'w-24' : 'w-20'}`} value={v} onChange={(e) => setV(money ? e.target.value.replace(/[^\d.]/g, '').slice(0, 10) : e.target.value.replace(/\D/g, '').slice(0, 6))} />
      <button type="button" disabled={v === now || !(money ? /^\d{1,7}(\.\d{1,2})?$/.test(v) && Number(v) > 0 : v !== '')} onClick={() => onSave(v)} className={buttonClass('secondary', 'sm')}>{label}</button>
    </span>
  );
}
