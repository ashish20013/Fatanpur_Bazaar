import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigationRef } from '../navigation/ref';
import { useSettings } from '../store/settings';
import { useT } from '../store/lang';
import { colors, layout, shadow2 } from '../theme/tokens';
import { Icon } from './Icon';

/** Height of what is pinned to the bottom of the tab screens (bag, shops, tabs) — it changes with the bag. */
let barH = 0;
const subs = new Set<() => void>();
export function setBottomBar(h: number): void {
  if (h === barH) return;
  barH = h;
  subs.forEach((f) => f());
}
const subscribe = (f: () => void): (() => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

/** the chat screens themselves */
const HIDE_ON = new Set(['Help', 'Chat', 'RiderChat', 'WorkerChat', 'SellerChat', 'DoctorChat']);
const TABS = new Set(['Home', 'Cart', 'Orders', 'Profile', 'Dashboard', 'Assigned', 'History', 'Earnings']);
/** a pay or save bar of their own stands at the bottom */
const OWN_BAR = new Set(['Cart', 'Checkout', 'Product', 'Medical', 'Labs', 'Hospital', 'ListShop']);

/** C232 (owner 27 Dec) — customer care from every screen, signed in or not; drawn once over each navigator, like the website's. */
export function CareFab(): React.JSX.Element | null {
  const { supportChatOn } = useSettings();
  const label = useT().support.withCare;
  const insets = useSafeAreaInsets();
  const bar = useSyncExternalStore(subscribe, () => barH);
  const [active, setActive] = useState('Home');
  useEffect(() => {
    const read = (): void => {
      if (navigationRef.isReady()) setActive(navigationRef.getCurrentRoute()?.name ?? 'Home');
    };
    read();
    return navigationRef.addListener('state', read);
  }, []);
  if (!supportChatOn || HIDE_ON.has(active)) return null;
  const base = TABS.has(active) ? bar || layout.bottomNavH + 8 + insets.bottom : insets.bottom;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => (navigationRef.navigate as (n: string) => void)('Help')} style={({ pressed }) => [styles.fab, { bottom: base + (OWN_BAR.has(active) ? 84 : 12) }, pressed && { backgroundColor: colors.em800 }]}>
      <Icon name="headset" size={24} color={colors.white} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: { position: 'absolute', right: 12, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.em700, borderWidth: 2, borderColor: colors.white, ...shadow2 },
});
