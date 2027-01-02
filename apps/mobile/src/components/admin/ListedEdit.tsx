import React, { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { useAuth } from '../../store/auth';
import { space } from '../../theme/tokens';
import { Btn, Check, TextField } from './AdminKit';

export interface Listed {
  subject: 'MED_ITEM' | 'CARE_SERVICE' | 'WORK_AD';
  id: number;
  name: string;
  /** null = the price is settled by talking */
  price: string | null;
  stockQty?: number;
  rxRequired?: boolean;
}

/** C314 — the owner corrects or takes away what somebody else has listed; that person is told. Shown to the owner alone. */
export function ListedEdit({ it, act, onDone }: { it: Listed; act: ReturnType<typeof useAdminAction>; onDone: () => void }): React.JSX.Element | null {
  const { user } = useAuth();
  const start = { name: it.name, price: it.price ?? '', stock: String(it.stockQty ?? ''), rx: it.rxRequired ?? false };
  const [f, setF] = useState<typeof start | null>(null);
  const [why, setWhy] = useState('');
  if (!user?.isGlobalAdmin) return null;
  if (!f) return <Btn label="Edit or delete" tone="secondary" onPress={() => setF(start)} />;
  const path = `/admin/listed/${it.subject}/${it.id}`;
  const body = {
    ...(f.name.trim() !== it.name ? { name: f.name.trim() } : {}),
    ...(f.price !== start.price ? { price: f.price } : {}),
    ...(it.stockQty !== undefined && f.stock !== start.stock ? { stockQty: Number(f.stock) } : {}),
    ...(it.rxRequired !== undefined && f.rx !== start.rx ? { rxRequired: f.rx } : {}),
  };
  const key = `l${it.id}`;
  return (
    <View style={{ gap: space[2] }}>
      <TextField label="Name" value={f.name} onChangeText={(name) => setF({ ...f, name })} />
      {it.price !== null ? <TextField label="Price" keyboardType="decimal-pad" value={f.price} onChangeText={(v) => setF({ ...f, price: v.replace(/[^\d.]/g, '') })} /> : null}
      {it.stockQty !== undefined ? <TextField label="Stock" keyboardType="number-pad" value={f.stock} onChangeText={(v) => setF({ ...f, stock: v.replace(/\D/g, '').slice(0, 5) })} /> : null}
      {it.rxRequired !== undefined ? <Check label="Prescription needed" checked={f.rx} onChange={(rx) => setF({ ...f, rx })} /> : null}
      <Btn label="Save changes" busy={act.busy === key} disabled={!Object.keys(body).length || f.name.trim().length < 2} onPress={() => void act.run(key, () => api.patch(path, body), 'Saved. The seller is told.', () => { setF(null); onDone(); })} />
      <TextField label="Reason to delete" placeholder="Reason to delete (the seller sees it)" value={why} onChangeText={setWhy} />
      <Btn label="Delete" tone="danger" disabled={why.trim().length < 3} busy={act.busy === key} onPress={() => void act.run(key, () => api.post(`${path}/remove`, { reason: why.trim() }), 'Deleted. The seller is told.', onDone)} />
      <Btn label="Close" tone="secondary" onPress={() => setF(null)} />
    </View>
  );
}
