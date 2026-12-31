import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { otherBazaarLink } from '@fb/shared-types';
import { safeApi } from '@/lib/api';
import { SETTINGS_TAG } from '@/lib/data';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * v2 P9e (C160) — "दूसरे बाज़ार से खरीदें": sends the visitor to the link the owner set. Nothing is shown or stored here.
 * Switch off, or no plain https link → the normal 404. Only the global admin can set the link (no open redirect: the
 * target never comes from the request).
 */
export default async function OtherBazaar(): Promise<never> {
  const raw = await safeApi<Record<string, string | null>>('/content/settings', {}, 60, [SETTINGS_TAG]);
  const link = otherBazaarLink(raw);
  if (!link) notFound();
  redirect(link.url);
}
