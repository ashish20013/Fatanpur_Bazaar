'use client';

import { useEffect, useState } from 'react';
import type { RiderMaps as Maps } from '@fb/shared-types';
import { errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { mapCall, useMapMode } from '@/lib/map-mode';
import { useMyPlace } from '@/lib/my-place';
import { buttonClass } from '../ui';
import { Icon } from '../icons';
import { LiveMap, type MapMarker } from '../map/LiveMap';
import { PlaceLink } from '../map/PlaceLink';

const km = (m: number): string => (m / 1000).toFixed(1);

/**
 * v2 P5b — the rider's two maps (MASTER §8): pickup pin(s) and the customer's exact pin + approach point.
 * Loaded only when the rider opens them (nothing extra on the rider page until then).
 */
export function RiderMaps({ lang, assignmentId, status, map }: { lang: Lang; assignmentId: number; status: string; map?: { tileUrl: string; attribution: string } }): React.ReactNode {
  const t = pickNs(lang, { staff: nsStaff });
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Maps | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const mode = useMapMode();
  // the road belongs to the map it is drawn on: another map, another road
  useEffect(() => {
    if (!open || !mode) return;
    setErr(null);
    mapCall<Maps>(`/delivery/assignments/${assignmentId}/maps`).then(setData, (e: unknown) => setErr(errText(e, lang)));
  }, [open, mode, assignmentId, status, lang]);

  const here = useMyPlace(open);
  const me: MapMarker[] = here ? [{ ...here, kind: 'rider', label: t.staff.mapMe }] : [];
  const target = data?.approach?.status === 'VERIFIED' ? data.approach : data?.drop ?? null;
  const dropMarkers: MapMarker[] = [];
  if (data?.drop) dropMarkers.push({ lat: data.drop.lat, lng: data.drop.lng, kind: 'pin', label: t.staff.mapPin });
  if (data?.approach) dropMarkers.push({ lat: data.approach.lat, lng: data.approach.lng, kind: 'approach', label: t.staff.mapApproach });
  const r = data?.route && (!data.route.by || data.route.by === mode) ? data.route : null;
  const trip = data && status !== 'OFFERED' ? { kind: 'ORDER' as const, no: data.orderNumber, leg: status, me: true } : undefined;

  return (
    <div className="w-full">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={buttonClass('secondary', 'sm')}>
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
                  <LiveMap lang={lang} markers={[...data.pickups.map((p) => ({ lat: p.lat, lng: p.lng, kind: 'pickup' as const, label: p.name })), ...me]} map={map} label={t.staff.mapPickup} height={220} trip={status === 'ACCEPTED' ? trip : undefined} />
                ) : null}
                <ul className="space-y-1 text-base">
                  {data.pickups.map((p) => (
                    <li key={`${p.lat},${p.lng}`} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">{p.name}{p.address ? <span className="font-normal text-ink-2"> · {p.address}</span> : null}</span>
                      <PlaceLink way to={p} className="text-em-700 underline">{t.staff.mapNavTo}</PlaceLink>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-2">
                <h3 className="text-base font-bold text-ink">{t.staff.mapDrop}</h3>
                {data.drop ? (
                  <LiveMap lang={lang} markers={[...dropMarkers, ...me]} line={r?.line} straight={r?.kind !== 'ROAD'} map={map} label={t.staff.mapDrop} height={260} trip={status === 'PICKED_UP' ? trip : undefined} />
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
                  <PlaceLink way to={target} className={buttonClass('primary', 'sm')}>
                    <Icon name="navigation" size={16} className="mr-1 inline" /> {t.staff.mapNavTo}
                  </PlaceLink>
                ) : null}
              </section>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
