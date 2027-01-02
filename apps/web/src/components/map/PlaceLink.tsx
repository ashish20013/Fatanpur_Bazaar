'use client';

import type { ReactNode } from 'react';
import { navLink, placeLink } from '@fb/shared-types/dist/map-mode';
import { useMapMode } from '@/lib/map-mode';

/** Opens a place, or the way to it, in the phone's map app: Google Maps while Google is on, otherwise not Google (C253). The exact stored value goes along (§11.7). */
export function PlaceLink({ to, way, className, children }: { to: { lat?: string | number | null; lng?: string | number | null }; way?: boolean; className?: string; children: ReactNode }): ReactNode {
  const mode = useMapMode();
  if (to.lat == null || to.lng == null) return null;
  const p = { lat: to.lat, lng: to.lng };
  return (
    <a href={way ? navLink(mode, p, mode !== null && /Android/i.test(navigator.userAgent)) : placeLink(mode, p)} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}
