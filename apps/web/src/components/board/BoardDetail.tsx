import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { BOARD_PATH, boardHref, boardIdOf, isFeatureOn, landPrice, type BoardKind, type BoardPost } from '@fb/shared-types';
import { JsonLd } from '@/components/JsonLd';
import { CardPhoto } from '@/components/service/CardPhoto';
import { Trail } from '@/components/Trail';
import { buttonClass } from '@/components/ui';
import { boardPost, boardText, dayText, placeText } from '@/lib/board';
import { getSettings } from '@/lib/data';
import { SITE_URL } from '@/lib/env';
import { formatDate } from '@/lib/format';
import { buildMetadata } from '@/lib/seo';
import { accessToken, currentLang } from '@/lib/session';
import { PostTalk } from './PostTalk';

export interface BoardDetailProps {
  params: Promise<{ slug: string }>;
}

async function load(kind: BoardKind, { params }: BoardDetailProps): Promise<BoardPost> {
  const { slug } = await params;
  const id = boardIdOf(slug);
  const p = id ? await boardPost(id) : notFound();
  if (p.kind !== kind) notFound();
  if (boardHref(p) !== `/${BOARD_PATH[kind]}/${slug}`) permanentRedirect(boardHref(p)); // the title was changed: one address per post
  return p;
}

export async function boardDetailMeta(kind: BoardKind, props: BoardDetailProps): Promise<Metadata> {
  const p = await load(kind, props);
  const w = boardText('hi');
  const about = p.land ? `${p.land.area} ${w.unit[p.land.unit]}, ${placeText(p, 'hi')}, ${p.land.price === null ? w.priceTalk : landPrice(p.land.price, 'hi')}। ${p.body ?? ''}` : `${p.org ? `${p.org}। ` : ''}${p.lastDate ? `${w.lastDate} ${dayText(p.lastDate, 'hi')}। ` : ''}${p.body ?? ''}`;
  // a post still being checked is opened only by its writer and the admin
  return buildMetadata({ title: p.land ? `${p.title}, ${placeText(p, 'hi')}` : p.title, description: about, path: boardHref(p), noindex: Boolean(p.own && p.own.status !== 'LIVE'), type: 'article', publishedTime: p.createdAt });
}

/** Open vacancies are read by job search engines; a closed one must not be offered to them. */
function jobLd(p: BoardPost): Record<string, unknown> | null {
  if (p.stage !== 'OPEN' || !p.org || !p.lastDate) return null;
  return {
    '@context': 'https://schema.org', '@type': 'JobPosting', title: p.title, url: `${SITE_URL}${boardHref(p)}`, datePosted: p.createdAt.slice(0, 10), validThrough: `${p.lastDate}T23:59:59+05:30`,
    description: [p.body, p.eligibility, p.papers].filter(Boolean).join('\n'),
    hiringOrganization: { '@type': 'Organization', name: p.org, ...(p.linkUrl ? { sameAs: new URL(p.linkUrl).origin } : {}) },
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', ...(p.villageText ? { addressLocality: p.villageText } : {}), addressRegion: 'Uttar Pradesh', addressCountry: 'IN' } },
  };
}

/** C273 — one scheme, one vacancy, one piece of land. */
export async function BoardDetail({ kind, ...props }: BoardDetailProps & { kind: BoardKind }): Promise<ReactNode> {
  const [p, lang, token, settings] = await Promise.all([load(kind, props), currentLang(), accessToken(), getSettings()]);
  const w = boardText(lang);
  const path = `/${BOARD_PATH[kind]}`;
  const chatOn = isFeatureOn(settings.raw, 'support_chat');
  const line = (label: string, v: string | null | undefined): ReactNode =>
    v ? (
      <div className="flex gap-3 py-2">
        <dt className="w-32 shrink-0 text-ink-3">{label}</dt>
        <dd className="min-w-0 whitespace-pre-line">{v}</dd>
      </div>
    ) : null;
  const out = (href: string | null, label: string, main = false): ReactNode =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass(main ? 'primary' : 'secondary', 'lg')}>
        {label}
      </a>
    ) : null;
  const ld = kind === 'JOB' ? jobLd(p) : null;
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      {ld ? <JsonLd data={ld} /> : null}
      <Trail lang={lang} at={[{ name: w.name[kind], path }, { name: p.title, path: boardHref(p) }]} />
      {p.own && p.own.status !== 'LIVE' ? <p role="status" className="rounded bg-a-100 px-3 py-2 text-base">{w.status[p.own.status]}</p> : null}
      <CardPhoto photo={p.photo ?? undefined} alt={p.title} big />
      <div className="space-y-1">
        <h1 className="text-xl font-bold">{p.title}</h1>
        {p.land ? <p className="text-lg font-bold text-em-800">{p.land.price === null ? w.priceTalk : landPrice(p.land.price, lang)}</p> : null}
        <p className="text-base text-ink-2">
          {[p.part ? w.part[p.part] : null, p.topic ? w.topic[p.topic] : null, p.stage && p.stage !== 'OPEN' ? w.stage[p.stage] : null].filter(Boolean).join(' · ')}
        </p>
      </div>
      {p.land ? null : <p className="rounded bg-a-100 px-3 py-2 text-sm">{w.notGovt}</p>}
      <dl className="fb-list px-3 text-base">
        {line(w.area, p.land ? `${p.land.area} ${w.unit[p.land.unit]}` : null)}
        {line(kind === 'JOB' ? w.place : w.village, placeText(p, lang))}
        {line(w.org, p.org)}
        {line(w.lastDate, p.lastDate ? `${dayText(p.lastDate, lang)}${p.stage && p.stage !== 'OPEN' ? ` (${w.closed})` : ''}` : null)}
        {line(w.admitDate, dayText(p.admitDate, lang))}
        {line(w.examDate, dayText(p.examDate, lang))}
        {line(w.resultDate, dayText(p.resultDate, lang))}
        {line(w.details, p.body)}
        {line(kind === 'SCHEME' || kind === 'JOB' ? w.eligibility[kind] : '', p.eligibility)}
        {line(w.papersNeeded, p.papers)}
      </dl>
      {p.land ? (
        <div className="space-y-2">
          <p className="text-sm text-em-700">{w.gpsProof(p.land.accuracyM)}</p>
          {out(`https://www.google.com/maps/search/?api=1&query=${p.land.lat},${p.land.lng}`, w.onMap)}
          <p className="rounded bg-a-100 px-3 py-2 text-sm">{w.landWarn}</p>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {out(p.resultUrl, w.seeResult, true)}
          {out(p.admitUrl, w.admitCard, !p.resultUrl)}
          {out(p.linkUrl, w.official, !p.resultUrl && !p.admitUrl)}
          {chatOn ? (
            <a href={`/chat?msg=${encodeURIComponent(p.title)}`} className={buttonClass('ghost', 'lg')}>
              {w.ask}
            </a>
          ) : null}
        </div>
      )}
      {kind === 'JOB' && p.part === 'PRIVATE' ? <p className="text-sm font-semibold text-danger">{w.noMoney}</p> : null}
      <PostTalk p={p} lang={lang} signedIn={Boolean(token)} chatOn={chatOn} />
      <p className="text-sm text-ink-3">
        {w.by}: {[p.by, formatDate(p.createdAt, lang)].filter(Boolean).join(' · ')}
        {p.expiresAt ? ` · ${w.goes(dayText(p.expiresAt, lang))}` : ''}
      </p>
    </div>
  );
}
