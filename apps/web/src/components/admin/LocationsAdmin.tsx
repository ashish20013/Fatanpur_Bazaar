'use client';

import { useCallback, useEffect, useState } from 'react';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { MapPicker } from '../MapPicker';
import { LiveMap } from '../map/LiveMap';
import { Badge, buttonClass } from '../ui';
import { Icon } from '../icons';

interface Store {
  lat: string;
  lng: string;
  source: string | null;
  confirmedAt: string | null;
}
interface ReviewPin {
  id: number;
  lat: string;
  lng: string;
  pinSource: string | null;
  zoneId: number | null;
  line1: string;
  landmark: string | null;
  villageName: string | null;
  villageNameHi: string | null;
}
interface Approach {
  id: number;
  ownerType: 'ADDRESS' | 'STORE';
  ownerId: number;
  lat: string;
  lng: string;
  status: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  source: string;
  note: string | null;
  pinLat: string | null;
  pinLng: string | null;
  addressLine: string | null;
  villageName: string | null;
}
type MapFor = { kind: 'STORE' } | { kind: 'APPROACH'; addressId: number; start: { lat: number; lng: number } } | null;

const gmaps = (lat: string, lng: string): string => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/**
 * A52 / §11.12 — admin location tools. Coordinates are shown and linked exactly as the API sends them
 * (DB strings, §11.7). A customer's pin is never edited here: corrections go in as approach points.
 */
