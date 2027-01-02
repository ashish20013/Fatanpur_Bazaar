import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from './Button';
import { Icon } from './Icon';
import { colors, space, type as t } from '../theme/tokens';

/** Every list screen needs loading + empty + error states (§18) — this covers empty + error. */
export function EmptyState({
  icon = 'basket',
  title,
  help,
  actionLabel,
  onAction,
}: {
  /** a name from the icon set */
  icon?: string;
  title: string;
  help?: string;
  actionLabel?: string;
  onAction?: () => void;
}): React.JSX.Element {
  return (
    <View style={styles.wrap}>
      <Icon name={icon} size={40} color={colors.ink3} />
      <Text style={styles.title}>{title}</Text>
      {help ? <Text style={styles.help}>{help}</Text> : null}
      {actionLabel && onAction ? (
        <View style={styles.action}>
          <Button label={actionLabel} onPress={onAction} fullWidth={false} />
        </View>
      ) : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }): React.JSX.Element {
  return <EmptyState icon="alert-triangle" title={message} actionLabel="दोबारा कोशिश करें" onAction={onRetry} />;
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', padding: space[8], gap: space[2] },
  title: { fontSize: t.md, fontWeight: '600', color: colors.ink, textAlign: 'center' },
  help: { fontSize: t.sm, color: colors.ink3, textAlign: 'center' },
  action: { marginTop: space[4] },
});
