import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { ChatThreadView } from '../../components/ChatThreadView';
import { useT } from '../../store/lang';

/** v2 P6a-2 — one chat with a shop or a rider (the API checks it is mine). */
export default function ChatScreen({ route }: NativeStackScreenProps<CustomerStackParamList, 'Chat'>): React.JSX.Element {
  return <ChatThreadView w={useT().support} source={`/chats/${route.params.id}`} />;
}
