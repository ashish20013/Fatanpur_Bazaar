import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { OfferView } from '@fb/shared-types';
import { colors, radius, space, type as t } from '../theme/tokens';
import { useName, useSite } from '../store/lang';
import { Money } from './Money';
import { Sheet } from './Sheet';
import { Button } from './Button';

/**
 * P3a (A34) — "दूसरे विक्रेता (n)": every shop selling this, best first. Same as the website's
 * OtherSellers. Hidden when the default seller is the only one, so nothing changes for most items.
 */
export function OtherSellers({ offers, cartOfferId, onPick }: { offers: OfferView[]; cartOfferId?: number | null; onPick: (offerId: number | null) => Promise<void> }): React.JSX.Element | null {
  const site = useSite();
  const pick = useName();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (offers.length < 2) return null;

  const choose = async (o: OfferView): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      await onPick(o.offerId);
      setOpen(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.link}>
        <Text style={styles.linkText}>{site.product.otherSellers(offers.length - 1)}</Text>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={site.product.sellersTitle}>
        <View style={{ gap: space[2] }}>
          {offers.map((o) => {
            const inCart = cartOfferId !== undefined && (cartOfferId ?? null) === o.offerId;
            return (
              <View key={o.offerId ?? 'def'} style={styles.row}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.name} numberOfLines={1}>{pick(o.seller.name, o.seller.nameHi)}</Text>
                  <View style={styles.badges}>
                    {o.isBest ? <Text style={[styles.badge, styles.best]}>{site.product.bestPick}</Text> : null}
                    <Text style={[styles.badge, o.codEnabled ? null : styles.warn]}>{o.codEnabled ? site.product.codOk : site.product.codNo}</Text>
                  </View>
                  {inCart ? <Text style={styles.chosen}>{site.product.chosen}</Text> : null}
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Money value={o.price} size={t.lg} />
                  {o.inStock ? (
                    <Button label={site.product.buyFromHere} size="sm" fullWidth={false} disabled={busy || inCart} onPress={() => void choose(o)} />
                  ) : (
                    <Text style={styles.out}>{site.product.outOfStock}</Text>
                  )}
                </View>
              </View>
            );
          })}
          {err ? <Text style={styles.err}>{err}</Text> : null}
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 48, justifyContent: 'center' },
  linkText: { color: colors.em700, fontSize: t.md, fontWeight: '700', textDecorationLine: 'underline' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: space[3], backgroundColor: colors.card },
  name: { fontSize: t.md, fontWeight: '700', color: colors.ink },
  badges: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  badge: { fontSize: t.sm, color: colors.ink2, backgroundColor: colors.paper2, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  best: { color: colors.em700 },
  warn: { color: colors.warn },
  chosen: { fontSize: t.sm, color: colors.em700 },
  out: { fontSize: t.sm, color: colors.ink3 },
  err: { fontSize: t.md, color: colors.danger },
});
