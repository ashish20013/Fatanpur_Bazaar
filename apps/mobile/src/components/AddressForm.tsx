import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { inOtherVillage, type VillageOption } from '@fb/shared-types';
import { api, ApiError } from '../services/api';
import { requestLocationPermission } from '../services/location';
import { acquireFix, registerFix } from '../services/pin';
import { LiveMap } from './map/LiveMap';
import { MapPin } from './MapPin';
import { useSettings } from '../store/settings';
import { Input } from './Input';
import { Button } from './Button';
import { Icon } from './Icon';
import { VillagePicker } from './VillagePicker';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { useName, useSite } from '../store/lang';

export interface AddressFormValue {
  id?: number;
  label?: string;
  receiverName: string;
  phone: string;
  villageId: number | null;
  villageName: string;
  areaText: string;
  directions?: string | null;
  guardianName?: string | null;
  altPhone?: string | null;
  district?: string | null;
  pincode?: string | null;
  deliveryNote?: string | null;
  /** the saved pin (A52) — shown as confirmed; re-sent unchanged so the server keeps how it was confirmed */
  lat?: number | null;
  lng?: number | null;
}

interface SaveResult {
  id: number;
  serviceability: { serviceable: boolean };
}

/** Written directions shorter than this are not directions. Same bar as the website's form. */
const MIN_DIRECTIONS = 10;

/**
 * The address form, the same as the website's (C188, owner 26 Dec): village → who receives → the spot. The spot is taken
 * from the phone by itself and shown on a small map; one button changes it, by the map or a Google Maps link. The
 * guardian's name stays: in a village it IS the address ("रामलाल का घर"). No location at all → the route in words.
 */
