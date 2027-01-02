'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fromWorld, viewAt, type MapViewState } from '@fb/shared-types/dist/map-view';
import { googleMapsUrl } from '@fb/shared-types/dist/google-link';
import { call, errText } from '@/lib/client';
import { acquireFix } from '@/lib/gps';
import { useMapMode } from '@/lib/map-mode';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { loc as nsLoc } from '@/lib/i18n/ns/loc';
import { Icon } from './icons';
import { MapCanvas } from './map/MapCanvas';

/**
 * A52 / MASTER §11.3 — somebody puts the pin on the exact spot and presses "यही सही जगह है". The pin stays in the middle, the
 * map moves under it, over the whole screen (C247). Coordinates are never rounded (§11.7): a map that was not moved gives
 * back exactly the point it opened at, so a confirmed GPS suggestion stays recognisable (C70).
 */
export function MapPicker({
  lang,
  open,
  onClose,
  onPick,
  start,
  note,
  tileUrl,
  attribution,
}: {
  lang: Lang;
  open: boolean;
  onClose: () => void;
  onPick: (p: { lat: number; lng: number; moved: boolean }) => void;
  start: { lat: number; lng: number };
  /** one line above the map, e.g. "GPS से ±18 मीटर" */
  note?: string | null;
  tileUrl?: string;
  attribution?: string;
}): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, loc: nsLoc });
  const mode = useMapMode();
  const [v, setV] = useState<MapViewState>(() => viewAt(start, 17));
  // the point the view stands on exactly; null once a finger has moved the map
  const exact = useRef<{ lat: number; lng: number; moved: boolean } | null>(null);
  const [link, setLink] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const shut = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  const go = (p: { lat: number; lng: number }, moved: boolean): void => {
    exact.current = { ...p, moved };
    setV(viewAt(p, 18));
  };
  useEffect(() => {
    if (!open) return;
    exact.current = { lat: start.lat, lng: start.lng, moved: false };
    setV(viewAt(start, 17));
    setLink('');
    setLinkOpen(false);
    setErr(null);
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    shut.current?.focus();
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', key);
    return () => {
      document.body.style.overflow = old;
      window.removeEventListener('keydown', key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, start.lat, start.lng]);
  if (!open) return null;

  async function openLink(): Promise<void> {
    setErr(null);
    if (!googleMapsUrl(link)) return setErr(t.loc.linkOnly);
    try {
      go(await call<{ lat: number; lng: number }>('/location/google-link', { method: 'POST', body: { url: link } }), true);
      setLinkOpen(false);
    } catch (e) {
      setErr(errText(e, lang));
    }
  }
  async function mine(): Promise<void> {
    setErr(null);
    setFinding(true);
    const r = await acquireFix({ readings: 3, timeoutMs: 15_000, maxAgeMs: 120_000, thresholdM: 500 });
    setFinding(false);
    if (r.ok) go(r.fix, true);
    else setErr(r.reason === 'TOO_INACCURATE' && r.accuracyM !== null ? t.loc.weak(r.accuracyM) : t.loc.denied);
  }

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t.loc.map} className="fixed inset-0 z-[70] flex flex-col bg-card" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex min-h-14 items-center justify-between gap-3 border-b border-line pl-4 pr-2">
        <h2 className="min-w-0 truncate text-lg font-semibold text-ink">{t.loc.map}</h2>
        <button ref={shut} type="button" onClick={onClose} aria-label={t.common.close} className="grid h-12 w-12 shrink-0 place-items-center text-ink-2">
          <Icon name="x" />
        </button>
      </div>
      <div className="space-y-1 px-4 py-2 text-base">
        {note ? <p className="font-semibold text-ink">{note}</p> : null}
        <p className="text-ink-2">{t.loc.mapHint}</p>
        {linkOpen && mode === 'GOOGLE' ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation(); // inside another form on some pages
              void openLink();
            }}
          >
            <label className="min-w-0 flex-1">
              <span className="text-sm font-semibold text-ink-3">{t.loc.link}</span>
              <input value={link} onChange={(e) => setLink(e.target.value)} inputMode="url" autoComplete="off" maxLength={2500} className="mt-0.5 h-12 w-full rounded border border-line-2 bg-card px-3 text-base" />
            </label>
            <button type="submit" disabled={!link.trim()} className="h-12 shrink-0 rounded border border-em-700 px-4 text-base font-semibold text-em-800 disabled:opacity-50">{t.loc.linkGo}</button>
          </form>
        ) : mode === 'GOOGLE' ? (
          <button type="button" onClick={() => setLinkOpen(true)} className="min-h-11 text-base font-semibold text-em-700">{t.loc.haveLink}</button>
        ) : null}
        {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      </div>
      <MapCanvas
        view={v}
        onView={(x) => {
          if (x.x !== v.x || x.y !== v.y) exact.current = null;
          setV(x);
        }}
        label={t.loc.map}
        words={t.loc}
        tileUrl={tileUrl}
        attribution={attribution}
        className="min-h-0 flex-1"
        overlay={() => (
          <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full drop-shadow-[0_3px_3px_rgba(0,0,0,0.35)]">
            {/* its tip marks the middle */}
            <svg width="46" height="55" viewBox="0 0 40 48" aria-hidden="true">
              <path d="M20 47C20 47 36 29.5 36 18A16 16 0 1 0 4 18c0 11.5 16 29 16 29Z" fill="#b3261e" stroke="#fff" strokeWidth="2.5" />
              <circle cx="20" cy="18" r="6" fill="#fff" />
            </svg>
          </div>
        )}
        buttons={
          <button type="button" disabled={finding} onClick={() => void mine()} className="flex h-12 items-center gap-2 rounded-lg bg-card px-4 text-base font-semibold text-ink shadow-2 ring-1 ring-line disabled:opacity-60">
            <Icon name="current-location" size={18} /> {finding ? t.loc.taking : t.loc.mine}
          </button>
        }
      />
      <div className="px-4 py-3">
        <button type="button" onClick={() => onPick(exact.current ?? { ...fromWorld(v), moved: true })} className="flex h-14 w-full items-center justify-center gap-2 rounded bg-em-700 text-body font-semibold text-white">
          <Icon name="check" size={20} /> {t.loc.mapDone}
        </button>
      </div>
    </div>,
    document.body,
  );
}
