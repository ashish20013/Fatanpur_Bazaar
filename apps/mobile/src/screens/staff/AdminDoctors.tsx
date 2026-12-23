import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

type Doc = { id: number; name: string; qualification: string; speciality: string; regNo: string; council: string; fee: string; available: boolean; listed: boolean; accountActive: boolean };
type Hist = { oldFee: string | null; newFee: string; byRole: string; byName: string | null; reason: string | null; at: string };

/** v2 P9d-1 (C157) — doctors.verify: every doctor; change fee / listing with a reason (doctor is told); fee history. */
export default function AdminDoctorsScreen(): React.JSX.Element {
  const [rows, setRows] = useState<Doc[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [fee, setFee] = useState('');
  const [reason, setReason] = useState('');
  const [hist, setHist] = useState<Hist[]>([]);
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      setRows(await api.get<Doc[]>('/admin/doctors'));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);

  const openRow = async (d: Doc): Promise<void> => {
    setOpen(d.id);
    setFee(String(Math.round(Number(d.fee))));
    setReason('');
    try {
      setHist(await api.get<Hist[]>(`/admin/doctors/${d.id}/fee-history`));
    } catch {
      setHist([]);
    }
  };
  const save = (d: Doc, body: Record<string, unknown>, msg: string): void => {
    void run(String(d.id), () => api.put<{ history: Hist[] }>(`/admin/doctors/${d.id}`, { ...body, reason: reason.trim() }), msg, (r) => {
      setHist(r.history);
      void load();
    });
  };

  return (
    <AdminScreen title="Doctors" err={err} ok={ok} loading={rows === null}>
      {rows && rows.length === 0 ? <Empty text="No doctors yet. They join from a category marked “Doctor consultation”." /> : null}
      {rows?.map((d) => (
        <Card key={d.id}>
          <Row label="Doctor" value={d.name} strong />
          <Row label="Degree" value={`${d.qualification} · ${d.speciality}`} />
          <Row label="Registration" value={`${d.council} · ${d.regNo}`} />
          <Row label="Fee" value={`₹${d.fee}`} />
          <Row label="Patients see" value={<Pill text={d.listed ? 'Shown' : 'Hidden'} tone={d.listed ? 'ok' : 'warn'} />} />
          {!d.accountActive ? <Text style={styles.warn}>Account not active</Text> : null}
          {open === d.id ? (
            <View style={{ gap: space[2] }}>
              <Field label="Fee (₹)">
                <TextField label="Fee (₹)" value={fee} onChangeText={(v) => setFee(v.replace(/\D/g, '').slice(0, 5))} keyboardType="number-pad" />
              </Field>
              <Field label="Reason (required — the doctor sees it)">
                <TextField label="Reason" value={reason} onChangeText={setReason} />
              </Field>
              <Btn label="Change fee" busy={busy === String(d.id)} disabled={reason.trim().length < 3 || !fee} onPress={() => save(d, { fee: Number(fee) }, 'Fee changed — the doctor is told')} />
              <Btn label={d.listed ? 'Hide from patients' : 'Show to patients'} tone="secondary" disabled={reason.trim().length < 3} onPress={() => save(d, { listed: !d.listed }, 'Saved')} />
              <Text style={styles.h}>Fee history</Text>
              {hist.map((h, i) => (
                <Text key={i} style={styles.hist}>
                  {h.oldFee === null ? '' : `₹${h.oldFee} → `}₹{h.newFee} · {h.byRole === 'DOCTOR' ? 'by the doctor' : `by ${h.byName ?? h.byRole}`}
                  {h.reason ? ` · ${h.reason}` : ''}
                </Text>
              ))}
            </View>
          ) : (
            <Btn label="Edit fee / listing" tone="secondary" onPress={() => void openRow(d)} />
          )}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  warn: { fontSize: t.sm, color: colors.danger },
  h: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  hist: { fontSize: t.sm, color: colors.ink2 },
});
