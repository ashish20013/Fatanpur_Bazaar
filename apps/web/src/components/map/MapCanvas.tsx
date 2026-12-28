'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_TILE_URL, panBy, tilesOf, zoomTo, type MapViewState } from '@fb/shared-types/dist/map-view';
import { Icon } from '../icons';

export type MapWords = { zoomIn: string; zoomOut: string };

/**
 * The one map of the website: tiles, drag with one finger, pinch with two, wheel, double tap. No map library.
 * Whoever uses it owns the view; `overlay` draws on top of the tiles. Without `onView` the map stands still and lets the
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
  overlay?: (w: number, h: number) => ReactNode;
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
  const now = useRef(view);
  // while a finger is on the map its own count is ahead of what has been drawn
  if (!fingers.current.size) now.current = view;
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
    const wheel = (e: WheelEvent): void => {
      e.preventDefault(); // needs a listener of our own: the page must not scroll as well
      set(zoomTo(now.current, now.current.z - Math.sign(e.deltaY) * 0.5, ...from(e.clientX, e.clientY)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [live]);

  const spread = (): { d: number; x: number; y: number } => {
    const [a, b] = [...fingers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const up = (e: React.PointerEvent): void => void fingers.current.delete(e.pointerId);

  return (
    <div className={`relative overflow-hidden bg-[#e8e4da] ${className}`}>
      <div
        ref={box}
        role={live ? 'application' : 'img'}
        aria-label={label}
        className={`absolute inset-0 select-none ${live ? 'cursor-grab touch-none active:cursor-grabbing' : ''}`}
        onPointerDown={
          live
            ? (e) => {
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
                if (fingers.current.size === 1) set(panBy(now.current, e.clientX - old.x, e.clientY - old.y));
              }
            : undefined
        }
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={live ? (e) => set(zoomTo(now.current, Math.round(now.current.z) + 1, ...from(e.clientX, e.clientY))) : undefined}
      >
        {tilesOf(view, size.w, size.h, tileUrl).map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={t.key} src={t.src} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: t.left, top: t.top, width: t.size + 0.5, height: t.size + 0.5 }} />
        ))}
        {overlay?.(size.w, size.h)}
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
        </div>
      ) : null}
      {buttons}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="absolute bottom-1 right-1 rounded bg-white/85 px-1.5 text-[10px] text-ink-2 no-underline">
        {attribution}
      </a>
    </div>
  );
}
