'use client';

import { useCallback, useEffect, useState } from 'react';
import { ACCOUNT_HOLDS, peopleWords } from '@fb/shared-types/dist/accounts';
import type { AccountActionResult, AccountHold, BlockedNumber, PersonRow, Role } from '@fb/shared-types';
import { call, callPaged, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { Badge, buttonClass } from '../ui';
import { Check, Field, inputCls, Notice } from './form-kit';

type Ask = { id: number; what: 'block' | 'remove' };

/** C267 — everybody with an account: find, block, unblock, remove. What a button may do is decided by the server per person. */
export function PeopleAdmin({ lang, canRemove }: { lang: Lang; canRemove: boolean }): React.ReactNode {
  const t = peopleWords[lang];
  const [f, setF] = useState({ q: '', role: '', status: '' });
  const [rows, setRows] = useState<PersonRow[] | null>(null);
  const [page, setPage] = useState({ n: 1, more: false });
  const [ask, setAsk] = useState<Ask | null>(null);
  const [holds, setHolds] = useState<Record<number, AccountHold[]>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ err: string | null; ok: string | null }>({ err: null, ok: null });

  const load = useCallback(
    async (n: number, by: typeof f): Promise<void> => {
      const qs = new URLSearchParams({ page: String(n), ...Object.fromEntries(Object.entries(by).filter(([, v]) => v)) });
      try {
        const r = await callPaged<PersonRow>(`/admin/people?${qs}`);
        setRows((old) => (n === 1 ? r.items : [...(old ?? []), ...r.items]));
        setPage({ n, more: r.hasMore });
      } catch (e) {
        setMsg({ err: errText(e, lang), ok: null });
        setRows((old) => old ?? []);
      }
    },
    [lang],
  );
  useEffect(() => {
    void load(1, { q: '', role: '', status: '' });
  }, [load]);

  async function act(id: number, what: 'block' | 'unblock' | 'remove', body: object): Promise<void> {
    setBusy(true);
    setMsg({ err: null, ok: null });
    try {
      const r = await call<AccountActionResult>(`/admin/people/${id}/${what}`, { method: 'POST', body });
      setHolds((o) => ({ ...o, [id]: r.holds }));
      setMsg({ err: null, ok: [t.done[r.status], r.handedBack ? t.handedBack(r.handedBack) : ''].join(' ').trim() });
      setAsk(null);
      await load(1, f);
    } catch (e) {
      setMsg({ err: errText(e, lang), ok: null });
    } finally {
      setBusy(false);
    }
  }
  const change = (k: 'role' | 'status', v: string): void => {
    const next = { ...f, [k]: v };
    setF(next);
    void load(1, next);
  };

  return (
    <div className="space-y-4">
      <form
        className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          void load(1, f);
        }}
      >
        <Field label={t.search}>
          <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} maxLength={40} className={inputCls} />
        </Field>
        <Field label={t.roleLabel}>
          <select value={f.role} onChange={(e) => change('role', e.target.value)} className={inputCls}>
            <option value="">{t.everyone}</option>
            {(Object.keys(t.roles) as Role[]).map((r) => (
              <option key={r} value={r}>
                {t.roles[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t.statusLabel}>
          <select value={f.status} onChange={(e) => change('status', e.target.value)} className={inputCls}>
            <option value="">{t.status.ALL}</option>
            <option value="ACTIVE">{t.status.ACTIVE}</option>
            <option value="DISABLED">{t.status.DISABLED}</option>
          </select>
        </Field>
        <button type="submit" className={buttonClass('primary', 'md')}>
          {t.find}
        </button>
      </form>
      <Notice err={msg.err} ok={msg.ok} />

      {rows?.length === 0 ? <p className="text-base text-ink-2">{t.none}</p> : null}
      <ul className="divide-y divide-line border-y border-line">
        {rows?.map((p) => (
          <li key={p.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-semibold">
                  {p.name ?? '—'} <span className="font-normal tabular-nums text-ink-2">{p.phone}</span>
                </p>
                <p className="text-sm text-ink-3">
                  {p.isOwner ? t.owner : t.roles[p.role]} · {t.orders(p.deliveredOrders)} · {t.joined} {formatDate(p.joinedAt, lang)} · {t.lastLogin} {p.lastLoginAt ? formatDate(p.lastLoginAt, lang) : t.never}
                </p>
                {p.status === 'DISABLED' && p.blockedAt ? (
                  <p className="text-sm text-danger">
                    {t.blockedBy(p.blockedBy ?? '—', formatDate(p.blockedAt, lang))}
                    {p.blockReason ? `: ${p.blockReason}` : ''}
                  </p>
                ) : null}
                {p.removalAskedAt ? <p className="text-sm text-warn">{t.waiting}</p> : null}
                {holds[p.id]?.length ? (
                  <p className="text-sm text-warn">
                    {t.holds}: {holds[p.id]!.map((h) => ACCOUNT_HOLDS[h][lang]).join(', ')}
                  </p>
                ) : null}
              </div>
              <Badge tone={p.status === 'ACTIVE' ? 'ok' : 'danger'}>{t.status[p.status]}</Badge>
              {p.canBlock ? (
                <div className="flex flex-wrap gap-2">
                  {p.status === 'ACTIVE' ? (
                    <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setAsk({ id: p.id, what: 'block' })}>
                      {t.block}
                    </button>
                  ) : (
                    <button type="button" disabled={busy} className={buttonClass('primary', 'sm')} onClick={() => void act(p.id, 'unblock', {})}>
                      {t.unblock}
                    </button>
                  )}
                  {p.canRemove ? (
                    <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => setAsk({ id: p.id, what: 'remove' })}>
                      {t.remove}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            {ask?.id === p.id ? <AskReason key={ask.what} lang={lang} what={ask.what} busy={busy} onCancel={() => setAsk(null)} onGo={(b) => void act(p.id, ask.what, b)} /> : null}
          </li>
        ))}
      </ul>
      {page.more ? (
        <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void load(page.n + 1, f)}>
          {t.more}
        </button>
      ) : null}
      {canRemove ? <BlockedNumbers lang={lang} stamp={msg.ok} /> : null}
    </div>
  );
}

function AskReason({ lang, what, busy, onCancel, onGo }: { lang: Lang; what: Ask['what']; busy: boolean; onCancel: () => void; onGo: (body: object) => void }): React.ReactNode {
  const t = peopleWords[lang];
  const [reason, setReason] = useState('');
  const [blockNumber, setBlockNumber] = useState(false);
  const removing = what === 'remove';
  return (
    <form
      className="space-y-3 border-l-2 border-danger pl-3"
      onSubmit={(e) => {
        e.preventDefault();
        onGo(removing ? { reason: reason.trim(), blockNumber, confirm: 'REMOVE' } : { reason: reason.trim() });
      }}
    >
      <p className="max-w-prose text-base">{removing ? t.removeNote : t.blockNote}</p>
      <Field label={t.reason}>
        <input autoFocus required minLength={3} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
      </Field>
      {removing ? <Check label={t.blockNumber} checked={blockNumber} onChange={setBlockNumber} /> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || reason.trim().length < 3} className={buttonClass('danger', 'sm')}>
          {removing ? t.remove : t.block}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('ghost', 'sm')}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}

function BlockedNumbers({ lang, stamp }: { lang: Lang; stamp: string | null }): React.ReactNode {
  const t = peopleWords[lang];
  const [list, setList] = useState<BlockedNumber[]>([]);
  const load = useCallback(() => call<BlockedNumber[]>('/admin/people/blocked-numbers').then(setList, () => undefined), []);
  useEffect(() => {
    void load();
  }, [load, stamp]);
  return (
    <section className="space-y-2">
      <h2 className="text-lg">{t.numbers}</h2>
      {list.length ? null : <p className="text-base text-ink-2">{t.numbersNone}</p>}
      <ul className="divide-y divide-line">
        {list.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-base">
            <span>
              <span className="tabular-nums">{n.hint}</span> <span className="text-sm text-ink-3">{[n.reason, formatDate(n.blockedAt, lang), n.by].filter(Boolean).join(' · ')}</span>
            </span>
            <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void call(`/admin/people/blocked-numbers/${n.id}`, { method: 'DELETE' }).then(load, load)}>
              {t.free}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
