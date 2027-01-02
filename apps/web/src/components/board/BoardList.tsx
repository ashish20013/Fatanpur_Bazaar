import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BOARD_PARTS, BOARD_PATH, BOARD_TOPICS, JOB_STAGES, boardHref, needsPoster, landPrice, type BoardKind, type BoardPost, type BoardRights, type BoardWords } from '@fb/shared-types';
import { Icon } from '@/components/icons';
import { JoinButton } from '@/components/JoinButton';
import { MoreRows } from '@/components/MoreRows';
import { CardPhoto } from '@/components/service/CardPhoto';
import { Pagination } from '@/components/list';
import { Trail } from '@/components/Trail';
import { buttonClass } from '@/components/ui';
import { BOARD_SEO, boardPage, boardText, dayText, placeText } from '@/lib/board';
import { authedRaw, getVillages } from '@/lib/data';
import { formatDate } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { buildMetadata } from '@/lib/seo';
import { accessToken, currentLang } from '@/lib/session';
import { PostTalk } from './PostTalk';

export interface BoardListProps {
  searchParams: Promise<{ part?: string; topic?: string; stage?: string; villageId?: string; q?: string; page?: string }>;
}
export const boardListMeta = (kind: BoardKind): Metadata => buildMetadata({ ...BOARD_SEO[kind], path: `/${BOARD_PATH[kind]}` });

/** C273 — one category of the notice board: tabs, a filter that works without scripts, and the posts. */
export async function BoardList({ kind, searchParams }: BoardListProps & { kind: BoardKind }): Promise<ReactNode> {
  const [lang, sp, token] = await Promise.all([currentLang(), searchParams, accessToken()]);
  const w = boardText(lang);
  const path = `/${BOARD_PATH[kind]}`;
  const byVillage = kind === 'KHAD' || kind === 'LAND';
  const now = Object.fromEntries((['part', 'topic', 'stage', 'villageId', 'q'] as const).flatMap((k) => (sp[k] ? [[k, sp[k].slice(0, 60)]] : []))) as Record<string, string>;
  const href = (change: Record<string, string | null>): string => {
    const q = new URLSearchParams(Object.entries({ ...now, ...change }).filter((x): x is [string, string] => Boolean(x[1]))).toString();
    return q ? `${path}?${q}` : path;
  };
  const page = Math.max(1, Math.min(200, Number(sp.page ?? 1) || 1));
  const [list, villages, mayPost] = await Promise.all([boardPage(`/board${href({ page: String(page), perPage: kind === 'KHAD' ? '20' : '24' })}`), byVillage ? getVillages() : [], !needsPoster(kind) || (token ? authedRaw<BoardRights>('/board/rights').then((r) => r.canPost.includes(kind), () => false) : false)]);
  const chips = (key: string, all: readonly string[], label: Record<string, string>, strong = false): ReactNode => (
    <nav aria-label={label[now[key] ?? ''] ?? w.all} className="fb-scroll-x -mx-4 flex gap-2 px-4">
      {[null, ...all].map((v) => {
        const on = (now[key] ?? null) === v;
        return (
          <Link key={v ?? ''} href={href({ [key]: v })} aria-current={on ? 'page' : undefined} className={`inline-flex shrink-0 items-center rounded border px-3 no-underline ${strong ? 'min-h-11 text-base font-semibold' : 'min-h-10 text-sm'} ${on ? 'border-em-700 bg-em-700 text-white' : 'border-line bg-card text-ink-2'}`}>
            {v ? label[v] : w.all}
          </Link>
        );
      })}
    </nav>
  );
  const newHref = `/mera/posts/new/${BOARD_PATH[kind]}`;

  return (
    <div className="mx-auto max-w-3xl space-y-3 px-4 py-4">
      <Trail lang={lang} at={[{ name: w.name[kind], path }]} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-xl font-bold">{w.name[kind]}</h1>
        {!mayPost ? (
          <JoinButton lang={lang} role="CSC" />
        ) : (
          <Link href={token ? newHref : `/login?next=${encodeURIComponent(newHref)}`} prefetch={false} className={`${buttonClass('primary', 'sm')} ml-auto`}>
            <Icon name="plus" size={16} /> {w.add[kind]}
          </Link>
        )}
      </div>
      <p className="text-base text-ink-2">{w.intro[kind]}</p>
      {BOARD_PARTS[kind].length ? chips('part', BOARD_PARTS[kind], w.part, true) : null}
      {kind === 'JOB' ? chips('stage', JOB_STAGES, w.stage) : null}
      {BOARD_TOPICS[kind].length ? chips('topic', BOARD_TOPICS[kind], w.topic) : null}
      <form action={path} method="get" className="flex gap-2">
        {Object.entries(now).map(([k, v]) => (k === (byVillage ? 'villageId' : 'q') ? null : <input key={k} type="hidden" name={k} value={v} />))}
        {byVillage ? (
          <select name="villageId" aria-label={w.village} defaultValue={now.villageId ?? ''} className="h-11 min-w-0 flex-1 rounded border border-line-2 bg-card px-3 text-base">
            <option value="">{w.anyVillage}</option>
            {villages.map((v) => (
              <option key={v.id} value={v.id}>
                {lang === 'hi' ? (v.nameHi ?? v.name) : v.name}
              </option>
            ))}
          </select>
        ) : (
          <input name="q" aria-label={w.search} defaultValue={now.q ?? ''} maxLength={60} placeholder={kind === 'LAWYER' ? `${w.tehsil}, ${w.court}…` : w.search} className="h-11 min-w-0 flex-1 rounded border border-line-2 bg-card px-3 text-base" />
        )}
        <button type="submit" className={buttonClass('secondary', 'md')}>
          {w.search}
        </button>
      </form>
      {needsPoster(kind) ? <p className="rounded bg-a-100 px-3 py-2 text-sm">{w.notGovt}</p> : null}
      {kind === 'LAWYER' ? <p className="text-sm text-ink-3">{w.lawyerNote}</p> : null}

      {list.items.length ? null : <p className="fb-card p-4 text-base text-ink-2">{w.empty[kind]}</p>}
      <ul id="rows" className="fb-list">
        {list.items.map((p) => (
          <li key={p.id}>{kind === 'KHAD' ? <Khad p={p} lang={lang} w={w} signedIn={Boolean(token)} /> : kind === 'LAWYER' ? <Lawyer p={p} w={w} /> : <Row p={p} lang={lang} w={w} />}</li>
        ))}
      </ul>
      {/* the fertiliser rows have buttons of their own, which rows fetched as plain text would not have */}
      {kind === 'KHAD' ? null : <MoreRows id="rows" href={href({})} page={list.meta.page} pages={Math.ceil(list.meta.total / list.meta.perPage)} className="fb-list" />}
      <PagesOf show={kind === 'KHAD'}>
        <Pagination lang={lang} basePath={path} meta={list.meta} query={new URLSearchParams(now).toString()} />
      </PagesOf>
    </div>
  );
}