export function LocationsAdmin({ lang, map }: { lang: Lang; map: { tileUrl: string; attribution: string } }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const [store, setStore] = useState<Store | null>(null);
  const [pins, setPins] = useState<ReviewPin[] | null>(null);
  const [aps, setAps] = useState<Approach[] | null>(null);
  const [mapFor, setMapFor] = useState<MapFor>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, p, a] = await Promise.all([call<Store>('/admin/store-location'), call<ReviewPin[]>('/admin/locations/review'), call<Approach[]>('/admin/approach-points')]);
      setStore(s);
      setPins(p);
      setAps(a);
    } catch (e) {
      setErr(errText(e, lang));
    }
  }, [lang]);
  useEffect(() => void load(), [load]);

  async function run(fn: () => Promise<unknown>, done: string): Promise<void> {
    setErr(null);
    setOk(null);
    try {
      await fn();
      setOk(done);
      await load();
    } catch (e) {
      setErr(errText(e, lang));
    }
  }

  const start = mapFor?.kind === 'APPROACH' ? mapFor.start : store ? { lat: Number(store.lat), lng: Number(store.lng) } : { lat: 25.742, lng: 81.954 };
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold">{t.staff.locations}</h1>
        <p className="text-base text-ink-2">{t.staff.locationsHelp}</p>
      </div>
      {err ? <p role="alert" className="rounded-lg bg-[#fdf3f2] px-3 py-2 text-base font-semibold text-danger">{err}</p> : null}
      {ok ? <p role="status" className="rounded-lg bg-em-50 px-3 py-2 text-base font-semibold text-ok">{ok}</p> : null}

      <section className="fb-card space-y-3 p-4">
        <h2 className="text-lg font-semibold">{t.staff.storePin}</h2>
        <p className="text-base text-ink-2">{t.staff.storePinHelp}</p>
        {store ? (
          <>
            <LiveMap lang={lang} markers={[{ lat: store.lat, lng: store.lng, kind: 'pickup', label: t.staff.storePin }]} map={map} label={t.staff.storePin} height={180} />
            <p className="break-all font-mono text-sm text-ink-2">
              {store.lat}, {store.lng}
            </p>
            <p>{store.confirmedAt ? <Badge tone="ok">{t.staff.pinConfirmed(store.confirmedAt)}</Badge> : <Badge tone="warn">{t.staff.pinNotConfirmed}</Badge>}</p>
            <button type="button" onClick={() => setMapFor({ kind: 'STORE' })} className={buttonClass('secondary', 'md')}>
              <Icon name="map-2" size={18} /> {t.staff.changeOnMap}
            </button>
          </>
        ) : null}
      </section>

      <section className="fb-card space-y-3 p-4">
        <h2 className="text-lg font-semibold">{t.staff.pinsToReview}</h2>
        <p className="text-base text-ink-2">{t.staff.pinsHelp}</p>
        {pins && pins.length === 0 ? <p className="text-base text-ink-3">{t.staff.noneToReview}</p> : null}
        <ul className="space-y-2">
          {pins?.map((p) => (
            <li key={p.id} className="rounded-xl border border-line p-3">
              <p className="text-body font-semibold">
                {(lang === 'hi' ? p.villageNameHi : p.villageName) ?? p.villageName ?? '—'} · {p.line1}
              </p>
              <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
                <Badge tone="warn">{p.pinSource ?? 'OLD'}</Badge>
                {p.zoneId === null ? <Badge tone="danger">ZONE ✕</Badge> : null}
                <a href={gmaps(p.lat, p.lng)} target="_blank" rel="noopener noreferrer" className="break-all font-mono">
                  {p.lat}, {p.lng}
                </a>
              </p>
              <button type="button" onClick={() => setMapFor({ kind: 'APPROACH', addressId: p.id, start: { lat: Number(p.lat), lng: Number(p.lng) } })} className={`${buttonClass('ghost', 'sm')} mt-1`}>
                <Icon name="plus" size={16} /> {t.staff.addApproach}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="fb-card space-y-3 p-4">
        <h2 className="text-lg font-semibold">{t.staff.approachPoints}</h2>
        <p className="text-base text-ink-2">{t.staff.approachHelp}</p>
        {aps && aps.length === 0 ? <p className="text-base text-ink-3">{t.staff.noneToReview}</p> : null}
        <ul className="space-y-2">
          {aps?.map((a) => (
            <li key={a.id} className="rounded-xl border border-line p-3">
              <p className="flex flex-wrap items-center gap-2 text-body font-semibold">
                <Badge tone={a.status === 'VERIFIED' ? 'ok' : a.status === 'REJECTED' ? 'danger' : 'warn'}>{a.status}</Badge>
                {a.villageName ?? (a.ownerType === 'STORE' ? t.staff.storePin : '—')} {a.addressLine ? `· ${a.addressLine}` : ''}
              </p>
              {a.note ? <p className="text-sm text-ink-2">{a.note}</p> : null}
              <p className="space-x-3 text-sm">
                {a.pinLat && a.pinLng ? (
                  <a href={gmaps(a.pinLat, a.pinLng)} target="_blank" rel="noopener noreferrer">
                    {t.staff.pinLabel}
                  </a>
                ) : null}
                <a href={gmaps(a.lat, a.lng)} target="_blank" rel="noopener noreferrer">
                  {t.staff.approachLabel}
                </a>
              </p>
              {a.status === 'UNVERIFIED' ? (
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => void run(() => call(`/admin/approach-points/${a.id}`, { method: 'PATCH', body: { status: 'VERIFIED' } }), t.staff.apVerify)} className={buttonClass('primary', 'sm')}>
                    {t.staff.apVerify}
                  </button>
                  <button type="button" onClick={() => void run(() => call(`/admin/approach-points/${a.id}`, { method: 'PATCH', body: { status: 'REJECTED' } }), t.staff.apReject)} className={buttonClass('ghost', 'sm')}>
                    {t.staff.apReject}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <MapPicker
        lang={lang}
        open={mapFor !== null}
        onClose={() => setMapFor(null)}
        start={start}
        tileUrl={map.tileUrl}
        attribution={map.attribution}
        note={mapFor?.kind === 'STORE' ? t.staff.storePinHelp : t.staff.approachHelp}
        onPick={(p) => {
          const target = mapFor;
          setMapFor(null);
          if (!target) return;
          if (target.kind === 'STORE') void run(() => call('/admin/store-location', { method: 'PUT', body: { lat: p.lat, lng: p.lng } }), t.staff.storePin);
          else void run(() => call('/admin/approach-points', { method: 'POST', body: { ownerType: 'ADDRESS', ownerId: target.addressId, lat: p.lat, lng: p.lng } }), t.staff.addApproach);
        }}
      />
    </div>
  );
}
