import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ChatView, SupportMessage } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { onAlert } from '../services/socket';
import { Button } from './Button';
import { startCall } from '../services/callBus';
import { colors, font, radius, space, type as t } from '../theme/tokens';

export type ChatWords = {
  call: string;
  title: string;
  care: string;
  you: string;
  hours: (h: string) => string;
  placeholder: string;
  send: string;
  older: string;
  empty: string;
  failed: string;
  noNumbers: string;
  online: string;
  offline: string;
  blockedOffline: string;
  blockedOver: string;
  sent: string;
  delivered: string;
  read: string;
  order: (n: string) => string;
};

const when = (iso: string): string => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** ✓ sent · ✓✓ delivered · blue ✓✓ read (owner 19 Dec). */
function Ticks({ m, w }: { m: SupportMessage; w: ChatWords }): React.JSX.Element | null {
  if (!m.mine) return null;
  const state = m.read ? 'read' : m.delivered ? 'delivered' : 'sent';
  return (
    <Text accessibilityLabel={w[state]} style={[styles.ticks, state === 'read' && styles.ticksRead]}>
      {state === 'sent' ? ' ✓' : ' ✓✓'}
    </Text>
  );
}

/**
 * v2 P6a-2 — one conversation (customer care, shop ↔ customer, rider ↔ customer). `source` = the API path of the
 * ChatView. Online dot, read ticks, blocked reasons; live over the socket + 15 s polling. No phone numbers.
 */
