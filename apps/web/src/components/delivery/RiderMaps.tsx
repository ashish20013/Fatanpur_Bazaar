'use client';

import { useState } from 'react';
import type { RiderMaps as Maps } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { useMyPlace } from '@/lib/my-place';
import { buttonClass } from '../ui';
import { Icon } from '../icons';
import { LiveMap, type MapMarker } from '../map/LiveMap';

const km = (m: number): string => (m / 1000).toFixed(1);
const nav = (p: { lat: string; lng: string }): string => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;

/**
 * v2 P5b — the rider's two maps (MASTER §8): pickup pin(s) and the customer's exact pin + approach point.
 * Loaded only when the rider opens them (nothing extra on the rider page until then).
 */
export function RiderMaps({ lang, assignmentId, map }: { lang: Lang; assignmentId: number; map?: { tileUrl: string; attribution: string } }): React.ReactNode {
  const t = pickNs(lang, { staff: nsStaff });
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Maps | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const toggle = async (): Promise<void> => {
    if (open) return setOpen(false);
    setOpen(true);
    if (data) return;
    setErr(null);
    try {
      setData(await call<Maps>(`/delivery/assignments/${assignmentId}/maps`));
    } catch (e) {
      setErr(errText(e, lang));
    }
  };

  const here = useMyPlace(open);
  const me: MapMarker[] = here ? [{ ...here, kind: 'rider', label: t.staff.mapMe }] : [];
  const target = data?.approach?.status === 'VERIFIED' ? data.approach : data?.drop ?? null;
  const dropMarkers: MapMarker[] = [];
  if (data?.drop) dropMarkers.push({ lat: data.drop.lat, lng: data.drop.lng, kind: 'pin', label: t.staff.mapPin });
  if (data?.approach) dropMarkers.push({ lat: data.approach.lat, lng: data.approach.lng, kind: 'approach', label: t.staff.mapApproach });
  const r = data?.route ?? null;

  return (
    <div className="w-full">
      <button type="button" onClick={() => void toggle()} aria-expanded={open} className={buttonClass('secondary', 'sm')}>
        <Icon name="map-pin" size={16} className="mr-1 inline" /> {open ? t.staff.mapsClose : t.staff.mapsOpen}
      </button>
      {open ? (
        <div className="mt-3 space-y-4">
          {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
          {!data && !err ? <p className="text-base text-ink-3">{t.staff.mapLoading}</p> : null}
          {data ? (
            <>
              <section className="space-y-2">
                <h3 className="text-base font-bold text-ink">{t.staff.mapPickup}</h3>
                {data.pickups.length ? (
                  <LiveMap lang={lang} markers={[...data.pickups.map((p) => ({ lat: p.lat, lng: p.lng, kind: 'pickup' as const, label: p.name })), ...me]} map={map} label={t.staff.mapPickup} height={220} />
                ) : null}
                <ul className="space-y-1 text-base">
                  {data.pickups.map((p) => (
                    <li key={`${p.lat},${p.lng}`} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{p.name}{p.address ? <span className="font-normal text-ink-2"> · {p.address}</span> : null}</span>
                      <a href={nav(p)} target="_blank" rel="noopener noreferrer" className="text-em-700 underline">{t.staff.mapNavTo}</a>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-ink">{t.staff.mapDrop}</h3>
                {data.drop ? (
                  <LiveMap lang={lang} markers={[...dropMarkers, ...me]} line={r?.line} straight={r?.kind !== 'ROAD'} map={map} label={t.staff.mapDrop} height={260} />
                ) : (
                  <p className="rounded bg-a-100 px-3 py-2 text-base text-a-700">{t.staff.mapNoPin}</p>
                )}
                {r ? (
                  r.kind === 'ROAD' && r.roadM !== null && r.durationS !== null ? (
                    <p className="text-base font-semibold text-em-800">{t.staff.mapRoad(km(r.roadM), Math.max(1, Math.round(r.durationS / 60)))}</p>
                  ) : (
                    <p className="text-base"><span className="font-semibold text-ink">{t.staff.mapStraight}</span> · {t.staff.mapStraightKm(km(r.straightM))}</p>
                  )
                ) : null}
                <ul className="space-y-0.5 text-sm text-ink-2">
                  <li>{t.staff.mapPin}</li>
                  {data.approach ? <li>{data.approach.status === 'VERIFIED' ? t.staff.mapApproach : t.staff.mapApproachUnverified}</li> : null}
                </ul>
                {data.drop?.address ? <p className="text-base">{data.drop.address}{data.drop.village && !data.drop.address.includes(data.drop.village) ? `, ${data.drop.village}` : ''}</p> : null}
                {data.drop?.landmark ? <p className="text-base"><span className="text-ink-3">{t.staff.mapLandmark}:</span> {data.drop.landmark}</p> : null}
                {data.drop?.note ? <p className="text-base"><span className="text-ink-3">{t.staff.mapNote}:</span> {data.drop.note}</p> : null}
                {target ? (
                  <a href={nav(target)} target="_blank" rel="noopener noreferrer" className={buttonClass('primary', 'sm')}>
                    <Icon name="navigation" size={16} className="mr-1 inline" /> {t.staff.mapNavTo}
                  </a>
                ) : null}
              </section>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
