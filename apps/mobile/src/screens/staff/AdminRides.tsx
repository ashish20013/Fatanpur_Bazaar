import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Chips, Empty, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { colors, radius, space, type as t } from '../../theme/tokens';

type Ride = { rideNumber: string; status: string; kind: string; pickupLabel: string; dropLabel: string; distanceM: number; distanceKind: string; fare: string; riderShare: string; payMethod: string; refunded: string; customerName: string | null; riderName: string | null; escalated: boolean; cancelReason: string | null };
type F = 'ALL' | 'SEARCHING' | 'ACCEPTED' | 'STARTED' | 'COMPLETED' | 'CANCELLED';
const FILTERS: readonly { key: F; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'SEARCHING', label: 'Waiting' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'STARTED', label: 'On the way' },
  { key: 'COMPLETED', label: 'Done' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

/** v2 P10b (C163) — rides.verify: every ride; a waiting one → give it to a ready rider, or cancel with a full refund (same as the website). */
export default function AdminRidesScreen(): React.JSX.Element {
  const [rows, setRows] = useState<Ride[] | null>(null);
  const [filter, setFilter] = useState<F>('ALL');
  const [open, setOpen] = useState<string | null>(null);
  const [riders, setRiders] = useState<{ riderId: number; name: string | null; onDuty: boolean }[]>([]);
  const [reason, setReason] = useState('');
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      setRows((await api.get<{ items: Ride[] }>(`/admin/rides${filter === 'ALL' ? '' : `?status=${filter}`}`)).items);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [filter, setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const openRow = async (no: string): Promise<void> => {
    setOpen(no);
    setReason('');
    setRiders(await api.get<{ riderId: number; name: string | null; onDuty: boolean }[]>(`/admin/rides/${no}/riders`).catch(() => []));
  };

  return (
    <AdminScreen title="Rides" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <Chips options={FILTERS} value={filter} onChange={setFilter} />
      {rows && rows.length === 0 ? <Empty text="No rides here." /> : null}
      {rows?.map((x) => (
        <Card key={x.rideNumber}>
          <Row label={x.rideNumber} value={<Pill text={x.escalated && x.status === 'SEARCHING' ? 'No rider — escalated' : x.status} tone={x.escalated && x.status === 'SEARCHING' ? 'danger' : x.status === 'COMPLETED' ? 'ok' : 'muted'} />} strong />
          <Row label={x.kind} value={`${(x.distanceM / 1000).toFixed(1)} km${x.distanceKind === 'STRAIGHT' ? ' (straight-line estimate)' : ''} · ₹${x.fare} · rider ₹${x.riderShare}`} />
          <Text style={styles.muted}>
            {x.pickupLabel} → {x.dropLabel}
          </Text>
          <Text style={styles.muted}>
            Customer: {x.customerName ?? '—'} · Rider: {x.riderName ?? '—'}
          </Text>
          {Number(x.refunded) > 0 ? <Text style={styles.muted}>Refunded ₹{x.refunded}</Text> : null}
          {x.cancelReason ? <Text style={styles.muted}>Reason: {x.cancelReason}</Text> : null}
          {!['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(x.status) ? (
            open === x.rideNumber ? (
              <View style={{ gap: space[2] }}>
                {x.status === 'SEARCHING' ? (
                  riders.length ? (
                    riders.map((r) => (
                      <Pressable key={r.riderId} accessibilityRole="button" style={styles.rider} onPress={() => void run(`a${r.riderId}`, () => api.post(`/admin/rides/${x.rideNumber}/assign`, { riderId: r.riderId }), `${x.rideNumber} given to ${r.name ?? 'the rider'}`, () => void load())}>
                        <Text style={styles.riderText}>Give to {r.name ?? `#${r.riderId}`}{r.onDuty ? '' : ' (off duty — call first)'}</Text>
                      </Pressable>
                    ))
                  ) : (
                    <Text style={styles.muted}>No rider with a ready vehicle.</Text>
                  )
                ) : null}
                {x.status === 'SEARCHING' ? <Btn label="All riders busy — full refund" tone="danger" busy={busy === 'b'} onPress={() => void run('b', () => api.post(`/admin/rides/${x.rideNumber}/cancel`, { reason: 'अभी सभी राइडर व्यस्त हैं' }), `${x.rideNumber} closed — full refund`, () => void load())} /> : null}
                <TextField label="Reason to cancel (customer sees it)" value={reason} onChangeText={setReason} />
                <Btn label="Cancel + full refund" tone="danger" disabled={reason.trim().length < 3} busy={busy === 'c'} onPress={() => void run('c', () => api.post(`/admin/rides/${x.rideNumber}/cancel`, { reason: reason.trim() }), `${x.rideNumber} cancelled — full refund`, () => void load())} />
              </View>
            ) : (
              <Btn label="Assign / cancel" tone="secondary" onPress={() => void openRow(x.rideNumber)} />
            )
          ) : null}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: t.sm, color: colors.ink2 },
  rider: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], borderWidth: 1, borderColor: colors.g600, borderRadius: radius.md },
  riderText: { fontSize: t.body, color: colors.g800 },
});
