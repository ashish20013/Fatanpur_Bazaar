import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../store/auth';
import { useSettings } from '../store/settings';
import { useLang } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Icon } from './Icon';

/**
 * C75 (owner 17 Dec 2026) — how a customer reaches the shop, same rule as the website's ContactLinks:
 * the shop number only while the owner shows it (the API does not even send it otherwise), then WhatsApp + email.
 * P6c: customer care chat first; WhatsApp follows the phone switch (the API drops both together).
 */
export function ContactButtons({ primary = false }: { primary?: boolean }): React.JSX.Element | null {
  const s = useSettings();
  const { lang } = useLang();
  const { user } = useAuth();
  const navigation = useNavigation<{ navigate: (r: string) => void }>();
  const L = lang === 'hi' ? { call: 'फ़ोन करें', wa: 'WhatsApp पर लिखें', mail: 'ईमेल करें', chat: 'कस्टमर केयर से चैट करें' } : { call: 'Call us', wa: 'WhatsApp us', mail: 'Email us', chat: 'Chat with customer care' };
  const items: { key: string; icon: string; label: string; url: string }[] = [];
  // P6c — chat comes first for a logged-in customer (no number needed); logged out → email stays the way to reach us.
  const chat = s.supportChatOn && user?.role === 'CUSTOMER';
  if (chat) items.push({ key: 'chat', icon: 'headset', label: L.chat, url: '' });
  if (s.supportPhone) items.push({ key: 'call', icon: 'phone', label: L.call, url: `tel:+91${s.supportPhone}` });
  if (s.whatsapp) items.push({ key: 'wa', icon: 'brand-whatsapp', label: L.wa, url: `https://wa.me/91${s.whatsapp}` });
  if (!s.supportPhone && !chat && s.email) items.push({ key: 'mail', icon: 'mail', label: L.mail, url: `mailto:${s.email}` });
  if (!items.length) return null;
  return (
    <View style={styles.row}>
      {items.map((i, n) => (
        <Pressable key={i.key} accessibilityRole="button" onPress={() => (i.key === 'chat' ? navigation.navigate('Help') : void Linking.openURL(i.url))} style={[styles.btn, primary && n === 0 ? styles.btnPrimary : null]}>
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
