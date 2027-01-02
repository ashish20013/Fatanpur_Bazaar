import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { plainCode, type KycDocument } from '@fb/shared-types';
import { CONFIG } from '../../config';
import { useAdminAction } from '../../hooks/useAdminAction';
import { accessTokenValue, api } from '../../services/api';
import { colors, radius, space, type as t } from '../../theme/tokens';
import { Btn, TextField } from './AdminKit';

const KIND: Record<KycDocument['kind'], string> = { FIRE_NOC: 'Fire NOC', BMW: 'Bio-medical waste authorisation', AMBULANCE: 'Ambulance RC', CLINIC_REG: 'Clinical registration', PCPNDT: 'PC-PNDT registration', AERB: 'AERB licence', DRUG_LICENCE: 'Drug licence', PHARMACIST: 'Pharmacist registration', SHOP_PHOTO: 'Shop photo', GST: 'GST', FSSAI: 'FSSAI', BANK_PROOF: 'Bank proof', PAN: 'PAN', LICENCE: 'Licence', OTHER: 'Other', CSC_ID: 'CSC certificate', BAR_ID: 'Bar Council card', AADHAAR: 'Aadhaar (masked)', REGISTRATION: 'Council registration', DEGREE: 'Degree' };

/** A private paper's photo: the link belongs to this reviewer, so the request carries his token. */
export function PaperPhoto({ url, label }: { url: string; label: string }): React.JSX.Element {
  const [bad, setBad] = useState(false);
  if (bad) return <Text style={styles.muted}>This paper is a PDF or its link has run out. Open the list again, or see it on the website.</Text>;
  return <Image source={{ uri: `${CONFIG.apiUrl.replace(/\/v1\/?$/, '')}${url}`, headers: { Authorization: `Bearer ${accessTokenValue() ?? ''}` } }} style={styles.photo} resizeMode="contain" onError={() => setBad(true)} accessibilityLabel={label} />;
}

/**
 * A reviewer's view of a partner's papers on the phone, the twin of the website's AdminKycDocs. Loaded only on tap: every
 * look is recorded (kyc.view) and each link lasts 10 minutes for this reviewer only.
 */
export function KycReview({ path, reviewBase = '/admin/kyc-documents', onReviewed }: { path: string; reviewBase?: string; onReviewed?: () => void }): React.JSX.Element {
  const [docs, setDocs] = useState<KycDocument[] | null>(null);
  const [why, setWhy] = useState<Record<number, string>>({});
  const { busy, err, ok, run } = useAdminAction();
  const load = (): void => void run('load', () => api.get<KycDocument[]>(path), undefined, setDocs);
  const review = (d: KycDocument, status: 'ACCEPTED' | 'REJECTED'): void =>
    void run(`d${d.id}`, () => api.post(`${reviewBase}/${d.id}/review`, { status, note: why[d.id]?.trim() || undefined }), `${KIND[d.kind]}: ${status.toLowerCase()}`, () => {
      load();
      onReviewed?.();
    });
  return (
    <View style={{ gap: space[2] }}>
      {docs === null ? <Btn label="Papers" tone="secondary" busy={busy === 'load'} onPress={load} /> : null}
      {err ? <Text style={styles.bad}>{err}</Text> : null}
      {ok ? <Text style={styles.muted}>{ok}</Text> : null}
      {docs?.length === 0 ? <Text style={styles.muted}>No papers sent yet.</Text> : null}
      {docs?.map((d) => (
        <View key={d.id} style={styles.part}>
          <Text style={styles.text}>
            {KIND[d.kind]} · {d.kind === 'AADHAAR' ? `ends ${d.docNo ?? '—'}` : (d.docNo ?? '—')} · {plainCode(d.status)}
          </Text>
          {d.reviewNote ? <Text style={styles.muted}>{d.reviewNote}</Text> : null}
          {d.mime.startsWith('image/') ? <PaperPhoto url={d.fileUrl} label={`${KIND[d.kind]} photo`} /> : <Text style={styles.muted}>PDF — open it on the website.</Text>}
          {d.status === 'PENDING' ? (
            <>
              <Btn label={`Accept ${KIND[d.kind]}`} busy={busy === `d${d.id}`} onPress={() => review(d, 'ACCEPTED')} />
              <TextField label={`Reason to reject ${KIND[d.kind]}`} placeholder="Reason to reject" value={why[d.id] ?? ''} onChangeText={(x) => setWhy((w) => ({ ...w, [d.id]: x }))} />
              <Btn label={`Reject ${KIND[d.kind]}`} tone="danger" disabled={(why[d.id] ?? '').trim().length < 3} busy={busy === `d${d.id}`} onPress={() => review(d, 'REJECTED')} />
            </>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  part: { gap: space[2], borderTopWidth: 1, borderColor: colors.line, paddingTop: space[2] },
  text: { fontSize: t.md, color: colors.ink },
  muted: { fontSize: t.sm, color: colors.ink3 },
  bad: { fontSize: t.sm, color: colors.danger },
  photo: { width: '100%', height: 220, borderRadius: radius.md, backgroundColor: colors.paper2 },
});
