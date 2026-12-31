import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { contactWords } from '@fb/shared-types';
import { ContactAdd } from '../../components/ContactAdd';
import type { AuthStackParamList } from '../../navigation/RootNavigator';
import { navigationRef } from '../../navigation/ref';
import { useLang } from '../../store/lang';
import { colors, font, space, type as t } from '../../theme/tokens';

/** C305 — the missing number or email, asked once in the life of an account. "Not now" is as easy as "add". */
export default function AskContactScreen({ route }: NativeStackScreenProps<AuthStackParamList, 'AskContact'>): React.JSX.Element {
  const w = contactWords[useLang().lang === 'en' ? 'en' : 'hi'];
  const { kind, isNewUser } = route.params;
  // back in an older account there is nothing to set up
  const go = (switched: boolean): void => navigationRef.reset({ index: 0, routes: [{ name: isNewUser && !switched ? 'Setup' : 'Tabs' }] });
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{kind === 'EMAIL' ? w.askEmailTitle : w.askPhoneTitle}</Text>
        <Text style={styles.body}>{kind === 'EMAIL' ? w.askEmail : w.askPhone}</Text>
        <ContactAdd kind={kind} onDone={go} onCancel={() => go(false)} />
        <Text style={styles.note}>{w.onceNote}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  pad: { flexGrow: 1, padding: space[5] },
  title: { fontFamily: font.display, fontSize: t.xxl, color: colors.ink },
  body: { fontSize: t.body, lineHeight: 24, color: colors.ink2, marginTop: space[1], marginBottom: space[4] },
  note: { fontSize: t.sm, color: colors.ink3, marginTop: space[3] },
});
