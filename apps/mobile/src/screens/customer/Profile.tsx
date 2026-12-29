import { ContactButtons } from '../../components/ContactButtons';
import { RingSetupLink } from '../../components/RingSetup';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import type { CompositeScreenProps } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { BOARD_FEATURE, boardWords, MENU_DOORS, type OrderSummary } from '@fb/shared-types';
import type { CustomerStackParamList, CustomerTabParamList } from '../../navigation/CustomerTabs';
import { useAuth } from '../../store/auth';
import { useAppMode } from '../../navigation/RoleNavigator';
import { api, ApiError } from '../../services/api';
import { getAutoSay, setAutoSay } from '../../services/storage';
import { voiceGuideDict } from '../../i18n/voiceGuide';
import { syncLang } from '../../services/langSync';
import { AddressForm, type AddressFormValue } from '../../components/AddressForm';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { Money } from '../../components/Money';
import { StatusBadge } from '../../components/StatusBadge';
import { ListRowSkeleton } from '../../components/Skeleton';
import { openCategory } from '../../services/rail';
import { JoinLinks } from '../../components/JoinLinks';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { useLang, useSite, useT, useStamp } from '../../store/lang';
import { useSettings } from '../../store/settings';
import { CONFIG } from '../../config';
import { bulkDict } from '../../i18n/bulk';
import { consultDict } from '../../i18n/consult';
import { workDict } from '../../i18n/work';
import { medDict } from '../../i18n/medical';
import { careDict } from '../../i18n/care';
import { ridesDict } from '../../i18n/rides';
import { APP_VERSION } from '../../constants';

type Props = CompositeScreenProps<
  BottomTabScreenProps<CustomerTabParamList, 'Profile'>,
  NativeStackScreenProps<CustomerStackParamList>
>;

interface AddressRow {
  id: number;
  receiverName: string;
  phone: string;
  line1: string;
  landmark: string | null;
  villageId: number | null;
  villageName: string | null;
  villageNameHi: string | null;
  areaText: string | null;
  isDefault: boolean;
  isServiceable: boolean;
  lat: number | null;
  lng: number | null;
  directions?: string | null;
  guardianName?: string | null;
}

/**
 * मेरा खाता — the app's half of the website's `/mera` plus its account tab row
 * (apps/web/src/app/(app)/mera/page.tsx and the `customerTabs` in that area's layout):
 * wallet balance and referral code as two cards, the last few orders, then the account pages.
 *
 * ⚠️ A GUEST gets a different screen, and that matters. The website answers /mera with a redirect
 * to /login, but the app lets anyone browse (the shop is the first thing a new user should see),
 * so this tab is where a guest arrives. It used to show them the full account page: four links
 * that every one answered 401, an empty address book, and a "लॉगआउट" button for an account they
 * did not have. Now they get the invitation the website's /login page gives them.
 */
