'use client';

import { useCallback, useEffect, useState } from 'react';
import { mapAdminWords } from '@fb/shared-types/dist/map-admin-words';
import type { MapAdminStatus, MapSku } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { askMode } from '@/lib/map-mode';
import type { Lang } from '@/lib/i18n';
import { Badge, buttonClass } from '../ui';
import { LiveMap, type Tiles } from '../map/LiveMap';

/** C253 — which map is on, why, and how much of Google's free share is left. Owner only. */
export function MapsAdmin({ lang, store, map }: { lang: Lang; store: { lat: number; lng: number }; map: Tiles }): React.ReactNode {
  const t = mapAdminWords[lang];
  const [s, setS] = useState<MapAdminStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [more, setMore] = useState<{ sku: MapSku; n: string }>({ sku: 'web_map', n: '' });
  const when = (iso: string): string => new Date(iso).toLocaleString(lang === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const n = (x: number): string => x.toLocaleString('en-IN');

  const load = useCallback(() => call<MapAdminStatus>('/admin/maps').then(setS, (e: unknown) => setMsg({ ok: false, text: errText(e, lang) })), [lang]);
  useEffect(() => {
    void load();
    const i = setInterval(() => void load(), 30_000);
    return () => clearInterval(i);
  }, [load]);
  const run = async (f: () => Promise<string | void>): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      const text = await f();
      if (text) setMsg({ ok: true, text });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error && e.message.startsWith(t.testNo) ? e.message : errText(e, lang) });
    } finally {
      setBusy(false);
      await load();
      void askMode();
    }
  };
  const test = (): Promise<void> =>
    run(async () => {
      const r = await call<{ ok: boolean; m: number | null; why: keyof typeof t.why | null }>('/admin/maps/test', { method: 'POST', body: {} });
      if (!r.ok) throw new Error(t.testNo + (r.why ? (t.why[r.why] ?? r.why) : ''));
      return t.testOk(((r.m ?? 0) / 1000).toFixed(1));
    });
  if (!s) return msg ? <p role="alert" className="text-base text-danger">{msg.text}</p> : null;
  const list: [string, boolean][] = [[t.keyWeb, s.keys.web], [t.keyAndroid, s.keys.android], [t.keyServer, s.keys.server], [t.counter, s.switchOk], [t.road, s.backup.road === 'VALHALLA']];

  return (
    <div className="space-y-4">
      <section className="fb-card space-y-3 p-4" aria-live="polite">
        <p className="flex flex-wrap items-center gap-2 text-lg font-bold">
          {t.now}: {s.mode === 'GOOGLE' ? 'Google Maps' : t.osm} <Badge tone={s.mode === 'GOOGLE' ? 'ok' : 'warn'}>{s.mode === 'GOOGLE' ? 'AUTO' : 'OSM'}</Badge>
        </p>
        {s.reason ? <p className="text-base">{t.why[s.reason]}{s.until ? `. ${t.back(when(s.until))}` : ''}</p> : null}
        {s.usage.map((u) => (
          <div key={u.sku} className="space-y-1">
            <p className="text-base font-semibold">{t.sku[u.sku]}</p>
            <div className="relative h-3 overflow-hidden rounded bg-paper-2" role="meter" aria-label={t.sku[u.sku]} aria-valuemin={0} aria-valuemax={u.free} aria-valuenow={u.month}>
              <span className={`absolute inset-y-0 left-0 ${u.month >= u.monthLimit ? 'bg-danger' : u.month >= u.free * 0.8 ? 'bg-au-300' : 'bg-em-700'}`} style={{ width: `${Math.min(100, (u.month / u.free) * 100)}%` }} />
              <span className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `${(u.monthLimit / u.free) * 100}%` }} />
            </div>
            <p className="text-sm tabular-nums text-ink-2">{t.month(n(u.month), n(u.monthLimit), n(u.free))}</p>
            <p className="text-sm tabular-nums text-ink-2">{t.day(n(u.day), n(u.dayLimit))} · {t.mine(n(u.mine))}</p>
          </div>
        ))}
        {s.monthEnds ? <p className="text-sm text-ink-3">{t.resets(when(s.monthEnds))} · {t.appFree}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void test()} className={buttonClass('primary', 'md')}>{t.test}</button>
          {s.reason && s.reason !== 'OFF' && s.reason !== 'KEYS' ? <button type="button" disabled={busy} onClick={() => void run(async () => void (await call('/admin/maps/resume', { method: 'POST', body: {} })))} className={buttonClass('secondary', 'md')}>{t.resume}</button> : null}
          <button type="button" disabled={busy} onClick={() => void run(async () => void (await call('/admin/settings', { method: 'PUT', body: { changes: { map_mode: s.reason === 'OFF' ? 'AUTO' : 'OSM' } } })))} className={buttonClass('secondary', 'md')}>{s.reason === 'OFF' ? t.toAuto : t.toOsm}</button>
        </div>
        {msg ? <p role="status" className={`text-base font-semibold ${msg.ok ? 'text-em-700' : 'text-danger'}`}>{msg.text}</p> : null}
      </section>

      <section className="fb-card space-y-2 p-4">
        <h2 className="text-lg">{t.list}</h2>
        <ul className="space-y-1 text-base">
          {list.map(([name, ok]) => (
            <li key={name} className="flex items-center justify-between gap-3">{name}<Badge tone={ok ? 'ok' : 'warn'}>{ok ? t.yes : t.no}</Badge></li>
          ))}
        </ul>
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-base font-semibold text-em-700">{t.howTitle}</summary>
          <ol className="list-decimal space-y-1 pl-6 text-base">{t.how.map((x) => <li key={x}>{x}</li>)}</ol>
        </details>
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-base font-semibold text-em-700">{t.raise}</summary>
          <p className="text-sm text-ink-2">{t.raiseHelp}</p>
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await call('/admin/maps/raise', { method: 'POST', body: { sku: more.sku, used: Number(more.n) } }); setMore({ ...more, n: '' }); }); }}>
            <select aria-label={t.raise} value={more.sku} onChange={(e) => setMore({ ...more, sku: e.target.value as MapSku })} className="h-12 min-w-0 rounded border border-line px-3 text-base">
              {(['web_map', 'routes'] as const).map((k) => <option key={k} value={k}>{t.sku[k]}</option>)}
            </select>
            <input aria-label={t.raiseHelp} inputMode="numeric" value={more.n} onChange={(e) => setMore({ ...more, n: e.target.value.replace(/\D/g, '').slice(0, 7) })} className="h-12 w-32 rounded border border-line px-3 text-body" />
            <button type="submit" disabled={busy || !more.n} className={buttonClass('secondary', 'md')}>{t.raiseGo}</button>
          </form>
        </details>
      </section>

      <section className="fb-card space-y-2 p-4">
        <h2 className="text-lg">{t.preview}</h2>
        <LiveMap lang={lang} map={map} label={t.preview} height={240} markers={[{ ...store, kind: 'pickup', label: '' }]} />
      </section>
    </div>
  );
}
