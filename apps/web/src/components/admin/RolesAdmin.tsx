'use client';

import { useState } from 'react';
import { roleWords, WORK_REVIEW, type PersonWorks, type Work, type WorkState } from '@fb/shared-types/dist/roles';
import type { PersonRow } from '@fb/shared-types';
import { call, callPaged, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { Badge, buttonClass } from '../ui';
import { Field, inputCls, Notice } from './form-kit';

type Ask = { work: Work; on: boolean };

/** C292 — find a person, then switch each kind of work on or off for him. Only the Global Admin gets past the API. */
export function RolesAdmin({ lang }: { lang: Lang }): React.ReactNode {
  const t = roleWords[lang];
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PersonRow[] | null>(null);
  const [who, setWho] = useState<PersonWorks | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ err: string | null; ok: string | null }>({ err: null, ok: null });

  async function run(f: () => Promise<void>, ok: string | null = null): Promise<void> {
    setBusy(true);
    setMsg({ err: null, ok: null });
    try {
      await f();
      setMsg({ err: null, ok });
    } catch (e) {
      setMsg({ err: errText(e, lang), ok: null });
    } finally {
      setBusy(false);
    }
  }
  const open = (id: number): Promise<void> =>
    run(async () => {
      setWho(await call<PersonWorks>(`/admin/people/${id}/works`));
      setFound(null);
      setAsk(null);
    });
  const search = (): Promise<void> =>
    run(async () => {
      const { items } = await callPaged<PersonRow>(`/admin/people?${new URLSearchParams({ q: q.trim() })}`);
      setWho(null);
      if (items.length === 1) await open(items[0]!.id);
      else setFound(items);
    });
  const save = (a: Ask): Promise<void> =>
    run(async () => {
      setWho(await call<PersonWorks>(`/admin/people/${who!.id}/works/${a.work}`, { method: 'PUT', body: { on: a.on, reason: reason.trim() } }));
      setAsk(null);
      setReason('');
    }, t.saved);

  const name = who?.name ?? who?.phone ?? '';
  return (
    <div className="max-w-2xl space-y-4">
      <p className="max-w-prose text-base text-ink-2">{t.lead}</p>
      <form
        className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <Field label={t.search}>
          <input value={q} onChange={(e) => setQ(e.target.value)} required minLength={3} maxLength={40} className={inputCls} />
        </Field>
        <button type="submit" disabled={busy} className={buttonClass('primary', 'md')}>
          {t.find}
        </button>
      </form>
      <Notice err={msg.err} ok={msg.ok} />
      {found?.length === 0 ? <p className="text-base text-ink-2">{t.none}</p> : null}
      {found?.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {found.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => void open(p.id)} className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left">
                <span className="font-semibold">
                  {p.name ?? '—'} <span className="font-normal tabular-nums text-ink-2">{p.phone}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {who ? (
        <section className="space-y-2" aria-label={name}>
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-bold">
            {who.name ?? '—'} <span className="font-normal tabular-nums text-ink-2">{who.phone}</span>
            {who.isOwner ? <Badge tone="ok">{t.owner}</Badge> : null}
            {who.isActive ? null : <Badge tone="danger">{t.blocked}</Badge>}
          </h2>
          <ul className="divide-y divide-line border-y border-line">
            {who.works.map(({ work, state }) => (
              <li key={work} className="space-y-2 py-2">
                <div className="flex min-h-11 items-center gap-3">
                  <span className="flex-1 text-body font-semibold">{t.works[work]}</span>
                  <WorkButton lang={lang} work={work} state={state} locked={!who.isActive || (who.isOwner && work === 'ADMIN')} onAsk={(on) => setAsk({ work, on })} />
                </div>
                {state === 'FORM' ? <p className="max-w-prose text-sm text-ink-2">{t.form}</p> : null}
                {ask?.work === work ? (
                  <form
                    className={`space-y-3 border-l-2 pl-3 ${ask.on ? 'border-em-600' : 'border-danger'}`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save(ask);
                    }}
                  >
                    <p className="max-w-prose text-base">{(ask.on ? t.confirmGive : t.confirmTake)(name, t.works[work])}</p>
                    <Field label={t.reason}>
                      <input autoFocus required minLength={3} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
                    </Field>
                    <div className="flex gap-2">
                      <button type="submit" disabled={busy || reason.trim().length < 3} className={buttonClass(ask.on ? 'primary' : 'danger', 'sm')}>
                        {ask.on ? t.give : t.take}
                      </button>
                      <button type="button" onClick={() => setAsk(null)} className={buttonClass('ghost', 'sm')}>
                        {t.cancel}
                      </button>
                    </div>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function WorkButton({ lang, work, state, locked, onAsk }: { lang: Lang; work: Work; state: WorkState; locked: boolean; onAsk: (on: boolean) => void }): React.ReactNode {
  const t = roleWords[lang];
  if (state === 'FORM') return null;
  if (state === 'WAITING')
    return (
      <a href={WORK_REVIEW[work]} className={buttonClass('secondary', 'sm')}>
        {t.waiting}: {t.review}
      </a>
    );
  if (locked) return state === 'ON' ? <Badge tone="ok">{t.on}</Badge> : null;
  return (
    <>
      {state === 'ON' ? <Badge tone="ok">{t.on}</Badge> : null}
      <button type="button" onClick={() => onAsk(state === 'OFF')} className={buttonClass(state === 'OFF' ? 'primary' : 'secondary', 'sm')} aria-label={`${t.works[work]}: ${state === 'OFF' ? t.give : t.take}`}>
        {state === 'OFF' ? t.give : t.take}
      </button>
    </>
  );
}
