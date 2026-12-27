import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import WorkerJobsScreen from '../screens/worker/Jobs';
import WorkerDealScreen from '../screens/worker/WorkerDeal';
import WorkerChatScreen from '../screens/worker/WorkerChat';
import { useLang } from '../store/lang';

// v2 P9c-2 — the worker's panel (one screen: availability, his jobs, bookings); P14e — one booking and its chat.
export type WorkerStackParamList = { WorkerJobs: undefined; WorkerDeal: { number: string }; WorkerChat: { id: number } };
const Stack = createNativeStackNavigator<WorkerStackParamList>();

export function WorkerNavigator(): React.JSX.Element {
  const en = useLang().staffLang === 'en';
  return (
    <Stack.Navigator>
      <Stack.Screen name="WorkerJobs" component={WorkerJobsScreen} options={{ headerShown: false }} />
      <Stack.Screen name="WorkerDeal" component={WorkerDealScreen} options={{ title: en ? 'Booking' : 'बुकिंग' }} />
      <Stack.Screen name="WorkerChat" component={WorkerChatScreen} options={{ title: en ? 'Chat' : 'बातचीत' }} />
    </Stack.Navigator>
  );
}
