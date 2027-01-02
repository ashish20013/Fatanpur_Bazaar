import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ReferralFunnel, ReferralRow } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

const STEP: Record<ReferralFunnel['steps'][number]['event'], string> = { LINK_OPEN: 'Opened', SIGNUP: 'Joined', FIRST_ORDER: 'Ordered', DELIVERED: 'Delivered', REWARDED: 'Paid', FLAGGED: 'Flagged' };
const FILTERS = ['ALL', 'PENDING', 'FLAGGED', 'REWARDED'] as const;

/** v2 P8b — Refer & earn on the phone (same API as /admin/referrals). */
export default function AdminReferralsScreen(): React.JSX.Element {
  const [status, setStatus] = useState<(typeof FILTERS)[number]>('ALL');
  const [funnel, setFunnel] = useState<ReferralFunnel | null>(null);
  const [rows, setRows] = useState<ReferralRow[] | null>(null);
  const [note, setNote] = useState<Record<number, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      const [f, r] = await Promise.all([api.get<ReferralFunnel>('/admin/referrals/funnel?days=30'), api.get<ReferralRow[]>(`/admin/referrals${status === 'ALL' ? '' : `?status=${status}`}`)]);
      setFunnel(f);
      setRows(r);
    } catch (e) {
      setErr(errText(e));
      setRows([]);
    }
  }, [status, setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <AdminScreen title="Refer & earn" err={err} ok={ok} loading={rows === null} onRefresh={load}>
      {funnel ? (
        <Card>
          <Text style={styles.h}>Last {funnel.days} days · paid ₹{funnel.paid}</Text>
          <View style={styles.row}>
            {funnel.steps.map((s) => (
              <Pill key={s.event} text={`${STEP[s.event]} ${s.count}`} tone={s.event === 'FLAGGED' ? 'warn' : s.event === 'REWARDED' ? 'ok' : 'muted'} />
            ))}
          </View>
        </Card>
      ) : null}
      <View style={styles.row}>
        {FILTERS.map((f) => (
          <Btn key={f} label={f.charAt(0) + f.slice(1).toLowerCase()} tone={status === f ? 'primary' : 'secondary'} onPress={() => setStatus(f)} />
        ))}
      </View>
      {(rows ?? []).length === 0 ? <Text style={styles.help}>No referrals here.</Text> : null}
      {(rows ?? []).map((r) => (
        <Card key={r.id}>
          <View style={styles.row}>
            <Text style={[styles.h, { flex: 1 }]}>
              {r.referrer.name ?? '—'} → {r.referred.name ?? '—'}
            </Text>
            <Pill text={r.stage} tone={r.stage === 'REWARDED' ? 'ok' : r.stage === 'FLAGGED' ? 'warn' : r.stage === 'REJECTED' ? 'danger' : 'muted'} />
          </View>
          <Text style={styles.help}>
            {r.referrer.code} · {r.linkOpens} opens · {r.source === 'LINK' ? 'link' : 'code'} · first order {r.firstOrder ?? '—'}
            {r.reward ? ` · ₹${r.reward}` : ''}
          </Text>
          {r.flagReason ? <Text style={[styles.help, { color: colors.au700 }]}>Why flagged: {r.flagReason}</Text> : null}
          {r.stage === 'FLAGGED' ? (
            <View style={{ gap: space[2] }}>
              <Btn label="Approve & pay" busy={busy === `a${r.id}`} onPress={() => void run(`a${r.id}`, () => api.post(`/admin/referrals/${r.id}/approve`, {}), 'Paid', () => void load())} />
              <Field label="Reason to reject">
                <TextField label="Reason" value={note[r.id] ?? ''} onChangeText={(v) => setNote((n) => ({ ...n, [r.id]: v }))} />
              </Field>
              <Btn label="Reject" tone="secondary" disabled={(note[r.id] ?? '').trim().length < 3} busy={busy === `x${r.id}`} onPress={() => void run(`x${r.id}`, () => api.post(`/admin/referrals/${r.id}/reject`, { note: note[r.id]?.trim() }), 'Rejected', () => void load())} />
            </View>
          ) : null}
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  h: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
});
