import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { WorkerStackParamList } from '../../navigation/WorkerStack';
import { ChatThreadView } from '../../components/ChatThreadView';
import { useRiderDict } from '../../store/lang';

/** v2 P14e — worker ↔ customer about one booking (no phone numbers). */
export default function WorkerChatScreen({ route }: NativeStackScreenProps<WorkerStackParamList, 'WorkerChat'>): React.JSX.Element {
  return <ChatThreadView w={useRiderDict().support} source={`/chats/${route.params.id}`} />;
}
