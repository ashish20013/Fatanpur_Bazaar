import { CARE_BOX } from '../components/CareBox';
import { useStackLook } from './edges';
import React from 'react';
import { View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { CareFab } from '../components/CareFab';
import RiderHelpScreen from '../screens/delivery/Help';
import { useRiderDict } from '../store/lang';
import DoctorChatScreen from '../screens/doctor/DoctorChat';
import DoctorProfileScreen from '../screens/doctor/Profile';

// v2 P9d-1 — the doctor's panel (profile + fee now; consultations join in P9d-2).
export type DoctorStackParamList = { Help: undefined; DoctorProfile: undefined; DoctorChat: { id: number } };
const Stack = createNativeStackNavigator<DoctorStackParamList>();

export function DoctorNavigator(): React.JSX.Element {
  const w = useRiderDict().support;
  const look = useStackLook();
  return (
    <View style={{ flex: 1 }}>
    <Stack.Navigator screenOptions={{ ...look, headerShown: false }}>
      <Stack.Screen name="DoctorProfile" component={DoctorProfileScreen} />
      <Stack.Screen name="DoctorChat" component={DoctorChatScreen} options={{ headerShown: true, title: w.talkPatient }} />
      <Stack.Screen name="Help" component={RiderHelpScreen} options={CARE_BOX} />
    </Stack.Navigator>
    <CareFab />
    </View>
  );
}
