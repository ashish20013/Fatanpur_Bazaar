import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api } from '../services/api';
import { useName, useSite } from '../store/lang';
import { colors, font, radius, shadow2, space, type as t } from '../theme/tokens';
import { Icon } from './Icon';

export interface Hit {
  slug: string;
  name: string;
  nameHi: string | null;
  itemType?: 'PRODUCT' | 'SERVICE';
}

/** What is found while he types: a short list hanging from the search box, the shop stays behind it. */
export function SearchDrop({ q, top, onOpen, onAll, onShut }: { q: string; top: number; onOpen: (h: Hit) => void; onAll: () => void; onShut: () => void }): React.JSX.Element {
  const site = useSite();
  const pick = useName();
  const [hits, setHits] = useState<Hit[] | null>(null);
  const text = q.trim();
  useEffect(() => {
    if (text.length < 2) return setHits(null);
    let live = true;
    const wait = setTimeout(() => {
      void api.get<Hit[]>(`/catalog/search/suggest?q=${encodeURIComponent(text)}`).then((r) => live && setHits(r), () => live && setHits(null));
    }, 250);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [text]);
  return (
    <>
      <Pressable style={[styles.shade, { top }]} onPress={onShut} accessibilityLabel={site.common.close} />
      {text.length < 2 ? null : (
        <View style={[styles.drop, { top }]}>
          <ScrollView keyboardShouldPersistTaps="handled">
            {hits?.length === 0 ? <Text style={styles.none}>{site.search.zero}</Text> : null}
            {hits?.map((h) => (
              <Pressable key={h.slug} accessibilityRole="button" style={styles.row} onPress={() => onOpen(h)}>
                <Icon name="search" size={16} color={colors.ink3} />
                <Text style={styles.name} numberOfLines={1}>{pick(h.name, h.nameHi)}</Text>
              </Pressable>
            ))}
            <Pressable testID="search-all" accessibilityRole="button" style={styles.row} onPress={onAll}>
              <Text style={styles.all} numberOfLines={1}>{hits?.length === 0 ? site.search.tellUs : `"${text}" — ${site.sections.all}`}</Text>
              <Icon name="chevron-right" size={16} color={colors.em800} />
            </Pressable>
          </ScrollView>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 20, backgroundColor: 'rgba(13,36,25,0.25)' },
  drop: { position: 'absolute', left: 10, right: 10, zIndex: 21, maxHeight: '70%', backgroundColor: colors.card, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, overflow: 'hidden', ...shadow2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 48, paddingHorizontal: space[4], borderBottomWidth: 1, borderBottomColor: colors.line },
  name: { flex: 1, fontSize: t.body, color: colors.ink },
  all: { flex: 1, fontSize: t.body, fontFamily: font.bodySemi, color: colors.em800 },
  none: { fontSize: t.body, color: colors.ink2, paddingHorizontal: space[4], paddingTop: space[3] },
});
