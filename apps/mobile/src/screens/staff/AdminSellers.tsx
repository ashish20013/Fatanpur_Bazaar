import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Check, Empty, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, space, type as t } from '../../theme/tokens';

/**
 * P3a (A33–A35) — shops, the offers waiting for review, and the sellers of one product (add an offer,
 * approve / reject / remove with a reason, stock, pin). Mirrors the website's /admin/sellers page and
 * the "Sellers and prices" panel on its product page. The server enforces every rule.
 */
interface Seller {
  id: number;
  name: string;
  nameHi: string | null;
  isDefault: boolean;
  status: 'ACTIVE' | 'PAUSED' | 'ARCHIVED';
  address: string | null;
  commissionPct: string;
  codEnabled: boolean;
  approvedOffers?: number;
  pendingOffers?: number;
}
interface Offer {
  id: number;
  productId: number;
  seller: { id: number; name: string; nameHi: string | null };
  price: string;
  stockQty: number;
  codEnabled: boolean;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REMOVED';
  reason: string | null;
  product?: { id: number; name: string; nameHi: string | null };
  defaultPrice?: string;
}
interface ProductOffers {
  product: { id: number; name: string; itemType: string; pinnedSellerId: number | null };
  default: { sellerId: number; sellerName: string; price: string; stockQty: number };
  offers: Offer[];
}
interface ProductHit {
  id: number;
  name: string;
  nameHi: string | null;
  itemType: string;
}

const ACTIONS = { approve: 'Approve', reject: 'Reject', remove: 'Remove', PAUSED: 'Pause', ARCHIVED: 'Archive' } as const;

