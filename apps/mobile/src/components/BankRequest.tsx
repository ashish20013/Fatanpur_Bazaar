import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { WithdrawalHome } from '@fb/shared-types';
import { cashOutDict } from '../i18n/cashOut';
import { api, errText } from '../services/api';
import { useLang } from '../store/lang';
import { colors, radius, space, type as t } from '../theme/tokens';
import { rupees as rs } from '../utils/format';
import { Button } from './Button';
import { Input } from './Input';

const EMPTY = { amount: '', method: 'BANK' as 'BANK' | 'UPI', holder: '', account: '', again: '', ifsc: '', upi: '' };

/** C181 — wallet money to his own bank or UPI: ask, see where it stands, take it back while it has not been sent. */
export function BankRequest({ onChanged }: { onChanged: () => void }): React.JSX.Element | null {
  const d = cashOutDict[useLang().lang === 'en' ? 'en' : 'hi'];
  const [home, setHome] = useState<WithdrawalHome | null>(null);
  const [f, setF] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => void api.get<WithdrawalHome>('/users/me/wallet/withdrawals').then(setHome, () => undefined), []);
  useEffect(load, [load]);
  if (!home || (!home.enabled && !home.items.length)) return null;
  const can = home.enabled && !home.items.some((x) => x.status === 'REQUESTED') && Number(home.available) >= Number(home.min);
  const act = async (fn: () => Promise<unknown>, ok: string | null): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setOpen(false);
      setMsg(ok ? { ok: true, text: ok } : null);
      load();
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  const send = (): void => {
    if (f.method === 'BANK' && f.account.trim() !== f.again.trim()) return setMsg({ ok: false, text: d.mismatch });
    const dest = f.method === 'BANK' ? { method: 'BANK', holder: f.holder, account: f.account, ifsc: f.ifsc } : { method: 'UPI', holder: f.holder, upi: f.upi };
    void act(() => api.post('/users/me/wallet/withdrawals', { amount: f.amount.trim(), dest }), d.sent);
  };
  const ready = Boolean(f.amount.trim() && f.holder.trim() && (f.method === 'BANK' ? f.account && f.again && f.ifsc : f.upi));
  return (
    <View style={styles.card}>
      <Text style={styles.h}>{d.title}</Text>
      {home.enabled ? <Text style={styles.body}>{d.lead(`₹${rs(home.available)}`)} {d.bonus}</Text> : null}
      {msg ? <Text accessibilityRole="alert" style={[styles.strong, { color: msg.ok ? colors.em700 : colors.danger }]}>{msg.text}</Text> : null}
      {can && !open ? <Button label={d.open} variant="secondary" onPress={() => { setF({ ...EMPTY, amount: home.available }); setMsg(null); setOpen(true); }} /> : null}
      {can && open ? (
        <View style={{ gap: space[3] }}>
          <Input label={d.amount} value={f.amount} keyboardType="decimal-pad" onChangeText={(v) => setF({ ...f, amount: v })} />
          <View style={styles.row}>
            {(['BANK', 'UPI'] as const).map((m) => (
              <Button key={m} label={m === 'BANK' ? d.bank : d.upi} variant={f.method === m ? 'primary' : 'secondary'} fullWidth={false} style={{ flex: 1 }} onPress={() => setF({ ...f, method: m })} />
            ))}
          </View>
          <Input label={d.holder} value={f.holder} maxLength={100} onChangeText={(v) => setF({ ...f, holder: v })} />
          {f.method === 'BANK' ? (
            <>
              <Input label={d.account} value={f.account} keyboardType="number-pad" maxLength={18} onChangeText={(v) => setF({ ...f, account: v })} />
              <Input label={d.again} value={f.again} keyboardType="number-pad" maxLength={18} onChangeText={(v) => setF({ ...f, again: v })} />
              <Input label={d.ifsc} value={f.ifsc} maxLength={11} onChangeText={(v) => setF({ ...f, ifsc: v.toUpperCase() })} />
            </>
          ) : (
            <Input label={d.upiId} value={f.upi} maxLength={100} onChangeText={(v) => setF({ ...f, upi: v })} />
          )}
          <Text style={styles.sub}>{d.held}</Text>
          <Button label={d.send} loading={busy} disabled={!ready} onPress={send} />
          <Button label={d.close} variant="ghost" onPress={() => setOpen(false)} />
        </View>
      ) : null}
      {home.items.length ? <Text style={styles.strong}>{d.mine}</Text> : null}
      {home.items.map((x) => (
        <View key={x.number} style={styles.item}>
          <View style={styles.row}>
            <Text style={[styles.body, { flex: 1 }]}>{d.status[x.status]}</Text>
            <Text style={styles.strong}>₹{rs(x.amount)}</Text>
          </View>
          <Text style={styles.sub}>{x.hint}{x.reference ? ` · UTR ${x.reference}` : ''}{x.note ? ` · ${x.note}` : ''}</Text>
          {x.status === 'REQUESTED' ? <Button label={d.cancel} variant="ghost" loading={busy} onPress={() => void act(() => api.post(`/users/me/wallet/withdrawals/${x.number}/cancel`, {}), null)} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: space[4], marginBottom: space[4], padding: space[4], gap: space[3], borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  h: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  body: { fontSize: t.body, color: colors.ink },
  strong: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  sub: { fontSize: t.base, color: colors.ink3 },
  row: { flexDirection: 'row', gap: space[2], alignItems: 'center' },
  item: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: space[2], gap: 4 },
});
