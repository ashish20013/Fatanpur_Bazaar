import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { checkoutStep, paySentence, sayTime, spokenMoney, type PlaceOrderRequest, type PaymentMethod, type PlaceOrderResponse, type QuoteResponse } from '@fb/shared-types';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, ApiError, newIdempotencyKey } from '../../services/api';
import { openGatewayPayment } from '../../services/gateway';
import { useCart } from '../../store/cart';
import { PinPreview } from '../../components/MapPin';
import { AddressForm } from '../../components/AddressForm';
import { UpiPayment } from '../../components/UpiPayment';
import { Money } from '../../components/Money';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Skeleton } from '../../components/Skeleton';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { GuideBar } from '../../components/GuideBar';
import { voiceGuideDict } from '../../i18n/voiceGuide';
import { VoiceOrder } from '../../components/VoiceOrder';
import { useSettings } from '../../store/settings';
import { useLang } from '../../store/lang';
import { useSite, useT } from '../../store/lang';

interface AddressRow {
  id: number;
  receiverName: string;
  phone: string;
  line1: string;
  landmark: string | null;
  villageId: number | null;
  villageName: string | null;
  villageNameHi: string | null;
  isDefault: boolean;
  isServiceable: boolean;
  /** A52 — the saved pin, exactly as the API sends it */
  lat: number | null;
  lng: number | null;
}
interface PrescriptionRow {
  id: number;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
}
interface OutOfAreaData {
  servedAreas: string[];
  distanceKm: number;
  nearestServedKm: number | null;
}
interface WalletInfo {
  balance: string;
}

