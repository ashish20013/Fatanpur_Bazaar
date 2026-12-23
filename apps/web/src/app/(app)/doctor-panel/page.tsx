import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { DoctorPanel, type DoctorMe } from '@/components/DoctorPanel';
import { authed, getMe } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P9d-1 (C157) — the doctor panel (approved DOCTOR accounts). */
export default async function DoctorHome(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([currentLang(), getMe()]);
  if (!me) redirect(`/login?next=${encodeURIComponent('/doctor-panel')}`);
  if (me.role !== 'DOCTOR') redirect('/mera');
  const doc = await authed<DoctorMe>('/doctor/me');
  return <DoctorPanel lang={lang} initial={doc} />;
}
