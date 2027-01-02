import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LISTING_KINDS, type ListingKind, type ListingView, type VillageOption } from '@fb/shared-types';
import { PhotoPick } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { useLang } from '../../store/lang';
import { useAuth } from '../../store/auth';
import { schoolsDict } from '../../i18n/schools';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'SchoolAdd'>;
const blank = { kind: 'SCHOOL' as ListingKind, name: '', villageId: null as number | null, villageText: '', address: '', classes: '', medium: '', feesText: '', timings: '', about: '' };

/** v2 P9b-2 (C154) — "अपना स्कूल / कोचिंग जोड़ें" in the app (signed in); the admin reviews it. */
export default function SchoolAddScreen({ navigation }: Props): React.JSX.Element {
  const L = useLang().lang === 'en' ? 'en' : 'hi';
  const d = schoolsDict[L];
  const { user } = useAuth();
  const [f, setF] = useState(blank);
  const [villages, setVillages] = useState<VillageOption[]>([]);
  const [mine, setMine] = useState<ListingView[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [v, m] = await Promise.all([api.get<{ villages: VillageOption[] }>('/service-area/villages'), api.get<ListingView[]>('/listings/mine')]);
      setVillages(v.villages ?? []);
      setMine(m);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    navigation.setOptions({ title: d.addTitle });
    if (!user) {
      navigation.replace('Phone', { then: { name: 'SchoolAdd' } });
      return;
    }
    void load();
  }, [load, navigation, user, d.addTitle]);
  const picked = villages.find((v) => v.id === f.villageId) ?? null;
  const send = async (): Promise<void> => {
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await api.post('/listings', {
        kind: f.kind,
        name: f.name.trim(),
        villageId: picked ? picked.id : null,
        villageText: picked ? (picked.nameHi ?? picked.name) : f.villageText.trim(),
        address: f.address.trim(),
        classes: f.classes.trim(),
        medium: f.medium.trim() || null,
        feesText: f.feesText.trim() || null,
        timings: f.timings.trim() || null,
        about: f.about.trim() || null,
      });
      setOk(d.sent);
      setF(blank);
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const chip = (on: boolean, label: string, onPress: () => void, key: string) => (
    <Pressable key={key} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={onPress} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
  return (
    <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
      <Text style={styles.body}>{d.addLead}</Text>
      <Text style={styles.label}>{d.kind}</Text>
      <View style={styles.chips}>
        {LISTING_KINDS.map((k) => chip(f.kind === k, d[k], () => setF({ ...f, kind: k }), k))}
      </View>
      <Input label={d.name} value={f.name} maxLength={150} onChangeText={(v) => setF({ ...f, name: v })} required />
      <Text style={styles.label}>{d.villagePick}</Text>
      <View style={styles.chips}>
        {villages.slice(0, 30).map((v) => chip(f.villageId === v.id, L === 'hi' ? (v.nameHi ?? v.name) : v.name, () => setF({ ...f, villageId: f.villageId === v.id ? null : v.id }), String(v.id)))}
      </View>
      {!picked ? <Input label={d.villageText} value={f.villageText} maxLength={120} onChangeText={(v) => setF({ ...f, villageText: v })} required /> : null}
      <Input label={d.address} value={f.address} maxLength={300} onChangeText={(v) => setF({ ...f, address: v })} required />
      <Input label={d.classes} placeholder={d.classesPh} value={f.classes} maxLength={120} onChangeText={(v) => setF({ ...f, classes: v })} required />
      <Input label={d.medium} placeholder={d.mediumPh} value={f.medium} maxLength={60} onChangeText={(v) => setF({ ...f, medium: v })} />
      <Input label={d.fees} placeholder={d.feesPh} value={f.feesText} maxLength={120} onChangeText={(v) => setF({ ...f, feesText: v })} />
      <Input label={d.timings} placeholder={d.timingsPh} value={f.timings} maxLength={120} onChangeText={(v) => setF({ ...f, timings: v })} />
      <Input label={d.about} value={f.about} maxLength={1000} multiline onChangeText={(v) => setF({ ...f, about: v })} />
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {ok ? <Text style={styles.ok}>{ok}</Text> : null}
      <Button label={d.send} loading={busy} disabled={busy || f.name.trim().length < 3 || f.address.trim().length < 5 || !f.classes.trim() || (!picked && f.villageText.trim().length < 2)} onPress={() => void send()} />
      {mine.length ? <Text style={styles.label}>{d.mine}</Text> : null}
      {mine.map((m) => (
        <View key={m.id} style={styles.card}>
          <Text style={styles.body}>
            {m.name} · {m.villageText} — {d.status[m.status ?? ''] ?? m.status}
          </Text>
          {m.reason ? <Text style={styles.err}>{m.reason}</Text> : null}
          {m.status === 'PENDING' || m.status === 'APPROVED' ? <PhotoPick lang={L} subject="LISTING" id={m.id} name={m.name} /> : null}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: space[4], gap: space[2] },
  body: { fontSize: t.md, fontFamily: font.body, color: colors.ink2 },
  label: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink, marginTop: space[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  chipText: { fontSize: t.md, color: colors.ink2 },
  chipTextOn: { color: colors.card },
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space[3] },
  err: { fontSize: t.sm, color: colors.danger },
  ok: { fontSize: t.md, color: colors.g700, backgroundColor: colors.g50, padding: space[3], borderRadius: radius.md },
});
