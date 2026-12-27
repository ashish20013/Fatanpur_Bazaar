import type { ReactNode } from 'react';
import { DoctorsAdmin, type AdminDept, type AdminDoctor } from '@/components/admin/DoctorsAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P9d-1 (C157) — doctors. API gate: doctors.verify. */
export default async function Page(): Promise<ReactNode> {
  const [rows, depts] = await Promise.all([authed<AdminDoctor[]>('/admin/doctors'), authed<AdminDept[]>('/admin/doctors/depts')]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Doctors</h1>
      <p className="text-base text-ink-3">The fee is the doctor’s own. You can change it with a reason — the doctor is told, and every change stays in the history. Commission: Settings → Catalog.</p>
      <DoctorsAdmin rows={rows} depts={depts} />
    </div>
  );
}
