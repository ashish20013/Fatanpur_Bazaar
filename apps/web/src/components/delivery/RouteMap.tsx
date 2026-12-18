'use client';

import { useEffect, useRef, useState } from 'react';
import { DEFAULT_TILE_URL, MAX_Z, TILE, project, tilesFor } from '@/lib/map-tiles';

export type MapMarker = { lat: string; lng: string; kind: 'pickup' | 'pin' | 'approach'; label: string };

const MIN_FIT_Z = 5;

/**
 * v2 P5b — a still map that fits all its markers (rider's pickup map and drop map). Markers are drawn at the
 * exact coordinates the API sent (DB strings, §11.7); the route line is drawn under them, dashed when it is
 * only the straight-line estimate (§11.8). No map library: same raster tiles as the address picker.
 */
export function RouteMap({
  markers,
  line,
  straight,
  tileUrl = DEFAULT_TILE_URL,
  attribution,
  label,
  height = 220,
}: {
  markers: MapMarker[];
  line?: [number, number][] | null;
  straight?: boolean;
  tileUrl?: string;
  attribution?: string;
  label: string;
  height?: number;
}): React.ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => setW(el.clientWidth || 320);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pts = [...markers.map((m) => [Number(m.lng), Number(m.lat)] as [number, number]), ...(line ?? [])];
  if (pts.length === 0) return null;
  // the deepest zoom (≤ 18) at which every point fits with room for the pin heads
  const pad = 48;
  let z = Math.min(MAX_Z - 1, 18);
  for (; z > MIN_FIT_Z; z--) {
    const xy = pts.map(([lng, lat]) => project(lat, lng, z));
    const dx = Math.max(...xy.map((p) => p.x)) - Math.min(...xy.map((p) => p.x));
    const dy = Math.max(...xy.map((p) => p.y)) - Math.min(...xy.map((p) => p.y));
    if (dx <= w - pad * 2 && dy <= height - pad * 2) break;
  }
  const xy = pts.map(([lng, lat]) => project(lat, lng, z));
  const cx = (Math.max(...xy.map((p) => p.x)) + Math.min(...xy.map((p) => p.x))) / 2;
  const cy = (Math.max(...xy.map((p) => p.y)) + Math.min(...xy.map((p) => p.y))) / 2 - 12; // pins point down: nudge up
  const at = (lat: number, lng: number): { x: number; y: number } => {
    const p = project(lat, lng, z);
    return { x: p.x - cx + w / 2, y: p.y - cy + height / 2 };
  };
  const tiles = tilesFor(cx, cy, z, w, height, tileUrl);
  const path = (line ?? []).map(([lng, lat]) => at(lat, lng));

  return (
    <div ref={box} role="img" aria-label={label} className="relative w-full overflow-hidden rounded-xl bg-[#e8e4da] ring-1 ring-line" style={{ height }}>
      {tiles.map((tl) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={tl.key} src={tl.src} alt="" width={TILE} height={TILE} loading="lazy" draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: tl.left, top: tl.top, width: TILE, height: TILE }} />
      ))}
      <svg className="pointer-events-none absolute inset-0" width={w} height={height} aria-hidden="true">
        {path.length > 1 ? (
          <polyline
            points={path.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke={straight ? '#5b5b5b' : '#166B3C'}
            strokeWidth={straight ? 3 : 5}
            strokeDasharray={straight ? '8 7' : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.85}
          />
        ) : null}
        {markers.map((m, i) => {
          const p = at(Number(m.lat), Number(m.lng));
          if (m.kind === 'approach') {
            return (
              <g key={i} transform={`translate(${p.x - 11},${p.y - 11})`}>
                <rect width="22" height="22" rx="5" fill="#1d4ed8" stroke="#fff" strokeWidth="2.5" />
                <path d="M6 11h10M12 7l4 4-4 4" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              </g>
            );
          }
          const fill = m.kind === 'pickup' ? '#166B3C' : '#b3261e';
          return (
            <g key={i} transform={`translate(${p.x - 16},${p.y - 40})`}>
              <path d="M16 39C16 39 29 24.5 29 15A13 13 0 1 0 3 15c0 9.5 13 24 13 24Z" fill={fill} stroke="#fff" strokeWidth="2.5" />
              <circle cx="16" cy="15" r="5" fill="#fff" />
            </g>
          );
        })}
      </svg>
      {attribution ? <span className="absolute bottom-0.5 right-1 rounded bg-white/85 px-1 text-[10px] text-ink-2">{attribution}</span> : null}
    </div>
  );
}
