import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BulkListRow } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { longDay } from '../../components/DayPicker';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { bulkDict } from '../../i18n/bulk';
import { api, errText } from '../../services/api';
import { useLang } from '../../store/lang';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

/** v2 P11d — "मेरे बड़े ऑर्डर". */
export default function MyBulkOrdersScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'MyBulkOrders'>): React.JSX.Element {
  const { lang } = useLang();
  const l = lang === 'en' ? 'en' : 'hi';
  const d = bulkDict[l];
  const [rows, setRows] = useState<BulkListRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback((): void => {
    setErr(null);
    void api.get<BulkListRow[]>('/bulk-requests/mine').then(setRows, (e: unknown) => setErr(errText(e, l === 'en')));
  }, [l]);
  useFocusEffect(load);
  if (err && !rows) return <ErrorState message={err} onRetry={load} />;
  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.body}
      data={rows ?? []}
      keyExtractor={(r) => r.number}
      onRefresh={load}
      refreshing={false}
      ListHeaderComponent={<Text style={styles.h1}>{d.mine}</Text>}
      ListEmptyComponent={rows ? <EmptyState icon="gift" title={d.mineEmpty} actionLabel={d.title} onAction={() => navigation.navigate('BulkOrder')} /> : <ListRowSkeleton />}
      renderItem={({ item: r }) => (
        <Pressable accessibilityRole="button" style={styles.card} onPress={() => navigation.navigate('BulkDetail', { number: r.number })}>
          <View style={styles.row}>
            <Text style={[styles.name, { flex: 1 }]}>
              {d.occasions[r.occasion]} · {longDay(r.deliveryDate ?? r.needDate, l)}
            </Text>
            <Text style={styles.status}>{Number(r.due) > 0 ? `${d.advanceIn} · ${d.dueNow} ₹${r.due}` : d.status[r.status]}</Text>
          </View>
          <Text style={styles.text}>
            {r.number} · {r.finalTotal ? `₹${r.finalTotal}` : `${d.est} ₹${r.estTotal}`}
          </Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { padding: space[4], gap: space[3] },
  h1: { fontSize: t.xl, fontFamily: font.bodySemi, color: colors.ink },
  card: { padding: space[3], gap: space[1], borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, backgroundColor: colors.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  name: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  status: { fontSize: t.sm, fontFamily: font.bodySemi, color: colors.em700 },
  text: { fontSize: t.base, color: colors.ink2 },
});
