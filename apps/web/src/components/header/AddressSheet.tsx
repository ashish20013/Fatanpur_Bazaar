'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { AddressView, ServiceabilityResult } from '@fb/shared-types';
import { call, getPosition, savePrefs } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { area as nsArea } from '@/lib/i18n/ns/area';
import { checkout as nsCheckout } from '@/lib/i18n/ns/checkout';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { header as nsHeader } from '@/lib/i18n/ns/header';
import { SorryScreen } from '../area';
import { Icon } from '../icons';
import { Sheet } from '../Sheet';
import { Badge, Skeleton } from '../ui';
import { VillageList, type PickResult } from '../VillagePicker';

/**
 * The sheet behind the header's address button (saved addresses + village list + the sorry screen).
 * Split out of AddressChip and loaded on the first tap: the village picker, GPS check and sorry
 * screen are a third of the home page's own JavaScript, and most visits never open them.
 */
export default function AddressSheet({
  lang,
  deliveryWindow,
  open,
  setOpen,
  selectedId,
  isLoggedIn,
  supportPhone,
}: {
  lang: Lang;
  deliveryWindow: string;
  open: boolean;
  setOpen: (v: boolean) => void;
  selectedId: number | null;
  isLoggedIn: boolean;
  supportPhone: string;
}): React.ReactNode {
  const t = pickNs(lang, { area: nsArea, checkout: nsCheckout, common: nsCommon, header: nsHeader });
  const router = useRouter();
  const [list, setList] = useState<AddressView[] | null>(null);
  const [sorry, setSorry] = useState<ServiceabilityResult | null>(null);
  const [, start] = useTransition();

  useEffect(() => {
    if (!open || !isLoggedIn || list) return;
    call<AddressView[]>('/users/me/addresses')
      .then(setList)
      .catch(() => setList([]));
  }, [open, isLoggedIn, list]);

  function refresh(): void {
    start(() => router.refresh());
  }

  async function pickAddress(a: AddressView): Promise<void> {
    await savePrefs({
      addressId: a.id,
      village: a.villageId ? { id: a.villageId, name: a.villageNameHi ?? a.villageName ?? '' } : undefined,
    });
    setOpen(false);
    refresh();
  }

  async function onPicked(r: PickResult): Promise<void> {
    if (r.notListed) {
      /*
       * "My village isn't in the list."
       *
       * GPS is asked, because a good fix inside the zone means we can serve this person today and
       * should simply let them through. But a refusal or a weak fix must not send them back to the
       * list they already told us does not contain their village — that was a loop with no exit.
       * Anything short of "inside" opens the request form, which is where their phone number
       * becomes the shop's next expansion.
       */
      setOpen(false);
      const fix = await getPosition();
      // No fix (or a weak one) still asks the server, just without coordinates: its answer carries
      // the list of areas we DO serve, which is the useful half of the sorry screen. Inventing that
      // object here would show someone an empty "we deliver to:" list.
      const body =
        fix && fix.accuracyM <= 500 ? { lat: fix.lat, lng: fix.lng, accuracyM: fix.accuracyM } : {};
      const res = await call<ServiceabilityResult>('/service-area/check', { method: 'POST', body }).catch(
        () => null,
      );
      if (res?.serviceable) {
        await savePrefs({ addressId: null });
        refresh();
        return;
      }
      if (res) setSorry(res);
      return;
    }
    if (r.check && !r.check.serviceable) setSorry(r.check);
    await savePrefs({ addressId: null });
    setOpen(false);
    refresh();
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t.header.deliverTo}
        closeLabel={t.common.close}
      >
        {/* C223 — on a phone the header has no room for it, so it is said here */}
        <p className="flex items-center gap-2 px-4 pt-3 text-body font-semibold text-em-700 lg:hidden">
          <Icon name="scooter" size={18} /> {t.header.deliveryIn(deliveryWindow)}
        </p>
        {/* Only rendered when there is something in it. With the "add an address" button gone, a
            signed-out visitor was getting an empty white band above the village list. */}
        {isLoggedIn && (list === null || list.length > 0) ? (
          <div className="space-y-3 px-4 py-4">
            {list === null ? (
              <div className="space-y-2">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : (
              <ul className="space-y-2">
                {list.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      disabled={!a.isServiceable}
                      onClick={() => void pickAddress(a)}
                      className={`flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors duration-150 ${selectedId === a.id ? 'border-em-600 bg-em-50' : 'border-line hover:border-em-300'} disabled:opacity-60`}
                    >
                      <span
                        className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${selectedId === a.id ? 'bg-em-700 text-white' : 'bg-au-50 text-em-700 ring-1 ring-au-200'}`}
                      >
                        <Icon name={selectedId === a.id ? 'check' : 'home'} size={16} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-body font-semibold text-ink">
                          {a.villageNameHi ?? a.villageName ?? a.areaText ?? ''} · {a.receiverName}
                        </span>
                        <span className="block truncate text-base text-ink-2">
                          {[a.line1, a.landmark].filter(Boolean).join(', ')}
                        </span>
                        {!a.isServiceable ? <Badge tone="danger">{t.checkout.notServiceable}</Badge> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
        <p className="border-t border-line bg-paper px-4 pb-1 pt-3 text-sm font-semibold uppercase tracking-wide text-ink-3">
          {t.area.picker}
        </p>
        <VillageList lang={lang} active={open} onPicked={(r) => void onPicked(r)} />
      </Sheet>
      {sorry ? (
        <SorryScreen
          lang={lang}
          result={sorry}
          supportPhone={supportPhone}
          onClose={() => setSorry(null)}
          onPickAnother={() => {
            setSorry(null);
            setOpen(true);
          }}
        />
      ) : null}
    </>
  );
}
