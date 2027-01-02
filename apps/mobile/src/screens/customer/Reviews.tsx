import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { useLang, useSite, useStamp } from '../../store/lang';
import { type as t, colors, radius, space } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

type Props = NativeStackScreenProps<CustomerStackParamList, 'Reviews'>;
interface Review {
  rating: number;
  comment: string | null;
  name: string | null;
  createdAt: string;
}
interface Summary {
  avg: string;
  count: number;
  stars: Record<'1' | '2' | '3' | '4' | '5', number>;
}

/** P3b-2 — "सभी रिव्यू देखें": the website's /product/{slug}/reviews, 20 at a time. */
export default function ReviewsScreen({ route }: Props): React.JSX.Element {
  const site = useSite();
  const { lang } = useLang();
  const stamp = useStamp();
  const { productId, name } = route.params;
  const [summary, setSummary] = useState<Summary | null>(null);
  const [items, setItems] = useState<Review[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (p: number) => {
    setBusy(true);
    try {
      const r = await api.paged<Review>(`/catalog/products/${productId}/reviews`, { page: p, perPage: 20 });
      setItems((x) => (p === 1 ? r.items : [...x, ...r.items]));
      setMore(r.meta.hasMore);
      setPage(p);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  }, [productId, lang]);
  const pull = usePull(() => load(1));

  useEffect(() => {
    void api.get<Summary>(`/catalog/products/${productId}/reviews/summary`).then(setSummary).catch(() => null);
    void load(1);
  }, [productId, load]);

  return (
    <FlatList
      refreshControl={pull}
      data={items}
      keyExtractor={(_, i) => String(i)}
      contentContainerStyle={styles.wrap}
      ListHeaderComponent={
        <View style={{ gap: space[3], marginBottom: space[3] }}>
          <Text style={styles.h1}>{site.product.reviewsTitle(name)}</Text>
          {summary && summary.count ? (
            <View style={styles.sum}>
              <Text style={styles.avg}>{summary.avg}</Text>
              <View style={{ flex: 1, gap: 4 }}>
                {(['5', '4', '3', '2', '1'] as const).map((k) => (
                  <View key={k} style={styles.bar}>
                    <Text style={styles.barK}>{k}★</Text>
                    <View style={styles.track}><View style={[styles.fill, { width: `${Math.round((summary.stars[k] / summary.count) * 100)}%` }]} /></View>
                    <Text style={styles.barN}>{summary.stars[k]}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <Text style={styles.meta}>{site.product.reviewsHowTo}</Text>
          )}
          {err ? <Text style={styles.err}>{err}</Text> : null}
        </View>
      }
      renderItem={({ item: r }) => (
        <View style={styles.row}>
          <Text style={styles.stars}>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</Text>
          <Text style={styles.who}>{r.name ?? site.product.customer} · {stamp(r.createdAt, true)}</Text>
          {r.comment ? <Text style={styles.body}>{r.comment}</Text> : null}
        </View>
      )}
      ListFooterComponent={more && page > 0 ? <Button label={site.common.more} loading={busy} onPress={() => void load(page + 1)} /> : undefined}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { padding: space[4] },
  h1: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  sum: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  avg: { fontSize: 36, fontWeight: '700', color: colors.ink },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  barK: { width: 28, fontSize: t.sm, color: colors.ink2 },
  track: { flex: 1, height: 8, borderRadius: radius.sm, backgroundColor: colors.paper2, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.sm, backgroundColor: colors.au400 },
  barN: { width: 28, fontSize: t.sm, color: colors.ink3, textAlign: 'right' },
  meta: { fontSize: t.md, color: colors.ink3 },
  err: { fontSize: t.md, color: colors.danger },
  row: { borderBottomWidth: 1, borderColor: colors.line, paddingVertical: space[3], gap: 4 },
  stars: { fontSize: t.md, color: colors.au700 },
  who: { fontSize: t.sm, color: colors.ink3 },
  body: { fontSize: t.md, color: colors.ink },
});
