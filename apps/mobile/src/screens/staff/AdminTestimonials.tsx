import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Empty, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

interface Row {
  id: number;
  name: string;
  village: string | null;
  textHi: string;
  textEn: string | null;
  rating: number | null;
  isActive: boolean;
  sortOrder: number;
}
type Draft = { name: string; village: string; textHi: string; textEn: string; rating: string; sortOrder: string };
const empty: Draft = { name: '', village: '', textHi: '', textEn: '', rating: '', sortOrder: '0' };
const toBody = (d: Draft): Record<string, unknown> => ({
  name: d.name.trim(),
  village: d.village.trim() || null,
  textHi: d.textHi.trim(),
  textEn: d.textEn.trim() || null,
  rating: d.rating ? Number(d.rating) : null,
  sortOrder: Number(d.sortOrder) || 0,
});

/** v2 P3d — testimonials above the footer. Same API as the website's /admin/testimonials. */
export default function AdminTestimonialsScreen(): React.JSX.Element {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [d, setD] = useState<Draft>(empty);
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      setRows(await api.get<Row[]>('/admin/content/testimonials'));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  const save = (id: number, body: Record<string, unknown>): void => void run(`t${id}`, () => api.patch(`/admin/content/testimonials/${id}`, body), 'Saved', () => void load());

  return (
    <AdminScreen title="Testimonials" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <Text style={styles.help}>Shown above the footer (3 at most). Ask the customer first and use the first name only. Remove = switch off.</Text>
      <Card>
        <Fields d={d} set={setD} />
        <Btn label="Add" busy={busy === 'add'} onPress={() => void run('add', () => api.post('/admin/content/testimonials', toBody(d)), 'Added', () => { setD(empty); void load(); })} />
      </Card>
      {rows && rows.length === 0 ? <Empty text="None yet" /> : null}
      {(rows ?? []).map((r) => (
        <Item key={r.id} r={r} busy={busy === `t${r.id}`} save={(b) => save(r.id, b)} />
      ))}
    </AdminScreen>
  );
}

function Fields({ d, set }: { d: Draft; set: (d: Draft) => void }): React.JSX.Element {
  return (
    <View style={{ gap: space[2] }}>
      <Field label="Name (first)"><TextField label="Name" value={d.name} onChangeText={(v) => set({ ...d, name: v })} /></Field>
      <Field label="Village"><TextField label="Village" value={d.village} onChangeText={(v) => set({ ...d, village: v })} /></Field>
      <Field label="Words (Hindi)"><TextField label="Words Hindi" multiline value={d.textHi} onChangeText={(v) => set({ ...d, textHi: v })} /></Field>
      <Field label="Words (English, optional)"><TextField label="Words English" multiline value={d.textEn} onChangeText={(v) => set({ ...d, textEn: v })} /></Field>
      <Field label="Stars (1–5, optional)"><TextField label="Stars" keyboardType="number-pad" value={d.rating} onChangeText={(v) => set({ ...d, rating: v.replace(/[^1-5]/g, '').slice(0, 1) })} /></Field>
      <Field label="Order"><TextField label="Order" keyboardType="number-pad" value={d.sortOrder} onChangeText={(v) => set({ ...d, sortOrder: v.replace(/[^0-9-]/g, '') })} /></Field>
    </View>
  );
}

function Item({ r, busy, save }: { r: Row; busy: boolean; save: (b: Record<string, unknown>) => void }): React.JSX.Element {
  const [d, setD] = useState<Draft>({ name: r.name, village: r.village ?? '', textHi: r.textHi, textEn: r.textEn ?? '', rating: r.rating ? String(r.rating) : '', sortOrder: String(r.sortOrder) });
  return (
    <Card>
      <View style={styles.head}>
        <Pill text={r.isActive ? 'Showing' : 'Off'} tone={r.isActive ? 'ok' : 'muted'} />
        <Text style={styles.bold}>{r.name}</Text>
      </View>
      <Fields d={d} set={setD} />
      <View style={styles.row}>
        <Btn label="Save" busy={busy} onPress={() => save(toBody(d))} />
        <Btn label={r.isActive ? 'Switch off' : 'Show again'} tone="secondary" busy={busy} onPress={() => save({ isActive: !r.isActive })} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: t.sm, color: colors.ink3, marginBottom: space[3] },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  bold: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  row: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap', marginTop: space[2] },
});
