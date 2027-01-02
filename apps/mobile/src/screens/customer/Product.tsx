import React, { useEffect, useState } from 'react';
import { FlatList, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ProductDetail } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, ApiError } from '../../services/api';
import { useCart } from '../../store/cart';
import { Money } from '../../components/Money';
import { Button } from '../../components/Button';
import { QtyStepper } from '../../components/QtyStepper';
import { Input } from '../../components/Input';
import { ProductTile } from '../../components/ProductTile';
import { Skeleton } from '../../components/Skeleton';
import { ErrorState } from '../../components/EmptyState';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useName, useT, useUnitLabel } from '../../store/lang';
import { useSite } from '../../store/lang';
import { assetUrl } from '../../config';
import { useBuy } from '../../hooks/useBuy';
import { usePackLines } from '../../hooks/usePackLines';
import { PackSheet } from '../../components/PackSheet';
import { OtherSellers } from '../../components/OtherSellers';
import { usePull } from '../../hooks/usePull';

/** As the API sends it: first name only (P3b-2). */
interface Review {
  rating: number;
  comment: string | null;
  name: string | null;
  createdAt: string;
}

export default function ProductScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'Product'>): React.JSX.Element {
  const pick = useName();
  const unitOf = useUnitLabel();
  const packLines = usePackLines();
  const hi = useT();
  const site = useSite();
  const { slug } = route.params;
  const { cart } = useCart();
  const { buy, setQuantity } = useBuy(() => navigation.navigate('Phone'));
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notifyPhone, setNotifyPhone] = useState('');
  const [notified, setNotified] = useState(false);

  const load = (): Promise<void> =>
    api
      .get<ProductDetail>(`/catalog/products/${slug}`)
      .then((p) => {
        setProduct(p);
        navigation.setOptions({ title: pick(p.name, p.nameHi) });
        return api.get<Review[]>(`/catalog/products/${p.id}/reviews?perPage=3`);
      })
      .then(setReviews)
      .catch((e) => setError(e instanceof ApiError ? e.messageHi : hi.common.somethingWrong));
  useEffect(() => {
    setProduct(null);
    setError(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);
  const pull = usePull(load);

  // P3b (A36) — several packs: chips pick one; its best seller decides price, stock and the buy button.
  const [sel, setSel] = useState<number | null>(null);
  const packs = product?.variants ?? [];
  const many = packs.length > 1;
  const pack = many && sel !== null ? packs[sel] : null; // C225 — nothing is chosen for him
  const low = many ? packs.reduce((a, v) => (Number(v.price) < Number(a.price) ? v : a), packs[0]) : null;
  const [asking, setAsking] = useState(false);
  const variantId = pack?.variantId ?? null;
  const cartItem = product ? cart?.items.find((i) => i.productId === product.id && (i.variantId ?? null) === variantId) : undefined;
  const view = product
    ? { price: pack ? pack.price : low ? low.price : product.price, seller: pack ? pack.seller : low ? null : product.seller, inStock: pack ? pack.inStock : many ? packs.some((v) => v.inStock) : product.inStock, offerId: pack ? pack.offerId : product.offerId }
    : null;

  /*
   * ⚠️ The picture box is as wide as the screen, measured — it used to be a hard-coded 360.
   *
   * On this phone 360 of anything is not the width of the window, so the box sat 33dp short of
   * the right edge: the photo was visibly off-centre, with a white strip down one side, and the
   * paging gallery stopped half-way between images. A square the exact width of the window,
   * with `contain` inside it, puts the picture in the middle and shows all of it — a tall bottle
   * and a wide packet both fit whole, and the box is the same size for every product, so the
   * name and price below never jump as you swipe.
   */
  const { width } = useWindowDimensions();
  const imageBox = { width, height: width, backgroundColor: colors.white };

  const notifyMe = async (): Promise<void> => {
    if (!product || !/^[6-9]\d{9}$/.test(notifyPhone)) return;
    try {
      await api.post(`/catalog/products/${product.id}/notify`, { phone: notifyPhone });
      setNotified(true);
    } catch {
      // stock alert is a courtesy feature — a failure here should never block browsing
    }
  };

  if (error && !product) return <ErrorState message={error} onRetry={() => navigation.replace('Product', { slug })} />;
  if (!product) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={{ padding: space[4] }}>
        <Skeleton height={260} radius={radius.md} />
        <View style={{ height: space[4] }} />
        <Skeleton width="70%" height={20} />
        <View style={{ height: space[2] }} />
        <Skeleton width="40%" height={16} />
      </ScrollView>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView refreshControl={pull}>
        <FlatList
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          data={product.images.length ? product.images : product.image ? [product.image] : []}
          keyExtractor={(img, i) => `${img.url}-${i}`}
          renderItem={({ item }) => (
            /* `contain`, on white — the website's `object-contain bg-white`. A tall bottle and a
               wide packet are both shown whole and centred, instead of having their ends cut off. */
            <Image source={{ uri: assetUrl(item.url) }} style={imageBox} resizeMode="contain" accessibilityLabel={item.alt} />
          )}
          ListEmptyComponent={<View style={[imageBox, styles.imagePlaceholder]} />}
        />

        <View style={styles.body}>
          <Text style={styles.name}>{pick(product.name, product.nameHi)}</Text>
          <Text style={styles.unit}>{unitOf(product.unitValue, product.unit)}</Text>
          {product.supplier ? <Text style={styles.supplier}>{hi.product.supplierPrefix(product.supplier.name)}</Text> : null}

          {many ? (
            <View style={styles.packs} accessibilityRole="radiogroup" accessibilityLabel={site.product.packTitle}>
              {packs.map((v, i) => {
                const line = packLines(v);
                return (
                <Pressable key={v.variantId ?? 'base'} onPress={() => setSel(i)} accessibilityRole="radio" accessibilityState={{ selected: i === sel }} style={[styles.pack, i === sel && styles.packOn, !v.inStock && { opacity: 0.6 }]}>
                  <Text style={styles.packName}>{line.title}</Text>
                  {line.size ? <Text style={styles.unit}>{line.size}</Text> : null}
                  <Money value={v.price} size={t.sm} />
                </Pressable>
                );
              })}
            </View>
          ) : null}

          {/* C09 — selling price only: no MRP strike, no "% छूट" */}
          <View style={styles.priceRow}>
            {many && !pack ? <Text style={styles.name}>{site.product.fromPrice(`₹${Number(view!.price)}`)}</Text> : <Money value={view!.price} size={t.xxl} />}
            {/* P3a — the price is another shop's (A34 best seller) */}
            {view!.seller ? <Text style={styles.unit}>{site.product.from(pick(view!.seller.name, view!.seller.nameHi))}</Text> : null}
          </View>

          {product.prescriptionRequired ? <Text style={styles.rxNote}>{hi.product.prescriptionNeeded}</Text> : null}

          <View style={styles.actionRow}>
            {product.buyEnabled === false ? (
              // MASTER §6 — buying is off: ask instead
              <Button label={site.product.ask} onPress={() => navigation.navigate('Enquiry', { slug: product.slug, productId: product.id, name: pick(product.name, product.nameHi) })} />
            ) : pack && !pack.inStock ? (
              <Text style={styles.outOfStockLabel}>{hi.product.outOfStock}</Text>
            ) : !view!.inStock ? (
              notified ? (
                <Text style={styles.notifiedText}>{hi.product.notified}</Text>
              ) : (
                <View style={{ flex: 1, gap: space[2] }}>
                  <Text style={styles.outOfStockLabel}>{hi.product.outOfStock}</Text>
                  <View style={styles.notifyRow}>
                    <View style={{ flex: 1 }}>
                      <Input value={notifyPhone} onChangeText={(v) => setNotifyPhone(v.replace(/\D/g, '').slice(0, 10))} placeholder={hi.auth.phonePlaceholder} keyboardType="number-pad" maxLength={10} />
                    </View>
                    <Button label={hi.product.notifyMe} onPress={() => void notifyMe()} size="sm" fullWidth={false} />
                  </View>
                </View>
              )
            ) : many && !pack ? (
              <Button label={site.buy.buy} onPress={() => setAsking(true)} />
            ) : cartItem ? (
              <QtyStepper quantity={cartItem.quantity} max={product.maxQtyPerOrder || undefined} onChange={(q) => setQuantity(cartItem.id, q)} />
            ) : (
              <Button label={site.buy.buy} onPress={() => void buy(product.id, 1, undefined, undefined, view!.offerId, variantId)} />
            )}
          </View>

          {asking ? <PackSheet slug={product.slug} onClose={() => setAsking(false)} /> : null}
          {product.buyEnabled === false || (many && !pack) ? null : (
            <OtherSellers offers={(product.offers ?? []).filter((o) => (o.variantId ?? null) === variantId)} cartOfferId={cartItem ? (cartItem.offerId ?? null) : undefined} onPick={(offerId) => buy(product.id, 1, undefined, undefined, offerId, variantId)} />
          )}
          {product.video && /^[\w-]{11}$/.test(product.video.youtubeId) ? (
              <View style={{ marginTop: space[3] }}>
                {/* P3c — a shop's video opens in YouTube; nothing loads in the app until tapped */}
                <Button variant="secondary" label={site.product.videoPlay(product.video.sellerName)} onPress={() => void Linking.openURL(`https://www.youtube.com/watch?v=${product.video?.youtubeId}`)} />
                <Text style={{ fontSize: t.base, color: colors.ink3, marginTop: space[1] }}>{site.product.videoNote}</Text>
              </View>
            ) : null}

          {product.description || product.descriptionHi ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{hi.product.description}</Text>
              <Text style={styles.description}>{product.descriptionHi || product.description}</Text>
            </View>
          ) : null}

          {product.related.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{site.product.alternatives}</Text>
              {/*
               * Three across, not a sideways swipe. The site deliberately stopped swiping here:
               * the peeking next card costs a third of a column, so barely two products fitted,
               * and people scroll down far more readily than they swipe sideways.
               */}
              <View style={styles.relatedGrid}>
                {product.related.slice(0, 6).map((item) => (
                  <View key={item.id} style={styles.relatedCell}>
                    <ProductTile p={item} onPress={() => navigation.push('Product', { slug: item.slug })} onAdd={() => void buy(item.id, 1, undefined, undefined, item.offerId, item.variantId)} onQtyChange={() => undefined} />
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{hi.product.reviews}</Text>
            {reviews === null ? (
              <Skeleton width="100%" height={48} />
            ) : reviews.length === 0 ? (
              <Text style={styles.noReviews}>{hi.product.noReviews}</Text>
            ) : (
              reviews.map((r, i) => (
                <View key={i} style={styles.reviewRow}>
                  <Text style={styles.reviewStars}>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</Text>
                  <Text style={styles.reviewAuthor}>{r.name ?? site.product.customer}</Text>
                  {r.comment ? <Text style={styles.reviewComment}>{r.comment}</Text> : null}
                </View>
              ))
            )}
            {/* P3b-2 — every review, paged */}
            {product.rating.count > (reviews?.length ?? 0) ? (
              <Pressable accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center' }} onPress={() => navigation.navigate('Reviews', { productId: product.id, name: pick(product.name, product.nameHi) })}>
                <Text style={{ color: colors.em700, fontWeight: '700', fontSize: t.md }}>{site.product.allReviews(product.rating.count)} →</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  relatedGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  // 3 across on a phone, like the site's grid-cols-3
  relatedCell: { width: '31.8%' },
  screen: { flex: 1, backgroundColor: colors.surface },
  imagePlaceholder: { backgroundColor: colors.g50 },
  body: { padding: space[4] },
  name: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  unit: { fontSize: t.sm, color: colors.ink3, marginTop: 2 },
  supplier: { fontSize: t.xs, color: colors.ink3, marginTop: 2 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: space[3], marginTop: space[3] },
  packs: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[3] },
  pack: { minHeight: 48, paddingHorizontal: space[3], paddingVertical: 6, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, justifyContent: 'center' },
  packOn: { borderColor: colors.em700, backgroundColor: colors.em50, borderWidth: 2 },
  packName: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  discountTag: { fontSize: t.xs, color: colors.a700, fontWeight: '700', backgroundColor: colors.a100, paddingHorizontal: space[2], borderRadius: radius.sm },
  rxNote: { marginTop: space[2], fontSize: t.sm, color: colors.warn, fontWeight: '600' },
  actionRow: { marginTop: space[4] },
  outOfStockLabel: { color: colors.danger, fontWeight: '600' },
  notifyRow: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
  notifiedText: { color: colors.g700, fontWeight: '600' },
  section: { marginTop: space[6] },
  sectionTitle: { fontSize: t.md, fontWeight: '700', color: colors.ink, marginBottom: space[2] },
  description: { fontSize: t.base, color: colors.ink2, lineHeight: 22 },
  noReviews: { fontSize: t.sm, color: colors.ink3 },
  reviewRow: { paddingVertical: space[2], borderBottomWidth: 1, borderBottomColor: colors.line },
  reviewStars: { color: colors.a600, fontSize: t.base },
  reviewAuthor: { fontSize: t.xs, color: colors.ink3, marginTop: 2 },
  reviewComment: { fontSize: t.sm, color: colors.ink2, marginTop: 4 },
});
