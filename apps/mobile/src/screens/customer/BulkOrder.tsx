import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { chosen, type BulkOccasion, type BulkView, type ListRow } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { AddressForm } from '../../components/AddressForm';
import { Button } from '../../components/Button';
import { DayPicker, istDay, longDay } from '../../components/DayPicker';
import { bulkDict } from '../../i18n/bulk';
import { api, errText } from '../../services/api';
import { useAuth } from '../../store/auth';
import { useLang } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { JoinCard } from '../../components/JoinCard';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { ListShopView, type ListDraft } from './ListShop';

interface AddressRow {
  id: number;
  receiverName: string;
  line1: string;
  landmark: string | null;
  villageName: string | null;
  villageNameHi: string | null;
  isDefault: boolean;
}
type Draft = { list: ListDraft; details: boolean; occasion: BulkOccasion | null; date: string; people: string; note: string };
const empty = (): Draft => ({ list: { text: '', rows: null }, details: false, occasion: null, date: '', people: '', note: '' });
/** Survives the trip to the login screen (memory only). */
let draft = empty();
const OCCASIONS: BulkOccasion[] = ['WEDDING', 'PUJA', 'PARTY', 'OTHER'];

/** v2 P11d (C169, A47) — list → check → when and where → send; same steps and words as the website's /bada-order. */
export default function BulkOrderScreen({ navigation, route }: NativeStackScreenProps<CustomerStackParamList, 'BulkOrder'>): React.JSX.Element {
  const { lang } = useLang();
  const l = lang === 'en' ? 'en' : 'hi';
  const d = bulkDict[l];
  const { status } = useAuth();
  const { bulkMinDays, bulkContactHours } = useSettings();
  const signedIn = status === 'authenticated';
  const [f, setF] = useState<Draft>(draft);
  const [addresses, setAddresses] = useState<AddressRow[] | null>(null);
  const [addressId, setAddressId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = useCallback((p: Partial<Draft>): void => setF((x) => (draft = { ...x, ...p })), []);
  const load = useCallback(async (pick?: number): Promise<void> => {
    try {
      const rows = await api.get<AddressRow[]>('/users/me/addresses');
      setAddresses(rows);
      setAddressId((prev) => pick ?? prev ?? rows.find((r) => r.isDefault)?.id ?? rows[0]?.id ?? null);
    } catch (e) {
      setErr(errText(e, l === 'en'));
    }
  }, [l]);
  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  if (adding) return <AddressForm onCancel={() => setAdding(false)} onSaved={(r) => { setAdding(false); void load(r.id); }} />;

  if (!f.details || !f.list.rows)
    return (
      <ListShopView
        navigation={navigation}
        photo={route.params?.photo ?? null}
        bulk={{
          draft: f.list,
          onDraft: (list) => set({ list }),
          onNext: () => set({ details: true }),
          top: (
            <View style={{ gap: space[2] }}>
              <Text style={styles.h1}>{d.title}</Text>
              <Text style={styles.text}>{d.lead}</Text>
              {d.how.map((h, i) => (
                <Text key={h} style={styles.text}>
                  {i + 1}. {h}
                </Text>
              ))}
              <Text style={styles.soon}>{d.soon(bulkContactHours)}</Text>
              {signedIn ? <Button label={d.mine} variant="ghost" onPress={() => navigation.navigate('MyBulkOrders')} /> : null}
            </View>
          ),
        }}
      />
    );

  const rows: ListRow[] = f.list.rows;
  const sum = chosen(rows);
  const others = rows.filter((r) => !r.options.length && !r.skip);
  const min = istDay(bulkMinDays);
  const ok = f.occasion !== null && f.date >= min && addressId !== null;
  const send = async (): Promise<void> => {
    if (!signedIn) return navigation.navigate('Phone');
    setBusy(true);
    setErr(null);
    try {
      const v = await api.post<BulkView>('/bulk-requests', {
        occasion: f.occasion,
        needDate: f.date,
        people: Number(f.people) > 0 ? Number(f.people) : undefined,
        addressId,
        note: f.note.trim() || undefined,
        items: sum.items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity })),
        others: others.map((r) => ({ name: r.asked.slice(0, 160), quantity: 1 })),
      });
      draft = empty();
      navigation.replace('BulkDetail', { number: v.number });
    } catch (e) {
      setErr(errText(e, l === 'en'));
      setBusy(false);
    }
  };
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={styles.row}>
        <Text style={[styles.h1, { flex: 1 }]}>{d.details}</Text>
        <Button label={d.back} variant="ghost" fullWidth={false} onPress={() => set({ details: false })} />
      </View>
      <Text style={styles.label}>{d.occasion}</Text>
      <View style={styles.chips}>
        {OCCASIONS.map((o) => (
          <Pressable key={o} accessibilityRole="button" accessibilityState={{ selected: f.occasion === o }} style={[styles.chip, f.occasion === o && styles.chipOn]} onPress={() => set({ occasion: o })}>
            <Text style={[styles.chipText, f.occasion === o && styles.chipTextOn]}>{d.occasions[o]}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>
        {d.date}
        {f.date ? `: ${longDay(f.date, l)}` : ''}
      </Text>
      <DayPicker value={f.date} min={min} lang={l} onChange={(date) => set({ date })} />
      <Text style={styles.label}>{d.people}</Text>
      <TextInput accessibilityLabel={d.people} keyboardType="number-pad" maxLength={5} value={f.people} onChangeText={(v) => set({ people: v.replace(/\D/g, '') })} style={styles.input} />
      {signedIn ? (
        <>
          <Text style={styles.label}>{d.address}</Text>
          {(addresses ?? []).map((a) => (
            <Pressable key={a.id} accessibilityRole="radio" aria-checked={addressId === a.id} style={[styles.card, addressId === a.id && styles.cardOn]} onPress={() => setAddressId(a.id)}>
              <Text style={styles.name}>{a.receiverName}</Text>
              <Text style={styles.text}>{[a.line1, a.landmark, a.villageNameHi ?? a.villageName].filter(Boolean).join(', ')}</Text>
            </Pressable>
          ))}
          {addresses ? <Button label={d.addAddress} variant="secondary" onPress={() => setAdding(true)} /> : null}
        </>
      ) : null}
      <Text style={styles.label}>{d.note}</Text>
      <TextInput accessibilityLabel={d.note} multiline maxLength={500} value={f.note} onChangeText={(note) => set({ note })} style={[styles.input, { minHeight: 88 }]} textAlignVertical="top" />
      <Text style={styles.text}>
        {sum.count + others.length} · {d.est} ₹{sum.total} — {d.estNote}
      </Text>
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {signedIn && !ok ? <Text style={styles.text}>{d.need}</Text> : null}
      <Button label={signedIn ? d.send : d.sendLogin} size="lg" loading={busy} disabled={signedIn && !ok} onPress={() => void send()} />
      <JoinCard slug="bada-order" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { padding: space[4], gap: space[3], paddingBottom: 120 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  h1: { fontSize: t.xl, fontFamily: font.bodySemi, color: colors.ink },
  text: { fontSize: t.base, color: colors.ink2 },
  soon: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.em700 },
  label: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.ink, marginTop: space[2] },
  name: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[4], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2, backgroundColor: colors.card },
  chipOn: { borderColor: colors.em700, backgroundColor: colors.em50 },
  chipText: { fontSize: t.base, color: colors.ink },
  chipTextOn: { fontFamily: font.bodySemi, color: colors.em700 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, backgroundColor: colors.card, paddingHorizontal: space[3], fontSize: t.md, color: colors.ink },
  card: { padding: space[3], borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, backgroundColor: colors.card },
  cardOn: { borderColor: colors.em700, backgroundColor: colors.em50 },
  err: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.danger },
});
