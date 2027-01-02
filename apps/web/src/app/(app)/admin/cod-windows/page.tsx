import type { ReactNode } from 'react';
import { CodWindowsAdmin } from '@/components/admin/CodWindowsAdmin';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** A31 — times when cash on delivery is off (admin with settings.manage; the API enforces it). */
export default async function Page(): Promise<ReactNode> {
  return <CodWindowsAdmin lang={await staffLang()} />;
}
