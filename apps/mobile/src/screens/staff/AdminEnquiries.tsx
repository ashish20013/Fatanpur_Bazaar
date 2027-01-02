import React, { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Empty, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

interface Enquiry {
  id: number;
  name: string | null;
  village: string | null;
  message: string;
  status: 'NEW' | 'IN_PROGRESS' | 'DONE';
  staffNote: string | null;
  phone: string | null;
  product: { id: number; name: string; nameHi: string | null } | null;
  createdAt: string;
}

/** MASTER §6 — "पूछताछ करें" questions (P3b). Same API as the website's /admin/enquiries. */
export default function AdminEnquiriesScreen(): React.JSX.Element {
  const [rows, setRows] = useState<Enquiry[] | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setRows(await api.get<Enquiry[]>('/admin/enquiries?perPage=100'));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const save = (id: number, body: Record<string, unknown>): void => void run(`e${id}`, () => api.patch(`/admin/enquiries/${id}`, body), 'Saved', () => void load());

  return (
    <AdminScreen title="Enquiries" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <Text style={styles.help}>Customers&apos; questions on products that cannot be bought right now. The number comes from their login.</Text>
      {rows && rows.length === 0 ? <Empty text="No enquiries" /> : null}
      {(rows ?? []).map((r) => (
        <Row key={r.id} r={r} busy={busy === `e${r.id}`} save={(b) => save(r.id, b)} />
      ))}
    </AdminScreen>
  );
}

function Row({ r, busy, save }: { r: Enquiry; busy: boolean; save: (b: Record<string, unknown>) => void }): React.JSX.Element {
  const [note, setNote] = useState(r.staffNote ?? '');
  return (
    <Card>
      <View style={styles.head}>
        <Pill text={r.status === 'NEW' ? 'New' : r.status === 'DONE' ? 'Done' : 'In progress'} tone={r.status === 'NEW' ? 'warn' : 'ok'} />
        <Text style={styles.bold}>{r.name ?? '—'}{r.village ? ` · ${r.village}` : ''}</Text>
      </View>
      {r.product ? <Text style={styles.bold}>{r.product.nameHi ?? r.product.name}</Text> : null}
      <Text style={styles.msg}>{r.message}</Text>
      {r.phone ? <Text style={styles.link} onPress={() => void Linking.openURL(`tel:${r.phone}`)}>{r.phone}</Text> : null}
      <Field label="Staff note"><TextField value={note} onChangeText={setNote} /></Field>
      <View style={styles.row}>
        {r.status !== 'IN_PROGRESS' ? <Btn label="In progress" tone="secondary" busy={busy} onPress={() => save({ status: 'IN_PROGRESS', staffNote: note || null })} /> : null}
        {r.status !== 'DONE' ? <Btn label="Done" busy={busy} onPress={() => save({ status: 'DONE', staffNote: note || null })} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: t.sm, color: colors.ink3, marginBottom: space[3] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  bold: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  msg: { fontSize: t.md, color: colors.ink, marginVertical: space[2] },
  link: { fontSize: t.md, color: colors.em700, textDecorationLine: 'underline', minHeight: 44, textAlignVertical: 'center' },
  row: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
});
