'use client';

import Link from 'next/link';
import { useState } from 'react';
import { call } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { EmptyState, Badge, buttonClass } from '../ui';
import { useAdminAction } from './admin-client';
import { Notice, inputCls } from './form-kit';

export interface PartnerAppRow {
  id: number;
  userId: number;
  phone: string;
  currentRole: string;
  requestedRole: 'SELLER' | 'WORKER' | 'DELIVERY_BOY';
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  fullName: string;
  businessName: string | null;
  villageText: string;
  about: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reviewerName: string | null;
}

const ROLE: Record<PartnerAppRow['requestedRole'], string> = { SELLER: 'Seller', WORKER: 'Worker', DELIVERY_BOY: 'Delivery partner' };
const TONE: Record<PartnerAppRow['status'], 'ok' | 'warn' | 'danger' | 'muted'> = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'danger', WITHDRAWN: 'muted' };
const FILTERS = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', ''] as const;

/**
 * v2 P2.1 — seller / worker / rider applications.
 *
 * Approve is the ONLY place a customer gets a partner role. The API re-checks everything (role still
 * CUSTOMER, account active, application still pending) and logs the actor; this screen just asks.
 * Reject needs a reason — the customer sees it.
 */
export function PartnersAdmin({ rows, status, total }: { rows: PartnerAppRow[]; status: string; total: number }): React.ReactNode {
  const a = useAdminAction();
  const [notes, setNotes] = useState<Record<number, string>>({});
  const note = (id: number): string => notes[id] ?? '';

  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-x-1 border-b border-line">
        {FILTERS.map((f) => (
          <Link
            key={f || 'all'}
            href={f ? `/admin/partners?status=${f}` : '/admin/partners?status=ALL'}
            role="tab"
            aria-selected={status === (f || 'ALL')}
            className={`-mb-px flex h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-base font-semibold no-underline ${status === (f || 'ALL') ? 'border-em-700 text-em-800' : 'border-transparent text-ink-2 hover:text-ink'}`}
          >
            {f ? f.charAt(0) + f.slice(1).toLowerCase() : 'All'}
          </Link>
        ))}
      </div>
      <Notice err={a.err} ok={a.ok} />
      {!rows.length ? (
        <EmptyState icon="user-plus" title="No applications here" body="New seller / worker / rider applications appear in Pending." />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="fb-card space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body font-semibold text-ink">
                  {r.fullName} <span className="font-normal text-ink-2">· wants to be</span> {ROLE[r.requestedRole]}
                </p>
                <Badge tone={TONE[r.status]}>{r.status}</Badge>
              </div>
              <dl className="grid gap-x-4 gap-y-1 text-base sm:grid-cols-2">
                <div><dt className="inline text-ink-3">Phone: </dt><dd className="inline tabular-nums">{r.phone}</dd></div>
                <div><dt className="inline text-ink-3">Village: </dt><dd className="inline">{r.villageText}</dd></div>
                {r.businessName ? <div><dt className="inline text-ink-3">Shop / skill / vehicle: </dt><dd className="inline">{r.businessName}</dd></div> : null}
                <div><dt className="inline text-ink-3">Account now: </dt><dd className="inline">{r.currentRole}</dd></div>
                <div><dt className="inline text-ink-3">Applied: </dt><dd className="inline">{formatDate(r.createdAt, 'en')}</dd></div>
                {r.reviewedAt ? <div><dt className="inline text-ink-3">Decided: </dt><dd className="inline">{formatDate(r.reviewedAt, 'en')}{r.reviewerName ? ` by ${r.reviewerName}` : ''}</dd></div> : null}
              </dl>
              {r.about ? <p className="whitespace-pre-line rounded bg-paper px-3 py-2 text-base text-ink-2">{r.about}</p> : null}
              {r.reviewNote ? <p className="text-base text-ink-2">Note: {r.reviewNote}</p> : null}
              {r.status === 'PENDING' ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-sm font-semibold text-ink-2">Note (required to reject — the applicant sees it)</span>
                    <input className={inputCls} maxLength={255} value={note(r.id)} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={a.busy !== null || r.currentRole !== 'CUSTOMER'}
                      onClick={() => void a.run(`ok${r.id}`, () => call(`/admin/partners/${r.id}/approve`, { method: 'POST', body: { note: note(r.id).trim() || undefined } }), `${r.fullName} is now a ${ROLE[r.requestedRole]}. They must log in again.`)}
                      className={buttonClass('primary', 'sm')}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={a.busy !== null || note(r.id).trim().length < 3}
                      onClick={() => void a.run(`no${r.id}`, () => call(`/admin/partners/${r.id}/reject`, { method: 'POST', body: { note: note(r.id).trim() } }), 'Application rejected.')}
                      className={buttonClass('secondary', 'sm')}
                    >
                      Reject
                    </button>
                  </div>
                  {r.currentRole !== 'CUSTOMER' ? <p className="text-base text-warn">This account already has the role {r.currentRole} — reject this application instead.</p> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-ink-3">{total} application(s). Approving changes the account&apos;s role, signs them out everywhere and is written to the activity log.</p>
    </div>
  );
}
