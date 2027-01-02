'use client';

import dynamic from 'next/dynamic';
import type { Lang } from '@/lib/i18n';

/** v2 P6b — the call layer is loaded only for logged-in people with calls switched on (keeps the home page light). */
const CallLayer = dynamic(() => import('./CallLayer').then((m) => m.CallLayer), { ssr: false });

export function CallSlot({ lang }: { lang: Lang }): React.ReactNode {
  return <CallLayer lang={lang} />;
}
