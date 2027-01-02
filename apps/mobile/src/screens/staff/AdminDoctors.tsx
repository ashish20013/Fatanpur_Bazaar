import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { DoctorDept } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { DeptPicker } from '../../components/DeptPicker';
import { AdminScreen, Btn, Card, Check, Chips, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

type Doc = { id: number; name: string; qualification: string; speciality: string; depts: { id: number; nameEn: string }[]; regNo: string; council: string; fee: string; available: boolean; listed: boolean; accountActive: boolean };
type Dept = DoctorDept & { active: boolean; sortOrder: number };
const NEW: Dept = { id: 0, parentId: null, slug: '', nameHi: '', nameEn: '', hintHi: null, hintEn: null, doctors: 0, active: true, sortOrder: 500 };
const TABS = [{ key: 'doctors', label: 'Doctors' }, { key: 'depts', label: 'Departments' }] as const;
type Hist = { oldFee: string | null; newFee: string; byRole: string; byName: string | null; reason: string | null; at: string };

/** v2 P9d-1 (C157) — doctors.verify: every doctor; change fee / listing with a reason (doctor is told); fee history. */
export default function AdminDoctorsScreen(): React.JSX.Element {
  const [rows, setRows] = useState<Doc[] | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('doctors');
  const [depts, setDepts] = useState<Dept[]>([]);
  const [ids, setIds] = useState<number[]>([]);
  const [f, setF] = useState<Dept | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [fee, setFee] = useState('');
  const [reason, setReason] = useState('');
  const [hist, setHist] = useState<Hist[]>([]);
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get<Doc[]>('/admin/doctors'), api.get<Dept[]>('/admin/doctors/depts')]);
      setRows(a);
      setDepts(b);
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
    setIds(d.depts.map((x) => x.id));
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

  const saveDept = (d: Dept, msg: string): void => {
    const body = { parentId: d.parentId, name: d.nameEn.trim(), nameHi: d.nameHi.trim(), hint: d.hintEn?.trim() || undefined, hintHi: d.hintHi?.trim() || undefined, active: d.active, sortOrder: d.sortOrder };
    void run(`t${d.id}`, () => (d.id ? api.put(`/admin/doctors/depts/${d.id}`, body) : api.post('/admin/doctors/depts', body)), msg, () => {
      setF(null);
      void load();
    });
  };
  const tops = depts.filter((d) => d.parentId === null);

  return (
    <AdminScreen title="Doctors" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <Chips options={TABS} value={tab} onChange={setTab} />
      {tab === 'depts' ? (
        <>
          {f ? (
            <Card>
              <Field label="Name (Hindi)"><TextField label="Name (Hindi)" value={f.nameHi} onChangeText={(x) => setF({ ...f, nameHi: x })} /></Field>
              <Field label="Name (English)"><TextField label="Name (English)" value={f.nameEn} onChangeText={(x) => setF({ ...f, nameEn: x })} /></Field>
              <Field label="Troubles, in simple Hindi"><TextField label="Troubles (Hindi)" value={f.hintHi ?? ''} onChangeText={(x) => setF({ ...f, hintHi: x })} /></Field>
              <Field label="Troubles, in English"><TextField label="Troubles (English)" value={f.hintEn ?? ''} onChangeText={(x) => setF({ ...f, hintEn: x })} /></Field>
              <Field label="Inside"><Chips options={[{ key: '0', label: 'Broad' }, ...tops.filter((x) => x.id !== f.id).map((x) => ({ key: String(x.id), label: x.nameEn }))]} value={String(f.parentId ?? 0)} onChange={(k) => setF({ ...f, parentId: Number(k) || null })} /></Field>
              <Btn label="Save" disabled={f.nameHi.trim().length < 2 || f.nameEn.trim().length < 2} busy={busy === `t${f.id}`} onPress={() => saveDept(f, 'Saved')} />
              <Btn label="Close" tone="secondary" onPress={() => setF(null)} />
            </Card>
          ) : (
            <Btn label="Add a department" onPress={() => setF(NEW)} />
          )}
          {tops.map((x) => (
            <Card key={x.id}>
              {[x, ...depts.filter((y) => y.parentId === x.id)].map((y) => (
                <View key={y.id} style={{ gap: space[1] }}>
                  <Check label={`${y.parentId ? '– ' : ''}${y.nameHi} · ${y.nameEn} · ${y.doctors}`} checked={y.active} disabled={busy !== null} onChange={(active) => saveDept({ ...y, active }, active ? 'Turned on' : 'Turned off')} />
                  <Text accessibilityRole="button" style={styles.edit} onPress={() => setF(y)}>Edit</Text>
                </View>
              ))}
            </Card>
          ))}
        </>
      ) : null}
      {tab === 'doctors' && rows && rows.length === 0 ? <Empty text="No doctors yet. They join from a category marked “Doctor consultation”." /> : null}
      {tab === 'doctors' && rows?.map((d) => (
        <Card key={d.id}>
          <Row label="Doctor" value={d.name} strong />
          <Row label="Degree" value={`${d.qualification} · ${d.depts.map((x) => x.nameEn).join(', ') || d.speciality}`} />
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
              <DeptPicker lang="en" label="Departments (first = main, up to 5)" first="Choose the broad department" value={ids} onChange={setIds} depts={depts} />
              <Btn label="Save departments" tone="secondary" busy={busy === String(d.id)} disabled={reason.trim().length < 3 || !ids.length} onPress={() => save(d, { deptIds: ids }, 'Departments saved')} />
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
            <Btn label="Edit fee / departments / listing" tone="secondary" onPress={() => void openRow(d)} />
          )}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  edit: { alignSelf: 'flex-start', paddingVertical: space[2], fontSize: t.body, color: colors.em700 },
  warn: { fontSize: t.sm, color: colors.danger },
  h: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  hist: { fontSize: t.sm, color: colors.ink2 },
});
