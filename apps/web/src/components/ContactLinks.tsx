'use client';

import type { ReactNode } from 'react';
import type { Lang } from '@/lib/i18n';
import { buttonClass } from './ui';
import { Icon } from './icons';

/**
 * C75 (owner 17 Dec 2026) — how a customer reaches the shop. The shop's number is shown ONLY while the owner
 * has "show the shop phone number" on (the API does not even send it otherwise); then WhatsApp and email.
 * C232: chat with customer care is not here — it has two doors only, the menu and the floating button.
 * One component for every place a number used to sit, so the rule is the same everywhere.
 */
import { useContact } from './ContactContext';

const L = {
  hi: { call: 'फ़ोन करें', whatsapp: 'WhatsApp पर लिखें', email: 'ईमेल करें' },
  en: { call: 'Call us', whatsapp: 'WhatsApp us', email: 'Email us' },
};

/** `size` follows the button scale; `tone` primary for the main action of a screen. */
export function ContactLinks({ lang, size = 'sm', tone = 'ghost', className = '' }: { lang: Lang; size?: 'sm' | 'md'; tone?: 'primary' | 'secondary' | 'ghost'; className?: string }): ReactNode {
  const c = useContact();
  const t = L[lang];
  if (!c.phone && !c.whatsapp && !c.email) return null;
  return (
    <span className={`inline-flex flex-wrap gap-2 ${className}`}>
      {c.phone ? (
        <a href={`tel:+91${c.phone}`} className={buttonClass(tone, size)}>
          <Icon name="phone" size={16} /> {t.call}
        </a>
      ) : null}
      {c.whatsapp ? (
        <a href={`https://wa.me/91${c.whatsapp}`} target="_blank" rel="noopener noreferrer" className={buttonClass(c.phone ? 'ghost' : tone, size)}>
          <Icon name="brand-whatsapp" size={16} /> {t.whatsapp}
        </a>
      ) : null}
      {!c.phone && !c.chat && c.email ? (
        <a href={`mailto:${c.email}`} className={buttonClass('ghost', size)}>
          <Icon name="mail" size={16} /> {t.email}
        </a>
      ) : null}
    </span>
  );
}
