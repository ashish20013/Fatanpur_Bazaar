'use client';

import { useCallback, useEffect, useState } from 'react';
import type { PersonRow } from '@fb/shared-types';
import { TALK_BY, TALK_OF_WORK, TALK_SERVICES, TALK_SPEC, TALK_WATCH, talkByLabel, talkWords, type TalkAdminView, type TalkBy, type TalkRule, type TalkScope, type TalkService, type TalkWatch } from '@fb/shared-types/dist/talk';
import { call, callPaged, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from '../ui';
import { Notice } from './form-kit';

const box = 'mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-base';
const blank = (service: TalkService, scope: TalkScope, refKey = ''): TalkRule => ({ service, scope, refKey, chat: null, call: null, watch: null, handlerId: null });
const same = (a: TalkRule, b: Pick<TalkRule, 'service' | 'scope' | 'refKey'>): boolean => a.service === b.service && a.scope === b.scope && a.refKey === b.refKey;

/** One rule: four choices, saved as they are changed. "As above" (or, for a whole service, what it starts with) = no choice of its own. */
function RuleRow({ rule, lang, handlers, onSaved }: { rule: TalkRule; lang: Lang; handlers?: { id: number; name: string }[]; onSaved?: (r: TalkRule) => void }): React.ReactNode {
  const w = talkWords[lang];
  const spec = TALK_SPEC[rule.service];
  const [r, setR] = useState(rule);
  const [msg, setMsg] = useState<{ err: string | null; ok: string | null }>({ err: null, ok: null });
  useEffect(() => setR(rule), [rule]);
  async function save(next: TalkRule): Promise<void> {
    setR(next);
    try {
      await call('/admin/talk-rules', { method: 'PUT', body: next });
      setMsg({ err: null, ok: w.saved });
      onSaved?.(next);
    } catch (e) {
      setR(rule);
      setMsg({ err: errText(e, lang), ok: null });
    }
  }
  const empty = (k: 'chat' | 'call'): string => (rule.scope === 'ALL' ? talkByLabel(w, lang, rule.service, spec.base[k]) : w.same);
  const by = (k: 'chat' | 'call'): React.ReactNode => (
    <label className="block text-sm text-ink-2">
      {w[k]}
      <select className={box} value={r[k] ?? ''} onChange={(e) => void save({ ...r, [k]: (e.target.value || null) as TalkBy | null })}>
        {rule.scope === 'ALL' ? null : <option value="">{empty(k)}</option>}
        {TALK_BY.map((v) => <option key={v} value={rule.scope === 'ALL' && v === spec.base[k] ? '' : v}>{talkByLabel(w, lang, rule.service, v)}</option>)}
      </select>
    </label>
  );
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {by('chat')}
        {spec.noCall ? <p className="self-end pb-3 text-sm text-ink-3">{w.noCall}</p> : by('call')}
        {spec.private ? null : (
          <label className="block text-sm text-ink-2">
            {w.watch}
            <select className={box} value={r.watch ?? ''} onChange={(e) => void save({ ...r, watch: (e.target.value || null) as TalkWatch | null })}>
              {rule.scope === 'ALL' ? null : <option value="">{w.same}</option>}
              {TALK_WATCH.map((v) => <option key={v} value={rule.scope === 'ALL' && v === 'STUCK' ? '' : v}>{w.watchBy[v]}</option>)}
            </select>
          </label>
        )}
        {handlers ? (
          <label className="block text-sm text-ink-2">
            {w.handler}
            <select className={box} value={r.handlerId ?? ''} onChange={(e) => void save({ ...r, handlerId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{rule.scope === 'ALL' ? w.everybody : w.same}</option>
              {handlers.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      <Notice err={msg.err} ok={msg.ok} />
    </div>
  );
}

/** Global Admin → who talks to whom: every service, its categories, and the people with a rule of their own. */
export function TalkAdmin({ lang, initial }: { lang: Lang; initial: TalkAdminView }): React.ReactNode {
  const w = talkWords[lang];
  const [v, setV] = useState(initial);
  const load = useCallback(() => void call<TalkAdminView>('/admin/talk-rules').then(setV, () => undefined), []);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PersonRow[]>([]);
  const [service, setService] = useState<TalkService>('WORK');
  const [extra, setExtra] = useState<TalkRule[]>([]);
  const rule = (s: TalkService, scope: TalkScope, key = ''): TalkRule => v.rules.find((r) => same(r, { service: s, scope, refKey: key })) ?? blank(s, scope, key);
  const people = [...v.rules.filter((r) => r.scope === 'LISTING'), ...extra.filter((x) => !v.rules.some((r) => same(r, x)))];
  const [names, setNames] = useState<Record<string, string>>({});
  const put = (n: TalkRule): void => setV((o) => ({ ...o, rules: [...o.rules.filter((r) => !same(r, n)), ...(n.chat || n.call || n.watch || n.handlerId ? [n] : [])] }));

  return (
    <div className="space-y-5">
      <div className="max-w-prose space-y-1 text-base text-ink-2">
        <p>{w.lead}</p>
        <p>{w.order}</p>
        <p className="text-sm text-ink-3">{w.watchNote}</p>
      </div>
      {TALK_SERVICES.map((s) => {
        const cats = v.categories[s] ?? [];
        const own = cats.filter((c) => v.rules.some((r) => same(r, { service: s, scope: 'CATEGORY', refKey: c.key }))).length;
        return (
          <section key={s} data-talk={s} className="space-y-3 rounded border border-line bg-card p-4" aria-labelledby={`talk-${s}`}>
            <h2 id={`talk-${s}`} className="text-lg font-bold">{TALK_SPEC[s][lang]}</h2>
            <RuleRow rule={rule(s, 'ALL')} lang={lang} handlers={v.handlers} onSaved={put} />
            {cats.length ? (
              <details>
                <summary className="flex min-h-12 cursor-pointer items-center text-base font-semibold text-em-700">{w.categories} ({own ? `${own} / ` : ''}{cats.length})</summary>
                <ul className="divide-y divide-line">
                  {cats.map((c) => (
                    <li key={c.key} className="space-y-1 py-3">
                      <p className="text-base font-semibold">{c[lang]}</p>
                      <RuleRow rule={rule(s, 'CATEGORY', c.key)} lang={lang} handlers={v.handlers} onSaved={put} />
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
        );
      })}
      <section className="space-y-3 rounded border border-line bg-card p-4" aria-labelledby="talk-people">
        <h2 id="talk-people" className="text-lg font-bold">{w.people}</h2>
        <p className="text-base text-ink-2">{w.peopleLead}</p>
        <form
          className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void callPaged<PersonRow>(`/admin/people?${new URLSearchParams({ q: q.trim() })}`).then((r) => setFound(r.items), () => setFound([]));
          }}
        >
          <label className="block text-sm text-ink-2">
            {w.service}
            <select className={box} value={service} onChange={(e) => setService(e.target.value as TalkService)}>
              {TALK_SERVICES.map((s) => <option key={s} value={s}>{TALK_SPEC[s][lang]}</option>)}
            </select>
          </label>
          <label className="block text-sm text-ink-2">
            {w.find}
            <input className={box} value={q} onChange={(e) => setQ(e.target.value)} minLength={2} />
          </label>
          <button type="submit" disabled={q.trim().length < 2} className={buttonClass('secondary', 'md')}>{w.find}</button>
        </form>
        {found.length ? (
          <ul className="divide-y divide-line rounded border border-line">
            {found.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="flex min-h-12 w-full items-center px-3 text-left text-base hover:bg-g-100"
                  onClick={() => {
                    setNames((n) => ({ ...n, [String(p.id)]: p.name ?? `#${p.id}` }));
                    setExtra((x) => [...x, blank(service, 'LISTING', String(p.id))]);
                    setFound([]);
                    setQ('');
                  }}
                >
                  {p.name ?? `#${p.id}`}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {people.length === 0 ? <p className="text-base text-ink-3">{w.none}</p> : null}
        <ul className="divide-y divide-line">
          {people.map((r) => (
            <li key={`${r.service}:${r.refKey}`} className="space-y-1 py-3">
              <p className="flex flex-wrap items-center justify-between gap-2 text-base">
                <span><b>{v.people[r.refKey] ?? names[r.refKey] ?? `#${r.refKey}`}</b> · {TALK_SPEC[r.service][lang]}</span>
                <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => void call('/admin/talk-rules', { method: 'PUT', body: blank(r.service, 'LISTING', r.refKey) }).then(() => { setExtra((x) => x.filter((y) => !same(y, r))); load(); }, () => undefined)}>{w.clear}</button>
              </p>
              <RuleRow rule={rule(r.service, 'LISTING', r.refKey)} lang={lang} handlers={v.handlers} onSaved={put} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** The same choice on the approval screen, for the one person being approved. */
export function TalkForPerson({ userId, work, lang = 'en' }: { userId: number; work: keyof typeof TALK_OF_WORK; lang?: Lang }): React.ReactNode {
  const w = talkWords[lang];
  const [rules, setRules] = useState<TalkRule[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && !rules) void call<TalkRule[]>(`/admin/talk-rules/person/${userId}`).then(setRules, () => setRules([]));
  }, [open, rules, userId]);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-em-700">{w.approve}</summary>
      {rules ? (
        <ul className="space-y-3 pt-2">
          {TALK_OF_WORK[work].map((s) => (
            <li key={s} className="space-y-1">
              <p className="text-base">{TALK_SPEC[s][lang]}</p>
              <RuleRow rule={rules.find((r) => r.service === s) ?? blank(s, 'LISTING', String(userId))} lang={lang} onSaved={(n) => setRules((o) => [...(o ?? []).filter((r) => r.service !== s), n])} />
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
