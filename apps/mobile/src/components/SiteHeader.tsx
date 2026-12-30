import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { useLang, useSite } from '../store/lang';
import { cancelListening, listen } from '../services/speech';
import { Icon } from './Icon';
import { LangToggle } from './LangToggle';

/**
 * The site's header, as it is on a phone (apps/web/src/components/Header.tsx):
 *
 *   [ wordmark / 📍 अपना पता चुनें ▾ ]   [ 🔍 खोजें ]   [ EN ]
 *
 * One line (owner 27 Dec, C223): every row here is a row of goods that does not fit on the first
 * screen. The bag and the account are not repeated: they are always in the tab bar below. The
 * delivery time is said in the village list. Touching the search opens it over the whole line, right here.
 */
export function SiteHeader({
  addressLabel,
  onPressAddress,
  search,
}: {
  addressLabel: string | null;
  onPressAddress: () => void;
  search: { q: string; setQ: (q: string) => void; open: boolean; setOpen: (on: boolean) => void; go: (q: string) => void };
}): React.JSX.Element {
  const site = useSite();
  const insets = useSafeAreaInsets();
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const box = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [hearing, setHearing] = useState(false);
  const { q, setQ, open, setOpen, go } = search;
  const shut = (): void => {
    if (hearing) cancelListening();
    box.current?.blur();
    setQ('');
    setOpen(false);
  };
  const speak = async (): Promise<void> => {
    if (hearing) return cancelListening();
    setOpen(true);
    setHearing(true);
    try {
      const said = (await listen(lang, setQ)).trim();
      setQ(said);
      if (said.length >= 2) go(said);
    } catch {
      box.current?.focus(); // no speech on this phone, or nothing heard: he can type
    } finally {
      setHearing(false);
    }
  };
  return (
    <View style={[styles.band, { paddingTop: insets.top, minHeight: 56 + insets.top }]}>
      {open ? null : (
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
      )}
      <View style={styles.search} accessibilityRole="search">
        <Icon name="search" size={18} color={colors.em700} />
        <TextInput
          ref={box}
          testID="header-search"
          value={q}
          onChangeText={(x) => setQ(x.slice(0, 60))}
          onFocus={() => setOpen(true)}
          onSubmitEditing={() => q.trim().length >= 2 && go(q.trim())}
          placeholder={hearing ? site.header.listening : open ? site.header.searchPlaceholder : site.header.find}
          placeholderTextColor={colors.ink3}
          accessibilityLabel={site.header.searchPlaceholder}
          returnKeyType="search"
          style={styles.searchText}
        />
        {open ? (
          <Pressable accessibilityRole="button" accessibilityLabel={site.header.voice} onPress={() => void speak()} style={[styles.mic, hearing && { backgroundColor: colors.danger }]}>
            <Icon name="microphone" size={18} color={colors.au200} />
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <Pressable testID="search-shut" accessibilityRole="button" accessibilityLabel={site.common.close} onPress={shut} style={styles.shut}>
          <Icon name="x" size={20} color={colors.white} />
        </Pressable>
      ) : (
        <LangToggle compact />
      )}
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
    paddingLeft: space[3],
    paddingRight: 4,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.card,
  },
  searchText: { flex: 1, minWidth: 0, height: 44, padding: 0, fontSize: t.body, color: colors.ink },
  mic: { width: 36, height: 36, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.em700 },
  shut: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
