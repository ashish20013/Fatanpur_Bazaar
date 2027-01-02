'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { listingWords } from '@fb/shared-types/dist/listing-words';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { sellerItems } from '@/lib/i18n/ns/sellerItems';
import { PhotoPick } from '../service/PhotoPick';
import { buttonClass } from '../ui';
import { ItemForm, type ItemDraft } from './ItemForm';

type Hit = { id: number; name: string; nameHi: string | null; pack: string | null; categoryHi: string | null; packs: { id: number; label: string }[]; mine: { offerId: number; variantId: number | null; status: string }[] };
type Draft = { categoryId: number; description: string | null; brand: string | null; unit: string; unitValue: number };
type Offer = { id: number; productId: number; name: string; nameHi: string | null; packHi: string | null; price: string; stockQty: number; codEnabled: boolean; status: string; reason: string | null; image: string | null; category: string | null; categoryHi: string | null; draft: Draft | null };
type Req = { id: number; name: string; pack: string; price: string; status: string; reason: string | null };

const MONEY = /^\d{1,7}(\.\d{1,2})?$/;
const field = 'h-12 w-full rounded-lg border border-line bg-white px-3 text-base';

/**
 * v2 P9b (C153, A35) — "मेरा सामान": the shop lists its price/stock on catalog items, edits stock or price
 * (a price change goes back for approval). C311 — an item we do not have yet it puts up itself, in one of our categories.
 */
