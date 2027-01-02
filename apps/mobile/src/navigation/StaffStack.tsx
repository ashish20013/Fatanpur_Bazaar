import { TABS_LOOK, UnderClock, useStackLook } from './edges';
import { gated } from '../components/AppGate';
import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { BoardKind, Permission } from '@fb/shared-types';
import { colors } from '../theme/tokens';
import { useTabBarStyle } from './useTabBarStyle';
import { useAuth } from '../store/auth';
import { Icon } from '../components/Icon';

import DashboardScreen from '../screens/staff/Dashboard';
import OrdersScreen from '../screens/staff/Orders';
import DeliveryBoardScreen from '../screens/staff/DeliveryBoard';
import ReportsScreen from '../screens/staff/Reports';
import MenuScreen from '../screens/staff/Menu';

import AdminPaymentsScreen from '../screens/staff/AdminPayments';
import AdminPeopleScreen from '../screens/staff/AdminPeople';
import AdminRolesScreen from '../screens/staff/AdminRoles';
import AdminTalkScreen from '../screens/staff/AdminTalk';
import MyLockScreen from '../screens/staff/MyLock';
import AdminProductsScreen from '../screens/staff/AdminProducts';
import AdminCategoriesScreen from '../screens/staff/AdminCategories';
import AdminInventoryScreen from '../screens/staff/AdminInventory';
import AdminVillagesScreen from '../screens/staff/AdminVillages';
import AdminServiceAreaScreen from '../screens/staff/AdminServiceArea';
import AdminLocationsScreen from '../screens/staff/AdminLocations';
import AdminAreaRequestsScreen from '../screens/staff/AdminAreaRequests';
import AdminPartnersScreen from '../screens/staff/AdminPartners';
import AdminMapsScreen from '../screens/staff/AdminMaps';
import AdminFeaturesScreen from '../screens/staff/AdminFeatures';
import AdminTextsScreen from '../screens/staff/AdminTexts';
import AdminShelfScreen from '../screens/staff/AdminShelf';
import AdminCodWindowsScreen from '../screens/staff/AdminCodWindows';
import AdminSellersScreen from '../screens/staff/AdminSellers';
import AdminEnquiriesScreen from '../screens/staff/AdminEnquiries';
import AdminTestimonialsScreen from '../screens/staff/AdminTestimonials';
import AdminSlotsScreen from '../screens/staff/AdminSlots';
import AdminPlansScreen from '../screens/staff/AdminPlans';
import AdminSupportScreen from '../screens/staff/AdminSupport';
import AdminPayoutsScreen from '../screens/staff/AdminPayouts';
import AdminWithdrawalsScreen from '../screens/staff/AdminWithdrawals';
import AdminComplaintsScreen from '../screens/staff/AdminComplaints';
import AdminReferralsScreen from '../screens/staff/AdminReferrals';
import AdminRatesScreen from '../screens/staff/AdminRates';
import AdminListingsScreen from '../screens/staff/AdminListings';
import AdminBoardScreen from '../screens/staff/AdminBoard';
import BoardEditScreen from '../screens/customer/BoardEdit';
import AdminBulkScreen from '../screens/staff/AdminBulk';
import AdminFeedbackScreen from '../screens/staff/AdminFeedback';
import AdminListPhotosScreen from '../screens/staff/AdminListPhotos';
import AdminEscalationsScreen from '../screens/staff/AdminEscalations';
import AdminDoctorsScreen from '../screens/staff/AdminDoctors';
import AdminRideVehiclesScreen from '../screens/staff/AdminRideVehicles';
import AdminRidesScreen from '../screens/staff/AdminRides';
import AdminWorkScreen from '../screens/staff/AdminWork';
import AdminJaanchScreen from '../screens/staff/AdminJaanch';
import AdminMedicalScreen from '../screens/staff/AdminMedical';
import AdminDealsScreen from '../screens/staff/AdminDeals';
import AdminRideSosScreen from '../screens/staff/AdminRideSos';
import AdminConsultationsScreen from '../screens/staff/AdminConsultations';
import AdminCouponsScreen from '../screens/staff/AdminCoupons';
import AdminBannersScreen from '../screens/staff/AdminBanners';
import AdminContentScreen from '../screens/staff/AdminContent';
import AdminStaffScreen from '../screens/staff/AdminStaff';
import AdminRidersScreen from '../screens/staff/AdminRiders';
import AdminAuditScreen from '../screens/staff/AdminAudit';
import AdminSettingsScreen from '../screens/staff/AdminSettings';
import AdminAlertsScreen from '../screens/staff/AdminAlerts';

/**
 * The staff side of the app, shaped like the website's `(app)/layout.tsx`.
 *
 * The site draws a 19-link sidebar on a desktop and the same list in a drawer on a phone. A
 * phone has no room for nineteen tabs, so the three screens the shop lives in all day sit on
 * the tab bar and the rest are pushed from the Menu tab — the same links, the same groups, the
 * same order, the same English labels.
 *
 * ⚠️ Every route here is also gated on the API. Hiding a tab is a courtesy so a supervisor is
 * not walked into a 403; it is not the access control.
 */