/** A12/A14: this screen never trusts its own math — every total shown comes from POST /orders/quote. */
export default function CheckoutScreen({ navigation }: NativeStackScreenProps<CustomerStackParamList, 'Checkout'>): React.JSX.Element {
  const hi = useT();
  const { lang } = useLang();
  const site = useSite();
  const { cart, clear } = useCart();
  const { voiceOrderOn } = useSettings();
  const [mode, setMode] = useState<'form' | 'add-address'>('form');
  const [addresses, setAddresses] = useState<AddressRow[] | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressId, setAddressId] = useState<number | null>(null);
  // A52 / §10 — "इसी जगह डिलीवरी": the saved pin on a small map, confirmed for THIS order (asked again on another address)
  const [hereFor, setHereFor] = useState<number | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('UPI'); // C226 — online first; cash is picked by hand
  // P4 — which online ways are open (server rule: old UPI closes once Cashfree is live)
  const [online, setOnline] = useState<{ upi: boolean; gateway: boolean }>({ upi: true, gateway: false });
  useEffect(() => {
    void api.get<{ upi: boolean; gateway: boolean }>('/payments/methods').then((o) => {
      setOnline(o);
      setMethod((m) => (m === 'COD' ? m : o.gateway ? 'GATEWAY' : o.upi ? 'UPI' : 'COD'));
    }).catch(() => undefined);
  }, []);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | undefined>(undefined);
  const [useWallet, setUseWallet] = useState(false);
  const [walletInfo, setWalletInfo] = useState<WalletInfo | null>(null);
  const [note, setNote] = useState('');
  const [prescriptions, setPrescriptions] = useState<PrescriptionRow[] | null>(null);
  const [prescriptionId, setPrescriptionId] = useState<number | null>(null);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  // P5a — delivery slot (null = the server's default for this cart)
  const [slotId, setSlotId] = useState<number | null>(null);
  const [quoteError, setQuoteError] = useState<ApiError | null>(null);
  // A31 — why COD is off for this cart right now (one reason, from the server). null = COD fine.
  const [codBlock, setCodBlock] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<PlaceOrderResponse | null>(null);
  const [leadPhone, setLeadPhone] = useState('');
  const [leadSent, setLeadSent] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const idemKey = useRef(newIdempotencyKey());

  /**
   * ⚠️ A failed load must never look like "you have no addresses".
   *
   * This used to be an uncaught `void loadAddresses()`: if the call failed — a token refresh
   * racing the request, a dropped packet on 3G — `addresses` stayed null and checkout showed a
   * loading skeleton for ever, or offered to add a first address to somebody whose address has
   * been saved on this shop's website for months. Both read as "the app lost my address".
   */
  const loadAddresses = useCallback(async () => {
    setAddressError(null);
    try {
      const rows = await api.get<AddressRow[]>('/users/me/addresses');
      setAddresses(rows);
      setAddressId((prev) => prev ?? rows.find((r) => r.isDefault)?.id ?? rows[0]?.id ?? null);
    } catch (e) {
      setAddresses(null);
      setAddressError(e instanceof ApiError ? e.messageHi : hi.common.somethingWrong);
    }
  }, []);

  useEffect(() => {
    void loadAddresses();
    api.get<PrescriptionRow[]>('/prescriptions').then(setPrescriptions).catch(() => setPrescriptions([]));
    // FIX H1: Load wallet balance for wallet toggle UI
    api.get<WalletInfo>('/users/me/wallet?perPage=1').then(setWalletInfo).catch(() => setWalletInfo(null));
  }, [loadAddresses]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', () => {
      void loadAddresses();
      api.get<PrescriptionRow[]>('/prescriptions').then(setPrescriptions).catch(() => undefined);
      api.get<WalletInfo>('/users/me/wallet?perPage=1').then(setWalletInfo).catch(() => undefined);
    });
    return unsub;
  }, [navigation, loadAddresses]);

  const items = (cart?.items ?? []).map((i) => ({ productId: i.productId, quantity: i.quantity, offerId: i.offerId ?? null, variantId: i.variantId ?? null }));
  const serviceSlotItem = (cart?.items ?? []).find((i) => i.itemType === 'SERVICE' && i.slotDate && i.slotStart);
  // FIX C1: Determine orderType from cart items
  const hasService = (cart?.items ?? []).some((i) => i.itemType === 'SERVICE');
  const orderType = hasService ? 'SERVICE' : 'DELIVERY';

  const runQuote = useCallback(async () => {
    if (!addressId || items.length === 0) {
      setQuote(null);
      return;
    }
    setQuoting(true);
    setQuoteError(null);
    try {
      // FIX C1: Include orderType in quote request
      const q = await api.post<QuoteResponse>('/orders/quote', { addressId, items, couponCode: appliedCoupon, useWallet, paymentMethod: method, orderType, slotId: orderType !== 'SERVICE' && slotId ? slotId : undefined });
      setQuote(q);
      setCodBlock(q.cod && !q.cod.allowed ? (q.cod.reasonHi ?? hi.checkout.codOff) : null);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError('UNKNOWN', 0, hi.common.somethingWrong);
      // A31 — COD refused for this cart: say why on the COD chip and move to online payment.
      if (err.code === 'BUSINESS_RULE' && method === 'COD') {
        setCodBlock(err.messageHi);
        setMethod(online.gateway ? 'GATEWAY' : 'UPI');
        return;
      }
      setQuote(null);
      if (err.code === 'COUPON_INVALID') {
        // Drop the bad code so the quote can recover on its own, but keep telling the user why.
        setCouponError(err.messageHi);
        setAppliedCoupon(undefined);
        return;
      }
      setQuoteError(err);
    } finally {
      setQuoting(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addressId, JSON.stringify(items), appliedCoupon, useWallet, method, orderType, slotId]);

  useEffect(() => {
    void runQuote();
  }, [runQuote]);

  const selected = addresses?.find((a) => a.id === addressId) ?? null;
  const needsHere = Boolean(selected && selected.lat !== null && selected.lng !== null);
  const hereOk = !needsHere || hereFor === addressId;

  /** `spoken` = the amounts he said "yes" to (v2 P11c). Gives back what went wrong, or null. */
  const place = async (spoken?: PlaceOrderRequest['expected']): Promise<string | null> => {
    if (!addressId || !quote || !hereOk) return hi.checkout.deliverHereNeed;
    if (quote.needsPrescription && !prescriptionId) return hi.checkout.prescriptionRequired;
    setPlacing(true);
    try {
      const res = await api.post<PlaceOrderResponse>(
        '/orders',
        {
          addressId,
          items,
          couponCode: appliedCoupon,
          useWallet,
          paymentMethod: method,
          prescriptionId: prescriptionId ?? undefined,
          note: note.trim() || undefined,
          // FIX C1: Include orderType in order placement
          orderType,
          slot: serviceSlotItem?.slotDate && serviceSlotItem.slotStart ? { date: serviceSlotItem.slotDate, start: serviceSlotItem.slotStart } : undefined,
          slotId: orderType !== 'SERVICE' && quote?.slots ? quote.slots.selectedId : undefined,
          locationConfirmed: needsHere ? hereFor === addressId : undefined,
          // v2 P11f (C171) — the button too means the amounts on the screen: a changed price needs a new yes
          expected: spoken ?? { total: quote.grandTotal, wallet: quote.walletUsed },
        },
        { 'X-Idempotency-Key': idemKey.current },
      );
      await clear();
      if (res.upi) {
        setPlaced(res);
      } else if (method === 'GATEWAY') {
        // P4 — Cashfree's page opens in the browser; the order screen checks the result when he comes back
        await openGatewayPayment(res.orderNumber).catch(() => undefined);
        navigation.replace('OrderTracking', { orderNumber: res.orderNumber });
      } else {
        navigation.replace('OrderTracking', { orderNumber: res.orderNumber, say: Boolean(spoken) });
      }
      return null;
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError('UNKNOWN', 0, hi.common.somethingWrong);
      if (spoken || err.code === 'BUSINESS_RULE') await runQuote(); // the total he agreed to may be old: show today's
      setQuoteError(err);
      idemKey.current = newIdempotencyKey(); // a real new attempt needs a fresh key (A14)
      return err.messageHi;
    } finally {
      setPlacing(false);
    }
  };

  // v2 P8b — money in the wallet (refer & earn, refunds) is used by default, like the website; one tap turns it off
  const walletTouched = useRef(false);
  const walletPositive = Number(walletInfo?.balance ?? '0') > 0;
  useEffect(() => {
    if (walletPositive && !walletTouched.current) setUseWallet(true);
  }, [walletPositive]);

  if (placed?.upi) {
    return <UpiPayment orderNumber={placed.orderNumber} upi={placed.upi} onClaimed={() => navigation.replace('OrderTracking', { orderNumber: placed.orderNumber })} />;
  }

  if (mode === 'add-address') {
    return (
      <AddressForm
        onCancel={() => setMode('form')}
        onSaved={async (res) => {
          await loadAddresses();
          setAddressId(res.id);
          setMode('form');
        }}
      />
    );
  }

  const isOutOfArea = quoteError?.code === 'OUT_OF_SERVICE_AREA';
  const outOfAreaData = isOutOfArea ? (quoteError?.data as unknown as OutOfAreaData | undefined) : undefined;
  const walletBalance = Number(walletInfo?.balance ?? '0');

  const submitLead = async (): Promise<void> => {
    if (!/^[6-9]\d{9}$/.test(leadPhone)) return;
    const addr = addresses?.find((a) => a.id === addressId);
    try {
      await api.post('/service-area/request', { phone: leadPhone, villageGuess: addr?.villageNameHi || addr?.villageName || undefined, source: 'CHECKOUT' });
      setLeadSent(true);
    } catch {
      // lead capture is a courtesy, never blocking
    }
  };

  // v2 P11c — one sentence for whatever is missing now; a spoken yes only for cash, and never where a paper is still due
  const l = lang === 'en' ? 'en' : 'hi';
  const v = voiceGuideDict[l];
  const pay = paySentence(quote, l, v);
  const voiceOk = voiceOrderOn && orderType === 'DELIVERY' && method === 'COD' && !codBlock && !quote?.needsPrescription;
  const step = checkoutStep({ hasAddress: addresses === null || Boolean(selected), serviceable: !isOutOfArea && (selected?.isServiceable ?? true), hereOk, quoted: Boolean(quote), rxMissing: Boolean(quote?.needsPrescription && !prescriptionId), cod: method === 'COD' });
  const guide = step === 'READY' ? (voiceOk ? v.readyVoice : v.ready)(pay) : step === 'READY_ONLINE' ? v.readyOnline(spokenMoney(quote?.grandTotal ?? '0', l)) : step === 'WAIT' && quoteError ? quoteError.messageHi : v.step[step];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: space[4] }}>
      <GuideBar text={guide} step={step} />
      <Text style={styles.section}>{hi.checkout.deliverTo}</Text>
      {addressError ? (
        <Pressable style={styles.addBox} onPress={() => void loadAddresses()}>
          <Text style={styles.addrLine}>{addressError}</Text>
          <Text style={styles.addBoxText}>{hi.common.retry}</Text>
        </Pressable>
      ) : addresses === null ? (
        <Skeleton height={72} radius={radius.md} />
      ) : addresses.length === 0 ? (
        <Pressable style={styles.addBox} onPress={() => setMode('add-address')}>
          <Text style={styles.addBoxText}>{hi.address.addNew}</Text>
        </Pressable>
      ) : (
        <View style={{ gap: space[2] }}>
          {addresses.map((a) => (
            <Pressable key={a.id} style={[styles.addrCard, addressId === a.id && styles.addrCardActive]} onPress={() => setAddressId(a.id)}>
              <View style={{ flex: 1 }}>
                <Text style={styles.addrName}>
                  {a.receiverName} · {a.villageNameHi || a.villageName || '—'}
                </Text>
                <Text style={styles.addrLine} numberOfLines={1}>
                  {a.line1}
                </Text>
                {!a.isServiceable ? <Text style={styles.addrBadge}>{hi.address.outOfAreaBadge}</Text> : null}
              </View>
            </Pressable>
          ))}
          {selected && selected.lat !== null && selected.lng !== null ? (
            <View style={{ gap: space[2] }}>
              <PinPreview lat={selected.lat} lng={selected.lng} label={hi.checkout.deliverHere} />
              <View style={[styles.hereRow, hereFor === selected.id && styles.hereRowOn]}>
                <Text style={styles.hereText}>{hi.checkout.deliverHere}</Text>
                <Switch value={hereFor === selected.id} onValueChange={(v) => setHereFor(v ? selected.id : null)} trackColor={{ true: colors.g500, false: colors.line }} accessibilityLabel={hi.checkout.deliverHere} />
              </View>
            </View>
          ) : null}
          <Pressable onPress={() => setMode('add-address')}>
            <Text style={styles.link}>{hi.address.addNew}</Text>
          </Pressable>
        </View>
      )}

      {orderType !== 'SERVICE' && quote?.slots && quote.slots.options.length ? (
        <>
          <Text style={styles.section}>{hi.checkout.when}</Text>
          <View style={styles.methodRow}>
            {quote.slots.options.map((o) => {
              const on = o.id === quote.slots!.selectedId;
              return (
                <Pressable key={o.id} style={[styles.methodChip, on && styles.methodChipActive]} onPress={() => setSlotId(o.id)} accessibilityRole="radio" aria-checked={on}>
                  <Text style={[styles.methodText, on && styles.methodTextActive]}>{lang === 'en' ? o.labelEn : o.labelHi}</Text>
                  {o.fee !== null ? <Text style={[styles.methodText, on && styles.methodTextActive, { fontSize: 12 }]}>{Number(o.fee) === 0 ? hi.checkout.slotFree : hi.checkout.slotFee(o.fee)}</Text> : null}
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
      <Text style={styles.section}>{hi.checkout.paymentMethod}</Text>
      <View style={styles.methodRow}>
        <Pressable
          style={[styles.methodChip, method === 'COD' && !codBlock && styles.methodChipActive, codBlock ? styles.methodChipOff : null]}
          onPress={() => (codBlock ? undefined : setMethod('COD'))}
          accessibilityState={{ disabled: Boolean(codBlock) }}
        >
          <Text style={[styles.methodText, method === 'COD' && !codBlock && styles.methodTextActive]}>{hi.checkout.cod}</Text>
        </Pressable>
        {online.gateway ? (
          <Pressable style={[styles.methodChip, method === 'GATEWAY' && styles.methodChipActive]} onPress={() => setMethod('GATEWAY')} accessibilityRole="radio" aria-checked={method === 'GATEWAY'}>
            <Text style={[styles.methodText, method === 'GATEWAY' && styles.methodTextActive]}>{hi.checkout.online}</Text>
          </Pressable>
        ) : null}
        {online.upi ? (
          <Pressable style={[styles.methodChip, method === 'UPI' && styles.methodChipActive]} onPress={() => setMethod('UPI')}>
            <Text style={[styles.methodText, method === 'UPI' && styles.methodTextActive]}>{hi.checkout.upi}</Text>
          </Pressable>
        ) : null}
      </View>
      {method === 'GATEWAY' ? <Text style={styles.codBlock}>{hi.checkout.onlineNote}</Text> : null}

      {/* Disabled never silently vanishes — one line saying why (MASTER §10). */}
      {codBlock ? <Text style={styles.codBlock}>{codBlock}</Text> : null}
      {quote?.closedItems?.length ? <Text style={styles.codBlock}>{hi.checkout.itemOpensAt(quote.closedItems[0].opensAt)}</Text> : null}

      {/* FIX H1: Wallet toggle UI */}
      {walletBalance > 0 ? (
        <View style={styles.walletCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.walletLabel}>{hi.checkout.walletLabel}</Text>
            <Text style={styles.walletBalance}>{hi.checkout.walletBalance}: <Money value={walletInfo?.balance ?? '0'} size={t.sm} /></Text>
          </View>
          <Switch
            value={useWallet}
            onValueChange={(v) => {
              walletTouched.current = true;
              setUseWallet(v);
            }}
            trackColor={{ true: colors.g500, false: colors.line }}
            accessibilityLabel={hi.checkout.walletLabel}
          />
        </View>
      ) : null}

      <Text style={styles.section}>{hi.checkout.couponLabel}</Text>
      <View style={styles.couponRow}>
        <View style={{ flex: 1 }}>
          <Input value={couponInput} onChangeText={(v) => setCouponInput(v.toUpperCase())} placeholder={hi.checkout.couponPlaceholder} maxLength={30} />
        </View>
        <Button
          label={hi.checkout.couponApply}
          onPress={() => {
            setCouponError(null);
            setAppliedCoupon(couponInput.trim() || undefined);
          }}
          size="sm"
          fullWidth={false}
        />
      </View>
      {appliedCoupon && quote ? <Text style={styles.couponApplied}>{hi.checkout.couponApplied}</Text> : null}
      {couponError ? <Text style={styles.couponErrorText}>{couponError}</Text> : null}

      {quote?.needsPrescription ? (
        <View>
          <Text style={styles.section}>{hi.checkout.prescriptionRequired}</Text>
          {(prescriptions ?? []).map((p) => (
            <Pressable key={p.id} style={[styles.rxRow, prescriptionId === p.id && styles.rxRowActive]} onPress={() => setPrescriptionId(p.id)} disabled={p.status === 'REJECTED'}>
              <Text style={styles.rxText}>
                #{p.id} · {hi.prescriptions.status[p.status]}
              </Text>
            </Pressable>
          ))}
          {/* The Prescriptions screen is not in the app (medicines are website-only until the Play
              organisation account), so there is no upload link here — it pointed at a missing route. */}
        </View>
      ) : null}

      <Text style={styles.section}>{hi.checkout.note}</Text>
      <Input value={note} onChangeText={setNote} placeholder={hi.checkout.notePlaceholder} multiline maxLength={500} />

      {isOutOfArea && outOfAreaData ? (
        <View style={styles.sorryBox}>
          <Text style={styles.sorryTitle}>{hi.serviceArea.sorryTitle}</Text>
          <Text style={styles.sorryBody}>{quoteError?.messageHi}</Text>
          <Text style={styles.sorrySub}>
            {hi.serviceArea.weDeliverTo} {outOfAreaData.servedAreas.slice(0, 8).join(' · ')}
          </Text>
          {leadSent ? (
            <Text style={styles.sorryThanks}>{hi.serviceArea.thanks}</Text>
          ) : (
            <View style={styles.leadRow}>
              <View style={{ flex: 1 }}>
                <Input value={leadPhone} onChangeText={(v) => setLeadPhone(v.replace(/\D/g, '').slice(0, 10))} placeholder={hi.auth.phonePlaceholder} keyboardType="number-pad" maxLength={10} />
              </View>
              <Button label={hi.serviceArea.notifyMe} onPress={() => void submitLead()} size="sm" fullWidth={false} />
            </View>
          )}
        </View>
      ) : quoteError ? (
        <Text style={styles.errorBanner}>{quoteError.messageHi}</Text>
      ) : null}

      {quoting ? (
        <Text style={styles.quoteLoading}>{hi.checkout.quoteLoading}</Text>
      ) : quote ? (
        <View style={styles.quoteBox}>
          <QuoteRow label={hi.checkout.itemsTotal} value={quote.itemsTotal} />
          <QuoteRow label={hi.checkout.deliveryFee} value={quote.deliveryFee} />
          {Number(quote.visitingCharge) > 0 ? <QuoteRow label={hi.checkout.visitingCharge} value={quote.visitingCharge} /> : null}
          {Number(quote.discount) > 0 ? <QuoteRow label={hi.checkout.discount} value={`-${quote.discount}`} /> : null}
          {Number(quote.walletUsed) > 0 ? <QuoteRow label={hi.checkout.walletUsed} value={`-${quote.walletUsed}`} /> : null}
          <View style={styles.divider} />
          <View style={styles.rowBetween}>
            <Text style={styles.grandLabel}>{hi.checkout.grandTotal}</Text>
            <Money value={quote.grandTotal} size={t.xl} />
          </View>
          {/* C238 — shut now: the time it will really come, not "in 38 minutes" */}
          {quote.warnings.some((w) => w.startsWith('CLOSED_NOW:')) ? (
            <Text style={styles.codBlock}>{site.checkout.closedNow(sayTime(quote.warnings.find((w) => w.startsWith('CLOSED_NOW:'))!.slice(11), lang === 'en' ? 'en' : 'hi'))}</Text>
          ) : (
            <Text style={styles.eta}>{hi.checkout.eta(quote.etaMinutes)}</Text>
          )}
        </View>
      ) : null}

      <View style={{ height: space[4] }} />
      {!hereOk ? <Text style={styles.hereNeed}>{hi.checkout.deliverHereNeed}</Text> : null}
      {voiceOk ? (
        <View style={{ marginBottom: space[3] }}>
          <VoiceOrder
            ask={v.ask(items.length, pay, (l === 'hi' ? (selected?.villageNameHi ?? selected?.villageName) : selected?.villageName) ?? '')}
            disabled={!quote || quoting || placing || !hereOk}
            onYes={() => place(quote ? { total: quote.grandTotal, wallet: quote.walletUsed, voice: true } : undefined)}
          />
        </View>
      ) : null}
      <Button
        label={placing ? hi.checkout.placing : hi.checkout.placeOrder}
        onPress={() => void place()}
        loading={placing}
        disabled={!quote || quoting || (quote.needsPrescription && !prescriptionId) || !hereOk}
      />
      <View style={{ height: space[8] }} />
    </ScrollView>
  );
}

function QuoteRow({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <View style={styles.rowBetween}>
      <Text style={styles.quoteLabel}>{label}</Text>
      <Money value={value} size={t.base} weight="600" />
    </View>
  );
}

const styles = StyleSheet.create({
  hereRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.au300, backgroundColor: colors.au50 },
  hereRowOn: { borderColor: colors.em600, backgroundColor: colors.em50 },
  hereText: { flex: 1, fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  hereNeed: { color: colors.ink2, fontSize: t.body, marginBottom: space[2] },
  methodChipOff: { backgroundColor: colors.paper2, borderColor: colors.line },
  codBlock: { color: colors.danger, fontSize: 14, marginTop: 6 },
  screen: { flex: 1, backgroundColor: colors.surface },
  section: { fontSize: t.base, fontWeight: '700', color: colors.ink, marginTop: space[6], marginBottom: space[2] },
  addBox: { borderWidth: 1, borderColor: colors.g200, borderRadius: radius.md, padding: space[4], alignItems: 'center', backgroundColor: colors.g50 },
  addBoxText: { color: colors.g700, fontWeight: '600' },
  addrCard: { flexDirection: 'row', borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: space[3], backgroundColor: colors.card },
  addrCardActive: { borderColor: colors.g600, backgroundColor: colors.g50 },
  addrName: { fontSize: t.base, fontWeight: '700', color: colors.ink },
  addrLine: { fontSize: t.sm, color: colors.ink2, marginTop: 2 },
  addrBadge: { fontSize: t.xs, color: colors.danger, fontWeight: '600', marginTop: 4 },
  link: { fontSize: t.sm, color: colors.g700, fontWeight: '600', marginTop: space[2] },
  methodRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  methodChip: { flex: 1, paddingVertical: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, alignItems: 'center', backgroundColor: colors.card },
  methodChipActive: { borderColor: colors.g600, backgroundColor: colors.g100 },
  methodText: { fontWeight: '600', color: colors.ink2 },
  methodTextActive: { color: colors.g700 },
  walletCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.md, padding: space[3], marginTop: space[3], borderWidth: 1, borderColor: colors.g200 },
  walletLabel: { fontSize: t.sm, fontWeight: '700', color: colors.ink },
  walletBalance: { fontSize: t.xs, color: colors.ink3, marginTop: 2 },
  couponRow: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
  couponApplied: { color: colors.g700, fontWeight: '600', fontSize: t.sm, marginTop: space[1] },
  couponErrorText: { color: colors.danger, fontSize: t.sm, marginTop: space[1] },
  rxRow: { padding: space[3], borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, marginBottom: space[2], backgroundColor: colors.card },
  rxRowActive: { borderColor: colors.g600, backgroundColor: colors.g50 },
  rxText: { color: colors.ink, fontWeight: '600', fontSize: t.sm },
  sorryBox: { marginTop: space[4], padding: space[4], backgroundColor: colors.a100, borderRadius: radius.md, gap: space[2] },
  sorryTitle: { fontWeight: '700', color: colors.a700, fontSize: t.base },
  sorryBody: { color: colors.ink2, fontSize: t.sm },
  sorrySub: { color: colors.ink3, fontSize: t.xs },
  sorryThanks: { color: colors.g700, fontWeight: '600', fontSize: t.sm },
  leadRow: { flexDirection: 'row', gap: space[2], alignItems: 'flex-start' },
  errorBanner: { marginTop: space[4], color: colors.danger, fontSize: t.sm, fontWeight: '600' },
  quoteLoading: { marginTop: space[4], color: colors.ink3, fontSize: t.sm },
  quoteBox: { marginTop: space[4], backgroundColor: colors.card, borderRadius: radius.md, padding: space[4], gap: space[2] },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  quoteLabel: { fontSize: t.sm, color: colors.ink2 },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: space[1] },
  grandLabel: { fontSize: t.base, fontWeight: '700', color: colors.ink },
  eta: { fontSize: t.xs, color: colors.ink3, marginTop: space[1] },
});
