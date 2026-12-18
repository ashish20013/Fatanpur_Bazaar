import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { DeliveryStackParamList } from '../../navigation/DeliveryStack';
import { ChatThreadView } from '../../components/ChatThreadView';
import { useRiderDict } from '../../store/lang';

/** v2 P6a-2 — rider ↔ customer while his delivery is on (no phone numbers). */
export default function RiderChatScreen({ route }: NativeStackScreenProps<DeliveryStackParamList, 'RiderChat'>): React.JSX.Element {
  return <ChatThreadView w={useRiderDict().support} source={`/chats/${route.params.id}`} />;
}
