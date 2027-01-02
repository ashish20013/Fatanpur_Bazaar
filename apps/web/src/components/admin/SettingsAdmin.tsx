'use client';

import { useEffect, useState } from 'react';
import { SETTING_GROUPS, SETTING_GROUP_LABELS, settingSpec, type SettingGroup } from '@fb/shared-types';
import { useRouter } from 'next/navigation';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { GatewayTestBox } from './GatewayTestBox';
import { MailTest } from './MailTest';
import { RelayTest } from './RelayTest';
import { Badge, buttonClass } from '../ui';
import { Icon } from '../icons';

interface Integration {
  key: string;
  status: 'ON' | 'OFF' | 'SET' | 'NOT_SET';
  source: 'panel' | 'env' | 'none';
  detail: string | null;
}

export interface SettingRow {
  key: string;
  value: string | null;
  type: 'string' | 'int' | 'decimal' | 'bool' | 'time' | 'json';
  group_name?: string;
  groupName?: string;
  label: string | null;
  is_public?: number;
  /** Server-enforced: this one lives in .env and the API refuses to change it. */
  locked?: boolean;
  /** Write-only: stored encrypted, never sent back. `value` arrives as dots or empty. */
  secret?: boolean;
  /** For a secret: is one stored at all? The only thing about it the screen may know. */
  isSet?: boolean;
  /** Feature flag / vertical switch — owner only, lives on Admin → Features (v2 P2.2). */
  globalOnly?: boolean;
}

/**
 * Settings ADMIN-only hain. Yahan se hi vertical on/off hota hai (kill-switch),
 * delivery fee, store ka samay, UPI details, aur allow_admin_creation.
 * ⚠️ Sirf badle hue fields bheje jaate hain, aur har badlaav audit log me jaata hai.
 */
