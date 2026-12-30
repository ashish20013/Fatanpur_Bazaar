import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn } from '@fb/shared-types';
import { ChatThread } from '@/components/chat/ChatThread';
import { GuestChat } from '@/components/chat/GuestChat';
import { getMe, getSettings } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'कस्टमर केयर — फतनपुर बाज़ार', robots: { index: false, follow: false } };

/** What the customer care box (CareFab) shows: the same conversation as /chat, without the site around it. */
export default async function ChatBox(): Promise<ReactNode> {
  const [lang, settings, me] = await Promise.all([currentLang(), getSettings(), getMe()]);
  if (!isFeatureOn(settings.raw, 'support_chat')) notFound();
  const common = { lang, boxed: true, welcome: (lang === 'en' ? settings.raw.support_welcome_en : settings.raw.support_welcome_hi) || '', hours: settings.raw.support_hours_label || '' };
  return <main id="main">{me ? <ChatThread {...common} source="/chats/support" /> : <GuestChat {...common} />}</main>;
}
