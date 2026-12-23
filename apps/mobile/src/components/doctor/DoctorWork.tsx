import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { Button } from '../Button';
import { Input } from '../Input';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useSettings } from '../../store/settings';
import { doctorDict } from '../../i18n/doctor';

type MySlot = { id: number; date: string; start: string; status: string };
type DocConsult = { number: string; status: string; date: string; start: string; end: string; patientName: string; patientAge: number; patientGender: string; problem: string; share: string; canFinish: boolean };
const ymd = (days: number): string => new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

/** v2 P9d-2 (C158) — the doctor's consultations (finish / cancel with reason) and slots (make / remove free ones). */
export function DoctorWork({ lang, reloadKey }: { lang: 'hi' | 'en'; reloadKey: number }): React.JSX.Element {
  const d = doctorDict[lang];
  const minutes = useSettings().doctorSlotMinutes;
  const [slots, setSlots] = useState<MySlot[]>([]);
  const [consults, setConsults] = useState<DocConsult[]>([]);
  const [day, setDay] = useState(ymd(0));
  const [from, setFrom] = useState('10:00');
  const [to, setTo] = useState('12:00');
  const [why, setWhy] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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

  return (
    <View style={{ gap: space[3] }}>
      {err ? <Text style={styles.err}>{err}</Text> : null}
      <View style={styles.card}>
        <Text style={styles.h2}>{d.consults}</Text>
        {consults.length === 0 ? <Text style={styles.meta}>{d.noConsults}</Text> : null}
        {consults.map((c) => (
          <View key={c.number} style={styles.item}>
            <Text style={styles.when}>
              {c.date} · {c.start}–{c.end} · {d.cStatus[c.status] ?? c.status}
            </Text>
            <Text style={styles.body}>{d.patient(c.patientName, c.patientAge, c.patientGender)}</Text>
            <Text style={styles.meta}>{c.problem}</Text>
            <Text style={styles.small}>
              {c.number} · {d.share(c.share)}
            </Text>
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
        <Button variant="secondary" label={d.addSlots} disabled={busy} onPress={() => void run(() => api.post('/doctor/slots', { date: day, from, to }))} />
        {slots.length === 0 ? <Text style={styles.meta}>{d.noSlots}</Text> : null}
        <View style={styles.grid}>
          {slots.map((s) => (
            <View key={s.id} style={styles.slot}>
              <Text style={styles.small}>
                {s.date.slice(5)} {s.start} · {d.slotStatus[s.status] ?? s.status}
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
