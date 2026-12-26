import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { ChatListItem } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { ErrorState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { useT } from '../../store/lang';
import { colors, radius, space, type as t } from '../../theme/tokens';

/** v2 P6a-2 — every chat I am in: customer care + the shop / rider of an order. */
export default function ChatsScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'Chats'>): React.JSX.Element {
  const w = useT().support;
  const [list, setList] = useState<ChatListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setList(await api.get<ChatListItem[]>('/chats'));
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!list) return <View style={styles.screen}><Skeleton height={120} /></View>;
  const others = list.filter((c) => c.kind !== 'SUPPORT');
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ gap: space[3], paddingBottom: space[8] }}>
      <Pressable accessibilityRole="button" style={styles.card} onPress={() => navigation.navigate('Help')}>
        <Text style={styles.name}>{w.withCare} →</Text>
      </Pressable>
      {others.length ? (
        others.map((c) => (
          <Pressable key={c.id} accessibilityRole="button" style={styles.card} onPress={() => navigation.navigate('Chat', { id: c.id })}>
            <View style={styles.row}>
              <View style={[styles.dot, { backgroundColor: c.peerOnline ? colors.g600 : colors.line }]} accessibilityLabel={c.peerOnline ? w.online : w.offline} />
              <Text style={[styles.name, { flex: 1 }]}>{c.peerName}</Text>
              {c.unread ? <Text style={styles.badge}>{c.unread}</Text> : null}
            </View>
            <Text style={styles.sub}>{c.orderNumber ? w.order(c.orderNumber) : ''}{c.active ? '' : ` · ${w.over}`}</Text>
            {c.lastPreview ? <Text style={styles.sub} numberOfLines={1}>{c.lastPreview}</Text> : null}
          </Pressable>
        ))
      ) : (
        <Text style={styles.sub}>{w.chatsEmpty}</Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper, padding: space[4] },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space[4], gap: space[1] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  dot: { width: 10, height: 10, borderRadius: 5 },
  name: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  sub: { fontSize: t.sm, color: colors.ink2 },
  badge: { minWidth: 24, textAlign: 'center', borderRadius: 12, backgroundColor: colors.g700, color: colors.white, fontWeight: '700', paddingHorizontal: 6 },
});
