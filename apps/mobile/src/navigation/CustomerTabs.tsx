import { CARE_BOX } from '../components/CareBox';
import { TABS_LOOK, UnderClock, useKeyboardUp, useStackLook } from './edges';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ContactAsk } from '@fb/shared-types';
import type { BoardKind, JoinRole } from '@fb/shared-types';
import type { NavigatorScreenParams } from '@react-navigation/native';
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { colors } from '../theme/tokens';
import { useTabBarStyle } from './useTabBarStyle';
import { useSite, useT } from '../store/lang';
import { useCart } from '../store/cart';
import { useAuth } from '../store/auth';
import { BagBar } from '../components/BagBar';
import { CareFab, setBottomBar } from '../components/CareFab';

import { Icon } from '../components/Icon';
import { ShopStrip } from '../components/ShopStrip';
import HomeScreen from '../screens/customer/Home';
import CategoriesScreen from '../screens/customer/Categories';
import SearchScreen from '../screens/customer/Search';
import ProductScreen from '../screens/customer/Product';
import ServiceScreen from '../screens/customer/Service';
import CartScreen from '../screens/customer/Cart';
import CheckoutScreen from '../screens/customer/Checkout';
import OrdersScreen from '../screens/customer/Orders';
import OrderTrackingScreen from '../screens/customer/OrderTracking';
import MyShelfScreen from '../screens/customer/MyShelf';
import WalletScreen from '../screens/customer/Wallet';
// import PrescriptionsScreen from '../screens/customer/Prescriptions';
import ProfileScreen from '../screens/customer/Profile';
import NotificationsScreen from '../screens/customer/Notifications';
import JoinScreen from '../screens/customer/Join';
import PartnerApplyScreen from '../screens/customer/PartnerApply';
import ReferScreen from '../screens/customer/Refer';
import RateBoardScreen from '../screens/customer/RateBoard';
import SchoolsScreen from '../screens/customer/Schools';
import DoctorsScreen from '../screens/customer/Doctors';
import DoctorBookScreen from '../screens/customer/DoctorBook';
import ConsultationScreen from '../screens/customer/Consultation';
import MyConsultationsScreen from '../screens/customer/MyConsultations';
import BulkOrderScreen from '../screens/customer/BulkOrder';
import MyBulkOrdersScreen from '../screens/customer/MyBulkOrders';
import BulkDetailScreen from '../screens/customer/BulkDetail';
import ListShopScreen from '../screens/customer/ListShop';
import WorkScreen from '../screens/customer/Work';
import WorkPeopleScreen from '../screens/customer/WorkPeople';
import MyWorkScreen from '../screens/customer/MyWork';
import LabsScreen from '../screens/customer/Labs';
import HospitalsScreen from '../screens/customer/Hospitals';
import HospitalScreen from '../screens/customer/Hospital';
import LabBookingScreen from '../screens/customer/LabBooking';
import MyLabsScreen from '../screens/customer/MyLabs';
import MedicalScreen from '../screens/customer/Medical';
import MedOrderScreen from '../screens/customer/MedOrder';
import MyMedicinesScreen from '../screens/customer/MyMedicines';
import RideBookScreen from '../screens/customer/RideBook';
import RideDetailScreen from '../screens/customer/RideDetail';
import MyRidesScreen from '../screens/customer/MyRides';
import DealScreen from '../screens/customer/Deal';
import SchoolScreen from '../screens/customer/School';
import SchoolAddScreen from '../screens/customer/SchoolAdd';
import BoardScreen from '../screens/customer/Board';
import BoardEditScreen from '../screens/customer/BoardEdit';
import BoardPostScreen from '../screens/customer/BoardPost';
import CscScreen from '../screens/customer/Csc';
import MyPostsScreen from '../screens/customer/MyPosts';
import EnquiryScreen from '../screens/customer/Enquiry';
import ReviewsScreen from '../screens/customer/Reviews';
import ShopScreen from '../screens/customer/Shop';
import PlansScreen from '../screens/customer/Plans';
import MyPlansScreen from '../screens/customer/MyPlans';
import PlanDetailScreen from '../screens/customer/PlanDetail';
import HelpScreen from '../screens/customer/Help';
import ChatsScreen from '../screens/customer/Chats';
import ChatScreen from '../screens/customer/Chat';
import SetupScreen from '../screens/customer/Setup';
import AskContactScreen from '../screens/auth/AskContact';
import PhoneScreen from '../screens/auth/Phone';
import OtpScreen from '../screens/auth/Otp';
import { NotifyAsk } from '../components/NotifyAsk';
import { gated } from '../components/AppGate';

