import { sayTime } from '@fb/shared-types';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CardPhoto, CardVideo, RatingLine, ServiceReviews } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { openConsultPayment } from '../../services/gateway';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useAuth } from '../../store/auth';
import { useLang } from '../../store/lang';
import { consultDict } from '../../i18n/consult';
import type { PublicDoctor } from './Doctors';

type Props = NativeStackScreenProps<CustomerStackParamList, 'DoctorBook'>;
type Slot = { id: number; date: string; start: string; end: string };

/** v2 P9d-2 (C158) — one doctor: free times, patient details, consent (TPG 2020), pay first (wallet now or online). */
export default function DoctorBookScreen({ navigation, route }: Props): React.JSX.Element {
  const { lang } = useLang();
  const d = consultDict[lang === 'en' ? 'en' : 'hi'];
  const { user } = useAuth();
  const [doc, setDoc] = useState<PublicDoctor | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [day, setDay] = useState('');
  const [slot, setSlot] = useState<number | null>(null);
  const [name, setName] = useState(user?.name ?? '');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'F' | 'M' | 'O' | ''>('');
  const [problem, setProblem] = useState('');
  const [consent, setConsent] = useState(false);
  const [pay, setPay] = useState<'WALLET' | 'ONLINE'>('WALLET');
  const [wallet, setWallet] = useState('0.00');
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [dd, ss] = await Promise.all([api.get<PublicDoctor>(`/doctors/${route.params.id}`), api.get<Slot[]>(`/doctors/${route.params.id}/slots`)]);
      setDoc(dd);
      setSlots(ss);
      setDay((cur) => cur || ss[0]?.date || '');
      if (user) {
        const [w, m] = await Promise.all([api.get<{ balance: string }>('/users/me/wallet?perPage=1').catch(() => ({ balance: '0.00' })), api.get<{ gateway: boolean }>('/payments/methods').catch(() => ({ gateway: false }))]);
        setWallet(w.balance);
        setOnline(Boolean(m.gateway));
        if (Number(w.balance) < Number(dd.fee) && m.gateway) setPay('ONLINE');
      }
    } catch (e) {
      setErr(errText(e));
    }
  }, [route.params.id, user]);
  useEffect(() => {
    void load();
  }, [load]);
  const days = useMemo(() => [...new Set(slots.map((s) => s.date))], [slots]);

  const submit = async (): Promise<void> => {
    if (!slot || !gender || !consent || name.trim().length < 2 || !age || problem.trim().length < 5) {
      setErr(d.need);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const c = await api.post<{ number: string; status: string }>('/consultations', { doctorId: route.params.id, slotId: slot, patientName: name.trim(), patientAge: Number(age), patientGender: gender, problem: problem.trim(), consent: true, payMethod: pay });
      if (c.status === 'PENDING_PAYMENT') await openConsultPayment(c.number).catch(() => undefined);
      navigation.replace('Consultation', { number: c.number });
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (!doc) return err ? <Text style={[styles.err, { padding: space[4] }]}>{err}</Text> : <ActivityIndicator color={colors.em700} style={{ marginTop: space[8] }} />;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <CardPhoto photo={doc.photo} alt={doc.name} big />
        <CardVideo video={doc.video} lang={lang === 'en' ? 'en' : 'hi'} />
        <Text style={styles.h1}>{doc.name}</Text>
        <RatingLine rating={doc.rating} lang={lang === 'en' ? 'en' : 'hi'} />
        <Text style={styles.meta}>
          {doc.qualification} · {doc.depts?.length ? doc.depts.map((x) => (lang === 'en' ? x.nameEn : x.nameHi)).join(', ') : doc.speciality}
          {doc.experienceYears ? ` · ${d.years(doc.experienceYears)}` : ''}
        </Text>
        <Text style={styles.small}>{d.reg(doc.council, doc.regNo)}</Text>
        {doc.about ? <Text style={styles.meta}>{doc.about}</Text> : null}
        <Text style={styles.fee}>{d.fee(doc.fee)}</Text>
      </View>
      <Text style={styles.warn}>{d.emergency}</Text>
      <View style={styles.card}>
        <Text style={styles.h2}>{d.slots}</Text>
        {!slots.length ? <Text style={styles.meta}>{d.noSlots}</Text> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
          {days.map((x) => (
            <Pressable key={x} accessibilityRole="button" accessibilityState={{ selected: day === x }} onPress={() => { setDay(x); setSlot(null); }} style={[styles.chip, day === x && styles.chipOn]}>
              <Text style={[styles.chipText, day === x && styles.chipTextOn]}>{x}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={styles.grid}>
          {slots.filter((s) => s.date === day).map((s) => (
            <Pressable key={s.id} accessibilityRole="radio" accessibilityState={{ checked: slot === s.id }} onPress={() => setSlot(s.id)} style={[styles.slot, slot === s.id && styles.chipOn]}>
              <Text style={[styles.chipText, slot === s.id && styles.chipTextOn]}>{sayTime(s.start, lang === 'en' ? 'en' : 'hi')}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {slots.length ? (
        <View style={styles.card}>
          <Text style={styles.h2}>{d.who}</Text>
          <Input label={d.name} required value={name} onChangeText={setName} maxLength={100} />
          <Input label={d.age} required keyboardType="number-pad" value={age} onChangeText={(v) => setAge(v.replace(/\D/g, '').slice(0, 3))} maxLength={3} />
          <Text style={styles.label}>{d.gender} *</Text>
          <View style={styles.row}>
            {(['F', 'M', 'O'] as const).map((g) => (
              <Pressable key={g} accessibilityRole="radio" accessibilityState={{ checked: gender === g }} onPress={() => setGender(g)} style={[styles.slot, { flex: 1 }, gender === g && styles.chipOn]}>
                <Text style={[styles.chipText, gender === g && styles.chipTextOn]}>{d[g]}</Text>
              </Pressable>
            ))}
          </View>
          <Input label={d.problem} required value={problem} onChangeText={setProblem} maxLength={1000} multiline />
          <View style={styles.consent}>
            <Switch accessibilityLabel={d.consent} value={consent} onValueChange={setConsent} trackColor={{ true: colors.g700, false: colors.line }} />
            <Text style={[styles.small, { flex: 1 }]}>{d.consent}</Text>
          </View>
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: pay === 'WALLET' }} onPress={() => setPay('WALLET')} style={[styles.payRow, pay === 'WALLET' && styles.chipOn]}>
            <Text style={styles.meta}>{d.payWallet(wallet)}</Text>
          </Pressable>
          {online ? (
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: pay === 'ONLINE' }} onPress={() => setPay('ONLINE')} style={[styles.payRow, pay === 'ONLINE' && styles.chipOn]}>
              <Text style={styles.meta}>{d.payOnline}</Text>
            </Pressable>
          ) : null}
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <Button label={d.book(doc.fee)} loading={busy} onPress={() => void submit()} />
        </View>
      ) : null}
      <ServiceReviews lang={lang === 'en' ? 'en' : 'hi'} subject="DOCTOR" id={doc.id} rating={doc.rating} wide />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: space[2], borderWidth: 1, borderColor: colors.line },
  h1: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  h2: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  label: { fontSize: t.sm, fontWeight: '600', color: colors.ink },
  meta: { fontSize: t.body, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
  fee: { fontSize: t.body, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  warn: { fontSize: t.sm, color: colors.ink2, backgroundColor: colors.au50, padding: space[3], borderRadius: radius.md },
  err: { fontSize: t.body, color: colors.danger },
  row: { flexDirection: 'row', gap: space[2] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  slot: { minHeight: 48, minWidth: 72, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.em50, borderColor: colors.g700 },
  chipText: { fontSize: t.body, color: colors.ink2, fontVariant: ['tabular-nums'] },
  chipTextOn: { color: colors.em700, fontWeight: '700' },
  consent: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
  payRow: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
});
