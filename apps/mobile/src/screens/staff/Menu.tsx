import React from 'react';
import { WorkSwitch } from '../../components/WorkSwitch';
import { useSettings } from '../../store/settings';
import { linkShown } from '../../components/AppGate';
import { RingSetupLink } from '../../components/RingSetup';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { peopleWords, type Permission } from '@fb/shared-types';
import type { StaffStackParamList } from '../../navigation/StaffStack';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../../store/auth';
import { useAppMode } from '../../navigation/RoleNavigator';
import { colors, font, radius, space, type as t } from '../../theme/tokens';
import { Icon } from '../../components/Icon';
import { usePull } from '../../hooks/usePull';

/**
 * The staff sidebar, as a phone screen.
 *
 * The website shows these as a fixed sidebar on a desktop and "a top bar with a menu drawer"
 * on a phone (apps/web/src/components/admin/StaffNav.tsx). The app keeps the owner's bottom
 * tab bar for the three screens used all day — Dashboard, Orders, Delivery board — and puts
 * everything else here, in the website's own groups and in its own order, with the same
 * English labels and the same icons.
 *
 * ⚠️ Showing a link is not granting access. Every one of these endpoints is gated on the API;
 * this list only hides what a person has no permission for so they are not sent into a 403.
 */
interface StaffLink {
  route: keyof StaffStackParamList;
  label: string;
  icon: string;
  group: string;
  /** Only ADMIN sees it (the website's `adminOnly`). */
  adminOnly?: boolean;
  /** Only the owner (global admin) sees it — v2 P2.2 Features. */
  globalOnly?: boolean;
  /**
   * Hidden FROM admin — the website drops /supervisor/riders from an admin's sidebar because the
   * admin takes a rider's cash from the delivery board instead. The page still works for them.
   */
  hideForAdmin?: boolean;
  perm?: Permission;
}

