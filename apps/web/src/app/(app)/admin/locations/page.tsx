import type { ReactNode } from 'react';
import { LocationsAdmin } from '@/components/admin/LocationsAdmin';
import { getSettings } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** A52 / §11.12 — shop pickup pin, pins to review, approach points (service_area.manage; the API enforces it). */
export default async function Page(): Promise<ReactNode> {
  const s = await getSettings();
  return <LocationsAdmin lang={await staffLang()} map={{ tileUrl: s.map.tileUrl, attribution: s.map.attribution }} />;
}
