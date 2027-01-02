import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { DeliveryStackParamList, DeliveryTabParamList } from '../../navigation/DeliveryStack';
import { api, type Paged, errText } from '../../services/api';
import { Money } from '../../components/Money';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useScrollBottomPad } from '../../navigation/useScrollPad';
import { useRiderDict, useStamp } from '../../store/lang';
import { usePull } from '../../hooks/usePull';

type Props = CompositeScreenProps<BottomTabScreenProps<DeliveryTabParamList, 'History'>, NativeStackScreenProps<DeliveryStackParamList>>;

interface HistoryRow {
  id: number;
  status: 'DELIVERED' | 'FAILED' | 'CANCELLED' | 'REJECTED';
  earning: string;
  codCollected: string;
  deliveredAt: string | null;
  orderNumber: string;
  village: string | null;
}



export default function DeliveryHistoryScreen(_props: Props): React.JSX.Element {
  const en = useRiderDict(); // C28 — Hindi by default, rider's own switch
  const stamp = useStamp(true);
  const bottomPad = useScrollBottomPad();
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api.paged<HistoryRow>('/delivery/history', { page: 1 });
      setRows(r.items);
      setHasMore(r.meta.hasMore);
      setPage(1);
    } catch (e) {
      setError(errText(e, true));
    }
  }, []);
  const pull = usePull(load);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async (): Promise<void> => {
    if (!hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const r: Paged<HistoryRow> = await api.paged<HistoryRow>('/delivery/history', { page: next });
      setRows((prev) => [...(prev ?? []), ...r.items]);
      setHasMore(r.meta.hasMore);
      setPage(next);
    } finally {
      setLoadingMore(false);
    }
  };

  if (error && rows === null) return <ErrorState message={error} onRetry={() => void load()} />;
  if (rows === null) return <FlatList data={[1, 2, 3]} keyExtractor={(i) => String(i)} renderItem={() => <ListRowSkeleton />} />;

  return (
    <FlatList
      refreshControl={pull}
      ListEmptyComponent={<EmptyState icon="history" title={en.delivery.historyEmpty} />}
      data={rows}
      keyExtractor={(r) => String(r.id)}
      contentContainerStyle={{ paddingHorizontal: space[4], paddingVertical: space[2], paddingBottom: bottomPad }}
      onEndReachedThreshold={0.4}
      onEndReached={() => void loadMore()}
      renderItem={({ item }) => (
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.orderNo}>{en.orders.orderNo(item.orderNumber)}</Text>
            <Text style={styles.meta}>
              {en.assignment[item.status] ?? item.status} · {item.village ?? ''}
            </Text>
            {item.deliveredAt ? <Text style={styles.date}>{stamp(item.deliveredAt)}</Text> : null}
          </View>
          {item.status === 'DELIVERED' ? <Money value={item.earning} size={t.md} color={colors.g700} /> : null}
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: space[3] },
  orderNo: { fontSize: t.base, fontWeight: '700', color: colors.ink },
  meta: { fontSize: t.xs, color: colors.ink3, marginTop: 2 },
  date: { fontSize: t.xs, color: colors.ink3, marginTop: 2 },
});
