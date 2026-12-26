'use client';

import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { area as nsArea } from '@/lib/i18n/ns/area';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import type { ServiceabilityResult, VillageOption } from '@fb/shared-types';
import { Icon } from './icons';
import { Sheet } from './Sheet';
import { buttonClass } from './ui';
import { VillagePicker, type PickResult } from './VillagePicker';

/**
 * What AutoLocate shows once GPS found something: "आप <गाँव> में हैं?" or the village picker.
 * Loaded only then — most visits (address already chosen, GPS refused, weak fix) never need it.
 */
export default function AutoLocatePrompt({
  lang,
  found,
  setFound,
  picker,
  setPicker,
  busy,
  accept,
  onPicked,
}: {
  lang: Lang;
  found: { village: VillageOption; check: ServiceabilityResult | null } | null;
  setFound: (v: null) => void;
  picker: boolean;
  setPicker: (v: boolean) => void;
  busy: boolean;
  accept: () => Promise<void>;
  onPicked: (r: PickResult) => Promise<void>;
}): React.ReactNode {
  const t = pickNs(lang, { area: nsArea, common: nsCommon });
  const name = found ? (found.village.nameHi ?? found.village.name) : '';

  return (
    <>
      <Sheet
        open={Boolean(found)}
        onClose={() => setFound(null)}
        title={t.area.autoTitle}
        closeLabel={t.common.close}
      >
        <div className="space-y-4 px-5 py-5">
          <p className="flex items-start gap-2 text-body text-ink-2">
            <Icon name="map-pin" size={20} className="mt-0.5 shrink-0 text-au-600" />
            <span>{t.area.autoBody(name)}</span>
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void accept()}
              className={buttonClass('primary', 'lg', true)}
            >
              {t.area.autoYes}
            </button>
            <button
              type="button"
              onClick={() => {
                setFound(null);
                setPicker(true);
              }}
              className={buttonClass('secondary', 'md', true)}
            >
              {t.area.autoNo}
            </button>
          </div>
        </div>
      </Sheet>
      <VillagePicker
        lang={lang}
        open={picker}
        onClose={() => setPicker(false)}
        onPicked={(r) => void onPicked(r)}
      />
    </>
  );
}
