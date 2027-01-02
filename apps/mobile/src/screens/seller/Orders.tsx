import React, { useCallback, useEffect, useRef, useState } from 'react';
import { WorkSwitch } from '../../components/WorkSwitch';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { SellerHome, SellerMoney, SellerTask } from '@fb/shared-types';
import { listingWords, sayStamp } from '@fb/shared-types';
import { api, ApiError, errText } from '../../services/api';
import { onAlert } from '../../services/socket';
import { Button } from '../../components/Button';
import { RingSetupLink } from '../../components/RingSetup';
import { EmptyState, ErrorState } from '../../components/EmptyState';
import { ListRowSkeleton } from '../../components/Skeleton';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { useLang } from '../../store/lang';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { SellerStackParamList } from '../../navigation/SellerStack';
import { useSettings } from '../../store/settings';
import { medDict } from '../../i18n/medical';
import { careDict } from '../../i18n/care';
import { useAppMode } from '../../navigation/RoleNavigator';
import { shopDict } from '../../i18n/shop';
import { shopKycDict } from '../../i18n/shopKyc';
import { ShopPinField, type ShopPin } from '../../components/ShopPinField';
import { KycDocs } from '../../components/KycDocs';
import { SellerItems } from '../../components/seller/SellerItems';
import { TalkButtons } from '../../components/TalkButtons';

/**
 * v2 P7a — the shop's panel: new orders (the phone rings through the push alert, and here it vibrates
 * while the screen is open), "पैक करना शुरू करें", "पिकअप के लिए तैयार". Items and order numbers only —
 * never the customer's number or address.
 */
