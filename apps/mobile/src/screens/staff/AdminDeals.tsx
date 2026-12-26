import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import type { DealStatus } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { dealWhen } from '../../components/deals';
import { colors, type as t } from '../../theme/tokens';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Chips, Empty, Pill, Row, TextField } from '../../components/admin/AdminKit';

type Deal = { dealNumber: string; status: DealStatus; vehicleKind: string | null; vehicleNo: string | null; customerName: string | null; providerName: string | null; pickupLabel: string | null; dropLabel: string | null; startsAt: string | null; price: string | null; providerShare: string; refunded: string; cancelReason: string | null; late: boolean };
const FILTERS = (['ALL', 'TALK', 'AGREED', 'PAID', 'STARTED', 'DONE', 'CANCELLED'] as const).map((key) => ({ key, label: key === 'ALL' ? 'All' : key }));

/** v2 P14d (C192) — bookings for later (rides.verify), same as the website /admin/deals. */
export default function AdminDealsScreen(): React.JSX.Element {
  const [rows, setRows] = useState<Deal[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('ALL');
  const [reason, setReason] = useState<Record<string, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setRows((await api.get<{ items: Deal[] }>(`/admin/deals${filter === 'ALL' ? '' : `?status=${filter}`}`)).items);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [filter, setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <AdminScreen title="Bookings for later" err={err} ok={ok} loading={rows === null}>
      <Chips options={FILTERS} value={filter} onChange={setFilter} />
      {rows && rows.length === 0 ? <Empty text="No bookings here." /> : null}
      {rows?.map((x) => (
        <Card key={x.dealNumber}>
          <Row label={x.dealNumber} value={<Pill text={x.late ? 'Time passed — not started' : x.status} tone={x.late ? 'danger' : x.status === 'DONE' ? 'ok' : 'muted'} />} strong />
          <Row label={`${x.vehicleKind ?? ''} ${x.vehicleNo ?? ''}`} value={x.price ? `₹${x.price} · rider ₹${x.providerShare}` : 'no price yet'} />
          {x.startsAt ? <Text style={styles.muted}>{dealWhen(x.startsAt, 'en')}</Text> : null}
          {x.pickupLabel ? <Text style={styles.muted}>{x.pickupLabel} → {x.dropLabel}</Text> : null}
          <Text style={styles.muted}>Customer: {x.customerName ?? '—'} · Rider: {x.providerName ?? '—'}</Text>
          {x.cancelReason ? <Text style={styles.muted}>Reason: {x.cancelReason}</Text> : null}
          {!['DONE', 'CANCELLED'].includes(x.status) ? (
            <>
              <TextField label="Reason to cancel (both see it)" value={reason[x.dealNumber] ?? ''} onChangeText={(v) => setReason({ ...reason, [x.dealNumber]: v })} />
              <Btn label="Cancel + full refund" tone="danger" disabled={(reason[x.dealNumber] ?? '').trim().length < 3} busy={busy === x.dealNumber} onPress={() => void run(x.dealNumber, () => api.post(`/admin/deals/${x.dealNumber}/cancel`, { reason: reason[x.dealNumber]!.trim() }), `${x.dealNumber} cancelled — full refund`, () => void load())} />
            </>
          ) : null}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({ muted: { fontSize: t.sm, color: colors.ink2 } });
