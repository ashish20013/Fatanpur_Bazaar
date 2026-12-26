'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AddressView, LocationMethod, ServiceabilityResult, VillageOption } from '@fb/shared-types';
import { inOtherVillage } from '@fb/shared-types/dist/google-link';
import { call, ClientError, errText } from '@/lib/client';
import { acquireFix, registerFix } from '@/lib/gps';
import { BRAND } from '@/lib/env';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { addr2 as nsAddr2 } from '@/lib/i18n/ns/addr2';
import { address as nsAddress } from '@/lib/i18n/ns/address';
import { area as nsArea } from '@/lib/i18n/ns/area';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { loc as nsLoc } from '@/lib/i18n/ns/loc';
import { Icon } from './icons';
import { MapPicker } from './MapPicker';
import { PinPreview } from './PinPreview';
import { buttonClass } from './ui';
import { VillagePicker, type PickResult } from './VillagePicker';

/**
 * The rural address form (owner's brief + A8.7, shortened by him on 26 Dec — C188):
 *   1 गाँव (the real service-area gate, a picker — never free text) — filled in from the phone when it can be
 *   2 सामान लेने वाला · पिता/पति/अभिभावक · मोबाइल · दूसरा मोबाइल · डिलीवरी वाले के लिए बात
 *   3 the spot: taken from the phone by itself and shown on a small map; one button changes it (map or Google Maps link)
 * GPS worse than the owner's limit (500 m) is still ignored completely, and the customer sees the pin before he saves.
 * No location at all → the route in words, so nobody is stuck.
 * ⚠️ An out-of-area address is still SAVED (A8.4 §2) — checkout is where it is blocked.
 */
export type { AddressView };

export interface AddressDefaults {
  receiverName?: string;
  phone?: string;
  district: string;
  pincode: string;
  requireLocation: boolean;
  /** A52 — tiles + GPS rules from Global Admin (lib/data.ts `map`). */
  map?: { tileUrl: string; attribution: string; gpsReadings: number; gpsMaxAgeSec: number; gpsThresholdM: number };
}

/**
 * The DELIVERY_PIN the customer confirmed (§11.6). `accuracyM` only when it is the GPS reading confirmed
 * UNMOVED; a hand-placed pin has none (C70). `fixId` = the DEVICE_FIX the suggestion came from.
 */
type Loc = { lat: number; lng: number; accuracyM: number | null; method: Exclude<LocationMethod, 'DESCRIBED'>; fixId: number | null } | null;

