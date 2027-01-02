import React, { useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../navigation/CustomerTabs';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { inWindow, istNow, type ProductCard as Card } from '@fb/shared-types';
import { assetUrl } from '../config';
import { rupees } from '../utils/format';
import { colors, font, radius, shadow1, type as t } from '../theme/tokens';
import { toneFor } from '../theme/tones';
import { useName, useSite, useT, useUnitLabel } from '../store/lang';
import { ColourArt } from './Icon';
import { PackSheet } from './PackSheet';
import { QtyStepper } from './QtyStepper';

/**
 * The site's product card (apps/web/src/components/product.tsx `ProductTile`), to the letter:
 *
 *   ┌──────────────┐  picture (the whole photo in a flat box), or a coloured label tile when there is no photograph
 *   │   picture    │
 *   ├──────────────┤
 *   │ नाम           │  the whole width, so most names need one line
 *   │ 250 ग्राम  ₹60 │  unit left, price hard right (C252: a card 30 % shorter)
 *   │ [  खरीदें  ] │
 *   └──────────────┘
 *
 * ⚠️ No discount ribbon and no struck-through MRP. The owner took both off the site on purpose —
 * "the shop shows one honest price rather than a saving" — so they must not come back here.
 * The word "खरीदें" is spelled out on every card for the same reason: a bare "+" is a convention
 * you learn from other apps, and many of these customers are ordering online for the first time.
 */
export function ProductTile({
  p,
  quantityInCart = 0,
  onPress,
  onAdd,
  onQtyChange,
}: {
  p: Card;
  quantityInCart?: number;
  onPress: () => void;
  onAdd: () => void;
  onQtyChange: (q: number) => Promise<void> | void;
}): React.JSX.Element {
  const pick = useName();
  const [packs, setPacks] = useState(false);
  const many = Boolean(p.variantCount);
  const nav = useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();
  const unitOf = useUnitLabel();
  const site = useSite();
  const dict = useT();
  const isService = p.itemType === 'SERVICE';
  const quote = isService && Number(p.price) === 0;
  const title = pick(p.name, p.nameHi);
  const sub = p.name.replace(/\s*\(.*\)\s*$/, '');
  const photo = assetUrl(p.image?.urlSm ?? p.image?.url ?? null);
  const tone = toneFor(p.family ?? null);

  return (
    <Pressable testID="pcard" style={styles.card} onPress={onPress}>
      <View style={styles.visual}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.photo} resizeMode="contain" accessibilityLabel={title} />
        ) : (
          // The site's label tile: the category's own colour behind its own drawing.
          <View style={[styles.tile, { backgroundColor: tone.bg }]}>
            <ColourArt name={`art-${p.icon ?? ''}`} fallback={p.icon ?? 'basket'} size={44} color={tone.fg} />
          </View>
        )}
        {!p.inStock ? (
          <View style={styles.outWrap}>
            <Text style={styles.outText}>{site.product.outOfStock}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={2}>
          {title}
        </Text>
        {/* A service without a unit says what it is instead. The unit gives way; the price never does.
            Whose price it is stands on the product page, as on the website's phone card. */}
        <View style={styles.metaRow}>
          <Text style={styles.meta} numberOfLines={1}>
            {unitOf(p.unitValue, p.unit) || (isService ? sub || site.home.services : '')}
          </Text>
          {quote ? (
            <Text style={styles.quote}>{site.buy.rateOnCall}</Text>
          ) : (
            <Text style={styles.price}>
              ₹{rupees(p.price)}
              {many ? '+' : ''}
            </Text>
          )}
        </View>
        {p.prescriptionRequired ? <Text style={styles.rx}>{site.product.rxRequired}</Text> : null}
        {/* A53 — shop shut right now: still addable, said plainly (server re-checks at checkout). */}
        {p.hours && p.hours.start !== p.hours.end && !inWindow(istNow(), p.hours) ? <Text style={styles.closed}>{dict.product.closedOpensAt(p.hours.start)}</Text> : null}

        <View style={styles.action}>
          {isService ? (
            <Pressable style={styles.buy} onPress={onPress}>
              <Text style={styles.buyText}>{site.buy.book}</Text>
            </Pressable>
          ) : p.buyEnabled === false ? (
            // MASTER §6 — buying is off: ask instead
            <Pressable style={styles.buy} onPress={() => nav.navigate('Enquiry', { slug: p.slug, productId: p.id, name: pick(p.name, p.nameHi) })} accessibilityRole="button">
              <Text style={styles.buyText}>{site.product.ask}</Text>
            </Pressable>
          ) : quantityInCart > 0 && !many ? (
            <QtyStepper quantity={quantityInCart} onChange={onQtyChange} />
          ) : (
            <Pressable style={[styles.buy, !p.inStock && styles.buyOff]} disabled={!p.inStock} onPress={many ? () => setPacks(true) : onAdd} accessibilityRole="button">
              <Text style={styles.buyText}>{site.buy.buy}</Text>
            </Pressable>
          )}
        </View>
      </View>
      {packs ? <PackSheet slug={p.slug} onClose={() => setPacks(false)} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  closed: { marginTop: 2, fontSize: 12, fontWeight: '600', color: colors.danger },
  card: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
    ...shadow1,
  },
  // C252: flatter than the photo, which stays whole in the middle
  visual: { width: '100%', aspectRatio: 1.5, backgroundColor: colors.white },
  photo: { height: '100%', width: '100%' },
  tile: { height: '100%', width: '100%', alignItems: 'center', justifyContent: 'center', padding: 4, gap: 2 },
  outWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(22,38,28,0.72)',
    paddingVertical: 2,
    alignItems: 'center',
  },
  outText: { color: colors.white, fontFamily: font.bodySemi, fontSize: 10 },
  body: { paddingHorizontal: 6, paddingTop: 3, paddingBottom: 5, flex: 1 },
  // ⚠️ A 17 px line clipped the matras above and below; 19 leaves them room. The button stands at the bottom (`marginTop: 'auto'`),
  // so one-line and two-line names in a row still have their buttons level.
  name: { fontFamily: font.bodySemi, fontSize: t.sm, color: colors.ink, lineHeight: 19 },
  // Never shrinks: the price is the one number that must always be readable in full.
  price: { flexShrink: 0, fontFamily: font.bodySemi, fontSize: 14, lineHeight: 19, color: colors.ink },
  quote: { flexShrink: 0, fontFamily: font.bodySemi, fontSize: 11, color: colors.au800 },
  metaRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  meta: { flex: 1, minWidth: 0, fontSize: 11, color: colors.ink3 },
  rx: {
    alignSelf: 'flex-start',
    marginTop: 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.sm,
    backgroundColor: colors.au100,
    color: colors.au800,
    fontSize: 10,
    fontFamily: font.bodySemi,
  },
  // `minHeight` is the stepper's own height: the row reserves it before anything is laid out,
  // so adding an item can never make the card's contents taller than the card.
  action: { marginTop: 'auto', paddingTop: 3, minHeight: 37, justifyContent: 'flex-end' },
  buy: {
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.em700,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buyOff: { backgroundColor: colors.line2 },
  buyText: { color: colors.white, fontFamily: font.bodySemi, fontSize: t.sm },
});
