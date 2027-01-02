import type { NavigationState, PartialState } from '@react-navigation/native';
import { navigationRef } from './ref';

/**
 * C316 — after logging in he stands where he was when he pressed "login": the product he wanted to buy, the tab he was on.
 * The login screens are taken out of the stack and the rest of it stays as it is, scrolled and filled in.
 */
export type Then = { name: string; params?: object };
export interface Place {
  name: string;
  key?: string;
  params?: object;
  state?: NavigationState | PartialState<NavigationState>;
}
type Stack = { routes: readonly { name: string; key?: string; params?: object; state?: NavigationState | PartialState<NavigationState> }[] };

/** What lies under the login screens. A screen that cannot be shown to a visitor sent itself along as `then`. */
export function placeUnder(stack: Stack): Place[] {
  const asked = stack.routes.find((r) => r.name === 'Phone')?.params as { then?: Then } | undefined;
  const left: Place[] = stack.routes.filter((r) => r.name !== 'Phone' && r.name !== 'Otp').map(({ name, key, params, state }) => ({ name, key, params, state }));
  return [...(left.length ? left : [{ name: 'Tabs' }]), ...(asked?.then ? [asked.then] : [])];
}

const stand = (routes: Place[]): void => navigationRef.reset({ index: routes.length - 1, routes } as never);

/** A brand-new customer is asked for his address first, on top of the same place. */
export function goBackTo(place: Place[], isNew: boolean): void {
  if (navigationRef.isReady()) stand(isNew ? [...place, { name: 'Setup' }] : place);
}

// Staff are asked "panel or shopping?" first, and that question takes the whole stack off the screen.
let kept: Place[] | null = null;
export const keepPlace = (place: Place[] | null): void => void (kept = place);
export function takeKeptPlace(): void {
  const place = kept;
  kept = null;
  // the old stack is gone: names and params only, the tabs open on the one he was on
  if (place && navigationRef.isReady()) stand(place.map((r) => ({ name: r.name, params: r.name === 'Tabs' ? { screen: tabOf(r) } : r.params })));
}
const tabOf = (r: Place): string | undefined => r.state?.routes[r.state.index ?? 0]?.name ?? (r.params as { screen?: string } | undefined)?.screen;
