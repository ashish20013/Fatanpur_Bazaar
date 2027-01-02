import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSettings } from '../store/settings';
import { useLang } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Icon } from './Icon';

/**
 * C75 (owner 17 Dec 2026) — how a customer reaches the shop, same rule as the website's ContactLinks:
 * the shop number only while the owner shows it (the API does not even send it otherwise), then WhatsApp + email.
 * C232: customer care chat has two doors only, the menu (account tab) and the floating button. WhatsApp follows the phone switch (the API drops both together).
 */
export function ContactButtons({ primary = false }: { primary?: boolean }): React.JSX.Element | null {
  const s = useSettings();
  const { lang } = useLang();
  const L = lang === 'hi' ? { call: 'फ़ोन करें', wa: 'WhatsApp पर लिखें', mail: 'ईमेल करें' } : { call: 'Call us', wa: 'WhatsApp us', mail: 'Email us' };
  const items: { key: string; icon: string; label: string; url: string }[] = [];
  if (s.supportPhone) items.push({ key: 'call', icon: 'phone', label: L.call, url: `tel:+91${s.supportPhone}` });
  if (s.whatsapp) items.push({ key: 'wa', icon: 'brand-whatsapp', label: L.wa, url: `https://wa.me/91${s.whatsapp}` });
  if (!s.supportPhone && s.email) items.push({ key: 'mail', icon: 'mail', label: L.mail, url: `mailto:${s.email}` });
  if (!items.length) return null;
  return (
    <View style={styles.row}>
      {items.map((i, n) => (
        <Pressable key={i.key} accessibilityRole="button" onPress={() => void Linking.openURL(i.url)} style={[styles.btn, primary && n === 0 ? styles.btnPrimary : null]}>
          <Icon name={i.icon} size={18} color={primary && n === 0 ? colors.white : colors.em700} />
          <Text style={[styles.text, primary && n === 0 ? styles.textPrimary : null]}>{i.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  btn: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48, paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  btnPrimary: { backgroundColor: colors.em700, borderColor: colors.em700 },
  text: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.em700 },
  textPrimary: { color: colors.white },
});
