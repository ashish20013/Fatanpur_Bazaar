import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ListingView } from '@fb/shared-types';
import { CardPhoto, CardVideo, RateService, RatingLine, ServiceReviews } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { useLang } from '../../store/lang';
import { useAuth } from '../../store/auth';
import { schoolsDict } from '../../i18n/schools';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

type Props = NativeStackScreenProps<CustomerStackParamList, 'School'>;

/** v2 P9b-2 (C154) — one school / coaching. "पूछताछ करें" opens customer care with the question typed in (not sent). */
export default function SchoolScreen({ route, navigation }: Props): React.JSX.Element {
  const L = useLang().lang === 'en' ? 'en' : 'hi';
  const d = schoolsDict[L];
  const { user } = useAuth();
  const [l, setL] = useState<ListingView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try {
      const r = await api.get<ListingView>(`/listings/${route.params.slug}`);
      setL(r);
      navigation.setOptions({ title: r.name });
    } catch (e) {
      setErr(errText(e));
    }
  }, [route.params.slug, navigation]);
  const pull = usePull(load);
  useEffect(() => {
    void load();
  }, [load]);
  if (err && !l) return <ErrorState message={err} onRetry={() => void load()} />;
  if (!l) return <ListRowSkeleton />;
  const village = L === 'hi' ? (l.villageHi ?? l.villageText) : l.villageText;
  const row = (k: string, v: string | null) =>
    v ? (
      <View style={styles.row}>
        <Text style={styles.key}>{k}</Text>
        <Text style={styles.val}>{v}</Text>
      </View>
    ) : null;
  return (
    <ScrollView refreshControl={pull} contentContainerStyle={styles.wrap}>
      <CardPhoto photo={l.photo} alt={l.name} big />
      <CardVideo video={l.video} lang={L} />
      <Text style={styles.h1}>{l.name}</Text>
      <RatingLine rating={l.rating} lang={L} />
      <Text style={styles.body}>
        {d[l.kind]} · {village}
      </Text>
      <View style={styles.card}>
        {row(d.classes, l.classes)}
        {row(d.medium, l.medium)}
        {row(d.fees, l.feesText)}
        {row(d.timings, l.timings)}
        {row(d.address, l.address)}
        {row(d.about, l.about)}
      </View>
      <Button label={d.enquire} onPress={() => navigation.navigate('Help', { prefill: d.enquireMsg(l.name, village) })} />
      <Text style={styles.meta}>{d.enquireHint}</Text>
      <Text style={styles.meta}>{d.note}</Text>
      <ServiceReviews lang={L} subject="LISTING" id={l.id} rating={l.rating} wide />
      {user ? <RateService lang={L} refNo={`SL-${l.id}`} /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: space[4], gap: space[3] },
  h1: { fontSize: t.xl, fontFamily: font.bodySemi, color: colors.ink },
  body: { fontSize: t.md, fontFamily: font.body, color: colors.ink2 },
  meta: { fontSize: t.sm, fontFamily: font.body, color: colors.ink3 },
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space[3], gap: space[2] },
  row: { flexDirection: 'row', gap: space[2] },
  key: { minWidth: 80, fontSize: t.md, color: colors.ink3 },
  val: { flex: 1, fontSize: t.md, color: colors.ink },
});
