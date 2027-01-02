import { plainCode } from '@fb/shared-types';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RideLegalCheck, RideVehicle } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { useAuth } from '../../store/auth';
import { AdminScreen, Btn, Card, Chips, Empty, Field, Pill, Row, TextField } from '../../components/admin/AdminKit';
import { PaperPhoto } from '../../components/admin/KycReview';
import { colors, space, type as t } from '../../theme/tokens';

type Filter = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ARCHIVED' | 'ALL';
const FILTERS: readonly { key: Filter; label: string }[] = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'ARCHIVED', label: 'Removed' },
  { key: 'ALL', label: 'All' },
];
const ymd = /^\d{4}-\d{2}-\d{2}$/;

/** v2 P10a (C162) — rides.verify: ride vehicles + papers (same as the website), and the owner's legal check. */
export default function AdminRideVehiclesScreen(): React.JSX.Element {
  const { user } = useAuth();
  const isOwner = user?.role === 'ADMIN' && user.isGlobalAdmin === true;
  const [rows, setRows] = useState<RideVehicle[] | null>(null);
  const [legal, setLegal] = useState<RideLegalCheck[]>([]);
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [note, setNote] = useState<Record<string, string>>({});
  const [seen, setSeen] = useState<number[]>([]);
  const [lf, setLf] = useState({ checkedOn: '', validUntil: '', summary: '' });
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      const [v, l] = await Promise.all([api.get<RideVehicle[]>('/admin/ride-vehicles'), api.get<RideLegalCheck[]>('/admin/ride-legal-checks')]);
      setRows(v);
      setLegal(l);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = (key: string, path: string, body: Record<string, string | boolean | undefined>, msg: string): void => {
    void run(key, () => api.post(path, body), msg, () => void load());
  };
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const current = legal.find((l) => l.validUntil >= today);
  const shown = (rows ?? []).filter((r) => filter === 'ALL' || r.status === filter);

  return (
    <AdminScreen title="Ride vehicles" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      <Chips options={FILTERS} value={filter} onChange={setFilter} />
      {rows && shown.length === 0 ? <Empty text="No vehicles here." /> : null}
      {shown.map((v) => (
        <Card key={v.id}>
          <Row label={v.kind} value={`${v.regNo} · ${v.model}${v.colour ? ` · ${v.colour}` : ''}`} strong />
          <Row label="Rider" value={v.riderName ?? `#${v.riderId}`} />
          <Btn label={v.rideOnly ? 'Rider (part time): make delivery boy + rider' : 'Delivery boy + rider: make part-time rider'} tone="secondary" busy={busy === `w${v.id}`} onPress={() => act(`w${v.id}`, `/admin/ride-vehicles/riders/${v.riderId}/work`, { rideOnly: !v.rideOnly }, 'Saved')} />
          <Row label="Status" value={<Pill text={v.status} tone={v.status === 'APPROVED' ? 'ok' : v.status === 'PENDING' ? 'warn' : 'muted'} />} />
          <Text style={[styles.verdict, { color: v.ready ? colors.ok : colors.danger }]}>{v.ready ? 'Ready for rides' : v.missing.length ? `Missing / out of date: ${v.missing.join(', ')}` : 'Papers OK — approve the vehicle'}</Text>
          {v.expiringSoon.map((e) => (
            <Text key={e.kind} style={styles.warn}>
              {e.kind} runs out {e.expiresOn}
            </Text>
          ))}
          {v.docs.map((d) => (
            <View key={d.id} style={styles.doc}>
              <Text style={styles.docText}>
                {d.kind}
                {d.docNo ? ` · ${d.docNo}` : ''}
                {d.expiresOn ? ` · until ${d.expiresOn}` : ''} · {plainCode(d.status)}
              </Text>
              {seen.includes(d.id) ? <PaperPhoto url={d.fileUrl} label={`${d.kind} photo`} /> : <Btn label={`See ${d.kind}`} tone="secondary" onPress={() => setSeen((x) => [...x, d.id])} />}
              {d.status !== 'ACCEPTED' ? <Btn label="Accept" tone="secondary" busy={busy === `d${d.id}a`} onPress={() => act(`d${d.id}a`, `/admin/ride-vehicles/docs/${d.id}/review`, { status: 'ACCEPTED' }, `${d.kind} accepted`)} /> : null}
              {d.status !== 'REJECTED' ? (
                <>
                  <TextField label={`Reason to reject ${d.kind}`} value={note[`d${d.id}`] ?? ''} onChangeText={(x) => setNote({ ...note, [`d${d.id}`]: x })} />
                  <Btn label="Reject paper" tone="danger" disabled={(note[`d${d.id}`] ?? '').trim().length < 3} busy={busy === `d${d.id}r`} onPress={() => act(`d${d.id}r`, `/admin/ride-vehicles/docs/${d.id}/review`, { status: 'REJECTED', note: note[`d${d.id}`] }, `${d.kind} rejected`)} />
                </>
              ) : null}
            </View>
          ))}
          {v.docs.length === 0 ? <Text style={styles.muted}>No papers uploaded yet.</Text> : null}
          {v.status !== 'APPROVED' ? <Btn label="Approve vehicle" busy={busy === `v${v.id}a`} onPress={() => act(`v${v.id}a`, `/admin/ride-vehicles/${v.id}/review`, { status: 'APPROVED' }, `${v.regNo} approved`)} /> : null}
          <TextField label="Reason (reject / remove)" value={note[`v${v.id}`] ?? ''} onChangeText={(x) => setNote({ ...note, [`v${v.id}`]: x })} />
          {v.status !== 'REJECTED' ? <Btn label="Reject vehicle" tone="danger" disabled={(note[`v${v.id}`] ?? '').trim().length < 3} busy={busy === `v${v.id}r`} onPress={() => act(`v${v.id}r`, `/admin/ride-vehicles/${v.id}/review`, { status: 'REJECTED', note: note[`v${v.id}`] }, `${v.regNo} rejected`)} /> : null}
        </Card>
      ))}

      <Card>
        <Text style={styles.h}>Legal check (owner)</Text>
        <Text style={styles.muted}>Your own record that rides are allowed here (permit, insurance, RTO). Rides cannot be switched on without a current one. The app keeps the record only — no legal opinion.</Text>
        <Text style={[styles.verdict, { color: current ? colors.ok : colors.danger }]}>{current ? `Current: valid until ${current.validUntil}` : 'No current record — rides cannot be switched on.'}</Text>
        {legal.map((l) => (
          <Text key={l.id} style={styles.docText}>
            {l.checkedOn} → {l.validUntil} · {l.byName ?? '—'} · {l.summary}
          </Text>
        ))}
        {isOwner ? (
          <View style={{ gap: space[2] }}>
            <Field label="Checked on (YYYY-MM-DD)">
              <TextField label="Checked on" value={lf.checkedOn} onChangeText={(x) => setLf({ ...lf, checkedOn: x.trim() })} />
            </Field>
            <Field label="Valid until (YYYY-MM-DD)">
              <TextField label="Valid until" value={lf.validUntil} onChangeText={(x) => setLf({ ...lf, validUntil: x.trim() })} />
            </Field>
            <Field label="What was checked (who, which permit / insurance, reference)">
              <TextField label="What was checked" value={lf.summary} onChangeText={(x) => setLf({ ...lf, summary: x })} multiline />
            </Field>
            <Btn
              label="Save legal check"
              disabled={!ymd.test(lf.checkedOn) || !ymd.test(lf.validUntil) || lf.summary.trim().length < 10}
              busy={busy === 'legal'}
              onPress={() =>
                void run('legal', () => api.post<RideLegalCheck[]>('/admin/ride-legal-checks', lf), 'Legal check saved — rides can now be switched on in Features', (l) => {
                  setLegal(l);
                  setLf({ checkedOn: '', validUntil: '', summary: '' });
                })
              }
            />
          </View>
        ) : (
          <Text style={styles.muted}>Only the owner (global admin) can add a legal check.</Text>
        )}
      </Card>
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  h: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  verdict: { fontSize: t.body, fontWeight: '700' },
  warn: { fontSize: t.sm, color: colors.danger },
  muted: { fontSize: t.sm, color: colors.ink2 },
  doc: { gap: space[1], borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2] },
  docText: { fontSize: t.sm, color: colors.ink },
});