export type StaffStackParamList = {
  StaffTabs: undefined;
  Reports: undefined;
  AdminPayments: undefined;
  AdminPeople: undefined;
  AdminRoles: undefined;
  AdminTalk: undefined;
  MyLock: undefined;
  AdminProducts: undefined;
  AdminCategories: undefined;
  AdminInventory: undefined;
  AdminVillages: undefined;
  AdminServiceArea: undefined;
  AdminLocations: undefined;
  AdminAreaRequests: undefined;
  AdminCoupons: undefined;
  AdminBanners: undefined;
  AdminContent: undefined;
  AdminStaff: undefined;
  AdminRiders: undefined;
  AdminAudit: undefined;
  AdminSettings: undefined;
  AdminAlerts: undefined;
  AdminPartners: undefined;
  AdminFeatures: undefined;
  AdminMaps: undefined;
  AdminTexts: undefined;
  AdminCodWindows: undefined;
  AdminShelf: undefined;
  AdminSellers: undefined;
  AdminEnquiries: undefined;
  AdminTestimonials: undefined;
  AdminSlots: undefined;
  AdminPlans: undefined;
  AdminSupport: undefined;
  AdminPayouts: undefined;
  AdminWithdrawals: undefined;
  AdminComplaints: undefined;
  AdminReferrals: undefined;
  AdminRates: undefined;
  AdminListings: undefined;
  AdminBoard: undefined;
  BoardEdit: { kind: BoardKind; id?: number };
  AdminFeedback: undefined;
  AdminListPhotos: undefined;
  AdminBulk: { no?: string } | undefined;
  AdminEscalations: undefined;
  AdminDoctors: undefined;
  AdminRideVehicles: undefined;
  AdminRides: undefined;
  AdminDeals: undefined;
  AdminWork: undefined;
  AdminMedical: undefined;
  AdminJaanch: undefined;
  AdminRideSos: undefined;
  AdminConsultations: undefined;
};

export type StaffTabParamList = {
  Dashboard: undefined;
  Orders: undefined;
  DeliveryBoard: undefined;
  Menu: undefined;
};

const Tab = createBottomTabNavigator<StaffTabParamList>();
const Stack = createNativeStackNavigator<StaffStackParamList>();

function tabIcon(name: string) {
  return ({ focused, color }: { focused: boolean; color: string }): React.JSX.Element => (
    <Icon name={name} size={22} color={color} stroke={focused ? 2 : 1.6} />
  );
}

/**
 * `needs` mirrors the website's own `perm` on each nav link, so the phone hides exactly what
 * the sidebar hides. Dashboard and Menu carry no permission — the site shows Dashboard to every
 * staff member, and Menu filters itself link by link.
 */
const TABS: { name: keyof StaffTabParamList; component: React.ComponentType; title: string; icon: string; needs?: Permission }[] = [
  { name: 'Dashboard', component: DashboardScreen, title: 'Dashboard', icon: 'layout-dashboard' },
  { name: 'Orders', component: OrdersScreen, title: 'Orders', icon: 'package', needs: 'orders.view_all' },
  { name: 'DeliveryBoard', component: DeliveryBoardScreen, title: 'Delivery', icon: 'truck-delivery', needs: 'delivery.assign' },
  { name: 'Menu', component: MenuScreen, title: 'Menu', icon: 'menu-2' },
];

function StaffTabs(): React.JSX.Element {
  const { user } = useAuth();
  const tabBarStyle = useTabBarStyle();
  const perms = new Set(user?.permissions ?? []);
  const visible = user?.isGlobalAdmin === true ? TABS : TABS.filter((c) => !c.needs || perms.has(c.needs));

  return (
    <Tab.Navigator
      screenLayout={({ children }) => <UnderClock>{children}</UnderClock>}
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.em700,
        tabBarInactiveTintColor: colors.ink3,
        tabBarStyle,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      {visible.map((c) => (
        <Tab.Screen key={c.name} name={c.name} component={c.component} options={{ title: c.title, tabBarIcon: tabIcon(c.icon) }} />
      ))}
    </Tab.Navigator>
  );
}

