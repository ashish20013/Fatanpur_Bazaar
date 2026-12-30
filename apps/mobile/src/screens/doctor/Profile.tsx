import React, { useCallback, useEffect, useState } from 'react';
import { WorkSwitch } from '../../components/WorkSwitch';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PhotoPick } from '../../components/ServiceFeedback';
import { RingSetupLink } from '../../components/RingSetup';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { useAppMode } from '../../navigation/RoleNavigator';
import { doctorDict } from '../../i18n/doctor';
import { DoctorWork } from '../../components/doctor/DoctorWork';

type Hist = { oldFee: string | null; newFee: string; byRole: string; byName: string | null; reason: string | null; at: string };
type Me = { id: number; name: string; qualification: string; speciality: string; regNo: string; council: string; languages: string | null; about: string | null; fee: string; available: boolean; listed: boolean; feeMax: number; commissionPct: string; feeHistory: Hist[] };

/** v2 P9d-1 (C157) — the doctor's own profile in the app: fee (his own, audited), available today, languages, about. */
export default function DoctorProfileScreen(): React.JSX.Element {
  const { staffLang, setStaffLang } = useLang();
  const lang = staffLang ?? 'hi';
  const d = doctorDict[lang];
  const { doctorAppOn } = useSettings();
  const { switchTo } = useAppMode();
  const [me, setMe] = useState<Me | null>(null);
  const [fee, setFee] = useState('');
  const [reason, setReason] = useState('');
  const [languages, setLanguages] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const fill = (m: Me): void => {
    setMe(m);
    setFee(String(Math.round(Number(m.fee))));
    setLanguages(m.languages ?? '');
    setAbout(m.about ?? '');
  };
  const load = useCallback(async (): Promise<void> => {
    try {
      fill(await api.get<Me>('/doctor/me'));
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    if (doctorAppOn) void load();
  }, [load, doctorAppOn]);

  const save = async (body: Record<string, unknown>): Promise<void> => {
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      fill(await api.put<Me>('/doctor/me', body));
      setReason('');
      setOk(d.saved);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); setReloadKey((k) => k + 1); void load().finally(() => setRefreshing(false)); }} />}>
        <View style={styles.row}>
          <Text style={[styles.title, { flex: 1 }]}>{d.title}</Text>
          <Pressable accessibilityRole="button" onPress={() => setStaffLang(lang === 'hi' ? 'en' : 'hi')} style={styles.chip}>
            <Text style={styles.chipText}>{d.lang}</Text>
          </Pressable>
        </View>
        {!doctorAppOn ? <Text style={[styles.card, styles.item]}>{d.appOff}</Text> : null}
        {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
        {ok ? <Text style={styles.ok}>{ok}</Text> : null}
        {doctorAppOn && me ? (
          <>
            <View style={styles.card}>
              <Text style={[styles.item, { fontWeight: '700' }]}>{me.name}</Text>
              <Text style={styles.meta}>
                {me.qualification} · {me.speciality}
              </Text>
              <Text style={styles.meta}>{d.verified(me.council, me.regNo)}</Text>
              <PhotoPick lang={lang} subject="DOCTOR" id={me.id} name={me.name} />
            </View>
            {!me.listed ? <Text style={[styles.card, styles.item]}>{d.hidden}</Text> : null}
            <View style={styles.card}>
              <View style={styles.row}>
                <Text style={[styles.item, { flex: 1, fontWeight: '700' }]}>{d.available}</Text>
                <Switch accessibilityLabel={d.available} value={me.available} disabled={busy} onValueChange={(v) => void save({ available: v })} trackColor={{ true: colors.g700, false: colors.line }} />
              </View>
              <Text style={styles.meta}>{d.availableHint}</Text>
            </View>
            {/* v2 P9d-2 — consultations and slots */}
            <DoctorWork lang={lang} reloadKey={reloadKey} onSlots={() => void api.get<Me>('/doctor/me').then(setMe, () => undefined)} />
            <View style={styles.card}>
              <Input label={d.fee} value={fee} keyboardType="number-pad" maxLength={5} onChangeText={(v) => setFee(v.replace(/\D/g, ''))} />
              <Text style={styles.meta}>{d.feeHelp(me.feeMax, me.commissionPct)}</Text>
              {fee !== String(Math.round(Number(me.fee))) ? <Input label={d.feeReason} value={reason} maxLength={255} onChangeText={setReason} /> : null}
              <Input label={d.languages} value={languages} maxLength={120} onChangeText={setLanguages} />
              <Input label={d.about} value={about} maxLength={1000} multiline onChangeText={setAbout} />
              <Text style={styles.meta}>{d.aboutHelp}</Text>
              <Button label={d.save} loading={busy} disabled={!fee} onPress={() => void save({ fee: Number(fee), reason: reason.trim() || undefined, languages: languages.trim() || null, about: about.trim() || null })} />
            </View>
            <View style={styles.card}>
              <Text style={styles.h2}>{d.history}</Text>
              {me.feeHistory.map((h, i) => (
                <Text key={i} style={styles.meta}>
                  {h.oldFee === null ? '' : `₹${h.oldFee} → `}₹{h.newFee} · {h.byRole === 'DOCTOR' ? d.byYou : d.byAdmin(h.byName)}
                  {h.reason && h.reason !== 'registration' ? ` · ${h.reason}` : h.oldFee === null ? ` · ${d.first}` : ''}
                </Text>
              ))}
            </View>
            <Text style={styles.meta}>{d.soon}</Text>
          </>
        ) : null}
        <RingSetupLink /><WorkSwitch />
        <Button variant="ghost" label={d.shopAsCustomer} onPress={() => switchTo('customer')} style={{ marginTop: space[4] }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  list: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  title: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  h2: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  chipText: { fontSize: t.sm, color: colors.ink2, fontWeight: '600' },
  err: { fontSize: t.body, color: colors.danger },
  ok: { fontSize: t.body, color: colors.em700, fontWeight: '600' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: space[2], borderWidth: 1, borderColor: colors.line },
  meta: { fontSize: t.sm, color: colors.ink3 },
  item: { fontSize: t.body, color: colors.ink },
});
