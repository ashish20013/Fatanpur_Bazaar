import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn } from '@fb/shared-types';
import { ChatThread } from '@/components/chat/ChatThread';
import { getSettings } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** C229 — the doctor's chat with a customer (the API checks that it is mine; anything else is 404 there). */
export default async function ChatPage({ params }: { params: Promise<{ id: string }> }): Promise<ReactNode> {
  const [{ id }, lang, settings] = await Promise.all([params, currentLang(), getSettings()]);
  if (!isFeatureOn(settings.raw, 'support_chat') || !/^\d{1,18}$/.test(id)) notFound();
  return <ChatThread lang={lang} source={`/chats/${id}`} />;
}
