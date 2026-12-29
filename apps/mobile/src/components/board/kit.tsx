import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { boardWords, landPrice, type BoardPost, type BoardWords } from '@fb/shared-types';
import { useLang } from '../../store/lang';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { longDay } from '../DayPicker';

export type L = 'hi' | 'en';
export function useBoard(): { L: L; w: BoardWords } {
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  return { L: lang, w: boardWords[lang] };
}
export const placeOf = (p: BoardPost, lang: L): string => (lang === 'hi' ? (p.villageHi ?? p.villageText) : p.villageText) ?? '';
/** "30 दिसंबर 2026, 09:15" in Indian time, without Intl */
export function when(iso: string, lang: L): string {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString();
  return `${longDay(d.slice(0, 10), lang)}, ${d.slice(11, 16)}`;
}
export const priceOf = (p: BoardPost, w: BoardWords, lang: L): string => (p.land!.price === null ? w.priceTalk : landPrice(p.land!.price, lang));

/** One line of choices that can be pushed sideways; the first is "all". */
export function Picks<K extends string>({ value, all, label, first, onPick }: { value: K | null; all: readonly K[]; label: Record<K, string>; first?: string; onPick: (k: K | null) => void }): React.JSX.Element {
  const items: (K | null)[] = first ? [null, ...all] : [...all];
  const chips = items.map((k) => (
    <Pressable key={k ?? ''} accessibilityRole="radio" accessibilityState={{ selected: value === k }} onPress={() => onPick(k)} style={[kit.chip, value === k && kit.chipOn]}>
      <Text style={[kit.chipText, value === k && kit.chipTextOn]}>{k ? label[k] : first}</Text>
    </Pressable>
  ));
  return first ? (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2] }}>
      {chips}
    </ScrollView>
  ) : (
    <View style={kit.wrapRow}>{chips}</View>
  );
}

export const kit = StyleSheet.create({
  screen: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  h1: { fontSize: t.xl, fontFamily: font.bodySemi, color: colors.ink },
  h2: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  body: { fontSize: t.md, fontFamily: font.body, color: colors.ink2 },
  small: { fontSize: t.sm, fontFamily: font.body, color: colors.ink3 },
  strong: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.em800 },
  good: { fontSize: t.sm, fontFamily: font.bodySemi, color: colors.em700 },
  bad: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.danger },
  warn: { fontSize: t.sm, fontFamily: font.body, color: colors.ink, backgroundColor: colors.a100, padding: space[3], borderRadius: radius.md, overflow: 'hidden' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space[3], gap: space[2] },
  row: { flexDirection: 'row', gap: space[3] },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  chipText: { fontSize: t.md, fontFamily: font.body, color: colors.ink2 },
  chipTextOn: { color: colors.card, fontFamily: font.bodySemi },
  tag: { alignSelf: 'flex-start', fontSize: t.sm, fontFamily: font.bodySemi, color: colors.em800, backgroundColor: colors.g50, paddingHorizontal: space[2], borderRadius: radius.sm, overflow: 'hidden' },
});
