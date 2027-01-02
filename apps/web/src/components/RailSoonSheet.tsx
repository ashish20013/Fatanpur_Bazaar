'use client';

import { ContactLinks } from './ContactLinks';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { rail as nsRail } from '@/lib/i18n/ns/rail';
import { Icon } from './icons';
import { Sheet } from './Sheet';

/** "This category is coming soon" (CategoryRail). Its own file so it loads only when needed. */
export default function RailSoonSheet({
  lang,
  title,
  supportPhone,
  onClose,
}: {
  lang: Lang;
  title: string;
  supportPhone: string;
  onClose: () => void;
}): React.ReactNode {
  const t = pickNs(lang, { common: nsCommon, rail: nsRail });
  return (
    <Sheet open onClose={onClose} title={title} closeLabel={t.common.close}>
      <div className="space-y-4 px-5 py-5">
        <p className="text-body text-ink-2">{t.rail.upcomingBody}</p>
        {supportPhone ? (
          <a
            href={`tel:+91${supportPhone}`}
            className="flex h-12 items-center justify-center gap-2 rounded bg-em-700 text-body font-semibold text-white no-underline"
          >
            <Icon name="phone" size={18} /> +91 {supportPhone}
          </a>
        ) : (
          <ContactLinks lang={lang} size="md" tone="primary" />
        )}
      </div>
    </Sheet>
  );
}
