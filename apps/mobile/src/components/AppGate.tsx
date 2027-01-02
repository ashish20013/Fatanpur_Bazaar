import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLang } from '../store/lang';
import { useSettings, type PublicSettings } from '../store/settings';
import { colors, space, type as t } from '../theme/tokens';

type Switch = 'medicalOn' | 'labsOn' | 'hospitalOn' | 'doctorAppOn';
const open = (s: PublicSettings, any: readonly Switch[]): boolean => any.some((k) => s[k]);

/**
 * C241 — a health category the owner has taken out of the app: its screens do not open here by any way in (a link, an old
 * notification, the staff menu). Wrapped where the screens are registered, so a new way in cannot forget it.
 */
export function gated<P extends object>(Screen: React.ComponentType<P>, ...any: Switch[]): React.ComponentType<P> {
  return function Gated(props: P): React.JSX.Element {
    const s = useSettings();
    const { lang } = useLang();
    if (open(s, any)) return <Screen {...props} />;
    return (
      <View style={styles.wrap}>
        <Text style={styles.text}>{lang === 'en' ? 'This is not in the app. Please use our website.' : 'यह ऐप में नहीं है। हमारी वेबसाइट पर देखें।'}</Text>
      </View>
    );
  };
}

/** Links of the website (they travel in notifications) that belong to a category taken out of the app. */
const LINKS: [RegExp, Switch[]][] = [
  [/^\/(mera|seller)\/dawa|^\/medical|^\/admin\/medical/, ['medicalOn']],
  [/^\/(mera|seller)\/jaanch|^\/jaanch|^\/hospital|^\/admin\/jaanch/, ['labsOn', 'hospitalOn']],
  [/^\/mera\/consultations|^\/doctors?\b|^\/doctor-panel|^\/admin\/(doctors|consultations)/, ['doctorAppOn']],
];
export function linkShown(s: PublicSettings, link: string | null | undefined): boolean {
  const hit = LINKS.find(([re]) => re.test(link ?? ''));
  return !hit || open(s, hit[1]);
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[6], backgroundColor: colors.paper },
  text: { fontSize: t.lg, color: colors.ink2, textAlign: 'center' },
});
