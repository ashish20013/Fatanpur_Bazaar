import { CARE_BOX } from '../components/CareBox';
import { useStackLook } from './edges';
import React from 'react';
import { View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { CareFab } from '../components/CareFab';
import RiderHelpScreen from '../screens/delivery/Help';
import WorkerJobsScreen from '../screens/worker/Jobs';
import WorkerDealScreen from '../screens/worker/WorkerDeal';
import WorkerChatScreen from '../screens/worker/WorkerChat';
import { useLang, useRiderDict } from '../store/lang';

// v2 P9c-2 — the worker's panel (one screen: availability, his jobs, bookings); P14e — one booking and its chat.
export type WorkerStackParamList = { Help: undefined; WorkerJobs: undefined; WorkerDeal: { number: string }; WorkerChat: { id: number } };
const Stack = createNativeStackNavigator<WorkerStackParamList>();

export function WorkerNavigator(): React.JSX.Element {
  const w = useRiderDict().support;
  const look = useStackLook();
  const en = useLang().staffLang === 'en';
  return (
    <View style={{ flex: 1 }}>
    <Stack.Navigator screenOptions={look}>
      <Stack.Screen name="WorkerJobs" component={WorkerJobsScreen} options={{ headerShown: false }} />
      <Stack.Screen name="WorkerDeal" component={WorkerDealScreen} options={{ title: en ? 'Booking' : 'बुकिंग' }} />
      <Stack.Screen name="WorkerChat" component={WorkerChatScreen} options={{ title: en ? 'Chat' : 'बातचीत' }} />
      <Stack.Screen name="Help" component={RiderHelpScreen} options={CARE_BOX} />
    </Stack.Navigator>
    <CareFab />
    </View>
  );
}
