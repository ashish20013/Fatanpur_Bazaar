import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSite } from '../../store/lang';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { Icon } from '../Icon';

export function ZoomButtons({ step, satellite, onSatellite }: { step: (dz: number) => void; satellite?: boolean; onSatellite?: () => void }): React.JSX.Element {
  const site = useSite();
  return (
    <View style={styles.side} pointerEvents="box-none">
      <View style={styles.zoom}>
        <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel={site.loc.zoomIn} style={styles.zoomBtn}>
          <Icon name="plus" size={22} color={colors.ink} />
        </Pressable>
        <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel={site.loc.zoomOut} style={styles.zoomBtn}>
          <Icon name="minus" size={22} color={colors.ink} />
        </Pressable>
      </View>
      {onSatellite ? (
        <Pressable onPress={onSatellite} accessibilityRole="button" accessibilityState={{ selected: satellite }} style={styles.kind}>
          <Text style={styles.kindText}>{satellite ? site.loc.plain : site.loc.satellite}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  side: { position: 'absolute', right: 8, top: 8, alignItems: 'flex-end', gap: space[2] },
  kind: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[2], backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  kindText: { fontFamily: font.bodySemi, fontSize: t.sm, color: colors.ink },
  zoom: { backgroundColor: colors.card, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  zoomBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
