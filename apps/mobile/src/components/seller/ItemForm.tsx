import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import type { Asset } from 'react-native-image-picker';
import { ITEM_UNITS, listingWords, youtubeId, type ListingCategory } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { Button } from '../Button';
import { Icon } from '../Icon';
import { Input } from '../Input';
import { choosePhoto, sendPhoto, sendVideo } from '../ServiceFeedback';

export interface ItemDraft {
  productId: number;
  categoryId: number;
  name: string;
  nameHi: string;
  description: string;
  unit: string;
  unitValue: string;
  price: string;
  stock: string;
  cod: boolean;
}
type Form = Omit<ItemDraft, 'productId' | 'categoryId'> & { categoryId: number | null };
const EMPTY: Form = { categoryId: null, name: '', nameHi: '', description: '', unit: 'piece', unitValue: '1', price: '', stock: '', cod: true };
const MONEY = /^\d{1,7}(\.\d{1,2})?$/;

/** C311 — a shop's own new item, the same form as on the website: one of our live categories, name, price, stock, photo and a YouTube link. */
export function ItemForm({ lang, draft, onDone, onClose }: { lang: 'hi' | 'en'; draft: ItemDraft | null; onDone: (said: string) => void; onClose: () => void }): React.JSX.Element {
  const w = listingWords[lang];
  const [cats, setCats] = useState<ListingCategory[]>([]);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Form>(draft ?? EMPTY);
  const [photo, setPhoto] = useState<Asset | null>(null);
  const [video, setVideo] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const said = (e: unknown): string => errText(e, lang === 'en');

  useEffect(() => {
    void api.get<{ categories: ListingCategory[]; preferred: number | null }>('/seller/categories').then(
      (r) => {
        setCats(r.categories);
        const first = r.categories.some((c) => c.id === r.preferred) ? r.preferred : null;
        setF((x) => (x.categoryId === null ? { ...x, categoryId: first } : x));
      },
      (e: unknown) => setErr(errText(e, lang === 'en')),
    );
  }, [lang]);

  const label = (c: ListingCategory): string => (lang === 'hi' ? (c.nameHi ?? c.name) : c.name);
  const chosen = cats.find((c) => c.id === f.categoryId);
  const under = (c: ListingCategory): boolean => c.parentId !== null && cats.some((p) => p.id === c.parentId);

  const pick = async (): Promise<void> => {
    const a = await choosePhoto(lang);
    if (typeof a === 'string') setErr(a);
    else if (a) {
      setErr(null);
      setPhoto(a);
    }
  };

  const send = async (): Promise<void> => {
    const unitValue = Number(f.unitValue);
    const name = f.name.trim() || f.nameHi.trim(); // most people here write Hindi only
    if (!f.categoryId || name.length < 2 || !MONEY.test(f.price) || Number(f.price) <= 0 || !/^\d{1,5}$/.test(f.stock) || !(unitValue > 0)) return setErr(w.fill);
    if (!draft && !photo) return setErr(w.photoNeed);
    if (video && !youtubeId(video)) return setErr(w.videoBad);
    setBusy(true);
    setErr(null);
    try {
      const body = { categoryId: f.categoryId, name, nameHi: f.nameHi.trim() || null, description: f.description.trim() || null, unit: f.unit, unitValue, price: f.price, stockQty: Number(f.stock), codEnabled: f.cod };
      const { offerId } = draft ? await api.put<{ offerId: number }>(`/seller/items/${draft.productId}`, body) : await api.post<{ offerId: number }>('/seller/items', body);
      let done = w.sent;
      try {
        if (photo) await sendPhoto('OFFER', offerId, photo);
        if (video) await sendVideo('OFFER', offerId, video).catch((e: unknown) => void (done = w.sentNoVideo(said(e))));
      } catch (e) {
        done = w.sentNoPhoto(said(e)); // the item stands; the list below asks for its photo
      }
      onDone(done);
    } catch (e) {
      setErr(said(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.h}>{draft ? w.editTitle : w.newTitle}</Text>
      <Text style={styles.body}>{w.newLead}</Text>
      <Text style={styles.label}>{w.category}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${w.category}: ${chosen ? label(chosen) : w.categoryPick}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.select}>
        <Text style={[styles.selectText, !chosen && { color: colors.ink3 }]}>{chosen ? label(chosen) : w.categoryPick}</Text>
        <Icon name="chevron-down" size={18} color={colors.ink3} />
      </Pressable>
      {open ? (
        <View style={styles.list}>
          {cats.map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: c.id === f.categoryId }}
              onPress={() => {
                setF({ ...f, categoryId: c.id });
                setOpen(false);
              }}
              style={[styles.option, under(c) && { paddingLeft: space[6] }, c.id === f.categoryId && { backgroundColor: colors.g50 }]}
            >
              <Text style={[styles.optionText, !under(c) && { fontFamily: font.bodySemi }]}>{label(c)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={styles.small}>{w.categoryNone}</Text>
      <Input label={w.nameHi} value={f.nameHi} maxLength={150} onChangeText={(nameHi) => setF({ ...f, nameHi })} />
      <Input label={w.name} value={f.name} maxLength={150} onChangeText={(name) => setF({ ...f, name })} />
      <Input label={w.size} value={f.unitValue} keyboardType="decimal-pad" maxLength={8} onChangeText={(v) => setF({ ...f, unitValue: v.replace(/[^\d.]/g, '') })} />
      <Text style={styles.label}>{w.unit}</Text>
      <View style={styles.chips}>
        {ITEM_UNITS.map((u) => (
          <Pressable key={u} accessibilityRole="radio" accessibilityState={{ selected: f.unit === u }} onPress={() => setF({ ...f, unit: u })} style={[styles.chip, f.unit === u && styles.chipOn]}>
            <Text style={[styles.chipText, f.unit === u && { color: colors.card }]}>{w.units[u]}</Text>
          </Pressable>
        ))}
      </View>
      <Input label={w.price} value={f.price} keyboardType="decimal-pad" onChangeText={(v) => setF({ ...f, price: v.replace(/[^\d.]/g, '') })} />
      <Input label={w.stock} value={f.stock} keyboardType="number-pad" maxLength={5} onChangeText={(v) => setF({ ...f, stock: v.replace(/\D/g, '') })} />
      <Input label={w.details} value={f.description} multiline maxLength={2000} onChangeText={(description) => setF({ ...f, description })} />
      {/* a correction keeps its photo; that and the video are changed on the item in the list */}
      {draft ? null : (
        <>
          <Text style={styles.label}>{w.photo}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            {photo?.uri ? <Image source={{ uri: photo.uri }} accessibilityLabel={w.photo} style={styles.photo} /> : null}
            <Button label={photo ? w.photoChange : w.photoPick} variant="secondary" fullWidth={false} onPress={() => void pick()} />
          </View>
          <Input label={w.video} value={video} placeholder="https://youtu.be/…" keyboardType="url" maxLength={300} onChangeText={(v) => setVideo(v.trim())} />
          <Text style={styles.small}>{w.videoHint}</Text>
        </>
      )}
      <View style={styles.row}>
        <Text style={styles.body}>{w.cod}</Text>
        <Switch value={f.cod} onValueChange={(cod) => setF({ ...f, cod })} accessibilityLabel={w.cod} />
      </View>
      {err ? <Text accessibilityRole="alert" style={styles.err}>{err}</Text> : null}
      <Button label={busy ? w.sending : w.send} loading={busy} onPress={() => void send()} />
      <Button label={w.cancel} variant="ghost" disabled={busy} onPress={onClose} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space[3], gap: space[2] },
  h: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink },
  body: { fontSize: t.md, fontFamily: font.body, color: colors.ink2 },
  label: { fontSize: t.sm, color: colors.ink2 },
  small: { fontSize: t.sm, color: colors.ink3 },
  err: { fontSize: t.md, color: colors.danger },
  select: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.line2, borderRadius: radius.md, paddingHorizontal: space[3] },
  selectText: { fontSize: t.md, color: colors.ink, flex: 1 },
  list: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, overflow: 'hidden' },
  option: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space[3], borderBottomWidth: 1, borderBottomColor: colors.line },
  optionText: { fontSize: t.md, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  chipText: { fontSize: t.md, color: colors.ink2 },
  photo: { width: 80, height: 80, borderRadius: radius.md, backgroundColor: colors.paper2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
});
