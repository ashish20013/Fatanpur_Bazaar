import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { DoctorPanel, type DoctorMe } from '@/components/DoctorPanel';
import { DoctorWork } from '@/components/DoctorWork';
import { authed, getMeOrFail, getSettings } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P9d-1 (C157) — the doctor panel (approved DOCTOR accounts). */
export default async function DoctorHome(): Promise<ReactNode> {
  const [lang, me] = await Promise.all([currentLang(), getMeOrFail()]);
  if (!me) redirect(`/login?next=${encodeURIComponent('/doctor-panel')}`);
  if (me.role !== 'DOCTOR') redirect('/mera');
  const [doc, settings] = await Promise.all([authed<DoctorMe>('/doctor/me'), getSettings()]);
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  return (
    <DoctorPanel key={String(doc.available)} lang={lang} initial={doc}>
      {/* v2 P9d-2 — slots and consultations: what he opens this page for */}
      <DoctorWork lang={lang} slotMinutes={Number(settings.raw.doctor_slot_minutes ?? 15) || 15} today={today} />
    </DoctorPanel>
  );
}
