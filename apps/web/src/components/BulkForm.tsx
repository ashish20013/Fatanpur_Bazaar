'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { chosen, type AddressView, type BulkOccasion, type BulkView, type ListRow } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { bulk as nsBulk } from '@/lib/i18n/ns/bulk';
import { AddressForm, type AddressDefaults } from './AddressForm';
import { ListShop } from './ListShop';
import type { PhotoMode } from './PhotoList';
import { buttonClass } from './ui';

const KEY = 'fb_bulk';
type Draft = { rows: ListRow[] | null; details: boolean; occasion: BulkOccasion | null; date: string; people: string; note: string };
const EMPTY: Draft = { rows: null, details: false, occasion: null, date: '', people: '', note: '' };
const OCCASIONS: BulkOccasion[] = ['WEDDING', 'PUJA', 'PARTY', 'OTHER'];

/** v2 P11d (C169, A47) — list → check → when and where → send. The draft survives the trip to the login page (this tab only). */
export function BulkForm({ lang, signedIn, addresses, defaults, voiceOn, guideOn, minDate, photo }: { lang: Lang; signedIn: boolean; addresses: AddressView[]; defaults: AddressDefaults; voiceOn: boolean; guideOn: boolean; minDate: string; photo: PhotoMode | null }): React.ReactNode {
  const t = pickNs(lang, { b: nsBulk }).b;
  const router = useRouter();
  const [d, setD] = useState<Draft>(EMPTY);
  const [ready, setReady] = useState(false);
  const [list, setList] = useState(addresses);
  const [addressId, setAddressId] = useState<number | null>(addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    try {
      const s = sessionStorage.getItem(KEY);
      if (s) setD({ ...EMPTY, ...(JSON.parse(s) as Draft) });
    } catch {
      // no storage: the form simply starts empty
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(d));
    } catch {
      // see above
    }
  }, [d, ready]);
  const set = (p: Partial<Draft>): void => setD((x) => ({ ...x, ...p }));

  if (!ready) return null;
  if (!d.details || !d.rows)
    return <ListShop key="list" lang={lang} voiceOn={voiceOn} guideOn={guideOn} photo={photo} bulk={{ rows: d.rows, onRows: (rows) => set({ rows }), onNext: () => set({ details: true }) }} />;

  const rows = d.rows;
  const sum = chosen(rows);
  const others = rows.filter((r) => !r.options.length && !r.skip);
  const ok = d.occasion !== null && d.date >= minDate && addressId !== null;
  const send = async (): Promise<void> => {
    if (!signedIn) return router.push('/login?next=/bada-order');
    setBusy(true);
    setErr(null);
    try {
      const v = await call<BulkView>('/bulk-requests', {
        method: 'POST',
        body: {
          occasion: d.occasion,
          needDate: d.date,
          people: Number(d.people) > 0 ? Number(d.people) : undefined,
          addressId,
          note: d.note.trim() || undefined,
          items: sum.items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity })),
          others: others.map((r) => ({ name: r.asked.slice(0, 160), quantity: 1 })),
        },
      });
      setReady(false); // stop saving the draft
      sessionStorage.removeItem(KEY);
      router.push(`/mera/bada-order/${v.number}`);
    } catch (e) {
      setErr(errText(e, lang));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{t.details}</h2>
        <button type="button" className={buttonClass('ghost', 'md')} onClick={() => set({ details: false })}>
          {t.back}
        </button>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-base font-semibold">{t.occasion}</legend>
        <div className="flex flex-wrap gap-2">
          {OCCASIONS.map((o) => (
            <button key={o} type="button" aria-pressed={d.occasion === o} onClick={() => set({ occasion: o })} className={`min-h-12 rounded-xl border px-4 text-base ${d.occasion === o ? 'border-em-600 bg-em-50 font-semibold ring-1 ring-em-600' : 'border-line-2 bg-card'}`}>
              {t.occasions[o]}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block text-base font-semibold">
        {t.date}
        <input type="date" min={minDate} value={d.date} onChange={(e) => set({ date: e.target.value })} className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-lg font-normal" />
      </label>
      <label className="block text-base font-semibold">
        {t.people}
        <input inputMode="numeric" value={d.people} onChange={(e) => set({ people: e.target.value.replace(/\D/g, '').slice(0, 5) })} className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-lg font-normal" />
      </label>
      {signedIn ? (
        <fieldset className="space-y-2">
          <legend className="text-base font-semibold">{t.address}</legend>
          {adding || !list.length ? (
            <AddressForm
              lang={lang}
              defaults={defaults}
              onSaved={(a) => {
                setList([a, ...list.filter((x) => x.id !== a.id)]);
                setAddressId(a.id);
                setAdding(false);
              }}
              onCancel={list.length ? () => setAdding(false) : undefined}
            />
          ) : (
            <>
              {list.map((a) => (
                <label key={a.id} className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border p-3 ${addressId === a.id ? 'border-em-600 bg-em-50 ring-1 ring-em-600' : 'border-line-2'}`}>
                  <input type="radio" name="address" className="mt-1 h-5 w-5 accent-em-700" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                  <span className="min-w-0">
                    <span className="block text-body font-semibold">{a.receiverName}</span>
                    <span className="block text-base text-ink-2">{[a.line1, a.landmark, a.villageNameHi ?? a.villageName ?? a.areaText].filter(Boolean).join(', ')}</span>
                  </span>
                </label>
              ))}
              <button type="button" className={buttonClass('secondary', 'md')} onClick={() => setAdding(true)}>
                {t.addAddress}
              </button>
            </>
          )}
        </fieldset>
      ) : null}
      <label className="block text-base font-semibold">
        {t.note}
        <textarea rows={3} maxLength={500} value={d.note} onChange={(e) => set({ note: e.target.value })} className="mt-1 w-full rounded border border-line-2 bg-card p-3 text-lg font-normal" />
      </label>
      <p className="text-base text-ink-2">
        {sum.count + others.length} · {t.est} <b className="fb-price">₹{sum.total}</b> — {t.estNote}
      </p>
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      {signedIn && !ok ? <p className="text-base text-ink-2">{t.need}</p> : null}
      <button type="button" className={buttonClass('primary', 'lg', true)} disabled={busy || (signedIn && (!ok || adding))} onClick={() => void send()}>
        {signedIn ? t.send : t.sendLogin}
      </button>
    </div>
  );
}
