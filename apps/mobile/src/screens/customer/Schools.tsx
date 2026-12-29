import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LISTING_KINDS, type ListingKind, type ListingView } from '@fb/shared-types';
import { CardPhoto, RatingLine } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { useLang } from '../../store/lang';
import { schoolsDict } from '../../i18n/schools';
import { JoinButton } from '../../components/JoinButton';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'Schools'>;

/** v2 P9b-2 (C154) — approved schools / coaching (same API as /school). */
export default function SchoolsScreen({ navigation }: Props): React.JSX.Element {
  const L = useLang().lang === 'en' ? 'en' : 'hi';
  const d = schoolsDict[L];
  const [kind, setKind] = useState<ListingKind | null>(null);
  const [rows, setRows] = useState<ListingView[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    setErr(null);
    try {
      setRows(await api.get<ListingView[]>(`/listings?perPage=48${kind ? `&kind=${kind}` : ''}`));
    } catch (e) {
      setErr(errText(e));
    }
  }, [kind]);
  useEffect(() => {
    navigation.setOptions({ title: d.title });
    void load();
  }, [load, navigation, d.title]);
  if (err) return <ErrorState message={err} onRetry={() => void load()} />;
  return (
    <FlatList
      data={rows ?? []}
      keyExtractor={(l) => String(l.id)}
      contentContainerStyle={styles.wrap}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
      ListHeaderComponent={
        <View style={styles.head}>
          <JoinButton role="SCHOOL" />
          <Text style={styles.body}>{d.lead}</Text>
          <View style={styles.chips}>
            {[null, ...LISTING_KINDS].map((k) => (
              <Pressable key={String(k)} accessibilityRole="tab" accessibilityState={{ selected: kind === k }} onPress={() => setKind(k)} style={[styles.chip, kind === k && styles.chipOn]}>
                <Text style={[styles.chipText, kind === k && styles.chipTextOn]}>{k ? d[k] : d.all}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      }
      ListEmptyComponent={rows === null ? <ListRowSkeleton /> : <EmptyState title={d.empty} />}
      renderItem={({ item: l }) => (
        <Pressable accessibilityRole="link" onPress={() => navigation.navigate('School', { slug: l.slug })} style={styles.card}>
          <View style={styles.row}>
            <CardPhoto photo={l.photo} alt={l.name} />
            <Text style={styles.name}>{l.name}</Text>
            <Text style={styles.badge}>{d[l.kind]}</Text>
          </View>
          <Text style={styles.meta}>
            {L === 'hi' ? (l.villageHi ?? l.villageText) : l.villageText} · {d.classes}: {l.classes}
            {l.medium ? ` · ${l.medium}` : ''}
          </Text>
          {l.feesText ? <Text style={styles.body}>{d.fees}: {l.feesText}</Text> : null}
          <RatingLine rating={l.rating} lang={L} />
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { padding: space[4], gap: space[2] },
  head: { gap: space[3], marginBottom: space[2] },
  body: { fontSize: t.md, fontFamily: font.body, color: colors.ink2 },
  meta: { fontSize: t.sm, fontFamily: font.body, color: colors.ink3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  chipText: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink2 },
  chipTextOn: { color: colors.card },
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space[3], gap: space[1] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space[2] },
  name: { flex: 1, fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  badge: { fontSize: t.sm, color: colors.ink2, backgroundColor: colors.paper2, paddingHorizontal: space[2], borderRadius: radius.md, overflow: 'hidden' },
});
