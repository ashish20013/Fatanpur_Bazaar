import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { useSite } from '../store/lang';
import { Icon } from './Icon';
import { LangToggle } from './LangToggle';

/**
 * The site's header, as it is on a phone (apps/web/src/components/Header.tsx):
 *
 *   [ wordmark / 📍 अपना पता चुनें ▾ ]   [ 🔍 खोजें ]   [ EN ]
 *
 * One line (owner 27 Dec, C223): every row here is a row of goods that does not fit on the first
 * screen. The bag and the account are not repeated: they are always in the tab bar below. The
 * delivery time is said in the village list. Search opens its own full screen.
 */
export function SiteHeader({
  addressLabel,
  onPressAddress,
  onPressSearch,
}: {
  addressLabel: string | null;
  onPressAddress: () => void;
  onPressSearch: () => void;
}): React.JSX.Element {
  const site = useSite();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.left}>
        <Text style={styles.wordmark} numberOfLines={1} adjustsFontSizeToFit>
          {site.brand.name}
        </Text>
        <Pressable style={styles.address} onPress={onPressAddress} accessibilityRole="button" hitSlop={{ bottom: 8, left: 8 }}>
          <Icon name="map-pin" size={14} color={colors.au300} />
          <Text style={styles.addressLabel} numberOfLines={1}>
            {addressLabel ?? site.header.chooseAddress}
          </Text>
          <Icon name="chevron-down" size={14} color={colors.au300} />
        </Pressable>
      </View>
      <Pressable style={styles.search} onPress={onPressSearch} accessibilityRole="search" accessibilityLabel={site.header.searchPlaceholder}>
        <Icon name="search" size={18} color={colors.em700} />
        <Text style={styles.searchText} numberOfLines={1}>
          {site.header.find}
        </Text>
      </Pressable>
      <LangToggle compact />
    </View>
  );
}

const styles = StyleSheet.create({
  band: { flexDirection: 'row', alignItems: 'center', gap: space[2], backgroundColor: colors.band, paddingHorizontal: 10 },
  left: { width: 122, height: 56, justifyContent: 'center' },
  wordmark: { fontFamily: font.display, fontSize: 16, lineHeight: 22, color: colors.au200 },
  address: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 26 },
  addressLabel: { flexShrink: 1, fontFamily: font.bodySemi, fontSize: 13, color: '#fffaf0' },
  search: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[3],
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.card,
  },
  searchText: { flex: 1, fontSize: t.body, color: colors.ink3 },
});
