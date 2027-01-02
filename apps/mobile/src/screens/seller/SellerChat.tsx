import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { SellerStackParamList } from '../../navigation/SellerStack';
import { ChatThreadView } from '../../components/ChatThreadView';
import { useRiderDict } from '../../store/lang';

/** v2 P14g — medical store ↔ customer about one paid order (no phone numbers). */
export default function SellerChatScreen({ route }: NativeStackScreenProps<SellerStackParamList, 'SellerChat'>): React.JSX.Element {
  return <ChatThreadView w={useRiderDict().support} source={`/chats/${route.params.id}`} />;
}