export function AddressForm({
  lang,
  initial,
  defaults,
  onSaved,
  onCancel,
  onOutOfArea,
}: {
  lang: Lang;
  initial?: Partial<AddressView>;
  defaults: AddressDefaults;
  onSaved: (a: AddressView) => void;
  onCancel?: () => void;
  onOutOfArea?: (r: ServiceabilityResult) => void;
}): React.ReactNode {
  const t = pickNs(lang, { addr2: nsAddr2, address: nsAddress, area: nsArea, common: nsCommon, loc: nsLoc });
  const [village, setVillage] = useState<{ id: number | null; name: string; lat?: number | null; lng?: number | null } | null>(
    initial?.villageId ? { id: initial.villageId, name: (lang === 'hi' ? initial.villageNameHi : initial.villageName) ?? initial.villageName ?? '' } : null,
  );
  const [picker, setPicker] = useState(false);
  const [f, setF] = useState({
    directions: initial?.directions ?? '',
    pincode: initial?.pincode ?? defaults.pincode,
    receiverName: initial?.receiverName ?? defaults.receiverName ?? '',
    guardianName: initial?.guardianName ?? '',
    phone: initial?.phone ?? defaults.phone ?? '',
    altPhone: initial?.altPhone ?? '',
    deliveryNote: initial?.deliveryNote ?? '',
  });
  const [loc, setLoc] = useState<Loc>(
    initial?.lat !== undefined && initial?.lat !== null && initial?.lng !== undefined && initial?.lng !== null
      ? { lat: initial.lat, lng: initial.lng, accuracyM: null, method: initial.locationMethod === 'MAP_PIN' ? 'MAP_PIN' : 'GPS', fixId: null }
      : null,
  );
  // Owner's rule: the phone's own position is always recorded (for the admin and the rider),
  // even when the customer is ordering from somewhere else. It is never used as the drop point then.
  const [origin, setOrigin] = useState<{ lat: number; lng: number; accuracyM: number } | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsNote, setGpsNote] = useState<string | null>(null);
  const [map, setMap] = useState(false);
  const mapRules = defaults.map;
  const elsewhere = loc?.method === 'GPS' && inOtherVillage(loc, village);
  const spot = elsewhere ? null : loc;
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof f, v: string): void => setF((p) => ({ ...p, [k]: v }));

  function onPicked(r: PickResult): void {
    setPicker(false);
    if (r.village) setVillage({ id: r.village.id, name: (lang === 'hi' ? r.village.nameHi : r.village.name) ?? r.village.name, lat: r.village.lat, lng: r.village.lng });
    if (r.check && !r.check.serviceable) onOutOfArea?.(r.check);
  }

  /**
   * C188 — the phone says where it is: several fresh readings, the best one; above the owner's limit it is ignored. The
   * nearest served village is filled in too when none is chosen. `ask` = he pressed the button himself.
   */
  const locate = useCallback(async (ask: boolean): Promise<void> => {
    setGpsBusy(true);
    setGpsNote(null);
    const m = mapRules ?? { gpsReadings: 3, gpsMaxAgeSec: 120, gpsThresholdM: 500 };
    const r = await acquireFix({ readings: m.gpsReadings, timeoutMs: 15_000, maxAgeMs: m.gpsMaxAgeSec * 1000, thresholdM: m.gpsThresholdM });
    setGpsBusy(false);
    if (!r.ok) {
      if (ask) setGpsNote(r.reason === 'TOO_INACCURATE' && r.accuracyM !== null ? t.loc.weak(r.accuracyM) : t.loc.denied);
      return;
    }
    const here = { lat: r.fix.lat, lng: r.fix.lng, accuracyM: r.fix.accuracyM };
    setOrigin(here);
    const fixId = await registerFix(r.fix);
    // what he has placed by hand meanwhile is never overwritten
    setLoc((old) => (old && !ask ? old : { ...here, method: 'GPS', fixId }));
    const near = await call<{ villages?: VillageOption[] }>(`/service-area/villages?lat=${here.lat}&lng=${here.lng}`).catch(() => null);
    const check = await call<ServiceabilityResult>('/service-area/check', { method: 'POST', body: here }).catch(() => null);
    const v = check?.serviceable ? near?.villages?.[0] : undefined;
    if (v) setVillage((old) => old ?? { id: v.id, name: (lang === 'hi' ? v.nameHi : v.name) ?? v.name, lat: v.lat, lng: v.lng });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);
  const isNew = !initial?.id;
  useEffect(() => {
    if (isNew) void locate(false);
  }, [isNew, locate]);

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!village?.id) e.village = t.area.picker;
    if (!f.receiverName.trim()) e.receiverName = t.addr2.required(t.addr2.receiver);
    if (!f.guardianName.trim()) e.guardianName = t.addr2.required(t.addr2.guardian);
    if (!/^[6-9]\d{9}$/.test(f.phone)) e.phone = t.addr2.phoneWrong;
    if (f.altPhone && !/^[6-9]\d{9}$/.test(f.altPhone)) e.altPhone = t.addr2.phoneWrong;
    if (defaults.requireLocation && !spot && f.directions.trim().length < 10) e.loc = t.loc.need;
    setErrs(e);
    return Object.keys(e).length === 0;
  }

  async function save(): Promise<void> {
    setErr(null);
    if (!validate()) return;
    setBusy(true);
    try {
      const body = {
        receiverName: f.receiverName.trim(),
        phone: f.phone,
        villageId: village?.id ?? null,
        // A52 — the confirmed pin; the server decides its source (C70). Coordinates exactly as placed (§11.7).
        pin: spot ? { lat: spot.lat, lng: spot.lng, deviceFixId: spot.fixId } : null,
        locationMethod: spot ? spot.method : 'DESCRIBED',
        guardianName: f.guardianName.trim(),
        altPhone: f.altPhone || null,
        district: defaults.district,
        originLat: origin?.lat ?? null,
        originLng: origin?.lng ?? null,
        originAccuracyM: origin?.accuracyM ?? null,
        orderedFromHere: origin ? spot?.method === 'GPS' : null,
        pincode: f.pincode || null,
        directions: f.directions.trim() || null,
        deliveryNote: f.deliveryNote.trim() || null,
        isDefault: true,
      };
      const saved = initial?.id
        ? await call<AddressView>(`/users/me/addresses/${initial.id}`, { method: 'PUT', body })
        : await call<AddressView>('/users/me/addresses', { method: 'POST', body });
      onSaved(saved);
    } catch (e) {
      if (e instanceof ClientError && e.field) setErrs((p) => ({ ...p, [e.field === 'directions' ? 'loc' : (e.field as string)]: errText(e, lang) }));
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  const input = 'h-12 w-full rounded-xl border bg-card px-3.5 text-body text-ink outline-none transition-colors duration-150 placeholder:text-ink-3 focus:border-em-600 focus:shadow-[0_0_0_3px_rgba(28,87,53,0.12)]';
  const cls = (k: string): string => `${input} ${errs[k] ? 'border-danger' : 'border-line-2'}`;
  const Label = ({ id, children, req }: { id: string; children: React.ReactNode; req?: boolean }): React.ReactNode => (
    <label htmlFor={id} className="mb-1.5 block text-base font-semibold text-ink">
      {children} {req ? <span className="text-danger">*</span> : <span className="text-sm font-normal text-ink-3">({t.common.optional})</span>}
    </label>
  );
  const Err = ({ k }: { k: string }): React.ReactNode => (errs[k] ? <p className="mt-1 text-sm font-semibold text-danger">{errs[k]}</p> : null);
  const Step = ({ n, title }: { n: number; title: string }): React.ReactNode => (
    <div className="mb-3 flex items-center gap-2">
      <span className="grid h-7 w-7 place-items-center rounded-full bg-em-700 text-sm font-bold text-au-200">{n}</span>
      <h3 className="text-lg font-semibold">{title}</h3>
    </div>
  );
  const mapStart = village?.lat && village?.lng ? { lat: Number(village.lat), lng: Number(village.lng) } : { lat: BRAND.lat, lng: BRAND.lng };

  return (
    <div className="space-y-7">
      {/* 1 — village */}
      <section>
        <Step n={1} title={t.addr2.step1} />
        <button type="button" id="fb-village" onClick={() => setPicker(true)} className={`${cls('village')} flex items-center justify-between text-left`}>
          <span className={`flex items-center gap-2 ${village ? 'text-ink' : 'text-ink-3'}`}>
            <Icon name="map-pin" size={18} className="text-au-600" />
            {village?.name ?? t.area.picker}
          </span>
          <Icon name="chevron-down" size={18} className="text-ink-3" />
        </button>
        <p className="mt-1.5 text-sm text-ink-3">{t.addr2.villageHint}</p>
        <Err k="village" />
      </section>

      {/* 2 — people */}
      <section className="space-y-4">
        <Step n={2} title={t.addr2.step3} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label id="fb-name" req>
              {t.addr2.receiver}
            </Label>
            <input id="fb-name" value={f.receiverName} onChange={(e) => set('receiverName', e.target.value)} className={cls('receiverName')} autoComplete="name" />
            <Err k="receiverName" />
          </div>
          <div>
            <Label id="fb-guardian" req>
              {t.addr2.guardian}
            </Label>
            <input id="fb-guardian" value={f.guardianName} onChange={(e) => set('guardianName', e.target.value)} placeholder={t.addr2.guardianHint} className={cls('guardianName')} />
            <Err k="guardianName" />
          </div>
          <div>
            <Label id="fb-phone" req>
              {t.address.phone}
            </Label>
            <input id="fb-phone" type="tel" inputMode="numeric" maxLength={10} value={f.phone} onChange={(e) => set('phone', e.target.value.replace(/\D/g, ''))} placeholder="9876543210" className={cls('phone')} autoComplete="tel-national" />
            <Err k="phone" />
          </div>
          <div>
            <Label id="fb-alt">{t.addr2.altPhone}</Label>
            <input id="fb-alt" type="tel" inputMode="numeric" maxLength={10} value={f.altPhone} onChange={(e) => set('altPhone', e.target.value.replace(/\D/g, ''))} placeholder={t.addr2.altPhoneHint} className={cls('altPhone')} />
            <Err k="altPhone" />
          </div>
        </div>
        <div>
          <Label id="fb-note">{t.addr2.note}</Label>
          <input id="fb-note" value={f.deliveryNote} onChange={(e) => set('deliveryNote', e.target.value.slice(0, 300))} placeholder={t.addr2.noteHint} className={cls('deliveryNote')} />
        </div>
      </section>

      {/* 3 — the spot: by itself, one button to change it */}
      <section>
        <Step n={3} title={t.loc.title} />
        <div className={`space-y-3 rounded-2xl border p-3 ${errs.loc ? 'border-danger bg-[#fdf3f2]' : 'border-line bg-card'}`}>
          {spot ? (
            <>
              <PinPreview lat={spot.lat} lng={spot.lng} tileUrl={mapRules?.tileUrl} attribution={mapRules?.attribution} label={t.loc.title} />
              <p className="text-base text-ink-2">{spot.method === 'GPS' && spot.accuracyM !== null ? (spot.accuracyM > 60 ? t.loc.rough(Math.round(spot.accuracyM)) : t.loc.auto) : t.loc.mapChosen}</p>
            </>
          ) : elsewhere ? (
            <p role="status" className="text-base font-semibold text-ink">{t.loc.other}</p>
          ) : gpsBusy ? (
            <p role="status" className="text-base text-ink-2">{t.loc.taking}</p>
          ) : (
            <>
              <button type="button" onClick={() => void locate(true)} className={buttonClass('primary', 'md', true)}>
                <Icon name="current-location" size={18} /> {t.loc.retry}
              </button>
              {gpsNote ? <p className="text-base text-ink-2">{gpsNote}</p> : null}
            </>
          )}
          <button type="button" onClick={() => setMap(true)} className={buttonClass('secondary', 'md', true)}>
            <Icon name="map-2" size={18} /> {spot ? t.loc.edit : t.loc.map}
          </button>
          {spot ? null : (
            <div>
              <Label id="fb-dir">{t.addr2.directions}</Label>
              <textarea id="fb-dir" rows={2} value={f.directions} onChange={(e) => set('directions', e.target.value.slice(0, 500))} className={`${cls('loc')} h-auto py-3`} />
            </div>
          )}
        </div>
        <Err k="loc" />
      </section>

      {err && !Object.keys(errs).length ? <p className="text-base font-semibold text-danger">{err}</p> : null}
      {Object.keys(errs).length ? <p className="text-base font-semibold text-danger">{Object.values(errs)[0]}</p> : null}

      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => void save()} className={buttonClass('primary', 'lg', true)}>
          {busy ? t.common.saving : t.addr2.saveAndUse}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} className={`${buttonClass('ghost', 'lg')} shrink-0 whitespace-nowrap`}>
            {t.common.cancel}
          </button>
        ) : null}
      </div>

      <VillagePicker lang={lang} allowNotListed={false} open={picker} onClose={() => setPicker(false)} onPicked={onPicked} remember={false} selectedId={village?.id ?? null} />
      <MapPicker
        lang={lang}
        open={map}
        onClose={() => setMap(false)}
        start={spot ?? mapStart}
        tileUrl={defaults.map?.tileUrl}
        attribution={defaults.map?.attribution}
        onPick={(p) => {
          // unmoved → it stays what it was (with the GPS reading's accuracy); moved or from a link → a hand-placed pin
          setLoc((old) => (p.moved || !spot || !old ? { lat: p.lat, lng: p.lng, accuracyM: null, method: 'MAP_PIN', fixId: null } : old));
          setMap(false);
          setErrs((e) => {
            const { loc: _drop, ...rest } = e;
            void _drop;
            return rest;
          });
        }}
      />
    </div>
  );
}

export type { VillageOption };
