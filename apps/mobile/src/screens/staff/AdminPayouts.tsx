import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { PayoutBank, PayoutDue, PayoutMethod, PayoutRecord } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

const istToday = (): string => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** v2 P7b — partner payouts on the phone (same API as the website's /admin/payouts): to pay, "भेज दिया", paid. */
export default function AdminPayoutsScreen(): React.JSX.Element {
  const [due, setDue] = useState<PayoutDue[] | null>(null);
  const [hist, setHist] = useState<PayoutRecord[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState({ amount: '', method: 'BANK' as PayoutMethod, reference: '', paidOn: istToday(), note: '' });
  const { busy, err, ok, setErr, run } = useAdminAction();
  // v2 P7c — full account only on request (the server records who looked)
  const [banks, setBanks] = useState<Record<number, PayoutBank>>({});

  const load = useCallback(async () => {
    try {
      const [d, h] = await Promise.all([api.get<PayoutDue[]>('/admin/payouts/due'), api.get<PayoutRecord[]>('/admin/payouts')]);
      setDue(d);
      setHist(h);
    } catch (e) {
      setErr(errText(e));
    }
  }, [setErr]);
  useEffect(() => {
    void load();
  }, [load]);

  const total = (due ?? []).reduce((a, d) => a + Number(d.due), 0);
  return (
    <AdminScreen title="Partner payouts" err={err} ok={ok} loading={due === null} onRefresh={load}>
      <Text style={styles.help}>Shops (after commission) and riders, oldest first. Yellow after 12 h, red after 24 h (Settings → Order). Pay from your bank first, then record it here.</Text>
      <Text style={styles.h}>To pay · ₹{total.toFixed(2)}</Text>
      {(due ?? []).length === 0 ? <Text style={styles.help}>Nothing waiting.</Text> : null}
      {(due ?? []).map((d) => {
        const k = `${d.party}:${d.partyId}`;
        return (
          <Card key={k}>
            <View style={styles.row}>
              <Text style={[styles.h, { flex: 1 }]}>{d.name}</Text>
              <Pill text={d.party === 'SELLER' ? 'Shop' : 'Rider'} tone="info" />
              <Pill text={`${d.hours} h`} tone={d.level === 'ALERT' ? 'danger' : d.level === 'REMIND' ? 'warn' : 'muted'} />
            </View>
            <Text style={styles.amount}>₹{d.due}</Text>
            <Text style={styles.help}>
              {d.entries} {d.party === 'SELLER' ? 'orders' : 'deliveries'}
            </Text>
            {d.party === 'SELLER' ? (
              banks[d.partyId] ? (
                <Text selectable style={styles.label}>
                  {banks[d.partyId]!.holder} · A/c {banks[d.partyId]!.account} · IFSC {banks[d.partyId]!.ifsc}
                </Text>
              ) : d.bank ? (
                <Btn
                  label={`Bank ${d.bank.ifsc} ··${d.bank.last4} — show full account`}
                  tone="secondary"
                  onPress={() =>
                    void api
                      .get<PayoutBank>(`/admin/payouts/bank/${d.partyId}`)
                      .then((b) => setBanks((x) => ({ ...x, [d.partyId]: b })))
                      .catch((e: unknown) => setErr(errText(e)))
                  }
                />
              ) : (
                <Text style={[styles.help, { color: colors.danger }]}>No bank account on file — ask the shop.</Text>
              )
            ) : null}
            {open === k ? (
              <View style={{ gap: space[2] }}>
                <Field label="Amount (₹)">
                  <TextField label="Amount" value={form.amount} editable={d.party !== 'SELLER'} keyboardType="decimal-pad" onChangeText={(v) => setForm({ ...form, amount: v })} />
                </Field>
                <View style={styles.row}>
                  {(['BANK', 'UPI', 'CASH'] as const).map((m) => (
                    <Btn key={m} label={m === 'BANK' ? 'Bank' : m === 'UPI' ? 'UPI' : 'Cash'} tone={form.method === m ? 'primary' : 'secondary'} onPress={() => setForm({ ...form, method: m })} />
                  ))}
                </View>
                <Field label={`UTR / reference${form.method === 'CASH' ? ' (optional)' : ''}`}>
                  <TextField label="UTR" value={form.reference} onChangeText={(v) => setForm({ ...form, reference: v })} />
                </Field>
                <Field label="Paid on (YYYY-MM-DD)">
                  <TextField label="Paid on" value={form.paidOn} onChangeText={(v) => setForm({ ...form, paidOn: v })} />
                </Field>
                <Field label="Note (optional)">
                  <TextField label="Note" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} />
                </Field>
                <Btn
                  label="Paid — record it (भेज दिया)"
                  busy={busy === k}
                  onPress={() =>
                    void run(
                      k,
                      () => api.post<PayoutRecord>('/admin/payouts', { party: d.party, partyId: d.partyId, amount: form.amount, method: form.method, reference: form.reference || undefined, paidOn: form.paidOn, note: form.note || undefined }),
                      'Recorded — they have been told',
                      () => {
                        setOpen(null);
                        void load();
                      },
                    )
                  }
                />
                <Btn label="Cancel" tone="secondary" onPress={() => setOpen(null)} />
              </View>
            ) : (
              <Btn
                label="I have paid this"
                tone="secondary"
                onPress={() => {
                  setOpen(k);
                  setForm({ amount: d.due, method: 'BANK', reference: '', paidOn: istToday(), note: '' });
                }}
              />
            )}
          </Card>
        );
      })}
      <Text style={styles.h}>Paid</Text>
      {hist.length === 0 ? <Text style={styles.help}>No payments recorded yet.</Text> : null}
      {hist.map((h) => (
        <Card key={h.id}>
          <View style={styles.row}>
            <Text style={[styles.label, { flex: 1 }]}>
              {h.paidOn} · {h.name}
            </Text>
            <Text style={styles.amountSm}>₹{h.amount}</Text>
          </View>
          <Text style={styles.help}>
            {h.method}
            {h.reference ? ` · ${h.reference}` : ''} · by {h.paidBy}
          </Text>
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
  amount: { fontSize: t.xl, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  amountSm: { fontSize: t.body, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
});
