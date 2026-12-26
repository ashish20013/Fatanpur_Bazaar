import type { ReactNode } from 'react';
import { TestimonialsAdmin, type TestimonialRow } from '@/components/admin/TestimonialsAdmin';
import { authed } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P3d — testimonials above the footer (MASTER §5.2 brand). */
export default async function Page(): Promise<ReactNode> {
  const [lang, rows] = await Promise.all([staffLang(), authed<TestimonialRow[]>('/admin/content/testimonials')]);
  const t = dict(lang);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.staff.testimonials}</h1>
      <TestimonialsAdmin lang={lang} rows={rows} />
    </div>
  );
}
