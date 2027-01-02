import React, { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ListPhotoView } from '@fb/shared-types';
import { CONFIG } from '../../config';
import { accessTokenValue, api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Pill } from '../../components/admin/AdminKit';
import { type as t, colors, radius, space } from '../../theme/tokens';

const TABS = { NEW: 'Waiting', READY: 'Answered', CLOSED: 'Closed' } as const;

/** v2 P11e (C170) — customer care write down what a customer's list photo says (same API as /admin/list-photos). */
export default function AdminListPhotosScreen(): React.JSX.Element {
  const [status, setStatus] = useState<keyof typeof TABS>('NEW');
  const [rows, setRows] = useState<ListPhotoView[] | null>(null);
  const [text, setText] = useState<Record<number, string>>({});
  const [shown, setShown] = useState<Record<number, boolean>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setRows(await api.get<ListPhotoView[]>(`/admin/list-photos?status=${status}`));
    } catch (e) {
      setErr(errText(e));
      setRows([]);
    }
  }, [status, setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const src = (u: string): string => `${CONFIG.apiUrl}${u.replace(/^\/v1/, '')}`;
  return (
    <AdminScreen title="List photos" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <View style={styles.row}>
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
          <Btn key={k} label={TABS[k]} tone={status === k ? 'primary' : 'secondary'} onPress={() => setStatus(k)} />
        ))}
      </View>
      {rows?.length === 0 ? <Text style={styles.help}>Nothing here.</Text> : null}
      {(rows ?? []).map((p) => (
        <Card key={p.id}>
          <View style={styles.row}>
            <Text style={[styles.h, { flex: 1 }]}>
              #{p.id} · {p.userName ?? 'Customer'}
            </Text>
            {p.bulk ? <Pill text="big order" tone="info" /> : null}
          </View>
          <Text style={styles.help}>{new Date(p.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</Text>
          {!p.photoUrl ? (
            <Text style={styles.help}>Photo deleted.</Text>
          ) : shown[p.id] ? (
            <Image accessibilityLabel={`List photo ${p.id}`} source={{ uri: src(p.photoUrl), headers: { Authorization: `Bearer ${accessTokenValue() ?? ''}` } }} style={styles.photo} resizeMode="contain" />
          ) : (
            <Btn label="Show photo (recorded)" tone="secondary" onPress={() => setShown((s) => ({ ...s, [p.id]: true }))} />
          )}
          {p.status === 'NEW' ? (
            <View style={{ gap: space[2] }}>
              <Text style={styles.body}>What the list says — one item per line</Text>
              <TextInput accessibilityLabel={`List ${p.id}`} multiline maxLength={1000} value={text[p.id] ?? ''} onChangeText={(v) => setText((x) => ({ ...x, [p.id]: v }))} placeholder={'आलू 2 किलो\nप्याज 1 किलो'} placeholderTextColor={colors.ink3} style={styles.input} textAlignVertical="top" />
              <Btn label="Send to customer" disabled={(text[p.id] ?? '').trim().length < 2} busy={busy === `r${p.id}`} onPress={() => void run(`r${p.id}`, () => api.post(`/admin/list-photos/${p.id}/reply`, { text: text[p.id] }), 'Sent to the customer', () => void load())} />
              <Btn label="Not readable" tone="secondary" busy={busy === `x${p.id}`} onPress={() => void run(`x${p.id}`, () => api.post(`/admin/list-photos/${p.id}/close`, { reason: 'फ़ोटो साफ़ नहीं है — रोशनी में दोबारा खींचकर भेजें' }), 'Closed', () => void load())} />
            </View>
          ) : (
            <Text style={styles.body}>{p.text ?? p.reason ?? '—'}</Text>
          )}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  h: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  input: { minHeight: 160, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, padding: space[3], fontSize: t.md, color: colors.ink, backgroundColor: colors.card },
  photo: { width: '100%', height: 420, backgroundColor: colors.paper2, borderRadius: radius.md },
});
