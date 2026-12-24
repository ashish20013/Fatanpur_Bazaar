import React, { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { chosen, pickRow, setRowQty, spokenMoney, startRows, undecided, type ListOption, type ListParse, type ListRow } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { cancelListening, listen, stopListening, type SpeechProblem } from '../../services/speech';
import { assetUrl } from '../../config';
import { toneFor } from '../../theme/tones';
import { Button } from '../../components/Button';
import { ColourArt } from '../../components/Icon';
import { useAuth } from '../../store/auth';
import { useCart } from '../../store/cart';
import { useLang, useName } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { PhotoList } from '../../components/PhotoList';
import { GuideBar } from '../../components/GuideBar';
import { voiceGuideDict } from '../../i18n/voiceGuide';
import { bulkDict } from '../../i18n/bulk';
import { listShopDict } from '../../i18n/listShop';
import { JoinCard } from '../../components/JoinCard';
import { colors, font, radius, space, type as t } from '../../theme/tokens';

/** The list survives the trip to the login screen and back (memory only: closing the app forgets it). */
export interface ListDraft {
  text: string;
  rows: ListRow[] | null;
}
let draft: ListDraft = { text: '', rows: null };

/** v2 P11d — the same reading and checking for a big order: nothing goes to the cart, unknown goods stay in the list. */
export interface BulkMode {
  draft: ListDraft;
  onDraft: (d: ListDraft) => void;
  onNext: () => void;
  top: React.ReactNode;
}

/** The picture carries the row for someone who reads slowly. */
function Photo({ o }: { o: ListOption }): React.JSX.Element {
  const uri = assetUrl(o.image);
  const tone = toneFor(o.family);
  return (
    <View style={[styles.photo, !uri && { backgroundColor: tone.bg }]}>
      {uri ? <Image source={{ uri }} style={styles.photoImg} resizeMode="contain" /> : <ColourArt name={o.icon ?? 'basket'} fallback="basket" size={28} color={tone.fg} />}
    </View>
  );
}

/** v2 P11b (C167, A45) — say or write a list → check → cart; same steps and words as the website's /list. */
export default function ListShopScreen({ navigation, route }: NativeStackScreenProps<CustomerStackParamList, 'ListShop'>): React.JSX.Element {
  return <ListShopView navigation={navigation} photo={route.params?.photo ?? null} />;
}

export function ListShopView({ navigation, bulk, photo }: { navigation: Pick<NativeStackScreenProps<CustomerStackParamList>['navigation'], 'navigate'>; bulk?: BulkMode; photo: number | null }): React.JSX.Element {
  const { lang } = useLang();
  const l = lang === 'en' ? 'en' : 'hi';
  const d = listShopDict[l];
  const b = bulkDict[l];
  const pick = useName();
  const { status } = useAuth();
  const { addMany } = useCart();
  const { listVoiceOn, photoOn } = useSettings();
  const [text, setText] = useState((bulk?.draft ?? draft).text);
  const [rows, setRows] = useState<ListRow[] | null>((bulk?.draft ?? draft).rows);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [hearing, setHearing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const alive = useRef(true);
  useEffect(() => {
    if (bulk) bulk.onDraft({ text, rows });
    else draft = { text, rows };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, rows]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancelListening();
    };
  }, []);
  const name = (o: ListOption): string => pick(o.name, o.nameHi);
  const patch = (i: number, r: ListRow): void => setRows((rs) => rs && rs.map((x, k) => (k === i ? r : x)));

  // v2 P11e — a list read from a photo joins what is already here; nothing he had is lost
  const fromPhoto = (s: string): void => {
    setText((x) => (x.trim() && !x.includes(s) ? `${x.trim()}\n${s}` : s).slice(0, 1000));
  };
  // opened from the notification while the check screen is up: back to the box, where the photo's list goes in
  useEffect(() => {
    if (!photo || !rows) return;
    setText(rows.filter((r) => !r.skip).map((r) => r.asked).join('\n'));
    setRows(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo]);

  const speak = async (): Promise<void> => {
    setNote(null);
    setHearing('');
    try {
      const s = await listen(l, (x) => alive.current && setHearing(x));
      if (alive.current) setText((x) => (x.trim() ? `${x.trim()}\n${s}` : s).slice(0, 1000));
    } catch (p) {
      if (alive.current) setNote((p as SpeechProblem) === 'UNSUPPORTED' ? d.noVoice : (p as SpeechProblem) === 'DENIED' ? d.denied : d.nothingHeard);
    } finally {
      if (alive.current) setHearing(null);
    }
  };
  const show = async (): Promise<void> => {
    setBusy(true);
    setNote(null);
    setFailed([]);
    try {
      const r = await api.post<ListParse>('/shopping/parse', { text, bulk: bulk ? true : undefined });
      if (r.lines.length) setRows(startRows(r.lines));
      else setNote(d.empty);
    } catch (e) {
      setNote(errText(e, l === 'en'));
    } finally {
      setBusy(false);
    }
  };
  const sum = chosen(rows ?? []);
  const waiting = undecided(rows ?? []);
  const add = async (): Promise<void> => {
    if (status !== 'authenticated') return navigation.navigate('Phone');
    setBusy(true);
    setNote(null);
    try {
      const bad = await addMany(sum.items);
      if (!bad.length) {
        draft = { text: '', rows: null };
        navigation.navigate('Tabs', { screen: 'Cart' });
        return;
      }
      const names = new Map((rows ?? []).flatMap((x) => x.options.map((o) => [o.productId, name(o)] as const)));
      setFailed(bad.map((f) => `${names.get(f.productId) ?? ''} — ${l === 'en' ? f.reasonEn : f.reason}`));
      setNote(d.added);
    } catch (e) {
      setNote(errText(e, l === 'en'));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  // v2 P11c — read back what was understood, so somebody who does not read can still check it
  const v = voiceGuideDict[l];
  const missing = (rows ?? []).filter((r) => !r.options.length && !r.skip).length;
  const readBack = [
    sum.count ? v.listCheck((rows ?? []).flatMap((r) => (r.pick === null ? [] : [v.listItem(name(r.options[r.pick]!), r.qty, r.options[r.pick]!.pack)])).join('। '), spokenMoney(sum.total, l)) : '',
    waiting ? v.listLeft(waiting) : '',
    missing ? v.listMissing(missing) : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (!rows)
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {bulk ? (
          bulk.top
        ) : (
          <>
            <Text style={styles.h1}>{d.title}</Text>
            <Text style={styles.text}>{d.intro}</Text>
          </>
        )}
        {hearing === null ? <GuideBar text={v.list} step="write" /> : null}
        <Text style={styles.label}>{d.field}</Text>
        <TextInput accessibilityLabel={d.field} multiline maxLength={1000} value={text} onChangeText={setText} style={styles.input} textAlignVertical="top" />
        <Text style={styles.muted}>{d.example}</Text>
        {listVoiceOn ? (
          hearing === null ? (
            <Button label={`🎤 ${text.trim() ? d.speakMore : d.speak}`} variant="secondary" size="lg" onPress={() => void speak()} />
          ) : (
            <View style={styles.hearing} accessibilityLiveRegion="polite">
              <Text style={styles.listening}>{d.listening}</Text>
              <Text style={styles.heard}>{hearing}</Text>
              <Button label={d.stop} size="lg" onPress={stopListening} />
            </View>
          )
        ) : null}
        <Button label={d.show} size="lg" loading={busy} disabled={hearing !== null || text.trim().length < 2} onPress={() => void show()} />
        {note ? <Text style={styles.err}>{note}</Text> : null}
        {listVoiceOn ? <Text style={styles.small}>{d.voiceNote}</Text> : null}
        {photoOn ? <PhotoList lang={l} bulk={Boolean(bulk)} openId={photo} onText={fromPhoto} onLogin={() => navigation.navigate('Phone')} /> : null}
      </ScrollView>
    );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={styles.head}>
        <Text style={styles.h1}>{d.check}</Text>
        <Button label={d.edit} variant="ghost" fullWidth={false} onPress={() => setRows(null)} />
      </View>
      <GuideBar text={readBack} step="check" />
      {rows.map((r, i) => {
        const o = r.pick === null ? null : r.options[r.pick]!;
        const choosing = r.options.length > 0 && (open === i || (r.pick === null && !r.skip));
        return (
          <View key={i} style={styles.card}>
            <Text style={styles.muted}>{d.youSaid(r.asked)}</Text>
            {o ? (
              <View style={styles.head}>
                <Photo o={o} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{name(o)}</Text>
                  <Text style={styles.text}>
                    {r.qty} × {o.pack} · ₹{((Math.round(Number(o.price) * 100) * r.qty) / 100).toFixed(2)}
                  </Text>
                </View>
                {bulk ? null : (
                <Pressable accessibilityRole="button" accessibilityLabel={`${d.less} ${name(o)}`} disabled={r.qty <= 1} style={styles.step} onPress={() => patch(i, setRowQty(r, r.qty - 1))}>
                  <Text style={[styles.stepText, r.qty <= 1 && styles.off]}>−</Text>
                </Pressable>
                )}
                {bulk ? (
                  <TextInput accessibilityLabel={`${name(o)} — ${o.pack}`} keyboardType="number-pad" selectTextOnFocus maxLength={6} value={String(r.qty)} onChangeText={(x) => patch(i, setRowQty(r, Number(x.replace(/\D/g, '')) || 1))} style={styles.count} />
                ) : (
                  <Text style={styles.name}>{r.qty}</Text>
                )}
                {bulk ? null : (
                <Pressable accessibilityRole="button" accessibilityLabel={`${d.more} ${name(o)}`} disabled={r.qty >= o.max} style={styles.step} onPress={() => patch(i, setRowQty(r, r.qty + 1))}>
                  <Text style={[styles.stepText, r.qty >= o.max && styles.off]}>+</Text>
                </Pressable>
                )}
              </View>
            ) : null}
            {o?.approx ? <Text style={styles.warn}>{d.approx}</Text> : null}
            {!r.options.length ? (
              <>
                <Text style={styles.name}>{bulk ? (r.skip ? b.removed : r.asked) : d.none}</Text>
                {bulk && r.skip ? null : <Text style={styles.text}>{bulk ? b.listNone : d.noneHelp}</Text>}
              </>
            ) : null}
            {choosing ? (
              <View style={{ gap: space[1] }}>
                <Text style={styles.label}>{d.choose}</Text>
                {r.options.map((x, k) => (
                  <Pressable
                    key={`${x.productId}-${x.variantId ?? 0}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: r.pick === k, disabled: !x.inStock }}
                    disabled={!x.inStock}
                    style={[styles.option, r.pick === k && styles.optionOn]}
                    onPress={() => {
                      patch(i, pickRow(r, k));
                      setOpen(null);
                    }}
                  >
                    <Photo o={x} />
                    <Text style={[styles.optionText, !x.inStock && styles.off]}>
                      {name(x)} · {x.quantity} × {x.pack}
                    </Text>
                    <Text style={[styles.optionPrice, !x.inStock && styles.off]}>{x.inStock ? `₹${x.price}` : d.out}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={styles.actions}>
              {o && r.options.length > 1 && !choosing ? <Button label={d.change} variant="ghost" fullWidth={false} onPress={() => setOpen(i)} /> : null}
              {o ? (
                <Button
                  label={d.skip}
                  variant="ghost"
                  fullWidth={false}
                  onPress={() => {
                    patch(i, pickRow(r, null));
                    setOpen(null);
                  }}
                />
              ) : r.options.length && !choosing ? (
                <Button label={`${d.skipped} · ${d.change}`} variant="ghost" fullWidth={false} onPress={() => setOpen(i)} />
              ) : null}
              {!r.options.length && bulk ? <Button label={r.skip ? b.putBack : b.removeRow} variant="ghost" fullWidth={false} onPress={() => patch(i, { ...r, skip: !r.skip })} /> : null}
              {!r.options.length && !bulk ? <Button label={d.search} variant="ghost" fullWidth={false} onPress={() => navigation.navigate('Search')} /> : null}
            </View>
          </View>
        );
      })}
      {waiting ? <Text style={styles.warn}>{d.left(waiting)}</Text> : null}
      {note ? <Text style={styles.name}>{note}</Text> : null}
      {bulk ? (
        <>
          <Text style={styles.text}>{b.estNote}</Text>
          <Button label={b.next(sum.count + missing, sum.total)} size="lg" disabled={!sum.count && !missing} onPress={bulk.onNext} />
        </>
      ) : failed.length ? (
        <View style={styles.card}>
          <Text style={styles.label}>{d.failed}</Text>
          {failed.map((f) => (
            <Text key={f} style={styles.text}>
              {f}
            </Text>
          ))}
          <Button label={d.toCart} size="lg" onPress={() => navigation.navigate('Tabs', { screen: 'Cart' })} />
        </View>
      ) : (
        <Button label={sum.count ? d.add(sum.count, sum.total) : d.nothingChosen} size="lg" loading={busy} disabled={!sum.count} onPress={() => void add()} />
      )}
      <JoinCard slug="list" />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  body: { padding: space[4], gap: space[3], paddingBottom: 120 },
  h1: { flex: 1, fontSize: t.xl, fontFamily: font.bodySemi, color: colors.ink },
  head: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  text: { fontSize: t.base, color: colors.ink2 },
  muted: { fontSize: t.base, color: colors.ink3 },
  small: { fontSize: t.sm, color: colors.ink3 },
  label: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.ink },
  name: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  warn: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.warn },
  err: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.danger },
  input: { minHeight: 140, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, backgroundColor: colors.card, padding: space[3], fontSize: t.md, color: colors.ink },
  hearing: { gap: space[2], borderWidth: 1, borderColor: colors.em700, borderRadius: radius.md, backgroundColor: colors.card, padding: space[4] },
  listening: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.em700, textAlign: 'center' },
  heard: { minHeight: 28, fontSize: t.md, color: colors.ink, textAlign: 'center' },
  card: { gap: space[2], backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space[3] },
  photo: { width: 52, height: 52, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  photoImg: { width: '100%', height: '100%' },
  count: { width: 64, height: 48, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.sm, textAlign: 'center', fontSize: t.md, color: colors.ink },
  step: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 26, color: colors.em700 },
  off: { color: colors.ink3 },
  option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2] },
  optionOn: { borderColor: colors.em700, backgroundColor: colors.paper },
  optionText: { flex: 1, fontSize: t.base, color: colors.ink },
  optionPrice: { fontSize: t.base, fontFamily: font.bodySemi, color: colors.ink },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