/** C241 — health categories the owner can take out of the app */
const gate = {
  Doctors: gated(DoctorsScreen, 'doctorAppOn'),
  DoctorBook: gated(DoctorBookScreen, 'doctorAppOn'),
  Consultation: gated(ConsultationScreen, 'doctorAppOn'),
  MyConsultations: gated(MyConsultationsScreen, 'doctorAppOn'),
  Labs: gated(LabsScreen, 'labsOn'),
  Hospitals: gated(HospitalsScreen, 'hospitalOn'),
  Hospital: gated(HospitalScreen, 'hospitalOn'),
  LabBooking: gated(LabBookingScreen, 'labsOn', 'hospitalOn'),
  MyLabs: gated(MyLabsScreen, 'labsOn', 'hospitalOn'),
  Medical: gated(MedicalScreen, 'medicalOn'),
  MedOrder: gated(MedOrderScreen, 'medicalOn'),
  MyMedicines: gated(MyMedicinesScreen, 'medicalOn'),
};

export type CustomerStackParamList = {
  /** Reached only when a guest tries to do something that needs an account. */
  Phone: undefined;
  Otp: { to: string; mail: boolean; resendAfter: number };
  /** C305 — once in the life of an account, right after a login */
  AskContact: { kind: ContactAsk; isNewUser: boolean };
  /** First OTP of a brand-new account: "where should we bring it?" (skippable). */
  Setup: undefined;
  Tabs: NavigatorScreenParams<CustomerTabParamList> | undefined;
  /** `slug` opens that category's products directly — the rail and every section head do this. */
  Categories: { slug?: string } | undefined;
  Search: { q?: string } | undefined;
  Product: { slug: string };
  Service: { slug: string };
  Checkout: undefined;
  OrderTracking: { orderNumber: string; say?: boolean };
  Wallet: undefined;
  MyShelf: undefined;
  // Prescriptions: undefined;
  Notifications: undefined;
  /** v2 P2.1 — become a seller / worker / rider (same API as the website's /mera/partner). */
  PartnerApply: { category?: { slug: string; name: string }; role?: 'SELLER' | 'DELIVERY_BOY' | 'WORKER' | 'DOCTOR' } | undefined;
  /** v2 P12c — registration by category (website: /judein) */
  Join: { role?: JoinRole } | undefined;
  Refer: undefined;
  RateBoard: { slug: string };
  /** P3b (MASTER §6) — "पूछताछ करें" for a product whose buying is switched off. */
  Enquiry: { slug?: string; productId?: number; name?: string } | undefined;
  /** P3b-2 — every review of one product. */
  Reviews: { productId: number; name: string };
  Shop: { slug: string };
  // v2 P5d
  Plans: undefined;
  MyPlans: undefined;
  PlanDetail: { subNumber: string };
  Help: { prefill?: string } | undefined;
  Schools: undefined;
  School: { slug: string };
  SchoolAdd: undefined;
  // C273 — the notice board
  Board: { kind: BoardKind };
  BoardPost: { id: number };
  BoardEdit: { kind: BoardKind; id?: number };
  MyPosts: { done?: 'wait' | 'live' } | undefined;
  Csc: undefined;
  // v2 P9d-2 — doctor consultations
  Doctors: { dept?: string } | undefined;
  DoctorBook: { id: number };
  Consultation: { number: string };
  MyConsultations: undefined;
  ListShop: { photo?: number } | undefined;
  // v2 P11d — weddings and pujas
  BulkOrder: { photo?: number } | undefined;
  MyBulkOrders: undefined;
  BulkDetail: { number: string };
  Work: undefined;
  WorkPeople: { slug: string };
  MyWork: undefined;
  Labs: undefined;
  Hospitals: undefined;
  Hospital: { id: number };
  LabBooking: { number: string };
  MyLabs: undefined;
  Medical: undefined;
  MedOrder: { number: string };
  MyMedicines: undefined;
  RideBook: undefined;
  RideDetail: { number: string };
  MyRides: undefined;
  Deal: { number: string };
  Chats: undefined;
  Chat: { id: number };
};
export type CustomerTabParamList = {
  Home: undefined;
  Cart: undefined;
  Orders: undefined;
  Profile: undefined;
};

const Tab = createBottomTabNavigator<CustomerTabParamList>();
const Stack = createNativeStackNavigator<CustomerStackParamList>();

