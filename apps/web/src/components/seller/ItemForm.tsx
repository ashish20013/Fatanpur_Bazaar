'use client';

import { useEffect, useRef, useState } from 'react';
import { ITEM_UNITS, type ListingCategory } from '@fb/shared-types';
import { youtubeId } from '@fb/shared-types/dist/how-videos';
import { listingWords } from '@fb/shared-types/dist/listing-words';
import { call, errText } from '@/lib/client';
import { checkImageFile } from '@/lib/image-check';
import type { Lang } from '@/lib/i18n';
import { sendPhoto, sendVideo } from '../service/PhotoPick';
import { buttonClass } from '../ui';

export interface ItemDraft {
  productId: number;
  categoryId: number;
  name: string;
  nameHi: string;
  description: string;
  unit: string;
  unitValue: string;
  price: string;
  stock: string;
  cod: boolean;
}
type Form = Omit<ItemDraft, 'productId' | 'categoryId'> & { categoryId: number | null };

const EMPTY: Form = { categoryId: null, name: '', nameHi: '', description: '', unit: 'piece', unitValue: '1', price: '', stock: '', cod: true };
const MONEY = /^\d{1,7}(\.\d{1,2})?$/;
const field = 'mt-1 h-12 w-full rounded-lg border border-line bg-white px-3 text-base';

/**
 * C311 — a shop's own new item: one of our live categories, name, price, stock, photo and a YouTube link. The item goes
 * first, its photo and video follow under the offer's id; if one of those fails, the item stays and the list asks for it.
 */
