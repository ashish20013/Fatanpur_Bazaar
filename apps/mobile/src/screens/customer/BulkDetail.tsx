import React, { useCallback, useEffect, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BulkView } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { Button } from '../../components/Button';
import { istDay, longDay } from '../../components/DayPicker';
import { ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { bulkDict } from '../../i18n/bulk';
import { api, errText } from '../../services/api';
import { openBulkPayment } from '../../services/gateway';
import { useLang } from '../../store/lang';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

/** v2 P11d (C169) — one big order: where it stands, the price list, the advance, then the rest at delivery (P11f), cancel before paying. */
export default function BulkDetailScreen({ route, navigation }: NativeStackScreenProps<CustomerStackParamList, 'BulkDetail'>): React.JSX.Element {
  const { lang } = useLang();
  const l = lang === 'en' ? 'en' : 'hi';
  const d = bulkDict[l];
  const no = route.params.number;
  const [c, setC] = useState<BulkView | null>(null);
  const [balance, setBalance] = useState('0.00');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const load = useCallback(async (): Promise<void> => {
    try {
      const v = await api.get<BulkView>(`/bulk-requests/${no}`);
      // back from Cashfree's page in the browser: ask our server, which asks Cashfree
      setC(v.canPay && v.onlineOpen ? await api.post<BulkView>(`/bulk-requests/${no}/check`, {}) : v);
      setBalance((await api.get<{ balance: string }>('/users/me/wallet?perPage=1').catch(() => ({ balance: '0.00' }))).balance);
    } catch (e) {
      setErr(errText(e, l === 'en'));
    }
  }, [no, l]);
  useEffect(() => {
    void load();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void load();
    });
    return () => sub.remove();
  }, [load]);
  const run = async (fn: () => Promise<BulkView | void>): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fn();
      if (r) setC(r);
    } catch (e) {
      const m = errText(e, l === 'en');
      await load(); // a new price list may have come while he was reading this one
      setErr(m);
    } finally {
      setBusy(false);
      setSure(false);
    }
  };
  if (!c) return err ? <ErrorState message={err} onRetry={() => { setErr(null); void load(); }} /> : <ListRowSkeleton />;
  const amount = c.payAmount ?? '0.00';
  const due = Number(c.due) > 0;
  const line = (label: string, value: string, strong = false): React.JSX.Element => (
    <View style={styles.between}>
      <Text style={strong ? styles.total : styles.text}>{label}</Text>
      <Text style={strong ? styles.total : styles.text}>{value}</Text>
    </View>
  );
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
      <View style={styles.between}>
        <Text style={styles.h1}>{c.number}</Text>
        <Text style={styles.status}>{due ? d.advanceIn : d.status[c.status]}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.name}>{due ? d.advanceWhat(c.due) : d.what[c.status]}</Text>
        {c.status === 'NEW' ? <Text style={styles.status}>{d.soon(c.contactHours)}</Text> : null}
        <Text style={styles.text}>
          {d.occasions[c.occasion]}
          {c.people ? ` · ${d.people2(c.people)}` : ''} · {c.deliveryDate ? `${d.delivery}: ${longDay(c.deliveryDate, l)}${c.deliveryTime ? `, ${c.deliveryTime}` : ''}` : `${d.needOn}: ${longDay(c.needDate, l)}`}
        </Text>
        <Text style={styles.text}>{[c.ship.name, c.ship.line1, c.ship.landmark, c.ship.village].filter(Boolean).join(', ')}</Text>
        {c.cancelReason ? <Text style={styles.text}>{c.cancelReason}</Text> : null}
      </View>
      <View style={styles.card}>
        <Text style={styles.name}>{c.quoteVersion ? d.finalList : d.yourList}</Text>
        {c.items.map((i, k) => (
          <View key={k} style={styles.item}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemName}>{i.name}</Text>
              {i.price === null ? null : (
                <Text style={styles.text}>
                  {i.quantity} × {i.pack ? `${i.pack} · ` : ''}₹{i.price}
                </Text>
              )}
            </View>
            <Text style={styles.text}>{i.lineTotal === null ? d.weTell : `₹${i.lineTotal}`}</Text>
          </View>
        ))}
        {Number(c.deliveryFee) > 0 ? line(d.fee, `₹${c.deliveryFee}`) : null}
        {Number(c.discount) > 0 ? line(d.discount, `−₹${c.discount}`) : null}
        {line(c.finalTotal ? d.total : d.est, `₹${c.finalTotal ?? c.estTotal}`, true)}
        {c.status === 'QUOTED' && c.advance && c.finalTotal && c.advance !== c.finalTotal ? (
          <>
            {line(d.advance, `₹${c.advance}`, true)}
            {line(d.rest, `₹${(Number(c.finalTotal) - Number(c.advance)).toFixed(2)}`)}
          </>
        ) : null}
        {due ? line(d.dueNow, `₹${c.due}`, true) : null}
        {c.finalTotal ? null : <Text style={styles.text}>{d.estNote}</Text>}
        {c.quoteNote ? <Text style={styles.text}>{c.quoteNote}</Text> : null}
      </View>
      {Number(c.amountPaid) > 0 ? <Text style={styles.good}>{d.paid(c.amountPaid)}</Text> : null}
      {c.refunds.map((x) => (
        <Text key={x.id} style={styles.good}>{d.refund(x)}</Text>
      ))}
      {c.expired ? <Text style={styles.err}>{d.expired}</Text> : null}
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {c.canPay ? (
        <>
          {c.payPart === 'ADVANCE' && c.validUntil ? <Text style={styles.text}>{d.validTill(longDay(istDay((Date.parse(c.validUntil) - Date.now()) / 86_400_000), l))}</Text> : null}
          {c.onlineOpen ? <Button label={d.payOnline(amount)} size="lg" loading={busy} onPress={() => void run(() => openBulkPayment(c.number, c.quoteVersion, c.payPart ?? 'ADVANCE'))} /> : null}
          {c.onlineOpen ? <Button label={d.checkPay} variant="ghost" disabled={busy} onPress={() => void load()} /> : null}
          {Number(balance) >= Number(amount) ? (
            <Button label={d.payWallet(amount)} size="lg" variant={c.onlineOpen ? 'secondary' : 'primary'} loading={busy} onPress={() => void run(() => api.post<BulkView>(`/bulk-requests/${c.number}/pay`, { method: 'WALLET', version: c.quoteVersion, part: c.payPart }))} />
          ) : Number(balance) > 0 ? (
            <Text style={styles.text}>{d.walletShort(balance)}</Text>
          ) : null}
          <Text style={styles.text}>{d.payOther}</Text>
        </>
      ) : null}
      <Button label={d.care} variant="secondary" onPress={() => navigation.navigate('Help', { prefill: d.careMsg(c.number) })} />
      {c.canCancel ? (
        sure ? (
          <View style={{ gap: space[2] }}>
            <Button label={d.cancelSure} variant="danger" loading={busy} onPress={() => void run(() => api.post<BulkView>(`/bulk-requests/${c.number}/cancel`, {}))} />
            <Button label={d.cancelNo} variant="secondary" onPress={() => setSure(false)} />
          </View>
        ) : (
          <Button label={d.cancel} variant="ghost" onPress={() => setSure(true)} />
        )
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { padding: space[4], gap: space[3], paddingBottom: 100 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  h1: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink },
  status: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.em700 },
  card: { padding: space[4], gap: space[2], borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, backgroundColor: colors.card },
  name: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  itemName: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.ink },
  text: { fontSize: t.base, color: colors.ink2 },
  item: { flexDirection: 'row', gap: space[2], borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: space[2] },
  total: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink },
  good: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.ok },
  err: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.danger },
});
