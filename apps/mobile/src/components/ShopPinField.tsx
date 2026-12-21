import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { requestLocationPermission } from '../services/location';
import { acquireFix, registerFix } from '../services/pin';
import { useSettings } from '../store/settings';
import { useSite } from '../store/lang';
import { shopKycDict } from '../i18n/shopKyc';
import { colors, font, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { MapPin } from './MapPin';

export type ShopPin = { lat: number; lng: number; deviceFixId: number | null; gps: boolean };

/**
 * v2 P7c (§11.3, §11.4, §11.6) — the shop's pickup pin, same rules as the website: GPS (≤ 500 m) only suggests,
 * the shopkeeper confirms on the map; the server decides the source again on save.
 */
export function ShopPinField({ lang, value, onChange, start }: { lang: 'hi' | 'en'; value: ShopPin | null; onChange: (p: ShopPin) => void; start?: { lat: number; lng: number } | null }): React.JSX.Element {
  const site = useSite();
  const settings = useSettings();
  const k = shopKycDict[lang];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<{ lat: number; lng: number; fixId: number | null } | null>(null);

  const begin = async (): Promise<void> => {
    setBusy(true);
    setNote(null);
    setSuggest(null);
    try {
      if (await requestLocationPermission()) {
        const m = settings.map;
        const r = await acquireFix({ readings: m.gpsReadings, timeoutMs: 15_000, maxAgeMs: m.gpsMaxAgeSec * 1000, thresholdM: m.gpsThresholdM });
        if (r.ok) {
          const fixId = await registerFix(r.reading, 'STORE');
          setSuggest({ lat: r.reading.lat, lng: r.reading.lng, fixId });
          setNote(site.loc.gpsSuggest(r.reading.accuracyM));
        } else setNote(r.reason === 'TOO_INACCURATE' && r.accuracyM !== null ? site.loc.weak(r.accuracyM) : site.loc.denied);
      } else setNote(site.loc.denied);
    } catch {
      setNote(site.loc.denied);
    } finally {
      setBusy(false);
      setOpen(true);
    }
  };

  return (
    <View style={{ gap: space[2] }}>
      <Text style={styles.label}>{k.pinTitle} *</Text>
      <Text style={styles.help}>{k.pinHelp}</Text>
      {value ? <Text style={styles.ok}>{value.gps ? k.pinDoneGps : k.pinDoneMap}</Text> : null}
      <Button variant={value ? 'secondary' : 'primary'} label={value ? k.pinChange : k.pinGet} loading={busy} onPress={() => void begin()} />
      <MapPin
        visible={open}
        start={suggest ?? value ?? start ?? { lat: 25.742, lng: 81.954 }}
        note={note}
        onClose={() => setOpen(false)}
        onPick={(p) => {
          const gps = suggest !== null && !p.moved;
          onChange({ lat: p.lat, lng: p.lng, deviceFixId: suggest?.fixId ?? null, gps });
          setSuggest(null);
          setOpen(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
});