export function ItemForm({ lang, draft, onDone, onClose }: { lang: Lang; draft: ItemDraft | null; onDone: (said: string) => void; onClose: () => void }): React.ReactNode {
  const w = listingWords[lang];
  const [cats, setCats] = useState<ListingCategory[]>([]);
  const [f, setF] = useState<Form>(draft ?? EMPTY);
  const [photo, setPhoto] = useState<File | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [video, setVideo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void call<{ categories: ListingCategory[]; preferred: number | null }>('/seller/categories').then(
      (r) => {
        setCats(r.categories);
        const first = r.categories.some((c) => c.id === r.preferred) ? r.preferred : null;
        setF((x) => (x.categoryId === null ? { ...x, categoryId: first } : x));
      },
      (e: unknown) => setErr(errText(e, lang)),
    );
  }, [lang]);
  useEffect(() => {
    if (!photo) return setShown(null);
    const url = URL.createObjectURL(photo);
    setShown(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const label = (c: ListingCategory): string => (lang === 'hi' ? (c.nameHi ?? c.name) : c.name);
  const tops = cats.filter((c) => c.parentId === null || !cats.some((p) => p.id === c.parentId));
  const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

  async function send(): Promise<void> {
    const unitValue = Number(f.unitValue);
    const name = f.name.trim() || f.nameHi.trim(); // most people here write Hindi only
    if (!f.categoryId || name.length < 2 || !MONEY.test(f.price) || Number(f.price) <= 0 || !/^\d{1,5}$/.test(f.stock) || !(unitValue > 0)) return setErr(w.fill);
    if (!draft && !photo) return setErr(w.photoNeed);
    if (video && !youtubeId(video)) return setErr(w.videoBad);
    setBusy(true);
    setErr(null);
    try {
      const body = { categoryId: f.categoryId, name, nameHi: f.nameHi.trim() || null, description: f.description.trim() || null, unit: f.unit, unitValue, price: f.price, stockQty: Number(f.stock), codEnabled: f.cod };
      const { offerId } = draft
        ? await call<{ offerId: number }>(`/seller/items/${draft.productId}`, { method: 'PUT', body })
        : await call<{ offerId: number }>('/seller/items', { method: 'POST', body });
      let said = w.sent;
      try {
        if (photo) await sendPhoto(lang, 'OFFER', offerId, photo);
        if (video) await sendVideo('OFFER', offerId, video).catch((e: unknown) => void (said = w.sentNoVideo(errText(e, lang))));
      } catch (e) {
        said = w.sentNoPhoto(why(e));
      }
      onDone(said);
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="fb-card space-y-3 p-4"
      aria-label={draft ? w.editTitle : w.newTitle}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <h2 className="text-lg font-bold">{draft ? w.editTitle : w.newTitle}</h2>
      <p className="text-base text-ink-2">{w.newLead}</p>
      <label className="block text-sm">
        {w.category}
        <select className={field} value={f.categoryId ?? ''} onChange={(e) => setF({ ...f, categoryId: Number(e.target.value) || null })}>
          <option value="">{w.categoryPick}</option>
          {tops.map((c) => {
            const under = cats.filter((x) => x.parentId === c.id);
            return under.length ? (
              <optgroup key={c.id} label={label(c)}>
                <option value={c.id}>{label(c)}</option>
                {under.map((x) => (
                  <option key={x.id} value={x.id}>{label(x)}</option>
                ))}
              </optgroup>
            ) : (
              <option key={c.id} value={c.id}>{label(c)}</option>
            );
          })}
        </select>
      </label>
      <p className="text-sm text-ink-3">{w.categoryNone}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          {w.nameHi}
          <input className={field} value={f.nameHi} maxLength={150} onChange={(e) => setF({ ...f, nameHi: e.target.value })} />
        </label>
        <label className="block text-sm">
          {w.name}
          <input className={field} value={f.name} maxLength={150} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="block text-sm">
          {w.size}
          <input className={`${field} tabular-nums`} inputMode="decimal" value={f.unitValue} maxLength={8} onChange={(e) => setF({ ...f, unitValue: e.target.value.replace(/[^\d.]/g, '') })} />
        </label>
        <label className="block text-sm">
          {w.unit}
          <select className={field} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>
            {ITEM_UNITS.map((u) => (
              <option key={u} value={u}>{w.units[u]}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          {w.price}
          <input className={`${field} tabular-nums`} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/[^\d.]/g, '') })} />
        </label>
        <label className="block text-sm">
          {w.stock}
          <input className={`${field} tabular-nums`} inputMode="numeric" value={f.stock} maxLength={5} onChange={(e) => setF({ ...f, stock: e.target.value.replace(/\D/g, '') })} />
        </label>
      </div>
      <label className="block text-sm">
        {w.details}
        <textarea className={`${field} !h-auto py-2`} rows={2} value={f.description} maxLength={2000} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </label>
      {/* a correction keeps its photo; that and the video are changed on the item in the list */}
      {draft ? null : (
        <>
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- a file still on his phone */}
            {shown ? <img src={shown} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" /> : null}
            <div className="space-y-1">
              <p className="text-sm">{w.photo}</p>
              <button type="button" onClick={() => file.current?.click()} className={buttonClass('secondary', 'md')}>{photo ? w.photoChange : w.photoPick}</button>
            </div>
            <input
              ref={file}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-label={w.photo}
              onChange={(e) => {
                const x = e.target.files?.[0];
                e.target.value = '';
                if (x) void checkImageFile('services', x).then((bad) => (bad ? setErr(bad) : (setErr(null), setPhoto(x))));
              }}
            />
          </div>
          <label className="block text-sm">
            {w.video}
            <input type="url" inputMode="url" className={field} value={video} maxLength={300} placeholder="https://youtu.be/…" onChange={(e) => setVideo(e.target.value.trim())} />
          </label>
          <p className="text-sm text-ink-3">{w.videoHint}</p>
        </>
      )}
      <label className="flex min-h-12 items-center gap-2 text-base">
        <input type="checkbox" className="h-5 w-5" checked={f.cod} onChange={(e) => setF({ ...f, cod: e.target.checked })} />
        {w.cod}
      </label>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={buttonClass('primary', 'md')}>{busy ? w.sending : w.send}</button>
        <button type="button" disabled={busy} onClick={onClose} className={buttonClass('ghost', 'md')}>{w.cancel}</button>
      </div>
    </form>
  );
}
