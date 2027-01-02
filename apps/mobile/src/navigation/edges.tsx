import React, { useSyncExternalStore } from 'react';
import { Keyboard, View } from 'react-native';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomBar } from '../components/CareFab';
import { colors } from '../theme/tokens';

/*
 * The app draws under the phone's own bars (Android 15 forces it, gradle.properties turns it on for the older ones, so all
 * phones behave the same). These few lines keep every page clear of the clock above and the ◁ ○ □ buttons below: the
 * navigators use them, so a new screen is right without doing anything.
 */

let up = false;
const subs = new Set<() => void>();
const set = (v: boolean) => (): void => {
  up = v;
  subs.forEach((f) => f());
};
Keyboard.addListener('keyboardDidShow', set(true));
Keyboard.addListener('keyboardDidHide', set(false));

export function useKeyboardUp(): boolean {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => up,
  );
}

/** Pages of a stack: their own title bar (dark clock on white) and room for the buttons below. */
export function useStackLook(): NativeStackNavigationOptions {
  const insets = useSafeAreaInsets();
  const bag = useBottomBar().page; // the bag bar under the page has already left that room
  const typing = useKeyboardUp();
  return {
    headerStyle: { backgroundColor: colors.card },
    headerTintColor: colors.ink,
    headerTitleStyle: { fontSize: 16 },
    statusBarStyle: 'dark',
    contentStyle: { backgroundColor: colors.paper, paddingBottom: bag || typing ? 0 : insets.bottom },
  };
}

/** The page that holds the tabs: the tab bar and the green band leave the room themselves. */
export const TABS_LOOK: NativeStackNavigationOptions = { headerShown: false, statusBarStyle: 'light', contentStyle: { backgroundColor: colors.paper, paddingBottom: 0 } };

/** Tab pages without a header of their own: the green band runs on behind the clock. */
export function UnderClock({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
      <View style={{ height: top, backgroundColor: colors.band }} />
      {children}
    </View>
  );
}