export function ChatThreadView({ w, source, welcome, hours, initialText = '' }: { w: ChatWords; source: string; welcome?: string; hours?: string; initialText?: string }): React.JSX.Element {
  const [v, setV] = useState<ChatView | null>(null);
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const vRef = useRef<ChatView | null>(null);
  vRef.current = v;

  const load = useCallback(async () => {
    try {
      const r = await api.get<ChatView>(source);
      setV((old) => (old && old.id === r.id ? { ...r, messages: [...old.messages.filter((m) => m.id < (r.messages[0]?.id ?? Number.MAX_SAFE_INTEGER)), ...r.messages] } : r));
      setErr(null);
    } catch (e) {
      setErr(errText(e));
    }
  }, [source]);
  useEffect(() => {
    void load();
    const offMsg = onAlert('chat.message', (p) => {
      const cur = vRef.current;
      const m = p.message as SupportMessage | undefined;
      if (!cur || !m || Number(p.conversationId) !== cur.id) return;
      setV({ ...cur, messages: cur.messages.some((y) => y.id === m.id) ? cur.messages : [...cur.messages, m] });
      if (!m.mine) void api.post(`/chats/${cur.id}/ack`, { upTo: m.id, read: AppState.currentState === 'active' }).catch(() => undefined);
    });
    const offRcpt = onAlert('chat.receipt', (p) => {
      const cur = vRef.current;
      if (!cur || Number(p.conversationId) !== cur.id) return;
      const upTo = Number(p.upTo);
      setV({ ...cur, messages: cur.messages.map((m) => (m.mine && m.id <= upTo ? { ...m, delivered: true, read: m.read || p.state === 'read' } : m)) });
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, 15_000);
    return () => {
      offMsg();
      offRcpt();
      clearInterval(timer);
    };
  }, [load]);

  const older = async (): Promise<void> => {
    if (!v?.messages[0]) return;
    const r = await api.get<ChatView>(`${source}${source.includes('?') ? '&' : '?'}before=${v.messages[0].id}`);
    setV({ ...v, messages: [...r.messages, ...v.messages], hasMore: r.hasMore });
  };
  const send = async (): Promise<void> => {
    const body = text.trim();
    if (!body || busy || !v) return;
    setBusy(true);
    setErr(null);
    try {
      const m = await api.post<SupportMessage>(`/chats/${v.id}/messages`, { body });
      setV((cur) => (cur ? { ...cur, messages: cur.messages.some((y) => y.id === m.id) ? cur.messages : [...cur.messages, m] } : cur));
      setText('');
    } catch (e) {
      setErr(errText(e) || w.failed);
      void load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.peer}>{v?.peerName ?? w.title}</Text>
          <Text style={styles.sub}>{v?.orderNumber ? `${w.order(v.orderNumber)} · ` : ''}{hours ? `${w.hours(hours)} · ` : ''}{w.noNumbers}</Text>
        </View>
        {v ? (
          <View style={{ alignItems: 'flex-end', gap: space[2] }}>
            <View style={styles.presence} accessibilityLabel={v.peerOnline ? w.online : w.offline}>
              <View style={[styles.dot, v.peerOnline ? styles.dotOn : styles.dotOff]} />
              <Text style={[styles.presenceText, v.peerOnline && { color: colors.g700 }]}>{v.peerOnline ? w.online : w.offline}</Text>
            </View>
            {v.canCall ? (
              <Pressable accessibilityRole="button" style={styles.callBtn} onPress={() => startCall({ conversationId: v.id })}>
                <Text style={styles.callText}>{w.call}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
      <ScrollView ref={scroll} style={styles.list} contentContainerStyle={{ gap: space[2], padding: space[3] }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        {v?.hasMore ? (
          <Pressable onPress={() => void older()} accessibilityRole="button" style={styles.older}><Text style={styles.olderText}>{w.older}</Text></Pressable>
        ) : null}
        {welcome ? <View style={[styles.bubble, styles.them]}><Text style={styles.body}>{welcome}</Text></View> : null}
        {v && !v.messages.length ? <Text style={styles.empty}>{w.empty}</Text> : null}
        {v?.messages.map((m) => (
          <View key={m.id} style={[styles.bubble, m.mine ? styles.me : styles.them]}>
            <Text style={[styles.body, m.mine && styles.meText]}>{m.body}</Text>
            <Text style={[styles.meta, m.mine && styles.meMeta]}>
              {m.mine ? w.you : v.peerName} · {when(m.createdAt)}
              <Ticks m={m} w={w} />
            </Text>
          </View>
        ))}
      </ScrollView>
      {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
      {v && !v.canSend ? <Text style={styles.blocked} accessibilityRole="text">{v.blocked === 'ORDER_OVER' ? w.blockedOver : w.blockedOffline}</Text> : null}
      <View style={styles.compose}>
        <TextInput value={text} onChangeText={(x) => setText(x.slice(0, 1000))} placeholder={w.placeholder} accessibilityLabel={w.placeholder} multiline maxLength={1000} editable={Boolean(v?.canSend)} style={[styles.input, !v?.canSend && { opacity: 0.6 }]} placeholderTextColor={colors.ink3} />
        <Button label={w.send} onPress={() => void send()} loading={busy} disabled={!text.trim() || !v?.canSend} fullWidth={false} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  callBtn: { minHeight: 40, paddingHorizontal: space[3], borderRadius: 8, borderWidth: 1, borderColor: colors.em700, alignItems: 'center', justifyContent: 'center' },
  callText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.em700 },
  screen: { flex: 1, backgroundColor: colors.paper },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], paddingHorizontal: space[4], paddingTop: space[3] },
  peer: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  sub: { fontSize: t.sm, color: colors.ink3 },
  presence: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotOn: { backgroundColor: colors.g600 },
  dotOff: { backgroundColor: colors.line },
  presenceText: { fontSize: t.sm, fontWeight: '600', color: colors.ink3 },
  list: { flex: 1 },
  bubble: { maxWidth: '85%', borderRadius: radius.lg, paddingHorizontal: space[3], paddingVertical: space[2] },
  them: { alignSelf: 'flex-start', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  me: { alignSelf: 'flex-end', backgroundColor: colors.g700 },
  body: { fontSize: t.md, color: colors.ink },
  meText: { color: colors.white },
  meta: { marginTop: 2, fontSize: 12, color: colors.ink3 },
  meMeta: { color: 'rgba(255,255,255,0.8)' },
  ticks: { fontSize: 12, color: 'rgba(255,255,255,0.8)', fontWeight: '700' },
  ticksRead: { color: '#7dd3fc' },
  empty: { textAlign: 'center', fontSize: t.sm, color: colors.ink3 },
  older: { alignSelf: 'center', padding: space[2] },
  olderText: { color: colors.g700, fontWeight: '600' },
  err: { color: colors.danger, fontWeight: '600', paddingHorizontal: space[4] },
  blocked: { marginHorizontal: space[3], padding: space[2], borderRadius: radius.md, backgroundColor: colors.au100, color: colors.au800, fontSize: t.base },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2], padding: space[3], borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.card },
  input: { flex: 1, minHeight: 48, maxHeight: 120, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2], fontSize: t.md, color: colors.ink, backgroundColor: colors.card },
});
