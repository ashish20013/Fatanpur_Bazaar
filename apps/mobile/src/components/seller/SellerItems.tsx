import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { Button } from '../Button';
import { Input } from '../Input';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { sellerItemsDict } from '../../i18n/sellerItems';

type Hit = { id: number; name: string; nameHi: string | null; pack: string | null; categoryHi: string | null; packs: { id: number; label: string }[]; mine: { offerId: number; variantId: number | null; status: string }[] };
type Offer = { id: number; name: string; nameHi: string | null; packHi: string | null; price: string; stockQty: number; status: string; reason: string | null };
type Req = { id: number; name: string; pack: string; price: string; status: string; reason: string | null };
const MONEY = /^\d{1,7}(\.\d{1,2})?$/;

/** v2 P9b (C153, A35) — the shop's "मेरा सामान" in the app (same API and words as the website's seller panel). */
export function SellerItems({ lang }: { lang: 'hi' | 'en' }): React.JSX.Element {
  const d = sellerItemsDict[lang];
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [pick, setPick] = useState<Hit | null>(null);
  const [pack, setPack] = useState<number | null>(null);
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');
  const [cod, setCod] = useState(true);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [edits, setEdits] = useState<Record<number, { price: string; stock: string }>>({});
  const [reqs, setReqs] = useState<Req[]>([]);
  const [req, setReq] = useState({ name: '', pack: '', price: '', stock: '', note: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const name = (n: string, h: string | null): string => (lang === 'hi' ? (h ?? n) : n);

  const reload = useCallback(async (): Promise<void> => {
    try {
      const [o, r] = await Promise.all([api.get<Offer[]>('/seller/offers'), api.get<Req[]>('/seller/product-requests')]);
      setOffers(o);
      setReqs(r);
    } catch (e) {
      setErr(errText(e));
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits(null);
      return;
    }
    const id = setTimeout(() => {
      api
        .get<Hit[]>(`/seller/catalog?q=${encodeURIComponent(term)}`)
        .then(setHits)
        .catch((e: unknown) => setErr(errText(e)));
    }, 300);
    return () => clearTimeout(id);
  }, [q]);

  const run = async (key: string, fn: () => Promise<unknown>, msg: string): Promise<boolean> => {
    setBusy(key);
    setErr(null);
    setOk(null);
    try {
      await fn();
      setOk(msg);
      await reload();
      return true;
    } catch (e) {
      setErr(errText(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submit = async (): Promise<void> => {
    if (!pick || !MONEY.test(price) || Number(price) <= 0 || !/^\d{1,6}$/.test(stock)) {
      setErr(d.bad);
      return;
    }
    if (await run('offer', () => api.post('/seller/offers', { productId: pick.id, variantId: pack, price, stockQty: Number(stock), codEnabled: cod }), d.sent)) {
      setPick(null);
      setPack(null);
      setPrice('');
      setStock('');
      setCod(true);
      setQ('');
    }
  };
  const sendReq = async (): Promise<void> => {
    if (!MONEY.test(req.price) || Number(req.price) <= 0 || !/^\d{1,6}$/.test(req.stock)) {
      setErr(d.bad);
      return;
    }
    if (await run('req', () => api.post('/seller/product-requests', { name: req.name.trim(), pack: req.pack.trim(), price: req.price, stockQty: Number(req.stock), note: req.note.trim() || null }), d.reqSent)) {
      setReq({ name: '', pack: '', price: '', stock: '', note: '' });
    }
  };

  return (
    <View style={styles.wrap}>
      {err ? <Text style={styles.err}>{err}</Text> : null}
      {ok ? <Text style={styles.ok}>{ok}</Text> : null}

      <View style={styles.card}>
        <Text style={styles.h}>{d.listTitle}</Text>
        <Text style={styles.body}>{d.listLead}</Text>
        {pick ? (
          <View style={styles.gap}>
            <Text style={styles.name}>{name(pick.name, pick.nameHi)}</Text>
            {pick.packs.length ? (
              <View style={styles.chips}>
                {[{ id: null as number | null, label: pick.pack ?? d.basePack }, ...pick.packs].map((p) => (
                  <Pressable key={String(p.id)} accessibilityRole="radio" accessibilityState={{ selected: pack === p.id }} onPress={() => setPack(p.id)} style={[styles.chip, pack === p.id && styles.chipOn]}>
                    <Text style={[styles.chipText, pack === p.id && styles.chipTextOn]}>{p.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Input label={d.price} value={price} keyboardType="decimal-pad" onChangeText={(v) => setPrice(v.replace(/[^\d.]/g, ''))} />
            <Input label={d.stock} value={stock} keyboardType="number-pad" onChangeText={(v) => setStock(v.replace(/\D/g, ''))} />
            <View style={styles.switchRow}>
              <Text style={styles.body}>{d.cod}</Text>
              <Switch value={cod} onValueChange={setCod} accessibilityLabel={d.cod} />
            </View>
            <Button label={d.submit} loading={busy === 'offer'} disabled={busy !== null} onPress={() => void submit()} />
            <Button label="←" variant="ghost" onPress={() => setPick(null)} />
          </View>
        ) : (
          <View style={styles.gap}>
            <Input label={d.search} value={q} onChangeText={setQ} maxLength={60} />
            {hits && hits.length === 0 ? <Text style={styles.body}>{d.noHits}</Text> : null}
            {(hits ?? []).map((h) => {
              const listed = !h.packs.length && h.mine.some((m) => m.variantId === null && m.status !== 'REMOVED' && m.status !== 'REJECTED');
              return (
                <View key={h.id} style={styles.hit}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{name(h.name, h.nameHi)}</Text>
                    <Text style={styles.meta}>{[h.pack, h.categoryHi].filter(Boolean).join(' · ')}</Text>
                  </View>
                  {listed ? <Text style={styles.meta}>{d.listed}</Text> : <Button label={d.pick} variant="secondary" size="sm" fullWidth={false} onPress={() => setPick(h)} />}
                </View>
              );
            })}
          </View>
        )}
      </View>

      <Text style={styles.h}>{d.mine}</Text>
      {offers.length === 0 ? <Text style={styles.body}>{d.none}</Text> : null}
      {offers.map((o) => {
        const e = edits[o.id] ?? { price: o.price, stock: String(o.stockQty) };
        const changed = e.price !== o.price || e.stock !== String(o.stockQty);
        return (
          <View key={o.id} style={styles.card}>
            <Text style={styles.name}>
              {name(o.name, o.nameHi)}
              {o.packHi ? ` · ${o.packHi}` : ''}
            </Text>
            <Text style={[styles.meta, o.status === 'APPROVED' && styles.okText]}>{d.status[o.status] ?? o.status}</Text>
            {o.reason ? <Text style={styles.err}>{o.reason}</Text> : null}
            {o.status !== 'REMOVED' ? (
              <>
                <Input label={d.price} value={e.price} keyboardType="decimal-pad" onChangeText={(v) => setEdits({ ...edits, [o.id]: { ...e, price: v.replace(/[^\d.]/g, '') } })} />
                <Input label={d.stock} value={e.stock} keyboardType="number-pad" onChangeText={(v) => setEdits({ ...edits, [o.id]: { ...e, stock: v.replace(/\D/g, '') } })} />
                {e.price !== o.price ? <Text style={styles.meta}>{d.priceNote}</Text> : null}
                <Button
                  label={d.save}
                  variant="secondary"
                  disabled={!changed || busy !== null || !MONEY.test(e.price) || e.stock === ''}
                  loading={busy === `e${o.id}`}
                  onPress={() =>
                    void run(
                      `e${o.id}`,
                      () => api.patch(`/seller/offers/${o.id}`, { ...(e.price !== o.price ? { price: e.price } : {}), ...(e.stock !== String(o.stockQty) ? { stockQty: Number(e.stock) } : {}) }),
                      d.saved,
                    ).then(() =>
                      setEdits((x) => {
                        const n = { ...x };
                        delete n[o.id];
                        return n;
                      }),
                    )
                  }
                />
              </>
            ) : null}
          </View>
        );
      })}

      <View style={styles.card}>
        <Text style={styles.h}>{d.reqTitle}</Text>
        <Text style={styles.body}>{d.reqLead}</Text>
        <Input label={d.reqName} value={req.name} maxLength={150} onChangeText={(v) => setReq({ ...req, name: v })} />
        <Input label={d.reqPack} value={req.pack} maxLength={60} onChangeText={(v) => setReq({ ...req, pack: v })} />
        <Input label={d.price} value={req.price} keyboardType="decimal-pad" onChangeText={(v) => setReq({ ...req, price: v.replace(/[^\d.]/g, '') })} />
        <Input label={d.stock} value={req.stock} keyboardType="number-pad" onChangeText={(v) => setReq({ ...req, stock: v.replace(/\D/g, '') })} />
        <Input label={d.reqNote} value={req.note} maxLength={500} onChangeText={(v) => setReq({ ...req, note: v })} />
        <Button label={d.reqSend} loading={busy === 'req'} disabled={busy !== null || req.name.trim().length < 2 || !req.pack.trim()} onPress={() => void sendReq()} />
        {reqs.length ? <Text style={styles.name}>{d.reqs}</Text> : null}
        {reqs.map((r) => (
          <View key={r.id}>
            <Text style={styles.body}>
              {r.name} · {r.pack} · ₹{r.price} — {d.reqStatus[r.status] ?? r.status}
            </Text>
            {r.reason ? <Text style={styles.err}>{r.reason}</Text> : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[3] },
  gap: { gap: space[2] },
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: space[3], gap: space[2] },
  h: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink },
  name: { fontSize: t.md, fontFamily: font.bodySemi, color: colors.ink },
  body: { fontSize: t.md, fontFamily: font.body, color: colors.ink2 },
  meta: { fontSize: t.sm, fontFamily: font.body, color: colors.ink3 },
  okText: { color: colors.g700 },
  err: { fontSize: t.sm, color: colors.danger },
  ok: { fontSize: t.md, color: colors.g700, backgroundColor: colors.g50, padding: space[3], borderRadius: radius.md },
  hit: { flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[2], borderBottomWidth: 1, borderBottomColor: colors.line },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.g700, borderColor: colors.g700 },
  chipText: { fontSize: t.md, color: colors.ink2 },
  chipTextOn: { color: colors.card },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
});
