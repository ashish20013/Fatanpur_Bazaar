import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { SupportMessage, SupportThreadView } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { onAlert } from '../services/socket';
import { Button } from './Button';
import { colors, radius, space, type as t } from '../theme/tokens';

export type SupportWords = { title: string; care: string; you: string; hours: (h: string) => string; placeholder: string; send: string; older: string; empty: string; failed: string; noNumbers: string };

const when = (iso: string): string => {
  const d = new Date(iso);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
};

/** v2 P6a — the person's own chat with customer care (customer, seller, worker, rider). Live + 15 s polling fallback. */
export function SupportChatView({ w, welcome, hours }: { w: SupportWords; welcome: string; hours: string }): React.JSX.Element {
  const [msgs, setMsgs] = useState<SupportMessage[]>([]);
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get<SupportThreadView>('/support/thread');
      setMsgs(r.messages);
      setMore(r.hasMore);
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const off = onAlert('support.message', (p) => {
      const m = p.message as SupportMessage | undefined;
      if (m && typeof m.id === 'number') setMsgs((x) => (x.some((y) => y.id === m.id) ? x : [...x, m]));
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, 15_000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [load]);

  const older = async (): Promise<void> => {
    if (!msgs[0]) return;
    const r = await api.get<SupportThreadView>(`/support/thread?before=${msgs[0].id}`);
    setMsgs((x) => [...r.messages, ...x]);
    setMore(r.hasMore);
  };
  const send = async (): Promise<void> => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const m = await api.post<SupportMessage>('/support/messages', { body });
      setMsgs((x) => (x.some((y) => y.id === m.id) ? x : [...x, m]));
      setText('');
    } catch (e) {
      setErr(errText(e) || w.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Text style={styles.sub}>{w.hours(hours)} · {w.noNumbers}</Text>
      <ScrollView ref={scroll} style={styles.list} contentContainerStyle={{ gap: space[2], padding: space[3] }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        {more ? (
          <Pressable onPress={() => void older()} accessibilityRole="button" style={styles.older}><Text style={styles.olderText}>{w.older}</Text></Pressable>
        ) : null}
        {welcome ? <View style={[styles.bubble, styles.them]}><Text style={styles.body}>{welcome}</Text></View> : null}
        {loaded && !msgs.length ? <Text style={styles.empty}>{w.empty}</Text> : null}
        {msgs.map((m) => (
          <View key={m.id} style={[styles.bubble, m.side === 'USER' ? styles.me : styles.them]}>
            <Text style={[styles.body, m.side === 'USER' && styles.meText]}>{m.body}</Text>
            <Text style={[styles.meta, m.side === 'USER' && styles.meMeta]}>{m.side === 'USER' ? w.you : w.care} · {when(m.createdAt)}</Text>
          </View>
        ))}
      </ScrollView>
      {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
      <View style={styles.compose}>
        <TextInput value={text} onChangeText={(v) => setText(v.slice(0, 1000))} placeholder={w.placeholder} accessibilityLabel={w.placeholder} multiline maxLength={1000} style={styles.input} placeholderTextColor={colors.ink3} />
        <Button label={w.send} onPress={() => void send()} loading={busy} disabled={!text.trim()} fullWidth={false} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  sub: { fontSize: t.sm, color: colors.ink3, paddingHorizontal: space[4], paddingTop: space[3] },
  list: { flex: 1 },
  bubble: { maxWidth: '85%', borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[2] },
  them: { alignSelf: 'flex-start', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  me: { alignSelf: 'flex-end', backgroundColor: colors.g700 },
  body: { fontSize: t.md, color: colors.ink },
  meText: { color: colors.white },
  meta: { marginTop: 2, fontSize: 12, color: colors.ink3 },
  meMeta: { color: 'rgba(255,255,255,0.8)' },
  empty: { textAlign: 'center', fontSize: t.sm, color: colors.ink3 },
  older: { alignSelf: 'center', padding: space[2] },
  olderText: { color: colors.g700, fontWeight: '600' },
  err: { color: colors.danger, fontWeight: '600', paddingHorizontal: space[4] },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2], padding: space[3], borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.card },
  input: { flex: 1, minHeight: 48, maxHeight: 120, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2], fontSize: t.md, color: colors.ink, backgroundColor: colors.card },
});