const LINKS: StaffLink[] = [
  // v2 P11e — photos of written lists
  { route: 'AdminListPhotos', label: 'List photos', icon: 'photo', group: 'Sales', perm: 'support.manage' },
  // v2 P11d — weddings and pujas
  { route: 'AdminBulk', label: 'Big orders', icon: 'gift', group: 'Sales', perm: 'bulk.manage' },
  // v2 P9c (C155) — escalation record + chart
  { route: 'AdminEscalations', label: 'Escalations', icon: 'alert-triangle', group: 'Sales', perm: 'orders.view' },
  { route: 'AdminConsultations', label: 'Doctor consultations', icon: 'calendar', group: 'Sales', perm: 'doctors.verify' },
  { route: 'AdminPayments', label: 'Payments & finance', icon: 'cash-banknote', group: 'Sales', adminOnly: true, perm: 'payments.view' },
  { route: 'AdminCodWindows', label: 'COD off times', icon: 'clock', group: 'Sales', perm: 'settings.manage' },
  { route: 'AdminSupport', label: 'Customer care', icon: 'headset', group: 'Sales', perm: 'support.manage' },
  { route: 'AdminComplaints', label: 'Complaints', icon: 'alert-triangle', group: 'Sales', perm: 'support.manage' },
  { route: 'AdminReferrals', label: 'Refer & earn', icon: 'user-plus', group: 'Sales', perm: 'customers.manage' },
  { route: 'AdminPayouts', label: 'Partner payouts', icon: 'wallet', group: 'Sales', perm: 'payouts.manage' },
  { route: 'AdminWithdrawals', label: 'Wallet to bank', icon: 'cash-banknote', group: 'Sales', adminOnly: true, perm: 'payments.refund' },

  { route: 'AdminProducts', label: 'Products', icon: 'basket', group: 'Catalog', adminOnly: true, perm: 'products.view' },
  { route: 'AdminCategories', label: 'Categories', icon: 'category', group: 'Catalog', adminOnly: true, perm: 'categories.manage' },
  // v2 P3a — shops and their offers (A33–A35)
  { route: 'AdminSellers', label: 'Sellers / shops', icon: 'building-store', group: 'Catalog', adminOnly: true, perm: 'products.view' },
  // v2 P11a (A44)
  { route: 'AdminShelf', label: 'For you row', icon: 'basket', group: 'Catalog', perm: 'products.manage' },
  { route: 'AdminFeedback', label: 'Photos and reviews', icon: 'photo', group: 'Content', perm: 'content.manage' },
  { route: 'AdminEnquiries', label: 'Enquiries', icon: 'message', group: 'Catalog', adminOnly: true, perm: 'customers.view' },
  { route: 'AdminInventory', label: 'Inventory / stock', icon: 'box', group: 'Catalog', perm: 'inventory.manage' },

  { route: 'AdminVillages', label: 'Villages', icon: 'map-pin', group: 'Service area', perm: 'villages.manage' },
  { route: 'AdminServiceArea', label: 'Delivery boundary', icon: 'map-2', group: 'Service area', adminOnly: true, perm: 'service_area.manage' },
  { route: 'AdminLocations', label: 'Locations', icon: 'current-location', group: 'Service area', adminOnly: true, perm: 'service_area.manage' },
  { route: 'AdminAreaRequests', label: 'Area requests', icon: 'flag', group: 'Service area', adminOnly: true, perm: 'service_area.view' },

  { route: 'AdminCoupons', label: 'Coupons', icon: 'ticket', group: 'Marketing', adminOnly: true, perm: 'coupons.manage' },
  { route: 'AdminBanners', label: 'Banners', icon: 'speakerphone', group: 'Marketing', adminOnly: true, perm: 'content.manage' },

  // v2 P9a — admin + supervisor (rates.manage)
  { route: 'AdminRates', label: "Today's rates", icon: 'chart-bar', group: 'Content', perm: 'rates.manage' },
  { route: 'AdminBoard', label: 'Notice board', icon: 'flag', group: 'Content', perm: 'board.manage' },
  { route: 'AdminListings', label: 'Schools & coaching', icon: 'article', group: 'Content', perm: 'content.manage' },
  { route: 'AdminContent', label: 'Blog, pages & FAQ', icon: 'article', group: 'Content', adminOnly: true, perm: 'content.manage' },
  { route: 'AdminTestimonials', label: 'Testimonials', icon: 'mood-happy', group: 'Content', adminOnly: true, perm: 'content.manage' },
  { route: 'AdminSlots', label: 'Delivery slots', icon: 'clock', group: 'Service area', adminOnly: true, perm: 'service_area.manage' },
  { route: 'AdminPlans', label: 'Plans (weekly/monthly)', icon: 'calendar', group: 'Sales', adminOnly: true, perm: 'products.manage' },

  { route: 'AdminPeople', label: 'People: block / remove', icon: 'users', group: 'Team', perm: 'customers.view' },
  // C292 — one number, several kinds of work
  { route: 'AdminTalk', label: 'Who talks to whom', icon: 'message', group: 'Team', adminOnly: true, globalOnly: true },
  { route: 'AdminRoles', label: 'Roles', icon: 'user-plus', group: 'Team', adminOnly: true, globalOnly: true },
  { route: 'AdminStaff', label: 'Staff & access', icon: 'users-group', group: 'Team', adminOnly: true, perm: 'staff.view' },
  { route: 'AdminPartners', label: 'Partner applications', icon: 'user-plus', group: 'Team', adminOnly: true, perm: 'partners.review' },
  { route: 'AdminDoctors', label: 'Doctors', icon: 'stethoscope', group: 'Team', perm: 'doctors.verify' },
  { route: 'AdminRides', label: 'Rides', icon: 'motorbike', group: 'Sales', perm: 'rides.verify' },
  { route: 'AdminJaanch', label: 'Test centres and hospitals', icon: 'stethoscope', group: 'Sales', perm: 'care.manage' },
  { route: 'AdminMedical', label: 'Medical stores', icon: 'stethoscope', group: 'Sales', perm: 'medstore.manage' },
  { route: 'AdminWork', label: 'Services', icon: 'users', group: 'Sales', perm: 'partners.review' },
  { route: 'AdminDeals', label: 'Bookings for later', icon: 'calendar', group: 'Sales', perm: 'rides.verify' },
  { route: 'AdminRideSos', label: 'Ride SOS', icon: 'alert-triangle', group: 'Sales', perm: 'support.manage' },
  { route: 'AdminRideVehicles', label: 'Ride vehicles', icon: 'motorbike', group: 'Team', perm: 'rides.verify' },
  { route: 'AdminRiders', label: 'Delivery partners', icon: 'motorbike', group: 'Team', perm: 'staff.manage_riders', hideForAdmin: true },

  { route: 'Reports', label: 'Reports & analytics', icon: 'chart-bar', group: 'System', perm: 'reports.view' },
  { route: 'MyLock', label: 'My second lock', icon: 'lock', group: 'System' },
  { route: 'AdminAudit', label: 'Records', icon: 'shield-check', group: 'System', adminOnly: true, perm: 'audit.view' },
  { route: 'AdminSettings', label: 'Settings', icon: 'settings', group: 'System', adminOnly: true, perm: 'settings.manage' },
  { route: 'AdminMaps', label: 'Maps (owner)', icon: 'map-2', group: 'System', adminOnly: true, globalOnly: true },
  { route: 'AdminFeatures', label: 'Features (owner)', icon: 'bolt', group: 'System', adminOnly: true, globalOnly: true },
  // v2 P2.4 (A32) — change any UI wording, Hindi or English.
  { route: 'AdminTexts', label: 'Text / शब्द (owner)', icon: 'language', group: 'System', adminOnly: true, globalOnly: true },
  { route: 'AdminAlerts', label: 'Alerts & notifications', icon: 'bell', group: 'System', adminOnly: true, globalOnly: true },
];

