import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type ChatListItem } from '@fb/shared-types';
import { EmptyState } from '@/components/ui';
import { authed, getSettings } from '@/lib/data';
import { formatDate } from '@/lib/format';
import { pickNs } from '@/lib/i18n/pick';
import { support as nsSupport } from '@/lib/i18n/ns/support';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P6a-2 — every chat I am in: customer care + the shop / rider of an order. */
export default async function ChatsPage(): Promise<ReactNode> {
  const [lang, settings] = await Promise.all([currentLang(), getSettings()]);
  if (!isFeatureOn(settings.raw, 'support_chat')) notFound();
  const t = pickNs(lang, { support: nsSupport }).support;
  const list = await authed<ChatListItem[]>('/chats').catch(() => [] as ChatListItem[]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.chats}</h1>
      <Link href="/mera/help" className="fb-card block p-3 font-semibold no-underline">{t.withCare} →</Link>
      {list.filter((c) => c.kind !== 'SUPPORT').length ? (
        <ul className="divide-y divide-line rounded-lg border border-line bg-card">
          {list
            .filter((c) => c.kind !== 'SUPPORT')
            .map((c) => (
              <li key={c.id}>
                <Link href={`/mera/chats/${c.id}`} className="block p-3 no-underline">
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <span aria-label={c.peerOnline ? t.online : t.offline} className={`h-2 w-2 rounded-full ${c.peerOnline ? 'bg-em-600' : 'bg-ink-3/40'}`} />
                      {c.peerName}
                    </span>
                    {c.unread ? <span className="rounded-full bg-em-700 px-2 text-sm font-bold text-white">{c.unread}</span> : <span className="text-xs text-ink-3">{c.lastMessageAt ? formatDate(c.lastMessageAt, lang) : ''}</span>}
                  </span>
                  <span className="block text-sm text-ink-3">{c.orderNumber ? t.order(c.orderNumber) : ''}{c.active ? '' : ` · ${t.over}`}</span>
                  {c.lastPreview ? <span className="block truncate text-sm text-ink-2">{c.lastPreview}</span> : null}
                </Link>
              </li>
            ))}
        </ul>
      ) : (
        <EmptyState icon="message" title={t.chatsEmpty} />
      )}
    </div>
  );
}
