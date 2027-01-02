import type { ReactNode } from 'react';
import { CouponsAdmin, type CouponRow } from '@/components/admin/CouponsAdmin';
import { authed } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** The API answers with the table's own column names (the installed app reads them so); this screen uses camelCase. */
const camel = (r: Record<string, unknown>): CouponRow =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase()), v])) as unknown as CouponRow;

export default async function Page(): Promise<ReactNode> {
  const [lang, rows] = await Promise.all([staffLang(), authed<Record<string, unknown>[]>('/admin/coupons')]);
  const t = dict(lang);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.staff.coupons}</h1>
      <CouponsAdmin lang={lang} rows={rows.map(camel)} />
    </div>
  );
}
