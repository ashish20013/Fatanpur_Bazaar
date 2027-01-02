'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { header as nsHeader } from '@/lib/i18n/ns/header';
import { Icon } from '../icons';

// Loaded on the first tap (see AddressSheet.tsx for why).
const AddressSheet = dynamic(() => import('./AddressSheet'), { ssr: false });

/**
 * Middle of the header: "30–60 मिनट में डिलीवरी / 📍 <address>".
 *
 * One button, one sheet, one list. It used to be two: this sheet offered a "गाँव चुनें" button
 * that opened a second sheet holding the villages, so answering "where do you live?" cost two taps
 * and two screens, and the option for a village that is not on the list was buried at the bottom
 * of the second one. Now the villages are in this sheet, and "मेरा गाँव इसमें नहीं है" is the last
 * row of the same list — choose it and the request form opens.
 *
 * The green "add a new address" button that used to sit above the village list is gone on the
 * owner's instruction. It was a second way to say the same thing: the list below already ends in
 * "मेरा गाँव इसमें नहीं है", and the full address — house, landmark, phone — is collected at
 * checkout, where it is actually needed. Saved addresses are still managed from Profile → मेरे पते.
 *
 * ⚠️ Browsing is never blocked here (A8.4 §1): only checkout enforces the service area.
 */
export function AddressChip({
  lang,
  deliveryWindow,
  label,
  selectedId,
  isLoggedIn,
  supportPhone,
}: {
  lang: Lang;
  deliveryWindow: string;
  label: string | null;
  selectedId: number | null;
  isLoggedIn: boolean;
  supportPhone: string;
}): React.ReactNode {
  const t = pickNs(lang, { header: nsHeader });
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setLoaded(true);
          setOpen(true);
        }}
        className="group flex min-w-0 max-w-full flex-col items-start rounded-lg text-left hover:bg-em-900/30 max-lg:h-7 max-lg:w-full max-lg:justify-center lg:px-1.5 lg:py-1"
        aria-haspopup="dialog"
      >
        <span
          className={`hidden items-center gap-1 font-semibold text-au-300 lg:flex ${lang === 'en' ? 'text-[11px] uppercase tracking-[0.08em]' : 'text-xs'}`}
        >
          <Icon name="scooter" size={14} /> {t.header.deliveryIn(deliveryWindow)}
        </span>
        <span className="flex min-w-0 max-w-full items-center gap-1 text-[13px] font-semibold leading-tight max-lg:gap-0.5 lg:text-[15px] text-[#fffaf0]">
          <Icon name="map-pin" size={16} className="shrink-0 text-au-300" />
          <span className="truncate">{label ?? t.header.chooseAddress}</span>
          <Icon
            name="chevron-down"
            size={16}
            className="shrink-0 text-au-300 transition-transform duration-150 group-hover:translate-y-0.5"
          />
        </span>
      </button>

      {loaded ? (
        <AddressSheet
          lang={lang}
          deliveryWindow={deliveryWindow}
          open={open}
          setOpen={setOpen}
          selectedId={selectedId}
          isLoggedIn={isLoggedIn}
          supportPhone={supportPhone}
        />
      ) : null}
    </>
  );
}
