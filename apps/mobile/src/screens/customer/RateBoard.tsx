import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RateBoardView } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { useLang } from '../../store/lang';
import { ratesDict } from '../../i18n/rates';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'RateBoard'>;

const day = (d: string, lang: 'hi' | 'en'): string =>
  new Date(`${d}T00:00:00+05:30`).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const inr = (v: string): string => `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** v2 P9a (C152) — a rate board (farm inputs, mandi, gold/silver): today's list + the last 7 days, same API as /bhav. */
export default function RateBoardScreen({ route, navigation }: Props): React.JSX.Element {
  const { lang } = useLang();
  const L = lang === 'en' ? 'en' : 'hi';
  const k = ratesDict[L];
  const [boards, setBoards] = useState<RateBoardView[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    setErr(null);
    try {
      // C224 — farm and mandi rates are one screen; a board that is switched off is simply not there
      const pair = route.params.slug === 'kheti' || route.params.slug === 'mandi';
      const got = pair ? await Promise.allSettled(['mandi', 'kheti'].map((x) => api.get<RateBoardView>(`/rates/${x}`))) : [{ status: 'fulfilled' as const, value: await api.get<RateBoardView>(`/rates/${route.params.slug}`) }];
      const r = got.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
      if (!r.length) throw (got[0] as PromiseRejectedResult).reason;
      setBoards(r);
      navigation.setOptions({ title: r.length > 1 ? k.both : L === 'hi' ? r[0].nameHi : r[0].nameEn });
    } catch (e) {
      setErr(errText(e));
    }
  }, [route.params.slug, navigation, L, k.both]);
  useEffect(() => {
    void load();
  }, [load]);
  if (err) return <ErrorState message={err} onRetry={() => void load()} />;
  if (!boards) return <ListRowSkeleton />;
  return (
    <ScrollView
      contentContainerStyle={styles.wrap}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
    >
      {boards.map((b) => (
        <View key={b.slug} style={{ gap: space[3] }}>
          <Text style={styles.h1}>{L === 'hi' ? b.nameHi : b.nameEn}</Text>
          <Text style={styles.body}>{L === 'hi' ? b.introHi : b.introEn}</Text>
          {b.updatedOn ? <Text style={styles.help}>{k.updated(day(b.updatedOn, L))}</Text> : null}
          {b.items.length === 0 ? <Text style={styles.body}>{k.empty}</Text> : null}
          {b.items.map((i) => (
            <View key={i.id} style={styles.card}>
              <View style={styles.row}>
                <Text style={styles.name}>{L === 'hi' ? i.nameHi : i.nameEn}</Text>
                <Text style={styles.rate}>{i.rate ? inr(i.rate) : k.noRate}</Text>
              </View>
              <Text style={styles.help}>
                {k.per(L === 'hi' ? i.unitHi : i.unitEn)}
                {i.rateDate ? ` · ${k.changed}: ${day(i.rateDate, L)}` : ''}
              </Text>
              {i.noteHi && L === 'hi' ? <Text style={styles.body}>{i.noteHi}</Text> : null}
              {i.trend.length > 1 ? (
                <Pressable accessibilityRole="button" onPress={() => setOpen(open === i.id ? null : i.id)} style={styles.more}>
                  <Text style={styles.link}>{k.last7}</Text>
                </Pressable>
              ) : null}
              {open === i.id
                ? i.trend.map((p) => (
                    <View key={p.date} style={styles.row}>
                      <Text style={styles.help}>{day(p.date, L)}</Text>
                      <Text style={styles.body}>{inr(p.rate)}</Text>
                    </View>
                  ))
                : null}
            </View>
          ))}
        </View>
      ))}
      <Text style={styles.help}>{k.note}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: space[4], gap: space[3] },
  h1: { fontSize: t.xl, fontFamily: font.bodySemi, color: colors.ink },
  body: { fontSize: t.md, fontFamily: font.body, color: colors.ink2 },
  help: { fontSize: t.sm, fontFamily: font.body, color: colors.ink3 },
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space[3], gap: space[1] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space[2] },
  name: { flex: 1, fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  rate: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink, fontVariant: ['tabular-nums'] },
  more: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: t.sm, fontFamily: font.bodySemi, color: colors.g700 },
});
