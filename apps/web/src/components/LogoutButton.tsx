'use client';

import { useRouter } from 'next/navigation';
import type { Lang } from '@/lib/i18n';
import { forgetBrowser } from '@/lib/webPush';
import { pickNs } from '@/lib/i18n/pick';
import { nav as nsNav } from '@/lib/i18n/ns/nav';

/** Logout = cookies clear + session revoke (dono kaam route handler karta hai). */
export function LogoutButton({ lang }: { lang: Lang }): React.ReactNode {
  const t = pickNs(lang, { nav: nsNav });
  const router = useRouter();
  return (
    <button
      type="button"
      className="fb-tap px-2 text-base font-semibold text-ink-2"
      onClick={async () => {
        await forgetBrowser();
        await fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fb-web' }, body: '{}', credentials: 'same-origin' });
        router.replace('/');
        router.refresh();
      }}
    >
      {t.nav.logout}
    </button>
  );
}
