import React, { useCallback, useEffect, useRef, useState } from 'react';
import { WorkSwitch } from '../../components/WorkSwitch';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { WorkerStackParamList } from '../../navigation/WorkerStack';
import { api, errText } from '../../services/api';
import { onAlert } from '../../services/socket';
import { Button } from '../../components/Button';
import { RingSetupLink } from '../../components/RingSetup';
import { Input } from '../../components/Input';
import { DealList } from '../../components/deals';
import { WorkerAds } from '../../components/WorkerAds';
import { workDict } from '../../i18n/work';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useLang, useRiderDict } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { useAppMode } from '../../navigation/RoleNavigator';
import { workerDict } from '../../i18n/worker';

type Skill = { id: number; name: string; nameHi: string | null };
type Home = { available: boolean; skills: Skill[]; skillChoices: Skill[]; walletBalance: string };
type Offer = { orderNumber: string; job: string; jobEn: string; pack: string | null; quantity: number; village: string | null; date: string; slotStart: string; slotEnd: string; note: string | null; earning: string };
type Job = { orderNumber: string; status: string; done: boolean; customerName: string | null; address: string; date: string; slotStart: string; slotEnd: string; note: string | null; earning: string; items: { name: string; pack: string | null; quantity: number }[] };

/** v2 P9c-2 (C156, A49) — the worker's panel: available switch, skills, new jobs (ring + vibrate), my jobs (start / code / give back). */
export default function WorkerJobsScreen({ navigation }: NativeStackScreenProps<WorkerStackParamList, 'WorkerJobs'>): React.JSX.Element {
  const { staffLang, setStaffLang } = useLang();
  const lang = staffLang ?? 'hi';
  const d = workerDict[lang];
  const talk = useRiderDict().support;
  const { supportChatOn } = useSettings();
  const { switchTo } = useAppMode();
  const [home, setHome] = useState<Home | null>(null);
  const [skills, setSkills] = useState<number[] | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [otp, setOtp] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const name = (s: Skill): string => (lang === 'hi' ? (s.nameHi ?? s.name) : s.name);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [h, o, j] = await Promise.all([api.get<Home>('/worker/home'), api.get<Offer[]>('/worker/offers'), api.get<Job[]>('/worker/jobs')]);
      setHome(h);
      setSkills((cur) => cur ?? h.skills.map((s) => s.id));
      setOffers(o);
      setJobs(j);
      if (seen.current && h.available && o.some((x) => !seen.current!.has(x.orderNumber))) Vibration.vibrate([0, 400, 200, 400]);
      seen.current = new Set([...(seen.current ?? []), ...o.map((x) => x.orderNumber)]);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 20_000);
    const off = onAlert('worker.offer', () => void load());
    return () => {
      clearInterval(id);
      off();
    };
  }, [load]);

  const run = async (key: string, fn: () => Promise<unknown>, msg: string): Promise<void> => {
    setBusy(key);
    setErr(null);
    setOk(null);
    try {
      await fn();
      setOk(msg);
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  // the older way (a job of the shop, first to take it) shows only where the shop has such categories
  const pool = (home?.skillChoices.length ?? 0) > 0;
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}>
        <View style={styles.row}>
          <Text style={[styles.title, { flex: 1 }]}>{d.title}</Text>
          <Pressable accessibilityRole="button" onPress={() => setStaffLang(lang === 'hi' ? 'en' : 'hi')} style={styles.chip}>
            <Text style={styles.chipText}>{d.lang}</Text>
          </Pressable>
        </View>
        {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
        {ok ? <Text style={styles.ok}>{ok}</Text> : null}
        {home ? (
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={[styles.item, { flex: 1, fontWeight: '700' }]}>{d.available}</Text>
              <Switch
                accessibilityLabel={d.available}
                value={home.available}
                disabled={busy !== null}
                onValueChange={(on) => void run('avail', () => api.post('/worker/available', { on }), d.saved)}
                trackColor={{ true: colors.g700, false: colors.line }}
              />
            </View>
            <Text style={styles.meta}>{d.availableHint}</Text>
            <Text style={styles.item}>{d.wallet(home.walletBalance)}</Text>
          </View>
        ) : null}
        <DealList lang={lang} side="PROVIDER" kind="WORK" title={workDict[lang].bookings} onOpen={(number) => navigation.navigate('WorkerDeal', { number })} />
        {home ? <WorkerAds lang={lang} available={home.available} onAvailable={(available) => setHome((h) => (h ? { ...h, available } : h))} /> : null}
        {home && skills && pool ? (
          <View style={styles.card}>
            <Text style={styles.h2}>{d.skills}</Text>
            {!skills.length ? <Text style={styles.err}>{d.skillsNone}</Text> : null}
            <View style={styles.row}>
              {home.skillChoices.map((c) => {
                const on = skills.includes(c.id);
                return (
                  <Pressable key={c.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => setSkills(on ? skills.filter((x) => x !== c.id) : [...skills, c.id])} style={[styles.chip, on && styles.chipOn]}>
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{name(c)}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Button variant="secondary" label={d.skillsSave} disabled={busy !== null} onPress={() => void run('skills', () => api.put('/worker/skills', { categoryIds: skills }), d.saved)} />
          </View>
        ) : null}
        {pool ? <Text style={styles.h2}>{d.offers}</Text> : null}
        {pool && offers.length === 0 ? <Text style={[styles.card, styles.meta]}>{d.noOffers}</Text> : null}
        {offers.map((o) => (
          <View key={o.orderNumber} style={[styles.card, styles.cardNew]}>
            <Text style={styles.item}>
              {lang === 'hi' ? o.job : o.jobEn}
              {o.pack ? ` · ${o.pack}` : ''}
              {o.quantity > 1 ? ` × ${o.quantity}` : ''}
            </Text>
            <Text style={styles.meta}>
              {o.date} · {o.slotStart}–{o.slotEnd}
              {o.village ? ` · ${o.village}` : ''}
            </Text>
            {o.note ? <Text style={styles.meta}>“{o.note}”</Text> : null}
            <Text style={styles.money}>{d.earn(o.earning)}</Text>
            <Button label={d.take} disabled={busy !== null || !home?.available} loading={busy === `a${o.orderNumber}`} onPress={() => void run(`a${o.orderNumber}`, () => api.post(`/worker/offers/${o.orderNumber}/accept`), d.taken)} />
          </View>
        ))}
        {pool || jobs.length ? <Text style={styles.h2}>{d.jobs}</Text> : null}
        {pool && jobs.length === 0 ? <Text style={[styles.card, styles.meta]}>{d.noJobs}</Text> : null}
        {jobs.map((j) => (
          <View key={j.orderNumber} style={styles.card}>
            <Text style={styles.item}>{j.items.map((i) => `${i.name}${i.pack ? ` (${i.pack})` : ''}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`).join(', ')}</Text>
            <Text style={styles.meta}>
              {j.orderNumber} · {j.date} · {j.slotStart}–{j.slotEnd}
            </Text>
            <Text style={styles.meta}>
              {j.customerName ? `${j.customerName} · ` : ''}
              {j.address}
            </Text>
            {j.note ? <Text style={styles.meta}>“{j.note}”</Text> : null}
            <Text style={styles.money}>{d.earn(j.earning)}</Text>
            {j.done ? (
              <Text style={styles.ok}>{d.done}</Text>
            ) : (
              <View style={{ gap: space[2] }}>
                {supportChatOn ? <Button variant="secondary" label={talk.talkCustomer} onPress={() => void api.post<{ id: number }>(`/chats/order/${j.orderNumber}/rider`, {}).then((v) => navigation.navigate('WorkerChat', { id: v.id }), (e: unknown) => setErr(errText(e)))} /> : null}
                {j.status === 'ASSIGNED' ? <Button variant="secondary" label={d.start} disabled={busy !== null} onPress={() => void run(`s${j.orderNumber}`, () => api.post(`/worker/jobs/${j.orderNumber}/start`), d.saved)} /> : null}
                <Input label={d.otp} value={otp[j.orderNumber] ?? ''} keyboardType="number-pad" maxLength={4} onChangeText={(v) => setOtp({ ...otp, [j.orderNumber]: v.replace(/\D/g, '') })} />
                <Button label={d.finish} disabled={busy !== null || (otp[j.orderNumber] ?? '').length !== 4} onPress={() => void run(`c${j.orderNumber}`, () => api.post(`/worker/jobs/${j.orderNumber}/complete`, { otp: otp[j.orderNumber] }), d.done)} />
                {j.status === 'ASSIGNED' ? (
                  <>
                    <Input label={d.giveBackReason} value={why[j.orderNumber] ?? ''} maxLength={200} onChangeText={(v) => setWhy({ ...why, [j.orderNumber]: v })} />
                    <Button variant="ghost" label={d.giveBack} disabled={busy !== null || (why[j.orderNumber] ?? '').trim().length < 3} onPress={() => void run(`g${j.orderNumber}`, () => api.post(`/worker/jobs/${j.orderNumber}/give-back`, { reason: why[j.orderNumber] }), d.saved)} />
                  </>
                ) : null}
              </View>
            )}
          </View>
        ))}
        <RingSetupLink /><WorkSwitch />
        <Button variant="ghost" label={d.shopAsCustomer} onPress={() => switchTo('customer')} style={{ marginTop: space[4] }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  list: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  title: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  h2: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.em50, borderColor: colors.g700 },
  chipText: { fontSize: t.sm, color: colors.ink2, fontWeight: '600' },
  chipTextOn: { color: colors.em700 },
  err: { fontSize: t.body, color: colors.danger },
  ok: { fontSize: t.body, color: colors.em700, fontWeight: '600' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: space[2], borderWidth: 1, borderColor: colors.line },
  cardNew: { borderColor: colors.au300, borderWidth: 2 },
  meta: { fontSize: t.sm, color: colors.ink3 },
  item: { fontSize: t.body, color: colors.ink },
  money: { fontSize: t.body, fontWeight: '700', color: colors.em700, fontVariant: ['tabular-nums'] },
});