export function SellerItems({ lang, medical = false, care = false }: { lang: Lang; medical?: boolean; care?: boolean }): React.ReactNode {
  const t = pickNs(lang, { sellerItems }).sellerItems;
  const w = listingWords[lang];
  const [open, setOpen] = useState<ItemDraft | 'new' | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [pick, setPick] = useState<Hit | null>(null);
  const [form, setForm] = useState({ variantId: '', price: '', stock: '', cod: true });
  const [offers, setOffers] = useState<Offer[]>([]);
  const [edits, setEdits] = useState<Record<number, { price: string; stock: string }>>({});
  const [reqs, setReqs] = useState<Req[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    try {
      const [o, r] = await Promise.all([call<Offer[]>('/seller/offers'), call<Req[]>('/seller/product-requests')]);
      setOffers(o);
      setReqs(r);
    } catch (e) {
      setErr(errText(e, lang));
    }
  }, [lang]);
  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits(null);
      return;
    }
    const id = setTimeout(() => {
      void call<Hit[]>(`/seller/catalog?q=${encodeURIComponent(term)}`)
        .then(setHits)
        .catch((e: unknown) => setErr(errText(e, lang)));
    }, 300);
    return () => clearTimeout(id);
  }, [q, lang]);

  const run = async (key: string, fn: () => Promise<unknown>, msg: string): Promise<boolean> => {
    setBusy(key);
    setErr(null);
    setOk(null);
    try {
      await fn();
      setOk(msg);
      await reload();
      return true;
    } catch (e) {
      setErr(errText(e, lang));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submit = async (): Promise<void> => {
    if (!pick || !MONEY.test(form.price) || Number(form.price) <= 0 || !/^\d{1,6}$/.test(form.stock)) {
      setErr(t.bad);
      return;
    }
    const done = await run(
      'offer',
      () => call('/seller/offers', { method: 'POST', body: { productId: pick.id, variantId: form.variantId ? Number(form.variantId) : null, price: form.price, stockQty: Number(form.stock), codEnabled: form.cod } }),
      t.sent,
    );
    if (done) {
      setPick(null);
      setForm({ variantId: '', price: '', stock: '', cod: true });
      setQ('');
    }
  };

  const openDraft = (o: Offer): void => {
    const d = o.draft!;
    setErr(null);
    setOk(null);
    setOpen({ productId: o.productId, categoryId: d.categoryId, name: o.name, nameHi: o.nameHi ?? '', description: d.description ?? '', unit: d.unit, unitValue: String(d.unitValue), price: o.price, stock: String(o.stockQty), cod: o.codEnabled });
    window.scrollTo({ top: 0 });
  };

  const name = (n: string, h: string | null): string => (lang === 'hi' ? (h ?? n) : n);

  return (
    <div className="space-y-4">
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {ok ? <p role="status" className="fb-card bg-em-50 p-3 text-base text-em-700">{ok}</p> : null}

      {medical ? <Link href="/seller/dawa" className="fb-card block p-3 text-base font-semibold">{w.medHere} →</Link> : null}
      {care ? <Link href="/seller/jaanch" className="fb-card block p-3 text-base font-semibold">{w.careHere} →</Link> : null}
      {open ? (
        <ItemForm
          key={open === 'new' ? 'new' : open.productId}
          lang={lang}
          draft={open === 'new' ? null : open}
          onClose={() => setOpen(null)}
          onDone={(said) => {
            setOpen(null);
            setErr(null);
            setOk(said);
            void reload();
          }}
        />
      ) : (
        <button type="button" onClick={() => { setOk(null); setErr(null); setOpen('new'); }} className={buttonClass('primary', 'lg', true)}>
          + {w.newOpen}
        </button>
      )}

      <section className="fb-card space-y-3 p-4">
        <h2 className="text-lg font-bold">{w.orCatalog}</h2>
        <p className="text-base text-ink-2">{t.listLead}</p>
        {pick ? (
          <div className="space-y-2">
            <p className="text-base font-semibold">{name(pick.name, pick.nameHi)}</p>
            {pick.packs.length ? (
              <label className="block text-sm">
                {t.pack}
                <select className={`${field} mt-1`} value={form.variantId} onChange={(e) => setForm({ ...form, variantId: e.target.value })}>
                  <option value="">{pick.pack ?? t.basePack}</option>
                  {pick.packs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm">
                {t.price}
                <input className={`${field} mt-1 tabular-nums`} inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value.replace(/[^\d.]/g, '') })} />
              </label>
              <label className="block text-sm">
                {t.stock}
                <input className={`${field} mt-1 tabular-nums`} inputMode="numeric" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value.replace(/\D/g, '') })} />
              </label>
            </div>
            <label className="flex min-h-12 items-center gap-2 text-base">
              <input type="checkbox" className="h-5 w-5" checked={form.cod} onChange={(e) => setForm({ ...form, cod: e.target.checked })} />
              {t.cod}
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass('primary', 'md')} disabled={busy !== null} onClick={() => void submit()}>
                {t.submit}
              </button>
              <button type="button" className={buttonClass('ghost', 'md')} onClick={() => setPick(null)}>
                ←
              </button>
            </div>
          </div>
        ) : (
          <>
            <label className="block text-sm">
              {t.search}
              <input className={`${field} mt-1`} type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={60} />
            </label>
            {hits && hits.length === 0 ? <p className="text-base text-ink-2">{t.noHits}</p> : null}
            {hits?.length ? (
              <ul className="divide-y divide-line">
                {hits.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="block font-semibold">{name(h.name, h.nameHi)}</span>
                      <span className="text-sm text-ink-3">{[h.pack, h.categoryHi].filter(Boolean).join(' · ')}</span>
                    </span>
                    {h.mine.some((m) => m.variantId === null && m.status !== 'REMOVED' && m.status !== 'REJECTED') && !h.packs.length ? (
                      <span className="text-sm text-ink-3">{t.listed}</span>
                    ) : (
                      <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setPick(h)}>
                        {t.pick}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold">{t.mine}</h2>
        {offers.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">{t.none}</p> : null}
        {offers.map((o) => {
          const e = edits[o.id] ?? { price: o.price, stock: String(o.stockQty) };
          const changed = e.price !== o.price || e.stock !== String(o.stockQty);
          return (
            <div key={o.id} className="fb-card space-y-2 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold">
                  {name(o.name, o.nameHi)}
                  {o.packHi ? <span className="font-normal text-ink-3"> · {o.packHi}</span> : null}
                </p>
                <span className={`rounded-sm px-2 py-0.5 text-sm ${o.status === 'APPROVED' ? 'bg-em-50 text-em-700' : o.status === 'PENDING' ? 'bg-au-50 text-au-700' : 'bg-paper-2 text-ink-2'}`}>{t.status[o.status] ?? o.status}</span>
              </div>
              {o.category ? <p className="text-sm text-ink-3">{lang === 'hi' ? (o.categoryHi ?? o.category) : o.category}</p> : null}
              {o.reason ? <p className="text-sm text-danger">{o.reason}</p> : null}
              {o.status !== 'REMOVED' ? <PhotoPick lang={lang} subject="OFFER" id={o.id} name={name(o.name, o.nameHi)} now={o.image} /> : null}
              {o.status !== 'REMOVED' ? (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="block text-sm">
                    {t.price}
                    <input className={`${field} mt-1 !w-28 tabular-nums`} inputMode="decimal" value={e.price} onChange={(ev) => setEdits({ ...edits, [o.id]: { ...e, price: ev.target.value.replace(/[^\d.]/g, '') } })} />
                  </label>
                  <label className="block text-sm">
                    {t.stock}
                    <input className={`${field} mt-1 !w-24 tabular-nums`} inputMode="numeric" value={e.stock} onChange={(ev) => setEdits({ ...edits, [o.id]: { ...e, stock: ev.target.value.replace(/\D/g, '') } })} />
                  </label>
                  <button
                    type="button"
                    className={buttonClass('secondary', 'md')}
                    disabled={!changed || busy !== null || !MONEY.test(e.price) || e.stock === ''}
                    onClick={() =>
                      void run(
                        `e${o.id}`,
                        () => call(`/seller/offers/${o.id}`, { method: 'PATCH', body: { ...(e.price !== o.price ? { price: e.price } : {}), ...(e.stock !== String(o.stockQty) ? { stockQty: Number(e.stock) } : {}) } }),
                        t.saved,
                      ).then(() =>
                        setEdits((x) => {
                          const n = { ...x };
                          delete n[o.id];
                          return n;
                        }),
                      )
                    }
                  >
                    {t.save}
                  </button>
                  {o.draft ? (
                    <button type="button" disabled={busy !== null} onClick={() => openDraft(o)} className={buttonClass('secondary', 'md')}>{w.edit}</button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      if (window.confirm(w.removeSure(name(o.name, o.nameHi)))) void run(`r${o.id}`, () => call(`/seller/offers/${o.id}`, { method: 'DELETE' }), w.removed);
                    }}
                    className={`${buttonClass('ghost', 'md')} text-danger`}
                  >
                    {w.remove}
                  </button>
                </div>
              ) : null}
              {e.price !== o.price ? <p className="text-sm text-ink-3">{t.priceNote}</p> : null}
            </div>
          );
        })}
      </section>

      {/* asked for in the old way, before a shop could list by itself */}
      {reqs.length ? (
          <div className="fb-card space-y-1 p-4">
            <p className="font-semibold">{t.reqs}</p>
            <ul className="space-y-1">
              {reqs.map((r) => (
                <li key={r.id} className="text-base">
                  {r.name} · {r.pack} · ₹{r.price} — <span className="text-ink-2">{t.reqStatus[r.status] ?? r.status}</span>
                  {r.reason ? <span className="block text-sm text-danger">{r.reason}</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
    </div>
  );
}
