import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigationRef } from '../navigation/ref';
import { askForNotifications, hasNotificationPermission } from '../services/fcm';
import { phone } from '../services/phoneAlerts';
import { markNotificationAsked, neverAskedForNotifications, shouldAskNotificationPermission } from '../services/storage';
import { useRingWords } from '../i18n/ringing';
import { useAuth } from '../store/auth';
import { colors, font, radius, shadow2, space, type as t } from '../theme/tokens';
import { Button } from './Button';
import { Icon } from './Icon';

/** Pages where a customer waits for somebody: only here does the question make sense to him. */
const WAITING = new Set(['OrderTracking', 'RideDetail', 'Deal', 'MedOrder', 'LabBooking', 'Consultation', 'PlanDetail', 'Chat']);

/** One press: the phone's own question; if it does not ask any more, its page with the switch. */
export async function switchOnNotifications(): Promise<boolean> {
  const on = await askForNotifications(true);
  if (!on) await phone?.openSettings('notifications').catch(() => false);
  return on;
}

/**
 * Owner 31 Dec — news of his own order is on for everybody, and it takes one press: the first time he waits for something
 * the phone puts its own small question ("Allow"). Said no? A week later one line of ours, yes or not now. Never on opening.
 */
export function NotifyAsk(): React.JSX.Element | null {
  const d = useRingWords();
  const { status } = useAuth();
  const { bottom } = useSafeAreaInsets();
  const [show, setShow] = useState(false);
  const asked = useRef(false);
  useEffect(() => {
    if (status !== 'authenticated') return setShow(false);
    const look = async (): Promise<void> => {
      const here = navigationRef.isReady() && WAITING.has(navigationRef.getCurrentRoute()?.name ?? '');
      if (!here) return setShow(false);
      if (asked.current || (await hasNotificationPermission()) || !(await shouldAskNotificationPermission())) return;
      asked.current = true;
      if (await neverAskedForNotifications()) await askForNotifications();
      else setShow(true);
    };
    const run = (): void => void look().catch(() => undefined);
    run();
    return navigationRef.addListener('state', run);
  }, [status]);
  if (!show) return null;
  return (
    <View style={[styles.card, { bottom: bottom + 72 }]} accessibilityRole="alert">
      <Icon name="bell" size={22} color={colors.em700} />
      <Text style={styles.text}>{d.askCustomer}</Text>
      <Button label={d.later} size="sm" variant="ghost" fullWidth={false} onPress={() => { setShow(false); void markNotificationAsked(); }} />
      <Button label={d.yes} size="sm" fullWidth={false} onPress={() => { setShow(false); void switchOnNotifications(); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { position: 'absolute', left: 10, right: 10, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: space[2], padding: space[3], borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, ...shadow2 },
  text: { flex: 1, minWidth: 180, fontSize: t.base, fontFamily: font.bodySemi, color: colors.ink },
});
