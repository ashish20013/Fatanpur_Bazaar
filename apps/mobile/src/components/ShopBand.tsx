import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ShopCard, Testimonial } from '@fb/shared-types';
import { useLang, useName, useSite } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';

/**
 * v2 P3d — the website's band above the footer, at the end of the home screen: the dukan patti
 * (moves right→left on the native driver, stops while a finger is on it, stands still for
 * "reduce motion"), customers' words and the social links. Each part hides when empty or switched off.
 */
export function ShopBand({
  shops,
  testimonials,
  social,
  stripOn,
  onShop,
}: {
  shops: ShopCard[];
  testimonials: Testimonial[];
  social: { label: string; url: string }[];
  stripOn: boolean;
  onShop: (s: ShopCard) => void;
}): React.JSX.Element | null {
  const site = useSite();
  const { lang } = useLang();
  const pick = useName();
  const showStrip = stripOn && shops.length > 0;
  if (!showStrip && !testimonials.length && !social.length) return null;
  return (
    <View style={styles.wrap}>
      {showStrip ? (
        <View>
          <Text style={styles.h2}>{site.shops.strip}</Text>
          <Patti shops={shops} onShop={onShop} label={(s) => pick(s.name, s.nameHi)} items={site.shops.items} />
        </View>
      ) : null}
      {testimonials.length ? (
        <View style={{ gap: space[2] }}>
          <Text style={styles.h2}>{site.shops.testimonials}</Text>
          {testimonials.slice(0, 3).map((x) => (
            <View key={x.id} style={styles.card}>
              {x.rating ? <Text style={styles.stars} accessibilityLabel={`${x.rating}/5`}>{'★'.repeat(x.rating)}</Text> : null}
              <Text style={styles.quote}>“{lang === 'en' && x.textEn ? x.textEn : x.textHi}”</Text>
              <Text style={styles.who}>— {x.name}{x.village ? `, ${x.village}` : ''}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {social.length ? (
        <View style={styles.socialRow}>
          <Text style={styles.followText}>{site.shops.follow}:</Text>
          {social.map((s) => (
            <Pressable key={s.label} accessibilityRole="link" onPress={() => void Linking.openURL(s.url)} style={styles.socialBtn}>
              <Text style={styles.link}>{s.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Patti({ shops, onShop, label, items }: { shops: ShopCard[]; onShop: (s: ShopCard) => void; label: (s: ShopCard) => string; items: (n: number) => string }): React.JSX.Element {
  const [still, setStill] = useState(true);
  const x = useRef(new Animated.Value(0)).current;
  const width = useRef(0);
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const moving = shops.length >= 4;

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => alive && setStill(reduce || !moving)).catch(() => alive && setStill(!moving));
    return () => {
      alive = false;
      anim.current?.stop();
    };
  }, [moving]);

  const run = (): void => {
    const w = width.current;
    if (still || w <= 0) return;
    x.stopAnimation((v) => {
      const from = v <= -w ? 0 : v;
      x.setValue(from);
      const speed = 40; // px a second — readable on a small phone
      const first = Animated.timing(x, { toValue: -w, duration: ((w + from) / speed) * 1000, easing: Easing.linear, useNativeDriver: true });
      const loop = Animated.loop(Animated.sequence([Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: true }), Animated.timing(x, { toValue: -w, duration: (w / speed) * 1000, easing: Easing.linear, useNativeDriver: true })]));
      anim.current = Animated.sequence([first, loop]);
      anim.current.start();
    });
  };
  useEffect(() => {
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [still]);

  const chip = (s: ShopCard, copy: boolean): React.JSX.Element => (
    <Pressable
      key={`${copy ? 'c' : 's'}-${s.slug}`}
      onPress={() => onShop(s)}
      accessibilityRole="link"
      accessibilityElementsHidden={copy}
      importantForAccessibility={copy ? 'no-hide-descendants' : 'auto'}
      style={styles.chip}
    >
      <Text style={styles.chipText}>{label(s)}</Text>
      <Text style={styles.chipMeta}>{items(s.itemCount)}</Text>
    </Pressable>
  );

  if (still) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
        {shops.map((s) => chip(s, false))}
      </ScrollView>
    );
  }
  return (
    <View
      style={{ overflow: 'hidden' }}
      onTouchStart={() => anim.current?.stop()}
      onTouchEnd={run}
      onTouchCancel={run}
    >
      <Animated.View style={{ flexDirection: 'row', transform: [{ translateX: x }] }}>
        <View
          style={{ flexDirection: 'row', gap: space[2], paddingRight: space[2] }}
          onLayout={(e) => {
            const first = width.current === 0;
            width.current = e.nativeEvent.layout.width;
            if (first) run();
          }}
        >
          {shops.map((s) => chip(s, false))}
        </View>
        <View style={{ flexDirection: 'row', gap: space[2], paddingRight: space[2] }}>{shops.map((s) => chip(s, true))}</View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space[4], paddingTop: space[6], gap: space[5] },
  h2: { fontFamily: font.display, fontSize: t.xl, color: colors.ink, marginBottom: space[2] },
  chip: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, borderRadius: radius.full, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  chipText: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  chipMeta: { fontSize: t.base, color: colors.ink3 },
  card: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: 4 },
  stars: { fontSize: t.body, color: colors.au600 },
  quote: { fontSize: t.body, color: colors.ink2 },
  who: { fontSize: t.base, fontWeight: '600', color: colors.ink3 },
  socialRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] },
  followText: { fontSize: t.body, fontWeight: '600', color: colors.ink2 },
  socialBtn: { minHeight: 48, justifyContent: 'center' },
  link: { fontSize: t.body, fontWeight: '700', color: colors.em700 },
});
