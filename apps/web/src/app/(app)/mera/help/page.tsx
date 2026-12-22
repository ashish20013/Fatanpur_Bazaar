import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn } from '@fb/shared-types';
import { ChatThread } from '@/components/chat/ChatThread';
import { getSettings } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P6a — chat with customer care (customers, sellers, workers). */
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }): Promise<ReactNode> {
  const [lang, settings, sp] = await Promise.all([currentLang(), getSettings(), searchParams]);
  // v2 P9b-2 — a ready question (e.g. from a school page); only typed into the box, never sent by itself
  const initialText = typeof sp.msg === 'string' ? sp.msg.replace(/[<>]/g, '').slice(0, 300) : '';
  if (!isFeatureOn(settings.raw, 'support_chat')) notFound();
  const welcome = (lang === 'en' ? settings.raw.support_welcome_en : settings.raw.support_welcome_hi) || '';
  return <ChatThread lang={lang} source="/chats/support" welcome={welcome} hours={settings.raw.support_hours_label || ''} initialText={initialText} />;
}
