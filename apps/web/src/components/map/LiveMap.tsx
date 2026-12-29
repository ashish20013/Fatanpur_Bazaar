'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fit, toScreen, viewAt, type MapPoint, type MapViewState } from '@fb/shared-types/dist/map-view';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { loc as nsLoc } from '@/lib/i18n/ns/loc';
import { useLiveRoad, type Trip } from '@/lib/live-road';
import { Icon } from '../icons';
import { MapCanvas } from './MapCanvas';

export type MarkerKind = 'pickup' | 'pin' | 'approach' | 'rider';
export type MapMarker = { lat: number | string; lng: number | string; kind: MarkerKind; label: string; /** an old position is never shown as if it were live */ stale?: boolean };
export type Tiles = { tileUrl?: string; attribution?: string };

const at = (m: { lat: number | string; lng: number | string }): MapPoint => ({ lat: Number(m.lat), lng: Number(m.lng) });

/**
 * Pins, the road and whoever is moving. On the page it is small and keeps everything in sight by itself; "बड़ा करें" opens it over
 * the whole screen, where it can be dragged and pinched. Every pin stands at exactly the coordinate the server sent (§11.7).
 */
export function LiveMap({ lang, markers, line: given, straight, label, height = 220, map, trip }: { lang: Lang; markers: MapMarker[]; line?: [number, number][] | null; straight?: boolean; label: string; height?: number; map?: Tiles; /** a job that is on: the road ahead of the rider is drawn, with minutes and km */ trip?: Trip }): React.ReactNode {
  const t = pickNs(lang, { loc: nsLoc }).loc;
  const [big, setBig] = useState(false);
  const [size, setSize] = useState({ w: 360, h: height });
  // his own view once he has touched the big map; otherwise it follows the pins
  const [own, setOwn] = useState<MapViewState | null>(null);
  const onSize = useCallback((w: number, h: number) => setSize((s) => (s.w === w && s.h === h ? s : { w, h })), []);
  const shut = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!big) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    shut.current?.focus();
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setBig(false);
    };
    window.addEventListener('keydown', key);
    return () => {
      document.body.style.overflow = old;
      window.removeEventListener('keydown', key);
    };
  }, [big]);

  const rider = markers.find((m) => m.kind === 'rider');
  const road = useLiveRoad(trip, rider ? { ...at(rider), stale: rider.stale } : null);
  const line = road?.line ?? given;
  if (road) straight = false;
  // while he drives only his road is kept in sight: the rest of the trip would make it tiny
  const points = [...(road && rider ? [at(rider)] : markers.map(at)), ...(line ?? []).map(([lng, lat]) => ({ lat, lng }))];
  if (!points.length) return null;
  const all = points.length === 1 ? viewAt(points[0]!, 17) : fit(points, size.w, size.h);
  const view = big && own ? own : all;

  const overlay = (w: number, h: number, shown: MapViewState): React.ReactNode => {
    const path = (line ?? []).map(([lng, lat]) => toScreen(shown, { lat, lng }, w, h));
    return (
      <>
        <svg className="pointer-events-none absolute inset-0" width={w} height={h} aria-hidden="true">
          {path.length > 1 ? (
            <polyline points={path.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={straight ? '#5b5b5b' : '#166B3C'} strokeWidth={straight ? 3 : 5} strokeDasharray={straight ? '8 7' : undefined} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />
          ) : null}
        </svg>
        {markers.map((m, i) => {
          const p = toScreen(shown, at(m), w, h);
          return (
            <span key={`${m.kind}${i}`} data-pin={m.kind} data-lat={m.lat} data-lng={m.lng} title={m.label} className={`pointer-events-none absolute left-0 top-0 ${m.kind === 'rider' && !own ? 'transition-transform duration-1000 ease-linear motion-reduce:transition-none' : ''}`} style={{ transform: `translate(${p.x}px, ${p.y}px)`, zIndex: m.kind === 'rider' ? 2 : 1 }}>
              <Mark kind={m.kind} stale={m.stale} />
            </span>
          );
        })}
      </>
    );
  };
  const canvas = (
    <MapCanvas
      view={view}
      onView={big ? setOwn : undefined}
      onSize={onSize}
      overlay={overlay}
      words={big ? t : undefined}
      tileUrl={map?.tileUrl}
      attribution={map?.attribution}
      label={label}
      className={big ? 'flex-1' : 'rounded-xl ring-1 ring-line h-full'}
      buttons={
        big && own ? (
          <button type="button" onClick={() => setOwn(null)} className="flex h-12 items-center gap-2 rounded-lg bg-card px-4 text-base font-semibold text-ink shadow-2 ring-1 ring-line">
            <Icon name="current-location" size={18} /> {t.showAll}
          </button>
        ) : null
      }
    />
  );
  return (
    <div className="space-y-1">
      <div style={{ height }}>{big ? null : canvas}</div>
      {road ? <p data-eta className="pt-1 text-base font-semibold text-em-800">{t.eta(road.min, road.km.toFixed(1))}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
          {markers.length > 1
            ? [...new Map(markers.map((m) => [m.kind, m])).values()].map((m) => (
                <li key={m.kind} className="flex items-center gap-1.5">
                  <Mark kind={m.kind} stale={m.stale} small />
                  {m.label}
                </li>
              ))
            : null}
        </ul>
        <button type="button" onClick={() => { setOwn(null); setBig(true); }} className="flex min-h-11 items-center gap-1.5 text-base font-semibold text-em-700">
          <Icon name="map-2" size={18} /> {t.bigger}
        </button>
      </div>
      {big
        ? createPortal(
            <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[70] flex flex-col bg-card">
              <div className="flex min-h-14 items-center justify-between gap-3 border-b border-line px-4">
                <p className="min-w-0 truncate text-lg font-semibold">{road ? t.eta(road.min, road.km.toFixed(1)) : label}</p>
                <button ref={shut} type="button" onClick={() => setBig(false)} className="min-h-12 shrink-0 px-2 text-base font-semibold text-em-700">{t.smaller}</button>
              </div>
              {canvas}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/** `small` = in the line under the map; otherwise it stands with its tip (or middle) on the point. */
function Mark({ kind, stale, small }: { kind: MarkerKind; stale?: boolean; small?: boolean }): React.ReactNode {
  if (kind === 'rider')
    return (
      <span className={`grid place-items-center rounded-full text-white ${small ? 'h-5 w-5' : '-ml-[22px] -mt-[22px] h-11 w-11 border-[3px] border-white shadow-2'}`} style={{ background: stale ? '#7a7a7a' : '#166B3C' }}>
        <Icon name="motorbike" size={small ? 13 : 24} />
      </span>
    );
  if (kind === 'approach')
    return (
      <svg width={small ? 18 : 26} height={small ? 18 : 26} viewBox="0 0 22 22" className={small ? '' : '-ml-[13px] -mt-[13px] block'} aria-hidden="true">
        <rect x="1" y="1" width="20" height="20" rx="5" fill="#1d4ed8" stroke="#fff" strokeWidth="2" />
        <path d="M6 11h10M12 7l4 4-4 4" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg width={small ? 15 : 34} height={small ? 18 : 41} viewBox="0 0 40 48" className={small ? '' : '-ml-[17px] -mt-[41px] block drop-shadow-[0_3px_3px_rgba(0,0,0,0.35)]'} aria-hidden="true">
      <path d="M20 47C20 47 36 29.5 36 18A16 16 0 1 0 4 18c0 11.5 16 29 16 29Z" fill={kind === 'pickup' ? '#166B3C' : '#b3261e'} stroke="#fff" strokeWidth="2.5" />
      <circle cx="20" cy="18" r="6" fill="#fff" />
    </svg>
  );
}
