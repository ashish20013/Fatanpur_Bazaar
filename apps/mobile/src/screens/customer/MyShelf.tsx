import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ProductCard, ShelfView } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api } from '../../services/api';
import { useCart } from '../../store/cart';
import { useBuy } from '../../hooks/useBuy';
import { ProductTile } from '../../components/ProductTile';
import { EmptyState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { useSite } from '../../store/lang';
import { lineOf } from '../../utils/cart';
import { colors, space } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

/** C184 — everything of the customer's own row; the home shows one line of it. */
export default function MyShelfScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'MyShelf'>): React.JSX.Element {
  const site = useSite();
  const { cart } = useCart();
  const { buy, setQuantity } = useBuy(() => navigation.navigate('Phone'));
  const [items, setItems] = useState<ProductCard[] | null>(null);
  const load = useCallback(() => api.get<ShelfView>('/users/me/shelf?all=1').then((r) => setItems(r.items), () => setItems((x) => x ?? [])), []);
  useEffect(() => void load(), [load]);
  const pull = usePull(load);
  return (
    <FlatList
      refreshControl={pull}
      style={styles.screen}
      contentContainerStyle={{ padding: space[3], gap: 6 }}
      columnWrapperStyle={{ gap: 6 }}
      numColumns={3}
      data={items ?? []}
      keyExtractor={(p) => String(p.id)}
      ListEmptyComponent={items ? <EmptyState icon="basket" title={site.search.zero} /> : <ListRowSkeleton />}
      renderItem={({ item: p }) => (
        <View style={styles.cell}>
          <ProductTile
            p={p}
            quantityInCart={lineOf(cart, p)?.quantity ?? 0}
            onPress={() => navigation.navigate('Product', { slug: p.slug })}
            onAdd={() => void buy(p.id, 1, undefined, undefined, p.offerId, p.variantId)}
            onQtyChange={(q) => {
              const line = lineOf(cart, p);
              return line ? setQuantity(line.id, q) : undefined;
            }}
          />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  cell: { flex: 1, maxWidth: '33.3%' },
});
