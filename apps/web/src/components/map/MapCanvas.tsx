'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_TILE_URL, panBy, tilesOf, zoomTo, type MapViewState } from '@fb/shared-types/dist/map-view';
import { useGoogleMap } from '@/lib/google-map';
import { useMapMode } from '@/lib/map-mode';
import { Icon } from '../icons';

export type MapWords = { zoomIn: string; zoomOut: string; satellite: string; plain: string };
/** his choice holds for the next map too */
let lastSatellite = false;

/**
 * The one map of the website: drag with one finger, pinch with two, wheel, double tap. The picture under it is Google's or
 * OpenStreetMap's (C253), never both; fingers, buttons and pins are the same on either.
 * Whoever uses it owns the view; `overlay` draws on top of the picture, with the view that is really shown. Without `onView` the map stands still and lets the
 * page scroll under the finger.
 */
export function MapCanvas({
  view,
  onView,
  overlay,
  buttons,
  words,
  tileUrl = DEFAULT_TILE_URL,
  attribution = '© OpenStreetMap',
  label,
  className = '',
  onSize,
}: {
  view: MapViewState;
  onView?: (v: MapViewState) => void;
  overlay?: (w: number, h: number, shown: MapViewState) => ReactNode;
  buttons?: ReactNode;
  words?: MapWords;
  tileUrl?: string;
  attribution?: string;
  label: string;
  className?: string;
  onSize?: (w: number, h: number) => void;
}): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 240 });
  const move = useRef(onView);
  move.current = onView;
  const sized = useRef(onSize);
  sized.current = onSize;
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const mode = useMapMode();
  const google = mode === 'GOOGLE';
  // Google's picture is exact to the pixel at whole zoom levels; in between only while two fingers are on it
  const x = view.x;
  const y = view.y;
  const z = google && fingers.current.size < 2 ? Math.floor(view.z + 1e-6) : view.z;
  const shown = { x, y, z };
  const now = useRef(shown);
  const [satellite, setSatellite] = useState(lastSatellite);
  const ready = useGoogleMap(box, google, shown, satellite);
  // while a finger is on the map its own count is ahead of what has been drawn
  if (!fingers.current.size) now.current = shown;
  const live = Boolean(onView);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => {
      const s = { w: el.clientWidth || 360, h: el.clientHeight || 240 };
      setSize(s);
      sized.current?.(s.w, s.h);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** from the middle of the box */
  const from = (x: number, y: number): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return [x - r.left - r.width / 2, y - r.top - r.height / 2];
  };
  const set = (v: MapViewState): void => {
    now.current = v; // several events can come before the next draw
    move.current?.(v);
  };
  useEffect(() => {
    const el = box.current;
    if (!el || !live) return;
    let turned = 0;
    const wheel = (e: WheelEvent): void => {
      e.preventDefault(); // needs a listener of our own: the page must not scroll as well
      // a touch pad sends dozens of small steps
      if (google && e.timeStamp - turned < 180) return;
      turned = e.timeStamp;
      set(zoomTo(now.current, now.current.z - Math.sign(e.deltaY) * (google ? 1 : 0.5), ...from(e.clientX, e.clientY)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [live, google]);

  const spread = (): { d: number; x: number; y: number } => {
    const [a, b] = [...fingers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  // a quick push lets the map glide on a little, as on a phone's own map
  const glide = useRef(0);
  const speed = useRef({ x: 0, y: 0, at: 0 });
  useEffect(() => () => cancelAnimationFrame(glide.current), []);
  const up = (e: React.PointerEvent): void => {
    const two = fingers.current.size === 2;
    if (!fingers.current.delete(e.pointerId) || !live) return;
    if (two) return google ? set({ ...now.current, z: Math.round(now.current.z) }) : undefined;
    const cap = Math.min(1, 1.6 / Math.max(0.01, Math.hypot(speed.current.x, speed.current.y)));
    let v = { x: speed.current.x * cap, y: speed.current.y * cap, at: speed.current.at };
    if (e.type !== 'pointerup' || e.timeStamp - v.at > 60 || Math.hypot(v.x, v.y) < 0.25 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let t = performance.now();
    const step = (at: number): void => {
      const dt = Math.min(40, at - t);
      t = at;
      set(panBy(now.current, v.x * dt, v.y * dt));
      v = { ...v, x: v.x * 0.994 ** dt, y: v.y * 0.994 ** dt };
      if (Math.hypot(v.x, v.y) > 0.03) glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  };

  return (
    <div className={`relative overflow-hidden bg-[#e8e4da] ${className}`}>
      <div
        ref={box}
        role={live ? 'application' : 'img'}
        aria-label={label}
        data-map={ready ? 'GOOGLE' : (mode ?? '')}
        className={`absolute inset-0 select-none ${live ? 'cursor-grab touch-none active:cursor-grabbing' : ''}`}
        onPointerDown={
          live
            ? (e) => {
                if ((e.target as Element).closest('a')) return; // Google's own "Terms" line
                cancelAnimationFrame(glide.current);
                speed.current = { x: 0, y: 0, at: 0 };
                e.currentTarget.setPointerCapture(e.pointerId);
                fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              }
            : undefined
        }
        onPointerMove={
          live
            ? (e) => {
                const old = fingers.current.get(e.pointerId);
                if (!old) return;
                if (fingers.current.size === 2) {
                  const a = spread();
                  fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                  const b = spread();
                  if (a.d > 0 && b.d > 0) set(zoomTo(panBy(now.current, b.x - a.x, b.y - a.y), now.current.z + Math.log2(b.d / a.d), ...from(b.x, b.y)));
                  return;
                }
                fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
                const dt = Math.max(1, e.timeStamp - (speed.current.at || e.timeStamp - 16));
                speed.current = { x: speed.current.x * 0.5 + ((e.clientX - old.x) / dt) * 0.5, y: speed.current.y * 0.5 + ((e.clientY - old.y) / dt) * 0.5, at: e.timeStamp };
                if (fingers.current.size === 1) set(panBy(now.current, e.clientX - old.x, e.clientY - old.y));
              }
            : undefined
        }
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={live ? (e) => set(zoomTo(now.current, Math.round(now.current.z) + 1, ...from(e.clientX, e.clientY))) : undefined}
      >
        {mode === 'OSM' && tilesOf(shown, size.w, size.h, tileUrl).map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={t.key} src={t.src} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: t.left, top: t.top, width: t.size + 0.5, height: t.size + 0.5 }} />
        ))}
        {overlay?.(size.w, size.h, shown)}
      </div>
      {live && words ? (
        <div className="absolute right-2 top-2 flex flex-col gap-2">
          <div className="flex flex-col overflow-hidden rounded-lg bg-card shadow-2 ring-1 ring-line">
            <button type="button" onClick={() => set(zoomTo(now.current, Math.round(now.current.z) + 1))} aria-label={words.zoomIn} className="grid h-12 w-12 place-items-center border-b border-line text-ink">
              <Icon name="plus" size={22} />
            </button>
            <button type="button" onClick={() => set(zoomTo(now.current, Math.round(now.current.z) - 1))} aria-label={words.zoomOut} className="grid h-12 w-12 place-items-center text-ink">
              <Icon name="minus" size={22} />
            </button>
          </div>
          {ready ? (
            <button type="button" aria-pressed={satellite} onClick={() => setSatellite((lastSatellite = !satellite))} className="min-h-12 max-w-24 rounded-lg bg-card px-2 text-sm font-semibold text-ink shadow-2 ring-1 ring-line">
              {satellite ? words.plain : words.satellite}
            </button>
          ) : null}
        </div>
      ) : null}
      {/* Google's name and terms stand at the bottom edge and must stay readable */}
      {buttons ? <div className={`absolute left-3 ${google ? 'bottom-9' : 'bottom-3'}`}>{buttons}</div> : null}
      {mode === 'OSM' ? <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="absolute bottom-1 right-1 rounded bg-white/85 px-1.5 text-[10px] text-ink-2 no-underline">
        {attribution}
      </a> : null}
    </div>
  );
}