export default function ProfileScreen({ navigation }: Props): React.JSX.Element {
  const site = useSite();
  const hi = useT();
  const settings = useSettings();
  const { lang, setLang } = useLang();
  const stamp = useStamp();
  const { user, logout } = useAuth();
  const { switchTo, canSwitch } = useAppMode();
  const isGuest = !user;
  /*
   * ⚠️ The live user, for `load` to read when it RUNS rather than when it was created.
   *
   * Tab screens are frozen while they are not the one on screen, so the account tab that a
   * guest opened keeps its signed-out render until it is looked at again. Its focus listener
   * therefore fires a `load` that was built while there was no account — which returned
   * straight away, left the skeletons up, and made a long-standing customer's account look
   * brand new. Reading the ref means the function always sees who is signed in now.
   */
  const userRef = useRef(user);
  userRef.current = user;

  const [addresses, setAddresses] = useState<AddressRow[] | null>(null);
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [balance, setBalance] = useState<string | null>(null);
  const [mode, setMode] = useState<{ kind: 'view' } | { kind: 'form'; editing?: AddressRow }>({
    kind: 'view',
  });
  const [error, setError] = useState<string | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  /*
   * ⚠️ Each piece is fetched on its own, and a failure in one never blanks the others.
   *
   * These four used to go out in a single `Promise.all` with a shared try/catch. One rejected
   * call — and right after a login one of them does, before the new session has settled — left
   * `addresses`, `orders` and `balance` all null, so a customer who had been shopping here for
   * months opened their account and saw no address and no orders. That is precisely the
   * "existing customer ko naya customer samajh raha hai" complaint: the data was on the server
   * the whole time (the second visit showed it), the screen had simply thrown it away.
   *
   * It also re-runs every time the tab is opened, the way the website re-renders the page on
   * each visit — so anything that did fail is right again a moment later.
   */
  const load = useCallback(async () => {
    // Nothing here is readable without an account, so a guest must not even ask (every call
    // would 401 and the screen would fill with errors it cannot do anything about).
    if (!userRef.current) return;
    setError(null);
    const fail = (e: unknown): void => setError(e instanceof ApiError ? e.messageHi : site.common.error);

    // The account's own preference wins on first load: somebody who reads the website in
    // English should not have to switch the app over by hand as well.
    void api
      .get<{ language?: 'hi' | 'en' }>('/users/me')
      .then((profile) => {
        if (profile.language && profile.language !== lang) setLang(profile.language);
      })
      .catch(() => undefined); // a preference we could not read is not worth an error on screen

    void api.get<AddressRow[]>('/users/me/addresses').then(setAddresses).catch(fail);

    void api
      .paged<OrderSummary>('/orders', { perPage: 5 })
      .then((page) => setOrders(page.items))
      .catch(fail);

    void api
      .get<{ balance: string }>('/users/me/wallet')
      .then((w) => setBalance(w.balance))
      .catch(() => setBalance('0.00'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
    // Re-read on every visit to the tab, and the moment an account appears (logging in while
    // this tab sat in the background is the common case). This screen is the one that has to
    // be right: it is where a customer checks that the shop still knows who they are.
    return navigation.addListener('focus', () => void load());
  }, [load, navigation, user?.id]);

  const changeLanguage = (next: 'hi' | 'en'): void => {
    setLang(next); // the whole app re-renders in the new language, not just this row
    syncLang(next);
  };

  const deleteAddress = (id: number): void => {
    Alert.alert(site.address.deleteConfirm, undefined, [
      { text: site.common.cancel, style: 'cancel' },
      {
        text: site.common.yes,
        style: 'destructive',
        onPress: () => {
          api
            .delete(`/users/me/addresses/${id}`)
            .then(load)
            .catch((e) => setError(e instanceof ApiError ? e.messageHi : site.common.error));
        },
      },
    ]);
  };

  const doLogout = (): void => {
    Alert.alert(site.menu.logout, site.account.logoutConfirm, [
      { text: site.common.cancel, style: 'cancel' },
      { text: site.menu.logout, style: 'destructive', onPress: () => void logout() },
    ]);
  };

  /*
   * Closing the account for good — required by Google Play for any app with sign-up, and the
   * customer's right regardless.
   *
   * ⚠️ Two steps on purpose. The server is asked FIRST what this person would actually lose, and
   * that is read out before anything is destroyed. Many of these customers are ordering online for
   * the first time; a destructive button that acts on the first tap would take wallet money or
   * cancel a van already on its way, and they would only find out afterwards. The server refuses
   * in those two cases anyway — this just means they are told why instead of seeing an error.
   */
  const doDeleteAccount = (): void => {
    void (async () => {
      setBusyDelete(true);
      try {
        const p = await api.get<{
          canDelete: boolean;
          blockedReason: string | null;
          walletBalance: string;
          orders: number;
          addresses: number;
        }>('/users/me/delete-preview');

        if (!p.canDelete) {
          Alert.alert(site.account.deleteTitle, p.blockedReason ?? site.common.error, [
            { text: site.common.close },
          ]);
          return;
        }

        const lines = [
          site.account.deleteWhatGoes,
          `• ${site.account.deleteItemProfile}`,
          `• ${site.account.deleteItemAddresses} (${p.addresses})`,
          `• ${site.account.deleteItemLogins}`,
          '',
          p.orders > 0 ? site.account.deleteOrdersKept.replace('{n}', String(p.orders)) : '',
          site.account.deleteFinal,
        ]
          .filter(Boolean)
          .join('\n');

        Alert.alert(site.account.deleteConfirmTitle, lines, [
          { text: site.common.cancel, style: 'cancel' },
          {
            text: site.account.deleteYes,
            style: 'destructive',
            onPress: () => {
              void (async () => {
                try {
                  await api.post('/users/me/delete', {});
                  // The server has already revoked every session; logging out locally just clears
                  // this phone's copy of the tokens and takes them back to the login screen.
                  await logout();
                } catch (e) {
                  setError(e instanceof ApiError ? e.messageHi : site.common.error);
                }
              })();
            },
          },
        ]);
      } catch (e) {
        setError(e instanceof ApiError ? e.messageHi : site.common.error);
      } finally {
        setBusyDelete(false);
      }
    })();
  };

  const [autoSay, setAutoSayOn] = useState(false);
  useEffect(() => void getAutoSay().then(setAutoSayOn), []);
  const v = voiceGuideDict[lang === 'en' ? 'en' : 'hi'];
  const languageRow = (
    <>
      {/* v2 P11c — kept on this phone, so a guest has it too */}
      {settings.guideOn ? (
        <View style={styles.linkRow}>
          <Icon name="speakerphone" size={20} color={colors.em700} />
          <View style={{ flex: 1 }}>
            <Text style={styles.linkRowText}>{v.auto}</Text>
            <Text style={styles.statLabel}>{v.settingHelp}</Text>
          </View>
          <Switch
            value={autoSay}
            onValueChange={(on) => {
              setAutoSayOn(on);
              void setAutoSay(on);
            }}
            accessibilityLabel={v.auto}
            trackColor={{ true: colors.g500, false: colors.line }}
          />
        </View>
      ) : null}
      <Text style={styles.section}>{site.account.language}</Text>
      <View style={styles.langRow}>
        {(['hi', 'en'] as const).map((l) => (
          <Pressable
            key={l}
            style={[styles.langChip, lang === l && styles.langChipActive]}
            onPress={() => changeLanguage(l)}
          >
            <Text style={[styles.langText, lang === l && styles.langTextActive]}>
              {l === 'hi' ? site.lang.hi : site.lang.en}
            </Text>
          </Pressable>
        ))}
      </View>
    </>
  );

  /*
   * Niyam aur nitiyon ke page.
   *
   * ⚠️ Ye sirf madad ke liye nahi — Google Play ki User Data policy kehti hai ki privacy policy
   * ka link "within the app itself" hona chahiye, sirf Play Console me daalna kaafi nahi. Iske
   * bina app review me reject ho jaati hai.
   *
   * Content app me copy karne ke bajaye website ke page kholte hain: wahi text admin panel se
   * badalta hai, to APK ke andar ki copy pehli hi badlav par purani pad jaati — aur purani
   * privacy policy wahi cheez hai jo Play pakadta hai.
   *
   * ⚠️ Ye block guest ko bhi dikhta hai (neeche dono branch me render hota hai). Reviewer bina
   * login kiye bhi policy tak pahunch sakna chahiye.
   */
  const policyLinks: { key: string; label: string; icon: string; path: string }[] = [
    { key: 'about', label: site.footer.about, icon: 'info-circle', path: '/about' },
    { key: 'faq', label: site.footer.faq, icon: 'message', path: '/faq' },
    { key: 'shipping', label: site.footer.shipping, icon: 'truck-delivery', path: '/shipping' },
    { key: 'refund', label: site.footer.refund, icon: 'receipt', path: '/refund' },
    { key: 'terms', label: site.footer.terms, icon: 'file-text', path: '/terms' },
    { key: 'privacy', label: site.footer.privacy, icon: 'lock', path: '/privacy' },
    { key: 'blog', label: site.nav.blog, icon: 'article', path: '/blog' },
  ];

  const openPolicy = async (path: string): Promise<void> => {
    try {
      await Linking.openURL(`${CONFIG.siteUrl}${path}`);
    } catch {
      // Phone par koi browser hi na ho — bahut kam hota hai, par chup-chaap kuch na hona
      // sabse bura hai: dabaya aur kuch nahi khula.
      Alert.alert(site.common.error, `${CONFIG.siteUrl}${path}`);
    }
  };

  // v2 P13 (owner 25 Dec) — every registration; this menu and the end of the home are its only doors
  const everything = (
    <>
      <View style={{ height: space[3] }} />
      {MENU_DOORS.filter((d) => settings.doors.includes(d)).map((d) => (
        // C185 (owner 26 Dec) — opened from here, no longer from the category rail
        <Pressable key={d} accessibilityRole="button" style={styles.linkRow} onPress={() => openCategory(navigation.navigate, { slug: d, feature: d })}>
          <Icon name={d === 'plans' ? 'calendar' : 'gift'} size={20} color={colors.em700} />
          <Text style={styles.linkRowText}>{d === 'plans' ? site.menu.plans : site.menu.bulk}</Text>
          <Icon name="chevron-right" size={16} color={colors.ink3} />
        </Pressable>
      ))}
      <JoinLinks />
    </>
  );

  const support = (
    <>
      <Text style={styles.section}>{site.menu.support}</Text>
      {settings.supportChatOn ? (
        <Pressable accessibilityRole="button" style={styles.linkRow} onPress={() => navigation.navigate('Help')}>
          <Icon name="headset" size={20} color={colors.em700} />
          <Text style={styles.linkRowText}>{hi.support.withCare}</Text>
          <Icon name="chevron-right" size={16} color={colors.ink3} />
        </Pressable>
      ) : null}
      <ContactButtons />
      {policyLinks.map((l) => (
        <Pressable key={l.key} style={styles.linkRow} onPress={() => void openPolicy(l.path)}>
          <Icon name={l.icon} size={18} color={colors.em700} />
          <Text style={styles.linkRowText}>{l.label}</Text>
          <Icon name="external-link" size={14} color={colors.ink3} />
        </Pressable>
      ))}
    </>
  );

  if (isGuest) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.pad}>
        <View style={styles.card}>
          <Text style={styles.name}>{site.menu.guest}</Text>
          <Text style={styles.phone}>{site.menu.guestHint}</Text>
          <Text style={styles.lead}>{site.auth.lead}</Text>
          <View style={{ height: space[3] }} />
          <Button label={site.menu.login} onPress={() => navigation.navigate('Phone')} />
        </View>

        <View style={styles.perks}>
          {[site.auth.perk1, site.auth.perk2, site.auth.perk3].map((p) => (
            <View key={p} style={styles.perk}>
              <Icon name="circle-check" size={17} color={colors.em600} />
              <Text style={styles.perkText}>{p}</Text>
            </View>
          ))}
        </View>

        {everything}
        {languageRow}
        {support}
        <Text style={styles.version}>
          {site.account.version} {APP_VERSION}
        </Text>
      </ScrollView>
    );
  }

  if (mode.kind === 'form') {
    const editing = mode.editing;
    const initial: Partial<AddressFormValue> | undefined = editing
      ? {
          id: editing.id,
          receiverName: editing.receiverName,
          phone: editing.phone.replace(/^91/, ''),
          villageId: editing.villageId,
          villageName: editing.villageNameHi || editing.villageName || '',
          areaText: editing.areaText ?? '',
          // A52 — the saved pin comes back unchanged, so the server keeps how it was confirmed
          lat: editing.lat,
          lng: editing.lng,
          directions: editing.directions ?? null,
          guardianName: editing.guardianName ?? null,
        }
      : undefined;
    return (
      <AddressForm
        initial={initial}
        onCancel={() => setMode({ kind: 'view' })}
        onSaved={async () => {
          await load();
          setMode({ kind: 'view' });
        }}
      />
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.pad}>
      <Text style={styles.h1}>{site.account.title}</Text>

      {/* The website's two cards, in the website's order: balance then referral code. */}
      <View style={styles.statRow}>
        <Pressable style={styles.stat} onPress={() => navigation.navigate('Wallet')}>
          <Text style={styles.statLabel}>{site.account.balance}</Text>
          {balance === null ? <Text style={styles.statValue}>—</Text> : <Money value={balance} size={t.lg} />}
        </Pressable>
        {settings.referralOn ? (
          <Pressable style={styles.stat} onPress={() => navigation.navigate('Refer')} accessibilityRole="button">
            <Text style={styles.statLabel}>{site.account.referralCode}</Text>
            <Text selectable style={styles.statCode}>
              {user.referralCode ?? '—'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.rowBetween}>
        <Text style={styles.section}>{site.order.myOrders}</Text>
        <Pressable onPress={() => navigation.navigate('Orders')}>
          <Text style={styles.link}>{site.common.more}</Text>
        </Pressable>
      </View>
      {orders === null ? (
        <ListRowSkeleton />
      ) : orders.length === 0 ? (
        <Text style={styles.empty}>{site.order.none}</Text>
      ) : (
        <View style={styles.list}>
          {orders.map((o, i) => (
            <Pressable
              key={o.orderNumber}
              style={[styles.orderRow, i > 0 && styles.nextRow]}
              onPress={() => navigation.navigate('OrderTracking', { orderNumber: o.orderNumber })}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.orderNo}>{o.orderNumber}</Text>
                <Text style={styles.orderDate}>
                  {stamp(o.placedAt, true)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <StatusBadge status={o.status} />
                <Money value={o.payable} size={t.base} />
              </View>
            </Pressable>
          ))}
        </View>
      )}

      <View style={styles.rowBetween}>
        <Text style={styles.section}>{site.account.addresses}</Text>
        <Pressable onPress={() => setMode({ kind: 'form' })}>
          <Text style={styles.link}>{site.address.addNew}</Text>
        </Pressable>
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {addresses === null ? (
        <ListRowSkeleton />
      ) : addresses.length === 0 ? (
        <Text style={styles.empty}>{site.address.empty}</Text>
      ) : (
        <FlatList
          data={addresses}
          keyExtractor={(a) => String(a.id)}
          scrollEnabled={false}
          contentContainerStyle={{ gap: space[2] }}
          renderItem={({ item }) => (
            <View style={styles.addrRow}>
              <Pressable style={{ flex: 1 }} onPress={() => setMode({ kind: 'form', editing: item })}>
                <Text style={styles.addrName}>
                  {item.receiverName} · {item.villageNameHi || item.villageName || '—'}
                </Text>
                <Text style={styles.addrLine} numberOfLines={1}>
                  {item.line1}
                </Text>
                {!item.isServiceable ? <Text style={styles.addrBadge}>{site.address.outOfArea}</Text> : null}
              </Pressable>
              <Pressable onPress={() => deleteAddress(item.id)} hitSlop={8}>
                <Icon name="trash" size={18} color={colors.danger} />
              </Pressable>
            </View>
          )}
        />
      )}

      <View style={{ height: space[4] }} />
      {[
        { label: site.account.wallet, route: 'Wallet' as const, icon: 'wallet' },
        // v2 P5d — only while the owner keeps plans ON
        // v2 P6a — chat with customer care (no phone numbers)
        ...(settings.supportChatOn ? [{ label: hi.support.chats, route: 'Chats' as const, icon: 'message' }] : []),
        ...(settings.bulkOn ? [{ label: bulkDict[lang === 'en' ? 'en' : 'hi'].mine, route: 'MyBulkOrders' as const, icon: 'gift' }] : []),
        // v2 P9d-2 — doctor consultations (doctor + doctor_app on)
        ...(settings.doctorAppOn ? [{ label: consultDict[lang === 'en' ? 'en' : 'hi'].mine, route: 'MyConsultations' as const, icon: 'stethoscope' }] : []),
        // v2 P10b — rides
        // v2 P14h — tests and reports
        ...(settings.labsOn || settings.hospitalOn ? [{ label: careDict[lang === 'en' ? 'en' : 'hi'].mine, route: 'MyLabs' as const, icon: 'clipboard-check' }] : []),
        // v2 P14g — medicines
        ...(settings.medicalOn ? [{ label: medDict[lang === 'en' ? 'en' : 'hi'].mine, route: 'MyMedicines' as const, icon: 'stethoscope' }] : []),
        // v2 P14e — services
        ...(settings.workOn ? [{ label: workDict[lang === 'en' ? 'en' : 'hi'].mine, route: 'MyWork' as const, icon: 'users' }] : []),
        ...(settings.ridesAppOn ? [{ label: ridesDict[lang === 'en' ? 'en' : 'hi'].mine, route: 'MyRides' as const, icon: 'motorbike' }] : []),
        ...(settings.doors.some((d) => (Object.values(BOARD_FEATURE) as string[]).includes(d)) ? [{ label: boardWords[lang === 'en' ? 'en' : 'hi'].mine, route: 'MyPosts' as const, icon: 'flag' }] : []),
        ...(settings.plansOn ? [{ label: hi.plans.mine, route: 'MyPlans' as const, icon: 'calendar' }] : []),
        // { label: site.account.prescriptions, route: 'Prescriptions' as const, icon: 'file-text' },
        { label: site.account.notifications, route: 'Notifications' as const, icon: 'bell' },
      ].map((l) => (
        <Pressable key={l.route} style={styles.linkRow} onPress={() => navigation.navigate(l.route)}>
          <Icon name={l.icon} size={18} color={colors.em700} />
          <Text style={styles.linkRowText}>{l.label}</Text>
          <Icon name="chevron-right" size={16} color={colors.ink3} />
        </Pressable>
      ))}

      <RingSetupLink />

      {/* A staff member shopping on their own account gets back to their panel from here —
          the website says exactly this: "ऊपर प्रोफ़ाइल आइकन से कभी भी बदल सकते हैं". */}
      {canSwitch ? (
        <Pressable style={styles.linkRow} onPress={() => switchTo('staff')}>
          <Icon name="layout-dashboard" size={18} color={colors.em700} />
          <Text style={styles.linkRowText}>{site.auth.goPanelStaff}</Text>
          <Icon name="chevron-right" size={16} color={colors.ink3} />
        </Pressable>
      ) : null}

      {everything}
      {languageRow}
      {support}

      <View style={{ height: space[6] }} />
      <Button label={site.menu.logout} onPress={doLogout} variant="danger" />

      {/*
        Account deletion sits below logout, as plain text rather than a second red button —
        it must be findable (Play requires it, and people have the right to it) without sitting
        next to "logout" looking like the same kind of action.
      */}
      <Pressable style={styles.deleteRow} onPress={doDeleteAccount} disabled={busyDelete} hitSlop={8}>
        <Text style={styles.deleteText}>{busyDelete ? site.common.loading : site.account.deleteTitle}</Text>
      </Pressable>
      <Text style={styles.deleteHint}>{site.account.deleteHint}</Text>

      <Text style={styles.version}>
        {site.account.version} {APP_VERSION}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], paddingBottom: space[10] },
  h1: { fontFamily: font.display, fontSize: t.xxl, color: colors.ink, marginBottom: space[3] },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[4],
  },
  name: { fontFamily: font.display, fontSize: t.xxl, color: colors.ink },
  phone: { fontSize: t.body, color: colors.ink2, marginTop: 2 },
  lead: { fontSize: t.base, color: colors.ink3, marginTop: space[2], lineHeight: 22 },
  perks: { gap: space[2], marginTop: space[3] },
  perk: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
  perkText: { flex: 1, fontSize: t.base, color: colors.ink2 },
  statRow: { flexDirection: 'row', gap: space[3] },
  stat: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[3],
  },
  statLabel: { fontSize: t.sm, color: colors.ink3 },
  statValue: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink },
  statCode: { fontSize: t.lg, fontFamily: font.bodySemi, color: colors.ink, letterSpacing: 2, marginTop: 2 },
  partner: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 64, padding: space[3], backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  partnerTitle: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  section: {
    fontSize: t.body,
    fontFamily: font.bodySemi,
    color: colors.ink,
    marginTop: space[5],
    marginBottom: space[2],
  },
  rowBetween: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  link: { color: colors.em700, fontFamily: font.bodySemi, fontSize: t.base },
  empty: { color: colors.ink3, fontSize: t.base, paddingVertical: space[2] },
  errorText: { color: colors.danger, fontSize: t.base, marginBottom: space[2] },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    padding: space[3],
  },
  list: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  nextRow: { borderTopWidth: 1, borderTopColor: colors.line },
  orderNo: { fontSize: t.body, fontFamily: font.bodySemi, color: colors.ink },
  orderDate: { fontSize: t.sm, color: colors.ink3, marginTop: 2 },
  addrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[3],
  },
  addrName: { fontSize: t.body, fontFamily: font.bodySemi, color: colors.ink },
  addrLine: { fontSize: t.base, color: colors.ink3, marginTop: 2 },
  addrBadge: { fontSize: t.xs, color: colors.danger, marginTop: 4 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    height: 52,
    paddingHorizontal: space[3],
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: space[2],
  },
  linkRowText: { flex: 1, fontSize: t.body, color: colors.ink },
  langRow: { flexDirection: 'row', gap: space[2] },
  langChip: {
    height: 44,
    paddingHorizontal: space[4],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line2,
    backgroundColor: colors.card,
    justifyContent: 'center',
  },
  langChipActive: { backgroundColor: colors.em700, borderColor: colors.em700 },
  langText: { fontSize: t.body, color: colors.ink2 },
  langTextActive: { color: colors.white, fontFamily: font.bodySemi },
  supportCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[3],
  },
  supportText: { fontSize: t.body, color: colors.ink },
  version: { fontSize: t.xs, color: colors.ink3, textAlign: 'center', marginTop: space[4] },
  // 48px of height so it is a real tap target on a cheap phone, but visually quiet.
  deleteRow: { minHeight: 48, justifyContent: 'center', alignItems: 'center', marginTop: space[5] },
  deleteText: { fontSize: t.sm, color: colors.danger, textDecorationLine: 'underline' },
  deleteHint: { fontSize: t.xs, color: colors.ink3, textAlign: 'center', marginTop: 2 },
});
