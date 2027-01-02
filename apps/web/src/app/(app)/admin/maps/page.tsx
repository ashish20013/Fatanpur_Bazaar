import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isMapSetting, mapAdminWords } from '@fb/shared-types/dist/map-admin-words';
import { LoadError } from '@/components/admin/form-kit';
import { MapsAdmin } from '@/components/admin/MapsAdmin';
import { SettingsAdmin, type SettingRow } from '@/components/admin/SettingsAdmin';
import { authed, getMe, getSettings } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C253 — Google's map inside its free share, our own afterwards: state, keys and limits. The owner only. */
export default async function Page(): Promise<ReactNode> {
  const me = await getMe();
  if (!me?.isGlobalAdmin) notFound();
  const [lang, s, rows] = await Promise.all([staffLang(), getSettings(), authed<SettingRow[]>('/admin/settings').catch(() => null)]);
  const t = mapAdminWords[lang];
  const num = (k: string, or: number): number => Number(rows?.find((r) => r.key === k)?.value) || or;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t.title}</h1>
      <MapsAdmin lang={lang} store={{ lat: num('center_lat', 25.742), lng: num('center_lng', 81.954) }} map={s.map} />
      <h2 className="text-lg">{t.settings}</h2>
      {rows ? <SettingsAdmin lang={lang} rows={rows.filter((r) => isMapSetting(r.key))} owner part /> : <LoadError what="settings" href="/admin/maps" />}
    </div>
  );
}
