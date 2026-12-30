import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { notifyWords, type NotifyChoice } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { useLang } from '../store/lang';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { Icon } from './Icon';

const PATH = '/users/me/notification-choices';

/** C271 — the notices nobody waits for; each person decides whether they sound on his phone. */
export function NotifyChoices({ openAtOnce = false }: { openAtOnce?: boolean }): React.JSX.Element | null {
  const { lang } = useLang();
  const w = notifyWords[lang];
  const [open, setOpen] = useState(openAtOnce);
  const [rows, setRows] = useState<NotifyChoice[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && !rows.length) api.get<NotifyChoice[]>(PATH).then(setRows, (e: unknown) => setError(errText(e)));
  }, [open, rows.length]);

  const choose = async (topic: NotifyChoice['topic'], on: boolean): Promise<void> => {
    const before = rows;
    setError('');
    setRows(rows.map((r) => (r.topic === topic ? { topic, on } : r)));
    try {
      setRows(await api.patch<NotifyChoice[]>(PATH, { topic, on }));
    } catch (e) {
      setRows(before);
      setError(errText(e));
    }
  };

  return (
    <View style={styles.box}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.head} onPress={() => setOpen(!open)}>
        <Text style={styles.title}>{w.title}</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.ink3} />
      </Pressable>
      {open ? (
        <>
          <Text style={styles.lead}>
            {w.lead} {w.always}
          </Text>
          {rows.map((r) => (
            <View key={r.topic} style={styles.row}>
              <Text style={styles.name}>{w.topics[r.topic]}</Text>
              <Switch accessibilityLabel={w.topics[r.topic]} value={r.on} onValueChange={(on) => void choose(r.topic, on)} trackColor={{ true: colors.em700, false: colors.line }} thumbColor={colors.card} />
            </View>
          ))}
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, marginBottom: space[2] },
  head: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[3] },
  title: { fontSize: t.body, fontFamily: font.bodySemi, color: colors.ink, flexShrink: 1 },
  lead: { fontSize: t.base, color: colors.ink2, paddingHorizontal: space[3], paddingBottom: space[2] },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3], paddingHorizontal: space[3], borderTopWidth: 1, borderTopColor: colors.line },
  name: { fontSize: t.body, color: colors.ink, flex: 1 },
  error: { fontSize: t.base, color: colors.danger, padding: space[3] },
});
