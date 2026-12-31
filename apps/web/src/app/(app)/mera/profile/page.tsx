import type { ReactNode } from 'react';
import { isFeatureOn, type MeResponse } from '@fb/shared-types';
import { ProfileForm } from '@/components/ProfileForm';
import { getMe, getSettings } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

interface Profile {
  id: number;
  name: string | null;
  phone: string;
  email: string | null;
  language: 'hi' | 'en';
  referralCode: string | null;
}

export default async function ProfilePage(): Promise<ReactNode> {
  const [lang, me, settings] = await Promise.all([currentLang(), getMe(), getSettings()]);
  const t = dict(lang);
  const u = me as MeResponse;
  const profile: Profile = { id: u.id, name: u.name, phone: u.phone, email: u.email ?? null, language: lang, referralCode: u.referralCode };
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.account.profile}</h1>
      <ProfileForm key={u.id} lang={lang} profile={profile} mailOn={isFeatureOn(settings.raw, 'mail_login')} />
    </div>
  );
}
