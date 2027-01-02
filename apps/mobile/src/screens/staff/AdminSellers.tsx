import { packName, packText, plainCode, youtubeWatchUrl } from '@fb/shared-types';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { assetUrl } from '../../config';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Check, Empty, Field, Pill, TextField } from '../../components/admin/AdminKit';
import { type as t, colors, radius, space } from '../../theme/tokens';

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
  owner?: { userId: number; name: string | null; phone: string | null } | null;
  bank?: { ifsc: string; last4: string } | null;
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
  /** the pack it is for, when the product has more than one */
  pack?: string | null;
  /** C311 — the shop's own item, never on sale before */
  isNew?: boolean;
  category?: string | null;
  description?: string | null;
  image?: string | null;
  photo?: { url: string; sm: string } | null;
  youtubeId?: string | null;
}
interface ProductOffers {
  product: { id: number; name: string; itemType: string; pinnedSellerId: number | null; listedBy?: number | null };
  default: { sellerId: number; sellerName: string; price: string; stockQty: number };
  offers: Offer[];
}
interface PackFields {
  labelHi: string | null;
  labelEn: string | null;
  unit: string;
  unitValue: string;
  price: string;
  stockQty: number;
}
interface Pack extends PackFields {
  id: number;
  isActive: boolean;
}
interface Packs {
  base: PackFields & { itemType: string };
  variants: Pack[];
}
interface Rules {
  cod_enabled: number | null;
  buy_enabled: number | null;
  eta_minutes: number | null;
}
interface ProductHit {
  id: number;
  name: string;
  nameHi: string | null;
  itemType: string;
}

const ACTIONS = { approve: 'Approve', reject: 'Reject', remove: 'Remove', PAUSED: 'Block', ARCHIVED: 'Archive' } as const;

type ProductRequest = { id: number; sellerName: string; categoryHi: string | null; name: string; pack: string; price: string; stockQty: number; note: string | null };

