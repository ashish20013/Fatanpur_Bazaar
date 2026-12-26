'use client';

import { useCallback, useEffect, useState } from 'react';
import { call, errText } from '@/lib/client';
import { Badge, buttonClass } from '../ui';
import { Notice } from './form-kit';

interface Row {
  key: string;
  hi: string;
  en: string;
  overrideHi: string | null;
  overrideEn: string | null;
}

/**
 * A32 / C32 — the owner's text overrides. Search any line by its key or its words; each language saves
 * on its own. The API allows only known keys and plain text, and records every change in the audit log.
 */
export function TextsAdmin(): React.ReactNode {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async (query: string, p: number): Promise<void> => {
    try {
      setRows(await call<Row[]>(`/admin/texts?q=${encodeURIComponent(query)}&page=${p}`));
    } catch (e) {
      setMsg({ tone: 'error', text: errText(e, 'en') });
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => void load(q, page), 250);
    return () => clearTimeout(id);
  }, [q, page, load]);

  return (
    <div className="space-y-3">
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
        placeholder="Search by words or key (e.g. थैला, cart.title)"
        aria-label="Search texts"
        className="h-12 w-full rounded border border-line-2 bg-card px-4 text-body"
      />
      <Notice err={msg?.tone === 'error' ? msg.text : null} ok={msg?.tone === 'ok' ? msg.text : null} />
      {rows === null ? (
        <p className="text-base text-ink-3">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-base text-ink-3">No line matches “{q}”.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <TextRowEditor
              key={r.key}
              row={r}
              onSaved={(text) => {
                setMsg({ tone: 'ok', text });
                void load(q, page);
              }}
              onError={(text) => setMsg({ tone: 'error', text })}
            />
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between text-base text-ink-2">
        <span>Page {page}</span>
        <span className="flex gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={buttonClass('secondary', 'sm')}>
            Previous
          </button>
          <button type="button" disabled={(rows?.length ?? 0) < 50} onClick={() => setPage((p) => p + 1)} className={buttonClass('secondary', 'sm')}>
            Next
          </button>
        </span>
      </div>
    </div>
  );
}

function TextRowEditor({ row, onSaved, onError }: { row: Row; onSaved: (m: string) => void; onError: (m: string) => void }): React.ReactNode {
  return (
    <li className="fb-card space-y-3 p-4">
      <p className="break-all font-mono text-sm text-ink-3">{row.key}</p>
      <LangEditor lang="hi" label="हिंदी" keyName={row.key} def={row.hi} current={row.overrideHi} onSaved={onSaved} onError={onError} />
      <LangEditor lang="en" label="English" keyName={row.key} def={row.en} current={row.overrideEn} onSaved={onSaved} onError={onError} />
    </li>
  );
}

function LangEditor({
  lang,
  label,
  keyName,
  def,
  current,
  onSaved,
  onError,
}: {
  lang: 'hi' | 'en';
  label: string;
  keyName: string;
  def: string;
  current: string | null;
  onSaved: (m: string) => void;
  onError: (m: string) => void;
}): React.ReactNode {
  const [text, setText] = useState(current ?? def);
  const [busy, setBusy] = useState(false);
  useEffect(() => setText(current ?? def), [current, def]);
  const url = `/admin/texts/${encodeURIComponent(keyName)}/${lang}`;

  async function save(): Promise<void> {
    setBusy(true);
    try {
      await call(url, { method: 'PUT', body: { text } });
      onSaved(`${label}: saved.`);
    } catch (e) {
      onError(errText(e, 'en'));
    } finally {
      setBusy(false);
    }
  }
  async function reset(): Promise<void> {
    setBusy(true);
    try {
      await call(url, { method: 'DELETE' });
      onSaved(`${label}: back to the original.`);
    } catch (e) {
      onError(errText(e, 'en'));
    } finally {
      setBusy(false);
    }
  }

  const changed = current !== null;
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-ink-2">
        {label} {changed ? <Badge tone="warn">changed</Badge> : null}
      </p>
      {changed ? <p className="text-sm text-ink-3">Original: {def}</p> : null}
      <div className="flex flex-wrap gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          aria-label={`${keyName} ${label}`}
          lang={lang}
          className="h-12 min-w-0 flex-1 rounded border border-line-2 bg-card px-3 text-body"
        />
        <button type="button" disabled={busy || !text.trim() || text === (current ?? def)} onClick={() => void save()} className={buttonClass('primary', 'sm')}>
          Save
        </button>
        {changed ? (
          <button type="button" disabled={busy} onClick={() => void reset()} className={buttonClass('ghost', 'sm')}>
            Reset
          </button>
        ) : null}
      </div>
    </div>
  );
}
