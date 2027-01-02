import type { ReactNode } from 'react';
import { isMapSetting } from '@fb/shared-types/dist/map-admin-words';
import { SettingsAdmin, type SettingRow } from '@/components/admin/SettingsAdmin';
import { ApiError } from '@/lib/api';
import { authed, getMe } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** ⚠️ Settings ADMIN-only hai (permissions matrix) — SUPERVISOR ko grant ke baad bhi nahi milti. */
export default async function Page(): Promise<ReactNode> {
  const [lang, res, me] = await Promise.all([
    staffLang(),
    // The reason stays on screen (status + code) instead of the generic error page — a missing permission
    // or a server error must be readable by the person, and by whoever is helping them.
    authed<SettingRow[]>('/admin/settings').then(
      (rows) => ({ rows, err: null as null | string }),
      (e: unknown) => ({ rows: [] as SettingRow[], err: e instanceof ApiError ? `${e.status} ${e.code} — ${e.message}` : String(e) }),
    ),
    getMe(),
  ]);
  const t = dict(lang);
  if (res.err) {
    console.error('admin/settings failed:', res.err);
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-bold">{t.staff.settings}</h1>
        <p role="alert" className="fb-card border-danger p-3 text-base text-danger">Settings could not be loaded: {res.err}</p>
      </div>
    );
  }
  // the map has its own screen (C253); its settings are the owner's
  const rows = res.rows.filter((r) => !isMapSetting(r.key));
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.staff.settings}</h1>
      <SettingsAdmin lang={lang} rows={rows} owner={me?.isGlobalAdmin === true} />
    </div>
  );
}
