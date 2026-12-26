import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { RootCategory } from '@fb/shared-types';
import { assetUrl } from '../config';
import { useName } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { ColourArt } from './Icon';

/** v2 P12c — picture + name, three across (four when `small`): the home's services, the menu, the registrations. */
export function CategoryTiles({ items, onPress, small = false }: { items: RootCategory[]; onPress: (c: RootCategory) => void; small?: boolean }): React.JSX.Element {
  const pick = useName();
  return (
    <View style={styles.wrap}>
      {items.map((c) => {
        const src = assetUrl(c.image);
        return (
          <View key={c.id} style={{ width: small ? '25%' : '33.33%', padding: space[1] }}>
            <Pressable accessibilityRole="button" accessibilityLabel={pick(c.name, c.nameHi)} onPress={() => onPress(c)} style={styles.tile}>
              {src ? <Image source={{ uri: src }} style={styles.photo} resizeMode="cover" /> : <View style={[styles.photo, styles.art]}><ColourArt name={`cat-${c.slug}`} fallback={c.icon ?? 'basket'} size={40} color={colors.em700} /></View>}
              <Text style={[styles.name, small && { fontSize: 12 }]} numberOfLines={2}>{pick(c.name, c.nameHi)}</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space[1] },
  tile: { flex: 1, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, overflow: 'hidden' },
  photo: { width: '100%', aspectRatio: 1 },
  art: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.au50 },
  name: { textAlign: 'center', paddingHorizontal: 2, paddingVertical: space[2], fontSize: t.base, fontFamily: font.bodySemi, color: colors.ink },
});
