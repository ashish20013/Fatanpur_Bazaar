import { appTwin, isFeatureOn, rideKindsOn, type FeatureKey } from './features';

type Settings = Readonly<Record<string, string | null | undefined>>;

/**
 * v2 P12c (C177) — categories that open a feature's own page instead of a shelf of goods. The key is the feature's switch, the
 * value its page on the website. The app maps the same keys to its screens (services/doors.ts).
 */
export const DOORS = {
  list_shopping: '/list',
  bulk_order: '/bada-order',
  rides: '/sawari',
  work_booking: '/sevayen',
  doctor: '/doctors',
  medstore: '/medical',
  labs: '/jaanch',
  hospital: '/hospital',
  schools: '/school',
  plans: '/plans',
  kheti_rates: '/bhav/kheti',
  mandi_rates: '/bhav/kheti', // C224 — one page shows both boards
  jewellery_rates: '/bhav/sona-chandi',
  farm_news: '/khad',
  schemes: '/yojana',
  jobs: '/naukri',
  lawyers: '/vakil',
  land: '/zameen',
} as const satisfies Partial<Record<FeatureKey, string>>;
export type DoorKey = keyof typeof DOORS;

/** Opened from the menu, not from the category rail (owner 26 Dec, C185). */
export const MENU_DOORS = ['plans', 'bulk_order'] as const satisfies readonly DoorKey[];
export type MenuDoor = (typeof MENU_DOORS)[number];
export const inMenu = (k: DoorKey): boolean => (MENU_DOORS as readonly DoorKey[]).includes(k);

export const isDoor = (k: string | null | undefined): k is DoorKey => typeof k === 'string' && Object.prototype.hasOwnProperty.call(DOORS, k);
/** A ride needs a vehicle type with a fare too; everything else is one switch. `app`: some features have a switch of their own there. */
export function doorOpen(k: DoorKey, s: Settings, app = false): boolean {
  if (k === 'rides') return rideKindsOn(s).length > 0 && (!app || isFeatureOn(s, 'rides_app'));
  const twin = appTwin(k); // health categories: the website and the app each have their own switch (C241)
  if (twin) return isFeatureOn(s, app ? twin : k);
  if (k === 'kheti_rates') return isFeatureOn(s, 'kheti_rates') || isFeatureOn(s, 'mandi_rates'); // one category for both (C224)
  return isFeatureOn(s, k);
}
export const categoryHref = (c: { slug: string; feature?: string | null }): string => (isDoor(c.feature) ? DOORS[c.feature] : `/${c.slug}`);

/** Who can register: menu, footer (C183), and a small button on the pages of services (C186). */
export const JOIN_ROLES = ['SELLER', 'DELIVERY_BOY', 'WORKER', 'DOCTOR', 'SCHOOL', 'CSC'] as const;
export type JoinRole = (typeof JOIN_ROLES)[number];

/** `NONE` = the owner wants no registration here; empty = goods → a shop, worker booking → a worker, doctor booking → a doctor. */
export function joinRoleOf(c: { joinRole: string | null; itemType: string; workerBooking: boolean; doctorBooking: boolean }): JoinRole | null {
  if (c.joinRole) return (JOIN_ROLES as readonly string[]).includes(c.joinRole) ? (c.joinRole as JoinRole) : null;
  if (c.doctorBooking) return 'DOCTOR';
  if (c.workerBooking) return 'WORKER';
  return c.itemType === 'PRODUCT' ? 'SELLER' : null;
}
/** Is that registration open now? Applications are one switch; doctors and schools have their own as well. */
export function joinOpen(role: JoinRole, s: Settings, app = false): boolean {
  if (role === 'SCHOOL') return isFeatureOn(s, 'schools');
  if (role === 'CSC') return isFeatureOn(s, 'schemes') || isFeatureOn(s, 'jobs');
  if (!isFeatureOn(s, 'partner_apply')) return false;
  return role !== 'DOCTOR' || doorOpen('doctor', s, app);
}
/** The registration page (website), for one category or for the kind of work alone. */
export const joinHref = (role: JoinRole, slug?: string): string => (role === 'SCHOOL' ? '/school/add' : role === 'CSC' ? '/mera/csc' : `/mera/partner?role=${role}${slug ? `&category=${encodeURIComponent(slug)}` : ''}`);
