import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { talkOpenPath, talkWords, type TalkCan, type TalkWhat } from '@fb/shared-types';
import { api, errText } from '../services/api';
import { startCall } from '../services/callBus';
import { useSettings } from '../store/settings';
import { colors, space, type as t } from '../theme/tokens';
import { Button } from './Button';

/**
 * C301 — chat and call with the other person of an order, a ride, a booking. The server says which of the two buttons
 * there is (the owner's rules), so a change in the panel needs no new app.
 */
export function TalkButtons({ lang, what, refNo, label, onChat, callOnly = false }: { lang: 'hi' | 'en'; what: TalkWhat; refNo: string; label?: string; onChat: (id: number) => void; /** the chat has its own button on this page */ callOnly?: boolean }): React.JSX.Element | null {
  const w = talkWords[lang];
  const { supportChatOn } = useSettings();
  const [can, setCan] = useState<TalkCan>({ chat: false, call: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    if (supportChatOn) void api.get<TalkCan>(`/chats/can/${what}/${refNo}`).then((c) => !gone && setCan(c), () => undefined);
    return () => {
      gone = true;
    };
  }, [what, refNo, supportChatOn]);
  const open = async (then: (id: number) => void): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      then((await api.post<{ id: number }>(talkOpenPath(what, refNo), {})).id);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };
  const chat = can.chat && !callOnly;
  if (!chat && !can.call) return null;
  return (
    <View style={{ gap: space[1] }}>
      <View style={styles.row}>
        {chat ? (
          <View style={styles.cell}>
            <Button label={label ?? w.chatBtn} variant="secondary" disabled={busy} onPress={() => void open(onChat)} />
          </View>
        ) : null}
        {can.call ? (
          <View style={chat ? styles.call : styles.cell}>
            <Button label={w.callBtn} variant="secondary" disabled={busy} onPress={() => void open((id) => startCall({ conversationId: id }))} />
          </View>
        ) : null}
      </View>
      {err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  cell: { flexGrow: 1, flexBasis: 170 },
  call: { flexGrow: 1, flexBasis: 110 },
  err: { fontSize: t.body, color: colors.danger },
});
