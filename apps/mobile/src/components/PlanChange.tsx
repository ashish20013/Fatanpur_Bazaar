import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PlanChangeQuote, PlanSettle, SubscriptionView } from '@fb/shared-types';
import { planEditDict } from '../i18n/planEdit';
import { api, errText } from '../services/api';
import { openPlanChangePayment } from '../services/gateway';
import { useLang, useT } from '../store/lang';
import { colors, radius, space, type as t } from '../theme/tokens';
import { rupees as rs } from '../utils/format';
import { Button } from './Button';
import { PlanItems, asBody, type PlanLine } from './PlanItems';

const rupees = (v: string | number): string => `₹${rs(v)}`;

/**
 * C180 — a running plan: change the list, see what it does to the money, save. More than the plan holds → wallet,
 * online, or fewer deliveries. Every figure is the server's (the website's PlanChange does the same).
 */
export function PlanChange({ sub, onSaved, onCheck }: { sub: SubscriptionView; onSaved: (s: SubscriptionView) => void; onCheck: () => void }): React.JSX.Element {
  const d = planEditDict[useLang().lang === 'en' ? 'en' : 'hi'];
  const p = useT().plans;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PlanLine[]>(sub.items);
  const [quote, setQuote] = useState<PlanChangeQuote | null>(null);
  const [settle, setSettle] = useState<PlanSettle>('NONE');
  const [ways, setWays] = useState({ wallet: '0', online: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const base = `/users/me/plans/${sub.subNumber}`;
  const changed = JSON.stringify(asBody(items)) !== JSON.stringify(asBody(sub.items));

  useEffect(() => {
    if (!open) return;
    void Promise.all([api.get<{ balance: string }>('/users/me/wallet'), api.get<{ gateway: boolean }>('/payments/methods')]).then(([w, m]) => setWays({ wallet: w.balance, online: m.gateway }), () => undefined);
  }, [open]);
  useEffect(() => {
    setQuote(null);
    if (!open || !items.length || !changed) return;
    let live = true;
    const h = setTimeout(() => {
      api.post<PlanChangeQuote>(`${base}/items/quote`, { items: asBody(items) }).then(
        (r) => {
          if (!live) return;
          setMsg(null);
          setQuote(r);
          setSettle('NONE');
        },
        (e) => live && setMsg({ ok: false, text: errText(e) }),
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [open, items, changed, base]);

  const act = useCallback(async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  }, []);
  const extra = Number(quote?.extra ?? 0);
  const save = (): Promise<void> =>
    act(async () => {
      if (!quote) return;
      const r = await api.post<{ subscription: SubscriptionView; payChange: string | null }>(`${base}/items`, { items: asBody(items), settle: extra > 0 ? settle : 'NONE', extra: quote.extra });
      setOpen(false);
      onSaved(r.subscription);
      if (r.payChange) return openPlanChangePayment(r.payChange, sub.subNumber);
      setMsg({ ok: true, text: d.saved });
    });
  const choices: { key: PlanSettle; text: string; off: boolean }[] = quote
    ? [
        { key: 'WALLET', text: d.wallet(rupees(ways.wallet)), off: Number(ways.wallet) < extra },
        { key: 'ONLINE', text: ways.online ? d.online : `${d.online} — ${p.payOff}`, off: !ways.online },
        { key: 'FEWER', text: quote.fewer ? d.fewer(quote.fewer) : d.noFewer, off: !quote.fewer },
      ]
    : [];
  const next = quote?.nextDate ? d.from(`${quote.nextDate.slice(8, 10)}/${quote.nextDate.slice(5, 7)}`) : '';
  return (
    <View style={styles.card}>
      <Text style={styles.body}>{d.balance}: {rupees(sub.balance)}</Text>
      {sub.pendingChange && !open ? (
        <>
          <Text style={styles.strong}>{d.pending(rupees(sub.pendingChange.extra))}</Text>
          <Button label={d.payNow} loading={busy} onPress={() => void act(() => openPlanChangePayment(sub.pendingChange?.number ?? '', sub.subNumber))} />
          <Button label={d.check} variant="secondary" onPress={onCheck} />
        </>
      ) : null}
      {msg ? <Text accessibilityRole="alert" style={[styles.strong, { color: msg.ok ? colors.em700 : colors.danger }]}>{msg.text}</Text> : null}
      {open ? (
        <>
          <Text style={styles.body}>{d.lead} {d.leadRunning}</Text>
          <PlanItems items={items} onChange={setItems} />
          {quote ? (
            <View style={{ gap: space[2] }}>
              <Text style={styles.strong}>{d.per}: {rupees(quote.perDelivery)}{next ? ` · ${next}` : ''}</Text>
              {extra === 0 ? (
                Number(quote.leftAtEnd) > 0 ? <Text style={styles.body}>{d.back(rupees(quote.leftAtEnd))}</Text> : null
              ) : (
                <>
                  <Text style={styles.strong}>{d.need(rupees(quote.extra), quote.remaining)}</Text>
                  {choices.map((c) => (
                    <Pressable key={c.key} accessibilityRole="radio" accessibilityState={{ checked: settle === c.key, disabled: c.off }} disabled={c.off} onPress={() => setSettle(c.key)} style={[styles.choice, settle === c.key && styles.choiceOn]}>
                      <Text style={[styles.body, c.off && { color: colors.ink3 }]}>{settle === c.key ? '● ' : '○ '}{c.text}</Text>
                    </Pressable>
                  ))}
                </>
              )}
            </View>
          ) : null}
          <Button label={d.save} loading={busy} disabled={!quote || (extra > 0 && settle === 'NONE')} onPress={() => void save()} />
          <Button label={d.close} variant="ghost" onPress={() => { setOpen(false); setMsg(null); }} />
        </>
      ) : (
        <Button label={d.change} variant="secondary" onPress={() => { setMsg(null); setItems(sub.items); setOpen(true); }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space[4], gap: space[3] },
  body: { fontSize: t.body, color: colors.ink },
  strong: { fontSize: t.body, fontWeight: '700', color: colors.ink },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], paddingVertical: space[2], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2 },
  choiceOn: { borderColor: colors.em700, backgroundColor: colors.g50 },
});
