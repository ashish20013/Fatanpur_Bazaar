import React, { useCallback, useEffect, useState } from 'react';
import { ridesDict } from '../../i18n/rides';
import { FlatList, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, type CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { HomeResponse, ProductCard, RateBoardSummary, RootCategory, ServiceabilityResult, ShelfView, ShopCard, Testimonial, VillageOption } from '@fb/shared-types';
import type { CustomerStackParamList, CustomerTabParamList } from '../../navigation/CustomerTabs';
import { api, ApiError } from '../../services/api';
import { getLastVillage, setLastVillage } from '../../services/storage';
import { useAuth } from '../../store/auth';
import { useCart } from '../../store/cart';
import { useBuy } from '../../hooks/useBuy';
import { SiteHeader } from '../../components/SiteHeader';
import { CategoryRail } from '../../components/CategoryRail';
import { BannerStrip } from '../../components/BannerStrip';
import { SectionHead, Breaker } from '../../components/SectionHead';
import { ProductTile } from '../../components/ProductTile';
import { ProductCardSkeleton } from '../../components/Skeleton';
import { ErrorState } from '../../components/EmptyState';
import { VillagePicker } from '../../components/VillagePicker';
import { Icon } from '../../components/Icon';
import { ShopBand } from '../../components/ShopBand';
import { useSettings } from '../../store/settings';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { useLang, useName, useSite } from '../../store/lang';
import { ratesDict } from '../../i18n/rates';
import { GuideBar } from '../../components/GuideBar';
import { voiceGuideDict } from '../../i18n/voiceGuide';
import { bulkDict } from '../../i18n/bulk';
import { listShopDict } from '../../i18n/listShop';
import { schoolsDict } from '../../i18n/schools';

type Props = CompositeScreenProps<BottomTabScreenProps<CustomerTabParamList, 'Home'>, NativeStackScreenProps<CustomerStackParamList>>;

/** The site's home shows three products across on a phone — one row per category. */
const COLS = 3;
const GAP = 6;
/**
 * The website server-renders the first five category rows and lazy-loads the rest as the shopper
 * scrolls (`i > 4 ? 'fb-defer'` in apps/web/src/app/(public)/page.tsx). The app has to do the same
 * or it mounts twenty rows — sixty product tiles, each with its own vector art — before the first
 * screen appears. On a 2 GB Android 9 phone that is several seconds of white. A FlatList over the
 * sections gives the same five-then-the-rest behaviour, and unmounts rows scrolled far away.
 */
const EAGER_SECTIONS = 5;

/**
 * Home = the owner's wireframe, the same one the website renders:
 *   banner strip → EVERY category, one row each, in his order, separated by a gold breaker
 *   → "ऑर्डर कैसे करें" → the villages we deliver to.
 *
 * The categories come from `/catalog/home`'s `sections`, which the API has always returned and
 * the app simply never read — it was showing a "खास सामान" / "सबसे ज़्यादा मंगाया गया" pair that
 * exists nowhere on the site.
 */
export default function HomeScreen({ navigation }: Props): React.JSX.Element {
  const pick = useName();
  const site = useSite();
  const { lang } = useLang();
  const { cart, itemCount, refresh: refreshCart } = useCart();
  const { buy, setQuantity } = useBuy(() => navigation.navigate('Phone'));
  const [data, setData] = useState<HomeResponse | null>(null);
  const [villages, setVillages] = useState<VillageOption[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [village, setVillage] = useState<{ id: number; name: string; nameHi: string | null } | null>(null);
  const [area, setArea] = useState<ServiceabilityResult | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // v2 P3d — dukan patti, customers' words, social links
  const [shops, setShops] = useState<ShopCard[]>([]);
  const [testimonials, setTestimonials] = useState<Testimonial[]>([]);
  // v2 P9a — rate boards that are switched on (farm, mandi, gold/silver)
  const [rates, setRates] = useState<RateBoardSummary[]>([]);
  const settings = useSettings();
  // v2 P11a (A44) — the signed-in person's own row; worked out on the server every night
  const { user } = useAuth();
  const [shelf, setShelf] = useState<ProductCard[]>([]);
  const userId = user?.id ?? null;
  const loadShelf = useCallback((): void => {
    if (!userId || !settings.shelfOn) return setShelf([]);
    void api.get<ShelfView>('/users/me/shelf').then((r) => setShelf(r.items), () => setShelf([]));
  }, [userId, settings.shelfOn]);
  // again every time the home opens: what he has just ordered must not be offered any more
  useFocusEffect(loadShelf);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [home, lastVillage, vlist] = await Promise.all([
        api.get<HomeResponse>('/catalog/home'),
        getLastVillage(),
        /*
         * ⚠️ This endpoint answers with an OBJECT — `{ villages, pinnedIds, selectedId, … }` —
         * not a bare list (the village picker already reads it that way). Asking for an array
         * here meant `villages.length` was never greater than 0, so the "we deliver to these
         * villages" strip on the home screen simply never appeared, and the `.catch` made it
         * look like a quiet network hiccup rather than the wrong shape.
         */
        api.get<{ villages: VillageOption[] }>('/service-area/villages').catch(() => ({ villages: [] as VillageOption[] })),
      ]);
      setData(home);
      void api.get<ShopCard[]>('/catalog/shops').then(setShops).catch(() => setShops([]));
      void api.get<Testimonial[]>('/content/testimonials').then(setTestimonials).catch(() => setTestimonials([]));
      void api.get<RateBoardSummary[]>('/rates').then(setRates).catch(() => setRates([]));
      setVillages(vlist.villages ?? []);
      setVillage(lastVillage);
      if (lastVillage) {
        const r = await api.post<ServiceabilityResult>('/service-area/check', { villageId: lastVillage.id }).catch(() => null);
        setArea(r);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.messageHi : site.common.error);
    }
  }, []);

  useEffect(() => {
    void load();
    void refreshCart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const onSelectVillage = async (v: VillageOption): Promise<void> => {
    setPickerOpen(false);
    const stored = { id: v.id, name: v.name, nameHi: v.nameHi };
    setVillage(stored);
    await setLastVillage(stored);
    const r = await api.post<ServiceabilityResult>('/service-area/check', { villageId: v.id }).catch(() => null);
    setArea(r);
  };

  const quantityFor = (productId: number): number => cart?.items.find((i) => i.productId === productId && !i.variantId)?.quantity ?? 0;

  const openProduct = (p: ProductCard): void => {
    navigation.navigate(p.itemType === 'SERVICE' ? 'Service' : 'Product', { slug: p.slug });
  };
  const openCategory = (c: RootCategory): void => {
    navigation.navigate('Categories', { slug: c.slug });
  };

  const row = (items: ProductCard[]): React.JSX.Element => (
    <Row
      items={items}
      quantityFor={quantityFor}
      onOpen={openProduct}
      onAdd={(p) => void buy(p.id, 1, undefined, undefined, p.offerId)}
      onQty={(p, q) => {
        const it = cart?.items.find((x) => x.productId === p.id && !x.variantId);
        return it ? setQuantity(it.id, q) : Promise.resolve();
      }}
    />
  );

  const header = (
    <SiteHeader
      addressLabel={village ? pick(village.name, village.nameHi) : null}
      deliveryWindow={area?.etaMinutes ? `${area.etaMinutes} मिनट` : '30–60 मिनट'}
      cartCount={itemCount}
      onPressAddress={() => setPickerOpen(true)}
      onPressSearch={() => navigation.navigate('Search')}
      onPressBag={() => navigation.navigate('Tabs', { screen: 'Cart' })}
      onPressProfile={() => navigation.navigate('Tabs', { screen: 'Profile' })}
    />
  );

  if (error && !data) {
    return (
      <View style={styles.screen}>
        {header}
        <ErrorState message={error} onRetry={() => void load()} />
      </View>
    );
  }

  const listHeader = (
    <>
      <CategoryRail roots={data?.roots ?? []} onPress={openCategory} />

      {/* Auto-rotating, pause-on-touch, cross-fading — the website's own strip (BannerStrip.tsx). */}
      <BannerStrip
        banners={data?.banners ?? []}
        onPressBanner={(b) => {
          // The website's banners link to a vertical or category path, e.g. "/kirana".
          const slug = (b.linkUrl ?? '').replace(/^\/+/, '').split('/')[0];
          if (slug) navigation.navigate('Categories', { slug });
        }}
      />

      <GuideBar text={settings.listOn ? voiceGuideDict[lang === 'en' ? 'en' : 'hi'].homeList : voiceGuideDict[lang === 'en' ? 'en' : 'hi'].home} style={styles.guide} />
      {settings.listOn ? (
        // v2 P11b (A45) — say or write the whole list
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('ListShop')} style={styles.listEntry}>
          <Icon name="microphone" size={20} color={colors.em700} />
          <Text style={styles.listEntryText}>{listShopDict[lang === 'en' ? 'en' : 'hi'].entry}</Text>
        </Pressable>
      ) : null}
      {settings.bulkOn ? (
        // v2 P11d (A47) — weddings and pujas
        <Pressable accessibilityRole="button" onPress={() => navigation.navigate('BulkOrder')} style={styles.listEntry}>
          <Icon name="gift" size={20} color={colors.em700} />
          <Text style={styles.listEntryText}>{bulkDict[lang === 'en' ? 'en' : 'hi'].entry}</Text>
        </Pressable>
      ) : null}

      {data && shelf.length ? (
        <>
          <View style={[styles.section, { paddingTop: space[2] }]}>
            <SectionHead slug="foryou" icon="basket" title={site.sections.forYou} sub={site.sections.forYouSub} />
            {Array.from({ length: Math.ceil(shelf.length / COLS) }, (_, n) => (
              <View key={n}>{row(shelf.slice(n * COLS, (n + 1) * COLS))}</View>
            ))}
          </View>
          <Breaker />
        </>
      ) : null}

      {data ? null : (
        <View style={styles.section}>
          <View style={styles.rowWrap}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.cell}>
                <ProductCardSkeleton />
              </View>
            ))}
          </View>
        </View>
      )}
    </>
  );

  const listFooter = (
    <>
      <Breaker />

      {/* "ऑर्डर कैसे करें — 4 आसान कदम", for people ordering online for the first time. */}
      <View style={styles.section}>
        <Text style={styles.h2}>{site.sections.howTitle}</Text>
        <View style={styles.steps}>
          {[
            { icon: 'hand-click', text: site.sections.how1 },
            { icon: 'device-mobile', text: site.sections.how2 },
            { icon: 'map-pin', text: site.sections.how3 },
            { icon: 'clock-hour-4', text: site.sections.how4 },
          ].map((step, n) => (
            <View key={step.icon} style={styles.step}>
              <View style={styles.stepNum}>
                <Text style={styles.stepNumText}>{n + 1}</Text>
              </View>
              <Text style={styles.stepText}>{step.text}</Text>
              <Icon name={step.icon} size={22} color={colors.au600} />
            </View>
          ))}
        </View>
      </View>

      {/* The villages we serve — a clear answer to "do you come to my village?" */}
      {villages.length ? (
        <View style={[styles.section, { marginTop: space[6] }]}>
          <Text style={styles.h2}>{site.sections.areasTitle}</Text>
          <View style={styles.chips}>
            {villages.map((v) => (
              <View key={v.id} style={styles.chip}>
                <Icon name="map-pin" size={13} color={colors.au600} />
                <Text style={styles.chipText}>{pick(v.name, v.nameHi)}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {rates.length || settings.schoolsOn || settings.otherBazaar || settings.rideKinds.length ? (
        <View style={styles.rates}>
          {rates.length ? <Text style={styles.ratesHead}>{ratesDict[lang === 'en' ? 'en' : 'hi'].rates}</Text> : null}
          <View style={styles.ratesRow}>
            {rates.map((r) => (
              <Pressable key={r.slug} accessibilityRole="link" onPress={() => navigation.navigate('RateBoard', { slug: r.slug })} style={styles.chip}>
                <Icon name="chart-bar" size={13} color={colors.g700} />
                <Text style={styles.chipText}>{pick(r.nameEn, r.nameHi)}</Text>
              </Pressable>
            ))}
            {settings.schoolsOn ? (
              <Pressable accessibilityRole="link" onPress={() => navigation.navigate('Schools')} style={styles.chip}>
                <Icon name="article" size={13} color={colors.g700} />
                <Text style={styles.chipText}>{schoolsDict[lang === 'en' ? 'en' : 'hi'].title}</Text>
              </Pressable>
            ) : null}
            {settings.rideKinds.length ? (
              // v2 P10b — bike / auto / taxi booking (rides + rides_app on, a kind with a fare)
              <Pressable accessibilityRole="button" onPress={() => navigation.navigate('RideBook')} style={styles.chip}>
                <Icon name="motorbike" size={13} color={colors.g700} />
                <Text style={styles.chipText}>{ridesDict[lang === 'en' ? 'en' : 'hi'].title}</Text>
              </Pressable>
            ) : null}
            {settings.otherBazaar ? (
              // v2 P9e — opens the owner's link outside the app (switch on + https only; shared helper checks it)
              <Pressable
                accessibilityRole="link"
                onPress={() => {
                  const u = settings.otherBazaar?.url;
                  if (u) Linking.openURL(u).catch(() => undefined);
                }}
                style={styles.chip}
              >
                <Icon name="external-link" size={13} color={colors.g700} />
                <Text style={styles.chipText}>{lang === 'en' ? settings.otherBazaar.nameEn : settings.otherBazaar.nameHi}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <ShopBand shops={shops} testimonials={testimonials} social={settings.social} stripOn={settings.shopStripOn} onShop={(s) => navigation.navigate('Shop', { slug: s.slug })} />

      <View style={{ height: space[8] }} />
    </>
  );

  return (
    <View style={styles.screen}>
      {header}
      <FlatList
        data={data?.sections ?? []}
        keyExtractor={(sec) => String(sec.category.id)}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        initialNumToRender={EAGER_SECTIONS}
        maxToRenderPerBatch={3}
        windowSize={5}
        removeClippedSubviews
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadShelf();
              void load().finally(() => setRefreshing(false));
            }}
            colors={[colors.em700]}
          />
        }
        renderItem={({ item: sec, index: i }) => (
          <View>
            {i > 0 ? <Breaker /> : <View style={{ height: space[2] }} />}
            <View style={styles.section}>
              <SectionHead
                slug={sec.category.slug}
                icon={sec.category.icon}
                image={sec.category.image}
                title={pick(sec.category.name, sec.category.nameHi)}
                sub={`${site.sections.aToZ} · ${sec.total}`}
                more={site.sections.seeAll(sec.total)}
                onPressMore={() => openCategory(sec.category)}
              />
              {row(sec.items)}
            </View>
          </View>
        )}
      />

      <VillagePicker visible={pickerOpen} onClose={() => setPickerOpen(false)} onSelect={(v) => void onSelectVillage(v)} onNotListed={() => setPickerOpen(false)} />
    </View>
  );
}

/** One category = exactly one row of products. The next row belongs to the NEXT category. */
function Row({
  items,
  quantityFor,
  onOpen,
  onAdd,
  onQty,
}: {
  items: ProductCard[];
  quantityFor: (id: number) => number;
  onOpen: (p: ProductCard) => void;
  onAdd: (p: ProductCard) => void;
  onQty: (p: ProductCard, q: number) => Promise<void> | void;
}): React.JSX.Element {
  return (
    <View style={styles.rowWrap}>
      {items.slice(0, COLS).map((p) => (
        <View key={p.id} style={styles.cell}>
          <ProductTile p={p} quantityInCart={quantityFor(p.id)} onPress={() => onOpen(p)} onAdd={() => onAdd(p)} onQtyChange={(q) => onQty(p, q)} />
        </View>
      ))}
      {/* Keep the last row aligned when a category has fewer than three items. */}
      {items.length < COLS
        ? Array.from({ length: COLS - items.length }, (_, i) => <View key={`pad-${i}`} style={styles.cell} />)
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  section: { paddingHorizontal: space[4] },
  guide: { marginHorizontal: space[4], marginTop: space[2] },
  listEntry: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 48, paddingHorizontal: space[4] },
  listEntryText: { flex: 1, fontSize: t.base, fontFamily: font.bodySemi, color: colors.em700 },
  rowWrap: { flexDirection: 'row', gap: GAP, marginTop: 4 },
  cell: { flex: 1, minWidth: 0 },
  h2: { fontFamily: font.display, fontSize: t.xl, color: colors.ink, marginBottom: space[3] },
  steps: { gap: space[2] },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[3],
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[3],
  },
  stepNum: { height: 40, width: 40, borderRadius: radius.full, backgroundColor: colors.em700, alignItems: 'center', justifyContent: 'center' },
  stepNumText: { color: colors.au200, fontFamily: font.bodySemi, fontSize: t.base },
  stepText: { flex: 1, fontSize: t.body, color: colors.ink, paddingTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.line2,
    backgroundColor: colors.card,
  },
  chipText: { fontSize: t.body, color: colors.ink2 },
  rates: { paddingHorizontal: space[4], paddingTop: space[4], gap: space[2] },
  ratesHead: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink },
  ratesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
