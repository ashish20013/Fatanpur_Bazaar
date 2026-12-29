import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WORK_GROUPS, WORK_UNITS, type WorkAdMine, type WorkMine, type WorkUnit } from '@fb/shared-types';
import { PhotoPick } from './ServiceFeedback';
import { api, errText } from '../services/api';
import { workDict } from '../i18n/work';
import { updatedText } from '../screens/customer/WorkPeople';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Input } from './Input';
import { KycDocs } from './KycDocs';

type Form = { id: number | null; typeId: number | null; title: string; mode: 'FIXED' | 'TALK'; price: string; unit: WorkUnit; about: string };
const EMPTY: Form = { id: null, typeId: null, title: '', mode: 'FIXED', price: '', unit: 'JOB', about: '' };

/** v2 P14e (C195) — the worker's own list, on the phone (same as the website /worker). Nothing while services are off. */
export function WorkerAds({ lang, available, onAvailable }: { lang: 'hi' | 'en'; available: boolean; onAvailable: (on: boolean) => void }): React.JSX.Element | null {
  const w = workDict[lang];
  const [m, setM] = useState<WorkMine | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void api.get<WorkMine>('/worker/ads').then(setM, () => undefined);
  }, []);
  if (!m) return null;
  const run = async (fn: () => Promise<WorkMine>): Promise<void> => {
    setErr(null);
    setBusy(true);
    try {
      const x = await fn();
      setM(x);
      onAvailable(x.available);
      setF(null);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const change = (id: number, what: string): void => void run(() => api.post<WorkMine>(`/worker/ads/${id}/change`, { do: what }));
  const edit = (a: WorkAdMine): void => setF({ id: a.id, typeId: a.typeId, title: a.title, mode: a.priceMode, price: a.price ? String(Number(a.price)) : '', unit: a.unit, about: a.about ?? '' });
  const ok = Boolean(f && f.typeId && f.title.trim().length >= 3 && (f.mode === 'TALK' || Number(f.price) >= 10));
  const save = (): void => {
    if (!f) return;
    const body = { typeId: f.typeId, title: f.title.trim(), about: f.about.trim() || undefined, priceMode: f.mode, price: f.mode === 'FIXED' ? Number(f.price) : undefined, unit: f.unit };
    void run(() => (f.id ? api.put<WorkMine>(`/worker/ads/${f.id}`, body) : api.post<WorkMine>('/worker/ads', body)));
  };
  const chip = (key: string, label: string, on: boolean, press: () => void): React.JSX.Element => (
    <Pressable key={key} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={press} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.body, on && styles.chipText]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: space[3] }}>
      <Text style={styles.h2}>{w.myWork}</Text>
      {m.missing.length ? (
        <>
          <Text style={[styles.card, styles.warn]}>{w.missing}</Text>
          <KycDocs lang={lang} kinds={m.missing} />
        </>
      ) : m.ads.length && !available ? (
        <Text style={[styles.card, styles.warn]}>{w.away}</Text>
      ) : null}
      {!m.ads.length ? <Text style={[styles.card, styles.help]}>{w.noAds}</Text> : null}
      {m.ads.map((a) => (
        <View key={a.id} style={styles.card}>
          <Text style={styles.name}>{a.title}</Text>
          <Text style={styles.name}>{a.price ? `₹${Number(a.price)} ${w.unit[a.unit]}` : w.talkPrice}</Text>
          {a.about ? <Text style={styles.help}>{a.about}</Text> : null}
          <Text style={a.hiddenReason || !a.on ? styles.err : styles.help}>{a.hiddenReason ? w.hidden(a.hiddenReason) : a.on ? updatedText(w, a.updatedAt, lang) : w.isOff}</Text>
          <PhotoPick lang={lang} subject="WORK_AD" id={a.id} name={a.title} />
          <Button label={a.on ? w.fresh : w.on} variant="secondary" disabled={busy} onPress={() => change(a.id, a.on ? 'REFRESH' : 'ON')} />
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Button label={w.edit} variant="ghost" disabled={busy} onPress={() => edit(a)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={a.on ? w.off : w.remove} variant="ghost" disabled={busy} onPress={() => change(a.id, a.on ? 'OFF' : 'REMOVE')} />
            </View>
          </View>
        </View>
      ))}
      {f ? (
        <View style={styles.card}>
          <Text style={styles.name}>{w.kind}</Text>
          {WORK_GROUPS.map((g) => {
            const list = m.types.filter((x) => x.group === g);
            return list.length ? (
              <View key={g} style={{ gap: space[1] }}>
                <Text style={styles.help}>{w.group[g]}</Text>
                <View style={styles.row}>{list.map((x) => chip(String(x.id), lang === 'hi' ? x.nameHi : x.nameEn, f.typeId === x.id, () => setF({ ...f, typeId: x.id })))}</View>
              </View>
            ) : null;
          })}
          <Input label={w.jobName} placeholder={w.jobHint} value={f.title} maxLength={80} onChangeText={(x) => setF({ ...f, title: x })} />
          <Text style={styles.name}>{w.priceHow}</Text>
          <View style={styles.row}>
            {chip('FIXED', w.fixed, f.mode === 'FIXED', () => setF({ ...f, mode: 'FIXED' }))}
            {chip('TALK', w.talkMode, f.mode === 'TALK', () => setF({ ...f, mode: 'TALK' }))}
          </View>
          {f.mode === 'FIXED' ? (
            <>
              <Input label={w.price} value={f.price} keyboardType="number-pad" maxLength={6} onChangeText={(x) => setF({ ...f, price: x.replace(/\D/g, '') })} />
              <Text style={styles.help}>{w.per}</Text>
              <View style={styles.row}>{WORK_UNITS.map((x) => chip(x, w.unit[x], f.unit === x, () => setF({ ...f, unit: x })))}</View>
            </>
          ) : null}
          <Input label={w.about} value={f.about} maxLength={300} onChangeText={(x) => setF({ ...f, about: x })} />
          <Button label={w.save} disabled={!ok} loading={busy} onPress={save} />
          <Button label={w.close} variant="ghost" onPress={() => setF(null)} />
        </View>
      ) : (
        <Button label={w.add} onPress={() => setF(EMPTY)} />
      )}
      {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  h2: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  name: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.base, color: colors.ink2 },
  err: { fontSize: t.body, color: colors.danger },
  warn: { fontSize: t.body, color: colors.ink, borderColor: colors.danger },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  chipText: { color: colors.white, fontFamily: font.bodySemi },
});
