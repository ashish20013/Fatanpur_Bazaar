import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, ApiError } from '../../services/api';
import { BankRequest } from '../../components/BankRequest';
import { Money } from '../../components/Money';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useT, useStamp } from '../../store/lang';
import { usePull } from '../../hooks/usePull';

interface WalletTxn {
  id: number;
  type: 'CREDIT' | 'DEBIT';
  source: string;
  amount: string;
  balanceAfter: string;
  reference: string | null;
  note: string | null;
  createdAt: string;
}

export default function WalletScreen(_props: NativeStackScreenProps<CustomerStackParamList, 'Wallet'>): React.JSX.Element {
  const hi = useT();
  const stamp = useStamp();
  const [balance, setBalance] = useState<string | null>(null);
  const [items, setItems] = useState<WalletTxn[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api.get<{ balance: string; items: WalletTxn[]; page: number; perPage: number; total: number }>('/users/me/wallet');
      setBalance(r.balance);
      setItems(r.items);
      setHasMore(r.items.length < r.total);
      setPage(1);
    } catch (e) {
      setError(e instanceof ApiError ? e.messageHi : hi.common.somethingWrong);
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
      const r = await api.get<{ balance: string; items: WalletTxn[]; page: number; perPage: number; total: number }>(`/users/me/wallet?page=${next}`);
      const loadedSoFar = (items?.length ?? 0) + r.items.length;
      setItems((prev) => [...(prev ?? []), ...r.items]);
      setHasMore(loadedSoFar < r.total);
      setPage(next);
    } finally {
      setLoadingMore(false);
    }
  };

  if (error && items === null) return <ErrorState message={error} onRetry={() => void load()} />;

  const top = (
    <>
      <View style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>{hi.wallet.balance}</Text>
        {balance === null ? <ListRowSkeleton /> : <Money value={balance} size={t.display} color={colors.white} />}
      </View>
      <BankRequest onChanged={() => void load()} />
      <Text style={styles.historyTitle}>{hi.wallet.history}</Text>
    </>
  );
  return (
    <FlatList
      refreshControl={pull}
      style={styles.screen}
      data={items ?? []}
      keyExtractor={(i) => String(i.id)}
      // an element, not a component: the form in it must keep what is typed when the list draws again
      ListHeaderComponent={top}
      ListEmptyComponent={items === null ? <ListRowSkeleton /> : <EmptyState icon="wallet" title={hi.wallet.empty} />}
      contentContainerStyle={{ paddingBottom: space[8] }}
      keyboardShouldPersistTaps="handled"
      onEndReachedThreshold={0.4}
      onEndReached={() => void loadMore()}
      renderItem={({ item }) => (
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.source}>{hi.wallet.sourceLabel[item.source] ?? item.source}</Text>
            {item.note ? <Text style={styles.note}>{item.note}</Text> : null}
            <Text style={styles.date}>{stamp(item.createdAt)}</Text>
          </View>
          <Money value={item.amount} size={t.md} color={item.type === 'CREDIT' ? colors.g700 : colors.danger} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  balanceCard: { margin: space[4], backgroundColor: colors.g700, borderRadius: radius.lg, padding: space[5], alignItems: 'center' },
  balanceLabel: { color: colors.white, fontSize: t.sm, opacity: 0.85, marginBottom: space[1] },
  historyTitle: { fontSize: t.base, fontWeight: '700', color: colors.ink, marginHorizontal: space[4], marginBottom: space[2] },
  row: { marginHorizontal: space[4], marginBottom: space[2], flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.md, padding: space[3] },
  source: { fontSize: t.base, fontWeight: '600', color: colors.ink },
  note: { fontSize: t.xs, color: colors.ink3, marginTop: 2 },
  date: { fontSize: t.xs, color: colors.ink3, marginTop: 2 },
});
