import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { CustomerStackParamList } from '../../navigation/CustomerTabs';
import { api, errText } from '../../services/api';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { useAuth } from '../../store/auth';
import { useLang, useSite } from '../../store/lang';
import { type as t, colors, radius, space } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'Enquiry'>;

/**
 * MASTER §6 — "पूछताछ करें": the same form as the website's /puchtach. The number comes from the
 * login, never from the form; logged-out customers are sent to log in first.
 */
export default function EnquiryScreen({ navigation, route }: Props): React.JSX.Element {
  const site = useSite();
  const { lang } = useLang();
  const { user } = useAuth();
  const item = route.params?.name ?? (lang === 'en' ? 'an item' : 'एक सामान');
  const [f, setF] = useState({ name: user?.name ?? '', village: '', message: site.product.askDefault(item) });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const send = async (): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      await api.post('/enquiries', { productId: route.params?.productId ?? null, name: f.name.trim() || null, village: f.village.trim() || null, message: f.message.trim() });
      setDone(true);
    } catch (e) {
      setErr(errText(e, lang === 'en'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
      <Text style={styles.h1}>{site.product.ask}</Text>
      {route.params?.name ? <Text style={styles.item}>{route.params.name}</Text> : null}
      <Text style={styles.help}>{site.product.askHelp}</Text>
      {done ? (
        <Text style={styles.ok}>{site.product.askSent}</Text>
      ) : !user ? (
        <Button label={site.product.askLogin} onPress={() => navigation.navigate('Phone')} />
      ) : (
        <View style={{ gap: space[3] }}>
          <Input label={site.product.askName} value={f.name} onChangeText={(v) => setF({ ...f, name: v })} maxLength={80} />
          <Input label={site.product.askVillage} value={f.village} onChangeText={(v) => setF({ ...f, village: v })} maxLength={80} />
          <Input label={site.product.askMessage} value={f.message} onChangeText={(v) => setF({ ...f, message: v })} multiline maxLength={500} />
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <Button label={site.product.askSend} loading={busy} disabled={f.message.trim().length < 3} onPress={() => void send()} />
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: space[4], gap: space[3] },
  h1: { fontSize: t.xl, fontWeight: '700', color: colors.ink },
  item: { fontSize: t.lg, fontWeight: '700', color: colors.ink },
  help: { fontSize: t.md, color: colors.ink2 },
  ok: { fontSize: t.md, color: colors.em700, backgroundColor: colors.em50, padding: space[3], borderRadius: radius.md },
  err: { fontSize: t.md, color: colors.danger },
});