const PagesOf = ({ show, children }: { show: boolean; children: ReactNode }): ReactNode => (show ? children : <noscript>{children}</noscript>);
const Tag = ({ children }: { children: ReactNode }): ReactNode => <span className="shrink-0 rounded-sm bg-em-50 px-2 py-0.5 text-sm font-semibold text-em-800">{children}</span>;

function Row({ p, lang, w }: { p: BoardPost; lang: Lang; w: BoardWords }): ReactNode {
  const over = p.kind === 'JOB' && p.stage !== 'OPEN';
  const dates = p.stage === 'RESULT' ? [w.resultDate, p.resultDate] : over && p.examDate ? [w.examDate, p.examDate] : [w.lastDate, p.lastDate];
  return (
    <Link href={boardHref(p)} prefetch={false} className="fb-row">
      <CardPhoto photo={p.photo ?? undefined} alt={p.title} />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="block text-body font-semibold text-ink">{p.title}</span>
        <span className="block text-sm text-ink-2">
          {p.land ? `${p.land.area} ${w.unit[p.land.unit]} · ${placeText(p, lang)}` : [p.part ? w.part[p.part] : null, p.org].filter(Boolean).join(' · ')}
        </span>
        {p.land ? (
          <span className="block text-base font-semibold text-em-800">{p.land.price === null ? w.priceTalk : landPrice(p.land.price, lang)}</span>
        ) : dates[1] ? (
          <span className={`block text-sm ${over ? 'text-ink-3' : 'font-semibold text-em-800'}`}>
            {dates[0]}: {dayText(dates[1], lang)}
          </span>
        ) : null}
      </span>
      {over ? <Tag>{w.stage[p.stage!]}</Tag> : null}
      <Icon name="chevron-right" size={18} className="shrink-0 text-ink-3" />
    </Link>
  );
}

function Khad({ p, lang, w, signedIn }: { p: BoardPost; lang: Lang; w: BoardWords; signedIn: boolean }): ReactNode {
  return (
    <article className="flex gap-3 p-3">
      <CardPhoto photo={p.photo ?? undefined} alt={p.title} />
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="flex items-start justify-between gap-2 text-body font-semibold">
          <span>{p.title}</span>
          {p.part ? <Tag>{w.part[p.part]}</Tag> : null}
        </h2>
        <p className="text-sm text-ink-3">
          {placeText(p, lang)} · {formatDate(p.createdAt, lang)}
          {p.by ? ` · ${p.by}` : ''}
        </p>
        {p.body ? <p className="whitespace-pre-line text-base text-ink-2">{p.body}</p> : null}
        <PostTalk p={p} lang={lang} signedIn={signedIn} />
      </div>
    </article>
  );
}

function Lawyer({ p, w }: { p: BoardPost; w: BoardWords }): ReactNode {
  const l = p.lawyer!;
  const line = (label: string, v: string): ReactNode => (
    <div className="flex gap-2">
      <dt className="w-28 shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0">{v}</dd>
    </div>
  );
  return (
    <article className="flex gap-3 p-3">
      <CardPhoto photo={p.photo ?? undefined} alt={p.title} />
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="text-body font-semibold">{p.title}</h2>
        <dl className="space-y-0.5 text-sm">
          {line(w.enrolNo, `${l.enrolNo}, ${l.council}`)}
          {line(w.court, l.court)}
          {line(w.tehsil, `${l.tehsil}, ${l.district}`)}
          {line(w.qualification, l.qualification)}
          {line(w.practice, l.practice)}
        </dl>
      </div>
    </article>
  );
}
