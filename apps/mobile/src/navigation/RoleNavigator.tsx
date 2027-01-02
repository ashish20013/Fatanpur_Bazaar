import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { roleWords, type Role, type Work } from '@fb/shared-types';
import { RingCheck } from '../components/RingSetup';
import { WORK_ICON } from '../components/WorkSwitch';
import { errText } from '../services/api';
import { useAuth } from '../store/auth';
import { keepPlace, takeKeptPlace } from './afterLogin';
import { CustomerNavigator } from './CustomerTabs';
import { SellerNavigator } from './SellerStack';
import { WorkerNavigator } from './WorkerStack';
import { DoctorNavigator } from './DoctorStack';
import { doctorDict } from '../i18n/doctor';
import { workerDict } from '../i18n/worker';
import { shopDict } from '../i18n/shop';
import { DeliveryNavigator } from './DeliveryStack';
import { StaffNavigator } from './StaffStack';
import { getStaffMode, setStaffMode, type StaffMode } from '../services/storage';
import { Icon } from '../components/Icon';
import { colors, font, radius, space, type as t } from '../theme/tokens';
import { useLang, useSite } from '../store/lang';

/**
 * Role comes ONLY from `/auth/me` (never cached client state) — RootNavigator mounts this
 * component after that call succeeds, so `user` here is always fresh.
 *
 * A staff member is also a customer: the shopkeeper orders his own groceries with the same
 * account. So after logging in they are asked once which side they want, exactly as the website
 * asks at login (`site.auth.choose` / `goPanel` / `goShop`).
 *
 * ⚠️ The answer is REMEMBERED. It used to live in component state, so every single launch
 * started on this screen — two taps before the owner could look at today's orders, fifty times
 * a day. The website asks once and then keeps you in your panel; so does this.
 *
 * Switching sides is in the Menu (staff) and on the account tab (customer), where the website
 * puts it — "ऊपर प्रोफ़ाइल आइकन से कभी भी बदल सकते हैं" — not under a button floating over the shop.
 */
interface AppMode {
  /** null for a plain customer — there is nothing to switch to. */
  mode: StaffMode | null;
  /** Swap sides, or pass null to be asked again. */
  switchTo: (m: StaffMode | null) => void;
  /** True when this account has a staff side at all. */
  canSwitch: boolean;
}

const AppModeContext = createContext<AppMode>({ mode: null, switchTo: () => {}, canSwitch: false });

/** Lets the Menu (staff) and the account tab (customer) offer "open my panel" / "shop as a customer". */
export function useAppMode(): AppMode {
  return useContext(AppModeContext);
}

