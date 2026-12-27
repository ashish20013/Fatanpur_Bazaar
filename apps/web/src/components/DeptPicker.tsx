'use client';

import { useEffect, useState } from 'react';
import type { DoctorDept } from '@fb/shared-types';
import { call } from '@/lib/client';
import type { Lang } from '@/lib/i18n';

/** v2 P14f (C199) — broad department → its small ones; the first picked is the main one, `max` at most. */
export function DeptPicker({ lang, label, first, value, onChange, depts: given, path = '/doctors/depts', max = 5 }: { path?: '/doctors/depts' | '/care/depts'; max?: number; lang: Lang; label: string; first: string; value: number[]; onChange: (ids: number[]) => void; depts?: DoctorDept[] }): React.ReactNode {
  const [depts, setDepts] = useState<DoctorDept[]>(given ?? []);
  const [top, setTop] = useState(0);
  useEffect(() => {
    if (!given) void call<DoctorDept[]>(path).then(setDepts, () => undefined);
  }, [given, path]);
  const name = (d: DoctorDept): string => (lang === 'hi' ? d.nameHi : d.nameEn);
  const chip = (d: DoctorDept): React.ReactNode => {
    const on = value.includes(d.id);
    return (
      <label key={d.id} className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-base ${on ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>
        <input type="checkbox" className="h-5 w-5" checked={on} disabled={!on && value.length >= max} onChange={() => onChange(on ? value.filter((x) => x !== d.id) : [...value, d.id])} />
        {name(d)}
      </label>
    );
  };
  const inside = depts.filter((d) => d.id === top || d.parentId === top);
  const elsewhere = depts.filter((d) => value.includes(d.id) && !inside.includes(d));
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-base">{label}</legend>
      <select aria-label={first} className="h-12 w-full rounded border border-line bg-card px-3 text-body" value={top} onChange={(e) => setTop(Number(e.target.value))}>
        <option value={0}>{first}</option>
        {depts.filter((d) => d.parentId === null).map((d) => (
          <option key={d.id} value={d.id}>
            {name(d)}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap gap-2">
        {elsewhere.map(chip)}
        {inside.map(chip)}
      </div>
    </fieldset>
  );
}
