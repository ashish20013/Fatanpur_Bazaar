import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AssignmentView } from '@fb/shared-types';
import type { DeliveryStackParamList } from '../../navigation/DeliveryStack';
import { api, errText } from '../../services/api';
import { LocationTracker } from '../../services/location';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { colors, space, type as t } from '../../theme/tokens';
import { useRiderDict } from '../../store/lang';

/** OUT_FOR_DELIVERY transition (A18) — the location watch is already running since ACCEPTED. */
export default function StartDeliveryScreen({ route, navigation }: NativeStackScreenProps<DeliveryStackParamList, 'StartDelivery'>): React.JSX.Element {
  const en = useRiderDict(); // C28 — Hindi by default, rider's own switch
  const { assignmentId } = route.params;
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async (): Promise<void> => {
    setStarting(true);
    setError(null);
    try {
      const all = await api.get<AssignmentView[]>('/delivery/assignments');
      const a = all.find((x) => x.id === assignmentId);
      await api.post(`/delivery/assignments/${assignmentId}/start`, {});
      await LocationTracker.sync();
      navigation.replace('LiveLocation', { assignmentId, orderNumber: a?.orderNumber ?? '' });
    } catch (e) {
      setError(errText(e, true));
    } finally {
      setStarting(false);
    }
  };

  return (
    <View style={styles.screen}>
      <Icon name="motorbike" size={48} color={colors.ink3} />
      <Text style={styles.help}>{en.delivery.pickedUpHelp}</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={{ height: space[6] }} />
      <Button label={en.delivery.startDelivery} onPress={() => void start()} loading={starting} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  icon: { fontSize: 48, marginBottom: space[4] },
  help: { fontSize: t.base, color: colors.ink2, textAlign: 'center' },
  error: { color: colors.danger, fontSize: t.sm, marginTop: space[3], textAlign: 'center' },
});
