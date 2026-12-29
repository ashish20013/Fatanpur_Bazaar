import React, { useEffect } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { DeliveryStackParamList } from '../../navigation/DeliveryStack';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { colors, space, type as t } from '../../theme/tokens';
import { useRiderDict } from '../../store/lang';
import { openWay } from '../../store/mapMode';

/** Hands the destination to the map app the rider has on his phone. */
export default function NavigateScreen({ route }: NativeStackScreenProps<DeliveryStackParamList, 'Navigate'>): React.JSX.Element {
  const en = useRiderDict(); // C28 — Hindi by default, rider's own switch
  const { lat, lng, address } = route.params;

  const openMaps = (): void => {
    if (lat !== null && lng !== null) openWay({ lat, lng });
    else void Linking.openURL(`geo:0,0?q=${encodeURIComponent(address)}`).catch(() => undefined);
  };

  useEffect(() => {
    openMaps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.screen}>
      <Icon name="navigation" size={48} color={colors.ink3} />
      <Text style={styles.address}>{address}</Text>
      <View style={{ height: space[4] }} />
      <Button label={en.delivery.navigate} onPress={openMaps} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', padding: space[6] },
  icon: { fontSize: 48, marginBottom: space[4] },
  address: { fontSize: t.md, color: colors.ink2, textAlign: 'center' },
});
