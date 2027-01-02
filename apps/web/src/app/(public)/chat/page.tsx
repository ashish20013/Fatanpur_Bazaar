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

/** C232 — the one page for customer care: his own conversation when signed in, a named visitor's otherwise. */
export default async function ChatPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }): Promise<ReactNode> {
  const [lang, settings, me, sp] = await Promise.all([currentLang(), getSettings(), getMe(), searchParams]);
  if (!isFeatureOn(settings.raw, 'support_chat')) notFound();
  // a ready question (from a school page); only typed into the box, never sent by itself
  const common = {
    lang,
    initialText: typeof sp.msg === 'string' ? sp.msg.replace(/[<>]/g, '').slice(0, 300) : '',
    welcome: (lang === 'en' ? settings.raw.support_welcome_en : settings.raw.support_welcome_hi) || '',
    hours: settings.raw.support_hours_label || '',
  };
  return <div className="fb-container max-w-[760px] pt-4">{me ? <ChatThread {...common} source="/chats/support" /> : <GuestChat {...common} />}</div>;
}
