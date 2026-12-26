import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import SellerOrdersScreen from '../screens/seller/Orders';

// v2 P7a — the shop's panel. One screen for now (orders to pack); payouts and KYC join it in P7b/P7c.
export type SellerStackParamList = { SellerOrders: undefined };
const Stack = createNativeStackNavigator<SellerStackParamList>();

export function SellerNavigator(): React.JSX.Element {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="SellerOrders" component={SellerOrdersScreen} />
    </Stack.Navigator>
  );
}
