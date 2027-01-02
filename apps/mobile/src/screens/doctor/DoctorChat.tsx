import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { DoctorStackParamList } from '../../navigation/DoctorStack';
import { ChatThreadView } from '../../components/ChatThreadView';
import { useRiderDict } from '../../store/lang';

/** C229 — doctor ↔ patient of a confirmed consultation (no phone numbers). */
export default function DoctorChatScreen({ route }: NativeStackScreenProps<DoctorStackParamList, 'DoctorChat'>): React.JSX.Element {
  return <ChatThreadView w={useRiderDict().support} source={`/chats/${route.params.id}`} />;
}
