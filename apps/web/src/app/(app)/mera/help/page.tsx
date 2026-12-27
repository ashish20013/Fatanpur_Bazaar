import { redirect } from 'next/navigation';

/** Customer care moved to /chat (C232); old notifications and bookmarks still come here. */
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }): Promise<never> {
  const { msg } = await searchParams;
  redirect(typeof msg === 'string' ? `/chat?msg=${encodeURIComponent(msg.slice(0, 300))}` : '/chat');
}
