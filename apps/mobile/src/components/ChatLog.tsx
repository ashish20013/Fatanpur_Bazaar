import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SupportMessage } from '@fb/shared-types';
import { chatClock, chatDay } from '@fb/shared-types/dist/chat-time';
import { colors, radius, space, type as t } from '../theme/tokens';

type TickWords = { sent: string; delivered: string; read: string };

/**
 * C231 (owner 27 Dec) — the messages of any conversation, like the website's ChatLog: one side right, the other left, the
 * time and ticks (✓ sent · ✓✓ delivered · blue read) in the corner of the bubble, the day above each day's first message.
 */
export function ChatLog({ messages, lang, right, who, ticks }: { messages: SupportMessage[]; lang: 'hi' | 'en'; right: (m: SupportMessage) => boolean; who?: (m: SupportMessage) => string | null; ticks: TickWords }): React.JSX.Element {
  return (
    <>
      {messages.map((m, i) => {
        const day = chatDay(m.createdAt, lang);
        const prev = messages[i - 1];
        const newDay = !prev || chatDay(prev.createdAt, lang) !== day;
        const mine = right(m);
        const name = who?.(m) ?? null;
        const state = m.read ? 'read' : m.delivered ? 'delivered' : 'sent';
        return (
          <View key={m.id} style={{ gap: space[2] }}>
            {newDay ? <Text style={styles.day}>{day}</Text> : null}
            {m.side === 'SYSTEM' ? (
              <Text style={styles.system}>
                {m.body} {chatClock(m.createdAt)}
              </Text>
            ) : (
              <View style={[styles.bubble, mine ? styles.me : styles.them]}>
                {name && (newDay || prev?.side !== m.side) ? <Text style={[styles.name, mine && styles.onMe]}>{name}</Text> : null}
                <Text style={[styles.body, mine && { color: colors.white }]}>{m.body}</Text>
                <Text style={[styles.time, mine && styles.onMe]}>
                  {chatClock(m.createdAt)}
                  {m.mine ? (
                    <Text accessibilityLabel={ticks[state]} style={{ fontWeight: '700', ...(state === 'read' ? { color: mine ? '#7dd3fc' : '#0369a1' } : null) }}>
                      {state === 'sent' ? ' ✓' : ' ✓✓'}
                    </Text>
                  ) : null}
                </Text>
              </View>
            )}
          </View>
        );
      })}
    </>
  );
}

export const chatStyles = StyleSheet.create({
  welcome: { maxWidth: '85%', alignSelf: 'flex-start', borderRadius: radius.lg, borderTopLeftRadius: 4, paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, fontSize: t.md, color: colors.ink },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2], padding: space[3], borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.card },
  input: { flex: 1, minHeight: 48, maxHeight: 120, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2], fontSize: t.md, color: colors.ink, backgroundColor: colors.card },
  note: { fontSize: t.sm, color: colors.ink3, paddingHorizontal: space[4], paddingVertical: space[1] },
  err: { color: colors.danger, fontWeight: '600', paddingHorizontal: space[4], paddingBottom: space[2] },
});

const styles = StyleSheet.create({
  day: { alignSelf: 'center', overflow: 'hidden', borderRadius: radius.sm, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, paddingHorizontal: space[3], paddingVertical: 2, fontSize: t.sm, color: colors.ink3 },
  system: { alignSelf: 'center', maxWidth: '90%', overflow: 'hidden', borderRadius: radius.md, backgroundColor: colors.au100, paddingHorizontal: space[3], paddingVertical: space[1], textAlign: 'center', fontSize: t.sm, color: colors.ink2 },
  bubble: { maxWidth: '85%', borderRadius: radius.lg, paddingHorizontal: space[3], paddingTop: space[2], paddingBottom: space[1] },
  them: { alignSelf: 'flex-start', borderTopLeftRadius: 4, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  me: { alignSelf: 'flex-end', borderTopRightRadius: 4, backgroundColor: colors.g700 },
  name: { fontSize: t.sm, fontWeight: '700', color: colors.g700 },
  body: { fontSize: t.md, color: colors.ink },
  time: { alignSelf: 'flex-end', fontSize: 12, color: colors.ink3 },
  onMe: { color: 'rgba(255,255,255,0.85)' },
});
