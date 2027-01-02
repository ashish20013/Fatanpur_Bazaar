'use client';

import { useState } from 'react';
import { ALL_VERTICALS, FEATURES, SENSITIVE, VERTICAL_LABEL_EN, VERTICAL_SETTING_KEY, featureSettingKey } from '@fb/shared-types';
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

  const health = new Set<string>(SENSITIVE.flatMap((x) => [x.web, x.app]));
  const features: Row[] = FEATURES.map((f) => ({ key: featureSettingKey(f.key), label: f.labelEn, hint: f.hintEn })).filter((r) => !health.has(r.key));
  const verticals: Row[] = ALL_VERTICALS.filter((v) => !health.has(VERTICAL_SETTING_KEY[v])).map((v) => ({ key: VERTICAL_SETTING_KEY[v], label: VERTICAL_LABEL_EN[v], hint: 'Category group — its products, pages, search and sitemap entries.' }));
  const on = (k: string): boolean => values[k] === '1';

  function toggle(r: Row): void {
    const next = on(r.key) ? '0' : '1';
    void a.run(r.key, () => call('/admin/settings', { method: 'PUT', body: { changes: { [r.key]: next } } }), `${r.label} is now ${next === '1' ? 'ON' : 'OFF'}. The website shows it at once, the app when it is opened again.`);
    setPending(null);
  }

  /** Every health category out of one place in one go; switching back on is one by one. */
  const allOff = (where: 'web' | 'app'): void => {
    const changes = Object.fromEntries(SENSITIVE.filter((x) => on(x[where])).map((x) => [x[where], '0']));
    setPending(null);
    void a.run(`off-${where}`, () => call('/admin/settings', { method: 'PUT', body: { changes } }), `All health categories are out of the ${where === 'web' ? 'website' : 'Android app'}. It shows at once on the website, in the app when it is opened again.`);
  };
  const healthSwitch = (key: string, label: string, where: string): React.ReactNode => (
    <div className="flex items-center gap-2">
      <Badge tone={on(key) ? 'ok' : 'muted'}>{on(key) ? 'ON' : 'OFF'}</Badge>
      {pending === key ? (
        <>
          <button type="button" disabled={a.busy !== null} onClick={() => toggle({ key, label: `${label} (${where})`, hint: '' })} className={buttonClass(on(key) ? 'danger' : 'primary', 'sm')}>Yes, {on(key) ? 'OFF' : 'ON'}</button>
          <button type="button" onClick={() => setPending(null)} className={buttonClass('ghost', 'sm')}>Cancel</button>
        </>
      ) : (
        <button type="button" disabled={a.busy !== null} aria-label={`${label}, ${where}: switch ${on(key) ? 'off' : 'on'}`} onClick={() => setPending(key)} className={buttonClass('secondary', 'sm')}>{on(key) ? 'Switch OFF' : 'Switch ON'}</button>
      )}
    </div>
  );
  const healthCard = (
    <section className="fb-card p-4" data-health>
      <h2 className="text-lg font-semibold">Health categories: website and Android app</h2>
      <p className="mb-3 text-sm text-ink-3">Each has its own switch for the website and for the app. OFF removes it there completely: category, pages, search, registration, the partner&apos;s and admin screens. Orders already placed stay in the records.</p>
      <ul className="divide-y divide-line">
        {SENSITIVE.map((x) => (
          <li key={x.key} className="grid items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[1fr_auto_auto]">
            <p className="text-body font-semibold text-ink">{x.labelEn}</p>
            <div className="flex items-center justify-between gap-2 sm:w-72"><span className="text-sm text-ink-2">Website</span>{healthSwitch(x.web, x.labelEn, 'website')}</div>
            <div className="flex items-center justify-between gap-2 sm:w-72"><span className="text-sm text-ink-2">App</span>{healthSwitch(x.app, x.labelEn, 'app')}</div>
          </li>
        ))}
      </ul>
      <p className="mb-3 text-sm text-ink-3">The old medicines category needs its website switch ON to show in the app as well.</p>
      <div className="flex flex-wrap gap-2">
        {(['app', 'web'] as const).map((w) =>
          pending === `off-${w}` ? (
            <span key={w} className="flex gap-2">
              <button type="button" disabled={a.busy !== null} onClick={() => allOff(w)} className={buttonClass('danger', 'sm')}>Yes, take all out of the {w === 'app' ? 'app' : 'website'}</button>
              <button type="button" onClick={() => setPending(null)} className={buttonClass('ghost', 'sm')}>Cancel</button>
            </span>
          ) : (
            <button key={w} type="button" disabled={a.busy !== null || !SENSITIVE.some((x) => on(x[w]))} onClick={() => setPending(`off-${w}`)} className={buttonClass('secondary', 'sm')}>Take all out of the {w === 'app' ? 'app' : 'website'}</button>
          ),
        )}
      </div>
    </section>
  );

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
      {healthCard}
      {section('Features', features)}
      {section('Category groups (verticals)', verticals)}
      <p className="text-sm text-ink-3">Only the owner account can change these. Every change is written to the activity log.</p>
    </div>
  );
}
