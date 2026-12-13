'use client';

import { useEffect, useRef, useState } from 'react';
import { DEFAULT_TILE_URL, project, tilesFor } from '@/lib/map-tiles';

/**
 * A still, small map of a saved pin (checkout, §10/§11.3): the customer sees WHERE the goods will come before
 * ticking "इसी जगह डिलीवरी". The pin is drawn at exactly the coordinates the API sent (§11.7, no rounding).
 */
export function PinPreview({ lat, lng, tileUrl = DEFAULT_TILE_URL, attribution, label }: { lat: number; lng: number; tileUrl?: string; attribution?: string; label: string }): React.ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320);
  const h = 150;
  const z = 17;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => setW(el.clientWidth || 320);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const c = project(lat, lng, z);
  const tiles = tilesFor(c.x, c.y, z, w, h, tileUrl);
  return (
    <div ref={box} role="img" aria-label={label} className="relative w-full overflow-hidden rounded-xl bg-[#e8e4da] ring-1 ring-line" style={{ height: h }}>
      {tiles.map((tl) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={tl.key} src={tl.src} alt="" width={256} height={256} loading="lazy" draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: tl.left, top: tl.top, width: 256, height: 256 }} />
      ))}
      <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full drop-shadow-[0_3px_3px_rgba(0,0,0,0.35)]">
        <svg width="32" height="40" viewBox="0 0 40 48" aria-hidden="true">
          <path d="M20 47C20 47 36 29.5 36 18A16 16 0 1 0 4 18c0 11.5 16 29 16 29Z" fill="#b3261e" stroke="#fff" strokeWidth="2.5" />
          <circle cx="20" cy="18" r="6" fill="#fff" />
        </svg>
      </div>
      {attribution ? <span className="absolute bottom-0.5 right-1 rounded bg-white/85 px-1 text-[10px] text-ink-2">{attribution}</span> : null}
    </div>
  );
}
