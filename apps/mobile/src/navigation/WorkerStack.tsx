import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import WorkerJobsScreen from '../screens/worker/Jobs';

// v2 P9c-2 — the worker's panel (one screen: availability, skills, new jobs, my jobs).
export type WorkerStackParamList = { WorkerJobs: undefined };
const Stack = createNativeStackNavigator<WorkerStackParamList>();

export function WorkerNavigator(): React.JSX.Element {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="WorkerJobs" component={WorkerJobsScreen} />
    </Stack.Navigator>
  );
}
