import Link from 'next/link';
import type { ReactNode } from 'react';
import { TableWrap, Td, Th } from '@/components/admin/table';
import { Field, LoadError, inputCls } from '@/components/admin/form-kit';
import { Pagination } from '@/components/list';
import { buttonClass } from '@/components/ui';
import { apiPaged } from '@/lib/api';
import { getMe } from '@/lib/data';
import { formatDate } from '@/lib/format';
import { dict } from '@/lib/i18n';
import { accessToken, staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * v2 P2.3 — records. Two views:
 *  • Changes  — audit_logs: the business record with before/after (audit.view permission).
 *  • Activity — activity_logs: every write by anyone (GLOBAL admin only; the API enforces it too).
 * A plain GET form: works without JavaScript, the filters live in the URL, so a link can be shared.
 */

interface AuditRow {
  id: number;
  action: string;
  entity: string | null;
  entityId: string | null;
  actorRole: string | null;
  actor: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  createdAt: string;
}

interface ActivityRow {
  id: number;
  actorId: number | null;
  actorRole: string | null;
  actor: string | null;
  actorPhone: string | null;
  method: string;
  route: string;
  path: string;
  status: number;
  durationMs: number | null;
  platform: string | null;
  ip: string | null;
  body: unknown;
  createdAt: string;
}

type Sp = Record<string, string | undefined>;

const ROLES = [
  'GLOBAL_ADMIN',
  'ADMIN',
  'SUPERVISOR',
  'DELIVERY_BOY',
  'SELLER',
  'WORKER',
  'CUSTOMER',
] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Only known filter keys travel to the API — never the raw search string. */
function filterQuery(sp: Sp, keys: readonly string[]): string {
  const q = new URLSearchParams();
  for (const k of keys) {
    const v = sp[k]?.trim();
    if (!v) continue;
    if ((k === 'from' || k === 'to') && !DATE.test(v)) continue;
    q.set(k, v.slice(0, 80));
  }
  return q.toString();
}

const AUDIT_KEYS = ['from', 'to', 'phone', 'role', 'action'] as const;
const ACTIVITY_KEYS = ['from', 'to', 'phone', 'role', 'route', 'method', 'status'] as const;

export default async function Page({ searchParams }: { searchParams: Promise<Sp> }): Promise<ReactNode> {
  const [lang, sp, token, me] = await Promise.all([staffLang(), searchParams, accessToken(), getMe()]);
  const t = dict(lang).logs;
  const global = me?.isGlobalAdmin === true;
  const tab: 'changes' | 'activity' = global && sp.tab === 'activity' ? 'activity' : 'changes';
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const keys = tab === 'activity' ? ACTIVITY_KEYS : AUDIT_KEYS;
  const query = filterQuery(sp, keys);
  const tabQuery = tab === 'activity' ? `tab=activity${query ? `&${query}` : ''}` : query;

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.title}</h1>
      {global ? (
        <nav className="flex flex-wrap gap-2" aria-label={t.title}>
          <Link
            href="/admin/audit"
            className={buttonClass(tab === 'changes' ? 'primary' : 'secondary', 'sm')}
            aria-current={tab === 'changes' ? 'page' : undefined}
          >
            {t.tabChanges}
          </Link>
          <Link
            href="/admin/audit?tab=activity"
            className={buttonClass(tab === 'activity' ? 'primary' : 'secondary', 'sm')}
            aria-current={tab === 'activity' ? 'page' : undefined}
          >
            {t.tabActivity}
          </Link>
        </nav>
      ) : null}
      <p className="text-base text-ink-2">{tab === 'activity' ? t.activityHint : t.changesHint}</p>
      <Filters tab={tab} sp={sp} lang={lang} />
      {tab === 'activity' ? (
        <ActivityTable
          path={`/admin/activity-logs?${query ? `${query}&` : ''}page=${page}`}
          token={token}
          lang={lang}
          pageQuery={tabQuery}
        />
      ) : (
        <ChangesTable
          path={`/admin/audit-logs?${query ? `${query}&` : ''}page=${page}`}
          token={token}
          lang={lang}
          pageQuery={tabQuery}
        />
      )}
    </div>
  );
}

