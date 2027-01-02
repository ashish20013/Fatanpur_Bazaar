import { boardKindOf } from '@fb/shared-types';
import { navigationRef } from './ref';

/**
 * C165 — one place that turns a notification's link (the website path the server sends) into an app screen.
 * Used by the notification list, the in-app banner and a tap on a push with the app closed.
 */
type Target = { name: string; params?: object };

const RULES: [RegExp, (m: RegExpMatchArray) => Target][] = [
  [/^\/(?:chat|mera\/help|delivery\/help)(?:$|[?#])/, () => ({ name: 'Help' })],
  [/^\/(mera\/chats|delivery\/chat|worker\/chat|doctor-panel\/chat)\/(\d+)/, (m) => ({ name: { m: 'Chat', d: m[1]!.startsWith('de') ? 'RiderChat' : 'DoctorChat', w: 'WorkerChat' }[m[1]![0] as 'm' | 'd' | 'w'], params: { id: Number(m[2]) } })],
  [/^\/(?:admin|supervisor)\/support\?t=(\d+)/, (m) => ({ name: 'AdminSupport', params: { t: Number(m[1]) } })],
  [/^\/mera\/orders?\/([A-Z0-9-]+)/, (m) => ({ name: 'OrderTracking', params: { orderNumber: m[1] } })],
  [/^\/mera\/rides\/(RD-[\d-]+)/, (m) => ({ name: 'RideDetail', params: { number: m[1] } })],
  [/^\/mera\/deals\/(DL-[\d-]+)/, (m) => ({ name: 'Deal', params: { number: m[1] } })],
  [/^\/delivery\/deals\/(DL-[\d-]+)/, (m) => ({ name: 'RiderDeal', params: { number: m[1] } })],
  [/^\/worker\/deals\/(DL-[\d-]+)/, (m) => ({ name: 'WorkerDeal', params: { number: m[1] } })],
  [/^\/worker(?:$|[?#])/, () => ({ name: 'WorkerJobs' })],
  [/^\/mera\/dawa\/(MD-[\d-]+)/, (m) => ({ name: 'MedOrder', params: { number: m[1] } })],
  [/^\/mera\/dawa/, () => ({ name: 'MyMedicines' })],
  [/^\/seller\/dawa\/(MD-[\d-]+)/, (m) => ({ name: 'SellerMedOrder', params: { number: m[1] } })],
  [/^\/seller\/dawa/, () => ({ name: 'MedDesk' })],
  [/^\/mera\/jaanch\/(CB-[\d-]+)/, (m) => ({ name: 'LabBooking', params: { number: m[1] } })],
  [/^\/mera\/jaanch/, () => ({ name: 'MyLabs' })],
  [/^\/seller\/jaanch\/(CB-[\d-]+)/, (m) => ({ name: 'SellerLabBooking', params: { number: m[1] } })],
  [/^\/seller\/jaanch/, () => ({ name: 'LabDesk' })],
  [/^\/jaanch/, () => ({ name: 'Labs' })],
  [/^\/hospital\/(\d+)/, (m) => ({ name: 'Hospital', params: { id: Number(m[1]) } })],
  [/^\/hospital/, () => ({ name: 'Hospitals' })],
  [/^\/medical(?:\?store=(\d+))?/, (m) => ({ name: 'Medical', params: m[1] ? { store: Number(m[1]) } : undefined })],
  [/^\/dukan\/([a-z0-9-]+)/, (m) => ({ name: 'Shop', params: { slug: m[1] } })],
  [/^\/doctors\/(\d+)/, (m) => ({ name: 'DoctorBook', params: { id: Number(m[1]) } })],
  [/^\/seller\?tab=items/, () => ({ name: 'SellerOrders', params: { tab: 'items' } })],
  [/^\/mera\/sevayen/, () => ({ name: 'MyWork' })],
  [/^\/sevayen\/([a-z0-9-]+)/, (m) => ({ name: 'WorkPeople', params: { slug: m[1] } })],
  [/^\/sevayen/, () => ({ name: 'Work' })],
  [/^\/mera\/rides/, () => ({ name: 'MyRides' })],
  [/^\/mera\/consultations\/(DC-[\d-]+)/, (m) => ({ name: 'Consultation', params: { number: m[1] } })],
  [/^\/mera\/consultations/, () => ({ name: 'MyConsultations' })],
  [/^\/mera\/bada-order\/(BK-[\d-]+)/, (m) => ({ name: 'BulkDetail', params: { number: m[1] } })],
  [/^\/mera\/bada-order/, () => ({ name: 'MyBulkOrders' })],
  [/^\/(?:admin|supervisor)\/bulk(?:\?no=(BK-[\d-]+))?/, (m) => ({ name: 'AdminBulk', params: m[1] ? { no: m[1] } : undefined })],
  [/^\/list(?:\?photo=(\d+))?$/, (m) => ({ name: 'ListShop', params: m[1] ? { photo: Number(m[1]) } : undefined })],
  [/^\/bada-order(?:\?photo=(\d+))?$/, (m) => ({ name: 'BulkOrder', params: m[1] ? { photo: Number(m[1]) } : undefined })],
  [/^\/(?:admin|supervisor)\/feedback/, () => ({ name: 'AdminFeedback' })],
  [/^\/(?:admin|supervisor)\/list-photos/, () => ({ name: 'AdminListPhotos' })],
  [/^\/mera\/plans\/(SUB-[A-Z0-9-]+)/, (m) => ({ name: 'PlanDetail', params: { subNumber: m[1] } })],
  [/^\/mera\/plans/, () => ({ name: 'MyPlans' })],
  [/^\/mera\/wallet/, () => ({ name: 'Wallet' })],
  [/^\/mera\/partner/, () => ({ name: 'PartnerApply' })],
  [/^\/judein/, () => ({ name: 'Join' })],
  [/^\/mera\/refer/, () => ({ name: 'Refer' })],
  [/^\/product\/([a-z0-9-]+)/, (m) => ({ name: 'Product', params: { slug: m[1] } })],
  [/^\/mera\/posts/, () => ({ name: 'MyPosts' })],
  [/^\/mera\/csc/, () => ({ name: 'Csc' })],
  [/^\/(khad|yojana|naukri|vakil|zameen)(?:$|[?#])/, (m) => ({ name: 'Board', params: { kind: boardKindOf(m[1]) } })],
  [/^\/(?:yojana|naukri|zameen)\/[a-z0-9-]*?(\d+)$/, (m) => ({ name: 'BoardPost', params: { id: Number(m[1]) } })],
  [/^\/(kirana|fal-sabzi)(?:$|[?#/])/, (m) => ({ name: 'Categories', params: { slug: m[1] } })],
  [/^\/delivery\/rides/, () => ({ name: 'Rides' })],
  [/^\/delivery\/vehicles/, () => ({ name: 'RideVehicles' })],
  [/^\/delivery\/(\d+)/, (m) => ({ name: 'OrderDetail', params: { assignmentId: Number(m[1]) } })],
  [/^\/(?:admin|supervisor)\/orders/, () => ({ name: 'StaffTabs', params: { screen: 'Orders' } })],
  [/^\/(?:admin|supervisor)\/delivery/, () => ({ name: 'StaffTabs', params: { screen: 'DeliveryBoard' } })],
  [/^\/(?:admin|supervisor)\/rides\?sos/, () => ({ name: 'AdminRideSos' })],
  [/^\/(?:admin|supervisor)\/(support|complaints|consultations|inventory|listings|partners|payments|payouts|withdrawals|plans|deals|referrals|rides|sellers|escalations|audit|work|medical|jaanch|board)(?:$|[?#/])/, (m) => ({ name: `Admin${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)}` })],
  [/^\/(?:admin|supervisor)\/ride-vehicles/, () => ({ name: 'AdminRideVehicles' })],
];

export function targetFor(link: string): Target | null {
  const path = link.replace(/^https?:\/\/[^/]+/, '');
  for (const [re, to] of RULES) {
    const m = path.match(re);
    if (m) return to(m);
  }
  return null;
}

let pending: { target: Target; at: number } | null = null;

/** Opens the link now, or as soon as the right navigator is on screen (the app may still be starting from the tap). */
export function openLink(link: string | null | undefined): boolean {
  const target = link ? targetFor(link) : null;
  if (!target) return false;
  pending = { target, at: Date.now() };
  return flushLink();
}

/** Called whenever the navigator is ready or changes. A link nobody could open within 30 s is dropped. */
export function flushLink(): boolean {
  if (!pending) return false;
  if (Date.now() - pending.at > 30_000) {
    pending = null;
    return false;
  }
  if (!navigationRef.isReady()) return false;
  // a customer link while the staff panel is open (or the other way round) simply does not match: the person stays put
  const names = navigationRef.getRootState()?.routeNames as string[] | undefined;
  if (!names?.includes(pending.target.name)) return false;
  const { target } = pending;
  pending = null;
  (navigationRef.navigate as (n: string, p?: object) => void)(target.name, target.params);
  return true;
}
