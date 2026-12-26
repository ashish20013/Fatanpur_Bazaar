'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { googleMapsUrl } from '@fb/shared-types/dist/google-link';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { loc as nsLoc } from '@/lib/i18n/ns/loc';
import { Icon } from './icons';
import { Sheet } from './Sheet';

import { DEFAULT_TILE_URL, MAX_Z, MIN_Z, TILE, project, tilesFor, unproject } from '@/lib/map-tiles';

/**
 * A52 / MASTER §11.3 — the customer (or the admin, for the shop) puts the pin on the exact spot and presses
 * "यही सही जगह है". GPS is only a suggestion: the map opens there, never decides by itself.
 * A deliberately tiny slippy map (no library, ~0 KB extra JS): the pin stays in the centre, the person drags the
 * map under it — the easiest gesture on a phone. Coordinates are never rounded (§11.7): if the map was not moved,
 * the exact starting point comes back unchanged (so "confirmed the GPS suggestion" stays recognisable, C70).
 * Tiles + credit come from Global Admin (C73).
 */
export function MapPicker({
  lang,
  open,
  onClose,
  onPick,
  start,
  note,
  tileUrl = DEFAULT_TILE_URL,
  attribution,
}: {
  lang: Lang;
  open: boolean;
  onClose: () => void;
  onPick: (p: { lat: number; lng: number; moved: boolean }) => void;
  start: { lat: number; lng: number };
  /** one line above the map, e.g. "GPS से ±18 मीटर — पिन को घर के दरवाज़े पर लाएं" */
  note?: string | null;
  tileUrl?: string;
  attribution?: string;
}): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, loc: nsLoc });
  const box = useRef<HTMLDivElement>(null);
  const [z, setZ] = useState(16);
  const [c, setC] = useState(() => project(start.lat, start.lng, 16));
  const [size, setSize] = useState({ w: 360, h: 360 });
  // a point from a pasted link comes back exactly as Google gave it, unless the map is moved afterwards
  const linked = useRef<{ lat: number; lng: number } | null>(null);
  const [link, setLink] = useState('');
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (!open) return;
    setZ(17);
    setC(project(start.lat, start.lng, 17));
    moved.current = false;
    linked.current = null;
    setLink('');
    setLinkErr(null);
  }, [open, start.lat, start.lng]);

  useEffect(() => {
    if (!open || !box.current) return;
    const el = box.current;
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  async function openLink(): Promise<void> {
    setLinkErr(null);
    if (!googleMapsUrl(link)) return setLinkErr(t.loc.linkOnly);
    try {
      const p = await call<{ lat: number; lng: number }>('/location/google-link', { method: 'POST', body: { url: link } });
      linked.current = p;
      moved.current = false;
      setZ(17);
      setC(project(p.lat, p.lng, 17));
    } catch (e) {
      setLinkErr(errText(e, lang));
    }
  }

  const zoom = useCallback(
    (dz: number): void => {
      const nz = Math.max(MIN_Z, Math.min(MAX_Z, z + dz));
      if (nz === z) return;
      const f = 2 ** (nz - z);
      setC((p) => ({ x: p.x * f, y: p.y * f }));
      setZ(nz);
    },
    [z],
  );

  const tiles = tilesFor(c.x, c.y, z, size.w, size.h, tileUrl);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t.loc.map}
      closeLabel={t.common.close}
      wide
      footer={
        <button
          type="button"
          onClick={() => {
            // not moved → the exact starting point (no projection round-trip, no rounding — §11.7)
            if (!moved.current && linked.current) return onPick({ ...linked.current, moved: true });
            if (!moved.current) return onPick({ lat: start.lat, lng: start.lng, moved: false });
            const p = unproject(c.x, c.y, z);
            onPick({ lat: p.lat, lng: p.lng, moved: true });
          }}
          className="flex h-12 w-full items-center justify-center gap-2 rounded bg-em-700 text-body font-semibold text-white"
        >
          <Icon name="check" size={18} /> {t.loc.mapDone}
        </button>
      }
    >
      {note ? <p className="px-5 pt-3 text-base font-semibold text-ink">{note}</p> : null}
      <p className="px-5 pt-1 text-base text-ink-2">{t.loc.mapHint}</p>
      <form
        className="flex items-end gap-2 px-5 pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation(); // inside another form on some pages
          void openLink();
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="text-sm font-semibold text-ink-3">{t.loc.link}</span>
          <input value={link} onChange={(e) => setLink(e.target.value)} inputMode="url" autoComplete="off" maxLength={2500} placeholder="https://maps.app.goo.gl/…" className="mt-0.5 h-11 w-full rounded border border-line-2 bg-card px-3 text-base" />
        </label>
        <button type="submit" disabled={!link.trim()} className="h-11 shrink-0 rounded border border-em-700 px-4 text-base font-semibold text-em-800 disabled:opacity-50">{t.loc.linkGo}</button>
      </form>
      {linkErr ? <p role="alert" className="px-5 pt-1 text-sm font-semibold text-danger">{linkErr}</p> : null}
      <div className="p-3">
        <div
          ref={box}
          className="relative h-[44dvh] min-h-[280px] touch-none select-none overflow-hidden rounded-xl bg-[#e8e4da] ring-1 ring-line"
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 2) moved.current = true;
            setC({ x: d.cx - (e.clientX - d.x), y: d.cy - (e.clientY - d.y) });
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onWheel={(e) => zoom(e.deltaY < 0 ? 1 : -1)}
        >
          {tiles.map((tl) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={tl.key} src={tl.src} alt="" width={TILE} height={TILE} draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: tl.left, top: tl.top, width: TILE, height: TILE }} />
          ))}
          {/* the pin: its tip marks the centre */}
          <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full text-danger drop-shadow-[0_3px_3px_rgba(0,0,0,0.35)]">
            <svg width="40" height="48" viewBox="0 0 40 48" aria-hidden="true">
              <path d="M20 47C20 47 36 29.5 36 18A16 16 0 1 0 4 18c0 11.5 16 29 16 29Z" fill="#b3261e" stroke="#fff" strokeWidth="2.5" />
              <circle cx="20" cy="18" r="6" fill="#fff" />
            </svg>
          </div>
          <div className="absolute right-2 top-2 flex flex-col overflow-hidden rounded-lg bg-card shadow-2 ring-1 ring-line">
            <button type="button" onClick={() => zoom(1)} aria-label={t.loc.zoomIn} className="grid h-11 w-11 place-items-center border-b border-line text-ink">
              <Icon name="plus" size={20} />
            </button>
            <button type="button" onClick={() => zoom(-1)} aria-label={t.loc.zoomOut} className="grid h-11 w-11 place-items-center text-ink">
              <Icon name="minus" size={20} />
            </button>
          </div>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="absolute bottom-1 right-1 rounded bg-white/85 px-1.5 text-[10px] text-ink-2 no-underline">
            {attribution ?? t.loc.attribution}
          </a>
        </div>
      </div>
    </Sheet>
  );
}
