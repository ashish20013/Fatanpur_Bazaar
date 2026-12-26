import type { ReactNode } from 'react';
import { EnquiriesAdmin, type EnquiryRow } from '@/components/admin/EnquiriesAdmin';
import { authed } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** MASTER §6 — "पूछताछ करें" questions from customers (P3b). */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }): Promise<ReactNode> {
  const sp = await searchParams;
  const status = sp.status === 'DONE' ? 'DONE' : '';
  const [lang, rows] = await Promise.all([staffLang(), authed<EnquiryRow[]>(`/admin/enquiries?perPage=100${status ? `&status=${status}` : ''}`)]);
  const t = dict(lang);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.staff.enquiries}</h1>
      <EnquiriesAdmin key={status} lang={lang} rows={rows} />
    </div>
  );
}
