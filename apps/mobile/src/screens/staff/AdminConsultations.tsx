import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Chips, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { colors, type as t } from '../../theme/tokens';

type C = { number: string; status: string; date: string; start: string; doctorName: string; patientName: string; fee: string; share: string; payMethod: string; amountPaid: string; refunded: string; cancelReason: string | null; overdue: boolean };
const STATUSES = ['CONFIRMED', 'PENDING_PAYMENT', 'COMPLETED', 'CANCELLED', 'EXPIRED'] as const;
type S = (typeof STATUSES)[number];

/** v2 P9d-2 (C158) — doctors.verify: consultations (no problem text); cancel with the whole fee back to the patient. */
export default function AdminConsultationsScreen(): React.JSX.Element {
  const [status, setStatus] = useState<S>('CONFIRMED');
  const [rows, setRows] = useState<C[] | null>(null);
  const [why, setWhy] = useState<Record<string, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setRows((await api.get<{ items: C[] }>(`/admin/consultations?status=${status}`)).items);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [status, setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <AdminScreen title="Doctor consultations" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <Chips<S> value={status} onChange={setStatus} options={STATUSES.map((s) => ({ key: s, label: s }))} />
      {rows && rows.length === 0 ? <Empty text="No consultations here." /> : null}
      {rows?.map((c) => (
        <Card key={c.number}>
          <Row label="Number" value={c.number} strong />
          <Row label="When" value={`${c.date} ${c.start}`} />
          <Row label="Doctor ← patient" value={`${c.doctorName} ← ${c.patientName}`} />
          <Row label="Money" value={`₹${c.fee} · doctor ₹${c.share} · paid ₹${c.amountPaid} (${c.payMethod})${Number(c.refunded) > 0 ? ` · refunded ₹${c.refunded}` : ''}`} />
          {c.overdue ? <Pill text="Overdue — not finished" tone="danger" /> : null}
          {c.cancelReason ? <Text style={styles.small}>{c.cancelReason}</Text> : null}
          {c.status === 'CONFIRMED' || c.status === 'PENDING_PAYMENT' ? (
            <>
              <Field label="Reason (the patient gets the whole fee back to the wallet)">
                <TextField label="Reason" value={why[c.number] ?? ''} onChangeText={(v) => setWhy((w) => ({ ...w, [c.number]: v }))} />
              </Field>
              <Btn label="Cancel & refund" tone="danger" busy={busy === c.number} disabled={(why[c.number] ?? '').trim().length < 3} onPress={() => void run(c.number, () => api.post(`/admin/consultations/${c.number}/cancel`, { reason: why[c.number] }), 'Cancelled — refund sent to the patient’s wallet', () => void load())} />
            </>
          ) : null}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({ small: { fontSize: t.sm, color: colors.ink3 } });
