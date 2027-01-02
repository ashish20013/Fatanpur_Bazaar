import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api, errText } from '../../services/api';
import { useAdminAction } from '../../hooks/useAdminAction';
import { AdminScreen, Btn, Card, Empty, Pill, TextField } from '../../components/admin/AdminKit';
import { colors, font, space, type as t } from '../../theme/tokens';

interface Row {
  key: string;
  hi: string;
  en: string;
  overrideHi: string | null;
  overrideEn: string | null;
}

/**
 * v2 P2.4 (A32 / C32) — app twin of the website's /admin/texts: the owner changes the Hindi or English
 * wording of any line. Global admin only (menu + API). Plain text; "Reset" brings the original back.
 */
export default function AdminTextsScreen(): React.JSX.Element {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[] | null>(null);
  const { busy, err, ok, setErr, run } = useAdminAction();

  const load = useCallback(
    async (query: string, p: number) => {
      try {
        setRows(await api.get<Row[]>(`/admin/texts${api.qs({ q: query || undefined, page: p })}`));
      } catch (e) {
        setErr(errText(e, true));
        setRows([]);
      }
    },
    [setErr],
  );

  useEffect(() => {
    const id = setTimeout(() => void load(q, page), 300);
    return () => clearTimeout(id);
  }, [q, page, load]);

  return (
    <AdminScreen title="Text / शब्द" err={err} ok={ok} onRefresh={() => load(q, page)}>
      <Text style={styles.lead}>
        Change the wording of any line on the website and the app. Plain text only. Changes show within about a minute.
      </Text>
      <TextField
        value={q}
        onChangeText={(v) => {
          setQ(v);
          setPage(1);
        }}
        placeholder="Search by words or key (थैला, cart.title)"
      />
      {rows === null ? null : rows.length === 0 ? (
        <Empty text="No line matches." />
      ) : (
        rows.map((r) => (
          <Card key={r.key}>
            <Text style={styles.key}>{r.key}</Text>
            {(['hi', 'en'] as const).map((lang) => (
              <LangEditor
                key={lang}
                row={r}
                lang={lang}
                busy={busy}
                onSave={(text) =>
                  void run(`${r.key}:${lang}`, () => api.put(`/admin/texts/${encodeURIComponent(r.key)}/${lang}`, { text }), 'Saved.', () => void load(q, page))
                }
                onReset={() =>
                  void run(`${r.key}:${lang}`, () => api.delete(`/admin/texts/${encodeURIComponent(r.key)}/${lang}`), 'Back to the original.', () => void load(q, page))
                }
              />
            ))}
          </Card>
        ))
      )}
      <View style={styles.pager}>
        <View style={{ flex: 1 }}>
          <Btn label="Previous" tone="secondary" disabled={page <= 1} onPress={() => setPage((p) => p - 1)} />
        </View>
        <View style={{ flex: 1 }}>
          <Btn label="Next" tone="secondary" disabled={(rows?.length ?? 0) < 50} onPress={() => setPage((p) => p + 1)} />
        </View>
      </View>
    </AdminScreen>
  );
}

function LangEditor({
  row,
  lang,
  busy,
  onSave,
  onReset,
}: {
  row: Row;
  lang: 'hi' | 'en';
  busy: string | null;
  onSave: (text: string) => void;
  onReset: () => void;
}): React.JSX.Element {
  const def = lang === 'hi' ? row.hi : row.en;
  const current = lang === 'hi' ? row.overrideHi : row.overrideEn;
  const [text, setText] = useState(current ?? def);
  useEffect(() => setText(current ?? def), [current, def]);
  const mine = busy === `${row.key}:${lang}`;
  return (
    <View style={styles.lang}>
      <View style={styles.langHead}>
        <Text style={styles.label}>{lang === 'hi' ? 'हिंदी' : 'English'}</Text>
        {current !== null ? <Pill text="changed" tone="warn" /> : null}
      </View>
      {current !== null ? <Text style={styles.hint}>Original: {def}</Text> : null}
      <TextField value={text} onChangeText={setText} />
      <View style={styles.actions}>
        <View style={{ flex: 1 }}>
          <Btn label="Save" busy={mine} disabled={busy !== null || !text.trim() || text === (current ?? def)} onPress={() => onSave(text.trim())} />
        </View>
        {current !== null ? (
          <View style={{ flex: 1 }}>
            <Btn label="Reset" tone="secondary" disabled={busy !== null} onPress={onReset} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  lead: { fontSize: t.sm, color: colors.ink2 },
  key: { fontSize: t.sm, color: colors.ink3, fontFamily: font.body },
  lang: { gap: space[2], paddingTop: space[3], borderTopWidth: 1, borderTopColor: colors.line },
  langHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
  label: { fontFamily: font.bodySemi, fontSize: t.body, color: colors.ink },
  hint: { fontSize: t.sm, color: colors.ink3 },
  actions: { flexDirection: 'row', gap: space[2] },
  pager: { flexDirection: 'row', gap: space[2] },
});