export default function AdminSellersScreen(): React.JSX.Element {
  const [sellers, setSellers] = useState<Seller[] | null>(null);
  const [queue, setQueue] = useState<Offer[]>([]);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', nameHi: '', address: '', commissionPct: '', codEnabled: true });
  // A35 — every "no" carries a reason the seller sees; asked inline (Android has no text prompt).
  const [ask, setAsk] = useState<{ key: string; label: string; go: (r: string) => Promise<unknown> } | null>(null);
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<ProductHit[]>([]);
  const [po, setPo] = useState<ProductOffers | null>(null);
  const [of, setOf] = useState({ sellerId: 0, price: '', stockQty: '', codEnabled: true });
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(async () => {
    try {
      const [s, qu] = await Promise.all([api.get<Seller[]>('/admin/sellers?perPage=100'), api.get<Offer[]>('/admin/offers?perPage=100')]);
      setSellers(s);
      setQueue(qu);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  const loadProduct = useCallback(async (id: number) => {
    try {
      setPo(await api.get<ProductOffers>(`/admin/products/${id}/offers`));
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  const refresh = (): void => {
    void load();
    if (po) void loadProduct(po.product.id);
  };

  useEffect(() => {
    void load();
  }, [load]);

  const review = (o: Offer, action: 'approve' | 'reject' | 'remove'): void => {
    const go = (r?: string): Promise<unknown> => api.post(`/admin/offers/${o.id}/${action}`, r ? { reason: r } : {});
    if (action === 'approve') void run(`o${o.id}`, () => go(), 'Approved', refresh);
    else setAsk({ key: `o${o.id}`, label: `${ACTIONS[action]} — ${o.seller.name}`, go });
  };
  const setStatus = (s: Seller, status: Seller['status']): void => {
    const go = (r?: string): Promise<unknown> => api.patch(`/admin/sellers/${s.id}`, { status, reason: r });
    if (status === 'ACTIVE') void run(`s${s.id}`, () => go(), 'Saved', refresh);
    else setAsk({ key: `s${s.id}`, label: `${ACTIONS[status]} — ${s.name}`, go });
  };
  const search = async (): Promise<void> => {
    if (q.trim().length < 2) return;
    try {
      const r = await api.get<ProductHit[]>(`/admin/products?q=${encodeURIComponent(q.trim())}&perPage=10`);
      setHits(r.filter((h) => h.itemType === 'PRODUCT'));
    } catch (e) {
      setErr(errText(e, true));
    }
  };

  const others = (sellers ?? []).filter((s) => !s.isDefault && s.status === 'ACTIVE');
  const pin = po?.product.pinnedSellerId ?? null;
  const setPin = (sellerId: number | null): void => {
    if (!po) return;
    void run('pin', () => api.put(`/admin/products/${po.product.id}/pin`, { sellerId }), 'Saved', refresh);
  };

  return (
    <AdminScreen title="Sellers / shops" err={err} ok={ok} loading={sellers === null}>
      <Text style={styles.help}>Fatanpur Bazaar is the default seller — its price/stock is changed on the product itself. Every offer from another shop shows only after approval.</Text>

      {ask ? (
        <Card style={styles.ask}>
          <Text style={styles.bold}>{ask.label}</Text>
          <Field label="Reason (the seller will see it)">
            <TextField value={reason} onChangeText={setReason} />
          </Field>
          <View style={styles.row}>
            <Btn
              label="Confirm"
              busy={busy === ask.key}
              disabled={!reason.trim()}
              onPress={() =>
                void run(ask.key, () => ask.go(reason.trim()), 'Saved', () => {
                  setAsk(null);
                  setReason('');
                  refresh();
                })
              }
            />
            <Btn label="Cancel" tone="secondary" onPress={() => setAsk(null)} />
          </View>
        </Card>
      ) : null}

      <Text style={styles.h2}>Offers to review · {queue.length}</Text>
      {queue.length === 0 ? <Empty text="Nothing to review" /> : null}
      {queue.map((o) => (
        <Card key={o.id}>
          <Text style={styles.bold}>{o.product?.nameHi ?? o.product?.name ?? `#${o.productId}`} · {o.seller.nameHi ?? o.seller.name}</Text>
          <Text style={styles.meta}>
            ₹{o.price} · stock {o.stockQty}{o.defaultPrice ? ` · Fatanpur Bazaar ₹${o.defaultPrice}` : ''} · {o.codEnabled ? 'COD' : 'no COD'}
          </Text>
          <View style={styles.row}>
            <Btn label="Approve" busy={busy === `o${o.id}`} onPress={() => review(o, 'approve')} />
            <Btn label="Reject" tone="secondary" onPress={() => review(o, 'reject')} />
          </View>
        </Card>
      ))}

      <View style={styles.headRow}>
        <Text style={styles.h2}>Shops</Text>
        <Btn label={adding ? 'Close' : 'Add a shop'} tone="secondary" onPress={() => setAdding((v) => !v)} />
      </View>
      {adding ? (
        <Card>
          <Field label="Shop name (English)"><TextField value={f.name} onChangeText={(v) => setF({ ...f, name: v })} /></Field>
          <Field label="Shop name (Hindi)"><TextField value={f.nameHi} onChangeText={(v) => setF({ ...f, nameHi: v })} /></Field>
          <Field label="Address"><TextField value={f.address} onChangeText={(v) => setF({ ...f, address: v })} /></Field>
          <Field label="Commission %"><TextField value={f.commissionPct} onChangeText={(v) => setF({ ...f, commissionPct: v })} keyboardType="decimal-pad" placeholder="10" /></Field>
          <Check label="Cash on delivery allowed" checked={f.codEnabled} onChange={(v) => setF({ ...f, codEnabled: v })} />
          <Btn
            label="Save"
            busy={busy === 'create'}
            disabled={f.name.trim().length < 2}
            onPress={() =>
              void run('create', () => api.post('/admin/sellers', { name: f.name.trim(), nameHi: f.nameHi.trim() || null, address: f.address.trim() || null, commissionPct: f.commissionPct.trim() || null, codEnabled: f.codEnabled }), 'Shop added', () => {
                setAdding(false);
                setF({ name: '', nameHi: '', address: '', commissionPct: '', codEnabled: true });
                void load();
              })
            }
          />
        </Card>
      ) : null}
      {(sellers ?? []).map((s) => (
        <Card key={s.id}>
          <View style={styles.headRow}>
            <Text style={[styles.bold, { flex: 1 }]} numberOfLines={1}>{s.nameHi ?? s.name}</Text>
            {s.isDefault ? <Pill text="Default" tone="ok" /> : <Pill text={s.status} tone={s.status === 'ACTIVE' ? 'ok' : 'warn'} />}
          </View>
          <Text style={styles.meta}>
            {s.commissionPct}% · {s.codEnabled ? 'COD' : 'no COD'}{s.isDefault ? '' : ` · ${s.approvedOffers ?? 0} live · ${s.pendingOffers ?? 0} pending`}
          </Text>
          {s.isDefault ? null : s.status === 'ACTIVE' ? (
            <View style={styles.row}>
              <Btn label="Pause" tone="secondary" onPress={() => setStatus(s, 'PAUSED')} />
              <Btn label="Archive" tone="secondary" onPress={() => setStatus(s, 'ARCHIVED')} />
            </View>
          ) : (
            <Btn label="Activate" tone="secondary" busy={busy === `s${s.id}`} onPress={() => setStatus(s, 'ACTIVE')} />
          )}
        </Card>
      ))}

      <Text style={styles.h2}>Sellers of one product</Text>
      <Field label="Find a product">
        <TextField value={q} onChangeText={setQ} placeholder="aloo, आटा…" />
      </Field>
      <Btn label="Search" tone="secondary" onPress={() => void search()} />
      {hits.map((h) => (
        <Pressable key={h.id} style={styles.hit} onPress={() => { setHits([]); void loadProduct(h.id); }} accessibilityRole="button">
          <Text style={styles.bold}>{h.nameHi ?? h.name}</Text>
        </Pressable>
      ))}
      {po ? (
        <Card>
          <Text style={styles.bold}>{po.product.name}</Text>
          <Text style={styles.meta}>{pin === null ? 'Best seller: automatic' : 'Best seller: pinned'}</Text>
          <View style={styles.offer}>
            <Text style={styles.bold}>{po.default.sellerName} <Text style={styles.meta}>(default)</Text></Text>
            <Text style={styles.meta}>₹{po.default.price} · stock {po.default.stockQty}</Text>
            <Btn label={pin === po.default.sellerId ? 'Unpin' : 'Pin'} tone="secondary" onPress={() => setPin(pin === po.default.sellerId ? null : po.default.sellerId)} />
          </View>
          {po.offers.map((o) => (
            <View key={o.id} style={styles.offer}>
              <Text style={styles.bold}>{o.seller.nameHi ?? o.seller.name} <Text style={styles.meta}>· {o.status}</Text></Text>
              <Text style={styles.meta}>₹{o.price} · stock {o.stockQty} · {o.codEnabled ? 'COD' : 'no COD'}{o.reason ? ` · ${o.reason}` : ''}</Text>
              {o.status !== 'REMOVED' ? (
                <View style={styles.row}>
                  {o.status === 'PENDING' || o.status === 'REJECTED' ? <Btn label="Approve" busy={busy === `o${o.id}`} onPress={() => review(o, 'approve')} /> : null}
                  {o.status === 'PENDING' ? <Btn label="Reject" tone="secondary" onPress={() => review(o, 'reject')} /> : null}
                  <Btn label="Remove" tone="secondary" onPress={() => review(o, 'remove')} />
                  {o.status === 'APPROVED' ? <Btn label={pin === o.seller.id ? 'Unpin' : 'Pin'} tone="secondary" onPress={() => setPin(pin === o.seller.id ? null : o.seller.id)} /> : null}
                </View>
              ) : null}
            </View>
          ))}
          {others.length ? (
            <View style={{ gap: space[2], marginTop: space[3] }}>
              <Text style={styles.bold}>Add a shop&apos;s offer</Text>
              <View style={[styles.row, { flexWrap: 'wrap' }]}>
                {others.map((s) => (
                  <Pressable key={s.id} onPress={() => setOf({ ...of, sellerId: s.id })} style={[styles.chip, of.sellerId === s.id && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: of.sellerId === s.id }}>
                    <Text style={of.sellerId === s.id ? styles.chipTextOn : styles.meta}>{s.nameHi ?? s.name}</Text>
                  </Pressable>
                ))}
              </View>
              <Field label="Price (₹)"><TextField value={of.price} onChangeText={(v) => setOf({ ...of, price: v })} keyboardType="decimal-pad" /></Field>
              <Field label="Stock"><TextField value={of.stockQty} onChangeText={(v) => setOf({ ...of, stockQty: v.replace(/\D/g, '') })} keyboardType="number-pad" /></Field>
              <Check label="Cash on delivery allowed" checked={of.codEnabled} onChange={(v) => setOf({ ...of, codEnabled: v })} />
              <Btn
                label="Save (goes for review)"
                busy={busy === 'addOffer'}
                disabled={!of.sellerId || !/^\d{1,7}(\.\d{1,2})?$/.test(of.price.trim()) || of.stockQty === ''}
                onPress={() =>
                  void run('addOffer', () => api.post(`/admin/products/${po.product.id}/offers`, { sellerId: of.sellerId, price: of.price.trim(), stockQty: Number(of.stockQty), codEnabled: of.codEnabled }), 'Offer added — approve it to go live', () => {
                    setOf({ sellerId: 0, price: '', stockQty: '', codEnabled: true });
                    refresh();
                  })
                }
              />
            </View>
          ) : null}
        </Card>
      ) : null}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: t.sm, color: colors.ink3, marginBottom: space[3] },
  h2: { fontSize: t.lg, fontWeight: '700', color: colors.ink, marginTop: space[4], marginBottom: space[2] },
  bold: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  meta: { fontSize: t.sm, color: colors.ink3 },
  row: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  ask: { borderColor: colors.au400, backgroundColor: colors.au50 },
  hit: { minHeight: 48, justifyContent: 'center', borderBottomWidth: 1, borderColor: colors.line, paddingHorizontal: space[2] },
  offer: { gap: 4, borderTopWidth: 1, borderColor: colors.line, paddingTop: space[2], marginTop: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: 999, borderWidth: 1, borderColor: colors.line2 },
  chipOn: { backgroundColor: colors.em700, borderColor: colors.em700 },
  chipTextOn: { fontSize: t.sm, color: colors.white, fontWeight: '700' },
});
