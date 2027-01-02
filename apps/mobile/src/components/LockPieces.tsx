import React from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import type { lockWords, MfaSetup } from '@fb/shared-types';
import { colors, space, type as t } from '../theme/tokens';
import { Button } from './Button';

type Words = (typeof lockWords)['hi'];

/** The authenticator is usually on this same phone, so it is opened directly; the code can also be typed in by hand. */
export function LockSecret({ words, setup }: { words: Words; setup: MfaSetup }): React.JSX.Element {
  return (
    <View style={{ gap: space[2] }}>
      <Button label={words.openApp} variant="secondary" onPress={() => void Linking.openURL(setup.uri).catch(() => undefined)} />
      <Text style={styles.small}>{words.byHand}</Text>
      <Text selectable style={styles.secret}>
        {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
      </Text>
    </View>
  );
}

export function PaperCodes({ words, codes, label, onKept }: { words: Words; codes: string[]; label?: string; onKept: () => void }): React.JSX.Element {
  return (
    <View style={{ gap: space[3] }}>
      <Text style={styles.h}>{words.paper}</Text>
      <Text style={styles.body}>{words.paperNote}</Text>
      <View style={styles.codes}>
        {codes.map((c) => (
          <Text key={c} selectable style={styles.code}>
            {c}
          </Text>
        ))}
      </View>
      <Button label={label ?? words.paperKept} onPress={onKept} />
    </View>
  );
}

const styles = StyleSheet.create({
  small: { fontSize: t.sm, color: colors.ink3 },
  body: { fontSize: t.body, color: colors.ink },
  h: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  secret: { fontSize: t.lg, fontFamily: 'monospace', color: colors.ink },
  codes: { flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.line, paddingVertical: space[2] },
  code: { width: '50%', fontSize: t.lg, lineHeight: 30, fontFamily: 'monospace', color: colors.ink },
});
