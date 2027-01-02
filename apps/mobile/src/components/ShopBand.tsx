import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Testimonial } from '@fb/shared-types';
import { useLang, useSite } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';

/**
 * v2 P3d, P13 — the end of the home screen: customers' words and the social links. Each part hides when empty.
 * The shops are in their own line above the tabs (ShopStrip).
 */
export function ShopBand({
  testimonials,
  social,
}: {
  testimonials: Testimonial[];
  social: { label: string; url: string }[];
}): React.JSX.Element | null {
  const site = useSite();
  const { lang } = useLang();
  if (!testimonials.length && !social.length) return null;
  return (
    <View style={styles.wrap}>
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

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space[4], paddingTop: space[6], gap: space[5] },
  h2: { fontFamily: font.display, fontSize: t.xl, color: colors.ink, marginBottom: space[2] },
  card: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: 4 },
  stars: { fontSize: t.body, color: colors.au600 },
  quote: { fontSize: t.body, color: colors.ink2 },
  who: { fontSize: t.base, fontWeight: '600', color: colors.ink3 },
  socialRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] },
  followText: { fontSize: t.body, fontWeight: '600', color: colors.ink2 },
  socialBtn: { minHeight: 48, justifyContent: 'center' },
  link: { fontSize: t.body, fontWeight: '700', color: colors.em700 },
});