/** The pushed pages, in the website's sidebar order. */
const PAGES: { name: keyof StaffStackParamList; component: React.ComponentType; title: string }[] = [
  { name: 'AdminPayments', component: AdminPaymentsScreen, title: 'Payments & finance' },
  { name: 'AdminPeople', component: AdminPeopleScreen, title: 'People' },
  { name: 'AdminRoles', component: AdminRolesScreen, title: 'Roles' },
  { name: 'AdminTalk', component: AdminTalkScreen, title: 'Who talks to whom' },
  { name: 'MyLock', component: MyLockScreen, title: 'Second lock' },
  { name: 'AdminProducts', component: AdminProductsScreen, title: 'Products' },
  { name: 'AdminCategories', component: AdminCategoriesScreen, title: 'Categories' },
  { name: 'AdminInventory', component: AdminInventoryScreen, title: 'Inventory / stock' },
  { name: 'AdminVillages', component: AdminVillagesScreen, title: 'Villages' },
  { name: 'AdminServiceArea', component: AdminServiceAreaScreen, title: 'Delivery boundary' },
  { name: 'AdminLocations', component: AdminLocationsScreen, title: 'Locations' },
  { name: 'AdminAreaRequests', component: AdminAreaRequestsScreen, title: 'Area requests' },
  { name: 'AdminPartners', component: AdminPartnersScreen, title: 'Partner applications' },
  { name: 'AdminMaps', component: AdminMapsScreen, title: 'Maps' },
  { name: 'AdminFeatures', component: AdminFeaturesScreen, title: 'Features' },
  { name: 'AdminTexts', component: AdminTextsScreen, title: 'Text / शब्द' },
  { name: 'AdminShelf', component: AdminShelfScreen, title: 'For you row' },
  { name: 'AdminCodWindows', component: AdminCodWindowsScreen, title: 'COD off times' },
  { name: 'AdminSellers', component: AdminSellersScreen, title: 'Sellers / shops' },
  { name: 'AdminEnquiries', component: AdminEnquiriesScreen, title: 'Enquiries' },
  { name: 'AdminTestimonials', component: AdminTestimonialsScreen, title: 'Testimonials' },
  { name: 'AdminSlots', component: AdminSlotsScreen, title: 'Delivery slots' },
  { name: 'AdminPlans', component: AdminPlansScreen, title: 'Weekly / monthly plans' },
  { name: 'AdminSupport', component: AdminSupportScreen, title: 'Customer care' },
  { name: 'AdminPayouts', component: AdminPayoutsScreen, title: 'Partner payouts' },
  { name: 'AdminWithdrawals', component: AdminWithdrawalsScreen, title: 'Wallet to bank' },
  { name: 'AdminComplaints', component: AdminComplaintsScreen, title: 'Complaints' },
  { name: 'AdminReferrals', component: AdminReferralsScreen, title: 'Refer & earn' },
  { name: 'AdminRates', component: AdminRatesScreen, title: "Today's rates" },
  { name: 'AdminListings', component: AdminListingsScreen, title: 'Schools & coaching' },
  { name: 'AdminBoard', component: AdminBoardScreen, title: 'Notice board' },
  { name: 'BoardEdit', component: BoardEditScreen, title: '' },
  { name: 'AdminEscalations', component: AdminEscalationsScreen, title: 'Escalations' },
  { name: 'AdminDoctors', component: gated(AdminDoctorsScreen, 'doctorAppOn'), title: 'Doctors' },
  { name: 'AdminRideVehicles', component: AdminRideVehiclesScreen, title: 'Ride vehicles' },
  { name: 'AdminRides', component: AdminRidesScreen, title: 'Rides' },
  { name: 'AdminWork', component: AdminWorkScreen, title: 'Services' },
  { name: 'AdminJaanch', component: gated(AdminJaanchScreen, 'labsOn', 'hospitalOn'), title: 'Test centres and hospitals' },
  { name: 'AdminMedical', component: gated(AdminMedicalScreen, 'medicalOn'), title: 'Medical stores' },
  { name: 'AdminDeals', component: AdminDealsScreen, title: 'Bookings for later' },
  { name: 'AdminRideSos', component: AdminRideSosScreen, title: 'Ride SOS' },
  { name: 'AdminConsultations', component: gated(AdminConsultationsScreen, 'doctorAppOn'), title: 'Doctor consultations' },
  { name: 'AdminCoupons', component: AdminCouponsScreen, title: 'Coupons' },
  { name: 'AdminBanners', component: AdminBannersScreen, title: 'Banners' },
  { name: 'AdminContent', component: AdminContentScreen, title: 'Blog, pages & FAQ' },
  { name: 'AdminStaff', component: AdminStaffScreen, title: 'Staff & access' },
  { name: 'AdminRiders', component: AdminRidersScreen, title: 'Delivery partners' },
  { name: 'Reports', component: ReportsScreen, title: 'Reports & analytics' },
  { name: 'AdminAudit', component: AdminAuditScreen, title: 'Records' },
  { name: 'AdminSettings', component: AdminSettingsScreen, title: 'Settings' },
  { name: 'AdminAlerts', component: AdminAlertsScreen, title: 'Alerts & notifications' },
];

/** Everything ADMIN/SUPERVISOR can reach from the phone. Mounted only for those two roles. */
export function StaffNavigator(): React.JSX.Element {
  const look = useStackLook();
  return (
    <Stack.Navigator
      screenOptions={look}
    >
      <Stack.Screen name="StaffTabs" component={StaffTabs} options={TABS_LOOK} />
      <Stack.Screen name="AdminFeedback" component={AdminFeedbackScreen} options={{ title: 'Photos and reviews' }} />
      <Stack.Screen name="AdminListPhotos" component={AdminListPhotosScreen} options={{ title: 'List photos' }} />
      <Stack.Screen name="AdminBulk" component={AdminBulkScreen} options={{ title: 'Big orders' }} />
      {PAGES.map((p) => (
        <Stack.Screen key={p.name} name={p.name} component={p.component} options={{ title: p.title }} />
      ))}
    </Stack.Navigator>
  );
}
