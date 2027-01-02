import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ConsultDetail, type ConsultView } from '@/components/ConsultDetail';
import { ApiError } from '@/lib/api';
import { authed } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P9d-2 — one consultation (own only; the API answers 404 for anyone else's). */
export default async function Page({ params, searchParams }: { params: Promise<{ no: string }>; searchParams: Promise<{ check?: string }> }): Promise<ReactNode> {
  const [{ no }, sp, lang] = await Promise.all([params, searchParams, currentLang()]);
  if (!/^DC-\d{8}-\d{4,6}$/.test(no)) notFound();
  let c: ConsultView;
  try {
    c = await authed<ConsultView>(`/consultations/${no}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  return <ConsultDetail lang={lang} initial={c} check={sp.check === '1'} />;
}