export function AddressForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial?: Partial<AddressFormValue>;
  onSaved: (result: SaveResult) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const pick = useName();
  const site = useSite();
  const settings = useSettings();

  const [villageId, setVillageId] = useState<number | null>(initial?.villageId ?? null);
  const [villageName, setVillageName] = useState(initial?.villageName ?? '');
  const [notListed, setNotListed] = useState(false);
  const [areaText, setAreaText] = useState(initial?.areaText ?? '');
  const [pickerOpen, setPickerOpen] = useState(false);

  const [receiverName, setReceiverName] = useState(initial?.receiverName ?? '');
  const [guardianName, setGuardianName] = useState(initial?.guardianName ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [altPhone, setAltPhone] = useState(initial?.altPhone ?? '');
  const district = initial?.district ?? settings.defaultDistrict;
  const pincode = initial?.pincode ?? settings.defaultPincode;
  const [directions, setDirections] = useState(initial?.directions ?? '');
  const [deliveryNote, setDeliveryNote] = useState(initial?.deliveryNote ?? '');

  /*
   * A52 / §11.6 — kept apart: `origin` is the phone's reading (where the order was placed from); `pin` is where the
   * goods go. The phone's spot is used for it until the customer places another.
   */
  const [origin, setOrigin] = useState<{ lat: number; lng: number; accuracyM: number } | null>(null);
  const [pin, setPin] = useState<{ lat: number; lng: number; accuracyM: number | null; fromGps: boolean; fixId: number | null } | null>(
    typeof initial?.lat === 'number' && typeof initial?.lng === 'number' ? { lat: initial.lat, lng: initial.lng, accuracyM: null, fromGps: false, fixId: null } : null,
  );
  const [villageAt, setVillageAt] = useState<{ lat: number; lng: number } | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [gpsNote, setGpsNote] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const elsewhere = pin?.fromGps === true && inOtherVillage(pin, villageAt);
  const spot = elsewhere ? null : pin;

  const [errs, setErrs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * §11.2–11.4: several fresh readings → the best; above the owner's limit it is ignored. The nearest served village is
   * filled in too when none is chosen. `ask` = he pressed the button himself.
   */
  const locate = async (ask: boolean): Promise<void> => {
    setLocating(true);
    setGpsNote(null);
    try {
      if (!(await requestLocationPermission())) {
        if (ask) setGpsNote(site.loc.denied);
        return;
      }
      const m = settings.map;
      const r = await acquireFix({ readings: m.gpsReadings, timeoutMs: 15_000, maxAgeMs: m.gpsMaxAgeSec * 1000, thresholdM: m.gpsThresholdM });
      if (!r.ok) {
        if (ask) setGpsNote(r.reason === 'TOO_INACCURATE' && r.accuracyM !== null ? site.loc.weak(r.accuracyM) : site.loc.denied);
        return;
      }
      const here = { lat: r.reading.lat, lng: r.reading.lng, accuracyM: r.reading.accuracyM };
      setOrigin(here);
      const fixId = await registerFix(r.reading);
      // what he has placed by hand meanwhile is never overwritten
      setPin((old) => (old && !ask ? old : { ...here, fromGps: true, fixId }));
      const near = await api.get<{ villages?: VillageOption[] }>(`/service-area/villages?lat=${here.lat}&lng=${here.lng}`).catch(() => null);
      const check = await api.post<{ serviceable: boolean }>('/service-area/check', here).catch(() => null);
      const v = check?.serviceable ? near?.villages?.[0] : undefined;
      if (v && !chosen.current) onPickVillage(v);
    } catch {
      if (ask) setGpsNote(site.loc.denied);
    } finally {
      setLocating(false);
    }
  };
  const chosen = useRef(initial?.villageId != null);
  useEffect(() => {
    if (!initial?.id) void locate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const mapStart = spot ?? villageAt ?? { lat: 25.742, lng: 81.954 };

  const onPickVillage = (v: VillageOption): void => {
    chosen.current = true;
    setVillageId(v.id);
    setVillageName(pick(v.name, v.nameHi));
    if (typeof v.lat === 'number' && typeof v.lng === 'number') setVillageAt({ lat: v.lat, lng: v.lng });
    setNotListed(false);
  };

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (villageId === null && areaText.trim().length === 0) e.village = site.area.picker;
    if (!receiverName.trim()) e.receiverName = site.addr2.required(site.addr2.receiver);
    if (!guardianName.trim()) e.guardianName = site.addr2.required(site.addr2.guardian);
    if (!/^[6-9]\d{9}$/.test(phone)) e.phone = site.addr2.phoneWrong;
    if (altPhone && !/^[6-9]\d{9}$/.test(altPhone)) e.altPhone = site.addr2.phoneWrong;
    if (settings.requireLocation && !spot && directions.trim().length < MIN_DIRECTIONS) e.loc = site.loc.need;
    setErrs(e);
    return Object.keys(e).length === 0;
  }

  const save = async (): Promise<void> => {
    setError(null);
    if (!validate()) return;
    setSaving(true);
    try {
      /*
       * A52: the delivery point is the pin the customer confirmed (the server decides whether it was the
       * GPS suggestion unmoved or a hand-placed pin). The phone's reading is only the order's origin.
       */
      const body = {
        receiverName: receiverName.trim(),
        guardianName: guardianName.trim(),
        phone,
        altPhone: altPhone.trim() || null,
        district: district.trim() || null,
        pincode: pincode.trim() || null,
        directions: directions.trim() || null,
        deliveryNote: deliveryNote.trim() || null,
        villageId,
        areaText: notListed ? areaText.trim() || null : null,
        pin: spot ? { lat: spot.lat, lng: spot.lng, deviceFixId: spot.fixId } : null,
        locationMethod: spot ? (spot.fromGps ? ('GPS' as const) : ('MAP_PIN' as const)) : ('DESCRIBED' as const),
        originLat: origin?.lat ?? null,
        originLng: origin?.lng ?? null,
        originAccuracyM: origin?.accuracyM ?? null,
        orderedFromHere: origin ? (spot?.fromGps ?? false) : null,
      };
      const res = initial?.id
        ? await api.put<SaveResult>(`/users/me/addresses/${initial.id}`, body)
        : await api.post<SaveResult>('/users/me/addresses', body);
      onSaved(res);
    } catch (e) {
      if (e instanceof ApiError) {
        // The server names the field it refused; show it there rather than as a wall of red.
        const field = (e.data?.field as string | undefined) ?? null;
        if (field) setErrs((p) => ({ ...p, [field === 'directions' ? 'loc' : field]: e.messageHi }));
        else setError(e.messageHi);
      } else {
        setError(site.common.error);
      }
    } finally {
      setSaving(false);
    }
  };

  const Err = ({ k }: { k: string }): React.JSX.Element | null => (errs[k] ? <Text style={styles.error}>{errs[k]}</Text> : null);

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={{ padding: space[4], paddingBottom: space[10] }} keyboardShouldPersistTaps="handled">
      <Text style={styles.step}>{site.addr2.step1}</Text>
      <Text style={styles.label}>
        {site.address.village}
        <Text style={styles.required}> *</Text>
      </Text>
      <Text style={styles.hint}>{site.addr2.villageHint}</Text>
      {notListed ? (
        <View>
          <Input value={areaText} onChangeText={setAreaText} placeholder={site.area.searchPlaceholder} />
          <Pressable onPress={() => setNotListed(false)}>
            <Text style={styles.link}>← {site.area.picker}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable style={styles.villageBox} onPress={() => setPickerOpen(true)}>
          <Icon name="map-pin" size={18} color={colors.au600} />
          <Text style={villageName ? styles.villageText : styles.villagePlaceholder}>{villageName || site.area.picker}</Text>
          <Icon name="chevron-down" size={16} color={colors.ink3} />
        </Pressable>
      )}
      <Err k="village" />

      <Text style={styles.step}>{site.addr2.step3}</Text>
      <Input label={site.addr2.receiver} required value={receiverName} onChangeText={setReceiverName} maxLength={120} />
      <Err k="receiverName" />
      {/* In a village the guardian's name is how the house is known — so it is required here too. */}
      <Input label={site.addr2.guardian} required value={guardianName} onChangeText={setGuardianName} placeholder={site.addr2.guardianHint} maxLength={120} />
      <Err k="guardianName" />
      <Input
        label={site.address.phone}
        required
        value={phone}
        onChangeText={(v) => setPhone(v.replace(/\D/g, '').slice(0, 10))}
        keyboardType="number-pad"
        maxLength={10}
      />
      <Err k="phone" />
      <Input
        label={site.addr2.altPhone}
        value={altPhone}
        onChangeText={(v) => setAltPhone(v.replace(/\D/g, '').slice(0, 10))}
        placeholder={site.addr2.altPhoneHint}
        keyboardType="number-pad"
        maxLength={10}
      />
      <Err k="altPhone" />

      <Input label={site.addr2.note} value={deliveryNote} onChangeText={setDeliveryNote} placeholder={site.addr2.noteHint} maxLength={300} />

      <Text style={styles.step}>{site.loc.title}</Text>
      {spot ? (
        <>
          <LiveMap markers={[{ lat: spot.lat, lng: spot.lng, kind: 'pin', label: site.loc.title }]} label={site.loc.title} height={180} />
          <Text style={styles.hint}>{spot.fromGps && spot.accuracyM !== null ? (spot.accuracyM > 60 ? site.loc.rough(Math.round(spot.accuracyM)) : site.loc.auto) : site.loc.mapChosen}</Text>
        </>
      ) : elsewhere ? (
        <Text style={styles.q}>{site.loc.other}</Text>
      ) : locating ? (
        <Text style={styles.q}>{site.loc.taking}</Text>
      ) : (
        <>
          <Button label={site.loc.retry} onPress={() => void locate(true)} />
          {gpsNote ? <Text style={styles.hint}>{gpsNote}</Text> : null}
          <View style={{ height: space[2] }} />
        </>
      )}
      <Button label={spot ? site.loc.edit : site.loc.map} onPress={() => setMapOpen(true)} variant="secondary" />
      <MapPin
        visible={mapOpen}
        start={mapStart}
        onClose={() => setMapOpen(false)}
        onPick={(p) => {
          // unmoved → it stays what it was (with the reading's accuracy); moved or from a link → a hand-placed pin
          setPin((old) => (p.moved || !spot || !old ? { lat: p.lat, lng: p.lng, accuracyM: null, fromGps: false, fixId: null } : old));
          setErrs(({ loc: _done, ...rest }) => rest);
          setMapOpen(false);
        }}
      />
      {spot ? null : (
        <View style={{ marginTop: space[3] }}>
          <Input label={site.addr2.directions} value={directions} onChangeText={setDirections} maxLength={500} multiline />
        </View>
      )}
      <Err k="loc" />

      {/* also here: the field with the mistake may be far above the button */}
      {(error ?? Object.values(errs)[0]) ? <Text style={styles.error} accessibilityRole="alert">{error ?? Object.values(errs)[0]}</Text> : null}
      <View style={{ height: space[4] }} />
      <Button label={site.addr2.saveAndUse} onPress={() => void save()} loading={saving} />
      <View style={{ height: space[2] }} />
      <Button label={site.common.cancel} onPress={onCancel} variant="ghost" />

      <VillagePicker
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(v) => {
          onPickVillage(v);
          setPickerOpen(false);
        }}
        onNotListed={() => {
          chosen.current = true;
          setPickerOpen(false);
          setNotListed(true);
          setVillageId(null);
          setVillageName('');
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.paper },
  step: { fontFamily: font.display, fontSize: t.lg, color: colors.ink, marginTop: space[5], marginBottom: space[2] },
  label: { fontSize: t.sm, fontFamily: font.bodySemi, color: colors.ink2, marginBottom: 2 },
  hint: { fontSize: t.base, color: colors.ink3, marginBottom: space[2] },
  required: { color: colors.danger },
  villageBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: radius.sm,
    paddingHorizontal: space[3],
    backgroundColor: colors.card,
  },
  villageText: { flex: 1, fontSize: t.body, color: colors.ink, fontFamily: font.bodySemi },
  villagePlaceholder: { flex: 1, fontSize: t.body, color: colors.ink3 },
  link: { fontSize: t.base, color: colors.em700, fontFamily: font.bodySemi, marginTop: space[2] },
  q: { fontSize: t.body, color: colors.ink, marginBottom: space[2] },
  error: { color: colors.danger, fontSize: t.base, marginTop: 2, marginBottom: space[1] },
});
