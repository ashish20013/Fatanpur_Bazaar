import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { MedItemCard, MedOrderView, MedStoreCard } from '@fb/shared-types';
import { CardPhoto, CardVideo, ServiceReviews } from '../../components/ServiceFeedback';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { Input } from '../../components/Input';
import { JoinButton } from '../../components/JoinButton';
import { AddressPick, Choice, MedPic, RxPhoto, Tick, mmYyyy, rs, styles, useAddresses } from '../../components/medical/bits';
import { Stepper } from '../../components/medical/MedRoom';
import { medDict } from '../../i18n/medical';
import { useAuth } from '../../store/auth';
import { useLang } from '../../store/lang';
import { space } from '../../theme/tokens';

type Bag = { item: MedItemCard; n: number }[];
type Found = { items: MedItemCard[]; total: number };
/** kept while he signs in or looks elsewhere in the app; one store at a time */
let kept: Bag = [];

/** v2 P14g (C204, C205) — medicines of verified stores and a prescription for whichever has it (same as the website /medical). */
export default function MedicalScreen({ navigation, route }: NativeStackScreenProps<CustomerStackParamList, 'Medical'>): React.JSX.Element {
  const lang = useLang().lang === 'en' ? 'en' : 'hi';
  const m = medDict[lang];
  const { user } = useAuth();
  const a = useAddresses(Boolean(user));
  const [stores, setStores] = useState<MedStoreCard[] | null>(null);
  const [found, setFound] = useState<Found>({ items: [], total: 0 });
  const [q, setQ] = useState('');
  const [store, setStore] = useState<number | null>(route.params?.store ?? null); // one store's own link ("our shops" line)
  const [bag, setBag] = useState<Bag>(kept);
  const [swap, setSwap] = useState<MedItemCard | null>(null);
  const [step, setStep] = useState<'list' | 'send' | 'parchi'>('list');
  const [rxId, setRxId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [yes, setYes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const list = useCallback((text: string, storeId: number | null, page = 1) => api.get<Found>(`/med/items?page=${page}&q=${encodeURIComponent(text.trim())}${storeId ? `&store=${storeId}` : ''}`), []);
  const load = useCallback(async () => {
    try {
      const [s, f] = await Promise.all([api.get<MedStoreCard[]>('/med/stores'), list('', route.params?.store ?? null)]);
      setStores(s);
      setFound(f);
      setErr(null);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    }
  }, [lang, list, route.params?.store]);
  useEffect(() => void load(), [load]);
  const find = async (text: string, storeId: number | null, page = 1): Promise<void> => {
    setErr(null);
    setBusy(true);
    try {
      const x = await list(text, storeId, page);
      setFound(page === 1 ? x : { total: x.total, items: [...found.items, ...x.items.filter((i) => !found.items.some((o) => o.id === i.id))] });
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };
  const keep = (b: Bag): void => {
    kept = b;
    setBag(b);
    if (!b.length) setStep('list');
  };
  const count = (id: number): number => bag.find((b) => b.item.id === id)?.n ?? 0;
  const put = (item: MedItemCard, n: number): void => {
    if (n > 0 && bag.length && bag[0]!.item.store.id !== item.store.id) return setSwap(item);
    keep(n <= 0 ? bag.filter((b) => b.item.id !== item.id) : count(item.id) ? bag.map((b) => (b.item.id === item.id ? { ...b, n } : b)) : [...bag, { item, n }]);
  };
  const goods = bag.reduce((x, b) => x + Number(b.item.price) * b.n, 0);
  const needRx = step === 'parchi' || bag.some((b) => b.item.rxRequired);
  const go = (to: 'send' | 'parchi'): void => {
    if (!user) return navigation.navigate('Phone');
    setRxId(null);
    setStep(to);
  };
  const send = async (): Promise<void> => {
    setErr(null);
    setBusy(true);
    try {
      const v =
        step === 'parchi'
          ? await api.post<MedOrderView>('/med/parchi', { rxId, addressId: a.id, note: note.trim() || undefined, consent: true })
          : await api.post<MedOrderView>('/med/orders', { storeId: bag[0]!.item.store.id, items: bag.map((b) => ({ itemId: b.item.id, quantity: b.n })), addressId: a.id, rxId: rxId ?? undefined, note: note.trim() || undefined });
      if (step === 'send') keep([]);
      setStep('list');
      setNote('');
      setRxId(null);
      setYes(false);
      navigation.navigate('MedOrder', { number: v.medNumber });
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };

  if (err && !stores) return <ErrorState message={err} onRetry={() => void load()} />;
  if (step !== 'list') {
    const s = bag[0]?.item.store;
    return (
      <ScrollView key={step} style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
        <Button label={`← ${m.back}`} variant="ghost" onPress={() => setStep('list')} />
        {step === 'send' && s ? (
          <View style={styles.card}>
            <Text style={styles.h2}>{m.yourOrder}</Text>
            <Text style={styles.help}>{m.from(s.name)}</Text>
            {bag.map((b) => (
              <View key={b.item.id} style={[styles.between, styles.line, { flexDirection: 'row' }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.strong}>{b.item.name}</Text>
                  <Text style={styles.help}>
                    {b.item.pack} · ₹{rs(b.item.price)}
                  </Text>
                </View>
                <Stepper label={b.item.name} m={m} n={b.n} onChange={(n) => put(b.item, n)} />
              </View>
            ))}
            <View style={styles.between}>
              <Text style={styles.text}>{m.fee}</Text>
              <Text style={styles.text}>₹{rs(s.deliveryFee)}</Text>
            </View>
            <View style={styles.between}>
              <Text style={styles.h2}>{m.total}</Text>
              <Text style={styles.h2}>₹{rs(goods + Number(s.deliveryFee))}</Text>
            </View>
          </View>
        ) : (
          <View style={{ gap: space[1] }}>
            <Text style={styles.h1}>{m.parchiTitle}</Text>
            <Text style={styles.help}>{m.parchiLead}</Text>
          </View>
        )}
        {needRx ? (
          <View style={styles.card}>
            {step === 'send' ? <Text style={styles.text}>{m.rxNeed}</Text> : null}
            <RxPhoto lang={lang} value={rxId} onChange={setRxId} />
          </View>
        ) : null}
        <AddressPick lang={lang} a={a} />
        <Input label={m.note} placeholder={m.noteHint} maxLength={300} value={note} onChangeText={setNote} />
        {step === 'parchi' ? <Tick label={m.consentParchi} on={yes} onChange={setYes} /> : null}
        <Button label={step === 'parchi' ? m.send : m.placeIt} size="lg" loading={busy} disabled={!a.id || (needRx && !rxId) || (step === 'parchi' && !yes)} onPress={() => void send()} />
        {step === 'parchi' ? <Text style={styles.small}>{m.parchiPay}</Text> : null}
        {err ? <Text style={styles.err}>{err}</Text> : null}
      </ScrollView>
    );
  }
  return (
    <View style={styles.screen}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.pad, bag.length ? null : { paddingBottom: space[8] * 3 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <JoinButton role="SELLER" category={{ slug: 'medical-store', name: m.title }} label={m.join} />
        <Text style={styles.h1}>{m.title}</Text>
        <Text style={styles.help}>{m.lead}</Text>
        <View style={[styles.card, styles.hot]}>
          <Text style={styles.h2}>{m.parchiTitle}</Text>
          <Text style={styles.text}>{m.parchiLead}</Text>
          <Button label={m.parchiOpen} onPress={() => go('parchi')} />
        </View>
        <Input label={m.search} value={q} maxLength={60} onChangeText={setQ} />
        <Button label={m.find} variant="secondary" loading={busy} onPress={() => void find(q, store)} />
        {(stores?.length ?? 0) > 1 ? (
          <View style={styles.row}>
            {[{ id: 0, name: m.all, isOpen: true }, ...stores!].map((s) => (
              <Choice
                key={s.id}
                label={`${s.name}${s.isOpen ? '' : ` · ${m.shut}`}`}
                on={(store ?? 0) === s.id}
                onPress={() => {
                  setStore(s.id || null);
                  void find(q, s.id || null);
                }}
              />
            ))}
          </View>
        ) : null}
        {err ? <Text style={styles.err}>{err}</Text> : null}
        {stores && !found.items.length ? <Text style={[styles.card, styles.text]}>{stores.length ? m.none : m.noneYet}</Text> : null}
        {found.items.map((i) => (
          <View key={i.id} style={styles.card}>
            <View style={{ flexDirection: 'row', gap: space[3] }}>
              <CardPhoto photo={i.photo} alt={i.name} fallback={<MedPic form={i.form} />} />
              <View style={{ flex: 1 }}>
                <View style={styles.between}>
                  <Text style={[styles.strong, { flex: 1 }]}>{i.name}</Text>
                  <Text style={styles.strong}>₹{rs(i.price)}</Text>
                </View>
                <Text style={styles.help}>{i.salt}</Text>
                <Text style={styles.small}>
                  {i.company} · {i.pack} · {m.expiry} {mmYyyy(i.expiry)}
                </Text>
              </View>
            </View>
            <CardVideo video={i.video} lang={lang} />
            <View style={styles.between}>
              <View style={{ flex: 1 }}>
                <Text style={styles.strong}>{i.store.name}</Text>
                <Text style={i.rxRequired ? styles.warn : styles.ok}>{i.rxRequired ? m.rx : m.noRx}</Text>
              </View>
              {!i.store.isOpen || !i.inStock ? (
                <Text style={styles.help}>{i.store.isOpen ? m.gone : m.shut}</Text>
              ) : count(i.id) ? (
                <Stepper label={i.name} m={m} n={count(i.id)} onChange={(n) => put(i, n)} />
              ) : (
                <Button label={m.add} variant="secondary" fullWidth={false} onPress={() => put(i, 1)} />
              )}
            </View>
            {swap?.id === i.id ? (
              <View style={[styles.card, styles.hot]}>
                <Text style={styles.text}>{m.swap(bag[0]?.item.store.name ?? '')}</Text>
                <Button
                  label={m.swapYes}
                  onPress={() => {
                    keep([{ item: i, n: 1 }]);
                    setSwap(null);
                  }}
                />
                <Button label={m.swapNo} variant="ghost" onPress={() => setSwap(null)} />
              </View>
            ) : null}
          </View>
        ))}
        {found.items.length < found.total ? <Button label={m.more} variant="ghost" loading={busy} onPress={() => void find(q, store, Math.floor(found.items.length / 24) + 1)} /> : null}
        {stores?.length ? <Text style={styles.h2}>{m.stores}</Text> : null}
        {stores?.map((s) => (
          <View key={s.id} style={styles.card}>
            <Text style={styles.strong}>
              {s.name}
              {s.isOpen ? '' : ` · ${m.shut}`}
            </Text>
            {s.address ? <Text style={styles.help}>{s.address}</Text> : null}
            <Text style={styles.small}>
              {m.licence} {s.licenceNo} · {m.pharmacist} {s.pharmacist}
            </Text>
            <CardPhoto photo={s.photo} alt={s.name} />
            <CardVideo video={s.video} lang={lang} />
            <ServiceReviews lang={lang} subject="SELLER" id={s.id} rating={s.rating} />
          </View>
        ))}
        <Text style={[styles.card, styles.help]}>{m.emergency}</Text>
        <Text style={styles.small}>{m.notSeller}</Text>
      </ScrollView>
      {bag.length ? (
        <View style={[styles.card, styles.hot, styles.between, { flexDirection: 'row', margin: space[3] }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.strong}>{m.bagLine(bag.reduce((x, b) => x + b.n, 0), rs(goods))}</Text>
            <Text style={styles.small} numberOfLines={1}>
              {m.from(bag[0]!.item.store.name)}
            </Text>
          </View>
          <Button label={m.next} fullWidth={false} onPress={() => go('send')} />
        </View>
      ) : null}
    </View>
  );
}
