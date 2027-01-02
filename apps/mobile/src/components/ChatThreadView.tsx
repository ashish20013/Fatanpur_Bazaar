import { talkWords } from '@fb/shared-types';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ChatView, SupportMessage } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { onAlert } from '../services/socket';
import { Button } from './Button';
import { ChatLog, chatStyles } from './ChatLog';
import { useLang } from '../store/lang';
import { startCall } from '../services/callBus';
import { colors, font, radius, space, type as t } from '../theme/tokens';

export type ChatWords = {
  callMe: string;
  callAsked: string;
  call: string;
  title: string;
  care: string;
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
  blockedGone: string;
  blockedOver: string;
  sent: string;
  delivered: string;
  read: string;
  careLater: string;
  peerLater: string;
  order: (n: string) => string;
};

/**
 * v2 P6a-2 — one conversation (customer care, shop ↔ customer, rider ↔ customer). `source` = the API path of the
 * ChatView. Online dot, read ticks, blocked reasons; live over the socket + 15 s polling. No phone numbers.
 */
export function ChatThreadView({ w, source, welcome, hours, initialText = '', boxed = false }: { w: ChatWords; source: string; welcome?: string; hours?: string; initialText?: string; boxed?: boolean }): React.JSX.Element {
  const { lang } = useLang();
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

  const askCall = async (): Promise<void> => {
    try {
      setV(await api.post<ChatView>('/chats/support/call-me', {}));
    } catch (e) {
      setErr(errText(e) || w.failed);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          {/* the box carries the name itself */}
          {boxed ? null : <Text style={styles.peer}>{v?.peerName ?? w.title}</Text>}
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
            {v.callMe === 'ASK' ? (
              <Pressable accessibilityRole="button" style={styles.callBtn} onPress={() => void askCall()}>
                <Text style={styles.callText}>{w.callMe}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
      <ScrollView ref={scroll} style={styles.list} contentContainerStyle={{ gap: space[2], padding: space[3] }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        {v?.hasMore ? (
          <Pressable onPress={() => void older()} accessibilityRole="button" style={styles.older}><Text style={styles.olderText}>{w.older}</Text></Pressable>
        ) : null}
        {welcome ? <Text style={chatStyles.welcome}>{welcome}</Text> : null}
        {v?.canSend && !v.messages.length ? <Text style={styles.empty}>{w.empty}</Text> : null}
        {v ? <ChatLog messages={v.messages} lang={lang === 'en' ? 'en' : 'hi'} right={(m) => m.mine === true} who={(m) => (m.side === 'STAFF' && v.kind !== 'SUPPORT' ? w.care : null)} ticks={w} /> : null}
      </ScrollView>
      {v?.canSend && !v.peerOnline ? <Text style={chatStyles.note}>{v.kind === 'SUPPORT' ? w.careLater : w.peerLater}</Text> : null}
      {v?.watched ? <Text style={chatStyles.note}>{talkWords[lang === 'en' ? 'en' : 'hi'].watched}</Text> : null}
      {v?.callMe === 'ASKED' ? <Text style={chatStyles.note} accessibilityRole="alert">{w.callAsked}</Text> : null}
      {err ? <Text style={chatStyles.err} accessibilityRole="alert">{err}</Text> : null}
      {v && !v.canSend ? <Text style={styles.blocked} accessibilityRole="text">{v.blocked === 'OFF' ? talkWords[lang === 'en' ? 'en' : 'hi'].blockedOff : v.blocked === 'THEY_START' ? talkWords[lang === 'en' ? 'en' : 'hi'].blockedStart : v.blocked === 'POST_GONE' ? w.blockedGone : v.blocked === 'ORDER_OVER' ? w.blockedOver : w.blockedOffline}</Text> : null}
      <View style={chatStyles.compose}>
        <TextInput value={text} onChangeText={(x) => setText(x.slice(0, 1000))} placeholder={w.placeholder} accessibilityLabel={w.placeholder} multiline maxLength={1000} editable={Boolean(v?.canSend)} style={[chatStyles.input, !v?.canSend && { opacity: 0.6 }]} placeholderTextColor={colors.ink3} />
        <Button label={w.send} onPress={() => void send()} loading={busy} disabled={!text.trim() || !v?.canSend} fullWidth={false} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  callBtn: { minHeight: 40, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.em700, alignItems: 'center', justifyContent: 'center' },
  callText: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.em700 },
  screen: { flex: 1, backgroundColor: colors.paper },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], paddingHorizontal: space[4], paddingTop: space[3] },
  peer: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  sub: { fontSize: t.sm, color: colors.ink3 },
  presence: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 10, height: 10, borderRadius: radius.sm },
  dotOn: { backgroundColor: colors.g600 },
  dotOff: { backgroundColor: colors.line },
  presenceText: { fontSize: t.sm, fontWeight: '600', color: colors.ink3 },
  list: { flex: 1 },
  empty: { textAlign: 'center', fontSize: t.sm, color: colors.ink3 },
  older: { alignSelf: 'center', padding: space[2] },
  olderText: { color: colors.g700, fontWeight: '600' },
  blocked: { marginHorizontal: space[3], padding: space[2], borderRadius: radius.md, backgroundColor: colors.au100, color: colors.au800, fontSize: t.base },
});
