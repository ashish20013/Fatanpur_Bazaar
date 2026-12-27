import { notFound, permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { RateBoardView } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { JsonLd } from '@/components/JsonLd';
import { ApiError, publicApi } from '@/lib/api';
import { pickNs } from '@/lib/i18n/pick';
import { rates as nsRates } from '@/lib/i18n/ns/rates';
import { breadcrumbLd, buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export const revalidate = 300;

type Params = { params: Promise<{ slug: string }> };

async function load(slug: string): Promise<RateBoardView | null> {
  if (!/^[a-z][a-z-]{1,39}$/.test(slug)) return null;
  try {
    return await publicApi<RateBoardView>(`/rates/${slug}`, 300);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

const fmtDay = (d: string, lang: 'hi' | 'en'): string => new Date(`${d}T00:00:00+05:30`).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const inr = (v: string): string => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const b = await load(slug);
  if (PAIR.includes(slug)) return buildMetadata({ title: 'खेती और मंडी के भाव आज', description: 'आज मंडी में फ़सल का भाव और बीज, खाद, दवा के दाम — फतनपुर बाज़ार, रानीगंज, प्रतापगढ़।', path: '/bhav/kheti' });
  if (!b) return buildMetadata({ title: 'नहीं मिला', description: 'यह पेज नहीं मिला', path: `/bhav/${slug}`, noindex: true });
  return buildMetadata({ title: `${b.nameHi} आज`, description: b.introHi ?? b.nameHi, path: `/bhav/${b.slug}` });
}

/** C224 — farm and mandi rates are one page: /bhav/kheti shows both (whichever is switched on). */
const PAIR = ['mandi', 'kheti'];

/** v2 P9a (C152) — a rate board: today's list (typed by admin/supervisor) and the last 7 days. Server-rendered, no client JS. */
export default async function Page({ params }: Params): Promise<ReactNode> {
  const { slug } = await params;
  if (slug === 'mandi') permanentRedirect('/bhav/kheti');
  const [lang, ...found] = await Promise.all([currentLang(), ...(slug === 'kheti' ? PAIR : [slug]).map(load)]);
  const boards = found.filter((b) => b !== null);
  const b = boards[0];
  if (!b) notFound();
  const t = pickNs(lang, { rates: nsRates }).rates;
  const nm = (x: RateBoardView): string => (lang === 'hi' ? x.nameHi : x.nameEn);
  const name = boards.length > 1 ? t.both : nm(b);
  const crumbs = [
    { name: t.home, path: '/' },
    { name, path: `/bhav/${slug}` },
  ];
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <JsonLd data={breadcrumbLd(crumbs)} />
      <Breadcrumbs items={crumbs} />
      <h1 className="text-xl font-bold">{name}</h1>
      {boards.length > 1 ? (
        <nav aria-label={name} className="flex gap-2">
          {boards.map((x) => (
            <a key={x.slug} href={`#${x.slug}`} className="inline-flex h-11 items-center rounded-full border border-em-700 px-4 text-base font-semibold text-em-800 no-underline">
              {nm(x)}
            </a>
          ))}
        </nav>
      ) : null}
      {boards.map((x) => (
        <Board key={x.slug} b={x} lang={lang} heading={boards.length > 1 ? nm(x) : null} />
      ))}
      <p className="text-sm text-ink-3">{t.note}</p>
    </div>
  );
}

function Board({ b, lang, heading }: { b: RateBoardView; lang: 'hi' | 'en'; heading: string | null }): ReactNode {
  const t = pickNs(lang, { rates: nsRates }).rates;
  return (
    <section id={b.slug} className="scroll-mt-20 space-y-3">
      {heading ? <h2 className="text-lg font-bold">{heading}</h2> : null}
      <p className="text-base text-ink-2">{lang === 'hi' ? b.introHi : b.introEn}</p>
      {b.updatedOn ? <p className="text-sm text-ink-3">{t.updated(fmtDay(b.updatedOn, lang))}</p> : null}
      {b.items.length === 0 ? (
        <p className="fb-card p-4 text-base text-ink-2">{t.empty}</p>
      ) : (
        <ul className="space-y-2">
          {b.items.map((i) => (
            <li key={i.id} className="fb-card p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-base font-semibold">{lang === 'hi' ? i.nameHi : i.nameEn}</p>
                <p className="text-lg font-bold tabular-nums">
                  {i.rate ? inr(i.rate) : <span className="text-base font-normal text-ink-3">{t.noRate}</span>}
                  <span className="ml-1 text-sm font-normal text-ink-3">{t.per(lang === 'hi' ? i.unitHi : i.unitEn)}</span>
                </p>
              </div>
              {i.rateDate ? (
                <p className="text-sm text-ink-3">
                  {t.changed}: {fmtDay(i.rateDate, lang)}
                </p>
              ) : null}
              {i.noteHi && lang === 'hi' ? <p className="text-sm text-ink-2">{i.noteHi}</p> : null}
              {i.trend.length > 1 ? (
                <details className="mt-1">
                  <summary className="cursor-pointer text-sm font-semibold text-em-700">{t.last7}</summary>
                  <ul className="mt-1 grid grid-cols-2 gap-x-4 text-sm tabular-nums sm:grid-cols-4">
                    {i.trend.map((p) => (
                      <li key={p.date} className="flex justify-between gap-2">
                        <span className="text-ink-3">{fmtDay(p.date, lang)}</span>
                        <span>{inr(p.rate)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
