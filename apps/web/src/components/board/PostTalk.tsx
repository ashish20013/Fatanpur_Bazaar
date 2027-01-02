'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { canBeReported, type BoardPost, type ChatView } from '@fb/shared-types';
import { boardWords } from '@fb/shared-types/dist/board-words';
import { call, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';

/** What a reader can say about a post: still there or finished, write to the seller, "this is wrong". */
export function PostTalk({ p, lang, signedIn, chatOn = false }: { p: BoardPost; lang: Lang; signedIn: boolean; chatOn?: boolean }): React.ReactNode {
  const w = boardWords[lang];
  const router = useRouter();
  const [votes, setVotes] = useState(p.votes);
  const [ask, setAsk] = useState(false);
  const [told, setTold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function act(fn: () => Promise<void>): Promise<void> {
    if (!signedIn) return router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  const vote = (stillThere: boolean): void => void act(async () => setVotes((await call<BoardPost>(`/board/posts/${p.id}/vote`, { method: 'POST', body: { stillThere } })).votes));
  const chat = (): void => void act(async () => router.push(`/mera/chats/${(await call<ChatView>(`/chats/land/${p.id}`, { method: 'POST', body: {} })).id}`));
  const report = (): void =>
    void act(async () => {
      await call(`/board/posts/${p.id}/report`, { method: 'POST', body: {} });
      setAsk(false);
      setTold(true);
    });

  const said = votes ? [votes.yes ? w.saidThere(votes.yes) : '', votes.no ? w.saidGone(votes.no) : '', votes.lastAt ? w.lastSaid(formatDate(votes.lastAt, lang)) : ''].filter(Boolean).join(' · ') : '';
  return (
    <div className="space-y-2">
      {said ? <p className={`text-sm ${votes && votes.no > votes.yes ? 'text-danger' : 'text-em-700'}`}>{said}</p> : null}
      {p.mine ? (
        <a href={`/mera/posts#p${p.id}`} className={buttonClass('secondary', 'sm')}>
          {w.mine}
        </a>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {votes ? (
            <>
              <button type="button" disabled={busy} aria-pressed={votes.mine === true} onClick={() => vote(true)} className={buttonClass(votes.mine === true ? 'primary' : 'secondary', 'sm')}>
                {w.there}
              </button>
              <button type="button" disabled={busy} aria-pressed={votes.mine === false} onClick={() => vote(false)} className={buttonClass(votes.mine === false ? 'primary' : 'secondary', 'sm')}>
                {w.gone}
              </button>
            </>
          ) : null}
          {p.kind === 'LAND' && chatOn ? (
            <button type="button" disabled={busy} onClick={chat} className={buttonClass('primary', 'lg')}>
              {w.chat}
            </button>
          ) : null}
          {canBeReported(p.kind) && !told && !ask ? (
            <button type="button" disabled={busy} onClick={() => setAsk(true)} className={`${buttonClass('ghost', 'sm')} text-ink-3`}>
              {w.wrong}
            </button>
          ) : null}
        </div>
      )}
      {ask ? (
        <div className="flex flex-wrap items-center gap-2 rounded bg-a-100 px-3 py-2">
          <p className="text-base">{w.wrongAsk}</p>
          <button type="button" disabled={busy} onClick={report} className={buttonClass('danger', 'sm')}>
            {w.wrong}
          </button>
          <button type="button" disabled={busy} onClick={() => setAsk(false)} className={buttonClass('ghost', 'sm')}>
            {lang === 'hi' ? 'नहीं' : 'No'}
          </button>
        </div>
      ) : null}
      {told ? <p role="status" className="text-sm text-em-700">{w.wrongDone}</p> : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
    </div>
  );
}
