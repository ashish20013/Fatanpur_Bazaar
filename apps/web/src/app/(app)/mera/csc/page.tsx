import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { BOARD_PATH, needsPoster, type BoardRights } from '@fb/shared-types';
import { CscForm } from '@/components/board/CscForm';
import { KycDocs } from '@/components/KycDocs';
import { buttonClass } from '@/components/ui';
import { boardText } from '@/lib/board';
import { authed } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C273 — who posts schemes and jobs: register, send the papers, see the answer. */
export default async function Page(): Promise<ReactNode> {
  const [lang, rights] = await Promise.all([currentLang(), authed<BoardRights>('/board/rights')]);
  if (!rights.open.some(needsPoster)) notFound();
  const w = boardText(lang);
  const p = rights.poster;
  const may = rights.canPost.filter(needsPoster);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-xl font-bold">{w.cscTitle}</h1>
      {p ? (
        <p role="status" className={`rounded p-3 text-base ${p.status === 'APPROVED' ? 'bg-em-50 text-em-800' : 'bg-a-100'}`}>
          <b>{p.name}</b>: {w.posterStatus[p.status]}
          {p.reason ? `. ${p.reason}` : ''}
        </p>
      ) : may.length ? null : (
        <p className="text-base text-ink-2">{w.cscIntro}</p>
      )}
      {may.length ? (
        <div className="flex flex-wrap gap-2">
          {may.map((k) => (
            <Link key={k} href={`/mera/posts/new/${BOARD_PATH[k]}`} prefetch={false} className={buttonClass('primary', 'lg')}>
              {w.add[k]}
            </Link>
          ))}
          <Link href="/mera/posts" prefetch={false} className={buttonClass('secondary', 'lg')}>
            {w.mine}
          </Link>
        </div>
      ) : null}
      {p?.status === 'PENDING' ? (
        <>
          <p className="text-base">{w.cscPapers}</p>
          <KycDocs lang={lang} kinds={p.kind === 'CSC' ? ['CSC_ID', 'AADHAAR'] : ['AADHAAR']} all />
        </>
      ) : null}
      {!may.length && (!p || p.status === 'REJECTED') ? <CscForm lang={lang} poster={p} /> : null}
    </div>
  );
}