function Filters({ tab, sp, lang }: { tab: 'changes' | 'activity'; sp: Sp; lang: 'hi' | 'en' }): ReactNode {
  const t = dict(lang).logs;
  return (
    <form
      method="get"
      action="/admin/audit"
      className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-card p-3 lg:grid-cols-4"
    >
      {tab === 'activity' ? <input type="hidden" name="tab" value="activity" /> : null}
      <Field label={t.from}>
        <input type="date" name="from" defaultValue={sp.from ?? ''} className={inputCls} />
      </Field>
      <Field label={t.to}>
        <input type="date" name="to" defaultValue={sp.to ?? ''} className={inputCls} />
      </Field>
      <div className="col-span-2 lg:col-span-1">
        <Field label={t.phone}>
          <input
            type="tel"
            inputMode="numeric"
            name="phone"
            defaultValue={sp.phone ?? ''}
            maxLength={13}
            className={inputCls}
          />
        </Field>
      </div>
      <Field label={t.role}>
        <select name="role" defaultValue={sp.role ?? ''} className={inputCls}>
          <option value="">{t.anyRole}</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </Field>
      {tab === 'changes' ? (
        <div className="col-span-2 lg:col-span-1">
          <Field label={t.action}>
            <input name="action" defaultValue={sp.action ?? ''} maxLength={60} className={inputCls} />
          </Field>
        </div>
      ) : (
        <>
          <div className="col-span-2 lg:col-span-1">
            <Field label={t.route}>
              <input name="route" defaultValue={sp.route ?? ''} maxLength={80} className={inputCls} />
            </Field>
          </div>
          <Field label={t.method}>
            <select name="method" defaultValue={sp.method ?? ''} className={inputCls}>
              <option value="">{t.any}</option>
              {['POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t.result}>
            <select name="status" defaultValue={sp.status ?? ''} className={inputCls}>
              <option value="">{t.any}</option>
              <option value="2xx">{t.ok}</option>
              <option value="4xx">{t.refused}</option>
              <option value="5xx">{t.failed}</option>
            </select>
          </Field>
        </>
      )}
      <div className="col-span-2 flex items-end gap-2 lg:col-span-1">
        <button type="submit" className={buttonClass('primary', 'md')}>
          {t.search}
        </button>
        <Link
          href={tab === 'activity' ? '/admin/audit?tab=activity' : '/admin/audit'}
          className={buttonClass('ghost', 'md')}
        >
          {t.clear}
        </Link>
      </div>
    </form>
  );
}

function Json({ label, value }: { label: string; value: unknown }): ReactNode {
  if (value === null || value === undefined) return null;
  return (
    <div className="min-w-0">
      <div className="text-sm font-semibold text-ink-2">{label}</div>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-paper p-2 text-xs">
        {JSON.stringify(value, null, 1)}
      </pre>
    </div>
  );
}

function ChangeDetails({ a, lang }: { a: AuditRow; lang: 'hi' | 'en' }): ReactNode {
  const t = dict(lang).logs;
  if (!a.before && !a.after) return <span className="font-mono text-xs text-ink-3">{a.ip ?? '—'}</span>;
  return (
    <details>
      <summary className="cursor-pointer text-em-700">{t.details}</summary>
      <div className="mt-2 grid gap-2">
        <Json label={t.before} value={a.before} />
        <Json label={t.after} value={a.after} />
        {a.ip ? <div className="font-mono text-xs text-ink-3">IP {a.ip}</div> : null}
      </div>
    </details>
  );
}

async function ChangesTable({
  path,
  token,
  lang,
  pageQuery,
}: {
  path: string;
  token: string | null | undefined;
  lang: 'hi' | 'en';
  pageQuery: string;
}): Promise<ReactNode> {
  const t = dict(lang).logs;
  const res = await apiPaged<AuditRow>(path, { token: token ?? undefined }).catch(() => null);
  if (!res) return <LoadError what={t.loadError} href="/admin/audit" />;
  if (!res.items.length) return <p className="rounded-lg bg-card p-4 text-base text-ink-2">{t.none}</p>;
  return (
    <>
      <p className="text-sm text-ink-3">{t.total.replace('{n}', String(res.meta.total))}</p>
      <ul className="space-y-2 md:hidden">
        {res.items.map((a) => (
          <li key={a.id} className="space-y-1 rounded-lg border border-line bg-card p-3">
            <div className="font-mono text-sm font-semibold break-all">{a.action}</div>
            <div className="text-sm">
              {a.actor ?? '—'} <span className="text-ink-3">{a.actorRole ?? ''}</span>
            </div>
            {a.entity ? (
              <div className="font-mono text-sm text-ink-2 break-all">{`${a.entity}#${a.entityId ?? ''}`}</div>
            ) : null}
            <div className="text-sm text-ink-3">{formatDate(a.createdAt, lang)}</div>
            <ChangeDetails a={a} lang={lang} />
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <TableWrap>
          <thead>
            <tr>
              <Th>{t.when}</Th>
              <Th>{t.who}</Th>
              <Th>{t.what}</Th>
              <Th>{t.target}</Th>
              <Th>{t.details}</Th>
            </tr>
          </thead>
          <tbody>
            {res.items.map((a) => (
              <tr key={a.id} className="align-top">
                <Td className="whitespace-nowrap">{formatDate(a.createdAt, lang)}</Td>
                <Td>
                  {a.actor ?? '—'}
                  <div className="text-xs text-ink-3">{a.actorRole ?? ''}</div>
                </Td>
                <Td className="font-mono text-sm">{a.action}</Td>
                <Td className="font-mono text-sm">{a.entity ? `${a.entity}#${a.entityId ?? ''}` : '—'}</Td>
                <Td>
                  <ChangeDetails a={a} lang={lang} />
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </div>
      <Pagination lang={lang} basePath="/admin/audit" meta={res.meta} query={pageQuery} />
    </>
  );
}

function statusTone(s: number): string {
  if (s >= 500) return 'text-danger';
  if (s >= 400) return 'text-warn';
  return 'text-ok';
}

function who(a: ActivityRow, guest: string): string {
  return a.actorId ? (a.actor ?? `#${a.actorId}`) : guest;
}

function ActivityDetails({ a, lang }: { a: ActivityRow; lang: 'hi' | 'en' }): ReactNode {
  const t = dict(lang).logs;
  return (
    <details>
      <summary className="cursor-pointer text-em-700">{t.details}</summary>
      <div className="mt-2 grid gap-1 text-xs">
        <div className="font-mono break-all">{a.path}</div>
        <div className="text-ink-3">
          {t.where}: {a.ip ?? '—'} · {a.platform ?? '—'} · {a.durationMs ?? '—'} ms
        </div>
        <Json label={t.sent} value={a.body} />
      </div>
    </details>
  );
}

async function ActivityTable({
  path,
  token,
  lang,
  pageQuery,
}: {
  path: string;
  token: string | null | undefined;
  lang: 'hi' | 'en';
  pageQuery: string;
}): Promise<ReactNode> {
  const t = dict(lang).logs;
  const res = await apiPaged<ActivityRow>(path, { token: token ?? undefined }).catch(() => null);
  if (!res) return <LoadError what={t.loadError} href="/admin/audit?tab=activity" />;
  if (!res.items.length) return <p className="rounded-lg bg-card p-4 text-base text-ink-2">{t.none}</p>;
  return (
    <>
      <p className="text-sm text-ink-3">{t.total.replace('{n}', String(res.meta.total))}</p>
      <ul className="space-y-2 md:hidden">
        {res.items.map((a) => (
          <li key={a.id} className="space-y-1 rounded-lg border border-line bg-card p-3">
            <div className="flex items-start justify-between gap-2">
              <span className="font-mono text-sm font-semibold break-all">{`${a.method} ${a.route.replace(/^\/v1/, '')}`}</span>
              <span className={`font-mono text-sm font-semibold ${statusTone(a.status)}`}>{a.status}</span>
            </div>
            <div className="text-sm">
              {who(a, t.guest)}{' '}
              <span className="text-ink-3">{[a.actorRole, a.actorPhone].filter(Boolean).join(' · ')}</span>
            </div>
            <div className="text-sm text-ink-3">{formatDate(a.createdAt, lang)}</div>
            <ActivityDetails a={a} lang={lang} />
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <TableWrap>
          <thead>
            <tr>
              <Th>{t.when}</Th>
              <Th>{t.who}</Th>
              <Th>{t.what}</Th>
              <Th>{t.result}</Th>
              <Th>{t.details}</Th>
            </tr>
          </thead>
          <tbody>
            {res.items.map((a) => (
              <tr key={a.id} className="align-top">
                <Td className="whitespace-nowrap">{formatDate(a.createdAt, lang)}</Td>
                <Td>
                  {who(a, t.guest)}
                  <div className="text-xs text-ink-3">
                    {[a.actorRole, a.actorPhone].filter(Boolean).join(' · ')}
                  </div>
                </Td>
                <Td className="font-mono text-sm">
                  {a.method} {a.route.replace(/^\/v1/, '')}
                </Td>
                <Td className={`font-mono text-sm font-semibold ${statusTone(a.status)}`}>{a.status}</Td>
                <Td>
                  <ActivityDetails a={a} lang={lang} />
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </div>
      <Pagination lang={lang} basePath="/admin/audit" meta={res.meta} query={pageQuery} />
    </>
  );
}