/** C241 — gone from this menu while its category is out of the app (the website has the same screens) */
const PAGE_OF: Partial<Record<string, string>> = { AdminDoctors: '/admin/doctors', AdminConsultations: '/admin/consultations', AdminJaanch: '/admin/jaanch', AdminMedical: '/admin/medical' };

export default function StaffMenuScreen(): React.JSX.Element {
  const navigation = useNavigation<NativeStackNavigationProp<StaffStackParamList>>();
  const { user, logout } = useAuth();
  const { switchTo } = useAppMode();
  const settings = useSettings();
  const isAdmin = user?.role === 'ADMIN';
  const perms = new Set(user?.permissions ?? []);

  const owner = user?.isGlobalAdmin === true;
  // an admin who is not the owner holds only what the owner has given him
  const visible = LINKS.filter((l) => (!l.adminOnly || isAdmin) && (!l.perm || owner || perms.has(l.perm)))
    .filter((l) => !(isAdmin && l.hideForAdmin))
    .filter((l) => !l.globalOnly || owner)
    .filter((l) => linkShown(settings, PAGE_OF[l.route]));
  const groups = [...new Set(visible.map((l) => l.group))];

  const pull = usePull(() => undefined); // what stands here hangs on the settings, and a pull reads those anyway
  return (
    <ScrollView refreshControl={pull} style={styles.screen} contentContainerStyle={styles.pad}>
      <View style={styles.who}>
        <Text style={styles.whoName}>{user?.name || user?.phone}</Text>
        <Text style={styles.whoRole}>{user?.roles.map((r) => peopleWords.en.roles[r]).join(' + ')}</Text>
      </View>

      {groups.map((g) => (
        <View key={g} style={styles.group}>
          <Text style={styles.groupTitle}>{g.toUpperCase()}</Text>
          <View style={styles.list}>
            {visible
              .filter((l) => l.group === g)
              .map((l) => (
                <Pressable key={l.route} testID={`menu-${l.route}`} accessibilityRole="button" style={styles.item} onPress={() => navigation.navigate(l.route as never)}>
                  <Icon name={l.icon} size={18} color={colors.em700} />
                  <Text style={styles.itemLabel}>{l.label}</Text>
                  <Icon name="chevron-right" size={16} color={colors.ink3} />
                </Pressable>
              ))}
          </View>
        </View>
      ))}

      <RingSetupLink /><WorkSwitch />

      {/* The website's sidebar foot has a "Store" link beside Log out — the shopkeeper buys
          his own groceries with the same account. */}
      <Pressable style={styles.shop} onPress={() => switchTo('customer')}>
        <Icon name="building-store" size={16} color={colors.em700} />
        <Text style={styles.shopText}>Shop as a customer</Text>
      </Pressable>

      <Pressable style={styles.logout} onPress={() => void logout()}>
        <Icon name="logout" size={16} color={colors.danger} />
        <Text style={styles.logoutText}>Log out</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  pad: { padding: space[4], paddingBottom: space[10], gap: space[5] },
  who: { gap: 2 },
  whoName: { fontFamily: font.display, fontSize: t.lg, color: colors.ink },
  whoRole: { fontSize: t.xs, color: colors.ink3, letterSpacing: 1 },
  group: { gap: 6 },
  groupTitle: { fontSize: 11, letterSpacing: 1.4, color: colors.au800, fontFamily: font.bodySemi },
  list: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    minHeight: 50,
    paddingHorizontal: space[3],
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  itemLabel: { flex: 1, fontSize: t.body, color: colors.ink },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    minHeight: 46,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line2,
    backgroundColor: colors.card,
  },
  logoutText: { color: colors.danger, fontFamily: font.bodySemi, fontSize: t.base },
  shop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
    minHeight: 46,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line2,
    backgroundColor: colors.card,
  },
  shopText: { color: colors.em800, fontFamily: font.bodySemi, fontSize: t.base },
});
