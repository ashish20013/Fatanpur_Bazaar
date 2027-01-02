import { talkWords } from '@fb/shared-types';
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { DealView, WorkAdCard, WorkType } from '@fb/shared-types';
import { CardPhoto, CardVideo, ServiceReviews } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { JoinButton } from '../../components/JoinButton';
import { OfferForm } from '../../components/deals';
import { istDay, longDay } from '../../components/DayPicker';
import { workDict, type WorkWords } from '../../i18n/work';
import { useAuth } from '../../store/auth';
import { useLang } from '../../store/lang';
import { colors, font, layout, radius, space, type as t } from '../../theme/tokens';
import { startCall } from '../../services/callBus';

type Listed = { type: WorkType; items: WorkAdCard[]; total: number };
const NONE = { side: 'CUSTOMER', pickup: null, drop: null, startsAt: null, price: null, note: null } as const;
export const updatedText = (w: WorkWords, iso: string, lang: 'hi' | 'en'): string => {
  const day = new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 10);
  return day === istDay() ? w.today : w.updated(longDay(day, lang));
};

/** v2 P14e (C195) — people for one kind of work; a listed price is booked here, a price by talk opens the chat. */
export default function WorkPeopleScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'WorkPeople'>): React.JSX.Element {
  const { slug } = route.params;
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const w = workDict[lang];
  const { user } = useAuth();
  const [data, setData] = useState<Listed | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ id: number; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await api.get<Listed>(`/work/types/${slug}`));
      setErr(null);
    } catch (e) {
      setErr({ id: 0, text: errText(e) });
    }
  }, [slug]);
  useEffect(() => void load(), [load]);
  const go = async (id: number, fn: () => Promise<DealView>): Promise<void> => {
    setErr(null);
    setBusy(true);
    try {
      const { dealNumber } = await fn();
      setOpen(null);
      navigation.navigate('Deal', { number: dealNumber });
    } catch (e) {
      setErr({ id, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  const tap = (a: WorkAdCard): void => {
    if (!user) return navigation.navigate('Phone');
    if (a.priceMode === 'FIXED') return setOpen(open === a.id ? null : a.id);
    void go(a.id, () => api.post<DealView>('/deals', { adId: a.id }));
  };
  /** C301 — his card has a call button: the talk about this job is opened, and rung from here. */
  const ring = async (a: WorkAdCard): Promise<void> => {
    if (!user) return navigation.navigate('Phone');
    setErr(null);
    setBusy(true);
    try {
      const d = await api.post<DealView>('/deals', { adId: a.id });
      startCall({ conversationId: (await api.post<{ id: number }>(`/chats/deal/${d.dealNumber}`, {})).id });
    } catch (e) {
      setErr({ id: a.id, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  const more = async (): Promise<void> => {
    if (!data) return;
    const x = await api.get<Listed>(`/work/types/${slug}?page=${Math.floor(data.items.length / 24) + 1}`).catch(() => null);
    if (x) setData({ ...data, items: [...data.items, ...x.items.filter((n) => !data.items.some((o) => o.id === n.id))] });
  };
  if (err?.id === 0 && !data) return <ErrorState message={err.text} onRetry={() => void load()} />;
  if (!data) return <Text style={[styles.body, { padding: space[4] }]}>…</Text>;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} colors={[colors.g700]} />}>
      <JoinButton role="WORKER" category={{ slug: 'sevayen', name: w.title }} />
      <Text style={styles.h1}>{lang === 'hi' ? data.type.nameHi : data.type.nameEn}</Text>
      {data.items.length === 0 ? <Text style={[styles.card, styles.body]}>{w.noneYet}</Text> : null}
      {data.items.map((a) => (
        <View key={a.id} style={styles.card}>
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <CardPhoto photo={a.photo} alt={a.title} />
            <Text style={[styles.name, { flex: 1 }]}>{a.title}</Text>
          </View>
          {a.price ? (
            <Text style={styles.help}>
              <Text style={styles.price}>₹{Number(a.price)}</Text> {w.unit[a.unit]}
            </Text>
          ) : (
            <Text style={styles.ok}>{w.talkPrice}</Text>
          )}
          {a.about ? <Text style={styles.help}>{a.about}</Text> : null}
          <Text style={styles.body}>
            {a.workerName}
            {a.village ? ` · ${a.village}` : ''} · {w.done(a.jobsDone)}
          </Text>
          <Text style={styles.small}>{updatedText(w, a.updatedAt, lang)}</Text>
          <CardVideo video={a.video} lang={lang} />
          <ServiceReviews lang={lang} subject="WORKER" id={a.workerId} rating={a.rating} />
          <Button label={open === a.id ? w.close : a.priceMode === 'FIXED' ? w.book : a.talk?.chat === false ? w.askPrice : w.talk} variant={a.priceMode === 'FIXED' && open !== a.id ? 'primary' : 'secondary'} loading={busy} onPress={() => tap(a)} />
          {(a.talk?.chat && a.priceMode === 'FIXED') || a.talk?.call ? (
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              {a.talk.chat && a.priceMode === 'FIXED' ? (
                <View style={{ flex: 1 }}>
                  <Button label={talkWords[lang].chatBtn} variant="secondary" disabled={busy} onPress={() => (user ? void go(a.id, () => api.post<DealView>('/deals', { adId: a.id })) : navigation.navigate('Phone'))} />
                </View>
              ) : null}
              {a.talk.call ? (
                <View style={{ flex: 1 }}>
                  <Button label={talkWords[lang].callBtn} variant="secondary" disabled={busy} onPress={() => void ring(a)} />
                </View>
              ) : null}
            </View>
          ) : null}
          {open === a.id && a.price ? <OfferForm lang={lang} v={NONE} job fixed={{ price: Number(a.price), qtyLabel: w.qty[a.unit], one: a.unit === 'JOB' }} busy={busy} onSend={(b) => void go(a.id, () => api.post<DealView>('/deals/book', { ...b, adId: a.id }))} /> : null}
          {err?.id === a.id ? <Text style={styles.err}>{err.text}</Text> : null}
        </View>
      ))}
      {data.items.length < data.total ? <Button label={w.more} variant="ghost" onPress={() => void more()} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], paddingBottom: layout.bagBarH + space[8], gap: space[3] },
  h1: { fontFamily: font.bodySemi, fontSize: t.xl, color: colors.ink },
  name: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  price: { fontFamily: font.bodySemi, fontSize: 22, color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.base, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
  ok: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ok },
  err: { fontSize: t.body, color: colors.danger },
  card: { gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space[3], backgroundColor: colors.card },
});
