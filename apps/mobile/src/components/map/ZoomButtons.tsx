import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSite } from '../../store/lang';
import { colors, radius } from '../../theme/tokens';
import { Icon } from '../Icon';

export function ZoomButtons({ step }: { step: (dz: number) => void }): React.JSX.Element {
  const site = useSite();
  return (
    <View style={styles.zoom}>
      <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel={site.loc.zoomIn} style={styles.zoomBtn}>
        <Icon name="plus" size={22} color={colors.ink} />
      </Pressable>
      <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel={site.loc.zoomOut} style={styles.zoomBtn}>
        <Icon name="minus" size={22} color={colors.ink} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  zoom: { position: 'absolute', right: 8, top: 8, backgroundColor: colors.card, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  zoomBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
