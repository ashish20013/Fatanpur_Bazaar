import { CARE_BOX } from '../components/CareBox';
import { useStackLook } from './edges';
import React from 'react';
import { View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { gated } from '../components/AppGate';
import { CareFab } from '../components/CareFab';
import RiderHelpScreen from '../screens/delivery/Help';
import SellerOrdersScreen from '../screens/seller/Orders';
import LabDeskScreen from '../screens/seller/LabDesk';
import SellerLabBookingScreen from '../screens/seller/SellerLabBooking';
import { careDict } from '../i18n/care';
import MedDeskScreen from '../screens/seller/MedDesk';
import SellerMedOrderScreen from '../screens/seller/SellerMedOrder';
import SellerChatScreen from '../screens/seller/SellerChat';
import { medDict } from '../i18n/medical';
import { useLang, useRiderDict } from '../store/lang';

// v2 P7a — the shop's panel (orders, items, money in one screen); P14g — a medical store's desk, one order and its chat.
export type SellerStackParamList = { Help: undefined; SellerOrders: { tab?: 'items' } | undefined; MedDesk: undefined; SellerMedOrder: { number: string }; SellerChat: { id: number }; LabDesk: undefined; SellerLabBooking: { number: string } };
const gate = { MedDesk: gated(MedDeskScreen, 'medicalOn'), SellerMedOrder: gated(SellerMedOrderScreen, 'medicalOn'), LabDesk: gated(LabDeskScreen, 'labsOn', 'hospitalOn'), SellerLabBooking: gated(SellerLabBookingScreen, 'labsOn', 'hospitalOn') };
const Stack = createNativeStackNavigator<SellerStackParamList>();

export function SellerNavigator(): React.JSX.Element {
  const w = useRiderDict().support;
  const look = useStackLook();
  const lang = useLang().staffLang === 'en' ? 'en' : 'hi';
  const m = medDict[lang];
  return (
    <View style={{ flex: 1 }}>
    <Stack.Navigator screenOptions={look}>
      <Stack.Screen name="SellerOrders" component={SellerOrdersScreen} options={{ headerShown: false }} />
      <Stack.Screen name="MedDesk" component={gate.MedDesk} options={{ title: m.panel }} />
      <Stack.Screen name="SellerMedOrder" component={gate.SellerMedOrder} options={{ title: '' }} />
      <Stack.Screen name="LabDesk" component={gate.LabDesk} options={{ title: careDict[lang].panel }} />
      <Stack.Screen name="SellerLabBooking" component={gate.SellerLabBooking} options={{ title: '' }} />
      <Stack.Screen name="SellerChat" component={SellerChatScreen} options={{ title: m.chat }} />
      <Stack.Screen name="Help" component={RiderHelpScreen} options={CARE_BOX} />
    </Stack.Navigator>
    <CareFab />
    </View>
  );
}