function icon(name: string) {
  return ({ color }: { color: string }): React.JSX.Element => <Icon name={name} size={22} color={color} />;
}

function CartTabIcon({ color }: { color: string }): React.JSX.Element {
  const { itemCount } = useCart();
  return (
    <View>
      <Icon name="shopping-bag" size={22} color={color} />
      {itemCount > 0 ? (
        <View style={styles.count}>
          <Text style={styles.countText}>{itemCount > 99 ? '99+' : itemCount}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Tabs(): React.JSX.Element {
  const hi = useT();
  const tabBarStyle = useTabBarStyle();
  const typing = useKeyboardUp();
  return (
    <Tab.Navigator
      // Home has its own header
      screenLayout={({ route, children }) => (route.name === 'Home' ? <>{children}</> : <UnderClock>{children}</UnderClock>)}
      // the bag has its own pay bar there; nothing of this stands above the keyboard
      tabBar={(p) => typing ? null : (
        <View onLayout={(e) => setBottomBar(e.nativeEvent.layout.height)}>
          <BagBar place="tabs" />
          {p.state.routes[p.state.index]?.name === 'Cart' ? null : <ShopStrip onShop={(s) => (p.navigation.navigate as (n: string, q: object) => void)('Shop', { slug: s.slug })} />}
          <BottomTabBar {...p} />
        </View>
      )}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.g700,
        tabBarInactiveTintColor: colors.ink3,
        tabBarStyle,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ title: hi.nav.home, tabBarIcon: icon('home') }}
      />
      <Tab.Screen
        name="Cart"
        component={CartScreen}
        options={{ title: hi.nav.cart, tabBarIcon: CartTabIcon }}
      />
      <Tab.Screen
        name="Orders"
        component={OrdersScreen}
        options={{ title: hi.nav.orders, tabBarIcon: icon('package') }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ title: hi.nav.profile, tabBarIcon: icon('user') }}
      />
    </Tab.Navigator>
  );
}

/** Everything a CUSTOMER can reach. Mounted only when role === CUSTOMER (see RoleNavigator). */
export function CustomerNavigator(): React.JSX.Element {
  const hi = useT();
  /*
   * A brand-new account opens on the address screen; everyone else opens on the shop.
   *
   * `initialRouteName` is read once, when the navigator mounts — and this navigator mounts fresh
   * immediately after login, because RootNavigator swaps the guest stack for RoleNavigator. That
   * is exactly the moment the decision has to be made, so this is the right place for it.
   */
  const { justRegistered } = useAuth();
  const look = useStackLook();
  const site = useSite();
  return (
    <View style={{ flex: 1 }}>
      <Stack.Navigator
        initialRouteName={justRegistered ? 'Setup' : 'Tabs'}
        screenOptions={look}
      >
        <Stack.Screen name="Tabs" component={Tabs} options={TABS_LOOK} />
        <Stack.Screen name="Setup" component={SetupScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Phone" component={PhoneScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Otp" component={OtpScreen} options={{ headerShown: false }} />
        <Stack.Screen name="AskContact" component={AskContactScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Categories" component={CategoriesScreen} options={{ title: hi.nav.categories }} />
        <Stack.Screen name="Search" component={SearchScreen} options={{ title: hi.nav.search }} />
        <Stack.Screen name="Product" component={ProductScreen} options={{ title: '' }} />
        <Stack.Screen name="Service" component={ServiceScreen} options={{ title: '' }} />
        <Stack.Screen name="Checkout" component={CheckoutScreen} options={{ title: hi.checkout.title }} />
        <Stack.Screen
          name="OrderTracking"
          component={OrderTrackingScreen}
          options={{ title: hi.tracking.title }}
        />
        <Stack.Screen name="MyShelf" component={MyShelfScreen} options={{ title: site.sections.forYou }} />
        <Stack.Screen name="Wallet" component={WalletScreen} options={{ title: hi.wallet.title }} />
        <Stack.Screen
          name="Notifications"
          component={NotificationsScreen}
          options={{ title: hi.notifications.title }}
        />
        <Stack.Screen name="Join" component={JoinScreen} options={{ title: '' }} />
        <Stack.Screen name="PartnerApply" component={PartnerApplyScreen} options={{ title: '' }} />
        <Stack.Screen name="Refer" component={ReferScreen} options={{ title: '' }} />
        <Stack.Screen name="RateBoard" component={RateBoardScreen} options={{ title: '' }} />
        <Stack.Screen name="Schools" component={SchoolsScreen} options={{ title: '' }} />
        <Stack.Screen name="School" component={SchoolScreen} options={{ title: '' }} />
        <Stack.Screen name="SchoolAdd" component={SchoolAddScreen} options={{ title: '' }} />
        <Stack.Screen name="Board" component={BoardScreen} options={{ title: '' }} />
        <Stack.Screen name="BoardPost" component={BoardPostScreen} options={{ title: '' }} />
        <Stack.Screen name="BoardEdit" component={BoardEditScreen} options={{ title: '' }} />
        <Stack.Screen name="MyPosts" component={MyPostsScreen} options={{ title: '' }} />
        <Stack.Screen name="Csc" component={CscScreen} options={{ title: '' }} />
        <Stack.Screen name="Doctors" component={gate.Doctors} options={{ title: '' }} />
        <Stack.Screen name="DoctorBook" component={gate.DoctorBook} options={{ title: '' }} />
        <Stack.Screen name="Consultation" component={gate.Consultation} options={{ title: '' }} />
        <Stack.Screen name="MyConsultations" component={gate.MyConsultations} options={{ title: '' }} />
        <Stack.Screen name="BulkOrder" component={BulkOrderScreen} options={{ title: '' }} />
        <Stack.Screen name="MyBulkOrders" component={MyBulkOrdersScreen} options={{ title: '' }} />
        <Stack.Screen name="BulkDetail" component={BulkDetailScreen} options={{ title: '' }} />
        <Stack.Screen name="ListShop" component={ListShopScreen} options={{ title: '' }} />
        <Stack.Screen name="Work" component={WorkScreen} options={{ title: '' }} />
        <Stack.Screen name="WorkPeople" component={WorkPeopleScreen} options={{ title: '' }} />
        <Stack.Screen name="MyWork" component={MyWorkScreen} options={{ title: '' }} />
        <Stack.Screen name="Labs" component={gate.Labs} options={{ title: '' }} />
        <Stack.Screen name="Hospitals" component={gate.Hospitals} options={{ title: '' }} />
        <Stack.Screen name="Hospital" component={gate.Hospital} options={{ title: '' }} />
        <Stack.Screen name="LabBooking" component={gate.LabBooking} options={{ title: '' }} />
        <Stack.Screen name="MyLabs" component={gate.MyLabs} options={{ title: '' }} />
        <Stack.Screen name="Medical" component={gate.Medical} options={{ title: '' }} />
        <Stack.Screen name="MedOrder" component={gate.MedOrder} options={{ title: '' }} />
        <Stack.Screen name="MyMedicines" component={gate.MyMedicines} options={{ title: '' }} />
        <Stack.Screen name="RideBook" component={RideBookScreen} options={{ title: '' }} />
        <Stack.Screen name="RideDetail" component={RideDetailScreen} options={{ title: '' }} />
        <Stack.Screen name="Deal" component={DealScreen} options={{ title: '' }} />
        <Stack.Screen name="MyRides" component={MyRidesScreen} options={{ title: '' }} />
        <Stack.Screen name="Enquiry" component={EnquiryScreen} options={{ title: '' }} />
        <Stack.Screen name="Reviews" component={ReviewsScreen} options={{ title: '' }} />
        <Stack.Screen name="Shop" component={ShopScreen} options={{ title: '' }} />
        <Stack.Screen name="Plans" component={PlansScreen} options={{ title: hi.plans.title }} />
        <Stack.Screen name="MyPlans" component={MyPlansScreen} options={{ title: hi.plans.mine }} />
        <Stack.Screen name="PlanDetail" component={PlanDetailScreen} options={{ title: hi.plans.mine }} />
        <Stack.Screen name="Help" component={HelpScreen} options={CARE_BOX} />
        <Stack.Screen name="Chats" component={ChatsScreen} options={{ title: hi.support.chats }} />
        <Stack.Screen name="Chat" component={ChatScreen} options={{ title: '' }} />
      </Stack.Navigator>

      {/* Mounted ONCE under the whole stack, like the website's shell does it — one bar that knows
          which screen is on top, not a copy pasted into every screen. */}
      <BagBar place="page" />
      <CareFab />
      <NotifyAsk />
    </View>
  );
}

const styles = StyleSheet.create({
  count: { position: 'absolute', top: -5, left: 13, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.danger },
  countText: { color: colors.white, fontSize: 10, lineHeight: 13, fontWeight: '700' },
});
