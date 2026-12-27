import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ChatView } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { getCareKey, setCareKey } from '../services/storage';
import { useLang, useT } from '../store/lang';
import { colors, radius, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { ChatLog, chatStyles } from './ChatLog';

type Reply = { chat: ChatView | null; key?: string };

/**
 * C232 (owner 27 Dec) — customer care without an account: a name, then the conversation. The server gives the key to it with
 * the first message. Without a login there is no live line, so it asks: every 5 s while people write, every 20 s when quiet.
 */
export function GuestChatView({ welcome, hours, initialText = '', onLogin }: { welcome?: string; hours?: string; initialText?: string; onLogin: () => void }): React.JSX.Element {
  const w = useT().support;
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const [v, setV] = useState<ChatView | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [text, setText] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const key = useRef<string | null>(null);
  const active = useRef(0);
  const count = useRef(0);
  const put = useCallback((c: ChatView | null) => {
    const n = c?.messages.length ?? 0;
    if (n !== count.current) active.current = Date.now();
    count.current = n;
    setV(c);
  }, []);
  const head = (): Record<string, string> => (key.current ? { 'X-Guest-Key': key.current } : {});
  const load = useCallback(async () => {
    try {
      put((await api.get<Reply>('/chats/guest', head())).chat);
    } catch {
      setV((x) => x ?? null);
    }
  }, [put]);
  useEffect(() => {
    void getCareKey().then((k) => {
      key.current = k;
      if (k) void load();
      else setV(null);
    });
    let tick = 0;
    const timer = setInterval(() => {
      tick++;
      const quiet = Date.now() - active.current > 120_000;
      if (AppState.currentState === 'active' && count.current && (!quiet || tick % 4 === 0)) void load();
    }, 5_000);
    return () => clearInterval(timer);
  }, [load]);

  const send = async (): Promise<void> => {
    if (busy || !text.trim()) return;
    if (!v && name.trim().length < 2) return setErr(w.nameFirst);
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<Reply>('/chats/guest', { name: name.trim(), body: text.trim() }, head());
      if (r.key) {
        key.current = r.key;
        await setCareKey(r.key);
      }
      put(r.chat);
      setText('');
    } catch (e) {
      setErr(errText(e) || w.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.head}>
        <Text style={styles.title}>{w.care}</Text>
        {hours ? <Text style={styles.sub}>{w.hours(hours)}</Text> : null}
      </View>
      <ScrollView ref={scroll} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[2], padding: space[3] }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        {welcome ? <Text style={chatStyles.welcome}>{welcome}</Text> : null}
        {v ? <ChatLog messages={v.messages} lang={lang} right={(m) => m.mine === true} ticks={w} /> : null}
      </ScrollView>
      {v && !v.peerOnline ? <Text style={chatStyles.note}>{w.careLater}</Text> : null}
      <Text style={chatStyles.note}>
        {w.guestHint}
      </Text>
      <Pressable accessibilityRole="button" onPress={onLogin} style={styles.login}>
        <Text style={styles.loginText}>{w.login}</Text>
      </Pressable>
      {err ? <Text style={chatStyles.err} accessibilityRole="alert">{err}</Text> : null}
      {v === null ? (
        <View style={styles.name}>
          <TextInput value={name} onChangeText={(x) => setName(x.slice(0, 60))} placeholder={w.yourName} accessibilityLabel={w.yourName} autoComplete="name" style={[chatStyles.input, { flex: 0 }]} placeholderTextColor={colors.ink3} />
        </View>
      ) : null}
      <View style={chatStyles.compose}>
        <TextInput value={text} onChangeText={(x) => setText(x.slice(0, 1000))} placeholder={w.placeholder} accessibilityLabel={w.placeholder} multiline maxLength={1000} style={chatStyles.input} placeholderTextColor={colors.ink3} />
        <Button label={w.send} onPress={() => void send()} loading={busy} disabled={!text.trim() || v === undefined} fullWidth={false} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  head: { paddingHorizontal: space[4], paddingTop: space[3] },
  title: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  sub: { fontSize: t.sm, color: colors.ink3 },
  login: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center', marginHorizontal: space[4], marginBottom: space[1], borderRadius: radius.md },
  loginText: { fontSize: t.base, fontWeight: '700', color: colors.em700 },
  name: { paddingHorizontal: space[3], paddingTop: space[2], backgroundColor: colors.card },
});
