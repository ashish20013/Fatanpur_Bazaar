'use client';

import { useEffect, useState } from 'react';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { staff as nsStaff } from '@/lib/i18n/ns/staff';
import { buttonClass } from '../ui';

/** A30 rule values; null = "take it from above" (zone → settings). */
export interface Rules {
  ruleEtaMinutes: number | null;
  ruleMinOrder: string | null;
  ruleDeliveryFee: string | null;
  ruleCodEnabled: boolean | null;
}
interface Locality extends Rules {
  id: number;
  name: string;
  nameHi: string | null;
  isActive: boolean;
}

const blank = (v: string): string | null => (v.trim() === '' ? null : v.trim());

/**
 * A30 — one village's own rules (time, minimum, fee, COD) and its ilake (tola / mohalla), each with the
 * same four rules. Empty = "from above"; 0 = nothing (free / no minimum). Saved per field, audited.
 */
export function VillageRulesPanel({ lang, villageId, rules, onSaved }: { lang: Lang; villageId: number; rules: Rules; onSaved: () => void }): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, staff: nsStaff });
  const [locs, setLocs] = useState<Locality[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    void call<Locality[]>(`/admin/villages/${villageId}/localities`).then(setLocs, (e) => setErr(errText(e, lang)));
  }, [villageId, lang]);

  async function save(url: string, body: Record<string, unknown>, method: 'PATCH' | 'POST' = 'PATCH'): Promise<void> {
    setErr(null);
    try {
      await call(url, { method, body });
      onSaved();
      setLocs(await call<Locality[]>(`/admin/villages/${villageId}/localities`));
    } catch (e) {
      setErr(errText(e, lang));
    }
  }

  return (
    <div className="space-y-3 bg-paper-2 p-3">
      <p className="text-sm text-ink-2">{t.staff.rulesHelp}</p>
      <RuleRow lang={lang} title={t.staff.villageRules} rules={rules} onChange={(b) => void save(`/admin/villages/${villageId}`, b)} />
      <h4 className="pt-2 text-body font-bold">{t.staff.localities}</h4>
      {locs === null ? <p className="text-sm text-ink-3">{t.common.loading}</p> : null}
      {locs?.map((l) => (
        <RuleRow
          key={l.id}
          lang={lang}
          title={l.nameHi ?? l.name}
          rules={l}
          active={l.isActive}
          onActive={(v) => void save(`/admin/villages/${villageId}/localities/${l.id}`, { isActive: v })}
          onChange={(b) => void save(`/admin/villages/${villageId}/localities/${l.id}`, b)}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t.staff.localityName} aria-label={t.staff.localityName} className="h-10 min-w-0 flex-1 rounded border border-line-2 bg-card px-3 text-base" />
        <button
          type="button"
          disabled={newName.trim().length < 2}
          onClick={() => {
            void save(`/admin/villages/${villageId}/localities`, { name: newName.trim() }, 'POST');
            setNewName('');
          }}
          className={buttonClass('secondary', 'sm')}
        >
          + {t.staff.addLocality}
        </button>
      </div>
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </div>
  );
}

function RuleRow({
  lang,
  title,
  rules,
  onChange,
  active,
  onActive,
}: {
  lang: Lang;
  title: string;
  rules: Rules;
  onChange: (b: Partial<Rules>) => void;
  active?: boolean;
  onActive?: (v: boolean) => void;
}): React.ReactNode {
  const t = pickNs(lang, { staff: nsStaff });
  const box = 'h-10 w-24 rounded border border-line-2 bg-card px-2 text-base tabular-nums';
  return (
    <div className="fb-card space-y-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{title}</span>
        {onActive ? (
          <button type="button" onClick={() => onActive(!active)} className={buttonClass(active ? 'secondary' : 'primary', 'sm')}>
            {active ? t.staff.on : t.staff.off}
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <label className="space-y-1">
          <span className="block text-ink-2">{t.staff.ruleEta}</span>
          <input
            className={box}
            inputMode="numeric"
            defaultValue={rules.ruleEtaMinutes ?? ''}
            placeholder={t.staff.fromAbove}
            onBlur={(e) => {
              const v = blank(e.target.value);
              const n = v === null ? null : Number(v);
              if (n !== rules.ruleEtaMinutes) onChange({ ruleEtaMinutes: n });
            }}
          />
        </label>
        <label className="space-y-1">
          <span className="block text-ink-2">{t.staff.ruleMinOrder}</span>
          <input className={box} inputMode="decimal" defaultValue={rules.ruleMinOrder ?? ''} placeholder={t.staff.fromAbove} onBlur={(e) => blank(e.target.value) !== rules.ruleMinOrder && onChange({ ruleMinOrder: money(e.target.value) })} />
        </label>
        <label className="space-y-1">
          <span className="block text-ink-2">{t.staff.ruleFee}</span>
          <input className={box} inputMode="decimal" defaultValue={rules.ruleDeliveryFee ?? ''} placeholder={t.staff.fromAbove} onBlur={(e) => blank(e.target.value) !== rules.ruleDeliveryFee && onChange({ ruleDeliveryFee: money(e.target.value) })} />
        </label>
        <label className="space-y-1">
          <span className="block text-ink-2">COD</span>
          <select
            className="h-10 rounded border border-line-2 bg-card px-2 text-base"
            defaultValue={rules.ruleCodEnabled === null ? '' : rules.ruleCodEnabled ? '1' : '0'}
            onChange={(e) => onChange({ ruleCodEnabled: e.target.value === '' ? null : e.target.value === '1' })}
          >
            <option value="">{t.staff.fromAbove}</option>
            <option value="1">{t.staff.on}</option>
            <option value="0">{t.staff.off}</option>
          </select>
        </label>
      </div>
    </div>
  );
}

/** "150" → "150.00"; empty → null (from above). */
function money(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : s;
}
