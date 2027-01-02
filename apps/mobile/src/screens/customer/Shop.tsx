import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ProductCard, ShopCard } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { useCart } from '../../store/cart';
import { useBuy } from '../../hooks/useBuy';
import { ProductTile } from '../../components/ProductTile';
import { ProductCardSkeleton } from '../../components/Skeleton';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { useCellWidth, useGridColumns } from '../../navigation/useGrid';
import { useLang, useName, useSite } from '../../store/lang';
import { colors, font, space, type as t } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

type Props = NativeStackScreenProps<CustomerStackParamList, 'Shop'>;

/** v2 P3d — one shop's goods at that shop's price (the website's /dukan/{slug}). */
export default function ShopScreen({ navigation, route }: Props): React.JSX.Element {
  const { slug } = route.params;
  const site = useSite();
  const pick = useName();
  const { lang } = useLang();
  const cols = useGridColumns();
  const cell = useCellWidth(cols);
  const { cart } = useCart();
  const { buy, setQuantity } = useBuy(() => navigation.navigate('Phone'));
  const [shop, setShop] = useState<ShopCard | null>(null);
  const [items, setItems] = useState<ProductCard[] | null>(null);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(
    async (p: number) => {
      try {
        const [s, r] = await Promise.all([p === 1 ? api.get<ShopCard>(`/catalog/shops/${slug}`) : Promise.resolve(null), api.paged<ProductCard>('/catalog/products', { shop: slug, page: p })]);
        if (s) setShop(s);
        setItems((x) => (p === 1 ? r.items : [...(x ?? []), ...r.items]));
        setMore(r.meta.hasMore);
        setPage(p);
        setErr(null);
      } catch (e) {
        setErr(errText(e, lang === 'en'));
      }
    },
    [slug, lang],
  );
  const pull = usePull(() => load(1));
  useEffect(() => {
    void load(1);
  }, [load]);

  // "in cart" only for the line bought from THIS shop
  const lineFor = (p: ProductCard) => cart?.items.find((i) => i.productId === p.id && !i.variantId && (shop?.isDefault ? !i.offerId : i.offerId === p.offerId));

  if (err && !items) return <ErrorState message={err} onRetry={() => void load(1)} />;
  return (
    <FlatList
      refreshControl={pull}
      key={`shop-${cols}`}
      data={items ?? ([1, 2, 3, 4] as unknown as ProductCard[])}
      numColumns={cols}
      keyExtractor={(p, i) => (items ? String(p.id) : `sk${i}`)}
      contentContainerStyle={styles.grid}
      columnWrapperStyle={cols > 1 ? { gap: space[3] } : undefined}
      onEndReachedThreshold={0.4}
      onEndReached={() => (more ? void load(page + 1) : undefined)}
      ListHeaderComponent={
        <View style={{ gap: space[1], marginBottom: space[3] }}>
          <Text style={styles.h1}>{shop ? pick(shop.name, shop.nameHi) : ' '}</Text>
          {shop ? (
            <Text style={styles.meta}>
              {[shop.isDefault ? site.shops.ourShop : pick(shop.village ?? '', shop.villageHi), site.shops.items(shop.itemCount)].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          <Text style={styles.note}>{site.shops.note}</Text>
        </View>
      }
      ListEmptyComponent={items ? <EmptyState icon="building-store" title={site.shops.empty} /> : undefined}
      renderItem={({ item }) =>
        items ? (
          <View style={{ width: cell, marginBottom: space[3] }}>
            <ProductTile
              p={item}
              quantityInCart={lineFor(item)?.quantity ?? 0}
              onPress={() => navigation.navigate(item.itemType === 'SERVICE' ? 'Service' : 'Product', { slug: item.slug })}
              onAdd={() => void buy(item.id, 1, undefined, undefined, item.offerId)}
              onQtyChange={(q) => {
                const it = lineFor(item);
                return it ? setQuantity(it.id, q) : Promise.resolve();
              }}
            />
          </View>
        ) : (
          <View style={{ flex: 1, marginBottom: space[3] }}>
            <ProductCardSkeleton />
          </View>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  grid: { padding: space[4] },
  h1: { fontFamily: font.display, fontSize: t.xxl, color: colors.ink },
  meta: { fontSize: t.body, color: colors.ink3 },
  note: { fontSize: t.base, color: colors.ink3 },
});