export default function AdminSellersScreen(): React.JSX.Element {
  const [sellers, setSellers] = useState<Seller[] | null>(null);
  const [queue, setQueue] = useState<Offer[]>([]);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', nameHi: '', address: '', commissionPct: '', codEnabled: true });
  // A35 — every "no" carries a reason the seller sees; asked inline (Android has no text prompt).
  const [ask, setAsk] = useState<{ key: string; label: string; go: (r: string) => Promise<unknown> } | null>(null);
  const [reason, setReason] = useState('');
  // v2 P7c — which login runs a shop
  const [phones, setPhones] = useState<Record<number, string>>({});
  const [unlinkAsk, setUnlinkAsk] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<ProductHit[]>([]);
  const [po, setPo] = useState<ProductOffers | null>(null);
  const [of, setOf] = useState({ sellerId: 0, variantId: 0, price: '', stockQty: '', codEnabled: true });
  // P3b — the product's packs (A36) and its own rules (A53 + buy on/off)
  const [packs, setPacks] = useState<Packs | null>(null);
  const [rules, setRules] = useState<{ cod: '' | '1' | '0'; buy: boolean; eta: string } | null>(null);
  /** the pack being changed: its id, 'base', 'new', or none */
  const [openPack, setOpenPack] = useState<number | 'base' | 'new' | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();
  // v2 P9b — shops' "add this item to the catalog" requests
  const [reqs, setReqs] = useState<ProductRequest[]>([]);
  const [reqPid, setReqPid] = useState<Record<number, string>>({});
  const [reqWhy, setReqWhy] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      const [s, qu, rq] = await Promise.all([api.get<Seller[]>('/admin/sellers?perPage=100'), api.get<Offer[]>('/admin/offers?perPage=100'), api.get<ProductRequest[]>('/admin/product-requests?perPage=100')]);
      setSellers(s);
      setQueue(qu);
      setReqs(rq);
    } catch (e) {
      setErr(errText(e, true));
    }
  }, [setErr]);
  const loadProduct = useCallback(async (id: number) => {
    try {
      const [o, pk, r] = await Promise.all([api.get<ProductOffers>(`/admin/products/${id}/offers`), api.get<Packs>(`/admin/products/${id}/variants`), api.get<Rules>(`/admin/products/${id}`)]);
      setPo(o);
      setPacks(pk);
      setRules({ cod: r.cod_enabled === null || r.cod_enabled === undefined ? '' : Number(r.cod_enabled) === 1 ? '1' : '0', buy: Number(r.buy_enabled ?? 1) === 1, eta: r.eta_minutes ? String(r.eta_minutes) : '' });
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
    <AdminScreen title="Sellers / shops" err={err} ok={ok} loading={sellers === null} onRefresh={po ? null : load}>
      <Text style={styles.help}>Fatanpur Bazaar is the default seller — its price/stock is changed on the product itself. Every offer from another shop shows only after approval.</Text>

      {ask ? (
        <Card style={styles.ask}>
          <Text style={styles.bold}>{ask.label}</Text>
          <Field label="Reason (the seller will see it)">
            <TextField label="Reason" value={reason} onChangeText={setReason} />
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

      <Text style={styles.h2}>Goods to review · {queue.length}</Text>
      {queue.length === 0 ? <Empty text="Nothing to review" /> : null}
      {queue.map((o) => (
        <Card key={o.id}>
          {o.isNew ? <Pill text={`New item${o.category ? ` in ${o.category}` : ''}`} tone="warn" /> : null}
          {o.photo || o.image ? <Image source={{ uri: assetUrl(o.photo?.url ?? o.image!) }} accessibilityLabel={o.product?.name} style={styles.photo} /> : o.isNew ? <Text style={styles.err}>No photo</Text> : null}
          <Text style={styles.bold}>{o.product?.nameHi ?? o.product?.name ?? `#${o.productId}`} · {o.seller.nameHi ?? o.seller.name}</Text>
          <Text style={styles.meta}>
            {o.pack ? `${o.pack} · ` : ''}₹{o.price} · stock {o.stockQty}{o.defaultPrice ? ` · Fatanpur Bazaar ₹${o.defaultPrice}` : ''} · {o.codEnabled ? 'COD' : 'no COD'}
          </Text>
          {o.isNew && o.description ? <Text style={styles.meta}>{o.description}</Text> : null}
          {o.youtubeId ? <Btn label="Watch the video" tone="secondary" onPress={() => void Linking.openURL(youtubeWatchUrl(o.youtubeId!)).catch(() => undefined)} /> : null}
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
            {s.isDefault ? <Pill text="Default" tone="ok" /> : <Pill text={s.status === 'PAUSED' ? 'Blocked' : plainCode(s.status)} tone={s.status === 'ACTIVE' ? 'ok' : 'warn'} />}
          </View>
          <Text style={styles.meta}>
            {s.commissionPct}% · {s.codEnabled ? 'COD' : 'no COD'}{s.isDefault ? '' : ` · ${s.approvedOffers ?? 0} live · ${s.pendingOffers ?? 0} pending`}
          </Text>
          {s.isDefault ? null : s.owner ? (
            <View style={{ gap: space[1] }}>
              <Text style={styles.meta}>
                Login: {s.owner.name ?? ''} {s.owner.phone ?? ''}
                {s.bank ? ` · Bank ${s.bank.ifsc} ··${s.bank.last4}` : ''}
              </Text>
              <Btn
                label={unlinkAsk === s.id ? 'Tap again — the shopkeeper becomes a customer' : 'Remove login'}
                tone="secondary"
                busy={busy === `u${s.id}`}
                onPress={() => {
                  if (unlinkAsk !== s.id) return setUnlinkAsk(s.id);
                  setUnlinkAsk(null);
                  void run(`u${s.id}`, () => api.delete(`/admin/sellers/${s.id}/owner`), 'Login removed', () => void load());
                }}
              />
            </View>
          ) : (
            <View style={{ gap: space[1] }}>
              <Field label="Shop login — shopkeeper's mobile (logged in once with OTP)">
                <TextField value={phones[s.id] ?? ''} keyboardType="number-pad" onChangeText={(v) => setPhones((p) => ({ ...p, [s.id]: v.replace(/[^\d+]/g, '') }))} placeholder="98XXXXXXXX" />
              </Field>
              <Btn
                label="Link login"
                disabled={(phones[s.id] ?? '').length < 10}
                busy={busy === `l${s.id}`}
                onPress={() => void run(`l${s.id}`, () => api.put(`/admin/sellers/${s.id}/owner`, { phone: phones[s.id] }), 'Login linked — the shopkeeper should log in again', () => void load())}
              />
            </View>
          )}
          {s.isDefault ? null : s.status === 'ACTIVE' ? (
            <View style={styles.row}>
              <Btn label="Block" tone="secondary" onPress={() => setStatus(s, 'PAUSED')} />
              <Btn label="Archive" tone="secondary" onPress={() => setStatus(s, 'ARCHIVED')} />
            </View>
          ) : (
            <Btn label="Start again" tone="secondary" busy={busy === `s${s.id}`} onPress={() => setStatus(s, 'ACTIVE')} />
          )}
        </Card>
      ))}

      <Text style={styles.h2}>One product: sellers, packs, rules</Text>
      <Field label="Find a product">
        <TextField value={q} onChangeText={setQ} placeholder="aloo, आटा…" />
      </Field>
      <Btn label="Search" tone="secondary" onPress={() => void search()} />
      {hits.map((h) => (
        <Pressable key={h.id} style={styles.hit} onPress={() => { setHits([]); setOpenPack(null); void loadProduct(h.id); }} accessibilityRole="button">
          <Text style={styles.bold}>{h.nameHi ?? h.name}</Text>
        </Pressable>
      ))}
      {po ? (
        <Card>
          <Text style={styles.bold}>{po.product.name}</Text>
          <Text style={styles.meta}>{pin === null ? 'Best seller: automatic' : 'Best seller: pinned'}</Text>
          {po.product.listedBy ? null : <View style={styles.offer}>
            <Text style={styles.bold}>{po.default.sellerName} <Text style={styles.meta}>(default)</Text></Text>
            <Text style={styles.meta}>₹{po.default.price} · stock {po.default.stockQty}</Text>
            <Btn label={pin === po.default.sellerId ? 'Unpin' : 'Pin'} tone="secondary" onPress={() => setPin(pin === po.default.sellerId ? null : po.default.sellerId)} />
          </View>}
          {po.offers.map((o) => (
            <View key={o.id} style={styles.offer}>
              <Text style={styles.bold}>{o.seller.nameHi ?? o.seller.name} <Text style={styles.meta}>· {plainCode(o.status)}</Text></Text>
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
              <Field label="Price (₹)"><TextField label="Offer price" value={of.price} onChangeText={(v) => setOf({ ...of, price: v })} keyboardType="decimal-pad" /></Field>
              <Field label="Stock"><TextField label="Offer stock" value={of.stockQty} onChangeText={(v) => setOf({ ...of, stockQty: v.replace(/\D/g, '') })} keyboardType="number-pad" /></Field>
              <Check label="Cash on delivery allowed" checked={of.codEnabled} onChange={(v) => setOf({ ...of, codEnabled: v })} />
              {packs && packs.variants.some((v) => v.isActive) ? (
                <View style={[styles.row, { flexWrap: 'wrap' }]}>
                  {[{ id: 0, name: `${packTitle(packs.base)} (base)` }, ...packs.variants.filter((v) => v.isActive).map((v) => ({ id: v.id, name: packTitle(v) }))].map((x) => (
                    <Pressable key={x.id} onPress={() => setOf({ ...of, variantId: x.id })} style={[styles.chip, of.variantId === x.id && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: of.variantId === x.id }}>
                      <Text style={of.variantId === x.id ? styles.chipTextOn : styles.meta}>{x.name}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <Btn
                label="Save (goes for review)"
                busy={busy === 'addOffer'}
                disabled={!of.sellerId || !/^\d{1,7}(\.\d{1,2})?$/.test(of.price.trim()) || of.stockQty === ''}
                onPress={() =>
                  void run('addOffer', () => api.post(`/admin/products/${po.product.id}/offers`, { sellerId: of.sellerId, variantId: of.variantId || null, price: of.price.trim(), stockQty: Number(of.stockQty), codEnabled: of.codEnabled }), 'Offer added — approve it to go live', () => {
                    setOf({ sellerId: 0, variantId: 0, price: '', stockQty: '', codEnabled: true });
                    refresh();
                  })
                }
              />
            </View>
          ) : null}
        </Card>
      ) : null}

      {po && rules ? (
        <Card>
          <Text style={styles.bold}>Rules for this product</Text>
          <Text style={styles.meta}>Blank = the category / higher rule decides.</Text>
          <Check label='Customers can buy (off = "Ask about it")' checked={rules.buy} onChange={(v) => setRules({ ...rules, buy: v })} />
          <View style={[styles.row, { flexWrap: 'wrap' }]}>
            {([['', 'COD from above'], ['1', 'COD on'], ['0', 'COD off']] as const).map(([k, l]) => (
              <Pressable key={k} onPress={() => setRules({ ...rules, cod: k })} style={[styles.chip, rules.cod === k && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: rules.cod === k }}>
                <Text style={rules.cod === k ? styles.chipTextOn : styles.meta}>{l}</Text>
              </Pressable>
            ))}
          </View>
          <Field label="Delivery time (minutes)"><TextField value={rules.eta} onChangeText={(v) => setRules({ ...rules, eta: v.replace(/\D/g, '').slice(0, 4) })} keyboardType="number-pad" /></Field>
          <Btn
            label="Save rules"
            busy={busy === 'rules'}
            onPress={() => void run('rules', () => api.patch(`/admin/products/${po.product.id}/rules`, { codEnabled: rules.cod === '' ? null : rules.cod === '1', buyEnabled: rules.buy, etaMinutes: rules.eta ? Number(rules.eta) : null }), 'Saved', refresh)}
          />
        </Card>
      ) : null}

      {/* a shop's own item has one size, with that shop's price and stock */}
      {po && !po.product.listedBy && packs && packs.base.itemType === 'PRODUCT' ? (
        <Card>
          <Text style={styles.bold}>Packs / sizes</Text>
          <Text style={styles.meta}>Every pack has its own name, quantity, price and stock. Two packs of the same quantity need different names.</Text>
          {[{ ...packs.base, id: 'base' as const, isActive: true }, ...packs.variants].map((v) => {
            const path = v.id === 'base' ? `/admin/products/${po.product.id}/base-pack` : `/admin/variants/${v.id}`;
            return (
              <View key={v.id} style={[styles.offer, !v.isActive && { opacity: 0.6 }]}>
                <Text style={styles.bold}>{packTitle(v)} <Text style={styles.meta}>{v.id === 'base' ? '· base pack' : v.isActive ? '' : '· off'}</Text></Text>
                <Text style={styles.meta}>₹{v.price} · stock {v.stockQty}</Text>
                <View style={styles.row}>
                  <Btn label={openPack === v.id ? 'Close' : 'Edit this pack'} tone="secondary" onPress={() => setOpenPack(openPack === v.id ? null : v.id)} />
                  {v.id === 'base' ? null : <Btn label={v.isActive ? 'Turn off' : 'Turn on'} tone="secondary" busy={busy === `va${v.id}`} onPress={() => void run(`va${v.id}`, () => api.patch(path, { isActive: !v.isActive }), 'Saved', refresh)} />}
                </View>
                {openPack === v.id ? <PackForm v={v} busy={busy === 'pack'} onSave={(body) => void run('pack', () => api.patch(path, body), 'Saved', () => { setOpenPack(null); refresh(); })} /> : null}
              </View>
            );
          })}
          <View style={styles.offer}>
            <Btn label={openPack === 'new' ? 'Close' : 'Add a pack'} tone="secondary" onPress={() => setOpenPack(openPack === 'new' ? null : 'new')} />
            {openPack === 'new' ? (
              <PackForm v={{ labelHi: '', labelEn: '', unit: packs.base.unit, unitValue: '', price: '', stockQty: 0 }} isNew busy={busy === 'pack'} onSave={(body) => void run('pack', () => api.post(`/admin/products/${po.product.id}/variants`, body), 'Pack added', () => { setOpenPack(null); refresh(); })} />
            ) : null}
          </View>
          {openPack !== null && err ? <Text style={styles.err} accessibilityRole="alert">{err}</Text> : null}
        </Card>
      ) : null}

      <Text style={{ fontSize: 18, fontWeight: '700', marginTop: 8 }}>New item requests from shops · {reqs.length}</Text>
      {reqs.length === 0 ? <Empty text="No requests waiting." /> : null}
      {reqs.map((r) => (
        <Card key={`rq${r.id}`}>
          <Text style={{ fontWeight: '700' }}>
            {r.name} · {r.pack} · ₹{r.price} · stock {r.stockQty}
          </Text>
          <Text>
            {r.sellerName}
            {r.categoryHi ? ` · ${r.categoryHi}` : ''}
            {r.note ? ` · “${r.note}”` : ''}
          </Text>
          <TextField label="Product id (after adding it)" keyboardType="number-pad" value={reqPid[r.id] ?? ''} onChangeText={(v) => setReqPid({ ...reqPid, [r.id]: v.replace(/\D/g, '') })} />
          <Btn label="Added" busy={busy === `rd${r.id}`} onPress={() => void run(`rd${r.id}`, () => api.post(`/admin/product-requests/${r.id}/done`, reqPid[r.id] ? { productId: Number(reqPid[r.id]) } : {}), 'Marked added — the shop was told.', () => void load())} />
          <TextField label="Reason (shop sees it)" value={reqWhy[r.id] ?? ''} onChangeText={(v) => setReqWhy({ ...reqWhy, [r.id]: v })} />
          <Btn label="Refuse" tone="secondary" disabled={!(reqWhy[r.id] ?? '').trim()} busy={busy === `rr${r.id}`} onPress={() => void run(`rr${r.id}`, () => api.post(`/admin/product-requests/${r.id}/reject`, { reason: reqWhy[r.id] }), 'Refused — the shop was told.', () => void load())} />
        </Card>
      ))}
    </AdminScreen>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: t.sm, color: colors.ink3, marginBottom: space[3] },
  h2: { fontSize: t.lg, fontWeight: '700', color: colors.ink, marginTop: space[4], marginBottom: space[2] },
  photo: { width: 160, height: 160, borderRadius: radius.md, backgroundColor: colors.paper2 },
  bold: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  meta: { fontSize: t.sm, color: colors.ink3 },
  err: { fontSize: t.md, color: colors.danger, marginTop: space[2] },
  row: { flexDirection: 'row', gap: space[2], marginTop: space[2] },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  ask: { borderColor: colors.au400, backgroundColor: colors.au50 },
  hit: { minHeight: 48, justifyContent: 'center', borderBottomWidth: 1, borderColor: colors.line, paddingHorizontal: space[2] },
  offer: { gap: 4, borderTopWidth: 1, borderColor: colors.line, paddingTop: space[2], marginTop: space[2] },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2 },
  chipOn: { backgroundColor: colors.em700, borderColor: colors.em700 },
  chipTextOn: { fontSize: t.sm, color: colors.white, fontWeight: '700' },
});

const packTitle = (v: PackFields): string => packText(packName(v, 'en'), `${Number(v.unitValue)} ${v.unit}`);

/** C307 — name, quantity, unit, price and stock of one pack. Only what was changed is sent (a price nobody touched needs no permission). */
function PackForm({ v, isNew = false, busy, onSave }: { v: PackFields; isNew?: boolean; busy: boolean; onSave: (body: Record<string, unknown>) => void }): React.JSX.Element {
  const was = { labelHi: v.labelHi ?? '', labelEn: v.labelEn ?? '', unit: v.unit, unitValue: v.unitValue && String(Number(v.unitValue)), price: v.price, stockQty: isNew ? '' : String(v.stockQty) };
  const [f, setF] = useState(was);
  const all = { labelHi: f.labelHi.trim() || null, labelEn: f.labelEn.trim() || null, unit: f.unit.trim(), unitValue: Number(f.unitValue), price: f.price.trim(), stockQty: Number(f.stockQty) };
  const body = isNew ? all : Object.fromEntries(Object.entries(all).filter(([k]) => f[k as keyof typeof was] !== was[k as keyof typeof was]));
  return (
    <View>
      <Field label="Name or variety (Hindi), e.g. बड़ा पैकेट, मसाला"><TextField label="Pack name in Hindi" value={f.labelHi} onChangeText={(x) => setF({ ...f, labelHi: x.slice(0, 60) })} /></Field>
      <Field label="Name or variety (English), e.g. Big packet, Masala"><TextField label="Pack name in English" value={f.labelEn} onChangeText={(x) => setF({ ...f, labelEn: x.slice(0, 60) })} /></Field>
      <Field label="Quantity"><TextField label="Pack quantity" value={f.unitValue} onChangeText={(x) => setF({ ...f, unitValue: x })} keyboardType="decimal-pad" /></Field>
      <Field label="Unit (kg, g, L, packet…)"><TextField label="Pack unit" value={f.unit} onChangeText={(x) => setF({ ...f, unit: x })} /></Field>
      <Field label="Price (₹)"><TextField label="Pack price" value={f.price} onChangeText={(x) => setF({ ...f, price: x })} keyboardType="decimal-pad" /></Field>
      <Field label="Stock"><TextField label="Pack stock" value={f.stockQty} onChangeText={(x) => setF({ ...f, stockQty: x.replace(/\D/g, '').slice(0, 6) })} keyboardType="number-pad" /></Field>
      <Btn label="Save pack" busy={busy} disabled={!Number(f.unitValue) || !all.unit || !/^\d{1,7}(\.\d{1,2})?$/.test(all.price) || f.stockQty === '' || !Object.keys(body).length} onPress={() => onSave(body)} />
    </View>
  );
}