export default function SellerOrdersScreen({ navigation, route }: NativeStackScreenProps<SellerStackParamList, 'SellerOrders'>): React.JSX.Element {
  const { staffLang, setStaffLang } = useLang();
  const lang = staffLang ?? 'hi';
  const d = shopDict[lang];
  const { switchTo } = useAppMode();
  const [tab, setTab] = useState<'open' | 'done' | 'money' | 'items'>(route.params?.tab ?? 'open');
  useEffect(() => {
    if (route.params?.tab) setTab(route.params.tab); // a notification about his goods
  }, [route.params]);
  const [money, setMoney] = useState<SellerMoney | null>(null);
  const [home, setHome] = useState<SellerHome | null>(null);
  const [rows, setRows] = useState<SellerTask[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noShop, setNoShop] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const { medicalOn, labsOn, hospitalOn } = useSettings();
  const k = shopKycDict[lang];
  const [pin, setPin] = useState<ShopPin | null>(null);
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const savePin = async (): Promise<void> => {
    if (!pin) return;
    try {
      await api.put('/seller/pin', { lat: pin.lat, lng: pin.lng, deviceFixId: pin.deviceFixId });
      setPin(null);
      setPinMsg(k.pinSaved);
      setHome(await api.get<SellerHome>('/seller/home'));
    } catch (e) {
      setError(errText(e));
    }
  };

  const load = useCallback(async (): Promise<void> => {
    try {
      if (tab === 'items') {
        setHome(await api.get<SellerHome>('/seller/home'));
        return;
      }
      if (tab === 'money') {
        const [h, m] = await Promise.all([api.get<SellerHome>('/seller/home'), api.get<SellerMoney>('/seller/money')]);
        setHome(h);
        setMoney(m);
        setRows([]);
        setError(null);
        return;
      }
      const [h, list] = await Promise.all([api.get<SellerHome>('/seller/home'), api.get<SellerTask[]>(`/seller/orders?scope=${tab}`)]);
      setHome(h);
      setRows(list);
      setError(null);
      if (tab === 'open') {
        const news = list.filter((r) => r.status === 'NEW').map((r) => r.orderNumber);
        if (seen.current && news.some((n) => !seen.current!.has(n))) Vibration.vibrate([0, 400, 200, 400]);
        seen.current = new Set([...(seen.current ?? []), ...news]);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNoShop(true);
      else setError(errText(e));
    }
  }, [tab]);

  useEffect(() => {
    setRows(null);
    void load();
    const off = onAlert('seller.order', () => void load());
    const timer = setInterval(() => void load(), 20_000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, [load]);

  const act = async (no: string, what: 'start' | 'ready'): Promise<void> => {
    setBusy(no + what);
    try {
      await api.post(`/seller/orders/${no}/${what}`, {});
      await load();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const label = (s: SellerTask['status']): string => (s === 'NEW' ? d.statusNew : s === 'ACCEPTED' ? d.statusAccepted : s === 'READY' ? d.statusReady : d.statusCancelled);

  const header = (
    <View style={styles.head}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{d.title}</Text>
          {home ? <Text style={styles.sub}>{home.shop.name}</Text> : null}
        </View>
        <Pressable accessibilityRole="button" onPress={() => setStaffLang(lang === 'hi' ? 'en' : 'hi')} style={styles.chip}>
          <Text style={styles.chipText}>{d.lang}</Text>
        </Pressable>
      </View>
      {home ? (
        <View style={styles.pills}>
          <Text style={[styles.pill, styles.pillNew]}>{d.newCount(home.counts.new)}</Text>
          <Text style={styles.pill}>{d.packingCount(home.counts.packing)}</Text>
          <Text style={styles.pill}>{d.readyToday(home.counts.readyToday)}</Text>
          <Text style={[styles.pill, styles.pillMoney]}>{d.grossToday(home.grossToday)}</Text>
          <Text style={styles.pill} onPress={() => setTab('money')} accessibilityRole="button">{d.due(home.due)}</Text>
        </View>
      ) : null}
      {home?.care && (home.care === 'HOSPITAL' ? hospitalOn : labsOn) ? <Button label={careDict[lang === 'en' ? 'en' : 'hi'][home.care === 'HOSPITAL' ? 'toHosp' : 'toPanel']} onPress={() => navigation.navigate('LabDesk')} /> : null}
      {home?.medical && medicalOn ? <Button label={medDict[lang === 'en' ? 'en' : 'hi'].toPanel} onPress={() => navigation.navigate('MedDesk')} /> : null}
      <View style={styles.row}>
        {(['open', 'done', 'money', 'items'] as const).map((k) => (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)} style={[styles.tab, tab === k && styles.tabOn]}>
            <Text style={[styles.tabText, tab === k && styles.tabTextOn]}>{k === 'open' ? d.open : k === 'done' ? d.done : k === 'money' ? d.money : d.myItems}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {tab === 'items' ? <SellerItems lang={lang === 'en' ? 'en' : 'hi'} desk={home?.medical && medicalOn ? { label: listingWords[lang === 'en' ? 'en' : 'hi'].medHere, open: () => navigation.navigate('MedDesk') } : home?.care && (home.care === 'HOSPITAL' ? hospitalOn : labsOn) ? { label: listingWords[lang === 'en' ? 'en' : 'hi'].careHere, open: () => navigation.navigate('LabDesk') } : null} /> : null}
      {tab === 'money' && money ? (
        <View style={{ gap: space[2] }}>
          <View style={styles.card}>
            <Text style={styles.item}>
              {k.shopPlace}: {home?.pin ? `${home.pin.lat}, ${home.pin.lng}` : k.notSet}
            </Text>
            <ShopPinField lang={lang} value={pin} onChange={setPin} start={home?.pin ? { lat: Number(home.pin.lat), lng: Number(home.pin.lng) } : null} />
            {pin ? <Button label={k.pinSave} onPress={() => void savePin()} /> : null}
            {pinMsg ? <Text style={styles.left}>{pinMsg}</Text> : null}
          </View>
          <KycDocs lang={lang} />
          <View style={styles.card}>
            <Text style={styles.no}>{d.due(money.due)}</Text>
            <Text style={styles.meta}>{d.paidTotal(money.paidTotal)} · {d.commission(money.commissionPct)}</Text>
            <Text style={styles.meta}>{d.dueHelp}</Text>
          </View>
          {money.rows.length === 0 ? <Text style={styles.meta}>{d.noMoney}</Text> : null}
          {money.rows.map((r, i) => (
            <View key={i} style={styles.card}>
              <View style={styles.row}>
                <Text style={[styles.item, { flex: 1, fontWeight: '700' }]}>{r.kind === 'PAYOUT' ? d.payout : r.kind === 'ADJUST' ? d.adjust : d.sale(r.orderNumber ?? '')}</Text>
                <Text style={[styles.item, { fontWeight: '700' }]}>₹{r.net}</Text>
              </View>
              <Text style={styles.meta}>
                {sayStamp(r.at, lang)}
                {r.kind === 'SALE' ? ` · ${d.saleLine(r.gross, r.commission, r.net)}` : r.reference ? ` · UTR ${r.reference}` : ''}
                {r.kind !== 'PAYOUT' ? ` · ${r.paid ? d.paid : d.pending}` : ''}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  if (noShop) {
    return (
      <SafeAreaView style={styles.safe}>
        <EmptyState title={d.noShop} actionLabel={d.shopAsCustomer} onAction={() => switchTo('customer')} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <FlatList
        data={tab === 'items' ? [] : (rows ?? [])}
        keyExtractor={(r) => r.orderNumber}
        ListHeaderComponent={header}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
        ListEmptyComponent={tab === 'money' || tab === 'items' ? undefined : rows === null ? (error ? <ErrorState message={error} onRetry={() => void load()} /> : <ListRowSkeleton />) : tab === 'open' && home?.listed === 0 && !home.medical && !home.care ? <EmptyState title={d.addFirst} actionLabel={d.addBtn} onAction={() => setTab('items')} /> : <EmptyState title={tab === 'open' ? d.none : d.noneDone} />}
        ListFooterComponent={<View style={{ gap: space[4], marginTop: space[4] }}><RingSetupLink /><WorkSwitch /><Button variant="ghost" label={d.shopAsCustomer} onPress={() => switchTo('customer')} /></View>}
        contentContainerStyle={styles.list}
        renderItem={({ item: r }) => (
          <View style={[styles.card, r.status === 'NEW' && styles.cardNew]}>
            <View style={styles.row}>
              <Text style={styles.no}>{r.orderNumber}</Text>
              <Text style={styles.status}>{label(r.status)}</Text>
            </View>
            <Text style={styles.meta}>
              {sayStamp(r.createdAt, lang)}
              {r.village ? ` · ${r.village}` : ''} · {d.items(r.items.length)} · ₹{r.gross}
            </Text>
            {r.items.map((i, n) => (
              <Text key={n} style={styles.item}>• {i.name} — {i.quantity} × {i.unit}</Text>
            ))}
            {r.status === 'NEW' && r.acceptMinutesLeft !== null ? (
              <Text style={[styles.left, r.acceptMinutesLeft <= 0 && styles.late]}>{d.minutesLeft(r.acceptMinutesLeft)}</Text>
            ) : null}
            {tab === 'open' ? <TalkButtons lang={lang === 'en' ? 'en' : 'hi'} what="shop" refNo={r.orderNumber} onChat={(id) => navigation.navigate('SellerChat', { id })} /> : null}
            {tab === 'open' ? (
              <View style={styles.actions}>
                {r.status === 'NEW' ? <Button variant="secondary" label={d.start} loading={busy === r.orderNumber + 'start'} disabled={busy !== null} onPress={() => void act(r.orderNumber, 'start')} /> : null}
                <Button label={d.ready} loading={busy === r.orderNumber + 'ready'} disabled={busy !== null} onPress={() => void act(r.orderNumber, 'ready')} />
              </View>
            ) : null}
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  list: { padding: space[4], gap: space[3], paddingBottom: space[8] },
  head: { gap: space[3], marginBottom: space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  title: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  sub: { fontSize: t.body, color: colors.ink2 },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  chipText: { fontSize: t.sm, color: colors.ink2, fontWeight: '600' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pill: { fontSize: t.sm, color: colors.ink2, backgroundColor: colors.paper2, borderRadius: radius.sm, paddingHorizontal: space[3], paddingVertical: space[1], overflow: 'hidden' },
  pillNew: { backgroundColor: colors.au50, color: colors.au700, fontWeight: '700' },
  pillMoney: { backgroundColor: colors.em50, color: colors.em700, fontWeight: '700' },
  tab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, borderWidth: 1, borderColor: colors.line },
  tabOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  tabText: { fontSize: t.body, color: colors.ink2, fontWeight: '600' },
  tabTextOn: { color: '#FFFFFF' },
  err: { fontSize: t.body, color: colors.danger },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[4], gap: space[2], borderWidth: 1, borderColor: colors.line },
  cardNew: { borderColor: colors.au300, borderWidth: 2 },
  no: { flex: 1, fontSize: t.lg, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  status: { fontSize: t.sm, fontWeight: '600', color: colors.ink2 },
  meta: { fontSize: t.sm, color: colors.ink3 },
  item: { fontSize: t.body, color: colors.ink },
  left: { fontSize: t.sm, fontWeight: '700', color: colors.au700 },
  late: { color: colors.danger },
  actions: { gap: space[2], marginTop: space[1] },
});
