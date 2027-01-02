import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { WithdrawalView } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

type Dest = { method: 'BANK'; holder: string; account: string; ifsc: string } | { method: 'UPI'; holder: string; upi: string };
const DONE = { PAID: 'Sent', REJECTED: 'Refused — back in the wallet', CANCELLED: 'Taken back by the customer', REQUESTED: '' } as const;

/** v2 P13 (C181) — wallet money customers want in their bank (same API as the website's /admin/withdrawals). */
export default function AdminWithdrawalsScreen(): React.JSX.Element {
  const [list, setList] = useState<WithdrawalView[] | null>(null);
  const [done, setDone] = useState<WithdrawalView[]>([]);
  const [dest, setDest] = useState<Record<string, Dest>>({});
  const [text, setText] = useState<Record<string, string>>({});
  const { busy, err, ok, setErr, run } = useAdminAction();
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get<WithdrawalView[]>('/admin/withdrawals'), api.get<WithdrawalView[]>('/admin/withdrawals?done=1')]);
      setList(a);
      setDone(b);
    } catch (e) {
      setErr(errText(e));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <AdminScreen title="Wallet to bank" err={err} ok={ok} loading={list === null} onRefresh={load}>
      <Text style={styles.help}>The amount has already left the customer&apos;s wallet. Send it from your bank first, then record the UTR. If it cannot be sent, write why — the money goes back to the wallet.</Text>
      {list?.length === 0 ? <Text style={styles.help}>Nobody is waiting.</Text> : null}
      {(list ?? []).map((w) => {
        const d = dest[w.number];
        const v = (text[w.number] ?? '').trim();
        const h = w.waitingHours ?? 0;
        return (
          <Card key={w.number}>
            <View style={styles.row}>
              <Text style={[styles.h, { flex: 1 }]}>{w.customer?.name ?? `Customer ${w.customer?.id ?? ''}`}</Text>
              <Pill text={`${h} h`} tone={h >= 48 ? 'danger' : h >= 24 ? 'warn' : 'muted'} />
            </View>
            <Text style={styles.amount}>₹{w.amount}</Text>
            <Text style={styles.help}>{w.number}</Text>
            {d ? (
              <Text selectable style={styles.label}>{d.holder} · {d.method === 'BANK' ? `A/c ${d.account} · IFSC ${d.ifsc}` : `UPI ${d.upi}`}</Text>
            ) : (
              <Btn label={`${w.hint} — show full account`} tone="secondary" onPress={() => void api.get<Dest>(`/admin/withdrawals/${w.number}/account`).then((x) => setDest((o) => ({ ...o, [w.number]: x }))).catch((e: unknown) => setErr(errText(e)))} />
            )}
            <Field label="UTR / reference after sending — or the reason if you cannot send it">
              <TextField label="UTR or reason" value={text[w.number] ?? ''} onChangeText={(x) => setText({ ...text, [w.number]: x })} />
            </Field>
            {v.length >= 4 ? <Btn label="Sent — record it (भेज दिया)" busy={busy === w.number} onPress={() => void run(w.number, () => api.post(`/admin/withdrawals/${w.number}/paid`, { reference: v }), 'Recorded — the customer has been told', () => void load())} /> : null}
            {v.length >= 3 ? <Btn label="Cannot send — back to wallet" tone="secondary" busy={busy === w.number} onPress={() => void run(w.number, () => api.post(`/admin/withdrawals/${w.number}/reject`, { reason: v }), 'The money is back in the wallet', () => void load())} /> : null}
          </Card>
        );
      })}
      <Text style={styles.h}>Done</Text>
      {done.map((w) => (
        <Card key={w.number}>
          <View style={styles.row}>
            <Text style={[styles.label, { flex: 1 }]}>{w.customer?.name ?? w.customer?.id} · {DONE[w.status]}</Text>
            <Text style={styles.label}>₹{w.amount}</Text>
          </View>
          <Text style={styles.help}>{w.number} · {w.hint}{w.reference ? ` · UTR ${w.reference}` : ''}{w.note ? ` · ${w.note}` : ''}</Text>
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  h: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  label: { fontSize: t.body, color: colors.ink },
  help: { fontSize: t.sm, color: colors.ink3 },
  amount: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
});
