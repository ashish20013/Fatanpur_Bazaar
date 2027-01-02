import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { PrintButton } from '@/components/PrintButton';
import { ApiError } from '@/lib/api';
import { authed } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Rx = {
  consultNumber: string;
  date: string;
  patientName: string;
  patientAge: number;
  patientGender: 'F' | 'M' | 'O';
  diagnosis: string;
  medicines: { name: string; dose: string; when: string; days: number; note?: string }[];
  investigations: string | null;
  advice: string | null;
  followUpDays: number | null;
  doctor: { name: string; qualification: string; regNo: string; council: string };
  version: number;
};

/**
 * v2 P9d-3 (C159) — the prescription, to print or save as PDF. Only its patient and its doctor get it (the API answers
 * 404 to anyone else, the admin included). Never cached, never indexed (/mera is private).
 */
export default async function Page({ params }: { params: Promise<{ no: string }> }): Promise<ReactNode> {
  const [{ no }, lang] = await Promise.all([params, currentLang()]);
  if (!/^DC-\d{8}-\d{4,6}$/.test(no)) notFound();
  const t = pickNs(lang, { consult: nsConsult }).consult;
  let rx: Rx | null;
  try {
    rx = await authed<Rx | null>(`/consultations/${no}/prescription`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  if (!rx) return <p className="fb-card p-4 text-base text-ink-2">{t.rxNone}</p>;
  return (
    <article className="fb-card mx-auto max-w-2xl space-y-4 p-5 print:border-0 print:shadow-none">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
        <div>
          <p className="text-lg font-bold">{rx.doctor.name}</p>
          <p className="text-base text-ink-2">{rx.doctor.qualification}</p>
          <p className="text-sm text-ink-3">
            {rx.doctor.council} · Reg. {rx.doctor.regNo}
          </p>
        </div>
        <div className="text-right text-sm tabular-nums text-ink-3">
          <p>{rx.consultNumber}</p>
          <p>{rx.date}</p>
        </div>
      </header>
      <h1 className="text-xl font-bold">{t.rxTitle}</h1>
      <p className="text-base">
        {rx.patientName} · {rx.patientAge} · {t[rx.patientGender]}
      </p>
      <section>
        <h2 className="text-sm font-semibold uppercase text-ink-3">{t.rxDiag}</h2>
        <p className="text-base">{rx.diagnosis}</p>
      </section>
      {rx.medicines.length ? (
        <section>
          <h2 className="text-sm font-semibold uppercase text-ink-3">{t.rxMeds}</h2>
          <ol className="list-decimal space-y-1 pl-5">
            {rx.medicines.map((m, i) => (
              <li key={i} className="text-base">
                <span className="font-semibold">{m.name}</span> — {m.dose}
                {m.when ? `, ${m.when}` : ''}
                {m.days ? ` · ${t.rxDays(m.days)}` : ''}
                {m.note ? <span className="block text-sm text-ink-2">{m.note}</span> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {rx.investigations ? (
        <section>
          <h2 className="text-sm font-semibold uppercase text-ink-3">{t.rxTests}</h2>
          <p className="text-base">{rx.investigations}</p>
        </section>
      ) : null}
      {rx.advice ? (
        <section>
          <h2 className="text-sm font-semibold uppercase text-ink-3">{t.rxAdvice}</h2>
          <p className="text-base">{rx.advice}</p>
        </section>
      ) : null}
      {rx.followUpDays ? <p className="text-base font-semibold">{t.rxFollow(rx.followUpDays)}</p> : null}
      <p className="border-t border-line pt-3 text-sm text-ink-3">{t.rxNote}</p>
      <PrintButton label={t.rxPrint} />
    </article>
  );
}
