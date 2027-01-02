import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn } from '@fb/shared-types';
import { ChatThread } from '@/components/chat/ChatThread';
import { getSettings } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P6a — chat with customer care (delivery partner). */
export default async function HelpPage(): Promise<ReactNode> {
  const [lang, settings] = await Promise.all([staffLang('DELIVERY_BOY'), getSettings()]);
  if (!isFeatureOn(settings.raw, 'support_chat')) notFound();
  const welcome = (lang === 'en' ? settings.raw.support_welcome_en : settings.raw.support_welcome_hi) || '';
  return <ChatThread lang={lang} source="/chats/support" welcome={welcome} hours={settings.raw.support_hours_label || ''} />;
}
