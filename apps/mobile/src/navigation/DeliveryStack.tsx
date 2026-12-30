import { CARE_BOX } from '../components/CareBox';
import { TABS_LOOK, UnderClock, useStackLook } from './edges';
import React from 'react';
import { View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { CareFab } from '../components/CareFab';
import { Icon } from '../components/Icon';
import { colors } from '../theme/tokens';
import { useTabBarStyle } from './useTabBarStyle';
import { useLang, useRiderDict } from '../store/lang';
import { rideVehiclesDict } from '../i18n/rideVehicles';

import DashboardScreen from '../screens/delivery/Dashboard';
import AssignedOrdersScreen from '../screens/delivery/AssignedOrders';
import OrderDetailScreen from '../screens/delivery/OrderDetail';
import NavigateScreen from '../screens/delivery/Navigate';
import RiderMapsScreen from '../screens/delivery/RiderMaps';
import RiderHelpScreen from '../screens/delivery/Help';
import RiderChatScreen from '../screens/delivery/RiderChat';
import StartDeliveryScreen from '../screens/delivery/StartDelivery';
import LiveLocationScreen from '../screens/delivery/LiveLocation';
import CompleteDeliveryScreen from '../screens/delivery/CompleteDelivery';
import HistoryScreen from '../screens/delivery/History';
import EarningsScreen from '../screens/delivery/Earnings';
import RideVehiclesScreen from '../screens/delivery/RideVehicles';
import RidesScreen from '../screens/delivery/Rides';
import RiderDealScreen from '../screens/delivery/RiderDeal';

export type DeliveryStackParamList = {
  Tabs: undefined;
  OrderDetail: { assignmentId: number };
  Navigate: { lat: number | null; lng: number | null; address: string };
  RiderMaps: { assignmentId: number };
  Help: undefined;
  RiderChat: { id: number };
  StartDelivery: { assignmentId: number };
  LiveLocation: { assignmentId: number; orderNumber: string };
  CompleteDelivery: { assignmentId: number; orderNumber: string };
  RideVehicles: undefined;
  Rides: undefined;
  RiderDeal: { number: string };
};
export type DeliveryTabParamList = {
  Dashboard: undefined;
  Assigned: undefined;
  History: undefined;
  Earnings: undefined;
};

const Tab = createBottomTabNavigator<DeliveryTabParamList>();
const Stack = createNativeStackNavigator<DeliveryStackParamList>();

function icon(name: string) {
  return ({ color }: { color: string }): React.JSX.Element => <Icon name={name} size={22} color={color} />;
}

function Tabs(): React.JSX.Element {
  const en = useRiderDict(); // C28 — rider panel Hindi by default
  const tabBarStyle = useTabBarStyle();
  return (
    <Tab.Navigator
      screenLayout={({ children }) => <UnderClock>{children}</UnderClock>}
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.g700,
        tabBarInactiveTintColor: colors.ink3,
        tabBarStyle,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} options={{ title: en.nav.dashboard, tabBarIcon: icon('motorbike') }} />
      <Tab.Screen name="Assigned" component={AssignedOrdersScreen} options={{ title: en.nav.assigned, tabBarIcon: icon('package') }} />
      <Tab.Screen name="History" component={HistoryScreen} options={{ title: en.nav.history, tabBarIcon: icon('history') }} />
      <Tab.Screen name="Earnings" component={EarningsScreen} options={{ title: en.nav.earnings, tabBarIcon: icon('wallet') }} />
    </Tab.Navigator>
  );
}

/** Everything a DELIVERY_BOY can reach. Mounted only when role === DELIVERY_BOY. */
export function DeliveryNavigator(): React.JSX.Element {
  const en = useRiderDict(); // C28 — rider panel Hindi by default
  const { staffLang } = useLang();
  const look = useStackLook();
  return (
    <View style={{ flex: 1 }}>
    <Stack.Navigator screenOptions={look}>
      <Stack.Screen name="Tabs" component={Tabs} options={TABS_LOOK} />
      <Stack.Screen name="OrderDetail" component={OrderDetailScreen} options={{ title: en.orders.viewDetail }} />
      <Stack.Screen name="Navigate" component={NavigateScreen} options={{ title: en.delivery.navigate }} />
      <Stack.Screen name="RiderMaps" component={RiderMapsScreen} options={{ title: en.delivery.mapsOpen }} />
      <Stack.Screen name="Help" component={RiderHelpScreen} options={CARE_BOX} />
      <Stack.Screen name="RiderChat" component={RiderChatScreen} options={{ title: en.support.talkCustomer }} />
      <Stack.Screen name="StartDelivery" component={StartDeliveryScreen} options={{ title: en.delivery.startDelivery }} />
      <Stack.Screen name="LiveLocation" component={LiveLocationScreen} options={{ title: en.tracking.title }} />
      <Stack.Screen name="RiderDeal" component={RiderDealScreen} options={{ title: staffLang === 'en' ? 'Booking' : 'बुकिंग' }} />
      <Stack.Screen name="Rides" component={RidesScreen} options={{ title: staffLang === 'en' ? 'Rides' : 'सवारी' }} />
      <Stack.Screen name="RideVehicles" component={RideVehiclesScreen} options={{ title: rideVehiclesDict[staffLang === 'en' ? 'en' : 'hi'].title }} />
      <Stack.Screen name="CompleteDelivery" component={CompleteDeliveryScreen} options={{ title: en.delivery.complete }} />
    </Stack.Navigator>
    <CareFab />
    </View>
  );
}
