import type { ReactNode } from 'react';
import { ReportsV2 } from '@/components/admin/ReportsV2';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P4b — sales analytics + finance (permission-gated by the API). */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }): Promise<ReactNode> {
  const [lang, sp] = await Promise.all([staffLang(), searchParams]);
  return <ReportsV2 lang={lang} base="/supervisor" sp={sp} />;
}
