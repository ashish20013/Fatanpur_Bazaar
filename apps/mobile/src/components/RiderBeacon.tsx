import React from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { useTracker } from '../services/location';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';

const TEXT = {
  hi: { on: 'आपकी जगह ग्राहक को नक्शे पर दिख रही है। काम पूरा होते ही बंद हो जाएगी।', off: 'लोकेशन की अनुमति नहीं है। ग्राहक आपको नक्शे पर नहीं देख पा रहे।', open: 'अनुमति दें' },
  en: { on: 'The customer can see you on the map. It stops when the job is done.', off: 'Location is not allowed. The customer cannot see you on the map.', open: 'Allow it' },
};

/** C246 — tells the rider that his place is being shown, or that it is not and what to do. */
export function RiderBeacon({ lang }: { lang: 'hi' | 'en' }): React.JSX.Element | null {
  const s = useTracker();
  const w = TEXT[lang];
  if (s.blocked)
    return (
      <View style={[styles.box, styles.bad]}>
        <Text style={styles.badText} accessibilityRole="alert">{w.off}</Text>
        <Button label={w.open} variant="secondary" onPress={() => void Linking.openSettings()} />
      </View>
    );
  if (!s.on) return null;
  return (
    <View style={styles.box}>
      <Text style={styles.text}>{w.on}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space[2], padding: space[3], marginBottom: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.g600, backgroundColor: colors.g50 },
  bad: { borderColor: colors.danger, backgroundColor: colors.card },
  text: { fontSize: t.body, color: colors.g800 },
  badText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.danger },
});
