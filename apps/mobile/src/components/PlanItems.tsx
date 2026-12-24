import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PlanItemView } from '@fb/shared-types';
import { planEditDict } from '../i18n/planEdit';
import { api } from '../services/api';
import { useLang } from '../store/lang';
import { colors, radius, space, type as t } from '../theme/tokens';
import { rupees } from '../utils/format';
import { Icon } from './Icon';
import { Input } from './Input';

export type PlanLine = Pick<PlanItemView, 'productId' | 'name' | 'nameHi' | 'unit' | 'unitValue' | 'unitPrice' | 'quantity'>;
const MAX_LINES = 40;
const size = (i: PlanLine): string => `${i.unitValue === null ? '' : String(Number(i.unitValue))} ${i.unit ?? ''}`.trim();
/** One delivery in rupees, counted in paise. The server counts it again before anything is saved. */
export const perDelivery = (items: PlanLine[]): number => items.reduce((s, i) => s + Math.round(Number(i.unitPrice) * 100) * i.quantity, 0) / 100;
export const asBody = (items: PlanLine[]): { productId: number; quantity: number }[] => items.map((i) => ({ productId: i.productId, quantity: i.quantity }));

/** C180 — the plan's list in the customer's hands: − / + on each line (− at 1 removes it), and a search to add. */
export function PlanItems({ items, onChange }: { items: PlanLine[]; onChange: (x: PlanLine[]) => void }): React.JSX.Element {
  const en = useLang().lang === 'en';
  const d = planEditDict[en ? 'en' : 'hi'];
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PlanItemView[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setFound(null);
    let live = true;
    const h = setTimeout(() => void api.get<PlanItemView[]>(`/plans/goods?q=${encodeURIComponent(q.trim())}`).then((r) => live && setFound(r), () => live && setFound([])), 300);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [q]);
  const name = (i: PlanLine): string => (en ? i.name : (i.nameHi ?? i.name));
  const set = (id: number, n: number): void => onChange(n < 1 ? items.filter((i) => i.productId !== id) : items.map((i) => (i.productId === id ? { ...i, quantity: Math.min(50, n) } : i)));
  const add = (g: PlanItemView): void => {
    const has = items.find((i) => i.productId === g.productId);
    if (has) set(g.productId, has.quantity + 1);
    else onChange([...items, { ...g, quantity: 1 }]);
    setQ('');
  };
  return (
    <View style={{ gap: space[2] }}>
      {items.map((i) => (
        <View key={i.productId} style={styles.line}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{name(i)}</Text>
            <Text style={styles.sub}>{size(i)} · ₹{rupees(i.unitPrice)}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={d.less(name(i))} onPress={() => set(i.productId, i.quantity - 1)} style={styles.step}>
            <Icon name={i.quantity === 1 ? 'trash' : 'minus'} size={18} color={colors.em700} />
          </Pressable>
          <Text style={styles.qty}>{i.quantity}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={d.more(name(i))} onPress={() => set(i.productId, i.quantity + 1)} style={styles.step}>
            <Icon name="plus" size={18} color={colors.em700} />
          </Pressable>
        </View>
      ))}
      {items.length ? null : <Text style={[styles.name, { color: colors.danger }]}>{d.empty}</Text>}
      {items.length < MAX_LINES ? <Input label={d.add} value={q} onChangeText={setQ} maxLength={60} /> : null}
      {found?.slice(0, 10).map((g) => (
        <Pressable key={g.productId} accessibilityRole="button" accessibilityLabel={d.addOne(name(g))} onPress={() => add(g)} style={styles.line}>
          <Text style={[styles.name, { flex: 1 }]}>{name(g)} <Text style={styles.sub}>· {size(g)}</Text></Text>
          <Text style={styles.name}>₹{rupees(g.unitPrice)}</Text>
          <Icon name="plus" size={18} color={colors.em700} />
        </Pressable>
      ))}
      {found && !found.length ? <Text style={styles.sub}>{d.none}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space[2], borderBottomWidth: 1, borderBottomColor: colors.line },
  name: { fontSize: t.body, fontWeight: '600', color: colors.ink },
  sub: { fontSize: t.base, fontWeight: '400', color: colors.ink3 },
  step: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, backgroundColor: colors.card },
  qty: { minWidth: 28, textAlign: 'center', fontSize: t.lg, fontWeight: '700', color: colors.ink },
});
