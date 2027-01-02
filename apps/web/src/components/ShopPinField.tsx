'use client';

import { useState } from 'react';
import { acquireFix, registerFix } from '@/lib/gps';
import { BRAND } from '@/lib/env';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { loc as nsLoc } from '@/lib/i18n/ns/loc';
import { shopKyc as nsShopKyc } from '@/lib/i18n/ns/shopKyc';
import { MapPicker } from './MapPicker';
import { buttonClass } from './ui';

export type ShopPin = { lat: number; lng: number; deviceFixId: number | null; gps: boolean };

/**
 * v2 P7c (§11.3, §11.4, §11.6) — the shop's pickup pin. GPS is only a suggestion (≤ 500 m, else ignored); the
 * shopkeeper confirms on the map ("यही सही जगह है"). The server decides the source again on save.
 */
export function ShopPinField({ lang, value, onChange, start }: { lang: Lang; value: ShopPin | null; onChange: (p: ShopPin) => void; start?: { lat: number; lng: number } | null }): React.ReactNode {
  const t = pickNs(lang, { loc: nsLoc, shopKyc: nsShopKyc });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<{ lat: number; lng: number; fixId: number | null } | null>(null);

  async function begin(): Promise<void> {
    setBusy(true);
    setNote(null);
    const r = await acquireFix({ readings: 3, timeoutMs: 15_000, maxAgeMs: 120_000, thresholdM: 500 });
    setBusy(false);
    if (r.ok) {
      const fixId = await registerFix(r.fix, 'STORE');
      setSuggest({ lat: r.fix.lat, lng: r.fix.lng, fixId });
      setNote(t.loc.gpsSuggest(r.fix.accuracyM));
    } else {
      setSuggest(null);
      setNote(r.reason === 'TOO_INACCURATE' && r.accuracyM !== null ? t.loc.weak(r.accuracyM) : t.loc.denied);
    }
    setOpen(true);
  }

  return (
    <div className="space-y-2">
      <p className="text-base font-semibold">{t.shopKyc.pinTitle}</p>
      <p className="text-sm text-ink-3">{t.shopKyc.pinHelp}</p>
      {value ? <p className="text-base font-semibold text-em-700">{value.gps ? t.shopKyc.pinDoneGps : t.shopKyc.pinDoneMap}</p> : null}
      <button type="button" disabled={busy} onClick={() => void begin()} className={buttonClass(value ? 'secondary' : 'primary', 'md')}>
        {busy ? '…' : value ? t.shopKyc.pinChange : t.shopKyc.pinGet}
      </button>
      <MapPicker
        lang={lang}
        open={open}
        onClose={() => setOpen(false)}
        start={suggest ?? value ?? start ?? { lat: BRAND.lat, lng: BRAND.lng }}
        note={note}
        onPick={(p) => {
          const gps = suggest !== null && !p.moved;
          onChange({ lat: p.lat, lng: p.lng, deviceFixId: suggest?.fixId ?? null, gps });
          setSuggest(null);
          setOpen(false);
        }}
      />
    </div>
  );
}
