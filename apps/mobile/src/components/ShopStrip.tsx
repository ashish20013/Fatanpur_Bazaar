import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { PartnerCard } from '@fb/shared-types';
import { api } from '../services/api';
import { useName, useSite } from '../store/lang';
import { useSettings } from '../store/settings';
import { colors } from '../theme/tokens';

/**
 * v2 P13 (owner 25 Dec) — "हमारी दुकानें", one slim line between the bag bar and the tabs, like the website's. The names move
 * right→left on the native driver as soon as they are wider than the line (C228: half as tall as before), stop while a finger is on them, and stand still for "reduce motion".
 * C313: everybody accepted is in it — shops, medical stores, centres, doctors, workers; a name opens that one's own screen.
 */
export function ShopStrip({ onOpen }: { onOpen: (href: string) => void }): React.JSX.Element | null {
  const site = useSite();
  const pick = useName();
  const { shopStripOn } = useSettings();
  const [shops, setShops] = useState<PartnerCard[]>([]);
  useEffect(() => {
    if (shopStripOn) void api.get<PartnerCard[]>('/catalog/partners').then(setShops, () => undefined);
  }, [shopStripOn]);
  if (!shopStripOn || !shops.length) return null;
  return (
    <View style={styles.bar}>
      <Text style={styles.title}>{site.shops.strip}</Text>
      <Patti shops={shops} onOpen={onOpen} label={(s) => pick(s.name, s.nameHi)} />
    </View>
  );
}

function Patti({ shops, onOpen, label }: { shops: PartnerCard[]; onOpen: (href: string) => void; label: (s: PartnerCard) => string }): React.JSX.Element {
  const [still, setStill] = useState(true);
  const x = useRef(new Animated.Value(0)).current;
  const width = useRef(0);
  const [sizes, setSizes] = useState({ line: 0, names: 0 });
  const anim = useRef<Animated.CompositeAnimation | null>(null);
  const moving = sizes.line > 0 && sizes.names > sizes.line;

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

  const chip = (s: PartnerCard, copy: boolean): React.JSX.Element => (
    <Pressable
      key={`${copy ? 'c' : 's'}-${s.href}-${s.name}`}
      onPress={() => onOpen(s.href)}
      accessibilityRole="link"
      accessibilityElementsHidden={copy}
      importantForAccessibility={copy ? 'no-hide-descendants' : 'auto'}
      hitSlop={{ top: 6, bottom: 6 }}
      style={styles.chip}
    >
      <Text style={styles.chipText}>{label(s)}</Text>
    </Pressable>
  );

  const line = (w: number): void => setSizes((s) => (Math.abs(s.line - w) < 1 ? s : { ...s, line: w }));
  if (still) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} onLayout={(e) => line(e.nativeEvent.layout.width)} onContentSizeChange={(w) => setSizes((s) => (Math.abs(s.names - w) < 1 ? s : { ...s, names: w }))}>
        {shops.map((s) => chip(s, false))}
      </ScrollView>
    );
  }
  return (
    <View
      style={{ flex: 1, overflow: 'hidden' }}
      onTouchStart={() => anim.current?.stop()}
      onTouchEnd={run}
      onTouchCancel={run}
    >
      <Animated.View style={{ flexDirection: 'row', transform: [{ translateX: x }] }}>
        <View
          style={{ flexDirection: 'row' }}
          onLayout={(e) => {
            const first = width.current === 0;
            width.current = e.nativeEvent.layout.width;
            if (first) run();
          }}
        >
          {shops.map((s) => chip(s, false))}
        </View>
        <View style={{ flexDirection: 'row' }}>{shops.map((s) => chip(s, true))}</View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', height: 26, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.warm },
  title: { paddingHorizontal: 10, fontSize: 13, lineHeight: 20, fontWeight: '700', color: colors.em700 },
  chip: { height: 25, justifyContent: 'center', paddingHorizontal: 8 },
  chipText: { fontSize: 13, lineHeight: 20, fontWeight: '600', color: colors.ink },
});
