import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, Text, Vibration, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MED_FORMS, medTripWords, sayDay, type MedForm, type MedItemMine, type MedOrderListItem, type MedStoreMine } from '@fb/shared-types';
import { PhotoPick } from '../../components/ServiceFeedback';
import type { SellerStackParamList } from '../../navigation/SellerStack';
import { api, errText } from '../../services/api';
import { onSocketEvent } from '../../services/socket';
import { Button } from '../../components/Button';
import { ErrorState } from '../../components/EmptyState';
import { Input } from '../../components/Input';
import { KycDocs } from '../../components/KycDocs';
import { Choice, MedPic, MonthInput, Tick, mmYyyy, moneyText, monthOk, rs, styles, type L } from '../../components/medical/bits';
import { MedOrderRows } from '../../components/medical/MedRoom';
import { medDict } from '../../i18n/medical';
import { useLang } from '../../store/lang';
import { space } from '../../theme/tokens';
import { usePull } from '../../hooks/usePull';

type Tab = 'orders' | 'items' | 'setup';

/** v2 P14g — the medical store's desk on the phone: orders, prescriptions, its medicines (same as the website /seller/dawa). */
export default function MedDeskScreen({ navigation }: NativeStackScreenProps<SellerStackParamList, 'MedDesk'>): React.JSX.Element {
  const lang: L = useLang().staffLang === 'en' ? 'en' : 'hi';
  const m = medDict[lang];
  const [s, setS] = useState<MedStoreMine | null>(null);
  const [orders, setOrders] = useState<MedOrderListItem[]>([]);
  const [tab, setTab] = useState<Tab>('orders');
  const [edit, setEdit] = useState<MedItemMine | 'new' | null>(null);
  const [fee, setFee] = useState('');
  const [mins, setMins] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const load = useCallback(async () => {
    try {
      const list = await api.get<MedOrderListItem[]>('/seller/med/orders');
      const news = list.filter((o) => ['OPEN', 'PLACED'].includes(o.status)).map((o) => o.medNumber);
      if (seen.current && news.some((n) => !seen.current!.has(n))) Vibration.vibrate([0, 400, 200, 400]);
      seen.current = new Set([...(seen.current ?? []), ...news]);
      setOrders(list);
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang === 'en') });
    }
  }, [lang]);
  const pull = usePull(load);
  useEffect(() => {
    void api.get<MedStoreMine>('/seller/med/store').then(
      (x) => {
        setS(x);
        setFee(rs(x.deliveryFee));
        setMins(String(x.deliveryMin));
      },
      (e) => setMsg({ ok: false, text: errText(e, lang === 'en') }),
    );
    void load();
    const off = onSocketEvent('med.update', () => void load());
    const back = navigation.addListener('focus', () => void load());
    const i = setInterval(() => AppState.currentState === 'active' && void load(), 20_000);
    return () => {
      off();
      back();
      clearInterval(i);
    };
  }, [load, lang, navigation]);
  const run = async (fn: () => Promise<MedStoreMine>): Promise<boolean> => {
    setMsg(null);
    setBusy(true);
    try {
      setS(await fn());
      setMsg({ ok: true, text: m.saved });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang === 'en') });
      return false;
    } finally {
      setBusy(false);
    }
  };
  if (!s) return msg ? <ErrorState message={msg.text} onRetry={() => navigation.replace('MedDesk')} /> : <Text style={[styles.text, { padding: space[4] }]}>…</Text>;
  const saveStore = (isOpen: boolean): Promise<boolean> => run(() => api.put<MedStoreMine>('/seller/med/store', { isOpen, deliveryFee: Number(fee || 0), deliveryMin: Number(mins || 60) }));
  const change = (id: number, what: string): void => void run(() => api.post<MedStoreMine>(`/seller/med/items/${id}/change`, { do: what }));
  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
      <Text style={styles.h1}>{s.name}</Text>
      {s.stopped ? <Text style={[styles.card, styles.err]}>{s.stopped}</Text> : null}
      <View style={styles.card}>
        <Tick label={m.isOpen} on={s.isOpen} onChange={(v) => void saveStore(v)} />
        <Text style={styles.small}>{m.isOpenHelp}</Text>
        <PhotoPick lang={lang} subject="SELLER" id={s.id} name={s.name} />
      </View>
      <View style={styles.row}>
        {(['orders', 'items', 'setup'] as const).map((k) => (
          <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)} style={[styles.choice, tab === k && styles.choiceOn]}>
            <Text style={[styles.text, tab === k && styles.strong]}>
              {m[k]}
              {k === 'items' ? ` (${s.items.length})` : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      {msg ? <Text style={msg.ok ? styles.ok : styles.err}>{msg.text}</Text> : null}
      {tab === 'orders' ? (
        orders.length ? <MedOrderRows lang={lang} items={orders} onOpen={(number) => navigation.navigate('SellerMedOrder', { number })} /> : <Text style={[styles.card, styles.help]}>{m.noOrders}</Text>
      ) : tab === 'items' ? (
        <>
          {edit ? (
            <ItemForm
              key={edit === 'new' ? 0 : edit.id}
              lang={lang}
              it={edit === 'new' ? null : edit}
              busy={busy}
              onClose={() => setEdit(null)}
              onSave={(b) => void run(() => (edit === 'new' ? api.post<MedStoreMine>('/seller/med/items', b) : api.put<MedStoreMine>(`/seller/med/items/${edit.id}`, b))).then((ok) => ok && setEdit(null))}
            />
          ) : (
            <Button label={m.itemAdd} onPress={() => setEdit('new')} />
          )}
          {s.items.length ? null : <Text style={[styles.card, styles.help]}>{m.itemNone}</Text>}
          {s.items.map((i) => (
            <View key={i.id} style={styles.card}>
              <View style={{ flexDirection: 'row', gap: space[3] }}>
                <MedPic form={i.form} size={40} />
                <View style={{ flex: 1 }}>
                  <View style={styles.between}>
                    <Text style={[styles.strong, { flex: 1 }]}>{i.name}</Text>
                    <Text style={styles.strong}>₹{rs(i.price)}</Text>
                  </View>
                  <Text style={styles.help}>
                    {i.salt} · {i.pack}
                  </Text>
                  <Text style={styles.small}>
                    {m.left(i.stockQty)} · {m.expiry} {mmYyyy(i.expiry)} · {i.rxRequired ? m.rx : m.noRx}
                  </Text>
                  <Text style={i.status === 'LIVE' && i.isOn ? styles.ok : styles.warn}>
                    {i.isOn ? m.itemSt[i.status] : m.isOff}
                    {i.reason ? `: ${i.reason}` : ''}
                  </Text>
                </View>
              </View>
              <PhotoPick lang={lang} subject="MED_ITEM" id={i.id} name={i.name} />
              <View style={{ flexDirection: 'row', gap: space[2] }}>
                <View style={{ flex: 1 }}>
                  <Button label={m.edit} variant="secondary" size="sm" disabled={busy} onPress={() => setEdit(i)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button label={i.isOn ? m.off : m.on} variant="ghost" size="sm" disabled={busy} onPress={() => change(i.id, i.isOn ? 'OFF' : 'ON')} />
                </View>
                {i.isOn ? null : (
                  <View style={{ flex: 1 }}>
                    <Button label={m.remove} variant="ghost" size="sm" disabled={busy} onPress={() => change(i.id, 'REMOVE')} />
                  </View>
                )}
              </View>
            </View>
          ))}
        </>
      ) : (
        <>
          <View style={styles.card}>
            {s.byRider ? <Text style={styles.help}>{medTripWords[lang].riderFee}</Text> : <Input label={m.feeLabel} keyboardType="number-pad" maxLength={3} value={fee} onChangeText={(x) => setFee(x.replace(/\D/g, ''))} />}
            <Input label={m.minLabel} keyboardType="number-pad" maxLength={4} value={mins} onChangeText={(x) => setMins(x.replace(/\D/g, ''))} />
            <Button label={m.save} loading={busy} disabled={Number(mins) < 15} onPress={() => void saveStore(s.isOpen)} />
          </View>
          <View style={styles.card}>
            <Text style={styles.strong}>
              {m.licence} {s.licenceNo}
            </Text>
            <Text style={styles.text}>{m.till(`${sayDay(s.licenceTill, lang)} ${s.licenceTill.slice(0, 4)}`)}</Text>
            <Text style={styles.text}>
              {m.pharmacist} {s.pharmacist} · {s.pharmacistReg}
            </Text>
          </View>
          <Text style={styles.h2}>{m.newLicence}</Text>
          <KycDocs lang={lang} kinds={['DRUG_LICENCE', 'PHARMACIST', 'SHOP_PHOTO', 'GST', 'PAN', 'AADHAAR']} />
        </>
      )}
    </ScrollView>
  );
}

type F = { name: string; salt: string; company: string; form: MedForm; pack: string; price: string; stock: string; rx: boolean; expiry: string; oath: boolean };
function ItemForm({ lang, it, busy, onSave, onClose }: { lang: L; it: MedItemMine | null; busy: boolean; onSave: (b: unknown) => void; onClose: () => void }): React.JSX.Element {
  const m = medDict[lang];
  const [f, setF] = useState<F>(it ? { name: it.name, salt: it.salt, company: it.company, form: it.form, pack: it.pack, price: rs(it.price), stock: String(it.stockQty), rx: it.rxRequired, expiry: it.expiry, oath: false } : { name: '', salt: '', company: '', form: 'TABLET', pack: '', price: '', stock: '', rx: true, expiry: '', oath: false });
  const ok = [f.name, f.salt, f.company].every((x) => x.trim().length >= 2) && f.pack.trim() && Number(f.price) >= 1 && f.stock !== '' && monthOk(f.expiry) && f.oath;
  return (
    <View style={styles.card}>
      <Input label={m.medName} maxLength={120} value={f.name} onChangeText={(name) => setF({ ...f, name })} />
      <Input label={m.salt} placeholder={m.saltHint} maxLength={200} value={f.salt} onChangeText={(salt) => setF({ ...f, salt })} />
      <Input label={m.company} maxLength={100} value={f.company} onChangeText={(company) => setF({ ...f, company })} />
      <Input label={m.pack} maxLength={60} value={f.pack} onChangeText={(pack) => setF({ ...f, pack })} />
      <Input label={m.price} keyboardType="decimal-pad" value={f.price} onChangeText={(x) => setF({ ...f, price: moneyText(x) })} />
      <Input label={m.stock} keyboardType="number-pad" maxLength={5} value={f.stock} onChangeText={(x) => setF({ ...f, stock: x.replace(/\D/g, '') })} />
      <MonthInput label={m.expMonth} value={f.expiry} onChange={(expiry) => setF({ ...f, expiry })} />
      <Text style={styles.strong}>{m.form}</Text>
      <View style={styles.row}>
        {MED_FORMS.map((x) => (
          <Choice key={x} label={m.forms[x]} on={f.form === x} onPress={() => setF({ ...f, form: x })} />
        ))}
      </View>
      <Text style={styles.strong}>{m.rxAsk}</Text>
      <Choice label={m.rxYes} on={f.rx} onPress={() => setF({ ...f, rx: true })} />
      <Choice label={m.rxNoOpt} on={!f.rx} onPress={() => setF({ ...f, rx: false })} />
      {f.rx ? null : <Text style={styles.help}>{m.rxNoHelp}</Text>}
      <Tick label={m.itemOath} on={f.oath} onChange={(oath) => setF({ ...f, oath })} />
      <Button label={m.itemSave} size="lg" loading={busy} disabled={!ok} onPress={() => onSave({ name: f.name.trim(), salt: f.salt.trim(), company: f.company.trim(), form: f.form, pack: f.pack.trim(), price: Number(f.price), stockQty: Number(f.stock), rxRequired: f.rx, expiry: f.expiry, consent: true })} />
      <Button label={m.close} variant="ghost" onPress={onClose} />
    </View>
  );
}
