import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { openConsultPayment } from '../../services/gateway';
import { Button } from '../../components/Button';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useLang } from '../../store/lang';
import { consultDict } from '../../i18n/consult';

type Props = NativeStackScreenProps<CustomerStackParamList, 'Consultation'>;
export type ConsultView = { number: string; status: string; date: string; start: string; end: string; doctor: { name: string; qualification: string; speciality: string; regNo: string; council: string }; patientName: string; patientAge: number; patientGender: 'F' | 'M' | 'O'; problem: string; fee: string; refunded: string; cancelReason: string | null; canPay: boolean; canCancel: boolean; cancelHours: number };

/** v2 P9d-2 — one consultation: status, pay / check (back from the browser), cancel in time. */
export default function ConsultationScreen({ route }: Props): React.JSX.Element {
  const { lang } = useLang();
  const d = consultDict[lang === 'en' ? 'en' : 'hi'];
  const no = route.params.number;
  const [c, setC] = useState<ConsultView | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      const v = await api.get<ConsultView>(`/consultations/${no}`);
      setC(v.status === 'PENDING_PAYMENT' ? await api.post<ConsultView>(`/consultations/${no}/check`, {}) : v);
    } catch (e) {
      setErr(errText(e));
    }
  }, [no]);
  useEffect(() => {
    void load();
    // back from Cashfree's page in the browser → ask our server again
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void load();
    });
    return () => sub.remove();
  }, [load]);
  const run = async (fn: () => Promise<ConsultView | void>): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fn();
      if (r) setC(r);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  if (!c) return err ? <Text style={[styles.err, { padding: space[4] }]}>{err}</Text> : <ActivityIndicator color={colors.em700} style={{ marginTop: space[8] }} />;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}>
      <View style={styles.row}>
        <Text style={[styles.h1, { flex: 1 }]}>{c.number}</Text>
        <Text style={[styles.pill, c.status === 'CONFIRMED' || c.status === 'COMPLETED' ? styles.ok : styles.wait]}>{d.status[c.status] ?? c.status}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.name}>{c.doctor.name}</Text>
        <Text style={styles.meta}>
          {c.doctor.qualification} · {c.doctor.speciality}
        </Text>
        <Text style={styles.small}>{d.reg(c.doctor.council, c.doctor.regNo)}</Text>
        <Text style={styles.when}>
          {c.date} · {c.start}–{c.end}
        </Text>
        <Text style={styles.meta}>{d.fee(c.fee)}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.meta}>
          {c.patientName} · {c.patientAge} · {d[c.patientGender]}
        </Text>
        <Text style={styles.meta}>{c.problem}</Text>
      </View>
      {c.status === 'CONFIRMED' ? <Text style={styles.note}>{d.videoSoon}</Text> : null}
      {Number(c.refunded) > 0 ? <Text style={styles.note}>{d.refunded(c.refunded)}</Text> : null}
      {c.cancelReason ? <Text style={styles.small}>{c.cancelReason}</Text> : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {c.canPay ? (
        <>
          <Button label={d.payNow} loading={busy} onPress={() => void run(() => openConsultPayment(c.number))} />
          <Button variant="secondary" label={d.checkPay} disabled={busy} onPress={() => void run(() => api.post<ConsultView>(`/consultations/${c.number}/check`, {}))} />
        </>
      ) : null}
      {c.canCancel ? (
        <>
          <Button variant="ghost" label={d.cancel} disabled={busy} onPress={() => void run(() => api.post<ConsultView>(`/consultations/${c.number}/cancel`, {}))} />
          <Text style={styles.small}>{d.cancelHelp(c.cancelHours)}</Text>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  h1: { fontSize: t.lg, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  pill: { fontSize: t.sm, fontWeight: '700', paddingHorizontal: space[3], paddingVertical: space[1], borderRadius: radius.full, overflow: 'hidden' },
  ok: { backgroundColor: colors.em50, color: colors.em700 },
  wait: { backgroundColor: colors.au50, color: colors.au700 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: space[1], borderWidth: 1, borderColor: colors.line },
  name: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  meta: { fontSize: t.body, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
  when: { fontSize: t.body, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'], marginTop: space[1] },
  note: { fontSize: t.body, color: colors.em700, backgroundColor: colors.em50, padding: space[3], borderRadius: radius.md },
  err: { fontSize: t.body, color: colors.danger },
});
