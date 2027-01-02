import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn } from '@fb/shared-types';
import { ChatThread } from '@/components/chat/ChatThread';
import { getSettings } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P6a-2 — a shop's chat with a customer, where the owner allows it (C301) (the API checks that it is mine; anything else is 404 there). */
export default async function ChatPage({ params }: { params: Promise<{ id: string }> }): Promise<ReactNode> {
  const [{ id }, lang, settings] = await Promise.all([params, staffLang('SELLER'), getSettings()]);
  if (!isFeatureOn(settings.raw, 'support_chat') || !/^\d{1,18}$/.test(id)) notFound();
  return <ChatThread lang={lang} source={`/chats/${id}`} />;
}
