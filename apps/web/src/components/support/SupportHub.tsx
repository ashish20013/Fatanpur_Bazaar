'use client';

import { startCall } from '@/lib/call-bus';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupportMessage, SupportThreadRow } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { useLive } from '@/lib/use-live';
import { Badge, buttonClass } from '../ui';
import { ChatLog } from '../chat/ChatLog';

type Thread = SupportThreadRow & { messages: SupportMessage[]; hasMore: boolean; canSend: boolean; peerOnline: boolean; blocked: string | null };
const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
const ROLE: Record<string, string> = { CUSTOMER: 'Customer', SELLER: 'Seller', DELIVERY_BOY: 'Rider', WORKER: 'Worker', DOCTOR: 'Doctor', GUEST: 'Not logged in', SUPERVISOR: 'Supervisor', ADMIN: 'Admin' };

/**
 * v2 P6a — customer care hub (MASTER §9.1): every conversation, newest and unread first; open one, answer, assign,
 * close; start a chat with anyone by their user id. Live over the socket (`ops:support`), polling as the fallback.
 * Names, roles and villages only — no phone numbers.
 */
export function SupportHub({ initial, openId, meId, callsOn = false }: { initial: SupportThreadRow[]; openId: number | null; meId: number; callsOn?: boolean }): React.ReactNode {
  const [rows, setRows] = useState(initial);
  const [filter, setFilter] = useState<'LATE' | 'OPEN' | 'CLOSED' | 'MINE' | 'ALL'>('OPEN');
  const [open, setOpen] = useState<Thread | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [startId, setStartId] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const openRef = useRef<Thread | null>(null);
  openRef.current = open;

  const loadList = useCallback(async () => {
    const q = filter === 'LATE' ? '?status=LATE' : filter === 'OPEN' ? '?status=OPEN' : filter === 'CLOSED' ? '?status=CLOSED' : filter === 'MINE' ? '?mine=1' : '';
    try {
      setRows(await call<SupportThreadRow[]>(`/admin/support/threads${q}`));
    } catch (e) {
      setErr(errText(e, 'en'));
    }
  }, [filter]);
  const openThread = useCallback(async (id: number) => {
    setErr(null);
    try {
      setOpen(await call<Thread>(`/admin/support/threads/${id}`));
      setRows((x) => x.map((r) => (r.id === id ? { ...r, unreadStaff: 0 } : r)));
    } catch (e) {
      setErr(errText(e, 'en'));
    }
  }, []);
  useEffect(() => {
    void loadList();
  }, [loadList]);
  useEffect(() => {
    if (openId) void openThread(openId);
  }, [openId, openThread]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [open?.messages.length]);

  useLive(
    {
      'chat.message': (p) => {
        const e = p as { conversationId: number; kind: string; message: SupportMessage };
        const cur = openRef.current;
        if (cur && cur.id === e.conversationId) {
          setOpen({ ...cur, messages: cur.messages.some((m) => m.id === e.message.id) ? cur.messages : [...cur.messages, e.message] });
          if (e.kind === 'SUPPORT' && e.message.side === 'USER') void call(`/chats/${e.conversationId}/ack`, { method: 'POST', body: { upTo: e.message.id, read: true } }).catch(() => undefined);
        }
        void loadList();
      },
      'chat.receipt': (p) => {
        const e = p as { conversationId: number; upTo: number; state: 'delivered' | 'read' };
        const cur = openRef.current;
        if (cur && cur.id === e.conversationId) setOpen({ ...cur, messages: cur.messages.map((m) => (m.mine && m.id <= e.upTo ? { ...m, delivered: true, read: m.read || e.state === 'read' } : m)) });
      },
    },
    () => {
      void loadList();
      if (openRef.current) void openThread(openRef.current.id);
    },
  );

  const send = async (): Promise<void> => {
    if (!open || !text.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const m = await call<SupportMessage>(`/admin/support/threads/${open.id}/messages`, { method: 'POST', body: { body: text.trim() } });
      setOpen({ ...open, status: 'OPEN', messages: open.messages.some((x) => x.id === m.id) ? open.messages : [...open.messages, m] });
      setText('');
      void loadList();
      if (open.escalated?.open) void openThread(open.id);
    } catch (e) {
      setErr(errText(e, 'en'));
    } finally {
      setBusy(false);
    }
  };
  const updateThread = async (b: { status?: 'OPEN' | 'CLOSED'; assignedTo?: number | null }): Promise<void> => {
    if (!open) return;
    try {
      const r = await call<SupportThreadRow>(`/admin/support/threads/${open.id}`, { method: 'PATCH', body: b });
      setOpen({ ...open, ...r });
      void loadList();
    } catch (e) {
      setErr(errText(e, 'en'));
    }
  };
  const start = async (): Promise<void> => {
    const id = Number(startId);
    if (!Number.isSafeInteger(id) || id <= 0 || !text.trim()) return setErr('Write a message and the person’s user id (Customers page).');
    try {
      await call(`/admin/support/users/${id}/messages`, { method: 'POST', body: { body: text.trim() } });
      setText('');
      setStartId('');
      setFilter('ALL');
      await loadList();
    } catch (e) {
      setErr(errText(e, 'en'));
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <section className="space-y-2" aria-label="Conversations">
        <div className="flex flex-wrap gap-2">
          {(['OPEN', 'LATE', 'MINE', 'CLOSED', 'ALL'] as const).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={buttonClass(filter === f ? 'primary' : 'secondary', 'sm')}>
              {f === 'LATE' ? 'No reply' : f === 'OPEN' ? 'Open' : f === 'MINE' ? 'Mine' : f === 'CLOSED' ? 'Closed' : 'All'}
            </button>
          ))}
        </div>
        <ul className="divide-y divide-line rounded-lg border border-line bg-card">
          {rows.length ? (
            rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => void openThread(r.id)} aria-current={open?.id === r.id ? 'true' : undefined} className={`block w-full p-3 text-left ${open?.id === r.id ? 'bg-em-50' : ''}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-semibold"><span aria-label={r.online ? 'online' : 'offline'} className={`h-2 w-2 rounded-full ${r.online ? 'bg-em-600' : 'bg-ink-3/40'}`} />{r.userName ?? `User #${r.userId}`}</span>
                    {r.callAskedAt ? <Badge tone="danger">Wants a call</Badge> : r.escalated?.open ? <Badge tone="danger">No reply</Badge> : r.unreadStaff > 0 ? <Badge tone="warn">{r.unreadStaff} new</Badge> : <span className="text-xs text-ink-3">{when(r.lastMessageAt)}</span>}
                  </span>
                  <span className="block text-sm text-ink-3">{ROLE[r.userRole] ?? r.userRole}{r.village ? ` · ${r.village}` : ''}{r.assignedName ? ` · ${r.assignedName}` : ''}{r.status === 'CLOSED' ? ' · closed' : ''}</span>
                  {r.escalated && r.kind !== 'SUPPORT' ? <span className="block text-sm font-semibold text-ink-2">with {r.escalated.role.toLowerCase()} {r.escalated.who}{r.escalated.about ? ` · ${r.escalated.about}` : ''}</span> : null}
                  <span className="block truncate text-sm text-ink-2">{r.lastSide === 'STAFF' ? 'You: ' : ''}{r.lastPreview}</span>
                </button>
              </li>
            ))
          ) : (
            <li className="p-3 text-base text-ink-3">No conversations.</li>
          )}
        </ul>
      </section>

      <section className="fb-card flex min-h-[420px] flex-col gap-3 p-4" aria-label="Conversation">
        {open ? (
          <>
            <header className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-lg font-bold">{open.userName ?? `User #${open.userId}`}</p>
                <p className="text-sm text-ink-3">{open.peerOnline ? '● online' : 'offline'} · {ROLE[open.userRole] ?? open.userRole}{open.village ? ` · ${open.village}` : ''}{open.userId ? ` · user #${open.userId}` : ''}{open.assignedName ? ` · with ${open.assignedName}` : ''}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {callsOn && open.canCall && open.userId ? (
                  <button type="button" className={buttonClass('primary', 'sm')} onClick={() => startCall({ userId: open.userId as number })}>Call</button>
                ) : null}
                {open.assignedTo !== meId ? <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void updateThread({ assignedTo: meId })}>Take it</button> : null}
                {open.status === 'OPEN' ? (
                  <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void updateThread({ status: 'CLOSED' })}>Close</button>
                ) : (
                  <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void updateThread({ status: 'OPEN' })}>Reopen</button>
                )}
              </div>
            </header>
            {open.callAskedAt ? (
              <p role="status" className="rounded bg-a-100 px-3 py-2 text-base">
                Asked to be called at {when(open.callAskedAt)}.{open.canCall ? ' Press Call.' : ' He is offline and has no app we can ring: write to him, and call when the green dot comes.'}
              </p>
            ) : null}
            {open.escalated ? (
              <p role="status" className={`rounded px-3 py-2 text-base ${open.escalated.open ? 'bg-a-100' : 'bg-paper'}`}>
                {open.escalated.open ? `${open.escalated.role} ${open.escalated.who} has not answered since ${when(open.escalated.waitingSince)}.` : `Came here ${when(open.escalated.at)}: ${open.escalated.role.toLowerCase()} ${open.escalated.who} did not answer in time.`}
                {open.escalated.about ? ` About ${open.escalated.about}.` : ''}
                {open.kind === 'SUPPORT' ? '' : ' Both of them see what you write here.'}
              </p>
            ) : null}
            <div className="max-h-[55dvh] flex-1 space-y-2 overflow-y-auto rounded-lg bg-paper p-3" aria-live="polite">
              {/* owner 24 Dec: the customer on the right, customer care on the left — the same as he sees it */}
              <ChatLog
                messages={open.messages}
                lang="en"
                right={(m) => m.side === 'USER'}
                who={(m) => (m.side === 'STAFF' ? (m.senderName ?? 'Customer care') : m.side === 'PARTNER' ? (open.escalated?.who ?? 'Partner') : (open.userName ?? 'Customer'))}
                ticks={{ sent: 'Sent', delivered: 'Delivered', read: 'Read' }}
              />
              <div ref={end} />
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <p className="text-base text-ink-3">Pick a conversation — or start one with anyone (customer, seller, rider) by their user id:</p>
            <label className="block text-sm">User id<input inputMode="numeric" value={startId} onChange={(e) => setStartId(e.target.value.replace(/\D/g, ''))} className="mt-1 h-11 w-40 rounded border border-line bg-card px-3 text-base" /></label>
          </div>
        )}
        {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
        {open && !open.canSend ? <p role="status" className="rounded bg-a-100 px-3 py-2 text-base">{open.blocked === 'POST_GONE' ? 'This land is no longer listed.' : open.blocked === 'ORDER_OVER' ? 'This order is over. Write to the customer in his own customer care chat.' : 'The customer is offline — he can be written to when he opens the app or website.'}</p> : null}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void (open ? send() : start());
          }}
        >
          <label className="sr-only" htmlFor="care-text">Message</label>
          <textarea id="care-text" value={text} onChange={(e) => setText(e.target.value.slice(0, 1000))} rows={2} maxLength={1000} placeholder="Write a reply…" className="min-h-12 flex-1 resize-none rounded-lg border border-line bg-card px-3 py-2 text-base" />
          <button type="submit" disabled={busy || !text.trim()} className={buttonClass('primary', 'md')}>{open ? 'Send' : 'Start chat'}</button>
        </form>
        {open ? <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => setOpen(null)}>← All conversations / new chat</button> : null}
      </section>
    </div>
  );
}
