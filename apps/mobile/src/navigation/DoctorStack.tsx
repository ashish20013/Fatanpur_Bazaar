import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import DoctorProfileScreen from '../screens/doctor/Profile';

// v2 P9d-1 — the doctor's panel (profile + fee now; consultations join in P9d-2).
export type DoctorStackParamList = { DoctorProfile: undefined };
const Stack = createNativeStackNavigator<DoctorStackParamList>();

export function DoctorNavigator(): React.JSX.Element {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="DoctorProfile" component={DoctorProfileScreen} />
    </Stack.Navigator>
  );
}
