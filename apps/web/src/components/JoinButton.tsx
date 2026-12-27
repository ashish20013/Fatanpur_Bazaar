import Link from 'next/link';
import { joinHref, joinOpen, type JoinRole } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { join as nsJoin } from '@/lib/i18n/ns/join';
import { getSettings } from '@/lib/data';
import { Icon } from './icons';

/** C186 (owner 26 Dec) — "डॉक्टर रजिस्ट्रेशन": small, at the right end of a service page's title. Nothing while that registration is closed. */
export async function JoinButton({ lang, role, slug, label }: { lang: Lang; role: JoinRole; slug?: string; label?: string }): Promise<React.ReactNode> {
  if (!joinOpen(role, (await getSettings()).raw)) return null;
  return (
    <Link href={joinHref(role, slug)} prefetch={false} className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-em-700 bg-card px-3 text-sm font-semibold text-em-800 no-underline">
      <Icon name="user-plus" size={15} /> {label ?? pickNs(lang, { j: nsJoin }).j.small[role]}
    </Link>
  );
}
