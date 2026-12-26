'use client';

import { useState } from 'react';
import { ALL_VERTICALS, FEATURES, VERTICAL_LABEL_EN, VERTICAL_SETTING_KEY, featureSettingKey } from '@fb/shared-types';
import { call } from '@/lib/client';
import { Badge, buttonClass } from '../ui';
import { useAdminAction } from './admin-client';
import { Notice } from './form-kit';

interface Row {
  key: string;
  label: string;
  hint: string;
}

/**
 * v2 P2.2 — the owner's switchboard: every feature flag and every vertical, ON/OFF.
 *
 * OFF removes the thing from the shop entirely (links, pages → 404, API → 404, sitemap). The API
 * refuses these keys from anyone but the global admin, so this screen is convenience, not the lock.
 * Each switch saves on its own and asks first — one stray tap here can hide a whole category.
 */
export function FeaturesAdmin({ values }: { values: Record<string, string | null> }): React.ReactNode {
  const a = useAdminAction();
  const [pending, setPending] = useState<string | null>(null);

  const features: Row[] = FEATURES.map((f) => ({ key: featureSettingKey(f.key), label: f.labelEn, hint: f.hintEn }));
  const verticals: Row[] = ALL_VERTICALS.map((v) => ({ key: VERTICAL_SETTING_KEY[v], label: VERTICAL_LABEL_EN[v], hint: 'Category group — its products, pages, search and sitemap entries.' }));
  const on = (k: string): boolean => values[k] === '1';

  function toggle(r: Row): void {
    const next = on(r.key) ? '0' : '1';
    void a.run(r.key, () => call('/admin/settings', { method: 'PUT', body: { changes: { [r.key]: next } } }), `${r.label} is now ${next === '1' ? 'ON' : 'OFF'}. The website may take up to 5 minutes to reflect it.`);
    setPending(null);
  }

  const section = (title: string, rows: Row[]): React.ReactNode => (
    <section className="fb-card p-4">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-body font-semibold text-ink">
                {r.label} <Badge tone={on(r.key) ? 'ok' : 'muted'}>{on(r.key) ? 'ON' : 'OFF'}</Badge>
              </p>
              <p className="text-sm text-ink-3">{r.hint}</p>
            </div>
            {pending === r.key ? (
              <div className="flex gap-2">
                <button type="button" disabled={a.busy !== null} onClick={() => toggle(r)} className={buttonClass(on(r.key) ? 'danger' : 'primary', 'sm')}>
                  {on(r.key) ? 'Yes, switch OFF' : 'Yes, switch ON'}
                </button>
                <button type="button" onClick={() => setPending(null)} className={buttonClass('ghost', 'sm')}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" disabled={a.busy !== null} onClick={() => setPending(r.key)} className={buttonClass('secondary', 'sm')}>
                {on(r.key) ? 'Switch OFF' : 'Switch ON'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="space-y-4">
      <Notice err={a.err} ok={a.ok} />
      {section('Features', features)}
      {section('Category groups (verticals)', verticals)}
      <p className="text-sm text-ink-3">Only the owner account can change these. Every change is written to the activity log.</p>
    </div>
  );
}
