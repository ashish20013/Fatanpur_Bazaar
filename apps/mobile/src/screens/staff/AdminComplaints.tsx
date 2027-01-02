import React, { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { ComplaintView } from '@fb/shared-types';
import { CONFIG } from '../../config';
import { accessTokenValue, api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { type as t, colors, radius, space } from '../../theme/tokens';

const REASON: Record<ComplaintView['reason'], string> = { DAMAGED: 'Broken / spoiled', WRONG_ITEM: 'Wrong item', MISSING: 'Missing', QUALITY: 'Poor quality', OTHER: 'Other' };
const FILTERS = ['OPEN', 'REFUNDED', 'REJECTED'] as const;

/** v2 P8a — customer care's complaint queue on the phone (same API as /admin/complaints). */
export default function AdminComplaintsScreen(): React.JSX.Element {
  const [status, setStatus] = useState<(typeof FILTERS)[number]>('OPEN');
  const [rows, setRows] = useState<ComplaintView[] | null>(null);
  const [amt, setAmt] = useState<Record<number, string>>({});
  const [note, setNote] = useState<Record<number, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setRows(await api.get<ComplaintView[]>(`/admin/complaints?status=${status}`));
    } catch (e) {
      setErr(errText(e));
      setRows([]);
    }
  }, [status, setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const photo = (u: string): string => `${CONFIG.apiUrl}${u.replace(/^\/v1/, '')}`;
  return (
    <AdminScreen title="Complaints" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <View style={styles.row}>
        {FILTERS.map((f) => (
          <Btn key={f} label={f.charAt(0) + f.slice(1).toLowerCase()} tone={status === f ? 'primary' : 'secondary'} onPress={() => setStatus(f)} />
        ))}
      </View>
      {(rows ?? []).length === 0 ? <Text style={styles.help}>No complaints here.</Text> : null}
      {(rows ?? []).map((c) => (
        <Card key={c.id}>
          <View style={styles.row}>
            <Text style={[styles.h, { flex: 1 }]}>{c.orderNumber}</Text>
            <Pill text={`₹${c.claimedAmount}`} tone="info" />
            {c.flagged ? <Pill text="many" tone="warn" /> : null}
          </View>
          <Text style={styles.body}>
            {REASON[c.reason]} · {c.customerName ?? '—'} · {c.monthCount ?? 0} in 30 days
          </Text>
          <Text style={styles.body}>{c.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</Text>
          {c.note ? <Text style={styles.help}>{c.note}</Text> : null}
          <Image accessibilityLabel={`Photo ${c.orderNumber}`} source={{ uri: photo(c.photoUrl), headers: { Authorization: `Bearer ${accessTokenValue() ?? ''}` } }} style={styles.photo} resizeMode="contain" />
          {c.status === 'OPEN' ? (
            <View style={{ gap: space[2] }}>
              <Field label={`Refund ₹ (max ${c.claimedAmount})`}>
                <TextField label="Refund" value={amt[c.id] ?? ''} keyboardType="decimal-pad" placeholder={c.claimedAmount} onChangeText={(v) => setAmt((a) => ({ ...a, [c.id]: v }))} />
              </Field>
              <Field label="Note (required to reject — the customer sees it)">
                <TextField label="Note" value={note[c.id] ?? ''} onChangeText={(v) => setNote((n) => ({ ...n, [c.id]: v }))} />
              </Field>
              <Btn label="Refund to wallet" busy={busy === `r${c.id}`} onPress={() => void run(`r${c.id}`, () => api.post(`/admin/complaints/${c.id}/resolve`, { action: 'REFUND', amount: amt[c.id] || undefined, note: note[c.id]?.trim() || undefined }), 'Refunded to the wallet', () => void load())} />
              <Btn label="Reject" tone="secondary" disabled={(note[c.id] ?? '').trim().length < 3} busy={busy === `x${c.id}`} onPress={() => void run(`x${c.id}`, () => api.post(`/admin/complaints/${c.id}/resolve`, { action: 'REJECT', note: note[c.id]?.trim() }), 'Rejected', () => void load())} />
            </View>
          ) : (
            <Text style={styles.body}>
              {c.status === 'REFUNDED' ? `Refunded ₹${c.refundAmount}` : 'Rejected'}
              {c.resolutionNote ? ` — ${c.resolutionNote}` : ''}
            </Text>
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
  photo: { width: '100%', height: 220, backgroundColor: colors.paper2, borderRadius: radius.md },
});