export function SettingsAdmin({ lang, rows, owner = false, part = false }: { lang: Lang; rows: SettingRow[]; owner?: boolean; /** some settings inside another screen */ part?: boolean }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const router = useRouter();
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // v2 P2.6 — names, help, inputs and groups come from the shared settings registry (one list for API,
  // website and app). A key the registry does not know still shows, with its database label.
  const [ints, setInts] = useState<Integration[] | null>(null);
  const [confirming, setConfirming] = useState<string[] | null>(null);
  useEffect(() => {
    if (part) return;
    call<Integration[]>('/admin/settings/integrations')
      .then(setInts)
      .catch(() => setInts([]));
  }, [part]);

  const groups = new Map<string, SettingRow[]>();
  // Feature flags and vertical switches have their own owner-only screen (/admin/features); showing
  // them here would offer a scoped admin a control the API refuses. Other owner-only rows (privacy
  // switches, login lifetimes, retention…) are shown here to the owner only.
  const visible = (x: SettingRow): boolean => !x.globalOnly || (owner && !/^(feature|vertical)_/.test(x.key));
  for (const r of rows.filter(visible)) {
    const g = settingSpec(r.key)?.group ?? r.groupName ?? r.group_name ?? 'other';
    groups.set(g, [...(groups.get(g) ?? []), r]);
  }
  const order = (g: string): number => {
    const i = (SETTING_GROUPS as readonly string[]).indexOf(g);
    return i < 0 ? 99 : i;
  };
  const groupTitle = (g: string): string => SETTING_GROUP_LABELS[g as SettingGroup]?.[lang] ?? g;

  async function save(confirmed = false): Promise<void> {
    if (!Object.keys(changes).length) return;
    // risky keys (COD, gateway, number privacy, maintenance…) need a clear "yes" — the server checks too
    const risky = Object.keys(changes).filter((k) => settingSpec(k)?.confirm);
    if (risky.length && !confirmed) {
      setConfirming(risky);
      return;
    }
    setConfirming(null);
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await call('/admin/settings', { method: 'PUT', body: { changes, confirm: confirmed } });
      setMsg(t.staff.saved);
      setChanges({});
      router.refresh();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  const name = (s: SettingRow): string => {
    const spec = settingSpec(s.key);
    return spec ? (lang === 'hi' ? spec.labelHi : spec.labelEn) : (s.label ?? s.key);
  };

  return (
    <div className="space-y-4">
      {part ? null : <section className="fb-card p-3">
        <h2 className="text-lg">{t.staff.integrations}</h2>
        <p className="mb-2 text-sm text-ink-2">{t.staff.integrationsHelp}</p>
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {(ints ?? []).map((i) => (
            <li key={i.key} className="flex min-h-11 flex-wrap items-center gap-2 border-t border-line py-2">
              <span className="font-semibold">{t.staff.intNames[i.key] ?? i.key}</span>
              <Badge tone={i.status === 'ON' ? 'ok' : i.status === 'SET' ? 'ok' : i.status === 'OFF' ? 'muted' : 'warn'}>
                {i.status === 'ON' ? t.staff.intOn : i.status === 'SET' ? t.staff.intSet : i.status === 'OFF' ? t.staff.intOff : t.staff.intNotSet}
              </Badge>
              {i.source !== 'none' ? <span className="text-xs text-ink-3">{i.source === 'env' ? t.staff.fromEnv : t.staff.fromPanel}</span> : null}
              {i.detail ? <span className="ml-auto font-mono text-xs text-ink-3">{i.detail}</span> : null}
            </li>
          ))}
        </ul>
      </section>}
      {[...groups.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([group, list]) => (
        <section key={group} className="fb-card p-3">
          {part ? null : <h2 className="mb-2 text-lg">{groupTitle(group)}</h2>}
          <div className="space-y-3">
            {list.map((s) => {
              const current = changes[s.key] ?? s.value ?? '';
              const spec = settingSpec(s.key);
              const help = spec ? (lang === 'hi' ? spec.helpHi : spec.helpEn) : undefined;
              return (
                <div key={s.key} className="grid gap-1 sm:grid-cols-[1fr_240px] sm:items-center">
                  <label htmlFor={`set-${s.key}`} className="text-base">
                    <span className="mr-2 font-semibold">{name(s)}</span>
                    {spec?.globalOnly ? <Badge tone="warn">{t.staff.ownerOnly}</Badge> : null}
                    {spec?.system ? <Badge tone="muted">{t.staff.autoSaved}</Badge> : null}
                    <span className="ml-2 font-mono text-xs text-ink-3">{s.key}</span>
                    {help ? <span className="mt-0.5 block text-sm text-ink-2">{help}</span> : null}
                  </label>
                  {/* A locked setting is shown, not offered. Handing someone a box they can type
                      in and then refusing the save is worse than saying up front that this one is
                      decided on the server — and the refusal is enforced there either way. */}
                  {s.locked ? (
                    <div className="flex h-12 items-center gap-2 rounded border border-dashed border-line-2 bg-paper-2 px-3">
                      <Icon name="lock" size={16} className="shrink-0 text-ink-3" />
                      <span className="truncate font-mono text-base text-ink-2">{current || '—'}</span>
                      <span className="ml-auto whitespace-nowrap text-xs text-ink-3">.env</span>
                    </div>
                  ) : s.secret ? (
                    /*
                     * A gateway key can be typed in and replaced, never read back.
                     *
                     * It arrives as dots and leaves as dots. Typing over them sends the new key;
                     * leaving them alone sends nothing, so saving an unrelated setting on this
                     * page can never blank the key and stop payments. `type="password"` keeps it
                     * off the screen in a shop where someone is usually watching, and off any
                     * screenshot sent for help.
                     */
                    <div>
                      <input
                        id={`set-${s.key}`}
                        type="password"
                        autoComplete="new-password"
                        value={changes[s.key] ?? ''}
                        placeholder={s.isSet ? '••••••••' : t.staff.notSet}
                        onChange={(e) => setChanges({ ...changes, [s.key]: e.target.value })}
                        className="h-12 w-full rounded border border-line px-3 font-mono text-body"
                      />
                      <p className="mt-0.5 text-xs text-ink-3">{s.isSet ? t.staff.secretSet : t.staff.secretEmpty}</p>
                    </div>
                  ) : s.type === 'bool' ? (
                    <select id={`set-${s.key}`} value={current} onChange={(e) => setChanges({ ...changes, [s.key]: e.target.value })} className="h-12 rounded border border-line px-3 text-body">
                      <option value="1">{t.staff.on}</option>
                      <option value="0">{t.staff.off}</option>
                    </select>
                  ) : spec?.options ? (
                    <select id={`set-${s.key}`} value={current} onChange={(e) => setChanges({ ...changes, [s.key]: e.target.value })} className="h-12 rounded border border-line px-3 text-body">
                      {spec.options.map((o) => (
                        <option key={o} value={o}>
                          {o || '—'}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={`set-${s.key}`}
                      value={current}
                      inputMode={s.type === 'int' ? 'numeric' : s.type === 'decimal' ? 'decimal' : undefined}
                      onChange={(e) => setChanges({ ...changes, [s.key]: e.target.value })}
                      className="h-12 min-w-0 rounded border border-line px-3 text-body"
                    />
                  )}
                </div>
              );
            })}
            {list.some((x) => x.key === 'cashfree_secret_key') ? <GatewayTestBox lang={lang} /> : null}
            {list.some((x) => x.key === 'smtp_host') ? <MailTest lang={lang} /> : null}
            {list.some((x) => x.key === 'turn_url') ? <RelayTest lang={lang} /> : null}
          </div>
        </section>
      ))}

      {confirming ? (
        <div role="alertdialog" aria-labelledby="set-confirm" className="sticky bottom-20 space-y-2 rounded border border-au-300 bg-au-50 p-3 shadow-2">
          <p id="set-confirm" className="font-semibold">{t.staff.confirmTitle}</p>
          <ul className="list-disc pl-5 text-base">
            {confirming.map((k) => {
              const spec = settingSpec(k);
              return <li key={k}>{spec ? (lang === 'hi' ? spec.labelHi : spec.labelEn) : k}</li>;
            })}
          </ul>
          <div className="flex gap-2">
            <button type="button" onClick={() => void save(true)} className={buttonClass('primary', 'md')}>
              {t.staff.confirmYes}
            </button>
            <button type="button" onClick={() => setConfirming(null)} className={buttonClass('ghost', 'md')}>
              {t.common.cancel}
            </button>
          </div>
        </div>
      ) : null}
      <div className="sticky bottom-2 flex items-center gap-3 rounded bg-card p-2 shadow-2">
        <button type="button" disabled={busy || !Object.keys(changes).length} onClick={() => void save()} className={buttonClass('primary', 'md')}>
          {busy ? t.common.saving : `${t.common.save} (${Object.keys(changes).length})`}
        </button>
        {msg ? <span className="text-base text-ok">{msg}</span> : null}
        {err ? <span className="text-base text-danger">{err}</span> : null}
      </div>
    </div>
  );
}
