'use client';

import { useState } from 'react';
import type { AddressView } from '@fb/shared-types';
import Link from 'next/link';
import { errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { upload } from '../admin/admin-client';
import { buttonClass } from '../ui';

/** One photo (or PDF) of the prescription; the server keeps it privately and gives back its number. */
export function RxPhoto({ lang, value, onChange, path = '/med/rx' }: { lang: Lang; value: number | null; onChange: (id: number | null) => void; path?: '/med/rx' | '/care/rx' }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function pick(f: File): Promise<void> {
    setErr(null);
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(f.type) || f.size > 5 * 1024 * 1024) return setErr(m.rxTypes);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      onChange((await upload<{ rxId: number }>(path, fd)).rxId);
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <p className="text-base font-semibold">{m.rxTitle}</p>
      {value ? <p role="status" className="text-base font-semibold text-em-700">✓ {m.rxOk}</p> : null}
      <label className={`${buttonClass('secondary', 'md', true)} cursor-pointer`}>
        {busy ? '…' : value ? m.rxAgain : m.rxPick}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void pick(f);
          }}
        />
      </label>
      <p className="text-sm text-ink-3">{m.rxTypes}</p>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
    </div>
  );
}

/** His saved places; the default one is already chosen. */
export function AddressPick({ lang, addresses, value, onChange, label }: { label?: string; lang: Lang; addresses: AddressView[]; value: number | null; onChange: (id: number) => void }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m;
  return (
    <fieldset className="space-y-2 text-base">
      <legend className="font-semibold">{label ?? m.where}</legend>
      {addresses.length ? (
        addresses.map((a) => (
          <label key={a.id} className={`flex min-h-12 items-center gap-3 rounded border px-3 py-2 ${value === a.id ? 'border-em-700 bg-em-50' : 'border-line-2 bg-card'}`}>
            <input type="radio" name="med-addr" className="h-5 w-5 shrink-0" checked={value === a.id} onChange={() => onChange(a.id)} />
            <span className="min-w-0">
              <b>{a.receiverName}</b>
              <span className="block text-ink-2">{[a.line1, a.landmark, (lang === 'hi' ? a.villageNameHi : null) ?? a.villageName ?? a.areaText].filter(Boolean).join(', ')}</span>
            </span>
          </label>
        ))
      ) : (
        <p>{m.noAddress}</p>
      )}
      <Link href="/mera/addresses" className="inline-flex min-h-11 items-center font-semibold text-em-700">
        {m.addAddress}
      </Link>
    </fieldset>
  );
}
export const defaultAddress = (list: AddressView[]): number | null => (list.find((a) => a.isDefault) ?? list[0])?.id ?? null;
