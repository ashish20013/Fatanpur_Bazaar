import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ProductDetail, VariantView } from '@fb/shared-types';
import type { CustomerStackParamList } from '../navigation/CustomerTabs';
import { api, errText } from '../services/api';
import { useBuy } from '../hooks/useBuy';
import { usePackLines } from '../hooks/usePackLines';
import { useCart } from '../store/cart';
import { useLang, useName, useSite } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { rupees } from '../utils/format';
import { Button } from './Button';
import { Sheet } from './Sheet';

/** C225 (owner 27 Dec) — sold in several packs: "buy" asks which one, nothing is chosen for him, and only his choice is added (same as the website). */
export function PackSheet({ slug, onClose }: { slug: string; onClose: () => void }): React.JSX.Element {
  const site = useSite();
  const pick = useName();
  const packLines = usePackLines();
  const { lang } = useLang();
  const nav = useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();
  const { cart } = useCart();
  const { buy } = useBuy(() => {
    onClose();
    nav.navigate('Phone');
  });
  const [p, setP] = useState<ProductDetail | null>(null);
  const [sel, setSel] = useState<VariantView | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.get<ProductDetail>(`/catalog/products/${slug}`).then(setP, (e) => setErr(errText(e, lang === 'en')));
  }, [slug, lang]);
  const add = async (): Promise<void> => {
    if (!p || !sel) return;
    setBusy(true);
    try {
      await buy(p.id, 1, undefined, undefined, sel.offerId, sel.variantId);
      onClose();
    } catch (e) {
      setErr(errText(e, lang === 'en'));
      setBusy(false);
    }
  };
  return (
    <Sheet open onClose={onClose} title={p ? `${pick(p.name, p.nameHi)} — ${site.buy.whichPack}` : site.buy.whichPack}>
      <ScrollView style={styles.list} accessibilityRole="radiogroup">
        {(p?.variants ?? []).map((v) => {
          const on = sel?.variantId === v.variantId && sel !== null;
          const line = packLines(v);
          const have = cart?.items.find((i) => i.productId === p!.id && (i.variantId ?? null) === v.variantId)?.quantity;
          return (
            <Pressable key={v.variantId ?? 'base'} disabled={!v.inStock} onPress={() => setSel(v)} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: !v.inStock }} style={[styles.row, on && styles.on, !v.inStock && { opacity: 0.5 }]}>
              <View style={[styles.dot, on && { borderColor: colors.em700 }]}>{on ? <View style={styles.dotIn} /> : null}</View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{line.title}</Text>
                {line.size ? <Text style={styles.small}>{line.size}</Text> : null}
                {have || !v.inStock ? <Text style={styles.small}>{v.inStock ? site.buy.inBag(have ?? 0) : site.product.outOfStock}</Text> : null}
              </View>
              <Text style={styles.price}>₹{rupees(v.price)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {err ? <Text style={styles.err}>{err}</Text> : null}
      <Button label={sel ? site.buy.buy : site.buy.pickOne} disabled={!sel} loading={busy} onPress={() => void add()} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { maxHeight: 380, marginBottom: space[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 56, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2], marginBottom: space[2] },
  on: { borderColor: colors.em700, backgroundColor: colors.g50 },
  dot: { height: 22, width: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line2, alignItems: 'center', justifyContent: 'center' },
  dotIn: { height: 11, width: 11, borderRadius: radius.sm, backgroundColor: colors.em700 },
  name: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  small: { fontFamily: font.body, fontSize: t.sm, color: colors.ink3 },
  price: { fontFamily: font.bodySemi, fontSize: t.lg, color: colors.ink },
  err: { color: colors.danger, fontSize: t.base, marginBottom: space[2] },
});
