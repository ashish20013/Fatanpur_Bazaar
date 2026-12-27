import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { sayTime, type CareCentreCard } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { JoinButton } from '@/components/JoinButton';
import { CardPhoto, RatingLine } from '@/components/service/CardPhoto';
import { JsonLd } from '@/components/JsonLd';
import { buttonClass } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { pickNs } from '@/lib/i18n/pick';
import { care as nsCare } from '@/lib/i18n/ns/care';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';
type Dept = { id: number; parentId: number | null; slug: string; nameHi: string; nameEn: string };
const input = 'h-12 w-full rounded border border-line-2 bg-card px-3 text-body';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'अस्पताल: डॉक्टर, बेड, आईसीयू के दाम और एम्बुलेंस', description: 'रानीगंज, प्रतापगढ़ के अस्पताल एक जगह। डॉक्टर को दिखाने की फ़ीस, ऑपरेशन, बेड और आईसीयू के दाम देखें, समय बुक करें या एम्बुलेंस बुलाएँ।', path: '/hospital' });
}

/** v2 P14i (C218) — hospitals by department or name. A plain form: it works before any script has loaded. */
export default async function Page({ searchParams }: { searchParams: Promise<{ dept?: string; q?: string }> }): Promise<ReactNode> {
  const [lang, sp] = await Promise.all([currentLang(), searchParams]);
  const m = pickNs(lang, { m: nsCare }).m;
  const dept = /^[a-z0-9-]{2,60}$/.test(sp.dept ?? '') ? sp.dept! : '';
  const q = String(sp.q ?? '').trim().slice(0, 60);
  const [list, depts] = await Promise.all([api<CareCentreCard[]>(`/care/centres?${new URLSearchParams({ kind: 'HOSPITAL', ...(dept ? { dept } : {}), ...(q ? { q } : {}) }).toString()}`, { revalidate: 0 }), api<Dept[]>('/care/depts', { revalidate: 300 })]).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const name = (d: { nameHi: string; nameEn: string }): string => (lang === 'hi' ? d.nameHi : d.nameEn);
  const crumbs = [{ name: lang === 'hi' ? 'होम' : 'Home', path: '/' }, { name: m.hTitle, path: '/hospital' }];
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <div className="flex items-start gap-3">
        <h1 className="text-xl font-bold">{m.hTitle}</h1>
        <JoinButton lang={lang} role="SELLER" slug="aspatal" label={m.hJoin} />
      </div>
      <p className="text-base text-ink-2">{m.hLead}</p>
      <p className="rounded border border-danger p-3 text-base font-semibold">{m.sos}</p>
      <form action="/hospital" className="space-y-2">
        <label className="block text-base">
          {m.hDept}
          <select name="dept" defaultValue={dept} className={`mt-1 ${input}`}>
            <option value="">{m.hAllDepts}</option>
            {depts.filter((d) => d.parentId === null).map((d) => (
              <optgroup key={d.id} label={name(d)}>
                <option value={d.slug}>{name(d)}</option>
                {depts.filter((x) => x.parentId === d.id).map((x) => <option key={x.id} value={x.slug}>{name(x)}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <input type="search" name="q" defaultValue={q} maxLength={60} aria-label={m.hSearch} placeholder={m.hSearch} className={input} />
          <button type="submit" className={buttonClass('primary', 'md')}>{m.find}</button>
        </div>
      </form>
      {list.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((h) => (
            <li key={h.id} className="flex flex-col gap-1 rounded border border-line bg-card p-4 text-base">
              <div className="flex gap-3">
                <CardPhoto photo={h.photo} alt={h.name} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-bold">{h.name}</h2>
                  <RatingLine rating={h.rating} lang={lang} />
                </div>
              </div>
              {h.address ? <p className="text-ink-2">{h.address}</p> : null}
              <p className="font-semibold text-em-700">{[h.emergency ? m.hEmergency : m.hours(sayTime(h.openFrom, lang), sayTime(h.openTo, lang)), h.ambulanceFee !== null ? m.hAmbulance : ''].filter(Boolean).join(' · ')}{h.isOpen ? '' : ` · ${m.shut}`}</p>
              {h.depts.length ? <p>{h.depts.slice(0, 6).map(name).join(', ')}</p> : null}
              {h.about ? <p className="text-sm text-ink-2">{h.about}</p> : null}
              <Link href={`/hospital/${h.id}`} className={`${buttonClass('secondary', 'md', true)} mt-auto`} aria-label={`${m.hOpen}: ${h.name}`}>{m.hOpen}</Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fb-card p-4 text-base">{dept || q ? m.hNone : m.hNoneYet}</p>
      )}
    </div>
  );
}
