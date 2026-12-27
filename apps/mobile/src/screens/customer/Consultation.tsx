import { sayTime, sayWhen } from '@fb/shared-types';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { RateService } from '../../components/ServiceFeedback';
import { startCall } from '../../services/callBus';
import { CONFIG } from '../../config';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { openConsultPayment } from '../../services/gateway';
import { Button } from '../../components/Button';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useLang, useT } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { consultDict } from '../../i18n/consult';

type Props = NativeStackScreenProps<CustomerStackParamList, 'Consultation'>;
export type ConsultView = { number: string; status: string; date: string; start: string; end: string; doctor: { name: string; qualification: string; speciality: string; regNo: string; council: string }; patientName: string; patientAge: number; patientGender: 'F' | 'M' | 'O'; problem: string; fee: string; refunded: string; cancelReason: string | null; canPay: boolean; canCancel: boolean; cancelHours: number; hasRx?: boolean };
type Rx = { diagnosis: string; medicines: { name: string; dose: string; when: string; days: number; note?: string }[]; investigations: string | null; advice: string | null; followUpDays: number | null; doctor: { name: string; qualification: string; regNo: string; council: string } };

/** v2 P9d-2 — one consultation: status, pay / check (back from the browser), cancel in time. */
export default function ConsultationScreen({ route, navigation }: Props): React.JSX.Element {
  const { lang } = useLang();
  const d = consultDict[lang === 'en' ? 'en' : 'hi'];
  const talk = useT().support;
  const { supportChatOn } = useSettings();
  const no = route.params.number;
  const [c, setC] = useState<ConsultView | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [room, setRoom] = useState<{ open: boolean; opensAt: string } | null>(null);
  const [rx, setRx] = useState<Rx | null>(null);
  const load = useCallback(async () => {
    try {
      const v = await api.get<ConsultView>(`/consultations/${no}`);
      const cur = v.status === 'PENDING_PAYMENT' ? await api.post<ConsultView>(`/consultations/${no}/check`, {}) : v;
      setC(cur);
      // v2 P9d-3 — video room and prescription
      if (cur.status === 'CONFIRMED') setRoom(await api.get<{ open: boolean; opensAt: string }>(`/consultations/${no}/room`).catch(() => null));
      if (cur.hasRx) setRx(await api.get<Rx | null>(`/consultations/${no}/prescription`).catch(() => null));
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
    const i = setInterval(() => void load(), 30_000); // the room opens by the clock
    return () => {
      sub.remove();
      clearInterval(i);
    };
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
          {sayWhen(c.date, c.start, lang === 'en' ? 'en' : 'hi')}
        </Text>
        <Text style={styles.meta}>{d.fee(c.fee)}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.meta}>
          {c.patientName} · {c.patientAge} · {d[c.patientGender]}
        </Text>
        <Text style={styles.meta}>{c.problem}</Text>
      </View>
      {c.status === 'CONFIRMED' ? (
        <View style={[styles.card, { gap: space[2] }]}>
          <Text style={styles.meta}>{room?.open ? d.videoNow : d.videoWait(sayTime(room ? new Date(Date.parse(room.opensAt) + 5.5 * 3_600_000).toISOString().slice(11, 16) : c.start, lang === 'en' ? 'en' : 'hi'))}</Text>
          <Button label={d.video} disabled={!room?.open} onPress={() => startCall({ consultNumber: c.number })} />
          {supportChatOn ? <Button variant="secondary" label={talk.talkDoctor} onPress={() => void api.post<{ id: number }>(`/chats/consult/${c.number}`, {}).then((v) => navigation.navigate('Chat', { id: v.id }), (e: unknown) => setErr(errText(e)))} /> : null}
        </View>
      ) : null}
      {rx ? (
        <View style={styles.card}>
          <Text style={styles.name}>{d.rxTitle}</Text>
          <Text style={styles.small}>
            {rx.doctor.name} · {rx.doctor.qualification} · {rx.doctor.council} {rx.doctor.regNo}
          </Text>
          <Text style={styles.label}>{d.rxDiag}</Text>
          <Text style={styles.meta}>{rx.diagnosis}</Text>
          {rx.medicines.length ? <Text style={styles.label}>{d.rxMeds}</Text> : null}
          {rx.medicines.map((m, i) => (
            <Text key={i} style={styles.meta}>
              {i + 1}. {m.name} — {m.dose}
              {m.when ? `, ${m.when}` : ''}
              {m.days ? ` · ${d.rxDays(m.days)}` : ''}
            </Text>
          ))}
          {rx.investigations ? <Text style={styles.meta}>{d.rxTests}: {rx.investigations}</Text> : null}
          {rx.advice ? <Text style={styles.meta}>{d.rxAdvice}: {rx.advice}</Text> : null}
          {rx.followUpDays ? <Text style={styles.meta}>{d.rxFollow(rx.followUpDays)}</Text> : null}
          <Text style={styles.small}>{d.rxNote}</Text>
          <Button variant="ghost" label={d.rxPrint} onPress={() => void Linking.openURL(`${CONFIG.siteUrl}/mera/consultations/${c.number}/parchi`)} />
        </View>
      ) : null}
      {c.status === 'COMPLETED' ? <RateService lang={lang === 'en' ? 'en' : 'hi'} refNo={c.number} /> : null}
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
  label: { fontSize: t.sm, fontWeight: '700', color: colors.ink3, marginTop: space[1] },
  when: { fontSize: t.body, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'], marginTop: space[1] },
  note: { fontSize: t.body, color: colors.em700, backgroundColor: colors.em50, padding: space[3], borderRadius: radius.md },
  err: { fontSize: t.body, color: colors.danger },
});
