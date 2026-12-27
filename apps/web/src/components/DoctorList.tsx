import Link from 'next/link';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { buttonClass } from './ui';

export type PublicDoctor = { id: number; name: string; qualification: string; speciality: string; depts?: { id: number; nameHi: string; nameEn: string }[]; regNo: string; council: string; experienceYears: number | null; languages: string | null; about: string | null; fee: string; available: boolean };

/** Doctors as the patient sees them: degree, departments, registration, fee. No phone numbers. */
export function DoctorList({ lang, list }: { lang: Lang; list: PublicDoctor[] }): React.ReactNode {
  const t = pickNs(lang, { consult: nsConsult }).consult;
  return (
    <ul className="space-y-2">
      {list.map((d) => (
        <li key={d.id} className="fb-card space-y-1 p-3">
          <p className="text-body font-semibold">{d.name}</p>
          <p className="text-base text-ink-2">
            {d.qualification} · {d.depts?.length ? d.depts.map((x) => (lang === 'hi' ? x.nameHi : x.nameEn)).join(', ') : d.speciality}
            {d.experienceYears ? ` · ${t.years(d.experienceYears)}` : ''}
          </p>
          <p className="text-sm text-ink-3">{t.reg(d.council, d.regNo)}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-body font-bold tabular-nums">{t.fee(d.fee)}</span>
            <Link href={`/doctors/${d.id}`} prefetch={false} className={buttonClass('primary', 'md')}>
              {t.see}
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
