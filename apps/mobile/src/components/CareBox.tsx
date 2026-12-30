import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { colors, font, radius, shadow2, space, type as t } from '../theme/tokens';
import { useSite } from '../store/lang';
import { Icon } from './Icon';

/** For the stack: the box opens over the page he was on, which stays in sight. */
export const CARE_BOX: NativeStackNavigationOptions = { presentation: 'transparentModal', animation: 'fade', headerShown: false, contentStyle: { backgroundColor: 'transparent' } };

/** Customer care in a small box at the right, half way up (owner 31 Dec): the talk goes on in it, the page behind stays. */
export function CareBox({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  const { goBack } = useNavigation();
  const insets = useSafeAreaInsets();
  const closeLabel = useSite().common.close;
  return (
    <View style={[styles.page, { paddingTop: insets.top + space[1] }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={goBack} accessibilityLabel={closeLabel} />
      <View style={styles.box} accessibilityViewIsModal>
        <View style={styles.head}>
          <Icon name="headset" size={20} color={colors.au200} />
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Pressable testID="care-close" accessibilityRole="button" accessibilityLabel={closeLabel} onPress={goBack} style={styles.close}>
            <Icon name="x" size={22} color={colors.white} />
          </Pressable>
        </View>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', alignItems: 'flex-end', paddingRight: 10, paddingLeft: 40, paddingBottom: space[2], backgroundColor: 'rgba(13,36,25,0.18)' },
  box: { width: '100%', maxWidth: 340, height: 440, maxHeight: '100%', borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.em700, ...shadow2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingLeft: space[3], backgroundColor: colors.em800 },
  title: { flex: 1, fontSize: t.body, fontFamily: font.bodySemi, color: colors.white },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
