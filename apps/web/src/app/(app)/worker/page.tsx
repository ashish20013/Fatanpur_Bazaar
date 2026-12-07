import Link from 'next/link';
import type { ReactNode } from 'react';
import { dict } from '@/lib/i18n';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Landing page after an approved WORKER application. The worker panel itself arrives in P9. */
export default async function WorkerHome(): Promise<ReactNode> {
  const t = dict(await currentLang());
  return (
    <div className="fb-card space-y-3 p-5">
      <h1 className="text-xl font-bold">{t.partner.workerTitle}</h1>
      <p className="text-body text-ink-2">{t.partner.soonBody}</p>
      <Link href="/" className="inline-flex h-12 items-center rounded-full bg-em-700 px-5 font-semibold text-white no-underline">
        {t.partner.goShop}
      </Link>
    </div>
  );
}