export function RoleNavigator(): React.JSX.Element | null {
  const site = useSite();
  const { user, workAs } = useAuth();
  const { lang } = useLang();
  const [mode, setMode] = useState<StaffMode | null>(null);
  const [restored, setRestored] = useState(false);

  // A SELLER (v2 P7a), a WORKER (v2 P9c-2) and a DOCTOR (v2 P9d-1) choose like staff: their panel or shopping.
  const isStaff = Boolean(user) && user?.role !== 'CUSTOMER';

  useEffect(() => {
    if (!isStaff) {
      setRestored(true);
      return;
    }
    let live = true;
    void getStaffMode().then((m) => {
      if (!live) return;
      setMode(m);
      setRestored(true);
    });
    return () => {
      live = false;
    };
  }, [isStaff, user?.role]); // C292 — workAs() writes the mode before the role changes

  const choose = useCallback((m: StaffMode | null): void => {
    setMode(m);
    void setStaffMode(m);
  }, []);

  // he chose shopping: to the place where he had pressed "login" (the customer stack is on screen by now)
  useEffect(() => {
    if (!isStaff || !mode) return;
    if (mode === 'customer') takeKeptPlace();
    else keepPlace(null);
  }, [isStaff, mode]);

  const appMode = useMemo<AppMode>(() => ({ mode, switchTo: choose, canSwitch: isStaff }), [mode, choose, isStaff]);

  // Signed out: the shop, not a login wall (§A8.4). It is the SAME component as the one a
  // signed-in customer gets, in the same place, so logging in does not tear the navigator down.
  if (!user) return <CustomerNavigator />;

  // A plain customer has nothing to choose.
  if (user.role === 'CUSTOMER') return <CustomerNavigator />;

  // Wait for the remembered answer rather than flashing the choice screen for a moment.
  if (!restored) return null;

  if (mode === 'customer' || mode === 'staff') {
    return (
      <AppModeContext.Provider value={appMode}>
        {mode === 'customer' ? <CustomerNavigator /> : user.role === 'DELIVERY_BOY' ? <DeliveryNavigator /> : user.role === 'SELLER' ? <SellerNavigator /> : user.role === 'WORKER' ? <WorkerNavigator /> : user.role === 'DOCTOR' ? <DoctorNavigator /> : <StaffNavigator key={user.role} />}
        {mode === 'staff' ? <RingCheck /> : null}
      </AppModeContext.Provider>
    );
  }

  const hint = (r: Role): string => (r === 'DELIVERY_BOY' ? site.auth.goPanelStaff : r === 'SELLER' ? shopDict.hi.panelHint : r === 'WORKER' ? workerDict.hi.panelHint : r === 'DOCTOR' ? doctorDict.hi.panelHint : site.auth.goPanelHint);
  const open = async (r: Role): Promise<void> => {
    try {
      if (r !== user.role) await workAs(r);
      choose('staff');
    } catch (e) {
      Alert.alert(errText(e));
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.greeting}>{site.auth.welcomeBack(user.name || user.phone || user.email || '')}</Text>
        <Text style={styles.title}>{site.auth.choose}</Text>

        {user.roles.map((r) => (
          <Pressable key={r} testID={`choose-${r}`} accessibilityRole="button" style={({ pressed }) => [styles.card, pressed && styles.cardPressed]} onPress={() => void open(r)}>
            <View style={styles.iconCircle}>
              <Icon name={WORK_ICON[r] ?? 'layout-dashboard'} size={22} color={colors.au200} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{user.roles.length > 1 ? roleWords[lang === 'en' ? 'en' : 'hi'].works[r as Work] : site.auth.goPanel}</Text>
              {user.roles.length > 1 ? null : <Text style={styles.cardHelp}>{hint(r)}</Text>}
            </View>
            <Icon name="chevron-right" size={18} color={colors.ink3} />
          </Pressable>
        ))}

        <Pressable style={({ pressed }) => [styles.card, pressed && styles.cardPressed]} onPress={() => choose('customer')}>
          <View style={[styles.iconCircle, styles.iconCircleShop]}>
            <Icon name="shopping-bag" size={22} color={colors.em800} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{site.auth.goShop}</Text>
            <Text style={styles.cardHelp}>{site.auth.goShopHint}</Text>
          </View>
          <Icon name="chevron-right" size={18} color={colors.ink3} />
        </Pressable>

        <Text style={styles.foot}>{site.auth.switchAnytime}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  container: { flexGrow: 1, paddingVertical: space[4], justifyContent: 'center', paddingHorizontal: space[5], gap: space[3] },
  greeting: { fontSize: t.body, color: colors.ink2, textAlign: 'center' },
  title: { fontFamily: font.display, fontSize: t.xxl, color: colors.ink, textAlign: 'center', marginBottom: space[2] },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space[4],
  },
  cardPressed: { backgroundColor: colors.paper2 },
  iconCircle: { height: 46, width: 46, borderRadius: radius.full, backgroundColor: colors.em700, alignItems: 'center', justifyContent: 'center' },
  iconCircleShop: { backgroundColor: colors.au200 },
  cardTitle: { fontSize: t.body, fontFamily: font.bodySemi, color: colors.ink },
  cardHelp: { fontSize: t.base, color: colors.ink3, marginTop: 2 },
  foot: { fontSize: t.sm, color: colors.ink3, textAlign: 'center', marginTop: space[2] },
});
