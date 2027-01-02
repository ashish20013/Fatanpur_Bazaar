import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { SupportMessage, SupportThreadRow } from '@fb/shared-types';
import { useRoute } from '@react-navigation/native';
import { ChatLog } from '../../components/ChatLog';
import { api, errText } from '../../services/api';
import { onAlert } from '../../services/socket';
import { startCall } from '../../services/callBus';
import { useSettings } from '../../store/settings';
import { useAuth } from '../../store/auth';
import { AdminScreen, Btn, Card, Pill } from '../../components/admin/AdminKit';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

type Thread = SupportThreadRow & { messages: SupportMessage[]; hasMore: boolean; canSend: boolean; peerOnline: boolean; blocked: string | null };
const ROLE: Record<string, string> = { CUSTOMER: 'Customer', SELLER: 'Seller', DELIVERY_BOY: 'Rider', WORKER: 'Worker', DOCTOR: 'Doctor', GUEST: 'Not logged in' };
const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');

/** v2 P6a — customer care on the phone (same API as the website's Customer care hub). No phone numbers. */
export default function AdminSupportScreen(): React.JSX.Element {
  const { user } = useAuth();
  const { voiceCallOn } = useSettings();
  const [rows, setRows] = useState<SupportThreadRow[] | null>(null);
  const [open, setOpen] = useState<Thread | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [late, setLate] = useState(false);
  const wanted = (useRoute().params as { t?: number } | undefined)?.t;
  const loadList = useCallback(async () => {
    try {
      setRows(await api.get<SupportThreadRow[]>(`/admin/support/threads?status=${late ? 'LATE' : 'OPEN'}`));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [late]);
  const openThread = useCallback(async (id: number) => {
    try {
      setOpen(await api.get<Thread>(`/admin/support/threads/${id}`));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, []);
  useEffect(() => {
    if (wanted) void openThread(wanted); // from the alert
  }, [wanted, openThread]);
  useEffect(() => {
    void loadList();
    const off = onAlert('chat.message', (p) => {
      void loadList();
      setOpen((cur) => {
        if (!cur || Number(p.conversationId) !== cur.id) return cur;
        const m = p.message as SupportMessage;
        if (p.kind === 'SUPPORT' && m.side === 'USER') void api.post(`/chats/${cur.id}/ack`, { upTo: m.id, read: true }).catch(() => undefined);
        return cur.messages.some((x) => x.id === m.id) ? cur : { ...cur, messages: [...cur.messages, m] };
      });
    });
    const offR = onAlert('chat.receipt', (p) => {
      setOpen((cur) => (cur && Number(p.conversationId) === cur.id ? { ...cur, messages: cur.messages.map((m) => (m.mine && m.id <= Number(p.upTo) ? { ...m, delivered: true, read: m.read || p.state === 'read' } : m)) } : cur));
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void loadList();
    }, 20_000);
    return () => {
      off();
      offR();
      clearInterval(timer);
    };
  }, [loadList]);

  const send = async (): Promise<void> => {
    if (!open || !text.trim()) return;
    setBusy(true);
    try {
      const m = await api.post<SupportMessage>(`/admin/support/threads/${open.id}/messages`, { body: text.trim() });
      setOpen({ ...open, messages: open.messages.some((x) => x.id === m.id) ? open.messages : [...open.messages, m] });
      setText('');
      void loadList();
      if (open.escalated?.open) void openThread(open.id);
    } catch (e) {
      setErr(errText(e, true));
    } finally {
      setBusy(false);
    }
  };
  const update = async (b: { status?: 'OPEN' | 'CLOSED'; assignedTo?: number }): Promise<void> => {
    if (!open) return;
    try {
      const r = await api.patch<SupportThreadRow>(`/admin/support/threads/${open.id}`, b);
      setOpen({ ...open, ...r });
      void loadList();
    } catch (e) {
      setErr(errText(e, true));
    }
  };

  if (open) {
    return (
      <AdminScreen title={open.userName ?? `User #${open.userId}`} err={err} onRefresh={() => openThread(open.id)}>
        <Text style={styles.sub}>{open.peerOnline ? '● online' : 'offline'} · {ROLE[open.userRole] ?? open.userRole}{open.village ? ` · ${open.village}` : ''}{open.userId ? ` · user #${open.userId}` : ''}</Text>
        {open.escalated ? (
          <Text style={styles.esc}>
            {open.escalated.open ? `${open.escalated.role} ${open.escalated.who} has not answered since ${when(open.escalated.waitingSince)}.` : `Came here ${when(open.escalated.at)}: ${open.escalated.role.toLowerCase()} ${open.escalated.who} did not answer in time.`}
            {open.escalated.about ? ` About ${open.escalated.about}.` : ''}
            {open.kind === 'SUPPORT' ? '' : ' Both of them see what you write here.'}
          </Text>
        ) : null}
        {open.callAskedAt ? <Text style={styles.esc}>Asked to be called at {when(open.callAskedAt)}.{open.canCall ? ' Press Call.' : ' He is offline and has no app we can ring: write to him, and call when he is online.'}</Text> : null}
        {voiceCallOn && open.canCall && open.userId ? (
          <Pressable accessibilityRole="button" style={styles.callBtn} onPress={() => startCall({ userId: open.userId as number })}>
            <Text style={styles.callText}>Call</Text>
          </Pressable>
        ) : null}
        <View style={styles.row}>
          <Btn label="← All" tone="secondary" onPress={() => setOpen(null)} />
          {user && open.assignedTo !== user.id ? <Btn label="Take it" tone="secondary" onPress={() => void update({ assignedTo: user.id })} /> : null}
          <Btn label={open.status === 'OPEN' ? 'Close' : 'Reopen'} tone="secondary" onPress={() => void update({ status: open.status === 'OPEN' ? 'CLOSED' : 'OPEN' })} />
        </View>
        <View style={{ gap: space[2] }}>
          {/* owner 24 Dec: the customer on the right, customer care on the left — the same as he sees it */}
          <ChatLog
            messages={open.messages}
            lang="en"
            right={(m) => m.side === 'USER'}
            who={(m) => (m.side === 'STAFF' ? (m.senderName ?? 'Customer care') : m.side === 'PARTNER' ? (open.escalated?.who ?? 'Partner') : (open.userName ?? 'Customer'))}
            ticks={{ sent: 'Sent', delivered: 'Delivered', read: 'Read' }}
          />
        </View>
        {!open.canSend ? <Text style={styles.sub}>{open.blocked === 'POST_GONE' ? 'This land is no longer listed.' : open.blocked === 'ORDER_OVER' ? 'This order is over. Write to the customer in his own customer care chat.' : 'The customer is offline — he can be written to when he opens the app or website.'}</Text> : null}
        <TextInput value={text} onChangeText={(v) => setText(v.slice(0, 1000))} placeholder="Write a reply…" accessibilityLabel="Reply" multiline style={styles.input} placeholderTextColor={colors.ink3} />
        <Btn label="Send" busy={busy} disabled={!text.trim() || !open.canSend} onPress={() => void send()} />
      </AdminScreen>
    );
  }
  return (
    <AdminScreen title="Customer care" err={err} loading={rows === null} onRefresh={loadList}>
      <View style={[styles.row, { justifyContent: 'flex-start' }]}>
        <Btn label="Open" tone={late ? 'secondary' : 'primary'} onPress={() => setLate(false)} />
        <Btn label="No reply" tone={late ? 'primary' : 'secondary'} onPress={() => setLate(true)} />
      </View>
      {(rows ?? []).length ? (
        (rows ?? []).map((r) => (
          <Pressable key={r.id} accessibilityRole="button" onPress={() => void openThread(r.id)}>
            <Card>
              <View style={styles.row}>
                <Text style={styles.name}>{r.online ? '● ' : ''}{r.userName ?? `User #${r.userId}`}</Text>
                {r.callAskedAt ? <Pill text="Wants a call" tone="danger" /> : r.escalated?.open ? <Pill text="No reply" tone="danger" /> : r.unreadStaff > 0 ? <Pill text={`${r.unreadStaff} new`} tone="warn" /> : <Text style={styles.meta}>{when(r.lastMessageAt)}</Text>}
              </View>
              <Text style={styles.sub}>{ROLE[r.userRole] ?? r.userRole}{r.village ? ` · ${r.village}` : ''}{r.assignedName ? ` · ${r.assignedName}` : ''}</Text>
              {r.escalated && r.kind !== 'SUPPORT' ? <Text style={[styles.sub, { fontWeight: '700', color: colors.ink2 }]}>with {r.escalated.role.toLowerCase()} {r.escalated.who}{r.escalated.about ? ` · ${r.escalated.about}` : ''}</Text> : null}
              <Text style={styles.body} numberOfLines={1}>{r.lastSide === 'STAFF' ? 'You: ' : ''}{r.lastPreview}</Text>
            </Card>
          </Pressable>
        ))
      ) : (
        <Text style={styles.sub}>No open conversations.</Text>
      )}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  callBtn: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: space[4], marginTop: space[2], borderRadius: radius.md, backgroundColor: colors.em700, alignItems: 'center', justifyContent: 'center' },
  callText: { fontFamily: font.bodySemi, fontSize: 16, color: colors.white },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], flexWrap: 'wrap' },
  name: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  sub: { fontSize: t.sm, color: colors.ink3 },
  body: { fontSize: t.base, color: colors.ink },
  meta: { fontSize: 12, color: colors.ink3, marginTop: 2 },
  esc: { overflow: 'hidden', borderRadius: radius.md, backgroundColor: colors.au100, padding: space[2], fontSize: t.base, color: colors.ink },
  input: { minHeight: 56, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: space[3], fontSize: t.md, color: colors.ink, backgroundColor: colors.card },
});
