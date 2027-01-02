import React, { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Empty, Row, TextField } from '../../components/admin/AdminKit';
import { colors, type as t } from '../../theme/tokens';

type Sos = { id: number; rideNumber: string; rideStatus: string; role: 'CUSTOMER' | 'RIDER'; name: string | null; note: string | null; at: string; point: { lat: string; lng: string } | null; riderLast: { lat: string; lng: string; at: string | null } | null };
const geo = (p: { lat: string; lng: string }): string => `geo:${p.lat},${p.lng}?q=${p.lat},${p.lng}`;

/** v2 P10c (C164) — open ride SOS (customer care / rides.verify), same as the website; refreshes every 20 s. */
export default function AdminRideSosScreen(): React.JSX.Element {
  const [rows, setRows] = useState<Sos[] | null>(null);
  const [note, setNote] = useState<Record<number, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setRows(await api.get<Sos[]>('/admin/ride-sos?open=1'));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
    const i = setInterval(() => void load(), 20_000);
    return () => clearInterval(i);
  }, [load]);

  return (
    <AdminScreen title="Ride SOS" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      {rows && rows.length === 0 ? <Empty text="No open SOS." /> : null}
      {rows?.map((x) => (
        <Card key={x.id}>
          <Text style={styles.alarm}>
            {x.rideNumber} · {x.role === 'CUSTOMER' ? 'Customer' : 'Rider'} {x.name ?? ''}
          </Text>
          <Row label="Ride now" value={x.rideStatus} />
          <Row label="When" value={new Date(x.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} />
          {x.note ? <Text style={styles.body}>“{x.note}”</Text> : null}
          {x.point ? <Btn label="Where SOS was pressed" tone="secondary" onPress={() => void Linking.openURL(geo(x.point!)).catch(() => undefined)} /> : <Text style={styles.muted}>Phone gave no position</Text>}
          {x.riderLast ? <Btn label="Rider’s last position" tone="secondary" onPress={() => void Linking.openURL(geo(x.riderLast!)).catch(() => undefined)} /> : null}
          <Text style={styles.muted}>Reach them through customer care chat / in-app call. If life is in danger, call 112.</Text>
          <TextField label="What was done" value={note[x.id] ?? ''} onChangeText={(v) => setNote({ ...note, [x.id]: v })} />
          <Btn label="Mark handled" disabled={(note[x.id] ?? '').trim().length < 3} busy={busy === String(x.id)} onPress={() => void run(String(x.id), () => api.post(`/admin/ride-sos/${x.id}/handle`, { note: (note[x.id] ?? '').trim() }), 'Marked handled', () => void load())} />
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  alarm: { fontSize: t.body, fontWeight: '700', color: colors.danger },
  body: { fontSize: t.body, color: colors.ink },
  muted: { fontSize: t.sm, color: colors.ink2 },
});
