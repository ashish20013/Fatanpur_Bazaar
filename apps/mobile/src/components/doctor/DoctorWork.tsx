import { sayWhen } from '@fb/shared-types';
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { startCall } from '../../services/callBus';
import { api, errText } from '../../services/api';
import { Button } from '../Button';
import { Input } from '../Input';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { DoctorStackParamList } from '../../navigation/DoctorStack';
import { useRiderDict } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { doctorDict } from '../../i18n/doctor';

type MySlot = { id: number; date: string; start: string; status: string };
type DocConsult = { number: string; status: string; date: string; start: string; end: string; patientName: string; patientAge: number; patientGender: string; problem: string; share: string; canFinish: boolean; hasRx?: boolean };
type Med = { name: string; dose: string; when: string; days: string };
type RxForm = { diagnosis: string; meds: Med[]; investigations: string; advice: string; followUp: string; check: boolean };
const emptyMed = (): Med => ({ name: '', dose: '', when: '', days: '' });
const emptyRx = (): RxForm => ({ diagnosis: '', meds: [emptyMed()], investigations: '', advice: '', followUp: '', check: false });
const ymd = (days: number): string => new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

/** v2 P9d-2 (C158) — the doctor's consultations (finish / cancel with reason) and slots (make / remove free ones). */
export function DoctorWork({ lang, reloadKey, onSlots }: { lang: 'hi' | 'en'; reloadKey: number; onSlots: () => void }): React.JSX.Element {
  const d = doctorDict[lang];
  const { doctorSlotMinutes: minutes, supportChatOn } = useSettings();
  const talk = useRiderDict().support;
  const navigation = useNavigation<NavigationProp<DoctorStackParamList>>();
  const [slots, setSlots] = useState<MySlot[]>([]);
  const [consults, setConsults] = useState<DocConsult[]>([]);
  const [day, setDay] = useState(ymd(0));
  const [from, setFrom] = useState('10:00');
  const [to, setTo] = useState('12:00');
  const [why, setWhy] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [rxFor, setRxFor] = useState<string | null>(null);
  const [rx, setRx] = useState<RxForm>(emptyRx());

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([api.get<MySlot[]>('/doctor/slots'), api.get<DocConsult[]>('/doctor/consultations')]);
      setSlots(s);
      setConsults(c);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, reloadKey]);
  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  // v2 P9d-3 — the prescription form, filled with what was saved before
  const openRx = async (no: string): Promise<void> => {
    setRxFor(no);
    setOk(null);
    const r = await api.get<{ diagnosis: string; medicines: { name: string; dose: string; when: string; days: number }[]; investigations: string | null; advice: string | null; followUpDays: number | null } | null>(`/consultations/${no}/prescription`).catch(() => null);
    setRx(r ? { diagnosis: r.diagnosis, meds: r.medicines.length ? r.medicines.map((m) => ({ name: m.name, dose: m.dose, when: m.when, days: m.days ? String(m.days) : '' })) : [emptyMed()], investigations: r.investigations ?? '', advice: r.advice ?? '', followUp: r.followUpDays ? String(r.followUpDays) : '', check: false } : emptyRx());
  };
  const saveRx = (no: string): void =>
    void run(async () => {
      await api.put(`/doctor/consultations/${no}/prescription`, {
        diagnosis: rx.diagnosis.trim(),
        medicines: rx.meds.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim(), dose: m.dose.trim(), when: m.when.trim(), days: Number(m.days) || 0 })),
        investigations: rx.investigations.trim() || undefined,
        advice: rx.advice.trim() || undefined,
        followUpDays: Number(rx.followUp) || undefined,
        noRestrictedDrugs: true,
      });
      setRxFor(null);
      setOk(d.rxSaved);
    });
  const setMed = (i: number, k: keyof Med, v: string): void => setRx({ ...rx, meds: rx.meds.map((m, j) => (j === i ? { ...m, [k]: k === 'days' ? v.replace(/\D/g, '').slice(0, 2) : v } : m)) });

  return (
    <View style={{ gap: space[3] }}>
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {ok ? <Text style={styles.ok}>{ok}</Text> : null}
      <View style={styles.card}>
        <Text style={styles.h2}>{d.consults}</Text>
        {consults.length === 0 ? <Text style={styles.meta}>{d.noConsults}</Text> : null}
        {consults.map((c) => (
          <View key={c.number} style={styles.item}>
            <Text style={styles.when}>
              {sayWhen(c.date, c.start, lang)} · {d.cStatus[c.status] ?? c.status}
            </Text>
            <Text style={styles.body}>{d.patient(c.patientName, c.patientAge, c.patientGender)}</Text>
            <Text style={styles.meta}>{c.problem}</Text>
            <Text style={styles.small}>
              {c.number} · {d.share(c.share)}
            </Text>
            {c.status === 'CONFIRMED' ? <Button label={d.video} onPress={() => startCall({ consultNumber: c.number })} /> : null}
            {c.status === 'CONFIRMED' && supportChatOn ? <Button variant="secondary" label={talk.talkPatient} onPress={() => void api.post<{ id: number }>(`/chats/consult/${c.number}`, {}).then((v) => navigation.navigate('DoctorChat', { id: v.id }), (e: unknown) => setErr(errText(e)))} /> : null}
            {(c.canFinish || c.status === 'COMPLETED') && rxFor !== c.number ? <Button variant="secondary" label={c.hasRx ? d.rxEdit : d.rxWrite} disabled={busy} onPress={() => void openRx(c.number)} /> : null}
            {rxFor === c.number ? (
              <View style={styles.rx}>
                <Input label={d.rxDiag} value={rx.diagnosis} maxLength={500} onChangeText={(v) => setRx({ ...rx, diagnosis: v })} />
                {rx.meds.map((m, i) => (
                  <View key={i} style={styles.med}>
                    <Text style={styles.small}>{d.rxMed(i + 1)}</Text>
                    <Input label={d.rxName} value={m.name} maxLength={80} onChangeText={(v) => setMed(i, 'name', v)} />
                    <Input label={d.rxDose} value={m.dose} maxLength={40} onChangeText={(v) => setMed(i, 'dose', v)} />
                    <Input label={d.rxWhen} value={m.when} maxLength={60} onChangeText={(v) => setMed(i, 'when', v)} />
                    <Input label={d.rxDays} value={m.days} keyboardType="number-pad" maxLength={2} onChangeText={(v) => setMed(i, 'days', v)} />
                  </View>
                ))}
                {rx.meds.length < 15 ? <Button variant="ghost" label={d.rxAdd} onPress={() => setRx({ ...rx, meds: [...rx.meds, emptyMed()] })} /> : null}
                <Input label={d.rxTests} value={rx.investigations} maxLength={500} onChangeText={(v) => setRx({ ...rx, investigations: v })} />
                <Input label={d.rxAdvice} value={rx.advice} maxLength={1000} multiline onChangeText={(v) => setRx({ ...rx, advice: v })} />
                <Input label={d.rxFollow} value={rx.followUp} keyboardType="number-pad" maxLength={2} onChangeText={(v) => setRx({ ...rx, followUp: v.replace(/\D/g, '') })} />
                <View style={styles.checkRow}>
                  <Switch accessibilityLabel={d.rxCheck} value={rx.check} onValueChange={(v) => setRx({ ...rx, check: v })} trackColor={{ true: colors.g700, false: colors.line }} />
                  <Text style={[styles.small, { flex: 1 }]}>{d.rxCheck}</Text>
                </View>
                <Button label={d.rxSave} disabled={busy || !rx.check || rx.diagnosis.trim().length < 2} onPress={() => saveRx(c.number)} />
              </View>
            ) : null}
            {c.status === 'CONFIRMED' ? (
              <View style={{ gap: space[2] }}>
                {c.canFinish ? <Button label={d.finish} disabled={busy} onPress={() => void run(() => api.post(`/doctor/consultations/${c.number}/complete`, {}))} /> : null}
                <Input label={d.cancelWhy} value={why[c.number] ?? ''} maxLength={255} onChangeText={(v) => setWhy({ ...why, [c.number]: v })} />
                <Button variant="ghost" label={d.cancel} disabled={busy || (why[c.number] ?? '').trim().length < 3} onPress={() => void run(() => api.post(`/doctor/consultations/${c.number}/cancel`, { reason: why[c.number] }))} />
              </View>
            ) : null}
          </View>
        ))}
      </View>
      <View style={styles.card}>
        <Text style={styles.h2}>{d.slotsTitle}</Text>
        <Text style={styles.small}>{d.slotsHelp(minutes)}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
          {[0, 1, 2, 3, 4, 5, 6].map((n) => {
            const x = ymd(n);
            return (
              <Pressable key={x} accessibilityRole="button" accessibilityState={{ selected: day === x }} onPress={() => setDay(x)} style={[styles.chip, day === x && styles.chipOn]}>
                <Text style={[styles.chipText, day === x && styles.chipTextOn]}>{x.slice(5)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Input label={d.from} value={from} maxLength={5} onChangeText={setFrom} />
          </View>
          <View style={{ flex: 1 }}>
            <Input label={d.to} value={to} maxLength={5} onChangeText={setTo} />
          </View>
        </View>
        <Button variant="secondary" label={d.addSlots} disabled={busy} onPress={() => void run(() => api.post('/doctor/slots', { date: day, from, to })).then(onSlots)} />
        {slots.length === 0 ? <Text style={styles.meta}>{d.noSlots}</Text> : null}
        <View style={styles.grid}>
          {slots.map((s) => (
            <View key={s.id} style={styles.slot}>
              <Text style={styles.small}>
                {sayWhen(s.date, s.start, lang)} · {d.slotStatus[s.status] ?? s.status}
              </Text>
              {s.status === 'OPEN' ? (
                <Pressable accessibilityRole="button" onPress={() => void run(() => api.delete(`/doctor/slots/${s.id}`))} style={styles.remove}>
                  <Text style={styles.removeText}>{d.remove}</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: space[2], borderWidth: 1, borderColor: colors.line },
  item: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: space[3], gap: space[1] },
  h2: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  when: { fontSize: t.body, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  body: { fontSize: t.body, color: colors.ink },
  meta: { fontSize: t.body, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3, fontVariant: ['tabular-nums'] },
  err: { fontSize: t.body, color: colors.danger },
  ok: { fontSize: t.body, color: colors.em700, fontWeight: '600' },
  rx: { gap: space[2], backgroundColor: colors.paper, borderRadius: radius.md, padding: space[3] },
  med: { gap: space[1], borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: space[2] },
  checkRow: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
  row: { flexDirection: 'row', gap: space[2] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[4], borderRadius: radius.full, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.em50, borderColor: colors.g700 },
  chipText: { fontSize: t.body, color: colors.ink2, fontVariant: ['tabular-nums'] },
  chipTextOn: { color: colors.em700, fontWeight: '700' },
  slot: { flexDirection: 'row', alignItems: 'center', gap: space[1], borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingLeft: space[2] },
  remove: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[2] },
  removeText: { fontSize: t.sm, color: colors.danger, textDecorationLine: 'underline' },
});
