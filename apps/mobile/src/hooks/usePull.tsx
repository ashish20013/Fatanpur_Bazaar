import React, { useState } from 'react';
import { RefreshControl, type RefreshControlProps } from 'react-native';
import { colors } from '../theme/tokens';

const subs = new Set<() => void>();
/** The shop's settings and texts hang on no one screen: they are read again whenever somebody pulls one down. */
export function onPull(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}
export const pulled = (): void => subs.forEach((f) => f());

/**
 * C310 — pull the page down to read it again: `<ScrollView refreshControl={usePull(load)}>`. Pass null while the reload would
 * wipe something typed and not saved: the control stays but sleeps — taking it away would build the page anew and close the keyboard.
 */
export function usePull(load: (() => unknown) | null): React.ReactElement<RefreshControlProps> {
  const [on, setOn] = useState(false);
  const go = async (): Promise<void> => {
    if (!load) return;
    setOn(true);
    pulled();
    // some loads only start the request; the half second shows that the pull was felt
    await Promise.all([(async () => load())().catch(() => undefined), new Promise((r) => setTimeout(r, 500))]);
    setOn(false);
  };
  return <RefreshControl enabled={load !== null} refreshing={on} onRefresh={() => void go()} colors={[colors.em700]} />;
}
